// Fila para entrar em grupos pelo link de convite, bem devagar: poucos por dia, com intervalo longo e só de dia.
// Só entra. Não manda mensagem em nenhum grupo.
const db = require('./db');
const store = require('./store');
const numeros = require('./numeros');

const MIN = 60_000;
const COMECO = 3; // grupos no 1º dia; sobe 1 por dia
const MAXIMO = 6;
const HORAS = [9, 20];
const GAP = [60, 110]; // minutos entre uma entrada e outra
const working = new Set();

const codeOf = (link) => /^(?:https:\/\/chat\.whatsapp\.com\/(?:invite\/)?)?([A-Za-z0-9]{20,24})\/?(?:\?.*)?$/.exec(String(link || '').trim())?.[1];
const load = (userId) => JSON.parse(db.getSetting(userId, 'wa_entradas') || 'null') || { fila: [], pausado: null, proxima: 0 };
const save = (userId, q) => db.setSetting(userId, 'wa_entradas', JSON.stringify(q));
const dia = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const hora = (ms) => Number(new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Sao_Paulo' }).format(ms));
const limite = (q, now) => Math.min(MAXIMO, COMECO + new Set(q.fila.filter((x) => x.quando && dia(x.quando) < dia(now)).map((x) => dia(x.quando))).size);

function adicionar(userId, slot, grupos) {
  const q = load(userId);
  const c = Object.hasOwn(numeros.LABEL, slot) && numeros.isOn(userId, slot) ? numeros.client(userId, slot) : null;
  if (c?.state !== 'ready' || !c.me) throw new Error('Escolha um WhatsApp conectado');
  if (numeros.isProtected(userId, c)) throw new Error(`${numeros.LABEL[slot]} está protegido: use outro número`);
  if (q.telefone && q.telefone !== c.me && q.fila.some((x) => x.status === 'fila')) throw new Error('A fila já está com outro número: pause e limpe antes de trocar');
  const has = new Set(q.fila.map((x) => x.codigo));
  let novos = 0;
  for (const g of grupos) {
    const codigo = codeOf(g.link);
    if (!codigo) throw new Error(`Link de convite inválido: ${g.link}`);
    if (has.has(codigo)) continue;
    has.add(codigo);
    q.fila.push({ codigo, nome: String(g.nome || '').slice(0, 100), cidade: String(g.cidade || '').slice(0, 60), status: 'fila' });
    novos++;
  }
  Object.assign(q, { telefone: c.me, slot });
  save(userId, q);
  return novos;
}

function mudar(userId, acao) {
  const q = load(userId);
  if (acao === 'pausar') q.pausado = 'Pausado por você';
  else if (acao === 'retomar') q.pausado = null;
  else if (acao === 'limpar') q.fila = q.fila.filter((x) => x.status !== 'fila'); // o histórico fica
  save(userId, q);
}

function resumo(userId, now = Date.now()) {
  const q = load(userId);
  const conta = {};
  for (const x of q.fila) conta[x.status] = (conta[x.status] || 0) + 1;
  return {
    whatsapp: q.slot, numero: q.telefone, pausado: q.pausado || false, limite_hoje: limite(q, now), entradas_hoje: q.fila.filter((x) => x.quando && dia(x.quando) === dia(now)).length,
    proxima_depois_de: q.proxima > now ? new Date(q.proxima).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : undefined, conta,
    feitos: q.fila.filter((x) => x.status !== 'fila').map((x) => ({ grupo: x.nome, cidade: x.cidade, status: x.status, id: x.id, erro: x.erro, quando: x.quando && new Date(x.quando).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) })),
    proximos: q.fila.filter((x) => x.status === 'fila').slice(0, 10).map((x) => `${x.nome} (${x.cidade})`),
  };
}

// Erro do próprio convite: segue para o próximo. Qualquer outro para a fila, porque pode ser aviso de bloqueio.
function doErro(m) {
  if (/\b409\b|conflict/i.test(m)) return 'ja_estava';
  if (/\b(404|406|410)\b|item-not-found|not-acceptable|\bgone\b|invalid or empty invite/i.test(m)) return 'link_morto';
  if (/\b419\b|resource-limit/i.test(m)) return 'cheio';
  if (/\b(401|403)\b|not-authorized|forbidden/i.test(m)) return 'recusado';
  return null;
}

async function tick(userId, now = Date.now()) {
  if (working.has(userId)) return;
  const q = load(userId);
  const x = q.fila.find((i) => i.status === 'fila');
  if (!x || q.pausado || q.proxima > now || hora(now) < HORAS[0] || hora(now) >= HORAS[1]) return;
  if (q.fila.filter((i) => i.quando && dia(i.quando) === dia(now)).length >= limite(q, now)) return;
  if (!numeros.isOn(userId, q.slot)) return;
  const c = numeros.client(userId, q.slot);
  if (c.state !== 'ready') return; // espera reconectar
  if (c.me !== q.telefone || numeros.isProtected(userId, c)) { q.pausado = 'O número desta posição mudou'; return save(userId, q); }
  working.add(userId);
  // Marca antes de pedir: se o painel cair no meio, não tenta o mesmo grupo de novo.
  Object.assign(x, { status: 'sem_resposta', quando: now });
  q.proxima = now + (GAP[0] + Math.random() * (GAP[1] - GAP[0])) * MIN;
  save(userId, q);
  const fim = (campos, pausa) => {
    const atual = load(userId);
    Object.assign(atual.fila.find((i) => i.codigo === x.codigo), campos);
    if (pausa) atual.pausado = pausa;
    save(userId, atual);
  };
  try {
    const r = await c.action('group_join', { code: x.codigo });
    fim({ status: r.pending ? 'esperando_aprovacao' : 'entrou', id: r.id });
    store.event(userId, 'ok', `${numeros.LABEL[q.slot]} ${r.pending ? 'pediu para entrar em' : 'entrou em'} "${x.nome}" (${x.cidade}).`);
  } catch (err) {
    const status = doErro(err.message);
    fim({ status: status || 'erro', erro: err.message.slice(0, 200) }, status ? null : `Parou por segurança: ${err.message.slice(0, 150)}`);
    store.event(userId, status ? 'info' : 'error', status ? `Não entrou em "${x.nome}": ${status.replace(/_/g, ' ')}.` : `Entrada em grupos parada por segurança no ${numeros.LABEL[q.slot]}: ${err.message.slice(0, 150)}`);
  } finally { working.delete(userId); }
}

function start() {
  setInterval(() => {
    for (const { id } of db.raw.prepare('SELECT id FROM users').all()) tick(id).catch((err) => console.error('[entradas]', err.message));
  }, MIN).unref();
}

module.exports = { adicionar, mudar, resumo, tick, start, codeOf };
