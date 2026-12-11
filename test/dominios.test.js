const test = require('node:test');
const assert = require('node:assert');
const { describe } = require('../src/domains');
const { computeProblems, DAY } = require('../src/monitor');
const { alertsFor } = require('../src/groups');

const now = Date.UTC(2026, 11, 11);
const apps = [{ id: 'a', name: 'App A', repo: 'a', tipo: 'startup', vps: 'A', domains: ['x.a.com.br'], containers: [] }];
const ctx = { apps, vpsInfo: { A: '1.1.1.1' }, now, registrations: { 'a.com.br': { registered: 1, expires: now - 2 * DAY }, 'sumiu.com': { registered: 0 } } };
const row = (o) => ({ expires: null, project: null, muted: 0, ip: null, ...o });

test('domínio: quem usa, validade e situação', () => {
  const a = describe(row({ name: 'a.com.br', expires: now + 99 * DAY }), ctx);
  assert.deepStrictEqual([a.use, a.days, a.level], ['app', -2, 'critical'], 'vale a data do registro, não a da lista');
  assert.deepStrictEqual([describe(row({ name: 'sumiu.com' }), ctx).missing, describe(row({ name: 'sumiu.com' }), ctx).level], [true, 'critical']);
  assert.strictEqual(describe(row({ name: 'v.com', ip: '1.1.1.1' }), ctx).use, 'servidor');
  assert.strictEqual(describe(row({ name: 'r.com', project: 'repo' }), ctx).use, 'reservado');
  const livre = describe(row({ name: 'l.com', expires: now + 20 * DAY }), ctx);
  assert.deepStrictEqual([livre.use, livre.level], ['livre', 'warning']);
});

test('lembretes: domínio sem app também avisa; "não vou renovar" silencia; um aviso por domínio', () => {
  const run = (domains) => computeProblems({ reports: {}, checks: {}, deploys: {}, vpsList: [], ...ctx, domains }).map((p) => p.key).sort();
  assert.deepStrictEqual(run([row({ name: 'a.com.br' }), row({ name: 'l.com', expires: now + 3 * DAY })]), ['reg:a.com.br', 'reg:l.com']);
  assert.deepStrictEqual(run([row({ name: 'a.com.br', muted: 1 }), row({ name: 'l.com', expires: now + 3 * DAY, muted: 1 })]), []);
  assert.deepStrictEqual(alertsFor([{ key: 'reg:l.com' }], apps, 'clientes'), []);
  assert.strictEqual(alertsFor([{ key: 'reg:l.com' }], apps, 'startups').length, 1);
});
