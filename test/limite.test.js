const test = require('node:test');
const assert = require('node:assert');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Um Claude de mentira no lugar do CLI: a conta "a" está sem limite; a conta "b" recusa a conversa da outra e pede uma cópia.
const FALSO = `
const { EventEmitter } = require('events'), fs = require('fs'), path = require('path'), { PassThrough } = require('stream');
const cp = require('child_process');
cp.spawn = (exe, args, { env }) => {
  const conta = JSON.parse(fs.readFileSync(path.join(env.CLAUDE_CONFIG_DIR, '.claude.json'))).oauthAccount.emailAddress[0];
  const p = new EventEmitter(); Object.assign(p, { stdout: new PassThrough(), stderr: new PassThrough(), exitCode: null, pid: 999999, kill() {} });
  const diz = (o) => p.stdout.write(JSON.stringify(o) + '\\n'), fim = (t, erro) => { diz({ type: 'assistant', error: erro, message: { content: [{ type: 'text', text: t }] } }); diz({ type: 'result', is_error: Boolean(erro), result: t }); };
  let copiadas = 0;
  p.stdin = { writable: true, on() {}, end() { setImmediate(() => p.emit('close')); }, write(l) {
    const m = JSON.parse(l); if (m.type !== 'user') return;
    const t = m.message.content.at(-1).text; global.recebidas.push([conta, args.includes('--fork-session') ? 'copia' : 'original', t]);
    setTimeout(() => {
      if (conta === 'a') return fim("You've hit your 5-hour limit · resets 5pm", 'rate_limit');
      if (!args.includes('--fork-session')) return fim("Nothing was sent: this session can't continue on your current sign-in. To keep your current sign-in, run /fork to continue in a copy.", 'invalid_request');
      if (!copiadas++) return fim('Nothing was sent: The original session belongs to another sign-in. Send your message again.', 'invalid_request');
      fim('terminei');
    }, global.demora || 5);
  } };
  return p;
};
global.recebidas = [];
const c = require('./desktop/pc/claude'), z = (ms) => new Promise((r) => setTimeout(r, ms));
const ate = async (pronto, max = 15000) => { const t = Date.now(); while (!pronto() && Date.now() - t < max) await z(20); }; // espera o resultado, e não um tempo fixo: a máquina pode estar cheia
const pasta = process.env.PASTA;
const gravar = (id, linhas) => { const d = c.pastaDe(pasta); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, id + '.jsonl'), linhas.map((x) => JSON.stringify({ cwd: pasta, timestamp: new Date().toISOString(), ...x })).join('\\n') + '\\n'); };
const oi = { type: 'user', uuid: '1', message: { content: 'oi' } }, limite = { type: 'assistant', uuid: '2', isApiErrorMessage: true, error: 'rate_limit', message: { content: [{ type: 'text', text: "You've hit your weekly limit · resets 7am" }] } };
`;

function rodar(t, corpo) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'limite-')), padrao = path.join(d, 'claude'), casa = path.join(d, 'casa');
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  fs.mkdirSync(path.join(casa, 'contas'), { recursive: true }); fs.mkdirSync(path.join(padrao, 'projects'), { recursive: true });
  const conta = (email) => ({ email, credentials: JSON.stringify({ claudeAiOauth: { refreshToken: email, expiresAt: 1 } }), oauthAccount: { emailAddress: email } });
  fs.writeFileSync(path.join(padrao, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'a@x.com' } }));
  for (const e of ['a@x.com', 'b@x.com']) fs.writeFileSync(path.join(casa, 'contas', `${require('node:crypto').createHash('sha256').update(e).digest('hex').slice(0, 24)}.json`), JSON.stringify(conta(e)));
  // O executável só precisa existir: quem responde é o de mentira.
  const exe = path.join(d, '.local', 'bin', 'claude.exe'); fs.mkdirSync(path.dirname(exe), { recursive: true }); fs.writeFileSync(exe, '');
  const saida = execFileSync(process.execPath, ['-e', `${FALSO}\n(async () => { ${corpo} })().then(() => process.exit(), (e) => { console.error(e); process.exit(1); });`], { cwd: path.join(__dirname, '..'), encoding: 'utf8', env: { ...process.env, HOME: d, USERPROFILE: d, PASTA: d, CLAUDE_CONFIG_DIR: padrao, FUSE_PC_CASA: casa } });
  return JSON.parse(saida.trim().split('\n').at(-1));
}

