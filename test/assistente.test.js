const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const connector = require('../src/connector');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-ast-'));
delete require.cache[require.resolve('../src/db')];
const db = require('../src/db');
const pulse = require('../src/pulse');
const assistant = require('../src/assistant');
const { rich } = require('../src/dashboard');

const DAY = 86_400_000;
process.env.FUSE_KEY_UM = 'k'; process.env.FUSE_KEY_DOIS = 'k';
const NOW = Date.parse('2026-12-11T15:00:00-03:00');
const apps = [
  { id: 'um', name: 'App Um', tipo: 'startup', vps: 'B', repo: 'um', domains: ['um.com.br'], containers: ['um-'], connector: 'https://x' },
  { id: 'dois', name: 'App Dois', tipo: 'startup', vps: 'B', repo: 'dois', domains: [], containers: [], connector: 'https://y' },
];

test('números: lê 14 dias uma vez, depois só ontem e hoje; falha de um app não apaga o último valor', async () => {
  const orig = { ...connector };
  const calls = [];
  let down = false;
  connector.appsWithConnector = (list) => list.filter((a) => a.connector);
  connector.capabilities = async () => ({ features: ['metrics', 'users', 'pending', 'billing'] });
  connector.call = async (a, m, p) => {
    if (down && a.id === 'dois') throw new Error('sem resposta');
    calls.push(`${a.id} ${p}`);
    if (p.startsWith('/metrics')) {
      const q = new URLSearchParams(p.split('?')[1]);
      const days = (Date.parse(q.get('to')) - Date.parse(q.get('from'))) / DAY;
      return days > 2 ? { signups: 99, active_monthly: 40, active_daily: 5, paying: 3, revenue_cents: 1000 } : { signups: a.id === 'um' ? (Date.parse(q.get('from')) > NOW - 7 * DAY ? 4 : 2) : 1, revenue_cents: 0 };
    }
    if (p === '/users/pending') return { users: [{}, {}] };
    if (p.startsWith('/users')) return { total: 50, users: [] };
    return { subscriptions: [{ status: 'active', amount_cents: 2000, interval: 'month' }, { status: 'past_due' }] };
  };
  try {
    await pulse.collect(db, apps, NOW);
    const daily = calls.filter((c) => c.startsWith('um /metrics')).length;
    assert.strictEqual(daily, 15, '30 dias + 14 dias');
    const p = pulse.read(db, apps, NOW);
    assert.strictEqual(p.byApp.um.week, 28);
    assert.strictEqual(p.byApp.um.before, 14);
    assert.deepStrictEqual([p.week, p.before, p.mau, p.pending, p.mrr, p.pastDue, p.users], [35, 21, 80, 4, 4000, 2, 100]);
    assert.strictEqual(p.days.at(-1).day, '2026-12-11');

    calls.length = 0;
    down = true;
    await pulse.collect(db, apps, NOW + 60_000);
    assert.strictEqual(calls.filter((c) => c.startsWith('um /metrics')).length, 3, 'só 30 dias, ontem e hoje');
    const again = pulse.read(db, apps, NOW);
    assert.strictEqual(again.byApp.dois.mau, 40, 'mantém o último número');
    assert.match(again.byApp.dois.error, /sem resposta/);
  } finally {
    Object.assign(connector, orig);
  }
});

test('observações: queda de cadastros, fila de aprovação, atraso e app que não responde', () => {
  const p = { before: 100, week: 60, pending: 2, pastDue: 1, byApp: { um: { app: apps[0], at: 1, week: 1, before: 10, signups30: 5 }, dois: { app: apps[1], at: 1, week: 5, before: 5, signups30: 0, error: 'sem resposta' } } };
  const state = { group: 'startups', openAlerts: [{ key: 'site:um.com.br', level: 'critical', msg: 'x' }, { key: 'reg:um.com.br', msg: 'App Um: domínio um.com.br VENCIDO há 3 dia(s)' }] };
  const seen = assistant.observe(state, p);
  const text = seen.map((o) => o.text).join(' | ');
  assert.strictEqual(seen[0].tone, 'bad');
  for (const t of ['um.com.br está fora do ar', 'Um domínio já venceu', 'caíram 40%', 'App Um perdeu ritmo', '2 pessoas esperam', '1 assinatura está atrasada', 'Sem nenhum cadastro em 30 dias: App Dois', 'Não consegui ler os números de App Dois']) assert.ok(text.includes(t), t);
  assert.ok(!seen.some((o) => o.tone === 'good'));
});

