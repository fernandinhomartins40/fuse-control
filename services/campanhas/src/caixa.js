// Caixa única de mensagens (tela /mensagens do painel): junta WhatsApp, Instagram Direct e Messenger.
// Diz quem está esperando uma resposta do dono e sugere um texto com a base do atendimento. Sugerir nunca envia.
const db = require('./db');
const social = require('./social');
const wa = require('./whatsapp');
const numeros = require('./numeros');
const conversas = require('./conversas');
const atend = require('./atendimento');
const avisos = require('./avisos');
const triagem = require('./triagem');

const sql = db.raw;
sql.exec(`
  CREATE TABLE IF NOT EXISTS dm_threads (
    user_id INTEGER NOT NULL, account TEXT NOT NULL, network TEXT NOT NULL, thread TEXT NOT NULL,
    person TEXT NOT NULL, name TEXT, last_text TEXT NOT NULL DEFAULT '', last_me INTEGER NOT NULL DEFAULT 0, ts INTEGER NOT NULL,
    PRIMARY KEY (user_id, thread)
  );
  CREATE TABLE IF NOT EXISTS caixa_feito (user_id INTEGER NOT NULL, id TEXT NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY (user_id, id));
  CREATE TABLE IF NOT EXISTS contas_saude (account_id INTEGER PRIMARY KEY, erro TEXT, code INTEGER, at INTEGER NOT NULL);
`);

const DIA = 86400;
const agora = () => Math.floor(Date.now() / 1000);
const VALE = 14 * DIA; // depois disso, conversa sem resposta não aparece mais como "esperando"
const NOME_TIPO = { image: 'imagem', video: 'vídeo', audio: 'áudio', ptt: 'áudio', document: 'documento', sticker: 'figurinha', location: 'localização', vcard: 'contato', poll: 'enquete' };
const REDE = { instagram: 'ig', facebook: 'fb' };
const feito = (uid) => new Map(sql.prepare('SELECT id, ts FROM caixa_feito WHERE user_id = ?').all(uid).map((r) => [r.id, r.ts]));

function numerosDe(uid) {
  const cfg = atend.config(uid);
  return numeros.SLOTS.filter((s) => s === '1' || numeros.isOn(uid, s)).map((slot) => {
    const c = numeros.client(uid, slot);
    return { slot, chave: String(numeros.key(uid, slot)), nome: numeros.LABEL[slot], telefone: c.me || null, ligado: c.state === 'ready', protegido: numeros.isProtected(uid, c), ia: atend.atende(uid, slot), atendimento: cfg.slot === slot };
  });
}

function lista(uid) {
  const out = [], ja = feito(uid), t = agora();
  const daIa = new Map(atend.listConvs(uid, { limit: 1000 }).map((c) => [c.phone, c]));
  const nums = numerosDe(uid);
  const tri = triagem.de(uid);
  for (const n of nums) {
    for (const c of conversas.chats(n.chave, { limit: 300 })) {
      const id = `wa~${n.slot}~${c.chat}`;
      const dela = c.group ? null : daIa.get(c.phone);
      const conv = dela && (dela.campaign_id || n.ia) && (dela.slot ? dela.slot === n.slot : n.atendimento) ? dela : null; // resposta de campanha: a IA atende no número que mandou
      const pendente = !c.group && !n.protegido && !c.last_me && t - c.ts < VALE && (ja.get(id) || 0) < c.ts;
      out.push({ id, canal: 'wa', conta: n.nome, nome: c.name, telefone: c.phone, texto: c.last_body || '', tipo: c.last_type, meu: !!c.last_me, ts: c.ts, novas: c.unread || 0, grupo: c.group,
        // Com a IA ligada neste número, só espera o dono quem ela passou para a equipe ou deixou 10 minutos sem resposta.
        espera: conv ? (conv.human || t - c.ts > 600) && pendente : pendente, ia: !!conv && !conv.human, motivo: conv?.human ? conv.reason || null : null, atendimento: conv?.id || null, produto: conv?.product || null });
    }
  }
  for (const d of sql.prepare('SELECT d.*, a.name AS conta, a.username FROM dm_threads d JOIN social_accounts a ON a.user_id = d.user_id AND a.ext_id = d.account WHERE d.user_id = ?').all(uid)) {
    const id = `${REDE[d.network]}~${d.account}~${d.thread}`;
    out.push({ id, canal: REDE[d.network], conta: d.username ? `@${d.username}` : d.conta, nome: d.name, telefone: null, texto: d.last_text, tipo: 'chat', meu: !!d.last_me, ts: d.ts, novas: 0, grupo: false,
      espera: !d.last_me && t - d.ts < VALE && (ja.get(id) || 0) < d.ts, ia: false, motivo: null });
  }
  for (const c of out) {
    const x = c.espera && tri.get(c.id);
    c.triagem = x ? { nivel: x.nivel, tipo: x.tipo, resumo: x.resumo, fazer: x.fazer, antiga: x.ts !== c.ts } : null;
  }
  out.sort((a, b) => b.ts - a.ts);
  const cfg = atend.config(uid);
  return { conversas: out, numeros: nums.map(({ chave, ...n }) => n), ia: { ligada: cfg.on, numero: numeros.LABEL[cfg.slot] || null, temChave: cfg.hasKey }, triagem: triagem.resumo(uid), contas: saude(uid) };
}
const esperando = (uid) => lista(uid).conversas.filter((c) => c.espera);

