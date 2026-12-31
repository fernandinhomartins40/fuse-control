// Instagram e Facebook pela API oficial da Meta (Graph API), com o app da Meta do próprio usuário.
// Conexão: login com Facebook (OAuth) ou um token colado; guardamos o token de cada Página (não expira)
// e a conta do Instagram profissional ligada a ela. Os programados com alvo "ig:<id>" ou "fb:<id>" saem por aqui.
const crypto = require('crypto');
const db = require('./db');
const media = require('./media');
const { renderText } = require('./template');

const sql = db.raw;
const GRAPH = 'https://graph.facebook.com/v23.0';
const SCOPES = 'pages_show_list,pages_read_engagement,pages_read_user_content,pages_manage_posts,pages_manage_metadata,pages_manage_engagement,read_insights,instagram_basic,instagram_content_publish,instagram_manage_insights,instagram_manage_comments,business_management,ads_read,ads_management';

sql.exec(`
  CREATE TABLE IF NOT EXISTS social_apps (
    user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    app_id      TEXT,
    app_secret  TEXT,
    config_id   TEXT,             -- "Login do Facebook para Empresas": configuração (opcional)
    base_url    TEXT,             -- endereço público da aplicação (a Meta baixa as mídias daqui)
    pub_secret  TEXT NOT NULL,    -- assina os links públicos temporários das mídias
    oauth_state TEXT
  );
  CREATE TABLE IF NOT EXISTS social_accounts (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    network    TEXT NOT NULL,     -- instagram | facebook
    ext_id     TEXT NOT NULL,     -- id da conta do Instagram ou da Página
    page_id    TEXT NOT NULL,
    name       TEXT,
    username   TEXT,
    picture    TEXT,
    token      TEXT NOT NULL,     -- token da Página
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    UNIQUE (user_id, network, ext_id)
  );
  CREATE TABLE IF NOT EXISTS social_companies ( -- empresas com token que não vence (usuário do sistema)
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ext_id     TEXT NOT NULL,     -- id do usuário do sistema na Meta
    name       TEXT NOT NULL,
    token      TEXT NOT NULL,
    UNIQUE (user_id, ext_id)
  );
`);
if (!sql.prepare('PRAGMA table_info(social_accounts)').all().some((c) => c.name === 'company_id')) sql.exec('ALTER TABLE social_accounts ADD COLUMN company_id INTEGER');

for (const [col, def] of [['user_token', 'TEXT'], ['user_token_exp', 'INTEGER']]) if (!sql.prepare('PRAGMA table_info(social_apps)').all().some((c) => c.name === col)) sql.exec(`ALTER TABLE social_apps ADD COLUMN ${col} ${def}`);

const NET_LABEL = { instagram: 'Instagram', facebook: 'Facebook' };
const PREFIX = { instagram: 'ig', facebook: 'fb' };
const isSocial = (target) => /^(ig|fb):/.test(String(target || ''));

function getApp(userId) {
  let a = sql.prepare('SELECT * FROM social_apps WHERE user_id = ?').get(userId);
  if (!a) {
    sql.prepare('INSERT INTO social_apps (user_id, pub_secret) VALUES (?, ?)').run(userId, crypto.randomBytes(24).toString('hex'));
    a = sql.prepare('SELECT * FROM social_apps WHERE user_id = ?').get(userId);
  }
  return a;
}

function saveApp(userId, { appId, appSecret, configId, baseUrl } = {}) {
  const a = getApp(userId);
  const id = appId === undefined ? a.app_id : String(appId).trim();
  if (id && !/^\d{5,25}$/.test(id)) throw new Error('O ID do app são só números (veja em developers.facebook.com, no topo do painel do app)');
  const secret = appSecret ? String(appSecret).trim() : a.app_secret;
  if (appSecret && !/^[a-f0-9]{32}$/i.test(secret)) throw new Error('A chave secreta do app tem 32 letras e números (Configurações do app > Básico)');
  const cfg = configId === undefined ? a.config_id : String(configId).trim() || null;
  sql.prepare('UPDATE social_apps SET app_id = ?, app_secret = ?, config_id = ?, base_url = COALESCE(?, base_url) WHERE user_id = ?').run(id || null, secret || null, cfg, baseUrl || null, userId);
  return appOut(userId);
}

