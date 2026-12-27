// Projetos: as telas do Fuseco (app desktop, antes chamado codefuse, 127.0.0.1:4777 no PC) chegam ao painel por um túnel.
// O PC abre um WebSocket em /api/ponte com a chave fixa PONTE_TOKEN; o painel repassa a ele os pedidos
// de /projetos/* (só do dono logado) e liga os WebSockets do navegador a canais do túnel.
// Tudo em memória: um PC por vez; uma conexão nova derruba a velha.
const crypto = require('crypto');
const express = require('express');
const { WebSocketServer } = require('ws');

const PREFIX = '/projetos';
const LIMIT = 25 * 1024 * 1024;
const TIMEOUT = 30_000;
const SILENCE = 60_000;
// Nada de login do painel nem cabeçalho de transporte vai ao PC.
const DROP_REQ = new Set(['cookie', 'authorization', 'proxy-authorization', 'x-fuse-auth', 'host', 'connection', 'upgrade', 'keep-alive', 'te', 'trailer', 'transfer-encoding', 'content-length', 'accept-encoding', 'x-forwarded-for', 'x-forwarded-proto', 'x-real-ip']);
const DROP_RES = new Set(['set-cookie', 'connection', 'keep-alive', 'transfer-encoding', 'content-length', 'content-security-policy', 'x-frame-options']);
// O codefuse tem script e estilo próprios; aqui vale uma política só para ele, que pode abrir dentro do painel.
const CSP = "frame-ancestors 'self'; form-action 'self'; base-uri 'self'; object-src 'none'";

const state = { pc: null, lastAt: 0, pending: new Map(), canais: new Map(), seq: 0, audited: 0, ligouEm: 0 };

function tokenOk(req) {
  const key = process.env.PONTE_TOKEN || '';
  const got = String(req.headers.authorization || '').replace(/^Bearer /, '');
  return key.length >= 32 && got.length === key.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(key));
}
const online = () => Boolean(state.pc) && Date.now() - state.lastAt < SILENCE;
const sendPc = (m) => state.pc?.send(JSON.stringify(m));

// Fecha o que dependia do PC que saiu: pedidos em espera e canais abertos.
function drop() {
  state.pc = null;
  for (const done of state.pending.values()) done(null);
  for (const c of state.canais.values()) c.close(1012, 'computador desligado');
  state.canais.clear();
}

