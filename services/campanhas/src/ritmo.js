// Ritmo Inteligente: quantas mensagens de campanha o WhatsApp manda por dia e como elas se dividem entre as campanhas.
// - Plano por data ("hoje 30, amanhã 15, depois 20..."), contado nos dias de envio; depois do plano, limite fixo/aquecimento
//   ou um valor escolhido.
// - Proteção: aumento máximo seguro por dia (+50% ou +10), teto de 200, e depois de um bloqueio do WhatsApp o limite
//   fica no nível reduzido por 3 dias, com ou sem plano.
// - Distribuição: "equilibrada" (cada campanha ativa recebe a sua parte pelo peso; o que uma não usa vai para as outras)
//   ou "em_ordem" (termina a mais antiga antes de começar a próxima). Cada campanha pode ter peso e máximo por dia.
// - Cada WhatsApp (telefone) tem o seu limite: chip novo começa em 5 e sobe a cada dia bom, até o limite diário.
//   O total do dia é a soma; um plano por data se divide entre eles na mesma proporção.
// - Agendamentos e envios programados (grupos e pessoas) não contam no limite: só mensagens de campanha.
const db = require('./db');
const store = require('./store');

const MAX_DAY = 200;
const STRIKE_DAYS = 3;
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const addDays = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return dayKey(d); };
const WEEK = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const isSendDay = (cfg, s) => cfg.days.includes(String(parseDay(s).getDay()));
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Próximos `count` dias de envio a partir de `from` (inclusive).
function sendingDays(cfg, from, count) {
  const out = [];
  for (let s = from, guard = 0; out.length < count && guard < 400; s = addDays(s, 1), guard++) if (isSendDay(cfg, s)) out.push(s);
  return out;
}

// Último dia com bloqueio do WhatsApp (código 463), se foi nos últimos dias.
const lastStrikeDay = (cfg) => { const t = Math.max(0, ...(cfg.strikes || [])); return t ? dayKey(new Date(t)) : null; };

// ---- Limite e saúde de cada WhatsApp ----
const NEW_CHIP = 5;
const inUse = (cfg) => Object.entries(cfg.nums || {}).filter(([, n]) => n.slot);
const recentStrikes = (list) => (list || []).filter((t) => Date.now() - t < STRIKE_DAYS * 86400000);
// O protegido que ajuda nas campanhas (n.max) nunca passa do seu teto por dia.
const PROTECTED_MAX = 15;
const numberLimit = (cfg, n, ahead = 0) =>
  Math.min(n.max || Infinity, !cfg.warmup && n.mature ? cfg.dailyLimit : Math.min(cfg.dailyLimit, n.level + ahead * cfg.warmupStep));
// Parte de cada WhatsApp no dia: { telefone: mensagens }.
function shares(cfg, day) {
  const nums = inUse(cfg);
  const sum = nums.reduce((a, [, n]) => a + numberLimit(cfg, n), 0) || 1;
  const total = limitFor(cfg, day).limit;
  return Object.fromEntries(nums.map(([k, n]) => [k, Math.ceil((total * numberLimit(cfg, n)) / sum)]));
}
// verde: pode subir o limite; amarelo: para de subir; vermelho: descansando depois de um bloqueio.
function health(userId, cfg, key) {
  const n = cfg.nums?.[key];
  if (!n) return { color: 'green', why: '' };
  if (n.until > Date.now()) return { color: 'red', why: 'Descansando por segurança; volta com metade do limite.' };
  const s = store.numberStats(userId, key);
  const why = recentStrikes(n.strikes).length ? 'O WhatsApp barrou este número há menos de 3 dias.'
    : s.failedToday >= 2 ? `${s.failedToday} envios falharam hoje.`
    : s.optouts >= 2 && s.optouts > s.sent * 0.05 ? 'Muita gente pedindo para sair.'
    : s.sent >= 30 && s.replied < s.sent * 0.03 ? 'Quase ninguém está respondendo.' : '';
  return { color: why ? 'yellow' : 'green', why };
}

