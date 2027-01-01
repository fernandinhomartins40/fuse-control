// Atendimento sozinho: dúvida de produto sai sem o dono, com a oferta que a pessoa recebeu, e nada atrasado sai de madrugada.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'campanhas-automatico-'));
const db = require('../src/db');
const store = require('../src/store');
const wa = require('../src/whatsapp');
const enviadas = [], clientes = new Map();
const conversasDe = () => require('../src/conversas');
wa.get = (key) => { const k = String(key); if (!clientes.has(k)) clientes.set(k, { key: k, state: 'ready', me: `5511900000${k.replace('-', '').padStart(3, '0')}`, async sendMessage(m) { enviadas.push({ key: k, ...m }); conversasDe().onSent(k, m.phone, { text: m.template }, `x${enviadas.length}`); return { ids: [{ id: `x${enviadas.length}` }] }; } }); return clientes.get(k); };
require('../src/engine');
require('../src/studio');
const avisos = require('../src/avisos'), saiu = [];
avisos._trocar(async (a) => { saiu.push(a); });
const caixa = require('../src/caixa'), conversas = require('../src/conversas'), atend = require('../src/atendimento');
const real = global.fetch;
let pedidos = [], resposta = {}, status = 200;
global.fetch = async (url, o) => { assert.match(String(url), /fusai/); pedidos.push(JSON.parse(o.body)); return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(resposta) } }] }), { status }); };
after(() => { global.fetch = real; db.raw.close(); });
db.raw.prepare("INSERT INTO users (id, email) VALUES (1, 'dono@teste')").run();
db.setSetting(1, 'wa2_on', '1');
atend.saveConfig(1, { key: 'fai', on: true, slots: ['2'] });
const TEL = '5511911110001', CHAT = `${TEL}@s.whatsapp.net`, ID = `wa~2~${CHAT}`;
let n = 0;
const hora = (h, dia = '04') => Date.parse(`2027-01-${dia}T${h}:00-03:00`);
const msg = (from_me, ms, body, tel = TEL) => conversas.onMessage('1-2', { chat: `${tel}@s.whatsapp.net`, id: `m${++n}`, from_me, name: from_me ? null : 'Ana', body, ts: ms / 1000, type: 'chat' });
const item = (tel = TEL) => caixa.lista(1).conversas.find((c) => c.telefone === tel);
const CUPOM = 'R$ 100 de desconto até amanhã, às 20h: https://x.com/cadastro?cupom=NATAL-1';

test('pergunta parada: de madrugada espera, de manhã responde com a oferta dela, sem repetir', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: hora('23:30', '03') });
  db.addContacts(1, [{ phone: TEL, name: 'Ana' }]);
  store.logSend(1, { kind: 'campaign', contactId: store.contactByPhone(1, TEL).id, target: '55119911110001', status: 'sent', message: CUPOM });
  msg(true, hora('10:54', '03'), CUPOM); msg(false, hora('14:03', '03'), 'Como faz no cartão?');
  resposta = { resposta: 'É só usar https://x.com/cadastro?cupom=NATAL-1', humano: false };
  await caixa.minuto(1);
  t.mock.timers.setTime(hora('01:29')); await caixa.minuto(1);
  assert.equal(enviadas.length, 0);
  t.mock.timers.setTime(hora('08:01')); await caixa.minuto(1); await caixa.minuto(1);
  assert.equal(enviadas.length, 1);
  const s = pedidos[0].messages[0].content;
  assert.match(s, /cupom=NATAL-1/); assert.match(s, /esperou 18 horas/); assert.doesNotMatch(s, /o dono já conversou/);
  // Quem acabou de escrever é respondido a qualquer hora.
  t.mock.timers.setTime(hora('23:10')); msg(false, hora('23:08'), 'E no Pix?');
  await caixa.minuto(1);
  assert.equal(enviadas.length, 2);
});

