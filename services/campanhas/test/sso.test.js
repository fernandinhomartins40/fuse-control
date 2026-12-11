// Modo Fuse Control (CAMPANHAS_SSO_SECRET definido), que é o de produção: só entra quem traz o
// header X-Fuse-Auth assinado pelo painel há menos de 60s. Segredo e banco são fictícios e temporários.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'campanhas-sso-teste-'));
process.env.DATA_DIR = DATA_DIR;
process.env.CAMPANHAS_SSO_SECRET = crypto.randomBytes(32).toString('hex'); // gerado a cada execução

const wa = require('../src/whatsapp');
const falso = { state: 'disconnected', me: null, lastSeen: 0, async sendMessage() { throw new Error('não deveria enviar'); }, async chatsWith() { return []; }, async stop() {} };
wa.get = () => falso;
wa.ensureStarted = async () => falso;
wa.stopAll = async () => {};

const sso = require('../src/sso');
const app = require('../src/server');
const SEGREDO = process.env.CAMPANHAS_SSO_SECRET;

let server;
let base;
before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
});

async function chamar(method, url, { token, body } = {}) {
  const res = await fetch(base + url, {
    method,
    redirect: 'manual',
    headers: { 'content-type': 'application/json', ...(token ? { 'x-fuse-auth': token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return res.status;
}

test('sem o header do painel, as rotas da API recusam', async () => {
  assert.equal(await chamar('GET', '/api/contacts'), 401);
  assert.equal(await chamar('POST', '/api/contacts', { body: { text: '11999990000' } }), 401);
  assert.equal(await chamar('GET', '/api/history'), 401);
});

test('token com assinatura errada, de outro segredo ou vencido é recusado', async () => {
  const valido = sso.sign(SEGREDO);
  const [ts] = valido.split('.');
  assert.equal(await chamar('GET', '/api/contacts', { token: `${ts}.${'0'.repeat(64)}` }), 401);
  assert.equal(await chamar('GET', '/api/contacts', { token: sso.sign(crypto.randomBytes(32).toString('hex')) }), 401);
  assert.equal(await chamar('GET', '/api/contacts', { token: sso.sign(SEGREDO, Date.now() - sso.TTL_MS - 5_000) }), 401);
  assert.equal(await chamar('GET', '/api/contacts', { token: 'lixo' }), 401);
});

test('token válido do painel entra', async () => {
  assert.equal(await chamar('GET', '/api/contacts', { token: sso.sign(SEGREDO) }), 200);
  assert.equal(await chamar('POST', '/api/contacts', { token: sso.sign(SEGREDO), body: { text: 'Ana;11988887777' } }), 200);
});

test('cadastro e login próprios ficam fechados', async () => {
  assert.equal(await chamar('POST', '/auth/register', { body: { name: 'X', email: 'x@exemplo.test', password: 'senha-de-teste-123' } }), 403);
  assert.equal(await chamar('POST', '/auth/login', { body: { email: 'x@exemplo.test', password: 'senha-de-teste-123' } }), 403);
});
