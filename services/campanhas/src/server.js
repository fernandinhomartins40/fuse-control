const path = require('path');
const fs = require('fs');
const express = require('express');
const cookieParser = require('cookie-parser');
const multer = require('multer');
const db = require('./db');
const wa = require('./whatsapp');
const auth = require('./auth');
const { parseList, normalizePhone } = require('./phone');
const sso = require('./sso');
const { renderText } = require('./template');
const store = require('./store');
const engine = require('./engine');
const ritmo = require('./ritmo');
const checker = require('./checker');
const numeros = require('./numeros');
const media = require('./media');
const posts = require('./posts');
const apikeys = require('./apikeys');
const mcp = require('./mcp');
const social = require('./social');
const insights = require('./insights');
const trafego = require('./trafego');
const outreach = require('./outreach');
const studio = require('./studio');
const arte = require('./arte');
// BASE_PATH: prefixo quando roda dentro do Fuse Control (ex.: /campanhas); vazio quando roda sozinho.
const BASE_PATH = (process.env.BASE_PATH || '').replace(/\/$/, '');
const PANEL_URL = (process.env.PANEL_URL || '').replace(/\/$/, '');
const baseUrl = (req) => `${req.protocol}://${req.get('host')}${BASE_PATH}`;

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

// Eventos do Velomail (abertura, clique, falha): corpo bruto para conferir a assinatura HMAC.
app.post('/hooks/velomail/:uid', express.raw({ type: '*/*', limit: '1mb' }), (req, res) => {
  const ok = outreach.velomailEvent(Number(req.params.uid), req.body || Buffer.alloc(0), req.get('X-Webhook-Signature'));
  res.status(ok ? 200 : 401).end();
});
// Descadastro do e-mail (link no rodapé de cada envio).
app.get('/u/:token', (req, res) => {
  const p = outreach.unsubscribe(req.params.token);
  res.type('html').send(`<!DOCTYPE html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Descadastro</title>
<body style="font:17px/1.6 system-ui,sans-serif;max-width:520px;margin:15vh auto;padding:0 20px;color:#1c1f3d"><h1 style="font-size:1.5rem">${p ? 'Pronto, você foi descadastrado.' : 'Link inválido ou já usado.'}</h1>
<p>${p ? 'Você não vai mais receber estes e-mails.' : 'Se continuar recebendo, responda ao e-mail pedindo para sair.'}</p></body></html>`);
});

// MCP aceita arquivos pequenos em base64; o resto da API fica com 2 MB.
app.use('/mcp', express.json({ limit: '12mb' }));
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());
app.use(auth.loadUser);
// Modo Fuse Control: o usuário "admin" nasce no formato de campanhas (o login original faz isso a cada entrada).
let ssoReady = false;
app.use((req, res, next) => {
  if (auth.SSO_SECRET && req.user && !ssoReady) { store.migrateUser(req.user.id); ssoReady = true; }
  next();
});
// Sem tela de login nem cadastro próprios dentro do painel.
if (auth.SSO_SECRET) {
  app.get('/login.html', (req, res) => res.redirect('./'));
  app.post(['/auth/register', '/auth/login', '/auth/google'], (req, res) => res.status(403).json({ error: 'Entre pelo Fuse Control.' }));
}
app.use(apikeys.fromHeader); // "Authorization: Bearer zf_..." vale como login (automação/IA)

// ---- MCP para IA (só com chave de API) ----
app.post('/mcp', (req, res, next) => (req.viaKey ? next() : res.status(401).json({ error: 'Envie a chave de API no cabeçalho Authorization: Bearer zf_...' })),
  (req, res) => mcp.handle(req, res).catch((err) => res.status(500).json({ jsonrpc: '2.0', id: null, error: { code: -32603, message: err.message } })));
app.all('/mcp', (req, res) => res.status(405).set('Allow', 'POST').json({ error: 'Use POST' }));
// no-cache: o navegador sempre confere se há versão nova (evita tela antiga após deploy).
app.use(express.static(path.join(__dirname, '..', 'public'), { setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));
// Editor de artes: Fabric.js (MIT) servido do node_modules, sem CDN.
app.get('/vendor/fabric.min.js', (req, res) => res.set('Cache-Control', 'no-cache').sendFile(arte.FABRIC_JS));
app.get('/vendor/fabric-extensions.min.js', (req, res) => res.set('Cache-Control', 'no-cache').sendFile(arte.FABRIC_EXT_JS));

const wrap = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((err) => res.status(400).json({ error: err.message }));

// ---- Login ----
app.get('/api/config', (req, res) => res.json({ googleClientId: auth.GOOGLE_CLIENT_ID, allowRegistration: auth.ALLOW_REGISTRATION, fuseApps: Boolean(auth.SSO_SECRET && PANEL_URL) }));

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

// Link público e temporário (assinado) de uma mídia, para a Meta baixar ao publicar no Instagram/Facebook.
app.get('/pub/m/:token/:name', (req, res) => {
  const t = social.verifyPublic(req.params.token);
  const m = t && media.get(t.userId, t.mediaId);
  if (!m) return res.status(404).end();
  res.type(m.mime || 'application/octet-stream').sendFile(media.fullPath(t.userId, m));
});

// ---- Daqui para baixo tudo exige login e é isolado por usuário ----
app.use('/api', auth.requireUser);

app.get('/api/me', (req, res) => {
  const { id, email, name, picture, password_hash } = req.user;
  res.json({ id, email, name, picture, hasPassword: !!password_hash });
});

app.post('/api/password', (req, res, next) => (req.viaKey ? res.status(403).json({ error: 'Troque a senha pela tela' }) : next()), (req, res) => {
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
  for (const s of numeros.EXTRAS) if (numeros.isOn(uid, s)) await wa.ensureStarted(numeros.key(uid, s));
  res.json({ ...c.getStatus(), checker: check, numbers: engine.numberList(uid), verify: checker.getJob(uid) });
}));

// WhatsApps 2 e 3 (e o verificador, se for usado para enviar): conectar, reconectar, trocar, remover, enviar, nao_enviar.
app.post('/api/numeros/:slot/:acao', wrap(async (req, res) => {
  await numeros.act(req.user.id, req.params.slot, req.params.acao);
  res.json({ numbers: engine.numberList(req.user.id) });
}));

