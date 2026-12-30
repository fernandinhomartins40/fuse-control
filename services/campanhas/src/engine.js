// Motor de envio: roda no servidor a cada 15 s, com a página aberta ou não.
// 1) Agendamentos (grupos/pessoas em dia e hora marcados) têm prioridade.
// 2) Campanhas: poucas mensagens por dia, espalhadas nos períodos permitidos, com aquecimento,
//    intervalo mínimo entre envios e reação a cada tipo de erro (pausa quando o WhatsApp barra).
const fs = require('fs');
const path = require('path');
const db = require('./db');
const store = require('./store');
const wa = require('./whatsapp');
const numeros = require('./numeros');
const { renderText, missingVar } = require('./template');
const posts = require('./posts');
const media = require('./media');
const social = require('./social');
const ritmo = require('./ritmo');
// Enquete do envio: vem como texto JSON do banco ou já lida (posts.list).
const pollOf = (v) => (typeof v === 'string' && v ? JSON.parse(v) : v || null);
const nativo = require('./nativo');

// Ação programada no grupo (abrir/fechar, travar, nome, descrição, mensagens temporárias). Precisa ser admin.
async function groupAction(client, chat, g) {
  if (g.name) await client.action('group_subject', { chat, name: g.name });
  if (g.description !== undefined) await client.action('group_description', { chat, description: g.description });
  if (g.closed !== undefined || g.locked !== undefined || g.ephemeral !== undefined) await client.action('group_settings', { chat, closed: g.closed, locked: g.locked, ephemeral: g.ephemeral });
}
// Envia (mensagens + ação no grupo) e guarda a enquete para contar os votos.
async function sendWith(userId, client, args, { postId, chatName } = {}) {
  const x = args.extras || {};
  const hasMessage = String(args.template || '').trim() || args.files?.length || args.imagePath || args.poll || x.location || x.contact || x.event;
  const r = hasMessage ? await client.sendMessage(args) : { text: '', to: args.chatId, ids: [] };
  if (x.group) await groupAction(client, args.chatId, x.group);
  if (r.poll && args.poll) nativo.savePoll(userId, r.poll, args.poll, { chat: r.to, chatName, postId });
  return r;
}

