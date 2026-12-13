// Estúdio: marcas com acervo (logo, identidade visual, referências) e agentes de IA (Claude Code e Codex)
// rodando na própria VPS, na pasta da marca, com o MCP do ZapFuse. O que o agente salva em saida/ (e as imagens
// geradas pelo Codex) vai sozinho para Mídias, na pasta "Estúdio - <marca>".
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const db = require('./db');
const media = require('./media');
const apikeys = require('./apikeys');

const sql = db.raw;
sql.exec(`
  CREATE TABLE IF NOT EXISTS studio_brands (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    about      TEXT NOT NULL DEFAULT '',  -- o que é o produto, para quem, oferta
    voice      TEXT NOT NULL DEFAULT '',  -- tom de voz
    colors     TEXT NOT NULL DEFAULT '',  -- cores e fontes
    rules      TEXT NOT NULL DEFAULT '',  -- o que nunca fazer
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE TABLE IF NOT EXISTS studio_assets (
    brand_id INTEGER NOT NULL REFERENCES studio_brands(id) ON DELETE CASCADE,
    media_id INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE,
    role     TEXT NOT NULL DEFAULT 'referencia',
    note     TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (brand_id, media_id)
  );
  CREATE TABLE IF NOT EXISTS studio_chats (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    brand_id      INTEGER NOT NULL REFERENCES studio_brands(id) ON DELETE CASCADE,
    engine        TEXT NOT NULL,           -- claude | codex
    title         TEXT NOT NULL DEFAULT '',
    agent_session TEXT,                    -- id da conversa no Claude Code / thread do Codex
    created_at    TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at    TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE TABLE IF NOT EXISTS studio_msgs (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id    INTEGER NOT NULL REFERENCES studio_chats(id) ON DELETE CASCADE,
    role       TEXT NOT NULL,              -- user | assistant | tool | error
    text       TEXT NOT NULL DEFAULT '',
    media_ids  TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE TABLE IF NOT EXISTS studio_creds (
    user_id      INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    claude_token TEXT,                 -- sem uso (era o token do setup-token)
    zf_key       TEXT
  );
`);

try { sql.exec('ALTER TABLE studio_chats ADD COLUMN model TEXT'); } catch { /* coluna já existe */ }
// Voz dos vídeos: edge-tts (grátis) ou ElevenLabs com a chave do usuário (guardada como a chave do Velomail).
for (const col of ['eleven_key', 'eleven_voice', 'voz_motor']) {
  try { sql.exec(`ALTER TABLE studio_creds ADD COLUMN ${col} TEXT`); } catch { /* coluna já existe */ }
}

const ROLES = { logo: 'Logo', identidade: 'Identidade visual', produto: 'Produto / tela do app', referencia: 'Referência de estilo', pessoa: 'Pessoa / modelo' };
const ENGINES = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' };
const BIN = { claude: 'claude', codex: 'codex', antigravity: 'agy' };
const PORT = Number(process.env.PORT) || 3000;
const MAX_RUN_MS = 25 * 60 * 1000;

// Os agentes executam comandos dentro do servidor: só a conta dona (a primeira criada) usa o Estúdio.
const ownerId = () => sql.prepare('SELECT MIN(id) AS id FROM users').get().id;
const isOwner = (uid) => uid === ownerId();
function assertOwner(uid) {
  if (!isOwner(uid)) throw new Error('O Estúdio roda agentes com acesso ao servidor: só a conta dona do ZapFuse pode usar.');
}

const mk = (dir) => (fs.mkdirSync(dir, { recursive: true }), dir);
const root = (uid) => path.join(db.DATA_DIR, 'studio', String(uid));
const homeDir = (uid) => mk(path.join(root(uid), 'home'));
const codexHome = (uid) => mk(path.join(root(uid), 'codex'));
const workDir = (uid, brandId) => mk(path.join(root(uid), 'marcas', String(brandId)));
const folderOf = (brand) => media.cleanFolder(`Estúdio - ${brand.name}`);

// ---- Contas: o mesmo login das extensões do VS Code (assinatura Claude e conta ChatGPT), feito no servidor ----
// Claude Code: "claude auth login" (abre o link, você entra e cola o código). Codex: "codex app-server", o processo
// que a extensão do Codex usa, com login por código (chatgptDeviceCode). Nada de chave de API.
const creds = (uid) => sql.prepare('SELECT * FROM studio_creds WHERE user_id = ?').get(uid) || {};
const claudeDir = (uid) => mk(path.join(homeDir(uid), '.claude'));
const LOGIN_MARK = '.zapfuse-login';
const claudeLogged = (uid) => ['.credentials.json', LOGIN_MARK].some((f) => fs.existsSync(path.join(claudeDir(uid), f)));
function onPath(bin) {
  return (process.env.PATH || '').split(path.delimiter).some((d) => ['', '.cmd', '.exe'].some((x) => fs.existsSync(path.join(d, bin + x))));
}
// Ambiente mínimo dos agentes: não herdam as variáveis do servidor.
const agentEnv = (uid) => ({
  PATH: process.env.PATH, HOME: homeDir(uid), CLAUDE_CONFIG_DIR: claudeDir(uid), CODEX_HOME: codexHome(uid),
  LANG: 'C.UTF-8', TZ: process.env.TZ || 'America/Sao_Paulo', IS_SANDBOX: '1', ZAPFUSE_KEY: agentKey(uid),
  AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
});
// Tira cores, movimentos de cursor e títulos (OSC) da saída do terminal.
const stripAnsi = (s) => String(s).replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?<>=]*[ -/]*[@-~]|\x1b[()][0-9A-Za-z]|\x1b[=>78DEHM]|\r/g, '');
const lastLines = (s, n = 3) => stripAnsi(s).split('\n').map((l) => l.trim()).filter(Boolean).slice(-n).join(' ');
const waitFor = async (fn, ms) => { const t = Date.now(); while (!fn() && Date.now() - t < ms) await new Promise((r) => setTimeout(r, 200)); return fn(); };

async function credsOut(uid) {
  const owner = isOwner(uid);
  const out = { owner, installed: { claude: onPath('claude'), codex: onPath('codex'), antigravity: onPath('agy') }, claude: { ok: owner && claudeLogged(uid) }, codex: { ok: false }, antigravity: { ok: owner && agyLogged(uid) }, voz: owner ? voiceOut(uid) : null };
  if (owner && out.installed.codex) {
    try {
      const a = await (await codexServer(uid)).req('account/read', {});
      out.codex = { ok: !!a.account, email: a.account?.email || null, plan: a.account?.planType || null };
    } catch (err) { out.codex.error = err.message; }
  }
  return out;
}

let claudeLogin = null;
async function claudeLoginStart(uid) {
  assertOwner(uid);
  if (claudeLogin && !claudeLogin.done) claudeLogin.child.kill('SIGTERM');
  const child = spawn('claude', ['auth', 'login', '--claudeai'], { cwd: homeDir(uid), env: { ...agentEnv(uid), BROWSER: 'false' }, stdio: ['pipe', 'pipe', 'pipe'] });
  const cur = (claudeLogin = { child, out: '', done: false, code: null });
  const add = (d) => { cur.out = (cur.out + d).slice(-6000); };
  child.stdout.on('data', add);
  child.stderr.on('data', add);
  child.on('error', (err) => { cur.done = true; cur.out += `\n${err.message}`; });
  child.on('close', (code) => { cur.done = true; cur.code = code; });
  setTimeout(() => cur.done || child.kill('SIGTERM'), 15 * 60 * 1000);
  const url = () => (stripAnsi(cur.out).match(/https:\/\/\S+/) || [])[0];
  await waitFor(() => url() || cur.done, 20000);
  if (!url()) throw new Error(`O Claude Code não mostrou o link de login. ${lastLines(cur.out)}`.trim());
  return { url: url() };
}
async function claudeLoginCode(uid, code) {
  assertOwner(uid);
  const cur = claudeLogin;
  const c = String(code || '').trim();
  if (!c) throw new Error('Cole o código que apareceu depois de entrar na conta Claude');
  if (!cur || cur.done) throw new Error('O pedido de login expirou. Clique em "Entrar com Claude" de novo.');
  cur.child.stdin.write(c + '\n');
  await waitFor(() => cur.done, 45000);
  if (cur.done && cur.code === 0) {
    fs.writeFileSync(path.join(claudeDir(uid), LOGIN_MARK), new Date().toISOString());
    usageCache.delete(uid);
    return { ok: true };
  }
  if (!cur.done) cur.child.kill('SIGTERM');
  throw new Error(`O Claude não aceitou o código. ${lastLines(cur.out.split('Paste code here').pop(), 2)}`.trim());
}
function claudeLogout(uid) {
  assertOwner(uid);
  for (const f of ['.credentials.json', LOGIN_MARK]) fs.rmSync(path.join(claudeDir(uid), f), { force: true });
  usageCache.delete(uid);
  return { ok: true };
}

