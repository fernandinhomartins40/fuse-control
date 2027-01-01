// Caixa única de mensagens (tela /mensagens do painel): junta WhatsApp, Instagram Direct e Messenger.
// Diz quem está esperando uma resposta do dono e sugere um texto com a base do atendimento. Sugerir nunca envia.
const db = require('./db');
const store = require('./store');
const social = require('./social');
const wa = require('./whatsapp');
const numeros = require('./numeros');
const conversas = require('./conversas');
const atend = require('./atendimento');
const avisos = require('./avisos');
const triagem = require('./triagem');
const direto = require('./direto');
const auto = require('./auto');

const sql = db.raw;
sql.exec(`
  CREATE TABLE IF NOT EXISTS dm_threads (
    user_id INTEGER NOT NULL, account TEXT NOT NULL, network TEXT NOT NULL, thread TEXT NOT NULL,
    person TEXT NOT NULL, name TEXT, last_text TEXT NOT NULL DEFAULT '', last_me INTEGER NOT NULL DEFAULT 0, ts INTEGER NOT NULL,
    PRIMARY KEY (user_id, thread)
  );
  CREATE TABLE IF NOT EXISTS caixa_feito (user_id INTEGER NOT NULL, id TEXT NOT NULL, ts INTEGER NOT NULL, PRIMARY KEY (user_id, id));
  CREATE TABLE IF NOT EXISTS caixa_depois (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, conversa TEXT NOT NULL, texto TEXT NOT NULL, quando INTEGER NOT NULL, erro TEXT);
  CREATE TABLE IF NOT EXISTS contas_saude (account_id INTEGER PRIMARY KEY, erro TEXT, code INTEGER, at INTEGER NOT NULL);
`);

if (!sql.prepare('PRAGMA table_info(dm_threads)').all().some((c) => c.name === 'last_type')) sql.exec("ALTER TABLE dm_threads ADD COLUMN last_type TEXT NOT NULL DEFAULT 'chat'");

const DIA = 86400;
const agora = () => Math.floor(Date.now() / 1000);
const VALE = 14 * DIA; // depois disso, conversa sem resposta não aparece mais como "esperando"
const NOME_TIPO = { image: 'imagem', video: 'vídeo', audio: 'áudio', ptt: 'áudio', document: 'documento', sticker: 'figurinha', location: 'localização', vcard: 'contato', poll: 'enquete', event: 'evento', product: 'produto', order: 'pedido', story: 'story', post: 'publicação', indisponivel: 'mensagem que só aparece no aplicativo' };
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
      // A IA chamou o dono: espera por ele mesmo que a última fala seja o "vou chamar a equipe" dela.
      const chamou = conv?.precisa && !n.protegido && t - conv.precisa < VALE && (ja.get(id) || 0) < conv.precisa;
      out.push({ id, canal: 'wa', conta: n.nome, nome: c.name, telefone: c.phone, texto: c.last_apagada ? '' : c.last_body || '', tipo: c.last_apagada ? 'apagada' : c.last_type, estado: c.last_estado, meu: !!c.last_me, ts: c.ts, novas: c.unread || 0, grupo: c.group,
        // Com a IA ligada neste número, só espera o dono quem ela passou para a equipe ou deixou 10 minutos sem resposta.
        espera: conv ? !!chamou || (pendente && (conv.human || (t - c.ts > 600 && conv.lida_ts < c.ts))) : pendente, ia: !!conv && !conv.human && !chamou, chamou: !!chamou, motivo: conv?.human || chamou ? conv.reason || null : null, atendimento: conv?.id || null, produto: conv?.product || null });
    }
  }
  const autos = auto.situacao(uid);
  for (const d of sql.prepare('SELECT d.*, a.name AS conta, a.username FROM dm_threads d JOIN social_accounts a ON a.user_id = d.user_id AND a.ext_id = d.account WHERE d.user_id = ?').all(uid)) {
    const id = `${REDE[d.network]}~${d.account}~${d.thread}`;
    const ia = auto.iaLigada(uid, d.account), cv = autos.get(d.thread), chamou = ia && cv?.precisa && t - cv.precisa < VALE && (ja.get(id) || 0) < cv.precisa;
    const pendente = !d.last_me && t - d.ts < VALE && (ja.get(id) || 0) < d.ts;
    out.push({ id, canal: REDE[d.network], conta: d.username ? `@${d.username}` : d.conta, nome: d.name, telefone: null, texto: d.last_text, tipo: d.last_type, meu: !!d.last_me, ts: d.ts, novas: 0, grupo: false,
      // Com a IA ligada, só espera o dono quem ela passou para ele ou ficou 10 minutos sem resposta.
      espera: ia ? !!chamou || (pendente && t - d.ts > 600 && (cv?.visto || 0) < d.ts) : pendente, ia: ia && !chamou && !(cv?.humano_ate > t), chamou: !!chamou, motivo: chamou ? cv.motivo : null });
  }
  for (const c of out) {
    const x = c.espera && tri.get(c.id);
    c.triagem = x ? { nivel: x.nivel, tipo: x.tipo, resumo: x.resumo, fazer: x.fazer, antiga: x.ts !== c.ts } : null;
  }
  out.sort((a, b) => b.ts - a.ts);
  const cfg = atend.config(uid);
  return { conversas: out, numeros: nums.map(({ chave, ...n }) => n), ia: { ligada: cfg.on, numero: numeros.LABEL[cfg.slot] || null, temChave: cfg.hasKey }, triagem: triagem.resumo(uid), contas: saude(uid), redes: redes(uid) };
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

