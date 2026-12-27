// Criar e administrar grupo pelo número escolhido (criar_grupo e membros_grupo com "whatsapp").
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'zapfuse-grupo-'));
process.env.DATA_DIR = DATA_DIR;
const wa = require('../src/whatsapp');
const chamadas = [];
wa.get = (key) => ({
  state: 'ready',
  async listGroups() { return [{ id: '1@g.us', name: 'Um' }]; },
  async action(nome, args) { chamadas.push({ key: String(key), nome, args }); return nome === 'group_create' ? { id: '9@g.us', name: args.name } : { result: [] }; },
});
const db = require('../src/db');
const mcp = require('../src/mcp');
after(() => { try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch { /* Windows segura o SQLite aberto */ } });

const { user } = require('../src/auth').register({ name: 'Dona', email: 'grupo@exemplo.test', password: 'senha-de-teste-123' });

test('criar_grupo e membros_grupo usam o número pedido; sem ele, o 1', async () => {
  db.setSetting(user.id, 'wa2_on', '1');
  await mcp.callTool(user, 'criar_grupo', { nome: 'A' });
  await mcp.callTool(user, 'criar_grupo', { nome: 'B', whatsapp: '2', telefones: ['42988887777'] });
  // o WhatsApp 1 ainda não enxerga o grupo novo: o id vale direto
  await mcp.callTool(user, 'membros_grupo', { whatsapp: '2', grupo: '9@g.us', acao: 'promover', telefones: ['42988887777'] });
  assert.deepEqual(chamadas.map((c) => [c.key, c.nome]), [
    [String(user.id), 'group_create'], [`${user.id}-2`, 'group_create'], [`${user.id}-2`, 'group_members'],
  ]);
  assert.equal(chamadas[2].args.chat, '9@g.us');
  assert.equal(chamadas[2].args.action, 'promote');
});

test('número desligado ou inexistente é recusado sem criar nada', async () => {
  const antes = chamadas.length;
  await assert.rejects(mcp.callTool(user, 'criar_grupo', { nome: 'C', whatsapp: '3' }), /não está conectado/);
  await assert.rejects(mcp.callTool(user, 'criar_grupo', { nome: 'C', whatsapp: '11' }), /inválido/);
  assert.equal(chamadas.length, antes);
});