test('parou no limite: trocar de conta continua sozinho, pela cópia que o Claude indica', (t) => {
  const r = rodar(t, `
    const { id } = await c.enviar({ caminho: pasta, texto: 'tarefa' }); gravar(id, [oi, limite]); await ate(() => c.vivos.get(id).limite && !c.vivos.get(id).trabalhando);
    const antes = c.ler(id).limite, n = c.trocarConta({ email: 'b@x.com' }).continuando; const pronta = () => { const n = c.ler(id).seguiu; return recebidas.length >= 4 && n && c.vivos.get(n) && !c.vivos.get(n).trabalhando; }; await ate(pronta); await z(50);
    const novo = c.ler(id).seguiu;
    console.log(JSON.stringify({ antes, n, mudou: Boolean(novo && novo !== id), erro: c.vivos.get(novo).erro, trabalhando: c.vivos.get(novo).trabalhando, recebidas, paradas: c.paradas().length }));`);
  assert.deepStrictEqual([r.antes, r.n, r.mudou, r.erro, r.trabalhando], [true, 1, true, '', false]);
  assert.deepStrictEqual(r.recebidas.map((x) => x.slice(0, 2)), [['a', 'original'], ['b', 'original'], ['b', 'copia'], ['b', 'copia']]);
  assert.match(r.recebidas[3][2], /Continue de onde parou/);
  assert.strictEqual(r.paradas, 0, 'a que já seguiu na cópia sai da lista');
});

test('conta trocada enquanto a tarefa rodava: quando ela bate no limite, continua na nova', (t) => {
  const r = rodar(t, `
    global.demora = 400; const { id } = await c.enviar({ caminho: pasta, texto: 'tarefa' }); gravar(id, [oi]);
    const n = c.trocarConta({ email: 'b@x.com' }).continuando, aindaA = c.vivos.get(id).trabalhando; await ate(() => recebidas.length >= 4); await z(600); // e nenhuma a mais
    console.log(JSON.stringify({ n, aindaA, contas: recebidas.map((x) => x[0]).join('') }));`);
  assert.deepStrictEqual(r, { n: 0, aindaA: true, contas: 'abbb' });
});

test('lista as que pararam no limite, mesmo sem ter sido abertas por aqui, e não repete em conta também sem limite', (t) => {
  const r = rodar(t, `
    const A = '11111111-2222-4333-8444-555555555555', B = '21111111-2222-4333-8444-555555555555';
    gravar(A, [oi, limite]); gravar(B, [oi, limite, { type: 'user', uuid: '3', message: { content: 'continue' } }, { type: 'assistant', uuid: '4', message: { content: [{ type: 'text', text: 'pronto' }] } }]);
    const p = c.paradas(); await c.continuar({ id: A }); await z(200);
    console.log(JSON.stringify({ ids: p.map((x) => x.id[0]), projeto: p[0].projeto === pasta, vezes: recebidas.length, limite: c.vivos.get(A).limite }));`);
  assert.deepStrictEqual(r, { ids: ['1'], projeto: true, vezes: 1, limite: true });
});

