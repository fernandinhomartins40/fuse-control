// Computador remoto: o agente do PC (desktop/fuse-remoto.py) manda a tela e busca os comandos por HTTP,
// com a chave fixa REMOTE_TOKEN. Quem vê e controla é o dono logado no painel (senha + autenticador).
// Tudo em memória: um computador, um dono. shortcut: um PC só; para vários, indexar o estado por id do agente.
const crypto = require('crypto');
const express = require('express');

const state = { accounts: { atual: null, contas: [], perfis: [], login: null }, frame: null, ver: 0, w: 0, h: 0, at: 0, agentAt: 0, events: [], viewerAt: 0, frameWaiters: new Set(), eventWaiter: null, audited: 0, vscode: new Map() };
const KEYS = new Set(['enter', 'esc', 'tab', 'backspace', 'delete', 'up', 'down', 'left', 'right', 'home', 'end', 'page_up', 'page_down', 'space', 'win', 'f5']);
const COMBOS = new Set(['ctrl+c', 'ctrl+v', 'ctrl+a', 'ctrl+z', 'ctrl+s', 'ctrl+l', 'ctrl+t', 'ctrl+w', 'ctrl+enter', 'alt+tab', 'alt+f4', 'win+d', 'ctrl+shift+p', 'ctrl+`']);

function agentOk(req) {
  const key = process.env.REMOTE_TOKEN || '';
  const got = String(req.get('authorization') || '').replace(/^Bearer /, '');
  return key.length >= 32 && got.length === key.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(key));
}
const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };

// Só comandos conhecidos chegam ao PC.
function cleanEvent(e) {
  const x = num(e?.x, 0, 1), y = num(e?.y, 0, 1);
  switch (e?.t) {
    case 'click': case 'dblclick': case 'right': case 'move': case 'down': case 'up':
      return x === null || y === null ? null : { t: e.t, x, y };
    case 'scroll': { const dy = num(e.dy, -50, 50); return dy === null ? null : { t: 'scroll', dy, ...(x !== null && y !== null && { x, y }) }; }
    case 'text': { const s = String(e.s ?? ''); return s && s.length <= 2000 ? { t: 'text', s } : null; }
    case 'key': return KEYS.has(e.k) ? { t: 'key', k: e.k } : null;
    case 'combo': return COMBOS.has(e.k) ? { t: 'combo', k: e.k } : null;
    // Trocar a conta do Claude Code: só para uma conta que o próprio PC informou ter salva.
    case 'conta': return state.accounts.contas.some((c) => c.email === e.email) ? { t: 'conta', email: e.email } : null;
    // Entrar numa conta pelo perfil do Chrome dela (só perfis que o PC informou).
    case 'conta_login': return state.accounts.perfis.some((p) => p.perfil === e.perfil) ? { t: 'conta_login', perfil: e.perfil } : null;
    default: return null;
  }
}

// ---- VS Code (plugin em desktop/vscode): cada janela aberta manda suas abas e botões ----
const texto = (v, max) => String(v ?? '').slice(0, max);
const indice = (v) => { const n = Number(v); return Number.isInteger(n) && n >= 0 && n < 500 ? n : null; };
function cleanJanela(b) {
  if (!/^[0-9a-f-]{36}$/.test(b?.id || '')) return null;
  const abas = (Array.isArray(b.abas) ? b.abas : []).slice(0, 80).map((a) => ({ g: indice(a?.g), i: indice(a?.i), nome: texto(a?.nome, 200), ativa: a?.ativa === true, visivel: a?.visivel === true, alterada: a?.alterada === true })).filter((a) => a.g !== null && a.i !== null);
  const botoes = (Array.isArray(b.botoes) ? b.botoes : []).slice(0, 80).filter((x) => /^[\w:.-]{1,120}$/.test(x?.k || '')).map((x) => ({ k: x.k, nome: texto(x.nome, 60), grupo: x.grupo === 'acao' ? 'acao' : 'plugin' }));
  return { id: b.id, nome: texto(b.nome, 120), foco: b.foco === true, abas, botoes };
}
// Só vale o que a própria janela informou ter.
function cleanAcao(j, b) {
  if (b?.acao === 'janela') return { acao: 'janela' };
  if (b?.acao === 'botao') return j.botoes.some((x) => x.k === b.k) ? { acao: 'botao', k: b.k } : null;
  if (b?.acao === 'aba' || b?.acao === 'fechar') return j.abas.some((a) => a.g === b.g && a.i === b.i && a.nome === b.nome) ? { acao: b.acao, g: b.g, i: b.i, nome: b.nome } : null;
  return null;
}
function janelas() {
  for (const [id, j] of state.vscode) if (Date.now() - j.at > 45000) state.vscode.delete(id); // fechou
  return [...state.vscode.values()];
}

