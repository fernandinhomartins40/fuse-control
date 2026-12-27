// WhatsApps de uma conta: o principal (1), os extras de envio (2 a 10) e o verificador (v), que só envia se o usuário ligar.
const db = require('./db');
const wa = require('./whatsapp');

const EXTRAS = ['2', '3', '4', '5', '6', '7', '8', '9', '10'];
const LABEL = { ...Object.fromEntries(['1', ...EXTRAS].map((s) => [s, `WhatsApp ${s}`])), v: 'WhatsApp verificador' };
const SLOTS = Object.keys(LABEL);
const key = (userId, slot) => (slot === 'v' ? `check-${userId}` : slot === '1' ? userId : `${userId}-${slot}`);
const ownerOf = (k) => Number(String(k).replace('check-', '').split('-')[0]);
const flag = { ...Object.fromEntries(EXTRAS.map((s) => [s, `wa${s}_on`])), v: 'checker_on' };
const isOn = (userId, slot) => slot === '1' || db.getSetting(userId, flag[slot]) === '1';
const checkerSends = (userId) => db.getSetting(userId, 'checker_send') === '1';
const client = (userId, slot) => wa.get(key(userId, slot));

// Telefone protegido: fica nos grupos como administrador e não envia nada. Guarda o telefone, não a posição.
const protectedPhone = (userId) => db.getSetting(userId, 'wa_protegido') || null;
// Sem saber ainda qual telefone está ali, trata como protegido.
const isProtected = (userId, c) => { const p = protectedPhone(userId); return !!p && (!c.me || c.me === p); };
// O protegido pode ajudar nas campanhas (mensagem para pessoas) sem nunca falar nos grupos.
const protectedSends = (userId) => db.getSetting(userId, 'wa_protegido_campanhas') === '1';
const groupsOnly = (userId) => db.getSetting(userId, 'wa_so_grupos') === '1';
// Número fixo de cada grupo: { id do grupo: telefone }. Guarda o telefone, não a posição.
const fixedGroups = (userId) => JSON.parse(db.getSetting(userId, 'wa_grupo_numero') || '{}');
function fixGroups(userId, slot, grupos) {
  if (!grupos?.length || !grupos.every((g) => /@g\.us$/.test(g))) throw new Error('Passe os grupos pelo id ...@g.us');
  const c = Object.hasOwn(LABEL, slot) && isOn(userId, slot) ? client(userId, slot) : null;
  if (!c?.me) throw new Error('Escolha um WhatsApp conectado');
  if (isProtected(userId, c)) throw new Error(`${LABEL[slot]} está protegido e não envia mensagens`);
  db.setSetting(userId, 'wa_grupo_numero', JSON.stringify({ ...fixedGroups(userId), ...Object.fromEntries(grupos.map((g) => [g, c.me])) }));
}
// Última barreira, chamada pelo próprio WhatsApp antes de qualquer envio. Devolve o motivo ou null.
function blockedReason(c, { person = false, status = false } = {}) {
  const userId = ownerOf(c.key);
  if (isProtected(userId, c) && !(person && !status && c.me && protectedSends(userId))) return 'Este WhatsApp está protegido: fica só como administrador dos grupos e não envia mensagens';
  if (person && groupsOnly(userId)) return 'O envio para pessoas está desligado: por enquanto só saem mensagens em grupos';
  return null;
}

// Ligados e mantidos abertos, inclusive o protegido. O número do atendimento (se ligado) fica de fora.
const active = (userId) => ['1', ...EXTRAS, 'v'].filter((s) => isOn(userId, s) && (s !== 'v' || checkerSends(userId)) && s !== require('./atendimento').attendanceSlot(userId))
  .map((slot) => ({ slot, label: LABEL[slot], client: client(userId, slot) }));
// Os que podem enviar campanhas (conectados ou não). Nos grupos, o protegido fica sempre de fora (senderFor).
const senders = (userId) => active(userId).filter((n) => !(n.client.me && isProtected(userId, n.client)) || protectedSends(userId));
// Só os conectados; o mesmo número lido em dois lugares conta uma vez.
function ready(userId) {
  const seen = new Set();
  return senders(userId).filter((n) => {
    if (n.client.state !== 'ready' || (isProtected(userId, n.client) && !(n.client.me && protectedSends(userId))) || (n.client.me && seen.has(n.client.me))) return false;
    seen.add(n.client.me);
    return true;
  });
}

// Conectar, reconectar, trocar o número, remover e (verificador) usar ou não para enviar.
async function act(userId, slot, acao) {
  if (!Object.hasOwn(LABEL, slot)) throw new Error('WhatsApp inválido: use 1 a 10 ou v (verificador)');
  if (slot === 'v' && ['enviar', 'nao_enviar'].includes(acao)) return db.setSetting(userId, 'checker_send', acao === 'enviar' ? '1' : '0');
  const c = client(userId, slot);
  if (acao === 'proteger') {
    if (!c.me) throw new Error(`${LABEL[slot]} precisa estar conectado para ser protegido`);
    return db.setSetting(userId, 'wa_protegido', c.me);
  }
  if (['protegido_envia', 'protegido_nao_envia'].includes(acao)) {
    if (!isProtected(userId, c)) throw new Error(`${LABEL[slot]} não está protegido`);
    return db.setSetting(userId, 'wa_protegido_campanhas', acao === 'protegido_envia' ? '1' : '0');
  }
  if (acao === 'desproteger') return db.setSetting(userId, 'wa_protegido', '');
  if (['trocar', 'remover'].includes(acao) && c.me && isProtected(userId, c)) throw new Error(`${LABEL[slot]} está protegido: use "desproteger" antes de desconectar`);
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

module.exports = { EXTRAS, LABEL, SLOTS, key, ownerOf, isOn, checkerSends, client, active, senders, ready, isProtected, protectedSends, groupsOnly, fixedGroups, fixGroups, blockedReason, act };
