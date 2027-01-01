// Instagram Direct e Messenger no automático, só nas contas que o dono ligar:
// 1) a IA responde quem escreve, dentro das 24 horas que a Meta permite;
// 2) "comentou, recebeu": quem comenta a palavra combinada recebe a mensagem no Direct (uma por comentário, regra da Meta);
// 3) resposta pronta para quem responde um story ou manda uma palavra no Direct.
// Lê a Meta a cada 30 segundos: funciona em todas as contas ligadas, sem configurar avisos em cada app da Meta.
const crypto = require('crypto');
const db = require('./db');
const store = require('./store');
const social = require('./social');
const atend = require('./atendimento');
const direto = require('./direto');
require('./outreach'); // tabelas do público do Direct
const { renderText } = require('./template');

const sql = db.raw;
sql.exec(`
  CREATE TABLE IF NOT EXISTS auto_contas (user_id INTEGER NOT NULL, account TEXT NOT NULL, network TEXT NOT NULL, ia INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, account));
  CREATE TABLE IF NOT EXISTS auto_convs (
    user_id INTEGER NOT NULL, thread TEXT NOT NULL,
    humano_ate INTEGER NOT NULL DEFAULT 0,   -- a IA fica quieta até aqui (s)
    precisa INTEGER, motivo TEXT,            -- quando e por que a IA chamou o dono
    visto INTEGER NOT NULL DEFAULT 0,        -- até que mensagem (s) já foi cuidado
    dono_ts INTEGER NOT NULL DEFAULT 0,      -- última vez que o dono escreveu (s)
    produto INTEGER, dia TEXT, respostas INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, thread)
  );
  CREATE TABLE IF NOT EXISTS auto_enviadas (mid TEXT PRIMARY KEY, user_id INTEGER NOT NULL, person TEXT NOT NULL, texto TEXT NOT NULL, ts INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_auto_enviadas ON auto_enviadas(user_id, person, ts);
  CREATE TABLE IF NOT EXISTS auto_regras (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, account TEXT NOT NULL,
    tipo TEXT NOT NULL,                      -- comentario | story | palavra
    nome TEXT NOT NULL, palavras TEXT NOT NULL DEFAULT '', post TEXT NOT NULL DEFAULT '', -- post: '' = todos
    texto TEXT NOT NULL, publica TEXT NOT NULL DEFAULT '', produto INTEGER,
    ativa INTEGER NOT NULL DEFAULT 0, desde INTEGER NOT NULL DEFAULT 0 -- só vale para o que chegou depois de ligar
  );
  CREATE TABLE IF NOT EXISTS auto_feitas (
    regra INTEGER NOT NULL, item TEXT NOT NULL, quem TEXT NOT NULL, nome TEXT, ts INTEGER NOT NULL, estado TEXT NOT NULL, erro TEXT,
    PRIMARY KEY (regra, item)
  );
  CREATE INDEX IF NOT EXISTS idx_auto_quem ON auto_feitas(regra, quem);
`);

const DIA = 86400, JANELA = DIA - 600; // folga: a Meta conta do relógio dela
const MAX_DIA = 40; // respostas por pessoa: evita conversa de dois robôs
const POR_VEZ = 4; // respostas a comentários por rodada, de pouco em pouco
const PAUSA = process.env.NODE_ENV === 'test' ? 0 : 2500;
const TIPOS = { comentario: 'Comentou, recebeu', story: 'Respondeu o story', palavra: 'Palavra no Direct' };
const agora = () => Math.floor(Date.now() / 1000);
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const bate = (texto, palavras) => { const l = palavras.split(',').map(norm).filter(Boolean), t = ` ${norm(texto)} `; return !l.length || l.some((p) => t.includes(` ${p} `)); };

