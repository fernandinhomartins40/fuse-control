// Créditos das IAs que a Fusai revende: quanto resta na conta principal de cada uma, em quantos dias acaba e o aviso.
const connector = require('./connector');
const { DAY } = require('./monitor');

const LOW_USD = 5; // avisa abaixo disto, se o usuário não escolheu outro valor
const CNY_USD = 0.14; // shortcut: câmbio fixo do yuan, trocar por cotação se uma conta em yuan for usada de verdade

// IAs conhecidas: o usuário só cola a chave. [código, nome, endereço da API, onde criar a chave, onde comprar crédito]
const PRESETS = [
  ['deepseek', 'DeepSeek', 'https://api.deepseek.com/v1', 'https://platform.deepseek.com/api_keys', 'https://platform.deepseek.com/top_up'],
  ['moonshot', 'Moonshot (Kimi)', 'https://api.moonshot.ai/v1', 'https://platform.moonshot.ai/console/api-keys', 'https://platform.moonshot.ai/console/pay'],
  ['zhipu', 'Z.ai (GLM)', 'https://api.z.ai/api/paas/v4', 'https://z.ai/manage-apikey/apikey-list', 'https://z.ai/manage-apikey/billing'],
  ['qwen', 'Alibaba (Qwen)', 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', 'https://bailian.console.alibabacloud.com', 'https://usercenter2-intl.aliyun.com/billing'],
  ['minimax', 'MiniMax', 'https://api.minimax.io/v1', 'https://platform.minimax.io', 'https://platform.minimax.io'],
  ['openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1', 'https://openrouter.ai/settings/keys', 'https://openrouter.ai/settings/credits'],
  ['openai', 'OpenAI (ChatGPT)', 'https://api.openai.com/v1', 'https://platform.openai.com/api-keys', 'https://platform.openai.com/settings/organization/billing'],
  ['gemini', 'Google Gemini', 'https://generativelanguage.googleapis.com/v1beta/openai', 'https://aistudio.google.com/apikey', 'https://aistudio.google.com/apikey'],
  ['xai', 'xAI (Grok)', 'https://api.x.ai/v1', 'https://console.x.ai', 'https://console.x.ai'],
  ['mistral', 'Mistral', 'https://api.mistral.ai/v1', 'https://console.mistral.ai/api-keys', 'https://console.mistral.ai/billing'],
  ['groq', 'Groq', 'https://api.groq.com/openai/v1', 'https://console.groq.com/keys', 'https://console.groq.com/settings/billing'],
  ['siliconflow', 'SiliconFlow', 'https://api.siliconflow.com/v1', 'https://cloud.siliconflow.com/account/ak', 'https://cloud.siliconflow.com/expensebill'],
].map(([slug, name, baseUrl, keyUrl, topupUrl]) => ({ slug, name, baseUrl, keyUrl, topupUrl }));

const host = (url) => { try { return new URL(url).hostname; } catch { return ''; } };
const presetOf = (baseUrl) => PRESETS.find((p) => host(p.baseUrl) === host(baseUrl));
const usd = (n) => `US$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Situação do crédito de uma IA. `manual` = saldo e aviso informados pelo usuário.
function assess(p, manual, now) {
  const using = p.status === 'ACTIVE' && p.hasKey;
  let balance = null, source = null;
  if (p.balance) { balance = p.balance.amount * (p.balance.currency === 'CNY' ? CNY_USD : 1); source = 'api'; }
  else if (manual?.amount != null) { balance = manual.amount - (p.spentUsd.since || 0); source = 'manual'; }
  // O ritmo mais rápido entre 3 e 7 dias: um aumento recente de uso adianta o aviso.
  const daily = Math.max(p.spentUsd.d3 / 3, p.spentUsd.d7 / 7);
  const days = balance !== null && daily > 0 ? Math.max(0, Math.floor(balance / daily)) : null;
  const low = manual?.low ?? LOW_USD;
  const when = days === null ? '' : days < 1 ? ', acaba hoje' : `, dura mais ${days} ${days === 1 ? 'dia' : 'dias'}`;
  let level = 'ok', msg = '';
  if (!using) level = '';
  else if (p.keyError) [level, msg] = ['critical', `a chave da ${p.name} se perdeu: cole de novo`];
  else if (/HTTP 401/.test(p.balanceError || '')) [level, msg] = ['critical', `a ${p.name} recusou a chave`];
  else if (balance === null) level = 'unknown';
  else if (balance <= 0) [level, msg] = ['critical', `o crédito da ${p.name} acabou`];
  else if (days !== null && days < 3) [level, msg] = ['critical', `crédito da ${p.name} acabando: ${usd(balance)}${when}`];
  else if (balance < low || (days !== null && days < 7)) [level, msg] = ['warning', `crédito da ${p.name} baixo: ${usd(balance)}${when}`];
  return { ...p, using, balanceUsd: balance, source, daily, days, low, level, msg, topupUrl: presetOf(p.baseUrl)?.topupUrl || null, staleMs: now - p.at };
}

function all(db, now = Date.now()) {
  const manual = Object.fromEntries(db.prepare('SELECT * FROM ai_manual').all().map((m) => [m.provider_id, m]));
  return db.prepare('SELECT * FROM ai_credits ORDER BY rowid').all().map((r) => assess({ ...JSON.parse(r.json), at: r.at }, manual[r.provider_id], now));
}

// Alertas para monitor.computeProblems.
function problems(db, now = Date.now()) {
  const list = all(db, now);
  const out = list.filter((p) => p.msg).map((p) => ({ key: `ai:${p.id}`, level: p.level, msg: `FusAI: ${p.msg}` }));
  if (list.length && Math.min(...list.map((p) => p.staleMs)) > DAY / 8) out.push({ key: 'ai:sem-dados', level: 'warning', msg: 'FusAI: faz mais de 3 horas que não consigo ler os créditos das IAs' });
  return out;
}

async function refresh(db, app) {
  if (!app || !connector.appsWithConnector([app]).length) return;
  const since = db.prepare('SELECT provider_id, at FROM ai_manual WHERE amount IS NOT NULL').all().map((m) => `${m.provider_id}:${m.at}`).join(',');
  const { providers } = await connector.call(app, 'GET', `/internal/admin/providers/credits${since ? `?${new URLSearchParams({ since })}` : ''}`);
  const old = Object.fromEntries(db.prepare('SELECT * FROM ai_credits').all().map((r) => [r.provider_id, JSON.parse(r.json)]));
  const ins = db.prepare('INSERT INTO ai_credits (provider_id, at, json) VALUES (?, ?, ?)');
  db.transaction(() => {
    db.prepare('DELETE FROM ai_credits').run();
    for (const p of providers) {
      // Falha passageira ao ler o saldo não apaga o último valor conhecido.
      if (p.balanceError && !p.balance) p.balance = old[p.id]?.balance || null;
      ins.run(p.id, Date.now(), JSON.stringify(p));
    }
  })();
}

// E-mail (enviado pela Fusai ao dono): uma vez por problema, e de novo só se piorar. Um problema que some só é
// esquecido depois de 1 dia, para um saldo no limite não gerar e-mail a cada leitura.
async function notify(db, app, now = Date.now()) {
  if (!app || !connector.appsWithConnector([app]).length) return;
  const list = problems(db, now);
  const sent = Object.fromEntries(db.prepare('SELECT * FROM ai_mailed').all().map((r) => [r.key, r]));
  const fresh = list.filter((p) => !sent[p.key] || (p.level === 'critical' && sent[p.key].level !== 'critical'));
  if (fresh.length) await connector.call(app, 'POST', '/notify', { lines: fresh.map((p) => { const t = p.msg.replace('FusAI: ', ''); return `${t[0].toUpperCase()}${t.slice(1)}.`; }) });
  const open = new Set(list.map((p) => p.key));
  const up = db.prepare('INSERT INTO ai_mailed (key, level, at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET at = excluded.at, level = excluded.level');
  db.transaction(() => {
    for (const p of list) up.run(p.key, sent[p.key]?.level === 'critical' ? 'critical' : p.level, now);
    for (const r of Object.values(sent)) if (!open.has(r.key) && now - r.at > DAY) db.prepare('DELETE FROM ai_mailed WHERE key = ?').run(r.key);
  })();
}

// Preço e contexto de um modelo, pela tabela pública da OpenRouter. Só uma sugestão: null se não achar.
let catalog = { at: 0, list: [] };
async function suggest(model) {
  if (Date.now() - catalog.at > 3600_000) {
    const r = await fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return null;
    catalog = { at: Date.now(), list: (await r.json()).data || [] };
  }
  const want = model.toLowerCase();
  const m = catalog.list.find((x) => x.id === want) || catalog.list.find((x) => x.id.split('/').pop() === want.split('/').pop());
  if (!m) return null;
  const perM = (v) => (v == null || !(Number(v) >= 0) ? '' : String(+(Number(v) * 1e6).toFixed(6)));
  return {
    name: m.name?.replace(/^[^:]+: /, '') || '', input: perM(m.pricing?.prompt), output: perM(m.pricing?.completion), cached: perM(m.pricing?.input_cache_read),
    context: m.context_length || '', maxOutput: m.top_provider?.max_completion_tokens || '',
    tools: Boolean(m.supported_parameters?.includes('tools')), reasoning: Boolean(m.supported_parameters?.includes('reasoning')), vision: Boolean(m.architecture?.input_modalities?.includes('image')),
  };
}

module.exports = { PRESETS, assess, all, problems, refresh, notify, suggest, usd };
