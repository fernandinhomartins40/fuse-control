// Caixa de entrada estilo WhatsApp: guarda as mensagens de cada número (pessoas e grupos, recebidas e enviadas)
// e mostra as conversas. Mensagens chegam do motor ("msg" ao vivo, "msgs" do histórico ao conectar) e dos envios.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('./db');

const sql = db.raw;
sql.exec(`
  CREATE TABLE IF NOT EXISTS wa_msgs (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    client  TEXT NOT NULL,              -- chave do WhatsApp ("1", "1-2", "1-3", "check-1")
    chat    TEXT NOT NULL,              -- "<telefone>@s.whatsapp.net" ou "...@g.us"
    wid     TEXT NOT NULL,              -- id da mensagem no WhatsApp
    from_me INTEGER NOT NULL DEFAULT 0,
    sender  TEXT,                       -- telefone de quem mandou (grupo)
    name    TEXT,                       -- nome que a pessoa usa no WhatsApp
    type    TEXT NOT NULL DEFAULT 'chat', -- chat | image | video | audio | document | sticker | location | vcard
    body    TEXT NOT NULL DEFAULT '',
    file    TEXT,                       -- mídia baixada (caminho no servidor)
    mime    TEXT,
    ts      INTEGER NOT NULL,           -- segundos
    UNIQUE (client, wid)
  );
  CREATE INDEX IF NOT EXISTS idx_wa_msgs_chat ON wa_msgs(client, chat, ts);
  CREATE TABLE IF NOT EXISTS wa_chats (
    client  TEXT NOT NULL,
    chat    TEXT NOT NULL,
    name    TEXT,
    read_ts INTEGER NOT NULL DEFAULT 0, -- até onde foi lido no painel
    PRIMARY KEY (client, chat)
  );
`);

// ref: como baixar a mídia que não está guardada (JSON do motor). q_*: mensagem que esta responde. estado: 0 enviada, 1 entregue, 2 lida. reacoes: {"eu":"👍","5511...":"❤️"}.
for (const [col, def] of [['q_wid', 'TEXT'], ['q_type', 'TEXT'], ['q_body', 'TEXT'], ['estado', 'INTEGER NOT NULL DEFAULT 0'], ['reacoes', 'TEXT'], ['editada', 'INTEGER NOT NULL DEFAULT 0'], ['apagada', 'INTEGER NOT NULL DEFAULT 0'], ['ref', 'TEXT']]) {
  if (!sql.prepare('PRAGMA table_info(wa_msgs)').all().some((c) => c.name === col)) sql.exec(`ALTER TABLE wa_msgs ADD COLUMN ${col} ${def}`);
}

const insert = sql.prepare(`INSERT OR IGNORE INTO wa_msgs (client, chat, wid, from_me, sender, name, type, body, file, mime, ts, q_wid, q_type, q_body, ref)
  VALUES (@client, @chat, @wid, @from_me, @sender, @name, @type, @body, @file, @mime, @ts, @q_wid, @q_type, @q_body, @ref)`);
// A mensagem já existia (veio de novo no histórico): completa só o que faltava.
const completar = sql.prepare("UPDATE wa_msgs SET file = COALESCE(file, @file), mime = COALESCE(mime, @mime), ref = COALESCE(@ref, ref), body = CASE WHEN body = '' THEN @body ELSE body END WHERE client = @client AND wid = @wid");
const gravar = (r) => insert.run(r).changes > 0 || (completar.run(r), false);
const nameChat = sql.prepare(`INSERT INTO wa_chats (client, chat, name) VALUES (?, ?, ?)
  ON CONFLICT (client, chat) DO UPDATE SET name = COALESCE(excluded.name, name)`);
