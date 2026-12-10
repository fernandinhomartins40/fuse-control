const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fs = require('fs');
const { computeProblems, syncAlerts, MIN, DAY } = require('../src/monitor');

const now = 1_800_000_000_000;
const apps = [
  { id: 'g', name: 'Garfeed', repo: 'garfeed', vps: 'B', domains: ['garfeed.com.br'], containers: ['garfeed-'] },
];
const report = (containers, extra = {}) => ({ at: now - MIN, data: { cpus: 4, load1: 1, disk: [100, 50], mem: [100, 50], containers, ...extra } });
const ctr = (Names, State, Status) => ({ Names, State, Status, Image: 'x' });
const base = { apps, vpsList: ['B'], checks: {}, deploys: {}, now };
const keys = (s) => computeProblems(s).map((p) => p.key).sort();

test('sem problemas, sem alertas', () => {
  assert.deepStrictEqual(keys({ ...base, reports: { B: report([ctr('garfeed-api-1', 'running', 'Up 3 weeks (healthy)')]) } }), []);
});

test('loop, unhealthy e parado do catálogo viram alerta; init e fora do catálogo não', () => {
  const r = report([
    ctr('garfeed-redis-1', 'restarting', 'Restarting (1) 5 seconds ago'),
    ctr('garfeed-api-1', 'running', 'Up 2 hours (unhealthy)'),
    ctr('garfeed-worker-1', 'exited', 'Exited (1) 2 hours ago'),
    ctr('garfeed-minio-init-1', 'exited', 'Exited (0) 3 weeks ago'),
    ctr('outro-app', 'exited', 'Exited (0) 1 day ago'),
  ]);
  assert.deepStrictEqual(keys({ ...base, reports: { B: r } }), ['ctr:B:garfeed-api-1', 'ctr:B:garfeed-redis-1', 'ctr:B:garfeed-worker-1']);
});

test('agente calado, disco cheio, site fora, SSL vencendo, deploy falho', () => {
  assert.deepStrictEqual(keys({ ...base, reports: {} }), ['agent:B']);
  assert.deepStrictEqual(keys({ ...base, reports: { B: { ...report([]), at: now - 6 * MIN } } }), ['agent:B']);
  const p = computeProblems({ ...base, reports: { B: report([], { disk: [100, 91] }) } });
  assert.deepStrictEqual(p.map((x) => [x.key, x.level]), [['disk:B', 'critical']]);
  const s = {
    ...base,
    reports: { B: report([]) },
    checks: { 'garfeed.com.br': { ok: 0, status: 502, cert_expires: now + 5 * DAY } },
    deploys: { garfeed: { conclusion: 'failure' } },
  };
  assert.deepStrictEqual(keys(s), ['deploy:garfeed', 'site:garfeed.com.br', 'ssl:garfeed.com.br']);
});

test('syncAlerts abre uma vez e fecha quando some', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-'));
  process.env.DATA_DIR = dir;
  delete require.cache[require.resolve('../src/db')];
  const db = require('../src/db');
  const p = [{ key: 'k1', level: 'critical', msg: 'x' }];
  assert.strictEqual(syncAlerts(db, p, now), 1);
  assert.strictEqual(syncAlerts(db, p, now + MIN), 0);
  syncAlerts(db, [], now + 2 * MIN);
  const rows = db.prepare('SELECT * FROM alerts').all();
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].closed_at, now + 2 * MIN);
  db.close();
});

test('nome registrável e alertas de registro', () => {
  const { registrable } = require('../src/monitor');
  assert.strictEqual(registrable('zap.fuselink.com.br'), 'fuselink.com.br');
  assert.strictEqual(registrable('app.pdv2cloud.com'), 'pdv2cloud.com');
  assert.strictEqual(registrable('aprenderia.site'), 'aprenderia.site');
  const s = (reg) => ({ ...base, reports: { B: report([]) }, registrations: { 'garfeed.com.br': reg } });
  assert.deepStrictEqual(computeProblems(s({ registered: 1, expires: now - 2 * DAY })).map((p) => [p.key, p.level]), [['reg:garfeed.com.br', 'critical']]);
  assert.strictEqual(computeProblems(s({ registered: 1, expires: now + 20 * DAY }))[0].level, 'warning');
  assert.deepStrictEqual(computeProblems(s({ registered: 1, expires: now + 90 * DAY })), []);
  assert.match(computeProblems(s({ registered: 0, expires: null }))[0].msg, /não está registrado/);
});