async function abrir(uid, id, { vendo = false, antes = null } = {}) {
  const p = partes(id);
  const item = lista(uid).conversas.find((c) => c.id === id) || null;
  if (p.canal === 'wa') {
    if (!Object.hasOwn(numeros.LABEL, p.conta)) throw new Error('WhatsApp inválido');
    const chave = String(numeros.key(uid, p.conta));
    const cliente = numeros.client(uid, p.conta), grupo = p.alvo.endsWith('@g.us');
    const nomeDe = (fone) => (fone === 'eu' ? 'Você' : conversas.nameOf(chave, `${fone}@s.whatsapp.net`) || fone);
    // O que a IA mandou aparece marcado, para o dono saber o que não foi ele que escreveu.
    const cv = grupo ? null : atend.conv(uid, p.alvo.split('@')[0]), daIa = new Set(cv ? sql.prepare("SELECT trim(text) AS t FROM att_msgs WHERE conv_id = ? AND role = 'ia' ORDER BY id DESC LIMIT 200").all(cv.id).map((x) => x.t) : []);
    const crus = conversas.messages(chave, p.alvo, { limit: 80, before: antes }), citadas = new Map(crus.map((m) => [m.wid, m]));
    const msgs = crus.map((m) => {
      const q = m.quote && (citadas.get(m.quote.wid) || conversas.porWid(chave, m.quote.wid));
      return { id: m.id, meu: m.from_me, quem: m.name || m.sender, tipo: m.apagada ? 'apagada' : m.type, texto: m.apagada ? '' : m.body, ts: m.ts, arquivo: (m.file || m.ref) && !m.apagada ? `api/conversas/arquivo/${m.id}` : null, falta: !m.file && !!m.ref, tamanho: m.ref?.len || null, mime: m.mime, estado: m.estado, editada: m.editada, ia: m.from_me && daIa.has(m.body.trim()),
        reacoes: m.reacoes ? Object.entries(m.reacoes).map(([de, emoji]) => ({ emoji, meu: de === 'eu', quem: nomeDe(de) })) : [],
        cita: m.quote ? { id: q?.id || null, meu: !!q?.from_me, quem: q ? (q.from_me ? null : q.name || nomeDe(q.sender || p.alvo.split('@')[0])) : null, tipo: m.quote.type, texto: m.quote.body } : null };
    });
    if (!antes) pedirFaltantes(uid, p, crus).catch(() => {});
    if (antes) return { mensagens: msgs, mais: msgs.length === 80 };
    if (vendo) {
      // Quem abre a conversa no painel leu: a pessoa vê o ✓✓ azul. O número protegido não avisa nada.
      const novas = grupo || numeros.isProtected(uid, cliente) ? [] : conversas.naoVistas(chave, p.alvo);
      if (novas.length && cliente.state === 'ready') cliente.request('seen', { chat: p.alvo, ids: novas }).catch(() => {});
      conversas.markRead(chave, p.alvo);
    }
    return { item, mensagens: msgs, mais: msgs.length === 80, depois: sql.prepare('SELECT id, texto, quando, erro FROM caixa_depois WHERE user_id = ? AND conversa = ? ORDER BY id').all(uid, id), podeEnviar: !numeros.blockedReason(numeros.client(uid, p.conta), { person: !p.alvo.endsWith('@g.us') }), porque: numeros.blockedReason(numeros.client(uid, p.conta), { person: !p.alvo.endsWith('@g.us') }) };
  }
  const { d, acc } = threadDe(uid, p);
  const r = await direto.pedir(acc.network, `/${d.thread}`, acc.token, (c) => `messages.limit(50){${c}}`);
  const todas = (r.messages?.data || []).reverse();
  await direto.detalhar(acc.network, acc.token, todas);
  const msgs = todas.flatMap((m) => {
    const l = direto.partes(m);
    return l.map((x, i) => {
      const mid = i ? `${m.id}#${i}` : m.id;
      if (x.url) direto.guardar(`${uid}|${id}|${mid}`, x.url);
      return { id: mid, meu: m.from?.id !== d.person, quem: null, tipo: x.tipo, texto: x.texto, link: x.link || null, ...(x.tipo === 'indisponivel' && { porque: m.is_unsupported ? 'rede' : m.falhou || 'vazia' }), ts: Math.floor(Date.parse(m.created_time) / 1000), arquivo: x.url ? `api/caixa/meta?id=${encodeURIComponent(id)}&msg=${encodeURIComponent(mid)}` : null,
        reacoes: i === l.length - 1 ? (m.reactions?.data || []).flatMap((e) => (e.users?.length ? e.users : [{}]).map((u) => ({ emoji: e.emoji || e.reaction, meu: !!u.id && u.id !== d.person, quem: u.id === d.person ? d.name || 'A pessoa' : 'Você' }))) : [] };
    });
  });
  const ultima = msgs.findLast((m) => !m.meu)?.ts || 0;
  const pode = agora() - ultima < DIA;
  return { item, mensagens: msgs, linkApp: acc.network === 'instagram' ? direto.linkDaConversa(todas.at(-1)?.id) : null, podeEnviar: pode, porque: pode ? null : 'A Meta só deixa responder até 24 horas depois da última mensagem da pessoa. Responda pelo aplicativo.' };
}