const conta = (uid, ext) => sql.prepare('SELECT * FROM social_accounts WHERE user_id = ? AND ext_id = ?').get(uid, String(ext));
const iaLigada = (uid, ext) => !!sql.prepare('SELECT 1 FROM auto_contas WHERE user_id = ? AND account = ? AND ia = 1').get(uid, String(ext));
const conv = (uid, thread) => sql.prepare('SELECT * FROM auto_convs WHERE user_id = ? AND thread = ?').get(uid, thread)
  || (sql.prepare('INSERT INTO auto_convs (user_id, thread) VALUES (?, ?)').run(uid, thread), sql.prepare('SELECT * FROM auto_convs WHERE user_id = ? AND thread = ?').get(uid, thread));
const mudar = (c, campos) => sql.prepare(`UPDATE auto_convs SET ${Object.keys(campos).map((k) => `${k} = ?`).join(', ')} WHERE user_id = ? AND thread = ?`).run(...Object.values(campos), c.user_id, c.thread);

// ---- Envio ----
const registrar = (uid, person, mid, texto) => sql.prepare('INSERT OR IGNORE INTO auto_enviadas (mid, user_id, person, texto, ts) VALUES (?, ?, ?, ?, ?)').run(mid || crypto.randomUUID(), uid, person, texto, agora());
// A Meta aceita até 1.000 letras: corta em parágrafo, frase ou espaço.
function pedacos(t, max = 950) {
  const out = []; let r = String(t).trim();
  while (r.length > max) { const c = r.slice(0, max); let i = Math.max(c.lastIndexOf('\n'), c.lastIndexOf('. ') + 1); if (i < max / 3) i = c.lastIndexOf(' '); if (i < 1) i = max; out.push(r.slice(0, i).trim()); r = r.slice(i).trim(); }
  return [...out, r].filter(Boolean);
}
async function mandar(a, destino, person, texto) {
  for (const t of pedacos(texto)) {
    const r = await social.graph(`/${a.page_id}/messages`, { method: 'POST', token: a.token, params: { recipient: JSON.stringify(destino), messaging_type: 'RESPONSE', message: JSON.stringify({ text: t }) } });
    registrar(a.user_id, r.recipient_id || person, r.message_id, t);
    destino = { id: r.recipient_id || person }; // só a primeira parte vai pelo comentário
    if (!destino.id) break;
  }
}

// ---- Conversas ----
const pediuSair = (uid, texto) => require('./engine').isOptOut(texto, store.getConfig(uid).optoutWords);
const pessoa = (uid, d) => sql.prepare('SELECT * FROM outreach_people WHERE user_id = ? AND channel = ? AND account = ? AND address = ?').get(uid, d.network === 'instagram' ? 'ig' : 'fb', d.account, d.person);
// Quem escreve entra no público das campanhas do Direct, com a hora da última mensagem dela.
function guardarPessoa(uid, d, ts) {
  const local = new Date(ts * 1000 - 3 * 3600_000).toISOString().slice(0, 19).replace('T', ' ');
  sql.prepare(`INSERT INTO outreach_people (user_id, channel, account, address, name, last_inbound_at, token) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, channel, account, address) DO UPDATE SET name = COALESCE(excluded.name, name), last_inbound_at = MAX(COALESCE(last_inbound_at, ''), excluded.last_inbound_at)`)
    .run(uid, d.network === 'instagram' ? 'ig' : 'fb', d.account, d.person, d.name, local, crypto.randomBytes(12).toString('hex'));
}
const NOME = { image: 'imagem', video: 'vídeo', audio: 'áudio', document: 'documento', sticker: 'figurinha', story: 'story', post: 'publicação', indisponivel: 'mensagem que só aparece no aplicativo' };
const textoDe = (m) => m.partes.map((p) => (p.tipo === 'chat' ? p.texto : `[${NOME[p.tipo] || 'arquivo'}]${p.texto ? ` ${p.texto}` : ''}`)).join(' ').slice(0, 1500);

