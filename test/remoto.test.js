const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const views = require('../src/views');

test('computador remoto: só o agente com a chave manda a tela; o dono logado vê e controla', async (t) => {
  process.env.REMOTE_TOKEN = 'r'.repeat(48);
  const app = express();
  let logged = true;
  require('../src/routes/remoto')(app, { views, requireLogin: (q, s, n) => (logged ? n() : s.status(302).end()), audit: () => {} });
  const server = app.listen(0);
  t.after(() => { server.close(); delete process.env.REMOTE_TOKEN; });
  const base = `http://127.0.0.1:${server.address().port}`;
  const agent = { Authorization: `Bearer ${'r'.repeat(48)}` };
  assert.strictEqual((await fetch(`${base}/api/remoto/tela`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg', Authorization: 'Bearer errada' }, body: 'x' })).status, 401);
  let r = await (await fetch(`${base}/api/remoto/tela`, { method: 'POST', headers: { ...agent, 'Content-Type': 'image/jpeg', 'X-Width': '1920' }, body: Buffer.from('JPEGDATA') })).json();
  assert.strictEqual(r.watching, false);
  const shot = await fetch(`${base}/remoto/tela?v=0`);
  assert.strictEqual(await shot.text(), 'JPEGDATA');
  r = await (await fetch(`${base}/api/remoto/tela`, { method: 'POST', headers: { ...agent, 'Content-Type': 'image/jpeg' }, body: '' })).json();
  assert.strictEqual(r.watching, true, 'com o dono olhando, o agente passa a mandar a tela');
  const send = (events) => fetch(`${base}/remoto/comando`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ events }) });
  assert.strictEqual((await send([{ t: 'exec', s: 'format c:' }])).status, 400);
  await send([{ t: 'click', x: 0.5, y: 0.25 }, { t: 'text', s: 'oi' }, { t: 'shell', s: 'x' }]);
  const cmds = await (await fetch(`${base}/api/remoto/comandos`, { headers: agent })).json();
  assert.deepStrictEqual(cmds.events, [{ t: 'click', x: 0.5, y: 0.25 }, { t: 'text', s: 'oi' }]);
  logged = false;
  assert.strictEqual((await fetch(`${base}/remoto/tela`, { redirect: 'manual' })).status, 302, 'sem login não vê a tela');
});

test('contas do Claude Code: troca só para conta que o PC informou', async (t) => {
  process.env.REMOTE_TOKEN = 'r'.repeat(48);
  const app = express();
  require('../src/routes/remoto')(app, { views, requireLogin: (q, s, n) => n(), audit: () => {} });
  const server = app.listen(0);
  t.after(() => { server.close(); delete process.env.REMOTE_TOKEN; });
  const base = `http://127.0.0.1:${server.address().port}`;
  const agent = { Authorization: `Bearer ${'r'.repeat(48)}`, 'Content-Type': 'application/json' };
  await fetch(`${base}/api/remoto/contas`, { method: 'POST', headers: agent, body: JSON.stringify({ atual: 'a@x.com', contas: [{ email: 'a@x.com', name: 'A' }, { email: 'b@x.com' }] }) });
  assert.deepStrictEqual((await (await fetch(`${base}/remoto/contas`)).json()).contas.map((c) => c.email), ['a@x.com', 'b@x.com']);
  const send = (events) => fetch(`${base}/remoto/comando`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ events }) });
  assert.strictEqual((await send([{ t: 'conta', email: 'invasor@x.com' }])).status, 400);
  await send([{ t: 'conta', email: 'b@x.com' }]);
  const cmds = await (await fetch(`${base}/api/remoto/comandos`, { headers: agent })).json();
  assert.deepStrictEqual(cmds.events.at(-1), { t: 'conta', email: 'b@x.com' });
});

test('VS Code: a janela se apresenta, e o dono só usa abas e botões que ela informou', async (t) => {
  process.env.REMOTE_TOKEN = 'r'.repeat(48);
  const app = express();
  let logged = true;
  require('../src/routes/remoto')(app, { views, requireLogin: (q, s, n) => (logged ? n() : s.status(302).end()), audit: () => {} });
  const server = app.listen(0);
  t.after(() => { server.close(); delete process.env.REMOTE_TOKEN; });
  const base = `http://127.0.0.1:${server.address().port}`;
  const chave = { Authorization: `Bearer ${'r'.repeat(48)}` };
  const post = (rota, body, h = {}) => fetch(base + rota, { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify(body) });
  const id = '11111111-1111-4111-8111-111111111111';
  const espera = () => fetch(`${base}/api/remoto/vscode/comandos?id=${id}`, { headers: chave }).then((r) => r.json());
  const janela = { id, nome: 'fuse-control', foco: true, abas: [{ g: 0, i: 0, nome: 'Claude', ativa: true }, { g: 0, i: 1, nome: 'a.js' }], botoes: [{ k: 'codex', nome: 'Codex', grupo: 'plugin' }] };
  assert.strictEqual((await post('/api/remoto/vscode', janela)).status, 401);
  assert.strictEqual((await fetch(`${base}/api/remoto/vscode/comandos?id=${id}`)).status, 401);
  assert.deepStrictEqual(await espera(), { conhecida: false });
  assert.strictEqual((await post('/api/remoto/vscode', janela, chave)).status, 200);
  const { janelas } = await (await fetch(`${base}/remoto/vscode`)).json();
  assert.deepStrictEqual([janelas.length, janelas[0].abas[1].nome, janelas[0].fila], [1, 'a.js', undefined]);

  for (const ruim of [{ acao: 'botao', k: 'workbench.action.quit' }, { acao: 'aba', g: 0, i: 1, nome: 'outra' }, { acao: 'exec' }]) assert.strictEqual((await post('/remoto/vscode', { id, ...ruim })).status, 400);
  assert.strictEqual((await post('/remoto/vscode', { id: 'x', acao: 'janela' })).status, 404);
  const pendente = espera(); // a janela já está esperando quando o dono toca
  await new Promise((r) => setTimeout(r, 50));
  await post('/api/remoto/vscode', janela, chave); // mudar o estado não pode perder quem espera
  assert.strictEqual((await post('/remoto/vscode', { id, acao: 'aba', g: 0, i: 1, nome: 'a.js', extra: 'x' })).status, 200);
  assert.deepStrictEqual(await pendente, { acoes: [{ acao: 'aba', g: 0, i: 1, nome: 'a.js' }] });
  await post('/remoto/vscode', { id, acao: 'botao', k: 'codex' });
  assert.deepStrictEqual(await espera(), { acoes: [{ acao: 'botao', k: 'codex' }] });
  logged = false;
  assert.strictEqual((await fetch(`${base}/remoto/vscode`, { redirect: 'manual' })).status, 302);
  assert.strictEqual((await post('/remoto/vscode', { id, acao: 'janela' })).status, 302);
});