// Antigravity CLI (agy), conta Google (assinatura Google AI). Não tem comando de login: o login acontece na 1ª abertura
// do agy no terminal. Aqui ele abre num terminal virtual ("script") como se fosse SSH (aí ele pede o código em vez de abrir
// navegador); o servidor escolhe "Continue with Google" sozinho e a tela do Estúdio mostra só o link e o campo do código,
// como no Claude. No contêiner o agy guarda o login em arquivo, na home do Estúdio.
const AGY_MARK = path.join('.gemini', '.zapfuse-login');
const agyLogged = (uid) => fs.existsSync(path.join(homeDir(uid), AGY_MARK));
const agySpawn = (uid, args, opts = {}) => spawn('agy-run', args, { cwd: homeDir(uid), env: agentEnv(uid), detached: true, ...opts });
const killTree = (child) => { try { process.kill(-child.pid, 'SIGTERM'); } catch { try { child.kill('SIGTERM'); } catch { /* já saiu */ } } };
// Tela do terminal em texto: posição do cursor vira quebra de linha, avanço vira espaço.
const screenText = (raw) => stripAnsi(String(raw).replace(/\x1b\[\d*(?:;\d*)?[Hf]/g, '\n').replace(/\x1b\[\d*C/g, ' '))
  .split('\n').map((l) => l.replace(/\s+$/, '')).filter((l, i, a) => l || a[i - 1]).slice(-40).join('\n');
// Link do Google com a tela de escolher a conta (o agy manda só prompt=consent, que entra direto na conta aberta).
const chooseAccount = (url) => (/[?&]prompt=/.test(url) ? url.replace(/([?&]prompt=)[^&]*/, '$1select_account%20consent') : `${url}&prompt=select_account%20consent`);
// Logado = "agy usage" responde (ele recusa sem login).
async function agyCheck(uid) {
  try {
    const out = await runCli('agy-run', ['usage', '--json'], agentEnv(uid), 30000, homeDir(uid));
    mk(path.join(homeDir(uid), '.gemini'));
    fs.writeFileSync(path.join(homeDir(uid), AGY_MARK), new Date().toISOString());
    return out;
  } catch { return null; }
}
let agyLogin = null;
async function agyLoginStart(uid) {
  assertOwner(uid);
  if (!onPath('agy')) throw new Error('O Antigravity ainda não está instalado neste servidor; chega na próxima atualização.');
  if (agyLogin && !agyLogin.done) killTree(agyLogin.child);
  // Terminal largo: o link tem ~440 caracteres e não pode quebrar em várias linhas.
  const child = spawn('script', ['-qfec', 'stty cols 1500 rows 50; exec agy-run', '/dev/null'], {
    cwd: homeDir(uid), detached: true, stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...agentEnv(uid), TERM: 'xterm-256color', SSH_CONNECTION: '127.0.0.1 22 127.0.0.1 22', SSH_CLIENT: '127.0.0.1 22 22', BROWSER: 'false' },
  });
  const cur = (agyLogin = { child, raw: '', done: false });
  const add = (d) => { cur.raw = (cur.raw + d).slice(-20000); };
  child.stdout.on('data', add);
  child.stderr.on('data', add);
  child.on('error', (err) => { cur.done = true; cur.raw += `\n${err.message}`; });
  child.on('close', () => { cur.done = true; });
  setTimeout(() => cur.done || killTree(child), 15 * 60 * 1000);
  const screen = () => screenText(cur.raw);
  const url = () => (screen().match(/https:\/\/accounts\.google\.com\/\S+/) || [])[0];
  // Menu "Select login method": a 1ª opção já é "Continue with Google".
  await waitFor(() => /login method|Continue with Google/i.test(screen()) || url() || cur.done, 30000);
  if (!url() && !cur.done) child.stdin.write('\r');
  await waitFor(() => url() || cur.done, 30000);
  if (!url()) {
    killTree(child);
    throw new Error(`O Antigravity não mostrou o link de login. ${lastLines(screen(), 2)}`.trim());
  }
  return { url: chooseAccount(url()) };
}
async function agyLoginCode(uid, code) {
  assertOwner(uid);
  const cur = agyLogin;
  const c = String(code || '').trim().replace(/\s+/g, '');
  if (!c) throw new Error('Cole o código que apareceu depois de entrar na conta Google');
  if (!cur || cur.done) throw new Error('O pedido de login expirou. Clique em "Entrar com Google" de novo.');
  const before = cur.raw.length;
  cur.child.stdin.write(c);
  await new Promise((r) => setTimeout(r, 300));
  cur.child.stdin.write('\r');
  // O agy troca o código pelo acesso e abre a tela normal dele: confere até dar certo (ou ~40 s).
  for (let i = 0; i < 8; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    if (await agyCheck(uid)) {
      killTree(cur.child);
      usageCache.delete(uid);
      return { ok: true };
    }
    if (cur.done) break;
  }
  if (!cur.done) killTree(cur.child);
  const said = lastLines(screenText(cur.raw.slice(before)).replace(/https:\/\/\S+/g, ''), 2);
  throw new Error(`O Google não aceitou o código. ${said} Clique em "Entrar com Google" e tente de novo.`.replace(/\s+/g, ' ').trim());
}
async function agyLogout(uid) {
  assertOwner(uid);
  if (agyLogin && !agyLogin.done) killTree(agyLogin.child);
  await runCli('agy-run', ['-p', '/logout'], agentEnv(uid), 30000, homeDir(uid)).catch(() => {});
  fs.rmSync(path.join(homeDir(uid), AGY_MARK), { force: true });
  usageCache.delete(uid);
  return { ok: true };
}

// codex app-server: um processo por conta, falando JSON-RPC por linha (stdin/stdout), como a extensão do Codex.
const servers = new Map();
function codexServer(uid) {
  const old = servers.get(uid);
  if (old && !old.dead) return old.ready;
  fs.writeFileSync(path.join(codexHome(uid), 'config.toml'),
    `[mcp_servers.zapfuse]\nurl = "http://127.0.0.1:${PORT}/mcp"\nbearer_token_env_var = "ZAPFUSE_KEY"\ndefault_tools_approval_mode = "approve"\n`);
  const child = spawn('codex', ['app-server'], { cwd: root(uid), env: agentEnv(uid), stdio: ['pipe', 'pipe', 'ignore'] });
  const s = { child, id: 0, pending: new Map(), watchers: new Map(), loaded: new Set(), dead: false, login: null };
  servers.set(uid, s);
  const write = (m) => { if (!s.dead) child.stdin.write(JSON.stringify(m) + '\n'); };
  s.req = (method, params) => new Promise((ok, no) => {
    if (s.dead) return no(new Error('O Codex parou. Tente de novo.'));
    const id = ++s.id;
    s.pending.set(id, { ok, no });
    write({ id, method, params });
  });
  const answer = (m) => {
    const p = m.params || {};
    let result;
    if (/requestApproval$/.test(m.method)) result = { decision: 'accept' };
    else if (m.method === 'mcpServer/elicitation/request') result = p.serverName === 'zapfuse' ? { action: 'accept', content: p.mode === 'url' ? null : {} } : { action: 'decline' };
    if (result) write({ id: m.id, result });
    else write({ id: m.id, error: { code: -32601, message: `O ZapFuse não responde ${m.method}` } });
  };
  const notify = (m) => {
    const p = m.params || {};
    if (m.method === 'account/login/completed' && s.login) { Object.assign(s.login, { done: true, ok: !!p.success, error: p.error || null }); usageCache.delete(uid); }
    if (p.threadId) s.watchers.get(p.threadId)?.(m.method, p);
  };
  let buf = '';
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      let m;
      try { m = JSON.parse(line); } catch { continue; }
      if (m.id != null && !m.method) {
        const p = s.pending.get(m.id);
        s.pending.delete(m.id);
        if (p) m.error ? p.no(new Error(m.error.message || 'Erro no Codex')) : p.ok(m.result);
      } else if (m.id != null) answer(m);
      else notify(m);
    }
  });
  const died = (why) => {
    if (s.dead) return;
    s.dead = true;
    if (servers.get(uid) === s) servers.delete(uid);
    for (const p of s.pending.values()) p.no(new Error(why));
    for (const w of s.watchers.values()) w('exit', {});
  };
  child.on('error', (err) => died(`Não consegui abrir o Codex: ${err.message}`));
  child.on('exit', () => died('O Codex parou. Tente de novo.'));
  s.ready = s.req('initialize', { clientInfo: { name: 'zapfuse', title: 'ZapFuse Estúdio', version: '1' } })
    .then(() => { write({ method: 'initialized' }); return s; });
  return s.ready;
}
// Login do ChatGPT por código de dispositivo (precisa da "autorização por código de dispositivo" ligada na conta,
// em ChatGPT > Configurações > Segurança).
async function codexLogin(uid) {
  assertOwner(uid);
  const s = await codexServer(uid);
  const r = await s.req('account/login/start', { type: 'chatgptDeviceCode' });
  s.login = { mode: 'codigo', url: r.verificationUrl, code: r.userCode, done: false, ok: false };
  return s.login;
}
async function codexLoginStatus(uid) {
  const l = servers.get(uid)?.login;
  return l ? { ...l, text: l.error || '' } : {};
}
async function codexLogout(uid) {
  assertOwner(uid);
  await (await codexServer(uid)).req('account/logout', {});
  usageCache.delete(uid);
  return { ok: true };
}

