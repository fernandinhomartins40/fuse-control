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
const { renderText } = require('./template');
const posts = require('./posts');
const media = require('./media');
const social = require('./social');
const ritmo = require('./ritmo');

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
function gapAfterSend(cfg, s, nowMs) {
  const min = cfg.minGap * 1000;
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
  if (!s) states.set(userId, (s = { working: false, nextAt: null, failStreak: 0, sched: new Map(), postRetry: new Map(), groups: null, lastForce: {}, warned: {} }));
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
  if (cfg.warmupDay && cfg.warmup && cfg.warmupLevel < cfg.dailyLimit) {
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
  const list = numeros.senders(userId);
  for (const { slot, label, client: c } of list) {
    const force = c.state === 'error' && Date.now() - (st.lastForce[slot] || 0) > 15 * 60000;
    if (force) st.lastForce[slot] = Date.now();
    await wa.ensureStarted(numeros.key(userId, slot), { force });
    c.lastSeen = Date.now(); // com automação ligada o WhatsApp fica aberto
    if (c.state === 'ready') { st.warned['qr' + slot] = false; st.warned.offline = false; }
    if (c.state === 'qr') warnOnce(userId, st, 'qr' + slot, 'error', list.length > 1 ? `O ${label} está desconectado. Leia o QR Code de novo para ele voltar a enviar.` : 'O WhatsApp foi desconectado. Leia o QR Code de novo para os envios continuarem.');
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
  const client = wa.get(userId);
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
    const r = await client.sendMessage({
      chatId: isGroup ? s.target : undefined,
      phone: isGroup ? undefined : s.target,
      template: content.text,
      listName: contact?.name || null,
      imagePath: image,
      files,
      imageFirst: false,
    });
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

// manual: botão "Enviar agora" — manda na hora, sem limite de atraso, e devolve o erro para a tela.
async function runPost(userId, p, st, { manual = false } = {}) {
  const label = `Programado de ${p.send_at.slice(8, 10)}/${p.send_at.slice(5, 7)} ${p.send_at.slice(11)} para ${p.target_name || p.target}`;
  if (social.isSocial(p.target)) return runSocial(userId, p, st, label, manual);
  const client = wa.get(userId);
  if (client.state !== 'ready' && manual) throw new Error('Conecte o WhatsApp antes de enviar');
  if (client.state !== 'ready') return warnOnce(userId, st, 'offline', 'error', `${label} está na hora, mas o WhatsApp não está conectado. Ele sai assim que conectar (até 6 h de atraso).`);
  const fail = (msg) => {
    posts.markFailed(p.id, msg);
    st.postRetry.delete(p.id);
    store.event(userId, 'error', `${label} não saiu: ${msg}`);
    if (manual) throw new Error(msg);
  };
  if (!manual && Date.now() - posts.parseWhen(p.send_at).getTime() > 6 * 3600000) return fail('passou mais de 6 h do horário (WhatsApp ou servidor fora do ar).');
  let target = p.target;
  if (!target) {
    const g = posts.findGroup(await groupsCached(userId, st, client).catch(() => null), p.target_name);
    if (!g) return fail(`não achei o grupo "${p.target_name}" no WhatsApp.`);
    posts.setTarget(p.id, g.id, g.name);
    target = g.id;
  }
  const files = [];
  for (const id of p.media_ids ? p.media_ids.split(',') : []) {
    const m = media.get(userId, Number(id));
    const full = m && media.fullPath(userId, m);
    if (!m || !fs.existsSync(full)) return fail(`a mídia #${id} foi apagada da biblioteca.`);
    files.push({ path: full, kind: m.kind, mime: m.mime, name: m.name });
  }
  const isGroup = target.endsWith('@g.us');
  const contact = isGroup ? null : store.contactByPhone(userId, target);
  try {
    const r = await client.sendMessage({ chatId: isGroup ? target : undefined, phone: isGroup ? undefined : target, template: p.text, listName: contact?.name || p.target_name, files, imageFirst: !!p.media_first });
    posts.markSent(p.id);
    st.postRetry.delete(p.id);
    store.logSend(userId, { kind: 'post', contactId: contact?.id, target, status: 'sent', message: r.text });
    store.event(userId, 'ok', `${label}: enviado${manual ? ' agora (adiantado)' : ''}.`);
  } catch (err) {
    store.logSend(userId, { kind: 'post', contactId: contact?.id, target, status: 'failed', error: err.message });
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
// Escolhe o próximo: quem já tem conversa com você primeiro (mais seguro e com mais chance de resposta).
// Escolhe a próxima mensagem: campanhas na ordem do Ritmo Inteligente (a que recebeu menos hoje pelo peso primeiro);
// dentro dela, quem já conversa com o número vai antes.
// WhatsApps conectados e fora de descanso, o que menos enviou hoje primeiro. cap: a parte de cada um no limite do dia;
// quem está descansando segura a parte dele, para os outros não compensarem.
function freeNumbers(userId, cfg, now = new Date()) {
  const pool = numeros.ready(userId);
  const sent = store.sentByNumber(userId, dayKey(now));
  const cap = Math.ceil(effectiveLimit(cfg, now) / (pool.length || 1));
  return pool.filter((n) => !(cfg.numRest?.[n.slot]?.until > Date.now()))
    .map((n) => ({ ...n, cap, sent: sent[n.slot] || 0 })).sort((a, b) => a.sent - b.sent);
}
// Quem já recebeu de um WhatsApp continua recebendo dele, se ele puder enviar agora.
const numberFor = (userId, item, free) => free.find((n) => n.slot === store.lastNumberTo(userId, item.contact_id)) || free[0];

// Quando um número barrado pode voltar: no próximo período do dia seguinte, ou em 3 dias se for a segunda vez.
function reopenAt(cfg, level, strikes) {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(0, 0, 0, 0);
  const reopen = nextOpening(cfg, tomorrow, 0, windowPlan(cfg, level)) || tomorrow.getTime();
  return strikes >= 2 ? Math.max(Date.now() + 3 * 86400000, reopen) : reopen;
}
const recentStrikes = (list) => (list || []).filter((t) => Date.now() - t < 3 * 86400000);

async function pickItem(userId, cfg, client) {
  for (const k of ritmo.campaignOrder(userId, cfg)) {
    const list = store.candidates(userId, cfg.cooldownDays, 25, k.id);
    if (!list.length) continue;
    const cold = list.filter((i) => !i.warm).slice(0, 10);
    const warm = await client.chatsWith(cold.map((i) => i.phone));
    if (warm.length) store.markWarm(userId, warm);
    return list.find((i) => i.warm || warm.includes(i.phone)) || list[0];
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
  try {
    const r = await client.sendMessage({
      phone: item.phone,
      template: item.text,
      listName: item.name,
      imagePath: imagePath(userId, item.image),
      files: libraryFiles(userId, item.media_ids),
      imageFirst: !!item.image_first,
    });
    store.markItemSent(userId, item, r.text, slotId);
    st.failStreak = 0;
    return 'sent';
  } catch (err) {
    if (err.code === 'no_whatsapp') {
      store.markNoWhatsapp(userId, item.contact_id);
      store.markItemFailed(userId, item, 'Número sem WhatsApp', { numero: slotId });
      return 'no_whatsapp';
    }
    if (err.code === 'restricted') {
      const now = new Date();
      // Há outro WhatsApp em condições: só o barrado descansa.
      if (freeNumbers(userId, cfg).some((n) => n.slot !== slotId)) {
        const own = recentStrikes(cfg.numRest?.[slotId]?.strikes).concat(Date.now());
        const until = reopenAt(cfg, effectiveLimit(cfg), own.length);
        cfg.numRest = { ...cfg.numRest, [slotId]: { until, strikes: own } };
        store.saveConfig(userId, cfg);
        store.event(userId, 'error', `O WhatsApp barrou conversas novas no ${numeros.LABEL[slotId]} (código 463). Ele descansa até ${clock(until)}; os outros seguem, cada um com a sua parte.`);
        if (manual) throw err;
        return 'rested';
      }
      const strikes = recentStrikes(cfg.strikes).concat(Date.now());
      cfg.strikes = strikes;
      cfg.lastRestrictedDay = dayKey(now);
      const before = effectiveLimit(cfg);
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
    store.markItemFailed(userId, item, err.message, { final, retryAt: Date.now() + 30 * 60000, numero: slotId });
    if (manual) throw err;
    if (++st.failStreak >= 3) {
      st.failStreak = 0;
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

    const due = schedules.find((s) => scheduleDue(s, now, today, st));
    if (due) return await runSchedule(userId, due, now, st);
    // Posts das redes não esperam o WhatsApp: com ele desconectado, passam na frente.
    const duePosts = posts.dueList(userId, 30).filter((p) => !(st.postRetry.get(p.id)?.at > Date.now()));
    const post = duePosts.find((p) => client.state === 'ready' || social.isSocial(p.target)) || duePosts[0];
    if (post) return await runPost(userId, post, st);

    if (!cfg.autoOn) { st.nextAt = null; return; }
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

    const item = await pickItem(userId, cfg, free[0].client);
    if (!item) {
      st.nextAt = null;
      return warnOnce(userId, st, 'empty', 'info', 'Nenhuma campanha ativa com pessoas para receber agora.');
    }
    st.warned.empty = false;
    const outcome = await sendItem(userId, item, cfg, st, { numero: numberFor(userId, item, free) });
    const t = Date.now();
    if (outcome === 'sent') {
      const next = slot(cfg, new Date(t), store.sentOn(userId, today));
      st.nextAt = next.canSend ? t + gapAfterSend(cfg, next, t) : null;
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
wa.onIncoming = (clientKey, m) => {
  try {
    const userId = numeros.ownerOf(clientKey);
    if (!REPLY_TYPES.has(m?.type)) return;
    const c = store.contactByPhone(userId, String(m.phone || ''));
    if (!c) return;
    store.registerReply(userId, c);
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
  const list = Object.keys(numeros.LABEL).map((slot) => {
    const until = cfg.numRest?.[slot]?.until;
    return { slot, label: numeros.LABEL[slot], enabled: numeros.isOn(userId, slot), sends: slot !== 'v' || numeros.checkerSends(userId),
      ...numeros.client(userId, slot).getStatus(), sentToday: sent[slot] || 0, restUntil: until > Date.now() ? until : null };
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
    limit: s.limit, dailyLimit: cfg.dailyLimit, warmup: cfg.warmup, warmupLevel: cfg.warmupLevel,
    sentToday, failedToday, windows,
    allowedDay: cfg.days.includes(dow),
    canSend: s.canSend && cfg.autoOn && !paused,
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
  waiting: 'O servidor está no limite de conexões; o WhatsApp entra quando abrir uma vaga.',
  error: 'O WhatsApp deu erro ao abrir. O ZapFuse tenta de novo sozinho; se continuar, abra a tela WhatsApp e reconecte.',
  stopped: 'O WhatsApp está fechado; o ZapFuse está abrindo.',
};
function diagnose(userId) {
  const cfg = store.getConfig(userId);
  const now = new Date();
  const st = state(userId);
  const client = wa.get(userId);
  const sentToday = store.sentOn(userId, dayKey(now));
  const s = slot(cfg, now, sentToday);
  const f = store.queueStats(userId, cfg.cooldownDays);
  const bloqueios = [];
  if (!cfg.autoOn) bloqueios.push('O envio automático das campanhas está desligado.');
  if (cfg.pauseUntil > Date.now()) bloqueios.push(`Pausa de segurança até ${clock(cfg.pauseUntil)}: ${cfg.pauseReason || ''} Só retome se tiver certeza (retomar_envios).`.trim());
  const ready = numeros.ready(userId);
  const free = freeNumbers(userId, cfg, now);
  if (!ready.length) bloqueios.push(WA_TEXT[client.state] || `O WhatsApp não está pronto (${client.state}).` + (client.lastError ? ` Erro: ${client.lastError}` : ''));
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
  for (const { slot, client } of numeros.senders(userId)) {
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
    const cfg = store.getConfig(userId);
    const outcome = await sendItem(userId, item, cfg, st, { manual: true, numero: numberFor(userId, item, freeNumbers(userId, cfg)) });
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
  setInterval(() => {
    for (const { id } of db.raw.prepare('SELECT id FROM users').all()) tick(id);
  }, TICK_MS);
}

module.exports = { start, tick, diagnose, startSending, progress, dashboard, numberList, sendItemNow, runScheduleNow, runPostNow, skipScheduleToday, slot, windowPlan, nextOpening, gapAfterSend, isOptOut, state, dayKey };
