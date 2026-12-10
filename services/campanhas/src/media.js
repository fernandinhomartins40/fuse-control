// Biblioteca de mídia: fotos, vídeos, áudios e documentos guardados no volume de dados da VPS
// (uploads/<usuário>/). Os envios programados apontam para itens daqui.
const fs = require('fs');
const path = require('path');
const dns = require('dns').promises;
const net = require('net');
const crypto = require('crypto');
const db = require('./db');

const sql = db.raw;
const MAX_BYTES = 100 * 1024 * 1024;

sql.exec(`
  CREATE TABLE IF NOT EXISTS media (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    file          TEXT NOT NULL,   -- nome no disco
    name          TEXT NOT NULL,   -- nome original (é por ele que o lote se refere à mídia)
    kind          TEXT NOT NULL,   -- image | video | audio | document
    mime          TEXT,
    size          INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE INDEX IF NOT EXISTS idx_media_user_name ON media(user_id, name);
`);
// Pasta da mídia ('' = sem pasta). As pastas existem enquanto têm algum arquivo.
if (!sql.prepare('PRAGMA table_info(media)').all().some((c) => c.name === 'folder')) sql.exec("ALTER TABLE media ADD COLUMN folder TEXT NOT NULL DEFAULT ''");

const EXT = {
  '.jpg': ['image', 'image/jpeg'], '.jpeg': ['image', 'image/jpeg'], '.png': ['image', 'image/png'], '.webp': ['image', 'image/webp'], '.gif': ['image', 'image/gif'],
  '.mp4': ['video', 'video/mp4'], '.mov': ['video', 'video/quicktime'], '.3gp': ['video', 'video/3gpp'], '.webm': ['video', 'video/webm'],
  '.mp3': ['audio', 'audio/mpeg'], '.ogg': ['audio', 'audio/ogg'], '.opus': ['audio', 'audio/ogg'], '.m4a': ['audio', 'audio/mp4'], '.aac': ['audio', 'audio/aac'],
  '.pdf': ['document', 'application/pdf'], '.doc': ['document', 'application/msword'], '.docx': ['document', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  '.xls': ['document', 'application/vnd.ms-excel'], '.xlsx': ['document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  '.ppt': ['document', 'application/vnd.ms-powerpoint'], '.pptx': ['document', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  '.txt': ['document', 'text/plain'], '.zip': ['document', 'application/zip'],
};
const typeOf = (name) => EXT[path.extname(String(name)).toLowerCase()] || null;
const ACCEPT = Object.keys(EXT).join(',');

const userDir = (userId) => {
  const dir = path.join(db.DATA_DIR, 'uploads', String(userId));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};
const cleanName = (name) => path.basename(String(name || 'arquivo')).replace(/[^\p{L}\p{N}._ -]+/gu, '_').slice(-120) || 'arquivo';
const diskName = (name) => `m-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${path.extname(name).toLowerCase()}`;

function insert(userId, file, name, size) {
  const [kind, mime] = typeOf(name);
  const r = sql.prepare('INSERT INTO media (user_id, file, name, kind, mime, size) VALUES (?, ?, ?, ?, ?, ?)').run(userId, file, name, kind, mime, size);
  return get(userId, r.lastInsertRowid);
}

// Arquivo já gravado pelo multer na pasta do usuário.
function addUploaded(userId, file) {
  const name = cleanName(Buffer.from(file.originalname, 'latin1').toString('utf8'));
  if (!typeOf(name)) {
    fs.rmSync(file.path, { force: true });
    throw new Error(`"${name}": formato não aceito. Use foto (jpg, png, webp), vídeo (mp4, mov), áudio (mp3, ogg) ou documento (pdf, docx...)`);
  }
  return insert(userId, path.basename(file.path), name, file.size);
}

function addBuffer(userId, name, buffer) {
  name = cleanName(name);
  if (!typeOf(name)) throw new Error(`"${name}": formato não aceito`);
  if (buffer.length > MAX_BYTES) throw new Error(`"${name}": maior que 100 MB`);
  const file = diskName(name);
  fs.writeFileSync(path.join(userDir(userId), file), buffer);
  return insert(userId, file, name, buffer.length);
}

// Só endereços públicos: a VPS não pode ser usada para acessar serviços internos (SSRF).
function isPrivate(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return isPrivate(v.slice(7));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80');
}
async function assertPublic(url) {
  if (!/^https?:$/.test(url.protocol)) throw new Error('Use um link http ou https');
  const addrs = await dns.lookup(url.hostname, { all: true }).catch(() => []);
  if (!addrs.length) throw new Error('Não encontrei o endereço do link');
  if (addrs.some((a) => isPrivate(a.address))) throw new Error('Link para endereço interno não é permitido');
}

// Baixa um arquivo de um link público para a biblioteca (até 100 MB, seguindo até 3 redirecionamentos).
async function addFromUrl(userId, link, name) {
  let url = new URL(String(link));
  let res;
  for (let i = 0; i < 4; i++) {
    await assertPublic(url);
    res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(120000) });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { url = new URL(res.headers.get('location'), url); continue; }
    break;
  }
  if (!res.ok) throw new Error(`O link respondeu ${res.status}`);
  if (Number(res.headers.get('content-length') || 0) > MAX_BYTES) throw new Error('Arquivo maior que 100 MB');
  let finalName = cleanName(name || decodeURIComponent(url.pathname.split('/').pop() || ''));
  if (!typeOf(finalName)) {
    const ct = String(res.headers.get('content-type') || '').split(';')[0];
    const ext = Object.keys(EXT).find((e) => EXT[e][1] === ct);
    if (!ext) throw new Error('Não reconheci o tipo do arquivo do link. Informe um nome com extensão (ex.: aula1.mp4)');
    finalName = cleanName((finalName || 'arquivo').replace(/\.[^.]*$/, '') + ext);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new Error('Arquivo maior que 100 MB');
    chunks.push(chunk);
  }
  return addBuffer(userId, finalName, Buffer.concat(chunks));
}