const TICK_MS = 15000;
const randInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
const minutesOf = (d) => d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
const at = (d, minutes) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime() + minutes * 60000; };
const clock = (ms) => new Date(ms).toLocaleString('pt-BR', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
// Hoje: "hoje às 19:35"; outro dia: "qui., 09:12".
const when = (ms) => (new Date(ms).toDateString() === new Date().toDateString() ? 'hoje às ' + new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : clock(ms));

// Limite do dia pelo Ritmo Inteligente (plano por data, aquecimento ou fixo; reduzido depois de bloqueio).
const effectiveLimit = (cfg, now = new Date()) => ritmo.limitFor(cfg, dayKey(now)).limit;

// Cota acumulada até o fim de cada período: o que sobra de manhã passa para a tarde.
function windowPlan(cfg, limit) {
  const total = cfg.windows.reduce((a, w) => a + w.share, 0) || 1;
  let acc = 0;
  const plan = cfg.windows.map((w) => { acc += w.share; return { ...w, cum: Math.round((limit * acc) / total) }; });
  return plan.map((w, i) => ({ ...w, quota: w.cum - (i ? plan[i - 1].cum : 0) }));
}

// Próximo momento em que algum período com cota abre (hoje ou nos próximos dias permitidos).
function nextOpening(cfg, now, sentToday, plan) {
  for (let d = 0; d < 8; d++) {
    const day = new Date(now);
    day.setDate(day.getDate() + d);
    if (!cfg.days.includes(String(day.getDay()))) continue;
    for (const w of d === 0 ? plan : windowPlan(cfg, effectiveLimit(cfg, day))) {
      if (at(day, hm(w.end)) <= now.getTime()) continue;
      if (w.cum <= (d === 0 ? sentToday : 0)) continue;
      return Math.max(at(day, hm(w.start)), now.getTime());
    }
  }
  return null;
}

// Pode mandar mensagem de campanha agora?
function slot(cfg, now, sentToday) {
  const limit = effectiveLimit(cfg, now);
  const plan = windowPlan(cfg, limit);
  const m = minutesOf(now);
  const window = cfg.days.includes(String(now.getDay())) ? plan.find((w) => hm(w.start) <= m && m < hm(w.end)) || null : null;
  if (window && sentToday < window.cum && sentToday < limit) {
    return { limit, plan, window, canSend: true, remaining: window.cum - sentToday, windowEnd: at(now, hm(window.end)) };
  }
  return { limit, plan, window, canSend: false, nextOpen: nextOpening(cfg, now, sentToday, plan) };
}

// Espera até a próxima mensagem: espalha o que falta do período até o fim dele, com sorteio, nunca abaixo do mínimo.
// pool: com vários WhatsApps conectados, o mínimo entre duas mensagens se divide (cada um tem o seu próprio intervalo).
function gapAfterSend(cfg, s, nowMs, pool = 1) {
  const min = Math.max(20000, (cfg.minGap * 1000) / pool);
  if (!s.canSend) return null;
  const even = (s.windowEnd - nowMs) / s.remaining;
  return Math.max(min, Math.round(even * (0.55 + Math.random() * 0.75)));
}

const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
// Pedido de saída: mensagem curta (até 4 palavras) com uma palavra-chave, ou frase-chave com mais de uma palavra.
function isOptOut(body, words) {
  const text = norm(body);
  if (!text) return false;
  const list = String(words || '').split(',').map(norm).filter(Boolean);
  const tokens = text.split(' ');
  return list.some((w) => (w.includes(' ') ? (' ' + text + ' ').includes(' ' + w + ' ') : tokens.length <= 4 && tokens.includes(w)));
}

// Mídias da biblioteca (ids "3,7") no formato que o WhatsApp recebe.
function libraryFiles(userId, ids) {
  return String(ids || '').split(',').filter(Boolean).map((id) => media.get(userId, Number(id))).filter(Boolean)
    .map((m) => ({ path: media.fullPath(userId, m), kind: m.kind, mime: m.mime, name: m.name }))
    .filter((x) => fs.existsSync(x.path));
}

function imagePath(userId, file) {
  if (!file) return null;
  const full = path.join(db.DATA_DIR, 'uploads', String(userId), path.basename(file));
  return fs.existsSync(full) ? full : null;
}

// ---- Estado em memória por usuário ----
const states = new Map();
function state(userId) {
  let s = states.get(userId);
  if (!s) states.set(userId, (s = { working: false, nextAt: null, numNext: {}, fails: {}, sched: new Map(), postRetry: new Map(), memberOf: new Map(), postNext: {}, postSame: {}, groups: null, lastForce: {}, warned: {} }));
  return s;
}
// Avisa uma vez por motivo (até o motivo mudar), para o histórico não encher de repetição.
function warnOnce(userId, st, key, level, message) {
  if (st.warned[key]) return;
  st.warned[key] = true;
  store.event(userId, level, message);
}

function dailyRollover(userId, cfg, now) {
  const today = dayKey(now);
  if (cfg.warmupDay === today) return cfg;
  const nums = ritmo.inUse(cfg);
  if (cfg.warmupDay && nums.length) {
    // Cada WhatsApp sobe sozinho: só depois de um dia em que usou pelo menos metade do limite, sem problema.
    const sent = store.sentByNumber(userId, cfg.warmupDay);
    for (const [key, n] of nums) {
      const used = (sent[key] || 0) >= Math.max(1, Math.floor(n.level / 2));
      const barred = (n.strikes || []).some((t) => dayKey(new Date(t)) === cfg.warmupDay);
      if (n.level < cfg.dailyLimit && used && !barred && ritmo.health(userId, cfg, key).color === 'green') {
        n.level = Math.min(cfg.dailyLimit, n.level + cfg.warmupStep);
        store.event(userId, 'info', `Aquecimento: o ${numeros.LABEL[n.slot]} passa a mandar até ${n.level} mensagens de campanha por dia.`);
      }
      if (n.level >= cfg.dailyLimit) n.mature = true;
      if (n.slot === '1') cfg.warmupLevel = n.level;
    }
  } else if (cfg.warmupDay && cfg.warmup && cfg.warmupLevel < cfg.dailyLimit) {
    const prevSent = store.sentOn(userId, cfg.warmupDay);
    if (prevSent >= cfg.warmupLevel && cfg.lastRestrictedDay !== cfg.warmupDay) {
      cfg.warmupLevel = Math.min(cfg.dailyLimit, cfg.warmupLevel + cfg.warmupStep);
      store.event(userId, 'info', `Aquecimento: a partir de hoje, até ${cfg.warmupLevel} mensagens de campanha por dia.`);
    }
  }
  const first = !cfg.warmupDay;
  cfg.warmupDay = today;
  for (const d of Object.keys(cfg.limitPlan || {})) if (d < today) delete cfg.limitPlan[d];
  store.saveConfig(userId, cfg);
  if (!first && cfg.autoOn && cfg.days.includes(String(now.getDay()))) {
    const ativas = db.raw.prepare(`SELECT k.name, COUNT(i.id) AS n FROM campaigns k JOIN campaign_items i ON i.campaign_id = k.id AND i.status = 'pending'
      WHERE k.user_id = ? AND k.status = 'active' GROUP BY k.id ORDER BY k.id`).all(userId);
    if (ativas.length) {
      const l = ritmo.limitFor(cfg, today);
      store.event(userId, 'info', `Novo dia: hoje até ${l.limit} mensagens de campanha (${l.source}). Continuam: ${ativas.map((k) => `"${k.name}" (${k.n} na fila)`).join(', ')}.`);
    }
  }
  return cfg;
}

async function keepAlive(userId, st) {
  const list = numeros.active(userId);
  for (const { slot, label, client: c } of list) {
    // Sem QR Code lido não adianta abrir: espera alguém na tela.
    if (!c.paired) {
      warnOnce(userId, st, 'qr' + slot, 'error', list.length > 1 ? `O ${label} está desconectado. Leia o QR Code de novo para ele voltar a enviar.` : 'O WhatsApp foi desconectado. Leia o QR Code de novo para os envios continuarem.');
      continue;
    }
    const force = c.state === 'error' && Date.now() - (st.lastForce[slot] || 0) > 15 * 60000;
    if (force) st.lastForce[slot] = Date.now();
    await wa.ensureStarted(numeros.key(userId, slot), { force });
    c.lastSeen = Date.now(); // com automação ligada o WhatsApp fica aberto
    if (c.state === 'ready') { st.warned['qr' + slot] = false; st.warned.offline = false; }
  }
  return wa.get(userId);
}

// ---- Agendamentos ----
function scheduleDue(s, now, today, st) {
  if (!s.active || s.last_run_date === today || !s.days.includes(String(now.getDay()))) return false;
  if (minutesOf(now) < hm(s.time)) return false;
  const retry = st.sched.get(s.id);
  return !(retry && retry.day === today && Date.now() < retry.at);
}

async function runSchedule(userId, s, now, st, { manual = false } = {}) {
  const today = dayKey(now);
  const from = await senderFor(userId, st, s.target);
  const client = from?.client || { state: 'stopped' };
  if (!manual && minutesOf(now) - hm(s.time) > 120) {
    store.markScheduleRun(s.id, today);
    store.event(userId, 'warn', `"${s.name}" não saiu às ${s.time} (WhatsApp ou servidor fora do ar nesse horário). Ficou para o próximo dia.`);
    return;
  }
  if (client.state !== 'ready') {
    if (manual) throw new Error('Conecte o WhatsApp antes de enviar');
    return warnOnce(userId, st, 'offline', 'error', `"${s.name}" está na hora, mas o WhatsApp não está conectado. Ele sai assim que conectar (até 2 h de atraso).`);
  }
  const content = store.nextScheduleContent(s);
  if (!content) {
    if (manual) throw new Error('Este agendamento não tem conteúdo para enviar');
    store.markScheduleRun(s.id, today);
    store.event(userId, 'error', `"${s.name}" não saiu às ${s.time}: os conteúdos acabaram. Cadastre mais.`);
    return;
  }
  const isGroup = s.target.endsWith('@g.us');
  const contact = isGroup ? null : store.contactByPhone(userId, s.target);
  const image = imagePath(userId, content.image);
  const files = content.media_id ? libraryFiles(userId, String(content.media_id)) : [];
  try {
    const r = await sendWith(userId, client, {
      chatId: isGroup ? s.target : undefined,
      phone: isGroup ? undefined : s.target,
      template: content.text,
      listName: contact?.name || null,
      imagePath: image,
      files,
      imageFirst: false,
      poll: pollOf(content.poll),
      extras: nativo.fromJson(content.extras),
    }, { chatName: s.target_name });
    if (s.mode !== 'fixed') store.markScheduleContentUsed(content.id);
    if (!manual) store.markScheduleRun(s.id, today);
    st.sched.delete(s.id);
    store.logSend(userId, { kind: 'schedule', scheduleId: s.id, contactId: contact?.id, target: s.target, status: 'sent', message: r.text, image: content.image });
    store.event(userId, 'ok', `"${s.name}" enviado para ${s.target_name || s.target}${manual ? ' (envio manual)' : ''}.`);
    const left = store.getSchedule(userId, s.id);
    if (s.mode === 'sequence' && left && left.unused <= 2) {
      store.event(userId, 'warn', left.unused ? `"${s.name}": restam só ${left.unused} conteúdo(s). Cadastre os próximos.` : `"${s.name}": acabaram os conteúdos. Cadastre os próximos.`);
    }
  } catch (err) {
    store.logSend(userId, { kind: 'schedule', scheduleId: s.id, contactId: contact?.id, target: s.target, status: 'failed', image: content.image, error: err.message });
    if (manual) throw err;
    const retry = st.sched.get(s.id);
    const count = retry?.day === today ? retry.count + 1 : 1;
    if (count >= 3) {
      store.markScheduleRun(s.id, today);
      st.sched.delete(s.id);
      store.event(userId, 'error', `"${s.name}" falhou 3 vezes hoje e foi deixado para o próximo dia: ${err.message}`);
    } else {
      st.sched.set(s.id, { day: today, count, at: Date.now() + 3 * 60000 });
      store.event(userId, 'warn', `"${s.name}" falhou (${err.message}). Tento de novo em 3 minutos.`);
    }
  }
}

// ---- Envios programados por data ----
async function groupsCached(userId, st, client) {
  if (!st.groups || Date.now() - st.groups.at > 30 * 60000) st.groups = { at: Date.now(), list: await client.listGroups() };
  return st.groups.list;
}

// Quem envia para este destino: { slot, client } ou null. Sem número protegido, é sempre o WhatsApp 1.
// Com proteção, um número conectado que participa do grupo, o fixado para o grupo ou, sem fixo, um sorteado pelo id (se ele cair, outro assume).
async function senderFor(userId, st, target) {
  const main = wa.get(userId);
  if (!numeros.isProtected(userId, main)) return { slot: '1', client: main };
  const free = numeros.ready(userId).filter((n) => !numeros.isProtected(userId, n.client));
  if (!String(target || '').endsWith('@g.us')) return free[0] || null;
  const inside = [];
  for (const n of free) {
    const k = keyOf(n);
    let c = st.memberOf.get(k);
    // Relê a cada 30 min, sem insistir: consulta repetida também chama a atenção do WhatsApp.
    if (!c || Date.now() - c.at > 30 * 60000) {
      const list = await n.client.listGroups().catch(() => null);
      if (list) st.memberOf.set(k, (c = { at: Date.now(), ids: new Set(list.map((g) => g.id)) }));
    }
    if (c?.ids.has(target)) inside.push(n);
  }
  // Grupo com número fixo espera por ele: outro assumir de repente dobraria o volume de quem ficou.
  const fixed = numeros.fixedGroups(userId)[target];
  if (fixed) return inside.find((n) => n.client.me === fixed) || null;
  if (!inside.length) return null;
  const sum = [...target].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 0);
  return inside[sum % inside.length];
}