test('número protegido não envia: o grupo sai por outro que participa, e pessoas ficam de fora', async () => {
  const engine = require('../src/engine');
  const antigo = wa.get;
  const usados = [];
  const v = `check-${user.id}`;
  const estado = { [v]: 'ready', [`${user.id}-4`]: 'ready' };
  const grupos = { [v]: ['1@g.us'], [`${user.id}-4`]: ['2@g.us'] };
  wa.get = (key) => ({
    ...antigo(key), key: String(key), me: `55${key}`, state: String(key) === String(user.id) ? 'ready' : estado[key] || 'stopped',
    getStatus() { return { state: this.state, me: this.me }; }, paired: true, async chatsWith() { return []; },
    async listGroups() { return (grupos[key] || ['1@g.us', '2@g.us', '3@g.us']).map((id) => ({ id, name: id })); },
    async sendMessage({ chatId }) { usados.push([String(key), chatId]); return { text: 'x', ids: [{ kind: 'texto', id: 'M' }] }; },
  });
  for (const k of ['checker_on', 'checker_send', 'wa4_on']) db.setSetting(user.id, k, '1');
  db.setSetting(user.id, 'wa2_on', '0');
  await mcp.callTool(user, 'gerenciar_whatsapps', { whatsapp: '1', acao: 'proteger' });
  await assert.rejects(mcp.callTool(user, 'gerenciar_whatsapps', { whatsapp: '1', acao: 'trocar' }), /protegido/);
  const envios = [1, 2, 3, 1].map((n, i) => ({ grupo: `${n}@g.us`, quando: `2099-01-0${i + 1} 08:00`, texto: 'a' }));
  await mcp.callTool(user, 'agendar_lote', { lote: 'L', envios });
  const ids = db.raw.prepare("SELECT id FROM posts WHERE batch = 'L' ORDER BY id").all().map((p) => p.id);
  await engine.runPostNow(user.id, ids[0]);
  await engine.runPostNow(user.id, ids[1]);
  assert.deepEqual(usados, [[v, '1@g.us'], [`${user.id}-4`, '2@g.us']]);
  // só o protegido está no grupo 3: não envia
  await assert.rejects(engine.runPostNow(user.id, ids[2]), /participa deste grupo/);
  estado[v] = 'stopped';
  await assert.rejects(engine.runPostNow(user.id, ids[3]), /participa deste grupo/);
  assert.equal(usados.length, 2);

  // ciclo automático: o que não tem número não prende os outros da fila
  estado[v] = 'ready';
  db.raw.prepare("UPDATE posts SET send_at = strftime('%Y-%m-%d %H:%M', 'now', 'localtime') WHERE batch = 'L' AND status = 'pending'").run();
  Object.assign(engine.state(user.id), { postNext: {}, postSame: {} });
  await engine.tick(user.id);
  assert.deepEqual(usados[2], [v, '1@g.us']);
  await engine.tick(user.id);
  assert.equal(usados.length, 3);

  // número fixo: o grupo sai só por ele e espera se ele cair; o protegido não pode ser fixado
  estado[`${user.id}-4`] = 'ready';
  grupos[v] = grupos[`${user.id}-4`] = ['5@g.us', '6@g.us'];
  const st = engine.state(user.id);
  st.memberOf.clear();
  await assert.rejects(mcp.callTool(user, 'gerenciar_whatsapps', { whatsapp: '1', acao: 'fixar_grupos', grupos: ['5@g.us'] }), /protegido/);
  for (const [w, k] of [['v', v], ['4', `${user.id}-4`]]) {
    await mcp.callTool(user, 'gerenciar_whatsapps', { whatsapp: w, acao: 'fixar_grupos', grupos: ['5@g.us', '6@g.us'] });
    assert.equal((await engine.pickSender(user.id, '5@g.us')).client.key, k);
  }
  estado[`${user.id}-4`] = 'stopped';
  assert.equal(await engine.pickSender(user.id, '5@g.us'), null);
  estado[`${user.id}-4`] = 'ready';

  // pausa: a enquete do mesmo grupo sai logo; o grupo seguinte espera de 5 a 10 minutos
  db.setSetting(user.id, 'wa_so_grupos', '1');
  db.raw.prepare("UPDATE posts SET status = 'canceled' WHERE status = 'pending'").run();
  await mcp.callTool(user, 'agendar_lote', { lote: 'P', envios: ['5', '6', '5'].map((n, i) => ({ grupo: `${n}@g.us`, quando: `2099-01-0${i + 1} 08:00`, texto: 'a' })) });
  db.raw.prepare("UPDATE posts SET send_at = strftime('%Y-%m-%d %H:%M', 'now', 'localtime') WHERE batch = 'P'").run();
  st.postNext = {}; st.postSame = {};
  usados.length = 0;
  await engine.tick(user.id);
  const falta = st.postNext['4'] - Date.now();
  assert.ok(falta > 290000 && falta <= 600000);
  st.postSame['4'].at = 0;
  await engine.tick(user.id);
  await engine.tick(user.id);
  assert.deepEqual(usados.map((u) => u[1]), ['5@g.us', '5@g.us']);
  db.setSetting(user.id, 'wa_so_grupos', '0');
  wa.get = antigo;
});

