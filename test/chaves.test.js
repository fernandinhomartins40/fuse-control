const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const express = require('express');
const Database = require('better-sqlite3');

process.env.CAMPANHAS_SSO_SECRET = 's'.repeat(40);
delete process.env.GH_TOKEN;
process.env.HOSTINGER_API_TOKEN = 'do-ambiente';
const secrets = require('../src/secrets');
const newDb = () => { const db = new Database(':memory:'); db.exec('CREATE TABLE secrets (name TEXT PRIMARY KEY, value BLOB NOT NULL, at INTEGER NOT NULL)'); return db; };

test('chaves: guarda criptografada, carrega, e remover devolve a do ambiente', () => {
  const db = newDb();
  secrets.save(db, 'HOSTINGER_API_TOKEN', 'segredo-do-painel');
  assert.strictEqual(process.env.HOSTINGER_API_TOKEN, 'segredo-do-painel');
  assert.ok(!db.prepare('SELECT value FROM secrets').get().value.includes('segredo'), 'o banco não tem o texto da chave');
  process.env.HOSTINGER_API_TOKEN = 'x';
  secrets.load(db);
  assert.strictEqual(process.env.HOSTINGER_API_TOKEN, 'segredo-do-painel');
  secrets.remove(db, 'HOSTINGER_API_TOKEN');
  assert.strictEqual(process.env.HOSTINGER_API_TOKEN, 'do-ambiente');
});

test('chaves: com o segredo do servidor trocado, não carrega e não derruba o painel', () => {
  const db = newDb();
  secrets.save(db, 'GH_TOKEN', 'abc');
  secrets.remove(newDb(), 'GH_TOKEN');
  process.env.CAMPANHAS_SSO_SECRET = 't'.repeat(40);
  secrets.load(db);
  assert.strictEqual(process.env.GH_TOKEN, undefined);
  process.env.CAMPANHAS_SSO_SECRET = 's'.repeat(40);
});

test('tela de chaves: recusa inválida, salva válida, nunca mostra o valor', async (t) => {
  const db = newDb();
  const app = express();
  const audits = [];
  let login = true;
  require('../src/routes/chaves')(app, {
    db, apps: [], owner: 'dono', audit: (a) => audits.push(a), form: express.urlencoded({ extended: false }),
    views: require('../src/views'), monitor: { checkDeploys: async () => {} },
    requireLogin: (req, res, next) => (login ? next() : res.redirect('/login')),
  });
  const srv = http.createServer(app).listen(0);
  t.after(() => srv.close());
  const base = `http://127.0.0.1:${srv.address().port}`;
  const real = global.fetch;
  t.after(() => { global.fetch = real; });
  let status = 401;
  global.fetch = async () => new Response('{}', { status });
  const token = 'github_pat_valor_secreto_123';
  const post = async (path, value = token) => (await real(base + path, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ value }) }));

  assert.match((await post('/chaves/GH_TOKEN', 'curta')).headers.get('location'), /erro=formato/);
  assert.match((await post('/chaves/GH_TOKEN')).headers.get('location'), /erro=recusada/);
  status = 503;
  assert.match((await post('/chaves/GH_TOKEN')).headers.get('location'), /erro=rede/);
  assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM secrets').get().n, 0);
  assert.strictEqual((await post('/chaves/PATH')).status, 404);
  assert.strictEqual((await post('/chaves/constructor')).status, 404);

  status = 200;
  assert.match((await post('/chaves/GH_TOKEN')).headers.get('location'), /ok=salva/);
  assert.strictEqual(process.env.GH_TOKEN, token);
  const html = await (await real(`${base}/chaves?k=GH_TOKEN&ok=salva`)).text();
  assert.match(html, /do GitHub salva/);
  assert.ok(!html.includes('valor_secreto') && !JSON.stringify(audits).includes('valor_secreto'));

  login = false;
  assert.match((await post('/chaves/GH_TOKEN/remover')).headers.get('location'), /login/);
  login = true;
  await post('/chaves/GH_TOKEN/remover');
  assert.strictEqual(process.env.GH_TOKEN, undefined);
});
