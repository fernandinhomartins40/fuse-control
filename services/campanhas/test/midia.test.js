// Mídia das conversas: baixar o que falta do WhatsApp, pedir ao celular e mostrar o que vem do Instagram e do Messenger.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'campanhas-midia-'));
const db = require('../src/db'), wa = require('../src/whatsapp'), { WhatsAppClient } = wa;
const pedidos = [], clientes = new Map(), FOTO = path.join(process.env.DATA_DIR, 'foto.webp');
fs.writeFileSync(FOTO, 'figurinha');
wa.get = (key) => {
  const k = String(key);
  if (!clientes.has(k)) { const c = new WhatsAppClient(k); Object.assign(c, { state: 'ready', me: '5511900000001', request: async (op, a) => { pedidos.push({ op, ...a }); await new Promise((r) => setTimeout(r, 20)); return op === 'media' ? { file: FOTO, mime: 'image/webp' } : {}; } }); clientes.set(k, c); }
  return clientes.get(k);
};
require('../src/engine'); require('../src/studio');
const caixa = require('../src/caixa'), conversas = require('../src/conversas'), direto = require('../src/direto'), social = require('../src/social');
after(() => db.raw.close());
db.raw.prepare("INSERT INTO users (id, email) VALUES (1, 'dono@teste')").run();
db.setSetting(1, 'wa2_on', '1');
const CHAT = '5511911110001@s.whatsapp.net', ID = `wa~2~${CHAT}`, c = wa.get('1-2'), t = Math.floor(Date.now() / 1000);
const ref = { path: '/x', key: 'aa', sha: 'bb', enc: 'cc', len: 99, mime: 'image/webp', kind: 'sticker' };

test('figurinha que não baixou vem do WhatsApp quando a tela pede, uma vez só', async () => {
  c.message({ ev: 'msg', id: 'F1', chat: CHAT, from_me: false, ts: t - 60, type: 'sticker', body: '', ref });
  const [m] = (await caixa.abrir(1, ID)).mensagens;
  assert.equal(m.falta, true); assert.equal(m.tamanho, 99); assert.ok(m.arquivo);
  const r = await Promise.all([1, 2].map(() => conversas.baixar(['1-2'], m.id, wa.get)));
  assert.deepEqual(r, [true, true]); assert.equal(pedidos.filter((p) => p.op === 'media').length, 1);
  assert.equal((await caixa.abrir(1, ID)).mensagens[0].falta, false);
  assert.equal(await conversas.baixar(['9-9'], m.id, wa.get), false); // conversa de outra conta
});

test('mensagem antiga sem arquivo é pedida ao celular e completada, sem repetir nem avisar de novo', async () => {
  c.message({ ev: 'msg', id: 'A1', chat: CHAT, from_me: true, ts: t - 50, type: 'audio', body: '' });
  c.message({ ev: 'msg', id: 'A2', chat: CHAT, from_me: false, ts: t - 40, type: 'chat', body: 'ouviu?' });
  await caixa.abrir(1, ID); await caixa.abrir(1, ID);
  const h = pedidos.filter((p) => p.op === 'history');
  assert.equal(h.length, 1); assert.equal(h[0].before, 'A2');
  c.message({ ev: 'msgs', name: 'Ana', rows: [{ id: 'A1', chat: CHAT, from_me: true, ts: t - 50, type: 'audio', body: '', ref: { ...ref, kind: 'audio' } }] });
  const l = (await caixa.abrir(1, ID)).mensagens;
  assert.equal(l.length, 3); assert.equal(l[1].falta, true);
});

test('buscar mais antigas diz se o celular respondeu', async () => {
  const r = caixa.pedirAntigas(1, ID);
  await new Promise((ok) => setTimeout(ok, 60));
  c.message({ ev: 'historico', conversas: 1, mensagens: 7 });
  assert.deepEqual(await r, { ok: true, respondeu: true, mensagens: 7 });
});

test('o que o painel mandou continua aparecendo depois que o original é apagado', async () => {
  const original = path.join(process.env.DATA_DIR, 'campanha.jpg'); fs.writeFileSync(original, 'foto da campanha');
  conversas.onSent('1-2', CHAT, { path: original, kind: 'image', mime: 'image/jpeg' }, 'E1');
  fs.rmSync(original);
  const m = (await caixa.abrir(1, ID)).mensagens.at(-1);
  assert.equal(m.tipo, 'image'); assert.ok(m.arquivo); assert.equal(m.falta, false);
});

test('Instagram: foto, figurinha, áudio, story e publicação aparecem; o que a Meta esconde fica avisado', () => {
  const cdn = 'https://scontent.cdninstagram.com/v/a';
  const tipos = (m) => direto.partes(m).map((x) => x.tipo);
  assert.deepEqual(tipos({ message: 'olha', attachments: { data: [{ image_data: { url: cdn } }, { image_data: { url: cdn, render_as_sticker: true } }] } }), ['image', 'sticker', 'chat']);
  assert.deepEqual(tipos({ attachments: { data: [{ mime_type: 'audio/mp4', file_url: cdn }] } }), ['audio']);
  assert.deepEqual(tipos({ attachments: { data: [{ video_data: { url: cdn } }] } }), ['video']);
  assert.equal(direto.partes({ story: { mention: { link: cdn } } })[0].url, cdn);
  assert.equal(direto.partes({ shares: { data: [{ link: 'https://www.instagram.com/p/1/', name: 'Post' }] } })[0].link, 'https://www.instagram.com/p/1/');
  assert.deepEqual(tipos({ is_unsupported: true }), ['indisponivel']);
});

test('mensagem vazia do Direct é perguntada à parte, uma vez', async () => {
  const graph = social.graph; let n = 0;
  social.graph = async () => { n++; return { attachments: { data: [{ video_data: { url: 'https://video.cdninstagram.com/a' } }] } }; };
  const l = () => [{ id: 'z1' }, { id: 'z2', message: 'oi' }, { id: 'z3', is_unsupported: true }];
  const a = l(); await direto.detalhar('instagram', 't', a); await direto.detalhar('instagram', 't', l());
  social.graph = graph;
  assert.equal(n, 1); assert.equal(direto.partes(a[0])[0].tipo, 'video');
});

test('se a Meta recusa um campo, tenta com menos; arquivo de fora da Meta não é buscado', async () => {
  const graph = social.graph; let n = 0;
  social.graph = async (_, { params }) => { n++; if (params.fields.includes('reactions')) throw Object.assign(new Error('campo'), { code: 100 }); return { ok: params.fields }; };
  await direto.pedir('instagram', '/x', 't', (f) => f); await direto.pedir('instagram', '/x', 't', (f) => f);
  social.graph = graph;
  assert.equal(n, 3);
  await assert.rejects(direto.trazer('http://127.0.0.1/segredo'), /inválido/);
  await assert.rejects(direto.trazer('https://fbcdn.net.evil.com/a'), /inválido/);
});

test('a resposta do motor encontra o pedido mesmo quando ele leva o id de uma mensagem', async () => {
  const k = new WhatsAppClient('9-1'), escrito = [];
  k.proc = { stdin: { write: (l) => escrito.push(JSON.parse(l)) } };
  const r = WhatsAppClient.prototype.request.call(k, 'media', { id: 'WID1' }, 1000), [e] = escrito;
  assert.equal(e.id, 'WID1'); assert.equal(e.op, 'media');
  k.pending.get(e.pedido).resolve({ file: 'x' });
  assert.deepEqual(await r, { file: 'x' });
});