// ---- WhatsApp verificador: confere se os números existem ----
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
  checker.stop(req.user.id);
  db.setSetting(req.user.id, 'checker_on', '0');
  await wa.get(checker.checkerKey(req.user.id)).disconnect();
  res.json({ ok: true });
}));
// ---- Página Verificar: fila própria de números ----
app.get('/api/verify', (req, res) => res.json({ items: checker.list(req.user.id), job: checker.getJob(req.user.id) }));
app.post('/api/verify/add', (req, res) => {
  const uid = req.user.id;
  if (req.body?.fromContacts) return res.json(checker.enqueueContacts(uid, ids(req.body.ids)));
  const { valid, invalid } = parseList(req.body?.text);
  res.json({ ...checker.enqueue(uid, valid.map((c) => ({ phone: c.phone, name: c.name })), { requeue: req.body?.requeue === true }), invalid });
});
const verifyAction = (fn) => (req, res) => { try { res.json(fn(req)); } catch (err) { res.status(400).json({ error: err.message }); } };
app.post('/api/verify/start', verifyAction((req) => checker.start(req.user.id)));
app.post('/api/verify/stop', verifyAction((req) => checker.stop(req.user.id)));
app.post('/api/verify/save', verifyAction((req) => checker.saveAsContacts(req.user.id, ids(req.body?.ids), req.body?.tags)));
app.post('/api/verify/retry-names', wrap(async (req, res) => res.json(await checker.retryNames(req.user.id))));
app.post('/api/contacts/find-names', wrap(async (req, res) => res.json(await checker.fillContactNames(req.user.id, ids(req.body?.ids)))));
app.post('/api/verify/clear', verifyAction((req) => ({ removed: checker.clear(req.user.id, req.body?.status) })));
app.put('/api/verify/:id', verifyAction((req) => ({ changed: checker.rename(req.user.id, Number(req.params.id), req.body?.name) })));
app.delete('/api/verify/:id', verifyAction((req) => ({ removed: checker.removeOne(req.user.id, Number(req.params.id)) })));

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
// Início: resumo dos três canais e a agenda de hoje de todos eles.
app.get('/api/overview', (req, res) => {
  const uid = req.user.id;
  const d = engine.dashboard(uid);
  const day = posts.stamp(new Date()).slice(0, 10);
  const week = posts.stamp(new Date(Date.now() + 7 * 86400000));
  const accs = social.accounts(uid);
  const net = (n, network) => {
    const today = posts.list(uid, { net: n, status: 'all', from: day, to: day }).filter((p) => p.status !== 'canceled');
    const next = posts.list(uid, { net: n, status: 'pending', limit: 1 })[0] || null;
    const last = posts.list(uid, { net: n, status: 'sent', limit: 1 })[0] || null;
    return {
      accounts: accs.filter((a) => a.network === network).length,
      sent: today.filter((p) => p.status === 'sent').length, pending: today.filter((p) => p.status === 'pending').length, failed: today.filter((p) => p.status === 'failed').length,
      week: posts.list(uid, { net: n, status: 'pending', to: week }).length,
      next, last,
    };
  };
  const agenda = [
    ...d.schedulesToday.map((s) => ({ channel: 'wa', time: s.time, title: s.name, sub: `Recorrente · ${s.target}`, status: s.sent ? 'sent' : s.skipped ? 'canceled' : 'pending', kind: 'rec', id: s.id })),
    ...posts.list(uid, { status: 'all', from: day, to: day }).filter((p) => p.status !== 'canceled').map((p) => ({
      channel: social.isSocial(p.target) ? p.target.slice(0, 2) : 'wa', time: p.send_at.slice(11), title: p.target_name || p.target,
      sub: p.text.slice(0, 90), media: p.media[0] || null, status: p.status, kind: 'post', id: p.id, link: p.link,
    })),
  ].sort((a, b) => (a.time < b.time ? -1 : 1));
  res.json({
    whatsapp: { state: wa.get(uid).state, health: d.health, healthText: d.healthText, sentToday: d.sentToday, limit: d.limit, autoOn: d.autoOn, paused: d.paused, pending: d.pending },
    instagram: net('ig', 'instagram'), facebook: net('fb', 'facebook'), agenda, events: d.events.slice(0, 15),
  });
});

