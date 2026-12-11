// VeloMail: o site vende e cada cliente cuida da própria conta; o super admin inteiro fica aqui.
// Tudo passa pelo conector assinado (/internal/super-admin = as mesmas rotas e validações do site).
const connector = require('../connector');

const HOUSE = 'casa'; // plano interno da conta das startups: sem limite, sem cobrança, fora da vitrine
const MAX = 100_000_000; // maior limite que o VeloMail aceita
const LIMITS = [
  ['emailsPerMinute', 'emails_per_minute', 'E-mails por minuto'],
  ['emailsPerHour', 'emails_per_hour', 'E-mails por hora'],
  ['emailsPerDay', 'emails_per_day', 'E-mails por dia'],
  ['emailsPerMonth', 'emails_per_month', 'E-mails por mês'],
  ['domainsLimit', 'domains_limit', 'Domínios'],
  ['webhooksLimit', 'webhooks_limit', 'Webhooks'],
];
const USAGE = [['emailsLastHour', 'emailsPerHour', 'Na última hora'], ['emailsToday', 'emailsPerDay', 'Hoje'], ['emailsThisMonth', 'emailsPerMonth', 'Neste mês'], ['domains', 'domainsLimit', 'Domínios'], ['activeWebhooks', 'webhooksLimit', 'Webhooks ativos']];
const PLAN_STATUS = { active: 'Ativo', trialing: 'Em teste', past_due: 'Pagamento atrasado', canceled: 'Cancelado' };
const SOURCE = { subscription: 'Assinatura', legacy: 'Plano antigo', default: 'Plano padrão' };
const PERMS = [
  ['email:send', 'Enviar e-mails'], ['email:read', 'Ler e-mails enviados'], ['email:manage', 'Gerenciar e-mails'],
  ['domain:read', 'Ver domínios'], ['domain:write', 'Editar domínios'], ['domain:manage', 'Gerenciar domínios'],
  ['template:read', 'Ver modelos'], ['template:write', 'Editar modelos'], ['template:manage', 'Gerenciar modelos'],
  ['analytics:read', 'Ver estatísticas'], ['webhook:read', 'Ver webhooks'], ['webhook:write', 'Editar webhooks'],
  ['api_key:read', 'Ver chaves'], ['api_key:write', 'Editar chaves'], ['settings:read', 'Ver configurações'],
  ['settings:write', 'Editar configurações'], ['workspace:read', 'Ver equipe'],
];