test('protegido que ajuda nas campanhas: manda para pessoas com teto por dia, nunca em grupo nem no status', async () => {
  const engine = require('../src/engine');
  const ritmo = require('../src/ritmo');
  const numeros = require('../src/numeros');
  const antigo = wa.get;
  const conversas = { [String(user.id)]: ['5542911111111'] };
  wa.get = (key) => ({
    key: String(key), me: `55${key}`, state: ['4', 'v'].some((x) => String(numeros.key(user.id, x)) === String(key)) || String(key) === String(user.id) ? 'ready' : 'stopped',
    async chatsWith(l) { return l.filter((p) => (conversas[key] || []).includes(p)); }, async listGroups() { return [{ id: '7@g.us', name: '7' }]; }, getStatus() { return { state: this.state, me: this.me }; },
  });
  const um = `55${user.id}`;
  const chaves = () => numeros.ready(user.id).map((n) => n.client.me);
  assert.ok(!chaves().includes(um));
  await mcp.callTool(user, 'gerenciar_whatsapps', { whatsapp: '1', acao: 'protegido_envia' });
  assert.ok(chaves().includes(um));
  engine.state(user.id).memberOf.clear();
  for (const g of ['7@g.us', '8@g.us']) assert.notEqual((await engine.pickSender(user.id, g))?.client.me, um);
  const c = Object.assign(new wa.WhatsAppClient(String(user.id)), { state: 'ready', me: um });
  assert.equal(numeros.blockedReason(c, { person: true }), null);
  assert.match(numeros.blockedReason(c, { person: false }), /protegido/);
  await assert.rejects(c.postStatus({ text: 'a' }), /protegido/);
  assert.equal(ritmo.numberLimit({ warmup: false, dailyLimit: 60 }, { level: 60, mature: true, max: ritmo.PROTECTED_MAX }), 15);
  // quem já fala com ele vai por ele; com ele cheio, vai por outro em vez de esperar
  const todos = numeros.ready(user.id).map((n) => ({ ...n, key: n.client.me }));
  const pessoa = { contact_id: 0, phone: '5542911111111' };
  assert.equal((await engine.numberFor(user.id, pessoa, todos)).key, um);
  assert.notEqual((await engine.numberFor(user.id, pessoa, todos.filter((n) => n.key !== um))).key, um);
  await mcp.callTool(user, 'gerenciar_whatsapps', { whatsapp: '1', acao: 'protegido_nao_envia' });
  assert.ok(!chaves().includes(um));
  wa.get = antigo;
});

test('a trava fica no próprio WhatsApp: nada sai do protegido nem para pessoas', async () => {
  const cliente = (key, me) => {
    const c = new wa.WhatsAppClient(key);
    const pedidos = [];
    Object.assign(c, { state: 'ready', me, request: async (op) => { pedidos.push(op); return { id: 'x' }; } });
    return { c, pedidos };
  };
  const um = cliente(String(user.id), `55${user.id}`);
  for (const fn of [
    () => um.c.sendMessage({ chatId: '1@g.us', template: 'a' }), () => um.c.postStatus({ text: 'a' }),
    () => um.c.action('group_create', {}), () => um.c.action('group_members', { action: 'add' }), () => um.c.action('react', {}),
  ]) await assert.rejects(fn(), /protegido/);
  assert.deepEqual(um.pedidos, []);
  await um.c.action('group_members', { action: 'promote' }); // administrar continua valendo
  assert.deepEqual(um.pedidos, ['group_members']);

  db.setSetting(user.id, 'wa_so_grupos', '1');
  const dois = cliente(`${user.id}-2`, '5599');
  await assert.rejects(dois.c.sendMessage({ phone: '5542988887777', template: 'a' }), /pessoas está desligado/);
  await assert.rejects(dois.c.sendMessage({ chatId: '5542988887777@s.whatsapp.net', template: 'a' }), /pessoas está desligado/);
  assert.deepEqual(dois.pedidos, []);
  await dois.c.sendMessage({ chatId: '1@g.us', template: 'a' });
  assert.deepEqual(dois.pedidos, ['send']);
});