const companies = (userId) => sql.prepare("SELECT c.id, c.name, (SELECT COUNT(*) FROM social_accounts a WHERE a.company_id = c.id AND a.network = 'facebook') AS pages, (SELECT COUNT(*) FROM social_accounts a WHERE a.company_id = c.id AND a.network = 'instagram') AS instagram FROM social_companies c WHERE c.user_id = ? ORDER BY c.name").all(userId);
const appOut = (userId) => {
  const a = getApp(userId);
  const emp = companies(userId);
  return { appId: a.app_id || '', hasSecret: !!a.app_secret, configId: a.config_id || '', baseUrl: a.base_url || '', adsUntil: a.user_token ? (a.user_token_exp ? new Date(a.user_token_exp * 1000).toISOString().slice(0, 10) : 'sem prazo') : emp.length ? 'sem prazo' : null, companies: emp };
};

function graphError(j, status) {
  const e = j?.error || {};
  const err = new Error(e.error_user_msg || e.message || `A Meta respondeu ${status}`);
  err.code = e.code;
  if (e.code === 190) err.message = `${e.error_subcode === 460 ? 'o Facebook encerrou a conexão (troca de senha ou segurança da conta)' : 'a conexão com a Meta expirou ou foi removida'}. Conecte de novo em Ajustes > Instagram e Facebook.`;
  if (e.code === 10 || e.code === 200 || (e.code >= 200 && e.code < 300)) err.message = `sem permissão na Meta (${e.message}). Conecte de novo e marque todas as permissões.`;
  // Erros de dados ou de permissão não melhoram tentando de novo.
  err.final = [190, 10, 100, 200, 9004, 36003].includes(e.code) || (e.code >= 200 && e.code < 300);
  return err;
}

