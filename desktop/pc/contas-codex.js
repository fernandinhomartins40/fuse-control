// Contas do Codex na tela Programar. A do VS Code fica onde está (~/.codex); cada outra tem a sua pasta, com login próprio
// feito nela. Nenhum login é copiado. As conversas e a lista delas são as mesmas em todas.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CASA = process.env.FUSE_PC_CASA || path.join(process.env.APPDATA || os.homedir(), 'FuseRemoto');
const PADRAO = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
const LOGINS = path.join(CASA, 'logins-codex'), ESCOLHA = path.join(CASA, 'conta-codex.json');
const PASTAS = ['sessions', 'archived_sessions', 'skills', 'plugins', 'rules', 'memories'];

const ler = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const gravar = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(`${f}.tmp`, JSON.stringify(o)); fs.renameSync(`${f}.tmp`, f); };
function emailDe(dir) {
  try { return JSON.parse(Buffer.from(ler(path.join(dir, 'auth.json')).tokens.id_token.split('.')[1], 'base64url').toString()).email || null; } catch { return null; }
}
// Se a mesma conta está nos dois lugares, vale a do VS Code.
function lista() {
  let proprias = [];
  try { proprias = fs.readdirSync(LOGINS).filter((n) => /^[0-9a-f]{16}$/.test(n)).map((n) => path.join(LOGINS, n)); } catch { /* nenhuma */ }
  const out = [];
  for (const dir of [PADRAO, ...proprias]) { const email = emailDe(dir); if (email && !out.some((c) => c.email.toLowerCase() === email.toLowerCase())) out.push({ email, dir }); }
  return out;
}
const atual = () => { const l = lista(), e = ler(ESCOLHA)?.email; return l.find((c) => c.email === e) || l[0] || null; };

function preparar(dir) {
  fs.mkdirSync(dir, { recursive: true });
  for (const n of PASTAS) {
    const alvo = path.join(PADRAO, n), aqui = path.join(dir, n);
    if (n === 'sessions') fs.mkdirSync(alvo, { recursive: true });
    if (fs.existsSync(alvo) && !fs.existsSync(aqui)) fs.symlinkSync(alvo, aqui, 'junction');
  }
  for (const n of ['config.toml', 'AGENTS.md']) if (fs.existsSync(path.join(PADRAO, n))) fs.copyFileSync(path.join(PADRAO, n), path.join(dir, n));
}
function ambiente(dir = atual()?.dir || PADRAO) {
  if (dir === PADRAO) return {};
  preparar(dir);
  return { CODEX_HOME: dir, CODEX_SQLITE_HOME: PADRAO };
}
function escolher(email) {
  const c = lista().find((x) => x.email === email);
  if (!c) throw new Error('Esta conta não está guardada neste computador.');
  gravar(ESCOLHA, { email: c.email });
  return c;
}
const pastaNova = () => path.join(LOGINS, crypto.randomBytes(8).toString('hex'));
// Entrou de novo numa conta que já tinha pasta: o login novo substitui o antigo.
function guardarNova(dir) {
  const email = emailDe(dir);
  if (!email) throw new Error('O Codex não guardou o login.');
  for (const n of fs.readdirSync(LOGINS)) { const d = path.join(LOGINS, n); if (d !== dir && emailDe(d)?.toLowerCase() === email.toLowerCase()) fs.rmSync(path.join(d, 'auth.json')); }
  return lista().find((c) => c.email.toLowerCase() === email.toLowerCase()).email;
}

module.exports = { lista, atual, ambiente, escolher, pastaNova, guardarNova, PADRAO };
