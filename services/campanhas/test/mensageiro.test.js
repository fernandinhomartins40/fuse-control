// Recursos de mensageiro: citar, ✓✓, reagir, editar, apagar, ficha, respostas prontas e procura.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'campanhas-mensageiro-'));
const db = require('../src/db');
const store = require('../src/store');
const wa = require('../src/whatsapp');
const { WhatsAppClient } = wa;
const pedidos = [], clientes = new Map();
wa.get = (key) => {
  const k = String(key);
  if (!clientes.has(k)) {
    const c = new WhatsAppClient(k);
    Object.assign(c, { state: 'ready', me: `55119000000${k.length}${k.at(-1)}` });
    c.request = async (op, a) => { pedidos.push({ k, op, ...a }); return op === 'check' ? { exists: a.phone !== '5511900000000', phone: a.phone } : { id: `s${pedidos.length}` }; };
    clientes.set(k, c);
  }
  return clientes.get(k);
};
require('../src/engine');
require('../src/studio');
const caixa = require('../src/caixa'), atend = require('../src/atendimento');
after(() => db.raw.close());
db.raw.prepare("INSERT INTO users (id, email) VALUES (1, 'dono@teste')").run();
for (const s of ['2', '3']) db.setSetting(1, `wa${s}_on`, '1');
const ANA = '5511911110001', CHAT = `${ANA}@s.whatsapp.net`, ID = `wa~2~${CHAT}`, c = wa.get('1-2'), agora = Math.floor(Date.now() / 1000);
const msgs = async (o) => (await caixa.abrir(1, ID, o)).mensagens;

test('abrir de verdade marca como lida uma vez; só consultar não marca', async () => {
  c.message({ ev: 'msg', id: 'A1', chat: CHAT, from_me: false, name: 'Ana', sender: ANA, ts: agora - 50, type: 'chat', body: 'Quanto custa?' });
  await msgs();
  assert.equal(pedidos.length, 0);
  await msgs({ vendo: true }); await msgs({ vendo: true });
  assert.deepEqual(pedidos.map((p) => [p.op, p.ids]), [['seen', ['A1']]]);
});

test('responde citando, e a tela sabe o que foi citado, entregue e lido', async () => {
  const [a] = await msgs();
  await caixa.enviarPessoa(1, '2', ANA, 'Custa {R$ 59}', { quote: caixa.citacao(1, '2', CHAT, a.id) });
  const env = pedidos.findLast((p) => p.op === 'send');
  assert.deepEqual([env.text, env.quote], ['Custa {R$ 59}', { id: 'A1', type: 'chat', body: 'Quanto custa?', from_me: false, sender: ANA }]);
  let m = (await msgs()).at(-1);
  assert.deepEqual([m.cita.id, m.cita.meu, m.cita.texto, m.estado], [a.id, false, 'Quanto custa?', 0]);
  const wid = `s${pedidos.findLastIndex((p) => p.op === 'send') + 1}`;
  c.message({ ev: 'recibo', ids: [wid], nivel: 2 }); c.message({ ev: 'recibo', ids: [wid], nivel: 1 });
  assert.equal((await msgs()).at(-1).estado, 2);
  assert.equal(caixa.lista(1).conversas.find((x) => x.id === ID).estado, 2);
  c.message({ ev: 'msg', id: 'A2', chat: CHAT, from_me: false, name: 'Ana', sender: ANA, ts: agora + 5, type: 'chat', body: 'fechado', quote: { id: wid, type: 'chat', body: 'Custa {R$ 59}' } });
  m = (await msgs()).at(-1);
  assert.deepEqual([m.cita.meu, m.cita.texto], [true, 'Custa {R$ 59}']);
});

