// Verificação de números pelo WhatsApp verificador ("check-<id>"). Conferir aqui nunca envia mensagens.
// Fila própria (verify_queue): números colados ou trazidos dos contatos. Um por vez, devagar e com sorteio,
// em segundo plano. Resultado: tem WhatsApp (com o nome que o WhatsApp mostrar, se houver) ou não tem.
const db = require('./db');
const wa = require('./whatsapp');
const store = require('./store');
const numeros = require('./numeros');

const sql = db.raw;
sql.exec(`
  CREATE TABLE IF NOT EXISTS verify_queue (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    phone       TEXT NOT NULL,
    name        TEXT,               -- nome que veio da lista
    wa_name     TEXT,               -- nome encontrado no WhatsApp
    status      TEXT NOT NULL DEFAULT 'pending', -- pending | valid | invalid
    contact_id  INTEGER,            -- contato salvo/ligado
    checked_at  TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    UNIQUE (user_id, phone)
  );
`);

const jobs = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const randInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const checkerKey = (userId) => numeros.key(userId, 'v');
const getJob = (userId) => {
  const j = jobs.get(userId);
  return j ? { ...j, stop: undefined, pending: countPending(userId) } : null;
};
const countPending = (userId) => sql.prepare("SELECT COUNT(*) AS n FROM verify_queue WHERE user_id = ? AND status = 'pending'").get(userId).n;

// Coloca números na fila. Quem já está volta para "a verificar" só se requeue.
const enqueue = sql.transaction((userId, items, { requeue = false } = {}) => {
  let added = 0;
  let existing = 0;
  for (const { phone, name, contactId } of items) {
    const r = sql.prepare('INSERT OR IGNORE INTO verify_queue (user_id, phone, name, contact_id) VALUES (?, ?, ?, ?)').run(userId, phone, name || null, contactId || null);
    if (r.changes) { added++; continue; }
    existing++;
    if (name) sql.prepare("UPDATE verify_queue SET name = ? WHERE user_id = ? AND phone = ? AND (name IS NULL OR name = '')").run(name, userId, phone);
    if (requeue) sql.prepare("UPDATE verify_queue SET status = 'pending', checked_at = NULL WHERE user_id = ? AND phone = ?").run(userId, phone);
  }
  return { added, existing };
});

function enqueueContacts(userId, contactIds) {
  const rows = contactIds?.length ? store.contactsByIds(userId, contactIds) : store.uncheckedContacts(userId);
  const full = rows.map((r) => sql.prepare('SELECT id, phone, name FROM contacts WHERE id = ?').get(r.id));
  return { ...enqueue(userId, full.map((c) => ({ phone: c.phone, name: c.name, contactId: c.id })), { requeue: !!contactIds?.length }), total: full.length };
}

const list = (userId) => sql.prepare(`SELECT q.*, c.name AS contact_name FROM verify_queue q LEFT JOIN contacts c ON c.id = q.contact_id
  WHERE q.user_id = ? ORDER BY CASE q.status WHEN 'pending' THEN 0 ELSE 1 END, q.checked_at DESC, q.id`).all(userId);

// Liga o resultado ao contato (se existir): marca verificado e completa o nome que faltava.
function syncContact(userId, row, exists, waName) {
  const c = row.contact_id ? sql.prepare('SELECT * FROM contacts WHERE id = ? AND user_id = ?').get(row.contact_id, userId) : store.contactByPhone(userId, row.phone);
  if (!c) return;
  store.markChecked(userId, c.id, exists);
  if (exists && waName && !c.name) sql.prepare('UPDATE contacts SET name = ? WHERE id = ?').run(waName, c.id);
  if (!row.contact_id) sql.prepare('UPDATE verify_queue SET contact_id = ? WHERE id = ?').run(c.id, row.id);
}

function start(userId) {
  if (jobs.get(userId)?.state === 'running') return getJob(userId);
  const client = wa.get(checkerKey(userId));
  if (client.state !== 'ready') throw new Error('Conecte o WhatsApp verificador antes (botão de conexão, no topo)');
  if (!countPending(userId)) throw new Error('A fila "A verificar" está vazia');
  const job = { state: 'running', done: 0, valid: 0, invalid: 0, errors: 0, startedAt: Date.now(), stop: false, message: null };
  jobs.set(userId, job);
  (async () => {
    let streak = 0;
    for (;;) {
      if (job.stop) { job.state = 'stopped'; job.message = 'Parado por você.'; break; }
      const row = sql.prepare("SELECT * FROM verify_queue WHERE user_id = ? AND status = 'pending' ORDER BY id LIMIT 1").get(userId);
      if (!row) break;
      if (client.state !== 'ready') { job.state = 'error'; job.message = 'O WhatsApp verificador desconectou. Conecte de novo e continue.'; break; }
      try {
        const r = await client.checkNumber(row.phone);
        // Sem nome pelo verificador: o WhatsApp de envio pode conhecer (conversa ou grupo em comum).
        if (r.exists && !r.name) r.name = (await wa.get(userId).knownNames([row.phone]))[row.phone] || null;
        sql.prepare("UPDATE verify_queue SET status = ?, wa_name = ?, checked_at = datetime('now', 'localtime') WHERE id = ?")
          .run(r.exists ? 'valid' : 'invalid', r.name || null, row.id);
        syncContact(userId, row, r.exists, r.name);
        r.exists ? job.valid++ : job.invalid++;
        streak = 0;
      } catch (err) {
        job.errors++;
        if (++streak >= 5) { job.state = 'error'; job.message = `5 consultas seguidas falharam (${err.message}). Verificação parada.`; break; }
      }
      job.done++;
      // Ritmo humano: 2,5 a 6 s entre consultas e uma pausa maior a cada 40.
      await sleep(job.done % 40 === 0 ? randInt(30000, 60000) : randInt(2500, 6000));
    }
    if (job.state === 'running') job.state = 'done';
    if (job.invalid) store.closeBlockedItems(userId);
    store.event(userId, job.state === 'done' ? 'ok' : 'warn',
      `Verificação de números: ${job.done} conferido(s), ${job.valid} com WhatsApp, ${job.invalid} sem WhatsApp.${job.message ? ' ' + job.message : ''}`);
  })();
  return getJob(userId);
}