async function midiaMeta(uid, id, msg, faixa) {
  const chave = `${uid}|${id}|${msg}`;
  if (!direto.links.has(chave)) await abrir(uid, id);
  const r = direto.links.has(chave) ? await direto.trazer(direto.links.get(chave), faixa) : null;
  if (r && [403, 410].includes(r.status)) { // o link da Meta venceu: pega outro
    await r.body?.cancel(); direto.links.delete(chave); await abrir(uid, id);
    if (direto.links.has(chave)) return direto.trazer(direto.links.get(chave), faixa);
  }
  if (!r) throw new Error('Arquivo não encontrado');
  return r;
}
// O celular guarda o que o painel não tem. Pede as mensagens anteriores a uma; elas chegam sozinhas em alguns segundos.
const pedidas = new Map();
async function pedirAntes(uid, p, m) {
  const c = numeros.client(uid, p.conta);
  if (c.state !== 'ready') throw new Error('Este WhatsApp está desconectado');
  await c.request('history', { chat: p.alvo, before: m.wid, from_me: !!m.from_me, ts: m.ts });
}
// Mensagens com foto, áudio ou vídeo que ficaram sem arquivo: pede de novo uma vez por dia em cada conversa aberta.
async function pedirFaltantes(uid, p, msgs) {
  const i = msgs.findLastIndex((m) => !m.apagada && !m.file && !m.ref && ['image', 'video', 'audio', 'ptt', 'document', 'sticker'].includes(m.type)), k = `${uid}|${p.conta}|${p.alvo}`;
  if (i < 0 || i === msgs.length - 1 || agora() - (pedidas.get(k) || 0) < DIA || numeros.client(uid, p.conta).state !== 'ready') return;
  pedidas.set(k, agora());
  await pedirAntes(uid, p, msgs[i + 1]);
}
async function pedirAntigas(uid, id) {
  const p = partes(id);
  if (p.canal !== 'wa' || !Object.hasOwn(numeros.LABEL, p.conta)) throw new Error('Isso só funciona no WhatsApp');
  const m = sql.prepare('SELECT * FROM wa_msgs WHERE client = ? AND chat = ? ORDER BY ts, id LIMIT 1').get(String(numeros.key(uid, p.conta)), p.alvo);
  if (!m) throw new Error('Esta conversa ainda não tem mensagem');
  const c = numeros.client(uid, p.conta);
  const chegou = new Promise((r) => { (c.esperaHistorico ||= []).push(r); setTimeout(() => r(null), 25000).unref(); });
  await pedirAntes(uid, p, m);
  const h = await chegou;
  return { ok: true, respondeu: !!h, mensagens: h?.mensagens || 0 };
}

