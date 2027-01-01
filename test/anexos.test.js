const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { execFileSync } = require('child_process');

// Num processo à parte: a pasta do programa é escolhida ao carregar.
const rodar = (corpo) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'anexos-'));
  try { return execFileSync(process.execPath, ['-e', `const assert = require('assert'), fs = require('fs'), path = require('path'); const D = process.env.FUSE_PC_CASA; (async () => { ${corpo} })().then(() => process.exit(), (e) => { console.error(e); process.exit(1); });`], { cwd: path.join(__dirname, '..'), env: { ...process.env, FUSE_PC_CASA: d }, encoding: 'utf8' }); } finally { fs.rmSync(d, { recursive: true, force: true }); }
};

test('arquivo do celular chega em pedaços, inteiro, e a conversa mostra o arquivo no lugar do caminho', () => rodar(`
  const { atender } = require('./desktop/pc/agente'), anexos = require('./desktop/pc/anexos'), { mensagens } = require('./desktop/pc/claude');
  const b = require('crypto').randomBytes(3000), chave = 'a'.repeat(24), manda = (ini, fim, mais) => atender({ id: 1, metodo: 'receberArquivo', args: { chave, nome: '../../contrato: final.pdf', ini, total: 3000, dados: b.subarray(ini, fim).toString('base64'), ...mais } });
  assert.deepStrictEqual((await manda(0, 2000)).dados, { falta: 1000 });
  assert.strictEqual((await manda(2500, 3000)).ok, false, 'pedaço que pula é recusado');
  await manda(0, 2000);
  const r = (await manda(2000, 3000)).dados;
  assert.ok(r.caminho.startsWith(path.join(D, 'recebidos', chave) + path.sep) && fs.readFileSync(r.caminho).equals(b));
  for (const ruim of [{ chave: '../x' }, { ini: -1 }, { total: 1e12 }, { ini: 2999 }]) assert.strictEqual((await manda(0, 2000, ruim)).ok, false);
  const texto = anexos.juntar('veja isto', [r.caminho]);
  assert.ok(texto.includes(r.caminho));
  assert.throws(() => anexos.juntar('x', [__filename, path.join(D, 'token')]), /não chegou/);
  const png = Buffer.from('imagem').toString('base64');
  const [m] = mensagens([{ type: 'user', uuid: 'u', message: { content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: png } }, { type: 'text', text: texto }] } }]);
  assert.strictEqual(m.texto, 'veja isto');
  assert.deepStrictEqual(m.anexos.map((a) => a.tam), [6, 3000]);
  const p = await atender({ id: 1, metodo: 'pedaco', args: { id: 'x', ref: m.anexos[0].ref, ini: 0, tam: 100 } });
  assert.strictEqual(p.dados.dados, png);
  assert.strictEqual((await atender({ id: 1, metodo: 'pedaco', args: { id: 'x', ref: 'inventada', ini: 0, tam: 1 } })).ok, false);
  assert.deepStrictEqual(anexos.separar('<arquivos-do-celular>\\n.\\n' + path.join(D, 'token') + '\\n</arquivos-do-celular>').anexos, [], 'texto não libera arquivo de fora');
`));

test('as três IAs mostram fotos, raciocínio, tarefas, linhas mudadas e imagens das ações', () => rodar(`
  const { mensagens } = require('./desktop/pc/claude'), codex = require('./desktop/pc/codex');
  const png = Buffer.from('outra').toString('base64'), img = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png } };
  const uso = (id, name, input) => ({ type: 'tool_use', id, name, input });
  const l = mensagens([
    { type: 'assistant', uuid: 'a', message: { content: [{ type: 'thinking', thinking: 'Vou olhar.' }, uso('t1', 'TodoWrite', { todos: [{ content: 'um', status: 'pending' }] }), uso('e', 'Edit', { file_path: 'a.js', old_string: 'x', new_string: 'y\\nz' }), uso('r', 'Read', { file_path: 'f.png' }), uso('t2', 'TodoWrite', { todos: [{ content: 'um', status: 'completed' }] })] } },
    { type: 'user', uuid: 'b', message: { content: [{ type: 'tool_result', tool_use_id: 'r', content: [img] }] } }]);
  assert.deepStrictEqual(l.map((m) => m.tipo || m.de), ['pensar', 'editar', 'ler', 'tarefas']);
  assert.deepStrictEqual([l[1].mais, l[1].menos, l[2].imagens.length, l[3].itens], [2, 1, 1, [{ texto: 'um', estado: 'feita' }]]);
  const c = codex.mensagem({ id: '1', type: 'userMessage', content: [{ type: 'image', url: 'data:image/png;base64,' + png }, { type: 'text', text: 'oi' }] }, 0);
  assert.deepStrictEqual([c.texto, c.anexos.length], ['oi', 1]);
  assert.strictEqual(codex.mensagem({ id: '2', type: 'reasoning', summary: [], content: [] }, 0), null);
  assert.strictEqual(codex.mensagem({ id: '3', type: 'commandExecution', command: 'x', aggregatedOutput: '', status: 'completed', exitCode: 2 }, 0).erro, true);
`));