test('o dono respondeu: a IA espera 1 hora e depois só entra com cautela; chamou o dono, a conversa aparece para ele', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: hora('10:00', '05') });
  await caixa.enviarPessoa(1, '2', TEL, 'Oi, sou eu, o dono');
  const antes = pedidos.length;
  t.mock.timers.setTime(hora('10:20', '05')); msg(false, hora('10:15', '05'), 'Podemos falar amanhã?');
  await caixa.minuto(1);
  assert.equal(pedidos.length, antes); assert.equal(item().espera, true);
  resposta = { resposta: '', humano: true, motivo: 'Combinar com você' };
  t.mock.timers.setTime(hora('11:05', '05')); await caixa.minuto(1); await caixa.minuto(1);
  assert.equal(pedidos.length, antes + 1); assert.match(pedidos.at(-1).messages[0].content, /o dono já conversou/);
  assert.equal(enviadas.length, 3, 'não mandou nada');
  assert.deepEqual([item().espera, item().chamou, item().motivo], [true, true, 'Combinar com você']);
  // Outra dúvida de produto: responde sem o dono, e a conversa continua esperando por ele.
  resposta = { resposta: 'Custa R$ 97.', humano: false };
  t.mock.timers.setTime(hora('11:10', '05')); msg(false, hora('11:08', '05'), 'Quanto custa mesmo?'); await caixa.minuto(1);
  assert.equal(enviadas.at(-1).template, 'Custa R$ 97.'); assert.equal(item().espera, true);
  caixa.resolver(1, ID); assert.equal(item().espera, false);
  // Devolver para a IA vale na hora, mesmo que o dono tenha acabado de escrever.
  await caixa.enviarPessoa(1, '2', TEL, 'Já te falo');
  t.mock.timers.setTime(hora('11:12', '05')); atend.setStatus(1, item().atendimento, 'ia');
  t.mock.timers.setTime(hora('11:16', '05')); msg(false, hora('11:14', '05'), 'E o prazo?'); await caixa.minuto(1);
  assert.doesNotMatch(pedidos.at(-1).messages[0].content, /o dono já conversou/);
  assert.equal(pedidos.at(-1).messages.at(-1).content, 'E o prazo?');
});

test('IA fora do ar: tenta de novo mais tarde; quem pediu para sair não recebe', async (t) => {
  const B = '5511911110002', C = '5511911110003';
  t.mock.timers.enable({ apis: ['Date'], now: hora('10:00', '06') });
  db.addContacts(1, [{ phone: C, name: 'C' }]);
  msg(false, hora('09:50', '06'), 'Quanto custa?', B); msg(false, hora('09:50', '06'), 'SAIR', C);
  status = 402; const antes = pedidos.length, env = enviadas.length;
  await caixa.minuto(1); await caixa.minuto(1);
  assert.equal(pedidos.length, antes + 1);
  status = 200; t.mock.timers.setTime(hora('10:03', '06')); await caixa.minuto(1);
  assert.deepEqual(enviadas.slice(env).map((m) => m.phone), [B]);
});

test('mensagem do dono guardada para as 8h sai uma vez, e a IA não responde por cima', async (t) => {
  const D = '5511911110004', id = `wa~2~${D}@s.whatsapp.net`;
  t.mock.timers.enable({ apis: ['Date'], now: hora('01:29', '08') });
  msg(false, hora('14:00', '07'), 'Vamos fechar', D);
  assert.equal(caixa.guardarDepois(1, id, 'Bom dia! Vamos sim').quando * 1000, hora('08:00', '08'));
  assert.equal(caixa.amanhecer(hora('22:00', '08')) * 1000, hora('08:00', '09'));
  assert.equal((await caixa.abrir(1, id)).depois.length, 1);
  const env = enviadas.length;
  await caixa.minuto(1); assert.equal(enviadas.length, env);
  t.mock.timers.setTime(hora('08:00', '08')); await caixa.minuto(1); await caixa.minuto(1);
  assert.deepEqual(enviadas.slice(env).map((m) => m.template), ['Bom dia! Vamos sim']);
  caixa.guardarDepois(1, id, 'outra'); const [x] = (await caixa.abrir(1, id)).depois;
  assert.equal(caixa.cancelarDepois(1, x.id).ok, true);
  assert.throws(() => caixa.guardarDepois(1, 'wa~2~99@g.us', 'x'), /pessoa/);
});
