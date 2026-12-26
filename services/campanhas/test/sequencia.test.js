// Campanha com link por pessoa, dia marcado e lembretes que param para quem comprou ou respondeu.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'zapfuse-seq-'));
process.env.DATA_DIR = DATA_DIR;
const db = require('../src/db');
const store = require('../src/store');
const ritmo = require('../src/ritmo');
const trafego = require('../src/trafego');
const mcp = require('../src/mcp');
const { renderText, missingVar } = require('../src/template');
after(() => { try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch { /* Windows segura o SQLite aberto */ } });

const { user } = require('../src/auth').register({ name: 'Dona', email: 'seq@exemplo.test', password: 'senha-de-teste-123' });
const uid = user.id;
const dia = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ritmo.dayKey(d); };
const fones = (camp) => store.candidates(uid, 7, 50, camp).map((i) => i.phone.slice(-4)).sort();
const pessoa = (fim, em) => ({ telefone: `4299999${fim}`, nome: `Pessoa ${fim}`, enviar_em: dia(em), variaveis: { link: `https://x.test/?cupom=P${fim}` } });

test('variáveis por pessoa entram no texto e a que falta é percebida', () => {
  assert.equal(renderText('Oi {nome}! {link}', 'ana', new Date(), { link: 'https://a.b/$&1' }), 'Oi Ana! https://a.b/$&1');
  assert.equal(missingVar(renderText('Oi {nome}! {link}', 'ana')), 'link');
  assert.equal(missingVar(renderText('{periodo} {nome}!', '')), null);
});

test('convite no dia marcado, lembrete só para quem recebeu, e para ao comprar ou responder', async () => {
  const c = await mcp.callTool(user, 'criar_campanha', { nome: 'Convite', texto: 'Oi {nome} {link}', parar_ao_comprar: 'fuseaprova', ativar: true,
    pessoas: [pessoa('1111', 0), pessoa('2222', 0), pessoa('3333', 0), pessoa('4444', 1), pessoa('5555', -1)] });
  const l = await mcp.callTool(user, 'criar_campanha', { nome: 'Lembrete', texto: 'Falta 1 dia {link}', lembrete_de: c.id, parar_ao_comprar: 'fuseaprova', ativar: true,
    pessoas: [pessoa('1111', 0), pessoa('2222', 0), pessoa('3333', 0), pessoa('4444', 0)] });
  assert.equal(l.lembrete_de, c.id);
  assert.deepEqual(fones(c.id), ['1111', '2222', '3333']);
  assert.deepEqual(fones(l.id), [], 'ninguém recebeu o convite ainda');
  assert.deepEqual(ritmo.campaignOrder(uid, store.getConfig(uid)).map((k) => k.id), [c.id]);

  const item = store.candidates(uid, 7, 50, c.id)[0];
  assert.match(renderText(item.text, item.name, new Date(), JSON.parse(item.vars)), /cupom=P\d{4}$/);
  for (const i of store.candidates(uid, 7, 50, c.id)) store.markItemSent(uid, i, 'x', '5542900000000');
  assert.deepEqual(fones(l.id), [], 'convite e lembrete nunca no mesmo dia');
  db.raw.exec("UPDATE send_log SET created_at = datetime(created_at, '-1 day'); UPDATE campaign_items SET sent_at = datetime(sent_at, '-1 day') WHERE sent_at IS NOT NULL; UPDATE contacts SET last_sent_at = datetime(last_sent_at, '-1 day')");
  assert.deepEqual(fones(l.id), ['1111', '2222', '3333'], 'sem esperar os 7 dias; quem não recebeu o convite fica fora');

  assert.deepEqual(await trafego.registrarEvento(uid, { evento: 'parar', origem: 'outra', telefone: '42999991111' }), { ok: true });
  assert.equal(fones(l.id).length, 3, 'compra de outro produto não tira ninguém');
  await trafego.registrarEvento(uid, { evento: 'compra', event_id: 'p1', origem: 'fuseaprova', telefone: '42 99999-1111', valor: 97 });
  store.registerReply(uid, store.contactByPhone(uid, '5542999992222'));
  assert.deepEqual(fones(l.id), ['3333']);
  store.closeBlockedItems(uid);
  const fila = await mcp.callTool(user, 'fila_campanha', { id: l.id });
  const erro = (f) => fila.find((i) => i.telefone.endsWith(f)).erro;
  assert.equal(erro('1111'), 'Já comprou');
  assert.equal(erro('2222'), 'Já respondeu: sem lembrete');
  assert.equal((await mcp.callTool(user, 'fila_campanha', { id: c.id })).find((i) => i.telefone.endsWith('5555')).erro, 'Passou do dia marcado');

  await mcp.callTool(user, 'editar_campanha', { id: l.id, enviar_ate: '00:00' });
  assert.deepEqual(fones(l.id), [], 'depois da hora limite não sai');
  assert.equal(store.queueStats(uid, 7).prontos, 0);
});
