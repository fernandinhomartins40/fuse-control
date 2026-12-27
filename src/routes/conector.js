// Áreas que dependem do conector Fuse Admin v1: Usuários, Métricas e Auditoria.
const connector = require('../connector');
const { GROUPS, groupOf, inGroup, prefix, both, groupOfReq } = require('../groups');

const ACTIONS = {
  approve: 'Aprovar', block: 'Bloquear', unblock: 'Desbloquear', set_plan: 'Trocar plano', reset_access: 'Resetar acesso',
};
// Ações que fazem sentido em cada situação do usuário.
const ACTIONS_FOR = { pending: ['approve', 'block'], active: ['set_plan', 'reset_access', 'block'], blocked: ['unblock', 'reset_access'] };
const ACTION_HELP = {
  approve: 'Libera o acesso desta pessoa.', block: 'A pessoa deixa de conseguir entrar no app.', unblock: 'A pessoa volta a conseguir entrar.',
  set_plan: 'Muda o plano desta pessoa no app.', reset_access: 'Encerra o acesso atual para a pessoa entrar de novo.',
};
const STATUS = { active: ['ok', 'Ativo'], pending: ['warning', 'Aguardando'], blocked: ['critical', 'Bloqueado'] };
const AUDIT_LABEL = {
  'user.approve': 'Aprovou usuário', 'user.block': 'Bloqueou usuário', 'user.unblock': 'Desbloqueou usuário', 'user.set_plan': 'Trocou plano', 'user.reset_access': 'Resetou acesso',
  'dominio.adicionar': 'Adicionou domínio', 'dominio.editar': 'Editou domínio', 'dominio.remover': 'Removeu domínio', 'chave.salvar': 'Salvou chave', 'chave.remover': 'Removeu chave',
  'fusai.ia.chave': 'Fusai: ligou chave de IA', 'fusai.ia.saldo': 'Fusai: informou saldo de IA', 'fusai.ia.ligar': 'Fusai: ligou IA', 'fusai.ia.desligar': 'Fusai: desligou IA', 'fusai.modelo.criar': 'Fusai: criou modelo', 'fusai.modelo.editar': 'Fusai: editou modelo', 'fusai.modelo.excluir': 'Fusai: excluiu modelo',
  'fusai.cliente.credito': 'Fusai: lançou crédito', 'fusai.cliente.suspender': 'Fusai: suspendeu cliente', 'fusai.cliente.reativar': 'Fusai: reativou cliente', 'fusai.cliente.preco': 'Fusai: mudou preço do cliente', 'fusai.cliente.cancelar_chave': 'Fusai: cancelou chave', 'fusai.pagamento.devolver': 'Fusai: devolveu pagamento',
  'fusai.ajustes': 'Fusai: mudou ajustes', 'fusai.pacote.criar': 'Fusai: criou pacote', 'fusai.pacote.editar': 'Fusai: editou pacote', 'fusai.pacote.excluir': 'Fusai: excluiu pacote',
  'velomail.conta.plano': 'VeloMail: mudou plano da conta', 'velomail.conta.seguranca': 'VeloMail: mudou segurança da conta', 'velomail.casa': 'VeloMail: escolheu a conta da casa', 'velomail.plano.criar': 'VeloMail: criou plano', 'velomail.plano.editar': 'VeloMail: editou plano', 'velomail.usuario': 'VeloMail: mudou usuário',
  'velomail.chave.criar': 'VeloMail: criou chave de startup', 'velomail.chave.ligar': 'VeloMail: ligou/desligou chave', 'velomail.chave.nova': 'VeloMail: gerou chave nova', 'velomail.chave.apagar': 'VeloMail: apagou chave',
  'custo.criar': 'Criou custo', 'custo.editar': 'Editou custo', 'custo.remover': 'Removeu custo', 'esteira.atualizar': 'Atualizou a esteira', 'esteira.importar_github': 'Importou do GitHub', 'assistente.limpar': 'Apagou a conversa do assistente',
};
const brl = (cents) => (Number(cents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = (n) => Number(n || 0).toLocaleString('pt-BR');

module.exports = (app, ctx) => {
  const { views, requireLogin, form, apps, db, audit } = ctx;
  const { esc, page, header, icon, appLogo, plural } = views;
  const logos = () => ctx.loadState().icons;
  const pill = (st) => `<span class="pill ${STATUS[st]?.[0] || ''}">${esc(STATUS[st]?.[1] || st)}</span>`;
  const initials = (u) => esc((u.name || u.email || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase());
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

  const errorList = (results) => results.filter((r) => r.error)
    .map((r) => `<p class="notice" role="alert">Não consegui falar com ${esc(r.app.name)}: ${esc(r.error)}</p>`).join('');

  const emptyState = (ico, title, text) => `<div class="card empty"><span class="sign">${icon(ico)}</span><h3>${title}</h3><p>${text}</p></div>`;
  const noConnector = () => emptyState('plug', 'Nenhum app ligado ao painel', 'Usuários e números aparecem aqui assim que a ligação com o painel for publicada em cada app.');

  // Quais apps já falam com o painel e quais faltam.
  const linkStatus = (group) => {
    const list = inGroup(apps, group);
    const on = new Set(connector.appsWithConnector(list).map((a) => a.id));
    const off = list.filter((a) => !on.has(a.id));
    return off.length ? `<details class="fold"><summary>${on.size} de ${list.length} apps ligados ao painel</summary><div><p class="muted" style="margin-bottom:10px">Faltam ligar:</p><div class="chips">${off.map((a) => `<span class="pill">${esc(a.name)}</span>`).join('')}</div></div></details>` : '';
  };

  const userRows = (rows, icons) => `<div class="table"><table class="stack"><tr><th>Pessoa</th><th>App</th><th>Telefone</th><th>Plano</th><th>Situação</th><th>Cadastro</th></tr>${rows.map(({ app: a, u }) => `<tr>
<td><div class="id"><span class="person" aria-hidden="true">${initials(u)}</span><div style="min-width:0"><a href="${prefix(groupOf(a))}/usuarios/${esc(a.id)}/${encodeURIComponent(u.id)}">${esc(u.name || '(sem nome)')}</a><br><span class="muted">${esc(u.email)}</span></div></div></td>
<td data-l="App"><span class="id" style="gap:8px">${appLogo(a, icons, 'sm')}${esc(a.name)}</span></td><td data-l="Telefone">${esc(u.phone || '—')}</td><td data-l="Plano">${esc(u.plan || '—')}</td><td data-l="Situação">${pill(u.status)}</td>
<td data-l="Cadastro" class="muted">${u.created_at ? views.fmtDate(Date.parse(u.created_at)) : '—'}</td></tr>`).join('')}</table></div>`;

  // ---------- Usuários ----------
  app.get(both('/usuarios'), requireLogin, async (req, res) => {
    const group = groupOfReq(req);
    const groupApps = inGroup(apps, group);
    const q = String(req.query.q || '').trim().slice(0, 100);
    const connected = connector.appsWithConnector(groupApps);
    const appF = connected.some((a) => a.id === req.query.app) ? String(req.query.app) : '';
    const stF = STATUS[req.query.situacao] ? String(req.query.situacao) : '';
    const icons = logos();
    const toRows = (results) => results.flatMap((r) => (r.data?.users || []).map((u) => ({ app: r.app, u })));
    // shortcut: 50 pessoas por app nesta lista; quem procura alguém mais antigo usa a busca.
    const query = new URLSearchParams({ per_page: '50', ...(q ? { q } : {}), ...(stF ? { status: stF } : {}) });
    const [found, pending] = await Promise.all([
      fanOut(group, 'users', (a) => (appF && a.id !== appF ? { users: [] } : connector.call(a, 'GET', `/users?${query}`))),
      fanOut(group, 'pending', (a) => connector.call(a, 'GET', '/users/pending')),
    ]);
    const rows = toRows(found).sort((x, y) => String(y.u.created_at || '').localeCompare(String(x.u.created_at || '')));
    const waiting = toRows(pending);
    const total = found.reduce((n, r) => n + (r.data?.total ?? r.data?.users?.length ?? 0), 0);
    const opt = (val, label, cur) => `<option value="${esc(val)}"${val === cur ? ' selected' : ''}>${esc(label)}</option>`;
    const filtered = q || appF || stF;
    const list = rows.length ? userRows(rows, icons)
      : found.some((r) => r.error) ? '' : emptyState('search', 'Ninguém encontrado', filtered ? 'Tente outro nome, e-mail ou telefone, ou tire os filtros.' : 'Os apps ligados ainda não têm usuários.');
    res.send(page('Usuários, Fuse Control', `${header('/usuarios', group)}<main>
<div class="head"><div><h1>Usuários</h1><p>${connected.length ? `Pessoas de todos os apps ligados ao painel (${connected.length} de ${groupApps.length}). Clique em alguém para aprovar, bloquear ou trocar o plano.` : `Pessoas de todos os seus apps em uma lista só. Ligados ao painel: 0 de ${groupApps.length} apps.`}</p></div></div>
${connected.length ? `<form class="search" method="get" action="${prefix(group)}/usuarios"><label class="vh" for="q">Buscar</label><input id="q" type="search" name="q" value="${esc(q)}" placeholder="Nome, e-mail ou telefone">
<select name="app" aria-label="App">${opt('', 'Todos os apps', appF)}${connected.map((a) => opt(a.id, a.name, appF)).join('')}</select>
<select name="situacao" aria-label="Situação">${opt('', 'Toda situação', stF)}${Object.entries(STATUS).map(([k, v]) => opt(k, v[1], stF)).join('')}</select>
<button>${icon('search')}Buscar</button></form>
${errorList([...new Map([...found, ...pending].map((r) => [r.app.id + (r.error || ''), r])).values()])}
${waiting.length ? `<section><div class="sec-head"><h2>Aguardando sua aprovação</h2><span>${plural(waiting.length, 'pessoa', 'pessoas')}</span></div>${userRows(waiting, icons)}</section>` : ''}
<section><div class="sec-head"><h2>${filtered ? 'Resultado' : 'Cadastros mais recentes'}</h2><span>${rows.length < total ? `mostrando ${num(rows.length)} de ${num(total)}` : plural(rows.length, 'pessoa', 'pessoas')}</span></div>${list}</section>` : noConnector()}
${linkStatus(group)}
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
      ? (ACTIONS_FOR[user.status] || Object.keys(ACTIONS)).map((key) => `<details class="fold"><summary>${ACTIONS[key]}</summary><div><p class="muted">${ACTION_HELP[key]}</p><form method="post" action="${base}/acao"><input type="hidden" name="action" value="${key}">
${key === 'set_plan' ? `<label for="plan-${key}">Novo plano</label><input id="plan-${key}" name="plan" required>` : ''}
<label for="reason-${key}">Motivo</label><input id="reason-${key}" name="reason" required maxlength="300">
<label class="check"><input type="checkbox" name="confirm" value="sim" required> Confirmo: ${ACTIONS[key].toLowerCase()} de ${esc(user.email || user.name)}</label>
<button${key === 'block' ? ' class="danger"' : ''}>${ACTIONS[key]}</button></form></div></details>`).join('')
      : '<p class="muted">Este app ainda não aceita ações pelo painel.</p>';
    res.status(status).send(page(`${user?.name || 'Usuário'}, Fuse Control`, `${header('/usuarios', groupOf(a))}<main>
<a class="back" href="${home}">${icon('arrow-left')}Usuários</a>
${ok ? `<p class="notice ok" role="status">${esc(ok)}</p>` : ''}${error ? `<p class="notice critical" role="alert">${esc(error)}</p>` : ''}
${loadError ? `<p class="notice critical" role="alert">Não foi possível carregar: ${esc(loadError)}</p>` : `
<div class="head"><div class="id"><span class="person" style="width:64px;height:64px;font-size:22px">${initials(user)}</span><div><h1>${esc(user.name || '(sem nome)')}</h1><p>${pill(user.status)}</p></div></div></div>
<div class="cols"><section class="card"><div>
<p class="kv"><span>App</span><b>${esc(a.name)}</b></p><p class="kv"><span>E-mail</span><b>${esc(user.email)}</b></p><p class="kv"><span>Telefone</span><b>${esc(user.phone || '—')}</b></p>
<p class="kv"><span>Plano</span><b>${esc(user.plan || '—')}</b></p><p class="kv"><span>Cadastro</span><b>${user.created_at ? views.fmtDate(Date.parse(user.created_at)) : '—'}</b></p>
${Object.entries(extra || {}).map(([k, v]) => `<p class="kv"><span>${esc(k)}</span><b>${esc(typeof v === 'object' ? JSON.stringify(v) : v)}</b></p>`).join('')}</div></section>
<section style="display:grid;gap:10px"><h2>O que fazer</h2>${actionsHtml}</section></div>`}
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
      const [d7, d30] = await Promise.all([7, 30].map((d) => connector.call(a, 'GET', `/metrics/summary?${new URLSearchParams({ from: iso(d), to })}`)));
      return { d7, d30 };
    });
    const total = { s7: 0, s30: 0, dau: 0, mau: 0, paying: 0, rev: 0 };
    const icons = logos();
    const good = results.filter((r) => r.data);
    const maxM = Math.max(1, ...good.map((r) => r.data.d30.active_monthly || 0));
    for (const { data: { d7, d30 } } of good) {
      total.s7 += d7.signups || 0; total.s30 += d30.signups || 0; total.dau += d30.active_daily || 0;
      total.mau += d30.active_monthly || 0; total.paying += d30.paying || 0; total.rev += d30.revenue_cents || 0;
    }
    const rows = good.sort((x, y) => (y.data.d30.active_monthly || 0) - (x.data.d30.active_monthly || 0)).map(({ app: a, data: { d7, d30 } }) => `<tr>
<td><span class="id">${appLogo(a, icons, 'sm')}<a href="/apps/${esc(a.id)}">${esc(a.name)}</a></span></td><td data-l="Ativos no mês" style="min-width:150px">${num(d30.active_monthly)}<i class="bar" style="width:${((d30.active_monthly || 0) / maxM) * 100}%"></i></td>
<td class="n" data-l="Ativos hoje">${num(d30.active_daily)}</td><td class="n" data-l="Cadastros 7 dias">${num(d7.signups)}</td><td class="n" data-l="Cadastros 30 dias">${num(d30.signups)}</td><td class="n" data-l="Pagantes">${num(d30.paying)}</td><td class="n" data-l="Receita 30 dias">${brl(d30.revenue_cents)}</td></tr>`).join('');
    const stat = (label, value) => `<div class="card"><span>${label}</span><b>${value}</b></div>`;
    res.send(page('Métricas, Fuse Control', `${header('/metricas', group)}<main>
<div class="head"><div><h1>Métricas</h1><p>Crescimento e uso de todos os apps ligados ao painel, nos últimos 30 dias.</p></div></div>
${results.length ? `${errorList(results)}<div class="stats">${stat('Cadastros novos', num(total.s30))}${stat('Ativos no mês', num(total.mau))}${stat('Pagantes', num(total.paying))}${stat('Receita', brl(total.rev))}</div>
${rows ? `<section><div class="sec-head"><h2>Por app</h2></div><div class="table"><table class="stack"><tr><th>App</th><th>Ativos no mês</th><th class="n">Ativos hoje</th><th class="n">Cadastros 7 dias</th><th class="n">Cadastros 30 dias</th><th class="n">Pagantes</th><th class="n">Receita 30 dias</th></tr>${rows}</table></div>
<p class="muted" style="margin-top:10px">Quem usa dois apps conta duas vezes no total de ativos.</p></section>` : ''}` : noConnector()}
${linkStatus(group)}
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
    if (!actF) where.push("action != 'ponte.conectar'"); // ligações do computador: só aparecem se pedidas no filtro
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const total = db.prepare(`SELECT COUNT(*) n FROM audit ${w}`).get(...args).n;
    const rows = db.prepare(`SELECT * FROM audit ${w} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args, PER, (pageNo - 1) * PER);
    const actions = db.prepare('SELECT DISTINCT action FROM audit ORDER BY action').all().map((r) => r.action);
    const opt = (val, label, cur) => `<option value="${esc(val)}"${val === cur ? ' selected' : ''}>${esc(label)}</option>`;
    const qs = (p) => `?${new URLSearchParams({ grupo: groupF, app: appF, action: actF, page: String(p) })}`;
    const pages = Math.max(1, Math.ceil(total / PER));
    const act = (x) => AUDIT_LABEL[x] || x;
    res.send(page('Auditoria, Fuse Control', `${header('/auditoria', groupF || 'startups')}<main>
<div class="head"><div><h1>Auditoria</h1><p>Tudo o que foi feito pelo painel: quem, quando e por quê.</p></div></div>
<form class="search" method="get" action="/auditoria">
<select name="grupo" aria-label="Grupo">${opt('', 'Startups e clientes', groupF)}${opt('startups', 'Startups', groupF)}${opt('clientes', 'Clientes', groupF)}</select>
<select name="app" aria-label="App">${opt('', 'Todos os apps', appF)}${apps.map((a) => opt(a.id, a.name, appF)).join('')}</select>
<select name="action" aria-label="Ação">${opt('', 'Todas as ações', actF)}${actions.map((x) => opt(x, act(x), actF)).join('')}</select>
<button>Filtrar</button></form>
${rows.length ? `<div class="table"><table class="stack"><tr><th>Quando</th><th>Ação</th><th>App</th><th>Alvo</th><th>Motivo</th><th>Quem</th></tr>
${rows.map((r) => `<tr><td class="muted">${views.fmtDate(r.at)}</td><td><b>${esc(act(r.action))}</b>${r.detail ? `<details><summary class="muted">Detalhe</summary><code>${esc(r.detail)}</code></details>` : ''}</td><td data-l="App">${esc(appById(r.app_id)?.name || r.app_id || '—')}</td>
<td data-l="Alvo">${esc(r.target || '—')}</td><td data-l="Motivo">${esc(r.reason || '—')}</td><td data-l="Quem" class="muted">${esc(r.actor)}</td></tr>`).join('')}</table></div>` : emptyState('scroll-text', 'Nada registrado', 'Cada ação feita pelo painel fica guardada aqui.')}
${pages > 1 ? `<div class="chips">${pageNo > 1 ? `<a class="btn ghost small" href="${qs(pageNo - 1)}">Anterior</a>` : ''}<span class="pill">Página ${pageNo} de ${pages}</span>${pageNo < pages ? `<a class="btn ghost small" href="${qs(pageNo + 1)}">Próxima</a>` : ''}</div>` : ''}
</main>`));
  });
};

module.exports.AUDIT_LABEL = AUDIT_LABEL;
