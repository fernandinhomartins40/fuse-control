// Chaves coladas no painel: guardadas criptografadas no banco e carregadas em process.env, onde o resto do painel já as lê.
const crypto = require('crypto');

const original = {}; // valor que veio do ambiente; volta a valer quando a chave do painel é removida

function encKey() {
  const base = process.env.CAMPANHAS_SSO_SECRET || '';
  if (base.length < 32) throw new Error('CAMPANHAS_SSO_SECRET ausente ou curto');
  return Buffer.from(crypto.hkdfSync('sha256', base, '', 'fuse-control/chaves', 32));
}

// O nome da chave entra como dado autenticado: um valor não serve no lugar de outro.
function seal(name, value) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  c.setAAD(Buffer.from(name));
  return Buffer.concat([iv, c.update(value, 'utf8'), c.final(), c.getAuthTag()]);
}

function open(name, blob) {
  const d = crypto.createDecipheriv('aes-256-gcm', encKey(), blob.subarray(0, 12));
  d.setAAD(Buffer.from(name));
  d.setAuthTag(blob.subarray(-16));
  return Buffer.concat([d.update(blob.subarray(12, -16)), d.final()]).toString('utf8');
}

function apply(name, value) {
  if (!(name in original)) original[name] = process.env[name];
  process.env[name] = value;
}

// Ao iniciar. Chave que não abre (segredo do servidor trocado) fica de fora e a tela pede para colar de novo.
function load(db) {
  for (const row of db.prepare('SELECT name, value FROM secrets').all()) {
    try { apply(row.name, open(row.name, row.value)); } catch (e) { console.error(`chave ${row.name} não abriu:`, e.message); }
  }
}

function save(db, name, value) {
  db.prepare('INSERT INTO secrets (name, value, at) VALUES (@name, @value, @at) ON CONFLICT(name) DO UPDATE SET value = @value, at = @at')
    .run({ name, value: seal(name, value), at: Date.now() });
  apply(name, value);
}

function remove(db, name) {
  const { changes } = db.prepare('DELETE FROM secrets WHERE name = ?').run(name);
  if (name in original) {
    if (original[name] === undefined) delete process.env[name]; else process.env[name] = original[name];
    delete original[name];
  }
  return changes > 0;
}

module.exports = { load, save, remove };
