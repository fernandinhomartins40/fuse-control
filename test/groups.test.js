const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const sso = require('../src/sso');
const connector = require('../src/connector');
const views = require('../src/views');
const { groupOf, inGroup, alertsFor, stateFor } = require('../src/groups');
const catalog = require('../apps.json');

const apps = [
  { id: 'st', name: 'Startup Um', repo: 'st', tipo: 'startup', vps: 'B', domains: ['st.com.br'], containers: ['st-'] },
  { id: 'cli', name: 'Cliente Um', repo: 'cli', tipo: 'cliente', vps: 'B', domains: ['cli.com.br'], containers: ['cli-'] },
];

test('catálogo: 9 clientes; agência e o resto em startups; nenhum tipo a confirmar', () => {
  assert.deepStrictEqual(inGroup(catalog, 'clientes').map((a) => a.id).sort(),
    ['advocaciapitanga', 'dramarcela', 'dubena', 'ferraco', 'fusehotel', 'm2centerauto', 'makucho', 'rebequi', 'voxcelular']);
  assert.strictEqual(groupOf(catalog.find((a) => a.id === 'fuseagencia')), 'startups');
  assert.ok(catalog.every((a) => ['startup', 'cliente', 'agência'].includes(a.tipo)));
});

test('alertas: VPS nos dois painéis; de app só no painel do app', () => {
  const keys = (g) => alertsFor(['agent:B', 'disk:B', 'mem:B', 'ctr:B:solto', 'ctr:B:cli-web', 'ctr:B:st-web', 'site:cli.com.br', 'ssl:st.com.br', 'reg:cli.com.br', 'deploy:st'].map((key) => ({ key })), apps, g).map((a) => a.key);
  assert.deepStrictEqual(keys('clientes'), ['agent:B', 'disk:B', 'mem:B', 'ctr:B:solto', 'ctr:B:cli-web', 'site:cli.com.br', 'reg:cli.com.br']);
  assert.deepStrictEqual(keys('startups'), ['agent:B', 'disk:B', 'mem:B', 'ctr:B:solto', 'ctr:B:st-web', 'ssl:st.com.br', 'deploy:st']);
});

