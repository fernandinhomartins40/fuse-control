// Estúdio: marcas com acervo (logo, identidade visual, referências) e agentes de IA (Claude Code e Codex)
// rodando na própria VPS, na pasta da marca, com o MCP do ZapFuse. O que o agente salva em saida/ (e as imagens
// geradas pelo Codex) vai sozinho para Mídias, na pasta "Estúdio - <marca>".
const fs = require('fs');
const path = require('path');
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
    claude_token TEXT,
    zf_key       TEXT
  );
`);

const ROLES = { logo: 'Logo', identidade: 'Identidade visual', produto: 'Produto / tela do app', referencia: 'Referência de estilo', pessoa: 'Pessoa / modelo' };
const ENGINES = { claude: 'Claude Code', codex: 'Codex' };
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

// ---- Acesso às contas (Claude e ChatGPT) ----
const creds = (uid) => sql.prepare('SELECT * FROM studio_creds WHERE user_id = ?').get(uid) || {};
const codexLogged = (uid) => fs.existsSync(path.join(codexHome(uid), 'auth.json'));
function onPath(bin) {
  return (process.env.PATH || '').split(path.delimiter).some((d) => ['', '.cmd', '.exe'].some((x) => fs.existsSync(path.join(d, bin + x))));
}
function credsOut(uid) {
  return { owner: isOwner(uid), claude: !!creds(uid).claude_token, codex: codexLogged(uid), installed: { claude: onPath('claude'), codex: onPath('codex') } };
}
function saveCreds(uid, { claudeToken, codexAuth }) {
  assertOwner(uid);
  sql.prepare('INSERT OR IGNORE INTO studio_creds (user_id) VALUES (?)').run(uid);
  if (claudeToken !== undefined) {
    const t = String(claudeToken || '').trim();
    if (t && !/^sk-ant-oat\d+-[\w-]{20,}$/.test(t)) throw new Error('Cole o token que o comando "claude setup-token" mostra no final (começa com sk-ant-oat).');
    sql.prepare('UPDATE studio_creds SET claude_token = ? WHERE user_id = ?').run(t || null, uid);
  }
  if (codexAuth !== undefined) {
    const file = path.join(codexHome(uid), 'auth.json');
    const s = String(codexAuth || '').trim();
    if (!s) fs.rmSync(file, { force: true });
    else {
      let j;
      try { j = JSON.parse(s); } catch { throw new Error('O conteúdo do auth.json não é um JSON válido. Copie o arquivo inteiro.'); }
      if (!j || (!j.tokens && !j.OPENAI_API_KEY)) throw new Error('Este auth.json não tem login. Entre no Codex no seu computador e copie o arquivo de novo.');
      fs.writeFileSync(file, JSON.stringify(j, null, 2), { mode: 0o600 });
    }
  }
  return credsOut(uid);
}
// Login do Codex no próprio servidor ("codex login --device-auth"): mostra um link e um código para abrir no celular/PC.
// Melhor que copiar o auth.json do computador: cada um renova o próprio acesso sem derrubar o outro.
let login = null;
const loginOut = (uid) => (login ? { text: login.out.trim(), url: (login.out.match(/https:\/\/\S+/) || [])[0] || null, code: (login.out.match(/\b[A-Z0-9]{4,5}-[A-Z0-9]{4,6}\b/) || [])[0] || null, done: login.done, ok: codexLogged(uid) && login.done && login.code === 0 } : null);
function codexLogin(uid) {
  assertOwner(uid);
  if (login && !login.done) return Promise.resolve(loginOut(uid));
  const child = spawn('codex', ['login', '--device-auth'], { env: { PATH: process.env.PATH, HOME: homeDir(uid), CODEX_HOME: codexHome(uid), LANG: 'C.UTF-8' }, stdio: ['ignore', 'pipe', 'pipe'] });
  const cur = (login = { out: '', done: false, code: null });
  const add = (d) => { cur.out = (cur.out + d).replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '').slice(-4000); };
  child.stdout.on('data', add);
  child.stderr.on('data', add);
  child.on('error', (err) => { cur.done = true; cur.out += `