const publicConfig = (cfg) => {
  const { warmupDay, strikes, lastRestrictedDay, nums, ...rest } = cfg;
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
const campaignOut = (c) => c && {
  ...c,
  imageUrl: c.image ? `/api/files/${encodeURIComponent(c.image)}` : null,
  media: String(c.media_ids || '').split(',').filter(Boolean).map((id) => media.out(media.get(c.user_id, Number(id)))).filter(Boolean),
};
// Lista com o último enviado e o próximo da fila de cada campanha (para o cartão mostrar o andamento).
app.get('/api/campaigns', (req, res) => {
  const cd = store.getConfig(req.user.id).cooldownDays;
  res.json({ campaigns: store.listCampaigns(req.user.id).map((c) => {
    const p = c.status === 'done' ? null : store.campaignProgress(req.user.id, c.id, cd);
    return { ...campaignOut(c), last: p?.recentes.find((r) => r.status === 'sent') || null, next: p?.a_seguir[0] || null };
  }) });
});
app.post('/api/campaigns', (req, res) => res.json(campaignOut(store.createCampaign(req.user.id, { name: req.body?.name }))));
app.get('/api/campaigns/:id', (req, res) => {
  const c = store.getCampaign(req.user.id, req.params.id);
  if (!c) return res.status(404).json({ error: 'Campanha não encontrada' });
  res.json(campaignOut(c));
});
app.put('/api/campaigns/:id', (req, res) => {
  try {
    const { name, text, imageFirst, status, mediaIds } = req.body || {};
    res.json(campaignOut(store.updateCampaign(req.user.id, req.params.id, { name, text, imageFirst, status, mediaIds })));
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
// Usuários dos apps integrados ao Fuse Control (o painel busca pelo conector Fuse Admin v1).
async function panel(path) {
  if (!auth.SSO_SECRET || !PANEL_URL) throw new Error('Disponível só dentro do Fuse Control.');
  const r = await fetch(PANEL_URL + path, { headers: { 'X-Fuse-Auth': sso.sign(auth.SSO_SECRET) }, signal: AbortSignal.timeout(120_000) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Painel respondeu ${r.status}`);
  return data;
}
app.get('/api/fuse/apps', wrap(async (req, res) => res.json(await panel('/internal/audiences'))));

// Público: por etiquetas (vazio = todos os contatos), por ids, colando números (que também entram nos contatos)
// ou pelos usuários de um app do Fuse Control. Quem pediu para sair fica de fora em addToCampaign.
app.post('/api/campaigns/:id/audience', wrap(async (req, res) => {
  try {
    const uid = req.user.id;
    const body = req.body || {};
    let contactIds = [];
    let invalid = [];
    if (typeof body.appId === 'string' && body.appId) {
      const { people } = await panel(`/internal/audiences/${encodeURIComponent(body.appId)}`);
      const valid = [];
      for (const p of people || []) {
        const phone = normalizePhone(p.phone);
        if (phone) valid.push({ phone, name: p.name || null }); else invalid.push(p.phone);
      }
      db.addContacts(uid, valid);
      contactIds = valid.map((c) => store.contactByPhone(uid, c.phone)?.id).filter(Boolean);
    } else if (typeof body.text === 'string' && body.text.trim()) {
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
}));
// Iniciar envios (botão nas campanhas): ativa, liga o automático, reconecta o WhatsApp e diz o que ainda impede.
app.post('/api/campaigns/:id/start', wrap(async (req, res) => res.json(await engine.startSending(req.user.id, [Number(req.params.id)]))));
app.get('/api/campaigns/:id/progress', (req, res) => { try { res.json(engine.progress(req.user.id, req.params.id)); } catch (err) { res.status(400).json({ error: err.message }); } });
// Ritmo Inteligente (limite por dia, plano e divisão entre campanhas)
app.get('/api/ritmo', (req, res) => res.json(ritmo.overview(req.user.id)));
app.put('/api/ritmo', (req, res) => { try { res.json(ritmo.configure(req.user.id, req.body || {})); } catch (err) { res.status(400).json({ error: err.message }); } });
app.get('/api/send-diagnosis', (req, res) => res.json(engine.diagnose(req.user.id)));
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

app.post('/api/tags/rename', (req, res) => {
  try { res.json({ changed: store.renameTag(req.user.id, req.body?.from, req.body?.to) }); } catch (err) { res.status(400).json({ error: err.message }); }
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
// ---- Atendimento automático (IA no WhatsApp de atendimento) ----
const atend = require('./atendimento');
const brandIdOf = (uid) => (ref) => { const s = String(ref).trim().toLowerCase(); const b = studio.brands(uid).find((x) => String(x.id) === s || x.name.toLowerCase() === s); if (!b) throw new Error('Marca não encontrada'); return b.id; };
app.get('/api/atendimento', (req, res) => {
  const uid = req.user.id;
  const c = atend.config(uid);
  res.json({ numeros: caixa.numeros(uid), config: { ...c, connected: wa.get(`${uid}-${c.slot}`).state === 'ready' }, stats: atend.stats(uid, 30), products: atend.products(uid, { all: true }),
    brands: studio.brands(uid).map((b) => ({ id: b.id, name: b.name })), convs: atend.listConvs(uid, { limit: 200 }) });
});
app.get('/api/atendimento/saude', wrap(async (req, res) => res.json(await atend.situacao(req.user.id))));
app.post('/api/atendimento/config', wrap(async (req, res) => res.json(atend.saveConfig(req.user.id, req.body || {}) && atend.config(req.user.id))));
app.post('/api/atendimento/produtos', wrap(async (req, res) => res.json(atend.saveProduct(req.user.id, req.body || {}, brandIdOf(req.user.id)))));
app.delete('/api/atendimento/produtos/:id', wrap(async (req, res) => res.json({ removed: atend.removeProduct(req.user.id, Number(req.params.id)) })));
app.get('/api/atendimento/conversas/:id', wrap(async (req, res) => {
  const c = atend.convById(req.user.id, Number(req.params.id));
  if (!c) return res.status(404).json({ error: 'Conversa não encontrada' });
  res.json({ ...c, messages: atend.history(c.id, 300) });
}));
app.post('/api/atendimento/conversas/:id/responder', wrap(async (req, res) => res.json(await atend.humanReply(req.user.id, Number(req.params.id), req.body?.text))));
app.post('/api/atendimento/conversas/:id/situacao', wrap(async (req, res) => res.json(atend.setStatus(req.user.id, Number(req.params.id), req.body?.para === 'equipe' ? 'humano' : 'ia'))));
app.post('/api/atendimento/testar', wrap(async (req, res) => res.json(await atend.simulate(req.user.id, req.body?.text || '', { productId: Number(req.body?.product) || null }))));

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
  await engine.runScheduleNow(req.user.id, Number(req.params.id), { advance: req.body?.adiantar === true });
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

// ---- Biblioteca de mídia (fotos, vídeos, áudios e documentos no volume da VPS) ----
const mediaUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, media.userDir(req.user.id)),
    filename: (req, file, cb) => cb(null, `m-${Date.now()}-${Math.random().toString(16).slice(2, 10)}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: media.MAX_BYTES, files: 60 },
});
const saveUploads = (req) => {
  const saved = new Map();
  const errors = [];
  for (const f of req.files?.files || req.files || []) {
    try {
      const m = media.addUploaded(req.user.id, f);
      saved.set(m.name.toLowerCase(), m);
    } catch (err) { errors.push(err.message); }
  }
  return { saved, errors };
};
// Biblioteca com o uso de cada mídia (envios programados), totais e lotes, para a página Mídias e para a IA.
app.get('/api/media', (req, res) => {
  const uid = req.user.id;
  const use = media.usage(uid);
  const list = media.list(uid).map((m) => {
    const posts = use.get(m.id) || [];
    const next = posts.find((p) => p.status === 'pending');
    return { ...media.out(m), posts, pending: posts.filter((p) => p.status === 'pending').length, sent: posts.filter((p) => p.status === 'sent').length, failed: posts.filter((p) => p.status === 'failed').length, next: next?.send_at || null, batches: [...new Set(posts.map((p) => p.batch).filter(Boolean))] };
  });
  res.json({ media: list, folders: media.folders(uid), totalSize: list.reduce((a, m) => a + m.size, 0), accept: media.ACCEPT });
});
app.patch('/api/media/:id', (req, res) => {
  try {
    const uid = req.user.id, id = Number(req.params.id);
    if (!media.get(uid, id)) return res.status(404).json({ error: 'Mídia não encontrada' });
    if (req.body?.folder !== undefined) media.move(uid, [id], req.body.folder);
    res.json(media.out(req.body?.name !== undefined ? media.rename(uid, id, req.body.name) : media.get(uid, id)));
  } catch (err) { res.status(400).json({ error: err.message }); }
});
// Pastas: mover várias mídias de uma vez e renomear/desfazer uma pasta (nome vazio = sem pasta).
app.post('/api/media/move', (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Number.isInteger) : [];
  if (!ids.length) return res.status(400).json({ error: 'Marque ao menos uma mídia' });
  res.json(media.move(req.user.id, ids, req.body.folder));
});
app.post('/api/media/folders/rename', (req, res) => {
  try { res.json(media.renameFolder(req.user.id, req.body?.from, req.body?.to)); } catch (err) { res.status(400).json({ error: err.message }); }
});
app.post('/api/media', mediaUpload.array('files', 60), (req, res) => {
  const { saved, errors } = saveUploads(req);
  if (req.body?.folder) for (const m of saved.values()) { media.move(req.user.id, [m.id], req.body.folder); m.folder = media.cleanFolder(req.body.folder); }
  res.status(saved.size || !errors.length ? 200 : 400).json({ media: [...saved.values()].map(media.out), errors, error: errors.length && !saved.size ? errors[0] : undefined });
});
app.post('/api/media/url', wrap(async (req, res) => {
  const m = await media.addFromUrl(req.user.id, req.body?.url, req.body?.nome || req.body?.name);
  const folder = req.body?.pasta ?? req.body?.folder;
  if (folder) media.move(req.user.id, [m.id], folder);
  res.json(media.out(media.get(req.user.id, m.id)));
}));
app.get('/api/media/:id/file', (req, res) => {
  const m = media.get(req.user.id, Number(req.params.id));
  if (!m) return res.status(404).end();
  res.type(m.mime || 'application/octet-stream').sendFile(media.fullPath(req.user.id, m));
});
app.delete('/api/media/:id', (req, res) => {
  try { res.json({ ok: media.remove(req.user.id, Number(req.params.id)) }); } catch (err) { res.status(400).json({ error: err.message }); }
});

// ---- Conversas (estilo WhatsApp): mensagens de cada número, ver e responder ----
const conversas = require('./conversas');
const numerosMod = require('./numeros');
const slotKey = (uid, slot) => { if (!Object.hasOwn(numerosMod.LABEL, slot)) throw new Error('WhatsApp inválido'); return String(numerosMod.key(uid, slot)); };
const chatGroups = new Map(); // nomes dos grupos por número (10 min)
async function groupNames(key) {
  const hit = chatGroups.get(key);
  if (hit && Date.now() - hit.at < 600000) return hit.list;
  const c = wa.get(key);
  const list = c.state === 'ready' ? await c.listGroups().catch(() => null) : null;
  if (list) chatGroups.set(key, { at: Date.now(), list });
  return list || hit?.list || null;
}
app.get('/api/conversas', (req, res) => {
  const uid = req.user.id;
  res.json({ numbers: numerosMod.SLOTS.filter((s) => s === '1' || numerosMod.isOn(uid, s)).map((s) => {
    const c = wa.get(numerosMod.key(uid, s));
    return { slot: s, label: numerosMod.LABEL[s], state: c.state, me: c.me || null, attendance: atend.atende(uid, s) };
  }) });
});
app.get('/api/conversas/:slot/chats', wrap(async (req, res) => {
  const key = slotKey(req.user.id, req.params.slot);
  res.json({ chats: conversas.chats(key, { search: req.query.q || '', groups: await groupNames(key) }) });
}));
app.get('/api/conversas/:slot/chats/:chat', wrap(async (req, res) => {
  const key = slotKey(req.user.id, req.params.slot);
  const chat = String(req.params.chat);
  const groups = await groupNames(key);
  const item = conversas.chats(key, { groups, limit: 1000 }).find((c) => c.chat === chat);
  res.json({ chat, group: chat.endsWith('@g.us'), name: item?.name || null, phone: chat.endsWith('@g.us') ? null : chat.split('@')[0], messages: conversas.messages(key, chat, { before: req.query.antes }) });
}));
app.post('/api/conversas/:slot/chats/:chat/lido', wrap(async (req, res) => { conversas.markRead(slotKey(req.user.id, req.params.slot), String(req.params.chat)); res.json({ ok: true }); }));
// Enviar: texto e/ou um arquivo (que também vai para a biblioteca, pasta "Conversas").
app.post('/api/conversas/:slot/enviar', mediaUpload.array('files', 10), wrap(async (req, res) => {
  const uid = req.user.id;
  const key = slotKey(uid, req.params.slot);
  const chat = String(req.body?.chat || '');
  if (!/@(s\.whatsapp\.net|g\.us)$/.test(chat)) throw new Error('Conversa inválida');
  const { saved, errors } = saveUploads(req);
  if (errors.length) throw new Error(errors[0]);
  const files = [...saved.values()].map((m) => { media.move(uid, [m.id], 'Conversas'); return { path: media.fullPath(uid, m), kind: req.body?.voz === '1' ? 'audio' : m.kind, mime: m.mime, name: m.name }; }); // a voz gravada no Android chega em webm, que pela extensão seria vídeo
  const text = String(req.body?.text || '');
  if (!text.trim() && !files.length) throw new Error('Escreva a mensagem ou escolha um arquivo');
  const c = wa.get(key);
  const isGroup = chat.endsWith('@g.us');
  const extras = { quote: caixa.citacao(uid, req.params.slot, chat, req.body?.cita), ...(req.body?.voz === '1' && { voice: true }) };
  if (!isGroup) return res.json(await caixa.enviarPessoa(uid, req.params.slot, chat.split('@')[0], text, { files, ...extras }));
  const r = await c.sendMessage({ chatId: chat, template: text, files, extras: { preview: true, literal: true, ...extras } });
  res.json({ ok: true, ids: r.ids });
}));
// Arquivo mandado por outra pessoa: foto, áudio, vídeo e PDF abrem na tela; o resto só baixa.
function soMidia(res, mime, nome = 'arquivo') {
  const t = String(mime || '').split(';')[0].trim().toLowerCase();
  const abre = /^(image\/(?!svg)|audio\/|video\/|application\/pdf$)/.test(t);
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=86400' });
  res.type(abre ? t : 'application/octet-stream');
  if (!abre) res.attachment(nome).type('application/octet-stream');
}
app.get('/api/conversas/arquivo/:id', wrap(async (req, res) => {
  const uid = req.user.id, chaves = numerosMod.SLOTS.map((s) => String(numerosMod.key(uid, s)));
  let f = conversas.fileOf(chaves, req.params.id);
  let motivo = 'arquivo não guardado';
  if (!f && await conversas.baixar(chaves, req.params.id, wa.get).catch((err) => { motivo = String(err.message).slice(0, 400); console.log('[midia]', motivo.slice(0, 120)); return false; })) f = conversas.fileOf(chaves, req.params.id);
  if (!f) return res.status(404).json({ error: motivo });
  soMidia(res, f.mime, f.name);
  res.sendFile(path.resolve(f.path));
}));

// ---- Caixa única (tela /mensagens do painel): WhatsApp, Instagram Direct e Messenger ----
const caixa = require('./caixa');
const triagem = require('./triagem');
app.get('/api/caixa', wrap(async (req, res) => {
  if (req.query.atualizar) await caixa.sincronizar(req.user.id, { forcar: true });
  else caixa.sincronizar(req.user.id).catch((err) => console.error('[caixa]', err.message));
  res.json(caixa.lista(req.user.id));
}));
app.get('/api/caixa/conversa', wrap(async (req, res) => res.json(await caixa.abrir(req.user.id, String(req.query.id || ''), { vendo: req.query.vendo === '1', antes: Number(req.query.antes) || null }))));
// Foto, áudio ou vídeo de uma mensagem do Instagram ou do Messenger.
app.get('/api/caixa/meta', wrap(async (req, res) => {
  const r = await caixa.midiaMeta(req.user.id, String(req.query.id || ''), String(req.query.msg || ''), String(req.headers.range || ''));
  if (!r.ok) { await r.body?.cancel(); return res.status(404).end(); }
  soMidia(res, r.headers.get('content-type'));
  for (const h of ['content-length', 'content-range', 'accept-ranges']) if (r.headers.get(h)) res.set(h, r.headers.get(h));
  res.status(r.status);
  const corpo = require('stream').Readable.fromWeb(r.body);
  corpo.on('error', () => res.destroy()); res.on('close', () => corpo.destroy());
  corpo.pipe(res);
}));
app.post('/api/caixa/antigas', wrap(async (req, res) => res.json(await caixa.pedirAntigas(req.user.id, String(req.body?.id || '')))));
app.post('/api/caixa/acao', wrap(async (req, res) => res.json(await caixa.agir(req.user.id, req.body || {}))));
app.get('/api/caixa/ficha', wrap(async (req, res) => res.json(caixa.ficha(req.user.id, String(req.query.id || '')))));
app.post('/api/caixa/ficha', wrap(async (req, res) => res.json(caixa.salvarFicha(req.user.id, req.body || {}))));
app.get('/api/caixa/prontas', wrap(async (req, res) => res.json(caixa.prontas(req.user.id))));
app.post('/api/caixa/prontas', wrap(async (req, res) => res.json(caixa.salvarPronta(req.user.id, req.body || {}))));
app.get('/api/caixa/procurar', wrap(async (req, res) => res.json(caixa.procurar(req.user.id, req.query.q))));
app.post('/api/caixa/nova', wrap(async (req, res) => res.json(await caixa.nova(req.user.id, req.body || {}))));
app.post('/api/caixa/triagem', wrap(async (req, res) => {
  triagem.salvar(req.user.id, req.body || {});
  triagem.rodar(req.user.id, { forcar: true }).catch((err) => console.error('[triagem]', err.message));
  res.json(triagem.resumo(req.user.id));
}));
app.post('/api/caixa/sugerir', wrap(async (req, res) => res.json(await caixa.sugerir(req.user.id, String(req.body?.id || ''), req.body?.pedido))));
// Instagram e Messenger no automático: contas em que a IA responde e respostas prontas (comentário, story, palavra).
const auto = require('./auto');
app.get('/api/caixa/auto', wrap(async (req, res) => res.json(auto.ver(req.user.id))));
app.get('/api/caixa/auto/publicacoes', wrap(async (req, res) => res.json(await auto.publicacoes(req.user.id, req.query.conta))));
app.get('/api/caixa/auto/permissoes', wrap(async (req, res) => res.json(await auto.permissoes(req.user.id, req.query.conta))));
app.post('/api/caixa/auto/contas', wrap(async (req, res) => res.json(auto.escolherContas(req.user.id, req.body?.contas))));
app.post('/api/caixa/auto/regra', wrap(async (req, res) => res.json(auto.salvarRegra(req.user.id, req.body || {}))));
app.post('/api/caixa/depois', wrap(async (req, res) => res.json(req.body?.cancelar ? caixa.cancelarDepois(req.user.id, req.body.cancelar) : caixa.guardarDepois(req.user.id, String(req.body?.id || ''), req.body?.texto))));
app.post('/api/caixa/responder', wrap(async (req, res) => res.json(await caixa.responderDireto(req.user.id, String(req.body?.id || ''), req.body?.texto))));
app.post('/api/caixa/resolver', wrap(async (req, res) => res.json(caixa.resolver(req.user.id, String(req.body?.id || ''), req.body?.desfazer !== true))));

// ---- Envios programados por data (um a um, em lote por arquivo, pela API ou pelo MCP) ----
const groupsIfReady = async (userId) => {
  const c = wa.get(userId);
  return c.state === 'ready' ? c.listGroups().catch(() => null) : null;
};
app.get('/api/posts', (req, res) => res.json({ posts: posts.list(req.user.id, { status: req.query.status, batch: req.query.lote || req.query.batch, from: req.query.de, to: req.query.ate, net: req.query.rede }) }));
app.patch('/api/posts/:id', (req, res) => {
  try { res.json(posts.update(req.user.id, Number(req.params.id), req.body || {})); } catch (err) { res.status(400).json({ error: err.message }); }
});
app.get('/api/posts/batches', (req, res) => res.json({ batches: posts.batches(req.user.id) }));
// JSON direto (API/IA): { lote, padrao, envios: [...], simular }
app.post('/api/posts/batch', wrap(async (req, res) => {
  const { simular, ...data } = req.body || {};
  const r = await posts.importBatch(req.user.id, data, { groups: await groupsIfReady(req.user.id), dryRun: !!simular });
  if (r.created && !r.dryRun) store.event(req.user.id, 'info', `Lote "${r.batch}": ${r.created} envio(s) programado(s).`);
  res.status(r.ok ? 200 : 400).json({ ...r, error: r.ok ? undefined : `${r.errors.length} erro(s) no lote: ${r.errors[0]}` });
}));
// Arquivo do lote (.json) + fotos/vídeos juntos (tela). As mídias ficam na biblioteca mesmo se o lote tiver erro.
app.post('/api/posts/import', mediaUpload.fields([{ name: 'lote', maxCount: 1 }, { name: 'files', maxCount: 60 }]), wrap(async (req, res) => {
  const json = req.files?.lote?.[0];
  if (!json) throw new Error('Escolha o arquivo do lote (.json)');
  const text = fs.readFileSync(json.path, 'utf8');
  fs.rmSync(json.path, { force: true });
  const { saved, errors: uploadErrors } = saveUploads(req);
  const r = await posts.importBatch(req.user.id, text.replace(/^﻿/, ''), { uploaded: saved, groups: await groupsIfReady(req.user.id), dryRun: req.body?.simular === '1' });
  if (r.created && !r.dryRun) store.event(req.user.id, 'info', `Lote "${r.batch}": ${r.created} envio(s) programado(s).`);
  res.status(r.ok ? 200 : 400).json({ ...r, errors: [...uploadErrors, ...r.errors], uploaded: saved.size, error: r.ok ? undefined : `${r.errors.length} erro(s) no lote: ${r.errors[0]}` });
}));
app.post('/api/posts/cancel', (req, res) => res.json({ canceled: posts.cancel(req.user.id, { ids: ids(req.body?.ids), batch: req.body?.lote || req.body?.batch }) }));
app.post('/api/posts/:id/send-now', wrap(async (req, res) => {
  await engine.runPostNow(req.user.id, Number(req.params.id));
  res.json({ ok: true });
}));
app.post('/api/schedules/:id/skip-today', wrap(async (req, res) => {
  engine.skipScheduleToday(req.user.id, Number(req.params.id));
  res.json({ ok: true });
}));
app.post('/api/posts/:id/retry', (req, res) => res.json({ changed: posts.retry(req.user.id, Number(req.params.id), req.body?.quando) }));

// ---- Chaves de API (só pela tela, com login normal) ----
const noKey = (req, res, next) => (req.viaKey ? res.status(403).json({ error: 'Esta ação só pode ser feita pela tela, com login' }) : next());
app.get('/api/keys', noKey, (req, res) => res.json({ keys: apikeys.list(req.user.id) }));
app.post('/api/keys', noKey, (req, res) => res.json(apikeys.create(req.user.id, req.body?.name)));
app.delete('/api/keys/:id', noKey, (req, res) => res.json({ revoked: apikeys.revoke(req.user.id, Number(req.params.id)) }));

// ---- Instagram e Facebook (app da Meta do próprio usuário) ----
// ---- Campanhas de e-mail, Instagram Direct e Messenger ----
app.get('/api/email/settings', (req, res) => res.json(outreach.emailOut(req.user.id, baseUrl(req))));
app.put('/api/email/settings', (req, res) => {
  try { outreach.saveEmailSettings(req.user.id, req.body || {}, baseUrl(req)); res.json(outreach.emailOut(req.user.id, baseUrl(req))); } catch (err) { res.status(400).json({ error: err.message }); }
});
app.post('/api/email/test', wrap(async (req, res) => res.json(await outreach.sendTestEmail(req.user.id, req.body?.to, baseUrl(req), req.body?.campaignId))));
app.get('/api/outreach/people', (req, res) => res.json(outreach.people(req.user.id, { channel: req.query.canal, q: req.query.q, tag: req.query.etiqueta, limit: req.query.limite })));
app.post('/api/outreach/people', (req, res) => res.json(outreach.addEmails(req.user.id, req.body || {})));
app.post('/api/outreach/people/delete', (req, res) => res.json({ apagados: outreach.removePeople(req.user.id, req.body?.ids || []) }));
app.post('/api/outreach/sync', wrap(async (req, res) => res.json(await outreach.syncConversations(req.user.id, req.body?.canal, req.body?.conta))));
app.get('/api/outreach/campaigns', (req, res) => res.json(outreach.campaigns(req.user.id, req.query.canal)));
app.post('/api/outreach/campaigns', (req, res) => {
  try { res.json(outreach.createCampaign(req.user.id, req.body || {})); } catch (err) { res.status(400).json({ error: err.message }); }
});
app.get('/api/outreach/campaigns/:id', (req, res) => {
  const c = outreach.getCampaign(req.user.id, req.params.id);
  if (!c) return res.status(404).json({ error: 'Campanha não encontrada' });
  res.json({ ...outreach.campaignOut(req.user.id, c), itens: outreach.campaignItems(req.user.id, c.id, { limit: 200 }) });
});
app.put('/api/outreach/campaigns/:id', (req, res) => {
  try { res.json(outreach.updateCampaign(req.user.id, req.params.id, req.body || {})); } catch (err) { res.status(400).json({ error: err.message }); }
});
app.post('/api/outreach/campaigns/:id/audience', (req, res) => {
  try { res.json(outreach.addAudience(req.user.id, req.params.id, req.body || {})); } catch (err) { res.status(400).json({ error: err.message }); }
});
app.post('/api/outreach/campaigns/:id/status', (req, res) => {
  try { res.json(outreach.setStatus(req.user.id, req.params.id, req.body?.status)); } catch (err) { res.status(400).json({ error: err.message }); }
});
app.get('/api/outreach/campaigns/:id/progress', (req, res) => { try { res.json(outreach.progress(req.user.id, req.params.id)); } catch (err) { res.status(400).json({ error: err.message }); } });
app.get('/api/outreach/campaigns/:id/diagnosis', (req, res) => { try { res.json(outreach.diagnose(req.user.id, req.params.id)); } catch (err) { res.status(400).json({ error: err.message }); } });
app.post('/api/outreach/campaigns/:id/start', wrap(async (req, res) => res.json(await outreach.startCampaign(req.user.id, req.params.id))));
app.delete('/api/outreach/campaigns/:id', (req, res) => res.json({ ok: outreach.removeCampaign(req.user.id, req.params.id) }));

// ---- Métricas (Instagram, Facebook) e anúncios ----
app.get('/api/insights/account', wrap(async (req, res) => res.json(req.query.rede === 'facebook' ? await insights.fbPage(req.user.id, req.query.conta, req.query.dias) : await insights.igAccount(req.user.id, req.query.conta, req.query.dias))));
app.get('/api/insights/best', wrap(async (req, res) => res.json(await insights.best(req.user.id, { rede: req.query.rede, conta: req.query.conta, limite: req.query.limite, ordenar: req.query.ordenar || 'engajamento', top: 5 }))));
app.get('/api/insights/posts', wrap(async (req, res) => res.json(await insights.posts(req.user.id, { rede: req.query.rede, conta: req.query.conta, limite: req.query.limite, ordenar: req.query.ordenar }))));
app.get('/api/insights/comments', wrap(async (req, res) => res.json(await insights.comments(req.user.id, req.query))));
app.get('/api/ads/accounts', wrap(async (req, res) => res.json(await insights.adAccounts(req.user.id))));
app.get('/api/ads/campaigns', wrap(async (req, res) => res.json(await insights.adCampaigns(req.user.id, req.query))));
app.get('/api/ads/saldo', wrap(async (req, res) => res.json(await insights.adSaldo(req.user.id, req.query))));
app.post('/api/ads/campanha-status', wrap(async (req, res) => res.json(await trafego.statusCampanha(req.user.id, req.body || {}))));
app.get('/api/ads/insights', wrap(async (req, res) => res.json(await insights.adInsights(req.user.id, req.query))));
app.post('/api/ads/update', wrap(async (req, res) => {
  if (req.body?.orcamento_diario != null) trafego.confereTeto(req.user.id, req.body.orcamento_diario);
  res.json(await insights.adUpdate(req.user.id, req.body || {}));
}));
// Central de vendas: os produtos mandam cadastro e compra com a chave de API (Authorization: Bearer zf_...).
app.post('/api/vendas/evento', wrap(async (req, res) => res.json(await trafego.registrarEvento(req.user.id, req.body || {}))));
app.get('/api/vendas', wrap(async (req, res) => res.json(await trafego.resumo(req.user.id, req.query))));

app.get('/api/social', (req, res) => res.json({ ...social.appOut(req.user.id), accounts: social.accounts(req.user.id), redirectUri: `${baseUrl(req)}/api/social/callback`, siteUrl: baseUrl(req) }));
app.put('/api/social/app', noKey, (req, res) => {
  try { res.json(social.saveApp(req.user.id, { ...req.body, baseUrl: baseUrl(req) })); } catch (err) { res.status(400).json({ error: err.message }); }
});
app.get('/api/social/connect', noKey, (req, res) => {
  try { res.redirect(social.connectUrl(req.user.id, baseUrl(req))); } catch (err) { res.redirect('/?social_erro=' + encodeURIComponent(err.message) + '#ajustes'); }
});
app.get('/api/social/callback', async (req, res) => {
  try {
    if (req.query.error) throw new Error(req.query.error_description || 'Login cancelado');
    const r = await social.finishConnect(req.user.id, { code: req.query.code, state: req.query.state });
    res.redirect(`/?social_ok=${encodeURIComponent(`${r.pages} Página(s) e ${r.instagram} conta(s) do Instagram conectadas`)}#ajustes`);
  } catch (err) {
    res.redirect('/?social_erro=' + encodeURIComponent(err.message) + '#ajustes');
  }
});
app.post('/api/social/token', noKey, wrap(async (req, res) => {
  social.saveApp(req.user.id, { baseUrl: baseUrl(req) });
  res.json(await social.importPages(req.user.id, req.body?.token || '', req.body?.company));
}));
app.post('/api/social/refresh', wrap(async (req, res) => res.json(await social.refreshAccounts(req.user.id))));
app.get('/api/social/page/:id', wrap(async (req, res) => res.json(await social.pageInfo(req.user.id, req.params.id))));
app.post('/api/social/page-image', wrap(async (req, res) => {
  const r = await social.setPageImage(req.user.id, req.body?.page, media.get(req.user.id, Number(req.body?.mediaId)), req.body?.kind === 'capa' ? 'capa' : 'perfil');
  store.event(req.user.id, 'ok', `${req.body?.kind === 'capa' ? 'Capa' : 'Foto de perfil'} da Página ${r.pagina} trocada.`);
  res.json(r);
}));
app.delete('/api/social/companies/:id', noKey, (req, res) => res.json({ removed: social.removeCompany(req.user.id, Number(req.params.id)) }));
app.delete('/api/social/accounts/:id', noKey, (req, res) => res.json({ removed: social.removeAccount(req.user.id, Number(req.params.id)) }));

// ---- Estúdio: marcas (acervo) e agentes Claude Code / Codex rodando na VPS ----
app.get('/api/studio', wrap(async (req, res) => res.json({ creds: await studio.credsOut(req.user.id), brands: studio.brands(req.user.id), roles: studio.ROLES, engines: studio.ENGINES })));
// Login nas contas (só pela tela): Claude pelo link + código colado; Codex (ChatGPT) por código no celular/PC.
app.post('/api/studio/claude-login', noKey, wrap(async (req, res) => res.json(await studio.claudeLoginStart(req.user.id))));
app.post('/api/studio/claude-login/code', noKey, wrap(async (req, res) => res.json(await studio.claudeLoginCode(req.user.id, req.body?.code))));
app.post('/api/studio/claude-logout', noKey, wrap(async (req, res) => res.json(studio.claudeLogout(req.user.id))));
app.post('/api/studio/codex-login', noKey, wrap(async (req, res) => res.json(await studio.codexLogin(req.user.id))));
// Login do Codex feito no computador (auth.json): lido só da memória, nunca gravado em uploads.
app.get('/api/studio/codex-login', wrap(async (req, res) => res.json(await studio.codexLoginStatus(req.user.id))));
app.post('/api/studio/codex-logout', noKey, wrap(async (req, res) => res.json(await studio.codexLogout(req.user.id))));
// Antigravity (conta Google): como o Claude, link + código colado (o servidor faz a parte do terminal).
app.post('/api/studio/agy-login', noKey, wrap(async (req, res) => res.json(await studio.agyLoginStart(req.user.id))));
app.post('/api/studio/agy-login/code', noKey, wrap(async (req, res) => res.json(await studio.agyLoginCode(req.user.id, req.body?.code))));
app.post('/api/studio/agy-logout', noKey, wrap(async (req, res) => res.json(await studio.agyLogout(req.user.id))));
app.get('/api/studio/usage', wrap(async (req, res) => res.json(await studio.usage(req.user.id, req.query.fresh === '1'))));
const studioRoute = (fn) => (req, res) => { try { res.json(fn(req)); } catch (err) { res.status(400).json({ error: err.message }); } };
// Voz dos vídeos (edge-tts grátis ou ElevenLabs com a chave do usuário): só pela tela, a chave nunca volta inteira.
app.put('/api/studio/voice', noKey, studioRoute((req) => studio.setVoice(req.user.id, req.body || {})));
app.post('/api/studio/brands', studioRoute((req) => studio.saveBrand(req.user.id, req.body || {})));
app.delete('/api/studio/brands/:id', studioRoute((req) => studio.removeBrand(req.user.id, req.params.id)));
app.post('/api/studio/brands/:id/assets', studioRoute((req) => studio.addAssets(req.user.id, req.params.id, ids(req.body?.ids), req.body?.role, req.body?.note)));
app.delete('/api/studio/brands/:id/assets/:mid', studioRoute((req) => studio.removeAsset(req.user.id, req.params.id, req.params.mid)));
app.get('/api/studio/chats', studioRoute((req) => ({ chats: studio.chats(req.user.id, req.query.brand) })));
app.post('/api/studio/chats', studioRoute((req) => studio.createChat(req.user.id, req.body?.brand, req.body?.engine, req.body?.model)));
app.put('/api/studio/chats/:id', studioRoute((req) => studio.setChatModel(req.user.id, req.params.id, req.body?.model)));
app.get('/api/studio/models', wrap(async (req, res) => res.json(await studio.models(req.user.id))));
app.delete('/api/studio/chats/:id', studioRoute((req) => studio.removeChat(req.user.id, req.params.id)));
app.get('/api/studio/chats/:id', studioRoute((req) => studio.messages(req.user.id, req.params.id, req.query.after)));
app.post('/api/studio/chats/:id/send', wrap(async (req, res) => res.json(await studio.sendMessage(req.user.id, req.params.id, { text: req.body?.text, mediaIds: ids(req.body?.media) }))));
app.post('/api/studio/chats/:id/stop', studioRoute((req) => studio.stop(req.user.id, req.params.id)));
// Artes em camadas (formato em docs/arte-em-camadas.md): o servidor desenha com o mesmo código do editor.
const ARTE_TYPES = { png: 'image/png', jpg: 'image/jpeg', pdf: 'application/pdf' };
async function sendArte(req, res, doc, name) {
  const asked = String(req.query.formato || req.body?.formato || 'png').toLowerCase();
  const f = ARTE_TYPES[asked] ? asked : 'png';
  const pg = Number(req.query.pagina || req.body?.pagina) || 0; // carrossel: página do png/jpg (1 = primeira); o pdf leva todas
  const buf = await arte.render(req.user.id, doc, f, { pagina: pg ? pg - 1 : 0 });
  const file = `${String(name || 'arte').replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'arte'}${pg && f !== 'pdf' ? `-${String(pg).padStart(2, '0')}` : ''}.${f}`;
  res.type(ARTE_TYPES[f]).set('Content-Disposition', `attachment; filename="arte.${f}"; filename*=UTF-8''${encodeURIComponent(file)}`).send(buf);
}
app.get('/api/studio/modelos', studioRoute((req) => ({ modelos: arte.modelos(req.user.id, req.query.marca) })));
app.get('/api/studio/artes', studioRoute((req) => ({ artes: arte.list(req.user.id, req.query.marca || req.query.brand) })));
app.get('/api/studio/artes/:id', studioRoute((req) => arte.get(req.user.id, req.params.id)));
app.post('/api/studio/artes', wrap(async (req, res) => res.json(await arte.save(req.user.id, { brand: req.body?.marca ?? req.body?.brand, nome: req.body?.nome, arte: req.body?.arte }))));
app.put('/api/studio/artes/:id', wrap(async (req, res) => res.json(await arte.save(req.user.id, { id: req.params.id, nome: req.body?.nome, arte: req.body?.arte ?? arte.get(req.user.id, req.params.id).arte }))));
app.delete('/api/studio/artes/:id', studioRoute((req) => arte.remove(req.user.id, req.params.id)));
app.get('/api/studio/artes/:id/export', wrap(async (req, res) => { const a = arte.get(req.user.id, req.params.id); await sendArte(req, res, a.arte, a.nome); }));
app.post('/api/studio/render', wrap(async (req, res) => sendArte(req, res, req.body?.arte, req.body?.nome)));
// Fontes próprias do usuário (TTF, OTF, WOFF, WOFF2) e remover fundo de imagem.
const fontUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } });
app.get('/api/studio/fonts', studioRoute((req) => ({ fontes: arte.fonts(req.user.id) })));
app.post('/api/studio/fonts', (req, res, next) => fontUpload.single('file')(req, res, (err) => (err ? res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Fonte maior que 8 MB' : err.message }) : next())), studioRoute((req) => arte.addFont(req.user.id, req.file)));
app.get('/api/studio/fonts/:file', (req, res) => {
  const f = arte.fontFile(req.user.id, req.params.file);
  if (!f) return res.status(404).end();
  res.type(arte.FONT_EXT[path.extname(f).toLowerCase()]).sendFile(f);
});
app.delete('/api/studio/fonts/:file', studioRoute((req) => arte.removeFont(req.user.id, req.params.file)));
app.post('/api/studio/remove-bg', wrap(async (req, res) => res.json(await arte.removeBg(req.user.id, req.body?.midia))));

app.get('/api/history', (req, res) => res.json({ history: db.history(req.user.id) }));

// Rodando direto (node src/server.js) sobe tudo; importado pelos testes, só entrega o app, sem ciclos nem porta.
if (require.main === module) {
  outreach.start();
  caixa.iniciar();
  auto.iniciar();
  require('./chave').iniciar();
  triagem.iniciar();
  engine.start();

  app.listen(PORT, () => {
    console.log(`Aplicação rodando em http://localhost:${PORT}`);
  });

  process.on('SIGTERM', async () => { await wa.stopAll(); process.exit(0); });
  process.on('SIGINT', async () => { await wa.stopAll(); process.exit(0); });
}

module.exports = app;
