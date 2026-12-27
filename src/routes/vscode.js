// VS Code no celular: a tela /vscode conversa com o programa do PC (desktop/pc) por aqui.
// O PC liga para fora com a chave REMOTE_TOKEN, busca pedidos e devolve respostas. Nada das conversas é guardado no painel.
// Quem entra é o dono logado no painel (senha + autenticador), como na tela Computador.
const crypto = require('crypto');
const express = require('express');

// Método -> prazo em ms. Só estes chegam ao PC.
const METODOS = { projetos: 30e3, pastas: 20e3, criarPasta: 20e3, repos: 60e3, clonar: 20e3, abrirVscode: 20e3, arquivos: 20e3, lerArquivo: 30e3, salvarArquivo: 20e3, buscar: 40e3, gitEstado: 40e3, gitDiff: 40e3, gitCommit: 60e3, gitEnviar: 40e3, gitReceber: 20e3, terminal: 20e3, lerTarefa: 40e3, tarefas: 20e3, pararTarefa: 20e3, conversas: 60e3, conversa: 60e3, enviar: 60e3, responder: 20e3, remoto: 20e3, ajustes: 60e3, ajustar: 60e3, parar: 40e3, pararTudo: 20e3 };
const REGISTRAR = new Set(['criarPasta', 'clonar', 'abrirVscode', 'salvarArquivo', 'gitCommit', 'gitEnviar', 'gitReceber', 'terminal', 'enviar', 'remoto', 'ajustar', 'parar', 'pararTudo']);
const state = { at: 0, fila: [], espera: null, pendentes: new Map() };

function agentOk(req) {
  const key = process.env.REMOTE_TOKEN || '';
  const got = String(req.get('authorization') || '').replace(/^Bearer /, '');
  return key.length >= 32 && got.length === key.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(key));
}
const online = () => Boolean(state.espera) || Date.now() - state.at < 25_000;

function pedir(metodo, args) {
  return new Promise((res) => {
    const id = crypto.randomUUID();
    const fim = (r) => { clearTimeout(t); state.pendentes.delete(id); res(r); };
    const t = setTimeout(() => { state.fila = state.fila.filter((p) => p.id !== id); fim({ ok: false, erro: 'O computador não respondeu a tempo.' }); }, METODOS[metodo]);
    state.pendentes.set(id, fim);
    state.fila.push({ id, metodo, args });
    state.espera?.();
  });
}

module.exports = (app, ctx) => {
  const { views, requireLogin, audit, db } = ctx;
  const { icon } = views;

  // ---- Programa do PC ----
  const agente = (req, res, next) => (agentOk(req) ? next() : res.status(401).json({ error: 'chave inválida' }));
  app.get('/api/pc/pedidos', agente, (req, res) => {
    state.at = Date.now();
    let timer;
    const reply = () => { clearTimeout(timer); if (state.espera === reply) state.espera = null; state.at = Date.now(); res.json({ pedidos: state.fila.splice(0) }); };
    if (state.fila.length) return reply();
    state.espera?.(); // só um programa esperando por vez
    timer = setTimeout(reply, 20_000);
    state.espera = reply;
    res.on('close', () => { clearTimeout(timer); if (state.espera === reply) state.espera = null; });
  });
  app.post('/api/pc/resposta', agente, express.json({ limit: '25mb' }), (req, res) => {
    state.at = Date.now();
    const { id, ok, dados, erro } = req.body || {};
    state.pendentes.get(id)?.(ok === true ? { ok: true, dados } : { ok: false, erro: String(erro || 'Falhou no computador.').slice(0, 600) });
    res.json({ ok: true });
  });

  // ---- Dono, no celular ----
  const pagina = (corpo, scripts = []) => views.page('VS Code, Fuse Control', `<link rel="stylesheet" href="${views.asset('vscode.css')}">${corpo}`, { app: false, scripts });

  const ICONES = ['arrow-left', 'arrow-up', 'chevron-right', 'plus', 'search', 'folder', 'file', 'folder-git-2', 'terminal', 'messages', 'git-branch', 'square', 'x', 'image', 'monitor', 'external-link', 'users', 'ellipsis', 'rocket', 'circle-check', 'triangle-alert', 'log-out', 'pencil', 'copy', 'plug', 'mic', 'sliders'];

  app.get('/vscode', requireLogin, (req, res) => {
    res.send(pagina(`<div id="vs" class="vs"><p class="vs-vazio">Abrindo…</p></div><div hidden>${ICONES.map((n) => `<i data-i="${n}">${icon(n)}</i>`).join('')}</div>`, ['/static/vscode.js']));
  });
  // Desliga na hora: sai do painel em todos os aparelhos e para o que foi começado por aqui.
  app.post('/vscode/desligar', requireLogin, express.json({ limit: '1kb' }), async (req, res) => {
    db.prepare('DELETE FROM sessions').run();
    audit({ action: 'vscode.desligar' });
    const r = online() ? await pedir('pararTudo', {}) : { ok: false };
    res.json({ ok: true, parou: r.ok });
  });
  app.post('/vscode/api', requireLogin, express.json({ limit: '20mb' }), async (req, res) => {
    const { metodo, args } = req.body || {};
    if (typeof metodo !== 'string' || !Object.hasOwn(METODOS, metodo)) return res.status(400).json({ ok: false, erro: 'Pedido desconhecido.' });
    if (!online()) return res.json({ ok: false, desligado: true, erro: 'O computador está desligado ou sem internet.' });
    const a = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
    // Registra o que foi feito e onde, nunca o texto das conversas nem dos comandos.
    if (REGISTRAR.has(metodo)) audit({ action: `vscode.${metodo}`, target: String(a.projeto || a.caminho || a.id || '').slice(0, 200) || null });
    res.json(await pedir(metodo, a));
  });
};
module.exports.state = state;
