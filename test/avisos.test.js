const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const Database = require('better-sqlite3');
process.env.CAMPANHAS_SSO_SECRET ||= 's'.repeat(48);
const avisos = require('../src/avisos');
const auth = require('../src/auth');
const sso = require('../src/sso');
const views = require('../src/views');
const { computeProblems } = require('../src/monitor');

const banco = () => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE secrets (name TEXT PRIMARY KEY, value BLOB NOT NULL, at INTEGER NOT NULL); CREATE TABLE alerts (key TEXT, level TEXT, msg TEXT, opened_at INTEGER, closed_at INTEGER)');
  avisos.preparar(db);
  return db;
};
const sub = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: 'p', auth: 'a' } });
const espera = () => new Promise((r) => setTimeout(r, 20));

test('avisa todos os aparelhos, não repete na janela, respeita o que foi desligado e tira aparelho morto', async () => {
  const db = banco();
  avisos.inscrever(db, sub('a'), 'iPhone');
  avisos.inscrever(db, sub('b'), 'Celular');
  assert.throws(() => avisos.inscrever(db, { ...sub('c'), endpoint: 'https://interno.local/x' }));
  assert.throws(() => avisos.inscrever(db, { ...sub('c'), endpoint: 'https://evilgoogleapis.com/x' }));
  db.prepare('UPDATE aparelhos SET at = 0').run();
  const saiu = [];
  const push = async (_, s, d) => { if (s.endpoint.endsWith('b')) throw Object.assign(new Error('foi'), { statusCode: 410 }); saiu.push(d); };
  const id = avisos.enviar(db, { tipo: 'venda', titulo: 'Venda', texto: 'R$ 10', url: '//fora.com', chave: 'v1' }, push);
  await espera();
  assert.deepStrictEqual([saiu.length, saiu[0].url], [1, `/avisos/${id}`]);
  assert.strictEqual(db.prepare('SELECT url FROM avisos').get().url, '/avisos');
  assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM aparelhos').get().n, 1);
  assert.strictEqual(avisos.enviar(db, { tipo: 'venda', titulo: 'Venda', chave: 'v1' }, push), null);
  avisos.desligar(db, ['venda', 'inventado']);
  assert.ok(avisos.enviar(db, { tipo: 'venda', titulo: 'Outra', chave: 'v2' }, push));
  await espera();
  assert.strictEqual(saiu.length, 1);
  assert.strictEqual(avisos.naoVistos(db), 2);
});

test('aparelho recém-ligado recusado no começo não é descartado', async () => {
  const db = banco();
  avisos.inscrever(db, sub('novo'), 'iPhone');
  let vezes = 0;
  const n = await avisos.tocar(db, {}, async () => { if (++vezes < 3) throw Object.assign(new Error('ainda não'), { statusCode: 410 }); }, 1);
  assert.deepStrictEqual([n, vezes, db.prepare('SELECT COUNT(*) n FROM aparelhos').get().n], [1, 3, 1]);
});

test('pendência nova avisa uma vez depois de 3 minutos; antiga e passageira não; e avisa quando volta', () => {
  const db = banco();
  const agora = Date.now(), min = 60_000;
  const add = db.prepare('INSERT INTO alerts VALUES (?, ?, ?, ?, ?)');
  add.run('site:a.com', 'critical', 'A: a.com fora do ar (HTTP 502)', agora - 5 * min, null);
  add.run('site:b.com', 'critical', 'B fora do ar', agora - 1 * min, null);
  add.run('site:c.com', 'critical', 'C fora do ar', agora - 900 * min, null);
  add.run('deploy:d', 'warning', 'D', agora - 5 * min, null);
  avisos.dosAlertas(db, agora);
  avisos.dosAlertas(db, agora + min);
  assert.deepStrictEqual(db.prepare('SELECT chave FROM avisos').all().map((a) => a.chave), ['alerta:site:a.com']);
  db.prepare("UPDATE alerts SET closed_at = ? WHERE key = 'site:a.com'").run(agora);
  avisos.dosAlertas(db, agora + min);
  avisos.dosAlertas(db, agora + min);
  assert.deepStrictEqual(db.prepare('SELECT titulo, texto FROM avisos WHERE id = 2').get(), { titulo: 'Voltou ao normal', texto: 'A: a.com' });
  assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM avisos').get().n, 2);
});

