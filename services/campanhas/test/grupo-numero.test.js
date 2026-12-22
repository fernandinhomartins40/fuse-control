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
  await assert.rejects(mcp.callTool(user, 'criar_grupo', { nome: 'C', whatsapp: '9' }), /inválido/);
  assert.equal(chamadas.length, antes);
});
