const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');
const sso = require('../src/sso');
const connector = require('../src/connector');
const campanhas = require('../src/routes/campanhas');

const SECRET = 's'.repeat(40);

test('SSO: assina, valida, expira e recusa adulterado', () => {
  const now = 1_800_000_000_000;
  const t = sso.sign(SECRET, now);
  assert.ok(sso.verify(SECRET, t, now));
  assert.ok(sso.verify(SECRET, t, now + 59_000));
  assert.ok(!sso.verify(SECRET, t, now + 61_000), 'expira em 60s');
  assert.ok(!sso.verify('outro-segredo', t, now));
  assert.ok(!sso.verify(SECRET, t.replace(/.$/, (c) => (c === '0' ? '1' : '0')), now));
  assert.ok(!sso.verify(SECRET, undefined, now));
  assert.ok(!sso.verify('', t, now), 'sem segredo nunca valida');
});

test('SSO: a cópia do serviço é idêntica à do painel', () => {
  const a = fs.readFileSync(path.join(__dirname, '../src/sso.js'), 'utf8');
  const b = fs.readFileSync(path.join(__dirname, '../services/campanhas/src/sso.js'), 'utf8');
  assert.strictEqual(a, b);
});

// Sobe o painel (só a área Campanhas) e um serviço falso que devolve o que recebeu.
async function setup() {
  const upstream = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (req.url === '/redir') { res.writeHead(302, { Location: '/?ok=1' }); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ url: req.url, method: req.method, headers: req.headers, body }));
    });
  });
  await new Promise((r) => upstream.listen(0, r));
  const app = express();
  const ctx = {
    apps: [{ id: 'kondify', name: 'Kondify' }],
    requireLogin: (req, res, next) => (req.get('x-test-login') ? next() : res.redirect('/login')),
    views: { page: (t, b) => b, header: () => '' },
  };
  campanhas(app, ctx, { CAMPANHAS_SSO_SECRET: SECRET, CAMPANHAS_URL: `http://127.0.0.1:${upstream.address().port}` });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => { server.close(); upstream.close(); } };
}

test('públicos: exige o segredo; stub sem apps; pagina e filtra ativos com telefone', async () => {
  const { base, close } = await setup();
  const auth = () => ({ headers: { 'X-Fuse-Auth': sso.sign(SECRET) } });
  try {
    assert.strictEqual((await fetch(`${base}/internal/audiences`)).status, 401);
    assert.deepStrictEqual(await (await fetch(`${base}/internal/audiences`, auth())).json(), { apps: [] });
    assert.strictEqual((await fetch(`${base}/internal/audiences/kondify`, auth())).status, 404);

    const orig = { ...connector };
    const calls = [];
    connector.appsWithConnector = (apps) => apps;
    connector.call = async (app, method, p) => {
      calls.push(p);
      const page = Number(new URL(p, 'http://x').searchParams.get('page'));
      const users = page === 1
        ? [{ name: 'Ana', phone: '11999990000', status: 'active' }, { name: 'Sem fone', phone: null, status: 'active' }]
        : [{ name: 'Bia', phone: '21988887777', status: 'active' }, { name: 'Bloq', phone: '1', status: 'blocked' }];
      return { total: 400, page, users };
    };
    try {
      const r = await (await fetch(`${base}/internal/audiences/kondify`, auth())).json();
      assert.deepStrictEqual(r.people, [{ name: 'Ana', phone: '11999990000' }, { name: 'Bia', phone: '21988887777' }]);
      assert.strictEqual(calls.length, 2, 'para quando page*200 >= total');
    } finally {
      Object.assign(connector, orig);
    }
  } finally {
    close();
  }
});

test('proxy: exige login, assina SSO, tira cookie e header falso, reescreve redirect; links públicos passam', async () => {
  const { base, close } = await setup();
  try {
    const anon = await fetch(`${base}/campanhas/api/me`, { redirect: 'manual' });
    assert.strictEqual(anon.status, 302);
    assert.strictEqual(anon.headers.get('location'), '/login');

    const r = await (await fetch(`${base}/campanhas/api/contacts?x=1`, {
      method: 'POST', body: 'a=1',
      headers: { 'x-test-login': '1', cookie: 'fc_session=segredo', 'x-fuse-auth': 'forjado' },
    })).json();
    assert.strictEqual(r.url, '/api/contacts?x=1');
    assert.strictEqual(r.method, 'POST');
    assert.strictEqual(r.body, 'a=1');
    assert.strictEqual(r.headers.cookie, undefined);
    assert.ok(sso.verify(SECRET, r.headers['x-fuse-auth']));

    const red = await fetch(`${base}/campanhas/redir`, { headers: { 'x-test-login': '1' }, redirect: 'manual' });
    assert.strictEqual(red.headers.get('location'), '/campanhas/?ok=1');

    const pub = await (await fetch(`${base}/campanhas/u/abc`)).json();
    assert.strictEqual(pub.url, '/u/abc');
    assert.strictEqual(pub.headers['x-fuse-auth'], undefined, 'link público vai sem SSO');

    assert.strictEqual((await fetch(`${base}/campanhas`, { redirect: 'manual' })).headers.get('location'), '/campanhas/');
    const root = await fetch(`${base}/campanhas/`, { headers: { 'x-test-login': '1' }, redirect: 'manual' });
    assert.strictEqual(root.status, 200, '/campanhas/ vai ao serviço, sem redirecionar');
    assert.strictEqual((await root.json()).url, '/');
    assert.doesNotMatch(root.headers.get('content-security-policy'), /default-src/, 'o CSP do painel quebraria o Zap Fuse');

    const key = await (await fetch(`${base}/campanhas/api/me`, { headers: { authorization: 'Bearer zf_x' } })).json();
    assert.strictEqual(key.headers['x-fuse-auth'], undefined, 'chave de API vai sem SSO');
    assert.strictEqual((await fetch(`${base}/campanhas/`, { headers: { authorization: 'Bearer zf_x' }, redirect: 'manual' })).status, 302);
  } finally {
    close();
  }
});

test('tela do Zap Fuse só usa endereços relativos (um "/api" absoluto sairia de /campanhas)', () => {
  const dir = path.join(__dirname, '../services/campanhas/public');
  for (const f of fs.readdirSync(dir).filter((n) => /\.(js|html)$/.test(n))) {
    assert.doesNotMatch(fs.readFileSync(path.join(dir, f), 'utf8'), /["'`(=]\/(api|auth|mcp|vendor)\b/, f);
  }
});

test('chave da Fusai: só sai pela rede interna, com o segredo', async () => {
  const { base, close } = await setup();
  const antes = process.env.FUSAI_API_KEY;
  process.env.FUSAI_API_KEY = 'fai_live_x';
  try {
    assert.strictEqual((await fetch(`${base}/internal/ia`)).status, 401);
    assert.strictEqual((await fetch(`${base}/internal/ia`, { headers: { 'x-test-login': '1' } })).status, 401);
    assert.deepStrictEqual(await (await fetch(`${base}/internal/ia`, { headers: { 'X-Fuse-Auth': sso.sign(SECRET) } })).json(), { chave: 'fai_live_x' });
  } finally { if (antes === undefined) delete process.env.FUSAI_API_KEY; else process.env.FUSAI_API_KEY = antes; close(); }
});