// manual: botão "Enviar agora" — manda na hora, sem limite de atraso, e devolve o erro para a tela.
async function runPost(userId, p, st, { manual = false } = {}) {
  const label = `Programado de ${p.send_at.slice(8, 10)}/${p.send_at.slice(5, 7)} ${p.send_at.slice(11)} para ${p.target_name || p.target}`;
  if (social.isSocial(p.target)) return runSocial(userId, p, st, label, manual);
  const from = await senderFor(userId, st, p.target);
  const client = from?.client;
  const fail = (msg) => {
    posts.markFailed(p.id, msg);
    st.postRetry.delete(p.id);
    store.event(userId, 'error', `${label} não saiu: ${msg}`);
    if (manual) throw new Error(msg);
  };
  if (!manual && Date.now() - posts.parseWhen(p.send_at).getTime() > 6 * 3600000) return fail('passou mais de 6 h do horário (WhatsApp ou servidor fora do ar).');
  if (!client) {
    const msg = 'nenhum WhatsApp de envio conectado participa deste grupo';
    if (manual) throw new Error(`Não dá para enviar: ${msg}`);
    return warnOnce(userId, st, 'semnumero', 'error', `${label} está na hora, mas ${msg}. Ele sai assim que um entrar (até 6 h de atraso).`);
  }
  if (client.state !== 'ready' && manual) throw new Error('Conecte o WhatsApp antes de enviar');
  if (client.state !== 'ready') return warnOnce(userId, st, 'offline', 'error', `${label} está na hora, mas o WhatsApp não está conectado. Ele sai assim que conectar (até 6 h de atraso).`);
  let target = p.target;
  if (!target) {
    const g = posts.findGroup(await groupsCached(userId, st, wa.get(userId)).catch(() => null), p.target_name);
    if (!g) return fail(`não achei o grupo "${p.target_name}" no WhatsApp.`);
    posts.setTarget(p.id, g.id, g.name);
    return runPost(userId, { ...p, target: g.id, target_name: g.name }, st, { manual }); // agora com o número que está no grupo
  }
  if (target === 'nl:?') {
    const c = posts.findChannel(await client.action('channels', {}).catch(() => null), p.target_name);
    if (!c) return fail(`não achei o canal "${p.target_name}" neste WhatsApp.`);
    posts.setTarget(p.id, `nl:${c.id}`, c.name);
    target = `nl:${c.id}`;
  }
  const files = [];
  for (const id of p.media_ids ? p.media_ids.split(',') : []) {
    const m = media.get(userId, Number(id));
    const full = m && media.fullPath(userId, m);
    if (!m || !fs.existsSync(full)) return fail(`a mídia #${id} foi apagada da biblioteca.`);
    files.push({ path: full, kind: m.kind, mime: m.mime, name: m.name });
  }
  const isStatus = target === 'st:status';
  const chatId = target.startsWith('nl:') ? target.slice(3) : target;
  const isGroup = chatId.endsWith('@g.us') || chatId.endsWith('@newsletter');
  const contact = isGroup || isStatus ? null : store.contactByPhone(userId, target);
  try {
    const r = isStatus
      ? await client.postStatus({ text: renderText(p.text, null), files })
      : await sendWith(userId, client, { chatId: isGroup ? chatId : undefined, phone: isGroup ? undefined : target, template: p.text, listName: contact?.name || p.target_name, files, imageFirst: !!p.media_first, poll: pollOf(p.poll), extras: nativo.fromJson(p.extras) }, { postId: p.id, chatName: p.target_name });
    posts.markSent(p.id, null, r.ids, from.slot);
    st.postRetry.delete(p.id);
    st.warned.semnumero = false;
    // Ritmo de gente: o mesmo número espera um tempo sorteado antes do próximo grupo.
    // Só em grupos (modo cuidadoso): 5 a 10 min entre grupos; no mesmo grupo (questão e enquete), o intervalo curto.
    st.postSame[from.slot] = { target, at: Date.now() + randInt(45, 130) * 1000 };
    st.postNext[from.slot] = numeros.groupsOnly(userId) ? Date.now() + randInt(300, 600) * 1000 : st.postSame[from.slot].at;
    store.logSend(userId, { kind: 'post', contactId: contact?.id, target, status: 'sent', message: r.text });
    store.event(userId, 'ok', `${label}: enviado${manual ? ' agora (adiantado)' : ''}.`);
  } catch (err) {
    store.logSend(userId, { kind: 'post', contactId: contact?.id, target, status: 'failed', error: err.message });
    if (err.code === 'barrado') return fail(err.message);
    if (err.code === 'no_whatsapp') return fail('o número não tem WhatsApp.');
    if (err.code === 'restricted') return fail('o WhatsApp está impedindo este número de iniciar conversas novas (463).');
    if (manual) throw err; // na tela: mostra o erro; o envio continua programado
    if (err.precheck) return; // desconectou/ocupado: tenta no próximo ciclo
    const retry = st.postRetry.get(p.id);
    const count = (retry?.count || 0) + 1;
    if (count >= 3) return fail(`falhou 3 vezes (${err.message}).`);
    st.postRetry.set(p.id, { count, at: Date.now() + 2 * 60000 });
    store.event(userId, 'warn', `${label} falhou (${err.message}). Tento de novo em 2 minutos.`);
  }
}

