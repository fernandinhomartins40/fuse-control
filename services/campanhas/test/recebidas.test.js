// O que o motor manda (linhas JSON) chega às conversas, às respostas e ao atendimento.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'campanhas-recebidas-'));
const db = require('../src/db');
const store = require('../src/store');
const wa = require('../src/whatsapp');
require('../src/studio');
require('../src/engine');
const conversas = require('../src/conversas');
after(() => db.raw.close());
db.raw.prepare("INSERT INTO users (id, email) VALUES (1, 'dono@teste')").run();
const TEL = '5511911110001';

test('mensagem recebida tem id e mesmo assim é guardada, conta como resposta e tira quem pede para sair', () => {
  db.addContacts(1, [{ phone: TEL, name: 'Ana' }]);
  const c = wa.get('1-2'), ts = Math.floor(Date.now() / 1000);
  c.message({ ev: 'msg', id: '3EB0A', chat: `${TEL}@s.whatsapp.net`, from_me: false, name: 'Ana', ts, type: 'chat', body: 'Oi, quero sim' });
  c.message({ ev: 'in', id: '3EB0A', phone: TEL, name: 'Ana', type: 'chat', body: 'Oi, quero sim' });
  assert.equal(conversas.messages('1-2', `${TEL}@s.whatsapp.net`)[0].body, 'Oi, quero sim');
  assert.ok(store.contactByPhone(1, TEL).replied_at);
  c.message({ ev: 'in', id: '3EB0B', phone: TEL, name: 'Ana', type: 'chat', body: 'SAIR' });
  assert.equal(store.contactByPhone(1, TEL).opted_out, 1);
});

test('resposta de um pedido ao motor continua chegando a quem pediu', async () => {
  const c = wa.get('1-2');
  const ok = new Promise((resolve, reject) => c.pending.set(7, { resolve, reject }));
  c.message({ id: 7, ok: { id: 'x' } });
  assert.deepEqual(await ok, { id: 'x' });
  const erro = new Promise((resolve, reject) => c.pending.set(8, { resolve, reject }));
  c.message({ id: 8, err: 'nack:463' });
  await assert.rejects(erro, /463/);
});
