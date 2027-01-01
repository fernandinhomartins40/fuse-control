const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { containersOf, registrable, DAY } = require('./monitor');
const { groupOf, prefix, ownsAlert } = require('./groups');
const connector = require('./connector');
const icon = require('./icons');

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const gb = (b) => (b / 1024 ** 3).toFixed(1).replace('.', ',');
const ago = (ms) => {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 86400) return `${Math.round(s / 3600)} h`;
  return plural(Math.round(s / 86400), 'dia', 'dias');
};
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const fmtDate = (ms) => new Date(ms).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });

// O endereço do CSS muda quando o arquivo muda: o navegador nunca fica com a versão velha.
// Endereço de um arquivo de /static com a versão do conteúdo: quando o arquivo muda, o navegador baixa de novo
// (eles ficam guardados por 30 dias). Vale para CSS e para os scripts.
const assetVersions = new Map();
function asset(name) {
  if (!assetVersions.has(name)) assetVersions.set(name, crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname, 'public', name))).digest('hex').slice(0, 10));
  return `/static/${name}?v=${assetVersions.get(name)}`;
}
const CSS_HREF = asset('painel.css');

function page(title, body, { refresh = false, poll = 0, app = true, scripts = [], styles = [] } = {}) {
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
${poll ? `<meta http-equiv="refresh" content="${poll}">` : ''}${refresh ? `<script src="${asset('painel.js')}" defer></script>` : ''}${app ? `<script src="${asset('fuseco.js')}" defer></script>` : ''}${scripts.map((src) => `<script src="${esc(src.startsWith('/static/') ? asset(src.slice(8)) : src)}" defer></script>`).join('')}<title>${esc(title)}</title><meta name="robots" content="noindex"><meta name="theme-color" content="#070b1a">
<link rel="icon" href="/static/favicon-32.png"><link rel="apple-touch-icon" href="/static/apple-touch-icon.png"><link rel="manifest" href="/static/manifest.webmanifest"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="apple-mobile-web-app-title" content="Fuse Control"><link rel="stylesheet" href="${CSS_HREF}">${styles.map((f) => `<link rel="stylesheet" href="${asset(f)}">`).join('')}</head><body${app ? ' class="app"' : ''}>${body}</body></html>`;
}

// Menu do painel: poucas áreas (trilho lateral, ou barra embaixo no celular) e as páginas de cada uma no topo.
// Uma página nova entra em `pages` da sua área: [endereço, nome]. Com 'mais' no fim, só aparece no "Mais" do celular, fora da faixa de páginas.
const AREAS = [
  { id: 'inicio', label: 'Início', icon: 'house', pages: [['/', 'Início'], ['/resumo', 'Números e servidores', 'mais'], ['/avisos', 'Avisos', 'mais']] },
  { id: 'mensagens', label: 'Mensagens', icon: 'messages', pages: [['/mensagens', 'Mensagens']] },
  { id: 'negocio', label: 'Negócio', icon: 'chart-no-axes-column', pages: [['/usuarios', 'Usuários'], ['/metricas', 'Métricas'], ['/financeiro', 'Financeiro']] },
  { id: 'campanhas', label: 'Campanhas', icon: 'megaphone', pages: [['/campanhas/', 'Campanhas']] },
  { id: 'fusai', label: 'Fusai', icon: 'bot', pages: [['/fusai', 'IAs e créditos'], ['/fusai/modelos', 'Modelos e preços'], ['/fusai/clientes', 'Clientes'], ['/fusai/pagamentos', 'Pagamentos'], ['/fusai/uso', 'Uso'], ['/fusai/ajustes', 'Pacotes e ajustes'], ['/startups/fusai', 'Usuários e sistema']] },
  { id: 'velomail', label: 'VeloMail', icon: 'mail', pages: [['/velomail', 'Visão geral'], ['/velomail/contas', 'Contas'], ['/velomail/planos', 'Planos'], ['/velomail/usuarios', 'Usuários'], ['/velomail/entregabilidade', 'Entregabilidade'], ['/velomail/auditoria', 'Auditoria'], ['/velomail/startups', 'Minhas startups']] },
  { id: 'startups', label: 'Startups', icon: 'layout-grid', pages: [['/startups', 'Todas as startups']] },
  { id: 'estrutura', label: 'Estrutura', icon: 'server', pages: [['/dominios', 'Domínios'], ['/esteira', 'Esteira'], ['/auditoria', 'Auditoria'], ['/chaves', 'Chaves']] },
  { id: 'projetos', label: 'Programar', icon: 'terminal', pages: [['/vscode', 'Claude e Codex', 'mais'], ['/projetos', 'Painel de projetos', 'mais'], ['/remoto', 'Tela do computador', 'mais']] },
  { id: 'assistente', label: 'Fuseco', icon: 'sparkles', pages: [['/assistente', 'Fuseco']] },
];
const STARTUPS_ONLY = ['/startups', '/mensagens', '/campanhas/', '/fusai', '/velomail', '/chaves', '/remoto', '/vscode', '/projetos']; // o resto existe nos dois painéis
const BRAND = '<img src="/static/emblema.webp" alt="" width="26" height="32">Fuse Control';

// `inside`: páginas do super-admin de uma startup ({ active, pages }), no lugar das páginas da área.
function header(active = '/', group = 'startups', inside = null) {
  const base = prefix(group);
  // Auditoria é uma tela só, com filtro de grupo; o assistente enxerga os dois painéis.
  const link = (href) => (['/campanhas/', '/assistente', '/remoto', '/vscode', '/projetos', '/avisos', '/mensagens'].includes(href) ? href : href === '/auditoria' ? `/auditoria?grupo=${group}` : href === '/' ? base || '/' : base + href);
  const visible = ([href]) => group === 'startups' || !STARTUPS_ONLY.some((p) => href.startsWith(p));
  const areas = AREAS.map((a) => ({ ...a, pages: a.pages.filter(visible) })).filter((a) => a.pages.length);
  const here = areas.find((a) => a.pages.some(([href]) => href === active)) || areas[0];
  const rail = areas.map((a) => `<a class="area ${a.id}" href="${link(a.pages[0][0])}"${a === here ? ' aria-current="true"' : ''}><i>${icon(a.icon)}</i><span>${a.label}</span></a>`).join('');
  const top = here.pages.filter((p) => !p[2]);
  const sub = inside ? `<nav class="subnav ${here.id}" aria-label="${esc(inside.label)}">${inside.pages.map(([href, label]) => `<a href="${href}"${href === inside.active ? ' aria-current="page"' : ''}>${esc(label)}</a>`).join('')}</nav>` : top.length > 1 ? `<nav class="subnav ${here.id}" aria-label="${here.label}">${top.map(([href, label]) => `<a href="${link(href)}"${href === active ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</nav>` : '';
  const panel = (g, href, label) => `<a href="${href}"${g === group ? ' aria-current="true"' : ''}>${label}</a>`;
  const out = `<form class="out" method="post" action="/logout"><button title="Sair">${icon('log-out')}<span>Sair</span></button></form>`;
  const novos = module.exports.avisosNovos();
  const sino = `<a class="sino" href="/avisos" aria-label="${novos ? `Avisos: ${plural(novos, 'novo', 'novos')}` : 'Avisos'}">${icon('bell')}${novos ? `<b>${novos > 99 ? '99+' : novos}</b>` : ''}</a>`;
  // Celular: barra de app com 5 itens (Fuseco no meio, em destaque) e "Mais" com todas as áreas.
  const tab = (href, ico, label, on, cls = '') => `<a class="tab ${cls}" href="${href}"${on ? ' aria-current="page"' : ''}><i>${icon(ico)}</i><span>${label}</span></a>`;
  const inTabs = ['inicio', 'mensagens', 'assistente', 'projetos'].includes(here.id);
  const more = `<details class="tab more"${inTabs ? '' : ' data-on'}><summary><i>${icon('menu')}</i><span>Mais</span></summary>
<div class="sheet" role="dialog" aria-label="Todas as áreas"><span class="grip" aria-hidden="true"></span>
<nav class="switch" aria-label="Painel">${panel('startups', '/', 'Startups')}${panel('clientes', '/clientes', 'Clientes')}</nav>
${areas.filter((x) => !['inicio', 'assistente', 'mensagens'].includes(x.id)).map((x) => `<section class="sheet-area ${x.id}"><h2><a href="${link(x.pages[0][0])}"${x === here ? ' aria-current="true"' : ''}><i>${icon(x.icon)}</i>${x.label}${icon('chevron-right')}</a></h2><div>${x.pages.map(([href, label]) => `<a href="${link(href)}"${href === active ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</div></section>`).join('')}
<form method="post" action="/logout"><button class="ghost">${icon('log-out')}Sair</button></form></div></details>`;
  const tabbar = `<nav class="tabbar" aria-label="Menu">${tab(base || '/', 'house', 'Início', here.id === 'inicio')}${tab('/mensagens', 'messages', 'Mensagens', here.id === 'mensagens')}${tab('/assistente', 'sparkles', 'Fuseco', here.id === 'assistente', 'star')}${tab('/vscode', 'terminal', 'Programar', here.id === 'projetos')}${more}</nav>`;
  return `<header class="shell"><div class="rail"><a class="mark" href="${base || '/'}" aria-label="Fuse Control"><img src="/static/emblema.webp" alt="" width="30" height="37"></a>${sino}<nav aria-label="Áreas">${rail}</nav>${out}</div>
<div class="topbar"><div class="toprow"><a class="brand" href="${base || '/'}">${BRAND}</a><nav class="switch" aria-label="Painel">${panel('startups', '/', 'Startups')}${panel('clientes', '/clientes', 'Clientes')}</nav>${sino}${out}</div>${sub}</div>${tabbar}</header>`;
}

// Ícone do app: o favicon do site, ou a inicial numa cor fixa dentro da faixa azul–violeta–rosa da marca.
function appLogo(app, icons, size = '') {
  if (icons?.has(app.id)) return `<span class="logo ${size}"><img src="/icones/${esc(app.id)}" alt="" loading="lazy"></span>`;
  const hue = 205 + ([...app.id].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 997, 7) % 110);
  return `<span class="logo ${size}" style="background:hsl(${hue} 65% 48%)" aria-hidden="true">${esc(app.name[0].toUpperCase())}</span>`;
}

const door = (title, form) => page(title, `<div class="door"><div class="door-art"><div class="brand">${BRAND}</div>
<img class="f" src="/static/emblema-hd.webp" alt=""><img class="m" src="/static/mascote.webp" alt=""></div><div class="door-form">${form}</div></div>`, { app: false });

const codeField = (label) => `<label for="code">${label}</label><input id="code" name="code" inputmode="numeric" pattern="\\d{6}" maxlength="6" autocomplete="one-time-code" required>`;

function loginPage(error) {
  return door('Entrar no Fuse Control', `<form class="box" method="post" action="/login">
<h1>Entrar</h1><p>Todas as suas startups em um lugar só.</p>
<label for="email">E-mail</label><input id="email" name="email" type="email" autocomplete="username" required>
<label for="password">Senha</label><input id="password" name="password" type="password" autocomplete="current-password" required>
${codeField('Código do autenticador')}
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ''}<button>Entrar</button></form>`);
}

function setupPage({ token, secret, qr, error }) {
  return door('Primeiro acesso ao Fuse Control', `<form class="box" method="post" action="/setup">
<h1>Primeiro acesso</h1><p>Crie o administrador do painel. Este link só funciona uma vez.</p>
<input type="hidden" name="token" value="${esc(token)}"><input type="hidden" name="secret" value="${esc(secret)}">
<label for="email">E-mail</label><input id="email" name="email" type="email" autocomplete="username" required>
<label for="password">Senha (mínimo 12 caracteres)</label><input id="password" name="password" type="password" minlength="12" autocomplete="new-password" required>
<label>Leia com o app autenticador do celular</label>
<img class="qr" src="${qr}" alt="QR Code para cadastrar o Fuse Control no autenticador" width="200" height="200">
<p class="muted">Sem câmera? Digite a chave: <code>${esc(secret)}</code></p>
${codeField('Código de 6 dígitos que apareceu no app')}
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ''}<button>Criar administrador</button></form>`);
}

const pendingSetupPage = () => door('Fuse Control', '<div class="box"><h1>Fuse Control</h1><p>Use o link de primeiro acesso para criar o administrador.</p></div>');

function appHealth(app, state) {
  const report = state.reports[app.vps];
  const ctrs = containersOf(app, report?.data);
  const up = ctrs.filter((c) => c.State === 'running' && !/\(unhealthy\)/.test(c.Status)).length;
  const bad = ctrs.some((c) => c.State === 'restarting' || /\(unhealthy\)/.test(c.Status));
  const sites = app.domains.map((d) => state.checks[d]).filter(Boolean);
  const down = sites.filter((s) => !s.ok).length;
  // Situação do site (o que o cliente vê); domínio e certificado aparecem nas pendências.
  const regs = [...new Set(app.domains.map(registrable))].map((n) => state.registrations[n]).filter(Boolean);
  const regDays = regs.map((r) => (r.registered ? (r.expires ? Math.floor((r.expires - state.now) / DAY) : null) : -Infinity)).filter((d) => d !== null);
  const domainDays = regDays.length ? Math.min(...regDays) : null;
  const sslSoon = sites.some((s) => s.cert_expires && s.cert_expires - state.now < 14 * DAY);
  const level = bad || down || (domainDays !== null && domainDays < 0) ? 'critical' : sslSoon || (domainDays !== null && domainDays < 30) ? 'warning' : 'ok';
  const label = down ? (down === sites.length ? 'Fora do ar' : 'Um endereço fora') : bad ? 'Serviço com falha' : domainDays !== null && domainDays < 0 ? 'Domínio vencido'
    : level === 'warning' ? (sslSoon ? 'Certificado vencendo' : 'Domínio vencendo') : sites.length ? 'No ar' : ctrs.length ? 'Rodando' : 'Sem site';
  return { ctrs, up, level: label === 'Sem site' ? '' : level, label, sites, domainDays, online: sites.length ? !down : ctrs.length > 0 && !bad };
}

// Alertas: o texto vem do monitor; aqui ganham ícone, explicação em português e o botão que resolve.
const CAUSES = { ENOTFOUND: 'o endereço não existe', ECONNREFUSED: 'o servidor recusou a conexão', TimeoutError: 'demorou demais para responder', ETIMEDOUT: 'demorou demais para responder' };
const ALERT_ICON = { site: 'globe', reg: 'calendar-clock', ssl: 'shield-check', deploy: 'rocket', ctr: 'container', ai: 'bot', disk: 'server', mem: 'server', agent: 'server' };
function alertItem(a, state) {
  const [kind, ...rest] = a.key.split(':');
  const value = rest.join(':');
  const app = state.apps.find((x) => ownsAlert(x, a.key));
  let text = a.msg.replace(/\((\w+)\)$/, (m, c) => (CAUSES[c] ? `(${CAUSES[c]})` : m)).replace('VENCIDO', 'vencido').replace(/(\d+) dia\(s\)/, (m, n) => plural(Number(n), 'dia', 'dias'));
  if (app && text.startsWith(`${app.name}: `)) text = text.slice(app.name.length + 2);
  if (!/^[\w-]+\.\w/.test(text)) text = text[0].toUpperCase() + text.slice(1); // endereço de site fica como é
  const button = (href, label) => `<a class="btn ghost small" href="${esc(href)}" target="_blank" rel="noopener">${label}${icon('external-link')}</a>`;
  const action = kind === 'reg' ? button('https://hpanel.hostinger.com/domains', /não está registrado/.test(a.msg) ? 'Registrar domínio' : 'Renovar domínio')
    : kind === 'site' ? button(`https://${value}`, 'Abrir site')
      : kind === 'ai' ? '<a class="btn ghost small" href="/fusai">Ver créditos</a>' : kind === 'deploy' && state.deploys[value] ? button(state.deploys[value].url, 'Ver no GitHub') : '';
  const op = (dias, rotulo) => `<button class="ghost small" name="dias" value="${dias}">${rotulo}</button>`;
  const adiar = `<details class="adiar"><summary aria-label="Adiar ou ignorar">${icon('ellipsis')}</summary><form method="post" action="/pendencias"><input type="hidden" name="chave" value="${esc(a.key)}">${a.adiado ? op('volta', 'Mostrar de novo') : `${op(1, 'Adiar 1 dia')}${op(7, 'Adiar 7 dias')}${op('sempre', 'Ignorar até resolver')}`}</form></details>`;
  return `<li><span class="sign ${a.level}">${icon(ALERT_ICON[kind] || 'triangle-alert')}</span>
<div><b>${app ? `<a class="name" href="/apps/${esc(app.id)}">${esc(app.name)}</a>` : kind === 'reg' ? `<a class="name" href="/dominios">${esc(value)}</a>` : 'Servidores'}</b>${esc(text)} <small>visto há ${ago(Math.max(0, state.now - a.opened_at))}${a.adiado ? `, ${a.ate ? `volta em ${fmtDate(a.ate)}` : 'ignorado'}` : ''}</small></div><div class="todo-fim">${action}${adiar}</div></li>`;
}

