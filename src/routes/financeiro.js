const connector = require('../connector');
const { groupOf, inGroup, prefix, both, groupOfReq } = require('../groups');
const { monthly, revenueOf, oneTime, allocateCosts, brl } = require('../finance');
const pulse = require('../pulse');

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
  const { esc, icon, appLogo, plural } = views;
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
    const numbers = pulse.read(db, groupApps).byApp;
    const avulso = (a) => oneTime(numbers[a.id]?.rev30, revenue[a.id]?.mrr_cents);
    const totalMrr = Object.values(revenue).reduce((s, r) => s + (r.mrr_cents || 0), 0);
    const totalAvulso = groupApps.reduce((s, a) => s + avulso(a), 0);
    const totalRevenue = totalMrr + totalAvulso;
    const totalCost = groupApps.reduce((s, a) => s + perApp[a.id], 0) + general;
    const h = group === 'startups' ? await hostinger(process.env.HOSTINGER_API_TOKEN) : null;

    const icons = ctx.loadState().icons;
    const rows = groupApps.map((a) => {
      const r = revenue[a.id];
      const extra = avulso(a), paying = numbers[a.id]?.paying || 0;
      const rev = (r && !r.error ? r.mrr_cents : 0) + extra;
      const margin = rev - perApp[a.id];
      const revCell = extra ? `${brl(extra)} <small class="muted">em vendas avulsas</small>` : !r ? '<span class="muted">não ligado</span>' : r.error ? `<span class="warning">${esc(r.error)}</span>` : brl(r.mrr_cents);
      return { a, rev, margin, html: `<tr><td><span class="id">${appLogo(a, icons, 'sm')}<a href="/apps/${esc(a.id)}">${esc(a.name)}</a></span></td><td class="n" data-l="Receita">${revCell}</td>
<td data-l="Assinantes">${r && !r.error ? `${plural(r.active, 'ativo', 'ativos')}${r.past_due ? `, <span class="critical">${plural(r.past_due, 'inadimplente', 'inadimplentes')}</span>` : ''}${r.trialing ? `, ${r.trialing} em teste` : ''}` : '—'}${paying && !(r?.active) ? ` <small class="muted">${plural(paying, 'pagante', 'pagantes')}${extra ? '' : ', valor não informado pelo app'}</small>` : ''}</td>
<td class="n" data-l="Custo">${brl(perApp[a.id])}</td><td class="n ${margin < 0 ? 'critical' : margin > 0 ? 'ok' : ''}" data-l="Margem">${brl(margin)}</td></tr>` };
    }).sort((x, y) => y.rev - x.rev || x.margin - y.margin || x.a.name.localeCompare(y.a.name)).map((x) => x.html).join('');

    const field = (label, control, cls = '') => `<label class="${cls}">${label}${control}</label>`;
    const costFields = (c) => `${field('De quem', `<select name="app_id">${appOptions(group, c.app_id)}</select>`)}${field('Descrição', `<input name="description" value="${esc(c.description)}" required>`, 'wide')}
${field('Valor (R$)', `<input name="amount" value="${esc(c.amount)}" inputmode="decimal" placeholder="49,90" required>`)}${field('Cobrança', `<select name="period">${opts(PERIODS, c.period)}</select>`)}${field('Categoria', `<select name="category">${opts(CATEGORIES, c.category)}</select>`)}`;
    const reais = (cents) => (cents / 100).toFixed(2).replace('.', ',');
    const costRows = costs.filter((c) => costGroup(c.app_id) === group).map((c) => `<details class="fold"><summary>${esc(c.description)} <span class="muted" style="font-weight:400">${esc(appName(c.app_id))}, ${brl(monthly(c.amount_cents, c.period))} por mês</span></summary>
<div><form class="fields" method="post" action="${base}/custos/${c.id}">${costFields({ ...c, amount: reais(c.amount_cents) })}
<button>Salvar</button><button class="danger" formaction="${base}/custos/${c.id}/remover" formnovalidate>Remover</button></form></div></details>`).join('');

    const newCost = (pre = {}) => `<form class="fields" method="post" action="${base}/custos">${costFields({ app_id: groupApps[0]?.id, description: '', amount: '', period: 'mensal', category: 'outro', ...(group === 'startups' ? { app_id: 'geral' } : {}), ...pre })}
<button>${icon('plus')}Adicionar</button></form>`;

    // Os gastos que quase sempre existem: só falta digitar o valor. Some da lista quando já houver um parecido.
    const comuns = group !== 'startups' ? [] : [
      ['Servidor A', 'vps:A', 'vps', (c) => c.app_id === 'vps:A'], ['Servidor B', 'vps:B', 'vps', (c) => c.app_id === 'vps:B'],
      ['Domínios', 'geral', 'domínio', (c) => c.category === 'domínio'], ['Inteligência artificial', 'geral', 'api', (c) => c.category === 'api'],
    ].filter(([, , , tem]) => !costs.some(tem));
    const atalhos = comuns.length ? `<div class="card"><h3>Só falta o valor</h3><p class="muted">Digite quanto paga e salve. Dá também para falar com o Fuseco: "o servidor A custa 100 reais por mês".</p>${comuns.map(([nome, id, cat]) => `<form class="fields" method="post" action="${base}/custos"><input type="hidden" name="app_id" value="${id}"><input type="hidden" name="category" value="${cat}"><input type="hidden" name="description" value="${nome}">
