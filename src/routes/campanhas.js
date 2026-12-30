// Módulo Campanhas: fork do Zap Fuse rodando como serviço próprio (services/campanhas).
// - /campanhas/*            -> proxy para o serviço, só com sessão do painel; o painel assina X-Fuse-Auth (SSO).
// - /campanhas/u|pub|hooks  -> links públicos (descadastro, mídia para a Meta, webhooks): sem login e sem SSO.
// - /internal/ia            -> o serviço busca aqui a chave da Fusai (tela Chaves), para a IA ler e responder mensagens.
// - /internal/audiences     -> o serviço busca aqui os usuários dos apps integrados (mesmo segredo).
const http = require('http');
const sso = require('../sso');
const connector = require('../connector');
const { groupOf, inGroup } = require('../groups');

const PREFIX = '/campanhas';
const PUBLIC = /^\/(u|pub|hooks)\//;
// Sem script-src: o editor (fabric), o login Google e as artes (blob/data) usam origens e inline próprios.
const CSP = "frame-ancestors 'none'; form-action 'self'; base-uri 'self'; object-src 'none'";
const PAGE_LIMIT = 50; // shortcut: no máximo 50 páginas x 200 = 10 mil usuários por app; paginar no serviço se passar disso

module.exports = function campanhas(app, ctx, env = process.env) {
  const secret = env.CAMPANHAS_SSO_SECRET || '';
  const target = new URL(env.CAMPANHAS_URL || 'http://campanhas:3000');
  const connectorApps = () => connector.appsWithConnector(inGroup(ctx.apps, 'startups'));

  const internalOnly = (req, res, next) => (sso.verify(secret, req.get('x-fuse-auth')) ? next() : res.status(401).json({ error: 'não autorizado' }));

  app.get('/internal/ia', internalOnly, (req, res) => {
    res.set('Cache-Control', 'no-store').json({ chave: process.env.FUSAI_API_KEY || process.env.FUSECO_FUSAI_KEY || '' });
  });

  app.get('/internal/audiences', internalOnly, (req, res) => {
    res.json({ apps: connectorApps().map((a) => ({ id: a.id, name: a.name })) });
  });

  app.get('/internal/audiences/:appId', internalOnly, async (req, res) => {
    // Usuários de um cliente nunca viram público de campanha de startup.
    if (groupOf(ctx.apps.find((x) => x.id === req.params.appId)) === 'clientes') return res.status(403).json({ error: 'usuários de app de cliente não podem ser público de campanha' });
    const a = connectorApps().find((x) => x.id === req.params.appId);
    if (!a) return res.status(404).json({ error: 'app sem conector' });
    try {
      const people = [];
      for (let page = 1; page <= PAGE_LIMIT; page++) {
        const r = await connector.call(a, 'GET', `/users?status=active&page=${page}&per_page=200`);
        for (const u of r.users || []) if (u.status === 'active' && u.phone) people.push({ name: u.name || null, phone: String(u.phone) });
        if (!r.users?.length || page * 200 >= (r.total || 0)) break;
      }
      res.json({ people });
    } catch (e) {
      res.status(502).json({ error: `falha ao buscar usuários de ${a.name}: ${e.message}` });
    }
  });

  const down = (res) => res.status(502).send(ctx.views.page('Campanhas · Fuse Control', `${ctx.views.header('/campanhas/')}<main>
<h1>Campanhas fora do ar</h1><p class="notice critical">O serviço de campanhas não respondeu. Espere um minuto e recarregue; se continuar, confira o contêiner fuse-control-campanhas no Servidor B.</p></main>`));

  // O menu do painel entra na página do Campanhas num shadow DOM: o CSS de um não mexe no do outro.
  const MARK = '<!--menu-do-painel-->';
  const menu = () => `<div id="menu-painel"><template shadowrootmode="open"><link rel="stylesheet" href="${ctx.views.CSS_HREF}">${ctx.views.header('/campanhas/')}</template></div>`;

  function proxy(req, res, { signed }) {
    const isPage = signed && req.method === 'GET' && /^\/(index\.html)?$/.test(req.path);
    const path = req.originalUrl.slice(PREFIX.length) || '/';
    const headers = { ...req.headers };
    delete headers['x-fuse-auth']; // nunca aceitar o header vindo do navegador
    delete headers.cookie; // a sessão do painel não vai para o serviço
    headers['x-forwarded-proto'] = req.get('x-forwarded-proto') || req.protocol;
    headers['x-forwarded-for'] = req.get('x-forwarded-for') || req.ip;
    if (isPage) for (const h of ['if-none-match', 'if-modified-since', 'accept-encoding', 'range']) delete headers[h];
    if (signed) headers['x-fuse-auth'] = sso.sign(secret);

    const upstream = http.request({ hostname: target.hostname, port: target.port || 80, method: req.method, path, headers }, (up) => {
      // O CSP do painel bloqueia todo o JS/CSS do Zap Fuse: aqui vale a política própria dele.
      res.set('Content-Security-Policy', CSP);
      const out = { ...up.headers };
      // Redirecionamentos do serviço apontam para "/..."; sob o painel viram "/campanhas/...".
      if (out.location?.startsWith('/') && !out.location.startsWith(PREFIX)) out.location = PREFIX + out.location;
      if (isPage && /html/.test(out['content-type'] || '')) {
        const parts = [];
        up.on('data', (c) => parts.push(c));
        up.on('error', () => res.destroy());
        up.on('end', () => {
          const html = Buffer.concat(parts).toString('utf8').replace(MARK, menu);
          for (const h of ['content-length', 'transfer-encoding', 'etag', 'last-modified']) delete out[h];
          res.writeHead(up.statusCode, { ...out, 'cache-control': 'no-store' });
          res.end(html);
        });
        return;
      }
      res.writeHead(up.statusCode, out);
      up.pipe(res);
    });
    upstream.on('error', () => (res.headersSent ? res.destroy() : down(res)));
    req.pipe(upstream);
  }

  app.use(PREFIX, (req, res) => {
    // Só "/campanhas" exato vira "/campanhas/" (o Express trata os dois como a mesma rota).
    if (req.originalUrl === PREFIX || req.originalUrl.startsWith(`${PREFIX}?`)) return res.redirect(req.originalUrl.replace(PREFIX, `${PREFIX}/`));
    if (PUBLIC.test(req.path)) return proxy(req, res, { signed: false });
    // Automação e IA: a chave "zf_" criada nos Ajustes é conferida pelo próprio serviço (sem SSO).
    if (/^\/(mcp$|api\/)/.test(req.path) && /^Bearer zf_/i.test(req.get('authorization') || '')) return proxy(req, res, { signed: false });
    if (!secret) return res.status(503).send('CAMPANHAS_SSO_SECRET não configurado');
    ctx.requireLogin(req, res, () => proxy(req, res, { signed: true }));
  });
};
