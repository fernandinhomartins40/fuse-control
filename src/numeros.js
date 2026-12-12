// WhatsApps de uma conta: o principal (1), até dois extras de envio (2 e 3) e o verificador (v), que só envia se o usuário ligar.
const db = require('./db');
const wa = require('./whatsapp');

const EXTRAS = ['2', '3'];
const LABEL = { 1: 'WhatsApp 1', 2: 'WhatsApp 2', 3: 'WhatsApp 3', v: 'WhatsApp verificador' };
const key = (userId, slot) => (slot === 'v' ? `check-${userId}` : slot === '1' ? userId : `${userId}-${slot}`);
const ownerOf = (k) => Number(String(k).replace('check-', '').split('-')[0]);
const flag = { 2: 'wa2_on', 3: 'wa3_on', v: 'checker_on' };
const isOn = (userId, slot) => slot === '1' || db.getSetting(userId, flag[slot]) === '1';
const checkerSends = (userId) => db.getSetting(userId, 'checker_send') === '1';
const client = (userId, slot) => wa.get(key(userId, slot));

// Os que podem mandar campanha (conectados ou não).
// O número do atendimento (se ligado) não manda campanha.
const senders = (userId) => ['1', ...EXTRAS, 'v'].filter((s) => isOn(userId, s) && (s !== 'v' || checkerSends(userId)) && s !== require('./atendimento').attendanceSlot(userId))
  .map((slot) => ({ slot, label: LABEL[slot], client: client(userId, slot) }));
// Só os conectados; o mesmo número lido em dois lugares conta uma vez.
function ready(userId) {
  const seen = new Set();
  return senders(userId).filter((n) => {
    if (n.client.state !== 'ready' || (n.client.me && seen.has(n.client.me))) return false;
    seen.add(n.client.me);
    return true;
  });
}

// Conectar, reconectar, trocar o número, remover e (verificador) usar ou não para enviar.
async function act(userId, slot, acao) {
  if (!Object.hasOwn(LABEL, slot)) throw new Error('WhatsApp inválido: use 1, 2, 3 ou v (verificador)');
  if (slot === 'v' && ['enviar', 'nao_enviar'].includes(acao)) return db.setSetting(userId, 'checker_send', acao === 'enviar' ? '1' : '0');
  const c = client(userId, slot);
  if (acao === 'conectar') {
    if (flag[slot]) db.setSetting(userId, flag[slot], '1');
    return void (await wa.ensureStarted(key(userId, slot), { force: true }));
  }
  if (!isOn(userId, slot)) throw new Error(`${LABEL[slot]} não está conectado`);
  if (acao === 'reconectar') return c.restart();
  if (acao === 'trocar') return c.logout();
  if (acao === 'remover' && slot !== '1') {
    db.setSetting(userId, flag[slot], '0');
    return c.disconnect();
  }
  throw new Error('Ação inválida');
}

module.exports = { EXTRAS, LABEL, key, ownerOf, isOn, checkerSends, client, senders, ready, act };