Não consegui abrir o Codex: ${err.message}`; });
  child.on('close', (code) => { cur.done = true; cur.code = code; });
  setTimeout(() => cur.done || child.kill('SIGTERM'), 15 * 60 * 1000);
  return new Promise((r) => setTimeout(() => r(loginOut(uid)), 3000)); // tempo de o Codex mostrar o código
}

// Chave do MCP do ZapFuse que os agentes usam (criada uma vez; se for revogada na tela, cria outra).
function agentKey(uid) {
  const c = creds(uid);
  if (c.zf_key && apikeys.userByKey(c.zf_key)) return c.zf_key;
  const { key } = apikeys.create(uid, 'Estúdio (agentes)');
  sql.prepare('INSERT OR IGNORE INTO studio_creds (user_id) VALUES (?)').run(uid);
  sql.prepare('UPDATE studio_creds SET zf_key = ? WHERE user_id = ?').run(key, uid);
  return key;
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
  const line = (m, i) => `- ${files ? `marca/${files[i]}` : `#${m.id} ${m.name}`} — ${ROLES[m.role] || m.role}${m.note ? `: ${m.note}` : ''}`;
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
- O LOGO É SAGRADO: nunca redesenhe, recrie, recolora ou distorça o logo. Quando a peça levar logo, gere a arte SEM o logo
  e aplique o arquivo original por cima (Python com Pillow: \`python3\`), respeitando margem e proporção.
- Use as imagens do acervo como referência visual (cores, estilo, produto) em toda geração de imagem.
- Gerar imagens: use a geração de imagens do Codex ($imagegen), passando as referências. No Claude Code, chame o Codex pelo terminal:
  \`codex exec --skip-git-repo-check --dangerously-bypass-approvals-and-sandbox -i marca/ARQUIVO.png -- '$imagegen <pedido detalhado>'\`
  e depois copie a imagem gerada (em $CODEX_HOME/generated_images/) para saida/.
- Formatos: feed 1080x1350 (4:5), quadrado 1080x1080, story/reels 1080x1920 (9:16). Deixe 250 px livres em cima e embaixo nos stories.
- Salve toda peça final em saida/ (PNG ou JPG, nome claro, ex.: saida/natal-feed-01.png). Ela vai sozinha para Mídias do ZapFuse,
  pasta "${folderOf(b)}". Anexos que o usuário mandou ficam em anexos/.
- Você tem o MCP "zapfuse" (o app inteiro): métricas (melhores_conteudos), mídias, agendamentos no Instagram/Facebook/WhatsApp,
  campanhas e contatos. Antes de criar, olhe melhores_conteudos para saber o que engaja. Só agende ou publique quando o usuário pedir.
`;
}

// Copia o acervo para marca/ (com nomes legíveis) e escreve os guias. Devolve os caminhos do acervo.
function prepareWorkspace(uid, b) {
  const dir = workDir(uid, b.id);
  const mdir = mk(path.join(dir, 'marca'));
  mk(path.join(dir, 'saida'));
  const list = assets(uid, b.id);
  const files = list.map((m) => `${m.role}-${m.id}${path.extname(m.name).toLowerCase() || '.png'}`);
  for (const f of fs.readdirSync(mdir)) if (!files.includes(f)) fs.rmSync(path.join(mdir, f), { force: true });
  list.forEach((m, i) => {
    const dest = path.join(mdir, files[i]);
    if (!fs.existsSync(dest)) fs.copyFileSync(media.fullPath(uid, m), dest);
  });
  const guide = guideText(uid, b, files);
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), guide);
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), guide);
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
function createChat(uid, brandId, engine) {
  assertOwner(uid);
  brand(uid, brandId);
  if (!ENGINES[engine]) throw new Error('Escolha Claude Code ou Codex');
  const r = sql.prepare('INSERT INTO studio_chats (user_id, brand_id, engine) VALUES (?, ?, ?)').run(uid, Number(brandId), engine);
  return { ...chat(uid, r.lastInsertRowid), running: false, engineLabel: ENGINES[engine] };
}
function removeChat(uid, id) {
  const c = chat(uid, id);
  running.get(c.id)?.kill('SIGTERM');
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
  sql.prepare('INSERT INTO studio_msgs (chat_id, role, text, media_ids) VALUES (?, ?, ?, ?)').run(chatId, role, String(text || '').slice(0, 20000), mediaIds.join(','));
  sql.prepare("UPDATE studio_chats SET updated_at = datetime('now', 'localtime') WHERE id = ?").run(chatId);
};