// Limite de um dia e de onde ele vem. project: para dias futuros, simula o aquecimento subindo.
function limitFor(cfg, day, { project = false, today = dayKey(new Date()) } = {}) {
  const plan = cfg.limitPlan || {};
  const ahead = project && day > today ? Math.max(0, sendingDays(cfg, addDays(today, 1), 400).indexOf(day) + 1) : 0;
  let limit;
  let source;
  if (plan[day] != null) { limit = plan[day]; source = 'plano'; }
  else if (cfg.planAfter && cfg.limitPlanEnd && day > cfg.limitPlanEnd) { limit = cfg.planAfter; source = 'depois do plano'; }
  else if (inUse(cfg).length) {
    const nums = inUse(cfg);
    limit = nums.reduce((a, [, n]) => a + numberLimit(cfg, n, ahead), 0);
    source = nums.length > 1 ? `soma de ${nums.length} WhatsApps` : limit < cfg.dailyLimit ? 'aquecimento' : 'limite fixo';
  } else if (cfg.warmup && cfg.warmupLevel < cfg.dailyLimit) {
    limit = Math.min(cfg.dailyLimit, cfg.warmupLevel + Math.max(0, ahead) * cfg.warmupStep);
    source = 'aquecimento';
  } else { limit = cfg.dailyLimit; source = 'limite fixo'; }
  const strike = lastStrikeDay(cfg);
  if (strike && day <= addDays(strike, STRIKE_DAYS) && limit > cfg.warmupLevel) { limit = cfg.warmupLevel; source = 'reduzido após bloqueio do WhatsApp'; }
  return { limit: Math.max(0, Math.min(MAX_DAY, limit)), source };
}

// Teto seguro para o dia seguinte a um dia com `prev` mensagens.
const safeNext = (prev) => Math.max(Math.ceil(prev * 1.5), prev + 10);

// Monta o plano (sem salvar). Devolve a config nova e o que foi ajustado por segurança.
function applyPlan(cfg, { limites, comecar_em: start, por_data: byDate, depois, limpar, forcar } = {}, today = dayKey(new Date())) {
  const out = { ...cfg, limitPlan: limpar ? {} : { ...(cfg.limitPlan || {}) } };
  const clamp = (n) => Math.max(0, Math.min(MAX_DAY, Math.round(Number(n))));
  if (Array.isArray(limites) && limites.length) {
    if (start != null && !DATE.test(start)) throw new Error('comecar_em no formato AAAA-MM-DD');
    const from = start || today;
    if (from < today) throw new Error('O plano não pode começar no passado');
    const days = sendingDays(out, from, limites.length);
    limites.forEach((n, i) => {
      if (!Number.isFinite(Number(n))) throw new Error(`Limite inválido: ${n}`);
      out.limitPlan[days[i]] = clamp(n);
    });
  }
  for (const [d, n] of Object.entries(byDate || {})) {
    if (!DATE.test(d)) throw new Error(`Data inválida: ${d} (use AAAA-MM-DD)`);
    if (d < today) throw new Error(`${d} já passou`);
    if (n === null) delete out.limitPlan[d];
    else out.limitPlan[d] = clamp(n);
  }
  for (const d of Object.keys(out.limitPlan)) if (d < today) delete out.limitPlan[d];
  const dates = Object.keys(out.limitPlan).sort();
  out.limitPlanEnd = dates.length ? dates[dates.length - 1] : null;
  if (depois !== undefined) out.planAfter = depois ? clamp(depois) : null;
  if (!dates.length && depois === undefined) out.planAfter = cfg.planAfter && !limpar ? cfg.planAfter : null;
  // Segurança: nenhum dia sobe mais que +50% (ou +10) sobre o anterior.
  const ajustes = [];
  if (!forcar) {
    const base = { ...cfg, limitPlan: {}, limitPlanEnd: null, planAfter: null };
    let prev = limitFor(base, dates[0] ? addDays(dates[0], -1) : today, { today }).limit;
    for (const d of dates) {
      const max = safeNext(prev);
      if (out.limitPlan[d] > max) { ajustes.push(`${d}: ${out.limitPlan[d]} → ${max}`); out.limitPlan[d] = max; }
      prev = out.limitPlan[d];
    }
    if (out.planAfter && dates.length && out.planAfter > safeNext(prev)) {
      ajustes.push(`depois do plano: ${out.planAfter} → ${safeNext(prev)} (o aquecimento continua subindo a partir daí)`);
      out.planAfter = safeNext(prev);
    }
  }
  return { cfg: out, ajustes };
}