const falhas = new Map(), ocupadas = new Set();
async function cuidar(a, d) {
  const uid = a.user_id, k = `${uid}|${d.thread}`, f = falhas.get(k);
  let c = conv(uid, d.thread);
  if (ocupadas.has(k) || d.ts <= c.visto || agora() - d.ts > JANELA || c.humano_ate > agora() || (f?.ate || 0) > agora()) return;
  ocupadas.add(k);
  try { await responder(a, d, c); falhas.delete(k); } catch (err) {
    const n = (f?.n || 0) + 1;
    falhas.set(k, { n, ate: agora() + Math.min(60, 2 ** n) * 60 });
    if (n === 1) store.event(uid, 'error', `Direct: não respondi ${d.name || 'uma pessoa'} em ${a.username ? `@${a.username}` : a.name} (${err.message}).`);
  } finally { ocupadas.delete(k); }
}
async function responder(a, d, c) {
  const uid = a.user_id;
  const r = await direto.pedir(a.network, `/${d.thread}`, a.token, (x) => `messages.limit(20){${x}}`);
  const crus = (r.messages?.data || []).reverse();
  await direto.detalhar(a.network, a.token, crus);
  const nossas = sql.prepare('SELECT mid, texto FROM auto_enviadas WHERE user_id = ? AND person = ? ORDER BY ts DESC LIMIT 60').all(uid, d.person);
  const mids = new Set(nossas.map((x) => x.mid)), textos = new Set(nossas.map((x) => x.texto.trim()));
  const msgs = crus.map((m) => ({ meu: m.from?.id !== d.person, ts: Math.floor(Date.parse(m.created_time) / 1000), partes: direto.partes(m), robo: mids.has(m.id) || (!!m.message && textos.has(m.message.trim())) }));
  const i = msgs.findLastIndex((m) => !m.meu), fim = { ts: Math.max(d.ts, msgs.at(-1)?.ts || 0) };
  if (i < 0) return mudar(c, { visto: d.ts });
  const dela = msgs[i];
  guardarPessoa(uid, d, dela.ts);
  // Resposta automática do próprio Instagram sai em segundos: não é o dono digitando.
  const doDono = msgs.filter((m, n) => m.meu && !m.robo && !(n > 0 && msgs.slice(0, n).some((x) => !x.meu && m.ts - x.ts < 8 && m.ts >= x.ts)));
  const dono = Math.max(c.dono_ts, doDono.at(-1)?.ts || 0);
  if (dono !== c.dono_ts) mudar(c, { dono_ts: dono });
  if (dono >= dela.ts) return mudar(c, { visto: fim.ts, humano_ate: dono + 3600, precisa: null, motivo: null });
  if (msgs.slice(i + 1).some((m) => m.robo)) return mudar(c, { visto: fim.ts }); // já respondida por aqui
  if (dono + 3600 > agora()) return mudar(c, { humano_ate: dono + 3600 });
  const atraso = agora() - dela.ts;
  if (atraso > JANELA) return mudar(c, { visto: fim.ts });
  if (atraso < 7) return; // pode estar escrevendo mais
  const feito = sql.prepare('SELECT ts FROM caixa_feito WHERE user_id = ? AND id = ?').get(uid, `${a.network === 'instagram' ? 'ig' : 'fb'}~${a.ext_id}~${d.thread}`);
  if (feito?.ts >= dela.ts) return mudar(c, { visto: fim.ts });
  const novas = []; for (let n = i; n >= 0 && (!msgs[n].meu || !msgs[n].robo); n--) if (!msgs[n].meu) novas.unshift(msgs[n]);
  const falou = novas.flatMap((m) => m.partes).filter((p) => p.tipo === 'chat').map((p) => p.texto).join('\n');
  if (pediuSair(uid, dela.partes.filter((p) => p.tipo === 'chat').map((p) => p.texto).join(' '))) {
    sql.prepare('UPDATE outreach_people SET opted_out = 1 WHERE id = ?').run(pessoa(uid, d).id);
    return mudar(c, { visto: fim.ts });
  }
  if (pessoa(uid, d).opted_out) return mudar(c, { visto: fim.ts });
  if (atraso > atend.ATRASO_S && !atend.horaBoa()) return; // fica para de manhã

  // Resposta pronta: respondeu um story ou mandou a palavra combinada. Uma vez por dia para cada pessoa; depois, a IA.
  const story = novas.some((m) => m.partes.some((p) => p.tipo === 'story'));
  const regra = sql.prepare("SELECT * FROM auto_regras WHERE user_id = ? AND account = ? AND ativa = 1 AND tipo IN ('story', 'palavra') ORDER BY tipo DESC, id").all(uid, a.ext_id)
    .find((x) => dela.ts > x.desde && (x.tipo === 'story' ? story : falou) && bate(falou, x.palavras) && !sql.prepare('SELECT 1 FROM auto_feitas WHERE regra = ? AND quem = ? AND ts > ?').get(x.id, d.person, agora() - DIA));
  if (regra) {
    const item = `${d.thread}:${dela.ts}`;
    if (!sql.prepare("INSERT OR IGNORE INTO auto_feitas (regra, item, quem, nome, ts, estado) VALUES (?, ?, ?, ?, ?, 'enviando')").run(regra.id, item, d.person, d.name, agora()).changes) return mudar(c, { visto: fim.ts });
    try {
      await mandar(a, { id: d.person }, d.person, renderText(regra.texto, d.name));
      sql.prepare("UPDATE auto_feitas SET estado = 'enviada' WHERE regra = ? AND item = ?").run(regra.id, item);
    } catch (err) { sql.prepare("UPDATE auto_feitas SET estado = 'falhou', erro = ? WHERE regra = ? AND item = ?").run(String(err.message).slice(0, 200), regra.id, item); throw err; }
    return mudar(c, { visto: fim.ts, ...(regra.produto && { produto: regra.produto }) });
  }
  if (!iaLigada(uid, a.ext_id)) return mudar(c, { visto: fim.ts });

  const hoje = new Date().toISOString().slice(0, 10), usadas = c.dia === hoje ? c.respostas : 0;
  if (usadas >= MAX_DIA) { mudar(c, { visto: fim.ts }); return chamar(a, d, c, 'Muitas mensagens hoje (possível robô)'); }
  const out = await atend.pensar(uid, msgs.slice(-16).map((m) => ({ role: m.meu ? 'assistant' : 'user', content: textoDe(m) })), {
    canal: a.network === 'instagram' ? 'Instagram' : 'Messenger', name: d.name, product_id: c.produto, cautela: !!c.precisa || agora() - dono < 14 * DIA, demora: atraso > 7200 ? `${Math.round(atraso / 3600)} horas` : '',
  });
  // O dono respondeu ou desligou enquanto a IA pensava.
  const t = sql.prepare('SELECT last_me, ts FROM dm_threads WHERE user_id = ? AND thread = ?').get(uid, d.thread);
  if (!iaLigada(uid, a.ext_id) || conv(uid, d.thread).humano_ate > agora() || (t?.last_me && t.ts > d.ts)) return;
  const resposta = String(out.resposta || '').trim(), pid = Number(out.produto);
  if (resposta) await mandar(a, { id: d.person }, d.person, resposta);
  mudar(c, { visto: fim.ts, dia: hoje, respostas: usadas + 1, ...(pid && atend.product(uid, pid) && { produto: pid }), ...(resposta && !out.humano && { precisa: null, motivo: null }) });
  if (resposta) sql.prepare("UPDATE dm_threads SET last_text = ?, last_type = 'chat', last_me = 1, ts = ? WHERE user_id = ? AND thread = ?").run(resposta.slice(0, 500), agora(), uid, d.thread);
  if (out.humano) chamar(a, d, c, out.motivo || 'A IA pediu ajuda');
}
function chamar(a, d, c, motivo) {
  const ja = c.precisa && agora() - c.precisa < 3600;
  mudar(c, { precisa: agora(), motivo: String(motivo).slice(0, 300) });
  if (!ja) store.event(a.user_id, 'warn', `Atendimento: ${d.name || 'Alguém'} (${a.username ? `@${a.username}` : a.name}) precisa de você: ${motivo}.`);
}

