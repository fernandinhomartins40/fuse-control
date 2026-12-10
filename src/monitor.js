const tls = require('tls');

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
// Contêineres que rodam uma vez e saem (migrações, init de buckets): "Exited (0)" é normal.
const ONE_SHOT = /(migrate|init)/i;

const containersOf = (app, report) =>
  (report?.containers || []).filter((c) => app.containers.some((p) => c.Names.startsWith(p)));

const isCatalogued = (name, vps, apps) =>
  apps.some((a) => a.vps === vps && a.containers.some((p) => name.startsWith(p)));

// Função pura: estado atual -> lista de problemas. Cada problema tem uma chave estável,
// usada para abrir e fechar o alerta correspondente.
function computeProblems({ reports, checks, deploys, apps, vpsList, now }) {
  const out = [];
  const add = (key, level, msg) => out.push({ key, level, msg });

  for (const vps of vpsList) {
    const r = reports[vps];
    if (!r || now - r.at > 5 * MIN) {
      const mins = r ? Math.round((now - r.at) / MIN) : null;
      add(`agent:${vps}`, 'critical', `VPS ${vps}: agente sem enviar dados${mins ? ` há ${mins} min` : ''}`);
      continue;
    }
    const d = r.data;
    const diskPct = d.disk?.[0] ? (d.disk[1] / d.disk[0]) * 100 : 0;
    if (diskPct >= 90) add(`disk:${vps}`, 'critical', `VPS ${vps}: disco em ${diskPct.toFixed(0)}%`);
    else if (diskPct >= 80) add(`disk:${vps}`, 'warning', `VPS ${vps}: disco em ${diskPct.toFixed(0)}%`);
    if (d.mem?.[0] && d.mem[1] / d.mem[0] < 0.05) add(`mem:${vps}`, 'warning', `VPS ${vps}: menos de 5% de RAM disponível`);

    for (const c of d.containers || []) {
      const name = c.Names;
      if (c.State === 'restarting') add(`ctr:${vps}:${name}`, 'critical', `VPS ${vps}: ${name} reiniciando em loop`);
      else if (/\(unhealthy\)/.test(c.Status)) add(`ctr:${vps}:${name}`, 'critical', `VPS ${vps}: ${name} com saúde ruim (unhealthy)`);
      else if (c.State === 'exited' && !ONE_SHOT.test(name) && isCatalogued(name, vps, apps))
        add(`ctr:${vps}:${name}`, 'critical', `VPS ${vps}: ${name} parado (${c.Status})`);
    }
  }

  for (const app of apps) {
    for (const domain of app.domains) {
      const ch = checks[domain];
      if (!ch) continue;
      if (!ch.ok) add(`site:${domain}`, 'critical', `${app.name}: ${domain} fora do ar (${ch.error || `HTTP ${ch.status}`})`);
      if (ch.cert_expires && ch.cert_expires - now < 14 * DAY) {
        const days = Math.floor((ch.cert_expires - now) / DAY);
        add(`ssl:${domain}`, 'warning', `${app.name}: SSL de ${domain} vence em ${days} dia(s)`);
      }
    }
    const dep = deploys[app.repo];
    if (dep && dep.conclusion === 'failure') add(`deploy:${app.repo}`, 'warning', `${app.name}: último workflow do GitHub falhou`);
  }
  return out;
}

// Abre alertas novos e fecha os que sumiram. Devolve quantos abriu.
function syncAlerts(db, problems, now) {
  const open = db.prepare('SELECT rowid, key FROM alerts WHERE closed_at IS NULL').all();
  const openKeys = new Map(open.map((a) => [a.key, a.rowid]));
  const current = new Set(problems.map((p) => p.key));
  const insert = db.prepare('INSERT INTO alerts (key, level, msg, opened_at) VALUES (?, ?, ?, ?)');
  const update = db.prepare('UPDATE alerts SET level = ?, msg = ? WHERE rowid = ?');
  const close = db.prepare('UPDATE alerts SET closed_at = ? WHERE rowid = ?');
  let opened = 0;
  db.transaction(() => {
    for (const p of problems) {
      if (openKeys.has(p.key)) update.run(p.level, p.msg, openKeys.get(p.key));
      else { insert.run(p.key, p.level, p.msg, now); opened++; }
    }
    for (const [key, rowid] of openKeys) if (!current.has(key)) close.run(now, rowid);
  })();
  return opened;
}

function certExpiry(host) {
  return new Promise((resolve) => {
    const sock = tls.connect({ host, port: 443, servername: host, timeout: 10_000 }, () => {
      const cert = sock.getPeerCertificate();
      sock.end();
      resolve(cert?.valid_to ? Date.parse(cert.valid_to) : null);
    });
    sock.on('error', () => resolve(null));
    sock.on('timeout', () => { sock.destroy(); resolve(null); });
  });
}

async function checkDomain(domain) {
  const started = Date.now();
  let ok = false, status = null, error = null;
  try {
    const res = await fetch(`https://${domain}/`, { redirect: 'follow', signal: AbortSignal.timeout(15_000) });
    status = res.status;
    ok = res.status < 500;
    await res.body?.cancel();
  } catch (e) {
    error = (e.cause?.code || e.name || 'erro').toString();
  }
  const ms = Date.now() - started;
  const cert_expires = await certExpiry(domain);
  return { domain, at: Date.now(), ok: ok ? 1 : 0, status, ms, cert_expires, error };
}

async function checkAllDomains(db, apps) {
  const domains = [...new Set(apps.flatMap((a) => a.domains))];
  const results = await Promise.all(domains.map(checkDomain));
  const up = db.prepare(`INSERT INTO checks (domain, at, ok, status, ms, cert_expires, error)
    VALUES (@domain, @at, @ok, @status, @ms, @cert_expires, @error)
    ON CONFLICT(domain) DO UPDATE SET at=@at, ok=@ok, status=@status, ms=@ms, cert_expires=@cert_expires, error=@error`);
  db.transaction(() => results.forEach((r) => up.run(r)))();
}

async function checkDeploys(db, apps, token, owner) {
  if (!token) return;
  const up = db.prepare(`INSERT INTO deploys (repo, at, status, conclusion, url, created_at)
    VALUES (@repo, @at, @status, @conclusion, @url, @created_at)
    ON CONFLICT(repo) DO UPDATE SET at=@at, status=@status, conclusion=@conclusion, url=@url, created_at=@created_at`);
  for (const repo of new Set(apps.map((a) => a.repo))) {
    try {
      const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/actions/runs?per_page=1`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'fuse-control' },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) continue;
      const run = (await res.json()).workflow_runs?.[0];
      if (run) up.run({ repo, at: Date.now(), status: run.status, conclusion: run.conclusion, url: run.html_url, created_at: run.created_at });
    } catch { /* GitHub fora: tenta na próxima rodada */ }
  }
}

module.exports = { computeProblems, syncAlerts, checkAllDomains, checkDeploys, containersOf, isCatalogued, MIN, DAY };
