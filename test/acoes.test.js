const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const Database = require('better-sqlite3');
const assistant = require('../src/assistant');

test('Fuseco: cada ação mostra o pedido com os dados reais e só acontece depois do "pode"', async (t) => {
  const feito = [];
  const srv = http.createServer((q, s) => {
    let corpo = '';
    q.on('data', (c) => { corpo += c; }).on('end', () => {
      const u = decodeURIComponent(q.url);
      const j = (d) => s.setHeader('Content-Type', 'application/json').end(JSON.stringify(d));
      if (!q.headers['x-fuse-auth']) return s.writeHead(401).end();
      if (q.method !== 'GET') { feito.push([q.method, u, corpo.includes('Custa R$ 59') || corpo]); return j({ ok: true }); }
      if (u.includes('caixa/conversa')) return u.includes('grupo') ? j({ item: { id: 'x', canal: 'wa', grupo: true }, podeEnviar: true }) : j({ item: { id: 'wa~3~55@s.whatsapp.net', canal: 'wa', nome: 'Ana' }, podeEnviar: true, mensagens: [] });
      if (u === '/api/caixa') return j({ conversas: [{ id: 'wa~3~55@s.whatsapp.net', canal: 'wa', nome: 'Ana', telefone: '5542999', texto: 'Quanto custa?', ts: 1, espera: true }, { id: 'b', espera: false }] });
      if (u === '/api/campaigns') return j({ campaigns: [{ id: 4, name: 'Natal', status: 'active' }] });
      return j([]);
    });
  }).listen(0);
  t.after(() => { srv.close(); srv.closeAllConnections(); delete process.env.FUSAI_API_KEY; });
  const env = { CAMPANHAS_URL: `http://127.0.0.1:${srv.address().port}`, CAMPANHAS_SSO_SECRET: 's'.repeat(48) };
  const pedidosPc = [];
  const pc = { online: () => true, pedir: async (m, a) => { pedidosPc.push([m, a]); return { ok: true, dados: m === 'projetos' ? { projetos: [{ nome: 'rapidinho', caminho: 'C:\\x\\rapidinho' }, { nome: 'garfeed', caminho: 'C:\\x\\garfeed' }] } : { id: '1' } }; } };
  const registro = [];
  const { todas, pedir } = require('../src/acoes')({ apps: [], audit: (a) => registro.push(a.action) }, { env, pc });

  const esperando = await todas.mensagens_esperando.run({});
  assert.deepStrictEqual(esperando.map((c) => c.nome), ['Ana']);
  assert.ok(!JSON.stringify(esperando).includes('"5542999"'), 'telefone não vai para a IA');
  await assert.rejects(pedir.responder_cliente.preparar({ id: 'grupo', texto: 'oi' }), /grupos/);
  await assert.rejects(pedir.mudar_campanha.preparar({ id: 'wa:9', para: 'pausar' }), /não encontrada/);
  await assert.rejects(pedir.tarefa_claude.preparar({ projeto: 'outro', tarefa: 'arrume o site' }), /não achado/);

  const db = new Database(':memory:');
  db.exec('CREATE TABLE assistant (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, role TEXT, text TEXT)');
  process.env.FUSAI_API_KEY = 'x';
  const real = global.fetch;
  const pedirIa = async (name, args) => {
    const fila = [{ tool_calls: [{ id: '1', function: { name, arguments: JSON.stringify(args) } }] }, { content: 'Posso?' }];
    global.fetch = async (u, o) => (String(u).includes('fusai') ? new Response(JSON.stringify({ choices: [{ message: fila.shift() }] })) : real(u, o));
    try { return await assistant.converse(db, [{ role: 'user', content: 'x' }], todas); } finally { global.fetch = real; }
  };
  await pedirIa('responder_cliente', { id: 'wa~3~55@s.whatsapp.net', texto: 'Custa R$ 59.' });
  assert.deepStrictEqual(feito, []);
  const p = assistant.pending(db);
  assert.strictEqual(assistant.describe(p), 'Responder Ana no WhatsApp: “Custa R$ 59.”');
  assert.strictEqual(await assistant.confirm(db, todas, p.id + 1), null, 'pedido antigo da tela não confirma outro');
  assert.strictEqual(await assistant.confirm(db, todas, p.id), 'Resposta enviada para Ana.');
  assert.deepStrictEqual(feito, [['POST', '/api/conversas/3/enviar', true]]);

  await pedirIa('mudar_campanha', { id: 'wa:4', para: 'pausar' });
  assert.match(await assistant.confirm(db, todas), /"Natal" pausada/);
  assert.deepStrictEqual(feito[1], ['PUT', '/api/campaigns/4', '{"status":"paused"}']);
  await pedirIa('tarefa_claude', { projeto: 'rapidinho', tarefa: 'arrume o botão de pagar' });
  assert.ok(!pedidosPc.some(([m]) => m === 'enviar'));
  await assistant.confirm(db, todas);
  assert.deepStrictEqual(pedidosPc.at(-1), ['enviar', { ia: 'claude', projeto: 'C:\\x\\rapidinho', texto: 'arrume o botão de pagar', modo: 'auto' }]);
  assert.deepStrictEqual(registro, ['mensagem.responder', 'campanha.pausar', 'vscode.enviar']);

  await pedirIa('mudar_campanha', { id: 'wa:4', para: 'pausar' });
  db.prepare('UPDATE assistant SET at = 1').run();
  assert.strictEqual(assistant.pending(db), null, 'pedido vence');
});

