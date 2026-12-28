// Campanha para parceiros: a IA responde no número que mandou, só com o produto da campanha; e-mail com horário e variáveis; comissão.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'zapfuse-parc-'));
process.env.DATA_DIR = DATA_DIR;
process.env.PUBLIC_URL = 'https://painel.exemplo.test';
const wa = require('../src/whatsapp');
const enviadas = [];
const clientes = new Map();
wa.get = (key) => {
  const k = String(key);
  if (!clientes.has(k)) clientes.set(k, { key: k, state: 'ready', me: `5542${k.replace('-', '').padStart(9, '9')}`, async sendMessage(m) { enviadas.push({ key: k, ...m }); return { ids: [{ id: `x${enviadas.length}` }], text: m.template }; }, async chatsWith() { return []; } });
  return clientes.get(k);
};
let iaResponde = { resposta: 'Oi! Explico sim.', humano: false };
let iaStatus = 200;
const pedidosIa = [], emails = [];
global.fetch = async (url, o) => {
  const body = JSON.parse(o.body);
  if (String(url).includes('fusai')) { pedidosIa.push(body); return { ok: iaStatus === 200, status: iaStatus, json: async () => ({ choices: [{ message: { content: JSON.stringify(iaResponde) } }] }) }; }
  emails.push(body);
  return { ok: true, status: 200, json: async () => ({ message_id: `m${emails.length}` }) };
};
const db = require('../src/db');
const store = require('../src/store');
const mcp = require('../src/mcp');
const atend = require('../src/atendimento');
const outreach = require('../src/outreach');
const trafego = require('../src/trafego');
require('../src/engine');
after(() => { try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch { /* Windows segura o SQLite aberto */ } });

const { user } = require('../src/auth').register({ name: 'Dona', email: 'parc@exemplo.test', password: 'senha-de-teste-123' });
const uid = user.id;
db.setSetting(uid, 'wa2_on', '1');
db.setSetting(uid, 'wa_protegido', wa.get(uid).me);
const espera = async (fn) => { for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 10)); } assert.fail('não aconteceu'); };

test('a resposta à campanha é atendida pela IA no número que mandou, mesmo com o atendimento geral desligado', async (t) => {
  atend.saveConfig(uid, { key: 'fai_teste' });
  const p = await mcp.callTool(user, 'salvar_produto', { nome: 'Parceria', resumo: 'Comissão de 35%', ativo: false });
  await mcp.callTool(user, 'salvar_produto', { nome: 'Outro produto', resumo: 'SEGREDO' });
  await assert.rejects(mcp.callTool(user, 'criar_campanha', { nome: 'X', texto: 'oi', pelo_whatsapp: '1' }), /não protegido/);
  await assert.rejects(mcp.callTool(user, 'criar_campanha', { nome: 'X', texto: 'oi', ia_responde: 999 }), /não encontrado/);
  const c = await mcp.callTool(user, 'criar_campanha', { nome: 'Portais', texto: 'Olá, {portal}! {link}', ia_responde: p.id, pelo_whatsapp: '2', comecar_em: '2099-01-01 15:00', ativar: true,
    pessoas: [{ telefone: '42999991111', nome: 'Portal A', variaveis: { portal: 'Portal A', link: 'https://f.test/?utm_campaign=p-a' } }] });
  assert.equal(store.candidates(uid, 7, 9, c.id).length, 0, 'antes da hora marcada não sai');
  await mcp.callTool(user, 'editar_campanha', { id: c.id, comecar_em: '2020-01-01 15:00' });
  const [item] = store.candidates(uid, 7, 9, c.id);
  store.markItemSent(uid, item, 'Olá, Portal A! link', wa.get(`${uid}-2`).me);

  t.mock.timers.enable({ apis: ['setTimeout'] });
  wa.onIncoming(`${uid}-2`, { type: 'chat', body: 'Como funciona?', phone: item.phone, name: 'Ana', id: 'a1' });
  t.mock.timers.tick(26000);
  t.mock.timers.reset();
  await espera(() => enviadas.length === 1);
  assert.equal(enviadas[0].key, `${uid}-2`);
  const sistema = pedidosIa.at(-1).messages[0].content;
  assert.match(sistema, /35%/);
  assert.match(sistema, /utm_campaign=p-a/);
  assert.doesNotMatch(sistema, /SEGREDO/);
  assert.equal(pedidosIa.at(-1).messages[1].content, 'Olá, Portal A! link');

  // O eco da própria IA não conta como o dono respondendo; uma resposta dele no celular, sim.
  const [cv] = atend.listConvs(uid);
  wa.onOutgoing(`${uid}-2`, { id: 'x1', phone: item.phone, body: 'Oi! Explico sim.' });
  assert.equal(atend.convById(uid, cv.id).status, 'ia');
  await new Promise((r) => setTimeout(r, 5100));
  wa.onOutgoing(`${uid}-2`, { id: 'dono', phone: item.phone, body: 'Oi, sou eu' });
  assert.equal(atend.convById(uid, cv.id).status, 'humano');
});

