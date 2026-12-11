// Funções nativas do WhatsApp nos envios: opções extras (menções, fixar, voz, figurinha, visualização única,
// prévia de link, localização, contato, evento, ação no grupo) e o resultado das enquetes (votos e ranking do quiz).
const crypto = require('crypto');
const dns = require('dns').promises;
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const db = require('./db');

const sql = db.raw;
sql.exec(`
  CREATE TABLE IF NOT EXISTS polls_sent (
    msg_id    TEXT PRIMARY KEY,           -- id da mensagem da enquete no WhatsApp
    user_id   INTEGER NOT NULL,
    chat      TEXT NOT NULL,              -- grupo (…@g.us) ou pessoa
    chat_name TEXT,
    post_id   INTEGER,                    -- programado que a enviou (se houver)
    name      TEXT NOT NULL,
    options   TEXT NOT NULL,              -- JSON com as alternativas
    correct   INTEGER,                    -- quiz: índice da certa
    secret    TEXT NOT NULL,              -- chave para abrir os votos (hex)
    creator   TEXT NOT NULL,
    sent_at   TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE INDEX IF NOT EXISTS idx_polls_user ON polls_sent(user_id, chat, sent_at);
  CREATE TABLE IF NOT EXISTS poll_votes (
    msg_id  TEXT NOT NULL,
    voter   TEXT NOT NULL,                -- endereço de quem votou
    phone   TEXT,
    name    TEXT,
    choice  TEXT NOT NULL,                -- JSON com os índices escolhidos (vazio = tirou o voto)
    at      TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    PRIMARY KEY (msg_id, voter)
  );
`);

const PIN = { '24h': 1, '1d': 1, '7d': 7, '30d': 30 };
const EPHEMERAL = { off: 0, desligar: 0, '24h': 86400, '7d': 604800, '90d': 7776000 };
const bool = (v) => v === true || v === 1 || v === '1' || v === 'true';

