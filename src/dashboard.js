// Início do painel: resumo do assistente, números, pendências e a situação de cada área.
const views = require('./views');
const ai = require('./ai');
const domains = require('./domains');
const connector = require('./connector');
const { observe, hasKey } = require('./assistant');
const { AUDIT_LABEL } = require('./routes/conector');
const { ownsAlert, prefix } = require('./groups');
const { brl } = require('./finance');
const { page, header, icon, appLogo, appHealth, alertItem, serverBlock, plural, esc, ago, fmtDate } = views;

const num = (v) => Number(v || 0).toLocaleString('pt-BR');
const reais = (cents) => brl(cents).replace(/,00$/, '');

// Texto da IA -> HTML seguro: escapa tudo, depois só negrito e listas.
function rich(text) {
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  let html = '', open = false;
  for (const raw of String(text).split('\n')) {
    const item = raw.match(/^\s*(?:[-*•]|\d+[.)])\s+(.+)/);
    if (Boolean(item) !== open) { html += item ? '<ul>' : '</ul>'; open = Boolean(item); }
    const line = raw.replace(/^#+\s*/, '').trim();
    if (item) html += `<li>${inline(item[1])}</li>`;
    else if (line) html += `<p>${inline(line)}</p>`;
  }
  return html + (open ? '</ul>' : '');
}

const observations = (list) => list.map((o) => `<li><a class="${o.tone}" href="${esc(o.href)}">${icon(o.icon)}<span>${esc(o.text)}</span></a></li>`).join('');

function signupChart(p, base) {
  if (!p.linked) return `<div class="card chart"><h2>Cadastros</h2><p class="muted">Aparecem aqui quando houver apps ligados ao painel.</p></div>`;
  if (!p.ready) return `<div class="card chart"><h2>Cadastros</h2><p class="muted">Lendo os números dos apps pela primeira vez. Leva alguns minutos.</p></div>`;
  const max = Math.max(1, ...p.days.map((d) => d.signups));
  const pct = p.before ? Math.round(((p.week - p.before) / p.before) * 100) : null;
  const label = (d) => d.split('-').reverse().slice(0, 2).join('/');
  const delta = pct === null ? '' : `<span class="pill ${pct < 0 ? 'warning' : 'ok'}">${icon(pct < 0 ? 'trending-down' : 'trending-up')}${Math.abs(pct)}% ${pct < 0 ? 'a menos' : 'a mais'}</span>`;
  return `<a class="card chart" href="${base}/metricas"><div class="row"><h2>Cadastros em 7 dias</h2>${delta}</div><p class="big">${num(p.week)}</p><p class="muted">${num(p.before)} nos 7 dias anteriores</p>
<div class="days" role="img" aria-label="Cadastros por dia: ${p.days.map((d) => `${label(d.day)}, ${d.signups}`).join('; ')}">${p.days.map((d, i) => `<span class="${i >= 7 ? 'now' : ''}" title="${label(d.day)}: ${num(d.signups)}"><em>${num(d.signups)}</em><i style="height:${Math.round((d.signups / max) * 100)}%"></i></span>`).join('')}</div>
<div class="days-axis" aria-hidden="true"><span>${label(p.days[0].day)}</span><span>${label(p.days[7].day)}</span><span>hoje</span></div></a>`;
}

const tile = (color, href, ico, label, value, sub) => `<a class="kpi ${color}" href="${href}"><span>${icon(ico)}${label}</span><b>${value}</b><small>${sub}</small></a>`;

