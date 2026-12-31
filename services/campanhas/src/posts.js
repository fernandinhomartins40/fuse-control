// Envios programados por data e hora (para grupo ou pessoa), com texto e mídias da biblioteca.
// Criados um a um ou em lote (arquivo JSON, API ou MCP). O motor envia quando chega a hora.
const db = require('./db');
const media = require('./media');
const { normalizePhone } = require('./phone');
const social = require('./social');
const { parsePoll, toJson, fromJson } = require('./poll');
const nativo = require('./nativo');
// Campos de um envio que são opções nativas do WhatsApp (ver nativo.js).
const EXTRA_KEYS = ['mencionar_todos', 'mencionar', 'fixar', 'voz', 'figurinha', 'visualizacao_unica', 'previa_link', 'localizacao', 'contato', 'evento', 'acao_grupo'];
const pickExtras = (e) => Object.fromEntries(EXTRA_KEYS.filter((k) => e?.[k] !== undefined).map((k) => [k, e[k]]));

const sql = db.raw;
sql.exec(`
  CREATE TABLE IF NOT EXISTS posts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    batch       TEXT,             -- nome do lote
    target      TEXT,             -- id do grupo (…@g.us) ou telefone; vazio = grupo ainda não encontrado pelo nome
    target_name TEXT,
    send_at     TEXT NOT NULL,    -- "AAAA-MM-DD HH:MM" (horário de Brasília)
    text        TEXT NOT NULL DEFAULT '',
    media_ids   TEXT NOT NULL DEFAULT '', -- "3,7"
    media_first INTEGER NOT NULL DEFAULT 0,
    status      TEXT NOT NULL DEFAULT 'pending', -- pending | sent | failed | canceled
    error       TEXT,
    sent_at     TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE INDEX IF NOT EXISTS idx_posts_due ON posts(user_id, status, send_at);
`);
// Redes sociais: target "ig:<id>" / "fb:<id>"; format "story", "teste" e "teste_manual" (Reels de teste) só no Instagram (vazio = post normal/reels).
// link: endereço do post publicado na rede.
// poll: enquete (JSON, ver poll.js) que sai logo depois do texto e das mídias. Só WhatsApp.
// extras: opções nativas (JSON, ver nativo.js). wa_ids: mensagens enviadas [{ kind, id }] (editar, apagar, reagir, fixar).
// Destinos do WhatsApp além de grupo/pessoa: "st:status" (Status do número) e "nl:<id>" (Canal; "nl:?" = achar pelo nome).
for (const col of ['format', 'link', 'poll', 'extras', 'wa_ids', 'numero']) if (!sql.prepare('PRAGMA table_info(posts)').all().some((c) => c.name === col)) sql.exec(`ALTER TABLE posts ADD COLUMN ${col} TEXT`);

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

// "2026-12-09 08:00", "2026-12-09T08:00", "09/12/2026 08:00"
function parseWhen(v) {
  const s = String(v || '').trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/);
  if (!m) {
    const b = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})[ T]+(\d{1,2}):(\d{2})/);
    if (b) m = [null, b[3], b[2], b[1], b[4], b[5]];
  }
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  if (d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3]) || Number(m[4]) > 23) return null;
  return d;
}

// Grupo pelo id ou pelo nome (sem diferenciar maiúsculas/acentos; aceita parte do nome se só um grupo bater).
function findGroup(groups, ref) {
  const s = String(ref || '').trim();
  if (/@g\.us$/.test(s)) return groups?.find((g) => g.id === s) || { id: s, name: s };
  if (!groups) return null;
  const exact = groups.filter((g) => norm(g.name) === norm(s));
  if (exact.length === 1) return exact[0];
  const part = groups.filter((g) => norm(g.name).includes(norm(s)));
  return part.length === 1 ? part[0] : exact[0] || null;
}

