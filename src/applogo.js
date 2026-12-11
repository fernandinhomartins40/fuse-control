// Ícone de cada app: busca o favicon do próprio site e guarda no banco; sem ícone, mostra a inicial colorida.
const MAX = 512 * 1024;

// Candidatos do HTML, do melhor para o pior (apple-touch-icon e svg primeiro, depois o maior).
function candidates(html, base) {
  const out = [];
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const attr = (n) => tag.match(new RegExp(`\\s${n}\\s*=\\s*["']?([^"'\\s>]+(?:\\s[^"'>=]+)?)["']?`, 'i'))?.[1] || '';
    const rel = attr('rel').toLowerCase();
    if (!/icon/.test(rel) || /mask/.test(rel)) continue;
    const href = attr('href');
    let url;
    try { url = new URL(href, base).href; } catch { continue; }
    if (!url.startsWith('https://')) continue;
    out.push({ url, score: /apple/.test(rel) ? 1000 : /\.svg/i.test(url) ? 900 : parseInt(attr('sizes'), 10) || 16 });
  }
  return [...out.sort((a, b) => b.score - a.score).map((c) => c.url), new URL('/favicon.ico', base).href];
}

async function fetchIcon(domain) {
  const page = await fetch(`https://${domain}/`, { signal: AbortSignal.timeout(15_000) });
  for (const url of candidates(await page.text(), page.url)) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      const type = (r.headers.get('content-type') || '').split(';')[0];
      if (!r.ok || !type.startsWith('image/')) continue;
      const body = Buffer.from(await r.arrayBuffer());
      if (body.length > 60 && body.length < MAX) return { type, body };
    } catch { /* tenta o próximo */ }
  }
  return null;
}

async function refresh(db, apps) {
  const up = db.prepare('INSERT INTO icons (app_id, at, type, body) VALUES (@id, @at, @type, @body) ON CONFLICT(app_id) DO UPDATE SET at=@at, type=@type, body=@body');
  await Promise.all(apps.filter((a) => a.domains.length).map(async (a) => {
    try {
      const icon = await fetchIcon(a.domains[0]);
      if (icon) up.run({ id: a.id, at: Date.now(), ...icon });
    } catch { /* site fora: fica o ícone anterior */ }
  }));
}

module.exports = { candidates, refresh };
