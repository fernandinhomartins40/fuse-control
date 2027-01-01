// Campanhas por canal além do WhatsApp: e-mail (pelo Velomail), Instagram Direct e Messenger (Facebook).
// Cada canal tem seu público (pessoas com e-mail ou com conversa aberta na Meta), sua fila e seu ritmo.
// Regra da Meta: Direct e Messenger só para quem falou com a conta nas últimas 24 horas.
const crypto = require('crypto');
const db = require('./db');
const social = require('./social');
const media = require('./media');
const store = require('./store');
const { renderText, missingVar, VAR_NAME } = require('./template');

const sql = db.raw;
const VELOMAIL = process.env.VELOMAIL_API || 'https://www.velomail.com.br/api';
const CHANNELS = { email: 'E-mail', ig: 'Instagram Direct', fb: 'Messenger' };
const WINDOW_MS = 24 * 3600000;

sql.exec(`
  CREATE TABLE IF NOT EXISTS outreach_people (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    channel         TEXT NOT NULL,              -- email | ig | fb
    account         TEXT NOT NULL DEFAULT '',   -- id do Instagram/Página (Direct/Messenger); '' no e-mail
    address         TEXT NOT NULL,              -- e-mail, ou id da pessoa na Meta (IGSID/PSID)
    name            TEXT,
    tags            TEXT NOT NULL DEFAULT '',   -- ",clientes,alunos,"
    opted_out       INTEGER NOT NULL DEFAULT 0,
    last_inbound_at TEXT,                       -- última mensagem da pessoa (janela de 24h da Meta)
    token           TEXT NOT NULL,              -- link de descadastro
    created_at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    UNIQUE (user_id, channel, account, address)
  );
  CREATE TABLE IF NOT EXISTS outreach_campaigns (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    channel    TEXT NOT NULL,
    account    TEXT NOT NULL DEFAULT '',
    name       TEXT NOT NULL,
    subject    TEXT NOT NULL DEFAULT '',
    body       TEXT NOT NULL DEFAULT '',        -- texto (Direct/Messenger) ou HTML/texto do e-mail
    media_id   INTEGER,
    per_day    INTEGER NOT NULL DEFAULT 300,
    status     TEXT NOT NULL DEFAULT 'paused',  -- active | paused | done
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE TABLE IF NOT EXISTS outreach_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id INTEGER NOT NULL REFERENCES outreach_campaigns(id) ON DELETE CASCADE,
    person_id   INTEGER NOT NULL REFERENCES outreach_people(id) ON DELETE CASCADE,
    status      TEXT NOT NULL DEFAULT 'pending', -- pending | sent | failed | skipped
    error       TEXT,
    message_id  TEXT,
    sent_at     TEXT,
    opened_at   TEXT,
    clicked_at  TEXT,
    UNIQUE (campaign_id, person_id)
  );
  CREATE INDEX IF NOT EXISTS idx_oitems_msg ON outreach_items(message_id);
  CREATE TABLE IF NOT EXISTS email_settings (
    user_id        INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    api_key        TEXT,
    from_email     TEXT,
    from_name      TEXT,
    reply_to       TEXT,
    footer         TEXT,
    per_minute     INTEGER NOT NULL DEFAULT 10,
    base_url       TEXT,                        -- endereço público (links de descadastro)
    webhook_secret TEXT NOT NULL
  );
`);

for (const [t, col] of [['outreach_campaigns', 'start_at'], ['outreach_campaigns', 'hours'], ['outreach_items', 'vars']]) {
  if (!sql.prepare(`PRAGMA table_info(${t})`).all().some((c) => c.name === col)) sql.exec(`ALTER TABLE ${t} ADD COLUMN ${col} TEXT`);
}

const nowStamp = () => db.raw.prepare("SELECT datetime('now', 'localtime') AS t").get().t;
const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[a-z]{2,}$/i;
const cleanTags = (tags) => [...new Set([].concat(tags || []).flatMap((t) => String(t).split(',')).map((t) => t.trim().toLowerCase()).filter(Boolean))];
const tagsOf = (p) => p.tags.split(',').filter(Boolean);

