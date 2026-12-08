// Verificação de números pelo WhatsApp verificador ("check-<id>"): um número por vez, devagar e com sorteio,
// em segundo plano. Quem não tem WhatsApp fica marcado e sai das filas; o número de envio nunca perde tempo com ele.
const wa = require('./whatsapp');
const store = require('./store');

const jobs = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const randInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const checkerKey = (userId) => `check-${userId}`;

const getJob = (userId) => jobs.get(userId) || null;

function startVerify(userId, contactIds) {
  if (jobs.get(userId)?.state === 'running') throw new Error('Já existe uma verificação em andamento');
  const client = wa.get(checkerKey(userId));
  if (client.state !== 'ready') throw new Error('Conecte o WhatsApp verificador antes (botão de conexão, no topo)');
  const list = contactIds?.length ? store.contactsByIds(userId, contactIds) : store.uncheckedContacts(userId);
  if (!list.length) throw new Error('Nenhum contato para verificar: todos já foram conferidos');
  const job = { state: 'running', total: list.length, done: 0, valid: 0, invalid: 0, errors: 0, startedAt: Date.now(), stop: false, message: null };
  jobs.set(userId, job);
  (async () => {
    let streak = 0;
    for (const c of list) {
      if (job.stop) { job.state = 'stopped'; job.message = 'Parado por você.'; break; }
      if (client.state !== 'ready') { job.state = 'error'; job.message = 'O WhatsApp verificador desconectou. Conecte de novo e continue.'; break; }
      try {
        const r = await client.checkNumber(c.phone);
        store.markChecked(userId, c.id, r.exists);
        r.exists ? job.valid++ : job.invalid++;
        streak = 0;
      } catch (err) {
        job.errors++;
        if (++streak >= 5) { job.state = 'error'; job.message = `5 consultas seguidas falharam (${err.message}). Verificação parada.`; break; }
      }
      job.done++;
      // Ritmo humano: 2,5 a 6 s entre consultas e uma pausa maior a cada 40.
      await sleep(job.done % 40 === 0 ? randInt(30000, 60000) : randInt(2500, 6000));
    }
    if (job.state === 'running') job.state = 'done';
    if (job.invalid) store.closeBlockedItems(userId);
    store.event(userId, job.state === 'done' ? 'ok' : 'warn',
      `Verificação de números: ${job.done} de ${job.total} conferidos, ${job.valid} com WhatsApp, ${job.invalid} sem WhatsApp.${job.message ? ' ' + job.message : ''}`);
  })();
  return job;
}

function stopVerify(userId) {
  const job = jobs.get(userId);
  if (job?.state === 'running') job.stop = true;
  return job || null;
}

module.exports = { checkerKey, getJob, startVerify, stopVerify };