function stop(userId) {
  const job = jobs.get(userId);
  if (job?.state === 'running') job.stop = true;
  return getJob(userId);
}

// Salva os que têm WhatsApp como contatos (nome da lista, senão o do WhatsApp), com etiquetas opcionais.
function saveAsContacts(userId, ids, tags) {
  const rows = (ids?.length
    ? ids.map((id) => sql.prepare("SELECT * FROM verify_queue WHERE id = ? AND user_id = ? AND status = 'valid'").get(id, userId))
    : sql.prepare("SELECT * FROM verify_queue WHERE user_id = ? AND status = 'valid'").all(userId)).filter(Boolean);
  const items = rows.map((r) => ({ phone: r.phone, name: r.name || r.wa_name || null }));
  const { added, existing } = db.addContacts(userId, items);
  const tagList = store.parseTags(tags);
  const contactIds = [];
  for (const r of rows) {
    const c = store.contactByPhone(userId, r.phone);
    if (!c) continue;
    contactIds.push(c.id);
    store.markChecked(userId, c.id, true);
    sql.prepare('UPDATE verify_queue SET contact_id = ? WHERE id = ?').run(c.id, r.id);
  }
  if (tagList.length) store.updateContactTags(userId, contactIds, tagList, []);
  return { added, existing, total: rows.length };
}

// Nomes conhecidos pelos dois WhatsApps (envio e verificador), só com dados locais: sem consulta ao servidor do WhatsApp.
async function knownNames(userId, phones) {
  const out = {};
  for (const client of [wa.get(userId), wa.get(checkerKey(userId))]) {
    const left = phones.filter((p) => !out[p]);
    for (let i = 0; i < left.length; i += 200) Object.assign(out, await client.knownNames(left.slice(i, i + 200)));
  }
  return out;
}

// Sem nome: primeiro tenta os nomes já conhecidos (na hora); quem continuar sem nome volta para a fila,
// porque o WhatsApp pode mostrar depois (ex.: a pessoa entrou num grupo em comum).
async function retryNames(userId) {
  const rows = sql.prepare("SELECT id, phone FROM verify_queue WHERE user_id = ? AND status = 'valid' AND COALESCE(name, wa_name, '') = ''").all(userId);
  const names = await knownNames(userId, rows.map((r) => r.phone));
  let found = 0;
  for (const r of rows) {
    if (names[r.phone]) {
      sql.prepare('UPDATE verify_queue SET wa_name = ? WHERE id = ?').run(names[r.phone], r.id);
      found++;
    } else sql.prepare("UPDATE verify_queue SET status = 'pending' WHERE id = ?").run(r.id);
  }
  return { found, requeued: rows.length - found };
}

// Contatos sem nome: completa com o nome que os seus WhatsApps conhecem.
async function fillContactNames(userId, ids) {
  const rows = ids?.length
    ? ids.map((id) => sql.prepare("SELECT id, phone FROM contacts WHERE id = ? AND user_id = ? AND COALESCE(name, '') = ''").get(id, userId)).filter(Boolean)
    : sql.prepare("SELECT id, phone FROM contacts WHERE user_id = ? AND COALESCE(name, '') = ''").all(userId);
  const names = await knownNames(userId, rows.map((r) => r.phone));
  let found = 0;
  for (const r of rows) if (names[r.phone]) found += sql.prepare("UPDATE contacts SET name = ? WHERE id = ? AND COALESCE(name, '') = ''").run(names[r.phone], r.id).changes;
  return { total: rows.length, found };
}

function clear(userId, status) {
  if (!['pending', 'valid', 'invalid'].includes(status)) throw new Error('Coluna inválida');
  if (status === 'pending' && jobs.get(userId)?.state === 'running') throw new Error('Pare a verificação antes de limpar a fila');
  return sql.prepare('DELETE FROM verify_queue WHERE user_id = ? AND status = ?').run(userId, status).changes;
}
const rename = (userId, id, name) => sql.prepare('UPDATE verify_queue SET name = ? WHERE user_id = ? AND id = ?').run(String(name || '').trim().slice(0, 80) || null, userId, id).changes;
const removeOne = (userId, id) => sql.prepare('DELETE FROM verify_queue WHERE user_id = ? AND id = ?').run(userId, id).changes;

module.exports = { checkerKey, getJob, enqueue, enqueueContacts, list, start, stop, saveAsContacts, retryNames, fillContactNames, clear, removeOne, rename };