// ---- Comentários ----
// Comentários novos das últimas publicações (ou de uma só).
async function comentarios(a, post) {
  const ig = a.network === 'instagram';
  const campos = ig ? 'id,text,username,timestamp,from' : 'id,message,from,created_time';
  const sub = ig ? `comments.limit(50){${campos}}` : `comments.order(reverse_chronological).limit(50){${campos}}`;
  const r = post ? { data: [{ id: post, comments: await social.graph(`/${post}/comments`, { token: a.token, params: { fields: campos, limit: '50', ...(ig ? {} : { order: 'reverse_chronological' }) } }) }] }
    : await social.graph(ig ? `/${a.ext_id}/media` : `/${a.ext_id}/posts`, { token: a.token, params: { fields: `id,${sub}`, limit: '25' } });
  return (r.data || []).flatMap((p) => (p.comments?.data || []).map((c) => ({ id: c.id, post: p.id, texto: c.text ?? c.message ?? '', ts: Math.floor(Date.parse(c.timestamp || c.created_time) / 1000), quem: String(c.from?.id || c.username || c.id), nome: c.username || c.from?.name || null })))
    .filter((c) => c.quem !== a.ext_id && c.quem !== a.page_id && (!a.username || c.nome !== a.username)).sort((x, y) => x.ts - y.ts);
}
async function olharComentarios(a, regras) {
  let n = 0;
  const cache = new Map();
  for (const g of regras) {
    if (!cache.has(g.post)) cache.set(g.post, await comentarios(a, g.post));
    for (const c of cache.get(g.post)) {
      if (n >= POR_VEZ) return;
      if (c.ts <= g.desde || agora() - c.ts > 6.5 * DIA || !bate(c.texto, g.palavras)) continue;
      // Um comentário só pode ser respondido uma vez, e a mesma pessoa não recebe a mesma mensagem de novo.
      if (sql.prepare(`SELECT 1 FROM auto_feitas f JOIN auto_regras r ON r.id = f.regra WHERE r.user_id = ? AND (f.item = ? OR (f.regra = ? AND f.quem = ?))`).get(a.user_id, c.id, g.id, c.quem)) continue;
      if (!sql.prepare('SELECT ativa FROM auto_regras WHERE id = ?').get(g.id)?.ativa) break; // desligada no meio do caminho
      // Anota antes de mandar: se cair no meio, não manda duas vezes.
      sql.prepare("INSERT INTO auto_feitas (regra, item, quem, nome, ts, estado) VALUES (?, ?, ?, ?, ?, 'enviando')").run(g.id, c.id, c.quem, c.nome, agora());
      const anotar = (estado, erro = null) => sql.prepare('UPDATE auto_feitas SET estado = ?, erro = ? WHERE regra = ? AND item = ?').run(estado, erro && String(erro).slice(0, 200), g.id, c.id);
      try {
        await mandar(a, { comment_id: c.id }, null, renderText(g.texto, a.network === 'instagram' ? null : c.nome));
        anotar('enviada');
      } catch (err) {
        anotar('falhou', err.message);
        if (err.final && err.code !== 100) { // falta permissão ou o acesso caiu: não adianta insistir nos outros
          sql.prepare('UPDATE auto_regras SET ativa = 0 WHERE id = ?').run(g.id);
          store.event(a.user_id, 'error', `Resposta automática "${g.nome}" desligada: ${err.message}`);
          break;
        }
      }
      if (g.publica && sql.prepare('SELECT estado FROM auto_feitas WHERE regra = ? AND item = ?').get(g.id, c.id).estado === 'enviada') {
        await social.graph(`/${c.id}/${a.network === 'instagram' ? 'replies' : 'comments'}`, { method: 'POST', token: a.token, params: { message: g.publica } }).catch((err) => anotar('enviada', `A resposta no comentário não saiu: ${err.message}`));
      }
      n++;
      await dormir(PAUSA + Math.random() * PAUSA);
    }
  }
}

