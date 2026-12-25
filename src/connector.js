// Cliente do contrato Fuse Admin v1 (docs/fuse-admin-v1.md): chamadas assinadas do painel para cada app.
const crypto = require('crypto');

const BASE = '/fuse-admin/v1';
const keyEnv = (app) => `FUSE_KEY_${app.id.toUpperCase().replace(/-/g, '_')}`;
const keyOf = (app) => process.env[keyEnv(app)] || '';

const sign = (key, ts, method, pathWithQuery, rawBody) =>
  crypto.createHmac('sha256', key).update(`${ts}\n${method}\n${pathWithQuery}\n${rawBody}`).digest('hex');

// raw: devolve o arquivo como veio (CSV, PDF...); actor: quem está agindo no painel, para a auditoria do app.
async function call(app, method, path, body, timeout = 15_000, { raw = false, actor = '' } = {}) {
  const key = keyOf(app);
  const fail = (msg, status) => Object.assign(new Error(msg), { status, appId: app.id });
  if (!app.connector || !key) throw fail('app sem conector configurado', 0);
  const pathWithQuery = BASE + path;
  const rawBody = body === undefined ? '' : JSON.stringify(body);
  const ts = String(Date.now());
  let res;
  try {
    res = await fetch(app.connector.replace(/\/$/, '') + pathWithQuery, {
      method,
      headers: {
        'X-Fuse-Timestamp': ts,
        'X-Fuse-Signature': sign(key, ts, method, pathWithQuery, rawBody),
        ...(rawBody ? { 'Content-Type': 'application/json' } : {}),
        ...(actor ? { 'X-Fuse-Actor': actor } : {}),
      },
      body: rawBody || undefined,
      signal: AbortSignal.timeout(timeout),
    });
  } catch (e) {
    throw fail(`sem resposta (${e.cause?.code || e.name})`, 0);
  }
  if (raw && res.ok) return { type: res.headers.get('content-type') || 'application/octet-stream', name: /filename\*?=(?:UTF-8'')?"?([^";]+)/i.exec(res.headers.get('content-disposition') || '')?.[1] || '', body: Buffer.from(await res.arrayBuffer()) };
  const data = await res.json().catch(() => ({}));
  // Alguns apps mandam o motivo em message/details (ex.: erro de validação do VeloMail).
  const text = (v) => (typeof v === 'string' ? v : Array.isArray(v) ? v.map(text).filter(Boolean).join('; ') : v && typeof v === 'object' ? (v.fieldErrors ? [text(v.formErrors), ...Object.entries(v.fieldErrors).map(([k, m]) => `${k}: ${text(m)}`)].filter(Boolean).join('; ') : text(v.message ?? v.mensagem ?? v.error)) : '');
  // Outros mandam um código em "error" (ex.: "plan_limit") e a frase para ler em message/userMessage (MercadoFlow).
  const code = text(data.error || data.erro);
  const phrase = /^[a-z]+(_[a-z]+)*$/.test(code) && (code === 'validation_error' ? text(data.userMessage) || text(data.message) : text(data.message) || text(data.userMessage));
  const title = phrase || code;
  const why = text(data.details || data.error?.details) || ((!title || /^(Error|Validation Error|Bad Request|Not Found|Forbidden|Conflict|Unauthorized|Unprocessable Entity|Internal Server Error)$/.test(title)) && text(data.message || data.mensagem)) || title;
  if (!res.ok) throw fail(why || `HTTP ${res.status}`, res.status);
  return data;
}

const appsWithConnector = (apps) => apps.filter((a) => a.connector && keyOf(a));

const capCache = new Map();
async function capabilities(app) {
  const hit = capCache.get(app.id);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.value;
  const value = await call(app, 'GET', '/capabilities');
  capCache.set(app.id, { at: Date.now(), value });
  return value;
}

module.exports = { call, appsWithConnector, capabilities, sign, keyEnv };
