const test = require('node:test');
const assert = require('node:assert');
const auth = require('../src/auth');

test('TOTP bate com o vetor da RFC 6238 (SHA1, T=59s)', () => {
  const secret = auth.base32Encode(Buffer.from('12345678901234567890'));
  assert.strictEqual(auth.totp(secret, 59_000, 8), '94287082');
  assert.strictEqual(auth.totp(secret, 1111111109_000, 8), '07081804');
});

test('verifyTotp aceita a janela vizinha e recusa lixo', () => {
  const secret = auth.newTotpSecret();
  const t = 1_800_000_000_000;
  assert.ok(auth.verifyTotp(secret, auth.totp(secret, t), t));
  assert.ok(auth.verifyTotp(secret, auth.totp(secret, t - 30_000), t));
  assert.ok(!auth.verifyTotp(secret, auth.totp(secret, t - 120_000), t));
  assert.ok(!auth.verifyTotp(secret, 'abcdef', t));
  assert.ok(!auth.verifyTotp(secret, undefined, t));
});

test('base32 ida e volta', () => {
  const buf = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255]);
  assert.deepStrictEqual(auth.base32Decode(auth.base32Encode(buf)), buf);
});

test('senha: confere a certa, recusa a errada', () => {
  const h = auth.hashPassword('senha-muito-segura-123');
  assert.ok(auth.checkPassword('senha-muito-segura-123', h));
  assert.ok(!auth.checkPassword('outra', h));
  assert.ok(!auth.checkPassword('x', 'lixo'));
});
