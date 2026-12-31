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

test('arquivo mandado pelo Claude passa do PC para o celular, inteiro ou por faixa, e página nunca abre no painel', async (t) => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { mensagens } = require('../desktop/pc/claude');
  const { atender } = require('../desktop/pc/agente');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-'));
  const bytes = require('crypto').randomBytes(2_500_000);
  fs.writeFileSync(path.join(d, 'vídeo.mp4'), bytes); fs.writeFileSync(path.join(d, 'x.html'), '<script>1</script>');
  const [m] = mensagens([{ type: 'assistant', uuid: '1', cwd: d, message: { content: [{ type: 'tool_use', id: 'envio1', name: 'SendUserFile', input: { files: [path.join(d, 'vídeo.mp4'), 'x.html', 'sumiu.txt'], caption: 'veja' } }] } }]);
  assert.deepStrictEqual([m.de, m.texto, m.arquivos.map((a) => a.tam)], ['arquivo', 'veja', [2_500_000, 18, null]]);

  process.env.REMOTE_TOKEN = 'r'.repeat(48);
  const app = express();
  let logado = true;
  require('../src/routes/vscode')(app, { views, db: null, requireLogin: (q, s, n) => (logado ? n() : s.redirect('/login')), audit() {} });
  const server = app.listen(0), base = `http://127.0.0.1:${server.address().port}`, chave = { Authorization: `Bearer ${'r'.repeat(48)}` };
  let vivo = true;
  t.after(() => { vivo = false; server.close(); server.closeAllConnections(); delete process.env.REMOTE_TOKEN; fs.rmSync(d, { recursive: true }); });
  (async () => { while (vivo) for (const p of (await (await fetch(`${base}/api/pc/pedidos`, { headers: chave })).json()).pedidos) atender(p).then((r) => fetch(`${base}/api/pc/resposta`, { method: 'POST', headers: { ...chave, 'Content-Type': 'application/json' }, body: JSON.stringify(r) })).catch(() => {}); })().catch(() => {});
  await new Promise((r) => setTimeout(r, 50));
  const pega = (n, headers = {}, mais = '') => fetch(`${base}/vscode/arquivo?id=x&ref=${m.arquivos[n].ref}${mais}`, { headers, redirect: 'manual' });
  const corpo = async (r) => Buffer.from(await r.arrayBuffer());
  let r = await pega(0);
  assert.deepStrictEqual([r.status, r.headers.get('content-type'), r.headers.get('content-disposition')], [200, 'video/mp4', null]);
  assert.ok((await corpo(r)).equals(bytes));
  r = await pega(0, { Range: 'bytes=1000-2200000' });
  assert.deepStrictEqual([r.status, r.headers.get('content-range')], [206, 'bytes 1000-2200000/2500000']);
  assert.ok((await corpo(r)).equals(bytes.subarray(1000, 2200001)));
  assert.strictEqual((await pega(0, { Range: 'bytes=9000000-' })).status, 416);
  assert.match((await pega(0, {}, '&baixar=1')).headers.get('content-disposition'), /^attachment/);
  r = await pega(1);
  assert.match(r.headers.get('content-disposition'), /^attachment/);
  assert.strictEqual(r.headers.get('content-type'), 'application/octet-stream');
  assert.strictEqual((await pega(2)).status, 404);
  logado = false;
  assert.strictEqual((await pega(0)).status, 302);
});

test('arquivos do computador: navega pelos discos e o arquivo chega inteiro ao celular, só com login', async (t) => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { atender } = require('../desktop/pc/agente');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'disco-')), bytes = require('crypto').randomBytes(2_300_000), foto = path.join(d, 'férias & praia.jpg');
  fs.writeFileSync(foto, bytes); fs.writeFileSync(path.join(d, 'vazio.zip'), ''); fs.writeFileSync(path.join(d, 'desktop.ini'), 'x'); fs.mkdirSync(path.join(d, 'zz pasta'));
  const listar = async (caminho) => atender({ id: 1, metodo: 'disco', args: { caminho } });
  const l = await listar(d);
  assert.deepStrictEqual(l.dados.itens.map((x) => [x.nome, x.pasta]), [['zz pasta', true], ['férias & praia.jpg', false], ['vazio.zip', false]]);
  assert.deepStrictEqual([l.dados.itens[1].tam, l.dados.acima], [2_300_000, path.dirname(d)]);
  const inicio = await listar('');
  assert.ok(inicio.ok && Array.isArray(inicio.dados.discos) && Array.isArray(inicio.dados.atalhos));
  for (const ruim of ['relativo', path.join(d, 'nada')]) assert.strictEqual((await listar(ruim)).ok, false);
  for (const ruim of ['x.txt', d, path.join(d, 'nada')]) assert.strictEqual((await atender({ id: 1, metodo: 'pedacoDisco', args: { caminho: ruim } })).ok, false);

  process.env.REMOTE_TOKEN = 'r'.repeat(48);
  const app = express(), registros = [];
  let logado = true, vivo = true;
  require('../src/routes/vscode')(app, { views, db: null, requireLogin: (q, s, n) => (logado ? n() : s.redirect('/login')), audit: (a) => registros.push(a) });
  const server = app.listen(0), base = `http://127.0.0.1:${server.address().port}`, chave = { Authorization: `Bearer ${'r'.repeat(48)}` };
  t.after(() => { vivo = false; server.close(); server.closeAllConnections(); delete process.env.REMOTE_TOKEN; fs.rmSync(d, { recursive: true }); });
  (async () => { while (vivo) for (const p of (await (await fetch(`${base}/api/pc/pedidos`, { headers: chave })).json()).pedidos) atender(p).then((r) => fetch(`${base}/api/pc/resposta`, { method: 'POST', headers: { ...chave, 'Content-Type': 'application/json' }, body: JSON.stringify(r) })).catch(() => {}); })().catch(() => {});
  await new Promise((r) => setTimeout(r, 50));
  const pega = (caminho, mais = '') => fetch(`${base}/vscode/arquivo?${new URLSearchParams({ caminho })}${mais}`, { redirect: 'manual' });
  let r = await pega(foto);
  assert.deepStrictEqual([r.status, r.headers.get('content-type'), r.headers.get('content-disposition')], [200, 'image/jpeg', null]);
  assert.ok(Buffer.from(await r.arrayBuffer()).equals(bytes));
  assert.strictEqual(registros.length, 0, 'só olhar não registra');
  r = await pega(foto, '&baixar=1');
  assert.match(r.headers.get('content-disposition'), /^attachment.*férias/);
  assert.ok(Buffer.from(await r.arrayBuffer()).equals(bytes));
  assert.deepStrictEqual(registros, [{ action: 'vscode.baixar', target: foto }]);
  r = await pega(path.join(d, 'vazio.zip'), '&baixar=1');
  assert.deepStrictEqual([r.status, (await r.arrayBuffer()).byteLength], [200, 0]);
  assert.strictEqual((await pega(d)).status, 404);
  logado = false;
  assert.strictEqual((await pega(foto)).status, 302);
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
  assert.deepStrictEqual(m.map((x) => [x.de, x.texto]), [['voce', 'oi'], ['acao', 'x'], ['ia', 'olá'], ['acao', 'ls'], ['ia', 'Uso 3%']]);
  assert.strictEqual(m[3].saida, 'a.txt');
  assert.strictEqual(m[3].fazendo, 'Rodando comando: ls');
});

