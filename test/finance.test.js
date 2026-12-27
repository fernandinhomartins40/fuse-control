const test = require('node:test');
const assert = require('node:assert');
const { monthly, revenueOf, oneTime, vpsShares, allocateCosts } = require('../src/finance');
const { parseCents } = require('../src/routes/financeiro');
const { seedRows, STAGES, DEV, EMPTY } = require('../src/pipeline-seed');
const catalog = require('../apps.json');

const apps = [
  { id: 'x', name: 'X', vps: 'A', containers: ['x-'] },
  { id: 'y', name: 'Y', vps: 'A', containers: ['y-'] },
  { id: 'z', name: 'Z', vps: 'B', containers: ['z-'] },
];
const ctr = (Names) => ({ Names, State: 'running', Status: 'Up' });

test('mensalização', () => {
  assert.strictEqual(monthly(1200, 'mensal'), 1200);
  assert.strictEqual(monthly(106788, 'anual'), 8899);
  assert.strictEqual(monthly(12000, 'year'), 1000);
});

test('receita recorrente: só ativos somam; anual vira /12', () => {
  const r = revenueOf([
    { status: 'active', amount_cents: 4990, interval: 'month' },
    { status: 'active', amount_cents: 47880, interval: 'year' },
    { status: 'past_due', amount_cents: 4990, interval: 'month' },
    { status: 'trialing', amount_cents: 4990, interval: 'month' },
    { status: 'canceled', amount_cents: 4990, interval: 'month' },
  ]);
  assert.deepStrictEqual(r, { mrr_cents: 4990 + 3990, active: 2, past_due: 1, trialing: 1 });
  assert.deepStrictEqual(revenueOf(undefined), { mrr_cents: 0, active: 0, past_due: 0, trialing: 0 });
});

test('venda avulsa não conta de novo o que já é mensalidade', () => {
  assert.strictEqual(oneTime(324900, 0), 324900);
  assert.strictEqual(oneTime(324900, undefined), 324900);
  assert.strictEqual(oneTime(108830, 108830), 0);
  assert.strictEqual(oneTime(undefined, 0), 0);
});

test('rateio da VPS por contêineres e fallback igualitário', () => {
  assert.deepStrictEqual(vpsShares(apps, 'A', { containers: [ctr('x-1'), ctr('x-2'), ctr('x-3'), ctr('y-1'), ctr('outro')] }), { x: 0.75, y: 0.25 });
  assert.deepStrictEqual(vpsShares(apps, 'A', null), { x: 0.5, y: 0.5 });
});

test('custos: direto, rateado e geral; margem', () => {
  const reports = { A: { data: { containers: [ctr('x-1'), ctr('x-2'), ctr('x-3'), ctr('y-1')] } } };
  const { perApp, general } = allocateCosts([
    { app_id: 'vps:A', amount_cents: 120000, period: 'anual' }, // 10000/mês -> x 7500, y 2500
    { app_id: 'z', amount_cents: 500, period: 'mensal' },
    { app_id: 'geral', amount_cents: 1699, period: 'mensal' },
  ], apps, reports);
  assert.deepStrictEqual(perApp, { x: 7500, y: 2500, z: 500 });
  assert.strictEqual(general, 1699);
});

test('valor digitado em reais', () => {
  assert.strictEqual(parseCents('1.067,88'), 106788);
  assert.strictEqual(parseCents('1067,88'), 106788);
  assert.strictEqual(parseCents('1067.88'), 106788);
  assert.strictEqual(parseCents('R$ 16,99'), 1699);
  assert.strictEqual(parseCents('abc'), null);
  assert.strictEqual(parseCents('-5'), null);
});

test('semente da esteira: 33 em produção, 24 em desenvolvimento, 16 ideias, sem repetidos', () => {
  const rows = seedRows(catalog);
  const by = (e) => rows.filter((r) => r.etapa === e).length;
  assert.strictEqual(by('produção'), 33);
  assert.strictEqual(by('desenvolvimento'), DEV.length);
  assert.strictEqual(DEV.length, 24);
  assert.strictEqual(by('ideia'), EMPTY.length);
  assert.strictEqual(EMPTY.length, 16);
  assert.strictEqual(new Set(rows.map((r) => r.repo)).size, rows.length);
  assert.ok(rows.every((r) => STAGES.includes(r.etapa)));
  assert.strictEqual(rows.find((r) => r.repo === 'panic-som-auto-center').tipo, 'cliente');
});