// Post no Instagram/Facebook: não depende do WhatsApp.
async function runSocial(userId, p, st, label, manual) {
  const fail = (msg) => {
    posts.markFailed(p.id, msg);
    st.postRetry.delete(p.id);
    store.event(userId, 'error', `${label} não saiu: ${msg}`);
    if (manual) throw new Error(msg);
  };
  if (!manual && Date.now() - posts.parseWhen(p.send_at).getTime() > 6 * 3600000) return fail('passou mais de 6 h do horário (servidor fora do ar).');
  try {
    const r = await social.publish(userId, p);
    posts.markSent(p.id, r.url);
    st.postRetry.delete(p.id);
    store.event(userId, 'ok', `${label}: publicado${manual ? ' agora (adiantado)' : ''}.`);
  } catch (err) {
    if (err.final) return fail(err.message);
    if (manual) throw err;
    const count = (st.postRetry.get(p.id)?.count || 0) + 1;
    if (count >= 3) return fail(`falhou 3 vezes (${err.message}).`);
    st.postRetry.set(p.id, { count, at: Date.now() + 5 * 60000 });
    store.event(userId, 'warn', `${label} falhou (${err.message}). Tento de novo em 5 minutos.`);
  }
}

// ---- Campanhas ----
// Próxima mensagem: campanhas na ordem do Ritmo Inteligente (a que recebeu menos hoje pelo peso primeiro);
// dentro dela, quem já conversa com um dos números vai antes (mais seguro e com mais chance de resposta).
const keyOf = (n) => n.client.me || n.slot;
// Guarda quais telefones estão em uso. Telefone novo começa do zero; o primeiro de todos herda o limite que a conta já tinha.
function syncNumbers(userId, cfg) {
  const senders = numeros.senders(userId);
  const before = JSON.stringify(cfg.nums || {});
  const nums = (cfg.nums = JSON.parse(before));
  const inherit = effectiveLimit(cfg);
  for (const n of numeros.ready(userId)) {
    const key = keyOf(n);
    for (const [k, x] of Object.entries(nums)) if (k !== key && x.slot === n.slot) x.slot = null;
    if (!nums[key]) {
      const first = n.slot === '1' && !Object.keys(nums).length;
      nums[key] = { level: first ? inherit : Math.min(ritmo.NEW_CHIP, cfg.dailyLimit), mature: first, strikes: [], until: 0 };
      if (first) store.adoptHistory(userId, key);
    }
    nums[key].slot = n.slot;
    if (numeros.isProtected(userId, n.client)) nums[key].max = ritmo.PROTECTED_MAX;
    else delete nums[key].max;
  }
  for (const x of Object.values(nums)) if (x.slot && !senders.some((n) => n.slot === x.slot)) x.slot = null;
  if (JSON.stringify(nums) !== before) store.saveConfig(userId, cfg);
  return cfg;
}
// WhatsApps conectados e fora de descanso, cada um com a sua parte do dia (cap): quem está mais longe dela vai primeiro,
// os saudáveis antes. A parte de quem parou não passa para os outros.
function freeNumbers(userId, cfg, now = new Date()) {
  const sent = store.sentByNumber(userId, dayKey(now));
  const share = ritmo.shares(cfg, dayKey(now));
  return numeros.ready(userId).map((n) => ({ ...n, key: keyOf(n) }))
    .filter((n) => !(cfg.nums?.[n.key]?.until > Date.now()))
    .map((n) => {
      const cap = share[n.key] || 0;
      const used = sent[n.key] || 0;
      return { ...n, cap, sent: used, order: used / (cap || 1) + (ritmo.health(userId, cfg, n.key).color === 'green' ? 0 : 0.5) };
    }).sort((a, b) => a.order - b.order);
}
// Quem já fala com um dos WhatsApps continua com ele: se ele não puder agora, a pessoa espera (null).
// O protegido tem teto baixo: com ele ocupado, ninguém espera, outro número manda.
async function numberFor(userId, item, free) {
  const pool = numeros.ready(userId).map((n) => ({ ...n, key: keyOf(n) }));
  const helper = (k) => pool.some((n) => n.key === k && numeros.isProtected(userId, n.client));
  const others = () => free.find((n) => !helper(n.key)) || free[0];
  const last = store.lastNumberTo(userId, item.contact_id);
  if (last && pool.some((n) => n.key === last)) return free.find((n) => n.key === last) || (helper(last) ? others() : null);
  const talks = [];
  for (const n of pool) if ((await n.client.chatsWith([item.phone])).length) talks.push(n.key);
  return talks.length ? free.find((n) => talks.includes(n.key)) || (talks.every(helper) ? others() : null) : free[0];
}

// Quando um número barrado pode voltar: no próximo período do dia seguinte, ou em 3 dias se for a segunda vez.
function reopenAt(cfg, level, strikes) {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(0, 0, 0, 0);
  const reopen = nextOpening(cfg, tomorrow, 0, windowPlan(cfg, level)) || tomorrow.getTime();
  return strikes >= 2 ? Math.max(Date.now() + 3 * 86400000, reopen) : reopen;
}
const recentStrikes = ritmo.recentStrikes;