test('conversa gravada no computador aparece na lista e abre', () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-')), id = '11111111-2222-4333-8444-555555555555';
  // Em outro processo: a pasta do Claude é escolhida quando o módulo carrega.
  const codigo = `const fs = require('fs'), path = require('path'), c = require('./desktop/pc/claude');
    const d = c.pastaDe(process.env.CLAUDE_CONFIG_DIR); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, '${id}.jsonl'), JSON.stringify({ type: 'user', uuid: '1', message: { content: 'oi' } }) + '\\n');
    console.log(JSON.stringify([c.listar(process.env.CLAUDE_CONFIG_DIR).map((x) => x.titulo), c.ler('${id}').mensagens.map((m) => m.texto)]));`;
  try {
    const saida = require('child_process').execFileSync(process.execPath, ['-e', codigo], { cwd: path.join(__dirname, '..'), env: { ...process.env, CLAUDE_CONFIG_DIR: casa, FUSE_PC_CASA: casa }, encoding: 'utf8' });
    assert.deepStrictEqual(JSON.parse(saida), [['oi'], ['oi']]);
  } finally { fs.rmSync(casa, { recursive: true, force: true }); }
});

test('entrega que se perdeu no caminho vai de novo, e a já respondida não', async (t) => {
  process.env.REMOTE_TOKEN = 'r'.repeat(48);
  const app = express(), rota = require('../src/routes/vscode');
  rota(app, { views, db: null, requireLogin: (q, s, n) => n(), audit() {} });
  const server = app.listen(0), base = `http://127.0.0.1:${server.address().port}`, headers = { Authorization: `Bearer ${'r'.repeat(48)}` };
  t.after(() => { server.close(); server.closeAllConnections(); delete process.env.REMOTE_TOKEN; });
  const buscar = (lote) => fetch(`${base}/api/pc/pedidos?espera=1&lote=${lote}`, { headers }).then((r) => r.json());
  const antes = rota.state.lote, feito = rota.pedir('projetos', {}), a = await buscar(antes), b = await buscar(a.lote - 1);
  assert.strictEqual(a.pedidos.length, 1);
  assert.deepStrictEqual(b.pedidos, a.pedidos, 'a primeira entrega se perdeu');
  await fetch(`${base}/api/pc/resposta`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: b.pedidos[0].id, ok: true, dados: 1 }) });
  assert.deepStrictEqual(await feito, { ok: true, dados: 1 });
  assert.deepStrictEqual((await buscar(b.lote - 1)).pedidos, []);
});

test('a mesma mensagem mandada duas vezes vira uma só, em qualquer IA', async () => {
  const { atender } = require('../desktop/pc/agente'), codex = require('../desktop/pc/codex');
  const antes = codex.enviar; let vezes = 0;
  codex.enviar = async ({ texto }) => { await new Promise((r) => setTimeout(r, 20)); if (texto === 'falha' && !vezes++) throw new Error('caiu'); return { id: `n${++vezes}` }; };
  try {
    const manda = (args) => atender({ id: 1, metodo: 'enviar', args: { ia: 'codex', projeto: __dirname, ...args } }).then((r) => r.dados?.id || r.erro);
    assert.deepStrictEqual(await Promise.all([manda({ texto: 'oi', chave: 'k1' }), manda({ texto: 'oi', chave: 'k1' })]), ['n1', 'n1']);
    assert.strictEqual(await manda({ texto: 'oi', chave: 'k1' }), 'n1');
    assert.strictEqual(await manda({ texto: 'oi', chave: 'k2' }), 'n2');
    vezes = 0;
    assert.strictEqual(await manda({ texto: 'falha', chave: 'k3' }), 'caiu');
    assert.strictEqual(await manda({ texto: 'falha', chave: 'k3' }), 'n3', 'o que falhou pode ser tentado de novo');
  } finally { codex.enviar = antes; }
});