function partes(id) {
  const m = String(id).match(/^(wa|ig|fb)~([^~]+)~(.+)$/);
  if (!m) throw new Error('Conversa inválida');
  return { canal: m[1], conta: m[2], alvo: m[3] };
}
function threadDe(uid, p) {
  const d = sql.prepare('SELECT * FROM dm_threads WHERE user_id = ? AND thread = ? AND account = ?').get(uid, p.alvo, p.conta);
  const acc = d && sql.prepare('SELECT * FROM social_accounts WHERE user_id = ? AND ext_id = ? AND network = ?').get(uid, p.conta, d.network);
  if (!acc) throw new Error('Conversa não encontrada');
  return { d, acc };
}

async function abrir(uid, id) {
  const p = partes(id);
  const item = lista(uid).conversas.find((c) => c.id === id) || null;
  if (p.canal === 'wa') {
    if (!Object.hasOwn(numeros.LABEL, p.conta)) throw new Error('WhatsApp inválido');
    const chave = String(numeros.key(uid, p.conta));
    const msgs = conversas.messages(chave, p.alvo, { limit: 80 }).map((m) => ({ id: m.id, meu: m.from_me, quem: m.name || m.sender, tipo: m.type, texto: m.body, ts: m.ts, arquivo: m.file ? `api/conversas/arquivo/${m.id}` : null }));
    conversas.markRead(chave, p.alvo);
    return { item, mensagens: msgs, podeEnviar: !numeros.blockedReason(numeros.client(uid, p.conta), { person: !p.alvo.endsWith('@g.us') }), porque: numeros.blockedReason(numeros.client(uid, p.conta), { person: !p.alvo.endsWith('@g.us') }) };
  }
  const { d, acc } = threadDe(uid, p);
  const r = await social.graph(`/${d.thread}`, { token: acc.token, params: { fields: 'messages.limit(50){id,message,from,created_time,attachments}' } });
  const msgs = (r.messages?.data || []).reverse().map((m) => ({ id: m.id, meu: m.from?.id !== d.person, quem: null, tipo: m.message ? 'chat' : 'image', texto: m.message || '', ts: Math.floor(Date.parse(m.created_time) / 1000), arquivo: null }));
  const ultima = msgs.findLast((m) => !m.meu)?.ts || 0;
  const pode = agora() - ultima < DIA;
  return { item, mensagens: msgs, podeEnviar: pode, porque: pode ? null : 'A Meta só deixa responder até 24 horas depois da última mensagem da pessoa. Responda pelo aplicativo.' };
}