test('perguntas: Codex e Antigravity viram botões na tela, e a escolha volta no formato de cada um', () => rodar(`
  const f = require('./desktop/pc/perguntas'), codex = require('./desktop/pc/codex'), agy = require('./desktop/pc/antigravity');
  const schema = { properties: { q1: { type: 'string', title: 'Cor?', oneOf: [{ const: '1', title: 'Violeta' }, { const: '2', title: 'Azul' }] }, q1_other: { type: 'string' }, q2: { type: 'array', items: { enum: ['a', 'b', 'c'] } }, n: { type: 'number' }, ok: { type: 'boolean' } }, required: ['q1'] };
  const p = f.deFormulario(schema);
  assert.deepStrictEqual(p.map((x) => [x.question, x.options.length, x.multiSelect, x.opcional]), [['Cor?', 2, false, false], ['q2', 3, true, true], ['n', 0, false, true], ['ok', 2, false, true]]);
  assert.deepStrictEqual(f.conteudo(schema, [['Azul'], ['a', 'c'], ['1,5'], ['Não']]), { q1: '2', q2: ['a', 'c'], n: 1.5, ok: false });
  assert.deepStrictEqual(f.conteudo(schema, [['Verde'], [], [], []]), { q1_other: 'Verde' });
  const foi = [], s = { escrever: (m) => foi.push(m), pedir: async (metodo, a) => { foi.push([metodo, a.input?.[0].text]); return {}; }, espera: new Map(), avisos: new Map() };
  codex.receber(s, { method: 'turn/started', params: { threadId: 't', turn: { id: 'v' } } });
  codex.receber(s, { method: 'item/completed', params: { threadId: 't', item: { type: 'agentMessage', id: 'perg', text: 'Cor?', questions: [{ title: 'Cor?', options: ['Violeta', 'Azul'] }] } } });
  const c = codex.conversas.get('t');
  assert.strictEqual(c.pedidos.get('perg').publico.perguntas[0].options[1].label, 'Azul');
  await codex.responder({ id: 't', pedido: 'perg', permitir: true, escolhas: [['Azul']] });
  assert.deepStrictEqual([foi.at(-1), c.pedidos.size], [['turn/steer', 'Azul'], 0]);
  codex.receber(s, { id: 9, method: 'item/tool/requestUserInput', params: { threadId: 't', itemId: 'i', questions: [{ id: 'x', header: 'H', question: 'Q', options: null }] } });
  await codex.responder({ id: 't', pedido: '9', permitir: true, escolhas: [['sim']] });
  assert.deepStrictEqual(foi.at(-1), { id: 9, result: { answers: { x: { answers: ['sim'] } } } });
  codex.receber(s, { id: 10, method: 'item/permissions/requestApproval', params: { threadId: 't', permissions: { network: true } } });
  await codex.responder({ id: 't', pedido: '10', permitir: false });
  assert.deepStrictEqual(foi.at(-1).result, { permissions: {}, scope: 'turn' });
  agy.vivo('g'); agy.receber(s, { id: '1', method: 'elicitation/create', params: { sessionId: 'g', requestedSchema: schema } });
  assert.strictEqual(agy.conversas.get('g').pedidos.get('1').publico.perguntas[0].question, 'Cor?');
`));

test('perguntas respondidas: a conversa separa o que foi escolhido, o que ficou de fora e o que foi escrito', () => {
  const { respondida, daMensagem } = require('../desktop/pc/perguntas'), { mensagens } = require('../desktop/pc/claude');
  const cor = { header: 'Cor', question: 'Qual cor?', options: [{ label: 'Azul' }, { label: 'Azul, escuro' }, { label: 'Verde' }] };
  assert.deepEqual(respondida(cor, 'Azul, escuro'), { tema: 'Cor', pergunta: 'Qual cor?', escolhidas: ['Azul, escuro'], outras: ['Azul', 'Verde'], livre: '' });
  assert.deepEqual(respondida(cor, 'Verde, mais claro'), { tema: 'Cor', pergunta: 'Qual cor?', escolhidas: ['Verde'], outras: ['Azul', 'Azul, escuro'], livre: 'mais claro' });
  const nome = { question: 'Qual nome?', options: [] };
  assert.deepEqual(daMensagem([cor, nome], 'Qual cor?: Azul\nQual nome?: Loja Sol').map((x) => [x.escolhidas[0] || '', x.livre]), [['Azul', ''], ['', 'Loja Sol']]);
  assert.equal(daMensagem([cor, nome], 'continua'), null);
  const uso = { type: 'assistant', uuid: '1', message: { content: [{ type: 'tool_use', id: 'p1', name: 'AskUserQuestion', input: { questions: [cor] } }] } };
  const volta = (mais, b = {}) => ({ type: 'user', uuid: '2', message: { content: [{ type: 'tool_result', tool_use_id: 'p1', content: 'ok', ...b }] }, ...mais });
  const [m] = mensagens([uso, volta({ toolUseResult: { answers: { 'Qual cor?': 'Verde' } } })]);
  assert.equal(m.de, 'pergunta'); assert.equal(m.recusada, false); assert.deepEqual(m.itens[0].escolhidas, ['Verde']);
  assert.equal(mensagens([uso, volta({}, { is_error: true })])[0].recusada, true);
  const [espera] = mensagens([uso]);
  assert.equal(espera.de, 'acao'); assert.ok(!('perguntas' in espera));
});