// Um número foi barrado: ele descansa e volta com metade do limite. Dois números em 3 dias: para tudo.
// Devolve 'rested' (os outros seguem), 'restricted' (tudo pausado) ou null (era o único: quem chama pausa a conta).
function strikeNumber(userId, cfg, key, slotId) {
  const n = cfg.nums?.[key];
  if (!n) return null;
  n.level = Math.max(3, Math.floor(ritmo.numberLimit(cfg, n) / 2));
  n.mature = false;
  n.strikes = recentStrikes(n.strikes).concat(Date.now());
  n.until = reopenAt(cfg, effectiveLimit(cfg), n.strikes.length);
  store.saveConfig(userId, cfg);
  if (Object.values(cfg.nums).filter((x) => recentStrikes(x.strikes).length).length >= 2) {
    pause(userId, cfg, 3 * 86400000, 'O WhatsApp barrou dois números seus em menos de 3 dias: parei tudo por segurança.');
    return 'restricted';
  }
  if (!freeNumbers(userId, cfg).length) return null;
  store.event(userId, 'error', `O WhatsApp barrou o ${numeros.LABEL[slotId]}. Ele descansa até ${clock(n.until)} e volta com ${n.level} por dia; os outros seguem, cada um com a sua parte.`);
  return 'rested';
}
wa.onBan = (clientKey) => {
  const userId = numeros.ownerOf(clientKey);
  const slotId = Object.keys(numeros.LABEL).find((x) => String(numeros.key(userId, x)) === clientKey);
  const cfg = store.getConfig(userId);
  const key = Object.keys(cfg.nums || {}).find((k) => cfg.nums[k].slot === slotId);
  if (key && !strikeNumber(userId, cfg, key, slotId)) pause(userId, cfg, 86400000, 'O WhatsApp suspendeu o seu número por um tempo.');
};

// Devolve { item, numero } do próximo envio, ou null se ninguém pode receber agora.
async function pickItem(userId, cfg, free) {
  const atend = require('./atendimento');
  for (const k of ritmo.campaignOrder(userId, cfg)) {
    // Quem responde é a IA: sem ela funcionando, ninguém recebe (a pessoa ficaria falando sozinha).
    if (k.ia_product && !(await atend.pronta(userId))) {
      warnOnce(userId, state(userId), 'ia', 'error', `Campanha "${k.name}" esperando: a IA que responde não está funcionando. Confira a chave em Atendimento.`);
      continue;
    }
    if (k.ia_product) state(userId).warned.ia = false;
    const livres = k.numero ? free.filter((n) => n.key === k.numero) : free;
    if (!livres.length) continue;
    const list = store.candidates(userId, cfg.cooldownDays, 100, k.id);
    const cold = list.filter((i) => !i.warm).slice(0, 10).map((i) => i.phone);
    const warm = new Set();
    for (const n of numeros.ready(userId)) for (const p of await n.client.chatsWith(cold)) warm.add(p);
    if (warm.size) store.markWarm(userId, [...warm]);
    const hot = (i) => i.warm || warm.has(i.phone);
    for (const item of [...list.filter(hot), ...list.filter((i) => !hot(i))]) {
      const numero = await numberFor(userId, item, livres);
      if (numero) return { item, numero };
    }
  }
  return null;
}

function pause(userId, cfg, ms, reason) {
  cfg.pauseUntil = Date.now() + ms;
  cfg.pauseReason = reason;
  store.saveConfig(userId, cfg);
  store.event(userId, 'error', `${reason} Envio de campanhas pausado até ${clock(cfg.pauseUntil)}.`);
}

// Envia um item de campanha e reage ao resultado. Devolve o tipo do resultado.
async function sendItem(userId, item, cfg, st, { manual = false, numero = null } = {}) {
  const client = numero?.client || wa.get(userId);
  const slotId = numero?.slot || '1';
  const key = numero?.key || null;
  const vars = item.vars ? JSON.parse(item.vars) : null;
  const falta = missingVar(renderText(item.text, item.name, new Date(), vars));
  if (falta) {
    store.markItemFailed(userId, item, `Falta o valor de {${falta}} para esta pessoa`, { numero: key });
    if (manual) throw new Error(`Falta o valor de {${falta}} para esta pessoa`);
    return 'no_whatsapp'; // não é problema do número: segue para a próxima pessoa
  }
  try {
    const r = await client.sendMessage({
      phone: item.phone,
      vars,
      template: item.text,
      listName: item.name,
      imagePath: imagePath(userId, item.image),
      files: libraryFiles(userId, item.media_ids),
      imageFirst: !!item.image_first,
      // Opções nativas da campanha (voz, visualização única, prévia de link, localização, contato...).
      extras: nativo.fromJson(store.getCampaign(userId, item.campaign_id)?.extras),
    });
    store.markItemSent(userId, item, r.text, key);
    st.fails[key] = 0;
    return 'sent';
  } catch (err) {
    if (err.code === 'no_whatsapp') {
      store.markNoWhatsapp(userId, item.contact_id);
      store.markItemFailed(userId, item, 'Número sem WhatsApp', { numero: key });
      return 'no_whatsapp';
    }
    if (err.code === 'restricted') {
      const now = new Date();
      const before = effectiveLimit(cfg);
      const outcome = strikeNumber(userId, cfg, key, slotId);
      if (outcome) {
        if (manual) throw err;
        return outcome;
      }
      const strikes = recentStrikes(cfg.strikes).concat(Date.now());
      cfg.strikes = strikes;
      cfg.lastRestrictedDay = dayKey(now);
      cfg.warmup = true;
      cfg.warmupLevel = Math.max(3, Math.floor(before / 2));
      const ms = reopenAt(cfg, cfg.warmupLevel, strikes.length) - Date.now();
      pause(userId, cfg, ms, `O WhatsApp barrou conversas novas (código 463)${strikes.length >= 2 ? ' pela segunda vez em 3 dias' : ''}. Limite diário reduzido para ${cfg.warmupLevel}.`);
      if (manual) throw err;
      return 'restricted';
    }
    if (err.precheck) {
      if (manual) throw err;
      return 'not_ready';
    }
    const final = item.attempts + 1 >= 3;
    store.markItemFailed(userId, item, err.message, { final, retryAt: Date.now() + 30 * 60000, numero: key });
    if (manual) throw err;
    st.fails[key] = (st.fails[key] || 0) + 1;
    if (st.fails[key] >= 3) {
      st.fails[key] = 0;
      // Há outro WhatsApp em condições: só este descansa.
      if (cfg.nums?.[key] && freeNumbers(userId, cfg).some((n) => n.key !== key)) {
        Object.assign(cfg.nums[key], { until: Date.now() + 2 * 3600000, level: Math.max(3, Math.floor(ritmo.numberLimit(cfg, cfg.nums[key]) / 2)), mature: false });
        store.saveConfig(userId, cfg);
        store.event(userId, 'error', `3 envios seguidos falharam no ${numeros.LABEL[slotId]}. Ele descansa 2 horas e volta com metade do limite.`);
        return 'rested';
      }
      pause(userId, cfg, 2 * 3600000, '3 envios seguidos falharam.');
    }
    return 'failed';
  }
}

