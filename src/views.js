const { containersOf, registrable, DAY } = require('./monitor');
const { groupOf, prefix } = require('./groups');

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const gb = (b) => (b / 1024 ** 3).toFixed(1);
const ago = (ms) => {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 86400) return `${Math.round(s / 3600)} h`;
  return `${Math.round(s / 86400)} d`;
};
const fmtDate = (ms) => new Date(ms).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });

const CSS = `
:root{--bg:#f6f7f9;--card:#fff;--ink:#14171c;--quiet:#5d6573;--line:#e3e6ea;--ok:#127a3e;--warn:#a15c00;--crit:#b3261e;--accent:#ff5a1f}
@media (prefers-color-scheme:dark){:root{--bg:#0f1115;--card:#171a20;--ink:#e8eaee;--quiet:#9aa3b2;--line:#2a2f38;--ok:#4cc27a;--warn:#e0a040;--crit:#ff6b60}}
*{box-sizing:border-box}body{margin:0;font:14px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--ink)}
a{color:inherit}header{display:flex;flex-wrap:wrap;align-items:center;gap:16px;padding:14px 24px;border-bottom:1px solid var(--line);background:var(--card)}
header h1{font-size:17px;margin:0}header h1 span{color:var(--accent)}header .sp{flex:1}header small{color:var(--quiet)}
main{max-width:1200px;margin:0 auto;padding:20px 24px 48px}h2{font-size:15px;margin:28px 0 10px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 16px}
.card h3{margin:0 0 8px;font-size:14px}.kv{display:flex;justify-content:space-between;color:var(--quiet)}.kv b{color:var(--ink);font-weight:600}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:10px;overflow:hidden}
th,td{text-align:left;padding:8px 12px;border-bottom:1px solid var(--line);vertical-align:top}th{font-size:12px;color:var(--quiet);font-weight:600}
tr:last-child td{border-bottom:0}.dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;background:var(--quiet)}
.ok{color:var(--ok)}.ok .dot,.dot.ok{background:var(--ok)}.warning{color:var(--warn)}.dot.warning{background:var(--warn)}.critical{color:var(--crit)}.dot.critical{background:var(--crit)}
.alerts{list-style:none;padding:0;margin:0}.alerts li{background:var(--card);border:1px solid var(--line);border-left:4px solid var(--warn);border-radius:8px;padding:8px 12px;margin-bottom:6px}
.alerts li.critical{border-left-color:var(--crit)}.alerts small{color:var(--quiet);margin-left:8px}
.muted{color:var(--quiet)}.tag{font-size:11px;padding:1px 6px;border:1px solid var(--line);border-radius:10px;color:var(--quiet)}
form.box{max-width:380px;margin:60px auto;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:24px}
form.box h1{font-size:18px;margin:0 0 16px}label{display:block;margin:12px 0 4px;font-weight:600}
input{width:100%;padding:9px 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);font:inherit}
button{margin-top:16px;padding:9px 14px;border:0;border-radius:8px;background:var(--accent);color:#fff;font:inherit;font-weight:600;cursor:pointer}
header button{margin:0;background:none;border:1px solid var(--line);color:var(--ink)}.err{color:var(--crit);margin-top:10px}
nav{display:flex;gap:4px;flex-wrap:wrap}nav a{text-decoration:none;padding:6px 10px;border-radius:8px;color:var(--quiet)}nav a[aria-current]{background:var(--bg);color:var(--ink);font-weight:600}
nav.switch{border:1px solid var(--line);border-radius:10px;padding:2px}nav.switch a[aria-current]{background:var(--accent);color:#fff}
details summary{cursor:pointer;color:var(--quiet);margin:8px 0}code{font-size:12px}
`;