// Últimas falas para a triagem. Do Instagram e do Messenger só a última fica guardada.
function falas(uid, c) {
  const p = partes(c.id);
  if (p.canal !== 'wa') return [{ meu: false, texto: c.texto || '[imagem ou arquivo]' }];
  return conversas.messages(String(numeros.key(uid, p.conta)), p.alvo, { limit: 10 }).map((m) => ({ meu: m.from_me, texto: `${m.type === 'chat' ? '' : `[${NOME_TIPO[m.type] || 'arquivo'}] `}${m.body}` }));
}

// Texto para Instagram e Messenger (o WhatsApp tem a própria rota, que também leva arquivos).
async function responderDireto(uid, id, texto) {
  const { d, acc } = threadDe(uid, partes(id));
  const t = String(texto || '').trim();
  if (!t) throw new Error('Escreva a mensagem');
  if (t.length > 1000) throw new Error('A Meta aceita até 1.000 letras por mensagem');
  await social.graph(`/${acc.page_id}/messages`, { method: 'POST', token: acc.token, params: { recipient: JSON.stringify({ id: d.person }), messaging_type: 'RESPONSE', message: JSON.stringify({ text: t }) } });
  sql.prepare('UPDATE dm_threads SET last_text = ?, last_me = 1, ts = ? WHERE user_id = ? AND thread = ?').run(t, agora(), uid, d.thread);
  return { ok: true };
}

function resolver(uid, id, feitoAgora = true) {
  partes(id);
  if (feitoAgora) sql.prepare('INSERT INTO caixa_feito (user_id, id, ts) VALUES (?, ?, ?) ON CONFLICT (user_id, id) DO UPDATE SET ts = excluded.ts').run(uid, id, agora());
  else sql.prepare('DELETE FROM caixa_feito WHERE user_id = ? AND id = ?').run(uid, id);
  return { ok: true };
}

async function sugerir(uid, id, pedido = '') {
  const { mensagens, item } = await abrir(uid, id);
  const ultimas = mensagens.slice(-16).map((m) => ({ role: m.meu ? 'assistant' : 'user', content: m.texto || `[${m.tipo}]` }));
  if (!ultimas.some((m) => m.role === 'user')) throw new Error('Esta conversa ainda não tem mensagem da pessoa.');
  const r = await atend.sugerir(uid, ultimas, String(pedido).slice(0, 500));
  return { texto: String(r.resposta || '').trim(), chamariaVoce: !!r.humano, motivo: r.motivo || null, produto: r.produto ? atend.product(uid, Number(r.produto))?.name || null : null, nome: item?.nome || null };
}

// ---- Instagram Direct e Messenger: lê as conversas de cada conta e guarda só a última mensagem ----
const guardar = sql.prepare(`INSERT INTO dm_threads (user_id, account, network, thread, person, name, last_text, last_me, ts) VALUES (@user_id, @account, @network, @thread, @person, @name, @last_text, @last_me, @ts)
  ON CONFLICT (user_id, thread) DO UPDATE SET name = COALESCE(excluded.name, name), last_text = excluded.last_text, last_me = excluded.last_me, ts = excluded.ts`);
const anotar = sql.prepare('INSERT INTO contas_saude (account_id, erro, code, at) VALUES (?, ?, ?, ?) ON CONFLICT (account_id) DO UPDATE SET erro = excluded.erro, code = excluded.code, at = excluded.at');

