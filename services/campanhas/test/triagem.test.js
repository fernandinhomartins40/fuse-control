// A IA separa quem o dono atende primeiro, em vários WhatsApps, e responde só nos números ligados.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'campanhas-triagem-'));
const db = require('../src/db');
const wa = require('../src/whatsapp');
const enviadas = [], clientes = new Map();
wa.get = (key) => { const k = String(key); if (!clientes.has(k)) clientes.set(k, { key: k, state: 'ready', me: `5511900000${k.replace('-', '').padStart(3, '0')}`, async sendMessage(m) { enviadas.push({ key: k, ...m }); return { ids: [{ id: `x${enviadas.length}` }] }; } }); return clientes.get(k); };
require('../src/engine');
require('../src/studio');
const avisos = require('../src/avisos'), saiu = [];
avisos._trocar(async (a) => { saiu.push(a); });
const caixa = require('../src/caixa'), conversas = require('../src/conversas'), atend = require('../src/atendimento'), triagem = require('../src/triagem'), chave = require('../src/chave');
const real = global.fetch;
after(() => { global.fetch = real; db.raw.close(); });

const agora = Math.floor(Date.now() / 1000);
db.raw.prepare("INSERT INTO users (id, email) VALUES (1, 'dono@teste')").run();
for (const s of ['2', '3', '4']) db.setSetting(1, `wa${s}_on`, '1');
let n = 0;
const msg = (slot, tel, from_me, ts, body, type = 'chat') => conversas.onMessage(slot === '1' ? '1' : `1-${slot}`, { chat: `${tel}@s.whatsapp.net`, id: `m${++n}`, from_me, name: from_me ? null : `P${tel.slice(-1)}`, body, ts, type });
const id = (slot, tel) => `wa~${slot}~${tel}@s.whatsapp.net`;
const PAR = '5511911110001', PROP = '5511911110002', AUD = '5511911110003', PESSOAL = '5511911110004';
let pedidos = [], responde = () => ({}), status = 200;
global.fetch = async (url, o = {}) => {
  if (String(url).includes('/internal/ia')) { assert.ok(o.headers['X-Fuse-Auth']); return new Response(JSON.stringify({ chave: 'fai_painel' })); }
  assert.match(String(url), /fusai/);
  const corpo = JSON.parse(o.body); pedidos.push({ corpo, auth: o.headers.Authorization });
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(responde(corpo)) } }] }), { status });
};
const espera = async (fn) => { for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 10)); } assert.fail('não aconteceu'); };

test('a chave vem do painel', async () => {
  assert.equal(atend.config(1).hasKey, false);
  process.env.PANEL_URL = 'http://painel'; process.env.CAMPANHAS_SSO_SECRET = 's'.repeat(40);
  await chave.buscar();
  assert.deepEqual([atend.config(1).hasKey, atend.config(1).chavePropria], [true, false]);
});

test('lê todos os WhatsApps menos o protegido, grava a prioridade e só relê quando chega mensagem', async () => {
  db.setSetting(1, 'wa_protegido', wa.get('1-4').me);
  msg('1', PAR, false, agora - 300, 'Quero propor uma parceria');
  msg('2', PROP, false, agora - 200, 'Promoção de toner!');
  msg('3', AUD, false, agora - 100, '', 'ptt');
  msg('4', PESSOAL, false, agora - 100, 'segredo da família');
  responde = (c) => ({ itens: c.messages[1].content.split('### ').slice(1).map((t, i) => (/parceria/.test(t) ? { n: i + 1, nivel: 'alta', tipo: 'parceria', resumo: 'Quer parceria', fazer: 'Marcar conversa' } : /toner/.test(t) ? { n: i + 1, nivel: 'baixa', tipo: 'propaganda', resumo: 'Vende toner' } : null)).filter(Boolean) });
  assert.equal(await triagem.rodar(1), 3);
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].auth, 'Bearer fai_painel');
  assert.doesNotMatch(JSON.stringify(pedidos[0].corpo), /segredo/);
  assert.match(pedidos[0].corpo.messages[1].content, /\[áudio\]/);
  const t = (i) => caixa.lista(1).conversas.find((c) => c.id === i).triagem;
  assert.deepEqual(t(id('1', PAR)), { nivel: 'alta', tipo: 'parceria', resumo: 'Quer parceria', fazer: 'Marcar conversa', antiga: false });
  assert.equal(t(id('2', PROP)).nivel, 'baixa');
  assert.deepEqual([t(id('3', AUD)).nivel, t(id('3', AUD)).tipo], ['media', 'outro'], 'a que a IA pulou fica no meio');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(saiu.filter((a) => /^Prioridade/.test(a.titulo)).length, 1);
  assert.equal(await triagem.rodar(1), 0);
  msg('1', PAR, false, agora - 50, 'Ainda sobre a parceria');
  assert.equal(t(id('1', PAR)).antiga, true);
  assert.equal(await triagem.rodar(1), 1);
  assert.equal(enviadas.length, 0, 'a triagem nunca envia');
});

