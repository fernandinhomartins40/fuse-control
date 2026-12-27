const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'campanhas-caixa-'));
const db = require('../src/db');
const wa = require('../src/whatsapp');
wa.get = (key) => ({ key: String(key), state: 'ready', me: `55119000000${String(key).length}` });
require('../src/engine');
require('../src/studio');
const avisos = require('../src/avisos');
const saiu = [];
avisos._trocar(async (a) => { saiu.push(a); });
const caixa = require('../src/caixa');
const conversas = require('../src/conversas');
const atend = require('../src/atendimento');
after(() => db.raw.close());

const real = global.fetch;
const agora = Math.floor(Date.now() / 1000);
db.raw.prepare("INSERT INTO users (id, email) VALUES (1, 'dono@teste')").run();
db.setSetting(1, 'wa3_on', '1');
let n = 0;
const msg = (chat, from_me, ts, body) => conversas.onMessage('1-3', { chat, id: `m${++n}`, from_me, name: from_me ? null : 'Ana', body, ts, type: 'chat' });
const ANA = '5511911110000@s.whatsapp.net', BIA = '5511922220000@s.whatsapp.net', VELHO = '5511933330000@s.whatsapp.net';

test('espera o dono só quem falou por último e há pouco; resolver tira, mensagem nova traz de volta', () => {
  msg(ANA, false, agora - 100, 'Quanto custa?');
  msg(BIA, false, agora - 200, 'Oi'); msg(BIA, true, agora - 100, 'Olá!');
  msg(VELHO, false, agora - 40 * 86400, 'antigo');
  msg('99@g.us', false, agora - 10, 'grupo');
  const quem = () => caixa.esperando(1).map((c) => c.id);
  assert.deepEqual(quem(), [`wa~3~${ANA}`]);
  caixa.resolver(1, `wa~3~${ANA}`);
  assert.deepEqual(quem(), []);
  msg(ANA, false, agora + 5, 'e aí?');
  assert.deepEqual(quem(), [`wa~3~${ANA}`]);
  db.setSetting(1, 'wa_protegido', wa.get('1-3').me);
  assert.deepEqual(quem(), []);
  db.setSetting(1, 'wa_protegido', '');
});

test('com a IA ligada, só espera o dono quem ela passou para a equipe', () => {
  db.setSetting(1, 'atend_on', '1');
  db.raw.prepare("INSERT INTO att_convs (id, user_id, phone, status) VALUES (7, 1, '5511911110000', 'ia')").run();
  assert.equal(caixa.esperando(1).length, 0);
  assert.equal(caixa.lista(1).conversas.find((c) => c.atendimento === 7).ia, true);
  atend.setStatus(1, 7, 'humano', { reason: 'reembolso' });
  assert.equal(caixa.esperando(1)[0].motivo, 'reembolso');
  db.setSetting(1, 'atend_on', '0');
});

test('sugestão usa a conversa e nunca envia', async () => {
  db.setSetting(1, 'atend_ai_key', 'chave');
  let corpo;
  global.fetch = async (url, o) => { assert.match(String(url), /fusai/); corpo = JSON.parse(o.body); return new Response(JSON.stringify({ choices: [{ message: { content: '{"resposta":"Custa R$ 59.","humano":false}' } }] })); };
  const r = await caixa.sugerir(1, `wa~3~${ANA}`, 'diz o preço');
  global.fetch = real;
  assert.equal(r.texto, 'Custa R$ 59.');
  assert.match(corpo.messages[0].content, /diz o preço/);
  assert.equal(corpo.messages.at(-1).content, 'e aí?');
  await assert.rejects(caixa.abrir(1, 'wa~99~x'), /inválid/);
  await assert.rejects(caixa.abrir(1, 'ig~1~2'), /não encontrada/);
});

test('Instagram: guarda a conversa, avisa uma vez, responde na janela de 24 h e marca conta vencida', async () => {
  db.raw.prepare("INSERT INTO social_accounts (id, user_id, network, ext_id, page_id, name, username, token) VALUES (1, 1, 'instagram', 'IG1', 'PG1', 'Loja', 'loja', 't1'), (2, 1, 'facebook', 'PG2', 'PG2', 'Velha', NULL, 't2')").run();
  const quando = new Date(Date.now() - 60000).toISOString(); let enviado;
  global.fetch = async (url, o = {}) => {
    const u = String(url);
    if (u.includes('/PG2/')) return new Response(JSON.stringify({ error: { code: 190, message: 'x' } }), { status: 400 });
    if (o.method === 'POST') { enviado = o.body; return new Response('{"message_id":"1"}'); }
    if (u.includes('/PG1/conversations')) return new Response(JSON.stringify({ data: [{ id: 'T1', participants: { data: [{ id: 'IG1', username: 'loja' }, { id: 'P9', username: 'caio' }] }, messages: { data: [{ message: 'Tem vaga?', from: { id: 'P9' }, created_time: quando }] } }] }));
    return new Response(JSON.stringify({ messages: { data: [{ id: 'a', message: 'Tem vaga?', from: { id: 'P9' }, created_time: quando }] } }));
  };
  saiu.length = 0;
  await caixa.sincronizar(1, { forcar: true });
  await caixa.sincronizar(1, { forcar: true });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(saiu.map((a) => a.titulo), ['caio escreveu no Instagram']);
  const id = caixa.esperando(1).find((c) => c.canal === 'ig').id;
  assert.equal((await caixa.abrir(1, id)).podeEnviar, true);
  await caixa.responderDireto(1, id, 'Tem sim!');
  assert.match(String(enviado), /Tem\+sim/);
  assert.equal(caixa.esperando(1).some((c) => c.canal === 'ig'), false);
  assert.deepEqual(caixa.lista(1).contas, [{ nome: 'Velha', rede: 'facebook', vencida: true, semMensagens: false, posts: 0 }]);
  global.fetch = real;
});
