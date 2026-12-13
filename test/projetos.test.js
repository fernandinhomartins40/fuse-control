const test = require('node:test');
const assert = require('node:assert');
const { once } = require('node:events');
const express = require('express');
const WebSocket = require('ws');
const views = require('../src/views');

test('projetos: o PC liga pelo túnel com a chave, recebe os pedidos do dono e os sockets das telas', async (t) => {
  const KEY = 'p'.repeat(48);
  process.env.PONTE_TOKEN = KEY;
  const app = express();
  const audits = [];
  let logged = true;
  const upgrade = require('../src/routes/projetos')(app, {
    views,
    requireLogin: (q, s, n) => (logged ? n() : s.status(302).end()),
    loggedIn: () => logged,
    audit: (a) => audits.push(a.action),
  });
  const server = app.listen(0).on('upgrade', upgrade);
  t.after(() => { server.close(); delete process.env.PONTE_TOKEN; });
  const base = `http://127.0.0.1:${server.address().port}`;
  const ponte = base.replace('http', 'ws') + '/api/ponte';

  // PC desligado: tela sem erro.
  let html = await (await fetch(`${base}/projetos`)).text();
  assert.match(html, /Computador desligado/);
  assert.match(html, /href="\/remoto">Computador \(plano B\)/, 'plano B dentro de Projetos');
  const barra = html.match(/<nav class="tabbar"[\s\S]*?<details/)[0];
  assert.match(barra, /href="\/projetos"/, 'Projetos na barra do celular');
  assert.doesNotMatch(barra, /\/remoto/, 'Computador fora da barra');
  assert.doesNotMatch(html, /class="subnav projetos"/, 'plano B fora da faixa de páginas');
  assert.match(html.match(/class="sheet"[\s\S]*?<\/details>/)[0], /href="\/remoto"[^>]*>Computador \(plano B\)/, 'plano B no Mais');
  assert.strictEqual((await fetch(`${base}/projetos/api/estado`)).status, 503);

  // Chave errada é recusada.
  const bad = new WebSocket(ponte, { headers: { Authorization: 'Bearer errada' } });
  assert.strictEqual((await once(bad, 'unexpected-response'))[1].statusCode, 401);
  assert.strictEqual((await fetch(`${base}/api/ponte`)).status, 401);

  // PC falso: responde pedidos http e ecoa o canal ws.
  const pc = new WebSocket(ponte, { headers: { Authorization: `Bearer ${KEY}` } });
  const seen = [];
  pc.on('message', (raw) => {
    const m = JSON.parse(raw);
    seen.push(m);
    if (m.tipo === 'http') {
      if (m.caminho === '/lento') return; // nunca responde
      pc.send(JSON.stringify({ id: m.id, tipo: 'resposta', status: 200, cabecalhos: { 'content-type': 'application/json', 'set-cookie': 'x=1' }, corpo: Buffer.from(JSON.stringify({ caminho: m.caminho, metodo: m.metodo, corpo: Buffer.from(m.corpo, 'base64').toString() })).toString('base64') }));
    }
    if (m.tipo === 'ws-abrir') pc.send(JSON.stringify({ tipo: 'ws-msg', canal: m.canal, dados: `oi ${m.caminho}` }));
    if (m.tipo === 'ws-msg') pc.send(JSON.stringify({ tipo: 'ws-msg', canal: m.canal, dados: `eco ${m.dados}` }));
  });
  await once(pc, 'open');
  pc.send('{"tipo":"ping"}');
  assert.strictEqual(JSON.parse((await once(pc, 'message'))[0]).tipo, 'pong');

  html = await (await fetch(`${base}/projetos`)).text();
  assert.match(html, /<iframe class="pj-frame" src="\/projetos\/"/);

  // Repasse http: caminho sem /projetos, corpo em base64, sem cookie nem login do painel.
  const r = await fetch(`${base}/projetos/api/estado?x=1`, { method: 'POST', headers: { Cookie: 'fc_session=segredo', Authorization: 'Bearer painel' }, body: 'olá' });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.headers.get('set-cookie'), null);
  assert.deepStrictEqual(await r.json(), { caminho: '/api/estado?x=1', metodo: 'POST', corpo: 'olá' });
  const pedido = seen.find((m) => m.tipo === 'http');
  assert.strictEqual(pedido.cabecalhos.cookie, undefined);
  assert.strictEqual(pedido.cabecalhos.authorization, undefined);
  assert.strictEqual((await (await fetch(`${base}/projetos/`)).json()).caminho, '/');

  // Canal ws do navegador do dono.
  const nav = new WebSocket(`${base.replace('http', 'ws')}/projetos/ws`);
  const msgs = [];
  nav.on('message', (d) => msgs.push(d.toString()));
  await once(nav, 'open');
  nav.send('teste');
  await new Promise((ok) => { const i = setInterval(() => msgs.length >= 2 && (clearInterval(i), ok()), 10); });
  assert.deepStrictEqual(msgs, ['oi /ws', 'eco teste']);
  nav.close();
  await new Promise((ok) => { const i = setInterval(() => seen.some((m) => m.tipo === 'ws-fechar') && (clearInterval(i), ok()), 10); });

  // Sem login não passa nada ao PC.
  logged = false;
  assert.strictEqual((await fetch(`${base}/projetos/api/estado`, { redirect: 'manual' })).status, 302);
  const intruso = new WebSocket(`${base.replace('http', 'ws')}/projetos/ws`);
  assert.strictEqual((await once(intruso, 'unexpected-response'))[1].statusCode, 401);
  logged = true;

  // PC desliga no meio de um pedido: erro claro, e a tela volta para "desligado".
  const lento = fetch(`${base}/projetos/lento`);
  await new Promise((ok) => { const i = setInterval(() => seen.some((m) => m.caminho === '/lento') && (clearInterval(i), ok()), 10); });
  pc.close();
  assert.strictEqual((await lento).status, 503);
  await new Promise((ok) => setTimeout(ok, 50));
  assert.match(await (await fetch(`${base}/projetos`)).text(), /Computador desligado.*Último contato/s);
  assert.deepStrictEqual(audits.filter((a) => a.startsWith('ponte.')), ['ponte.conectar', 'ponte.desconectar']);
  assert.ok(audits.includes('projetos.acao'));
});