async function lerConta(a) {
  const r = await social.graph(`/${a.page_id}/conversations`, { token: a.token, params: { fields: 'participants,updated_time,messages.limit(1){from,created_time,message}', limit: '30', ...(a.network === 'instagram' && { platform: 'instagram' }) } });
  for (const c of r.data || []) {
    const outra = (c.participants?.data || []).find((p) => p.id !== a.ext_id && p.id !== a.page_id && (!a.username || p.username !== a.username));
    const m = c.messages?.data?.[0];
    if (!outra || !m) continue;
    const novo = { user_id: a.user_id, account: a.ext_id, network: a.network, thread: c.id, person: outra.id, name: outra.name || outra.username || null, last_text: String(m.message || '').slice(0, 500), last_me: m.from?.id === outra.id ? 0 : 1, ts: Math.floor(Date.parse(m.created_time) / 1000) };
    const antes = sql.prepare('SELECT ts FROM dm_threads WHERE user_id = ? AND thread = ?').get(a.user_id, c.id);
    guardar.run(novo);
    if (!novo.last_me && novo.ts > (antes?.ts || 0) && agora() - novo.ts < 3600) {
      const id = `${REDE[a.network]}~${a.ext_id}~${c.id}`;
      avisos.avisar({ tipo: 'cliente', titulo: `${novo.name || 'Alguém'} escreveu no ${a.network === 'instagram' ? 'Instagram' : 'Messenger'}`, texto: novo.last_text || 'Foto ou outro arquivo', url: `/mensagens#${encodeURIComponent(id)}`, chave: `msg:${id}`, janela: 20 * 60_000 });
    }
  }
}
const lidoEm = new Map();
async function sincronizar(uid, { forcar = false } = {}) {
  if (!forcar && Date.now() - (lidoEm.get(uid) || 0) < 60_000) return;
  lidoEm.set(uid, Date.now());
  const contas = sql.prepare('SELECT * FROM social_accounts WHERE user_id = ?').all(uid);
  const caidas = [];
  for (let i = 0; i < contas.length; i += 6) {
    await Promise.all(contas.slice(i, i + 6).map(async (a) => {
      const s = sql.prepare('SELECT * FROM contas_saude WHERE account_id = ?').get(a.id);
      if (s?.code === 190 && Date.now() - s.at < 6 * 3600_000) return; // acesso vencido: confere só de vez em quando
      try { await lerConta(a); anotar.run(a.id, null, null, Date.now()); } catch (err) {
        if (!err.code) return; // sem internet ou demora: tenta na próxima
        anotar.run(a.id, String(err.message).slice(0, 300), Number(err.code), Date.now());
        // Só incomoda se tem postagem esperando nessa conta.
        if (Number(err.code) === 190 && s?.code !== 190 && sql.prepare("SELECT 1 FROM posts WHERE user_id = ? AND status = 'pending' AND target = ?").get(uid, `${REDE[a.network]}:${a.ext_id}`)) caidas.push(a.name);
      }
    }));
  }
  if (caidas.length) avisos.avisar({ tipo: 'campanha', titulo: 'Facebook e Instagram desconectados', texto: `${caidas.length === 1 ? caidas[0] : `${caidas.length} contas`}: conecte de novo para as postagens saírem.`, url: '/campanhas/#ajustes', chave: 'meta:caiu', janela: 12 * 3600_000 });
}
// Situação das contas da Meta: vencida = precisa conectar de novo; direct = o dono não liberou as mensagens.
function saude(uid) {
  const pend = (a) => sql.prepare("SELECT COUNT(*) AS n FROM posts WHERE user_id = ? AND status = 'pending' AND target = ?").get(uid, `${REDE[a.network]}:${a.ext_id}`).n;
  return sql.prepare('SELECT a.*, s.code, s.erro FROM social_accounts a JOIN contas_saude s ON s.account_id = a.id WHERE a.user_id = ? AND s.code IS NOT NULL').all(uid)
    .map((a) => ({ nome: a.username ? `@${a.username}` : a.name, rede: a.network, vencida: a.code === 190, semMensagens: a.code === 200, posts: a.code === 190 ? pend(a) : 0 }));
}

function iniciar() {
  const todos = () => { for (const { user_id: u } of sql.prepare('SELECT DISTINCT user_id FROM social_accounts').all()) sincronizar(u).catch((err) => console.error('[caixa]', err.message)); };
  setTimeout(todos, 30_000).unref();
  setInterval(todos, 5 * 60_000).unref();
}

// Os WhatsApps da conta para a tela da IA (bloqueio: motivo para não poder responder pessoas por ele).
const numerosTela = (uid) => numerosDe(uid).map(({ chave, ...n }) => ({ ...n, escolhido: atend.config(uid).slots.includes(n.slot), bloqueio: numeros.blockedReason(numeros.client(uid, n.slot), { person: true }) }));

module.exports = { numeros: numerosTela, falas, lista, esperando, abrir, responderDireto, resolver, sugerir, sincronizar, saude, iniciar };