const meter = (label, value, pct, level) => `<div class="meter"><div><span>${label}</span><span>${value}</span></div><i><b class="${level}" style="width:${Math.min(100, pct)}%"></b></i></div>`;

function serverBlock(v, state) {
  const r = state.reports[v];
  const title = `<div class="row"><h3>Servidor ${v}</h3>`;
  if (!r) return `<section>${title}<span class="pill critical">Sem dados</span></div></section>`;
  const d = r.data;
  const disk = d.disk[0] ? Math.round((d.disk[1] / d.disk[0]) * 100) : 0;
  const mem = d.mem[0] ? Math.round((1 - d.mem[1] / d.mem[0]) * 100) : 0;
  const load = d.cpus ? Math.round((d.load1 / d.cpus) * 100) : 0;
  const lv = (n, w, c) => (n >= c ? 'critical' : n >= w ? 'warning' : '');
  const stale = state.now - r.at > 5 * 60_000;
  const running = d.containers.filter((c) => c.State === 'running').length;
  return `<section>${title}<span class="pill ${stale ? 'critical' : 'ok'}">${stale ? `Sem dados há ${ago(state.now - r.at)}` : 'Respondendo'}</span></div>
<p class="muted">${esc(state.vpsInfo[v] || '')}, ${running} de ${d.containers.length} contêineres rodando</p>
${meter('Disco', `${disk}% de ${gb(d.disk[0])} GB`, disk, lv(disk, 80, 90))}${meter('Memória', `${mem}% de ${gb(d.mem[0])} GB`, mem, lv(mem, 85, 95))}${meter('Processador', `${load}%`, load, lv(load, 100, 200))}</section>`;
}