function kpis(state, x, online) {
  const { p, campaigns: c } = x;
  const base = prefix(state.group);
  const or = (v) => (p.ready ? v : '—');
  const list = [
    tile('green', `${base}/financeiro`, 'wallet', 'Receita do mês', or(reais(p.mrr + p.oneTime)), p.ready ? `${p.oneTime ? `${reais(p.mrr)} de mensalidade` : plural(p.subscribers, 'assinante', 'assinantes')}${p.pastDue ? `, ${num(p.pastDue)} em atraso` : ''}` : 'lendo os apps'),
    tile('blue', `${base}/metricas`, 'users', 'Ativos no mês', or(num(p.mau)), p.ready ? `${num(p.dau)} hoje` : 'lendo os apps'),
    tile('violet', `${base}/metricas`, 'circle-check', 'Pagantes', or(num(p.paying)), p.ready ? `de ${num(p.users)} pessoas cadastradas` : 'lendo os apps'),
  ];
  if (state.group === 'clientes') list.push(tile('pink', '/clientes/usuarios', 'user-round-check', 'Esperando aprovação', or(num(p.pending)), 'pessoas na fila'));
  else {
    const today = c ? c.agenda.filter((a) => a.status === 'pending').length : 0;
    list.push(tile('pink', '/campanhas/', 'megaphone', 'Mensagens hoje', c ? num(c.whatsapp.sentToday) : '—', c ? (today ? `${plural(today, 'envio', 'envios')} ainda na agenda` : 'nada mais na agenda') : 'Campanhas não respondeu'));
    const worst = x.credits.filter((i) => i.using && i.balanceUsd !== null).sort((a, b) => (a.days ?? 9999) - (b.days ?? 9999))[0];
    list.push(worst ? tile('cyan', '/fusai', 'bot', `Crédito ${esc(worst.name)}`, ai.usd(worst.balanceUsd), worst.days === null ? 'sem gasto recente' : worst.days < 1 ? 'acaba hoje' : `dura ${plural(worst.days, 'dia', 'dias')}`)
      : tile('cyan', '/fusai', 'bot', 'Crédito das IAs', '—', 'veja os saldos'));
  }
  list.push(tile('orange', `${base}/resumo#apps`, 'globe', 'No ar', `${online}<i> de ${state.apps.length}</i>`, state.group === 'clientes' ? 'aplicações' : 'startups'));
  return list.join('');
}

