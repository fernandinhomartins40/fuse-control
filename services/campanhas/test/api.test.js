// Testes da API de contatos e de envio do módulo Campanhas, no modo sozinho (sem o SSO do painel),
// com banco SQLite temporário e o WhatsApp substituído por um falso. Nada sai para a internet. Rode com: npm test
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'zapfuse-teste-'));
process.env.DATA_DIR = DATA_DIR;

// WhatsApp falso: guarda o que seria enviado e responde como o motor real.
const wa = require('../src/whatsapp');
const enviados = [];
let proximaFalha = null;
const falso = {
  state: 'disconnected',
  me: null,
  lastSeen: 0,
  async sendMessage(msg) {
    if (proximaFalha) { const e = proximaFalha; proximaFalha = null; throw e; }
    enviados.push(msg);
    return { text: msg.template.replace(/\{nome\}/gi, msg.listName || '') };
  },
  async chatsWith() { return []; },
  async stop() {},
};
wa.get = () => falso;
wa.ensureStarted = async () => falso;
wa.stopAll = async () => {};

const app = require('../src/server');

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

// Cliente simples que guarda o cookie de sessão de cada usuário.
function cliente() {
  let cookie = '';
  return async function chamar(method, url, body) {
    const res = await fetch(base + url, {
      method,
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, body: json };
  };
}

async function novoUsuario(email) {
  const c = cliente();
  const r = await c('POST', '/auth/register', { name: 'Pessoa Teste', email, password: 'senha-de-teste-123' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return c;
}

test('rotas de contatos exigem login', async () => {
  const c = cliente();
  assert.equal((await c('GET', '/api/contacts')).status, 401);
  assert.equal((await c('POST', '/api/contacts', { text: '11999990000' })).status, 401);
  assert.equal((await c('POST', '/api/campaign-items/1/send')).status, 401);
});

test('adiciona contatos, separa inválidos, ignora repetidos e aplica etiquetas', async () => {
  const c = await novoUsuario('contatos@exemplo.test');
  const r = await c('POST', '/api/contacts', { text: 'Ana;11988887777\nBruno;21977776666\nlixo\n11988887777', tags: 'clientes' });
  assert.equal(r.status, 200);
  assert.equal(r.body.added, 2);
  assert.ok(r.body.invalid.length >= 1, 'linha "lixo" deve ser inválida');

  const lista = await c('GET', '/api/contacts');
  assert.equal(lista.status, 200);
  assert.equal(lista.body.contacts.length, 2);
  assert.ok(lista.body.tags.some((t) => t.tag === 'clientes' && t.n === 2));

  const de_novo = await c('POST', '/api/contacts', { text: '11988887777' });
  assert.equal(de_novo.body.added, 0);
  assert.equal(de_novo.body.existing, 1);
});

test('edita, etiqueta em lote e apaga contatos; lote vazio é recusado', async () => {
  const c = await novoUsuario('lote@exemplo.test');
  await c('POST', '/api/contacts', { text: 'Carla;31966665555\nDiego;41955554444' });
  const { contacts } = (await c('GET', '/api/contacts')).body;
  const [a, b] = contacts.map((x) => x.id);

  assert.equal((await c('PUT', `/api/contacts/${a}`, { name: 'Carla Souza' })).status, 200);
  assert.equal((await c('POST', '/api/contacts/bulk', { ids: [a, b], action: 'tag', add: 'vip' })).status, 200);
  const depois = (await c('GET', '/api/contacts')).body;
  assert.ok(depois.contacts.find((x) => x.id === a).name === 'Carla Souza');
  assert.ok(depois.tags.some((t) => t.tag === 'vip' && t.n === 2));

  const vazio = await c('POST', '/api/contacts/bulk', { ids: [], action: 'delete' });
  assert.equal(vazio.status, 400);
  const errada = await c('POST', '/api/contacts/bulk', { ids: [a], action: 'nada' });
  assert.equal(errada.status, 400);

  const apagado = await c('POST', '/api/contacts/bulk', { ids: [b], action: 'delete' });
  assert.equal(apagado.body.removed, 1);
  assert.equal((await c('GET', '/api/contacts')).body.contacts.length, 1);
});

test('um usuário não vê nem mexe nos contatos de outro', async () => {
  const dono = await novoUsuario('dono@exemplo.test');
  const outro = await novoUsuario('outro@exemplo.test');
  await dono('POST', '/api/contacts', { text: 'Eva;51944443333' });
  const id = (await dono('GET', '/api/contacts')).body.contacts[0].id;

  assert.equal((await outro('GET', '/api/contacts')).body.contacts.length, 0);
  await outro('POST', '/api/contacts/bulk', { ids: [id], action: 'delete' });
  assert.equal((await dono('GET', '/api/contacts')).body.contacts.length, 1, 'o contato do dono continua lá');
});

async function campanhaComContato(c, texto, linha) {
  const camp = (await c('POST', '/api/campaigns', { name: 'Teste' })).body;
  assert.equal((await c('PUT', `/api/campaigns/${camp.id}`, { text: texto })).status, 200);
  const aud = await c('POST', `/api/campaigns/${camp.id}/audience`, { text: linha });
  assert.equal(aud.status, 200, JSON.stringify(aud.body));
  const { items } = (await c('GET', `/api/campaigns/${camp.id}/items`)).body;
  assert.equal(items.length, 1);
  return { camp, item: items[0] };
}

test('envio manual de um item manda a mensagem e marca como enviado', async () => {
  const c = await novoUsuario('envio@exemplo.test');
  const { camp, item } = await campanhaComContato(c, 'Oi {nome}, tudo bem?', 'Fábio;61933332222');

  const prev = await c('GET', `/api/campaigns/${camp.id}/preview`);
  assert.equal(prev.body.text, 'Oi Fábio, tudo bem?');

  const antes = enviados.length;
  const r = await c('POST', `/api/campaign-items/${item.id}/send`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.item.status, 'sent');
  assert.equal(enviados.length, antes + 1);
  assert.match(enviados.at(-1).phone, /61933332222$/);

  const hist = await c('GET', '/api/history');
  assert.equal(hist.status, 200);
});

test('envio recusa contato que pediu para sair, sem chamar o WhatsApp', async () => {
  const c = await novoUsuario('optout@exemplo.test');
  const { item } = await campanhaComContato(c, 'Olá', 'Gabi;71922221111');
  assert.equal((await c('PUT', `/api/contacts/${item.contact_id}`, { optedOut: true })).status, 200);

  const antes = enviados.length;
  const r = await c('POST', `/api/campaign-items/${item.id}/send`);
  assert.equal(r.status, 400);
  assert.equal(enviados.length, antes, 'nada foi enviado');
});

test('envio de item inexistente ou de outro usuário dá erro', async () => {
  const dono = await novoUsuario('dono-envio@exemplo.test');
  const outro = await novoUsuario('outro-envio@exemplo.test');
  const { item } = await campanhaComContato(dono, 'Olá', 'Hugo;81911110000');

  const antes = enviados.length;
  assert.equal((await outro('POST', `/api/campaign-items/${item.id}/send`)).status, 400);
  assert.equal((await dono('POST', '/api/campaign-items/999999/send')).status, 400);
  assert.equal(enviados.length, antes);
});

test('número sem WhatsApp vira erro claro e o item é marcado', async () => {
  const c = await novoUsuario('semzap@exemplo.test');
  const { camp, item } = await campanhaComContato(c, 'Olá', 'Iara;91900009999');
  proximaFalha = Object.assign(new Error('sem whatsapp'), { code: 'no_whatsapp' });

  const r = await c('POST', `/api/campaign-items/${item.id}/send`);
  assert.equal(r.status, 400);
  assert.match(r.body.error, /não tem WhatsApp/);
  const { items } = (await c('GET', `/api/campaigns/${camp.id}/items`)).body;
  assert.notEqual(items[0].status, 'sent');
});
