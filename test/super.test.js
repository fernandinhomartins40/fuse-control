const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const express = require('express');
const views = require('../src/views');
const mount = require('../src/super');
const campos = require('../src/super/campos');

const ROTA = /'((?:GET|POST|PUT|PATCH|DELETE) \/[^']*)'/g;
const norm = (r) => r.replace(/:\w+/g, ':x').replace(/\/$/, '');
const dir = path.join(__dirname, '../src/super');

for (const def of mount.defs().filter((d) => !d.padrao)) {
  // Paridade: toda rota do super-admin do app aparece no painel, ou diz por que não ("# motivo" depois da rota).
  test(`${def.id}: todas as funções do super-admin estão no painel`, () => {
    const lista = fs.readFileSync(path.join(dir, `rotas/${def.id}.txt`), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    const doApp = new Set(lista.map((l) => norm(l.split('#')[0].trim())));
    const pedidas = lista.filter((l) => !l.includes('#')).map(norm);
    const usadas = new Set([...fs.readFileSync(path.join(dir, `apps/${def.id}.js`), 'utf8').matchAll(ROTA)].map((m) => norm(m[1])));
    assert.deepStrictEqual(pedidas.filter((r) => !usadas.has(r)), [], 'rotas do app sem tela no painel');
    assert.deepStrictEqual([...usadas].filter((r) => !doApp.has(r)), [], 'chamadas do painel que não existem no app');
  });

  test(`${def.id}: toda ação está bem descrita e tem botão numa tela`, () => {
    const src = fs.readFileSync(path.join(dir, `apps/${def.id}.js`), 'utf8');
    const ids = def.paginas.map((p) => p.id);
    assert.strictEqual(new Set(ids).size, ids.length);
    assert.ok(!ids.includes('baixar') && !ids.includes('acao'));
    for (const [nome, a] of Object.entries(def.acoes)) {
      assert.ok(a.rotulo && ROTA.test(`'${a.chamada}'`), nome); ROTA.lastIndex = 0;
      for (const f of a.campos || []) campos.draw(f, {}, new Proxy({}, { get: () => [] }));
      assert.ok(src.includes(`'${nome}'`), `ação sem botão: ${nome}`);
    }
    for (const m of src.matchAll(/acao\('(\w+)'/g)) assert.ok(def.acoes[m[1]], `ação inexistente: ${m[1]}`);
    for (const m of src.matchAll(/baixar\([^,]+, '(\w+)'/g)) assert.ok(def.arquivos?.[m[1]], `arquivo inexistente: ${m[1]}`);
  });
}

const DEMO = {
  id: 'demo', raiz: '/internal',
  paginas: [{ id: '', nome: 'Lojas', async ver(c) { const l = await c.get('GET /lojas', {}, { q: c.q.q }); return [c.table(l, [['Nome', 'nome']]), c.acao('editar', { id: 'a/b' }, l[0]), c.acao('excluir', { id: '1' }), c.acao('logo', { id: '1' })]; } }],
  acoes: {
    editar: { chamada: 'PATCH /lojas/:id', rotulo: 'Editar', campos: [['nome', 'Nome', 'texto', { req: true }], ['preco', 'Preço', 'centavos'], ['dono.email', 'E-mail', 'email', { nulo: true }], ['ativa', 'Ativa', 'sim']] },
    logo: { chamada: 'POST /lojas/:id/logo', rotulo: 'Trocar logo', campos: [['logo', 'Imagem', 'arquivo', { req: true, aceita: 'image/png' }]] },
    excluir: { chamada: 'DELETE /lojas/:id', rotulo: 'Excluir', sensivel: true, perigo: true },
  },
  arquivos: { csv: { chamada: 'GET /lojas/:id/csv' } },
};

async function setup(t, reply = () => ({}), def = DEMO) {
  process.env.FUSE_KEY_DEMO = 'k'.repeat(40);
  const real = global.fetch;
  const calls = [];
  global.fetch = async (url, opts = {}) => {
    const u = new URL(url);
    if (u.hostname !== 'demo.test') return real(url, opts);
    const call = { method: opts.method, path: u.pathname.replace('/fuse-admin/v1/internal', '') + u.search, body: opts.body && JSON.parse(opts.body), actor: opts.headers['X-Fuse-Actor'] };
    calls.push(call);
    const r = reply(call) ?? {};
    return new Response(r.text ?? JSON.stringify(r.body ?? {}), { status: r.status ?? 200, headers: r.headers });
  };
  const audits = [];
  const app = express();
  const ctx = {
    apps: [{ id: 'demo', name: 'Demo', tipo: 'startup', connector: 'https://demo.test' }], views, requireLogin: (q, s, n) => n(), form: express.urlencoded({ extended: false }),
    audit: (a) => audits.push(a), sessionId: () => 's', confirmCode: (req, code) => code === '123456', db: { prepare: () => ({ all: () => [] }) },
  };
  mount(app, ctx, [def]);
  const server = app.listen(0);
  t.after(() => { server.close(); global.fetch = real; delete process.env.FUSE_KEY_DEMO; });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { calls, audits, send: (p, f) => real(base + p, { method: 'POST', body: new URLSearchParams(f), redirect: 'manual' }), page: (p, o) => real(base + p, { redirect: 'manual', ...o }) };
}

// Startups sem super-admin próprio: todas as telas abrem com o que o contrato v1 devolve.
const CONTA = { id: 'u1', name: '<i>Ana</i>', email: 'a@x.com', phone: null, plan: 'premium', status: 'pending', created_at: '2026-12-01T10:00:00Z' };
const V1 = {
  '/health': { ok: true, version: 'abc', checks: { db: 'ok' } }, '/metrics/summary': { signups: 1, active_daily: 2, active_monthly: 3, paying: 4, revenue_cents: 1990 },
  '/users': { total: 1, page: 1, users: [CONTA] }, '/users/pending': { users: [CONTA] }, '/users/u1': { user: CONTA, extra: { team: 2 } },
  '/billing/subscriptions': { subscriptions: [{ user_id: 'u1', plan: 'premium', status: 'active', amount_cents: 990, interval: 'month', current_period_end: null }] },
};
for (const def of mount.defs().filter((d) => d.padrao)) {
  test(`${def.id}: área padrão abre todas as telas e age com motivo`, async (t) => {
    const { page, send, calls } = await setup(t, (c) => ({ body: V1[c.path.replace('/fuse-admin/v1', '').split('?')[0]] || {} }), { ...def, id: 'demo' });
    for (const p of def.paginas) {
      const r = await page(`/startups/demo${p.id && `/${p.id}`}${p.oculta ? '/u1' : ''}`), h = await r.text();
      assert.strictEqual(r.status, 200, p.id); assert.doesNotMatch(h, /undefined|\[object|<i>Ana/);
    }
    for (const nome of def.comuns) {
      calls.length = 0;
      await send(`/startups/demo/acao/${nome}`, { _p: '{"id":"u1"}', _codigo: '123456', plan: 'premium' });
      assert.strictEqual(calls.length, 0, 'sem motivo não chama o app');
      await send(`/startups/demo/acao/${nome}`, { _p: '{"id":"u1"}', _codigo: '123456', plan: 'premium', reason: 'teste' });
      assert.deepStrictEqual(calls[0], { method: 'POST', path: '/fuse-admin/v1/users/u1/actions', body: { ...(nome === 'set_plan' ? { plan: 'premium' } : {}), reason: 'teste', action: nome, actor: 'painel' }, actor: 'painel' });
    }
  });
}

test('metalgest: criar, editar, trocar senha e excluir ficam na área padrão', async (t) => {
  const def = mount.defs().find((d) => d.id === 'metalgest');
  const { page, send, calls } = await setup(t, (c) => (c.method === 'GET' ? { body: V1[c.path.replace('/fuse-admin/v1', '').split('?')[0]] || {} } : { body: { id: 'u2' } }), { ...def, id: 'demo' });
  assert.match(await (await page('/startups/demo/contas')).text(), /acao\/criar/);
  const h = await (await page('/startups/demo/conta/u1')).text();
  for (const a of ['editar', 'trocarSenha', 'excluir']) assert.ok(h.includes(`acao/${a}`), a);
  calls.length = 0;
  await send('/startups/demo/acao/excluir', { _p: '{"id":"u1"}', _codigo: '000000' });
  assert.strictEqual(calls.length, 0, 'excluir exige o código');
  const r = await send('/startups/demo/acao/criar', { _p: '{}', _codigo: '123456', name: 'Beto', email: 'b@x.com', password: 'senha-inicial', role: 'USER' });
  assert.match(r.headers.get('location'), /conta\/u2/);
  await send('/startups/demo/acao/excluir', { _p: '{"id":"u1"}', _codigo: '123456' });
  assert.deepStrictEqual(calls.map((c) => [c.method, c.path, c.body]), [
    ['POST', '/users', { name: 'Beto', email: 'b@x.com', password: 'senha-inicial', role: 'USER' }],
    ['DELETE', '/users/u1', undefined],
  ]);
});
const LOJAS = { body: [{ nome: '<b>Ana</b>', preco: 1990, dono: { email: 'a@x.com' }, ativa: true }] };

test('tela: escapa o que vem do app e preenche o formulário', async (t) => {
  const { page, calls } = await setup(t, () => LOJAS);
  const h = await (await page('/startups/demo?q=ana')).text();
  assert.match(h, /&lt;b&gt;Ana/); assert.doesNotMatch(h, /<b>Ana<\/b>/);
  assert.match(h, /name="preco" value="19,90"/); assert.match(h, /name="dono.email" value="a@x.com"/);
  assert.deepStrictEqual([calls[0].path, calls[0].actor], ['/lojas?q=ana', 'painel']);
  assert.match(await (await page('/startups')).text(), /href="\/startups\/demo"/);
});

test('ação: monta o corpo no tipo certo, registra e volta só para dentro do app', async (t) => {
  const { send, calls, audits } = await setup(t, () => LOJAS);
  const r = await send('/startups/demo/acao/editar', { _p: '{"id":"a/b"}', _volta: 'https://mal.com', nome: 'Bia', preco: '1.234,5', 'dono.email': '' });
  assert.strictEqual(r.headers.get('location'), '/startups/demo');
  assert.deepStrictEqual(calls[0], { method: 'PATCH', path: '/lojas/a%2Fb', body: { nome: 'Bia', preco: 123450, dono: { email: null }, ativa: false }, actor: 'painel' });
  assert.strictEqual(audits[0].action, 'demo.editar');
});

test('arquivo: o formulário aceita imagem e ela segue no corpo como texto', async (t) => {
  const { page, calls } = await setup(t, () => LOJAS);
  const h = await (await page('/startups/demo')).text();
  assert.match(h, /enctype="multipart\/form-data" action="\/startups\/demo\/acao\/logo"/);
  const f = new FormData();
  f.set('_p', '{"id":"1"}'); f.set('logo', new Blob([Buffer.from('oi')], { type: 'image/png' }), 'l.png');
  await page('/startups/demo/acao/logo', { method: 'POST', body: f });
  assert.deepStrictEqual([calls.at(-1).path, calls.at(-1).body], ['/lojas/1/logo', { logo: 'data:image/png;base64,b2k=' }]);
});

test('ação sensível: sem o código certo nada acontece; depois vale por um tempo', async (t) => {
  const { send, calls, page } = await setup(t, () => LOJAS);
  await send('/startups/demo/acao/excluir', { _p: '{"id":"1"}', _codigo: '000000' });
  assert.strictEqual(calls.length, 0);
  assert.match(await (await page('/startups/demo')).text(), /Nada foi alterado[\s\S]*name="_codigo"/);
  await send('/startups/demo/acao/excluir', { _p: '{"id":"1"}', _codigo: '123456' });
  assert.deepStrictEqual([calls.at(-1).method, calls.at(-1).body], ['DELETE', undefined]);
  assert.doesNotMatch(await (await page('/startups/demo')).text(), /name="_codigo"/);
});

test('erro do app aparece em português e o arquivo só sai como download', async (t) => {
  const { send, page } = await setup(t, (c) => (c.path.endsWith('/csv') ? { text: 'a,b', headers: { 'content-type': 'text/html', 'content-disposition': 'attachment; filename="x.csv"' } } : c.method === 'PATCH' ? { status: 409, body: { error: { code: 'CONFLICT', message: 'Nome em uso' } } } : LOJAS));
  await send('/startups/demo/acao/editar', { _p: '{"id":"1"}', nome: 'x' });
  assert.match(await (await page('/startups/demo')).text(), /Nome em uso/);
  assert.strictEqual((await page('/startups/demo/baixar/csv?id=1')).headers.get('content-disposition'), 'attachment; filename="x.csv"');
  assert.strictEqual((await send('/startups/demo/acao/constructor', {})).status, 404);
});
