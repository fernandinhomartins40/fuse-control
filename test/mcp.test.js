const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fs = require('fs');

test('MCP: initialize, tools/list, esteira e mover_esteira auditado', async () => {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-mcp-'));
  delete require.cache[require.resolve('../src/db')];
  const db = require('../src/db');
  const { handle, buildTools } = require('../src/routes/mcp');
  db.prepare("INSERT INTO pipeline (repo, nome, etapa, atualizado_em) VALUES ('garfeed', 'Garfeed', 'beta', 1)").run();
  const apps = [{ id: 'garfeed', name: 'Garfeed', vps: 'B', domains: [], containers: ['garfeed-'], tipo: 'startup' }];
  const ctx = {
    db, apps, audit: require('../src/audit')(db),
    loadState: () => ({ openAlerts: [{ level: 'critical', msg: 'Garfeed: x', opened_at: 1 }], reports: {}, vpsList: ['B'], vpsInfo: { B: 'ip' }, now: 2 }),
  };
  const tools = buildTools(ctx);
  const init = await handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }, tools);
  assert.strictEqual(init.result.protocolVersion, '2025-03-26');
  assert.strictEqual(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, tools), null);
  const list = await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, tools);
  assert.ok(list.result.tools.some((t) => t.name === 'acao_usuario'));
  const apps1 = await handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'listar_apps', arguments: {} } }, tools);
  assert.deepStrictEqual(JSON.parse(apps1.result.content[0].text)[0].alertas, ['Garfeed: x']);
  const mv = await handle({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'mover_esteira', arguments: { repo: 'garfeed', etapa: 'produção' } } }, tools);
  assert.ok(!mv.result.isError);
  assert.strictEqual(db.prepare("SELECT etapa FROM pipeline WHERE repo='garfeed'").get().etapa, 'produção');
  assert.strictEqual(db.prepare('SELECT actor FROM audit').get().actor, 'claude (MCP)');
  const bad = await handle({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'mover_esteira', arguments: { repo: 'nao-existe', etapa: 'beta' } } }, tools);
  assert.ok(bad.result.isError);
  const sem = await handle({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'buscar_usuarios', arguments: { q: 'a' } } }, tools);
  assert.match(sem.result.content[0].text, /nenhum app com conector/);
  db.close();
});