test('telas: cada painel mostra só o seu grupo; rateio sobre a VPS toda; esteira e auditoria separadas', async () => {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-grp-'));
  delete require.cache[require.resolve('../src/db')];
  const db = require('../src/db');
  const ctr = (Names) => ({ Names, State: 'running', Status: 'Up' });
  // Banco já semeado antes da mudança: cliente marcado como startup.
  db.prepare("INSERT INTO pipeline (repo, nome, tipo, etapa, notas, atualizado_em) VALUES ('cli', 'Cliente Um', 'startup', 'beta', 'nota', 1), ('st', 'Startup Um', 'startup', 'produção', null, 1)").run();
  db.prepare("INSERT INTO costs (app_id, description, amount_cents, period, category) VALUES ('vps:B', 'KVM', 10000, 'mensal', 'vps'), ('geral', 'Contador', 5000, 'mensal', 'outro'), ('st', 'API', 700, 'mensal', 'api')").run();
  const audit = require('../src/audit')(db);
  audit({ action: 'a.cliente', appId: 'cli' });
  audit({ action: 'a.startup', appId: 'st' });
  audit({ action: 'esteira.atualizar', target: 'cli' });
  const loadState = () => ({
    apps, reports: { B: { at: 1, data: { disk: [0, 0], mem: [0, 0], containers: [ctr('st-1'), ctr('st-2'), ctr('st-3'), ctr('cli-1')] } } },
    checks: {}, deploys: {}, registrations: {}, now: 1, vpsList: ['B'], vpsInfo: {}, owner: 'o', hasGithub: true, isCatalogued: () => true,
    openAlerts: [], closedAlerts: [],
  });
  const ctx = { db, apps, views, audit, loadState, owner: 'o', requireLogin: (q, r, n) => n(), form: express.urlencoded({ extended: false }) };
  const app = express();
  for (const r of ['conector', 'financeiro', 'esteira']) require(`../src/routes/${r}`)(app, ctx);
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const get = async (p) => (await fetch(url + p)).text();
  const post = (p, body) => fetch(url + p, { method: 'POST', redirect: 'manual', body: new URLSearchParams(body) });
  try {
    assert.deepStrictEqual(db.prepare("SELECT tipo, etapa, notas FROM pipeline WHERE repo = 'cli'").get(), { tipo: 'cliente', etapa: 'beta', notas: 'nota' });
    for (const p of ['/metricas', '/financeiro', '/esteira']) {
      const s = await get(p), c = await get(`/clientes${p}`);
      assert.ok(s.includes('Startup Um') && !s.includes('Cliente Um'), `startups ${p}`);
      assert.ok(c.includes('Cliente Um') && !c.includes('Startup Um'), `clientes ${p}`);
    }
    assert.match(await get('/clientes/usuarios'), /0 de 1 apps/);
    assert.ok(!require('../src/dashboard').overviewPage(stateFor(loadState(), 'clientes'), { p: require('../src/pulse').read(db, inGroup(apps, 'clientes')), credits: [], costs: 0, audit: [], analysis: null, campaigns: null }).includes('Startup Um'));

    // VPS 100,00 -> 3/4 startups (75,00) e 1/4 cliente (25,00); geral e custo direto só em startups.
    const cost = (html) => html.match(/Custo mensal<\/span><b>R\$\s?([\d.,]+)/)[1];
    assert.strictEqual(cost(await get('/clientes/financeiro')), '25,00');
    assert.strictEqual(cost(await get('/financeiro')), '132,00');

    const novo = { app_id: 'cli', description: 'x', amount: '1', period: 'mensal', category: 'outro' };
    assert.strictEqual((await post('/financeiro/custos', novo)).status, 400, 'custo de cliente não entra pelo painel Startups');
    assert.strictEqual((await post('/clientes/financeiro/custos/1/remover', {})).status, 404, 'custo da VPS não sai pelo painel Clientes');
    assert.strictEqual((await post('/clientes/financeiro/custos', novo)).headers.get('location'), '/clientes/financeiro');

    const cells = (html) => [...html.matchAll(/<tr><td class="muted">[^<]*<\/td><td><b>([^<]+)/g)].map((m) => m[1]);
    assert.deepStrictEqual(cells(await get('/auditoria?grupo=clientes')), ['Criou custo', 'Atualizou a esteira', 'a.cliente']);
    assert.deepStrictEqual(cells(await get('/auditoria?grupo=startups')), ['a.startup']);
    assert.strictEqual(cells(await get('/auditoria')).length, 4);
    assert.strictEqual((await fetch(`${url}/usuarios/cli/1`)).status, 404);

    const tools = require('../src/routes/mcp').buildTools(ctx);
    assert.deepStrictEqual(tools.listar_apps.run({ grupo: 'clientes' }).map((a) => a.id), ['cli']);
    assert.strictEqual(tools.listar_apps.run({}).length, 2);
    assert.throws(() => tools.listar_apps.run({ grupo: 'x' }), /grupo inválido/);
    const fin = await tools.financeiro.run({ grupo: 'startups' });
    assert.deepStrictEqual([fin.custo_geral_mensal, fin.apps.map((a) => [a.app, a.custo_mensal])], [50, [['st', 82]]]);
  } finally {
    server.close();
    db.close();
  }
});

test('campanhas: usuários de app de cliente são recusados como público', async () => {
  const SECRET = 's'.repeat(40);
  const app = express();
  const orig = { ...connector };
  let calls = 0;
  connector.appsWithConnector = (list) => list;
  connector.call = async () => { calls++; return { total: 0, users: [] }; };
  require('../src/routes/campanhas')(app, { apps }, { CAMPANHAS_SSO_SECRET: SECRET });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const get = (p) => fetch(`http://127.0.0.1:${server.address().port}/internal/audiences${p}`, { headers: { 'X-Fuse-Auth': sso.sign(SECRET) } });
  try {
    assert.deepStrictEqual((await (await get('')).json()).apps.map((a) => a.id), ['st']);
    assert.strictEqual((await get('/cli')).status, 403);
    assert.strictEqual(calls, 0, 'nem consulta o app do cliente');
    assert.strictEqual((await get('/st')).status, 200);
  } finally {
    Object.assign(connector, orig);
    server.close();
  }
});
