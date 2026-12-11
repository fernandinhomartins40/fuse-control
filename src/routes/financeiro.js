const connector = require('../connector');
const { groupOf, inGroup, prefix, both, groupOfReq } = require('../groups');
const { monthly, revenueOf, allocateCosts, brl } = require('../finance');

const PERIODS = ['mensal', 'anual'];
const CATEGORIES = ['vps', 'domínio', 'api', 'outro'];
const HOSTINGER = 'https://developers.hostinger.com';

// "1.067,88", "1067,88" ou "1067.88" -> centavos. null se inválido.
function parseCents(v) {
  const s = String(v || '').trim().replace(/\s|R\$/g, '');
  const norm = /,\d{1,2}$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  const n = Number(norm);
  return Number.isFinite(n) && n >= 0 && n < 1e8 ? Math.round(n * 100) : null;
}

// shortcut: cache em memória de 1h; zera se o contêiner reiniciar, o que é aceitável para dados de cobrança.
let hostingerCache = { at: 0, data: null };
async function hostinger(token) {
  if (!token) return null;
  if (Date.now() - hostingerCache.at < 3600_000 && hostingerCache.data) return hostingerCache.data;
  const get = async (path) => {
    const r = await fetch(HOSTINGER + path, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new Error(`Hostinger ${path}: HTTP ${r.status}`);
    return r.json();
  };
  try {
    const [subscriptions, domains] = await Promise.all([get('/api/billing/v1/subscriptions'), get('/api/domains/v1/portfolio')]);
    hostingerCache = { at: Date.now(), data: { subscriptions, domains } };
  } catch (e) {
    return { error: e.message };
  }
  return hostingerCache.data;
}

module.exports = (app, ctx) => {
  const { db, apps, views, requireLogin, form, audit } = ctx;
  const { esc } = views;
  const validAppIds = new Set(['geral', 'vps:A', 'vps:B', ...apps.map((a) => a.id)]);
  const appName = (id) => (id === 'geral' ? 'Geral (não rateado)' : id.startsWith('vps:') ? `VPS ${id.slice(4)} (rateado)` : apps.find((a) => a.id === id)?.name || id);
  // Custos gerais e de VPS (valor cheio) ficam em Startups; cada painel soma só a sua parte do rateio.
  const costGroup = (id) => groupOf(apps.find((a) => a.id === id));
  const appOptions = (group, selected) => [...validAppIds].filter((id) => costGroup(id) === group).map((id) => `<option value="${esc(id)}"${id === selected ? ' selected' : ''}>${esc(appName(id))}</option>`).join('');
  const opts = (list, selected) => list.map((v) => `<option${v === selected ? ' selected' : ''}>${v}</option>`).join('');

  function readCost(body, group) {
    const c = { app_id: body.app_id, description: String(body.description || '').trim().slice(0, 200), amount_cents: parseCents(body.amount), period: body.period, category: body.category };
    const ok = validAppIds.has(c.app_id) && costGroup(c.app_id) === group && c.description && c.amount_cents !== null && PERIODS.includes(c.period) && CATEGORIES.includes(c.category);
    return ok ? c : null;
  }

  app.get(both('/financeiro'), requireLogin, async (req, res) => {
    const group = groupOfReq(req);
    const groupApps = inGroup(apps, group);
    const base = `${prefix(group)}/financeiro`;
    const connected = connector.appsWithConnector(groupApps);
    const revenue = {};
    await Promise.all(connected.map(async (a) => {
      try { revenue[a.id] = revenueOf((await connector.call(a, 'GET', '/billing/subscriptions')).subscriptions); }
      catch (e) { revenue[a.id] = { error: e.status === 404 || e.status === 400 ? 'app não cobra' : e.message }; }
    }));
    const costs = db.prepare('SELECT * FROM costs ORDER BY app_id, description').all();
    const { reports } = ctx.loadState();
    const { perApp, general: allGeneral } = allocateCosts(costs, apps, reports); // rateio sobre todos os apps da VPS
    const general = group === 'startups' ? allGeneral : 0;
    const totalRevenue = Object.values(revenue).reduce((s, r) => s + (r.mrr_cents || 0), 0);
    const totalCost = groupApps.reduce((s, a) => s + perApp[a.id], 0) + general;
    const h = group === 'startups' ? await hostinger(process.env.HOSTINGER_API_TOKEN) : null;

    const rows = groupApps.map((a) => {
      const r = revenue[a.id];
      const rev = r && !r.error ? r.mrr_cents : 0;
      const margin = rev - perApp[a.id];
      const revCell = !r ? '<span class="muted">sem conector</span>' : r.error ? `<span class="warning">${esc(r.error)}</span>` : brl(r.mrr_cents);
      return { a, margin, html: `<tr><td><a href="/apps/${esc(a.id)}">${esc(a.name)}</a><br><span class="tag">${esc(a.tipo)}</span></td><td>${revCell}</td>
<td>${r && !r.error ? `${r.active} ativos${r.past_due ? ` · <span class="critical">${r.past_due} inadimplentes</span>` : ''}${r.trialing ? ` · ${r.trialing} em teste` : ''}` : '—'}</td>
<td>${brl(perApp[a.id])}</td><td class="${margin < 0 ? 'critical' : 'ok'}">${brl(margin)}</td></tr>` };
    }).sort((x, y) => x.margin - y.margin).map((x) => x.html).join('');

    const costRows = costs.filter((c) => costGroup(c.app_id) === group).map((c) => `<tr><td colspan="6"><form method="post" action="${base}/custos/${c.id}" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin:0">
<select name="app_id" aria-label="App">${appOptions(group, c.app_id)}</select>
<input name="description" value="${esc(c.description)}" aria-label="Descrição" style="flex:2;min-width:160px">
<input name="amount" value="${(c.amount_cents / 100).toFixed(2).replace('.', ',')}" aria-label="Valor em reais" style="width:110px">
<select name="period" aria-label="Periodicidade">${opts(PERIODS, c.period)}</select><select name="category" aria-label="Categoria">${opts(CATEGORIES, c.category)}</select>
<span class="muted">${brl(monthly(c.amount_cents, c.period))}/mês</span>
<button style="margin:0">Salvar</button><button style="margin:0;background:none;color:var(--crit);border:1px solid var(--line)" formaction="${base}/custos/${c.id}/remover">Remover</button></form></td></tr>`).join('');

    const newCost = (pre = {}) => `<form method="post" action="${base}/custos" style="display:flex;gap:6px;flex-wrap:wrap;align-items:end;margin:0">
<label style="margin:0">App<br><select name="app_id">${appOptions(group, pre.app_id || 'geral')}</select></label>
<label style="margin:0;flex:2;min-width:160px">Descrição<br><input name="description" value="${esc(pre.description || '')}" required></label>
<label style="margin:0">Valor (R$)<br><input name="amount" value="${esc(pre.amount || '')}" required style="width:110px"></label>
<label style="margin:0">Período<br><select name="period">${opts(PERIODS, pre.period || 'mensal')}</select></label>
<label style="margin:0">Categoria<br><select name="category">${opts(CATEGORIES, pre.category || 'outro')}</select></label>
<button style="margin:0">${pre.description ? 'Importar' : 'Adicionar'}</button></form>`;

    let hostingerHtml;
    if (!h) hostingerHtml = '<p class="muted">Integração desligada. Para ligar: crie um token em hPanel → Perfil → API, salve no secret <code>HOSTINGER_API_TOKEN</code> do repositório fuse-control e faça um novo deploy.</p>';
    else if (h.error) hostingerHtml = `<p class="critical">${esc(h.error)}</p>`;
    else {
      const now = Date.now();
      const soon = (h.domains || []).filter((d) => d.domain && d.expires_at && Date.parse(d.expires_at) - now < 30 * 86_400_000)
        .sort((x, y) => Date.parse(x.expires_at) - Date.parse(y.expires_at));
      const vps = (h.subscriptions || []).filter((s) => /^KVM/i.test(s.name) && s.status === 'active');
      const period = (s) => (s.billing_period_unit === 'year' ? 'anual' : 'mensal');
      hostingerHtml = `<h3>Domínios a vencer em 30 dias (${soon.length})</h3>${soon.length ? `<table><tr><th>Domínio</th><th>Vence</th><th>Status</th></tr>${soon.map((d) => {
        const days = Math.floor((Date.parse(d.expires_at) - now) / 86_400_000);
        return `<tr><td>${esc(d.domain)}</td><td class="${days < 7 ? 'critical' : 'warning'}">${days < 0 ? `vencido há ${-days} d` : `${days} dias`}</td><td>${esc(d.status)}</td></tr>`;
      }).join('')}</table>` : '<p class="ok">Nenhum.</p>'}
<h3>VPS na Hostinger (sugestão de custo)</h3>${vps.map((s) => `<div class="card" style="margin-bottom:8px"><b>${esc(s.name)}</b> · ${brl(s.renewal_price)} ${period(s)} · renova ${esc((s.next_billing_at || '').slice(0, 10))}
${newCost({ app_id: 'vps:A', description: `Hostinger ${s.name}`, amount: (s.renewal_price / 100).toFixed(2).replace('.', ','), period: period(s), category: 'vps' })}</div>`).join('') || '<p class="muted">Nenhuma VPS ativa.</p>'}
<p class="muted">Escolha a VPS certa no campo App antes de importar (KVM 2 = 2 vCPU, KVM 4 = 4 vCPU).</p>`;
    }

    res.send(views.page('Financeiro · Fuse Control', `${views.header('/financeiro', group)}<main>
<div class="grid" style="margin-top:20px"><div class="card"><div class="kv"><span>Receita recorrente mensal</span><b>${brl(totalRevenue)}</b></div></div>
<div class="card"><div class="kv"><span>Custo mensal</span><b>${brl(totalCost)}</b></div></div>
<div class="card"><div class="kv"><span>Margem mensal</span><b class="${totalRevenue - totalCost < 0 ? 'critical' : 'ok'}">${brl(totalRevenue - totalCost)}</b></div></div></div>
<h2>Por aplicação (${connected.length} com conector)</h2>
<table><tr><th>App</th><th>Receita mensal</th><th>Assinantes</th><th>Custo mensal</th><th>Margem</th></tr>${rows}</table>
${general ? `<p class="muted">Custos gerais não rateados: ${brl(general)}/mês.</p>` : ''}
<h2>Custos</h2><p class="muted">Custos em "VPS A/B (rateado)" são divididos entre os apps da VPS (startups e clientes) pelo número de contêineres de cada um; este painel soma só a parte dele.${group === 'clientes' ? ' Esses custos são cadastrados no painel Startups.' : ''}</p>
${costRows ? `<table>${costRows}</table>` : '<p class="muted">Nenhum custo cadastrado.</p>'}
<div class="card" style="margin-top:12px">${newCost()}</div>
${group === 'startups' ? `<h2>Hostinger</h2>${hostingerHtml}` : ''}
</main>`));
  });

  app.post(both('/financeiro/custos'), requireLogin, form, (req, res) => {
    const group = groupOfReq(req);
    const base = `${prefix(group)}/financeiro`;
    const c = readCost(req.body, group);
    if (!c) return res.status(400).send(views.page('Erro', `${views.header('/financeiro', group)}<main><p class="critical">Custo inválido: confira valor, período e categoria.</p><p><a href="${base}">Voltar</a></p></main>`));
    const id = db.prepare('INSERT INTO costs (app_id, description, amount_cents, period, category) VALUES (@app_id, @description, @amount_cents, @period, @category)').run(c).lastInsertRowid;
    audit({ action: 'custo.criar', appId: c.app_id, target: String(id), detail: c });
    res.redirect(base);
  });

  app.post(both('/financeiro/custos/:id'), requireLogin, form, (req, res) => {
    const before = db.prepare('SELECT * FROM costs WHERE id = ?').get(req.params.id);
    const group = groupOfReq(req);
    const c = readCost(req.body, group);
    if (!before || costGroup(before.app_id) !== group || !c) return res.status(400).send('Custo inválido');
    db.prepare('UPDATE costs SET app_id=@app_id, description=@description, amount_cents=@amount_cents, period=@period, category=@category WHERE id=@id').run({ ...c, id: before.id });
    audit({ action: 'custo.editar', appId: c.app_id, target: String(before.id), detail: { antes: before, depois: c } });
    res.redirect(`${prefix(groupOfReq(req))}/financeiro`);
  });

  app.post(both('/financeiro/custos/:id/remover'), requireLogin, (req, res) => {
    const before = db.prepare('SELECT * FROM costs WHERE id = ?').get(req.params.id);
    if (!before || costGroup(before.app_id) !== groupOfReq(req)) return res.status(404).send('Custo não encontrado');
    db.prepare('DELETE FROM costs WHERE id = ?').run(before.id);
    audit({ action: 'custo.remover', appId: before.app_id, target: String(before.id), detail: before });
    res.redirect(`${prefix(groupOfReq(req))}/financeiro`);
  });
};

module.exports.parseCents = parseCents;