// ---- Rodada ----
let rodando = false;
async function rodada() {
  if (rodando) return;
  rodando = true;
  try {
    const contas = sql.prepare(`SELECT a.* FROM social_accounts a LEFT JOIN contas_saude s ON s.account_id = a.id WHERE (s.code IS NULL OR s.code != 190) AND (
      EXISTS (SELECT 1 FROM auto_contas x WHERE x.user_id = a.user_id AND x.account = a.ext_id AND x.ia = 1) OR EXISTS (SELECT 1 FROM auto_regras r WHERE r.user_id = a.user_id AND r.account = a.ext_id AND r.ativa = 1))`).all();
    for (let i = 0; i < contas.length; i += 4) await Promise.all(contas.slice(i, i + 4).map(async (a) => {
      const regras = sql.prepare('SELECT * FROM auto_regras WHERE user_id = ? AND account = ? AND ativa = 1 ORDER BY id').all(a.user_id, a.ext_id);
      if (iaLigada(a.user_id, a.ext_id) || regras.some((r) => r.tipo !== 'comentario')) {
        try {
          await require('./caixa').lerConta(a);
          for (const d of sql.prepare('SELECT * FROM dm_threads WHERE user_id = ? AND account = ? AND ts > ? ORDER BY ts').all(a.user_id, a.ext_id, agora() - JANELA)) await cuidar(a, d);
        } catch (err) { console.error('[auto]', err.message); }
      }
      const co = regras.filter((r) => r.tipo === 'comentario');
      if (co.length) await olharComentarios(a, co).catch((err) => console.error('[auto]', err.message));
    }));
  } finally { rodando = false; }
}
function iniciar() { setInterval(() => rodada().catch((err) => console.error('[auto]', err.message)), 30_000).unref(); }

