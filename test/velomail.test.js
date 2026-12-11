const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const views = require('../src/views');

// Monta só a área VeloMail com um VeloMail falso respondendo pelo fetch.
async function setup(t, reply) {
  process.env.FUSE_KEY_VELOMAIL = 'k'.repeat(40);
  const real = global.fetch;
  const calls = [];
  global.fetch = async (url, opts = {}) => {
    const u = new URL(url);
    if (u.hostname !== 'www.velomail.com.br') return real(url, opts);
    const call = { path: u.pathname.replace('/api/fuse-admin/v1/internal', '') + u.search, method: opts.method || 'GET', body: opts.body && JSON.parse(opts.body) };
    calls.push(call);
    const r = reply(call) ?? {};
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 });
  };
  const audits = [];
  const app = express();
  const ctx = { apps: [{ id: 'velomail', name: 'VeloMail', connector: 'https://www.velomail.com.br/api' }], views, requireLogin: (q, s, n) => n(), form: express.urlencoded({ extended: false }), audit: (a) => audits.push(a) };
  require('../src/routes/velomail')(app, ctx);
  const server = app.listen(0);
  t.after(() => { server.close(); global.fetch = real; delete process.env.FUSE_KEY_VELOMAIL; });
  const base = `http://127.0.0.1:${server.address().port}`;
  const send = (path, fields) => real(base + path, { method: 'POST', body: new URLSearchParams(fields), redirect: 'manual' });
  const page = async (path) => (await real(base + path)).text();
  return { calls, audits, send, page };
}

const PLANS = { success: true, data: { plans: [{ id: 1, slug: 'free', name: 'Grátis', is_active: true }] } };
const DETAIL = {
  success: true,
  data: {
    account: { id: 7, name: '<Ana>', email: 'ana@x.com', is_active: true, plan_name: 'free', plan_status: 'active', override_emails_per_day: 500 },
    plan: { slug: 'free', name: 'Grátis', source: 'subscription', status: 'active', limits: { emailsPerMinute: 10, emailsPerHour: 100, emailsPerDay: 500, emailsPerMonth: 3000, domainsLimit: 1, webhooksLimit: 1 }, plan_limits: { emailsPerDay: 100 } },
    usage: { emailsLastHour: 50, emailsToday: 450, emailsThisMonth: 1000, domains: 1, activeWebhooks: 0 },
    stats: {},
  },
};

test('conta: mostra plano, limite próprio e uso, sem HTML do cliente', async (t) => {
  const { page } = await setup(t, (c) => ({ body: c.path.startsWith('/super-admin/plans') ? PLANS : DETAIL }));
  const html = await page('/velomail/contas/7');
  assert.match(html, /&lt;Ana&gt;/);
  assert.doesNotMatch(html, /<Ana>/);
  assert.match(html, /name="emailsPerDay" value="500"/);
  assert.match(html, /450 de 500/);
});

test('conta: salva plano e limites no formato do VeloMail e registra', async (t) => {
  const { calls, audits, send, page } = await setup(t, (c) => ({ body: c.method === 'PATCH' ? { success: true, data: {} } : c.path.startsWith('/super-admin/plans') ? PLANS : DETAIL }));
  const r = await send('/velomail/contas/7/plano', { plan_name: 'free', status: 'active', expires_at: '2027-01-31', emailsPerDay: '1.000', emailsPerHour: '', notes: '', reason: 'upgrade' });
  assert.strictEqual(r.status, 303);
  const patch = calls.find((c) => c.method === 'PATCH');
  assert.strictEqual(patch.path, '/super-admin/accounts/7/plan');
  assert.deepStrictEqual([patch.body.overrides.emailsPerDay, patch.body.overrides.emailsPerHour, patch.body.expires_at], [1000, null, '2027-02-01T02:59:59.000Z']);
  assert.strictEqual(audits[0].action, 'velomail.conta.plano');
  assert.match(await page('/velomail/contas/7'), /Plano e limites salvos/);
});

test('conta da casa: cria o plano interno se faltar e aplica sem prazo', async (t) => {
  const { calls, send } = await setup(t, (c) => ({ body: c.path.startsWith('/super-admin/accounts?') ? { data: { accounts: [] } } : c.path === '/super-admin/plans' && c.method === 'GET' ? PLANS : { data: {} } }));
  await send('/velomail/contas/7/casa', {});
  const create = calls.find((c) => c.method === 'POST');
  assert.deepStrictEqual([create.body.slug, create.body.monthly_price_cents, create.body.is_active, create.body.emails_per_month], ['casa', 0, false, 100_000_000]);
  const patch = calls.find((c) => c.method === 'PATCH');
  assert.deepStrictEqual([patch.path, patch.body.plan_name, patch.body.expires_at], ['/super-admin/accounts/7/plan', 'casa', null]);
});

test('chave de startup: criada na conta da casa e mostrada uma vez só', async (t) => {
  const { calls, send, page } = await setup(t, (c) => {
    if (c.path.startsWith('/super-admin/accounts?')) return { body: { data: { accounts: [{ id: 3, email: 'casa@x.com' }] } } };
    if (c.method === 'POST') return { status: 201, body: { api_key: { key_name: 'Fuse Aprova' }, key: 're_SEGREDO123' } };
    return { body: { api_keys: [] } };
  });
  await send('/velomail/startups/chaves', { key_name: 'Fuse Aprova', permissions: 'email:send' });
  const create = calls.find((c) => c.method === 'POST');
  assert.deepStrictEqual([create.path, create.body.permissions], ['/accounts/3/keys', ['email:send']]);
  assert.match(await page('/velomail/startups'), /re_SEGREDO123/);
  assert.doesNotMatch(await page('/velomail/startups'), /re_SEGREDO123/);
});
