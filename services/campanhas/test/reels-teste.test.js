// Reels de teste do Instagram: o que é aceito e o pedido que chega à Meta (Graph API falsa, nada sai para a internet).
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'zapfuse-reels-'));
process.env.DATA_DIR = DATA_DIR;
const social = require('../src/social');
const video = { id: 1, kind: 'video', mime: 'video/mp4', name: 'v.mp4' };
const foto = { id: 2, kind: 'image', mime: 'image/jpeg', name: 'f.jpg' };
after(() => { try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch {} });

test('teste leva um vídeo só e só vale no Instagram', () => {
  for (const f of ['teste', 'teste_manual']) {
    assert.equal(social.check('instagram', [video], f, ''), null);
    assert.match(social.check('instagram', [foto], f, ''), /um vídeo só/);
    assert.match(social.check('instagram', [video, video], f, ''), /um vídeo só/);
    assert.match(social.check('facebook', [video], f, ''), /só no Instagram/);
  }
});

test('o pedido à Meta leva trial_params só no teste, e o Reels normal continua igual', async () => {
  const sql = require('../src/db').raw;
  const uid = Number(sql.prepare("INSERT INTO users (email) VALUES ('t@t.com')").run().lastInsertRowid);
  social.saveApp(uid, { appId: '1234567890', appSecret: '0123456789abcdef0123456789abcdef', baseUrl: 'https://painel.teste' });
  sql.prepare("INSERT INTO social_accounts (user_id, network, ext_id, page_id, username, token) VALUES (?, 'instagram', '99', '1', 'conta', 'tk')").run(uid);
  const mid = Number(sql.prepare("INSERT INTO media (user_id, file, name, kind, mime) VALUES (?, 'v.mp4', 'v.mp4', 'video', 'video/mp4')").run(uid).lastInsertRowid);
  const pedidos = [];
  const real = global.fetch;
  global.fetch = async (url, o = {}) => {
    if (o.method === 'POST' && /\/99\/media$/.test(String(url))) pedidos.push(Object.fromEntries(new URLSearchParams(String(o.body))));
    return { ok: true, status: 200, json: async () => ({ id: '7', status_code: 'FINISHED' }) };
  };
  try {
    for (const format of ['teste', 'teste_manual', null]) await social.publish(uid, { target: 'ig:99', media_ids: String(mid), format, text: 'oi' });
  } finally { global.fetch = real; }
  assert.deepEqual(pedidos.map((p) => p.trial_params && JSON.parse(p.trial_params).graduation_strategy), ['SS_PERFORMANCE', 'MANUAL', undefined]);
  assert.deepEqual(pedidos.map((p) => p.share_to_feed), [undefined, undefined, 'true']);
  assert.ok(pedidos.every((p) => p.media_type === 'REELS'));

  const posts = require('../src/posts');
  const envio = (formato) => ({ envios: [{ quando: '2099-01-01 12:00', rede: 'instagram', conta: '@conta', formato, texto: 'oi', midias: ['v.mp4'] }] });
  const r = await posts.importBatch(uid, envio('teste'));
  assert.equal(r.ok, true, r.errors.join());
  assert.equal(sql.prepare('SELECT format FROM posts WHERE id = ?').get(r.ids[0]).format, 'teste');
  assert.equal((await posts.importBatch(uid, envio('trial'))).ok, false);
});