const get = (userId, id) => sql.prepare('SELECT * FROM media WHERE id = ? AND user_id = ?').get(id, userId) || null;
const list = (userId) => sql.prepare('SELECT * FROM media WHERE user_id = ? ORDER BY id DESC').all(userId);
const fullPath = (userId, m) => path.join(userDir(userId), path.basename(m.file));

// Referência usada no lote: "#12" (id), nome do arquivo (o mais recente com esse nome) ou link http(s).
function findByRef(userId, ref) {
  const s = String(ref || '').trim();
  const byId = s.match(/^#?(\d+)$/);
  if (byId) return get(userId, Number(byId[1]));
  return sql.prepare('SELECT * FROM media WHERE user_id = ? AND name = ? COLLATE NOCASE ORDER BY id DESC LIMIT 1').get(userId, cleanName(s)) || null;
}

function remove(userId, id) {
  const m = get(userId, id);
  if (!m) return false;
  const used = sql.prepare("SELECT COUNT(*) AS n FROM posts WHERE user_id = ? AND status = 'pending' AND (',' || media_ids || ',') LIKE ?").get(userId, `%,${m.id},%`).n;
  if (used) throw new Error(`Esta mídia está em ${used} envio(s) programado(s) ainda não enviado(s). Cancele-os antes.`);
  fs.rmSync(fullPath(userId, m), { force: true });
  sql.prepare('DELETE FROM media WHERE id = ?').run(m.id);
  return true;
}

// Onde cada mídia é usada: envios programados (menos os cancelados), do próximo para o mais antigo.
function usage(userId) {
  const map = new Map();
  const rows = sql.prepare("SELECT id, batch, target, target_name, send_at, status, text, media_ids FROM posts WHERE user_id = ? AND media_ids != '' AND status != 'canceled' ORDER BY send_at").all(userId);
  for (const p of rows) {
    for (const id of p.media_ids.split(',').map(Number)) {
      if (!map.has(id)) map.set(id, []);
      map.get(id).push({ id: p.id, batch: p.batch, target: p.target_name || p.target, send_at: p.send_at, status: p.status, text: String(p.text || '').slice(0, 120) });
    }
  }
  return map;
}

// Renomeia mantendo a extensão (o lote se refere à mídia pelo nome).
function rename(userId, id, name) {
  const m = get(userId, id);
  if (!m) throw new Error('Mídia não encontrada');
  const ext = require('path').extname(m.name).toLowerCase();
  let base = cleanName(String(name || '').trim());
  if (!base || base === 'arquivo') throw new Error('Informe um nome');
  if (require('path').extname(base).toLowerCase() !== ext) base = base.replace(/\.[^.]*$/, '') + ext;
  sql.prepare('UPDATE media SET name = ? WHERE id = ? AND user_id = ?').run(base, id, userId);
  return get(userId, id);
}

// Nome de pasta: sem caracteres de controle, espaços simples, até 80 caracteres ('' = sem pasta).
const cleanFolder = (f) => String(f ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);

function move(userId, ids, folder) {
  folder = cleanFolder(folder);
  const up = sql.prepare('UPDATE media SET folder = ? WHERE id = ? AND user_id = ?');
  let n = 0;
  sql.transaction(() => { for (const id of ids) n += up.run(folder, Number(id), userId).changes; })();
  return { movidas: n, pasta: folder };
}

const folders = (userId) => sql.prepare("SELECT folder AS name, COUNT(*) AS count, SUM(size) AS size FROM media WHERE user_id = ? GROUP BY folder ORDER BY folder = '', folder COLLATE NOCASE").all(userId);

// Renomeia a pasta (todas as mídias dela vão junto). Nome vazio desfaz a pasta: os arquivos ficam "sem pasta".
function renameFolder(userId, from, to) {
  from = cleanFolder(from);
  if (!from) throw new Error('Informe a pasta');
  const r = sql.prepare('UPDATE media SET folder = ? WHERE user_id = ? AND folder = ? COLLATE NOCASE').run(cleanFolder(to), userId, from);
  if (!r.changes) throw new Error(`Pasta "${from}" não encontrada`);
  return { movidas: r.changes, pasta: cleanFolder(to) };
}

const out = (m) => m && { id: m.id, name: m.name, folder: m.folder || '', kind: m.kind, mime: m.mime, size: m.size, created_at: m.created_at, url: `api/media/${m.id}/file` }; // relativo: funciona em / e sob /campanhas/

module.exports = { cleanName, cleanFolder, move, folders, renameFolder, usage, rename, MAX_BYTES, ACCEPT, typeOf, addUploaded, addBuffer, addFromUrl, get, list, fullPath, findByRef, remove, out, userDir };