test('só um sim sozinho confirma; e as ações novas não existem no MCP', () => {
  const fonte = require('fs').readFileSync(require.resolve('../src/routes/assistente'), 'utf8');
  const YES = new RegExp(fonte.match(/const YES = \/(.*)\/i;/)[1], 'i');
  for (const s of ['pode', 'Pode.', 'sim, pode', 'pode fazer', 'Pode mandar!', 'confirma', 'ok', 'pode sim fuseco']) assert.ok(YES.test(s), s);
  for (const s of ['pode me dizer quanto vendi?', 'faz um resumo', 'ok, e as campanhas?', 'sim mas muda o texto', 'não pode']) assert.ok(!YES.test(s), s);
  const mcp = require('../src/routes/mcp').buildTools({ apps: [], audit() {}, loadState() {} });
  for (const n of ['responder_cliente', 'mudar_campanha', 'tarefa_claude', 'aprovar_cadastro', 'mensagens_esperando']) assert.ok(!(n in mcp));
});

test('Fuseco: lança custo e anota a próxima ação da esteira, com o valor conferido', async () => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE costs (id INTEGER PRIMARY KEY, app_id TEXT, description TEXT, amount_cents INTEGER, period TEXT, category TEXT); CREATE TABLE pipeline (id INTEGER PRIMARY KEY, repo TEXT, nome TEXT, proxima_acao TEXT, atualizado_em INTEGER)');
  db.prepare("INSERT INTO pipeline (repo, nome) VALUES ('gymflow', 'Gymflow')").run();
  const { pedir } = require('../src/acoes')({ db, apps: [{ id: 'x', name: 'X' }], audit: () => {} }, { env: {}, pc: { online: () => false } });
  const c = await pedir.cadastrar_custo.preparar({ de: 'vps:A', descricao: 'Hostinger', valor_reais: 99.9, cobranca: 'mensal', categoria: 'vps' });
  assert.match(c.resumo, /"Hostinger" \(servidor A\) de R\$\s99,90 por mês/);
  assert.strictEqual(db.prepare('SELECT count(*) n FROM costs').get().n, 0, 'preparar não grava');
  await pedir.cadastrar_custo.run(c.args);
  assert.strictEqual(db.prepare('SELECT amount_cents a FROM costs').get().a, 9990);
  for (const ruim of [{ de: 'nada' }, { valor_reais: -1 }, { cobranca: 'semanal' }]) await assert.rejects(pedir.cadastrar_custo.preparar({ de: 'x', descricao: 'a', valor_reais: 1, cobranca: 'mensal', ...ruim }));
  const a = await pedir.anotar_proxima_acao.preparar({ projeto: 'gymflow', acao: 'publicar' });
  await pedir.anotar_proxima_acao.run(a.args);
  assert.strictEqual(db.prepare('SELECT proxima_acao p FROM pipeline').get().p, 'publicar');
  await assert.rejects(pedir.anotar_proxima_acao.preparar({ projeto: 'outro', acao: 'x' }), /não encontrado/);
});
