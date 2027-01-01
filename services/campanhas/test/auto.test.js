// Instagram e Messenger no automático: a IA responde dentro das 24 horas, "comentou, recebeu" e respostas prontas.
const { test, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.NODE_ENV = 'test';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'campanhas-auto-'));
const db = require('../src/db'), wa = require('../src/whatsapp');
wa.get = () => ({ state: 'stopped' });
require('../src/engine'); require('../src/studio');
const avisos = require('../src/avisos'), saiu = []; avisos._trocar(async (a) => { saiu.push(a); });
const caixa = require('../src/caixa'), auto = require('../src/auto'), atend = require('../src/atendimento'), social = require('../src/social'), outreach = require('../src/outreach');
const sql = db.raw, IG = '178001', PAG = '900', real = global.fetch;
sql.prepare("INSERT INTO users (id, email) VALUES (1, 'dono@teste')").run();
sql.prepare("INSERT INTO social_accounts (user_id, network, ext_id, page_id, name, username, token) VALUES (1, 'instagram', ?, ?, 'Loja', 'loja', 'tok')").run(IG, PAG);
atend.saveConfig(1, { key: 'fai' });
after(() => { global.fetch = real; sql.close(); });

// Meta de mentira: conversas, comentários e envios.
let conversas = {}, comentarios = [], envios = [], publicas = [], resposta = {}, pedidos = [], falhar = null, aoPensar = null, seq = 0;
global.fetch = async (url, o) => {
  assert.match(String(url), /fusai/); pedidos.push(JSON.parse(o.body)); aoPensar?.();
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(resposta) } }] }), { status: 200 });
};
const iso = (ms) => new Date(ms).toISOString();
social.graph = async (caminho, { method = 'GET', params = {} } = {}) => {
  if (method === 'POST' && caminho === `/${PAG}/messages`) {
    if (falhar) throw falhar;
    const r = JSON.parse(params.recipient), text = JSON.parse(params.message).text, mid = `n${++seq}`, pessoa = r.id || `p-${r.comment_id}`;
    envios.push({ ...r, text });
    (conversas[pessoa] ||= []).push({ id: mid, message: text, from: { id: IG }, created_time: iso(Date.now()) });
    return { recipient_id: pessoa, message_id: mid };
  }
  if (method === 'POST') { publicas.push({ caminho, ...params }); return { id: 'x' }; }
  if (caminho.endsWith('/conversations')) return { data: Object.entries(conversas).map(([p, l]) => ({ id: `t-${p}`, participants: { data: [{ id: IG, username: 'loja' }, { id: p, username: `user_${p}` }] }, messages: { data: [l.at(-1)] } })) };
  if (caminho.startsWith('/t-')) return { messages: { data: [...conversas[caminho.slice(3)]].reverse() } };
  if (caminho === `/${IG}/media`) return { data: [{ id: '555001', comments: { data: comentarios } }] };
  throw new Error(`pedido inesperado: ${caminho}`);
};
const fala = (p, texto, ms = Date.now(), extra = {}) => (conversas[p] ||= []).push({ id: `m${++seq}`, message: texto, from: { id: p }, created_time: iso(ms), ...extra });
const dono = (p, texto, ms) => fala(p, texto, ms, { from: { id: IG } });
const item = (p) => caixa.lista(1).conversas.find((c) => c.id === `ig~${IG}~t-${p}`);
const DIA13 = Date.parse('2027-01-13T14:00:00-03:00');
beforeEach((t) => { t.mock?.timers; conversas = {}; comentarios = []; envios = []; publicas = []; pedidos = []; saiu.length = 0; resposta = { resposta: 'Custa R$ 50.', humano: false }; falhar = null; aoPensar = null; });
const relogio = (t, now = DIA13) => t.mock.timers.enable({ apis: ['Date'], now });
const passa = (t, s) => t.mock.timers.setTime(Date.now() + s * 1000);