async function graph(path, { method = 'GET', params = {}, token } = {}) {
  const q = new URLSearchParams({ ...params, ...(token ? { access_token: token } : {}) });
  const url = `${GRAPH}${path}`;
  const res = method === 'GET'
    ? await fetch(`${url}?${q}`, { signal: AbortSignal.timeout(60000) })
    : await fetch(url, { method, body: q, signal: AbortSignal.timeout(120000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.error) throw graphError(j, res.status);
  return j;
}

// Tokens que enxergam anúncios: o de cada empresa (não vence) e o da última conexão comum.
function adTokens(userId) {
  const a = getApp(userId);
  const list = sql.prepare('SELECT token FROM social_companies WHERE user_id = ?').all(userId).map((c) => c.token);
  const expired = a.user_token_exp && a.user_token_exp * 1000 < Date.now();
  if (a.user_token && !expired) list.push(a.user_token);
  if (!list.length) throw Object.assign(new Error(expired ? 'O acesso aos anúncios venceu (dura 60 dias). Conecte de novo em Ajustes > Instagram e Facebook.' : 'Para ver anúncios, conecte a Meta em Ajustes > Instagram e Facebook.'), { final: true });
  return list;
}

function needApp(userId) {
  const a = getApp(userId);
  if (!a.app_id || !a.app_secret) throw new Error('Preencha o ID e a chave secreta do app da Meta primeiro');
  return a;
}

// Link para o login do Facebook. A Meta devolve para /api/social/callback.
function connectUrl(userId, baseUrl) {
  const a = needApp(userId);
  const state = crypto.randomBytes(16).toString('hex');
  sql.prepare('UPDATE social_apps SET oauth_state = ?, base_url = ? WHERE user_id = ?').run(state, baseUrl, userId);
  const q = new URLSearchParams({ client_id: a.app_id, redirect_uri: `${baseUrl}/api/social/callback`, state, response_type: 'code' });
  if (a.config_id) q.set('config_id', a.config_id);
  else q.set('scope', SCOPES);
  return `https://www.facebook.com/v23.0/dialog/oauth?${q}`;
}

async function finishConnect(userId, { code, state }) {
  const a = needApp(userId);
  if (!state || !a.oauth_state || state !== a.oauth_state) throw new Error('Login expirado. Toque em "Conectar com Facebook" de novo.');
  sql.prepare('UPDATE social_apps SET oauth_state = NULL WHERE user_id = ?').run(userId);
  const t = await graph('/oauth/access_token', { params: { client_id: a.app_id, client_secret: a.app_secret, redirect_uri: `${a.base_url}/api/social/callback`, code } });
  return importPages(userId, t.access_token);
}

// Páginas e Instagrams que o token enxerga. Conta de uma empresa mantém o token dela: a conexão comum não o substitui.
const upAccount = sql.prepare(`INSERT INTO social_accounts (user_id, network, ext_id, page_id, name, username, picture, token, company_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (user_id, network, ext_id) DO UPDATE SET page_id = excluded.page_id, name = excluded.name, username = excluded.username, picture = excluded.picture,
    token = CASE WHEN company_id IS NOT NULL AND excluded.company_id IS NULL THEN token ELSE excluded.token END, company_id = COALESCE(excluded.company_id, company_id)`);
const fetchPages = async (token) => (await graph('/me/accounts', { token, params: { fields: 'id,name,access_token,picture{url},instagram_business_account{id,username,name,profile_picture_url}', limit: '100' } })).data?.filter((p) => p.access_token) || [];
function savePages(userId, list, companyId = null) {
  let ig = 0;
  for (const p of list) {
    upAccount.run(userId, 'facebook', p.id, p.id, p.name, null, p.picture?.data?.url || null, p.access_token, companyId);
    const i = p.instagram_business_account;
    if (i?.id) { upAccount.run(userId, 'instagram', i.id, p.id, i.name || i.username, i.username || null, i.profile_picture_url || null, p.access_token, companyId); ig++; }
  }
  return ig;
}

// Token colado ou do login. O que não vence (usuário do sistema) vira uma empresa; o comum é trocado por um longo.
async function importPages(userId, userToken, company) {
  const a = getApp(userId);
  const tok = String(userToken).trim();
  const debug = (access_token) => graph('/debug_token', { params: { input_token: tok, access_token } }).then((r) => r.data || {});
  // O token pode ser de outro app da Meta (cada empresa com o seu): aí a consulta é feita com ele mesmo.
  const info = await debug(`${a.app_id}|${a.app_secret}`).catch(() => debug(tok)).catch(() => ({}));
  const eternal = info.is_valid && info.expires_at === 0 && info.type !== 'PAGE';
  if (company !== undefined && !eternal) throw new Error(info.is_valid && info.expires_at ? `Esse token vence em ${new Date(info.expires_at * 1000).toLocaleDateString('pt-BR')}. Gere outro no usuário do sistema, com validade "Nunca".` : 'Esse token não é de um usuário do sistema com validade "Nunca" (ou a Meta não o reconheceu).');
  let token = tok;
  if (!eternal) {
    needApp(userId);
    const long = await graph('/oauth/access_token', { params: { grant_type: 'fb_exchange_token', client_id: a.app_id, client_secret: a.app_secret, fb_exchange_token: tok } });
    token = long.access_token;
    // Token do usuário: os anúncios e as contas de anúncio só respondem a ele, não ao da Página.
    sql.prepare('UPDATE social_apps SET user_token = ?, user_token_exp = ? WHERE user_id = ?').run(token, long.expires_in ? Math.floor(Date.now() / 1000) + Number(long.expires_in) : null, userId);
  }
  const list = await fetchPages(token);
  if (!list.length) throw new Error(eternal ? 'Esse usuário do sistema ainda não tem nenhuma Página. Na Meta, use "Atribuir ativos" e dê a ele as Páginas.' : 'A Meta não devolveu nenhuma Página. No login, escolha as Páginas (e as contas do Instagram) que a aplicação pode usar.');
  let companyId = null;
  if (eternal) {
    const me = await graph('/me', { token, params: { fields: 'id,name' } });
    const name = String(company || '').trim().slice(0, 60);
    companyId = sql.prepare(`INSERT INTO social_companies (user_id, ext_id, name, token) VALUES (?, ?, ?, ?)
      ON CONFLICT (user_id, ext_id) DO UPDATE SET token = excluded.token, name = COALESCE(NULLIF(?, ''), name) RETURNING id`).get(userId, me.id, name || me.name || 'Empresa', token, name).id;
  }
  return { pages: list.length, instagram: savePages(userId, list, companyId), accounts: accounts(userId) };
}

// Tira a empresa e as contas que entraram por ela.
function removeCompany(userId, id) {
  sql.prepare('DELETE FROM social_accounts WHERE user_id = ? AND company_id = ?').run(userId, id);
  return sql.prepare('DELETE FROM social_companies WHERE user_id = ? AND id = ?').run(userId, id).changes;
}

// Busca de novo nome, foto e Instagram de cada Página já salva, e as Páginas novas liberadas para cada empresa
// (sem gerar token novo).
async function refreshAccounts(userId) {
  let failed = 0;
  for (const c of sql.prepare('SELECT * FROM social_companies WHERE user_id = ?').all(userId)) {
    try { savePages(userId, await fetchPages(c.token), c.id); } catch { failed++; }
  }
  const pages = sql.prepare("SELECT * FROM social_accounts WHERE user_id = ? AND network = 'facebook'").all(userId);
  if (!pages.length) throw new Error('Nenhuma Página conectada ainda');
  let ig = 0;
  for (const p of pages) {
    try {
      const r = await graph(`/${p.ext_id}`, { token: p.token, params: { fields: 'name,picture{url},instagram_business_account{id,username,name,profile_picture_url}' } });
      ig += savePages(userId, [{ ...r, id: p.ext_id, name: r.name || p.name, picture: r.picture?.data?.url ? r.picture : { data: { url: p.picture } }, access_token: p.token }], p.company_id);
    } catch { failed++; }
  }
  return { pages: pages.length, instagram: ig, failed, accounts: accounts(userId) };
}

const accounts = (userId) => sql.prepare('SELECT id, network, ext_id, page_id, name, username, picture, created_at, (SELECT c.name FROM social_companies c WHERE c.id = company_id) AS company FROM social_accounts WHERE user_id = ? ORDER BY network DESC, name')
  .all(userId).map((a) => ({ ...a, target: `${PREFIX[a.network]}:${a.ext_id}`, label: accountLabel(a) }));
const accountLabel = (a) => `${a.username ? '@' + a.username : a.name} (${NET_LABEL[a.network]})`;
const removeAccount = (userId, id) => sql.prepare('DELETE FROM social_accounts WHERE user_id = ? AND id = ?').run(userId, id).changes;

// "instagram" (se só há uma conta), "@usuario", nome da Página ou o id.
function findAccount(userId, network, ref) {
  const list = sql.prepare('SELECT * FROM social_accounts WHERE user_id = ? AND network = ?').all(userId, network);
  if (!list.length) throw new Error(`nenhuma conta do ${NET_LABEL[network]} conectada (Ajustes > Instagram e Facebook)`);
  const s = String(ref ?? '').trim().replace(/^@/, '').toLowerCase();
  if (!s) {
    if (list.length === 1) return list[0];
    throw new Error(`há ${list.length} contas do ${NET_LABEL[network]}: diga qual em "conta" (${list.map((a) => a.username || a.name).join(', ')})`);
  }
  const hit = list.filter((a) => [a.ext_id, a.username, a.name].some((v) => String(v || '').toLowerCase() === s));
  if (hit.length === 1) return hit[0];
  throw new Error(`não achei a conta "${ref}" do ${NET_LABEL[network]} (conectadas: ${list.map((a) => a.username || a.name).join(', ')})`);
}

// Regras de cada rede. Devolve o motivo de não poder ou null.
// Reels de teste: a Meta mostra só a quem não segue a conta. "teste" vai aos seguidores sozinho se for bem; "teste_manual", só pelo app do Instagram.
const TRIAL = { teste: 'SS_PERFORMANCE', teste_manual: 'MANUAL' };
function check(network, files, format, text) {
  if (files.some((m) => m.kind !== 'image' && m.kind !== 'video')) return 'só fotos e vídeos podem ir para as redes';
  const imgs = files.filter((m) => m.kind === 'image');
  const vids = files.filter((m) => m.kind === 'video');
  if (network === 'instagram') {
    if (!files.length) return 'o Instagram precisa de pelo menos uma foto ou um vídeo';
    if (imgs.some((m) => m.mime !== 'image/jpeg')) return 'o Instagram só aceita fotos em JPG (converta PNG/WEBP para .jpg)';
    if (vids.some((m) => !['video/mp4', 'video/quicktime'].includes(m.mime))) return 'o Instagram só aceita vídeos MP4 ou MOV';
    if (files.length > 10) return 'no máximo 10 mídias por post do Instagram (carrossel)';
    if (format === 'story' && files.length > 1) return 'um story leva uma mídia só';
    if (TRIAL[format] && (files.length !== 1 || !vids.length)) return 'o Reels de teste leva um vídeo só, sem fotos';
    if (String(text).length > 2200) return 'a legenda do Instagram tem no máximo 2200 caracteres';
  } else {
    if (format === 'story') return 'story só no Instagram';
    if (TRIAL[format]) return 'Reels de teste só no Instagram';
    if (vids.length && files.length > 1) return 'no Facebook, vídeo vai sozinho (sem fotos junto)';
    if (files.length > 10) return 'no máximo 10 fotos por post do Facebook';
    if (!files.length && !String(text).trim()) return 'post sem texto e sem mídia';
  }
  return null;
}

// Link público temporário para a Meta baixar a mídia (eles não usam o login da aplicação).
const sign = (a, s) => crypto.createHmac('sha256', a.pub_secret).update(s).digest('base64url').slice(0, 32);
function publicUrl(userId, m) {
  const a = getApp(userId);
  if (!a.base_url) throw new Error('endereço público da aplicação desconhecido: conecte a Meta de novo pela tela');
  const body = `${userId}.${m.id}.${Date.now() + 6 * 3600000}`;
  return `${a.base_url}/pub/m/${body}.${sign(a, body)}/${encodeURIComponent(m.name)}`;
}
function verifyPublic(token) {
  const [uid, mid, exp, sig] = String(token).split('.');
  if (!sig || Number(exp) < Date.now()) return null;
  const a = sql.prepare('SELECT * FROM social_apps WHERE user_id = ?').get(Number(uid));
  const want = a && sign(a, `${uid}.${mid}.${exp}`);
  if (!want || want.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig))) return null;
  return { userId: Number(uid), mediaId: Number(mid) };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A Meta processa a mídia antes de publicar (vídeo pode levar minutos).
async function waitReady(id, token, maxMs) {
  const end = Date.now() + maxMs;
  for (;;) {
    const s = await graph(`/${id}`, { token, params: { fields: 'status_code,status' } });
    if (s.status_code === 'FINISHED') return;
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') { const e = new Error(`a Meta recusou a mídia (${s.status || s.status_code})`); e.final = true; throw e; }
    if (Date.now() > end) throw new Error('a Meta demorou demais para processar o vídeo');
    await sleep(4000);
  }
}

// shortcut: espera o processamento dentro do ciclo do motor (até ~6 min por vídeo); se travar envios do WhatsApp, mover para uma fila própria.
async function publishInstagram(userId, acc, files, caption, format) {
  const tok = acc.token;
  const ig = acc.ext_id;
  const urlOf = (m) => (m.kind === 'video' ? { video_url: publicUrl(userId, m) } : { image_url: publicUrl(userId, m) });
  const hasVideo = files.some((m) => m.kind === 'video');
  let container;
  if (format === 'story') {
    container = await graph(`/${ig}/media`, { method: 'POST', token: tok, params: { media_type: 'STORIES', ...urlOf(files[0]) } });
  } else if (files.length === 1) {
    const m = files[0];
    container = await graph(`/${ig}/media`, { method: 'POST', token: tok, params: { caption, ...(m.kind === 'video' ? { media_type: 'REELS', ...(TRIAL[format] ? { trial_params: JSON.stringify({ graduation_strategy: TRIAL[format] }) } : { share_to_feed: 'true' }) } : {}), ...urlOf(m) } });
  } else {
    const children = [];
    for (const m of files) {
      const c = await graph(`/${ig}/media`, { method: 'POST', token: tok, params: { is_carousel_item: 'true', ...(m.kind === 'video' ? { media_type: 'VIDEO' } : {}), ...urlOf(m) } });
      await waitReady(c.id, tok, m.kind === 'video' ? 6 * 60000 : 90000);
      children.push(c.id);
    }
    container = await graph(`/${ig}/media`, { method: 'POST', token: tok, params: { media_type: 'CAROUSEL', caption, children: children.join(',') } });
  }
  await waitReady(container.id, tok, hasVideo ? 6 * 60000 : 90000);
  const r = await graph(`/${ig}/media_publish`, { method: 'POST', token: tok, params: { creation_id: container.id } });
  const info = await graph(`/${r.id}`, { token: tok, params: { fields: 'permalink' } }).catch(() => ({}));
  return { id: r.id, url: info.permalink || null };
}

async function publishFacebook(userId, acc, files, text) {
  const tok = acc.token;
  const page = acc.ext_id;
  if (files[0]?.kind === 'video') {
    const r = await graph(`/${page}/videos`, { method: 'POST', token: tok, params: { file_url: publicUrl(userId, files[0]), description: text } });
    return { id: r.id, url: `https://www.facebook.com/${page}/videos/${r.id}` };
  }
  if (files.length === 1) {
    const r = await graph(`/${page}/photos`, { method: 'POST', token: tok, params: { url: publicUrl(userId, files[0]), caption: text } });
    return { id: r.post_id || r.id, url: `https://www.facebook.com/${r.post_id || r.id}` };
  }
  const attached = [];
  for (const m of files) {
    const p = await graph(`/${page}/photos`, { method: 'POST', token: tok, params: { url: publicUrl(userId, m), published: 'false' } });
    attached.push({ media_fbid: p.id });
  }
  const params = { message: text };
  attached.forEach((a, i) => (params[`attached_media[${i}]`] = JSON.stringify(a)));
  const r = await graph(`/${page}/feed`, { method: 'POST', token: tok, params });
  return { id: r.id, url: `https://www.facebook.com/${r.id}` };
}

// Foto de perfil ou capa de uma Página do Facebook (a Meta baixa a imagem pelo link público).
async function setPageImage(userId, pageRef, m, kind) {
  const acc = findAccount(userId, 'facebook', pageRef);
  if (!m || m.kind !== 'image') throw new Error('escolha uma foto (JPG ou PNG) da biblioteca');
  const url = publicUrl(userId, m);
  if (kind === 'perfil') {
    await graph(`/${acc.ext_id}/picture`, { method: 'POST', token: acc.token, params: { picture: url } });
  } else {
    const photo = await graph(`/${acc.ext_id}/photos`, { method: 'POST', token: acc.token, params: { url, published: 'false' } });
    await graph(`/${acc.ext_id}`, { method: 'POST', token: acc.token, params: { cover: photo.id } });
  }
  return { pagina: acc.name, link: `https://www.facebook.com/${acc.ext_id}` };
}

// Informações da Página (para a IA ver e editar).
const PAGE_FIELDS = 'name,about,description,website,phone,link,fan_count,followers_count,category,picture{url},cover{source}';
async function pageInfo(userId, pageRef) {
  const acc = findAccount(userId, 'facebook', pageRef);
  const p = await graph(`/${acc.ext_id}`, { token: acc.token, params: { fields: PAGE_FIELDS } });
  return { nome: p.name, sobre: p.about || '', descricao: p.description || '', site: p.website || '', telefone: p.phone || '', categoria: p.category, curtidas: p.fan_count, seguidores: p.followers_count, link: p.link, foto: p.picture?.data?.url || null, capa: p.cover?.source || null };
}
async function updatePageInfo(userId, pageRef, { sobre, descricao, site, telefone } = {}) {
  const acc = findAccount(userId, 'facebook', pageRef);
  const params = {};
  if (sobre !== undefined) params.about = String(sobre).slice(0, 255);
  if (descricao !== undefined) params.description = String(descricao).slice(0, 5000);
  if (site !== undefined) params.website = String(site);
  if (telefone !== undefined) params.phone = String(telefone);
  if (!Object.keys(params).length) throw new Error('nada para alterar (sobre, descricao, site, telefone)');
  await graph(`/${acc.ext_id}`, { method: 'POST', token: acc.token, params });
  return pageInfo(userId, acc.ext_id);
}

// Publica um programado (linha de posts com target "ig:…" ou "fb:…").
async function publish(userId, p) {
  const [pre, extId] = p.target.split(/:(.+)/);
  const network = pre === 'ig' ? 'instagram' : 'facebook';
  const acc = sql.prepare('SELECT * FROM social_accounts WHERE user_id = ? AND network = ? AND ext_id = ?').get(userId, network, extId);
  if (!acc) { const e = new Error(`a conta ${p.target_name || p.target} foi desconectada (Ajustes > Instagram e Facebook)`); e.final = true; throw e; }
  const files = (p.media_ids ? p.media_ids.split(',') : []).map((id) => media.get(userId, Number(id)));
  if (files.some((m) => !m)) { const e = new Error('uma das mídias foi apagada da biblioteca'); e.final = true; throw e; }
  const text = renderText(p.text, null, new Date());
  const bad = check(network, files, p.format, text);
  if (bad) { const e = new Error(bad); e.final = true; throw e; }
  return network === 'instagram' ? publishInstagram(userId, acc, files, text, p.format) : publishFacebook(userId, acc, files, text);
}

module.exports = { graph, adTokens, removeCompany, refreshAccounts, pageInfo, updatePageInfo, setPageImage, SCOPES, NET_LABEL, PREFIX, isSocial, getApp, saveApp, appOut, connectUrl, finishConnect, importPages, accounts, accountLabel, removeAccount, findAccount, check, publicUrl, verifyPublic, publish };