const row = (client, m) => ({
  client: String(client), chat: String(m.chat), wid: String(m.id || `local-${Date.now()}-${Math.random()}`), from_me: m.from_me ? 1 : 0,
  sender: m.sender || null, name: m.name || null, type: m.type || 'chat', body: String(m.body || '').slice(0, 4000), file: m.file || null, mime: m.mime || null,
  ts: Number(m.ts) || Math.floor(Date.now() / 1000), q_wid: m.quote?.id || null, q_type: m.quote?.type || null, q_body: m.quote?.id ? String(m.quote.body || '').slice(0, 300) : null, ref: m.ref ? JSON.stringify(m.ref) : null,
});
const valid = (m) => /@(s\.whatsapp\.net|g\.us)$/.test(String(m?.chat || ''));

// Do motor: uma mensagem ao vivo.
function onMessage(client, m) {
  if (!valid(m)) return;
  if (gravar(row(client, m))) { try { require('./avisos').daMensagem(client, m); } catch (err) { console.error('[avisos]', err.message); } }
  if (m.from_me && !String(m.chat).endsWith('@g.us')) return;
  // Nome da pessoa (conversa individual) vem de quem escreveu.
  if (!String(m.chat).endsWith('@g.us') && m.name) nameChat.run(String(client), m.chat, m.name);
}
// Do motor: histórico ao conectar (várias de uma conversa).
const onHistory = (client, ev) => sql.transaction(() => {
  for (const m of ev.rows || []) if (valid(m)) gravar(row(client, m));
  const chat = ev.rows?.[0]?.chat;
  if (chat && ev.name) nameChat.run(String(client), chat, ev.name);
})();
// O original pode ser apagado (foto de campanha trocada, áudio convertido): a conversa fica com uma cópia, uma só por conteúdo.
function copiaEnviada(arquivo) {
  try {
    const dir = path.join(db.DATA_DIR, 'enviadas'), nome = crypto.createHash('sha1').update(fs.readFileSync(arquivo)).digest('hex') + path.extname(arquivo).toLowerCase(), destino = path.join(dir, nome);
    fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(destino)) fs.copyFileSync(arquivo, destino);
    return destino;
  } catch { return arquivo; }
}
// Dos envios do servidor (campanha, programado, atendimento, painel).
function onSent(client, to, step, id) {
  const chat = String(to).includes('@') ? String(to) : `${to}@s.whatsapp.net`;
  if (!valid({ chat })) return;
  const type = step.poll ? 'poll' : step.text ? 'chat' : step.location ? 'location' : step.contact ? 'vcard' : step.kind || 'document';
  const body = step.text || step.poll?.name || step.location?.name || step.contact?.name || (type === 'document' && step.name) || '';
  insert.run(row(client, { chat, id, from_me: true, type, body: step.poll?.options ? [body, ...step.poll.options.map((o) => `• ${o}`)].join('\n') : body, file: step.path ? copiaEnviada(step.path) : null, mime: step.mime || null, quote: step.quote }));
}
// Do motor: entregue/lida, reação, texto editado e mensagem apagada.
const porWid = (client, wid) => sql.prepare('SELECT * FROM wa_msgs WHERE client = ? AND wid = ?').get(String(client), String(wid));
const onReceipt = (client, { ids, nivel }) => { const u = sql.prepare('UPDATE wa_msgs SET estado = MAX(estado, ?) WHERE client = ? AND wid = ? AND from_me = 1'); for (const id of ids || []) u.run(Number(nivel), String(client), String(id)); };
function onReaction(client, { id, emoji, de }) {
  const m = porWid(client, id);
  if (!m) return;
  const r = JSON.parse(m.reacoes || '{}');
  if (emoji) r[de] = String(emoji).slice(0, 16); else delete r[de];
  sql.prepare('UPDATE wa_msgs SET reacoes = ? WHERE id = ?').run(Object.keys(r).length ? JSON.stringify(r) : null, m.id);
}
const onEdit = (client, { id, body }) => { if (String(body || '').trim()) sql.prepare('UPDATE wa_msgs SET body = ?, editada = 1 WHERE client = ? AND wid = ?').run(String(body).slice(0, 4000), String(client), String(id)); };
const onRevoke = (client, { id }) => { sql.prepare('UPDATE wa_msgs SET apagada = 1 WHERE client = ? AND wid = ?').run(String(client), String(id)); };
const umaMsg = (client, chat, id) => sql.prepare('SELECT * FROM wa_msgs WHERE client = ? AND chat = ? AND id = ?').get(String(client), chat, Number(id));
// O que a pessoa escreveu e ainda não foi visto no painel.
const naoVistas = (client, chat) => sql.prepare('SELECT wid FROM wa_msgs m WHERE client = ? AND chat = ? AND from_me = 0 AND ts > COALESCE((SELECT read_ts FROM wa_chats c WHERE c.client = m.client AND c.chat = m.chat), 0) ORDER BY ts DESC LIMIT 50').all(String(client), chat).map((m) => m.wid);
const procurar = (clients, texto, limit = 40) => sql.prepare(`SELECT id, client, chat, from_me, body, ts FROM wa_msgs WHERE client IN (${clients.map(() => '?').join(',')}) AND apagada = 0 AND body LIKE ? ESCAPE '!' ORDER BY ts DESC LIMIT ?`).all(...clients, `%${texto.replace(/[!%_]/g, '!$&')}%`, limit);

