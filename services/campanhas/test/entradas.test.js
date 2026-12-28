// Fila para entrar em grupos por convite: devagar, sem o número protegido e parando em erro estranho.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'zapfuse-entradas-'));
process.env.DATA_DIR = DATA_DIR;
const wa = require('../src/whatsapp');
const pedidos = [];
let resposta = async () => ({ id: '1@g.us', pending: false });
wa.get = (key) => ({ state: 'ready', me: `55${String(key).replace('-', '')}`, async action(op, args) { pedidos.push([String(key), op, args.code]); return resposta(); } });
const db = require('../src/db');
const mcp = require('../src/mcp');
const entradas = require('../src/entradas');
after(() => { try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch { /* Windows segura o SQLite aberto */ } });

const { user } = require('../src/auth').register({ name: 'Dona', email: 'entradas@exemplo.test', password: 'senha-de-teste-123' });
const code = (n) => String(n).padStart(22, 'A');
const grupos = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => ({ link: `https://chat.whatsapp.com/${code(a + i)}`, nome: `G${a + i}`, cidade: 'X' }));
const DIA = 86_400_000;
const base = Date.parse('2027-01-04T00:00:00-03:00');
async function umDia(n) { const antes = pedidos.length; for (let m = 0; m < 1440; m += 5) await entradas.tick(user.id, base + n * DIA + m * 60_000); return pedidos.length - antes; }

test('número protegido e link inválido são recusados; link repetido não entra duas vezes', async () => {
  db.setSetting(user.id, 'wa2_on', '1');
  db.setSetting(user.id, 'wa_protegido', `55${user.id}`);
  await assert.rejects(mcp.callTool(user, 'entrar_grupos', { whatsapp: '1', grupos: grupos(1, 1) }), /protegido/);
  await assert.rejects(mcp.callTool(user, 'entrar_grupos', { whatsapp: '2', grupos: [{ link: 'https://exemplo.com/x' }] }), /inválido/);
  await mcp.callTool(user, 'entrar_grupos', { whatsapp: '2', grupos: grupos(1, 40) });
  const r = await mcp.callTool(user, 'entrar_grupos', { whatsapp: '2', grupos: grupos(1, 3) });
  assert.equal(r.novos, 0);
  assert.equal(r.conta.fila, 40);
});

test('3 no primeiro dia, sobe 1 por dia até 6, só de dia e com uma hora ou mais entre eles', async () => {
  assert.deepEqual([await umDia(0), await umDia(1), await umDia(2), await umDia(3), await umDia(4)], [3, 4, 5, 6, 6]);
  assert.ok(pedidos.every((p) => p[0] === `${user.id}-2` && p[1] === 'group_join'));
  assert.equal(new Set(pedidos.map((p) => p[2])).size, 24);
  const q = JSON.parse(db.getSetting(user.id, 'wa_entradas'));
  const horas = q.fila.filter((x) => x.quando).map((x) => x.quando);
  assert.ok(horas.every((h) => { const d = (h - base) % DIA / 3_600_000; return d >= 9 && d < 20; }));
  assert.ok(horas.slice(1).every((h, i) => h - horas[i] >= 3_600_000));
});

test('link morto segue adiante; erro desconhecido para a fila até alguém retomar', async () => {
  resposta = async () => { throw new Error('server error: code=410 text=gone'); };
  assert.equal(await umDia(5), 6);
  resposta = async () => { throw new Error('server error: code=429 text=rate-overlimit'); };
  assert.equal(await umDia(6), 1);
  assert.equal(await umDia(7), 0);
  const r = await mcp.callTool(user, 'entrar_grupos', {});
  assert.match(r.pausado, /segurança.*429/);
  assert.equal(r.conta.link_morto, 6);
  resposta = async () => ({ id: '2@g.us', pending: true });
  await mcp.callTool(user, 'entrar_grupos', { acao: 'retomar' });
  assert.equal(await umDia(8), 6);
  assert.equal(entradas.resumo(user.id).conta.esperando_aprovacao, 6);
});
