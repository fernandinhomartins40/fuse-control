// Super-admins das startups dentro do Fuse Control. Cada app é uma definição em ./apps/<id>.js:
//   { id, raiz, unwrap?, paginas: [{ id, nome, oculta?, ver(c) }], acoes: { nome: { chamada, rotulo, campos, ... } }, arquivos }
// As telas são do painel; dados, regras e validações continuam no app, pelo conector assinado.
// ./rotas/<id>.txt lista as rotas do super-admin de cada app, e o teste confere que nenhuma ficou de fora.
const fs = require('fs');
const path = require('path');
const connector = require('../connector');
const ui = require('./ui');
const campos = require('./campos');

const { esc, icon, safe, html } = ui;
const CODE_MS = 10 * 60_000; // depois de confirmar o código, as próximas ações sensíveis passam sem pedir de novo

const express = require('express');
const urlencoded = express.urlencoded({ extended: false, limit: '2mb', parameterLimit: 5000 });
const multipart = express.raw({ type: 'multipart/form-data', limit: '6mb' });
// Lê o formulário da ação. Com arquivo, cada um vira data URL e segue assinado dentro do JSON.
const readForm = (req, res, next) => (req.is('multipart/form-data') ? multipart(req, res, async (err) => {
  if (err) return next(err);
  try {
    const body = Object.create(null);
    for (const [k, v] of await new Response(req.body, { headers: { 'content-type': req.get('content-type') } }).formData()) {
      const x = typeof v === 'string' ? v : v.size ? `data:${v.type};base64,${Buffer.from(await v.arrayBuffer()).toString('base64')}` : '';
      body[k] = k in body ? [body[k], x].flat() : x;
    }
    req.body = body;
    next();
  } catch { res.status(400).send('Formulário inválido. Abra a página de novo.'); }
}) : urlencoded(req, res, next));

const DIR = path.join(__dirname, 'apps');
const defs = () => fs.readdirSync(DIR).filter((f) => f.endsWith('.js')).map((f) => require(path.join(DIR, f)));

// 'PATCH /restaurants/:id' + { id } -> ['PATCH', '/restaurants/abc']
function resolve(call, params = {}, query) {
  const [method, template] = call.split(' ');
  const p = template.replace(/:(\w+)/g, (m, k) => {
    if (params[k] === undefined || params[k] === null || params[k] === '') throw new Error(`Falta informar ${k}.`);
    return encodeURIComponent(params[k]);
  });
  const q = new URLSearchParams(Object.entries(query || {}).filter(([, v]) => v !== undefined && v !== null && v !== '').flatMap(([k, v]) => [v].flat().map((x) => [k, x]))).toString();
  return [method, p + (q ? `?${q}` : '')];
}

