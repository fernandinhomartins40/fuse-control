// Fuse Admin v1 — middleware Express de referência (sem dependências). Copie este arquivo para o app.
//
//   const fuseAdmin = require('./fuse-admin-express');
//   app.use('/fuse-admin/v1', fuseAdmin({ key: process.env.FUSE_ADMIN_KEY, appId: 'kondify', version: '1.4.0', handlers }));
//
// Monte ANTES do express.json() (o middleware lê o corpo cru para conferir a assinatura) ou
// guarde o corpo cru em req.rawBody: express.json({ verify: (req, res, buf) => { req.rawBody = buf; } }).
// handlers (todos opcionais; as features anunciadas saem dos que existirem):
//   health() -> { ok, version, checks }
//   getMetrics({ from, to }) -> { signups, active_daily, active_monthly, paying, revenue_cents, currency }
//   getUsers({ q, status, page, per_page }) -> { total, page, users }
//   getUser(id) -> { user, extra } | null
//   getPending() -> { users }
//   runAction(id, { action, plan, reason, actor }) -> { ok: true, user }   (lance erro com .status = 400 se não suportar)
//   getSubscriptions({ status }) -> { subscriptions }
//   getCampaigns() -> { campaigns }
const crypto = require('crypto');

const ACTIONS = ['approve', 'block', 'unblock', 'set_plan', 'reset_access'];
const MAX_SKEW_MS = 300_000;

function readRaw(req) {
  if (req.rawBody !== undefined) return Promise.resolve(Buffer.from(req.rawBody).toString('utf8'));
  if (req.method === 'GET' || req.method === 'HEAD') return Promise.resolve('');
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 1_000_000) reject(Object.assign(new Error('corpo grande demais'), { status: 413 }));
      else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function validSignature(key, req, rawBody) {
  const ts = req.get('x-fuse-timestamp') || '';
  const sig = req.get('x-fuse-signature') || '';
  if (!/^\d+$/.test(ts) || Math.abs(Date.now() - Number(ts)) > MAX_SKEW_MS || !/^[0-9a-f]{64}$/.test(sig)) return false;
  const expected = crypto.createHmac('sha256', key).update(`${ts}\n${req.method}\n${req.originalUrl}\n${rawBody}`).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(sig, 'hex'));
}

module.exports = function fuseAdmin({ key, appId, version = '0', handlers = {} }) {
  if (!key || key.length < 32) throw new Error('fuse-admin: FUSE_ADMIN_KEY ausente ou com menos de 32 caracteres');
  const h = handlers;
  const features = [
    ['health', true], ['metrics', h.getMetrics], ['users', h.getUsers && h.getUser], ['actions', h.runAction],
    ['pending', h.getPending], ['billing', h.getSubscriptions], ['campaigns', h.getCampaigns],
  ].filter(([, fn]) => fn).map(([name]) => name);

  return async function fuseAdminMiddleware(req, res) {
    const send = (status, body) => res.status(status).json(body);
    try {
      const rawBody = await readRaw(req);
      if (!validSignature(key, req, rawBody)) return send(401, { error: 'assinatura inválida' });
      const url = new URL(req.url, 'http://x');
      const q = Object.fromEntries(url.searchParams);
      const p = url.pathname.replace(/\/+$/, '') || '/';
      const m = req.method;
      const userMatch = p.match(/^\/users\/([^/]+)$/);
      const actionMatch = p.match(/^\/users\/([^/]+)\/actions$/);

      if (m === 'GET' && p === '/capabilities') return send(200, { version: '1', app: appId, features });
      if (m === 'GET' && p === '/health') return send(200, h.health ? await h.health() : { ok: true, version, checks: {} });
      if (m === 'GET' && p === '/metrics/summary' && h.getMetrics) return send(200, await h.getMetrics({ from: q.from, to: q.to }));
      if (m === 'GET' && p === '/users/pending' && h.getPending) return send(200, await h.getPending());
      if (m === 'GET' && p === '/users' && h.getUsers) {
        const page = Math.max(1, Number(q.page) || 1);
        const perPage = Math.min(200, Math.max(1, Number(q.per_page) || 50));
        return send(200, await h.getUsers({ q: q.q || '', status: q.status || '', page, per_page: perPage }));
      }
      if (m === 'GET' && userMatch && h.getUser) {
        const out = await h.getUser(decodeURIComponent(userMatch[1]));
        return out ? send(200, out) : send(404, { error: 'usuário não encontrado' });
      }
      if (m === 'POST' && actionMatch && h.runAction) {
        let body;
        try { body = JSON.parse(rawBody || '{}'); } catch { return send(400, { error: 'JSON inválido' }); }
        if (!ACTIONS.includes(body.action)) return send(400, { error: `ação não suportada: ${body.action}` });
        if (!String(body.reason || '').trim()) return send(400, { error: 'motivo obrigatório' });
        if (body.action === 'set_plan' && !body.plan) return send(400, { error: 'plano obrigatório' });
        return send(200, await h.runAction(decodeURIComponent(actionMatch[1]), {
          action: body.action, plan: body.plan, reason: String(body.reason), actor: String(body.actor || 'fuse-control'),
        }));
      }
      if (m === 'GET' && p === '/billing/subscriptions' && h.getSubscriptions) return send(200, await h.getSubscriptions({ status: q.status || '' }));
      if (m === 'GET' && p === '/campaigns' && h.getCampaigns) return send(200, await h.getCampaigns());
      return send(404, { error: 'rota não suportada por este app' });
    } catch (e) {
      const status = e.status >= 400 && e.status < 600 ? e.status : 500;
      return send(status, { error: status === 500 ? 'erro interno' : e.message });
    }
  };
};