test('quem pede para sair não recebe resposta da IA; campanha sem IA não é atendida', async () => {
  const n = enviadas.length;
  const c = await mcp.callTool(user, 'criar_campanha', { nome: 'Comum', texto: 'oi', ativar: true, pessoas: [{ telefone: '42999992222' }] });
  const [item] = store.candidates(uid, 7, 9, c.id);
  store.markItemSent(uid, item, 'oi', 'x');
  assert.equal(atend.onCampaignReply(uid, `${uid}-2`, { type: 'chat', body: 'quero', phone: item.phone }, store.contactByPhone(uid, item.phone)), false);
  wa.onIncoming(`${uid}-2`, { type: 'chat', body: 'sair', phone: item.phone });
  assert.equal(store.contactByPhone(uid, item.phone).opted_out, 1);
  assert.equal(enviadas.length, n);
});

test('sem a IA funcionando, a campanha não sai', async () => {
  assert.equal(await atend.pronta(uid), true);
  iaStatus = 402;
  atend.saveConfig(uid, { key: 'fai_sem_credito' });
  assert.equal(await atend.pronta(uid), false);
  iaStatus = 200;
});

test('e-mail: espera a hora marcada, usa as variáveis e manda o nome do remetente separado', async () => {
  outreach.saveEmailSettings(uid, { apiKey: 're_0123456789abcdef01', fromEmail: 'contato@exemplo.test', fromName: 'Fuse Agência', replyTo: 'contato@exemplo.test' }, 'https://painel.exemplo.test');
  const c = await mcp.callTool(user, 'criar_campanha_canal', { canal: 'email', nome: 'Portais', assunto: 'Parceria com {portal}', texto: 'Link: {link}', comecar_em: '2099-01-01 15:00', ativar: true,
    pessoas: [{ email: 'a@portal.test', variaveis: { portal: 'Portal A', link: 'https://f.test/a' } }, { email: 'b@portal.test', variaveis: { portal: 'Portal B' } }] });
  await outreach.tick();
  assert.equal(emails.length, 0);
  await mcp.callTool(user, 'editar_campanha_canal', { id: c.id, comecar_em: null });
  await outreach.tick();
  assert.equal(emails.length, 1, 'quem está sem o link não recebe texto quebrado');
  assert.equal(emails[0].from, 'contato@exemplo.test');
  assert.equal(emails[0].from_name, 'Fuse Agência');
  assert.equal(emails[0].subject, 'Parceria com Portal A');
  assert.match(emails[0].text, /https:\/\/f\.test\/a/);
  assert.match(emails[0].html, /Descadastre-se/);
});

test('comissão de 35% sobre a venda de quem se cadastrou pelo link', async () => {
  assert.throws(() => trafego.parceiros(uid, { salvar: [{ codigo: 'p-aa', nome: 'A', link: 'https://f.test/?utm_campaign=p-bb' }] }), /utm_campaign=p-aa/);
  trafego.parceiros(uid, { salvar: [{ codigo: 'p-aa', nome: 'Portal A', link: 'https://f.test/?utm_campaign=p-aa' }] });
  await trafego.registrarEvento(uid, { evento: 'cadastro', event_id: 'c1', origem: 'fuseaprova', cliente_id: '1', campanha: 'p-aa' });
  await trafego.registrarEvento(uid, { evento: 'compra', event_id: 'v1', origem: 'fuseaprova', cliente_id: '1', valor: 197 });
  let r = trafego.parceiros(uid);
  assert.deepEqual([r.parceiros[0].cadastros, r.parceiros[0].vendas, r.parceiros[0].comissao, r.parceiros[0].comissao_liberada], [1, 1, 68.95, 0]);
  db.raw.exec("UPDATE vendas_eventos SET criado_em = datetime(criado_em, '-8 days')");
  r = trafego.parceiros(uid);
  assert.equal(r.comissao_liberada, 68.95);
});

test('perfil_instagram chega na função certa', async () => {
  await assert.rejects(mcp.callTool(user, 'perfil_instagram', { perfil: 'folhadirigida' }), /conta|Instagram/i);
});