module.exports = (app, ctx, list = defs()) => {
  const { apps, views, requireLogin, audit } = ctx;
  const entries = list.map((def) => ({ def, item: apps.find((a) => a.id === def.id) })).filter((e) => e.item);
  const linked = (item) => connector.appsWithConnector([item]).length > 0;
  const confirmed = new Map(); // sessão -> até quando não pede o código
  const isConfirmed = (req) => (confirmed.get(ctx.sessionId(req)) || 0) > Date.now();
  const flash = new Map(); // recado por app, mostrado uma vez. shortcut: em memória; basta para um único admin.

  // ---------- Todas as startups ----------
  const icons = () => new Set(ctx.db.prepare('SELECT app_id FROM icons').all().map((r) => r.app_id));
  const OUTRAS = { fusai: '/fusai', velomail: '/velomail' };
  app.get('/startups', requireLogin, (req, res) => {
    const have = icons();
    const items = apps.filter((a) => a.tipo === 'startup').map((a) => {
      const e = entries.find((x) => x.item === a);
      const href = OUTRAS[a.id] || (e && linked(a) ? `/startups/${a.id}` : '');
      const note = OUTRAS[a.id] ? 'Super-admin completo' : !e ? 'Super-admin ainda não migrado' : linked(a) ? ui.plural(e.def.paginas.filter((p) => !p.oculta).length, 'área', 'áreas') : 'Falta a ligação com o app';
      const inner = `${views.appLogo(a, have)}<span><b>${esc(a.name)}</b><small class="muted">${esc(note)}</small></span>`;
      return href ? `<a class="card su-app" href="${href}">${inner}${icon('chevron-right')}</a>` : `<div class="card su-app off">${inner}</div>`;
    });
    res.send(views.page('Startups, Fuse Control', `${views.header('/startups')}<main><div class="head"><div><h1>Startups</h1><p>O super-admin de cada uma, sem sair do Fuse Control.</p></div></div><div class="grid">${items.join('')}</div></main>`));
  });

  for (const { def, item } of entries) {
    const base = `/startups/${def.id}`;
    const url = (page = '', query) => { const q = new URLSearchParams(Object.entries(query || {}).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString(); return base + (page ? `/${page}` : '') + (q ? `?${q}` : ''); };
    const unwrap = def.unwrap || ((x) => x);
    const actor = 'painel';
    const send = async (call, params, { query, body, raw = false, timeout } = {}) => {
      const [method, p] = resolve(call, params, query);
      const r = await connector.call(item, method, def.raiz + p, body, timeout || 30_000, { actor, raw });
      return raw ? r : unwrap(r);
    };
    const pages = def.paginas.filter((p) => !p.oculta).map((p) => [url(p.id), p.nome]);

    const render = (req, res, page, body, { title = page.titulo || page.nome, sub = page.sub || '', back } = {}) => {
      const msg = flash.get(def.id);
      flash.delete(def.id);
      const note = msg ? `<p class="notice ${msg.bad ? 'critical' : 'ok'}" role="${msg.bad ? 'alert' : 'status'}">${esc(msg.text)}</p>${msg.extra ? safe(msg.extra) : ''}` : '';
      const link = back ? `<a class="back" href="${esc(back[0])}">${icon('arrow-left')}${esc(back[1])}</a>` : `<a class="back" href="/startups">${icon('arrow-left')}Todas as startups</a>`;
      const active = url(page.menu ?? page.id);
      res.send(views.page(`${title}, ${item.name}, Fuse Control`, `${views.header('/startups', 'startups', { label: item.name, pages, active })}<main>${link}
<div class="head"><div class="id">${views.appLogo(item, icons())}<div><h1>${esc(title)}</h1><p>${esc(item.name)}${sub ? ` · ${esc(sub)}` : ''}</p></div></div></div>${note}${body}</main>`));
    };
    const problem = (title, text) => `<div class="card calm"><span class="sign">${icon('triangle-alert')}</span><div><h3>${esc(title)}</h3><p class="muted">${esc(text)}</p></div></div>`;

    // Botão ou formulário de uma ação. `params` preenche o endereço; `values` preenche os campos.
    const actionForm = (req) => (name, params = {}, values = {}, data = {}, over = {}) => {
      const a = def.acoes[name];
      if (!a) throw new Error(`ação desconhecida: ${name}`);
      const label = over.rotulo || a.rotulo;
      // `so`: a tela mostra só parte dos campos da ação.
      const fields = (a.campos || []).filter((f) => !over.so || over.so.includes(f[0])).map((f) => campos.draw(f, values, data)).join('');
      const code = a.sensivel && !isConfirmed(req) ? '<label>Código do autenticador<input name="_codigo" inputmode="numeric" pattern="\\d{6}" maxlength="6" autocomplete="one-time-code" required></label>' : '';
      const hidden = `<input type="hidden" name="_p" value="${esc(JSON.stringify(params))}"><input type="hidden" name="_volta" value="${esc(req.method === 'POST' ? req.body._volta : req.originalUrl)}">`;
      const warn = a.aviso ? `<p class="wide muted">${esc(a.aviso)}</p>` : '';
      const cls = a.perigo ? 'danger' : a.sensivel || fields ? '' : 'ghost';
      const file = (a.campos || []).some((x) => x[2] === 'arquivo') ? ' enctype="multipart/form-data"' : '';
      const f = (inner) => `<form class="fields" method="post"${file} action="${base}/acao/${esc(name)}">${hidden}${inner}</form>`;
      if (!fields && !code && !warn && !a.perigo) return html(f(`<button class="${cls} small">${esc(label)}</button>`));
      const inner = f(`${warn}${fields}${code}<button class="${cls}">${esc(a.botao || (fields ? 'Salvar' : `Confirmar: ${label.toLowerCase()}`))}</button>`);
      return html(over.aberto || a.aberto ? `<div class="card">${over.semTitulo ? '' : `<h3>${esc(label)}</h3>`}${inner}</div>` : `<details class="fold act"><summary>${esc(label)}</summary><div>${inner}</div></details>`);
    };

    const context = (req, page) => {
      const get = (call, params, query) => send(call, params, { query });
      return {
        ...ui, req, q: req.query, id: req.params.a, sub: req.params.b, url,
        get,
        // Resposta que não é JSON (ex.: HTML de um modelo de e-mail), como texto.
        bruto: async (call, params, query) => (await send(call, params, { query, raw: true })).body.toString('utf8'),
        // Parte da tela que pode falhar sem derrubar o resto.
        tentar: async (call, params, query) => { try { return await get(call, params, query); } catch (e) { if (e.status === undefined) throw e; return null; } },
        acao: actionForm(req),
        link: (label, pageId, query) => html(`<a href="${esc(url(pageId, query))}">${safe(label)}</a>`),
        botao: (label, pageId, query) => html(`<a class="btn ghost small" href="${esc(url(pageId, query))}">${safe(label)}</a>`),
        baixar: (label, name, params, query) => html(`<a class="btn ghost small" href="${esc(url(`baixar/${name}`, { ...params, ...query }))}">${safe(label)}</a>`),
        filtros: (fields, note = '') => html(`<form class="card fields" method="get" action="${esc(req.path)}">${fields.map((f) => campos.draw(f, req.query)).join('')}<button class="ghost">Filtrar</button>${safe(note)}</form>`),
        paginas: (now, total, count) => {
          const [n, t] = [Number(now) || 1, Number(total) || 1];
          if (t <= 1) return html('');
          const go = (p, l) => `<a class="btn ghost small" href="${esc(`${req.path}?${new URLSearchParams({ ...req.query, page: p })}`)}">${l}</a>`;
          return html(`<div class="chips pager">${n > 1 ? go(n - 1, 'Anteriores') : ''}<span class="pill">Página ${n} de ${t}${count !== undefined ? ` · ${ui.plural(count, 'item', 'itens')}` : ''}</span>${n < t ? go(n + 1, 'Próximos') : ''}</div>`);
        },
        // Listas que andam por cursor: o app manda a chave da próxima página.
        proxima: (key, cursor) => (cursor ? html(`<div class="chips pager"><a class="btn ghost small" href="${esc(`${req.path}?${new URLSearchParams({ ...req.query, [key]: cursor })}`)}">Próximos</a></div>`) : ''),
        titulo: (title, sub, back) => { page.meta = { title, sub, back }; },
      };
    };

    const show = async (req, res) => {
      const found = def.paginas.find((p) => p.id === (req.params.page || def.paginas[0].id));
      if (!found) return res.status(404).send('Página não encontrada');
      const page = { ...found };
      if (!linked(item)) return render(req, res, page, problem(`${item.name} ainda não ligado ao painel`, 'Falta a chave do conector nos dois lados. Assim que ela existir, esta tela se preenche sozinha.'));
      try {
        const body = await page.ver(context(req, page));
        render(req, res, page, safe(body), page.meta);
      } catch (e) {
        if (e.status === undefined) console.error(`${def.id}/${found.id}:`, e);
        render(req, res.status(e.status === 404 ? 404 : 502), page, problem(e.status === 404 ? 'Não encontrado' : `O ${item.name} não respondeu como esperado`, `${e.status === undefined ? 'Erro ao montar a tela' : e.message}. Atualize a página em instantes.`), page.meta);
      }
    };

    app.get(`${base}/baixar/:nome`, requireLogin, async (req, res) => {
      const a = def.arquivos?.[req.params.nome];
      if (!a) return res.status(404).send('Arquivo não encontrado');
      try {
        const used = new Set([...a.chamada.matchAll(/:(\w+)/g)].map((m) => m[1]));
        const r = await send(a.chamada, req.query, { raw: !a.ler, timeout: 120_000, body: a.corpo?.(req.query), query: a.corpo ? undefined : Object.fromEntries(Object.entries(req.query).filter(([k]) => !used.has(k))) });
        const f = a.ler ? a.ler(r) : r; // app que manda o arquivo dentro do JSON
        audit({ action: `${def.id}.baixar.${req.params.nome}`, appId: def.id, target: Object.values(req.query).join(' ') || null });
        // Sempre como download: um arquivo do app nunca abre como página no domínio do painel.
        const name = (f.name || a.nome || 'arquivo').replace(/[^\w.\- ]/g, '_');
        res.set({ 'Content-Type': f.type, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'private, no-store' }).send(f.body);
      } catch (e) { flash.set(def.id, { bad: true, text: e.message }); res.redirect(303, base); }
    });

    app.post(`${base}/acao/:nome`, requireLogin, readForm, async (req, res) => {
      const a = Object.hasOwn(def.acoes, req.params.nome) ? def.acoes[req.params.nome] : null;
      if (!a) return res.status(404).send('Ação não encontrada');
      const back = String(req.body._volta || '');
      let dest = back === base || back.startsWith(`${base}/`) || back.startsWith(`${base}?`) ? back : base;
      try {
        let params;
        try { params = JSON.parse(req.body._p || '{}'); } catch { throw new Error('Formulário inválido. Abra a página de novo.'); }
        if (a.sensivel && !isConfirmed(req)) {
          if (!ctx.confirmCode(req, req.body._codigo)) throw new Error('Código do autenticador não confere. Nada foi alterado.');
          confirmed.set(ctx.sessionId(req), Date.now() + CODE_MS);
        }
        let body = campos.read(a.campos || [], req.body);
        if (a.corpo) body = a.corpo(body, params);
        const [method] = a.chamada.split(' ');
        const inQuery = a.naConsulta || method === 'GET';
        // Campo com o nome de um pedaço do endereço (:plano) entra no endereço, não no corpo.
        for (const [, k] of a.chamada.matchAll(/:(\w+)/g)) if (params[k] === undefined && body?.[k] !== undefined) { params[k] = body[k]; delete body[k]; }
        const empty = !a.campos?.length && !a.corpo;
        const r = await send(a.chamada, params, inQuery ? { query: body, timeout: a.tempo } : { body: empty && (method === 'DELETE' || a.semCorpo) ? undefined : body, timeout: a.tempo });
        audit({ action: `${def.id}.${req.params.nome}`, appId: def.id, target: Object.values(params).join(' ') || null, reason: body?.reason || body?.motivo || null });
        const extra = a.mostrar?.(r, ui, { corpo: body, acao: actionForm(req) });
        flash.set(def.id, { text: a.feito || 'Pronto, salvo.', extra });
        if (a.depois) { const [p, q] = [a.depois(r, params)].flat(); dest = url(p, q); }
      } catch (e) {
        if (e.status === undefined && !(e instanceof Error)) console.error(`${def.id}.${req.params.nome}:`, e);
        flash.set(def.id, { bad: true, text: e.message });
      }
      res.redirect(303, dest);
    });

    app.get(base, requireLogin, show);
    app.get(`${base}/:page`, requireLogin, show);
    app.get(`${base}/:page/:a`, requireLogin, show);
    app.get(`${base}/:page/:a/:b`, requireLogin, show);
  }
};
module.exports.defs = defs;
module.exports.resolve = resolve;