async function tick(userId) {
  const st = state(userId);
  if (st.working) return;
  st.working = true;
  try {
    let cfg = store.getConfig(userId);
    const now = new Date();
    const today = dayKey(now);
    cfg = dailyRollover(userId, cfg, now);
    const schedules = store.listSchedules(userId).filter((s) => s.active);
    if (!cfg.autoOn && !schedules.length && !posts.pendingCount(userId)) { st.nextAt = null; return; }
    const client = await keepAlive(userId, st);
    cfg = syncNumbers(userId, cfg);

    const due = schedules.find((s) => scheduleDue(s, now, today, st));
    if (due) return await runSchedule(userId, due, now, st);
    // Posts das redes não esperam o WhatsApp: com ele desconectado, passam na frente.
    let stuck = null;
    for (const p of posts.dueList(userId, 200)) {
      if (st.postRetry.get(p.id)?.at > Date.now()) continue;
      if (!social.isSocial(p.target)) {
        const from = await senderFor(userId, st, p.target);
        if (from?.client.state !== 'ready') { stuck ||= p; continue; }
        const same = st.postSame[from.slot];
        if ((same?.target === p.target ? same.at : st.postNext[from.slot]) > Date.now()) continue;
      }
      return await runPost(userId, p, st);
    }
    if (stuck) return await runPost(userId, stuck, st); // avisa ou, passadas 6 h, desiste

    if (!cfg.autoOn || numeros.groupsOnly(userId)) { st.nextAt = null; return; }
    if (cfg.pauseUntil > Date.now()) { st.nextAt = null; return; }
    if (cfg.pauseUntil) {
      cfg.pauseUntil = 0;
      cfg.pauseReason = null;
      store.saveConfig(userId, cfg);
      store.event(userId, 'info', 'Pausa terminou. Envio de campanhas retomado com cuidado.');
    }
    store.closeBlockedItems(userId);
    store.finishCampaigns(userId);
    const sentNow = store.sentOn(userId, today);
    const s = slot(cfg, now, sentNow);
    if (!s.canSend) {
      st.nextAt = null;
      if (sentNow >= s.limit && s.limit > 0 && st.limitNotice !== today && store.queueStats(userId, cfg.cooldownDays).ativas.length) {
        st.limitNotice = today;
        const back = s.nextOpen ? ` Continua ${clock(s.nextOpen)} com até ${effectiveLimit(cfg, new Date(s.nextOpen))}.` : '';
        store.event(userId, 'info', `Limite de hoje atingido (${sentNow} de ${s.limit} mensagens de campanha).${back}`);
      }
      return;
    }
    if (!numeros.ready(userId).length) {
      st.nextAt = null;
      return warnOnce(userId, st, 'offline', 'error', 'Hora de enviar campanhas, mas o WhatsApp não está conectado.');
    }
    // Todos já mandaram a parte do dia ou estão descansando.
    const free = freeNumbers(userId, cfg, now).filter((n) => n.sent < n.cap);
    if (!free.length) { st.nextAt = null; return; }
    // Começo de período (ou de automático): espera um pouco, sorteado, antes da primeira.
    if (!st.nextAt) { st.nextAt = Date.now() + randInt(45, 240) * 1000; return; }
    if (Date.now() < st.nextAt) return;

    // Cada WhatsApp respeita o próprio intervalo, sorteado.
    const rested = free.filter((n) => !(st.numNext[n.key] > Date.now()));
    if (!rested.length) return;
    const next1 = await pickItem(userId, cfg, rested);
    if (!next1) {
      // Quem falta já fala com um WhatsApp que está esperando a vez ou descansando.
      if (rested.length < numeros.ready(userId).length) { st.nextAt = Date.now() + 60000; return; }
      st.nextAt = null;
      return warnOnce(userId, st, 'empty', 'info', 'Nenhuma campanha ativa com pessoas para receber agora.');
    }
    st.warned.empty = false;
    const outcome = await sendItem(userId, next1.item, cfg, st, { numero: next1.numero });
    const t = Date.now();
    st.numNext[next1.numero.key] = t + Math.round(cfg.minGap * 1000 * (1 + Math.random() * 0.8));
    if (outcome === 'sent') {
      const next = slot(cfg, new Date(t), store.sentOn(userId, today));
      st.nextAt = next.canSend ? t + gapAfterSend(cfg, next, t, free.length) : null;
    } else if (outcome === 'no_whatsapp') st.nextAt = t + randInt(40, 120) * 1000;
    else if (outcome === 'not_ready') st.nextAt = t + 60000;
    else if (outcome === 'rested') st.nextAt = t + randInt(300, 600) * 1000;
    else if (outcome === 'restricted') st.nextAt = null;
    else st.nextAt = t + Math.max(cfg.minGap * 1000, randInt(120, 300) * 1000);
  } catch (err) {
    console.error(`[motor ${userId}]`, err.message);
  } finally {
    st.working = false;
  }
}

// Respostas: marca quem respondeu e tira da lista quem pediu para sair.
const REPLY_TYPES = new Set(['chat', 'image', 'video', 'ptt', 'audio', 'document', 'sticker', 'location', 'vcard']);
// Votos em enquetes: abre e guarda (resultado e ranking do quiz).
wa.onVote = (client, m) => { nativo.onVote(client, m).catch((err) => console.error('[enquete]', err.message)); };

// Mensagens que o dono manda pelo celular no número de atendimento: a IA para naquela conversa.
wa.onOutgoing = (clientKey, m) => {
  try { require('./atendimento').onOutgoing(numeros.ownerOf(clientKey), clientKey, m); } catch (err) { console.error('[atendimento]', err.message); }
};

wa.onIncoming = (clientKey, m) => {
  try {
    const userId = numeros.ownerOf(clientKey);
    const atend = require('./atendimento');
    // Número só do atendimento: quem responde é a IA (atendimento.js).
    if (atend.isAttendanceKey(userId, clientKey) && atend.onIncoming(userId, clientKey, m)) return;
    if (!REPLY_TYPES.has(m?.type)) return;
    const c = store.contactByPhone(userId, String(m.phone || ''));
    if (!c) return void atend.onIncoming(userId, clientKey, m); // outro WhatsApp em que a IA também responde
    store.registerReply(userId, c);
    const saiu = c.opted_out || isOptOut(m.body, store.getConfig(userId).optoutWords);
    if (!saiu && !atend.onCampaignReply(userId, clientKey, m, c)) atend.onIncoming(userId, clientKey, m);
    if (!c.opted_out && isOptOut(m.body, store.getConfig(userId).optoutWords)) {
      store.optOut(userId, c.id);
      store.closeBlockedItems(userId);
      store.event(userId, 'warn', `${c.name || '+' + c.phone} pediu para sair da lista. Não recebe mais campanhas.`);
    }
  } catch (err) {
    console.error('[respostas]', err.message);
  }
};

