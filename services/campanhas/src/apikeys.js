// Chaves de API para automação (IA, MCP, scripts). Só o hash fica no banco; a chave aparece uma única vez.
const crypto = require('crypto');
const db = require('./db');

const sql = db.raw;
sql.exec(`
  CREATE TABLE IF NOT EXISTS api_keys (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    prefix       TEXT NOT NULL,
    key_hash     TEXT NOT NULL UNIQUE,
    created_at   TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    last_used_at TEXT
  );
`);

const hash = (key) => crypto.createHash('sha256').update(key).digest('hex');

function create(userId, name) {
  const key = 'zf_' + crypto.randomBytes(32).toString('base64url');
  const label = String(name || 'Chave').trim().slice(0, 60) || 'Chave';
  sql.prepare('INSERT INTO api_keys (user_id, name, prefix, key_hash) VALUES (?, ?, ?, ?)').run(userId, label, key.slice(0, 10), hash(key));
  return { key, name: label };
}

const list = (userId) => sql.prepare('SELECT id, name, prefix, created_at, last_used_at FROM api_keys WHERE user_id = ? ORDER BY id DESC').all(userId);
const revoke = (userId, id) => sql.prepare('DELETE FROM api_keys WHERE id = ? AND user_id = ?').run(id, userId).changes;

const lastTouch = new Map();
function userByKey(key) {
  if (!/^zf_[\w-]{40,}$/.test(String(key || ''))) return null;
  const row = sql.prepare('SELECT k.id AS key_id, k.name AS key_name, u.* FROM api_keys k JOIN users u ON u.id = k.user_id WHERE k.key_hash = ?').get(hash(key));
  if (!row) return null;
  // Atualiza "último uso" no máximo uma vez por minuto por chave.
  if (Date.now() - (lastTouch.get(row.key_id) || 0) > 60000) {
    lastTouch.set(row.key_id, Date.now());
    sql.prepare("UPDATE api_keys SET last_used_at = datetime('now', 'localtime') WHERE id = ?").run(row.key_id);
  }
  const { key_id, key_name, ...user } = row;
  return Object.defineProperty(user, 'keyName', { value: key_name }); // não sai em JSON
}

// Middleware: "Authorization: Bearer zf_..." vale como login (marca req.viaKey).
function fromHeader(req, res, next) {
  const m = String(req.headers.authorization || '').match(/^Bearer\s+(\S+)$/i);
  if (!req.user && m) {
    const user = userByKey(m[1]);
    if (!user) return res.status(401).json({ error: 'Chave de API inválida ou revogada' });
    req.user = user;
    req.viaKey = true;
  }
  next();
}

module.exports = { create, list, revoke, userByKey, fromHeader };