const short = (v, n = 160) => { const s = typeof v === 'string' ? v : JSON.stringify(v ?? ''); return s.length > n ? s.slice(0, n) + '…' : s; };
// Resume um evento do agente em uma linha para a tela ("o que ele está fazendo").
function claudeEvent(ev, on) {
  if (ev.session_id) on.session(ev.session_id);
  if (ev.type === 'assistant') {
    for (const c of ev.message?.content || []) {
      if (c.type === 'text' && c.text.trim()) on.msg('assistant', c.text);
      if (c.type === 'tool_use') on.msg('tool', `${c.name.replace(/^mcp__zapfuse__/, 'zapfuse: ')} ${short(c.input?.command || c.input?.file_path || c.input?.description || c.input)}`);
    }
  }
  if (ev.type === 'result' && ev.is_error) on.msg('error', ev.result || ev.subtype || 'O Claude Code parou com erro');
}
function codexEvent(ev, on) {
  if (ev.type === 'thread.started') on.session(ev.thread_id);
  if (ev.type === 'error' || ev.type === 'turn.failed') on.msg('error', ev.message || ev.error?.message || 'O Codex parou com erro');
  if (ev.type !== 'item.completed' || !ev.item) return;
  const it = ev.item;
  if (it.type === 'agent_message') on.msg('assistant', it.text);
  else if (it.type === 'command_execution') on.msg('tool', `$ ${short(it.command)}`);
  else if (it.type === 'mcp_tool_call') on.msg('tool', `${it.server || 'mcp'}: ${it.tool} ${short(it.arguments, 120)}`);
  else if (it.type === 'file_change') on.msg('tool', `arquivos: ${(it.changes || []).map((c) => c.path).join(', ')}`);
  else if (it.type === 'error') on.msg('error', it.message);
  else if (it.type !== 'reasoning') on.msg('tool', it.type.replace(/_/g, ' '));
}

// Imagens/vídeos novos desde o início da execução (saida/ e as geradas pelo Codex) entram em Mídias.
function newFiles(dirs, since) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (['image', 'video'].includes(media.typeOf(e.name)?.[0]) && fs.statSync(p).mtimeMs >= since) out.push(p);
    }
  };
  dirs.forEach(walk);
  return out;
}
function importOutputs(uid, b, files) {
  const ids = [];
  for (const f of files) {
    try {
      const m = media.addBuffer(uid, path.basename(f).replace(/^exec-/, `${b.name}-`), fs.readFileSync(f));
      media.move(uid, [m.id], folderOf(b));
      ids.push(m.id);
    } catch (err) { console.error('[estúdio] não importou', path.basename(f), err.message); }
  }
  return ids;
}