// Data "AAAA-MM-DD HH:MM" (Brasília) -> segundos Unix.
function unix(s, label) {
  const m = String(s || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})$/);
  if (!m) throw new Error(`${label}: use "AAAA-MM-DD HH:MM"`);
  return Math.floor(Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4].padStart(2, '0')}:${m[5]}:00-03:00`) / 1000);
}

/*
 Opções extras de um envio (MCP, lote JSON, recorrente, campanha). Devolve null se não houver nenhuma.
 Entrada em português; guardado em inglês curto. Erro = mensagem para corrigir.
*/
function parseExtras(e = {}, { group = null } = {}) {
  const x = {};
  if (bool(e.mencionar_todos)) {
    if (group === false) throw new Error('"mencionar_todos" só vale para grupo');
    x.mentionAll = true;
  }
  if (e.mencionar !== undefined) {
    const list = [].concat(e.mencionar).map((p) => String(p).replace(/\D/g, '')).filter((p) => p.length >= 10);
    if (!list.length) throw new Error('"mencionar": informe telefones com DDD');
    x.mentions = [...new Set(list.map((p) => (p.length <= 11 ? '55' + p : p)))].slice(0, 50);
  }
  if (e.fixar !== undefined && e.fixar !== null && e.fixar !== false) {
    const d = PIN[String(e.fixar).toLowerCase()];
    if (!d) throw new Error('"fixar": use "24h", "7d" ou "30d"');
    x.pin = d;
  }
  if (bool(e.voz)) x.voice = true;
  if (bool(e.figurinha)) x.sticker = true;
  if (bool(e.visualizacao_unica)) x.viewOnce = true;
  if (e.previa_link === false || e.previa_link === 'false') x.preview = false;
  if (e.localizacao) {
    const l = e.localizacao;
    const lat = Number(l.latitude ?? l.lat), lng = Number(l.longitude ?? l.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Error('"localizacao": informe latitude e longitude');
    x.location = { lat, lng, name: l.nome ? String(l.nome).slice(0, 100) : undefined, address: l.endereco ? String(l.endereco).slice(0, 200) : undefined };
  }
  if (e.contato) {
    const phone = String(e.contato.telefone || '').replace(/\D/g, '');
    if (phone.length < 10 || !String(e.contato.nome || '').trim()) throw new Error('"contato": informe nome e telefone');
    x.contact = { name: String(e.contato.nome).trim().slice(0, 80), phone: phone.length <= 11 ? '55' + phone : phone };
  }
  if (e.evento) {
    const v = e.evento;
    if (!String(v.nome || '').trim()) throw new Error('"evento": falta o "nome"');
    x.event = { name: String(v.nome).trim().slice(0, 100), description: v.descricao ? String(v.descricao).slice(0, 1000) : undefined, start: v.inicio ? unix(v.inicio, 'evento.inicio') : undefined, end: v.fim ? unix(v.fim, 'evento.fim') : undefined, place: v.local ? String(v.local).slice(0, 100) : undefined, link: v.link ? String(v.link) : undefined };
    if (x.event.end && x.event.start && x.event.end <= x.event.start) throw new Error('"evento": o fim precisa ser depois do início');
  }
  if (e.acao_grupo) {
    if (group === false) throw new Error('"acao_grupo" só vale para grupo');
    const a = e.acao_grupo, g = {};
    if (a.fechar !== undefined) g.closed = bool(a.fechar);
    if (a.travar !== undefined) g.locked = bool(a.travar);
    if (a.nome) g.name = String(a.nome).slice(0, 100);
    if (a.descricao !== undefined) g.description = String(a.descricao || '').slice(0, 2048);
    if (a.mensagens_temporarias !== undefined) {
      if (!(String(a.mensagens_temporarias) in EPHEMERAL)) throw new Error('"acao_grupo.mensagens_temporarias": use "off", "24h", "7d" ou "90d"');
      g.ephemeral = EPHEMERAL[String(a.mensagens_temporarias)];
    }
    if (!Object.keys(g).length) throw new Error('"acao_grupo": diga o que mudar (fechar, travar, nome, descricao, mensagens_temporarias)');
    x.group = g;
  }
  return Object.keys(x).length ? x : null;
}
const toJson = (x) => (x ? JSON.stringify(x) : null);
const fromJson = (s) => (s ? (typeof s === 'string' ? JSON.parse(s) : s) : null);
// Algo para enviar mesmo sem texto/mídia/enquete?
const sendsSomething = (x) => !!(x && (x.location || x.contact || x.event || x.group));
// Para o MCP e a tela, de volta em português.
function view(x) {
  x = fromJson(x);
  if (!x) return undefined;
  const pin = Object.entries(PIN).find(([, d]) => d === x.pin)?.[0];
  return {
    ...(x.mentionAll && { mencionar_todos: true }), ...(x.mentions && { mencionar: x.mentions }), ...(pin && { fixar: pin }),
    ...(x.voice && { voz: true }), ...(x.sticker && { figurinha: true }), ...(x.viewOnce && { visualizacao_unica: true }), ...(x.preview === false && { previa_link: false }),
    ...(x.location && { localizacao: { latitude: x.location.lat, longitude: x.location.lng, nome: x.location.name, endereco: x.location.address } }),
    ...(x.contact && { contato: { nome: x.contact.name, telefone: x.contact.phone } }),
    ...(x.event && { evento: { nome: x.event.name, descricao: x.event.description, inicio: x.event.start && new Date(x.event.start * 1000).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }), local: x.event.place, link: x.event.link } }),
    ...(x.group && { acao_grupo: { ...(x.group.closed !== undefined && { fechar: x.group.closed }), ...(x.group.locked !== undefined && { travar: x.group.locked }), ...(x.group.name && { nome: x.group.name }), ...(x.group.description !== undefined && { descricao: x.group.description }), ...(x.group.ephemeral !== undefined && { mensagens_temporarias: Object.entries(EPHEMERAL).find(([, v]) => v === x.group.ephemeral)?.[0] }) } }),
  };
}

// ---- Prévia de link: título, descrição e imagem do site (só endereços públicos) ----
const isPrivate = (ip) => net.isIP(ip) && (/^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip) || /^(::1|f[cd]|fe80|::ffff:(10|127|192\.168)\.)/i.test(ip));
async function publicUrl(u) {
  let url;
  try { url = new URL(u); } catch { return null; }
  if (!/^https?:$/.test(url.protocol)) return null;
  const addrs = await dns.lookup(url.hostname, { all: true }).catch(() => []);
  return addrs.length && !addrs.some((a) => isPrivate(a.address)) ? url : null;
}
const meta = (html, prop) => {
  const m = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, 'i'))?.[0];
  const v = m?.match(/content=["']([^"']*)["']/i)?.[1];
  return v ? v.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim() : null;
};
// shortcut: cache em memória por link (30 min, até 200); campanha com o mesmo link não busca o site a cada contato.
const previews = new Map();
async function linkPreview(text) {
  const found = String(text || '').match(/https?:\/\/[^\s<>"]+/i)?.[0]?.replace(/[).,!?]+$/, '');
  if (!found) return null;
  const hit = previews.get(found);
  if (hit && Date.now() - hit.at < 30 * 60000) {
    if (!hit.value) return null;
    const out = { ...hit.value };
    if (hit.image) { out.image = path.join(os.tmpdir(), `zf-prev-${process.pid}-${Date.now()}`); fs.writeFileSync(out.image, hit.image); }
    return out;
  }
  const value = await fetchPreview(found);
  if (previews.size > 200) previews.clear();
  previews.set(found, { at: Date.now(), value: value && { url: value.url, title: value.title, description: value.description }, image: value?.image ? fs.readFileSync(value.image) : null });
  return value;
}
async function fetchPreview(found) {
  try {
    const url = await publicUrl(found);
    if (!url) return null;
    const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; WhatsApp link preview)', Accept: 'text/html' } });
    if (!r.ok || !/html/i.test(r.headers.get('content-type') || '')) return null;
    const html = (await r.text()).slice(0, 300000);
    const title = meta(html, 'og:title') || html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim();
    if (!title) return null;
    const out = { url: found, title: title.slice(0, 200), description: (meta(html, 'og:description') || meta(html, 'description') || '').slice(0, 300) || undefined };
    const img = meta(html, 'og:image');
    const imgUrl = img && (await publicUrl(new URL(img, url).href));
    if (imgUrl) {
      const ir = await fetch(imgUrl, { signal: AbortSignal.timeout(8000) }).catch(() => null);
      const buf = ir?.ok ? Buffer.from(await ir.arrayBuffer()) : null;
      if (buf && buf.length < 5 * 1048576) {
        out.image = path.join(os.tmpdir(), `zf-prev-${process.pid}-${Date.now()}`);
        fs.writeFileSync(out.image, buf);
      }
    }
    return out;
  } catch {
    return null;
  }
}

// ---- Enquetes: guarda a chave ao enviar, abre os votos que chegam e soma ----
function savePoll(userId, { id, secret, creator }, poll, { chat, chatName, postId }) {
  if (!id || !secret) return;
  sql.prepare('INSERT OR REPLACE INTO polls_sent (msg_id, user_id, chat, chat_name, post_id, name, options, correct, secret, creator) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, userId, chat, chatName || null, postId || null, poll.name, JSON.stringify(poll.options), poll.correct ?? null, secret, creator);
}
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
async function onVote(client, m) {
  const p = sql.prepare('SELECT * FROM polls_sent WHERE msg_id = ?').get(String(m.poll || ''));
  if (!p || !m.voter) return;
  const hashes = await client.request('vote_decrypt', { payload: m.payload, iv: m.iv, secret: p.secret, poll: p.msg_id, creator: p.creator, voter: m.voter }, 20000);
  const opts = JSON.parse(p.options);
  const byHash = new Map(opts.map((o, i) => [sha(o), i]));
  const choice = hashes.map((h) => byHash.get(h)).filter((i) => i !== undefined);
  sql.prepare(`INSERT INTO poll_votes (msg_id, voter, phone, name, choice) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (msg_id, voter) DO UPDATE SET choice = excluded.choice, phone = COALESCE(excluded.phone, phone), name = COALESCE(excluded.name, name), at = datetime('now', 'localtime')`)
    .run(p.msg_id, m.voter, m.phone || null, m.name || null, JSON.stringify(choice));
}

const pollOf = (userId, ref) => {
  const r = String(ref ?? '').trim();
  return /^\d+$/.test(r)
    ? sql.prepare('SELECT * FROM polls_sent WHERE user_id = ? AND post_id = ? ORDER BY sent_at DESC').get(userId, Number(r))
    : sql.prepare('SELECT * FROM polls_sent WHERE user_id = ? AND msg_id = ?').get(userId, r);
};
const who = (v) => v.name || (v.phone ? '+' + v.phone : 'Sem nome');

// Resultado de uma enquete: votos por alternativa e, no quiz, quem acertou.
function result(userId, ref, { voters = true } = {}) {
  const p = pollOf(userId, ref);
  if (!p) throw new Error('Enquete não encontrada (use o id do programado ou o id da enquete em listar_enquetes)');
  const opts = JSON.parse(p.options);
  const votes = sql.prepare('SELECT * FROM poll_votes WHERE msg_id = ?').all(p.msg_id).map((v) => ({ ...v, choice: JSON.parse(v.choice) })).filter((v) => v.choice.length);
  const quiz = p.correct !== null && p.correct !== undefined;
  const right = quiz ? votes.filter((v) => v.choice.includes(p.correct)).length : null;
  const pct = (n) => (votes.length ? Math.round((n / votes.length) * 100) : 0);
  return {
    enquete: p.msg_id, programado: p.post_id || undefined, grupo: p.chat_name || p.chat, pergunta: p.name, enviada: p.sent_at, votos: votes.length,
    alternativas: opts.map((o, i) => { const n = votes.filter((v) => v.choice.includes(i)).length; return { opcao: o, votos: n, porcento: pct(n), ...(quiz && i === p.correct && { certa: true }) }; }),
    ...(quiz && { acertos: right, porcento_acertos: pct(right) }),
    ...(voters && { votantes: votes.map((v) => ({ nome: who(v), escolha: v.choice.map((i) => opts[i]), ...(quiz && { acertou: v.choice.includes(p.correct) }) })) }),
  };
}

function list(userId, { chat, limit = 30 } = {}) {
  const rows = chat
    ? sql.prepare('SELECT * FROM polls_sent WHERE user_id = ? AND (chat = ? OR chat_name = ?) ORDER BY sent_at DESC LIMIT ?').all(userId, chat, chat, limit)
    : sql.prepare('SELECT * FROM polls_sent WHERE user_id = ? ORDER BY sent_at DESC LIMIT ?').all(userId, limit);
  return rows.map((p) => {
    const r = result(userId, p.msg_id, { voters: false });
    return { enquete: p.msg_id, programado: p.post_id || undefined, grupo: r.grupo, pergunta: p.name, enviada: p.sent_at, quiz: p.correct !== null, votos: r.votos, ...(r.acertos !== undefined && { porcento_acertos: r.porcento_acertos }) };
  });
}

// Ranking do quiz num grupo e período: quem mais acertou (empate: quem respondeu mais).
function ranking(userId, chat, { from, to, limit = 10 } = {}) {
  const polls = sql.prepare(`SELECT * FROM polls_sent WHERE user_id = ? AND chat = ? AND correct IS NOT NULL
    AND sent_at >= ? AND sent_at <= ? ORDER BY sent_at`).all(userId, chat, from || '0000', to ? `${to}${String(to).length <= 10 ? ' 23:59:59' : ''}` : '9999');
  const people = new Map();
  for (const p of polls) {
    for (const v of sql.prepare('SELECT * FROM poll_votes WHERE msg_id = ?').all(p.msg_id)) {
      const choice = JSON.parse(v.choice);
      if (!choice.length) continue;
      const k = v.phone || v.voter;
      const cur = people.get(k) || { nome: who(v), acertos: 0, respondeu: 0 };
      cur.respondeu++;
      if (choice.includes(p.correct)) cur.acertos++;
      if (v.name) cur.nome = v.name;
      people.set(k, cur);
    }
  }
  const list = [...people.values()].sort((a, b) => b.acertos - a.acertos || b.respondeu - a.respondeu).slice(0, limit);
  return { quizzes: polls.length, participantes: people.size, ranking: list.map((p, i) => ({ posicao: i + 1, ...p })) };
}
function rankingText(r, title) {
  const medal = ['🥇', '🥈', '🥉'];
  const lines = r.ranking.map((p, i) => `${medal[i] || `${p.posicao}º`} ${p.nome}: ${p.acertos} de ${p.respondeu}`);
  return `${title || '🏆 Ranking do quiz'}\n${r.quizzes} questões, ${r.participantes} participantes\n\n${lines.join('\n') || 'Ninguém respondeu ainda.'}\n\nParabéns a todos! 💪`;
}

// Resumo para a tela: votos e % de acerto da enquete de um programado.
function summary(userId, postId) {
  const p = sql.prepare('SELECT msg_id FROM polls_sent WHERE user_id = ? AND post_id = ? ORDER BY sent_at DESC').get(userId, postId);
  if (!p) return null;
  const r = result(userId, p.msg_id, { voters: false });
  return { votos: r.votos, acertos: r.porcento_acertos, alternativas: r.alternativas.map((a) => a.votos) };
}

module.exports = { summary, parseExtras, toJson, fromJson, view, sendsSomething, linkPreview, savePoll, onVote, result, list, ranking, rankingText, PIN };
