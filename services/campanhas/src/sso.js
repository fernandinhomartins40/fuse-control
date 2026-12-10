// Token SSO entre o painel e o serviço Campanhas: "<timestamp ms>.<hmac hex>", válido por 60s.
// Cópia idêntica em services/campanhas/src/sso.js (cada um roda numa imagem própria); o teste confere as duas.
const crypto = require('crypto');

const TTL_MS = 60_000;
const mac = (secret, ts) => crypto.createHmac('sha256', secret).update(`fuse-campanhas.${ts}`).digest('hex');

function sign(secret, now = Date.now()) {
  return `${now}.${mac(secret, now)}`;
}

function verify(secret, token, now = Date.now()) {
  if (!secret || typeof token !== 'string') return false;
  const [tsStr, sig] = token.split('.');
  const ts = Number(tsStr);
  if (!Number.isFinite(ts) || !/^[0-9a-f]{64}$/.test(sig || '') || Math.abs(now - ts) > TTL_MS) return false;
  return crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(mac(secret, ts), 'hex'));
}

module.exports = { sign, verify, TTL_MS };
