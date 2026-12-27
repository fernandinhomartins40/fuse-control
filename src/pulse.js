// Números dos apps ligados, guardados para o Início abrir na hora e para mostrar a evolução dia a dia.
const connector = require('./connector');
const finance = require('./finance');
const { DAY } = require('./monitor');
const sso = require('./sso');

const DAYS = 14;
// Dia no horário de Brasília (UTC-3, sem horário de verão).
const dayOf = (ms) => new Date(ms - 3 * 3600_000).toISOString().slice(0, 10);
const lastDays = (n, now) => Array.from({ length: n }, (_, i) => dayOf(now - (n - 1 - i) * DAY));

async function collectApp(db, app, now) {
  const { features = [] } = await connector.capabilities(app);
  const out = {};
  if (features.includes('metrics')) {
    const get = (from, to) => connector.call(app, 'GET', `/metrics/summary?${new URLSearchParams({ from: new Date(from).toISOString(), to: new Date(to).toISOString() })}`);
    const m = await get(now - 30 * DAY, now);
    Object.assign(out, { mau: m.active_monthly || 0, dau: m.active_daily || 0, paying: m.paying || 0, rev30: m.revenue_cents || 0, signups30: m.signups || 0 });
    const has = new Set(db.prepare('SELECT day FROM pulse_daily WHERE app_id = ?').all(app.id).map((r) => r.day));
    const up = db.prepare('INSERT INTO pulse_daily (app_id, day, signups, revenue_cents) VALUES (?, ?, ?, ?) ON CONFLICT(app_id, day) DO UPDATE SET signups = excluded.signups, revenue_cents = excluded.revenue_cents');
    const days = lastDays(DAYS, now);
    for (const [i, day] of days.entries()) {
      if (has.has(day) && i < days.length - 2) continue; // dia fechado não muda; ontem e hoje são relidos
      const start = Date.parse(`${day}T00:00:00-03:00`);
      const d = await get(start, Math.min(start + DAY - 1, now));
      up.run(app.id, day, d.signups || 0, d.revenue_cents || 0);
    }
  }
  // Parte opcional que falha não derruba o resto; fica o que deu para ler.
  const optional = async (feature, fn) => { if (features.includes(feature)) await fn().catch((e) => { if (![400, 404].includes(e.status)) out.error = e.message; }); };
  await optional('pending', async () => { out.pending = (await connector.call(app, 'GET', '/users/pending')).users.length; });
  await optional('users', async () => { out.users = (await connector.call(app, 'GET', '/users?per_page=1')).total; });
  await optional('billing', async () => { out.billing = finance.revenueOf((await connector.call(app, 'GET', '/billing/subscriptions')).subscriptions); });
  return out;
}

async function collect(db, apps, now = Date.now()) {
  const up = db.prepare('INSERT INTO pulse (app_id, at, json, error) VALUES (?, ?, ?, ?) ON CONFLICT(app_id) DO UPDATE SET at = excluded.at, json = excluded.json, error = excluded.error');
  const fail = db.prepare("INSERT INTO pulse (app_id, at, json, error) VALUES (?, 0, '{}', ?) ON CONFLICT(app_id) DO UPDATE SET error = excluded.error");
  await Promise.all(connector.appsWithConnector(apps).map(async (a) => {
    try { const { error = null, ...data } = await collectApp(db, a, now); up.run(a.id, now, JSON.stringify(data), error); }
    catch (e) { fail.run(a.id, e.message); } // mantém os últimos números conhecidos
  }));
}

// Resumo de uma lista de apps: por app, por dia e no total.
function read(db, apps, now = Date.now()) {
  const linked = connector.appsWithConnector(apps);
  const saved = Object.fromEntries(db.prepare('SELECT * FROM pulse').all().map((r) => [r.app_id, { at: r.at, error: r.error, ...JSON.parse(r.json) }]));
  const days = lastDays(DAYS, now).map((day) => ({ day, signups: 0, revenue: 0 }));
  const index = Object.fromEntries(days.map((d, i) => [d.day, i]));
  const byApp = {};
  for (const a of linked) byApp[a.id] = { ...(saved[a.id] || { at: 0 }), app: a, series: Array(DAYS).fill(0) };
  for (const r of db.prepare('SELECT * FROM pulse_daily WHERE day >= ?').all(days[0].day)) {
    const p = byApp[r.app_id], i = index[r.day];
    if (!p || i === undefined) continue;
    p.series[i] = r.signups; days[i].signups += r.signups; days[i].revenue += r.revenue_cents;
  }
  const sum = (list) => list.reduce((s, n) => s + (n || 0), 0);
  const list = Object.values(byApp).filter((p) => p.at);
  for (const p of Object.values(byApp)) { p.week = sum(p.series.slice(-7)); p.before = sum(p.series.slice(0, 7)); p.oneTime = finance.oneTime(p.rev30, p.billing?.mrr_cents); }
  const t = (k) => sum(list.map((p) => p[k]));
  return {
    byApp, days, linked: linked.length, ready: list.length, at: list.length ? Math.max(...list.map((p) => p.at)) : 0,
    week: t('week'), before: t('before'), mau: t('mau'), dau: t('dau'), paying: t('paying'), pending: t('pending'), users: t('users'), rev30: t('rev30'), oneTime: t('oneTime'),
    mrr: sum(list.map((p) => p.billing?.mrr_cents)), pastDue: sum(list.map((p) => p.billing?.past_due)), subscribers: sum(list.map((p) => p.billing?.active)),
  };
}

// Resumo do Campanhas (WhatsApp, Instagram, Facebook e a agenda de hoje). null se o serviço não responder.
let campaignCache = { at: 0, data: null };
async function campaigns(env = process.env) {
  if (!env.CAMPANHAS_URL || !env.CAMPANHAS_SSO_SECRET) return null;
  if (Date.now() - campaignCache.at < 60_000) return campaignCache.data;
  const data = await fetch(new URL('/api/overview', env.CAMPANHAS_URL), { headers: { 'X-Fuse-Auth': sso.sign(env.CAMPANHAS_SSO_SECRET) }, signal: AbortSignal.timeout(2500) })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  campaignCache = { at: Date.now(), data };
  return data;
}

// Quem espera resposta no WhatsApp, Instagram e Messenger (caixa única do serviço Campanhas).
let inboxCache = { at: 0, data: null };
async function inbox(env = process.env) {
  if (!env.CAMPANHAS_URL || !env.CAMPANHAS_SSO_SECRET) return null;
  if (Date.now() - inboxCache.at < 20_000) return inboxCache.data;
  const data = await fetch(new URL('/api/caixa', env.CAMPANHAS_URL), { headers: { 'X-Fuse-Auth': sso.sign(env.CAMPANHAS_SSO_SECRET) }, signal: AbortSignal.timeout(2500) })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  inboxCache = { at: Date.now(), data };
  return data;
}

module.exports = { inbox, collect, read, campaigns, dayOf, DAYS };