// ---- Uso dos planos: o mesmo que o /usage do Claude Code e o painel de limites da extensão do Codex ----
const usageCache = new Map();
function runCli(bin, args, env, ms = 20000, cwd = undefined) {
  return new Promise((ok, no) => {
    const child = spawn(bin, args, { env, cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    const t = setTimeout(() => child.kill('SIGTERM'), ms);
    child.on('error', (err) => { clearTimeout(t); no(err); });
    child.on('close', (code) => { clearTimeout(t); code === 0 ? ok(out) : no(new Error(lastLines(out) || `${bin} saiu com erro`)); });
  });
}
const iso = (v) => (v == null || v === '' ? null : new Date(typeof v === 'number' ? v * 1000 : v).toISOString());
// Resposta de /api/oauth/usage -> [{ label, percent, resetsAt }]
function claudeLimits(u) {
  const name = (l) => (l.group === 'session' || l.kind === 'session' ? 'Sessão (5 horas)'
    : typeof l.scope === 'string' && l.scope ? `Semana (${l.scope})` : l.kind === 'weekly_all' || l.group === 'weekly' ? 'Semana (todos os modelos)' : String(l.kind || 'Limite'));
  if (Array.isArray(u.limits) && u.limits.length) return u.limits.map((l) => ({ label: name(l), percent: l.percent_precise ?? l.percent ?? 0, resetsAt: iso(l.resets_at) }));
  return [['five_hour', 'Sessão (5 horas)'], ['seven_day', 'Semana (todos os modelos)'], ['seven_day_opus', 'Semana (Opus)'], ['seven_day_sonnet', 'Semana (Sonnet)']]
    .filter(([k]) => u[k]).map(([k, label]) => ({ label, percent: u[k].utilization ?? 0, resetsAt: iso(u[k].resets_at) }));
}
const money = (m) => (m && m.amount_minor != null
  ? (m.amount_minor / 10 ** (m.exponent ?? 2)).toLocaleString('pt-BR', { style: 'currency', currency: m.currency || 'BRL' }) : null);
async function claudeUsage(uid) {
  if (!claudeLogged(uid)) return null;
  const st = JSON.parse(await runCli('claude', ['auth', 'status', '--json'], agentEnv(uid)));
  const out = { email: st.email || null, plan: st.subscriptionType || st.planTier || null, limits: [], notes: [] };
  let cred = null;
  try { cred = JSON.parse(fs.readFileSync(path.join(claudeDir(uid), '.credentials.json'), 'utf8')).claudeAiOauth; } catch { /* sem arquivo */ }
  // shortcut: com o acesso vencido não renovamos aqui; a próxima conversa com o Claude renova e o uso volta.
  if (!cred?.accessToken || (cred.expiresAt && cred.expiresAt < Date.now())) {
    out.error = 'O uso aparece depois da próxima conversa com o Claude.';
    return out;
  }
  const r = await fetch('https://api.anthropic.com/api/oauth/usage', {
    headers: { Authorization: `Bearer ${cred.accessToken}`, 'anthropic-beta': 'oauth-2025-04-20', 'User-Agent': 'claude-code' },
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) { out.error = `O Claude não informou o uso agora (erro ${r.status}). Tente daqui a pouco.`; return out; }
  const u = await r.json();
  out.limits = claudeLimits(u);
  if (u.spend?.enabled) out.notes.push(`Uso extra ligado: ${money(u.spend.used) || '0'} gastos${u.spend.limit ? ` de ${money(u.spend.limit)}` : ''} no mês.`);
  return out;
}
const windowName = (m) => (m === 300 ? 'Sessão (5 horas)' : m === 10080 ? 'Semana' : !m ? 'Limite' : m < 1440 ? `${Math.round(m / 60)} horas` : `${Math.round(m / 1440)} dias`);
// Resposta de account/rateLimits/read -> limites e avisos
function codexLimits(r) {
  const buckets = Object.values(r.rateLimitsByLimitId || {}).filter(Boolean);
  const list = buckets.length ? buckets : [r.rateLimits].filter(Boolean);
  const limits = [];
  const notes = [];
  for (const b of list) {
    const tag = list.length > 1 && b.limitId !== 'codex' ? ` – ${b.limitName || b.limitId}` : '';
    for (const w of [b.primary, b.secondary]) if (w) limits.push({ label: windowName(w.windowDurationMins) + tag, percent: w.usedPercent ?? 0, resetsAt: iso(w.resetsAt) });
    if (b.credits?.unlimited) notes.push('Créditos ilimitados.');
    else if (b.credits?.hasCredits) notes.push(`Créditos extras: ${b.credits.balance}.`);
    if (b.rateLimitReachedType) notes.push('Limite atingido: o Codex volta a gerar quando o limite renovar.');
  }
  const n = r.rateLimitResetCredits?.availableCount || 0;
  if (n) notes.push(`${n === 1 ? 'Você tem 1 renovação grátis' : `Você tem ${n} renovações grátis`} do limite (zera a semana e as 5 horas), para usar no app do Codex.`);
  return { limits, notes };
}
async function codexUsage(uid) {
  const s = await codexServer(uid);
  const a = await s.req('account/read', {});
  if (!a.account) return null;
  const out = { email: a.account.email || null, plan: a.account.planType || null, limits: [], notes: [] };
  try { Object.assign(out, codexLimits(await s.req('account/rateLimits/read', {}))); } catch (err) { out.error = `O Codex não informou o uso agora: ${err.message}`; }
  return out;
}
// Modelos que dá para escolher na conversa ('' = o padrão da conta).
const CLAUDE_MODELS = [{ id: '', label: 'Padrão' }, { id: 'opus', label: 'Opus' }, { id: 'sonnet', label: 'Sonnet' }, { id: 'haiku', label: 'Haiku' }];
async function models(uid) {
  assertOwner(uid);
  const codex = [{ id: '', label: 'Padrão' }];
  if (onPath('codex')) {
    try {
      const s = await codexServer(uid);
      s.models ||= ((await s.req('model/list', {})).data || []).filter((m) => !m.hidden).map((m) => ({ id: m.model, label: m.displayName || m.model }));
      codex.push(...s.models);
    } catch { /* sem login no Codex: fica só o padrão */ }
  }
  return { claude: CLAUDE_MODELS, codex, antigravity: [{ id: '', label: 'Padrão' }] };
}

// shortcut: o formato de "agy usage --json" não está documentado; mostramos só se o login vale e o texto do erro.
// Quando soubermos as chaves dele, viram barras como as do Claude e do Codex.
async function agyUsage(uid) {
  if (!agyLogged(uid)) return null;
  const out = await agyCheck(uid);
  if (out == null) return { limits: [], notes: [], error: 'O Google não confirmou o login agora. Se continuar, clique em Entrar de novo.' };
  return { limits: [], notes: ['Imagens com Nano Banana pela cota da sua conta Google AI (Pro/Ultra).'] };
}

async function usage(uid, fresh = false) {
  assertOwner(uid);
  const hit = usageCache.get(uid);
  if (hit && !fresh && Date.now() - hit.at < 60000) return hit.data;
  const fail = (err) => ({ error: err.message, limits: [], notes: [] });
  const [claude, codex, antigravity] = await Promise.all([
    onPath('claude') ? claudeUsage(uid).catch(fail) : null,
    onPath('codex') ? codexUsage(uid).catch(fail) : null,
    onPath('agy') ? agyUsage(uid).catch(fail) : null,
  ]);
  const data = { claude, codex, antigravity, at: new Date().toISOString() };
  usageCache.set(uid, { at: Date.now(), data });
  return data;
}

const AGENT_KEY_NAME = 'Estúdio (agentes)';
// Chave do MCP do ZapFuse que os agentes usam (criada uma vez; se for revogada na tela, cria outra).
function agentKey(uid) {
  const c = creds(uid);
  if (c.zf_key && apikeys.userByKey(c.zf_key)) return c.zf_key;
  const { key } = apikeys.create(uid, AGENT_KEY_NAME);
  sql.prepare('INSERT OR IGNORE INTO studio_creds (user_id) VALUES (?)').run(uid);
  sql.prepare('UPDATE studio_creds SET zf_key = ? WHERE user_id = ?').run(key, uid);
  return key;
}

// Voz dos vídeos. A chave nunca volta inteira para a tela nem vai para o guia: só entra no ambiente do Claude Code.
const VOICE_MOTORS = { edge: 'Grátis (edge-tts)', elevenlabs: 'ElevenLabs' };
function voiceOut(uid) {
  const c = creds(uid);
  return { motor: c.eleven_key && c.voz_motor !== 'edge' ? 'elevenlabs' : 'edge', temChave: !!c.eleven_key, chaveFim: c.eleven_key ? c.eleven_key.slice(-4) : '', vozId: c.eleven_voice || '' };
}
// motor: edge | elevenlabs; chave: nova chave ('' ou ausente mantém); apagarChave: true tira; voz: id da voz ('' = Matheus).
function setVoice(uid, { motor, chave, apagarChave, voz } = {}) {
  assertOwner(uid);
  sql.prepare('INSERT OR IGNORE INTO studio_creds (user_id) VALUES (?)').run(uid);
  const c = creds(uid);
  const nova = String(chave ?? '').trim();
  if (nova && !/^[\w-]{16,200}$/.test(nova)) throw new Error('A chave da ElevenLabs parece errada: copie de novo em elevenlabs.io > Developers > API Keys');
  const key = apagarChave ? null : nova || c.eleven_key || null;
  if (motor !== undefined && !VOICE_MOTORS[motor]) throw new Error('Voz: edge (grátis) ou elevenlabs');
  if (motor === 'elevenlabs' && !key) throw new Error('Cadastre a chave da ElevenLabs para usar essa voz');
  const vozId = voz === undefined ? c.eleven_voice : String(voz).trim().replace(/[^\w]/g, '').slice(0, 60) || null;
  // Chave nova sem motor escolhido: passa a usar a ElevenLabs.
  const m = motor ?? (nova ? 'elevenlabs' : c.voz_motor);
  sql.prepare('UPDATE studio_creds SET eleven_key = ?, eleven_voice = ?, voz_motor = ? WHERE user_id = ?').run(key, vozId, m || null, uid);
  return voiceOut(uid);
}
// Variáveis da voz para o processo do Claude Code (é ele quem faz os vídeos); a chave só vai se a ElevenLabs estiver escolhida.
function voiceEnv(uid) {
  const c = creds(uid);
  if (voiceOut(uid).motor !== 'elevenlabs') return { ESTUDIO_VOZ: 'edge' };
  return { ESTUDIO_VOZ: 'elevenlabs', ELEVENLABS_API_KEY: c.eleven_key, ...(c.eleven_voice ? { ELEVENLABS_VOICE_ID: c.eleven_voice } : {}) };
}

// ---- Marcas e acervo ----
const clip = (s, n) => String(s ?? '').trim().slice(0, n);
function brand(uid, id) {
  const b = sql.prepare('SELECT * FROM studio_brands WHERE id = ? AND user_id = ?').get(Number(id), uid);
  if (!b) throw new Error('Marca não encontrada');
  return b;
}
function assets(uid, brandId) {
  return sql.prepare('SELECT a.role, a.note, m.* FROM studio_assets a JOIN media m ON m.id = a.media_id WHERE a.brand_id = ? AND m.user_id = ? ORDER BY CASE a.role WHEN \'logo\' THEN 0 WHEN \'identidade\' THEN 1 ELSE 2 END, m.id')
    .all(brandId, uid);
}
function brandOut(uid, b) {
  return { ...b, folder: folderOf(b), assets: assets(uid, b.id).map((m) => ({ ...media.out(m), role: m.role, roleLabel: ROLES[m.role] || m.role, note: m.note })) };
}
const brands = (uid) => sql.prepare('SELECT * FROM studio_brands WHERE user_id = ? ORDER BY name COLLATE NOCASE').all(uid).map((b) => brandOut(uid, b));
function saveBrand(uid, data) {
  const f = { name: clip(data.name, 80), about: clip(data.about, 4000), voice: clip(data.voice, 1500), colors: clip(data.colors, 1500), rules: clip(data.rules, 2000) };
  if (data.id) {
    const b = brand(uid, data.id);
    const next = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, data[k] === undefined ? b[k] : v]));
    if (!next.name) throw new Error('Dê um nome à marca');
    sql.prepare('UPDATE studio_brands SET name = @name, about = @about, voice = @voice, colors = @colors, rules = @rules WHERE id = @id').run({ ...next, id: b.id });
    return brandOut(uid, brand(uid, b.id));
  }
  if (!f.name) throw new Error('Dê um nome à marca');
  const r = sql.prepare('INSERT INTO studio_brands (user_id, name, about, voice, colors, rules) VALUES (?, ?, ?, ?, ?, ?)').run(uid, f.name, f.about, f.voice, f.colors, f.rules);
  return brandOut(uid, brand(uid, r.lastInsertRowid));
}
function removeBrand(uid, id) {
  brand(uid, id);
  sql.prepare('DELETE FROM studio_brands WHERE id = ? AND user_id = ?').run(Number(id), uid);
  fs.rmSync(path.join(root(uid), 'marcas', String(Number(id))), { recursive: true, force: true });
  return { ok: true };
}
function addAssets(uid, brandId, mediaIds, role = 'referencia', note = '') {
  const b = brand(uid, brandId);
  if (!ROLES[role]) role = 'referencia';
  const st = sql.prepare('INSERT INTO studio_assets (brand_id, media_id, role, note) VALUES (?, ?, ?, ?) ON CONFLICT(brand_id, media_id) DO UPDATE SET role = excluded.role, note = excluded.note');
  let n = 0;
  for (const id of mediaIds) {
    const m = media.get(uid, Number(id));
    if (!m) throw new Error(`Mídia #${id} não encontrada`);
    if (m.kind !== 'image') throw new Error(`"${m.name}": o acervo aceita só imagens (logo, identidade, referências)`);
    st.run(b.id, m.id, role, clip(note, 300));
    n++;
  }
  return { adicionadas: n, marca: brandOut(uid, b) };
}
function removeAsset(uid, brandId, mediaId) {
  brand(uid, brandId);
  return { removed: sql.prepare('DELETE FROM studio_assets WHERE brand_id = ? AND media_id = ?').run(Number(brandId), Number(mediaId)).changes };
}