function page(title, body, { refresh = false } = {}) {
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${refresh ? '<meta http-equiv="refresh" content="60">' : ''}<title>${esc(title)}</title><meta name="robots" content="noindex"><style>${CSS}</style></head><body>${body}</body></html>`;
}

// Menu único do painel. Cada área nova acrescenta seu item aqui.
const NAV = [
  ['/', 'Visão geral'], ['/usuarios', 'Usuários'], ['/metricas', 'Métricas'], ['/financeiro', 'Financeiro'],
  ['/campanhas/', 'Campanhas'], ['/esteira', 'Esteira'], ['/auditoria', 'Auditoria'],
];

function header(active = '/', group = 'startups') {
  const base = prefix(group);
  // Campanhas só usa públicos de startups; Auditoria é uma tela só, com filtro de grupo.
  const link = (href) => (href === '/campanhas/' ? href : href === '/auditoria' ? `/auditoria?grupo=${group}` : href === '/' ? base || '/' : base + href);
  const nav = NAV.filter(([href]) => group === 'startups' || href !== '/campanhas/')
    .map(([href, label]) => `<a href="${link(href)}"${href === active ? ' aria-current="page"' : ''}>${label}</a>`).join('');
  const panel = (g, href, label) => `<a href="${href}"${g === group ? ' aria-current="true"' : ''}>${label}</a>`;
  return `<header><h1><a href="${base || '/'}" style="text-decoration:none">Fuse <span>Control</span></a></h1>
<nav class="switch" aria-label="Painel">${panel('startups', '/', 'Startups')}${panel('clientes', '/clientes', 'Clientes')}</nav><nav aria-label="Áreas">${nav}</nav><div class="sp"></div>
<small>atualiza a cada 60s</small><form method="post" action="/logout" style="margin:0"><button>Sair</button></form></header>`;
}

function loginPage(error) {
  return page('Entrar · Fuse Control', `<form class="box" method="post" action="/login">
<h1>Fuse <span style="color:var(--accent)">Control</span></h1>
<label for="email">E-mail</label><input id="email" name="email" type="email" autocomplete="username" required>
<label for="password">Senha</label><input id="password" name="password" type="password" autocomplete="current-password" required>
<label for="code">Código do autenticador</label><input id="code" name="code" inputmode="numeric" pattern="\\d{6}" autocomplete="one-time-code" required>
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ''}<button>Entrar</button></form>`);
}

function setupPage({ token, secret, qr, error }) {
  return page('Primeiro acesso · Fuse Control', `<form class="box" method="post" action="/setup">
<h1>Primeiro acesso</h1><p class="muted">Crie o administrador. Este link só funciona uma vez.</p>
<input type="hidden" name="token" value="${esc(token)}"><input type="hidden" name="secret" value="${esc(secret)}">
<label for="email">E-mail</label><input id="email" name="email" type="email" autocomplete="username" required>
<label for="password">Senha (mínimo 12 caracteres)</label><input id="password" name="password" type="password" minlength="12" autocomplete="new-password" required>
<label>Autenticador (Google Authenticator, Authy, 1Password)</label>
<img src="${qr}" alt="QR Code para cadastrar o Fuse Control no autenticador" width="200" height="200">
<p class="muted">Sem câmera? Digite a chave: <code>${esc(secret)}</code></p>
<label for="code">Código de 6 dígitos que apareceu no app</label><input id="code" name="code" inputmode="numeric" pattern="\\d{6}" autocomplete="one-time-code" required>
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ''}<button>Criar administrador</button></form>`);
}

function appHealth(app, state) {
  const report = state.reports[app.vps];
  const ctrs = containersOf(app, report?.data);
  const up = ctrs.filter((c) => c.State === 'running' && !/\(unhealthy\)/.test(c.Status)).length;
  const bad = ctrs.some((c) => c.State === 'restarting' || /\(unhealthy\)/.test(c.Status));
  const sites = app.domains.map((d) => state.checks[d]).filter(Boolean);
  const down = sites.some((s) => !s.ok);
  const level = bad || down ? 'critical' : sites.some((s) => s.cert_expires && s.cert_expires - state.now < 14 * DAY) ? 'warning' : 'ok';
  return { ctrs, up, level, sites };
}

function overviewPage(state) {
  const { apps, vpsList, vpsInfo, reports, openAlerts, closedAlerts, deploys, now } = state;
  const alertList = openAlerts.length
    ? `<ul class="alerts">${openAlerts.map((a) => `<li class="${a.level}">${esc(a.msg)}<small>desde ${fmtDate(a.opened_at)}</small></li>`).join('')}</ul>`
    : '<p class="ok"><span class="dot"></span>Nenhum problema agora.</p>';

  const vpsCards = vpsList.map((v) => {
    const r = reports[v];
    if (!r) return `<div class="card"><h3>VPS ${v} <span class="muted">${esc(vpsInfo[v] || '')}</span></h3><p class="critical">Ainda sem dados do agente.</p></div>`;
    const d = r.data;
    const diskPct = d.disk[0] ? Math.round((d.disk[1] / d.disk[0]) * 100) : 0;
    const memAvail = d.mem[0] ? Math.round((d.mem[1] / d.mem[0]) * 100) : 0;
    const total = d.containers.length;
    const running = d.containers.filter((c) => c.State === 'running').length;
    const restarting = d.containers.filter((c) => c.State === 'restarting').length;
    const stale = now - r.at > 5 * 60_000;
    return `<div class="card"><h3>VPS ${v} <span class="muted">${esc(vpsInfo[v] || '')}</span></h3>
