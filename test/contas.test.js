const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('contas do Claude: trocar separa só o login, mantém as conversas e nunca volta um login já renovado', (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'contas-')), padrao = path.join(d, 'claude'), casa = path.join(d, 'casa');
  const antes = { a: process.env.CLAUDE_CONFIG_DIR, b: process.env.FUSE_PC_CASA };
  t.after(() => {
    for (const [k, v] of [['CLAUDE_CONFIG_DIR', antes.a], ['FUSE_PC_CASA', antes.b]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    fs.rmSync(d, { recursive: true, force: true });
  });
  const cred = (n, expiresAt) => JSON.stringify({ claudeAiOauth: { accessToken: `a${n}`, refreshToken: `r${n}`, expiresAt } });
  const cofre = (email) => path.join(casa, 'contas', `${crypto.createHash('sha256').update(email).digest('hex').slice(0, 24)}.json`);
  const guardar = (email, credentials) => fs.writeFileSync(cofre(email), JSON.stringify({ email, name: email[0], credentials, oauthAccount: { emailAddress: email } }));
  const vscode = (email) => fs.writeFileSync(path.join(padrao, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: email }, projects: { x: 1 }, mcpServers: { m: {} }, usoGuardado: email }));
  fs.mkdirSync(path.join(padrao, 'projects'), { recursive: true }); fs.mkdirSync(path.join(casa, 'contas'), { recursive: true });
  fs.writeFileSync(path.join(padrao, 'projects', 'conversa.jsonl'), 'oi'); fs.writeFileSync(path.join(padrao, 'settings.json'), '{}');
  fs.writeFileSync(path.join(padrao, '.credentials.json'), cred('A', 10));
  vscode('a@x.com'); guardar('a@x.com', cred('A', 10)); guardar('b@x.com', cred('B1', 10));

  process.env.CLAUDE_CONFIG_DIR = padrao; process.env.FUSE_PC_CASA = casa;
  delete require.cache[require.resolve('../desktop/pc/contas')];
  const c = require('../desktop/pc/contas');
  delete require.cache[require.resolve('../desktop/pc/contas')];

  assert.strictEqual(c.atual(), 'a@x.com');
  assert.strictEqual(c.preparar(), null, 'a conta do VS Code usa a pasta de sempre, nunca uma cópia do login');
  assert.throws(() => c.escolher('invasor@x.com'), /não está guardada/);
  const marcaA = c.marca();
  c.escolher('b@x.com');
  assert.notStrictEqual(c.marca(), marcaA);
  const dir = c.preparar(), login = path.join(dir, '.credentials.json'), conf = JSON.parse(fs.readFileSync(path.join(dir, '.claude.json')));
  assert.strictEqual(fs.readFileSync(login, 'utf8'), cred('B1', 10));
  assert.strictEqual(fs.readFileSync(path.join(dir, 'projects', 'conversa.jsonl'), 'utf8'), 'oi', 'mesmas conversas');
  assert.deepStrictEqual([conf.oauthAccount.emailAddress, conf.projects, conf.usoGuardado], ['b@x.com', { x: 1 }, undefined]);
  assert.strictEqual(fs.readFileSync(path.join(padrao, '.credentials.json'), 'utf8'), cred('A', 10), 'o login do VS Code não muda');
  assert.strictEqual(c.doVscode(), 'a@x.com');

  fs.writeFileSync(login, cred('B2', 20)); // o Claude renovou o login
  c.preparar();
  assert.strictEqual(fs.readFileSync(login, 'utf8'), cred('B2', 20), 'o antigo do cofre não volta por cima');
  assert.strictEqual(JSON.parse(fs.readFileSync(cofre('b@x.com'))).credentials, cred('B2', 20), 'o cofre recebe o renovado');
  fs.writeFileSync(login, '{"claudeAiOauth":{}}'); // login apagado pelo Claude não estraga o cofre
  c.sincronizarTudo();
  assert.strictEqual(JSON.parse(fs.readFileSync(cofre('b@x.com'))).credentials, cred('B2', 20));
  guardar('b@x.com', cred('B3', 30)); // entrou de novo pelo Chrome
  c.preparar();
  assert.strictEqual(fs.readFileSync(login, 'utf8'), cred('B3', 30));

  const marcaB = c.marca();
  vscode('b@x.com');
  assert.strictEqual(c.preparar(), null);
  assert.notStrictEqual(c.marca(), marcaB, 'a conversa aberta precisa mudar de pasta');
});
