const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const express = require('express');
const Database = require('better-sqlite3');
const ai = require('../src/ai');
const { computeProblems, DAY } = require('../src/monitor');

const now = Date.UTC(2026, 11, 11);
const ia = (o = {}) => ({ id: 'p1', slug: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', status: 'ACTIVE', hasKey: true, keyError: false, balance: { amount: 100, currency: 'USD' }, balanceError: null, spentUsd: { d3: 3, d7: 7, d30: 30, since: null }, at: now, ...o });
const level = (o, manual) => ai.assess(ia(o), manual, now).level;

test('crédito das IAs: avisa pelo saldo e pelo ritmo de gasto', () => {
  assert.strictEqual(level(), 'ok');
  assert.strictEqual(ai.assess(ia(), null, now).days, 100);
  assert.strictEqual(level({ balance: { amount: 6, currency: 'USD' } }), 'warning', '6 dias');
  assert.strictEqual(level({ spentUsd: { d3: 150, d7: 150, d30: 150 } }), 'critical', 'gasto subiu nos últimos 3 dias: dura 2');
  assert.strictEqual(level({ balance: { amount: 0, currency: 'USD' } }), 'critical');
  assert.strictEqual(level({ balance: { amount: 4, currency: 'USD' }, spentUsd: { d3: 0, d7: 0, d30: 0 } }), 'warning', 'sem gasto, mas abaixo do mínimo');
  assert.strictEqual(level({}, { amount: null, low: 200 }), 'warning', 'mínimo escolhido pelo usuário');
  assert.strictEqual(level({ status: 'DISABLED', balance: { amount: 0, currency: 'USD' } }), '', 'IA desligada não avisa');
  assert.strictEqual(level({ balance: null, balanceError: 'O provedor respondeu HTTP 401 ao consultar o saldo' }), 'critical');
});

test('crédito das IAs: sem saldo pela API, desconta o gasto do valor informado', () => {
  assert.strictEqual(level({ balance: null }), 'unknown');
  const p = ai.assess(ia({ balance: null, spentUsd: { d3: 3, d7: 7, d30: 30, since: 12 } }), { amount: 20, low: 5 }, now);
  assert.deepStrictEqual([p.balanceUsd, p.source], [8, 'manual']);
});

function setup(t, reply) {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE ai_credits (provider_id TEXT PRIMARY KEY, at INTEGER, json TEXT); CREATE TABLE ai_mailed (key TEXT PRIMARY KEY, level TEXT, at INTEGER); CREATE TABLE ai_manual (provider_id TEXT PRIMARY KEY, amount REAL, at INTEGER, low REAL)');
  process.env.FUSE_KEY_FUSAI = 'k'.repeat(40);
  const real = global.fetch;
  t.after(() => { global.fetch = real; delete process.env.FUSE_KEY_FUSAI; });
  const calls = [];
  global.fetch = async (url, opts = {}) => {
    const u = new URL(url);
    const call = { host: u.hostname, path: u.pathname.replace('/fuse-admin/v1/internal/admin', ''), method: opts.method || 'GET', body: opts.body };
    calls.push(call);
    const r = reply(call);
    return new Response(JSON.stringify(r?.body ?? {}), { status: r?.status ?? 200 });
  };
  return { db, calls, real, fusai: { id: 'fusai', name: 'FusAI', connector: 'https://api.fusai.com.br' } };
}

test('créditos: guarda a leitura, mantém o último saldo numa falha e vira alerta', async (t) => {
  let p = ia({ balance: { amount: 1, currency: 'USD' } });
  const { db, fusai } = setup(t, () => ({ body: { providers: [p] } }));
  await ai.refresh(db, fusai);
  p = ia({ balance: null, balanceError: 'fora do ar' });
  await ai.refresh(db, fusai);
  const [alert] = computeProblems({ reports: {}, checks: {}, deploys: {}, apps: [], vpsList: [], now, ai: ai.problems(db) });
  assert.deepStrictEqual([alert.key, alert.level], ['ai:p1', 'critical']);
  assert.match(alert.msg, /FusAI: crédito da DeepSeek acabando: US\$ 1,00/);
  assert.ok(ai.problems(db, Date.now() + DAY).some((x) => x.key === 'ai:sem-dados'));
});

test('e-mail: um por problema, outro só se piorar; falha no envio tenta de novo', async (t) => {
  let amount = 4, down = true;
  const { db, calls, fusai } = setup(t, ({ path }) => (path.endsWith('/notify') ? { status: down ? 502 : 200 } : { body: { providers: [ia({ balance: { amount, currency: 'USD' }, spentUsd: { d3: 0, d7: 0, d30: 0 } })] } }));
  const mails = () => calls.filter((c) => c.path.endsWith('/notify')).length;
  const round = async () => { await ai.refresh(db, fusai); await ai.notify(db, fusai).catch(() => {}); };
  await round();
  assert.strictEqual(mails(), 1);
  down = false;
  await round();
  await round();
  assert.strictEqual(mails(), 2, 'repetiu só porque o primeiro falhou');
  amount = 0;
  await round();
  assert.strictEqual(mails(), 3, 'acabou: avisa de novo');
  amount = 4;
  await round();
  amount = 0;
  await round();
  assert.strictEqual(mails(), 3, 'oscilar não gera mais e-mail');
});

test('adicionar IA: só liga depois que a própria IA aceita a chave; a chave não aparece na auditoria', async (t) => {
  let ok = false;
  const s = setup(t, ({ host, path, method }) => {
    if (host === 'api.deepseek.com') return { status: ok ? 200 : 401 };
    if (path === '/providers' && method === 'GET') return { body: { providers: [] } };
    if (path === '/providers') return { status: 201, body: ia() };
    return { body: { providers: [ia()] } };
  });
  const audits = [];
  const app = express();
  require('../src/routes/fusai')(app, { db: s.db, apps: [s.fusai], audit: (a) => audits.push(a), form: express.urlencoded({ extended: false }), requireLogin: (q, r, n) => n(), views: require('../src/views') });
  const srv = http.createServer(app).listen(0);
  t.after(() => srv.close());
  const add = (body) => s.real(`http://127.0.0.1:${srv.address().port}/fusai/ias`, { method: 'POST', redirect: 'manual', body: new URLSearchParams(body) });

  await add({ preset: 'deepseek', apiKey: 'sk-segredo-123456' });
  assert.ok(!s.calls.some((c) => c.path === '/providers' && c.method === 'POST'), 'chave recusada não é gravada');
  await add({ preset: 'outra', apiKey: 'sk-segredo-123456', name: 'X1', baseUrl: 'http://inseguro.com' });
  assert.ok(!s.calls.some((c) => c.host === 'inseguro.com'));
  ok = true;
  assert.strictEqual((await add({ preset: 'deepseek', apiKey: 'sk-segredo-123456' })).headers.get('location'), '/fusai/ias/p1');
  const sent = JSON.parse(s.calls.find((c) => c.path === '/providers' && c.method === 'POST').body);
  assert.deepStrictEqual([sent.slug, sent.status, sent.apiKey], ['deepseek', 'ACTIVE', 'sk-segredo-123456']);
  assert.strictEqual(audits.length, 1);
  assert.ok(!JSON.stringify(audits).includes('segredo'));
});

test('crédito de cliente: reais digitados viram micro-reais; valor inválido não chega à Fusai', async (t) => {
  const s = setup(t, () => ({ status: 201, body: {} }));
  const app = express();
  require('../src/routes/fusai')(app, { db: s.db, apps: [s.fusai], audit: () => {}, form: express.urlencoded({ extended: false }), requireLogin: (q, r, n) => n(), views: require('../src/views') });
  const srv = http.createServer(app).listen(0);
  t.after(() => srv.close());
  const give = (amount) => s.real(`http://127.0.0.1:${srv.address().port}/fusai/clientes/o1/credito`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ amount, reason: 'teste de crédito' }) });
  await give('abc');
  assert.strictEqual(s.calls.length, 0);
  await give('1.234,56');
  await give('-10');
  assert.deepStrictEqual(s.calls.map((c) => JSON.parse(c.body).amountMicros), ['1234560000', '-10000000']);
});