const num = (v) => Number(v || 0).toLocaleString('pt-BR');
const limit = (v) => (v === null || v === undefined ? '—' : Number(v) >= MAX ? 'sem limite' : num(v));
const money = (c) => (Number(c || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const day = (v) => (v ? new Date(v).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—');
const when = (v) => (v ? new Date(v).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }) : '—');
const on = (v) => v === '1' || v === 'on' || v === true;
const str = (v) => String(v ?? '').trim();
const id = encodeURIComponent;

// Número inteiro de um campo; vazio -> null. Aceita "1.000".
function int(v, label) {
  const s = str(v).replace(/\./g, '');
  if (!s) return null;
  if (!/^\d+$/.test(s) || Number(s) > MAX) throw new Error(`Confira o campo "${label}" (número inteiro até ${num(MAX)}).`);
  return Number(s);
}
const need = (v, label) => {
  const n = int(v, label);
  if (n === null) throw new Error(`Preencha o campo "${label}".`);
  return n;
};
function cents(v) {
  const s = str(v).replace(/\s|R\$/g, '');
  const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
  if (!s || !Number.isFinite(n) || n < 0) throw new Error('Confira o preço por mês.');
  return Math.round(n * 100);
}
// Data do formulário (aaaa-mm-dd) -> fim do dia em Brasília, em ISO; vazio -> null.
function isoDay(v) {
  const s = str(v);
  if (!s) return null;
  const d = new Date(`${s}T23:59:59-03:00`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(d.getTime())) throw new Error('Data inválida.');
  return d.toISOString();
}
const dateValue = (v) => (v ? new Date(new Date(v).getTime() - 3 * 3600_000).toISOString().slice(0, 10) : '');

module.exports = (app, ctx) => {
  const { apps, views, requireLogin, form, audit } = ctx;
  const { esc, icon, plural } = views;
  const velomail = apps.find((a) => a.id === 'velomail');
  const linked = () => Boolean(velomail) && connector.appsWithConnector([velomail]).length > 0;
  const sa = async (method, path, body) => (await connector.call(velomail, method, `/internal/super-admin${path}`, body)).data;
  const keysApi = (accountId, method, path = '', body) => connector.call(velomail, method, `/internal/accounts/${accountId}/keys${path}`, body);
  const log = (action, target, detail) => audit({ action, appId: 'velomail', target, detail });
  const house = async () => (await sa('GET', `/accounts?plan=${HOUSE}&limit=5`)).accounts[0] || null;

  // Recado mostrado uma vez depois de salvar. shortcut: um só, em memória; basta para um único admin.
  let flash = null;
  const render = (res, tab, body, { title = 'VeloMail', sub = 'O site vende e cada cliente cuida da própria conta. A administração de todas as contas fica aqui.', back: backLink = '' } = {}) => {
    const msg = flash ? `<p class="notice ${flash.bad ? 'critical' : 'ok'}" role="${flash.bad ? 'alert' : 'status'}">${esc(flash.text)}</p>${flash.secret ? `<div class="card"><label for="nova">Copie agora: a chave não aparece de novo<input id="nova" readonly value="${esc(flash.secret)}" spellcheck="false"></label></div>` : ''}` : '';
    flash = null;
    res.send(views.page('VeloMail, Fuse Control', `${views.header(`/velomail${tab}`)}<main>${backLink}
<div class="head"><div><h1>${title}</h1><p>${sub}</p></div><a class="btn ghost" href="https://www.velomail.com.br" target="_blank" rel="noopener">${icon('external-link')}Abrir o site</a></div>
${msg}${body}</main>`));
  };
  const problem = (ico, title, text) => `<div class="card calm"><span class="sign">${icon(ico)}</span><div><h3>${title}</h3><p class="muted">${text}</p></div></div>`;

  const get = (path, tab, fn) => app.get(`/velomail${path}`, requireLogin, async (req, res) => {
    if (!linked()) return render(res, tab, problem('plug', 'VeloMail ainda não ligado ao painel', 'Falta a chave do conector nos dois lados (FUSE_ADMIN_KEY no VeloMail e FUSE_KEY_VELOMAIL aqui). Assim que ela existir, esta tela se preenche sozinha.'));
    try { await fn(req, res); } catch (e) {
      if (e.status === undefined) console.error('velomail:', e);
      render(res.status(e.status === 404 ? 404 : 502), tab, problem('triangle-alert', 'O VeloMail não respondeu', `${esc(e.status === undefined ? 'Erro ao montar a tela' : e.message)}. Atualize a página em instantes.`));
    }
  });
  const post = (path, to, fn) => app.post(`/velomail${path}`, requireLogin, form, async (req, res) => {
    let dest = to(req);
    try { const r = await fn(req); flash = { text: r?.text || 'Salvo.', secret: r?.secret }; dest = r?.to || dest; } catch (e) { flash = { bad: true, text: e.message }; }
    res.redirect(303, dest);
  });

  const back = (href, label) => `<a class="back" href="${href}">${icon('arrow-left')}${label}</a>`;
  const field = (label, name, value = '', attrs = '') => `<label>${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
  const check = (label, name, isOn) => `<label class="check"><input type="checkbox" name="${name}" value="1"${isOn ? ' checked' : ''}> ${label}</label>`;
  const select = (label, name, options, value) => `<label>${label}<select name="${name}">${options.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(value ?? '') ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
  const reason = (required = false) => `<label class="wide">Motivo (fica na auditoria do VeloMail)<input name="reason" maxlength="400"${required ? ' required' : ''}></label>`;
  const pill = (cls, label) => `<span class="pill ${cls}">${label}</span>`;
  const section = (title, body, side = '') => `<section><div class="sec-head"><h2>${title}</h2>${side}</div>${body}</section>`;
  const table = (heads, rows) => (rows.length ? `<div class="table"><table class="stack"><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr>${rows.join('')}</table></div>` : '<p class="muted">Nada encontrado.</p>');
  const td = (label, value, attrs = '') => `<td data-l="${label}"${attrs}>${value}</td>`;
  const kpi = (color, ico, label, value, small = '') => `<div class="kpi ${color}"><span>${icon(ico)}${label}</span><b>${value}</b>${small ? `<small>${small}</small>` : ''}</div>`;
  const pager = (path, q, p) => (p.total_pages > 1 ? `<div class="chips" style="margin-top:14px">${p.page > 1 ? `<a class="btn ghost small" href="/velomail${path}?${esc(new URLSearchParams({ ...q, page: p.page - 1 }))}">Anteriores</a>` : ''}<span class="pill">Página ${p.page} de ${p.total_pages} · ${plural(p.total, 'item', 'itens')}</span>${p.page < p.total_pages ? `<a class="btn ghost small" href="/velomail${path}?${esc(new URLSearchParams({ ...q, page: p.page + 1 }))}">Próximos</a>` : ''}</div>` : '');
  const accountPills = (a) => [
    a.is_active === false ? pill('critical', 'Inativa') : a.is_suspended ? pill('critical', 'Suspensa') : pill('ok', 'Ativa'),
    a.is_under_review ? pill('warning', 'Em análise') : '',
    a.email_sending_blocked ? pill('critical', 'Envio bloqueado') : '',
  ].join(' ');

  // ---------- Visão geral ----------
  get('', '', async (req, res) => {
    const [o, i] = await Promise.all([sa('GET', '/overview'), sa('GET', '/integrations')]);
    const d = o.deliverability;
    render(res, '', `<div class="kpis">
${kpi('violet', 'users', 'Contas', num(o.accounts.total), `${num(o.accounts.active)} ativas`)}
${kpi('blue', 'user-round-check', 'Usuários', num(o.users.total), `${num(o.users.active)} ativos`)}
${kpi('cyan', 'globe', 'Domínios', num(d.total_domains), `${num(d.verified_domains)} verificados`)}
${kpi('green', 'mail', 'E-mails em 24 horas', num(d.emails_last_24h), `${num(d.failed_last_24h)} com falha`)}
${kpi(d.success_rate_24h < 95 ? 'orange' : 'green', 'circle-check', 'Entregues em 24 horas', `${String(d.success_rate_24h).replace('.', ',')}%`)}
${kpi(o.alerts.active ? 'pink' : 'violet', 'triangle-alert', 'Alertas ativos', num(o.alerts.active))}
</div>
${section('Integrações', `<div class="stats"><div class="card"><span>Webhooks cadastrados</span><b>${num(i.webhooks_total)}</b></div><div class="card"><span>Webhooks que falharam em 24 horas</span><b class="${i.webhook_failures_24h ? 'critical' : ''}">${num(i.webhook_failures_24h)}</b></div><div class="card"><span>Chaves de API ativas</span><b>${num(i.active_api_keys)}</b></div></div>
<p class="muted" style="margin-top:12px">Boas práticas para os clientes: uma chave por sistema, só as permissões necessárias, e webhooks em endereço https que responda rápido.</p>`, `<span>atualizado ${views.fmtDate(o.generated_at)}</span>`)}`);
  });

  // ---------- Contas ----------
  get('/contas', '/contas', async (req, res) => {
    const q = { search: str(req.query.search), status: str(req.query.status), plan: str(req.query.plan), page: str(req.query.page) || '1' };
    const params = new URLSearchParams(Object.entries(q).filter(([, v]) => v));
    const [list, plans] = await Promise.all([sa('GET', `/accounts?${params}`), sa('GET', '/plans')]);
    const rows = list.accounts.map((a) => `<tr>${td('Conta', `<a href="/velomail/contas/${id(a.id)}"><b>${esc(a.name || 'Sem nome')}</b></a><br><span class="muted">${esc(a.email)}</span>`)}${td('Plano', `${esc(a.plan_name || 'padrão')}${a.plan_status ? `<br><span class="muted">${esc(PLAN_STATUS[a.plan_status] || a.plan_status)}</span>` : ''}`)}${td('Situação', accountPills(a))}${td('Criada', day(a.created_at))}</tr>`);
    const { page, ...filters } = q;
    render(res, '/contas', `<form class="card fields" method="get" action="/velomail/contas">
<label class="wide">Buscar<input name="search" type="search" value="${esc(q.search)}" placeholder="Nome ou e-mail"></label>
${select('Situação', 'status', [['', 'Todas'], ['active', 'Ativas'], ['inactive', 'Inativas'], ['suspended', 'Suspensas']], q.status)}
${select('Plano', 'plan', [['', 'Todos'], ...plans.plans.map((p) => [p.slug, p.name])], q.plan)}<button>${icon('search')}Filtrar</button></form>
${section(plural(list.pagination.total, 'conta', 'contas'), table(['Conta', 'Plano', 'Situação', 'Criada'], rows) + pager('/contas', filters, list.pagination))}`, { title: 'Contas' });
  });

  get('/contas/:id', '/contas', async (req, res) => {
    const [d, plans] = await Promise.all([sa('GET', `/accounts/${id(req.params.id)}`), sa('GET', '/plans')]);
    const { account: a, plan, usage, stats } = d;
    const url = `/velomail/contas/${id(a.id)}`;
    const bar = ([used, lim, label]) => {
      const max = plan.limits[lim];
      const pct = max ? Math.min(100, (Number(usage[used] || 0) / max) * 100) : 0;
      return `<div><p class="kv"><span>${label}</span><b>${num(usage[used])} de ${limit(max)}</b></p><span class="bar" style="width:${pct.toFixed(1)}%${pct >= 90 ? ';background:var(--crit)' : ''}"></span></div>`;
    };
    const overrides = LIMITS.map(([k, col, label]) => field(`${label} <span class="muted">(plano: ${limit(plan.plan_limits[k])})</span>`, k, a[`override_${col}`] ?? '', 'inputmode="numeric" placeholder="valor do plano"')).join('');
    render(res, '/contas', `<div class="chips">${accountPills(a)} ${plan.slug === HOUSE ? pill('ok', 'Conta da casa') : ''}</div>
<div class="grid" style="margin-top:16px"><div class="card"><div class="sec-head"><h2>Plano em vigor</h2>${pill('', esc(SOURCE[plan.source] || plan.source))}</div>
<p class="kv"><span>Plano</span><b>${esc(plan.name)}</b></p><p class="kv"><span>Situação</span><b>${esc(PLAN_STATUS[plan.status] || plan.status || '—')}</b></p><p class="kv"><span>Válido até</span><b>${plan.expires_at ? day(plan.expires_at) : 'sem prazo'}</b></p>
<p class="kv"><span>E-mails por minuto</span><b>${limit(plan.limits.emailsPerMinute)}</b></p></div>
<div class="card"><h2>Uso agora</h2>${USAGE.map(bar).join('')}</div>
<div class="card"><h2>Números</h2><p class="kv"><span>E-mails em 30 dias</span><b>${num(stats.emails_last_30d)}</b></p><p class="kv"><span>Falhas em 30 dias</span><b>${num(stats.failed_last_30d)}</b></p><p class="kv"><span>Domínios</span><b>${num(stats.domains)}</b></p><p class="kv"><span>Chaves de API</span><b>${num(stats.api_keys)}</b></p><p class="kv"><span>Webhooks</span><b>${num(stats.webhooks)}</b></p><p class="kv"><span>Pessoas na equipe</span><b>${num(stats.workspace_members)}</b></p><p class="kv"><span>Criada em</span><b>${day(a.created_at)}</b></p><p class="kv"><span>E-mail confirmado</span><b>${a.is_verified ? 'sim' : 'não'}</b></p></div></div>
${section('Plano e limites', `<form class="card" method="post" action="${url}/plano"><div class="fields">
${select('Plano', 'plan_name', plans.plans.map((p) => [p.slug, `${p.name}${p.is_active ? '' : ' (fora da vitrine)'}`]), a.plan_name || plan.slug)}
${select('Situação', 'status', Object.entries(PLAN_STATUS), a.plan_status || plan.status || 'active')}
${field('Válido até (vazio = sem prazo)', 'expires_at', dateValue(a.plan_expires_at), 'type="date"')}</div>
<p class="muted" style="margin:14px 0 6px">Limites só desta conta. Deixe vazio para usar o valor do plano.</p><div class="fields">${overrides}</div>
<div class="fields" style="margin-top:10px"><label class="wide">Anotações internas<textarea name="notes" maxlength="2000" rows="2">${esc(a.plan_notes || '')}</textarea></label></div>
<div class="fields" style="margin-top:10px">${reason()}<button>Salvar plano</button></div></form>`)}
${section('Segurança', `<form class="card" method="post" action="${url}/seguranca"><div class="checks">
${check('Conta suspensa (não entra nem envia)', 'is_suspended', a.is_suspended)}${check('Em análise', 'is_under_review', a.is_under_review)}${check('Envio de e-mails bloqueado', 'email_sending_blocked', a.email_sending_blocked)}</div>
<div class="fields" style="margin-top:10px">${field('Motivo da suspensão (o cliente vê)', 'suspension_reason', a.suspension_reason || '', 'maxlength="500" class="wide"')}${field('Suspensa até (vazio = sem prazo)', 'suspension_ends_at', '', 'type="date"')}</div>
<div class="fields" style="margin-top:10px">${reason()}<button>Salvar segurança</button></div></form>`)}
${section('Acesso', `<div class="card"><div class="chips">
<form method="post" action="/velomail/usuarios/${id(a.id)}"><input type="hidden" name="is_active" value="${a.is_active ? '0' : '1'}"><input type="hidden" name="to" value="${url}"><button class="${a.is_active ? 'danger' : ''}">${a.is_active ? 'Desativar login' : 'Ativar login'}</button></form>
${plan.slug === HOUSE ? '' : `<form method="post" action="${url}/casa"><button class="btn ghost">Usar como conta da casa</button></form>`}</div>
<p class="muted" style="margin-top:10px">A conta da casa é a das suas startups: plano interno sem limite e sem cobrança, que não aparece no site.</p></div>`)}`, { title: esc(a.name || a.email), sub: esc(a.email), back: back('/velomail/contas', 'Contas') });
  });

  post('/contas/:id/plano', (req) => `/velomail/contas/${id(req.params.id)}`, async (req) => {
    const b = req.body;
    const overrides = Object.fromEntries(LIMITS.map(([k, , label]) => [k, int(b[k], label)]));
    await sa('PATCH', `/accounts/${id(req.params.id)}/plan`, { plan_name: str(b.plan_name), status: str(b.status), expires_at: isoDay(b.expires_at), overrides, notes: str(b.notes) || null, reason: str(b.reason) || undefined });
    log('velomail.conta.plano', `conta ${req.params.id}`, str(b.plan_name));
    return { text: 'Plano e limites salvos.' };
  });

  post('/contas/:id/seguranca', (req) => `/velomail/contas/${id(req.params.id)}`, async (req) => {
    const b = req.body;
    await sa('PATCH', `/accounts/${id(req.params.id)}/security`, {
      is_suspended: on(b.is_suspended), is_under_review: on(b.is_under_review), email_sending_blocked: on(b.email_sending_blocked),
      suspension_reason: str(b.suspension_reason) || null, suspension_ends_at: isoDay(b.suspension_ends_at), reason: str(b.reason) || undefined,
    });
    log('velomail.conta.seguranca', `conta ${req.params.id}`, [on(b.is_suspended) && 'suspensa', on(b.is_under_review) && 'em análise', on(b.email_sending_blocked) && 'envio bloqueado'].filter(Boolean).join(', ') || 'liberada');
    return { text: 'Segurança salva.' };
  });

  // Conta da casa: cria o plano interno se faltar e aplica sem prazo. Só uma conta fica com ele.
  post('/contas/:id/casa', (req) => `/velomail/contas/${id(req.params.id)}`, async (req) => {
    const current = await house();
    if (current && String(current.id) !== String(req.params.id)) throw new Error(`A conta da casa já é ${current.email}. Troque o plano dela antes de escolher outra.`);
    const { plans } = await sa('GET', '/plans');
    if (!plans.some((p) => p.slug === HOUSE)) {
      await sa('POST', '/plans', { slug: HOUSE, name: 'Casa (startups Fuse)', description: 'Plano interno das startups da Fuse. Sem limite e sem cobrança.', monthly_price_cents: 0, emails_per_minute: MAX, emails_per_hour: MAX, emails_per_day: MAX, emails_per_month: MAX, domains_limit: MAX, webhooks_limit: MAX, is_active: false, is_default: false, sort_order: 10_000, reason: 'Plano interno das startups' });
    }
    await sa('PATCH', `/accounts/${id(req.params.id)}/plan`, { plan_name: HOUSE, status: 'active', expires_at: null, reason: 'Conta da casa (startups Fuse)' });
    log('velomail.casa', `conta ${req.params.id}`);
    return { text: 'Pronto: esta é a conta da casa. Crie as chaves das startups em Minhas startups.', to: '/velomail/startups' };
  });

  // ---------- Planos ----------
  const planForm = (p = {}, action = '/velomail/planos') => `<form class="card" method="post" action="${action}"><div class="fields">
${field('Nome', 'name', p.name, 'required minlength="2" maxlength="120"')}${p.slug ? `<label>Identificador<input value="${esc(p.slug)}" disabled></label>` : field('Identificador (ex.: pro-anual)', 'slug', '', 'required pattern="[a-z0-9][a-z0-9-]{1,78}"')}
${field('Preço por mês (R$)', 'price', p.monthly_price_cents === undefined ? '' : (p.monthly_price_cents / 100).toFixed(2).replace('.', ','), 'inputmode="decimal" required')}${field('Ordem na lista', 'sort_order', p.sort_order ?? 0, 'inputmode="numeric"')}</div>
<div class="fields" style="margin-top:10px"><label class="wide">Descrição<textarea name="description" maxlength="1000" rows="2">${esc(p.description || '')}</textarea></label></div>
<div class="fields" style="margin-top:10px">${LIMITS.map(([, col, label]) => field(label, col, p[col] ?? '', 'inputmode="numeric" required')).join('')}</div>
<div class="fields" style="margin-top:10px">${check('Ativo (aparece para venda)', 'is_active', p.is_active ?? true)}${check('Padrão para contas novas', 'is_default', p.is_default)}</div>
<div class="fields" style="margin-top:10px">${reason()}<button>${p.slug ? 'Salvar plano' : 'Criar plano'}</button></div></form>`;
  const planBody = (b) => ({
    name: str(b.name), description: str(b.description) || null, monthly_price_cents: cents(b.price),
    ...Object.fromEntries(LIMITS.map(([, col, label]) => [col, need(b[col], label)])),
    is_active: on(b.is_active), is_default: on(b.is_default), sort_order: int(b.sort_order, 'Ordem na lista') ?? 0, reason: str(b.reason) || undefined,
  });

  get('/planos', '/planos', async (req, res) => {
    const { plans } = await sa('GET', '/plans');
    const rows = plans.map((p) => `<tr>${td('Plano', `<a href="/velomail/planos/${id(p.id)}"><b>${esc(p.name)}</b></a><br><span class="muted">${esc(p.slug)}</span> ${p.is_default ? pill('ok', 'Padrão') : ''} ${p.is_active ? '' : pill('', 'Fora da vitrine')}`)}${td('Preço', money(p.monthly_price_cents))}${td('Minuto / hora', `${limit(p.emails_per_minute)} / ${limit(p.emails_per_hour)}`)}${td('Dia / mês', `${limit(p.emails_per_day)} / ${limit(p.emails_per_month)}`)}${td('Domínios', limit(p.domains_limit))}${td('Webhooks', limit(p.webhooks_limit))}${td('Contas', num(p.accounts))}</tr>`);
    render(res, '/planos', `${section(plural(plans.length, 'plano', 'planos'), table(['Plano', 'Preço', 'Minuto / hora', 'Dia / mês', 'Domínios', 'Webhooks', 'Contas'], rows))}
<section><details class="fold"><summary>Criar plano</summary>${planForm()}</details></section>`, { title: 'Planos', sub: 'Preço e limites de cada plano. Mudanças valem na hora para todas as contas do plano.' });
  });
  get('/planos/:id', '/planos', async (req, res) => {
    const p = (await sa('GET', '/plans')).plans.find((x) => String(x.id) === req.params.id);
    if (!p) throw Object.assign(new Error('Plano não encontrado'), { status: 404 });
    render(res, '/planos', planForm(p, `/velomail/planos/${id(p.id)}`), { title: esc(p.name), sub: `${plural(Number(p.accounts || 0), 'conta usa', 'contas usam')} este plano.`, back: back('/velomail/planos', 'Planos') });
  });
  post('/planos', () => '/velomail/planos', async (req) => {
    const slug = str(req.body.slug).toLowerCase();
    await sa('POST', '/plans', { ...planBody(req.body), slug });
    log('velomail.plano.criar', slug);
    return { text: 'Plano criado.' };
  });
  post('/planos/:id', (req) => `/velomail/planos/${id(req.params.id)}`, async (req) => {
    await sa('PATCH', `/plans/${id(req.params.id)}`, planBody(req.body));
    log('velomail.plano.editar', str(req.body.name));
    return { text: 'Plano salvo.' };
  });

  // ---------- Usuários ----------
  get('/usuarios', '/usuarios', async (req, res) => {
    const q = { search: str(req.query.search), isActive: str(req.query.isActive), isAdmin: str(req.query.isAdmin), page: str(req.query.page) || '1' };
    const list = await sa('GET', `/users?${new URLSearchParams(Object.entries(q).filter(([, v]) => v))}`);
    const toggle = (u, name, value, label, danger) => `<form method="post" action="/velomail/usuarios/${id(u.id)}"><input type="hidden" name="${name}" value="${value}"><button class="small ${danger ? 'danger' : 'ghost'}">${label}</button></form>`;
    const rows = list.users.map((u) => `<tr>${td('Usuário', `<b>${esc(u.name || 'Sem nome')}</b><br><span class="muted">${esc(u.email)}</span>`)}${td('Situação', `${u.is_active ? pill('ok', 'Ativo') : pill('critical', 'Inativo')} ${u.is_admin ? pill('warning', 'Admin') : ''} ${u.is_verified ? '' : pill('', 'E-mail não confirmado')}`)}${td('Criado', day(u.created_at))}${td('', `<div class="chips">${toggle(u, 'is_active', u.is_active ? '0' : '1', u.is_active ? 'Desativar' : 'Ativar', u.is_active)}${toggle(u, 'is_admin', u.is_admin ? '0' : '1', u.is_admin ? 'Remover admin' : 'Tornar admin', u.is_admin)}</div>`)}</tr>`);
    const { page, ...filters } = q;
    render(res, '/usuarios', `<form class="card fields" method="get" action="/velomail/usuarios">
<label class="wide">Buscar<input name="search" type="search" value="${esc(q.search)}" placeholder="Nome ou e-mail"></label>
${select('Situação', 'isActive', [['', 'Todos'], ['true', 'Ativos'], ['false', 'Inativos']], q.isActive)}${select('Tipo', 'isAdmin', [['', 'Todos'], ['true', 'Admins'], ['false', 'Clientes']], q.isAdmin)}<button>${icon('search')}Filtrar</button></form>
${section(plural(list.pagination.total, 'usuário', 'usuários'), table(['Usuário', 'Situação', 'Criado', ''], rows) + pager('/usuarios', filters, list.pagination))}`, { title: 'Usuários', sub: 'Todas as pessoas com login no VeloMail, inclusive membros de equipes e admins.' });
  });
  post('/usuarios/:id', (req) => (str(req.body.to).startsWith('/velomail/') ? str(req.body.to) : '/velomail/usuarios'), async (req) => {
    const body = {};
    if (req.body.is_active !== undefined) body.is_active = req.body.is_active === '1';
    if (req.body.is_admin !== undefined) body.is_admin = req.body.is_admin === '1';
    await sa('PATCH', `/users/${id(req.params.id)}/status`, { ...body, reason: 'Pelo painel Fuse Control' });
    log('velomail.usuario', `usuário ${req.params.id}`, JSON.stringify(body));
    return { text: 'Usuário atualizado.' };
  });

  // ---------- Entregabilidade ----------
  get('/entregabilidade', '/entregabilidade', async (req, res) => {
    const days = ['7', '30', '90'].includes(req.query.days) ? req.query.days : '30';
    const rows = (await sa('GET', `/deliverability?days=${days}`)).map((r) => {
      const tone = r.delivery_rate >= 95 ? 'ok' : r.delivery_rate >= 85 ? 'warning' : 'critical';
      return `<tr>${td('Domínio', `<b>${esc(r.domain)}</b>`)}${td('Enviados', num(r.total))}${td('Entregues', num(r.successful))}${td('Falhas', num(r.failed))}${td('Taxa de entrega', pill(tone, `${String(r.delivery_rate).replace('.', ',')}%`))}</tr>`;
    });
    render(res, '/entregabilidade', `<div class="chips">${['7', '30', '90'].map((d) => `<a class="pill${d === days ? ' ok' : ''}" href="/velomail/entregabilidade?days=${d}">${d} dias</a>`).join('')}</div>
${section('Por domínio que envia', table(['Domínio', 'Enviados', 'Entregues', 'Falhas', 'Taxa de entrega'], rows), '<span>até 200 domínios, os que mais enviam primeiro</span>')}`, { title: 'Entregabilidade', sub: 'Quanto chega na caixa de entrada, por domínio de quem envia. Abaixo de 85% merece olhar.' });
  });

  // ---------- Auditoria ----------
  get('/auditoria', '/auditoria', async (req, res) => {
    const list = await sa('GET', `/audit?page=${Math.max(1, Number(req.query.page) || 1)}&limit=30`);
    const rows = list.logs.map((l) => `<tr>${td('Quando', when(l.created_at))}${td('Ação', `<b>${esc(l.action)}</b>`)}${td('Alvo', `${esc(l.target_type || '')} ${esc(l.target_id || '')}`)}${td('Motivo', esc(l.reason || '—'))}${td('Origem', `<span class="muted">${esc(String(l.user_agent || '').startsWith('Fuse Control') ? 'Painel' : l.ip_address || '—')}</span>`)}</tr>`);
    render(res, '/auditoria', section(plural(list.pagination.total, 'registro', 'registros'), table(['Quando', 'Ação', 'Alvo', 'Motivo', 'Origem'], rows) + pager('/auditoria', {}, list.pagination)), { title: 'Auditoria do VeloMail', sub: 'Tudo o que foi mudado no super admin, pelo site antigo ou por este painel.' });
  });

  // ---------- Minhas startups (chaves da conta da casa) ----------
  get('/startups', '/startups', async (req, res) => {
    const h = await house();
    if (!h) {
      return render(res, '/startups', `<div class="card calm"><span class="sign">${icon('key-round')}</span><div><h3>Escolha a conta da casa</h3><p class="muted">É a conta que as suas startups usam para enviar e-mail. Abra a conta em Contas e toque em "Usar como conta da casa": ela ganha um plano interno sem limite e sem cobrança.</p><form class="fields" method="get" action="/velomail/contas" style="margin-top:10px"><label class="wide">Buscar a conta<input name="search" type="search" placeholder="E-mail da conta"></label><button>${icon('search')}Buscar</button></form></div></div>`, { title: 'Minhas startups' });
    }
    const { api_keys: keys } = await keysApi(h.id, 'GET');
    const act = (k, path, label, cls = 'ghost') => `<form method="post" action="/velomail/startups/chaves/${id(k.id)}/${path}"><button class="small ${cls}">${label}</button></form>`;
    const rows = keys.map((k) => `<tr>${td('Startup', `<a href="/velomail/startups/chaves/${id(k.id)}"><b>${esc(k.key_name)}</b></a>${k.description ? `<br><span class="muted">${esc(k.description)}</span>` : ''}`)}${td('Chave', `<code>${esc(k.api_key_preview)}…</code>`)}${td('Situação', k.is_active ? pill('ok', 'Ligada') : pill('', 'Desligada'))}${td('Último uso', when(k.last_used_at))}${td('', `<div class="chips">${act(k, 'ligar', k.is_active ? 'Desligar' : 'Ligar')}${act(k, 'nova', 'Gerar nova')}<details><summary class="btn small danger">Apagar</summary>${act(k, 'apagar', 'Confirmar: apagar', 'danger')}</details></div>`)}</tr>`);
    render(res, '/startups', `<p class="muted">Conta da casa: <a href="/velomail/contas/${id(h.id)}"><b>${esc(h.email)}</b></a>. Sem limite e sem cobrança. Cada startup tem a sua chave: se uma vazar, você troca só ela.</p>
${section(plural(keys.length, 'chave', 'chaves'), table(['Startup', 'Chave', 'Situação', 'Último uso', ''], rows))}
${section('Nova chave', `<form class="card" method="post" action="/velomail/startups/chaves"><div class="fields">${field('Nome da startup', 'key_name', '', 'required maxlength="100" pattern="[A-Za-z0-9 _\\-]+" placeholder="ex.: Fuse Aprova"')}<label class="wide">Para que serve<input name="description" maxlength="300"></label></div>
<details style="margin-top:10px"><summary>Permissões (padrão: só enviar e-mails)</summary><div class="grid" style="margin-top:10px">${PERMS.map(([v, l]) => `<label class="check"><input type="checkbox" name="permissions" value="${v}"${v === 'email:send' ? ' checked' : ''}> ${l}</label>`).join('')}</div></details>
<div class="fields" style="margin-top:10px">${check('Chave para agente de IA (prefixo uai_)', 'ai_agent', false)}<button>${icon('plus')}Criar chave</button></div></form>`)}`, { title: 'Minhas startups', sub: 'As chaves que as suas startups usam para enviar e-mail pelo VeloMail.' });
  });

  get('/startups/chaves/:id', '/startups', async (req, res) => {
    const h = await house();
    if (!h) throw Object.assign(new Error('Conta da casa não escolhida'), { status: 404 });
    const { api_key: k, usage_stats: u } = await keysApi(h.id, 'GET', `/${id(req.params.id)}/usage`);
    const top = Math.max(1, ...u.daily_usage.map((d) => Number(d.count)));
    render(res, '/startups', `<div class="stats">${[['Enviados', u.sent_emails], ['Entregues', u.delivered_emails], ['Abertos', u.opened_emails], ['Clicados', u.clicked_emails], ['Devolvidos', u.bounced_emails], ['Falhas', u.failed_emails]].map(([l, v]) => `<div class="card"><span>${l}</span><b>${num(v)}</b></div>`).join('')}</div>
${section('Por dia', u.daily_usage.length ? u.daily_usage.map((d) => `<p class="kv"><span>${day(d.date)}</span><b>${num(d.count)}</b></p><span class="bar" style="width:${((Number(d.count) / top) * 100).toFixed(1)}%"></span>`).join('') : '<p class="muted">Nenhum e-mail com esta chave nos últimos 30 dias.</p>')}`, { back: back('/velomail/startups', 'Minhas startups'), title: esc(k.key_name), sub: `Uso nos últimos 30 dias. Chave ${esc(k.api_key_preview)}…, ${k.is_active ? 'ligada' : 'desligada'}, último uso ${when(k.last_used_at)}.` });
  });

  const withHouse = async () => {
    const h = await house();
    if (!h) throw new Error('Escolha primeiro a conta da casa.');
    return h.id;
  };
  post('/startups/chaves', () => '/velomail/startups', async (req) => {
    const perms = [].concat(req.body.permissions || []).filter((p) => PERMS.some(([v]) => v === p));
    if (!perms.length) throw new Error('Marque pelo menos uma permissão.');
    const r = await keysApi(await withHouse(), 'POST', '', { key_name: str(req.body.key_name), description: str(req.body.description) || undefined, key_type: on(req.body.ai_agent) ? 'ai_agent' : 'standard', permissions: perms });
    log('velomail.chave.criar', str(req.body.key_name));
    return { text: `Chave da ${r.api_key.key_name} criada. Coloque no sistema dela como ULTRAZEND_API_KEY.`, secret: r.key };
  });
  post('/startups/chaves/:id/ligar', () => '/velomail/startups', async (req) => {
    const r = await keysApi(await withHouse(), 'POST', `/${id(req.params.id)}/toggle`);
    log('velomail.chave.ligar', `chave ${req.params.id}`, r.is_active ? 'ligada' : 'desligada');
    return { text: r.is_active ? 'Chave ligada.' : 'Chave desligada: a startup não envia até você ligar de novo.' };
  });
  post('/startups/chaves/:id/nova', () => '/velomail/startups', async (req) => {
    const r = await keysApi(await withHouse(), 'POST', `/${id(req.params.id)}/regenerate`);
    log('velomail.chave.nova', `chave ${req.params.id}`);
    return { text: 'Chave nova gerada. A antiga parou de funcionar: troque no sistema da startup agora.', secret: r.key };
  });
  post('/startups/chaves/:id/apagar', () => '/velomail/startups', async (req) => {
    await keysApi(await withHouse(), 'DELETE', `/${id(req.params.id)}`);
    log('velomail.chave.apagar', `chave ${req.params.id}`);
    return { text: 'Chave apagada.' };
  });
};