module.exports = (app, ctx) => {
  const { views, requireLogin, audit } = ctx;
  const { icon } = views;
  const viewing = () => Date.now() - state.viewerAt < 15000;

  // ---- Agente do PC ----
  app.post('/api/remoto/tela', express.raw({ type: 'image/jpeg', limit: '4mb' }), (req, res) => {
    if (!agentOk(req)) return res.status(401).json({ error: 'chave inválida' });
    state.agentAt = Date.now();
    // Posição real do mouse no PC ("x,y" de 0 a 1), para a seta do celular acompanhar.
    const c = String(req.get('x-cursor') || '').match(/^(0(?:\.\d+)?|1(?:\.0+)?),(0(?:\.\d+)?|1(?:\.0+)?)$/);
    if (c) state.cursor = `${c[1]},${c[2]}`;
    if (Buffer.isBuffer(req.body) && req.body.length) {
      state.frame = req.body;
      state.w = Number(req.get('x-width')) || 0;
      state.h = Number(req.get('x-height')) || 0;
      state.at = Date.now();
      state.ver++;
      for (const w of state.frameWaiters) w();
      state.frameWaiters.clear();
    }
    res.json({ watching: viewing() });
  });
  // Contas do Claude Code salvas no PC (só e-mail e nome; o login fica no computador).
  app.post('/api/remoto/contas', express.json({ limit: '16kb' }), (req, res) => {
    if (!agentOk(req)) return res.status(401).json({ error: 'chave inválida' });
    const contas = [].concat(req.body?.contas || []).filter((c) => /^[^@\s]+@[^@\s]+$/.test(c?.email)).slice(0, 10).map((c) => ({ email: String(c.email), name: c.name ? String(c.name).slice(0, 80) : null }));
    const perfis = [].concat(req.body?.perfis || []).filter((p) => /^[\w .-]{1,40}$/.test(p?.perfil || '')).slice(0, 40).map((p) => ({ perfil: String(p.perfil), nome: p.nome ? String(p.nome).slice(0, 60) : null, email: p.email ? String(p.email).slice(0, 120) : null }));
    const l = req.body?.login;
    const login = l && typeof l === 'object' && l.estado ? { perfil: String(l.perfil || ''), estado: String(l.estado), msg: String(l.msg || '').slice(0, 200) } : null;
    state.accounts = { atual: typeof req.body?.atual === 'string' ? req.body.atual : null, contas, perfis, login, at: Date.now() };
    res.json({ ok: true });
  });
  // Espera comandos até 20 s (o agente pergunta de novo logo em seguida).
  app.get('/api/remoto/comandos', (req, res) => {
    if (!agentOk(req)) return res.status(401).json({ error: 'chave inválida' });
    state.agentAt = Date.now();
    let timer;
    const reply = () => { clearTimeout(timer); state.eventWaiter = null; res.json({ events: state.events.splice(0), watching: viewing() }); };
    if (state.events.length) return reply();
    if (state.eventWaiter) state.eventWaiter(); // só um agente esperando por vez
    timer = setTimeout(reply, 20000);
    state.eventWaiter = reply;
    req.on('close', () => { clearTimeout(timer); if (state.eventWaiter === reply) state.eventWaiter = null; });
  });

  app.post('/api/remoto/vscode', express.json({ limit: '64kb' }), (req, res) => {
    if (!agentOk(req)) return res.status(401).json({ error: 'chave inválida' });
    const j = cleanJanela(req.body);
    if (!j) return res.status(400).json({ error: 'janela inválida' });
    const antes = state.vscode.get(j.id);
    if (!antes && janelas().length >= 30) return res.status(429).json({ error: 'janelas demais' });
    if (j.foco) for (const o of state.vscode.values()) o.foco = false;
    state.vscode.set(j.id, Object.assign(antes || { fila: [], espera: null }, j, { at: Date.now() })); // o mesmo objeto: há um pedido esperando nele
    res.json({ ok: true });
  });
  app.get('/api/remoto/vscode/comandos', (req, res) => {
    if (!agentOk(req)) return res.status(401).json({ error: 'chave inválida' });
    const j = state.vscode.get(String(req.query.id));
    if (!j) return res.json({ conhecida: false }); // o painel reiniciou: a janela se apresenta de novo
    j.at = Date.now();
    let timer;
    const reply = () => { clearTimeout(timer); j.espera = null; j.at = Date.now(); res.json({ acoes: j.fila.splice(0) }); };
    if (j.fila.length) return reply();
    j.espera?.();
    timer = setTimeout(reply, 20000);
    j.espera = reply;
    res.on('close', () => { clearTimeout(timer); if (j.espera === reply) j.espera = null; });
  });

  // ---- Dono, no painel ----
  app.get('/remoto/vscode', requireLogin, (req, res) => res.json({ janelas: janelas().map(({ id, nome, foco, abas, botoes }) => ({ id, nome, foco, abas, botoes })) }));
  app.post('/remoto/vscode', requireLogin, express.json({ limit: '4kb' }), (req, res) => {
    const j = janelas().find((x) => x.id === req.body?.id);
    if (!j) return res.status(404).json({ error: 'Esta janela do VS Code fechou.' });
    const a = cleanAcao(j, req.body);
    if (!a) return res.status(400).json({ error: 'A lista mudou. Tente de novo.' });
    j.fila.push(a);
    if (j.fila.length > 50) j.fila.shift();
    j.espera?.();
    res.json({ ok: true });
  });
  app.get('/remoto', requireLogin, (req, res) => {
    if (Date.now() - state.audited > 30 * 60000) { audit({ action: 'remoto.abrir' }); state.audited = Date.now(); }
    res.send(views.page('Computador, Fuse Control', `${views.header('/remoto')}<main class="remote-main">
<div class="rm-top">
  <div><h1>Computador</h1><p><span id="rm-status" class="rm-dot">Conectando</span></p></div>
  <a class="btn" href="/vscode#/pc">Janelas e programas</a>
  <a class="btn" href="/vscode">Programar</a>
  <button id="rm-full-top" class="btn" type="button">${icon('maximize')}Tela cheia</button>
</div>
<div id="rm-wrap" class="rm-wrap">
<div id="rm-vsc" class="rm-vsc" hidden>
  <div class="rv-top"><label class="vh" for="rv-win">Janela do VS Code</label><select id="rv-win"></select>
    <button type="button" data-rv="plugin" aria-expanded="false">Plugins</button><button type="button" data-rv="acao" aria-expanded="false">Ações</button></div>
  <div id="rv-tabs" class="rv-tabs" role="group" aria-label="Abas do VS Code"></div>
  <div id="rv-panel" class="rv-panel" hidden></div>
</div>
<div id="rm-stage" class="rm-stage">
  <div id="rm-view" class="rm-view"><img id="rm-screen" alt="Tela do computador" draggable="false"><span id="rm-cursor" class="rm-cursor" aria-hidden="true"></span></div>
  <div class="rm-dock">
    <button id="rm-kbd-btn" type="button" aria-label="Abrir o teclado">${icon('keyboard')}</button>
    <button id="rm-more-btn" type="button" aria-label="Atalhos" aria-expanded="false">${icon('ellipsis')}</button>
    <button id="rm-full-btn" type="button" aria-label="Tela cheia">${icon('maximize')}</button>
  </div>
  <div id="rm-keys" class="rm-keys" hidden>${[['esc', 'Esc'], ['tab', 'Tab'], ['enter', 'Enter'], ['backspace', '⌫'], ['up', '↑'], ['down', '↓'], ['left', '←'], ['right', '→'], ['page_up', 'PgUp'], ['page_down', 'PgDn']].map(([k, l]) => `<button type="button" data-key="${k}">${l}</button>`).join('')}
${[['ctrl+c', 'Copiar'], ['ctrl+v', 'Colar'], ['ctrl+a', 'Tudo'], ['ctrl+z', 'Desfazer'], ['ctrl+s', 'Salvar'], ['alt+tab', 'Alt+Tab'], ['win+d', 'Área de trab.'], ['ctrl+enter', 'Ctrl+Enter']].map(([k, l]) => `<button type="button" data-combo="${k}">${l}</button>`).join('')}
    <button type="button" data-mode="toque" class="rm-mode">Modo toque</button><button type="button" data-mode="mouse" class="rm-mode">Modo mouse</button>
    <button type="button" data-right>Botão direito</button><button type="button" data-zoom-reset>Zoom normal</button></div>
  <textarea id="rm-kbd" class="rm-kbd" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" aria-label="Teclado do computador"></textarea>
</div>
</div>
<details class="rm-help"><summary>Como usar</summary><ul>
  <li><b>VS Code</b>: escolha a janela, toque na aba para abrir e no × para fechar. <b>Plugins</b> troca entre Claude, Codex, arquivos e terminal; <b>Ações</b> abre conversa nova, aumenta a letra e deixa só a aba na tela.</li>
  <li><b>Modo toque</b> (padrão): toque onde quer clicar; segure um pouco = botão direito; arraste = selecionar ou mover.</li>
  <li><b>Modo mouse</b> (como o RustDesk): arraste um dedo para mover a seta e toque para clicar nela; dois toques e segure = arrastar.</li>
  <li><b>Dois dedos</b>: toque = botão direito, arraste = rolar, pinça = zoom.</li>
  <li>${icon('keyboard')} abre o teclado do celular; ${icon('ellipsis')} tem os atalhos (copiar, colar, Esc...).</li>
</ul></details>
<section id="rm-accounts" class="card rm-acc" hidden></section>
</main>`, { scripts: ['/static/remoto.js', '/static/remoto-vscode.js'] }));
  });
  // Tela mais nova que a versão informada (espera até 8 s por uma nova).
  app.get('/remoto/tela', requireLogin, (req, res) => {
    state.viewerAt = Date.now();
    const after = Number(req.query.v) || 0;
    let timer;
    const send = () => {
      clearTimeout(timer);
      if (!state.frame) return res.status(204).end();
      res.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'X-Ver': String(state.ver), 'X-Width': String(state.w), 'X-Height': String(state.h), 'X-Age': String(Date.now() - state.at), 'X-Cursor': state.cursor || '' }).send(state.frame);
    };
    if (state.frame && state.ver > after) return send();
    timer = setTimeout(() => { state.frameWaiters.delete(send); send(); }, 8000);
    state.frameWaiters.add(send);
    req.on('close', () => { clearTimeout(timer); state.frameWaiters.delete(send); });
  });
  app.post('/remoto/comando', requireLogin, express.json({ limit: '16kb' }), (req, res) => {
    state.viewerAt = Date.now();
    const list = [].concat(req.body?.events || req.body || []).slice(0, 50).map(cleanEvent).filter(Boolean);
    if (!list.length) return res.status(400).json({ error: 'comando inválido' });
    state.events.push(...list);
    if (state.events.length > 500) state.events.splice(0, state.events.length - 500);
    state.eventWaiter?.();
    res.json({ ok: true, online: Date.now() - state.agentAt < 30000 });
  });
  app.get('/remoto/contas', requireLogin, (req, res) => res.json(state.accounts));
  app.get('/remoto/estado', requireLogin, (req, res) => res.json({ online: Date.now() - state.agentAt < 30000, frameAge: state.at ? Date.now() - state.at : null }));
};
module.exports.cleanEvent = cleanEvent;
module.exports.state = state;