${field(`${nome} (R$)`, '<input name="amount" inputmode="decimal" placeholder="49,90" required>')}${field('Cobrança', `<select name="period">${opts(PERIODS, 'mensal')}</select>`)}<button>Salvar</button></form>`).join('')}</div>` : '';

    let hostingerHtml;
    if (!h) hostingerHtml = `<div class="card calm"><span class="sign">${icon('plug')}</span><div><h3>Hostinger não ligada</h3><p class="muted">Com a chave de API da Hostinger, as VPS e os vencimentos de domínio entram aqui sozinhos. </p><a class="btn small" href="/chaves#HOSTINGER_API_TOKEN">Colar a chave</a></div></div>`;
    else if (h.error) hostingerHtml = `<p class="notice critical">${esc(h.error)}</p>`;
    else {
      const now = Date.now();
      const soon = (h.domains || []).filter((d) => d.domain && d.expires_at && Date.parse(d.expires_at) - now < 30 * 86_400_000)
        .sort((x, y) => Date.parse(x.expires_at) - Date.parse(y.expires_at));
      const vps = (h.subscriptions || []).filter((s) => /^KVM/i.test(s.name) && s.status === 'active');
      const period = (s) => (s.billing_period_unit === 'year' ? 'anual' : 'mensal');
      hostingerHtml = `${soon.length ? `<div class="table"><table><tr><th>Domínio vencendo</th><th>Quando</th></tr>${soon.map((d) => {
        const days = Math.floor((Date.parse(d.expires_at) - now) / 86_400_000);
        return `<tr><td>${esc(d.domain)}</td><td class="${days < 7 ? 'critical' : 'warning'}">${days < 0 ? `venceu há ${plural(-days, 'dia', 'dias')}` : `em ${plural(days, 'dia', 'dias')}`}</td></tr>`;
      }).join('')}</table></div>` : '<p class="muted">Nenhum domínio vence nos próximos 30 dias.</p>'}
${vps.map((s) => `<details class="fold" style="margin-top:10px"><summary>${esc(s.name)} <span class="muted" style="font-weight:400">${brl(s.renewal_price)} ${period(s)}, renova em ${esc((s.next_billing_at || '').slice(0, 10).split('-').reverse().join('/'))}</span></summary><div><p class="muted" style="margin-bottom:10px">Adicione como custo. KVM 2 é a VPS de 2 processadores; KVM 4, a de 4.</p>
${newCost({ app_id: 'vps:A', description: `Hostinger ${s.name}`, amount: reais(s.renewal_price), period: period(s), category: 'vps' })}</div></details>`).join('')}`;
    }

    const margin = totalRevenue - totalCost;
    res.send(views.page('Financeiro, Fuse Control', `${views.header('/financeiro', group)}<main>
<div class="head"><div><h1>Financeiro</h1><p>Quanto entra, quanto custa e o que sobra por mês.</p></div></div>
<div class="stats"><div class="card"><span>Mensalidades</span><b>${brl(totalMrr)}</b></div><div class="card"><span>Vendas avulsas em 30 dias</span><b>${brl(totalAvulso)}</b></div><div class="card"><span>Custo mensal</span><b>${brl(totalCost)}</b></div>
<div class="card"><span>Margem mensal</span><b class="${margin < 0 ? 'critical' : margin > 0 ? 'ok' : ''}">${brl(margin)}</b></div></div>
<section><div class="sec-head"><h2>Custos</h2><span>${general ? `${brl(general)} por mês em custos gerais` : ''}</span></div>
<div style="display:grid;gap:10px">${costRows || `<p class="muted">Nenhum custo cadastrado. Comece pelas VPS${group === 'clientes' ? ', no painel Startups' : ''}.</p>`}
${atalhos}<div class="card"><h3>Outro custo</h3>${newCost()}<p class="muted">O custo de uma VPS é dividido entre os apps que rodam nela, conforme os contêineres de cada um.</p></div></div></section>
<section><div class="sec-head"><h2>Por app</h2><span>${connected.length} de ${groupApps.length} enviam receita</span></div>
<div class="table"><table class="stack"><tr><th>App</th><th class="n">Receita do mês</th><th>Assinantes</th><th class="n">Custo mensal</th><th class="n">Margem</th></tr>${rows}</table></div></section>
${group === 'startups' ? `<section><div class="sec-head"><h2>Hostinger</h2></div>${hostingerHtml}</section>` : ''}
</main>`));
  });

  app.post(both('/financeiro/custos'), requireLogin, form, (req, res) => {
    const group = groupOfReq(req);
    const base = `${prefix(group)}/financeiro`;
    const c = readCost(req.body, group);
    if (!c) return res.status(400).send(views.page('Custo inválido', `${views.header('/financeiro', group)}<main><p class="notice critical">Custo inválido: confira o valor, a cobrança e a categoria.</p><p><a class="btn ghost" href="${base}">Voltar ao Financeiro</a></p></main>`));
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
Object.assign(module.exports, { PERIODS, CATEGORIES });
