const crypto = require('crypto');
const path = require('path');
const express = require('express');
const QRCode = require('qrcode');
const db = require('./db');
const apps = require('../apps.json');
const auth = require('./auth');
const monitor = require('./monitor');
const views = require('./views');
const applogo = require('./applogo');
const domains = require('./domains');
const ai = require('./ai');
const pulse = require('./pulse');
const assistant = require('./assistant');
const finance = require('./finance');
const { overviewPage } = require('./dashboard');

require('./secrets').load(db);
const avisos = require('./avisos');
avisos.preparar(db);
views.avisosNovos = () => avisos.naoVistos(db);

const PORT = Number(process.env.PORT || 3000);
const AGENT_TOKEN = process.env.AGENT_TOKEN || '';
const SETUP_TOKEN = process.env.SETUP_TOKEN || '';
const OWNER = process.env.GITHUB_OWNER || 'fernandinhomartins40';
const VPS_INFO = { A: '72.60.10.112', B: '72.60.10.108' };
const VPS_LIST = Object.keys(VPS_INFO);
const SESSION_DAYS = 7;

if (AGENT_TOKEN.length < 32) console.warn('AGENT_TOKEN ausente ou curto: o agente das VPS não conseguirá enviar dados.');

const app = express();
app.set('trust proxy', ['loopback', 'uniquelocal']);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; manifest-src 'self'; font-src 'self'; form-action 'self'; frame-ancestors 'none'",
  });
  next();
});

app.use('/static', express.static(path.join(__dirname, 'public'), { maxAge: '30d', index: false }));
app.get('/healthz', (req, res) => res.type('text').send('ok'));

// ---------- Agente das VPS ----------
app.post('/api/agent/report', express.json({ limit: '2mb' }), (req, res) => {
  const bearer = (req.get('authorization') || '').replace(/^Bearer /, '');
  if (!AGENT_TOKEN || !auth.safeEqual(bearer, AGENT_TOKEN)) return res.status(401).end();
  const b = req.body || {};
  const valid = VPS_LIST.includes(b.vps) && Array.isArray(b.containers) && Array.isArray(b.disk) && Array.isArray(b.mem)
    && b.containers.every((c) => c && typeof c.Names === 'string' && typeof c.State === 'string' && typeof c.Status === 'string');
  if (!valid) return res.status(400).json({ error: 'formato inválido' });
  const data = {
    cpus: Number(b.cpus) || 0, load1: Number(b.load1) || 0,
    disk: b.disk.slice(0, 2).map(Number), mem: b.mem.slice(0, 2).map(Number),
    containers: b.containers.map((c) => ({ Names: c.Names, State: c.State, Status: c.Status, Image: String(c.Image || '') })),
  };
  db.prepare('INSERT INTO reports (vps, at, json) VALUES (?, ?, ?) ON CONFLICT(vps) DO UPDATE SET at = excluded.at, json = excluded.json')
    .run(b.vps, Date.now(), JSON.stringify(data));
  res.status(204).end();
});

// ---------- Sessão ----------
const parseCookies = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((p) => p.trim().split('=').map(decodeURIComponent)).filter((p) => p[0]));
const admin = () => db.prepare('SELECT * FROM admin WHERE id = 1').get();

function startSession(req, res) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = Date.now() + SESSION_DAYS * 86_400_000;
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare('INSERT INTO sessions (token_hash, expires_at) VALUES (?, ?)').run(auth.sha256(token), expires);
  // lax (não strict): a volta do OAuth da Meta nas Campanhas é navegação vinda de outro site; POST externo continua sem cookie.
  res.cookie('fc_session', token, { httpOnly: true, secure: req.secure, sameSite: 'lax', maxAge: SESSION_DAYS * 86_400_000, path: '/' });
}

// Também serve para upgrades de WebSocket (req sem os extras do Express).
function loggedIn(req) {
  const token = parseCookies(req).fc_session;
  return Boolean(token && db.prepare('SELECT 1 FROM sessions WHERE token_hash = ? AND expires_at > ?').get(auth.sha256(token), Date.now()));
}

function requireLogin(req, res, next) {
  if (loggedIn(req)) return next();
  res.redirect(admin() ? '/login' : '/setup-pendente');
}

// shortcut: limite de tentativas em memória (zera se o contêiner reiniciar); suficiente para um único admin.
const failures = new Map();
const tooMany = (ip) => {
  const f = failures.get(ip);
  return f && f.count >= 5 && Date.now() - f.first < 15 * 60_000;
};
const fail = (ip) => {
  const f = failures.get(ip);
  if (!f || Date.now() - f.first > 15 * 60_000) failures.set(ip, { count: 1, first: Date.now() });
  else f.count++;
};

const form = express.urlencoded({ extended: false, limit: '10kb' });

app.get('/setup-pendente', (req, res) => res.send(views.pendingSetupPage()));