// Últimas falas para a triagem. Do Instagram e do Messenger só a última fica guardada.
function falas(uid, c) {
  const p = partes(c.id);
  if (p.canal !== 'wa') return [{ meu: false, texto: c.texto || `[${NOME_TIPO[c.tipo] || 'imagem ou arquivo'}]` }];
  return conversas.messages(String(numeros.key(uid, p.conta)), p.alvo, { limit: 10 }).map((m) => ({ meu: m.from_me, texto: `${m.type === 'chat' ? '' : `[${NOME_TIPO[m.type] || 'arquivo'}] `}${m.body}` }));
}

// Texto para Instagram e Messenger (o WhatsApp tem a própria rota, que também leva arquivos).
async function responderDireto(uid, id, texto) {
  const { d, acc } = threadDe(uid, partes(id));
  const t = String(texto || '').trim();
  if (!t) throw new Error('Escreva a mensagem');
  if (t.length > 1000) throw new Error('A Meta aceita até 1.000 letras por mensagem');
  await social.graph(`/${acc.page_id}/messages`, { method: 'POST', token: acc.token, params: { recipient: JSON.stringify({ id: d.person }), messaging_type: 'RESPONSE', message: JSON.stringify({ text: t }) } });
  sql.prepare("UPDATE dm_threads SET last_text = ?, last_type = 'chat', last_me = 1, ts = ? WHERE user_id = ? AND thread = ?").run(t, agora(), uid, d.thread);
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
  const r = await atend.sugerir(uid, ultimas, String(pedido).slice(0, 500), mensagens.map((m) => ({ from_me: m.meu, body: m.texto, ts: m.ts })));
  return { texto: String(r.resposta || '').trim(), chamariaVoce: !!r.humano, motivo: r.motivo || null, produto: r.produto ? atend.product(uid, Number(r.produto))?.name || null : null, nome: item?.nome || null };
}

