// Campanhas, agendamentos, eventos e as informações extras dos contatos (etiquetas, saiu da lista...).
// Tudo sempre filtrado por user_id.
const db = require('./db');

const sql = db.raw;
const cache = new Map();
const q = (text) => {
  let s = cache.get(text);
  if (!s) cache.set(text, (s = sql.prepare(text)));
  return s;
};
const hasColumn = (table, col) => sql.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
const addColumn = (table, col, def) => { if (!hasColumn(table, col)) sql.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`); };

// Antes da primeira mudança de formato, guarda uma cópia completa do banco (uma vez só).
if (!sql.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'campaigns'").get()) {
  const backup = require('path').join(db.DATA_DIR, `envios.antes-campanhas-${Date.now()}.db`);
  sql.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
}

addColumn('contacts', 'tags', "TEXT NOT NULL DEFAULT ''"); // ",clientes,amigos,"
addColumn('contacts', 'opted_out', 'INTEGER NOT NULL DEFAULT 0'); // pediu para sair: nunca mais recebe campanha
addColumn('contacts', 'no_whatsapp', 'INTEGER NOT NULL DEFAULT 0');
addColumn('contacts', 'warm', 'INTEGER NOT NULL DEFAULT 0'); // já conversou com você (veio das conversas ou respondeu)
addColumn('contacts', 'last_sent_at', 'TEXT');
addColumn('contacts', 'replied_at', 'TEXT');
addColumn('contacts', 'checked_at', 'TEXT'); // conferido pelo WhatsApp verificador
addColumn('send_log', 'campaign_id', 'INTEGER');
addColumn('send_log', 'schedule_id', 'INTEGER');
addColumn('send_log', 'kind', "TEXT NOT NULL DEFAULT 'campaign'");
addColumn('send_log', 'numero', 'TEXT'); // telefone do WhatsApp que mandou (o histórico é do chip, não da posição)
// campanhas e conteúdos recorrentes também usam mídias da biblioteca (ids "3,7")

sql.exec(`
  CREATE TABLE IF NOT EXISTS campaigns (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    text       TEXT NOT NULL DEFAULT '',
    image      TEXT,
    image_first INTEGER NOT NULL DEFAULT 0,
    status     TEXT NOT NULL DEFAULT 'paused', -- active | paused | done
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE TABLE IF NOT EXISTS campaign_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    contact_id  INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
    status      TEXT NOT NULL DEFAULT 'pending', -- pending | sent | failed
    error       TEXT,
    attempts    INTEGER NOT NULL DEFAULT 0,
    retry_at    INTEGER, -- ms; tentar de novo só depois disso
    sent_at     TEXT,
    replied_at  TEXT,
    UNIQUE (campaign_id, contact_id)
  );
  CREATE INDEX IF NOT EXISTS idx_items_campaign_status ON campaign_items(campaign_id, status);

  CREATE TABLE IF NOT EXISTS schedules (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    target        TEXT NOT NULL,   -- id do grupo (…@g.us) ou telefone
    target_name   TEXT,
    time          TEXT NOT NULL,   -- "08:00"
    days          TEXT NOT NULL DEFAULT '0123456', -- 0 = domingo
    mode          TEXT NOT NULL DEFAULT 'sequence', -- fixed | sequence | loop
    active        INTEGER NOT NULL DEFAULT 1,
    last_run_date TEXT,
    created_at    TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE TABLE IF NOT EXISTS schedule_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    schedule_id INTEGER NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
    position    INTEGER NOT NULL DEFAULT 0,
    text        TEXT NOT NULL DEFAULT '',
    image       TEXT,
    used_at     TEXT
  );

  CREATE TABLE IF NOT EXISTS events (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    level      TEXT NOT NULL DEFAULT 'info', -- info | ok | warn | error
    message    TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE INDEX IF NOT EXISTS idx_events_user ON events(user_id, id);
`);
addColumn('campaigns', 'media_ids', "TEXT NOT NULL DEFAULT ''");
addColumn('campaigns', 'weight', 'REAL NOT NULL DEFAULT 1'); // Ritmo Inteligente: parte do dia (peso)
addColumn('campaigns', 'max_per_day', 'INTEGER'); // máximo desta campanha por dia (opcional)
addColumn('campaigns', 'start_at', 'TEXT'); // "AAAA-MM-DD HH:MM": antes disso não sai nada
addColumn('campaigns', 'ia_product', 'INTEGER'); // produto da base do atendimento: a IA responde quem responder a campanha
addColumn('campaigns', 'numero', 'TEXT'); // telefone que manda esta campanha (vazio = qualquer um)
addColumn('schedule_items', 'media_id', 'INTEGER');
addColumn('schedule_items', 'poll', 'TEXT'); // enquete do conteúdo (JSON, ver poll.js)
// Opções nativas do WhatsApp (JSON, ver nativo.js): menções, fixar, voz, figurinha, localização, contato, evento...
addColumn('schedule_items', 'extras', 'TEXT');
addColumn('campaigns', 'extras', 'TEXT');
// Sequência: convite e lembretes com dia marcado por pessoa.
addColumn('campaigns', 'follow_id', 'INTEGER'); // lembrete da campanha X: só para quem a recebeu, sem o descanso entre campanhas
addColumn('campaigns', 'stop_origin', 'TEXT'); // para de escrever a quem comprar deste produto (central de vendas)
addColumn('campaigns', 'send_until', 'TEXT'); // hora limite do dia, "17:00"
addColumn('campaign_items', 'send_on', 'TEXT'); // AAAA-MM-DD: só sai neste dia
addColumn('campaign_items', 'vars', 'TEXT'); // variáveis da pessoa no texto (JSON)

// ---- Ajustes do envio automático ----
const DEFAULTS = {
  autoOn: false,
  dailyLimit: 30,
  days: '123456', // segunda a sábado
  windows: [
    { start: '09:00', end: '12:00', share: 30 },
    { start: '13:00', end: '17:30', share: 45 },
    { start: '17:30', end: '20:00', share: 25 },
  ],
  minGap: 90, // segundos mínimos entre duas mensagens de campanha
  cooldownDays: 7, // a mesma pessoa não recebe duas campanhas em menos de N dias
  warmup: true,
  warmupLevel: 5,
  warmupStep: 5,
  warmupDay: null,
  optoutWords: 'sair, parar, pare, stop, cancelar, descadastrar, remover',
  pauseUntil: 0,
  pauseReason: null,
  distribution: 'equilibrada', // Ritmo Inteligente: equilibrada | em_ordem
  limitPlan: {}, // { 'AAAA-MM-DD': limite }
  limitPlanEnd: null,
  planAfter: null,
  nums: {}, // por telefone de envio: { slot, level (limite do dia), mature, strikes, until (descanso) }; slot null = chip fora de uso
};

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const clampInt = (v, min, max, def) => (Number.isFinite(Number(v)) ? Math.max(min, Math.min(max, Math.round(Number(v)))) : def);

function getConfig(userId) {
  let saved = {};
  try { saved = JSON.parse(db.getSetting(userId, 'engine', '{}')) || {}; } catch {}
  return { ...DEFAULTS, ...saved, windows: Array.isArray(saved.windows) && saved.windows.length ? saved.windows : DEFAULTS.windows };
}

const mapNums = (nums, fn) => Object.fromEntries(Object.entries(nums || {}).map(([k, n]) => [k, fn(n)]));

// Valida o que vem da tela; campos internos (warmupDay, pauseUntil...) só mudam pelo motor.
function sanitizeConfig(input, current) {
  const out = { ...current };
  if ('autoOn' in input) out.autoOn = !!input.autoOn;
  if ('dailyLimit' in input) out.dailyLimit = clampInt(input.dailyLimit, 1, 200, current.dailyLimit);
  if ('days' in input) out.days = [...new Set(String(input.days).replace(/[^0-6]/g, ''))].sort().join('') || current.days;
  if ('minGap' in input) out.minGap = clampInt(input.minGap, 30, 3600, current.minGap);
  if ('cooldownDays' in input) out.cooldownDays = clampInt(input.cooldownDays, 0, 90, current.cooldownDays);
  if ('warmup' in input) out.warmup = !!input.warmup;
  if ('warmupLevel' in input) {
    out.warmupLevel = clampInt(input.warmupLevel, 1, 200, current.warmupLevel);
    if (out.warmupLevel !== current.warmupLevel) out.nums = mapNums(current.nums, (n) => (n.slot === '1' ? { ...n, level: out.warmupLevel } : n));
  }
  if ('warmupStep' in input) out.warmupStep = clampInt(input.warmupStep, 1, 50, current.warmupStep);
  if ('optoutWords' in input) out.optoutWords = String(input.optoutWords).slice(0, 500);
  if ('windows' in input) {
    const ws = (Array.isArray(input.windows) ? input.windows : [])
      .filter((w) => HM.test(w?.start) && HM.test(w?.end) && w.start < w.end)
      .slice(0, 6)
      .map((w) => ({ start: w.start, end: w.end, share: clampInt(w.share, 0, 100, 0) }))
      .sort((a, b) => (a.start < b.start ? -1 : 1));
    if (!ws.length) throw new Error('Defina pelo menos um período com início antes do fim (ex.: 09:00 a 12:00)');
    for (let i = 1; i < ws.length; i++) if (ws[i].start < ws[i - 1].end) throw new Error('Os períodos não podem se sobrepor');
    if (!ws.some((w) => w.share > 0)) throw new Error('Pelo menos um período precisa ter uma parte dos envios');
    out.windows = ws;
  }
  if ('distribution' in input) out.distribution = input.distribution === 'em_ordem' ? 'em_ordem' : 'equilibrada';
  if (input.clearPause) { out.pauseUntil = 0; out.pauseReason = null; out.nums = mapNums(out.nums, (n) => ({ ...n, until: 0 })); }
  return out;
}

function saveConfig(userId, cfg) {
  db.setSetting(userId, 'engine', JSON.stringify(cfg));
  return cfg;
}

// ---- Eventos (o que o motor fez e por quê) ----
function event(userId, level, message) {
  q('INSERT INTO events (user_id, level, message) VALUES (?, ?, ?)').run(userId, level, message);
  require('./avisos').doEvento(level, message);
  q('DELETE FROM events WHERE user_id = ? AND id <= (SELECT id FROM events WHERE user_id = ? ORDER BY id DESC LIMIT 1 OFFSET 300)').run(userId, userId);
}
const events = (userId, limit = 40) => q('SELECT * FROM events WHERE user_id = ? ORDER BY id DESC LIMIT ?').all(userId, limit);

// ---- Etiquetas e contatos ----
const cleanTag = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 30);
const parseTags = (v) => [...new Set((Array.isArray(v) ? v : String(v || '').split(',')).map(cleanTag).filter(Boolean))];
const joinTags = (tags) => (tags.length ? ',' + tags.join(',') + ',' : '');
const splitTags = (s) => String(s || '').split(',').filter(Boolean);

const contactCols = `c.id, c.phone, c.name, c.tags, c.opted_out, c.no_whatsapp, c.warm, c.last_sent_at, c.replied_at, c.checked_at, c.created_at`;

function listContacts(userId) {
  return q(`SELECT ${contactCols} FROM contacts c WHERE c.user_id = ? ORDER BY c.name IS NULL, c.name COLLATE NOCASE, c.id`).all(userId)
    .map((c) => ({ ...c, tags: splitTags(c.tags) }));
}

function allTags(userId) {
  const counts = new Map();
  for (const { tags } of q('SELECT tags FROM contacts WHERE user_id = ? AND tags != \'\'').all(userId)) {
    for (const t of splitTags(tags)) counts.set(t, (counts.get(t) || 0) + 1);
  }
  return [...counts].map(([tag, n]) => ({ tag, n })).sort((a, b) => a.tag.localeCompare(b.tag, 'pt-BR'));
}

const updateContactTags = sql.transaction((userId, ids, add, remove) => {
  let changed = 0;
  for (const id of ids) {
    const row = q('SELECT tags FROM contacts WHERE id = ? AND user_id = ?').get(id, userId);
    if (!row) continue;
    const set = new Set(splitTags(row.tags));
    add.forEach((t) => set.add(t));
    remove.forEach((t) => set.delete(t));
    changed += q('UPDATE contacts SET tags = ? WHERE id = ? AND user_id = ?').run(joinTags([...set].sort()), id, userId).changes;
  }
  return changed;
});

// Filtro de contatos usado pela tela e pela IA: busca, etiquetas (qualquer/todas/sem), situação e campanha.
const normTxt = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
const SITUATION = {
  sem_nome: (c) => !c.name, respondeu: (c) => !!c.replied_at, saiu: (c) => !!c.opted_out, sem_whatsapp: (c) => !!c.no_whatsapp,
  quente: (c) => !!c.warm, verificado: (c) => !!c.checked_at && !c.no_whatsapp, nao_verificado: (c) => !c.checked_at && !c.no_whatsapp,
};
const ITEM_STATUS = { na_fila: "i.status = 'pending'", enviado: "i.status = 'sent'", falhou: "i.status = 'failed'", respondeu: 'i.replied_at IS NOT NULL' };
function filterContacts(userId, f = {}) {
  let list = listContacts(userId);
  if (f.campanha) {
    if (!getCampaign(userId, Number(f.campanha))) throw new Error('Campanha não encontrada');
    const cond = ITEM_STATUS[f.status_na_campanha] || '1';
    const ids = new Set(q(`SELECT i.contact_id FROM campaign_items i WHERE i.campaign_id = ? AND ${cond}`).all(Number(f.campanha)).map((r) => r.contact_id));
    list = list.filter((c) => ids.has(c.id));
  }
  if (f.fora_da_campanha) {
    const ids = new Set(q('SELECT contact_id FROM campaign_items WHERE campaign_id = ?').all(Number(f.fora_da_campanha)).map((r) => r.contact_id));
    list = list.filter((c) => !ids.has(c.id));
  }
  const any = parseTags(f.etiqueta || f.etiquetas);
  if (any.length) list = list.filter((c) => any.some((t) => c.tags.includes(t)));
  const all = parseTags(f.todas_etiquetas);
  if (all.length) list = list.filter((c) => all.every((t) => c.tags.includes(t)));
  const not = parseTags(f.sem_as_etiquetas);
  if (not.length) list = list.filter((c) => !not.some((t) => c.tags.includes(t)));
  if (f.sem_etiqueta) list = list.filter((c) => !c.tags.length);
  if (SITUATION[f.situacao]) list = list.filter(SITUATION[f.situacao]);
  if (f.criado_de) list = list.filter((c) => c.created_at >= String(f.criado_de));
  if (f.criado_ate) list = list.filter((c) => c.created_at <= String(f.criado_ate) + (String(f.criado_ate).length <= 10 ? ' 23:59:59' : ''));
  const qq = normTxt(f.busca);
  const digits = String(f.busca || '').replace(/\D/g, '');
  if (qq) list = list.filter((c) => normTxt(c.name).includes(qq) || (digits.length >= 3 && c.phone.includes(digits)));
  return list;
}

// Renomeia (ou junta com outra) uma etiqueta em todos os contatos; para "" apaga a etiqueta.
const renameTag = sql.transaction((userId, from, to) => {
  const [a] = parseTags(from);
  const [b] = parseTags(to);
  if (!a) throw new Error('Informe a etiqueta');
  let n = 0;
  for (const row of q("SELECT id, tags FROM contacts WHERE user_id = ? AND tags LIKE ?").all(userId, `%,${a},%`)) {
    const set = new Set(splitTags(row.tags));
    set.delete(a);
    if (b) set.add(b);
    n += q('UPDATE contacts SET tags = ? WHERE id = ?').run(joinTags([...set].sort()), row.id).changes;
  }
  return n;
});

function updateContact(userId, id, { name, tags, optedOut }) {
  const c = q('SELECT * FROM contacts WHERE id = ? AND user_id = ?').get(id, userId);
  if (!c) throw new Error('Contato não encontrado');
  q('UPDATE contacts SET name = ?, tags = ?, opted_out = ? WHERE id = ? AND user_id = ?').run(
    name === undefined ? c.name : String(name).trim().slice(0, 80) || null,
    tags === undefined ? c.tags : joinTags(parseTags(tags)),
    optedOut === undefined ? c.opted_out : optedOut ? 1 : 0,
    id, userId,
  );
}

const deleteContacts = sql.transaction((userId, ids) => {
  let n = 0;
  for (const id of ids) n += q('DELETE FROM contacts WHERE id = ? AND user_id = ?').run(id, userId).changes;
  return n;
});

// Telefones brasileiros com e sem o 9º dígito são a mesma pessoa.
function phoneVariants(phone) {
  const p = String(phone || '');
  if (/^55\d{2}9\d{8}$/.test(p)) return [p, p.slice(0, 4) + p.slice(5)];
  if (/^55\d{2}[6-9]\d{7}$/.test(p)) return [p, p.slice(0, 4) + '9' + p.slice(4)];
  return [p];
}
function contactByPhone(userId, phone) {
  for (const p of phoneVariants(phone)) {
    const c = q('SELECT * FROM contacts WHERE user_id = ? AND phone = ?').get(userId, p);
    if (c) return c;
  }
  return null;
}

// ---- Campanhas ----
const campaignStats = `
  SELECT c.*,
    (SELECT COUNT(*) FROM campaign_items i WHERE i.campaign_id = c.id) AS total,
    (SELECT COUNT(*) FROM campaign_items i WHERE i.campaign_id = c.id AND i.status = 'pending') AS pending,
    (SELECT COUNT(*) FROM campaign_items i WHERE i.campaign_id = c.id AND i.status = 'sent') AS sent,
    (SELECT COUNT(*) FROM campaign_items i WHERE i.campaign_id = c.id AND i.status = 'failed') AS failed,
    (SELECT COUNT(*) FROM campaign_items i WHERE i.campaign_id = c.id AND i.replied_at IS NOT NULL) AS replied
  FROM campaigns c`;

const listCampaigns = (userId) => q(`${campaignStats} WHERE c.user_id = ? ORDER BY c.status = 'done', c.id DESC`).all(userId);
const getCampaign = (userId, id) => q(`${campaignStats} WHERE c.user_id = ? AND c.id = ?`).get(userId, id);

// Item (i) da campanha (k) que pode sair hoje: dia e hora marcados e, no lembrete, quem recebeu a mensagem anterior e não respondeu.
const DUE = `(i.send_on IS NULL OR i.send_on = date('now', 'localtime'))
  AND (k.start_at IS NULL OR k.start_at <= strftime('%Y-%m-%d %H:%M', 'now', 'localtime'))
  AND (k.send_until IS NULL OR strftime('%H:%M', 'now', 'localtime') < k.send_until)
  AND (k.follow_id IS NULL OR (
    EXISTS (SELECT 1 FROM campaign_items p WHERE p.campaign_id = k.follow_id AND p.contact_id = i.contact_id AND p.status = 'sent'
      AND NOT EXISTS (SELECT 1 FROM contacts r WHERE r.id = p.contact_id AND r.replied_at >= p.sent_at))
    AND NOT EXISTS (SELECT 1 FROM send_log l WHERE l.contact_id = i.contact_id AND l.kind = 'campaign' AND l.status = 'sent' AND date(l.created_at) = date('now', 'localtime'))))`;

// Liga a campanha a uma sequência. undefined deixa como está; null tira.
function setSequence(userId, id, { followId, stopOrigin, sendUntil, startAt, iaProduct, numero }) {
  if (!getCampaign(userId, id)) throw new Error('Campanha não encontrada');
  if (followId && (Number(followId) === Number(id) || !getCampaign(userId, followId))) throw new Error('lembrete_de: campanha não encontrada');
  if (sendUntil && !/^([01]\d|2[0-3]):[0-5]\d$/.test(sendUntil)) throw new Error('enviar_ate no formato HH:MM');
  if (startAt && !/^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$/.test(startAt)) throw new Error('comecar_em no formato AAAA-MM-DD HH:MM');
  if (startAt !== undefined) q('UPDATE campaigns SET start_at = ? WHERE id = ?').run(startAt || null, id);
  if (iaProduct !== undefined) q('UPDATE campaigns SET ia_product = ? WHERE id = ?').run(iaProduct || null, id);
  if (numero !== undefined) q('UPDATE campaigns SET numero = ? WHERE id = ?').run(numero || null, id);
  if (followId !== undefined) q('UPDATE campaigns SET follow_id = ? WHERE id = ?').run(followId || null, id);
  if (stopOrigin !== undefined) q('UPDATE campaigns SET stop_origin = ? WHERE id = ?').run(stopOrigin || null, id);
  if (sendUntil !== undefined) q('UPDATE campaigns SET send_until = ? WHERE id = ?').run(sendUntil || null, id);
}
// Dia marcado e variáveis de uma pessoa que ainda está na fila.
const setItem = (campaignId, contactId, { sendOn = null, vars = null }) =>
  q("UPDATE campaign_items SET send_on = ?, vars = ? WHERE campaign_id = ? AND contact_id = ? AND status = 'pending'").run(sendOn, vars ? JSON.stringify(vars) : null, campaignId, contactId).changes;
// Comprou: sai da fila das campanhas daquele produto.
function stopForBuyer(userId, origin, phone) {
  const ids = phoneVariants(phone).flatMap((p) => q('SELECT id FROM contacts WHERE user_id = ? AND phone = ?').all(userId, p).map((c) => c.id));
  let n = 0;
  for (const id of ids) n += q(`UPDATE campaign_items SET status = 'failed', error = 'Já comprou' WHERE status = 'pending' AND contact_id = ?
    AND campaign_id IN (SELECT id FROM campaigns WHERE user_id = ? AND stop_origin = ?)`).run(id, userId, origin).changes;
  return n;
}

function createCampaign(userId, { name, text = '', image = null, imageFirst = false, status = 'paused', mediaIds = '', extras = null }) {
  const r = q('INSERT INTO campaigns (user_id, name, text, image, image_first, status, media_ids, extras) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(userId, String(name || 'Nova campanha').trim().slice(0, 80) || 'Nova campanha', String(text || '').slice(0, 4000), image, imageFirst ? 1 : 0, status, cleanMediaIds(userId, mediaIds), extras);
  return getCampaign(userId, r.lastInsertRowid);
}

function updateCampaign(userId, id, fields) {
  const c = getCampaign(userId, id);
  if (!c) throw new Error('Campanha não encontrada');
  const next = {
    name: fields.name !== undefined ? String(fields.name).trim().slice(0, 80) || c.name : c.name,
    text: typeof fields.text === 'string' ? fields.text.slice(0, 4000) : c.text,
    image: fields.image !== undefined ? fields.image : c.image,
    image_first: fields.imageFirst !== undefined ? (fields.imageFirst ? 1 : 0) : c.image_first,
    status: ['active', 'paused', 'done'].includes(fields.status) ? fields.status : c.status,
    media_ids: fields.mediaIds !== undefined ? cleanMediaIds(userId, fields.mediaIds) : c.media_ids,
    extras: fields.extras !== undefined ? fields.extras : c.extras,
  };
  q('UPDATE campaigns SET name = ?, text = ?, image = ?, image_first = ?, status = ?, media_ids = ?, extras = ? WHERE id = ? AND user_id = ?')
    .run(next.name, next.text, next.image, next.image_first, next.status, next.media_ids, next.extras, id, userId);
  return getCampaign(userId, id);
}

// Só ids de mídias deste usuário, sem repetir, na ordem dada.
function cleanMediaIds(userId, v) {
  const ids = (Array.isArray(v) ? v : String(v || '').split(',')).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
  return [...new Set(ids)].filter((id) => q('SELECT 1 FROM media WHERE id = ? AND user_id = ?').get(id, userId)).join(',');
}

const deleteCampaign = (userId, id) => q('DELETE FROM campaigns WHERE id = ? AND user_id = ?').run(id, userId).changes;

function listItems(userId, campaignId, status) {
  const base = `SELECT i.*, c.phone, c.name, c.opted_out, c.no_whatsapp, c.warm FROM campaign_items i
    JOIN campaigns k ON k.id = i.campaign_id JOIN contacts c ON c.id = i.contact_id
    WHERE k.user_id = ? AND i.campaign_id = ?`;
  const order = " ORDER BY CASE i.status WHEN 'pending' THEN 0 ELSE 1 END, i.sent_at DESC, i.id";
  return status && status !== 'all'
    ? q(base + ' AND i.status = ?' + order).all(userId, campaignId, status)
    : q(base + order).all(userId, campaignId);
}

// Coloca contatos na campanha. requeue: quem já está nela (enviado/falhou) volta para pendente.
const addToCampaign = sql.transaction((userId, campaignId, contactIds, { requeue = false } = {}) => {
  if (!getCampaign(userId, campaignId)) throw new Error('Campanha não encontrada');
  let added = 0;
  let requeued = 0;
  let skipped = 0;
  for (const id of contactIds) {
    const c = q('SELECT id, opted_out, no_whatsapp FROM contacts WHERE id = ? AND user_id = ?').get(id, userId);
    if (!c) continue;
    if (c.opted_out || c.no_whatsapp) { skipped++; continue; }
    const r = q('INSERT OR IGNORE INTO campaign_items (campaign_id, contact_id) VALUES (?, ?)').run(campaignId, id);
    if (r.changes) added++;
    else if (requeue) {
      requeued += q("UPDATE campaign_items SET status = 'pending', error = NULL, attempts = 0, retry_at = NULL, sent_at = NULL WHERE campaign_id = ? AND contact_id = ? AND status != 'pending'")
        .run(campaignId, id).changes;
    }
  }
  if (added || requeued) q("UPDATE campaigns SET status = 'paused' WHERE id = ? AND status = 'done'").run(campaignId);
  return { added, requeued, skipped };
});

const contactIdsByTags = (userId, tags) => {
  const list = parseTags(tags);
  if (!list.length) return q('SELECT id FROM contacts WHERE user_id = ?').all(userId).map((r) => r.id);
  const where = list.map(() => 'tags LIKE ?').join(' OR ');
  return q(`SELECT id FROM contacts WHERE user_id = ? AND (${where})`).all(userId, ...list.map((t) => `%,${t},%`)).map((r) => r.id);
};

const itemsBelongTo = (userId, campaignId) => !!getCampaign(userId, campaignId);

function resetItems(userId, campaignId, ids, all) {
  if (!itemsBelongTo(userId, campaignId)) throw new Error('Campanha não encontrada');
  const base = "UPDATE campaign_items SET status = 'pending', error = NULL, attempts = 0, retry_at = NULL, sent_at = NULL WHERE campaign_id = ? AND status != 'pending'";
  let n = 0;
  if (all) n = q(base).run(campaignId).changes;
  else for (const id of ids) n += q(base + ' AND id = ?').run(campaignId, id).changes;
  if (n) q("UPDATE campaigns SET status = 'paused' WHERE id = ? AND status = 'done'").run(campaignId);
  return n;
}

function removeItems(userId, campaignId, ids) {
  if (!itemsBelongTo(userId, campaignId)) throw new Error('Campanha não encontrada');
  let n = 0;
  for (const id of ids) n += q('DELETE FROM campaign_items WHERE campaign_id = ? AND id = ?').run(campaignId, id).changes;
  return n;
}

const getItem = (userId, itemId) => q(`SELECT i.*, c.phone, c.name, c.opted_out, c.no_whatsapp, c.last_sent_at, c.warm, k.user_id, k.text, k.image, k.image_first, k.media_ids, k.name AS campaign_name
  FROM campaign_items i JOIN campaigns k ON k.id = i.campaign_id JOIN contacts c ON c.id = i.contact_id
  WHERE i.id = ? AND k.user_id = ?`).get(itemId, userId);

// Próximos candidatos de campanhas ativas: sem pedido de saída, com WhatsApp, fora do intervalo de descanso.
function candidates(userId, cooldownDays, limit = 25, campaignId = null) {
  return q(`SELECT i.id FROM campaign_items i JOIN campaigns k ON k.id = i.campaign_id JOIN contacts c ON c.id = i.contact_id
    WHERE k.user_id = ? AND k.status = 'active' AND i.status = 'pending' AND (? IS NULL OR k.id = ?)
      AND (i.retry_at IS NULL OR i.retry_at <= ?)
      AND c.opted_out = 0 AND c.no_whatsapp = 0
      AND ${DUE}
      AND (k.follow_id IS NOT NULL OR c.last_sent_at IS NULL OR c.last_sent_at <= datetime('now', 'localtime', ?))
    ORDER BY c.warm DESC, c.replied_at IS NULL, k.id, i.id LIMIT ?`)
    .all(userId, campaignId, campaignId, Date.now(), `-${Number(cooldownDays) || 0} days`, limit).map((r) => getItem(userId, r.id));
}

// Andamento de uma campanha: últimos envios (com falhas) e os próximos da fila, na ordem do motor.
function campaignProgress(userId, id, cooldownDays) {
  const c = getCampaign(userId, Number(id));
  if (!c) throw new Error('Campanha não encontrada');
  const recentes = q(`SELECT l.created_at AS quando, l.status, l.error AS erro, l.phone AS telefone, ct.name AS nome FROM send_log l
    LEFT JOIN contacts ct ON ct.id = l.contact_id WHERE l.user_id = ? AND l.kind = 'campaign' AND l.campaign_id = ? ORDER BY l.id DESC LIMIT 8`).all(userId, c.id);
  const cut = `-${Number(cooldownDays) || 0} days`;
  const aSeguir = q(`SELECT c.name AS nome, c.phone AS telefone, i.attempts AS tentativas,
      CASE WHEN i.retry_at > @now THEN i.retry_at END AS nova_tentativa_ms,
      CASE WHEN c.last_sent_at > datetime('now', 'localtime', @cut) THEN datetime(c.last_sent_at, @fim) END AS livre_em
    FROM campaign_items i JOIN contacts c ON c.id = i.contact_id
    WHERE i.campaign_id = @id AND i.status = 'pending' AND c.opted_out = 0 AND c.no_whatsapp = 0
    ORDER BY (i.retry_at > @now OR c.last_sent_at > datetime('now', 'localtime', @cut)), c.warm DESC, c.replied_at IS NULL, i.id LIMIT 6`)
    .all({ id: c.id, now: Date.now(), cut, fim: `+${Number(cooldownDays) || 0} days` });
  return { total: c.total, enviados: c.sent, na_fila: c.pending, falhas: c.failed, responderam: c.replied, recentes, a_seguir: aSeguir };
}

// Fila das campanhas para o diagnóstico: quem pode receber agora e por que o resto não pode.
function queueStats(userId, cooldownDays) {
  const camp = q(`SELECT k.id, k.name, k.status, COUNT(i.id) AS pending FROM campaigns k JOIN campaign_items i ON i.campaign_id = k.id AND i.status = 'pending'
    WHERE k.user_id = ? GROUP BY k.id`).all(userId);
  const cut = `-${Number(cooldownDays) || 0} days`;
  const r = q(`SELECT
      SUM(CASE WHEN (i.retry_at IS NULL OR i.retry_at <= @now) AND ${DUE} AND (k.follow_id IS NOT NULL OR c.last_sent_at IS NULL OR c.last_sent_at <= datetime('now', 'localtime', @cut)) THEN 1 ELSE 0 END) AS prontos,
      SUM(CASE WHEN c.last_sent_at > datetime('now', 'localtime', @cut) THEN 1 ELSE 0 END) AS descanso,
      SUM(CASE WHEN i.retry_at > @now THEN 1 ELSE 0 END) AS reenvio,
      datetime(MIN(CASE WHEN c.last_sent_at > datetime('now', 'localtime', @cut) THEN c.last_sent_at END), @fim) AS livreEm
    FROM campaign_items i JOIN campaigns k ON k.id = i.campaign_id JOIN contacts c ON c.id = i.contact_id
    WHERE k.user_id = @uid AND k.status = 'active' AND i.status = 'pending' AND c.opted_out = 0 AND c.no_whatsapp = 0`)
    .get({ uid: userId, now: Date.now(), cut, fim: `+${Number(cooldownDays) || 0} days` });
  return { ativas: camp.filter((c) => c.status === 'active'), pausadas: camp.filter((c) => c.status !== 'active'), prontos: r.prontos || 0, descanso: r.descanso || 0, reenvio: r.reenvio || 0, livreEm: r.livreEm };
}

// Pendentes que não podem sair (pediu para sair / sem WhatsApp) saem da fila com o motivo.
function closeBlockedItems(userId) {
  // Dia marcado que passou (ou lembrete de quem já respondeu): não sai atrasado, com o prazo errado.
  q(`UPDATE campaign_items SET status = 'failed', error = 'Passou do dia marcado' WHERE status = 'pending' AND send_on < date('now', 'localtime')
     AND campaign_id IN (SELECT id FROM campaigns WHERE user_id = ?)`).run(userId);
  q(`UPDATE campaign_items SET status = 'failed', error = 'Já respondeu: sem lembrete' WHERE status = 'pending' AND EXISTS (
       SELECT 1 FROM campaigns k JOIN campaign_items p ON p.campaign_id = k.follow_id
       JOIN contacts r ON r.id = p.contact_id
       WHERE k.id = campaign_items.campaign_id AND k.user_id = ? AND p.contact_id = campaign_items.contact_id AND p.status = 'sent' AND r.replied_at >= p.sent_at)`).run(userId);
  q(`UPDATE campaign_items SET status = 'failed', error = CASE WHEN (SELECT opted_out FROM contacts WHERE id = contact_id) = 1 THEN 'Pediu para sair da lista' ELSE 'Número sem WhatsApp' END
     WHERE status = 'pending' AND campaign_id IN (SELECT id FROM campaigns WHERE user_id = ?)
       AND contact_id IN (SELECT id FROM contacts WHERE user_id = ? AND (opted_out = 1 OR no_whatsapp = 1))`).run(userId, userId);
}

// Campanhas ativas sem pendentes terminam.
function finishCampaigns(userId) {
  const done = q(`SELECT id, name FROM campaigns k WHERE user_id = ? AND status = 'active'
    AND NOT EXISTS (SELECT 1 FROM campaign_items i WHERE i.campaign_id = k.id AND i.status = 'pending')
    AND EXISTS (SELECT 1 FROM campaign_items i WHERE i.campaign_id = k.id)`).all(userId);
  for (const c of done) {
    q("UPDATE campaigns SET status = 'done' WHERE id = ?").run(c.id);
    event(userId, 'ok', `Campanha "${c.name}" terminou: todos da lista foram atendidos.`);
  }
}

function markItemSent(userId, item, text, numero = null) {
  q("UPDATE campaign_items SET status = 'sent', error = NULL, sent_at = datetime('now', 'localtime'), retry_at = NULL WHERE id = ?").run(item.id);
  q("UPDATE contacts SET last_sent_at = datetime('now', 'localtime') WHERE id = ? AND user_id = ?").run(item.contact_id, userId);
  logSend(userId, { kind: 'campaign', campaignId: item.campaign_id, contactId: item.contact_id, target: item.phone, status: 'sent', message: text, image: item.image, numero });
}

function markItemFailed(userId, item, error, { retryAt = null, final = true, numero = null } = {}) {
  if (final) q("UPDATE campaign_items SET status = 'failed', error = ?, attempts = attempts + 1, retry_at = NULL WHERE id = ?").run(error, item.id);
  else q('UPDATE campaign_items SET error = ?, attempts = attempts + 1, retry_at = ? WHERE id = ?').run(error, retryAt, item.id);
  logSend(userId, { kind: 'campaign', campaignId: item.campaign_id, contactId: item.contact_id, target: item.phone, status: 'failed', image: item.image, error, numero });
}

// Resultado do verificador: sem WhatsApp sai das filas; com WhatsApp fica marcado como conferido.
const markChecked = (userId, contactId, exists) =>
  q("UPDATE contacts SET checked_at = datetime('now', 'localtime'), no_whatsapp = ? WHERE id = ? AND user_id = ?").run(exists ? 0 : 1, contactId, userId);
const uncheckedContacts = (userId) => q('SELECT id, phone FROM contacts WHERE user_id = ? AND checked_at IS NULL AND no_whatsapp = 0 AND opted_out = 0 ORDER BY warm DESC, id').all(userId);
const contactsByIds = (userId, ids) => ids.map((id) => q('SELECT id, phone FROM contacts WHERE id = ? AND user_id = ?').get(id, userId)).filter(Boolean);
const markNoWhatsapp = (userId, contactId) => q('UPDATE contacts SET no_whatsapp = 1 WHERE id = ? AND user_id = ?').run(contactId, userId);

function logSend(userId, { kind, campaignId = null, scheduleId = null, contactId = null, target, status, message = null, image = null, error = null, numero = null }) {
  q('INSERT INTO send_log (user_id, contact_id, phone, status, message, image, error, campaign_id, schedule_id, kind, numero) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(userId, contactId, target, status, message, image, error, campaignId, scheduleId, kind, numero);
}

// Mensagens de campanha entregues num dia (é o que conta para o limite diário).
const sentOn = (userId, day) => q("SELECT COUNT(*) AS n FROM send_log WHERE user_id = ? AND kind = 'campaign' AND status = 'sent' AND date(created_at) = ?").get(userId, day).n;

// Campanha por WhatsApp no dia ({ '55119...': 10 }) e qual WhatsApp falou por último com o contato.
const sentByNumber = (userId, day) => Object.fromEntries(q("SELECT COALESCE(numero, '') AS k, COUNT(*) AS n FROM send_log WHERE user_id = ? AND kind = 'campaign' AND status = 'sent' AND date(created_at) = ? GROUP BY 1").all(userId, day).map((r) => [r.k, r.n]));
const lastNumberTo = (userId, contactId) => q("SELECT numero AS k FROM send_log WHERE user_id = ? AND contact_id = ? AND kind = 'campaign' AND status = 'sent' ORDER BY id DESC LIMIT 1").get(userId, contactId)?.k;

// O que foi enviado antes de guardar o telefone passa para o número principal.
const adoptHistory = (userId, numero) => q("UPDATE send_log SET numero = ? WHERE user_id = ? AND kind = 'campaign' AND (numero IS NULL OR numero = '1')").run(numero, userId);
// Saúde de um número: últimos 7 dias de campanha (e falhas de hoje).
const numberStats = (userId, numero) => q(`SELECT
    COUNT(DISTINCT CASE WHEN l.status = 'sent' THEN l.contact_id END) AS sent,
    COUNT(DISTINCT CASE WHEN l.status = 'sent' AND c.replied_at >= datetime('now', 'localtime', '-7 days') THEN c.id END) AS replied,
    COUNT(DISTINCT CASE WHEN l.status = 'sent' AND c.opted_out = 1 AND c.replied_at >= datetime('now', 'localtime', '-7 days') THEN c.id END) AS optouts,
    COUNT(CASE WHEN l.status = 'failed' AND l.error != 'Número sem WhatsApp' AND date(l.created_at) = date('now', 'localtime') THEN 1 END) AS failedToday
  FROM send_log l LEFT JOIN contacts c ON c.id = l.contact_id
  WHERE l.user_id = ? AND l.kind = 'campaign' AND l.numero = ? AND l.created_at >= datetime('now', 'localtime', '-7 days')`).get(userId, numero);

// ---- Respostas ----
function registerReply(userId, contact) {
  q("UPDATE contacts SET replied_at = datetime('now', 'localtime'), warm = 1 WHERE id = ?").run(contact.id);
  // A resposta conta para a campanha mais recente que falou com ele nos últimos 14 dias.
  q(`UPDATE campaign_items SET replied_at = datetime('now', 'localtime') WHERE id = (
       SELECT i.id FROM campaign_items i JOIN campaigns k ON k.id = i.campaign_id
       WHERE k.user_id = ? AND i.contact_id = ? AND i.status = 'sent' AND i.replied_at IS NULL
         AND i.sent_at >= datetime('now', 'localtime', '-14 days')
       ORDER BY i.sent_at DESC LIMIT 1)`).run(userId, contact.id);
}
const optOut = (userId, contactId) => q('UPDATE contacts SET opted_out = 1 WHERE id = ? AND user_id = ?').run(contactId, userId);
const markWarm = (userId, phones) => {
  let n = 0;
  for (const p of phones) n += q('UPDATE contacts SET warm = 1 WHERE user_id = ? AND phone = ?').run(userId, p).changes;
  return n;
};

// ---- Agendamentos ----
const listSchedules = (userId) => q(`SELECT s.*,
    (SELECT COUNT(*) FROM schedule_items i WHERE i.schedule_id = s.id) AS items,
    (SELECT COUNT(*) FROM schedule_items i WHERE i.schedule_id = s.id AND i.used_at IS NULL) AS unused
  FROM schedules s WHERE s.user_id = ? ORDER BY s.time, s.id`).all(userId);
const getSchedule = (userId, id) => listSchedules(userId).find((s) => s.id === Number(id)) || null;
const scheduleItems = (scheduleId) => q('SELECT * FROM schedule_items WHERE schedule_id = ? ORDER BY position, id').all(scheduleId);

function saveSchedule(userId, id, input) {
  const cur = id ? getSchedule(userId, id) : null;
  if (id && !cur) throw new Error('Agendamento não encontrado');
  const s = {
    name: String(input.name ?? cur?.name ?? '').trim().slice(0, 80),
    target: String(input.target ?? cur?.target ?? '').trim(),
    target_name: String(input.targetName ?? cur?.target_name ?? '').trim().slice(0, 120) || null,
    time: String(input.time ?? cur?.time ?? ''),
    days: [...new Set(String(input.days ?? cur?.days ?? '').replace(/[^0-6]/g, ''))].sort().join(''),
    mode: ['fixed', 'sequence', 'loop'].includes(input.mode) ? input.mode : cur?.mode || 'sequence',
    active: input.active !== undefined ? (input.active ? 1 : 0) : cur ? cur.active : 1,
  };
  if (!s.name) throw new Error('Dê um nome ao agendamento');
  if (!/^\d+(-\d+)?@g\.us$/.test(s.target) && !/^\d{11,15}$/.test(s.target)) throw new Error('Escolha um grupo ou informe um número de telefone');
  if (!HM.test(s.time)) throw new Error('Informe o horário no formato 08:00');
  if (!s.days) throw new Error('Escolha pelo menos um dia da semana');
  // Criado/alterado depois do horário de hoje: começa amanhã (senão contaria como "atrasado").
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const passed = now.getHours() * 60 + now.getMinutes() > Number(s.time.slice(0, 2)) * 60 + Number(s.time.slice(3));
  const lastRun = passed && (!cur || cur.time !== s.time) ? today : cur?.last_run_date || null;
  if (cur) {
    q('UPDATE schedules SET name = ?, target = ?, target_name = ?, time = ?, days = ?, mode = ?, active = ?, last_run_date = ? WHERE id = ? AND user_id = ?')
      .run(s.name, s.target, s.target_name, s.time, s.days, s.mode, s.active, lastRun, id, userId);
    return getSchedule(userId, id);
  }
  const r = q('INSERT INTO schedules (user_id, name, target, target_name, time, days, mode, active, last_run_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(userId, s.name, s.target, s.target_name, s.time, s.days, s.mode, s.active, lastRun);
  return getSchedule(userId, r.lastInsertRowid);
}

const deleteSchedule = (userId, id) => q('DELETE FROM schedules WHERE id = ? AND user_id = ?').run(id, userId).changes;
const getScheduleItem = (userId, itemId) => q(`SELECT i.* FROM schedule_items i JOIN schedules s ON s.id = i.schedule_id WHERE i.id = ? AND s.user_id = ?`).get(itemId, userId);

function addScheduleItem(userId, scheduleId, { text, image, mediaId, poll, extras }) {
  if (!getSchedule(userId, scheduleId)) throw new Error('Agendamento não encontrado');
  const pos = q('SELECT COALESCE(MAX(position), 0) + 1 AS p FROM schedule_items WHERE schedule_id = ?').get(scheduleId).p;
  const r = q('INSERT INTO schedule_items (schedule_id, position, text, image, media_id, poll, extras) VALUES (?, ?, ?, ?, ?, ?, ?)').run(scheduleId, pos, String(text || '').slice(0, 4000), image || null, mediaId || null, poll || null, extras || null);
  return q('SELECT * FROM schedule_items WHERE id = ?').get(r.lastInsertRowid);
}
// poll: JSON da enquete; undefined mantém, null tira.
function updateScheduleItem(userId, itemId, { text, image, used, poll, extras }) {
  const it = getScheduleItem(userId, itemId);
  if (!it) throw new Error('Conteúdo não encontrado');
  q('UPDATE schedule_items SET text = ?, image = ?, poll = ?, extras = ?, used_at = ? WHERE id = ?').run(
    typeof text === 'string' ? text.slice(0, 4000) : it.text,
    image !== undefined ? image : it.image,
    poll !== undefined ? poll : it.poll,
    extras !== undefined ? extras : it.extras,
    used === undefined ? it.used_at : used ? it.used_at || new Date().toISOString() : null,
    itemId,
  );
  return q('SELECT * FROM schedule_items WHERE id = ?').get(itemId);
}
const deleteScheduleItem = (userId, itemId) => {
  const it = getScheduleItem(userId, itemId);
  if (it) q('DELETE FROM schedule_items WHERE id = ?').run(itemId);
  return it;
};

// Conteúdo da vez: fixo = sempre o primeiro; sequência = o próximo não usado; repetir = recomeça quando acaba.
function nextScheduleContent(schedule) {
  const items = scheduleItems(schedule.id);
  if (!items.length) return null;
  if (schedule.mode === 'fixed') return items[0];
  const unused = items.find((i) => !i.used_at);
  if (unused) return unused;
  if (schedule.mode === 'loop') {
    q('UPDATE schedule_items SET used_at = NULL WHERE schedule_id = ?').run(schedule.id);
    return items[0];
  }
  return null;
}
const markScheduleContentUsed = (itemId) => q("UPDATE schedule_items SET used_at = datetime('now', 'localtime') WHERE id = ?").run(itemId);
const markScheduleRun = (scheduleId, day) => q('UPDATE schedules SET last_run_date = ? WHERE id = ?').run(day, scheduleId);

// ---- Migração: a fila e a mensagem únicas de antes viram a primeira campanha ----
const migrateUser = sql.transaction((userId) => {
  if (db.getSetting(userId, 'migrated_v2')) return false;
  db.setSetting(userId, 'migrated_v2', '1');
  const hasContacts = q('SELECT COUNT(*) AS n FROM contacts WHERE user_id = ?').get(userId).n;
  const text = db.getSetting(userId, 'text', '');
  q(`UPDATE contacts SET no_whatsapp = 1 WHERE user_id = ? AND status = 'failed' AND error LIKE 'Número inválido%'`).run(userId);
  q(`UPDATE contacts SET last_sent_at = (SELECT MAX(l.created_at) FROM send_log l WHERE l.user_id = contacts.user_id AND l.phone = contacts.phone AND l.status = 'sent')
     WHERE user_id = ?`).run(userId);
  if (!hasContacts && !text) return true;
  const camp = createCampaign(userId, {
    name: 'Minha primeira campanha',
    text,
    image: db.getSetting(userId, 'image') || null,
    imageFirst: db.getSetting(userId, 'order', 'text_first') === 'image_first',
    status: 'paused',
  });
  q(`INSERT OR IGNORE INTO campaign_items (campaign_id, contact_id, status, error, sent_at)
     SELECT ?, id, status, error, sent_at FROM contacts WHERE user_id = ?`).run(camp.id, userId);
  event(userId, 'info', 'Sua fila e sua mensagem viraram a campanha "Minha primeira campanha" (pausada). Revise e ative quando quiser.');
  return true;
});

for (const { id } of sql.prepare('SELECT id FROM users').all()) migrateUser(id);

module.exports = {
  queueStats, campaignProgress,
  DEFAULTS, getConfig, sanitizeConfig, saveConfig,
  event, events,
  parseTags, listContacts, filterContacts, renameTag, allTags, updateContactTags, updateContact, deleteContacts, contactByPhone, phoneVariants,
  DUE, setSequence, setItem, stopForBuyer,
  listCampaigns, getCampaign, createCampaign, updateCampaign, deleteCampaign, listItems, addToCampaign, contactIdsByTags,
  resetItems, removeItems, getItem, candidates, closeBlockedItems, finishCampaigns, markItemSent, markItemFailed, markNoWhatsapp,
  markChecked, uncheckedContacts, contactsByIds,
  logSend, sentOn, sentByNumber, lastNumberTo, adoptHistory, numberStats, registerReply, optOut, markWarm,
  listSchedules, getSchedule, scheduleItems, saveSchedule, deleteSchedule, getScheduleItem, addScheduleItem, updateScheduleItem,
  deleteScheduleItem, nextScheduleContent, markScheduleContentUsed, markScheduleRun,
  migrateUser,
};