function overviewPage(state, x) {
  const { apps, vpsList, reports, openAlerts, closedAlerts, now, group } = state;
  const { p, campaigns: c, analysis, costs, audit, caixa, completo } = x;
  const base = prefix(group);
  const noun = group === 'clientes' ? 'aplicações de clientes' : 'startups';
  const list = apps.map((app) => ({ app, h: appHealth(app, state) }));
  const rank = { critical: 0, warning: 1, ok: 2, '': 3 };
  list.sort((a, b) => rank[a.h.level] - rank[b.h.level] || (p.byApp[b.app.id]?.mau || 0) - (p.byApp[a.app.id]?.mau || 0) || a.app.name.localeCompare(b.app.name));
  const online = list.filter((i) => i.h.online).length;
  const urgent = openAlerts.filter((a) => a.level === 'critical').length;
  const hour = Number(new Date(now - 3 * 3600_000).toISOString().slice(11, 13));
  const hello = hour < 5 || hour >= 18 ? 'Boa noite' : hour < 12 ? 'Bom dia' : 'Boa tarde';

  // Resumo do assistente: a análise da IA, se houver; senão, as regras do próprio painel.
  const seen = observe(state, p);
  const brief = analysis && group !== 'clientes'
    ? `<ul class="seen">${analysis.items.map((t) => `<li><a href="/assistente">${icon('sparkles')}<span>${rich(t).replace(/^<p>|<\/p>$/g, '')}</span></a></li>`).join('')}</ul><small>Análise da IA há ${ago(Math.max(0, now - analysis.at))}</small>`
    : `<ul class="seen">${observations(seen.slice(0, 4)) || `<li><a class="good" href="/assistente">${icon('circle-check')}<span>Nada fora do normal agora.</span></a></li>`}</ul>`;

  const MAX = 4;
  const todoList = (items) => `<ul class="todo">${items.map((a) => alertItem(a, state)).join('')}</ul>`;
  const todo = openAlerts.length
    ? todoList(openAlerts.slice(0, MAX)) + (openAlerts.length > MAX ? `<details class="fold more"><summary>Mostrar mais ${openAlerts.length - MAX}</summary>${todoList(openAlerts.slice(MAX))}</details>` : '')
    : `<div class="card calm"><span class="sign ok">${icon('circle-check')}</span><div><h3>Nada pendente</h3><p class="muted">Sites, domínios e servidores estão em ordem.</p></div></div>`;
  const closed = closedAlerts.length
    ? `<details class="fold more"><summary>Resolvidos recentemente (${closedAlerts.length})</summary><div>${closedAlerts.map((a) => `<p class="kv"><span>${esc(a.msg)}</span><b>${fmtDate(a.closed_at)}</b></p>`).join('')}</div></details>` : '';

  const snoozed = state.snoozedAlerts || [];
  const adiados = snoozed.length ? `<details class="fold more"><summary>Adiados e ignorados (${snoozed.length})</summary>${todoList(snoozed)}</details>` : '';

  // Pessoas e envios que esperam uma decisão vêm antes dos avisos do sistema.
  const linha = (nivel, ico, titulo, texto, href, botao) => `<li><span class="sign ${nivel}">${icon(ico)}</span><div><b>${titulo}</b>${texto}</div><div class="todo-fim"><a class="btn small" href="${href}">${botao}</a></div></li>`;
  const gente = [];
  const esperam = (caixa?.conversas || []).filter((m) => m.espera);
  if (esperam.length) gente.push(linha('critical', 'messages', esperam.length === 1 ? '1 pessoa esperando resposta' : `${esperam.length} pessoas esperando resposta`, esc(esperam.slice(0, 3).map((m) => m.nome || m.telefone || 'Sem nome').join(', ')), '/mensagens', 'Responder'));
  const caidos = (caixa?.numeros || []).filter((n) => !n.ligado && !n.protegido);
  if (caidos.length) gente.push(linha('warning', 'megaphone', 'WhatsApp desligado', esc(caidos.map((n) => n.nome).join(', ')), '/campanhas/#hoje', 'Conectar'));
  const naoSaiu = (c?.agenda || []).filter((a) => a.status === 'failed');
  if (naoSaiu.length) gente.push(linha('warning', 'triangle-alert', naoSaiu.length === 1 ? '1 envio de hoje não saiu' : `${naoSaiu.length} envios de hoje não saíram`, esc(naoSaiu[0].title), '/campanhas/#agendamentos', 'Ver'));
  if (p.pending) gente.push(linha('', 'user-round-check', p.pending === 1 ? '1 cadastro esperando aprovação' : `${num(p.pending)} cadastros esperando aprovação`, 'Nos apps ligados ao painel', `${base}/usuarios?status=pending`, 'Aprovar'));
  const decidir = gente.length ? `<ul class="todo">${gente.join('')}</ul>` : '';

  // Blocos menores: cada um leva à sua área.
  const block = (title, href, label, body) => `<section class="card block"><div class="row"><h2>${title}</h2><a href="${href}">${label}</a></div>${body}</section>`;
  const kv = (k, v, cls = '') => `<p class="kv"><span>${k}</span><b class="${cls}">${v}</b></p>`;
  const blocks = [];
  if (p.ready) {
    const margin = p.mrr + p.oneTime - costs;
    blocks.push(block('Dinheiro do mês', `${base}/financeiro`, 'Ver financeiro', `<div>${kv('Mensalidades', brl(p.mrr))}${kv('Vendas avulsas em 30 dias', brl(p.oneTime))}${kv('Custos', costs ? brl(costs) : '<a href="' + base + '/financeiro">cadastrar</a>')}${kv('Sobra', brl(margin), margin < 0 ? 'critical' : 'ok')}</div>`));
    const top = Object.values(p.byApp).filter((i) => i.at).sort((a, b) => b.week - a.week).slice(0, 5);
    const maxTop = Math.max(1, ...top.map((i) => i.week));
    blocks.push(block('Quem mais cresceu', `${base}/metricas`, 'Ver métricas', `<ol class="rank">${top.map((i) => `<li>${appLogo(i.app, state.icons, 'sm')}<div><span><a href="/apps/${esc(i.app.id)}">${esc(i.app.name)}</a><b>${num(i.week)}</b></span><i class="bar" style="width:${(i.week / maxTop) * 100}%"></i></div></li>`).join('')}</ol><p class="muted">Cadastros nos últimos 7 dias.</p>`));
  }
  if (group !== 'clientes') {
    const using = x.credits.filter((i) => i.using);
    const lv = { ok: 'ok', warning: 'warning', critical: 'critical' };
    blocks.push(block('Créditos das IAs', '/fusai', 'Ver Fusai', using.length ? `<div>${using.map((i) => kv(esc(i.name), i.balanceUsd === null ? 'informe o saldo' : `${ai.usd(i.balanceUsd)}${i.days === null ? '' : `<small>${i.days < 1 ? 'acaba hoje' : i.days > 365 ? 'mais de 1 ano' : plural(i.days, 'dia', 'dias')}</small>`}`, lv[i.level] || '')).join('')}</div>` : '<p class="muted">Os saldos aparecem quando a Fusai estiver ligada ao painel.</p>'));
    if (c) {
      const w = c.whatsapp;
      const st = { sent: ['ok', 'Feito'], pending: ['', 'Aguardando'], failed: ['critical', 'Não saiu'], canceled: ['', 'Cancelado'] };
      blocks.push(block('Campanhas hoje', '/campanhas/', 'Abrir campanhas', `<div>${kv('WhatsApp', w.state === 'ready' ? `${num(w.sentToday)} de ${num(w.limit)} enviadas` : 'desconectado', w.state === 'ready' ? '' : 'warning')}${kv('Instagram', c.instagram.accounts ? plural(c.instagram.accounts, 'conta', 'contas') : 'sem conta')}${kv('Facebook', c.facebook.accounts ? plural(c.facebook.accounts, 'página', 'páginas') : 'sem página')}</div>
${c.agenda.length ? `<ol class="agenda">${c.agenda.slice(0, 4).map((a) => `<li><b>${esc(a.time)}</b><span>${esc(a.title)}</span><em class="pill ${st[a.status]?.[0] || ''}">${st[a.status]?.[1] || ''}</em></li>`).join('')}</ol>` : '<p class="muted">Nada na agenda de hoje.</p>'}`));
    }
  }
  const due = (state.domains || []).filter((d) => !d.muted).map((d) => domains.describe(d, state))
    .filter((d) => (group === 'clientes' ? d.users.length : true) && d.days !== null && d.days >= 0).sort((a, b) => a.days - b.days).slice(0, 5);
  if (due.length) blocks.push(block('Próximos domínios a vencer', `${base}/dominios`, 'Ver domínios', `<div>${due.map((d) => kv(esc(d.name), d.days === 0 ? 'hoje' : `em ${plural(d.days, 'dia', 'dias')}`, d.days < 7 ? 'critical' : d.days < 30 ? 'warning' : '')).join('')}</div>`));
  const deploys = apps.map((a) => ({ a, d: state.deploys[a.repo] })).filter((i) => i.d?.created_at).sort((m, n) => String(n.d.created_at).localeCompare(m.d.created_at)).slice(0, 5);
  if (deploys.length) blocks.push(block('Últimas publicações', `${base}/esteira`, 'Ver esteira', `<div>${deploys.map(({ a, d }) => `<p class="kv"><span><a href="${esc(d.url)}" target="_blank" rel="noopener">${esc(a.name)}</a> há ${ago(Math.max(0, now - Date.parse(d.created_at)))}</span><b class="${d.conclusion === 'success' ? 'ok' : d.conclusion === 'failure' ? 'critical' : ''}">${d.conclusion === 'success' ? 'Deu certo' : d.conclusion === 'failure' ? 'Falhou' : d.status === 'completed' ? 'Cancelada' : 'Em andamento'}</b></p>`).join('')}</div>`));
  if (audit.length) blocks.push(block('O que foi feito', `/auditoria?grupo=${group}`, 'Ver tudo', `<div>${audit.map((r) => kv(`${esc(AUDIT_LABEL[r.action] || r.action)}${r.target ? ` <em>${esc(r.target)}</em>` : ''}`, `há ${ago(Math.max(0, now - r.at))}`)).join('')}</div>`));

  const tiles = list.map(({ app, h }) => {
    const n = p.byApp[app.id];
    const ms = h.sites.filter((s) => s.ok).map((s) => s.ms);
    const alerts = openAlerts.filter((a) => ownsAlert(app, a.key)).length;
    return `<a class="app-tile" href="/apps/${esc(app.id)}">${appLogo(app, state.icons)}<div style="min-width:0"><h3>${esc(app.name)}</h3><small>${esc(app.domains[0] || 'sem site')}</small></div>
${n?.at ? `<dl class="mini"><div><dt>Ativos</dt><dd>${num(n.mau)}</dd></div><div><dt>Na semana</dt><dd>${num(n.week)}</dd></div><div><dt>Pagantes</dt><dd>${num(n.paying)}</dd></div></dl>` : ''}
<div class="foot"><span class="pill ${h.level}">${h.label}</span><span>${alerts > 1 ? plural(alerts, 'aviso', 'avisos') : ms.length ? `${Math.max(...ms)} ms` : ''}</span></div></a>`;
  }).join('');

  const uncatalogued = vpsList.map((v) => {
    const cs = (reports[v]?.data.containers || []).filter((i) => !state.isCatalogued(i.Names, v));
    return cs.length ? `<details class="fold"><summary>Servidor ${v}: ${plural(cs.length, 'contêiner que não pertence', 'contêineres que não pertencem')} a nenhum app</summary>
<div><table>${cs.map((i) => `<tr><td>${esc(i.Names)}</td><td class="muted">${esc(i.Status)}</td></tr>`).join('')}</table></div></details>` : '';
  }).join('');

  const pend = `<section id="pendencias"><div class="sec-head"><h2>Precisa de você</h2><span>${openAlerts.length + gente.length || ''}</span></div>${decidir}${openAlerts.length || !gente.length ? todo : ''}${adiados}${closed}</section>`;
  const cheio = `<section class="bento">${signupChart(p, base)}<div class="kpis">${kpis(state, x, online)}</div></section>
<div class="cols">${pend}
<section id="servidores"><div class="sec-head"><h2>Servidores</h2></div><div class="card servers">${vpsList.map((v) => serverBlock(v, state)).join('')}</div></section></div>
${blocks.length ? `<div class="blocks">${blocks.join('')}</div>` : ''}
<section id="apps"><div class="sec-head"><h2>${group === 'clientes' ? 'Aplicações de clientes' : 'Suas startups'}</h2><span>${connector.appsWithConnector(apps).length} de ${apps.length} mandam números para o painel</span></div><div class="apps">${tiles}</div></section>
${uncatalogued ? `<section style="display:grid;gap:10px">${uncatalogued}</section>` : ''}`;
  const atalho = (href, ico, titulo) => `<a class="atalho" href="${href}">${icon(ico)}${titulo}</a>`;
  const curto = `${pend}
${group === 'clientes' ? '' : `<nav class="atalhos" aria-label="Atalhos">${atalho('/vscode', 'terminal', 'Programar')}${atalho('/campanhas/#agendamentos', 'calendar-clock', 'Agenda de envios')}${atalho('/campanhas/#campanhas', 'megaphone', 'Campanhas')}${atalho('/startups', 'layout-grid', 'Startups')}</nav>`}
<section class="kpis curto">${kpis(state, x, online)}</section>
<p><a class="btn ghost largo" href="${base}/resumo">${icon('chart-no-axes-column')}Ver todos os números, servidores e apps</a></p>`;

  return page(`${group === 'clientes' ? 'Clientes' : 'Início'}, Fuse Control`, `${header(completo ? '/resumo' : '/', group)}
<div class="hero${completo ? '' : ' hero-curto'}"><div class="hero-say"><h1>${hello}. ${openAlerts.length + gente.length ? `${plural(openAlerts.length + gente.length, 'coisa precisa', 'coisas precisam')} de você` : 'Está tudo funcionando'}</h1>
<p>${urgent ? `${plural(urgent, 'é urgente', 'são urgentes')}. ` : ''}${online === apps.length ? `Todas as ${apps.length} ${noun} estão no ar.` : `${online} de ${apps.length} ${noun} no ar.`}</p>
<form class="ask-bar" method="post" action="/assistente"><label class="vh" for="q">Perguntar ao assistente</label>${icon('sparkles')}<input id="q" name="q" maxlength="1500" autocomplete="off" placeholder="${hasKey() ? 'Pergunte ao assistente' : 'Ligue o assistente para perguntar'}" required><button>${icon('arrow-up')}<span class="vh">Perguntar</span></button></form></div>
<div class="hero-brief"><h2>O que está acontecendo</h2>${brief}</div></div>
<main>
${completo ? cheio : curto}
</main>`, { refresh: true });
}

module.exports = { overviewPage, rich, observations };
