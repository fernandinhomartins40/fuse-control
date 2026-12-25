const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const fuseAdmin = require('../connector-kit/fuse-admin-express');
const connector = require('../src/connector');

const KEY = 'k'.repeat(40);
const users = [
  { id: '1', name: 'Ana Souza', email: 'ana@x.com', phone: '5511999990001', plan: 'free', status: 'active', created_at: '2026-11-01T10:00:00Z' },
  { id: '2', name: 'Bruno Lima', email: 'bruno@x.com', phone: null, plan: null, status: 'pending', created_at: '2026-12-01T10:00:00Z' },
];

// App falso que implementa o contrato com o middleware de referência.
function fakeApp() {
  const app = express();
  app.use('/fuse-admin/v1', fuseAdmin({
    key: KEY, appId: 'fake', version: '9.9',
    handlers: {
      getUsers: async ({ q }) => {
        const list = users.filter((u) => !q || [u.name, u.email, u.phone].some((v) => v && v.toLowerCase().includes(q.toLowerCase())));
        return { total: list.length, page: 1, users: list };
      },
      getUser: async (id) => { const user = users.find((u) => u.id === id); return user ? { user, extra: { origem: 'teste' } } : null; },
      getPending: async () => ({ users: users.filter((u) => u.status === 'pending') }),
      runAction: async (id, { action }) => {
        const user = users.find((u) => u.id === id);
        if (action === 'reset_access') throw Object.assign(new Error('não suportado aqui'), { status: 400 });
        user.status = { approve: 'active', block: 'blocked', unblock: 'active' }[action] || user.status;
        return { ok: true, user };
      },
    },
  }));
  return new Promise((resolve) => { const srv = app.listen(0, '127.0.0.1', () => resolve(srv)); });
}

test('conector + middleware: contrato de ponta a ponta', async (t) => {
  const srv = await fakeApp();
  t.after(() => srv.close());
  const target = { id: 'fake', name: 'Fake', connector: `http://127.0.0.1:${srv.address().port}` };
  process.env.FUSE_KEY_FAKE = KEY;

  assert.deepStrictEqual(connector.appsWithConnector([target, { id: 'semchave', connector: 'http://x' }, { id: 'x' }]).map((a) => a.id), ['fake']);

  const caps = await connector.capabilities(target);
  assert.deepStrictEqual(caps, { version: '1', app: 'fake', features: ['health', 'users', 'actions', 'pending'] });
  assert.strictEqual((await connector.call(target, 'GET', '/health')).ok, true);

  const found = await connector.call(target, 'GET', '/users?q=ANA&per_page=20');
  assert.deepStrictEqual(found.users.map((u) => u.id), ['1']);
  assert.strictEqual((await connector.call(target, 'GET', '/users/1')).extra.origem, 'teste');
  await assert.rejects(connector.call(target, 'GET', '/users/999'), (e) => e.status === 404 && e.appId === 'fake');

  assert.deepStrictEqual((await connector.call(target, 'GET', '/users/pending')).users.map((u) => u.id), ['2']);
  const done = await connector.call(target, 'POST', '/users/2/actions', { action: 'approve', reason: 'ok', actor: 'eu' });
  assert.strictEqual(done.user.status, 'active');

  await assert.rejects(connector.call(target, 'POST', '/users/2/actions', { action: 'apagar', reason: 'x' }), (e) => e.status === 400);
  await assert.rejects(connector.call(target, 'POST', '/users/2/actions', { action: 'block', reason: '' }), (e) => e.status === 400);
  await assert.rejects(connector.call(target, 'POST', '/users/2/actions', { action: 'reset_access', reason: 'x' }), (e) => e.status === 400 && /não suportado/.test(e.message));
  await assert.rejects(connector.call(target, 'GET', '/billing/subscriptions'), (e) => e.status === 404);

  process.env.FUSE_KEY_FAKE = 'z'.repeat(40);
  await assert.rejects(connector.call(target, 'GET', '/users'), (e) => e.status === 401);
  process.env.FUSE_KEY_FAKE = KEY;
});

test('erro com código: mostra a frase para ler, não o código', async (t) => {
  const real = global.fetch;
  t.after(() => { global.fetch = real; });
  process.env.FUSE_KEY_FAKE = KEY;
  const why = async (body) => { global.fetch = async () => new Response(JSON.stringify(body), { status: 400 }); return connector.call({ id: 'fake', connector: 'http://x' }, 'GET', '/x').catch((e) => e.message); };
  assert.match(await why({ error: 'plan_limit', userMessage: 'Limite atingido.' }), /Limite atingido/);
  assert.match(await why({ error: 'validation_error', message: 'Requisicao invalida', userMessage: 'CNPJ inválido.' }), /CNPJ inválido/);
  assert.match(await why({ error: 'sem_frase' }), /sem_frase/);
  assert.match(await why({ error: 'Nome em uso', message: 'x' }), /Nome em uso/);
});

test('middleware recusa timestamp velho e assinatura adulterada', async (t) => {
  const srv = await fakeApp();
  t.after(() => srv.close());
  const url = `http://127.0.0.1:${srv.address().port}/fuse-admin/v1/capabilities`;
  const path = '/fuse-admin/v1/capabilities';
  const get = (ts, sig) => fetch(url, { headers: { 'X-Fuse-Timestamp': String(ts), 'X-Fuse-Signature': sig } });

  const now = Date.now();
  assert.strictEqual((await get(now, connector.sign(KEY, now, 'GET', path, ''))).status, 200);
  const old = now - 301_000;
  assert.strictEqual((await get(old, connector.sign(KEY, old, 'GET', path, ''))).status, 401);
  const bad = connector.sign(KEY, now, 'GET', path, '').replace(/^./, (c) => (c === 'a' ? 'b' : 'a'));
  assert.strictEqual((await get(now, bad)).status, 401);
  assert.strictEqual((await get(now, 'xyz')).status, 401);
  assert.strictEqual((await fetch(url)).status, 401);
});

test('middleware exige chave forte', () => {
  assert.throws(() => fuseAdmin({ key: 'curta', appId: 'x' }), /32 caracteres/);
});

test('appsWithConnector sem conector = sem chamada', async () => {
  await assert.rejects(connector.call({ id: 'nada' }, 'GET', '/health'), (e) => e.status === 0 && e.appId === 'nada');
});