function appPage(app, state) {
  const h = appHealth(app, state);
  const group = groupOf(app);
  const dep = state.deploys[app.repo];
  const alerts = state.openAlerts.filter((a) => ownsAlert(app, a.key));
  const linked = connector.appsWithConnector([app]).length > 0;
  const days = (ms) => Math.floor((ms - state.now) / DAY);
  const siteCards = h.sites.map((s) => {
    const reg = state.registrations[registrable(s.domain)];
    const regDays = reg?.expires ? days(reg.expires) : null;
    return `<div class="card"><div class="row"><h3>${esc(s.domain)}</h3><span class="pill ${s.ok ? 'ok' : 'critical'}">${s.ok ? 'No ar' : 'Fora do ar'}</span></div><div>
<p class="kv"><span>Resposta</span><b>${s.ok ? `${s.ms} ms` : esc(CAUSES[s.error] || s.error || `erro ${s.status}`)}</b></p>
<p class="kv"><span>Certificado de segurança</span><b class="${s.cert_expires && days(s.cert_expires) < 14 ? 'warning' : ''}">${s.cert_expires ? `vence em ${plural(days(s.cert_expires), 'dia', 'dias')}` : '—'}</b></p>
<p class="kv"><span>Domínio</span><b class="${reg && !reg.registered ? 'critical' : regDays !== null && regDays < 7 ? 'critical' : regDays !== null && regDays < 30 ? 'warning' : ''}">${!reg ? '—' : !reg.registered ? 'não registrado' : regDays === null ? 'registrado' : regDays < 0 ? `vencido há ${plural(-regDays, 'dia', 'dias')}` : `vence em ${plural(regDays, 'dia', 'dias')}`}</b></p>
<p class="kv"><span>Última checagem</span><b>há ${ago(state.now - s.at)}</b></p></div></div>`;
  }).join('');
  const ctrRows = h.ctrs.map((c) => {
    const bad = /unhealthy/.test(c.Status) || c.State === 'restarting';
    const on = c.State === 'running' && !bad;
    return `<tr><td>${esc(c.Names)}</td><td><span class="pill ${on ? 'ok' : bad ? 'critical' : ''}">${on ? 'Rodando' : bad ? 'Com falha' : 'Parado'}</span></td><td class="muted">${esc(c.Status)}</td></tr>`;
  }).join('');
  const ext = (href, label, ico, cls = 'ghost') => `<a class="btn ${cls}" href="${esc(href)}" target="_blank" rel="noopener">${icon(ico)}${label}</a>`;
  return page(`${app.name}, Fuse Control`, `${header('/', group)}<main>
<a class="back" href="${prefix(group) || '/'}">${icon('arrow-left')}Início</a>
<div class="head"><div class="id">${appLogo(app, state.icons, 'lg')}<div><h1>${esc(app.name)}</h1><p><span class="pill ${h.level}">${h.label}</span></p></div></div>
<div class="chips">${app.domains[0] ? ext(`https://${app.domains[0]}`, 'Abrir site', 'external-link', '') : ''}${ext(`https://github.com/${state.owner}/${app.repo}`, 'Código', 'folder-git-2')}${dep ? ext(dep.url, dep.conclusion === 'failure' ? 'Publicação falhou' : 'Última publicação', 'rocket') : ''}</div></div>
${alerts.length ? `<section><div class="sec-head"><h2>Precisa de você</h2></div><ul class="todo">${alerts.map((a) => alertItem(a, state)).join('')}</ul></section>` : ''}
<section><div class="sec-head"><h2>Usuários e receita</h2></div><div class="card calm"><span class="sign ${linked ? 'ok' : ''}">${icon('plug')}</span><div>${linked
    ? `<h3>Ligado ao painel</h3><p class="muted">Veja <a href="${prefix(group)}/usuarios?app=${esc(app.id)}">os usuários</a>, <a href="${prefix(group)}/metricas">as métricas</a> e <a href="${prefix(group)}/financeiro">a receita</a> deste app.</p>`
    : '<h3>Ainda não ligado ao painel</h3><p class="muted">Por enquanto só dá para acompanhar a saúde dele. Usuários e receita aparecem quando a ligação for publicada no app.</p>'}</div></div></section>
${siteCards ? `<section><div class="sec-head"><h2>Sites</h2></div><div class="grid">${siteCards}</div></section>` : ''}
${ctrRows ? `<section><div class="sec-head"><h2>Serviços no servidor ${app.vps}</h2><span>${h.up} de ${h.ctrs.length} rodando</span></div><div class="table"><table class="stack">${ctrRows}</table></div></section>` : ''}
</main>`, { refresh: true });
}

// avisosNovos: o servidor troca pela contagem do banco.
module.exports = { avisosNovos: () => 0, CSS_HREF, asset, loginPage, setupPage, pendingSetupPage, appHealth, alertItem, serverBlock, appPage, page, header, icon, appLogo, plural, esc, ago, fmtDate, gb };