<div class="kv"><span>Disco</span><b class="${diskPct >= 90 ? 'critical' : diskPct >= 80 ? 'warning' : ''}">${diskPct}% de ${gb(d.disk[0])} GB</b></div>
<div class="kv"><span>RAM disponível</span><b>${gb(d.mem[1])} de ${gb(d.mem[0])} GB (${memAvail}%)</b></div>
<div class="kv"><span>Carga (1 min)</span><b>${esc(d.load1)} / ${esc(d.cpus)} vCPU</b></div>
<div class="kv"><span>Contêineres</span><b>${running} rodando de ${total}${restarting ? ` · <span class="critical">${restarting} em loop</span>` : ''}</b></div>
<div class="kv"><span>Último envio</span><b class="${stale ? 'critical' : ''}">há ${ago(now - r.at)}</b></div></div>`;
  }).join('');

  const rows = apps.map((app) => ({ app, h: appHealth(app, state) }))
    .sort((a, b) => ['critical', 'warning', 'ok'].indexOf(a.h.level) - ['critical', 'warning', 'ok'].indexOf(b.h.level) || a.app.name.localeCompare(b.app.name))
    .map(({ app, h }) => {
      const site = h.sites.length
        ? h.sites.map((s) => `<div class="${s.ok ? 'ok' : 'critical'}"><span class="dot"></span>${esc(s.domain)} <span class="muted">${s.ok ? `${s.ms} ms` : esc(s.error || s.status)}</span></div>`).join('')
        : '<span class="muted">sem domínio</span>';
      const ssl = h.sites.filter((s) => s.cert_expires).map((s) => Math.floor((s.cert_expires - now) / DAY));
      const minSsl = ssl.length ? Math.min(...ssl) : null;
      const regDays = [...new Set(app.domains.map(registrable))].map((n) => state.registrations[n]).filter(Boolean)
        .map((r) => (r.registered ? (r.expires ? Math.floor((r.expires - now) / DAY) : null) : -Infinity)).filter((d) => d !== null);
      const minReg = regDays.length ? Math.min(...regDays) : null;
      const regCell = minReg === null ? '—' : minReg === -Infinity ? 'não registrado' : minReg < 0 ? `vencido há ${-minReg} d` : `${minReg} dias`;
      const regClass = minReg !== null && minReg < 7 ? 'critical' : minReg !== null && minReg < 30 ? 'warning' : '';
      const dep = deploys[app.repo];
      const depCell = dep
        ? `<a href="${esc(dep.url)}" class="${dep.conclusion === 'failure' ? 'critical' : dep.conclusion === 'success' ? 'ok' : 'muted'}">${esc(dep.conclusion || dep.status)}</a> <span class="muted">${dep.created_at ? ago(now - Date.parse(dep.created_at)) : ''}</span>`
        : '<span class="muted">—</span>';
      return `<tr><td><span class="dot ${h.level}"></span><a href="/apps/${esc(app.id)}"><b>${esc(app.name)}</b></a><br><span class="tag">${esc(app.tipo)}</span></td>
<td>${app.vps}</td><td>${site}</td><td class="${minSsl !== null && minSsl < 14 ? 'warning' : ''}">${minSsl !== null ? `${minSsl} dias` : '—'}</td><td class="${regClass}">${regCell}</td>
<td>${app.containers.length ? `${h.up}/${h.ctrs.length}` : '<span class="muted">—</span>'}</td><td>${depCell}</td></tr>`;
    }).join('');

  const uncatalogued = vpsList.map((v) => {
    const list = (reports[v]?.data.containers || []).filter((c) => !state.isCatalogued(c.Names, v));
    if (!list.length) return '';
    return `<details><summary>VPS ${v}: ${list.length} contêineres fora do catálogo</summary>