// ---------- Ajustes do e-mail (Velomail) ----------
function emailSettings(userId) {
  let s = sql.prepare('SELECT * FROM email_settings WHERE user_id = ?').get(userId);
  if (!s) {
    sql.prepare('INSERT INTO email_settings (user_id, webhook_secret) VALUES (?, ?)').run(userId, crypto.randomBytes(24).toString('hex'));
    s = sql.prepare('SELECT * FROM email_settings WHERE user_id = ?').get(userId);
  }
  return s;
}
const emailOut = (userId, baseUrl) => {
  const s = emailSettings(userId);
  return { hasKey: !!s.api_key, keyEnd: s.api_key ? s.api_key.slice(-4) : '', fromEmail: s.from_email || '', fromName: s.from_name || '', replyTo: s.reply_to || '', footer: s.footer || '', perMinute: s.per_minute,
    webhookUrl: baseUrl ? `${baseUrl}/hooks/velomail/${userId}` : null, webhookSecret: s.webhook_secret };
};
function saveEmailSettings(userId, { apiKey, fromEmail, fromName, replyTo, footer, perMinute }, baseUrl) {
  const s = emailSettings(userId);
  const key = apiKey ? String(apiKey).trim() : s.api_key;
  if (apiKey && !/^re_[A-Za-z0-9_-]{16,}$/.test(key)) throw new Error(/^uai_/.test(key) ? 'Essa é a chave do MCP (uai_). Para enviar e-mails, crie no Velomail uma API key padrão (começa com re_) em API Keys.' : 'Chave do Velomail inválida: ela começa com re_');
  const from = fromEmail !== undefined ? String(fromEmail).trim() : s.from_email;
  if (from && !EMAIL_RE.test(from)) throw new Error('E-mail do remetente inválido');
  const reply = replyTo !== undefined ? String(replyTo).trim() : s.reply_to;
  if (reply && !EMAIL_RE.test(reply)) throw new Error('E-mail de resposta inválido');
  const pm = perMinute !== undefined ? Math.min(Math.max(Number(perMinute) || 10, 1), 200) : s.per_minute;
  sql.prepare('UPDATE email_settings SET api_key = ?, from_email = ?, from_name = ?, reply_to = ?, footer = ?, per_minute = ? WHERE user_id = ?')
    .run(key || null, from || null, fromName !== undefined ? String(fromName).trim().slice(0, 80) : s.from_name, reply || null, footer !== undefined ? String(footer).slice(0, 1000) : s.footer, pm, userId);
  if (baseUrl) sql.prepare('UPDATE email_settings SET base_url = ? WHERE user_id = ?').run(baseUrl, userId);
}