test('retrato para a IA: só números, sem dados de pessoas', () => {
  const state = { apps, now: NOW, reports: {}, checks: {}, openAlerts: [], vpsList: ['B'], vpsInfo: {}, registrations: {} };
  const json = JSON.stringify(assistant.snapshot(db, state));
  assert.ok(json.includes('"cadastros_7_dias":35'));
  assert.doesNotMatch(json, /@|email|telefone|phone/i);
});

test('texto da IA: escapa HTML; só negrito e listas', () => {
  assert.strictEqual(rich('Olá <script>x</script> **forte**\n- um\n- dois\nfim'), '<p>Olá &lt;script&gt;x&lt;/script&gt; <b>forte</b></p><ul><li>um</li><li>dois</li></ul><p>fim</p>');
});

test('análise: lê os itens da lista e some depois de um dia', () => {
  db.prepare('INSERT INTO assistant (at, role, text) VALUES (?, ?, ?)').run(NOW, 'analise', 'Resumo:\n- Renove **x.com**\n2) Olhe o disco\n');
  assert.deepStrictEqual(assistant.analysisItems(db, NOW).items, ['Renove **x.com**', 'Olhe o disco']);
  assert.strictEqual(assistant.analysisItems(db, NOW + 2 * DAY), null);
});

test('Fuseco: lê com ferramentas sozinho e só muda algo depois do "pode"', async (t) => {
  const Database = require('better-sqlite3');
  const assistant = require('../src/assistant');
  const db = new Database(':memory:');
  db.exec('CREATE TABLE assistant (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, role TEXT, text TEXT)');
  const ran = [];
  const tools = {
    esteira: { description: 'lista', inputSchema: {}, run: () => { ran.push('esteira'); return [{ repo: 'garfeed', etapa: 'beta' }]; } },
    mover_esteira: { description: 'move', inputSchema: {}, run: (a) => { ran.push('mover'); return { repo: a.repo, de: 'beta', para: a.etapa }; } },
    buscar_usuarios: { description: 'pessoal', inputSchema: {}, run: () => { throw new Error('não pode'); } },
  };
  const replies = [
    { tool_calls: [{ id: '1', function: { name: 'esteira', arguments: '{}' } }] },
    { tool_calls: [{ id: '2', function: { name: 'mover_esteira', arguments: '{"repo":"garfeed","etapa":"producao"}' } }] },
    { content: 'Vou mover o Garfeed para produção. Posso?' },
  ];
  const sent = [];
  const real = global.fetch;
  t.after(() => { global.fetch = real; delete process.env.FUSAI_API_KEY; });
  process.env.FUSAI_API_KEY = 'x';
  global.fetch = async (url, opts) => { sent.push(JSON.parse(opts.body)); return new Response(JSON.stringify({ choices: [{ message: replies.shift() }] })); };
  const text = await assistant.converse(db, [{ role: 'user', content: 'manda o garfeed pra produção' }], tools);
  assert.strictEqual(text, 'Vou mover o Garfeed para produção. Posso?');
  assert.deepStrictEqual(ran, ['esteira'], 'leu sozinho, ainda não moveu');
  assert.deepStrictEqual(sent[0].tools.map((x) => x.function.name), ['esteira', 'mover_esteira'], 'ferramenta de dado pessoal nunca vai para a IA');
  assert.match(assistant.describe(assistant.pending(db)), /Mover garfeed para producao/);
  assert.match(await assistant.confirm(db, tools), /garfeed foi de beta para producao/);
  assert.deepStrictEqual(ran, ['esteira', 'mover']);
  assert.strictEqual(await assistant.confirm(db, tools), null, 'não executa duas vezes');
});
