const test = require('node:test');
const assert = require('node:assert');
const express = require('express');

test('ditado: só com login, manda o áudio inteiro, tira trecho sem fala e troca de modelo no limite', async (t) => {
  const real = global.fetch, antes = process.env.GROQ_API_KEY;
  delete process.env.GROQ_API_KEY;
  let logado = true, respostas = [];
  const pedidos = [];
  const app = express();
  require('../src/routes/voz')(app, { requireLogin: (q, s, n) => (logado ? n() : s.redirect('/login')) });
  const srv = app.listen(0), url = `http://127.0.0.1:${srv.address().port}/voz`;
  t.after(() => { srv.close(); srv.closeAllConnections(); global.fetch = real; if (antes) process.env.GROQ_API_KEY = antes; else delete process.env.GROQ_API_KEY; });
  global.fetch = async (u, o) => { pedidos.push({ u, chave: o.headers.Authorization, f: o.body }); const [status, corpo] = respostas.shift(); return new Response(JSON.stringify(corpo), { status }); };
  const audio = Buffer.alloc(300_000, 7);
  const manda = (tipo = 'audio/webm;codecs=opus', body = audio) => real(url, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': tipo }, body });

  assert.deepStrictEqual(await (await real(url)).json(), { ligada: false });
  assert.match((await (await manda()).json()).erro, /computador está desligado/);
  // Sem chave e com o computador ligado, quem transcreve é o Codex dele.
  const vs = require('../src/routes/vscode'), app2 = express(), foram = [];
  process.env.REMOTE_TOKEN = 'r'.repeat(48);
  vs(app2, { views: require('../src/views'), db: null, requireLogin: (q, s, n) => n(), audit() {} });
  const srv2 = app2.listen(0), pc = `http://127.0.0.1:${srv2.address().port}/api/pc`, chave = { Authorization: `Bearer ${'r'.repeat(48)}`, 'Content-Type': 'application/json' };
  let vivo = true; t.after(() => { vivo = false; srv2.close(); srv2.closeAllConnections(); delete process.env.REMOTE_TOKEN; vs.state.at = 0; });
  (async () => { while (vivo) for (const p of (await (await real(`${pc}/pedidos`, { headers: chave })).json()).pedidos) { foram.push(p); await real(`${pc}/resposta`, { method: 'POST', headers: chave, body: JSON.stringify({ id: p.id, ok: true, dados: p.metodo === 'podeDitar' ? { pode: true } : { texto: 'do Codex' } }) }); } })().catch(() => {});
  await new Promise((r) => setTimeout(r, 100));
  assert.deepStrictEqual(await (await real(url)).json(), { ligada: true });
  assert.deepStrictEqual(await (await manda()).json(), { ok: true, texto: 'do Codex' });
  assert.deepStrictEqual([foram.at(-1).metodo, foram.at(-1).args.tipo, Buffer.from(foram.at(-1).args.dados, 'base64').length], ['ditar', 'audio/webm', 300_000]);
  process.env.GROQ_API_KEY = 'gsk_teste';
  assert.deepStrictEqual(await (await real(url)).json(), { ligada: true });

  respostas = [[429, {}], [200, { text: 'x', segments: [{ text: ' Abra o projeto', no_speech_prob: 0.01, avg_logprob: -0.2 }, { text: ' Obrigado por assistir', no_speech_prob: 0.9, avg_logprob: -1.4 }, { text: ' e rode os testes.', no_speech_prob: 0.7, avg_logprob: -0.3 }] }]];
  assert.deepStrictEqual(await (await manda()).json(), { ok: true, texto: 'Abra o projeto e rode os testes.' });
  assert.deepStrictEqual(pedidos.map((p) => p.f.get('model')), ['whisper-large-v3', 'whisper-large-v3-turbo']);
  assert.deepStrictEqual([pedidos[1].f.get('file').size, pedidos[1].f.get('file').name, pedidos[1].f.get('language')], [300_000, 'fala.webm', 'pt']);

  respostas = [[401, {}]];
  assert.deepStrictEqual(await (await manda('audio/mp4')).json(), { ok: true, texto: 'do Codex' }, 'chave vencida não deixa sem microfone');
  assert.strictEqual((await manda('text/html')).status, 400);
  assert.strictEqual((await manda('audio/webm', Buffer.alloc(0))).status, 400);
  logado = false;
  assert.strictEqual((await manda()).status, 302);
});