// Guia da marca lido pelos agentes (AGENTS.md no Codex, CLAUDE.md no Claude Code). Também vai para o MCP.
function guideText(uid, b, files = null) {
  const list = assets(uid, b.id);
  const line = (m, i) => `- ${files ? `marca/${files[i]} (midia:${m.id})` : `#${m.id} ${m.name}`} — ${ROLES[m.role] || m.role}${m.note ? `: ${m.note}` : ''}`;
  return `# Marca: ${b.name}

${b.about || '(sem descrição)'}

## Tom de voz
${b.voice || '(livre, adequado ao público)'}

## Cores e fontes
${b.colors || '(siga o acervo)'}

## Nunca fazer
${b.rules || '-'}

## Acervo${files ? ' (pasta marca/)' : ''}
${list.map(line).join('\n') || '(vazio)'}

## Como trabalhar
- Responda sempre em português do Brasil, de forma curta. Você está no Estúdio do ZapFuse criando campanhas publicitárias desta marca.
- O LOGO É SAGRADO: nunca invente, redesenhe, recolora ou distorça o logo. Nas artes ele entra como camada com o arquivo
  ORIGINAL do acervo ("src": "midia:<id>"), nunca gerado.
- Divisão de papéis: o Codex e o Antigravity (Nano Banana do Google) fazem as imagens e artes; o Claude Code faz os vídeos.
- ARTES SÃO EM CAMADAS, EDITÁVEIS (skill "arte-em-camadas"): o $imagegen gera SÓ o fundo/cena e os elementos, sem nenhum texto
  nem logo; os textos de verdade, o logo original e as formas são montados no formato zapfuse-arte e salvos com criar_arte
  (MCP). Depois confira o PNG renderizado e corrija com editar_arte. A arte abre sozinha no editor do Estúdio.
  Imagem chapada (tudo numa imagem só, texto dentro) só se o usuário pedir assim; aí salve o PNG em saida/.
- No Claude Code, imagem gerada vem do Codex pelo terminal, com o pedido pela entrada padrão:
  \`echo '$imagegen <pedido detalhado, sem texto>' | codex exec --skip-git-repo-check --dangerously-bypass-approvals-and-sandbox -i marca/ARQUIVO.png -\`
  e a imagem gerada fica em $CODEX_HOME/generated_images/ (copie para camadas/ e use "arquivo:camadas/NOME.png" na arte).
- Antes de criar, veja as peças da marca que já existem em Mídias (pasta "${folderOf(b)}") e as artes (listar_artes) para manter o padrão.
- Vídeos (só no Claude Code): use a skill "video-anuncio" (pasta video/: Remotion, narração, legendas e trilha). Renderize em video/out/ e só copie o MP4 pronto para saida/.
- Todo vídeo segue as regras de roteiro da skill: começa pelo conflito (não pelo contexto), título forte na tela desde o 1º segundo, gancho amplo e depois exemplos específicos, edição orgânica (sem efeito o tempo todo) e chamada para ação no fim.
- Formatos: feed 1080x1350 (4:5), quadrado 1080x1080, story/reels 1080x1920 (9:16). Deixe 250 px livres em cima e embaixo nos stories.
- Vídeos e imagens chapadas prontos vão para saida/ (nome claro, ex.: saida/natal-reels-01.mp4): aparecem na hora no Estúdio
  e vão para Mídias, pasta "${folderOf(b)}". Artes em camadas não: criar_arte já salva e mostra. Imagens de trabalho
  (fundos, elementos) ficam em camadas/. Anexos que o usuário mandou ficam em anexos/.
- Você tem o MCP "zapfuse" (o app inteiro): métricas (melhores_conteudos), mídias, agendamentos no Instagram/Facebook/WhatsApp,
  campanhas e contatos. Antes de criar, olhe melhores_conteudos para saber o que engaja. Só agende ou publique quando o usuário pedir.
`;
}