async function velomail(userId, path, body) {
  const s = emailSettings(userId);
  if (!s.api_key) throw Object.assign(new Error('Cole a chave do Velomail (re_...) em Ajustes > E-mail'), { final: true });
  const res = await fetch(`${VELOMAIL}${path}`, { method: 'POST', headers: { 'x-api-key': s.api_key, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = j.code || j.error || res.status;
    const err = new Error(code === 'DOMAIN_NOT_VERIFIED' ? 'o domínio do remetente ainda não foi verificado no Velomail' : code === 'RATE_LIMIT_EXCEEDED' ? 'limite de envio do plano do Velomail atingido' : `Velomail respondeu ${res.status}: ${j.error || j.message || code}`);
    err.final = res.status === 401 || res.status === 403 || code === 'DOMAIN_NOT_VERIFIED';
    err.rate = code === 'RATE_LIMIT_EXCEEDED' || res.status === 429;
    throw err;
  }
  return j;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isHtml = (s) => /<\/?[a-z][\s\S]*>/i.test(s);
// Monta o e-mail: corpo (HTML ou texto), rodapé com o descadastro (obrigatório em e-mail de publicidade).
function buildEmail(userId, c, person, baseUrl, vars = null) {
  const s = emailSettings(userId);
  const body = renderText(c.body, person.name, new Date(), vars);
  const subject = renderText(c.subject, person.name, new Date(), vars);
  const unsub = `${baseUrl}/u/${person.token}`;
  const footerText = `${s.footer ? s.footer + '\n' : ''}Não quer mais receber? Descadastre-se: ${unsub}`;
  const htmlBody = isHtml(body) ? body : `<div style="font:16px/1.6 Arial,sans-serif;color:#1c1f3d;white-space:pre-line">${esc(body)}</div>`;
  const html = `${htmlBody}<hr style="border:0;border-top:1px solid #ddd;margin:28px 0 12px"><p style="font:12px/1.5 Arial,sans-serif;color:#777">${s.footer ? esc(s.footer).replace(/\n/g, '<br>') + '<br>' : ''}Não quer mais receber estes e-mails? <a href="${unsub}" style="color:#777">Descadastre-se</a>.</p>`;
  const text = `${isHtml(body) ? body.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').trim() : body}\n\n--\n${footerText}`;
  // O Velomail recusa "Nome <email>" em from: o nome vai separado.
  return { from: s.from_email || undefined, from_name: s.from_name || undefined, to: person.address, subject, html, text, reply_to: s.reply_to || undefined, tags: ['zapfuse', `campanha-${c.id}`], tracking_enabled: true };
}
async function sendTestEmail(userId, to, baseUrl, campaignId, vars = null) {
  if (!EMAIL_RE.test(String(to || ''))) throw new Error('E-mail de teste inválido');
  const c = campaignId ? getCampaign(userId, campaignId) : { id: 0, subject: 'Teste do ZapFuse', body: 'Olá, {nome}! Este é um e-mail de teste enviado pelo ZapFuse através do Velomail.' };
  if (!c) throw new Error('Campanha não encontrada');
  const mail = buildEmail(userId, c, { name: 'Teste', address: String(to), token: 'teste' }, baseUrl, vars);
  mail.subject = '[Teste] ' + mail.subject;
  const r = await velomail(userId, '/emails/send', mail);
  return { ok: true, message_id: r.message_id };
}

// ---------- Público ----------
function addEmails(userId, { text, contatos, tags }) {
  const list = [];
  for (const c of contatos || []) list.push({ name: c.nome || c.name, email: c.email });
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.match(/[^\s<>(),;:"]+@[^\s<>(),;:"]+\.[a-z]{2,}/i);
    if (m) list.push({ email: m[0], name: line.replace(m[0], '').replace(/[<>,;|\t"]+/g, ' ').trim() || null });
  }
  const tg = cleanTags(tags);
  let added = 0, updated = 0, invalid = 0;
  const ins = sql.prepare("INSERT INTO outreach_people (user_id, channel, account, address, name, tags, token) VALUES (?, 'email', '', ?, ?, ?, ?) ON CONFLICT DO NOTHING");
  const get = sql.prepare("SELECT * FROM outreach_people WHERE user_id = ? AND channel = 'email' AND address = ?");
  const upd = sql.prepare('UPDATE outreach_people SET name = COALESCE(?, name), tags = ? WHERE id = ?');
  sql.transaction(() => {
    for (const x of list) {
      const email = String(x.email || '').trim().toLowerCase();
      if (!EMAIL_RE.test(email)) { invalid++; continue; }
      if (ins.run(userId, email, x.name || null, tg.length ? `,${tg.join(',')},` : '', crypto.randomBytes(12).toString('hex')).changes) { added++; continue; }
      const p = get.get(userId, email);
      const merged = cleanTags([...tagsOf(p), ...tg]);
      upd.run(x.name || null, merged.length ? `,${merged.join(',')},` : '', p.id);
      updated++;
    }
  })();
  return { adicionados: added, atualizados: updated, invalidos: invalid };
}

// Traz para o público quem conversou com a conta (Direct ou Messenger), com a hora da última mensagem da pessoa.
async function syncConversations(userId, channel, accountRef) {
  const net = channel === 'ig' ? 'instagram' : 'facebook';
  const accs = accountRef ? [social.findAccount(userId, net, accountRef)] : sql.prepare('SELECT * FROM social_accounts WHERE user_id = ? AND network = ?').all(userId, net);
  if (!accs.length) throw new Error(`Nenhuma conta do ${net === 'instagram' ? 'Instagram' : 'Facebook'} conectada`);
  const up = sql.prepare(`INSERT INTO outreach_people (user_id, channel, account, address, name, last_inbound_at, token) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, channel, account, address) DO UPDATE SET name = COALESCE(excluded.name, name), last_inbound_at = MAX(COALESCE(last_inbound_at, ''), COALESCE(excluded.last_inbound_at, ''))`);
  let people = 0;
  const errors = [];
  for (const a of accs) {
    try {
      let next = null, pages = 0;
      do {
        const params = { fields: 'participants,updated_time,messages.limit(1){from,created_time}', limit: '100', ...(channel === 'ig' && { platform: 'instagram' }), ...(next && { after: next }) };
        const r = await social.graph(`/${a.page_id}/conversations`, { token: a.token, params });
        for (const c of r.data || []) {
          const other = (c.participants?.data || []).find((p) => p.id !== a.ext_id && p.id !== a.page_id && p.username !== a.username);
          if (!other) continue;
          const last = c.messages?.data?.[0];
          const inbound = last && last.from?.id === other.id ? last.created_time : null;
          const local = inbound ? new Date(new Date(inbound).getTime() - 3 * 3600000).toISOString().slice(0, 19).replace('T', ' ') : null;
          up.run(userId, channel, a.ext_id, other.id, other.name || other.username || null, local, crypto.randomBytes(12).toString('hex'));
          people++;
        }
        next = r.paging?.next ? r.paging.cursors?.after : null;
      } while (next && ++pages < 20);
    } catch (err) {
      errors.push(`${a.username ? '@' + a.username : a.name}: ${err.code === 200 && /desativou|disabled/i.test(err.message) ? 'o acesso às mensagens está desligado no Instagram (Configurações > Mensagens e respostas > Ferramentas conectadas > Permitir acesso às mensagens)' : err.message}`);
    }
  }
  return { pessoas: people, erros: errors };
}

function people(userId, { channel, q, tag, limit = 500 } = {}) {
  const where = ['user_id = ?'];
  const args = [userId];
  if (channel) { where.push('channel = ?'); args.push(channel); }
  if (q) { where.push('(address LIKE ? OR name LIKE ?)'); args.push(`%${q}%`, `%${q}%`); }
  if (tag) { where.push('tags LIKE ?'); args.push(`%,${String(tag).toLowerCase()},%`); }
  const rows = sql.prepare(`SELECT * FROM outreach_people WHERE ${where.join(' AND ')} ORDER BY COALESCE(last_inbound_at, created_at) DESC LIMIT ?`).all(...args, Math.min(Number(limit) || 500, 5000));
  const total = sql.prepare(`SELECT COUNT(*) n FROM outreach_people WHERE ${where.join(' AND ')}`).get(...args).n;
  return { total, pessoas: rows.map(personOut) };
}
const inWindow = (p) => !!p.last_inbound_at && Date.now() - new Date(p.last_inbound_at.replace(' ', 'T') + '-03:00').getTime() < WINDOW_MS;
const personOut = (p) => ({ id: p.id, canal: p.channel, conta: p.account || undefined, endereco: p.channel === 'email' ? p.address : undefined, nome: p.name, etiquetas: tagsOf(p), saiu: !!p.opted_out, ultima_mensagem: p.last_inbound_at || undefined, pode_receber: p.channel === 'email' ? !p.opted_out : !p.opted_out && inWindow(p) });
function removePeople(userId, ids) {
  const del = sql.prepare('DELETE FROM outreach_people WHERE user_id = ? AND id = ?');
  let n = 0;
  sql.transaction(() => { for (const id of ids) n += del.run(userId, Number(id)).changes; })();
  return n;
}
function unsubscribe(token) {
  const p = sql.prepare('SELECT * FROM outreach_people WHERE token = ?').get(String(token || ''));
  if (!p) return null;
  sql.prepare('UPDATE outreach_people SET opted_out = 1 WHERE id = ?').run(p.id);
  sql.prepare("UPDATE outreach_items SET status = 'skipped', error = 'descadastrou' WHERE person_id = ? AND status = 'pending'").run(p.id);
  if (!p.opted_out) store.event(p.user_id, 'info', `Um contato de e-mail se descadastrou (${p.address.replace(/^(.).*@/, '$1***@')}).`);
  return p;
}

// ---------- Campanhas ----------
const getCampaign = (userId, id) => sql.prepare('SELECT * FROM outreach_campaigns WHERE user_id = ? AND id = ?').get(userId, Number(id)) || null;
function resolveAccount(userId, channel, ref) {
  if (channel === 'email') return '';
  const a = social.findAccount(userId, channel === 'ig' ? 'instagram' : 'facebook', ref);
  return a.ext_id;
}
function createCampaign(userId, { channel, name, subject, body, account, mediaId, perDay }) {
  if (!CHANNELS[channel]) throw new Error('canal: email, ig (Instagram Direct) ou fb (Messenger)');
  if (!String(name || '').trim()) throw new Error('Dê um nome à campanha');
  const acc = resolveAccount(userId, channel, account);
  const r = sql.prepare('INSERT INTO outreach_campaigns (user_id, channel, account, name, subject, body, media_id, per_day) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(userId, channel, acc, String(name).trim().slice(0, 120), String(subject || '').slice(0, 255), String(body || ''), mediaId || null, Math.min(Math.max(Number(perDay) || 300, 1), 10000));
  return campaignOut(userId, getCampaign(userId, r.lastInsertRowid));
}
function updateCampaign(userId, id, f) {
  const c = getCampaign(userId, id);
  if (!c) throw new Error('Campanha não encontrada');
  sql.prepare('UPDATE outreach_campaigns SET name = ?, subject = ?, body = ?, media_id = ?, per_day = ?, account = ? WHERE id = ?').run(
    f.name !== undefined ? String(f.name).trim().slice(0, 120) || c.name : c.name, f.subject !== undefined ? String(f.subject).slice(0, 255) : c.subject,
    f.body !== undefined ? String(f.body) : c.body, f.mediaId !== undefined ? f.mediaId || null : c.media_id,
    f.perDay !== undefined ? Math.min(Math.max(Number(f.perDay) || 300, 1), 10000) : c.per_day, f.account !== undefined ? resolveAccount(userId, c.channel, f.account) : c.account, c.id);
  return campaignOut(userId, getCampaign(userId, id));
}
// Começo marcado ("AAAA-MM-DD HH:MM") e horário comercial ("09:00-18:00", seg a sex). undefined deixa como está; null tira.
function setSchedule(userId, id, { startAt, hours }) {
  if (!getCampaign(userId, id)) throw new Error('Campanha não encontrada');
  if (startAt && !/^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3]):[0-5]\d$/.test(startAt)) throw new Error('comecar_em no formato AAAA-MM-DD HH:MM');
  if (hours && !/^\d{2}:\d{2}-\d{2}:\d{2}$/.test(hours)) throw new Error('horario no formato "09:00-18:00"');
  if (startAt !== undefined) sql.prepare('UPDATE outreach_campaigns SET start_at = ? WHERE id = ?').run(startAt || null, Number(id));
  if (hours !== undefined) sql.prepare('UPDATE outreach_campaigns SET hours = ? WHERE id = ?').run(hours || null, Number(id));
  return campaignOut(userId, getCampaign(userId, id));
}
const waiting = (c) => (c.start_at && c.start_at > nowStamp().slice(0, 16)) || (c.hours && !require('./atendimento').inHours(c.hours));
// Pessoas uma a uma, na ordem dada, com variáveis próprias: [{ email, nome, variaveis: { portal: 'X' } }].
function addPeople(userId, id, pessoas) {
  const c = getCampaign(userId, id);
  if (c?.channel !== 'email') throw new Error('pessoas: só em campanha de e-mail');
  for (const p of pessoas) for (const k of Object.keys(p.variaveis || {})) if (!VAR_NAME.test(k)) throw new Error(`Variável inválida: ${k}`);
  const r = addEmails(userId, { contatos: pessoas });
  let n = 0;
  for (const p of pessoas) {
    const x = sql.prepare("SELECT id FROM outreach_people WHERE user_id = ? AND channel = 'email' AND address = ? AND opted_out = 0").get(userId, String(p.email || '').trim().toLowerCase());
    if (x) n += sql.prepare('INSERT OR IGNORE INTO outreach_items (campaign_id, person_id, vars) VALUES (?, ?, ?)').run(c.id, x.id, p.variaveis ? JSON.stringify(p.variaveis) : null).changes;
  }
  return { adicionados: n, invalidos: r.invalidos };
}
// Põe pessoas na fila: por etiquetas, todas do canal (e da conta, no Direct/Messenger) ou por ids. Quem saiu não entra.
function addAudience(userId, id, { tags, all, ids }) {
  const c = getCampaign(userId, id);
  if (!c) throw new Error('Campanha não encontrada');
  const where = ['user_id = ?', 'channel = ?', 'opted_out = 0'];
  const args = [userId, c.channel];
  if (c.channel !== 'email') { where.push('account = ?'); args.push(c.account); }
  const tg = cleanTags(tags);
  if (ids?.length) where.push(`id IN (${ids.map(Number).filter(Number.isInteger).join(',') || 0})`);
  else if (tg.length) { where.push(`(${tg.map(() => 'tags LIKE ?').join(' OR ')})`); args.push(...tg.map((t) => `%,${t},%`)); }
  else if (!all) throw new Error('Escolha etiquetas ou "todos"');
  const r = sql.prepare(`INSERT OR IGNORE INTO outreach_items (campaign_id, person_id) SELECT ?, id FROM outreach_people WHERE ${where.join(' AND ')}`).run(c.id, ...args);
  if (r.changes && c.status === 'done') sql.prepare("UPDATE outreach_campaigns SET status = 'paused' WHERE id = ?").run(c.id);
  return { adicionados: r.changes, campanha: campaignOut(userId, getCampaign(userId, id)) };
}
function setStatus(userId, id, status) {
  const c = getCampaign(userId, id);
  if (!c) throw new Error('Campanha não encontrada');
  if (!['active', 'paused'].includes(status)) throw new Error('status: active ou paused');
  if (status === 'active') {
    if (c.channel === 'email' && !c.subject.trim()) throw new Error('Escreva o assunto do e-mail');
    if (!c.body.trim() && !c.media_id) throw new Error('Escreva a mensagem');
    if (c.channel === 'email' && !emailSettings(userId).api_key) throw new Error('Cole a chave do Velomail em Ajustes > E-mail antes de ativar');
  }
  sql.prepare('UPDATE outreach_campaigns SET status = ? WHERE id = ?').run(status, c.id);
  return campaignOut(userId, getCampaign(userId, id));
}
const removeCampaign = (userId, id) => sql.prepare('DELETE FROM outreach_campaigns WHERE user_id = ? AND id = ?').run(userId, Number(id)).changes > 0;
function campaignOut(userId, c) {
  if (!c) return null;
  const st = sql.prepare("SELECT status, COUNT(*) n, SUM(opened_at IS NOT NULL) o, SUM(clicked_at IS NOT NULL) k FROM outreach_items WHERE campaign_id = ? GROUP BY status").all(c.id);
  const n = (s) => st.find((x) => x.status === s)?.n || 0;
  const sent = n('sent');
  const opened = st.reduce((a, x) => a + (x.o || 0), 0), clicked = st.reduce((a, x) => a + (x.k || 0), 0);
  const acc = c.account && sql.prepare('SELECT name, username FROM social_accounts WHERE user_id = ? AND ext_id = ?').get(userId, c.account);
  const m = c.media_id && media.get(userId, c.media_id);
  return { id: c.id, canal: c.channel, canal_nome: CHANNELS[c.channel], conta: acc ? (acc.username ? '@' + acc.username : acc.name) : undefined, conta_id: c.account || undefined, nome: c.name, assunto: c.subject, texto: c.body, midia: m ? media.out(m) : null,
    por_dia: c.per_day, comecar_em: c.start_at || undefined, horario: c.hours || undefined, status: c.status, criada: c.created_at, na_fila: n('pending'), enviados: sent, falhas: n('failed'), pulados: n('skipped'),
    abertos: c.channel === 'email' ? opened : undefined, cliques: c.channel === 'email' ? clicked : undefined, taxa_abertura_pct: c.channel === 'email' && sent ? Math.round((opened / sent) * 1000) / 10 : undefined };
}
const campaigns = (userId, channel) => sql.prepare(`SELECT * FROM outreach_campaigns WHERE user_id = ? ${channel ? 'AND channel = ?' : ''} ORDER BY id DESC`).all(...(channel ? [userId, channel] : [userId])).map((c) => campaignOut(userId, c));
function campaignItems(userId, id, { status, limit = 100 } = {}) {
  const c = getCampaign(userId, id);
  if (!c) throw new Error('Campanha não encontrada');
  return sql.prepare(`SELECT i.status, i.error, i.sent_at, i.opened_at, i.clicked_at, p.name, p.address, p.channel FROM outreach_items i JOIN outreach_people p ON p.id = i.person_id WHERE i.campaign_id = ? ${status ? 'AND i.status = ?' : ''} ORDER BY i.sent_at DESC, i.id LIMIT ?`)
    .all(...(status ? [c.id, status] : [c.id]), Math.min(Number(limit) || 100, 1000))
    .map((x) => ({ nome: x.name, endereco: x.channel === 'email' ? x.address : undefined, status: x.status, erro: x.error || undefined, enviado: x.sent_at || undefined, abriu: x.opened_at || undefined, clicou: x.clicked_at || undefined }));
}

// ---------- Envio ----------
async function sendOne(userId, c, item, person, baseUrl) {
  if (c.channel === 'email') {
    const r = await velomail(userId, '/emails/send', buildEmail(userId, c, person, baseUrl, item.vars ? JSON.parse(item.vars) : null));
    return r.message_id || r.id || null;
  }
  const acc = sql.prepare('SELECT * FROM social_accounts WHERE user_id = ? AND ext_id = ?').get(userId, c.account);
  if (!acc) throw Object.assign(new Error('conta desconectada'), { final: true });
  // Anota o que saiu daqui, para a IA do Direct não achar que foi o dono conversando.
  const send = async (message) => { const r = await social.graph(`/${acc.page_id}/messages`, { method: 'POST', token: acc.token, params: { recipient: JSON.stringify({ id: person.address }), messaging_type: 'RESPONSE', message: JSON.stringify(message) } }); require('./auto').registrar(userId, person.address, r.message_id, message.text || ''); return r; };
  let id = null;
  const text = renderText(c.body, person.name).trim();
  if (c.media_id) {
    const m = media.get(userId, c.media_id);
    if (m) id = (await send({ attachment: { type: m.kind === 'video' ? 'video' : m.kind === 'audio' ? 'audio' : m.kind === 'image' ? 'image' : 'file', payload: { url: social.publicUrl(userId, m) } } })).message_id;
  }
  if (text) id = (await send({ text: text.slice(0, 1000) })).message_id;
  return id;
}

const sentToday = (c) => sql.prepare("SELECT COUNT(*) n FROM outreach_items WHERE campaign_id = ? AND status = 'sent' AND sent_at >= date('now', 'localtime')").get(c.id).n;
let running = false;
const baseUrlOf = (userId) => emailSettings(userId).base_url || social.getApp(userId).base_url || process.env.PUBLIC_URL || null;
// Um passo do motor: para cada campanha ativa, envia até o limite por minuto do canal.
async function tick() {
  if (running) return;
  running = true;
  try {
    const active = sql.prepare("SELECT * FROM outreach_campaigns WHERE status = 'active'").all();
    const budget = new Map(); // limite por minuto, por usuário e canal
    for (const c of active) {
      if (waiting(c)) continue;
      const base = baseUrlOf(c.user_id);
      const key = `${c.user_id}:${c.channel}`;
      if (!budget.has(key)) budget.set(key, c.channel === 'email' ? emailSettings(c.user_id).per_minute : 4); // Direct e Messenger: de pouco em pouco
      let left = Math.min(budget.get(key), c.per_day - sentToday(c));
      while (left > 0) {
        const item = sql.prepare("SELECT * FROM outreach_items WHERE campaign_id = ? AND status = 'pending' ORDER BY id LIMIT 1").get(c.id);
        if (!item) {
          sql.prepare("UPDATE outreach_campaigns SET status = 'done' WHERE id = ?").run(c.id);
          store.event(c.user_id, 'ok', `Campanha de ${CHANNELS[c.channel]} "${c.name}" terminou.`);
          break;
        }
        const person = sql.prepare('SELECT * FROM outreach_people WHERE id = ?').get(item.person_id);
        if (person.opted_out) { sql.prepare("UPDATE outreach_items SET status = 'skipped', error = 'pediu para sair' WHERE id = ?").run(item.id); continue; }
        if (c.channel !== 'email' && !inWindow(person)) { sql.prepare("UPDATE outreach_items SET status = 'skipped', error = 'fora da janela de 24h da Meta' WHERE id = ?").run(item.id); continue; }
        if (c.channel === 'email' && !base) {
          sql.prepare("UPDATE outreach_campaigns SET status = 'paused' WHERE id = ?").run(c.id);
          store.event(c.user_id, 'error', `Campanha de E-mail "${c.name}" pausada: falta o endereço público do ZapFuse em Ajustes > E-mail.`);
          break;
        }
        const falta = missingVar(renderText(`${c.subject}\n${isHtml(c.body) ? '' : c.body}`, person.name, new Date(), item.vars ? JSON.parse(item.vars) : null));
        if (falta) { sql.prepare("UPDATE outreach_items SET status = 'failed', error = ? WHERE id = ?").run(`Falta o valor de {${falta}} para esta pessoa`, item.id); continue; }
        try {
          const mid = await sendOne(c.user_id, c, item, person, base);
          sql.prepare("UPDATE outreach_items SET status = 'sent', message_id = ?, sent_at = ?, error = NULL WHERE id = ?").run(mid, nowStamp(), item.id);
        } catch (err) {
          if (err.rate) { left = 0; break; }
          sql.prepare("UPDATE outreach_items SET status = 'failed', error = ? WHERE id = ?").run(String(err.message).slice(0, 300), item.id);
          if (err.final) {
            sql.prepare("UPDATE outreach_campaigns SET status = 'paused' WHERE id = ?").run(c.id);
            store.event(c.user_id, 'error', `Campanha de ${CHANNELS[c.channel]} "${c.name}" pausada: ${err.message}`);
            break;
          }
        }
        left--;
        if (c.channel !== 'email' && left > 0) await new Promise((r) => setTimeout(r, process.env.NODE_ENV === 'test' ? 0 : 3000 + Math.random() * 5000));
        budget.set(key, budget.get(key) - 1);
      }
    }
  } catch (err) {
    console.error('[outreach]', err.message);
  } finally { running = false; }
}
function start() {
  setInterval(tick, 60000).unref();
}

// Andamento de uma campanha de e-mail/Direct/Messenger: últimos envios e os próximos da fila.
function progress(userId, id) {
  const c = getCampaign(userId, id);
  if (!c) throw new Error('Campanha não encontrada');
  const n = (st) => sql.prepare('SELECT COUNT(*) n FROM outreach_items WHERE campaign_id = ? AND status = ?').get(c.id, st).n;
  const recentes = sql.prepare(`SELECT i.sent_at AS quando, i.status, i.error AS erro, p.name AS nome, p.address AS endereco, p.channel FROM outreach_items i JOIN outreach_people p ON p.id = i.person_id
    WHERE i.campaign_id = ? AND i.status != 'pending' ORDER BY i.sent_at IS NULL, i.sent_at DESC, i.id DESC LIMIT 8`).all(c.id)
    .map((x) => ({ quando: x.quando, status: x.status, erro: x.erro, nome: x.nome || (x.channel === 'email' ? x.endereco : null) }));
  const fila = sql.prepare("SELECT p.* FROM outreach_items i JOIN outreach_people p ON p.id = i.person_id WHERE i.campaign_id = ? AND i.status = 'pending' ORDER BY i.id LIMIT 6").all(c.id)
    .map((p) => ({ nome: p.name || (p.channel === 'email' ? p.address : null), fora_da_janela_24h: p.channel !== 'email' && !inWindow(p) ? true : undefined }));
  const sent = n('sent');
  const d = diagnose(userId, id);
  const total = sql.prepare('SELECT COUNT(*) n FROM outreach_items WHERE campaign_id = ?').get(c.id).n;
  return {
    total, enviados: sent, na_fila: n('pending'), falhas: n('failed'), pulados: n('skipped'), status: c.status, recentes, a_seguir: fila,
    proximo_envio: c.status !== 'active' ? 'campanha pausada' : d.bloqueios.length ? 'parado: ' + d.bloqueios[0] : waiting(c) ? `espera ${c.start_at > nowStamp().slice(0, 16) ? c.start_at : `o horário ${c.hours}`}` : 'em até 1 minuto',
    enviados_hoje: d.enviados_hoje, limite_hoje: c.per_day,
  };
}

// Por que esta campanha não envia? (e "Iniciar envios": ativa, se nada impedir, e roda o motor na hora)
function diagnose(userId, id) {
  const c = getCampaign(userId, id);
  if (!c) throw new Error('Campanha não encontrada');
  const bloqueios = [];
  if (c.channel === 'email') {
    const e = emailSettings(userId);
    if (!e.api_key) bloqueios.push('Falta a chave do Velomail (Ajustes > E-mail).');
    if (!e.from_email) bloqueios.push('Falta o e-mail remetente (Ajustes > E-mail).');
    if (!baseUrlOf(userId)) bloqueios.push('Falta o endereço público do ZapFuse (Ajustes > E-mail): vai no link de descadastro.');
    if (!c.subject.trim()) bloqueios.push('A campanha não tem assunto.');
  } else if (!sql.prepare('SELECT 1 FROM social_accounts WHERE user_id = ? AND ext_id = ?').get(userId, c.account)) bloqueios.push('A conta desta campanha foi desconectada: escolha outra conta na campanha.');
  if (!c.body.trim() && !c.media_id) bloqueios.push('A campanha não tem mensagem.');
  const pend = sql.prepare("SELECT p.* FROM outreach_items i JOIN outreach_people p ON p.id = i.person_id WHERE i.campaign_id = ? AND i.status = 'pending'").all(c.id);
  if (!pend.length) bloqueios.push('Ninguém na fila: ponha público na campanha.');
  const fora = c.channel === 'email' ? 0 : pend.filter((p) => !inWindow(p)).length;
  if (fora && fora === pend.length) bloqueios.push(`As ${fora} pessoas da fila não falaram com a conta nas últimas 24 horas: a Meta não deixa mandar (seriam puladas).`);
  const hoje = sentToday(c);
  if (hoje >= c.per_day) bloqueios.push(`O limite de ${c.per_day} por dia já foi atingido hoje.`);
  return { campanha: c.id, canal: CHANNELS[c.channel], status: c.status, pode_enviar: !bloqueios.length && c.status === 'active', bloqueios, na_fila: pend.length, fora_da_janela_24h: fora || undefined, enviados_hoje: hoje };
}
async function startCampaign(userId, id) {
  const d = diagnose(userId, id);
  if (d.bloqueios.length) return { ...d, iniciada: false };
  setStatus(userId, id, 'active');
  await tick();
  return { ...diagnose(userId, id), iniciada: true };
}

// Eventos do Velomail (assinatura HMAC SHA256 do corpo bruto).
function velomailEvent(userId, raw, signature) {
  const s = emailSettings(userId);
  const expected = 'sha256=' + crypto.createHmac('sha256', s.webhook_secret).update(raw).digest('hex');
  const a = Buffer.from(String(signature || '')), b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  let ev;
  try { ev = JSON.parse(raw.toString('utf8')); } catch { return true; }
  const type = ev.event || ev.type;
  const mid = ev.data?.message_id || ev.message_id;
  if (!mid) return true;
  const col = { 'email.opened': 'opened_at', 'email.clicked': 'clicked_at' }[type];
  if (col) sql.prepare(`UPDATE outreach_items SET ${col} = COALESCE(${col}, ?) WHERE message_id = ?`).run(nowStamp(), mid);
  if (type === 'email.clicked') sql.prepare('UPDATE outreach_items SET opened_at = COALESCE(opened_at, ?) WHERE message_id = ?').run(nowStamp(), mid);
  if (type === 'email.failed' || type === 'email.bounced') sql.prepare("UPDATE outreach_items SET status = 'failed', error = ? WHERE message_id = ?").run(type === 'email.bounced' ? 'voltou (endereço inválido)' : 'falhou na entrega', mid);
  return true;
}

module.exports = { setSchedule, addPeople, progress, diagnose, startCampaign, CHANNELS, emailSettings, emailOut, saveEmailSettings, sendTestEmail, addEmails, syncConversations, people, removePeople, unsubscribe, createCampaign, updateCampaign, addAudience, setStatus, removeCampaign, campaigns, campaignOut, getCampaign, campaignItems, tick, start, velomailEvent };