/*
 Valida e cria um lote. Nada é gravado se houver erro.
 data: { lote?, padrao?: { grupo?, para?, rede?, conta?, formato?, midia_primeiro? },
        envios: [{ quando, grupo? | para? | rede?/redes? (instagram, facebook) + conta?, formato? ("story", "teste", "teste_manual"), texto?, midias?: [], midia_primeiro? }] }
 uploaded: Map nome -> item da biblioteca (arquivos enviados junto com o JSON)
 groups: lista de grupos do WhatsApp conectado, ou null se desconectado (aí o grupo é procurado pelo nome na hora do envio)
*/
const findChannel = (channels, ref) => {
  const s = norm(ref);
  return channels?.find((c) => c.id === String(ref).trim() || norm(c.name) === s) || (channels?.filter((c) => norm(c.name).includes(s)).length === 1 ? channels.find((c) => norm(c.name).includes(s)) : null);
};

async function importBatch(userId, data, { uploaded = new Map(), groups = null, channels = null, dryRun = false } = {}) {
  if (typeof data === 'string') {
    try { data = JSON.parse(data); } catch (err) { throw new Error('O arquivo não é um JSON válido: ' + err.message); }
  }
  if (Array.isArray(data)) data = { envios: data };
  const envios = data?.envios;
  if (!Array.isArray(envios) || !envios.length) throw new Error('O lote precisa de uma lista "envios" com pelo menos um item');
  if (envios.length > 1000) throw new Error('No máximo 1000 envios por lote');
  const batch = String(data.lote || `Lote de ${stamp(new Date())}`).slice(0, 80);
  const def = data.padrao || {};
  const errors = [];
  const warnings = [];
  const rows = [];
  const urlCache = new Map();
  const now = Date.now();

  for (let i = 0; i < envios.length; i++) {
    const e = envios[i] || {};
    const n = `Envio ${i + 1}`;
    const when = parseWhen(e.quando);
    if (!when) { errors.push(`${n}: "quando" inválido (use "2026-12-09 08:00")`); continue; }
    if (when.getTime() < now - 10 * 60000) { errors.push(`${n}: ${stamp(when)} já passou`); continue; }

    // Destinos: rede(s) social(is), grupo ou telefone.
    const targets = [];
    const redes = [].concat(e.redes ?? e.rede ?? (e.grupo === undefined && e.para === undefined ? def.redes ?? def.rede ?? [] : [])).map((r) => String(r).toLowerCase().trim()).filter(Boolean);
    if (redes.length) {
      let badNet = false;
      for (const r of redes) {
        if (['status', 'whatsapp_status', 'status_whatsapp'].includes(r)) { targets.push({ target: 'st:status', targetName: 'Status do WhatsApp' }); continue; }
        const network = r === 'ig' ? 'instagram' : r === 'fb' ? 'facebook' : r;
        if (!social.NET_LABEL[network]) { errors.push(`${n}: rede "${r}" desconhecida (use "instagram" ou "facebook")`); badNet = true; continue; }
        try {
          const acc = social.findAccount(userId, network, e.conta ?? def.conta);
          targets.push({ network, target: `${social.PREFIX[network]}:${acc.ext_id}`, targetName: social.accountLabel(acc) });
        } catch (err) { errors.push(`${n}: ${err.message}`); badNet = true; }
      }
      if (badNet) continue;
    } else if ((e.canal ?? (e.grupo === undefined && e.para === undefined ? def.canal : undefined)) !== undefined) {
      const ref = e.canal ?? def.canal;
      const c = findChannel(channels, ref);
      if (c) targets.push({ target: `nl:${c.id}`, targetName: c.name });
      else if (channels) { errors.push(`${n}: não achei o canal "${ref}" neste WhatsApp (use listar_canais)`); continue; }
      else targets.push({ target: 'nl:?', targetName: String(ref) });
    } else {
      const groupRef = e.grupo ?? (e.para === undefined ? def.grupo : undefined);
      const phoneRef = e.para ?? (groupRef === undefined ? def.para : undefined);
      if (groupRef !== undefined && groupRef !== null && groupRef !== '') {
        const g = findGroup(groups, groupRef);
        if (g) targets.push({ target: g.id, targetName: g.name });
        else if (groups) { errors.push(`${n}: não achei o grupo "${groupRef}" neste WhatsApp`); continue; }
        else { targets.push({ target: null, targetName: String(groupRef) }); warnings.push(`${n}: WhatsApp desconectado, o grupo "${groupRef}" será procurado pelo nome na hora do envio`); }
      } else if (phoneRef) {
        const t = normalizePhone(phoneRef);
        if (!t) { errors.push(`${n}: telefone "${phoneRef}" inválido`); continue; }
        targets.push({ target: t, targetName: e.nome || null });
      } else { errors.push(`${n}: informe "rede", "grupo" ou "para" (ou um padrão em "padrao")`); continue; }
    }
    const pedido = String(e.formato ?? def.formato ?? '').trim().toLowerCase();
    const format = ['story', 'teste', 'teste_manual'].includes(pedido) ? pedido : null;
    // Escrito errado, um teste sairia como Reels normal para todos os seguidores.
    if (!format && /test|trial/.test(pedido)) { errors.push(`${n}: formato "${pedido}" não existe; use "teste" ou "teste_manual"`); continue; }

    const ids = [];
    let bad = false;
    for (const ref of [].concat(e.midias ?? e.midia ?? [])) {
      let m = uploaded.get(String(ref).toLowerCase()) || null;
      if (!m && /^https?:\/\//i.test(ref)) {
        if (dryRun) { ids.push(0); continue; }
        try {
          if (!urlCache.has(ref)) urlCache.set(ref, await media.addFromUrl(userId, ref));
          m = urlCache.get(ref);
        } catch (err) { errors.push(`${n}: não consegui baixar ${ref}: ${err.message}`); bad = true; continue; }
      }
      if (!m) m = media.findByRef(userId, ref);
      if (!m) { errors.push(`${n}: mídia "${ref}" não encontrada (envie o arquivo junto ou suba na biblioteca)`); bad = true; continue; }
      ids.push(m.id);
    }
    if (bad) continue;
    const text = String(e.texto ?? '').slice(0, 4000);
    let poll = null, extras = null;
    try { poll = parsePoll(e.enquete); extras = nativo.parseExtras({ ...pickExtras(def), ...pickExtras(e) }); } catch (err) { errors.push(`${n}: ${err.message}`); continue; }
    if (poll && targets.some((t) => t.network || t.target === 'st:status')) { errors.push(`${n}: enquete só vai pelo WhatsApp (grupo, pessoa ou canal)`); continue; }
    if (extras && targets.some((t) => t.network)) { errors.push(`${n}: as opções do WhatsApp (${Object.keys(nativo.view(extras)).join(', ')}) não valem para Instagram/Facebook`); continue; }
    const notGroup = targets.find((t) => t.target && !t.target.endsWith('@g.us'));
    if ((extras?.mentionAll || extras?.group) && notGroup) { errors.push(`${n}: "mencionar_todos" e "acao_grupo" só valem para grupo`); continue; }
    if ((extras?.event || extras?.location || extras?.contact || extras?.pin) && targets.some((t) => t.target === 'st:status')) { errors.push(`${n}: no Status vão só texto e mídias`); continue; }
    if (!text.trim() && !ids.length && !poll && !nativo.sendsSomething(extras)) { errors.push(`${n}: sem "texto", "midias", "enquete" ou outra coisa para enviar`); continue; }
    const mediaFirst = (e.midia_primeiro ?? def.midia_primeiro) ? 1 : 0;
    for (const t of targets) {
      if (t.network) {
        const why = dryRun && ids.includes(0) ? null : social.check(t.network, ids.map((id) => media.get(userId, id)), format, text);
        if (why) { errors.push(`${n} (${t.targetName}): ${why}`); continue; }
      }
      const key = `${t.target || t.targetName}|${stamp(when)}|${text}|${ids.join(',')}|${format || ''}|${toJson(poll) || ''}|${nativo.toJson(extras) || ''}`;
      if (rows.some((r) => r.key === key)) { warnings.push(`${n}: repetido no próprio lote, ignorado`); continue; }
      const dup = sql.prepare("SELECT id FROM posts WHERE user_id = ? AND status = 'pending' AND COALESCE(target, target_name) = ? AND send_at = ? AND text = ? AND media_ids = ? AND COALESCE(format, '') = ? AND COALESCE(poll, '') = ? AND COALESCE(extras, '') = ?")
        .get(userId, t.target || t.targetName, stamp(when), text, ids.join(','), format || '', toJson(poll) || '', nativo.toJson(extras) || '');
      if (dup) { warnings.push(`${n}: já estava programado (envio #${dup.id}), ignorado`); continue; }
      rows.push({ key, target: t.target, targetName: t.targetName, sendAt: stamp(when), text, ids: ids.join(','), mediaFirst, format, poll: toJson(poll), extras: nativo.toJson(extras) });
    }
  }

  if (errors.length) return { ok: false, batch, created: 0, errors, warnings };
  if (dryRun) return { ok: true, batch, created: rows.length, errors, warnings, dryRun: true };
  const insert = sql.prepare('INSERT INTO posts (user_id, batch, target, target_name, send_at, text, media_ids, media_first, format, poll, extras) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const ids = sql.transaction(() => rows.map((r) => insert.run(userId, batch, r.target, r.targetName, r.sendAt, r.text, r.ids, r.mediaFirst, r.format, r.poll, r.extras).lastInsertRowid))();
  return { ok: true, batch, created: ids.length, ids, errors, warnings };
}

// Canal: ig (Instagram), fb (Facebook) ou wa (WhatsApp: grupos e pessoas).
const NET_SQL = { ig: "target LIKE 'ig:%'", fb: "target LIKE 'fb:%'", wa: "(target IS NULL OR (target NOT LIKE 'ig:%' AND target NOT LIKE 'fb:%'))" };
function list(userId, { status, batch, from, to, net, limit = 500 } = {}) {
  const where = ['user_id = ?'];
  const args = [userId];
  if (NET_SQL[net]) where.push(NET_SQL[net]);
  if (status && status !== 'all') { where.push('status = ?'); args.push(status); }
  if (batch) { where.push('batch = ?'); args.push(batch); }
  if (from) { where.push('send_at >= ?'); args.push(String(from)); }
  if (to) { where.push('send_at <= ?'); args.push(String(to) + (String(to).length <= 10 ? ' 23:59' : '')); }
  const order = status === 'pending' || !status ? 'send_at, id' : 'send_at DESC, id DESC';
  return sql.prepare(`SELECT * FROM posts WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ?`).all(...args, Math.min(Number(limit) || 500, 2000)).map(withMedia(userId));
}
const withMedia = (userId) => (p) => ({ ...p, poll: fromJson(p.poll), extras: nativo.fromJson(p.extras), wa_ids: p.wa_ids ? JSON.parse(p.wa_ids) : [],
  ...(p.poll && p.status === 'sent' && { poll_result: nativo.summary(userId, p.id) }), media: p.media_ids ? p.media_ids.split(',').map((id) => media.out(media.get(userId, Number(id)))).filter(Boolean) : [] });

const get = (userId, id) => { const p = sql.prepare('SELECT * FROM posts WHERE user_id = ? AND id = ?').get(userId, id); return p ? withMedia(userId)(p) : null; };

const batches = (userId) => sql.prepare(`SELECT batch, COUNT(*) AS total, SUM(status = 'pending') AS pending, SUM(status = 'sent') AS sent, SUM(status = 'failed') AS failed,
  MIN(send_at) AS first, MAX(send_at) AS last FROM posts WHERE user_id = ? AND status != 'canceled' GROUP BY batch ORDER BY MAX(id) DESC`).all(userId);

function cancel(userId, { ids = [], batch } = {}) {
  if (batch) return sql.prepare("UPDATE posts SET status = 'canceled' WHERE user_id = ? AND batch = ? AND status = 'pending'").run(userId, String(batch)).changes;
  let n = 0;
  for (const id of ids) n += sql.prepare("UPDATE posts SET status = 'canceled' WHERE user_id = ? AND id = ? AND status = 'pending'").run(userId, id).changes;
  return n;
}

function retry(userId, id, sendAt) {
  const when = parseWhen(sendAt) || new Date();
  return sql.prepare("UPDATE posts SET status = 'pending', error = NULL, send_at = ? WHERE user_id = ? AND id = ? AND status IN ('failed', 'canceled')").run(stamp(when), userId, id).changes;
}

const dueList = (userId, limit = 10) => sql.prepare("SELECT * FROM posts WHERE user_id = ? AND status = 'pending' AND send_at <= ? ORDER BY send_at, id LIMIT ?").all(userId, stamp(new Date()), limit);
const pendingCount = (userId) => sql.prepare("SELECT COUNT(*) AS n FROM posts WHERE user_id = ? AND status = 'pending'").get(userId).n;
// numero: WhatsApp que enviou (só ele edita ou apaga a mensagem depois).
const markSent = (id, link = null, waIds = null, numero = null) => sql.prepare("UPDATE posts SET status = 'sent', error = NULL, link = ?, wa_ids = ?, numero = ?, sent_at = datetime('now', 'localtime') WHERE id = ?").run(link, waIds ? JSON.stringify(waIds) : null, numero, id);
const markFailed = (id, error) => sql.prepare("UPDATE posts SET status = 'failed', error = ? WHERE id = ?").run(String(error).slice(0, 300), id);
const setTarget = (id, target, name) => sql.prepare('UPDATE posts SET target = ?, target_name = ? WHERE id = ?').run(target, name, id);
// Edita um programado que ainda não saiu: texto, data/hora e mídias (nome, "#id").
function update(userId, id, { texto, quando, midias, enquete, ...rest } = {}) {
  const p = sql.prepare("SELECT * FROM posts WHERE user_id = ? AND id = ? AND status = 'pending'").get(userId, id);
  if (!p) throw new Error('Programado não encontrado ou já enviado');
  const text = texto === undefined ? p.text : String(texto).slice(0, 4000);
  let sendAt = p.send_at;
  if (quando !== undefined) {
    const d = parseWhen(quando);
    if (!d) throw new Error('"quando" inválido (use "2026-12-09 08:00")');
    sendAt = stamp(d);
  }
  let ids = p.media_ids;
  if (midias !== undefined) {
    ids = [].concat(midias).map((ref) => {
      const m = media.findByRef(userId, ref);
      if (!m) throw new Error(`mídia "${ref}" não encontrada na biblioteca`);
      return m.id;
    }).join(',');
  }
  // enquete: objeto troca, null tira, ausente mantém.
  const poll = enquete === undefined ? p.poll : toJson(parsePoll(enquete));
  if (poll && (social.isSocial(p.target) || p.target === 'st:status')) throw new Error('enquete só vai pelo WhatsApp (grupo, pessoa ou canal)');
  // Opções nativas: as informadas trocam, null tira, as outras ficam.
  const changed = pickExtras(rest);
  let extras = p.extras;
  if (Object.keys(changed).length) {
    const merged = { ...nativo.view(p.extras), ...changed };
    for (const k of Object.keys(merged)) if (merged[k] === null) delete merged[k];
    extras = nativo.toJson(nativo.parseExtras(merged));
    if (extras && social.isSocial(p.target)) throw new Error('as opções do WhatsApp não valem para Instagram/Facebook');
  }
  if (!text.trim() && !ids && !poll && !nativo.sendsSomething(nativo.fromJson(extras))) throw new Error('sem texto, mídias, enquete ou outra coisa para enviar');
  const net = social.isSocial(p.target) ? (p.target.startsWith('ig:') ? 'instagram' : 'facebook') : null;
  const why = net && social.check(net, (ids ? ids.split(',') : []).map((x) => media.get(userId, Number(x))), p.format, text);
  if (why) throw new Error(why);
  sql.prepare('UPDATE posts SET text = ?, send_at = ?, media_ids = ?, poll = ?, extras = ? WHERE id = ?').run(text, sendAt, ids, poll, extras, id);
  return get(userId, id); // a listagem tem limite e não traz os programados antigos
}

const today = (userId) => list(userId, { from: stamp(new Date()).slice(0, 10), to: stamp(new Date()).slice(0, 10) });

module.exports = { get, update, parseWhen, stamp, findGroup, findChannel, EXTRA_KEYS, pickExtras, importBatch, list, batches, cancel, retry, dueList, pendingCount, markSent, markFailed, setTarget, today };
