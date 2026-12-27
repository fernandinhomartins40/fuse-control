// Caixa de entrada estilo WhatsApp: guarda as mensagens de cada número (pessoas e grupos, recebidas e enviadas)
// e mostra as conversas. Mensagens chegam do motor ("msg" ao vivo, "msgs" do histórico ao conectar) e dos envios.
const fs = require('fs');
const path = require('path');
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

const insert = sql.prepare(`INSERT OR IGNORE INTO wa_msgs (client, chat, wid, from_me, sender, name, type, body, file, mime, ts)
  VALUES (@client, @chat, @wid, @from_me, @sender, @name, @type, @body, @file, @mime, @ts)`);
const nameChat = sql.prepare(`INSERT INTO wa_chats (client, chat, name) VALUES (?, ?, ?)
  ON CONFLICT (client, chat) DO UPDATE SET name = COALESCE(excluded.name, name)`);
const row = (client, m) => ({
  client: String(client), chat: String(m.chat), wid: String(m.id || `local-${Date.now()}-${Math.random()}`), from_me: m.from_me ? 1 : 0,
  sender: m.sender || null, name: m.name || null, type: m.type || 'chat', body: String(m.body || '').slice(0, 4000), file: m.file || null, mime: m.mime || null,
  ts: Number(m.ts) || Math.floor(Date.now() / 1000),
});
const valid = (m) => /@(s\.whatsapp\.net|g\.us)$/.test(String(m?.chat || ''));

// Do motor: uma mensagem ao vivo.
function onMessage(client, m) {
  if (!valid(m)) return;
  if (insert.run(row(client, m)).changes) { try { require('./avisos').daMensagem(client, m); } catch (err) { console.error('[avisos]', err.message); } }
  if (m.from_me && !String(m.chat).endsWith('@g.us')) return;
  // Nome da pessoa (conversa individual) vem de quem escreveu.
  if (!String(m.chat).endsWith('@g.us') && m.name) nameChat.run(String(client), m.chat, m.name);
}
// Do motor: histórico ao conectar (várias de uma conversa).
const onHistory = (client, ev) => sql.transaction(() => {
  for (const m of ev.rows || []) if (valid(m)) insert.run(row(client, m));
  const chat = ev.rows?.[0]?.chat;
  if (chat && ev.name) nameChat.run(String(client), chat, ev.name);
})();
// Dos envios do servidor (campanha, programado, atendimento, painel).
function onSent(client, to, step, id) {
  const chat = String(to).includes('@') ? String(to) : `${to}@s.whatsapp.net`;
  if (!valid({ chat })) return;
  const type = step.poll ? 'poll' : step.text ? 'chat' : step.location ? 'location' : step.contact ? 'vcard' : step.kind || 'document';
  const body = step.text || step.poll?.name || step.location?.name || step.contact?.name || '';
  insert.run(row(client, { chat, id, from_me: true, type, body, file: step.path || null, mime: step.mime || null }));
}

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
      SUM(m.from_me = 0 AND m.ts > COALESCE(c.read_ts, 0)) AS unread
    FROM wa_msgs m LEFT JOIN wa_chats c ON c.client = m.client AND c.chat = m.chat
    WHERE m.client = ? GROUP BY m.chat ORDER BY ts DESC LIMIT ?`).all(String(client), Math.min(Number(limit) || 200, 1000));
  const s = String(search).trim().toLowerCase();
  return rows.map((r) => ({ ...r, group: r.chat.endsWith('@g.us'), phone: r.chat.endsWith('@g.us') ? null : r.chat.split('@')[0], name: nameOf(client, r.chat, groups) }))
    .filter((r) => !s || (r.name || '').toLowerCase().includes(s) || (r.phone || '').includes(s.replace(/\D/g, '') || '§'));
}

function messages(client, chat, { before = null, limit = 80 } = {}) {
  const rows = sql.prepare(`SELECT * FROM wa_msgs WHERE client = ? AND chat = ? ${before ? 'AND id < ?' : ''} ORDER BY ts DESC, id DESC LIMIT ?`)
    .all(...[String(client), chat, ...(before ? [Number(before)] : []), Math.min(Number(limit) || 80, 300)]);
  return rows.reverse().map((m) => ({ id: m.id, wid: m.wid, from_me: !!m.from_me, sender: m.sender, name: m.name, type: m.type, body: m.body, ts: m.ts, file: !!(m.file && fs.existsSync(m.file)), mime: m.mime }));
}
function markRead(client, chat) {
  const ts = sql.prepare('SELECT MAX(ts) AS ts FROM wa_msgs WHERE client = ? AND chat = ?').get(String(client), chat)?.ts || 0;
  sql.prepare('INSERT INTO wa_chats (client, chat, read_ts) VALUES (?, ?, ?) ON CONFLICT (client, chat) DO UPDATE SET read_ts = excluded.read_ts').run(String(client), chat, ts);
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
  for (const m of sql.prepare("SELECT id, file FROM wa_msgs WHERE file IS NOT NULL AND ts < ? AND from_me = 0").all(cut)) {
    fs.rmSync(m.file, { force: true });
    sql.prepare('UPDATE wa_msgs SET file = NULL WHERE id = ?').run(m.id);
  }
}
setInterval(() => { try { prune(); } catch (err) { console.error('[conversas]', err.message); } }, 6 * 3600000).unref();

module.exports = { onMessage, onHistory, onSent, chats, messages, markRead, fileOf };
