// Contas do Claude na tela Programar. Cada conta tem a sua pasta de login, e trocar é só escolher com qual o próximo
// Claude abre: o VS Code não recarrega e quem está trabalhando termina na conta em que começou.
// Conversas, projetos e habilidades são os mesmos em todas (atalhos para ~/.claude).
// Cada renovação de login invalida a anterior. Por isso, a conta que o VS Code está usando é usada direto da pasta dele,
// nunca de uma cópia, e entre a pasta da conta e o cofre do Fuse Remoto vale sempre o login renovado por último.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CASA = process.env.FUSE_PC_CASA || path.join(process.env.APPDATA || os.homedir(), 'FuseRemoto');
const PADRAO = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const CONFIG = process.env.CLAUDE_CONFIG_DIR ? path.join(PADRAO, '.claude.json') : path.join(os.homedir(), '.claude.json');
const COFRE = path.join(CASA, 'contas'), LOGINS = path.join(CASA, 'logins'), ESCOLHA = path.join(CASA, 'conta.json');
const PASTAS = ['projects', 'sessions', 'file-history', 'plugins', 'skills', 'agents', 'commands', 'output-styles', 'rules', 'uploads'];

const ler = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
function gravar(f, texto) { const t = `${f}.pc-tmp`; fs.writeFileSync(t, texto); fs.renameSync(t, f); }
const chave = (email) => crypto.createHash('sha256').update(email.toLowerCase()).digest('hex').slice(0, 24); // a mesma do Fuse Remoto
const igual = (a, b) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase();
const doVscode = () => ler(CONFIG)?.oauthAccount?.emailAddress || null;
const noCofre = (email) => ler(path.join(COFRE, `${chave(email)}.json`));
const pastaLogin = (email) => path.join(LOGINS, chave(email));
const validade = (texto) => { try { const o = JSON.parse(texto).claudeAiOauth; return o?.refreshToken ? Number(o.expiresAt) || 0 : -1; } catch { return -1; } };
const credencial = (dir) => { try { return fs.readFileSync(path.join(dir, '.credentials.json'), 'utf8'); } catch { return ''; } };

function lista() {
  let nomes = [];
  try { nomes = fs.readdirSync(COFRE).filter((n) => /^[0-9a-f]{24}\.json$/.test(n)); } catch { /* nenhuma guardada */ }
  const contas = nomes.map((n) => ler(path.join(COFRE, n))).filter((c) => c?.email && c.credentials).map((c) => ({ email: c.email, nome: c.google || c.name || '' }));
  const v = doVscode();
  if (v && !contas.some((c) => igual(c.email, v))) contas.unshift({ email: v, nome: '' });
  return contas;
}
function atual() {
  const e = ler(ESCOLHA)?.email;
  return (e && lista().find((c) => igual(c.email, e))?.email) || doVscode();
}
// Muda quando a conta muda ou quando o VS Code passa a usar (ou larga) a mesma conta: a conversa precisa reabrir.
const marca = () => { const e = atual(); return `${e}|${igual(e, doVscode()) ? 'vscode' : 'propria'}`; };

// O login renovado por último fica nos dois lugares.
function sincronizar(email) {
  const c = noCofre(email), dir = pastaLogin(email), meu = credencial(dir);
  if (!c) return;
  const a = validade(meu), b = validade(c.credentials);
  if (a > b) gravar(path.join(COFRE, `${chave(email)}.json`), JSON.stringify({ ...c, credentials: meu }));
  else if (b > a && fs.existsSync(dir)) gravar(path.join(dir, '.credentials.json'), c.credentials);
}
function sincronizarTudo() { for (const c of lista()) if (!igual(c.email, doVscode())) try { sincronizar(c.email); } catch { /* arquivo em uso: na próxima */ } }

// Pasta com que o Claude abre nesta conta. null: a de sempre, a mesma do VS Code.
function preparar(email = atual()) {
  if (!email || igual(email, doVscode())) return null;
  const c = noCofre(email);
  if (!c?.credentials || !c.oauthAccount) throw new Error(`O login de ${email} não está guardado neste computador. Entre de novo nesta conta.`);
  const dir = pastaLogin(email);
  fs.mkdirSync(dir, { recursive: true });
  for (const n of PASTAS) {
    const alvo = path.join(PADRAO, n), aqui = path.join(dir, n);
    if (n === 'projects' || n === 'sessions') fs.mkdirSync(alvo, { recursive: true }); // sem elas a conversa ficaria só nesta conta
    if (fs.existsSync(alvo) && !fs.existsSync(aqui)) fs.symlinkSync(alvo, aqui, 'junction');
  }
  for (const n of fs.readdirSync(PADRAO)) if (n === 'settings.json' || n.endsWith('.md')) fs.copyFileSync(path.join(PADRAO, n), path.join(dir, n));
  // Projetos confiados e MCPs vêm da configuração de sempre; o que ela lembra da outra conta (uso, recursos) não vem.
  const base = ler(CONFIG);
  if (!base) throw new Error('Não consegui ler a configuração do Claude. Tente de novo.');
  const meu = ler(path.join(dir, '.claude.json')) || {};
  gravar(path.join(dir, '.claude.json'), JSON.stringify({ ...meu, hasCompletedOnboarding: true, theme: base.theme, mcpServers: base.mcpServers, projects: base.projects, oauthAccount: c.oauthAccount }));
  sincronizar(email);
  return dir;
}
function escolher(email) {
  const c = lista().find((x) => igual(x.email, email));
  if (!c) throw new Error('Esta conta não está guardada neste computador.');
  preparar(c.email); // se o login faltar, avisa antes de trocar
  gravar(ESCOLHA, JSON.stringify({ email: c.email }));
  return c.email;
}

module.exports = { lista, atual, marca, preparar, escolher, sincronizarTudo, doVscode, pastaLogin };
