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
const store = require('./store');
const engine = require('./engine');
const checker = require('./checker');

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
  store.migrateUser(user.id); // conta nova já nasce no formato de campanhas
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

// Arquivos (imagens) do usuário: só pelo nome, sempre dentro da pasta dele.
function userFile(userId, name) {
  if (!name) return null;
  const full = path.join(userUploadDir(userId), path.basename(String(name)));
  return fs.existsSync(full) ? full : null;
}
function removeUserFile(userId, name) {
  const full = userFile(userId, name);
  if (full) fs.rmSync(full, { force: true });
}
app.get('/api/files/:name', (req, res) => {
  const file = userFile(req.user.id, req.params.name);
  if (!file) return res.status(404).end();
  res.sendFile(file);
});

const ids = (v) => (Array.isArray(v) ? v : []).map(Number).filter((id) => Number.isSafeInteger(id) && id > 0).slice(0, 20000);

// ---- WhatsApp (um por usuário) ----
// Abrir a página já liga o WhatsApp do usuário; com automação ligada o motor mantém ele aberto.
app.get('/api/status', wrap(async (req, res) => {
  const uid = req.user.id;
  const c = await wa.ensureStarted(uid);
  // O verificador só abre se o usuário ligou ele.
  let check = { enabled: false };
  if (db.getSetting(uid, 'checker_on') === '1') check = { enabled: true, ...(await wa.ensureStarted(checker.checkerKey(uid))).getStatus() };
  res.json({ ...c.getStatus(), checker: check, verify: checker.getJob(uid) });
}));