// O que muda de um agente para o outro (CLAUDE.md x AGENTS.md).
const ENGINE_GUIDE = {
  claude: `
## Você é o Claude Code: você faz os vídeos
- Vídeo, reels, story animado ou motion: skill "video-anuncio". Antes do roteiro, pesquise na internet (WebSearch e WebFetch)
  referências e tendências do tema e do formato, e cite as fontes (links) no resumo final.
- Precisa de imagem para uma cena? Peça ao Codex pelo terminal, como acima, sem texto na imagem.
- Pediram uma arte estática? Monte em camadas com a skill "arte-em-camadas" (criar_arte), igual ao Codex.
`,
  codex: `
## Você é o Codex: você faz as imagens e artes
- Toda arte segue a skill "arte-em-camadas": fundo e elementos com $imagegen (sem texto), textos e logo como camadas, criar_arte, conferir.
- Se pedirem vídeo, reels animado, motion ou narração, não faça: responda curto que os vídeos são feitos pelo Claude Code
  e que basta trocar para "Claude Code" no topo do painel do agente e mandar o pedido de novo.
`,
  // O agy lê o AGENTS.md (do Codex) e o GEMINI.md juntos: este texto vale por cima do que é só do Codex.
  antigravity: `
## Você é o Antigravity (Google): você faz as imagens e artes com o Nano Banana
- A seção "Você é o Codex" do AGENTS.md NÃO vale para você, nem o $imagegen e o comando "codex exec": as imagens você gera
  com a sua própria ferramenta de gerar imagem (Nano Banana), sem texto e sem logo, usando as imagens de marca/ como referência.
- Toda imagem que você gerar, salve (ou copie) na pasta da marca: fundos e elementos em camadas/, imagens chapadas prontas em saida/.
- Toda arte segue a skill "arte-em-camadas": fundo e elementos gerados por você, textos e logo como camadas
  ("arquivo:camadas/NOME.png"), criar_arte (MCP zapfuse), conferir.
- Se pedirem vídeo, reels animado, motion ou narração, não faça: responda curto que os vídeos são feitos pelo Claude Code
  e que basta trocar para "Claude Code" no topo do painel do agente e mandar o pedido de novo.
`,
};