module.exports = (app, ctx) => {
  const { views, requireLogin, loggedIn, audit } = ctx;
  const pcs = new WebSocketServer({ noServer: true, maxPayload: Math.ceil(LIMIT * 1.4) }); // base64 + JSON
  const donos = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });

  pcs.on('connection', (ws, req) => {
    if (state.pc) { const old = state.pc; drop(); old.close(4000, 'outra conexão'); }
    state.pc = ws;
    state.lastAt = Date.now();
    ws.on('error', () => {}); // ex.: mensagem acima do limite; o 'close' em seguida limpa tudo
    // Uma rede instável religa o tempo todo: uma linha a cada 6 horas basta.
    if (Date.now() - state.ligouEm > 6 * 3600_000) state.ligouEm = Date.now(), audit({ action: 'ponte.conectar', detail: { ip: req.headers['x-real-ip'] || req.socket.remoteAddress } });
    ws.on('message', (raw) => {
      if (state.pc !== ws) return;
      state.lastAt = Date.now();
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      if (m?.tipo === 'ping') return ws.send('{"tipo":"pong"}');
      if (m?.tipo === 'resposta') return state.pending.get(m.id)?.(m);
      const c = state.canais.get(m?.canal);
      if (!c) return;
      if (m.tipo === 'ws-msg') c.send(String(m.dados ?? ''));
      if (m.tipo === 'ws-fechar') { state.canais.delete(m.canal); c.close(); }
    });
    ws.on('close', () => {
      if (state.pc !== ws) return;
      drop();
      audit({ action: 'ponte.desconectar' });
    });
  });

  // Sem ping por 60 s = PC desligado. Os sockets do navegador recebem ping para o nginx não cortar por silêncio.
  setInterval(() => {
    if (state.pc && !online()) { const old = state.pc; drop(); old.terminate(); audit({ action: 'ponte.desconectar', reason: 'sem ping por 60 s' }); }
    for (const c of state.canais.values()) c.ping();
  }, 15_000).unref();

  const lastSeen = () => (state.lastAt ? `Último contato: ${views.fmtDate(state.lastAt)} (há ${views.ago(Date.now() - state.lastAt)}).` : 'Nenhum contato desde que o painel ligou.');

  // GET comum (sem WebSocket) em /api/ponte: só diz se a chave serve.
  app.all('/api/ponte', (req, res) => res.status(tokenOk(req) ? 426 : 401).json({ error: tokenOk(req) ? 'use WebSocket' : 'chave inválida' }));

  app.use(PREFIX, requireLogin, express.raw({ type: () => true, limit: LIMIT }), (req, res) => {
    // "/projetos" é a tela do painel; "/projetos/..." vai para o PC.
    if (req.originalUrl === PREFIX || req.originalUrl.startsWith(`${PREFIX}?`)) {
      if (Date.now() - state.audited > 30 * 60_000) { audit({ action: 'projetos.abrir' }); state.audited = Date.now(); }
      // Plano B: a tela do computador, para quando o codefuse não responde.
      const planoB = '<p class="pj-b"><a href="/vscode">VS Code</a> · <a href="/remoto">Computador (plano B)</a></p>';
      const body = online()
        ? `<iframe class="pj-frame" src="${PREFIX}/" title="Projetos do Fuseco"></iframe>${planoB}`
        : `<h1>Projetos</h1><div class="notice"><b>Computador desligado.</b> ${lastSeen()}</div><p class="muted">Ligue o computador e abra o Fuseco. Esta tela confere de novo a cada 30 s.</p>${planoB}`;
      res.set('Content-Security-Policy', "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; frame-src 'self'; form-action 'self'; frame-ancestors 'none'");
      return res.send(views.page('Projetos, Fuse Control', `${views.header('/projetos')}<main class="pj-main">${body}</main>`, { poll: online() ? 0 : 30 }));
    }
    res.set({ 'X-Frame-Options': 'SAMEORIGIN', 'Content-Security-Policy': CSP, 'Cache-Control': 'no-store' });
    if (!online()) return res.status(503).type('text').send(`Computador desligado. ${lastSeen()}`);

    const id = ++state.seq;
    const cabecalhos = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !DROP_REQ.has(k)));
    if (req.method !== 'GET' && req.method !== 'HEAD') audit({ action: 'projetos.acao', target: `${req.method} ${req.path}` });
    const timer = setTimeout(() => state.pending.get(id)?.('timeout'), TIMEOUT);
    state.pending.set(id, (m) => {
      clearTimeout(timer);
      state.pending.delete(id);
      if (m === 'timeout') return res.status(504).type('text').send('O computador não respondeu em 30 s.');
      if (!m) return res.status(503).type('text').send('O computador desligou antes de responder.');
      const status = Number(m.status);
      if (!Number.isInteger(status) || status < 100 || status > 599) return res.status(502).type('text').send('Resposta inválida do computador.');
      for (const [k, v] of Object.entries(m.cabecalhos || {})) {
        const key = k.toLowerCase();
        if (DROP_RES.has(key) || typeof v !== 'string') continue;
        // Endereços do codefuse começam em "/"; no painel ficam sob /projetos.
        res.set(key, key === 'location' && v.startsWith('/') && !v.startsWith('//') ? PREFIX + v : v);
      }
      res.status(status).end(Buffer.from(String(m.corpo || ''), 'base64'));
    });
    sendPc({ id, tipo: 'http', metodo: req.method, caminho: req.originalUrl.slice(PREFIX.length) || '/', cabecalhos, corpo: (Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)).toString('base64') });
  });

  // Upgrades de WebSocket (ligado em server.js): o PC em /api/ponte; o navegador do dono em /projetos/*.
  const refuse = (socket, code, text) => socket.end(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  return function upgrade(req, socket, head) {
    const path = req.url.split('?')[0];
    if (path === '/api/ponte') {
      if (!tokenOk(req)) return refuse(socket, 401, 'Unauthorized');
      return pcs.handleUpgrade(req, socket, head, (ws) => pcs.emit('connection', ws, req));
    }
    if (path.startsWith(`${PREFIX}/`)) {
      const origin = req.headers.origin;
      let sameSite = true;
      try { sameSite = !origin || new URL(origin).host === req.headers.host; } catch { sameSite = false; }
      if (!sameSite || !loggedIn(req)) return refuse(socket, 401, 'Unauthorized');
      if (!online()) return refuse(socket, 503, 'Service Unavailable');
      return donos.handleUpgrade(req, socket, head, (ws) => {
        const canal = crypto.randomUUID();
        state.canais.set(canal, ws);
        // caminho: a mais no protocolo, para o PC saber qual socket abrir (ex.: /ws).
        sendPc({ tipo: 'ws-abrir', canal, caminho: req.url.slice(PREFIX.length) });
        ws.on('message', (d) => state.canais.has(canal) && sendPc({ tipo: 'ws-msg', canal, dados: d.toString() })); // shortcut: binário vai como texto; o codefuse só usa JSON
        ws.on('close', () => state.canais.delete(canal) && sendPc({ tipo: 'ws-fechar', canal }));
        ws.on('error', () => {});
      });
    }
    socket.destroy();
  };
};
module.exports.state = state;
