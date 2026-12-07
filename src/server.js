const path = require('path');
const fs = require('fs');
const express = require('express');
const cookieParser = require('cookie-parser');
const multer = require('multer');
const db = require('./db');
const wa = require('./whatsapp');
const auth = require('./auth');
const { parseList } = require('./phone');
const { renderText } = require('./template');

const PORT = Number(process.env.PORT) || 3000;
const UPLOAD_DIR = path.join(db.DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const userUploadDir = (userId) => path.join(UPLOAD_DIR, String(userId));

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = userUploadDir(req.user.id);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => cb(null, `imagem-${Date.now()}${path.extname(file.originalname).toLowerCase() || '.jpg'}`),
  }),
  limits: { fileSize: 16 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(png|jpe?g|webp|gif)$/.test(file.mimetype)),
});

const app = express();
// Atrás do proxy HTTPS da VPS: req.secure passa a refletir o X-Forwarded-Proto.
app.set('trust proxy', 1);

app.get('/health', (req, res) => res.json({ ok: true, browsers: wa.stats() }));

app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());
app.use(auth.loadUser);
// no-cache: o navegador sempre confere se há versão nova (evita tela antiga após deploy).
app.use(express.static(path.join(__dirname, '..', 'public'), { setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));

const wrap = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((err) => res.status(400).json({ error: err.message }));

// ---- Login ----
app.get('/api/config', (req, res) => res.json({ googleClientId: auth.GOOGLE_CLIENT_ID, allowRegistration: auth.ALLOW_REGISTRATION }));

// Arquivos da versão de usuário único (antes do login) vão para o primeiro usuário.
function claimLegacyFiles(userId) {
  const oldSession = path.join(db.DATA_DIR, 'wa-session');
  const newSession = path.join(db.DATA_DIR, 'wa-sessions', String(userId));
  if (fs.existsSync(oldSession) && !fs.existsSync(newSession)) {
    fs.mkdirSync(path.dirname(newSession), { recursive: true });
    fs.renameSync(oldSession, newSession);
  }
  const image = db.getSetting(userId, 'image');
  const oldImage = image && path.join(UPLOAD_DIR, image);
  if (oldImage && fs.existsSync(oldImage)) {
    fs.mkdirSync(userUploadDir(userId), { recursive: true });
    fs.renameSync(oldImage, path.join(userUploadDir(userId), image));
  }
}

function startSession(req, res, { user, isFirst }) {
  if (isFirst && db.claimLegacy(user.id)) claimLegacyFiles(user.id);
  auth.setSessionCookie(req, res, user.id);
  res.json({ ok: true });
}

app.post('/auth/register', (req, res) => {
  try {
    startSession(req, res, auth.register(req.body));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/auth/login', (req, res) => {
  try {
    const user = auth.login(req.body, req.ip);
    startSession(req, res, { user, isFirst: false });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Login com Google: opcional, só funciona com GOOGLE_CLIENT_ID definido.
app.post('/auth/google', wrap(async (req, res) => {
  const profile = await auth.verifyGoogleCredential(req.body.credential);
  startSession(req, res, db.upsertUser(profile));
}));

app.post('/auth/logout', (req, res) => {
  auth.logout(req, res);
  res.json({ ok: true });
});

// ---- Daqui para baixo tudo exige login e é isolado por usuário ----
app.use('/api', auth.requireUser);

app.get('/api/me', (req, res) => {
  const { id, email, name, picture, password_hash } = req.user;
  res.json({ id, email, name, picture, hasPassword: !!password_hash });
});

app.post('/api/password', (req, res) => {
  try {
    auth.changePassword(req.user, req.body.current, req.body.password);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

function currentImagePath(userId) {
  const file = db.getSetting(userId, 'image');
  if (!file) return null;
  const full = path.join(userUploadDir(userId), path.basename(file));
  return fs.existsSync(full) ? full : null;
}

// ---- WhatsApp (um por usuário) ----
// Abrir a página já liga o WhatsApp do usuário; ele é fechado sozinho após um tempo sem uso.
app.get('/api/status', wrap(async (req, res) => {
  const c = await wa.ensureStarted(req.user.id);
  res.json({ ...c.getStatus(), counts: db.counts(req.user.id), auto: autoStatus(req.user.id) });
}));

app.post('/api/whatsapp/restart', wrap(async (req, res) => {
  const c = wa.get(req.user.id);
  await c.stop();
  c.state = 'stopped';
  await wa.ensureStarted(req.user.id, { force: true });
  res.json(c.getStatus());
}));

app.post('/api/whatsapp/logout', wrap(async (req, res) => {
  const c = wa.get(req.user.id);
  await c.logout();
  res.json(c.getStatus());
}));

// ---- Mensagem ----
app.get('/api/message', (req, res) => {
  const uid = req.user.id;
  res.json({
    text: db.getSetting(uid, 'text', ''),
    image: currentImagePath(uid) ? '/api/message/image' : null,
    order: db.getSetting(uid, 'order', 'text_first'),
    autoMin: Number(db.getSetting(uid, 'auto_min', 15)),
    autoMax: Number(db.getSetting(uid, 'auto_max', 60)),
  });
});

app.put('/api/message', (req, res) => {
  if (typeof req.body.text === 'string') db.setSetting(req.user.id, 'text', req.body.text);
  if (req.body.order) db.setSetting(req.user.id, 'order', req.body.order === 'image_first' ? 'image_first' : 'text_first');
  res.json({ ok: true });
});

app.get('/api/message/image', (req, res) => {
  const file = currentImagePath(req.user.id);
  if (!file) return res.status(404).end();
  res.sendFile(file);
});

app.post('/api/message/image', upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Envie uma imagem PNG, JPG, WEBP ou GIF (até 16MB)' });
  const old = currentImagePath(req.user.id);
  if (old) fs.rmSync(old, { force: true });
  db.setSetting(req.user.id, 'image', req.file.filename);
  res.json({ image: '/api/message/image' });
});

app.delete('/api/message/image', (req, res) => {
  const old = currentImagePath(req.user.id);
  if (old) fs.rmSync(old, { force: true });
  db.setSetting(req.user.id, 'image', '');
  res.json({ ok: true });
});

// ---- Contatos ----
app.get('/api/contacts', (req, res) =>
  res.json({ contacts: db.listContacts(req.user.id, req.query.status), counts: db.counts(req.user.id) }));

app.post('/api/contacts', (req, res) => {
  const { valid, invalid } = parseList(req.body.text);
  const { added, existing, requeued } = db.addContacts(req.user.id, valid, { requeue: req.body.requeue !== false });
  res.json({ added, existing, requeued, invalid });
});

// Extrai pelo modelo interno do WhatsApp (dados já carregados, sem consultar números um a um) em segundo plano;
// a página acompanha por GET. Os novos números entram como pendentes; quem já está na lista não muda de situação.
app.post('/api/contacts/extract', wrap(async (req, res) => {
  const uid = req.user.id;
  const job = wa.get(uid).startExtraction({ source: req.body?.source, groupIds: req.body?.groupIds }, (contacts) => {
    const { added, existing } = db.addContacts(uid, contacts);
    return { added, existing, total: contacts.length, text: contacts.map((c) => `${c.name ? c.name + ';' : ''}${c.phone}`).join('\n') };
  });
  res.json(job);
}));

app.get('/api/contacts/extract', (req, res) => {
  const job = wa.get(req.user.id).getExtraction();
  res.json(job ? { ...job, result: job.result && { ...job.result, contacts: undefined } } : null);
});

// Reimporta como pendentes todos que já receberam com sucesso: desta conta ou de outra conta
// do mesmo dono — essa exige e-mail e senha da outra conta (cadastro é aberto, não dá para confiar só no pedido).
app.post('/api/contacts/import-sent', (req, res) => {
  try {
    const source = req.body?.email ? auth.login(req.body, req.ip) : req.user;
    const items = db.sentPhones(source.id);
    const { added, requeued } = db.addContacts(req.user.id, items, { requeue: true });
    res.json({ total: items.length, added, requeued, counts: db.counts(req.user.id) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/whatsapp/groups', wrap(async (req, res) => {
  const groups = await wa.get(req.user.id).listGroups();
  res.json({ groups });
}));

// Marca manualmente como falha (tira da fila de pendentes).
app.post('/api/contacts/:id/fail', (req, res) => {
  db.markFailed(req.user.id, req.params.id, 'Marcado manualmente');
  res.json({ ok: true });
});

app.post('/api/contacts/:id/reset', (req, res) => { db.resetContact(req.user.id, req.params.id); res.json({ ok: true }); });
app.post('/api/contacts/reset-sent', (req, res) => {
  const all = req.body?.all === true;
  const ids = Array.isArray(req.body?.ids)
    ? req.body.ids.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0).slice(0, 10000)
    : [];
  if (!all && !ids.length) return res.status(400).json({ error: 'Selecione pelo menos um contato enviado' });
  const changed = db.resetSentContacts(req.user.id, ids, all);
  res.json({ changed, counts: db.counts(req.user.id) });
});
app.delete('/api/contacts/:id', (req, res) => { db.deleteContact(req.user.id, req.params.id); res.json({ ok: true }); });
app.delete('/api/contacts', (req, res) => { const r = db.deleteNotSent(req.user.id); res.json({ removed: r.changes }); });

// resend: clique explícito numa linha já enviada/com falha; o "próximo pendente" nunca reenvia.
async function sendTo(userId, contact, { resend = false } = {}) {
  if (!contact) throw new Error('Contato não encontrado');
  // Reconsulta imediatamente antes do envio para não confiar em estado antigo da tela.
  // Somente registros pendentes podem chegar à automação do WhatsApp.
  contact = db.getContact(userId, contact.id);
  if (!contact) throw new Error('Contato não encontrado');
  if (contact.status !== 'pending' && !resend) {
    const error = new Error(contact.status === 'sent'
      ? 'Esse número já foi enviado. Mova-o para pendentes antes de reenviar.'
      : 'Esse número não está pendente. Volte-o para pendentes antes de enviar.');
    error.precheck = true;
    throw error;
  }
  const client = wa.get(userId);
  const imagePath = currentImagePath(userId);
  const template = db.getSetting(userId, 'text', '');
  let text = template;
  try {
    const imageFirst = db.getSetting(userId, 'order', 'text_first') === 'image_first';
    const r = await client.sendMessage({ phone: contact.phone, template, listName: contact.name, imagePath, imageFirst });
    text = r.text;
    db.markSent(userId, contact.id);
    db.log(userId, contact, 'sent', text, imagePath && path.basename(imagePath));
    return { ok: true, contact: db.getContact(userId, contact.id) };
  } catch (err) {
    // Qualquer erro durante o envio marca Falhou e tira o número da fila de pendentes,
    // para o próximo clique seguir para o número seguinte. Só não marca quando nada foi tentado.
    if (!err.precheck) {
      db.markFailed(userId, contact.id, err.message);
      db.log(userId, contact, 'failed', text, imagePath && path.basename(imagePath), err.message);
      err.message = `Falhou para ${contact.name ? contact.name + ' ' : ''}+${contact.phone}: ${err.message}. Marcado como falha; o próximo envio segue para o número seguinte.`;
    }
    throw err;
  }
}

app.post('/api/contacts/:id/send', wrap(async (req, res) => {
  const contact = db.getContact(req.user.id, req.params.id);
  res.json(await sendTo(req.user.id, contact, { resend: req.body?.resend === true }));
}));

// ---- Envio automático ----
// Envia um pendente por vez, esperando um tempo aleatório entre um e outro (padrão 15–60 s) e, de vez em
// quando, uma pausa maior — ritmo de quem manda à mão. Roda no servidor: continua com a página fechada.
// Para sozinho quando a fila acaba, o WhatsApp desconecta ou 3 envios seguidos falham.
const autoRuns = new Map();
const randInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

function autoStatus(userId) {
  const r = autoRuns.get(userId);
  return r ? { running: r.running, nextAt: r.nextAt, sent: r.sent, failed: r.failed, stopReason: r.stopReason, min: r.min, max: r.max } : null;
}

function stopAuto(userId, reason) {
  const r = autoRuns.get(userId);
  if (!r || !r.running) return;
  r.running = false;
  r.nextAt = null;
  r.stopReason = reason;
  clearTimeout(r.timer);
  r.wake?.();
}

async function autoLoop(userId, r) {
  let untilBreak = randInt(8, 15);
  while (r.running) {
    const contact = db.nextPending(userId);
    if (!contact) return stopAuto(userId, 'Todos da fila receberam.');
    r.nextAt = null;
    try {
      await sendTo(userId, contact);
      r.sent++;
      r.failStreak = 0;
    } catch (err) {
      if (err.precheck) return stopAuto(userId, err.message);
      r.failed++;
      if (++r.failStreak >= 3) return stopAuto(userId, '3 envios seguidos falharam. Pausado para proteger seu número: confira a conexão e a aba Falhas.');
    }
    if (!r.running || !db.nextPending(userId)) continue;
    let wait = randInt(r.min, r.max) * 1000;
    if (--untilBreak <= 0) {
      wait += randInt(90, 240) * 1000; // pausa maior de vez em quando
      untilBreak = randInt(8, 15);
    }
    r.nextAt = Date.now() + wait;
    // Marca o WhatsApp como em uso até o próximo envio, para o fechamento por inatividade não derrubá-lo na espera.
    wa.get(userId).lastSeen = r.nextAt;
    await new Promise((resolve) => { r.wake = resolve; r.timer = setTimeout(resolve, wait); });
  }
}

app.post('/api/auto/start', (req, res) => {
  const uid = req.user.id;
  if (autoRuns.get(uid)?.running) return res.json(autoStatus(uid));
  const min = Math.max(5, Math.min(600, Math.round(Number(req.body?.min) || 15)));
  const max = Math.max(min, Math.min(900, Math.round(Number(req.body?.max) || 60)));
  if (!db.nextPending(uid)) return res.status(400).json({ error: 'A fila está vazia' });
  if (wa.get(uid).state !== 'ready') return res.status(400).json({ error: 'Conecte o WhatsApp antes de iniciar' });
  db.setSetting(uid, 'auto_min', String(min));
  db.setSetting(uid, 'auto_max', String(max));
  const r = { running: true, sent: 0, failed: 0, failStreak: 0, min, max, nextAt: null, stopReason: null };
  autoRuns.set(uid, r);
  autoLoop(uid, r).catch((err) => stopAuto(uid, err.message));
  res.json(autoStatus(uid));
});

app.post('/api/auto/stop', (req, res) => {
  stopAuto(req.user.id, 'Parado por você.');
  res.json(autoStatus(req.user.id));
});

app.post('/api/send-next', wrap(async (req, res) => {
  const contact = db.nextPending(req.user.id);
  if (!contact) throw new Error('Não há números pendentes');
  res.json(await sendTo(req.user.id, contact));
}));

// Prévia do texto que vai para o próximo pendente (com o nome dele).
app.get('/api/preview', (req, res) => {
  const next = db.nextPending(req.user.id);
  if (!next) return res.json({ contact: null });
  res.json({ contact: next, text: renderText(db.getSetting(req.user.id, 'text', ''), next.name) });
});

app.get('/api/history', (req, res) => res.json({ history: db.history(req.user.id) }));

app.listen(PORT, () => {
  console.log(`Aplicação rodando em http://localhost:${PORT}`);
});

process.on('SIGTERM', async () => { await wa.stopAll(); process.exit(0); });
process.on('SIGINT', async () => { await wa.stopAll(); process.exit(0); });