// ---- WhatsApp verificador: só confere se os números existem; nunca envia mensagens ----
app.post('/api/checker/connect', wrap(async (req, res) => {
  db.setSetting(req.user.id, 'checker_on', '1');
  const c = await wa.ensureStarted(checker.checkerKey(req.user.id), { force: true });
  res.json(c.getStatus());
}));
app.post('/api/checker/restart', wrap(async (req, res) => {
  const c = wa.get(checker.checkerKey(req.user.id));
  await c.restart();
  res.json(c.getStatus());
}));
app.post('/api/checker/disconnect', wrap(async (req, res) => {
  checker.stopVerify(req.user.id);
  db.setSetting(req.user.id, 'checker_on', '0');
  await wa.get(checker.checkerKey(req.user.id)).disconnect();
  res.json({ ok: true });
}));
app.post('/api/contacts/verify', (req, res) => {
  try {
    res.json(checker.startVerify(req.user.id, ids(req.body?.ids)));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
app.get('/api/contacts/verify', (req, res) => res.json(checker.getJob(req.user.id)));
app.post('/api/contacts/verify/stop', (req, res) => res.json(checker.stopVerify(req.user.id)));

app.post('/api/whatsapp/restart', wrap(async (req, res) => {
  const c = wa.get(req.user.id);
  await c.restart();
  res.json(c.getStatus());
}));

app.post('/api/whatsapp/logout', wrap(async (req, res) => {
  const c = wa.get(req.user.id);
  await c.logout();
  res.json(c.getStatus());
}));

app.get('/api/whatsapp/groups', wrap(async (req, res) => {
  res.json({ groups: await wa.get(req.user.id).listGroups() });
}));

// ---- Painel e ajustes do envio automático ----
app.get('/api/dashboard', (req, res) => res.json(engine.dashboard(req.user.id)));

const publicConfig = (cfg) => {
  const { warmupDay, strikes, lastRestrictedDay, ...rest } = cfg;
  return rest;
};
app.get('/api/settings', (req, res) => res.json(publicConfig(store.getConfig(req.user.id))));
app.put('/api/settings', (req, res) => {
  try {
    const cfg = store.sanitizeConfig(req.body || {}, store.getConfig(req.user.id));
    res.json(publicConfig(store.saveConfig(req.user.id, cfg)));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
app.post('/api/auto', (req, res) => {
  const uid = req.user.id;
  const cfg = store.getConfig(uid);
  cfg.autoOn = !!req.body?.on;
  store.saveConfig(uid, cfg);
  engine.state(uid).nextAt = null;
  store.event(uid, 'info', cfg.autoOn ? 'Envio automático de campanhas ligado.' : 'Envio automático de campanhas desligado.');
  res.json(engine.dashboard(uid));
});

// ---- Campanhas ----
const campaignOut = (c) => c && { ...c, imageUrl: c.image ? `/api/files/${encodeURIComponent(c.image)}` : null };
app.get('/api/campaigns', (req, res) => res.json({ campaigns: store.listCampaigns(req.user.id).map(campaignOut) }));
app.post('/api/campaigns', (req, res) => res.json(campaignOut(store.createCampaign(req.user.id, { name: req.body?.name }))));
app.get('/api/campaigns/:id', (req, res) => {
  const c = store.getCampaign(req.user.id, req.params.id);
  if (!c) return res.status(404).json({ error: 'Campanha não encontrada' });
  res.json(campaignOut(c));
});
app.put('/api/campaigns/:id', (req, res) => {
  try {
    const { name, text, imageFirst, status } = req.body || {};
    res.json(campaignOut(store.updateCampaign(req.user.id, req.params.id, { name, text, imageFirst, status })));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
app.delete('/api/campaigns/:id', (req, res) => {
  const c = store.getCampaign(req.user.id, req.params.id);
  if (c) {
    removeUserFile(req.user.id, c.image);
    store.deleteCampaign(req.user.id, c.id);
  }
  res.json({ ok: true });
});
app.post('/api/campaigns/:id/image', upload.single('image'), (req, res) => {
  const c = store.getCampaign(req.user.id, req.params.id);
  if (!c) return res.status(404).json({ error: 'Campanha não encontrada' });
  if (!req.file) return res.status(400).json({ error: 'Envie uma imagem PNG, JPG, WEBP ou GIF (até 16MB)' });
  removeUserFile(req.user.id, c.image);
  res.json(campaignOut(store.updateCampaign(req.user.id, c.id, { image: req.file.filename })));
});
app.delete('/api/campaigns/:id/image', (req, res) => {
  const c = store.getCampaign(req.user.id, req.params.id);
  if (!c) return res.status(404).json({ error: 'Campanha não encontrada' });
  removeUserFile(req.user.id, c.image);
  res.json(campaignOut(store.updateCampaign(req.user.id, c.id, { image: null })));
});
app.get('/api/campaigns/:id/items', (req, res) =>
  res.json({ items: store.listItems(req.user.id, req.params.id, req.query.status) }));
// Prévia: o texto como vai sair para o primeiro da fila desta campanha.
app.get('/api/campaigns/:id/preview', (req, res) => {
  const c = store.getCampaign(req.user.id, req.params.id);
  if (!c) return res.status(404).json({ error: 'Campanha não encontrada' });
  const next = store.listItems(req.user.id, c.id, 'pending')[0] || null;
  res.json({ contact: next && { name: next.name, phone: next.phone }, text: renderText(c.text, next?.name) });
});
// Público: por etiquetas (vazio = todos os contatos), por ids ou colando números (que também entram nos contatos).
app.post('/api/campaigns/:id/audience', (req, res) => {
  try {
    const uid = req.user.id;
    const body = req.body || {};
    let contactIds = [];
    let invalid = [];
    if (typeof body.text === 'string' && body.text.trim()) {
      const parsed = parseList(body.text);
      invalid = parsed.invalid;
      db.addContacts(uid, parsed.valid);
      contactIds = parsed.valid.map((c) => store.contactByPhone(uid, c.phone)?.id).filter(Boolean);
    } else if (Array.isArray(body.contactIds)) contactIds = ids(body.contactIds);
    else contactIds = store.contactIdsByTags(uid, body.tags);
    const r = store.addToCampaign(uid, req.params.id, contactIds, { requeue: body.requeue === true });
    res.json({ ...r, invalid });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
app.post('/api/campaigns/:id/items/reset', (req, res) => {
  try {
    res.json({ changed: store.resetItems(req.user.id, req.params.id, ids(req.body?.ids), req.body?.all === true) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
app.post('/api/campaigns/:id/items/remove', (req, res) => {
  try {
    res.json({ removed: store.removeItems(req.user.id, req.params.id, ids(req.body?.ids)) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});
app.post('/api/campaign-items/:itemId/send', wrap(async (req, res) => {
  res.json({ item: await engine.sendItemNow(req.user.id, Number(req.params.itemId)) });
}));

// ---- Contatos ----
app.get('/api/contacts', (req, res) => res.json({ contacts: store.listContacts(req.user.id), tags: store.allTags(req.user.id) }));

app.post('/api/contacts', (req, res) => {
  const uid = req.user.id;
  const { valid, invalid } = parseList(req.body?.text);
  const { added, existing } = db.addContacts(uid, valid);
  const tags = store.parseTags(req.body?.tags);
  const contactIds = valid.map((c) => store.contactByPhone(uid, c.phone)?.id).filter(Boolean);
  if (tags.length) store.updateContactTags(uid, contactIds, tags, []);
  let campaign = null;
  if (req.body?.campaignId) {
    try { campaign = store.addToCampaign(uid, Number(req.body.campaignId), contactIds, { requeue: true }); } catch {}
  }
  res.json({ added, existing, invalid, campaign });
});

app.put('/api/contacts/:id', (req, res) => {
  try {
    const { name, tags, optedOut } = req.body || {};
    store.updateContact(req.user.id, Number(req.params.id), { name, tags, optedOut });
    if (optedOut) store.closeBlockedItems(req.user.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Ações em lote: etiquetas, colocar numa campanha, apagar.
app.post('/api/contacts/bulk', (req, res) => {
  try {
    const uid = req.user.id;
    const list = ids(req.body?.ids);
    if (!list.length) throw new Error('Selecione pelo menos um contato');
    const action = req.body?.action;
    if (action === 'tag') return res.json({ changed: store.updateContactTags(uid, list, store.parseTags(req.body.add), store.parseTags(req.body.remove)) });
    if (action === 'campaign') return res.json(store.addToCampaign(uid, Number(req.body.campaignId), list, { requeue: req.body.requeue === true }));
    if (action === 'delete') return res.json({ removed: store.deleteContacts(uid, list) });
    throw new Error('Ação desconhecida');
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Extrai pelo modelo interno do WhatsApp (dados já carregados, sem consultar números um a um) em segundo plano;
// a página acompanha por GET. Quem veio das conversas já falou com você: fica marcado como contato "quente".
app.post('/api/contacts/extract', wrap(async (req, res) => {
  const uid = req.user.id;
  const source = req.body?.source;
  const tags = store.parseTags(req.body?.tags);
  const job = wa.get(uid).startExtraction({ source, groupIds: req.body?.groupIds }, (contacts) => {
    const { added, existing } = db.addContacts(uid, contacts);
    if (source === 'chats') store.markWarm(uid, contacts.map((c) => c.phone));
    if (tags.length) store.updateContactTags(uid, contacts.map((c) => store.contactByPhone(uid, c.phone)?.id).filter(Boolean), tags, []);
    return { added, existing, total: contacts.length };
  });
  res.json(job);
}));

app.get('/api/contacts/extract', (req, res) => {
  const job = wa.get(req.user.id).getExtraction();
  res.json(job ? { ...job, result: job.result && { ...job.result, contacts: undefined } } : null);
});

// Traz para os contatos todos que já receberam com sucesso: desta conta ou de outra conta
// do mesmo dono — essa exige e-mail e senha da outra conta (cadastro é aberto, não dá para confiar só no pedido).
app.post('/api/contacts/import-sent', (req, res) => {
  try {
    const source = req.body?.email ? auth.login(req.body, req.ip) : req.user;
    const items = db.sentPhones(source.id);
    const { added } = db.addContacts(req.user.id, items);
    const tags = store.parseTags(req.body?.tags);
    if (tags.length) store.updateContactTags(req.user.id, items.map((c) => store.contactByPhone(req.user.id, c.phone)?.id).filter(Boolean), tags, []);
    res.json({ total: items.length, added });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ---- Agendamentos ----
const scheduleItemOut = (i) => ({ ...i, imageUrl: i.image ? `/api/files/${encodeURIComponent(i.image)}` : null });
app.get('/api/schedules', (req, res) => res.json({ schedules: store.listSchedules(req.user.id) }));
app.get('/api/schedules/:id', (req, res) => {
  const s = store.getSchedule(req.user.id, req.params.id);
  if (!s) return res.status(404).json({ error: 'Agendamento não encontrado' });
  res.json({ ...s, contents: store.scheduleItems(s.id).map(scheduleItemOut) });
});
app.post('/api/schedules', (req, res) => {
  try { res.json(store.saveSchedule(req.user.id, null, req.body || {})); } catch (err) { res.status(400).json({ error: err.message }); }
});
app.put('/api/schedules/:id', (req, res) => {
  try { res.json(store.saveSchedule(req.user.id, Number(req.params.id), req.body || {})); } catch (err) { res.status(400).json({ error: err.message }); }
});
app.delete('/api/schedules/:id', (req, res) => {
  const s = store.getSchedule(req.user.id, req.params.id);
  if (s) {
    for (const i of store.scheduleItems(s.id)) removeUserFile(req.user.id, i.image);
    store.deleteSchedule(req.user.id, s.id);
  }
  res.json({ ok: true });
});
app.post('/api/schedules/:id/run', wrap(async (req, res) => {
  await engine.runScheduleNow(req.user.id, Number(req.params.id));
  res.json({ ok: true });
}));
// Conteúdos: texto e imagem opcional (multipart).
app.post('/api/schedules/:id/contents', upload.single('image'), (req, res) => {
  try {
    if (!String(req.body?.text || '').trim() && !req.file) throw new Error('Escreva o texto ou escolha uma imagem');
    res.json(scheduleItemOut(store.addScheduleItem(req.user.id, Number(req.params.id), { text: req.body.text, image: req.file?.filename })));
  } catch (err) {
    if (req.file) removeUserFile(req.user.id, req.file.filename);
    res.status(400).json({ error: err.message });
  }
});
app.put('/api/schedule-contents/:itemId', upload.single('image'), (req, res) => {
  try {
    const cur = store.getScheduleItem(req.user.id, Number(req.params.itemId));
    if (!cur) throw new Error('Conteúdo não encontrado');
    let image;
    if (req.file || req.body?.removeImage === '1') {
      removeUserFile(req.user.id, cur.image);
      image = req.file ? req.file.filename : null;
    }
    const used = req.body?.used === undefined ? undefined : req.body.used === '1';
    res.json(scheduleItemOut(store.updateScheduleItem(req.user.id, cur.id, { text: req.body?.text, image, used })));
  } catch (err) {
    if (req.file) removeUserFile(req.user.id, req.file.filename);
    res.status(400).json({ error: err.message });
  }
});
app.delete('/api/schedule-contents/:itemId', (req, res) => {
  const it = store.deleteScheduleItem(req.user.id, Number(req.params.itemId));
  if (it) removeUserFile(req.user.id, it.image);
  res.json({ ok: true });
});

app.get('/api/history', (req, res) => res.json({ history: db.history(req.user.id) }));

engine.start();

app.listen(PORT, () => {
  console.log(`Aplicação rodando em http://localhost:${PORT}`);
});

process.on('SIGTERM', async () => { await wa.stopAll(); process.exit(0); });
process.on('SIGINT', async () => { await wa.stopAll(); process.exit(0); });