test('sem crédito: mostra o motivo, espera e volta; critério novo lê tudo de novo; desligada não lê', async () => {
  msg('2', PROP, false, agora - 40, 'Toner barato');
  status = 402;
  await triagem.rodar(1);
  assert.match(triagem.resumo(1).erro, /crédito/);
  status = 200;
  assert.equal(await triagem.rodar(1), 0, 'espera antes de tentar de novo');
  triagem.salvar(1, { regras: 'Só parcerias' });
  assert.equal(await triagem.rodar(1), 3);
  assert.match(pedidos.at(-1).corpo.messages[0].content, /Só parcerias/);
  assert.equal(triagem.resumo(1).erro, null);
  triagem.salvar(1, { ligada: false, regras: 'x' });
  assert.equal(await triagem.rodar(1), 0);
  triagem.salvar(1, { ligada: true });
});

test('responde nos números escolhidos, pelo mesmo número; parceria passa para o dono; não entra em conversa dele', async (t) => {
  assert.throws(() => atend.saveConfig(1, { slots: ['4'] }), /protegido/);
  assert.throws(() => atend.saveConfig(1, { slots: [] }), /pelo menos um/);
  atend.saveConfig(1, { on: true, slots: ['1', '2'] });
  assert.ok(require('../src/numeros').active(1).some((n) => n.slot === '2'), 'quem atende continua nas campanhas');
  const chega = (slot, tel, body) => { msg(slot, tel, false, Math.floor(Date.now() / 1000), body); wa.onIncoming(slot === '1' ? '1' : `1-${slot}`, { type: 'chat', body, phone: tel, name: 'X', id: `i${++n}` }); };
  const NOVO = '5511922220001', MEU = '5511922220002', FORA = '5511922220003';
  responde = (c) => (/parceria/.test(c.messages.at(-1).content) ? { resposta: 'O responsável vai te responder.', humano: true, motivo: 'Parceria' } : { resposta: 'Custa R$ 59.', humano: false });
  msg('2', MEU, true, agora - 600, 'Oi, tudo certo para amanhã?');
  t.mock.timers.enable({ apis: ['setTimeout'] });
  chega('2', NOVO, 'Quanto custa?'); chega('2', MEU, 'Tudo certo'); chega('3', FORA, 'Oi');
  t.mock.timers.tick(8000); t.mock.timers.reset();
  await espera(() => enviadas.length === 1);
  assert.deepEqual([enviadas[0].key, enviadas[0].phone], ['1-2', NOVO]);
  const c = (tel) => caixa.lista(1).conversas.find((x) => x.telefone === tel);
  assert.equal(c(MEU).espera, true); assert.match(c(MEU).motivo, /já estava conversando/);
  assert.equal(c(FORA).espera, true);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  chega('1', '5511922220004', 'Tenho uma proposta de parceria');
  t.mock.timers.tick(8000); t.mock.timers.reset();
  await espera(() => c('5511922220004').motivo === 'Parceria');
  assert.equal(c('5511922220004').espera, true);
  atend.saveConfig(1, { on: false });
  assert.equal(c(NOVO).ia, false, 'desligou: ninguém fica preso com a IA');
});