<table><tr><th>Contêiner</th><th>Status</th></tr>${list.map((c) => `<tr><td>${esc(c.Names)}</td><td>${esc(c.Status)}</td></tr>`).join('')}</table></details>`;
  }).join('');

  const closed = closedAlerts.length
    ? `<details><summary>Últimos alertas resolvidos (${closedAlerts.length})</summary><ul class="alerts">${closedAlerts.map((a) => `<li class="${a.level}">${esc(a.msg)}<small>${fmtDate(a.opened_at)} → ${fmtDate(a.closed_at)}</small></li>`).join('')}</ul></details>`
    : '';

  return page(`${state.group === 'clientes' ? 'Clientes · ' : ''}Fuse Control`, `${header('/', state.group)}<main>
<h2>Alertas (${openAlerts.length})</h2>${alertList}${closed}
<h2>Servidores</h2><div class="grid">${vpsCards}</div>
<h2>Aplicações (${apps.length})</h2>
<table><tr><th>App</th><th>VPS</th><th>Site</th><th>SSL</th><th>Domínio vence</th><th>Contêineres</th><th>Último workflow</th></tr>${rows}</table>
${uncatalogued ? `<h2>Fora do catálogo</h2>${uncatalogued}` : ''}
${state.hasGithub ? '' : '<p class="muted">Status do GitHub Actions desligado: falta o secret GH_TOKEN.</p>'}
</main>`, { refresh: true });
}

function appPage(app, state) {
  const h = appHealth(app, state);
  const dep = state.deploys[app.repo];
  const ctrRows = h.ctrs.map((c) => `<tr><td>${esc(c.Names)}</td><td class="${c.State === 'running' && !/unhealthy/.test(c.Status) ? 'ok' : 'critical'}">${esc(c.Status)}</td><td class="muted">${esc(c.Image)}</td></tr>`).join('');
  const siteRows = h.sites.map((s) => `<tr><td><a href="https://${esc(s.domain)}" target="_blank" rel="noopener">${esc(s.domain)}</a></td>
<td class="${s.ok ? 'ok' : 'critical'}">${s.ok ? `HTTP ${s.status}` : esc(s.error || `HTTP ${s.status}`)}</td><td>${s.ms} ms</td>
<td>${s.cert_expires ? `${fmtDate(s.cert_expires)} (${Math.floor((s.cert_expires - state.now) / DAY)} dias)` : '—'}</td><td class="muted">há ${ago(state.now - s.at)}</td></tr>`).join('');
  return page(`${app.name} · Fuse Control`, `${header('/', groupOf(app))}<main>
<p><a href="${prefix(groupOf(app)) || '/'}">← Todas as aplicações</a></p><h2 style="font-size:20px"><span class="dot ${h.level}"></span>${esc(app.name)} <span class="tag">${esc(app.tipo)}</span></h2>
<div class="grid"><div class="card"><div class="kv"><span>Repositório</span><b><a href="https://github.com/${esc(state.owner)}/${esc(app.repo)}" target="_blank" rel="noopener">${esc(app.repo)}</a></b></div>
<div class="kv"><span>VPS</span><b>${app.vps} · ${esc(state.vpsInfo[app.vps] || '')}</b></div>
<div class="kv"><span>Último workflow</span><b>${dep ? `<a href="${esc(dep.url)}">${esc(dep.conclusion || dep.status)}</a>` : '—'}</b></div></div></div>
<h2>Sites</h2>${siteRows ? `<table><tr><th>Domínio</th><th>Resposta</th><th>Tempo</th><th>SSL vence</th><th>Checado</th></tr>${siteRows}</table>` : '<p class="muted">Sem domínio cadastrado.</p>'}
<h2>Contêineres na VPS ${app.vps}</h2>${ctrRows ? `<table><tr><th>Nome</th><th>Status</th><th>Imagem</th></tr>${ctrRows}</table>` : '<p class="muted">Nenhum contêiner associado.</p>'}
</main>`, { refresh: true });
}

module.exports = { loginPage, setupPage, overviewPage, appPage, page, header, esc, ago, fmtDate, gb };