// ---- Painel ----
// Situação de cada WhatsApp da conta (tela de conexões e MCP).
function numberList(userId) {
  const cfg = store.getConfig(userId);
  const sent = store.sentByNumber(userId, dayKey(new Date()));
  const share = ritmo.shares(cfg, dayKey(new Date()));
  const list = Object.keys(numeros.LABEL).map((slot) => {
    const client = numeros.client(userId, slot);
    const key = client.me || slot;
    const until = cfg.nums?.[key]?.until;
    const h = ritmo.health(userId, cfg, key);
    return { slot, label: numeros.LABEL[slot], enabled: numeros.isOn(userId, slot), sends: slot !== 'v' || numeros.checkerSends(userId), protected: !!client.me && numeros.isProtected(userId, client), protectedSends: numeros.protectedSends(userId),
      ...client.getStatus(), sentToday: sent[key] || 0, limit: share[key] ?? null, color: h.color, why: h.why, restUntil: until > Date.now() ? until : null };
  });
  // O mesmo celular lido em dois lugares não divide nada: a tela avisa.
  for (const n of list) n.repeated = !!n.me && list.some((x) => x !== n && x.me === n.me);
  return list;
}
function dashboard(userId) {
  const cfg = store.getConfig(userId);
  const now = new Date();
  const today = dayKey(now);
  const sentToday = store.sentOn(userId, today);
  const s = slot(cfg, now, sentToday);
  const st = state(userId);
  const perWindow = db.raw.prepare(`SELECT time(created_at) AS t FROM send_log WHERE user_id = ? AND kind = 'campaign' AND status = 'sent' AND date(created_at) = ?`).all(userId, today);
  const windows = s.plan.map((w) => ({ start: w.start, end: w.end, quota: w.quota, sent: perWindow.filter((r) => r.t >= w.start && r.t < w.end).length }));
  const failedToday = db.raw.prepare(`SELECT COUNT(*) AS n FROM send_log WHERE user_id = ? AND kind = 'campaign' AND status = 'failed' AND date(created_at) = ? AND error != 'Número sem WhatsApp'`).get(userId, today).n;
  const strikes = recentStrikes(cfg.strikes).length;
  const paused = cfg.pauseUntil > Date.now();
  const health = paused ? 'red' : strikes || failedToday >= 2 ? 'yellow' : 'green';
  const pending = db.raw.prepare(`SELECT COUNT(*) AS n FROM campaign_items i JOIN campaigns k ON k.id = i.campaign_id
    WHERE k.user_id = ? AND k.status = 'active' AND i.status = 'pending'`).get(userId).n;
  const dow = String(now.getDay());
  const sentSchedules = new Set(db.raw.prepare(`SELECT DISTINCT schedule_id AS id FROM send_log WHERE user_id = ? AND kind = 'schedule' AND status = 'sent' AND date(created_at) = ?`).all(userId, today).map((r) => r.id));
  // sent: saiu hoje; skipped: dia encerrado sem envio (criado depois do horário, atraso grande ou sem conteúdo).
  const schedulesToday = store.listSchedules(userId)
    .filter((x) => x.active && x.days.includes(dow))
    .map((x) => ({ id: x.id, name: x.name, time: x.time, target: x.target_name || x.target, sent: sentSchedules.has(x.id), skipped: x.last_run_date === today && !sentSchedules.has(x.id), unused: x.unused, mode: x.mode, items: x.items }));
  return {
    autoOn: cfg.autoOn,
    health,
    healthText: paused ? cfg.pauseReason : strikes ? 'O WhatsApp barrou conversas novas nos últimos 3 dias. Indo devagar.' : failedToday >= 2 ? `${failedToday} falhas hoje. Fique de olho.` : 'Tudo certo.',
    paused, pauseUntil: paused ? cfg.pauseUntil : null,
    limit: s.limit, dailyLimit: cfg.dailyLimit * Math.max(1, ritmo.inUse(cfg).length), warmup: cfg.warmup, warmupLevel: s.limit,
    sentToday, failedToday, windows,
    allowedDay: cfg.days.includes(dow),
    canSend: s.canSend && cfg.autoOn && !paused && !numeros.groupsOnly(userId),
    nextAt: cfg.autoOn && !paused ? st.nextAt : null,
    nextOpen: cfg.autoOn && !paused && !s.canSend ? s.nextOpen : null,
    pending,
    schedulesToday,
    events: store.events(userId, 40),
    postsToday: posts.today(userId).filter((p) => p.status !== 'canceled' && !social.isSocial(p.target)).map((p) => ({ id: p.id, time: p.send_at.slice(11), target: p.target_name || p.target, status: p.status, text: p.text.slice(0, 80), media: p.media.length })),
  };
}