// ---- Distribuição entre campanhas ----
// Ordem em que as campanhas ativas pedem a próxima mensagem: a que recebeu menos hoje em relação ao peso vai primeiro.
function campaignOrder(userId, cfg, today = dayKey(new Date())) {
  const list = db.raw.prepare(`SELECT k.id, k.name, k.weight, k.max_per_day, k.ia_product, k.numero,
      (SELECT COUNT(*) FROM send_log l WHERE l.campaign_id = k.id AND l.kind = 'campaign' AND l.status = 'sent' AND date(l.created_at) = ?) AS hoje
    FROM campaigns k WHERE k.user_id = ? AND k.status = 'active'
      AND EXISTS (SELECT 1 FROM campaign_items i WHERE i.campaign_id = k.id AND i.status = 'pending' AND ${store.DUE})`).all(today, userId);
  const open = list.filter((k) => !k.max_per_day || k.hoje < k.max_per_day);
  return cfg.distribution === 'em_ordem' ? open.sort((a, b) => a.id - b.id)
    : open.sort((a, b) => a.hoje / (a.weight || 1) - b.hoje / (b.weight || 1) || a.id - b.id);
}

// Divide `slots` mensagens entre campanhas, do mesmo jeito que o motor escolhe (para previsão).
function allocate(camps, slots, mode) {
  const got = new Map(camps.map((k) => [k.id, 0]));
  for (let n = 0; n < slots; n++) {
    const open = camps.filter((k) => got.get(k.id) < k.cabe && (!k.max_per_day || k.hoje + got.get(k.id) < k.max_per_day));
    if (!open.length) break;
    const pick = mode === 'em_ordem' ? open.sort((a, b) => a.id - b.id)[0]
      : open.sort((a, b) => (a.hoje + got.get(a.id)) / (a.weight || 1) - (b.hoje + got.get(b.id)) / (b.weight || 1) || a.id - b.id)[0];
    got.set(pick.id, got.get(pick.id) + 1);
  }
  return got;
}

// Tudo o que o Ritmo Inteligente sabe: hoje, próximos dias, divisão entre campanhas e quando cada uma termina.
function overview(userId) {
  const cfg = store.getConfig(userId);
  const today = dayKey(new Date());
  const sentToday = store.sentOn(userId, today);
  const todayLimit = isSendDay(cfg, today) ? limitFor(cfg, today) : { limit: 0, source: 'hoje não é dia de envio' };
  const cut = `-${Number(cfg.cooldownDays) || 0} days`;
  const camps = db.raw.prepare(`SELECT k.id, k.name, k.status, k.weight, k.max_per_day,
      (SELECT COUNT(*) FROM campaign_items i WHERE i.campaign_id = k.id AND i.status = 'pending') AS na_fila,
      (SELECT COUNT(*) FROM campaign_items i JOIN contacts c ON c.id = i.contact_id WHERE i.campaign_id = k.id AND i.status = 'pending'
         AND c.opted_out = 0 AND c.no_whatsapp = 0 AND (i.retry_at IS NULL OR i.retry_at <= @now)
         AND (c.last_sent_at IS NULL OR c.last_sent_at <= datetime('now', 'localtime', @cut))) AS prontos,
      (SELECT COUNT(*) FROM send_log l WHERE l.campaign_id = k.id AND l.kind = 'campaign' AND l.status = 'sent' AND date(l.created_at) = @today) AS hoje
    FROM campaigns k WHERE k.user_id = @uid AND k.status IN ('active', 'paused') ORDER BY k.id`).all({ uid: userId, now: Date.now(), cut, today });
  const active = camps.filter((k) => k.status === 'active' && k.na_fila);
  const left = Math.max(0, todayLimit.limit - sentToday);
  const todayShare = allocate(active.map((k) => ({ ...k, cabe: k.prontos })), cfg.autoOn ? left : 0, cfg.distribution);
  // Previsão de término: dias de envio seguintes com os limites do plano (ignora o descanso de quem já recebeu).
  const queue = new Map(active.map((k) => [k.id, k.na_fila - todayShare.get(k.id)]));
  const ends = new Map(active.filter((k) => queue.get(k.id) <= 0).map((k) => [k.id, today]));
  const days = sendingDays(cfg, addDays(today, 1), 60);
  for (const d of days) {
    if (ends.size === active.length) break;
    const pend = active.filter((k) => queue.get(k.id) > 0).map((k) => ({ ...k, hoje: 0, cabe: queue.get(k.id) }));
    const got = allocate(pend, limitFor(cfg, d, { project: true, today }).limit, cfg.distribution);
    for (const k of pend) {
      queue.set(k.id, queue.get(k.id) - got.get(k.id));
      if (queue.get(k.id) <= 0 && !ends.has(k.id)) ends.set(k.id, d);
    }
  }
  const fmt = (d) => `${WEEK[parseDay(d).getDay()]} ${d.slice(8, 10)}/${d.slice(5, 7)}`;
  const strike = lastStrikeDay(cfg);
  const avisos = [];
  if (!cfg.autoOn) avisos.push('O envio automático está desligado: nada sai até ligar (iniciar_envios).');
  if (strike && today <= addDays(strike, STRIKE_DAYS)) avisos.push(`O WhatsApp barrou o número em ${fmt(strike)}: até ${fmt(addDays(strike, STRIKE_DAYS))} o limite fica em ${cfg.warmupLevel}, com ou sem plano.`);
  if (camps.some((k) => k.status === 'active' && k.na_fila && !k.prontos)) avisos.push('Há campanha ativa em que ninguém pode receber agora (descanso de quem já recebeu ou nova tentativa).');
  return {
    sistema: 'Ritmo Inteligente',
    hoje: { data: today, limite: todayLimit.limit, origem: todayLimit.source, enviados: sentToday, restam: left },
    proximos_dias: sendingDays(cfg, addDays(today, 1), 7).map((d) => { const l = limitFor(cfg, d, { project: true, today }); return { data: d, dia: fmt(d), limite: l.limit, origem: l.source }; }),
    plano: Object.entries(cfg.limitPlan || {}).filter(([d]) => d >= today).sort().map(([d, n]) => ({ data: d, dia: fmt(d), limite: n })),
    depois_do_plano: cfg.planAfter || (cfg.warmup ? `aquecimento (+${cfg.warmupStep}/dia até ${cfg.dailyLimit})` : `limite fixo (${cfg.dailyLimit})`),
    distribuicao: cfg.distribution === 'em_ordem' ? 'em_ordem' : 'equilibrada',
    campanhas: camps.map((k) => ({
      id: k.id, nome: k.name, situacao: k.status === 'active' ? 'ativa' : 'pausada', peso: k.weight || 1, maximo_por_dia: k.max_per_day || null,
      na_fila: k.na_fila, prontos_agora: k.prontos, enviados_hoje: k.hoje,
      previsto_hoje: k.status === 'active' ? k.hoje + (todayShare.get(k.id) || 0) : 0,
      termina: k.status !== 'active' || !k.na_fila ? null : ends.has(k.id) ? fmt(ends.get(k.id)) : 'mais de 60 dias de envio',
    })),
    regras: [
      'Agendamentos e envios programados (grupos e pessoas) não contam no limite: só mensagens de campanha.',
      'Campanha que não terminou continua sozinha no próximo dia de envio, com o limite daquele dia.',
      'Aumento máximo seguro por dia: +50% ou +10 (o maior); acima disso só com forcar.',
      'Cada WhatsApp tem o seu limite: chip novo começa em 5 por dia e sobe a cada dia sem problema. Número barrado descansa e volta com metade; dois números barrados em 3 dias param tudo.',
      `Bloqueio do WhatsApp: o limite cai pela metade e fica assim por ${STRIKE_DAYS} dias, mesmo com plano.`,
      `A mesma pessoa só recebe outra campanha depois de ${cfg.cooldownDays} dias.`,
    ],
    avisos,
  };
}