// ---- Ajustes (tela e assistente) ----
const regraOut = (r) => ({ id: r.id, conta: r.account, tipo: r.tipo, nome: r.nome, palavras: r.palavras, post: r.post, texto: r.texto, publica: r.publica, produto: r.produto, ativa: !!r.ativa,
  enviadas: sql.prepare("SELECT COUNT(*) AS n FROM auto_feitas WHERE regra = ? AND estado = 'enviada'").get(r.id).n, falhas: sql.prepare("SELECT COUNT(*) AS n FROM auto_feitas WHERE regra = ? AND estado = 'falhou'").get(r.id).n,
  erro: sql.prepare('SELECT erro FROM auto_feitas WHERE regra = ? AND erro IS NOT NULL ORDER BY ts DESC LIMIT 1').get(r.id)?.erro || null });
function ver(uid) {
  return {
    contas: sql.prepare('SELECT a.ext_id, a.network, a.name, a.username FROM social_accounts a LEFT JOIN contas_saude s ON s.account_id = a.id WHERE a.user_id = ? AND s.code IS NULL ORDER BY a.network DESC, a.name').all(uid)
      .map((a) => ({ id: a.ext_id, canal: a.network === 'instagram' ? 'ig' : 'fb', nome: a.username ? `@${a.username}` : a.name, ia: iaLigada(uid, a.ext_id) })),
    regras: sql.prepare('SELECT * FROM auto_regras WHERE user_id = ? ORDER BY id DESC').all(uid).map(regraOut),
  };
}
function escolherContas(uid, ids) {
  const l = [...new Set((Array.isArray(ids) ? ids : []).map(String))].map((id) => { const a = conta(uid, id); if (!a) throw new Error('Conta não encontrada'); return a; });
  if (l.length && !atend.config(uid).hasKey) throw new Error('Falta a chave da IA (Fusai)');
  sql.transaction(() => { sql.prepare('DELETE FROM auto_contas WHERE user_id = ?').run(uid); for (const a of l) sql.prepare('INSERT INTO auto_contas (user_id, account, network, ia) VALUES (?, ?, ?, 1)').run(uid, a.ext_id, a.network); })();
  return ver(uid);
}
function salvarRegra(uid, x) {
  const cur = x.id ? sql.prepare('SELECT * FROM auto_regras WHERE user_id = ? AND id = ?').get(uid, Number(x.id)) : null;
  if (x.id && !cur) throw new Error('Resposta automática não encontrada');
  if (x.apagar) { sql.prepare('DELETE FROM auto_feitas WHERE regra = ?').run(cur.id); sql.prepare('DELETE FROM auto_regras WHERE id = ?').run(cur.id); return ver(uid); }
  const v = { account: cur?.account, tipo: cur?.tipo, nome: '', palavras: '', post: '', texto: '', publica: '', produto: null, ativa: 0, ...cur };
  const de = { conta: 'account', tipo: 'tipo', nome: 'nome', palavras: 'palavras', post: 'post', texto: 'texto', publica: 'publica' };
  for (const [pt, col] of Object.entries(de)) if (x[pt] !== undefined) v[col] = String(x[pt] ?? '').trim();
  if (x.produto !== undefined) v.produto = atend.product(uid, Number(x.produto))?.id || null;
  if (x.ativa !== undefined) v.ativa = x.ativa ? 1 : 0;
  const a = conta(uid, v.account);
  if (!a) throw new Error('Escolha a conta');
  if (!Object.hasOwn(TIPOS, v.tipo)) throw new Error('Escolha quando a resposta sai');
  if (!v.texto) throw new Error('Escreva a mensagem');
  if (v.texto.length > 900) throw new Error('A mensagem pode ter até 900 letras');
  if (v.publica.length > 300) throw new Error('A resposta no comentário pode ter até 300 letras');
  if (v.tipo === 'palavra' && !v.palavras.split(',').some(norm)) throw new Error('Diga qual palavra a pessoa manda');
  if (v.post && !/^[\d_]{5,60}$/.test(v.post)) throw new Error('Publicação inválida');
  v.palavras = v.palavras.slice(0, 300); v.nome = (v.nome || TIPOS[v.tipo]).slice(0, 60);
  if (v.tipo !== 'comentario') { v.post = ''; v.publica = ''; }
  // Ligou agora: vale só para quem comentar ou escrever daqui em diante.
  const desde = v.ativa ? (cur?.ativa ? cur.desde : agora()) : 0;
  const cols = [v.account, v.tipo, v.nome, v.palavras, v.post, v.texto, v.publica, v.produto, v.ativa, desde];
  if (cur) sql.prepare('UPDATE auto_regras SET account = ?, tipo = ?, nome = ?, palavras = ?, post = ?, texto = ?, publica = ?, produto = ?, ativa = ?, desde = ? WHERE id = ?').run(...cols, cur.id);
  else sql.prepare('INSERT INTO auto_regras (account, tipo, nome, palavras, post, texto, publica, produto, ativa, desde, user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(...cols, uid);
  return ver(uid);
}
async function publicacoes(uid, ext) {
  const a = conta(uid, ext);
  if (!a) throw new Error('Conta não encontrada');
  const ig = a.network === 'instagram';
  const r = await social.graph(ig ? `/${a.ext_id}/media` : `/${a.ext_id}/posts`, { token: a.token, params: { fields: ig ? 'id,caption,timestamp' : 'id,message,created_time', limit: '25' } });
  return (r.data || []).map((p) => ({ id: p.id, texto: String(p.caption || p.message || 'Sem legenda').replace(/\s+/g, ' ').slice(0, 70), ts: Math.floor(Date.parse(p.timestamp || p.created_time) / 1000) }));
}
// O acesso da conta tem as permissões? Só consulta; nada é enviado.
async function permissoes(uid, ext) {
  const a = conta(uid, ext), app = social.getApp(uid);
  if (!a) throw new Error('Conta não encontrada');
  const ver1 = (t) => social.graph('/debug_token', { params: { input_token: a.token, access_token: t } });
  const d = (await ver1(`${app.app_id}|${app.app_secret}`).catch(() => ver1(a.token))).data || {};
  const tem = new Set(d.scopes || []), precisa = a.network === 'instagram' ? { instagram_manage_messages: 'mensagens do Instagram', instagram_manage_comments: 'comentários do Instagram' } : { pages_messaging: 'mensagens da Página', pages_read_user_content: 'comentários da Página' };
  return { faltam: Object.entries(precisa).filter(([p]) => !tem.has(p)).map(([, n]) => n) };
}
// Situação de uma conversa, para a lista de mensagens.
const situacao = (uid) => new Map(sql.prepare('SELECT * FROM auto_convs WHERE user_id = ?').all(uid).map((c) => [c.thread, c]));

module.exports = { ver, escolherContas, salvarRegra, publicacoes, permissoes, situacao, iaLigada, registrar, rodada, iniciar, TIPOS };