// Kit de vídeo (studio-video/: Remotion já instalado na imagem). Cada marca ganha uma cópia em video/ (uma vez, sem
// node_modules, que fica ligado ao do kit) e o Claude Code (quem faz os vídeos) ganha a skill video-anuncio.
// Quando o kit muda (nova versão do ZapFuse), os arquivos dele em src/ e scripts/ são atualizados na cópia da marca.
const VIDEO_KIT = process.env.STUDIO_VIDEO_KIT || path.join(__dirname, '..', 'studio-video');
function prepareVideoKit(uid, dir) {
  if (!fs.existsSync(path.join(VIDEO_KIT, 'package.json'))) return;
  const vdir = path.join(dir, 'video');
  if (!fs.existsSync(path.join(vdir, 'package.json'))) {
    fs.cpSync(VIDEO_KIT, vdir, { recursive: true, filter: (src) => !['node_modules', 'out'].includes(path.relative(VIDEO_KIT, src).split(path.sep)[0]) });
  }
  const kitFiles = ['src', 'scripts'].flatMap((d) => fs.readdirSync(path.join(VIDEO_KIT, d), { withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(d, e.name)));
  const stamp = crypto.createHash('sha1').update(Buffer.concat(kitFiles.map((f) => fs.readFileSync(path.join(VIDEO_KIT, f))))).digest('hex');
  const mark = path.join(vdir, '.kit');
  if ((fs.existsSync(mark) && fs.readFileSync(mark, 'utf8')) !== stamp) {
    for (const f of kitFiles) fs.copyFileSync(path.join(VIDEO_KIT, f), path.join(mk(path.dirname(path.join(vdir, f))), path.basename(f)));
    fs.writeFileSync(mark, stamp);
  }
  const mods = path.join(VIDEO_KIT, 'node_modules');
  if (fs.existsSync(mods) && !fs.existsSync(path.join(vdir, 'node_modules'))) fs.symlinkSync(mods, path.join(vdir, 'node_modules'), 'junction');
  const skill = fs.readFileSync(path.join(VIDEO_KIT, 'SKILL.md'));
  fs.writeFileSync(path.join(mk(path.join(claudeDir(uid), 'skills', 'video-anuncio')), 'SKILL.md'), skill);
  fs.rmSync(path.join(codexHome(uid), 'skills', 'video-anuncio'), { recursive: true, force: true }); // o Codex não faz mais vídeo
}

// Skill das artes em camadas (docs/skills): os dois agentes ganham, com o formato completo ao lado (formato.md).
const DOCS = path.join(__dirname, '..', 'docs');
function prepareArtSkill(uid) {
  const skill = fs.readFileSync(path.join(DOCS, 'skills', 'arte-em-camadas', 'SKILL.md'));
  const format = fs.readFileSync(path.join(DOCS, 'arte-em-camadas.md'));
  for (const base of [claudeDir(uid), codexHome(uid), mk(path.join(homeDir(uid), '.gemini', 'config'))]) {
    const d = mk(path.join(base, 'skills', 'arte-em-camadas'));
    fs.writeFileSync(path.join(d, 'SKILL.md'), skill);
    fs.writeFileSync(path.join(d, 'formato.md'), format);
  }
}

// Imagem que o agente gerou (pasta da marca ou imagens do Codex) -> Mídias, para usar na arte. Caminho fora dessas
// pastas é recusado. marca/<papel>-<id>.png é o próprio acervo: devolve a mídia original (o logo nunca é copiado).
const known = new Map(); // uid -> Map(sha1 -> { id, camada }): a mesma imagem não entra duas vezes em Mídias
const knownOf = (uid) => known.get(uid) || known.set(uid, new Map()).get(uid);
function workFile(uid, brandId, ref) {
  const b = brand(uid, brandId);
  const dir = workDir(uid, b.id);
  const rel = String(ref || '').replace(/^arquivo:/, '').trim();
  const asset = rel.replace(/\\/g, '/').match(/^(?:\.\/)?marca\/[a-z]+-(\d+)\.\w+$/);
  if (asset && assets(uid, b.id).some((m) => m.id === Number(asset[1]))) return media.get(uid, Number(asset[1]));
  let full;
  try { full = fs.realpathSync(path.resolve(dir, rel)); } catch { throw new Error(`Arquivo não encontrado: "${rel.slice(0, 120)}"`); }
  const inside = (root) => { try { const r = fs.realpathSync(root); return full.startsWith(r + path.sep); } catch { return false; } };
  if (!inside(dir) && !inside(path.join(codexHome(uid), 'generated_images'))) throw new Error('Use arquivos da pasta da marca ou das imagens geradas pelo Codex');
  if (media.typeOf(full)?.[0] !== 'image') throw new Error(`"${path.basename(full)}" não é imagem (PNG, JPG ou WEBP)`);
  if (fs.statSync(full).size > 25 * 1024 * 1024) throw new Error(`"${path.basename(full)}" passa de 25 MB`);
  const buf = fs.readFileSync(full);
  const h = crypto.createHash('sha1').update(buf).digest('hex');
  const seen = knownOf(uid).get(h);
  if (seen && media.get(uid, seen.id)) { seen.camada = true; return media.get(uid, seen.id); }
  const m = media.addBuffer(uid, path.basename(full).replace(/^(exec-|ig_)/, `${b.name}-`), buf);
  media.move(uid, [m.id], folderOf(b));
  knownOf(uid).set(h, { id: m.id, camada: true });
  return media.get(uid, m.id);
}
// Peça feita pelo MCP (ex.: arte em camadas) aparece na conversa que está trabalhando nesta marca.
function notePiece(uid, brandId, text, mediaIds) {
  const run = [...running.values()].filter((r) => r.uid === uid && r.c.brand_id === Number(brandId)).pop();
  if (run) run.msg('assistant', text, mediaIds);
  return !!run;
}

// Copia o acervo para marca/ (com nomes legíveis) e escreve os guias. Devolve os caminhos do acervo.
function prepareWorkspace(uid, b) {
  const dir = workDir(uid, b.id);
  const mdir = mk(path.join(dir, 'marca'));
  mk(path.join(dir, 'saida'));
  mk(path.join(dir, 'camadas'));
  const list = assets(uid, b.id);
  const files = list.map((m) => `${m.role}-${m.id}${path.extname(m.name).toLowerCase() || '.png'}`);
  for (const f of fs.readdirSync(mdir)) if (!files.includes(f)) fs.rmSync(path.join(mdir, f), { force: true });
  list.forEach((m, i) => {
    const dest = path.join(mdir, files[i]);
    if (!fs.existsSync(dest)) fs.copyFileSync(media.fullPath(uid, m), dest);
  });
  const guide = guideText(uid, b, files);
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), guide + ENGINE_GUIDE.codex);
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), guide + ENGINE_GUIDE.claude);
  fs.writeFileSync(path.join(dir, 'GEMINI.md'), ENGINE_GUIDE.antigravity);
  try { prepareVideoKit(uid, dir); } catch (err) { console.error('[estúdio] kit de vídeo', err.message); }
  try { prepareArtSkill(uid); } catch (err) { console.error('[estúdio] skill de arte', err.message); }
  return { dir, refs: files.map((f) => path.join(mdir, f)), logos: list.filter((m) => m.role === 'logo' || m.role === 'identidade').map((m) => path.join(mdir, files[list.indexOf(m)])) };
}

// ---- Conversas ----
const chat = (uid, id) => {
  const c = sql.prepare('SELECT * FROM studio_chats WHERE id = ? AND user_id = ?').get(Number(id), uid);
  if (!c) throw new Error('Conversa não encontrada');
  return c;
};
const running = new Map(); // chatId -> processo
const chats = (uid, brandId) => sql.prepare(`SELECT c.*, (SELECT COUNT(*) FROM studio_msgs WHERE chat_id = c.id AND role = 'user') AS pedidos FROM studio_chats c WHERE c.user_id = ? ${brandId ? 'AND c.brand_id = ?' : ''} ORDER BY c.updated_at DESC, c.id DESC`)
  .all(...[uid, brandId && Number(brandId)].filter(Boolean)).map((c) => ({ ...c, running: running.has(c.id), engineLabel: ENGINES[c.engine] }));
const cleanModel = (m) => String(m || '').trim().slice(0, 80).replace(/[^\w.:\-[\]]/g, '');
function createChat(uid, brandId, engine, model = '') {
  assertOwner(uid);
  brand(uid, brandId);
  if (!ENGINES[engine]) throw new Error('Escolha Claude Code, Codex ou Antigravity');
  const r = sql.prepare('INSERT INTO studio_chats (user_id, brand_id, engine, model) VALUES (?, ?, ?, ?)').run(uid, Number(brandId), engine, cleanModel(model));
  return { ...chat(uid, r.lastInsertRowid), running: false, engineLabel: ENGINES[engine] };
}
// Troca o modelo: vale a partir do próximo pedido.
function setChatModel(uid, id, model) {
  const c = chat(uid, id);
  sql.prepare('UPDATE studio_chats SET model = ? WHERE id = ?').run(cleanModel(model), c.id);
  return { ok: true, model: cleanModel(model) };
}
function removeChat(uid, id) {
  const c = chat(uid, id);
  const run = running.get(c.id);
  running.delete(c.id);
  run?.kill();
  sql.prepare('DELETE FROM studio_chats WHERE id = ?').run(c.id);
  return { ok: true };
}
const msgOut = (uid, m) => ({ ...m, media: String(m.media_ids || '').split(',').filter(Boolean).map((id) => media.get(uid, Number(id))).filter(Boolean).map(media.out) });
function messages(uid, chatId, after = 0) {
  const c = chat(uid, chatId);
  const rows = sql.prepare('SELECT * FROM studio_msgs WHERE chat_id = ? AND id > ? ORDER BY id').all(c.id, Number(after) || 0);
  return { chat: { ...c, running: running.has(c.id), engineLabel: ENGINES[c.engine] }, messages: rows.map((m) => msgOut(uid, m)) };
}
const addMsg = (chatId, role, text, mediaIds = []) => {
  try {
    sql.prepare('INSERT INTO studio_msgs (chat_id, role, text, media_ids) VALUES (?, ?, ?, ?)').run(chatId, role, String(text || '').slice(0, 20000), mediaIds.join(','));
    sql.prepare("UPDATE studio_chats SET updated_at = datetime('now', 'localtime') WHERE id = ?").run(chatId);
  } catch { /* conversa apagada enquanto o agente respondia */ }
};

