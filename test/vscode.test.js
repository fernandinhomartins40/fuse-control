const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const Database = require('better-sqlite3');
const views = require('../src/views');
const auth = require('../src/auth');

test('VS Code no celular: só aparelho liberado manda, só método da lista chega ao PC, e desligar corta na hora', async (t) => {
  process.env.REMOTE_TOKEN = 'r'.repeat(48);
  const app = express();
  let logado = true;
  const registros = [];
  const rota = require('../src/routes/vscode');
  rota(app, { views, auth, db: new Database(':memory:'), form: express.urlencoded({ extended: false }), confirmCode: (q, c) => c === '123456', requireLogin: (q, s, n) => (logado ? n() : s.redirect('/login')), audit: (a) => registros.push(a) });
  const server = app.listen(0);
  t.after(() => { server.close(); server.closeAllConnections(); delete process.env.REMOTE_TOKEN; });
  const base = `http://127.0.0.1:${server.address().port}`;
  const chave = { Authorization: `Bearer ${'r'.repeat(48)}` };
  const json = (url, corpo, h = {}) => fetch(base + url, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify(corpo) });
  const liberar = (codigo) => fetch(`${base}/vscode/liberar`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ codigo }) });

  assert.strictEqual((await fetch(`${base}/api/pc/pedidos`)).status, 401);
  assert.strictEqual((await json('/api/pc/resposta', { id: 'x', ok: true })).status, 401);
  assert.match(await (await fetch(`${base}/vscode`)).text(), /Liberar este aparelho/);
  assert.strictEqual((await json('/vscode/api', { metodo: 'projetos' })).status, 403, 'login sem liberar o aparelho não basta');
  const errado = await liberar('000000');
  assert.strictEqual(errado.status, 400); assert.strictEqual(errado.headers.get('set-cookie'), null);
  const cookie = (await liberar('123456')).headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/);
  const eu = { Cookie: cookie.split(';')[0] };
  assert.match(await (await fetch(`${base}/vscode`, { headers: eu })).text(), /vscode\.js/);
  assert.strictEqual((await json('/vscode/api', { metodo: 'projetos' }, eu).then((r) => r.json())).desligado, true);
  for (const metodo of ['formatar', 'constructor', '__proto__', null]) assert.strictEqual((await json('/vscode/api', { metodo }, eu)).status, 400);

  const buscar = () => fetch(`${base}/api/pc/pedidos`, { headers: chave }).then((r) => r.json());
  let espera = buscar();
  await new Promise((r) => setTimeout(r, 50));
  const pedido = json('/vscode/api', { metodo: 'terminal', args: { projeto: 'C:\\x', comando: 'segredo' } }, eu).then((r) => r.json());
  const [p] = (await espera).pedidos;
  assert.deepStrictEqual([p.metodo, p.args.comando], ['terminal', 'segredo']);
  await json('/api/pc/resposta', { id: p.id, ok: true, dados: { tarefa: 'a' } }, chave);
  assert.deepStrictEqual(await pedido, { ok: true, dados: { tarefa: 'a' } });
  assert.ok(registros.some((r) => r.action === 'vscode.terminal' && r.target === 'C:\\x'));
  assert.ok(!JSON.stringify(registros).includes('segredo'), 'o texto do comando não vai para a auditoria');

  espera = buscar();
  await new Promise((r) => setTimeout(r, 50));
  const desligar = json('/vscode/desligar', {}, eu).then((r) => r.json());
  const [parar] = (await espera).pedidos;
  assert.strictEqual(parar.metodo, 'pararTudo');
  await json('/api/pc/resposta', { id: parar.id, ok: true, dados: {} }, chave);
  assert.deepStrictEqual(await desligar, { ok: true, parou: true });
  assert.strictEqual((await json('/vscode/api', { metodo: 'projetos' }, eu)).status, 403);
  logado = false;
  assert.strictEqual((await fetch(`${base}/vscode`, { redirect: 'manual', headers: eu })).status, 302);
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
  ]);
  assert.deepStrictEqual(m.map((x) => [x.de, x.texto]), [['voce', 'oi'], ['ia', 'olá'], ['acao', 'ls']]);
  assert.strictEqual(m[2].saida, 'a.txt');
});