test('rotas: cada porta exige a sua chave e o toque no aviso abre a tela certa', async (t) => {
  const db = banco();
  const app = express();
  let logado = true;
  const env = { CAMPANHAS_SSO_SECRET: 's'.repeat(48), REMOTE_TOKEN: 'r'.repeat(48), AGENT_TOKEN: 'g'.repeat(48) };
  require('../src/routes/avisos')(app, { db, views, auth, requireLogin: (q, s, n) => (logado ? n() : s.redirect('/login')) }, env);
  const server = app.listen(0);
  t.after(() => { server.close(); server.closeAllConnections(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (u, b, h = {}) => fetch(base + u, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify(b) });
  const aviso = { tipo: 'cliente', titulo: 'Oi <b>', url: '/campanhas/#hoje' };
  assert.strictEqual((await post('/internal/avisos', aviso)).status, 401);
  assert.strictEqual((await post('/api/pc/aviso', aviso)).status, 401);
  assert.strictEqual((await post('/api/agent/backup', { ok: true })).status, 401);
  assert.strictEqual((await post('/internal/avisos', aviso, { 'X-Fuse-Auth': sso.sign(env.CAMPANHAS_SSO_SECRET) })).status, 200);
  assert.strictEqual((await post('/api/pc/aviso', { titulo: 'Claude terminou', url: '/vscode' }, { Authorization: `Bearer ${env.REMOTE_TOKEN}` })).status, 200);
  assert.strictEqual((await post('/api/agent/backup', { ok: true, fora: true, bytes: 5e6 }, { Authorization: `Bearer ${env.AGENT_TOKEN}` })).status, 204);
  assert.match(await (await fetch(`${base}/avisos`)).text(), /Oi &lt;b&gt;[\s\S]*5,0 MB e cópia no outro servidor/);
  assert.strictEqual((await fetch(`${base}/avisos/1`, { redirect: 'manual' })).headers.get('location'), '/campanhas/#hoje');
  assert.match((await fetch(`${base}/sw.js`)).headers.get('content-type'), /javascript/);
  logado = false;
  for (const u of ['/avisos', '/avisos/1', '/avisos/chave']) assert.strictEqual((await fetch(base + u, { redirect: 'manual' })).headers.get('location'), '/login');
  assert.strictEqual((await post('/avisos/aparelho', { inscricao: sub('x') })).status, 302);
});

test('backup atrasado vira pendência', () => {
  const now = Date.now();
  const s = { reports: {}, checks: {}, deploys: {}, apps: [], vpsList: [], now };
  const chaves = (backup) => computeProblems({ ...s, backup }).map((p) => p.level);
  assert.deepStrictEqual([chaves(undefined), chaves({ at: now - 3600_000 }), chaves({ at: now - 31 * 3600_000 }), chaves(null)], [[], [], ['critical'], ['warning']]);
});

test('computador: avisa quando o Claude termina uma tarefa longa ou espera, e cala se a tela está aberta', () => {
  const pc = require('../desktop/pc/avisos');
  const antes = new Map();
  const c = (estado, id = '1') => [{ ia: 'claude', id, pasta: 'C:\\FuseDev\\rapidinho', estado }];
  const t = Date.now();
  assert.deepStrictEqual(pc.comparar(antes, c('parada'), t), []);
  assert.deepStrictEqual(pc.comparar(antes, c('trabalhando'), t), []);
  assert.deepStrictEqual(pc.comparar(antes, c('parada'), t + 5000), []);
  pc.comparar(antes, c('trabalhando'), t + 6000);
  assert.strictEqual(pc.comparar(antes, c('esperando'), t + 9000)[0].titulo, 'Claude espera você');
  assert.match(pc.comparar(antes, c('parada'), t + 200_000)[0].texto, /rapidinho, depois de 3 min/);
  pc.olhando('1');
  pc.comparar(antes, c('trabalhando'), t);
  assert.deepStrictEqual(pc.comparar(antes, c('esperando'), Date.now()), []);
});