test('reage, edita e apaga só o que o WhatsApp deixa', async () => {
  const [a, b] = await msgs();
  await caixa.agir(1, { id: ID, msg: a.id, acao: 'reagir', emoji: '👍' });
  assert.deepEqual([pedidos.at(-1).op, pedidos.at(-1).from_me, pedidos.at(-1).id], ['react', false, 'A1']);
  c.message({ ev: 'reacao', chat: CHAT, id: 'A1', emoji: '❤️', de: ANA });
  assert.deepEqual((await msgs())[0].reacoes.map((r) => [r.emoji, r.meu]).sort(), [['❤️', false], ['👍', true]].sort());
  await caixa.agir(1, { id: ID, msg: a.id, acao: 'reagir', emoji: '' });
  assert.equal((await msgs())[0].reacoes.length, 1);
  await caixa.agir(1, { id: ID, msg: b.id, acao: 'editar', texto: 'Custa R$ 49' });
  assert.deepEqual([(await msgs())[1].texto, (await msgs())[1].editada], ['Custa R$ 49', true]);
  await assert.rejects(caixa.agir(1, { id: ID, msg: a.id, acao: 'editar', texto: 'x' }), /seu/);
  await assert.rejects(caixa.agir(1, { id: ID, msg: a.id, acao: 'apagar' }), /sua/);
  await caixa.agir(1, { id: ID, msg: b.id, acao: 'apagar' });
  assert.deepEqual([(await msgs())[1].tipo, (await msgs())[1].texto], ['apagada', '']);
  c.message({ ev: 'editada', chat: CHAT, id: 'A2', body: 'fechado!' });
  assert.equal((await msgs()).at(-1).texto, 'fechado!');
  await assert.rejects(caixa.agir(1, { id: `wa~3~${CHAT}`, msg: a.id, acao: 'reagir', emoji: '👍' }), /não encontrada/);
});

test('número protegido: nem ✓✓ azul, nem reação, nem apagar', async () => {
  c.message({ ev: 'msg', id: 'A3', chat: CHAT, from_me: false, name: 'Ana', sender: ANA, ts: agora + 9, type: 'chat', body: 'oi' });
  db.setSetting(1, 'wa_protegido', c.me);
  const antes = pedidos.length, l = await msgs({ vendo: true });
  await assert.rejects(caixa.agir(1, { id: ID, msg: l[0].id, acao: 'reagir', emoji: '👍' }), /protegido/);
  assert.equal(pedidos.length, antes);
  db.setSetting(1, 'wa_protegido', '');
});

test('ficha, respostas prontas, procura e conversa nova', async () => {
  atend.saveProduct(1, { nome: 'Bipaê', links: 'Site: https://b.com' });
  let f = caixa.salvarFicha(1, { id: ID, nome: 'Ana Maria', etiquetas: ['vip', 'bipaê'] });
  assert.deepEqual([f.nome, f.etiquetas.sort(), f.cadastrado], ['Ana Maria', ['bipaê', 'vip'], true]);
  f = caixa.salvarFicha(1, { id: ID, etiquetas: [] });
  assert.deepEqual([f.nome, f.etiquetas], ['Ana Maria', []]);
  let p = caixa.salvarPronta(1, { titulo: 'Pix', texto: 'A chave é x' });
  assert.deepEqual([p.prontas.length, p.produtos[0].links[0]], [1, { rotulo: 'Site', url: 'https://b.com' }]);
  p = caixa.salvarPronta(1, { id: p.prontas[0].id, apagar: true });
  assert.equal(p.prontas.length, 0);
  const r = caixa.procurar(1, 'fechado');
  assert.deepEqual([r.mensagens[0].id, caixa.procurar(1, '%%').mensagens.length, caixa.procurar(1, 'ana m').contatos[0].telefone], [ID, 0, ANA]);
  assert.equal((await caixa.nova(1, { conta: '3', telefone: '(11) 92222-0001' })).id, 'wa~3~5511922220001@s.whatsapp.net');
  await assert.rejects(caixa.nova(1, { conta: '3', telefone: '11 90000-0000' }), /não tem WhatsApp/);
  // Página de mensagens antigas, sem repetir nem pular.
  for (let i = 0; i < 90; i++) c.message({ ev: 'msg', id: `V${i}`, chat: CHAT, from_me: false, sender: ANA, ts: agora - 1000 + i, type: 'chat', body: `v${i}` });
  const um = await caixa.abrir(1, ID), dois = await caixa.abrir(1, ID, { antes: um.mensagens[0].id });
  assert.equal(um.mais, true); assert.equal(new Set([...um.mensagens, ...dois.mensagens].map((m) => m.id)).size, um.mensagens.length + dois.mensagens.length);
  assert.equal(um.mensagens.length + dois.mensagens.length, 94);
});
