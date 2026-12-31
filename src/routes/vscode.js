// VS Code no celular: a tela /vscode conversa com o programa do PC (desktop/pc) por aqui.
// O PC liga para fora com a chave REMOTE_TOKEN, busca pedidos e devolve respostas. Nada das conversas é guardado no painel.
// Quem entra é o dono logado no painel (senha + autenticador), como na tela Computador.
const crypto = require('crypto');
const express = require('express');

// Método -> prazo em ms. Só estes chegam ao PC.
const METODOS = { projetos: 30e3, pastas: 40e3, criarPasta: 40e3, repos: 60e3, clonar: 40e3, abrirVscode: 40e3, arquivos: 40e3, lerArquivo: 30e3, salvarArquivo: 40e3, buscar: 40e3, disco: 40e3, pedacoDisco: 60e3, gitEstado: 40e3, gitDiff: 40e3, gitCommit: 60e3, gitEnviar: 40e3, gitReceber: 40e3, terminal: 40e3, lerTarefa: 40e3, tarefas: 40e3, pararTarefa: 40e3, conversas: 60e3, conversa: 60e3, enviar: 60e3, receberArquivo: 60e3, ferramentas: 60e3, compactar: 40e3, ditar: 120e3, podeDitar: 20e3, acaoInteira: 60e3, responder: 40e3, remoto: 40e3, pedaco: 60e3, ajustes: 60e3, ajustar: 60e3, contas: 40e3, trocarConta: 40e3, conferirConta: 100e3, entrarConta: 60e3, continuar: 60e3, paradas: 40e3, remotoGeral: 80e3, parar: 40e3, pararTudo: 40e3, janelas: 40e3, janela: 40e3, verJanela: 40e3, controlesJanela: 60e3, usarControle: 40e3, tocarJanela: 40e3, rolarJanela: 40e3, escreverJanela: 80e3, programas: 50e3, abrirPrograma: 60e3 };
const REGISTRAR = new Set(['criarPasta', 'clonar', 'abrirVscode', 'salvarArquivo', 'gitCommit', 'gitEnviar', 'gitReceber', 'terminal', 'enviar', 'remoto', 'ajustar', 'trocarConta', 'entrarConta', 'continuar', 'remotoGeral', 'parar', 'pararTudo', 'janela', 'abrirPrograma']);
const state = { at: 0, fila: [], espera: null, pendentes: new Map(), lote: 0, entregue: [] };

function agentOk(req) {
  const key = process.env.REMOTE_TOKEN || '';
  const got = String(req.get('authorization') || '').replace(/^Bearer /, '');
  return key.length >= 32 && got.length === key.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(key));
}
// Uma ligação que trava leva até 16 s para o PC perceber e refazer: só é "desligado" depois de duas seguidas.
const online = () => Boolean(state.espera) || Date.now() - state.at < 45_000;

