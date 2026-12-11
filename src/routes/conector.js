// Áreas que dependem do conector Fuse Admin v1: Usuários, Métricas e Auditoria.
const connector = require('../connector');
const { GROUPS, groupOf, inGroup, prefix, both, groupOfReq } = require('../groups');

const ACTIONS = {
  approve: 'Aprovar', block: 'Bloquear', unblock: 'Desbloquear', set_plan: 'Trocar plano', reset_access: 'Resetar acesso',
};
const STATUS_CLASS = { active: 'ok', pending: 'warning', blocked: 'critical' };
const brl = (cents) => (Number(cents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = (n) => Number(n || 0).toLocaleString('pt-BR');

module.exports = (app, ctx) => {
  const { views, requireLogin, form, apps, db, audit } = ctx;
  const { esc, page, header } = views;
  const appById = (id) => apps.find((a) => a.id === id);
  const actor = () => db.prepare('SELECT email FROM admin WHERE id = 1').get()?.email || 'admin';

  // Roda fn(app) em todos os apps conectados do grupo que têm a feature; erro de um app não derruba os outros.
  async function fanOut(group, feature, fn) {
    const list = connector.appsWithConnector(inGroup(apps, group));
    return Promise.all(list.map(async (a) => {
      try {
        const caps = await connector.capabilities(a);
        if (!caps.features?.includes(feature)) return { app: a, skipped: true };
        return { app: a, data: await fn(a) };
      } catch (e) {
        return { app: a, error: e.message };
      }
    }));
  }

  const errorList = (results) => {
    const errs = results.filter((r) => r.error);
    return errs.length
      ? `<ul class="alerts">${errs.map((r) => `<li class="warning">${esc(r.app.name)}: ${esc(r.error)}</li>`).join('')}</ul>`
      : '';
  };

  const noConnector = () => `<p class="muted">Nenhum app conectado ainda. Para conectar, implemente o contrato descrito em
<code>docs/fuse-admin-v1.md</code> no app, preencha <code>"connector"</code> no <code>apps.json</code> e crie o secret <code>FUSE_KEY_&lt;APP&gt;</code>.</p>`;

  const userRows = (rows) => rows.length
    ? `<table><tr><th>App</th><th>Nome</th><th>E-mail</th><th>Telefone</th><th>Plano</th><th>Status</th><th>Desde</th></tr>${rows.map(({ app: a, u }) => `<tr>
<td>${esc(a.name)}</td><td><a href="${prefix(groupOf(a))}/usuarios/${esc(a.id)}/${encodeURIComponent(u.id)}">${esc(u.name || '(sem nome)')}</a></td><td>${esc(u.email)}</td>
<td>${esc(u.phone || '—')}</td><td>${esc(u.plan || '—')}</td><td class="${STATUS_CLASS[u.status] || ''}">${esc(u.status)}</td>
<td class="muted">${u.created_at ? views.fmtDate(Date.parse(u.created_at)) : '—'}</td></tr>`).join('')}</table>`
    : '';

  // ---------- Usuários ----------
  app.get(both('/usuarios'), requireLogin, async (req, res) => {
    const group = groupOfReq(req);
    const groupApps = inGroup(apps, group);
    const q = String(req.query.q || '').trim().slice(0, 100);
    const connected = connector.appsWithConnector(groupApps);
    let searchHtml = '';
    if (q) {
      const results = await fanOut(group, 'users', (a) => connector.call(a, 'GET', `/users?q=${encodeURIComponent(q)}&per_page=20`));
      const rows = results.flatMap((r) => (r.data?.users || []).map((u) => ({ app: r.app, u })));
      searchHtml = `<h2>Resultado para “${esc(q)}” (${rows.length})</h2>${userRows(rows) || '<p class="muted">Ninguém encontrado.</p>'}${errorList(results)}`;
    }
    const pending = connected.length ? await fanOut(group, 'pending', (a) => connector.call(a, 'GET', '/users/pending')) : [];
    const pendingRows = pending.flatMap((r) => (r.data?.users || []).map((u) => ({ app: r.app, u })));
    res.send(page('Usuários · Fuse Control', `${header('/usuarios', group)}<main>
<h2>Buscar em todos os apps</h2>
<form method="get" action="${prefix(group)}/usuarios" style="display:flex;gap:8px;max-width:560px">
<label for="q" class="muted" style="position:absolute;left:-9999px">E-mail, telefone ou nome</label>
<input id="q" name="q" value="${esc(q)}" placeholder="E-mail, telefone ou nome" required><button style="margin:0">Buscar</button></form>
<p class="muted">${connected.length} de ${groupApps.length} apps conectados.</p>
${connected.length ? '' : noConnector()}${searchHtml}
<h2>Aguardando aprovação (${pendingRows.length})</h2>${userRows(pendingRows) || '<p class="muted">Nenhum cadastro pendente.</p>'}${errorList(pending)}
</main>`));
  });

  async function userPage(req, res, { status = 200, error = null, ok = null } = {}) {
    const a = appById(req.params.appId);
    if (!a || groupOf(a) !== groupOfReq(req)) return res.status(404).send('App não encontrado');
    let user, extra, caps, loadError;
    try {
      caps = await connector.capabilities(a);
      ({ user, extra } = await connector.call(a, 'GET', `/users/${encodeURIComponent(req.params.userId)}`));
    } catch (e) {
      loadError = e.message;
    }
    const home = `${prefix(groupOf(a))}/usuarios`;
    const base = `${home}/${esc(a.id)}/${encodeURIComponent(req.params.userId)}`;
    const actionsHtml = user && caps?.features?.includes('actions')
      ? Object.entries(ACTIONS).map(([key, label]) => `<form method="post" action="${base}/acao" class="card" style="margin:0">
<h3>${label}</h3><input type="hidden" name="action" value="${key}">
${key === 'set_plan' ? `<label for="plan-${key}">Novo plano</label><input id="plan-${key}" name="plan" required>` : ''}
<label for="reason-${key}">Motivo</label><input id="reason-${key}" name="reason" required maxlength="300">
<label style="font-weight:400"><input type="checkbox" name="confirm" value="sim" required style="width:auto"> Confirmo ${label.toLowerCase()} ${esc(user.email || user.name)} em ${esc(a.name)}</label>
<button>${label}</button></form>`).join('')
      : '<p class="muted">Este app não aceita ações pelo painel.</p>';
    res.status(status).send(page(`${user?.name || 'Usuário'} · Fuse Control`, `${header('/usuarios', groupOf(a))}<main>
<p><a href="${home}">← Usuários</a></p>
${ok ? `<p class="ok" role="status">${esc(ok)}</p>` : ''}${error ? `<p class="err" role="alert">${esc(error)}</p>` : ''}
${loadError ? `<p class="err" role="alert">Não foi possível carregar: ${esc(loadError)}</p>` : `
<h2 style="font-size:20px">${esc(user.name || '(sem nome)')} <span class="tag">${esc(a.name)}</span></h2>
<div class="grid"><div class="card">
<div class="kv"><span>E-mail</span><b>${esc(user.email)}</b></div><div class="kv"><span>Telefone</span><b>${esc(user.phone || '—')}</b></div>
<div class="kv"><span>Plano</span><b>${esc(user.plan || '—')}</b></div><div class="kv"><span>Status</span><b class="${STATUS_CLASS[user.status] || ''}">${esc(user.status)}</b></div>
<div class="kv"><span>Cadastro</span><b>${user.created_at ? views.fmtDate(Date.parse(user.created_at)) : '—'}</b></div>
${Object.entries(extra || {}).map(([k, v]) => `<div class="kv"><span>${esc(k)}</span><b>${esc(typeof v === 'object' ? JSON.stringify(v) : v)}</b></div>`).join('')}
</div></div>
<h2>Ações</h2><div class="grid">${actionsHtml}</div>`}
</main>`));
  }

  app.get(both('/usuarios/:appId/:userId'), requireLogin, (req, res) => userPage(req, res));

  app.post(both('/usuarios/:appId/:userId/acao'), requireLogin, form, async (req, res) => {
    const a = appById(req.params.appId);
    if (!a || groupOf(a) !== groupOfReq(req)) return res.status(404).send('App não encontrado');
    const { action, plan, reason, confirm } = req.body;
    if (!ACTIONS[action]) return userPage(req, res, { status: 400, error: 'Ação desconhecida.' });
    if (!String(reason || '').trim()) return userPage(req, res, { status: 400, error: 'Informe o motivo.' });
    if (confirm !== 'sim') return userPage(req, res, { status: 400, error: 'Marque a confirmação.' });
    if (action === 'set_plan' && !String(plan || '').trim()) return userPage(req, res, { status: 400, error: 'Informe o novo plano.' });
    const userId = req.params.userId;
    const body = { action, reason: String(reason).trim(), actor: actor(), ...(action === 'set_plan' ? { plan: String(plan).trim() } : {}) };
    try {
      await connector.call(a, 'POST', `/users/${encodeURIComponent(userId)}/actions`, body);
      audit({ actor: body.actor, action: `user.${action}`, appId: a.id, target: userId, reason: body.reason, detail: { ok: true, plan: body.plan } });
      return userPage(req, res, { ok: `${ACTIONS[action]}: feito.` });
    } catch (e) {
      audit({ actor: body.actor, action: `user.${action}`, appId: a.id, target: userId, reason: body.reason, detail: { ok: false, error: e.message } });
      return userPage(req, res, { status: 502, error: `${ACTIONS[action]} falhou: ${e.message}` });
    }
  });

  // ---------- Métricas ----------
  app.get(both('/metricas'), requireLogin, async (req, res) => {
    const group = groupOfReq(req);
    const iso = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
    const to = new Date().toISOString();
    const results = await fanOut(group, 'metrics', async (a) => {
      const [d7, d30] = await Promise.all([7, 30].map((d) => connector.call(a, 'GET', `/metrics/summary?from=${iso(d)}&to=${to}`)));
      return { d7, d30 };
    });
    const byId = Object.fromEntries(results.map((r) => [r.app.id, r]));
    const total = { s7: 0, s30: 0, dau: 0, mau: 0, paying: 0, rev: 0 };
    const rows = inGroup(apps, group).map((a) => {
      const r = byId[a.id];
      if (!r) return `<tr><td>${esc(a.name)}</td><td colspan="6" class="muted">sem conector</td></tr>`;
      if (r.error) return `<tr><td>${esc(a.name)}</td><td colspan="6" class="critical">${esc(r.error)}</td></tr>`;
      if (r.skipped) return `<tr><td>${esc(a.name)}</td><td colspan="6" class="muted">não envia métricas</td></tr>`;
      const { d7, d30 } = r.data;
      total.s7 += d7.signups || 0; total.s30 += d30.signups || 0; total.dau += d30.active_daily || 0;
      total.mau += d30.active_monthly || 0; total.paying += d30.paying || 0; total.rev += d30.revenue_cents || 0;
      return `<tr><td><a href="/apps/${esc(a.id)}">${esc(a.name)}</a></td><td>${num(d7.signups)}</td><td>${num(d30.signups)}</td>
<td>${num(d30.active_daily)}</td><td>${num(d30.active_monthly)}</td><td>${num(d30.paying)}</td><td>${brl(d30.revenue_cents)}</td></tr>`;
    }).join('');
    res.send(page('Métricas · Fuse Control', `${header('/metricas', group)}<main>
<h2>Métricas por app</h2>${results.length ? '' : noConnector()}
<table><tr><th>App</th><th>Cadastros 7 dias</th><th>Cadastros 30 dias</th><th>Ativos no dia</th><th>Ativos no mês</th><th>Pagantes</th><th>Receita 30 dias</th></tr>
${rows}<tr><td><b>Total</b></td><td><b>${num(total.s7)}</b></td><td><b>${num(total.s30)}</b></td><td><b>${num(total.dau)}</b></td>
<td><b>${num(total.mau)}</b></td><td><b>${num(total.paying)}</b></td><td><b>${brl(total.rev)}</b></td></tr></table>
<p class="muted">Ativos são somados entre apps: a mesma pessoa em dois apps conta duas vezes.</p>
</main>`));
  });

  // ---------- Auditoria ----------
  app.get('/auditoria', requireLogin, (req, res) => {
    const PER = 50;
    const pageNo = Math.max(1, Number(req.query.page) || 1);
    const appF = String(req.query.app || '');
    const actF = String(req.query.action || '');
    const groupF = GROUPS.includes(req.query.grupo) ? req.query.grupo : '';
    const where = [];
    const args = [];
    if (appF) { where.push('app_id = ?'); args.push(appF); }
    if (actF) { where.push('action = ?'); args.push(actF); }
    if (groupF) {
      // Linhas da esteira não têm app_id: o alvo é o repositório.
      const ids = inGroup(apps, 'clientes').map((a) => a.id);
      const isClient = `(COALESCE(app_id, '') IN (${ids.map(() => '?').join(',')}) OR (action LIKE 'esteira.%' AND COALESCE(target, '') IN (SELECT repo FROM pipeline WHERE tipo = 'cliente')))`;
      where.push(groupF === 'clientes' ? isClient : `NOT ${isClient}`);
      args.push(...ids);
    }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = db.prepare(`SELECT COUNT(*) n FROM audit ${w}`).get(...args).n;
    const rows = db.prepare(`SELECT * FROM audit ${w} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args, PER, (pageNo - 1) * PER);
    const actions = db.prepare('SELECT DISTINCT action FROM audit ORDER BY action').all().map((r) => r.action);
    const opt = (val, label, cur) => `<option value="${esc(val)}"${val === cur ? ' selected' : ''}>${esc(label)}</option>`;
    const qs = (p) => `?${new URLSearchParams({ grupo: groupF, app: appF, action: actF, page: String(p) })}`;
    const pages = Math.max(1, Math.ceil(total / PER));
    res.send(page('Auditoria · Fuse Control', `${header('/auditoria', groupF || 'startups')}<main>
<h2>Auditoria (${num(total)})</h2>
<form method="get" action="/auditoria" style="display:flex;gap:8px;align-items:end;flex-wrap:wrap;max-width:640px">
<div><label for="grupo">Grupo</label><select id="grupo" name="grupo">${opt('', 'Todos', groupF)}${opt('startups', 'Startups', groupF)}${opt('clientes', 'Clientes', groupF)}</select></div>
<div><label for="app">App</label><select id="app" name="app">${opt('', 'Todos', appF)}${apps.map((a) => opt(a.id, a.name, appF)).join('')}</select></div>
<div><label for="action">Ação</label><select id="action" name="action">${opt('', 'Todas', actF)}${actions.map((x) => opt(x, x, actF)).join('')}</select></div>
<button style="margin:0">Filtrar</button></form>
${rows.length ? `<table style="margin-top:12px"><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>App</th><th>Alvo</th><th>Motivo</th><th>Detalhe</th></tr>
${rows.map((r) => `<tr><td>${views.fmtDate(r.at)}</td><td>${esc(r.actor)}</td><td>${esc(r.action)}</td><td>${esc(appById(r.app_id)?.name || r.app_id || '—')}</td>
<td>${esc(r.target || '—')}</td><td>${esc(r.reason || '—')}</td><td class="muted"><code>${esc(r.detail || '')}</code></td></tr>`).join('')}</table>` : '<p class="muted">Nada registrado ainda.</p>'}
<p>${pageNo > 1 ? `<a href="${qs(pageNo - 1)}">← Anterior</a> ` : ''}<span class="muted">Página ${pageNo} de ${pages}</span>${pageNo < pages ? ` <a href="${qs(pageNo + 1)}">Próxima →</a>` : ''}</p>
</main>`));
  });
};
