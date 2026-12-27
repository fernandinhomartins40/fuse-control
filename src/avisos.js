// Avisos: tudo que pede a atenção do dono fica na página /avisos e, se ele ligou, toca no celular (Web Push).
// Cada parte do sistema chama enviar(); a mesma `chave` não avisa de novo dentro da `janela`.
const webpush = require('web-push');
const secrets = require('./secrets');

const TIPOS = {
  cliente: { nome: 'Clientes', icone: 'megaphone', texto: 'Alguém escreveu, virou interessado ou precisa de você.' },
  venda: { nome: 'Vendas', icone: 'credit-card', texto: 'Uma compra entrou em uma das startups.' },
  campanha: { nome: 'Campanhas', icone: 'triangle-alert', texto: 'Um WhatsApp caiu, uma postagem falhou ou uma campanha parou.' },
  sistema: { nome: 'Sites e servidores', icone: 'server', texto: 'Site fora do ar, domínio vencendo, backup atrasado.' },
  claude: { nome: 'Claude e Codex', icone: 'sparkles', texto: 'Terminou uma tarefa no computador ou espera sua permissão.' },
};
// Só os serviços de aviso dos navegadores: o painel nunca manda nada para outro endereço.
const SERVICOS = /^https:\/\/([\w-]+\.)*(googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//;
const MIN = 60_000;
const DIA = 86_400_000;

function preparar(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS avisos (
      id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, tipo TEXT NOT NULL, chave TEXT,
      titulo TEXT NOT NULL, texto TEXT NOT NULL, url TEXT NOT NULL, visto INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS avisos_chave ON avisos (chave, at);
    CREATE TABLE IF NOT EXISTS aparelhos (
      endpoint TEXT PRIMARY KEY, json TEXT NOT NULL, nome TEXT NOT NULL, at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ajustes (nome TEXT PRIMARY KEY, valor TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS backups (
      id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, ok INTEGER NOT NULL, fora INTEGER NOT NULL,
      bytes INTEGER NOT NULL, arquivo TEXT NOT NULL, etapa TEXT NOT NULL
    );`);
}

// Chaves do Web Push: criadas uma vez e guardadas criptografadas junto das outras.
function chavePublica(db) {
  if (!process.env.PUSH_CHAVES) {
    const k = webpush.generateVAPIDKeys();
    secrets.save(db, 'PUSH_CHAVES', JSON.stringify(k));
  }
  return JSON.parse(process.env.PUSH_CHAVES).publicKey;
}

const desligados = (db) => JSON.parse(db.prepare("SELECT valor FROM ajustes WHERE nome = 'avisos_desligados'").get()?.valor || '[]');
const desligar = (db, tipos) => db.prepare("INSERT INTO ajustes (nome, valor) VALUES ('avisos_desligados', ?) ON CONFLICT(nome) DO UPDATE SET valor = excluded.valor")
  .run(JSON.stringify(tipos.filter((t) => TIPOS[t])));

function inscrever(db, sub, nome) {
  if (typeof sub?.endpoint !== 'string' || sub.endpoint.length > 1000 || !SERVICOS.test(sub.endpoint) || typeof sub.keys?.p256dh !== 'string' || typeof sub.keys?.auth !== 'string') throw new Error('Este navegador não devolveu um endereço de aviso válido.');
  db.prepare('INSERT INTO aparelhos (endpoint, json, nome, at) VALUES (?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET json = excluded.json, nome = excluded.nome')
    .run(sub.endpoint, JSON.stringify({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }), String(nome || 'Aparelho').slice(0, 60), Date.now());
}

const publicar = (db, sub, dados) => {
  const pub = chavePublica(db);
  return webpush.sendNotification(sub, JSON.stringify(dados), {
    vapidDetails: { subject: 'https://painel.fuseagencia.com.br', publicKey: pub, privateKey: JSON.parse(process.env.PUSH_CHAVES).privateKey }, TTL: 12 * 3600, urgency: 'high', timeout: 15_000,
  });
};

const morto = (e) => e.statusCode === 404 || e.statusCode === 410;
async function tocar(db, dados, enviarPush = publicar, pausa = 3000) {
  let ok = 0;
  await Promise.all(db.prepare('SELECT * FROM aparelhos').all().map(async (a) => {
    // O serviço do navegador leva uns segundos para reconhecer um aparelho recém-ligado: nesse começo, insiste.
    for (let vez = 1; ; vez++) {
      try { await enviarPush(db, JSON.parse(a.json), dados); ok++; return; } catch (e) {
        if (morto(e) && vez < 5 && Date.now() - a.at < 5 * MIN) { await new Promise((r) => setTimeout(r, pausa)); continue; }
        if (morto(e)) db.prepare('DELETE FROM aparelhos WHERE endpoint = ?').run(a.endpoint); // o aparelho desligou os avisos
        else console.error('aviso não chegou ao aparelho:', e.statusCode || e.message);
        return;
      }
    }
  }));
  return ok;
}

// Devolve o id, ou null quando o mesmo aviso já saiu há pouco.
function enviar(db, { tipo, titulo, texto = '', url = '/avisos', chave = null, janela = 30 * MIN }, enviarPush) {
  if (!TIPOS[tipo]) throw new Error('tipo de aviso desconhecido');
  const agora = Date.now();
  if (chave && db.prepare('SELECT 1 FROM avisos WHERE chave = ? AND at > ?').get(chave, agora - janela)) return null;
  const destino = /^\/(?![/\\])/.test(url) ? url.slice(0, 500) : '/avisos'; // só telas do painel
  const a = { titulo: String(titulo).slice(0, 120), texto: String(texto).slice(0, 400) };
  const id = Number(db.prepare('INSERT INTO avisos (at, tipo, chave, titulo, texto, url) VALUES (?, ?, ?, ?, ?, ?)').run(agora, tipo, chave, a.titulo, a.texto, destino).lastInsertRowid);
  db.prepare('DELETE FROM avisos WHERE at < ?').run(agora - 60 * DIA);
  if (!desligados(db).includes(tipo)) tocar(db, { ...a, url: `/avisos/${id}`, marca: chave || `aviso-${id}` }, enviarPush).catch((e) => console.error('avisos:', e.message));
  return id;
}

// Pendências novas do monitor. Espera 3 minutos para não avisar de uma piscada, e não repete as antigas.
const MENORES = /^(reg|ssl|ai|backup|disk):/; // avisos leves que também valem um toque
function dosAlertas(db, agora, enviarPush) {
  for (const a of db.prepare('SELECT * FROM alerts WHERE closed_at IS NULL AND opened_at BETWEEN ? AND ?').all(agora - 60 * MIN, agora - 3 * MIN)) {
    if (a.level !== 'critical' && !MENORES.test(a.key)) continue;
    enviar(db, { tipo: 'sistema', titulo: a.level === 'critical' ? 'Precisa de atenção' : 'Lembrete', texto: a.msg, url: '/#pendencias', chave: `alerta:${a.key}`, janela: 12 * 60 * MIN }, enviarPush);
  }
  for (const a of db.prepare('SELECT * FROM alerts WHERE closed_at > ?').all(agora - 5 * MIN)) {
    if (!/^(site|ctr|agent):/.test(a.key) || !db.prepare('SELECT 1 FROM avisos WHERE chave = ? AND at >= ?').get(`alerta:${a.key}`, a.opened_at)) continue;
    enviar(db, { tipo: 'sistema', titulo: 'Voltou ao normal', texto: a.msg.replace(/ (fora do ar|parado|reiniciando|com saúde|agente sem).*$/, ''), url: '/', chave: `volta:${a.key}:${a.opened_at}`, janela: DIA }, enviarPush);
  }
}

const naoVistos = (db) => db.prepare('SELECT COUNT(*) AS n FROM avisos WHERE visto = 0').get().n;
const ultimoBackup = (db) => db.prepare('SELECT * FROM backups WHERE ok = 1 ORDER BY at DESC LIMIT 1').get() || null;

module.exports = { TIPOS, preparar, chavePublica, desligados, desligar, inscrever, tocar, enviar, dosAlertas, naoVistos, ultimoBackup };