function pedir(metodo, args) {
  return new Promise((res) => {
    const id = crypto.randomUUID();
    const fim = (r) => { clearTimeout(t); state.pendentes.delete(id); res(r); };
    const t = setTimeout(() => { state.fila = state.fila.filter((p) => p.id !== id); fim({ ok: false, erro: 'O computador não respondeu a tempo.' }); }, METODOS[metodo]);
    t.unref(); // um pedido pendente não segura o painel na hora de desligar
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
    state.espera?.(true); // só um programa esperando por vez; a ligação antiga sai sem levar pedido
    // O PC diz qual foi a última entrega que recebeu; a que se perdeu no caminho vai de novo.
    if (req.query.lote !== undefined && Number(req.query.lote) !== state.lote) state.fila.unshift(...state.entregue.filter((p) => state.pendentes.has(p.id)));
    state.entregue = [];
    let timer;
    const reply = (vazia) => {
      clearTimeout(timer); if (state.espera === reply) state.espera = null; state.at = Date.now();
      if (vazia === true) return res.json({ pedidos: [], lote: state.lote });
      state.entregue = state.fila.splice(0); state.lote++;
      res.json({ pedidos: state.entregue, lote: state.lote });
    };
    if (state.fila.length) return reply();
    timer = setTimeout(() => reply(), Math.min(Math.max(Number(req.query.espera) || 20, 1), 20) * 1000);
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

  const ICONES = ['arrow-left', 'arrow-up', 'chevron-right', 'plus', 'search', 'folder', 'file', 'folder-git-2', 'terminal', 'messages', 'git-branch', 'square', 'x', 'image', 'monitor', 'external-link', 'users', 'ellipsis', 'rocket', 'circle-check', 'triangle-alert', 'log-out', 'pencil', 'copy', 'plug', 'mic', 'sliders', 'download', 'hard-drive', 'share-2', 'keyboard', 'maximize', 'paperclip', 'globe', 'lightbulb', 'bot', 'list-checks'];

  // Arquivo que o Claude mandou na conversa, ou qualquer um dos discos (`caminho`): vem do PC em pedaços e passa direto, sem ficar guardado aqui.
  // Aceita Range, que é como o celular toca vídeo.
  const TIPOS = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf' };
  const PEDACO = 1024 * 1024;
  app.get('/vscode/arquivo', requireLogin, async (req, res) => {
    const { id, ia, ref, envio, n, baixar, caminho } = req.query;
    if (!online()) return res.status(503).type('text').send('O computador está desligado ou sem internet.');
    const pegar = (ini, tam) => (caminho ? pedir('pedacoDisco', { caminho: String(caminho), ini, tam }) : pedir('pedaco', { id: String(id), ia: String(ia || 'claude'), ref: String(ref || ''), envio: String(envio), n: Number(n), ini, tam }));
    const cab = await pegar(0, 0);
    if (!cab.ok) return res.status(404).type('text').send(cab.erro);
    const { nome, total } = cab.dados, tipo = TIPOS[nome.split('.').pop().toLowerCase()];
    // Só mídia e PDF abrem no navegador; página ou SVG rodaria código com o login do painel.
    if (baixar || !tipo) res.attachment(nome);
    res.set({ 'Content-Type': tipo || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': ref && nome.startsWith('imagem-') ? 'private, max-age=604800, immutable' : 'private, no-store', // o nome da imagem vem do conteúdo
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; media-src 'self'" });
    const faixa = total ? req.range(total) : undefined;
    if (faixa === -1) return res.status(416).set('Content-Range', `bytes */${total}`).end();
    let ini = 0, fim = total - 1;
    if (Array.isArray(faixa) && faixa.type === 'bytes' && faixa.length === 1) { ({ start: ini, end: fim } = faixa[0]); res.status(206).set('Content-Range', `bytes ${ini}-${fim}/${total}`); }
    if (caminho && baixar && !ini && req.method === 'GET') audit({ action: 'vscode.baixar', target: String(caminho).slice(0, 200) });
    res.set('Content-Length', String(fim - ini + 1));
    if (req.method === 'HEAD' || !total) return res.end();
    const proximo = (de) => (de > fim ? null : pegar(de, Math.min(PEDACO, fim - de + 1)));
    let vindo = proximo(ini);
    while (vindo) {
      const r = await vindo;
      const b = r.ok ? Buffer.from(r.dados.dados, 'base64') : null;
      if (res.destroyed || !b?.length) return res.destroy(); // saiu da tela, ou o arquivo mudou no meio
      ini += b.length;
      vindo = proximo(ini); // já pede o seguinte enquanto entrega este
      if (!res.write(b)) await new Promise((ok) => { res.once('drain', ok); res.once('close', ok); });
    }
    res.end();
  });

  app.get('/vscode', requireLogin, (req, res) => {
    res.set('Content-Security-Policy', `${res.get('Content-Security-Policy') || "default-src 'self'"}; media-src 'self'`);
    res.send(pagina(`<div id="vs" class="vs"><p class="vs-vazio">Abrindo…</p></div><div hidden>${ICONES.map((n) => `<i data-i="${n}">${icon(n)}</i>`).join('')}</div>`, ['/static/microfone.js', '/static/vscode.js']));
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
    if (REGISTRAR.has(metodo)) audit({ action: `vscode.${metodo}`, target: String(a.projeto || a.caminho || a.id || a.email || '').slice(0, 200) || null });
    res.json(await pedir(metodo, a));
  });
};
module.exports.state = state;
Object.assign(module.exports, { pedir, online }); // usado pelo Fuseco (src/acoes.js)