test('depois da troca de conta sobra uma conversa só: escrever na antiga cai na cópia, e a antiga sai da lista', (t) => {
  const r = rodar(t, `
    const { id } = await c.enviar({ caminho: pasta, texto: 'tarefa' }); gravar(id, [oi, limite]); await ate(() => c.vivos.get(id).limite && !c.vivos.get(id).trabalhando);
    c.trocarConta({ email: 'b@x.com' }); const pronta = () => { const n = c.ler(id).seguiu; return recebidas.length >= 4 && n && c.vivos.get(n) && !c.vivos.get(n).trabalhando; }; await ate(pronta);
    const novo = c.ler(id).seguiu; gravar(novo, [oi]);
    const r = await c.enviar({ id, caminho: pasta, texto: 'de novo' }); await z(50);
    const lista = c.listar(pasta).map((x) => x.id);
    const passado = new Date(Date.now() + 120000); fs.utimesSync(path.join(c.pastaDe(pasta), id + '.jsonl'), passado, passado);
    console.log(JSON.stringify({ mesma: r.id === novo, vivos: c.vivos.size, so: lista.length === 1 && lista[0] === novo, voltou: c.destino(id) }));`);
  assert.deepStrictEqual(r, { mesma: true, vivos: 1, so: true, voltou: '' });
});

test('conversa aberta no VS Code nunca fica em dois processos', (t) => {
  const r = rodar(t, `
    const A = '11111111-2222-4333-8444-555555555555', s = path.join(process.env.CLAUDE_CONFIG_DIR, 'sessions');
    gravar(A, [oi]); fs.mkdirSync(s, { recursive: true });
    const la = (status, startedAt) => fs.writeFileSync(path.join(s, process.pid + '.json'), JSON.stringify({ pid: process.pid, sessionId: A, cwd: pasta, status, startedAt }));
    let lista = [], fechou = 0, comando = [];
    cp.execFile = (exe, args, o, fim) => { if (exe === 'taskkill.exe') { fechou++; fs.unlinkSync(path.join(s, process.pid + '.json')); return fim(null, ''); } fim(null, JSON.stringify([{ ProcessId: process.pid, ParentProcessId: 1, Name: 'claude.exe', CommandLine: '' }, ...comando])); };
    delete require.cache[require.resolve('./desktop/pc/claude')]; const k = require('./desktop/pc/claude');
    const manda = (x) => k.enviar({ id: A, caminho: pasta, texto: 'oi', ...x });
    la('busy', 1); const trabalhando = (await manda({ assumir: true })).precisa;
    la('idle', 1); comando = [{ ProcessId: 5, ParentProcessId: process.pid, Name: 'bash.exe', CommandLine: 'render' }]; const render = (await manda({ assumir: true })).precisa;
    comando = [{ ProcessId: 5, ParentProcessId: process.pid, Name: 'cmd.exe', CommandLine: 'npx mcp' }]; const parada = (await manda({})).precisa;
    const ajuste = await k.ajustes({ id: A, parte: 'abrir' }).catch((e) => e.message), antes = [fechou, k.vivos.size];
    const veio = (await manda({ assumir: true })).id === A; const depois = [fechou, k.vivos.size]; await z(50);
    la('idle', Date.now() + 1000); k.vivos.get(A).respostas.clear(); await k.faxina(); // reaberta no VS Code
    console.log(JSON.stringify({ trabalhando, render, parada, ajuste, antes, veio, depois, fim: k.vivos.size }));`);
  assert.match(r.ajuste, /aberta no VS Code/); delete r.ajuste;
  assert.deepStrictEqual(r, { trabalhando: 'parar', render: 'parar', parada: 'assumir', antes: [0, 0], veio: true, depois: [1, 1], fim: 0 });
});

test('ver os ajustes de uma conversa nova várias vezes não abre várias sessões', (t) => {
  const r = rodar(t, `
    const a = await c.ajustes({ caminho: pasta, parte: 'abrir' }), b = await c.ajustes({ caminho: pasta, parte: 'abrir' });
    console.log(JSON.stringify({ igual: a.id === b.id, vivos: c.vivos.size }));`);
  assert.deepStrictEqual(r, { igual: true, vivos: 1 });
});