test('desligada não responde; ligada responde uma vez e não repete', async (t) => {
  relogio(t); fala('1', 'Quanto custa?'); passa(t, 20);
  await auto.rodada(); assert.equal(envios.length, 0);
  auto.escolherContas(1, [IG]);
  await auto.rodada(); await auto.rodada(); passa(t, 60); await auto.rodada();
  assert.deepEqual(envios, [{ id: '1', text: 'Custa R$ 50.' }]); assert.equal(pedidos.length, 1);
  assert.match(pedidos[0].messages[0].content, /no Instagram/);
  assert.equal(item('1').espera, false); assert.equal(item('1').ia, true);
});

test('fora das 24 horas, de madrugada com atraso ou logo depois de escrever, não manda', async (t) => {
  relogio(t, Date.parse('2027-01-13T23:30:00-03:00'));
  fala('2', 'Oi?', Date.now() - 25 * 3600_000); fala('3', 'Tem vaga?', Date.now() - 2 * 3600_000); fala('4', 'Quero');
  await auto.rodada(); assert.equal(envios.length, 0);
  passa(t, 10); await auto.rodada(); assert.deepEqual(envios.map((e) => e.id), ['4']);
  t.mock.timers.setTime(Date.parse('2027-01-14T08:05:00-03:00')); await auto.rodada();
  assert.deepEqual(envios.map((e) => e.id), ['4', '3']);
});

test('quando o dono responde a IA espera 1 hora; saudação automática do Instagram não conta', async (t) => {
  relogio(t);
  fala('5', 'Oi', Date.now() - 300_000); dono('5', 'Oi, aqui é o dono', Date.now() - 200_000); fala('5', 'Qual o preço?', Date.now() - 100_000);
  fala('6', 'Oi, qual o preço?', Date.now() - 100_000); dono('6', 'Olá! Já respondemos.', Date.now() - 98_000);
  await auto.rodada(); assert.deepEqual(envios.map((e) => e.id), ['6']);
  passa(t, 3600); await auto.rodada(); assert.deepEqual(envios.map((e) => e.id), ['6', '5']);
});

test('dono responde pelo painel enquanto a IA pensa: a dela não sai', async (t) => {
  relogio(t); fala('7', 'Preço?', Date.now() - 60_000);
  aoPensar = () => sql.prepare("UPDATE dm_threads SET last_me = 1, ts = ? WHERE thread = 't-7'").run(Date.now() / 1000 | 0);
  await auto.rodada(); assert.equal(envios.length, 0);
});

test('assunto que não é dela chama o dono; quem pede para sair não recebe mais nada', async (t) => {
  relogio(t); resposta = { resposta: '', humano: true, motivo: 'Proposta de parceria' };
  fala('8', 'Quero ser parceiro', Date.now() - 60_000); fala('9', 'sair', Date.now() - 60_000);
  await auto.rodada(); await new Promise((r) => setImmediate(r));
  assert.equal(envios.length, 0); assert.equal(pedidos.length, 1);
  assert.equal(item('8').chamou, true); assert.equal(item('8').espera, true); assert.equal(item('8').motivo, 'Proposta de parceria');
  assert.equal(sql.prepare("SELECT opted_out FROM outreach_people WHERE address = '9'").get().opted_out, 1);
  assert.ok(saiu.some((a) => /precisa de você/i.test(a.titulo)));
});

test('falha ao enviar avisa uma vez e espera antes de tentar de novo', async (t) => {
  relogio(t); falhar = Object.assign(new Error('sem permissão na Meta'), { code: 10, final: true });
  fala('10', 'Preço?', Date.now() - 60_000);
  await auto.rodada(); await auto.rodada(); assert.equal(pedidos.length, 1);
  falhar = null; passa(t, 130); await auto.rodada(); assert.equal(envios.length, 1);
});

