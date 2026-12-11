// Domínios do usuário: os da Hostinger, os adicionados à mão e os usados pelos apps do catálogo.
const dns = require('dns').promises;
const { registrable, DAY } = require('./monitor');
const SEED = require('./domains-seed.json'); // lista da Hostinger em 10/12/2026

// Só na primeira vez (tabela vazia); depois a lista é do usuário.
function seed(db) {
  if (db.prepare('SELECT 1 FROM domains LIMIT 1').get()) return;
  const ins = db.prepare("INSERT OR IGNORE INTO domains (name, source, expires) VALUES (?, 'hostinger', ?)");
  db.transaction(() => SEED.forEach((d) => ins.run(d.name, d.expires_at ? Date.parse(d.expires_at) : null)))();
}

// Todos os domínios: os guardados mais os que só aparecem no catálogo.
function all(db, apps) {
  const rows = db.prepare('SELECT * FROM domains').all();
  const known = new Set(rows.map((r) => r.name));
  for (const name of new Set(apps.flatMap((a) => a.domains.map(registrable)))) {
    if (!known.has(name)) rows.push({ name, source: 'catalogo', expires: null, project: null, notes: null, muted: 0, ip: null });
  }
  return rows;
}

// Com a chave da Hostinger, a lista se atualiza sozinha (compras e renovações). Marcações do usuário ficam.
async function sync(db, token) {
  if (!token) return;
  const r = await fetch('https://developers.hostinger.com/api/domains/v1/portfolio', { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const list = await r.json();
  const up = db.prepare("INSERT INTO domains (name, source, expires) VALUES (?, 'hostinger', ?) ON CONFLICT(name) DO UPDATE SET source = 'hostinger', expires = COALESCE(excluded.expires, expires)");
  db.transaction(() => list.filter((d) => d.domain).forEach((d) => up.run(d.domain, d.expires_at ? Date.parse(d.expires_at) : null)))();
}

async function resolveIps(db) {
  const set = db.prepare('UPDATE domains SET ip = ? WHERE name = ?');
  await Promise.all(db.prepare('SELECT name FROM domains').all().map(async ({ name }) => {
    set.run((await dns.resolve4(name).catch(() => []))[0] || null, name);
  }));
}

// Situação de um domínio: quem usa, quando vence e o que falta.
function describe(d, { apps, registrations, vpsInfo, now }) {
  const users = apps.filter((a) => a.domains.some((h) => registrable(h) === d.name));
  const vps = Object.entries(vpsInfo).find(([, ip]) => ip === d.ip)?.[0] || null;
  const reg = registrations[d.name];
  const missing = reg ? !reg.registered : false;
  const expires = missing ? null : reg?.expires || d.expires || null;
  const days = expires ? Math.floor((expires - now) / DAY) : null;
  const level = missing || (days !== null && days < 7) ? 'critical' : days !== null && days < 30 ? 'warning' : 'ok';
  const use = users.length ? 'app' : vps ? 'servidor' : d.project ? 'reservado' : 'livre';
  return { ...d, users, vps, missing, expires, days, level, use };
}

module.exports = { seed, all, sync, resolveIps, describe };