// Configura o Ritmo Inteligente (plano, distribuição e peso/máximo por campanha) e devolve a visão geral.
function configure(userId, a = {}) {
  const cur = store.getConfig(userId);
  let { cfg, ajustes } = (a.limites || a.por_data || a.depois !== undefined || a.limpar_plano)
    ? applyPlan(cur, { limites: a.limites, comecar_em: a.comecar_em, por_data: a.por_data, depois: a.depois, limpar: a.limpar_plano, forcar: a.forcar })
    : { cfg: cur, ajustes: [] };
  if (a.distribuicao) cfg = store.sanitizeConfig({ distribution: a.distribuicao }, cfg);
  for (const p of a.prioridades || []) {
    const k = store.getCampaign(userId, Number(p.campanha));
    if (!k) throw new Error(`Campanha #${p.campanha} não encontrada`);
    const w = p.peso === undefined ? k.weight : Math.max(0.1, Math.min(10, Number(p.peso) || 1));
    const max = p.maximo_por_dia === undefined ? k.max_per_day : p.maximo_por_dia ? Math.max(1, Math.min(MAX_DAY, Math.round(p.maximo_por_dia))) : null;
    db.raw.prepare('UPDATE campaigns SET weight = ?, max_per_day = ? WHERE id = ?').run(w, max, k.id);
  }
  store.saveConfig(userId, cfg);
  return { ...overview(userId), ajustes_de_seguranca: ajustes.length ? ajustes : undefined };
}

module.exports = { NEW_CHIP, PROTECTED_MAX, inUse, recentStrikes, numberLimit, shares, health, configure, limitFor, applyPlan, campaignOrder, overview, sendingDays, dayKey, MAX_DAY };