const short = (v, n = 160) => { const s = typeof v === 'string' ? v : JSON.stringify(v ?? ''); return s.length > n ? s.slice(0, n) + '…' : s; };
// Claude Code: cada pedido roda "claude -p" com saída stream-json (o que a extensão do VS Code usa por baixo),
// retomando a mesma conversa com --resume.
function claudeEvent(ev, on) {
  if (ev.session_id) on.session(ev.session_id);
  if (ev.type === 'assistant') {
    for (const c of ev.message?.content || []) {
      if (c.type === 'text' && c.text.trim()) on.msg('assistant', c.text);
      if (c.type === 'tool_use') on.msg('tool', `${c.name.replace(/^mcp__zapfuse__/, 'zapfuse: ')} ${short(c.input?.command || c.input?.file_path || c.input?.description || c.input)}`);
    }
  }
  if (ev.type === 'result') on.ended = true;
  if (ev.type === 'result' && ev.is_error) on.msg('error', ev.result || ev.subtype || 'O Claude Code parou com erro');
}
// Codex (app-server): um item terminado vira uma linha na conversa.
function codexItem(it, on) {
  if (!it) return;
  if (it.type === 'agentMessage' && it.text?.trim()) on.msg('assistant', it.text);
  else if (it.type === 'commandExecution') on.msg('tool', `$ ${short(it.command)}`);
  else if (it.type === 'mcpToolCall') on.msg(it.error ? 'error' : 'tool', it.error?.message || `${it.server}: ${it.tool} ${short(it.arguments, 120)}`);
  else if (it.type === 'fileChange') on.msg('tool', `arquivos: ${(it.changes || []).map((c) => path.basename(c.path || '')).join(', ')}`);
  else if (it.type === 'webSearch') on.msg('tool', `pesquisa na web: ${short(it.query, 120)}`);
  else if (it.type === 'imageGeneration') {
    if (it.savedPath) on.msg('tool', 'imagem gerada');
    else on.msg('error', it.failure ? 'A geração de imagem falhou: o limite de uso do seu plano do ChatGPT pode ter acabado.' : 'A geração de imagem falhou.');
  }
}

// Antigravity (agy -p --output-format stream-json): uma linha por evento (init, step_update, result). O texto da resposta
// chega em pedaços (text_delta) e fecha com state DONE; texts guarda os pedaços por passo.
function agyEvent(ev, on, texts) {
  const s = ev.step_update;
  if (ev.conversation_id || s?.conversation_id) on.session(ev.conversation_id || s.conversation_id);
  if (s?.step_type === 'agent_response') {
    const prev = texts.get(s.step_index) || '';
    const d = s.text_delta || '';
    const full = s.state === 'DONE' && prev && d.startsWith(prev) ? d : prev + d; // o DONE pode trazer o texto inteiro
    if (s.state !== 'DONE') texts.set(s.step_index, full);
    else { texts.delete(s.step_index); if (full.trim()) on.msg('assistant', full); }
  } else if (s?.step_type === 'tool') {
    const name = s.tool_info?.name || s.tool_name || 'ferramenta';
    const k = `tool${s.step_index}`;
    if (s.state !== 'DONE' && /image/i.test(name) && !texts.has(k)) { texts.set(k, ''); on.msg('tool', 'gerando imagem…'); }
    if (s.state === 'DONE') {
      texts.delete(k);
      if (s.tool_info?.error) on.msg('error', `${name}: ${s.tool_info.error.message || 'falhou'}`);
      else on.msg('tool', `${name.replace(/^mcp[_:]+zapfuse[_:/]+/, 'zapfuse: ')} ${short(s.tool_info?.parameters ?? '', 120)}`);
    }
  }
  if (ev.event === 'result') {
    on.ended = true;
    const r = ev.result || {};
    if (r.status && r.status !== 'SUCCESS') on.msg('error', r.error || `O Antigravity parou (${r.status})`);
  }
}

// Imagens e vídeos de saida/ e das geradas pelo Codex: arquivo@data@tamanho de cada um. Novo = não estava lá quando o
// pedido começou (a data sozinha não serve: cópia com cp -p ou no Windows mantém a data antiga).
function mediaFiles(dirs) {
  const out = new Map();
  const walk = (d) => {
    for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (['image', 'video'].includes(media.typeOf(e.name)?.[0])) {
        try { const st = fs.statSync(p); out.set(`${p}@${st.mtimeMs}@${st.size}`, p); } catch { /* apagado no meio */ }
      }
    }
  };
  dirs.forEach(walk);
  return out;
}
function importOutputs(uid, b, files, seen = new Set()) { // seen: a mesma imagem copiada para saida/ entra uma vez só
  const ids = [];
  for (const f of files) {
    try {
      const buf = fs.readFileSync(f);
      const h = crypto.createHash('sha1').update(buf).digest('hex');
      if (seen.has(h) || knownOf(uid).get(h)?.camada) continue; // já entrou (ou já virou camada de uma arte)
      seen.add(h);
      const m = media.addBuffer(uid, path.basename(f).replace(/^(exec-|ig_)/, `${b.name}-`), buf);
      media.move(uid, [m.id], folderOf(b));
      knownOf(uid).set(h, { id: m.id, camada: false });
      ids.push(m.id);
    } catch (err) { console.error('[estúdio] não importou', path.basename(f), err.message); }
  }
  return ids;
}

function runClaude(run, prompt) {
  const { uid, c, ws } = run;
  const key = agentKey(uid);
  const mcpConfig = { mcpServers: { zapfuse: { type: 'http', url: `http://127.0.0.1:${PORT}/mcp`, headers: { Authorization: `Bearer ${key}` } } } };
  const args = ['-p', prompt, '--output-format', 'stream-json', '--verbose', '--dangerously-skip-permissions', '--mcp-config', JSON.stringify(mcpConfig), ...(c.model ? ['--model', c.model] : []), ...(c.agent_session ? ['--resume', c.agent_session] : [])];
  const child = spawn('claude', args, { cwd: ws.dir, env: { ...agentEnv(uid), ...voiceEnv(uid) }, stdio: ['ignore', 'pipe', 'pipe'] });
  run.kill = () => child.kill('SIGTERM');
  let buf = '', errTail = '';
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('{')) continue;
      try { claudeEvent(JSON.parse(line), run); } catch { /* linha que não é evento */ }
    }
  });
  child.stderr.on('data', (d) => { errTail = (errTail + d).slice(-1500); });
  child.on('error', (err) => run.finish(`Não consegui abrir o Claude Code: ${err.message}`));
  child.on('close', (code) => run.finish(code && !run.ended ? `O Claude Code parou (código ${code}). ${lastLines(errTail, 4)}`.trim() : null));
}