app.get('/setup', async (req, res) => {
  if (admin() || !SETUP_TOKEN || !auth.safeEqual(req.query.token || '', SETUP_TOKEN)) return res.status(404).send('Não encontrado');
  const secret = auth.newTotpSecret();
  const qr = await QRCode.toDataURL(`otpauth://totp/Fuse%20Control?secret=${secret}&issuer=Fuse%20Control`);
  res.send(views.setupPage({ token: req.query.token, secret, qr }));
});

app.post('/setup', form, async (req, res) => {
  const { token, secret, email, password, code } = req.body;
  if (admin() || !SETUP_TOKEN || !auth.safeEqual(token || '', SETUP_TOKEN)) return res.status(404).send('Não encontrado');
  let error = null;
  if (!/^\S+@\S+\.\S+$/.test(email || '')) error = 'E-mail inválido.';
  else if (String(password || '').length < 12) error = 'A senha precisa de pelo menos 12 caracteres.';
  else if (!/^[A-Z2-7]{32}$/.test(secret || '') || !auth.verifyTotp(secret, code)) error = 'Código do autenticador não confere. Tente o próximo código.';
  if (error) {
    const qr = await QRCode.toDataURL(`otpauth://totp/Fuse%20Control?secret=${secret}&issuer=Fuse%20Control`);
    return res.status(400).send(views.setupPage({ token, secret, qr, error }));
  }
  db.prepare('INSERT INTO admin (id, email, password, totp_secret) VALUES (1, ?, ?, ?)').run(email.trim().toLowerCase(), auth.hashPassword(password), secret);
  startSession(req, res);
  res.redirect('/');
});

app.get('/login', (req, res) => (admin() ? res.send(views.loginPage()) : res.redirect('/setup-pendente')));

app.post('/login', form, (req, res) => {
  const ip = req.ip;
  if (tooMany(ip)) return res.status(429).send(views.loginPage('Muitas tentativas. Espere 15 minutos.'));
  const a = admin();
  const { email, password, code } = req.body;
  const ok = a && String(email || '').trim().toLowerCase() === a.email && auth.checkPassword(password || '', a.password) && auth.verifyTotp(a.totp_secret, code);
  if (!ok) {
    fail(ip);
    return res.status(401).send(views.loginPage('E-mail, senha ou código incorretos.'));
  }
  failures.delete(ip);
  startSession(req, res);
  res.redirect('/');
});

app.post('/logout', (req, res) => {
  const token = parseCookies(req).fc_session;
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(auth.sha256(token));
  res.clearCookie('fc_session', { path: '/' });
  res.redirect('/login');
});

// ---------- Painel ----------
function loadState() {
  const reports = Object.fromEntries(db.prepare('SELECT * FROM reports').all().map((r) => [r.vps, { at: r.at, data: JSON.parse(r.json) }]));
  const checks = Object.fromEntries(db.prepare('SELECT * FROM checks').all().map((c) => [c.domain, c]));
  const deploys = Object.fromEntries(db.prepare('SELECT * FROM deploys').all().map((d) => [d.repo, d]));
  const registrations = Object.fromEntries(db.prepare('SELECT * FROM registrations').all().map((r) => [r.name, r]));
  return {
    apps, reports, checks, deploys, registrations, now: Date.now(), vpsList: VPS_LIST, vpsInfo: VPS_INFO, owner: OWNER, hasGithub: Boolean(process.env.GH_TOKEN),
    icons: new Set(db.prepare('SELECT app_id FROM icons').all().map((r) => r.app_id)),
    isCatalogued: (name, vps) => monitor.isCatalogued(name, vps, apps),
    domains: domains.all(db, apps),
    ai: ai.problems(db),
    backup: avisos.ultimoBackup(db),
    ...monitor.splitSnoozed(db, db.prepare("SELECT * FROM alerts WHERE closed_at IS NULL ORDER BY level = 'critical' DESC, opened_at").all(), Date.now()),
    closedAlerts: db.prepare('SELECT * FROM alerts WHERE closed_at IS NOT NULL ORDER BY closed_at DESC LIMIT 200').all(),
  };
}

// Contexto compartilhado com as áreas do painel (src/routes/*.js). Cada área registra suas rotas com
// require('./routes/<area>')(app, ctx), sempre protegidas por ctx.requireLogin.
const groups = require('./groups');
// Confere o código do autenticador nas ações sensíveis (mesmo limite de tentativas do login).
const confirmCode = (req, code) => {
  if (tooMany(req.ip)) throw new Error('Muitas tentativas. Espere 15 minutos.');
  const ok = auth.verifyTotp(admin().totp_secret, String(code || '').trim());
  if (ok) failures.delete(req.ip); else fail(req.ip);
  return ok;
};
const sessionId = (req) => auth.sha256(parseCookies(req).fc_session || '');
const ctx = { confirmCode, sessionId, db, apps, auth, monitor, views, requireLogin, loggedIn, form, loadState, owner: OWNER, audit: require('./audit')(db) };
// ÁREAS (uma linha por área):
require('./routes/avisos')(app, ctx);
require('./routes/conector')(app, ctx);
require('./routes/financeiro')(app, ctx);
require('./routes/esteira')(app, ctx);
require('./routes/dominios')(app, ctx);
require('./routes/chaves')(app, ctx);
require('./routes/fusai')(app, ctx);
require('./routes/velomail')(app, ctx);
require('./super')(app, ctx);
require('./routes/remoto')(app, ctx);
require('./routes/voz')(app, ctx);
require('./routes/vscode')(app, ctx);
require('./routes/campanhas')(app, ctx);
require('./routes/mensagens')(app, ctx);
require('./routes/assistente')(app, ctx);
require('./routes/mcp')(app, ctx);
const projetosUpgrade = require('./routes/projetos')(app, ctx);