const nameOf = (client, chat, groups) => {
  const n = sql.prepare('SELECT name FROM wa_chats WHERE client = ? AND chat = ?').get(String(client), chat)?.name;
  if (chat.endsWith('@g.us')) return groups?.find((g) => g.id === chat)?.name || n || 'Grupo';
  const phone = chat.split('@')[0];
  const book = sql.prepare('SELECT name FROM wa_book WHERE client = ? AND phone = ?').get(String(client), phone)?.name;
  return book || n || null;
};

// Lista de conversas, da mais recente para a mais antiga.
function chats(client, { search = '', limit = 200, groups = null } = {}) {
  const rows = sql.prepare(`SELECT m.chat, MAX(m.ts) AS ts, COUNT(*) AS total,
      (SELECT body FROM wa_msgs x WHERE x.client = m.client AND x.chat = m.chat ORDER BY x.ts DESC, x.id DESC LIMIT 1) AS last_body,
      (SELECT type FROM wa_msgs x WHERE x.client = m.client AND x.chat = m.chat ORDER BY x.ts DESC, x.id DESC LIMIT 1) AS last_type,
      (SELECT from_me FROM wa_msgs x WHERE x.client = m.client AND x.chat = m.chat ORDER BY x.ts DESC, x.id DESC LIMIT 1) AS last_me,
      (SELECT estado FROM wa_msgs x WHERE x.client = m.client AND x.chat = m.chat ORDER BY x.ts DESC, x.id DESC LIMIT 1) AS last_estado,
      (SELECT apagada FROM wa_msgs x WHERE x.client = m.client AND x.chat = m.chat ORDER BY x.ts DESC, x.id DESC LIMIT 1) AS last_apagada,
      SUM(m.from_me = 0 AND m.ts > COALESCE(c.read_ts, 0)) AS unread
    FROM wa_msgs m LEFT JOIN wa_chats c ON c.client = m.client AND c.chat = m.chat
    WHERE m.client = ? GROUP BY m.chat ORDER BY ts DESC LIMIT ?`).all(String(client), Math.min(Number(limit) || 200, 1000));
  const s = String(search).trim().toLowerCase();
  return rows.map((r) => ({ ...r, group: r.chat.endsWith('@g.us'), phone: r.chat.endsWith('@g.us') ? null : r.chat.split('@')[0], name: nameOf(client, r.chat, groups) }))
    .filter((r) => !s || (r.name || '').toLowerCase().includes(s) || (r.phone || '').includes(s.replace(/\D/g, '') || '§'));
}