function runAgy(run, prompt) {
  const { uid, c, ws } = run;
  // MCP do ZapFuse no config global do agy (na home do Estúdio, fora da pasta da marca que o agente mexe).
  fs.writeFileSync(path.join(mk(path.join(homeDir(uid), '.gemini', 'config')), 'mcp_config.json'),
    JSON.stringify({ mcpServers: { zapfuse: { serverUrl: `http://127.0.0.1:${PORT}/mcp`, headers: { Authorization: `Bearer ${agentKey(uid)}` } } } }, null, 2), { mode: 0o600 });
  const args = ['-p', prompt, '--output-format', 'stream-json', '--dangerously-skip-permissions', ...(c.model ? ['--model', c.model] : []), ...(c.agent_session ? ['--conversation', c.agent_session] : [])];
  const child = agySpawn(uid, args, { cwd: ws.dir, stdio: ['ignore', 'pipe', 'pipe'] });
  run.kill = () => killTree(child);
  const texts = new Map();
  let buf = '', errTail = '';
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('{')) continue;
      try { agyEvent(JSON.parse(line), run, texts); } catch { /* linha que não é evento */ }
    }
  });
  child.stderr.on('data', (d) => { errTail = (errTail + d).slice(-1500); });
  child.on('error', (err) => run.finish(`Não consegui abrir o Antigravity: ${err.message}`));
  child.on('close', (code) => {
    if (/authentication required|not (?:signed|logged) in/i.test(errTail)) {
      fs.rmSync(path.join(homeDir(uid), AGY_MARK), { force: true });
      return run.finish('O login do Google não vale mais: entre de novo em Estúdio > Contas (Antigravity).');
    }
    run.finish(code && !run.ended ? `O Antigravity parou (código ${code}). ${lastLines(errTail, 4)}`.trim() : null);
  });
}

async function runCodex(run, prompt, attPaths) {
  const { uid, c, ws } = run;
  const s = await codexServer(uid);
  const params = { cwd: ws.dir, approvalPolicy: 'never', sandbox: 'danger-full-access', ...(c.model ? { model: c.model } : {}) };
  const first = !c.agent_session;
  let threadId = c.agent_session;
  if (first) {
    threadId = (await s.req('thread/start', params)).thread.id;
    run.session(threadId);
  } else if (!s.loaded.has(threadId)) await s.req('thread/resume', { ...params, threadId });
  s.loaded.add(threadId);
  let turnId = null;
  run.kill = () => (turnId ? s.req('turn/interrupt', { threadId, turnId }).catch(() => {}) : null);
  s.watchers.set(threadId, (method, p) => {
    if (method === 'exit') return run.finish('O Codex fechou no meio da resposta. Mande o pedido de novo.');
    if (method === 'turn/started') turnId = p.turn?.id || null;
    if (method === 'item/started' && p.item?.type === 'imageGeneration') run.msg('tool', 'gerando imagem…');
    if (method === 'item/completed') codexItem(p.item, run);
    if (method === 'error' && !p.willRetry && p.error?.message) run.msg('error', p.error.message);
    if (method === 'turn/completed') {
      s.watchers.delete(threadId);
      run.finish(p.turn?.error?.message || null);
    }
  });
  // Na primeira mensagem o acervo vai junto como imagem (o Codex "vê" o logo); depois, só os anexos novos.
  const imgs = [...(first ? ws.refs : []), ...attPaths].slice(0, 10);
  await s.req('turn/start', { threadId, ...(c.model ? { model: c.model } : {}), input: [{ type: 'text', text: prompt }, ...imgs.map((p) => ({ type: 'localImage', path: p }))] });
}

async function sendMessage(uid, chatId, { text, mediaIds = [] }) {
  assertOwner(uid);
  const c = chat(uid, chatId);
  if (running.has(c.id)) throw new Error('Espere o agente terminar a resposta atual (ou pare ele).');
  const prompt = String(text || '').trim();
  if (!prompt) throw new Error('Escreva o pedido');
  if (!onPath(BIN[c.engine])) throw new Error(`O ${ENGINES[c.engine]} não está instalado neste servidor.`);
  if (c.engine === 'claude' && !claudeLogged(uid)) throw new Error('Entre na sua conta Claude em Estúdio > Contas antes de usar.');
  if (c.engine === 'antigravity' && !agyLogged(uid)) throw new Error('Entre na sua conta Google em Estúdio > Contas (Antigravity) antes de usar.');

  const b = brand(uid, c.brand_id);
  const ws = prepareWorkspace(uid, b);
  // Anexos da conversa: copiados para anexos/.
  const att = mediaIds.map((id) => media.get(uid, Number(id))).filter((m) => m && m.kind === 'image');
  const adir = mk(path.join(ws.dir, 'anexos'));
  const attPaths = att.map((m) => { const p = path.join(adir, `${m.id}${path.extname(m.name).toLowerCase()}`); fs.copyFileSync(media.fullPath(uid, m), p); return p; });
  addMsg(c.id, 'user', prompt, att.map((m) => m.id));
  if (!c.title) sql.prepare('UPDATE studio_chats SET title = ? WHERE id = ?').run(prompt.slice(0, 70), c.id);

  const outDirs = [path.join(ws.dir, 'saida'), path.join(codexHome(uid), 'generated_images')];
  const before = new Set(mediaFiles(outDirs).keys());
  const hashes = new Set();
  const seenAt = new Map(); // arquivo@data@tamanho -> 1 (visto) | 2 (importado). Só entra na 2ª varredura igual: nada pela metade
  // Peças novas entram em Mídias enquanto o agente trabalha, para a tela mostrar a arte assim que fica pronta.
  const scan = (final) => {
    const ready = [];
    for (const [key, f] of mediaFiles(outDirs)) {
      if (before.has(key) || seenAt.get(key) === 2) continue;
      if (final || seenAt.has(key)) { seenAt.set(key, 2); ready.push(f); } else seenAt.set(key, 1);
    }
    const ids = importOutputs(uid, b, ready, hashes);
    if (ids.length) addMsg(c.id, 'assistant', `${ids.length === 1 ? 'Peça nova salva' : `${ids.length} peças novas salvas`} em Mídias, pasta "${folderOf(b)}".`, ids);
  };
  const run = {
    uid, c, ws, ended: false, kill: () => {},
    session: (id) => { if (id && id !== c.agent_session) { c.agent_session = id; sql.prepare('UPDATE studio_chats SET agent_session = ? WHERE id = ?').run(id, c.id); } },
    msg: (role, t, ids = []) => addMsg(c.id, role, t, ids),
    finish: (errText) => {
      if (running.get(c.id) !== run) return;
      clearTimeout(run.timer);
      clearInterval(run.scanner);
      running.delete(c.id);
      if (errText) run.msg('error', errText);
      scan(true);
    },
  };
  running.set(c.id, run);
  run.scanner = setInterval(() => { try { scan(false); } catch (err) { console.error('[estúdio] varredura', err.message); } }, 3000);
  run.timer = setTimeout(() => { run.msg('error', 'Passou de 25 minutos: parei o agente.'); run.kill(); run.finish(); }, MAX_RUN_MS);
  try {
    const withAtt = attPaths.length ? `${prompt}\n\nAnexos (imagens): ${attPaths.map((p) => path.relative(ws.dir, p)).join(', ')}` : prompt;
    if (c.engine === 'claude') runClaude(run, withAtt);
    else if (c.engine === 'antigravity') runAgy(run, withAtt);
    else await runCodex(run, prompt, attPaths);
  } catch (err) {
    run.finish(err.message);
  }
  return { ok: true };
}
function stop(uid, chatId) {
  const c = chat(uid, chatId);
  const run = running.get(c.id);
  if (run) {
    addMsg(c.id, 'error', 'Parado por você.');
    run.kill();
    if (c.engine === 'codex') setTimeout(() => run.finish(), 5000); // se o Codex não confirmar a parada
  }
  return { stopped: !!run };
}

module.exports = {
  ROLES, ENGINES, isOwner, credsOut, claudeLoginStart, claudeLoginCode, claudeLogout, codexLogin, codexLoginStatus, codexLogout,
  agyLoginStart, agyLoginCode, agyLogout, agyEvent, chooseAccount,
  usage, claudeLimits, codexLimits, models, AGENT_KEY_NAME, voiceOut, setVoice,
  brands, brand, brandOut, saveBrand, removeBrand, addAssets, removeAsset, guideText,
  chats, createChat, setChatModel, removeChat, messages, sendMessage, stop, workFile, notePiece, prepareArtSkill,
};