app.post('/pendencias', requireLogin, form, (req, res) => {
  const { chave, dias } = req.body;
  if (monitor.snooze(db, String(chave || ''), String(dias || ''), Date.now())) ctx.audit({ action: 'pendencia.adiar', target: String(chave), detail: String(dias) });
  const volta = (() => { try { return new URL(req.get('referer')).pathname; } catch { return '/'; } })();
  res.redirect(303, `${/^\/(?!\/)/.test(volta) ? volta : '/'}#pendencias`);
});
// Início (curto: o que pede decisão) e /resumo (todos os números, servidores e apps).
app.get([...groups.both('/'), ...groups.both('/resumo')], requireLogin, async (req, res) => {
  const completo = /\/resumo\/?$/.test(req.path);
  const group = groups.groupOfReq(req);
  const all = loadState();
  const state = groups.stateFor(all, group);
  const { perApp, general } = finance.allocateCosts(db.prepare('SELECT * FROM costs').all(), apps, all.reports); // rateio sobre todos os apps da VPS
  res.send(overviewPage(state, {
    p: pulse.read(db, state.apps, state.now),
    credits: ai.all(db, state.now),
    costs: state.apps.reduce((s, a) => s + perApp[a.id], 0) + (group === 'startups' ? general : 0),
    analysis: assistant.analysisItems(db, state.now),
    audit: group === 'startups' ? db.prepare("SELECT * FROM audit WHERE action != 'ponte.conectar' ORDER BY id DESC LIMIT 5").all() : [],
    campaigns: group === 'startups' ? await pulse.campaigns() : null,
    caixa: group === 'startups' && !completo ? await pulse.inbox() : null,
    completo,
  }));
});
app.get('/apps/:id', requireLogin, (req, res) => {
  const a = apps.find((x) => x.id === req.params.id);
  if (!a) return res.status(404).send('App não encontrado');
  res.send(views.appPage(a, loadState()));
});

app.get('/icones/:id', requireLogin, (req, res) => {
  const i = db.prepare('SELECT type, body FROM icons WHERE app_id = ?').get(req.params.id);
  if (!i) return res.status(404).end();
  // sandbox: um SVG aberto direto no navegador não roda script no domínio do painel.
  res.set({ 'Content-Type': i.type, 'Cache-Control': 'private, max-age=86400', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" }).send(i.body);
});

// ---------- Ciclos de coleta ----------
function evaluate() {
  const s = loadState();
  monitor.syncAlerts(db, monitor.computeProblems(s), s.now);
  avisos.dosAlertas(db, s.now);
}
const every = (ms, fn) => {
  const run = () => Promise.resolve().then(fn).catch((e) => console.error('ciclo falhou:', e.message));
  setTimeout(run, 5_000);
  setInterval(run, ms);
};

app.listen(PORT, () => {
  console.log(`Fuse Control ouvindo na porta ${PORT}`);
  every(5 * 60_000, () => monitor.checkAllDomains(db, [...new Set([...apps.flatMap((a) => a.domains), ...domains.all(db, apps).map((d) => d.name)])]));
  every(10 * 60_000, () => monitor.checkDeploys(db, apps, process.env.GH_TOKEN, OWNER));
  every(12 * 60 * 60_000, async () => {
    await domains.sync(db, process.env.HOSTINGER_API_TOKEN).catch((e) => console.error('lista de domínios da Hostinger:', e.message));
    await domains.resolveIps(db);
    await monitor.checkRegistrations(db, domains.all(db, apps).map((d) => d.name));
  });
  every(15 * 60_000, async () => {
    const fusai = apps.find((a) => a.id === 'fusai');
    await ai.refresh(db, fusai).catch((e) => console.error('créditos das IAs:', e.message));
    await ai.notify(db, fusai);
  });
  every(30 * 60_000, () => pulse.collect(db, apps));
  // Análise automática a cada 6 horas; a conta parte da última, para um reinício do painel não gastar crédito à toa.
  every(20 * 60_000, () => {
    const last = assistant.lastAnalysis(db);
    if (assistant.hasKey() && (!last || Date.now() - last.at > 6 * 3600_000) && db.prepare('SELECT 1 FROM pulse LIMIT 1').get()) return assistant.analyze(db, loadState());
  });
  every(24 * 60 * 60_000, () => applogo.refresh(db, apps));
  every(60_000, evaluate);
}).on('upgrade', projetosUpgrade);
