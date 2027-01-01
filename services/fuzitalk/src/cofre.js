const crypto = require('node:crypto');
const { CHAVE } = require('./config');

if (CHAVE.length < 32) throw new Error('Defina FUZITALK_CHAVE com pelo menos 32 caracteres.');
const chave = crypto.createHash('sha256').update(CHAVE).digest();

function cifrar(texto) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', chave, iv);
  const dados = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), dados]).toString('base64');
}

function decifrar(valor) {
  const b = Buffer.from(valor, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', chave, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

const sorteio = () => crypto.randomBytes(32).toString('base64url');
const resumo = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

// Senha: scrypt assíncrono, para um login não travar os outros.
const scrypt = (senha, sal) => new Promise((ok, erro) => {
  crypto.scrypt(String(senha), sal, 64, { N: 16384, r: 8, p: 1 }, (e, h) => (e ? erro(e) : ok(h)));
});
async function guardarSenha(senha) {
  const sal = crypto.randomBytes(16);
  return `${sal.toString('base64')}$${(await scrypt(senha, sal)).toString('base64')}`;
}
async function conferirSenha(senha, guardada) {
  const [sal, hash] = guardada.split('$').map((p) => Buffer.from(p, 'base64'));
  return crypto.timingSafeEqual(await scrypt(senha, sal), hash);
}

module.exports = { cifrar, decifrar, sorteio, resumo, guardarSenha, conferirSenha };