// ---- Sem resposta e para mandar de manhã (a cada minuto) ----
// Quem escreveu nas últimas 24 horas e ficou sem resposta volta para a IA.
async function recuperar(uid) {
  const ja = feito(uid), t = agora(), { isOptOut } = require('./engine');
  for (const n of numerosDe(uid)) {
    if (!n.ligado || n.protegido || numeros.blockedReason(numeros.client(uid, n.slot), { person: true })) continue;
    for (const c of conversas.chats(n.chave, { limit: 200 })) {
      if (c.group || c.last_me || t - c.ts < 90 || t - c.ts > DIA || (ja.get(`wa~${n.slot}~${c.chat}`) || 0) >= c.ts) continue;
      const ct = store.contactByPhone(uid, c.phone);
      if (ct?.opted_out || isOptOut(c.last_body, store.getConfig(uid).optoutWords)) continue;
      await atend.retomar(uid, n.slot, c.phone, c.name, c.ts).catch((err) => console.error('[caixa]', err.message));
    }
  }
}
// Próximas 8h no horário de Brasília (que não tem horário de verão).
function amanhecer(ms = Date.now()) {
  const d = new Date(ms - 3 * 3600_000);
  if (d.getUTCHours() >= 8) d.setUTCDate(d.getUTCDate() + 1);
  d.setUTCHours(11, 0, 0, 0);
  return d.getTime() / 1000;
}
function guardarDepois(uid, id, texto) {
  const p = partes(id), t = String(texto || '').trim().slice(0, 4000);
  if (p.canal !== 'wa' || !Object.hasOwn(numeros.LABEL, p.conta) || !/^\d{8,15}@s\.whatsapp\.net$/.test(p.alvo)) throw new Error('Só dá para deixar para depois no WhatsApp de uma pessoa');
  if (!t) throw new Error('Escreva a mensagem');
  const quando = amanhecer();
  sql.prepare('INSERT INTO caixa_depois (user_id, conversa, texto, quando) VALUES (?, ?, ?, ?)').run(uid, id, t, quando);
  // O dono já cuidou: a IA não responde a mesma mensagem.
  const fone = p.alvo.split('@')[0];
  if (atend.atende(uid, p.conta) || atend.conv(uid, fone)) atend.marcarLida((atend.conv(uid, fone) || atend.openConv(uid, fone)).id, agora());
  resolver(uid, id);
  return { ok: true, quando };
}
const cancelarDepois = (uid, n) => ({ ok: sql.prepare('DELETE FROM caixa_depois WHERE user_id = ? AND id = ?').run(uid, Number(n)).changes > 0 });
async function mandarDepois(uid) {
  for (const d of sql.prepare('SELECT * FROM caixa_depois WHERE user_id = ? AND quando <= ? AND erro IS NULL ORDER BY id').all(uid, agora())) {
    const p = partes(d.conversa);
    try { await enviarPessoa(uid, p.conta, p.alvo.split('@')[0], d.texto); sql.prepare('DELETE FROM caixa_depois WHERE id = ?').run(d.id); } catch (err) {
      if (err.precheck && agora() - d.quando < 3600) continue; // WhatsApp ocupado ou reconectando: tenta no próximo minuto
      sql.prepare('UPDATE caixa_depois SET erro = ? WHERE id = ?').run(String(err.message).slice(0, 200), d.id);
      avisos.avisar({ tipo: 'cliente', titulo: 'Uma mensagem sua não saiu', texto: `${d.texto.slice(0, 80)} (${err.message})`, url: `/mensagens#${encodeURIComponent(d.conversa)}`, chave: `depois:${d.id}` });
    }
  }
}
// Resposta do dono: se a IA também atende a pessoa, conta como resposta da equipe.
async function enviarPessoa(uid, slot, fone, texto, mais = {}) {
  const c = atend.listConvs(uid, { limit: 5000 }).find((x) => x.phone === fone && (x.slot || atend.config(uid).slot) === slot && (x.campaign_id || atend.atende(uid, slot)));
  if (c) return atend.humanReply(uid, c.id, texto, mais).then(() => ({ ok: true }));
  const { files = [], ...extras } = mais;
  const r = await wa.get(numeros.key(uid, slot)).sendMessage({ phone: fone, template: texto, files, extras: { preview: true, literal: true, ...extras } });
  return { ok: true, ids: r.ids };
}