test('comentou, recebeu: só comentários novos com a palavra, uma vez por pessoa, de pouco em pouco', async (t) => {
  relogio(t);
  const com = (id, quem, text, ms = Date.now()) => comentarios.push({ id, text, username: quem, from: { id: `u-${quem}` }, timestamp: iso(ms) });
  com('c0', 'antiga', 'EU QUERO', Date.now() - 3600_000);
  assert.throws(() => auto.salvarRegra(1, { conta: IG, tipo: 'comentario' }), /mensagem/);
  let r = auto.salvarRegra(1, { conta: IG, tipo: 'comentario', palavras: 'eu quero, link', texto: 'Aqui está: https://x.com', publica: 'Te mandei no Direct!' }).regras[0];
  assert.equal(r.ativa, false);
  passa(t, 5); com('c1', 'ana', 'Eu quero!!'); await auto.rodada(); assert.equal(envios.length, 0);
  auto.salvarRegra(1, { id: r.id, ativa: true }); passa(t, 5);
  com('c2', 'bia', 'eu QUERO 😍'); com('c3', 'caio', 'que lindo'); com('c4', 'loja', 'eu quero'); com('c5', 'bia', 'link'); for (let i = 0; i < 5; i++) com(`d${i}`, `p${i}`, 'link');
  await auto.rodada();
  assert.deepEqual(envios.map((e) => e.comment_id), ['c2', 'd0', 'd1', 'd2']);
  await auto.rodada(); await auto.rodada();
  assert.deepEqual(envios.map((e) => e.comment_id), ['c2', 'd0', 'd1', 'd2', 'd3', 'd4']);
  assert.equal(publicas.length, 6); assert.equal(publicas[0].caminho, '/c2/replies');
  r = auto.ver(1).regras[0]; assert.equal(r.enviadas, 6);
  // Quem recebeu e responde cai na IA.
  passa(t, 30); fala('p-c2', 'E parcela?', Date.now() - 10_000); await auto.rodada();
  assert.equal(envios.at(-1).id, 'p-c2'); assert.equal(pedidos.length, 1);
  auto.salvarRegra(1, { id: r.id, apagar: true });
});

test('sem permissão, a resposta a comentários se desliga e avisa', async (t) => {
  relogio(t); const r = auto.salvarRegra(1, { conta: IG, tipo: 'comentario', texto: 'Oi', ativa: true }).regras[0]; passa(t, 2);
  falhar = Object.assign(new Error('sem permissão'), { code: 200, final: true });
  for (let i = 0; i < 3; i++) comentarios.push({ id: `e${i}`, text: 'oi', username: `q${i}`, timestamp: iso(Date.now()) });
  await auto.rodada();
  assert.equal(auto.ver(1).regras[0].ativa, false); assert.equal(auto.ver(1).regras[0].falhas, 1);
  auto.salvarRegra(1, { id: r.id, apagar: true });
});

test('palavra no Direct e resposta de story recebem a mensagem pronta uma vez, mesmo sem IA', async (t) => {
  relogio(t); auto.escolherContas(1, []);
  auto.salvarRegra(1, { conta: IG, tipo: 'palavra', palavras: 'cupom', texto: 'Oi {nome}! Cupom: DEZ', ativa: true });
  auto.salvarRegra(1, { conta: IG, tipo: 'story', texto: 'Que bom que gostou!', ativa: true });
  passa(t, 2); fala('20', 'Quero o cupom'); fala('21', '😍', Date.now(), { story: { reply_to: { link: 'https://x' } } }); fala('22', 'bom dia');
  passa(t, 10); await auto.rodada(); await auto.rodada();
  assert.equal(envios.length, 2); assert.match(envios.find((e) => e.id === '20').text, /Cupom: DEZ/); assert.match(envios.find((e) => e.id === '21').text, /gostou/);
  assert.equal(pedidos.length, 0);
});

test('mensagem longa vai em partes de até 1.000 letras e quem escreve entra no público das campanhas', async (t) => {
  relogio(t); auto.escolherContas(1, [IG]); resposta = { resposta: 'Frase de teste. '.repeat(100), humano: false };
  fala('30', 'Me explica tudo', Date.now() - 60_000); await auto.rodada();
  assert.equal(envios.length, 2); assert.ok(envios.every((e) => e.text.length <= 1000));
  const p = outreach.people(1, { channel: 'ig' }).pessoas.find((x) => x.nome === 'user_30'); assert.equal(p.pode_receber, true);
});
