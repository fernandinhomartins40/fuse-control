const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const carregar = (nome) => { const f = require.resolve(nome); delete require.cache[f]; const m = require(f); delete require.cache[f]; return m; };

test('contas do Codex: cada uma na sua pasta, mesmas conversas, e entrar de novo substitui o login antigo', (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-')), padrao = path.join(d, 'codex'), casa = path.join(d, 'casa');
  const antes = { CODEX_HOME: process.env.CODEX_HOME, FUSE_PC_CASA: process.env.FUSE_PC_CASA };
  t.after(() => { for (const [k, v] of Object.entries(antes)) if (v === undefined) delete process.env[k]; else process.env[k] = v; fs.rmSync(d, { recursive: true, force: true }); });
  const login = (dir, email, n = 1) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'auth.json'), JSON.stringify({ n, tokens: { id_token: `x.${Buffer.from(JSON.stringify({ email })).toString('base64url')}.y` } })); };
  login(padrao, 'a@x.com'); fs.mkdirSync(path.join(padrao, 'sessions')); fs.writeFileSync(path.join(padrao, 'sessions', 'c.jsonl'), 'oi'); fs.writeFileSync(path.join(padrao, 'config.toml'), 'x=1');
  Object.assign(process.env, { CODEX_HOME: padrao, FUSE_PC_CASA: casa });
  const c = carregar('../desktop/pc/contas-codex');

  assert.strictEqual(c.atual().email, 'a@x.com');
  assert.deepStrictEqual(c.ambiente(), {}, 'a conta do VS Code usa a pasta de sempre');
  assert.throws(() => c.escolher('invasor@x.com'), /não está guardada/);

  const b1 = c.pastaNova();
  assert.deepStrictEqual(c.ambiente(b1), { CODEX_HOME: b1, CODEX_SQLITE_HOME: padrao });
  assert.throws(() => c.guardarNova(b1), /não guardou o login/);
  login(b1, 'b@x.com');
  assert.strictEqual(c.guardarNova(b1), 'b@x.com');
  c.escolher('b@x.com');
  assert.strictEqual(c.ambiente().CODEX_HOME, b1);
  assert.strictEqual(fs.readFileSync(path.join(b1, 'sessions', 'c.jsonl'), 'utf8'), 'oi', 'mesmas conversas');
  assert.ok(!fs.existsSync(path.join(padrao, 'auth.json.tmp')) && JSON.parse(fs.readFileSync(path.join(padrao, 'auth.json'))).n === 1, 'o login do VS Code não muda');

  const b2 = c.pastaNova(); c.ambiente(b2); login(b2, 'B@x.com', 2);
  c.escolher(c.guardarNova(b2));
  assert.deepStrictEqual(c.lista().map((x) => x.dir), [padrao, b2]);
  assert.strictEqual(c.atual().dir, b2);
});

test('Antigravity: limites saem do resumo do CLI como quanto já foi usado', () => {
  const { limitesDe } = require('../desktop/pc/antigravity');
  const texto = `aviso\n${JSON.stringify({ response: 'Gemini Models\tWeekly Limit Remaining\t74%\t2027-01-05T20:56:32Z\nGemini Models\tFive Hour Limit Remaining\t100%\t\n' })}\n`;
  assert.deepStrictEqual(limitesDe(texto), [{ tipo: 'weekly_all', porcento: 26, volta: Date.parse('2027-01-05T20:56:32Z'), de: 'Gemini Models' }, { tipo: 'session', porcento: 0, volta: null, de: 'Gemini Models' }]);
  assert.deepStrictEqual(limitesDe('erro'), []);
});
