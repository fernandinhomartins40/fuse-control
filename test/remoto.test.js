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