function sendMessage(uid, chatId, { text, mediaIds = [] }) {
  assertOwner(uid);
  const c = chat(uid, chatId);
  if (running.has(c.id)) throw new Error('Espere o agente terminar a resposta atual (ou pare ele).');
  const prompt = String(text || '').trim();
  if (!prompt) throw new Error('Escreva o pedido');
  const cr = creds(uid);
  if (c.engine === 'claude' && !cr.claude_token) throw new Error('Conecte o Claude Code em Estúdio > Contas antes de usar.');
  if (c.engine === 'codex' && !codexLogged(uid)) throw new Error('Conecte o Codex em Estúdio > Contas antes de usar.');
  if (!onPath(c.engine)) throw new Error(`O ${ENGINES[c.engine]} não está instalado neste servidor.`);

  const b = brand(uid, c.brand_id);
  const ws = prepareWorkspace(uid, b);
  // Anexos da conversa: copiados para anexos/ e citados no pedido.
  const att = mediaIds.map((id) => media.get(uid, Number(id))).filter((m) => m && m.kind === 'image');
  const adir = mk(path.join(ws.dir, 'anexos'));
  const attPaths = att.map((m) => { const p = path.join(adir, `${m.id}${path.extname(m.name).toLowerCase()}`); fs.copyFileSync(media.fullPath(uid, m), p); return p; });
  addMsg(c.id, 'user', prompt, att.map((m) => m.id));
  if (!c.title) sql.prepare('UPDATE studio_chats SET title = ? WHERE id = ?').run(prompt.slice(0, 70), c.id);

  const full = attPaths.length ? `${prompt}\n\nAnexos (imagens): ${attPaths.map((p) => path.relative(ws.dir, p)).join(', ')}` : prompt;
  const key = agentKey(uid);
  const env = { PATH: process.env.PATH, HOME: homeDir(uid), CODEX_HOME: codexHome(uid), LANG: 'C.UTF-8', TZ: process.env.TZ || 'America/Sao_Paulo', IS_SANDBOX: '1', ZAPFUSE_KEY: key };
  let bin, args;
  if (c.engine === 'claude') {
    env.CLAUDE_CODE_OAUTH_TOKEN = cr.claude_token;
    const mcpConfig = { mcpServers: { zapfuse: { type: 'http', url: `http://127.0.0.1:${PORT}/mcp`, headers: { Authorization: `Bearer ${key}` } } } };
    bin = 'claude';
    args = ['-p', full, '--output-format', 'stream-json', '--verbose', '--dangerously-skip-permissions', '--mcp-config', JSON.stringify(mcpConfig), ...(c.agent_session ? ['--resume', c.agent_session] : [])];
  } else {
    fs.writeFileSync(path.join(codexHome(uid), 'config.toml'), `[mcp_servers.zapfuse]\nurl = "http://127.0.0.1:${PORT}/mcp"\nbearer_token_env_var = "ZAPFUSE_KEY"\n`);
    // Na primeira mensagem o acervo vai anexado (o Codex "vê" o logo); depois, só os anexos novos.
    const imgs = (c.agent_session ? attPaths : [...ws.refs, ...attPaths]).slice(0, 10).flatMap((p) => ['-i', p]);
    const common = ['--json', '--skip-git-repo-check', '--dangerously-bypass-approvals-and-sandbox', ...imgs];
    bin = 'codex';
    args = c.agent_session ? ['exec', 'resume', ...common, '--', c.agent_session, full] : ['exec', ...common, '-C', ws.dir, '--', full];
  }

  const since = Date.now() - 1000;
  const child = spawn(bin, args, { cwd: ws.dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
  running.set(c.id, child);
  let buf = '', errTail = '', said = 0;
  const on = {
    session: (id) => { if (id && id !== c.agent_session) { c.agent_session = id; sql.prepare('UPDATE studio_chats SET agent_session = ? WHERE id = ?').run(id, c.id); } },
    msg: (role, t) => { said++; addMsg(c.id, role, t); },
  };
  const handle = c.engine === 'claude' ? claudeEvent : codexEvent;
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('{')) continue;
      try { handle(JSON.parse(line), on); } catch { /* linha que não é evento */ }
    }
  });
  child.stderr.on('data', (d) => { errTail = (errTail + d).slice(-1500); });
  const timer = setTimeout(() => { on.msg('error', 'Passou de 25 minutos: parei o agente.'); child.kill('SIGTERM'); }, MAX_RUN_MS);
  const finish = (code, err) => {
    clearTimeout(timer);
    if (!running.has(c.id)) return;
    running.delete(c.id);
    if (err) on.msg('error', `Não consegui abrir o ${ENGINES[c.engine]}: ${err.message}`);
    else if (code && !said) on.msg('error', `O ${ENGINES[c.engine]} parou (código ${code}). ${errTail.split('\n').filter((l) => l.trim()).slice(-4).join(' ')}`.trim());
    const ids = importOutputs(uid, b, newFiles([path.join(ws.dir, 'saida'), path.join(codexHome(uid), 'generated_images')], since));
    if (ids.length) addMsg(c.id, 'assistant', `${ids.length} peça(s) salva(s) em Mídias, pasta "${folderOf(b)}".`, ids);
  };
  child.on('error', (err) => finish(null, err));
  child.on('close', (code) => finish(code));
  return { ok: true };
}
function stop(uid, chatId) {
  const c = chat(uid, chatId);
  const p = running.get(c.id);
  if (p) { addMsg(c.id, 'error', 'Parado por você.'); p.kill('SIGTERM'); }
  return { stopped: !!p };
}

module.exports = {
  ROLES, ENGINES, isOwner, credsOut, saveCreds, codexLogin, codexLoginStatus: (uid) => loginOut(uid), brands, brand, brandOut, saveBrand, removeBrand, addAssets, removeAsset, guideText,
  chats, createChat, removeChat, messages, sendMessage, stop,
  _test: { claudeEvent, codexEvent, newFiles, prepareWorkspace },
};