function messages(client, chat, { before = null, limit = 80 } = {}) {
  const rows = sql.prepare(`SELECT * FROM wa_msgs WHERE client = ? AND chat = ? ${before ? 'AND (ts, id) < (SELECT ts, id FROM wa_msgs WHERE id = ?)' : ''} ORDER BY ts DESC, id DESC LIMIT ?`)
    .all(...[String(client), chat, ...(before ? [Number(before)] : []), Math.min(Number(limit) || 80, 300)]);
  return rows.reverse().map((m) => ({ id: m.id, wid: m.wid, from_me: !!m.from_me, sender: m.sender, name: m.name, type: m.type, body: m.body, ts: m.ts, file: !!(m.file && fs.existsSync(m.file)), ref: m.ref ? JSON.parse(m.ref) : null, mime: m.mime,
    estado: m.estado, editada: !!m.editada, apagada: !!m.apagada, reacoes: m.reacoes ? JSON.parse(m.reacoes) : null, quote: m.q_wid ? { wid: m.q_wid, type: m.q_type, body: m.q_body } : null }));
}
function markRead(client, chat) {
  const ts = sql.prepare('SELECT MAX(ts) AS ts FROM wa_msgs WHERE client = ? AND chat = ?').get(String(client), chat)?.ts || 0;
  sql.prepare('INSERT INTO wa_chats (client, chat, read_ts) VALUES (?, ?, ?) ON CONFLICT (client, chat) DO UPDATE SET read_ts = excluded.read_ts').run(String(client), chat, ts);
}
// Mídia que ainda não está guardada: baixa do WhatsApp (ou do celular) uma vez só, mesmo com vários pedidos juntos.
const baixando = new Map();
function baixar(keys, msgId, clienteDe) {
  const m = sql.prepare('SELECT * FROM wa_msgs WHERE id = ?').get(Number(msgId));
  if (!m || !keys.includes(m.client) || !m.ref || m.apagada) return Promise.resolve(false);
  if (!baixando.has(m.id)) {
    baixando.set(m.id, (async () => {
      const c = clienteDe(m.client);
      if (c.state !== 'ready') throw new Error('Este WhatsApp está desconectado');
      const r = await c.request('media', { id: m.wid, from_me: !!m.from_me, ref: JSON.parse(m.ref) }, 240000);
      sql.prepare('UPDATE wa_msgs SET file = ?, mime = ? WHERE id = ?').run(r.file, r.mime, m.id);
      return true;
    })().finally(() => baixando.delete(m.id)));
  }
  return baixando.get(m.id);
}
// Arquivo de uma mensagem, só se for desta conta (as chaves do usuário).
function fileOf(keys, msgId) {
  const m = sql.prepare('SELECT * FROM wa_msgs WHERE id = ?').get(Number(msgId));
  if (!m || !keys.includes(m.client) || !m.file || !fs.existsSync(m.file)) return null;
  return { path: m.file, mime: m.mime || 'application/octet-stream', name: `${m.type}-${m.id}${path.extname(m.file)}` };
}

// shortcut: apaga mídias recebidas com mais de 90 dias (o texto fica); trocar por limite de espaço se o disco apertar.
function prune() {
  const cut = Math.floor(Date.now() / 1000) - 90 * 86400;
  for (const m of sql.prepare("SELECT id, file FROM wa_msgs WHERE file IS NOT NULL AND ts < ?").all(cut)) {
    if (path.basename(path.dirname(m.file)) !== 'midia') continue; // só o que o motor baixou; o que nós mandamos fica
    fs.rmSync(m.file, { force: true });
    sql.prepare('UPDATE wa_msgs SET file = NULL WHERE id = ?').run(m.id);
  }
}
setInterval(() => { try { prune(); } catch (err) { console.error('[conversas]', err.message); } }, 6 * 3600000).unref();

module.exports = { nameOf, porWid, umaMsg, naoVistas, procurar, onReceipt, onReaction, onEdit, onRevoke, onMessage, onHistory, onSent, chats, messages, markRead, fileOf, baixar };