// ---- Por que não está enviando? Lista tudo que impede uma campanha do WhatsApp de enviar agora ----
const WA_TEXT = {
  qr: 'O WhatsApp está desconectado: leia o QR Code na tela WhatsApp do ZapFuse.',
  starting: 'O WhatsApp está abrindo. Espere 1 ou 2 minutos.',
  loading: 'O WhatsApp está carregando as conversas. Espere 1 ou 2 minutos.',
  error: 'O WhatsApp deu erro ao abrir. O ZapFuse tenta de novo sozinho; se continuar, abra a tela WhatsApp e reconecte.',
  stopped: 'O WhatsApp está fechado; o ZapFuse está abrindo.',
};
function diagnose(userId) {
  const cfg = syncNumbers(userId, store.getConfig(userId));
  const now = new Date();
  const st = state(userId);
  const client = wa.get(userId);
  const sentToday = store.sentOn(userId, dayKey(now));
  const s = slot(cfg, now, sentToday);
  const f = store.queueStats(userId, cfg.cooldownDays);
  const bloqueios = [];
  if (numeros.groupsOnly(userId)) bloqueios.push('O envio para pessoas está desligado: só saem mensagens em grupos.');
  if (!cfg.autoOn) bloqueios.push('O envio automático das campanhas está desligado.');
  if (cfg.pauseUntil > Date.now()) bloqueios.push(`Pausa de segurança até ${clock(cfg.pauseUntil)}: ${cfg.pauseReason || ''} Só retome se tiver certeza (retomar_envios).`.trim());
  const ready = numeros.ready(userId);
  const free = freeNumbers(userId, cfg, now);
  if (!ready.length) bloqueios.push(WA_TEXT[client.state === 'stopped' && !client.paired ? 'qr' : client.state] || `O WhatsApp não está pronto (${client.state}).` + (client.lastError ? ` Erro: ${client.lastError}` : ''));
  else if (!free.length) bloqueios.push('Os WhatsApps conectados estão descansando depois de um bloqueio.');
  else if (s.canSend && !free.some((n) => n.sent < n.cap)) bloqueios.push('Cada WhatsApp disponível já mandou a sua parte de hoje.');
  if (!f.ativas.length) bloqueios.push(f.pausadas.length ? `Nenhuma campanha ativa. Pausadas com gente na fila: ${f.pausadas.map((c) => `#${c.id} "${c.name}" (${c.pending})`).join(', ')}.` : 'Nenhuma campanha com gente na fila.');
  else if (!f.prontos) {
    const motivos = [];
    if (f.descanso) motivos.push(`${f.descanso} receberam mensagem nos últimos ${cfg.cooldownDays} dias (descanso; a primeira fica livre em ${clock(new Date(f.livreEm.replace(' ', 'T')).getTime())})`);
    if (f.reenvio) motivos.push(`${f.reenvio} esperam nova tentativa depois de uma falha`);
    bloqueios.push(`Ninguém da fila pode receber agora: ${motivos.join('; ') || 'fila vazia'}.`);
  }
  if (!s.canSend) {
    const why = !cfg.days.includes(String(now.getDay())) ? 'Hoje não é dia de envio de campanha'
      : sentToday >= s.limit ? `O limite de hoje já foi atingido (${sentToday} de ${s.limit}${cfg.warmup ? ', aquecimento do número' : ''})`
      : s.window ? `A cota deste período já foi usada (${sentToday} enviados)` : 'Fora do horário de envio';
    bloqueios.push(`${why}.${s.nextOpen ? ` Volta a enviar em ${clock(s.nextOpen)}.` : ''}`);
  }
  return {
    pode_enviar: !bloqueios.length,
    bloqueios,
    whatsapp: ready.length ? 'ready' : client.state,
    envio_automatico: cfg.autoOn,
    enviados_hoje: sentToday,
    limite_hoje: s.limit,
    horarios: cfg.windows.map((w) => `${w.start}-${w.end}`).join(', '),
    fila: { campanhas_ativas: f.ativas.map((c) => ({ id: c.id, nome: c.name, na_fila: c.pending })), prontos_para_receber: f.prontos, em_descanso: f.descanso },
    proximo_envio: !bloqueios.length && st.nextAt ? when(st.nextAt) : null,
  };
}

// Andamento da campanha para a tela e o MCP, com a hora prevista do próximo envio (ou o que impede).
function progress(userId, id) {
  const cfg = store.getConfig(userId);
  const p = store.campaignProgress(userId, id, cfg.cooldownDays);
  const c = store.getCampaign(userId, Number(id));
  const d = diagnose(userId);
  const st = state(userId);
  return {
    ...p,
    status: c.status,
    proximo_envio: c.status !== 'active' ? 'campanha pausada' : !d.pode_enviar ? 'parado: ' + d.bloqueios[0] : st.nextAt ? `por volta de ${when(st.nextAt)}` : 'nos próximos minutos',
    enviados_hoje: d.enviados_hoje,
    limite_hoje: d.limite_hoje,
  };
}

// "Iniciar envios": ativa as campanhas pedidas, liga o automático, abre/reconecta o WhatsApp, roda o motor e diz o que falta.
async function startSending(userId, campaignIds = []) {
  for (const id of campaignIds) {
    const c = store.getCampaign(userId, Number(id));
    if (!c) throw new Error(`Campanha #${id} não encontrada`);
    if (!String(c.text || '').trim() && !c.image && !c.media_ids) throw new Error(`A campanha "${c.name}" não tem texto nem mídia`);
    if (!c.pending) throw new Error(`A campanha "${c.name}" não tem ninguém na fila`);
    if (c.status !== 'active') store.updateCampaign(userId, c.id, { status: 'active' });
  }
  const cfg = store.getConfig(userId);
  if (!cfg.autoOn) { cfg.autoOn = true; store.saveConfig(userId, cfg); }
  const st = state(userId);
  st.warned = {};
  for (const { slot, client } of numeros.active(userId)) {
    await wa.ensureStarted(numeros.key(userId, slot), { force: client.state === 'error' });
    st.lastForce[slot] = Date.now();
  }
  await tick(userId);
  store.event(userId, 'info', 'Envios das campanhas iniciados.');
  return diagnose(userId);
}

// Envio manual de um item de campanha (botão "Enviar agora"): fora do ritmo, mas com as mesmas regras de erro.
async function sendItemNow(userId, itemId) {
  const item = store.getItem(userId, itemId);
  if (!item) throw new Error('Contato não encontrado na campanha');
  if (item.opted_out) throw new Error('Este contato pediu para sair da lista');
  if (item.no_whatsapp) throw new Error('Este número não tem WhatsApp');
  const st = state(userId);
  if (st.working) throw new Error('O envio automático está mandando uma mensagem agora. Tente em alguns segundos.');
  st.working = true;
  try {
    const cfg = syncNumbers(userId, store.getConfig(userId));
    const free = freeNumbers(userId, cfg);
    const outcome = await sendItem(userId, item, cfg, st, { manual: true, numero: (await numberFor(userId, item, free)) || free[0] });
    if (outcome === 'no_whatsapp') throw new Error('Este número não tem WhatsApp');
    if (outcome === 'failed') throw new Error(store.getItem(userId, itemId)?.error || 'Falhou');
    return store.getItem(userId, itemId);
  } finally {
    st.working = false;
  }
}

// advance: "Enviar agora" do painel — adianta o de hoje (não sai de novo no horário).
async function runScheduleNow(userId, scheduleId, { advance = false } = {}) {
  const s = store.getSchedule(userId, scheduleId);
  if (!s) throw new Error('Agendamento não encontrado');
  const st = state(userId);
  if (st.working) throw new Error('Há um envio em andamento. Tente em alguns segundos.');
  st.working = true;
  try {
    await runSchedule(userId, s, new Date(), st, { manual: true });
    if (advance) store.markScheduleRun(s.id, dayKey(new Date()));
  } finally {
    st.working = false;
  }
}

async function runPostNow(userId, postId) {
  const p = posts.list(userId, { status: 'pending' }).find((x) => x.id === postId);
  if (!p) throw new Error('Envio não encontrado ou já enviado');
  const st = state(userId);
  if (st.working) throw new Error('Há um envio em andamento. Tente em alguns segundos.');
  st.working = true;
  try {
    await runPost(userId, p, st, { manual: true });
  } finally {
    st.working = false;
  }
}

function skipScheduleToday(userId, scheduleId) {
  const s = store.getSchedule(userId, scheduleId);
  if (!s) throw new Error('Agendamento não encontrado');
  store.markScheduleRun(s.id, dayKey(new Date()));
  store.event(userId, 'info', `"${s.name}" pulado hoje. Volta no próximo dia marcado.`);
}

function start() {
  require('./entradas').start();
  setInterval(() => {
    for (const { id } of db.raw.prepare('SELECT id FROM users').all()) tick(id);
  }, TICK_MS);
}

// Para quem manda na hora (MCP): o número certo para este destino.
const pickSender = (userId, target) => senderFor(userId, state(userId), target);
module.exports = { pickSender, numberFor, start, tick, diagnose, startSending, progress, dashboard, numberList, sendItemNow, runScheduleNow, runPostNow, skipScheduleToday, slot, windowPlan, nextOpening, gapAfterSend, isOptOut, state, dayKey };