// ---- Recursos de mensageiro ----
// Mensagem citada, no formato que o motor espera.
function citacao(uid, slot, chat, msgId) {
  const m = msgId && conversas.umaMsg(String(numeros.key(uid, slot)), chat, msgId);
  return m ? { id: m.wid, type: m.type, body: m.body || NOME_TIPO[m.type] || '', from_me: !!m.from_me, sender: m.from_me ? undefined : m.sender || undefined } : undefined;
}
async function agir(uid, { id, msg, acao, emoji, texto }) {
  const p = partes(id);
  if (p.canal !== 'wa' || !Object.hasOwn(numeros.LABEL, p.conta)) throw new Error('Isso só funciona no WhatsApp');
  const chave = String(numeros.key(uid, p.conta)), c = numeros.client(uid, p.conta), m = conversas.umaMsg(chave, p.alvo, msg);
  if (!m || m.apagada) throw new Error('Mensagem não encontrada');
  const trava = numeros.blockedReason(c, { person: !p.alvo.endsWith('@g.us') });
  if (trava) throw new Error(trava);
  const idade = agora() - m.ts;
  if (acao === 'reagir') {
    await c.action('react', { chat: p.alvo, id: m.wid, emoji: String(emoji || '').slice(0, 16), from_me: !!m.from_me, sender: m.sender || undefined });
    conversas.onReaction(chave, { id: m.wid, emoji, de: 'eu' });
  } else if (acao === 'editar') {
    if (!m.from_me || m.type !== 'chat') throw new Error('Só dá para editar um texto seu');
    if (idade > 15 * 60) throw new Error('O WhatsApp só deixa editar até 15 minutos depois do envio');
    const t = String(texto || '').trim().slice(0, 4000);
    if (!t) throw new Error('Escreva a mensagem');
    await c.action('edit', { chat: p.alvo, id: m.wid, text: t });
    conversas.onEdit(chave, { id: m.wid, body: t });
  } else if (acao === 'apagar') {
    if (!m.from_me) throw new Error('Só dá para apagar uma mensagem sua');
    if (idade > 2 * DIA) throw new Error('O WhatsApp só deixa apagar para todos até 2 dias depois do envio');
    await c.action('revoke', { chat: p.alvo, id: m.wid });
    conversas.onRevoke(chave, { id: m.wid });
  } else throw new Error('Ação inválida');
  return { ok: true };
}
// Ficha da pessoa: cadastro, etiquetas, campanhas que recebeu e o que ela quer.
function ficha(uid, id) {
  const p = partes(id);
  if (p.canal !== 'wa' || p.alvo.endsWith('@g.us')) return { nome: null, telefone: null, campanhas: [], etiquetas: [], midias: [] };
  const fone = p.alvo.split('@')[0], ct = store.contactByPhone(uid, fone), cv = atend.conv(uid, fone), chave = String(numeros.key(uid, p.conta));
  return {
    nome: ct?.name || conversas.nameOf(chave, p.alvo), telefone: fone, cadastrado: !!ct, saiu: !!ct?.opted_out, etiquetas: String(ct?.tags || '').split(',').filter(Boolean), todas: store.allTags(uid).map((t) => t.tag ?? t.name ?? t).slice(0, 60),
    produto: cv?.product_id ? atend.product(uid, cv.product_id)?.name || null : null, interessado: !!cv?.lead,
    campanhas: ct ? sql.prepare("SELECT k.name AS nome, i.status, i.sent_at AS quando, (SELECT message FROM send_log l WHERE l.campaign_id = k.id AND l.contact_id = i.contact_id AND l.status = 'sent' ORDER BY l.id DESC LIMIT 1) AS texto FROM campaign_items i JOIN campaigns k ON k.id = i.campaign_id WHERE k.user_id = ? AND i.contact_id = ? AND i.status = 'sent' ORDER BY i.sent_at DESC LIMIT 12").all(uid, ct.id) : [],
    midias: sql.prepare("SELECT id, type AS tipo, mime FROM wa_msgs WHERE client = ? AND chat = ? AND file IS NOT NULL AND apagada = 0 AND type IN ('image', 'video') ORDER BY ts DESC LIMIT 12").all(chave, p.alvo).map((m) => ({ ...m, arquivo: `api/conversas/arquivo/${m.id}` })),
  };
}
function salvarFicha(uid, { id, nome, etiquetas }) {
  const p = partes(id), fone = p.alvo.split('@')[0];
  if (p.canal !== 'wa' || !/^\d{8,15}$/.test(fone)) throw new Error('Só dá para salvar uma pessoa do WhatsApp');
  const novoNome = nome === undefined ? undefined : String(nome).trim().slice(0, 80);
  if (!store.contactByPhone(uid, fone)) db.addContacts(uid, [{ phone: fone, name: novoNome || null }]);
  store.updateContact(uid, store.contactByPhone(uid, fone).id, { name: novoNome, tags: etiquetas });
  return ficha(uid, id);
}
// Respostas prontas do dono e os links dos produtos, para inserir com um toque.
sql.exec('CREATE TABLE IF NOT EXISTS caixa_prontas (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, titulo TEXT NOT NULL, texto TEXT NOT NULL)');
const prontas = (uid) => ({ prontas: sql.prepare('SELECT id, titulo, texto FROM caixa_prontas WHERE user_id = ? ORDER BY titulo COLLATE NOCASE').all(uid), produtos: atend.products(uid).filter((p) => p.links).map((p) => ({ nome: p.name, links: p.links.split('\n').map((l) => l.match(/^(.*?):?\s*(https?:\/\/\S+)/)).filter(Boolean).map((m) => ({ rotulo: m[1] || 'Link', url: m[2] })) })).filter((p) => p.links.length) });
function salvarPronta(uid, { id, titulo, texto, apagar }) {
  if (apagar) sql.prepare('DELETE FROM caixa_prontas WHERE user_id = ? AND id = ?').run(uid, Number(id));
  else {
    const t = String(texto || '').trim().slice(0, 4000), n = String(titulo || '').trim().slice(0, 60) || t.slice(0, 40);
    if (!t) throw new Error('Escreva o texto da resposta');
    if (id) sql.prepare('UPDATE caixa_prontas SET titulo = ?, texto = ? WHERE user_id = ? AND id = ?').run(n, t, uid, Number(id));
    else sql.prepare('INSERT INTO caixa_prontas (user_id, titulo, texto) VALUES (?, ?, ?)').run(uid, n, t);
  }
  return prontas(uid);
}
// Procura nas mensagens e nos contatos (para achar uma fala antiga ou começar uma conversa).
function procurar(uid, q) {
  const t = String(q || '').trim().slice(0, 80);
  if (t.length < 2) return { mensagens: [], contatos: [] };
  const nums = numerosDe(uid), de = new Map(nums.map((n) => [n.chave, n])), dig = t.replace(/\D/g, ''), like = `%${t.replace(/[!%_]/g, '!$&')}%`;
  return {
    mensagens: conversas.procurar([...de.keys()], t).map((m) => ({ msg: m.id, id: `wa~${de.get(m.client).slot}~${m.chat}`, conta: de.get(m.client).nome, nome: conversas.nameOf(m.client, m.chat), telefone: m.chat.endsWith('@g.us') ? null : m.chat.split('@')[0], grupo: m.chat.endsWith('@g.us'), meu: !!m.from_me, texto: m.body, ts: m.ts })),
    contatos: sql.prepare(`SELECT name AS nome, phone AS telefone FROM contacts WHERE user_id = ? AND (name LIKE ? ESCAPE '!' ${dig.length > 3 ? 'OR phone LIKE ?' : ''}) ORDER BY name LIMIT 12`).all(...[uid, like, ...(dig.length > 3 ? [`%${dig}%`] : [])]),
  };
}
async function nova(uid, { conta, telefone }) {
  const fone = require('./phone').normalizePhone(telefone);
  if (!fone) throw new Error('Confira o telefone, com DDD');
  if (!Object.hasOwn(numeros.LABEL, conta)) throw new Error('Escolha o WhatsApp');
  const c = numeros.client(uid, conta), trava = numeros.blockedReason(c, { person: true });
  if (trava) throw new Error(trava);
  if (c.state !== 'ready') throw new Error(`${numeros.LABEL[conta]} não está conectado`);
  const r = await c.request('check', { phone: fone });
  if (!r.exists) throw new Error('Este número não tem WhatsApp');
  return { id: `wa~${conta}~${r.phone || fone}@s.whatsapp.net`, nome: r.name || null };
}

