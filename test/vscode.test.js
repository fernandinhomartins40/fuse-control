const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const Database = require('better-sqlite3');
const views = require('../src/views');

test('VS Code no celular: só o dono logado manda, só método da lista chega ao PC, e desligar corta na hora', async (t) => {
  process.env.REMOTE_TOKEN = 'r'.repeat(48);
  const app = express();
  let logado = true;
  const registros = [];
  const db = new Database(':memory:');
  db.exec("CREATE TABLE sessions (token_hash TEXT, expires_at INTEGER); INSERT INTO sessions VALUES ('a', 1)");
  const rota = require('../src/routes/vscode');
  rota(app, { views, db, requireLogin: (q, s, n) => (logado ? n() : s.redirect('/login')), audit: (a) => registros.push(a) });
  const server = app.listen(0);
  t.after(() => { server.close(); server.closeAllConnections(); delete process.env.REMOTE_TOKEN; });
  const base = `http://127.0.0.1:${server.address().port}`;
  const chave = { Authorization: `Bearer ${'r'.repeat(48)}` };
  const json = (url, corpo, h = {}) => fetch(base + url, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify(corpo) });

  assert.strictEqual((await fetch(`${base}/api/pc/pedidos`)).status, 401);
  assert.strictEqual((await json('/api/pc/resposta', { id: 'x', ok: true })).status, 401);
  assert.match(await (await fetch(`${base}/vscode`)).text(), /vscode\.js/);
  assert.strictEqual((await json('/vscode/api', { metodo: 'projetos' }).then((r) => r.json())).desligado, true);
  for (const metodo of ['formatar', 'constructor', '__proto__', null]) assert.strictEqual((await json('/vscode/api', { metodo })).status, 400);

  const buscar = () => fetch(`${base}/api/pc/pedidos`, { headers: chave }).then((r) => r.json());
  let espera = buscar();
  await new Promise((r) => setTimeout(r, 50));
  const pedido = json('/vscode/api', { metodo: 'terminal', args: { projeto: 'C:\\x', comando: 'segredo' } }).then((r) => r.json());
  const [p] = (await espera).pedidos;
  assert.deepStrictEqual([p.metodo, p.args.comando], ['terminal', 'segredo']);
  await json('/api/pc/resposta', { id: p.id, ok: true, dados: { tarefa: 'a' } }, chave);
  assert.deepStrictEqual(await pedido, { ok: true, dados: { tarefa: 'a' } });
  assert.ok(registros.some((r) => r.action === 'vscode.terminal' && r.target === 'C:\\x'));
  assert.ok(!JSON.stringify(registros).includes('segredo'), 'o texto do comando não vai para a auditoria');

  espera = buscar();
  await new Promise((r) => setTimeout(r, 50));
  const desligar = json('/vscode/desligar', {}).then((r) => r.json());
  const [parar] = (await espera).pedidos;
  assert.strictEqual(parar.metodo, 'pararTudo');
  await json('/api/pc/resposta', { id: parar.id, ok: true, dados: {} }, chave);
  assert.deepStrictEqual(await desligar, { ok: true, parou: true });
  assert.strictEqual(db.prepare('SELECT COUNT(*) n FROM sessions').get().n, 0, 'sai do painel em todos os aparelhos');
  logado = false;
  assert.strictEqual((await fetch(`${base}/vscode`, { redirect: 'manual' })).status, 302);
  assert.strictEqual((await json('/vscode/api', { metodo: 'projetos' })).status, 302, 'sem login nada chega ao PC');
});

test('a lista de métodos do painel é a mesma do programa do PC, e ele não sai da pasta do projeto', async () => {
  const { METODOS, atender } = require('../desktop/pc/agente');
  const doPainel = [...require('fs').readFileSync(require.resolve('../src/routes/vscode'), 'utf8').match(/const METODOS = \{(.*?)\};/s)[1].matchAll(/(\w+): \d+e3/g)].map((m) => m[1]);
  assert.deepStrictEqual(doPainel.sort(), Object.keys(METODOS).sort());
  const r = await atender({ id: 1, metodo: 'lerArquivo', args: { projeto: __dirname, rel: '../package.json' } });
  assert.match(r.erro, /Fora da pasta/);
  assert.strictEqual((await atender({ id: 1, metodo: 'constructor' })).ok, false);
  assert.match((await atender({ id: 1, metodo: 'clonar', args: { repo: '--upload-pack=x/y', caminho: __dirname } })).erro, /Escolha um repositório/);
});

test('histórico do Claude vira mensagens limpas, sem avisos internos', () => {
  const { mensagens } = require('../desktop/pc/claude');
  const m = mensagens([
    { type: 'user', uuid: '1', message: { content: '<system-reminder>interno</system-reminder>oi' } },
    { type: 'user', uuid: '2', isMeta: true, message: { content: 'interno' } },
    { type: 'assistant', uuid: '3', message: { content: [{ type: 'thinking', thinking: 'x' }, { type: 'text', text: 'olá' }, { type: 'tool_use', id: 't', name: 'Bash', input: { command: 'ls' } }] } },
    { type: 'user', uuid: '4', message: { content: [{ type: 'tool_result', tool_use_id: 't', content: 'a.txt', is_error: false }] } },
    { type: 'assistant', uuid: '5', isSidechain: true, message: { content: [{ type: 'text', text: 'ajudante' }] } },
    { type: 'system', subtype: 'local_command', uuid: '6', content: '<local-command-stdout>\u001b[1mUso\u001b[0m 3%</local-command-stdout>' },
  ]);
  assert.deepStrictEqual(m.map((x) => [x.de, x.texto]), [['voce', 'oi'], ['ia', 'olá'], ['acao', 'ls'], ['ia', 'Uso 3%']]);
  assert.strictEqual(m[2].saida, 'a.txt');
  assert.strictEqual(m[2].fazendo, 'Rodando comando: ls');
});