// ---- Instagram Direct e Messenger: lê as conversas de cada conta e guarda só a última mensagem ----
const guardar = sql.prepare(`INSERT INTO dm_threads (user_id, account, network, thread, person, name, last_text, last_me, ts, last_type) VALUES (@user_id, @account, @network, @thread, @person, @name, @last_text, @last_me, @ts, @last_type)
  ON CONFLICT (user_id, thread) DO UPDATE SET name = COALESCE(excluded.name, name), last_text = excluded.last_text, last_me = excluded.last_me, ts = excluded.ts, last_type = excluded.last_type`);
const anotar = sql.prepare('INSERT INTO contas_saude (account_id, erro, code, at) VALUES (?, ?, ?, ?) ON CONFLICT (account_id) DO UPDATE SET erro = excluded.erro, code = excluded.code, at = excluded.at');

async function lerConta(a) {
  const r = await direto.pedir(a.network, `/${a.page_id}/conversations`, a.token, (c) => `participants,updated_time,messages.limit(1){${c}}`, { limit: '30', ...(a.network === 'instagram' && { platform: 'instagram' }) });
  for (const c of r.data || []) {
    const outra = (c.participants?.data || []).find((p) => p.id !== a.ext_id && p.id !== a.page_id && (!a.username || p.username !== a.username));
    const m = c.messages?.data?.[0];
    if (!outra || !m) continue;
    const parte = direto.partes(m).at(-1);
    const novo = { last_type: parte.tipo, user_id: a.user_id, account: a.ext_id, network: a.network, thread: c.id, person: outra.id, name: outra.name || outra.username || null, last_text: String(m.message || '').slice(0, 500), last_me: m.from?.id === outra.id ? 0 : 1, ts: Math.floor(Date.parse(m.created_time) / 1000) };
    const antes = sql.prepare('SELECT ts FROM dm_threads WHERE user_id = ? AND thread = ?').get(a.user_id, c.id);
    guardar.run(novo);
    if (!novo.last_me && novo.ts > (antes?.ts || 0) && agora() - novo.ts < 3600 && !auto.iaLigada(a.user_id, a.ext_id)) { // com a IA ligada, ela responde e chama quando precisa
      const id = `${REDE[a.network]}~${a.ext_id}~${c.id}`;
      avisos.avisar({ tipo: 'cliente', titulo: `${novo.name || 'Alguém'} escreveu no ${a.network === 'instagram' ? 'Instagram' : 'Messenger'}`, texto: novo.last_text || `Mandou ${NOME_TIPO[novo.last_type] || 'um arquivo'}`, url: `/mensagens#${encodeURIComponent(id)}`, chave: `msg:${id}`, janela: 20 * 60_000 });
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

// Quantas contas de cada rede estão funcionando.
const redes = (uid) => Object.fromEntries(['instagram', 'facebook'].map((n) => [REDE[n], sql.prepare('SELECT COUNT(*) AS n FROM social_accounts a LEFT JOIN contas_saude s ON s.account_id = a.id WHERE a.user_id = ? AND a.network = ? AND s.code IS NULL').get(uid, n).n]));

const ocupado = new Set();
async function minuto(uid) {
  if (ocupado.has(uid)) return;
  ocupado.add(uid);
  try { await mandarDepois(uid); await recuperar(uid); } finally { ocupado.delete(uid); }
}
function iniciar() {
  setInterval(() => { for (const { id } of sql.prepare('SELECT id FROM users').all()) minuto(id).catch((err) => console.error('[caixa]', err.message)); }, 60_000).unref();
  const todos = () => { for (const { user_id: u } of sql.prepare('SELECT DISTINCT user_id FROM social_accounts').all()) sincronizar(u).catch((err) => console.error('[caixa]', err.message)); };
  setTimeout(todos, 30_000).unref();
  setInterval(todos, 5 * 60_000).unref();
}

// Os WhatsApps da conta para a tela da IA (bloqueio: motivo para não poder responder pessoas por ele).
const numerosTela = (uid) => numerosDe(uid).map(({ chave, ...n }) => ({ ...n, escolhido: atend.config(uid).slots.includes(n.slot), bloqueio: numeros.blockedReason(numeros.client(uid, n.slot), { person: true }) }));

module.exports = { midiaMeta, pedirAntigas, numeros: numerosTela, falas, lista, esperando, abrir, responderDireto, resolver, sugerir, minuto, amanhecer, guardarDepois, cancelarDepois, enviarPessoa, citacao, agir, ficha, salvarFicha, prontas, salvarPronta, procurar, nova, lerConta, sincronizar, saude, iniciar };
