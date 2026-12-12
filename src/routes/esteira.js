const { STAGES, seedRows } = require('../pipeline-seed');
const { inGroup, prefix, both, groupOfReq } = require('../groups');

module.exports = (app, ctx) => {
  const { db, apps, views, requireLogin, form, audit, owner } = ctx;
  const { esc, icon, appLogo } = views;

  // Semente só na primeira vez (tabela vazia); depois a esteira é sua.
  if (!db.prepare('SELECT 1 FROM pipeline LIMIT 1').get()) {
    const ins = db.prepare('INSERT OR IGNORE INTO pipeline (repo, nome, tipo, etapa, atualizado_em) VALUES (@repo, @nome, @tipo, @etapa, @at)');
    const at = Date.now();
    db.transaction(() => seedRows(apps).forEach((r) => ins.run({ ...r, at })))();
  }

  // O tipo (startup/cliente) segue o catálogo a cada início; etapa e notas não mudam.
  const setTipo = db.prepare('UPDATE pipeline SET tipo = @tipo WHERE repo = @repo AND tipo <> @tipo');
  db.transaction(() => seedRows(apps).forEach(({ repo, tipo }) => setTipo.run({ repo, tipo })))();

  app.get(both('/esteira'), requireLogin, (req, res) => {
    const group = groupOfReq(req);
    const rows = inGroup(db.prepare('SELECT * FROM pipeline ORDER BY nome COLLATE NOCASE').all(), group);
    const icons = ctx.loadState().icons;
    const cols = STAGES.map((st) => {
      const items = rows.filter((r) => r.etapa === st);
      const cards = items.map((r) => {
        const a = apps.find((x) => x.repo === r.repo);
        return `<details class="ticket"><summary><span class="id" style="gap:9px">${a ? appLogo(a, icons, 'sm') : ''}<span>${esc(r.nome)}${r.proxima_acao ? `<small>${esc(r.proxima_acao)}</small>` : ''}</span></span></summary>
<form method="post" action="${prefix(group)}/esteira/${r.id}">
<label for="e${r.id}" style="margin-top:0">Etapa</label><select id="e${r.id}" name="etapa">${STAGES.map((s) => `<option${s === r.etapa ? ' selected' : ''}>${s}</option>`).join('')}</select>
<label for="p${r.id}">Próxima ação</label><input id="p${r.id}" name="proxima_acao" value="${esc(r.proxima_acao)}" maxlength="200">
<label for="n${r.id}">Notas</label><input id="n${r.id}" name="notas" value="${esc(r.notas)}" maxlength="1000">
<button>Salvar</button><p style="margin-top:10px"><a class="muted" href="https://github.com/${esc(owner)}/${esc(r.repo)}" target="_blank" rel="noopener">Ver código no GitHub</a></p></form></details>`;
      }).join('');
      return `<section class="lane" data-etapa="${st}"><h2>${st[0].toUpperCase() + st.slice(1)}<span>${items.length}</span></h2>${cards || '<p class="muted">Nenhum projeto</p>'}</section>`;
    }).join('');
    const ghBtn = group === 'clientes' || !process.env.GH_TOKEN ? ''
      : `<form method="post" action="/esteira/importar-github"><button class="ghost">${icon('folder-git-2')}Importar do GitHub</button></form>`;
    res.send(views.page('Esteira, Fuse Control', `${views.header('/esteira', group)}<main style="max-width:none">
<div class="head"><div><h1>Esteira</h1><p>Seus ${rows.length} projetos, da ideia à produção. Arraste um projeto para outra etapa (no celular, segure o dedo nele antes). Abra o projeto para anotar a próxima ação.</p></div>${ghBtn}</div>
<div class="board">${cols}</div></main>`, { scripts: ['/static/esteira.js'] }));
  });

  app.post('/esteira/importar-github', requireLogin, async (req, res) => {
    const token = process.env.GH_TOKEN;
    if (!token) return res.status(400).send('GH_TOKEN não configurado');
    const ins = db.prepare("INSERT OR IGNORE INTO pipeline (repo, nome, tipo, etapa, atualizado_em) VALUES (?, ?, 'startup', 'arquivado', ?)");
    let added = 0;
    for (let page = 1; page <= 10; page++) {
      const r = await fetch(`https://api.github.com/user/repos?per_page=100&affiliation=owner&page=${page}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'fuse-control' },
        signal: AbortSignal.timeout(20_000),
      });
      if (!r.ok) return res.status(502).send(`GitHub respondeu HTTP ${r.status}`);
      const repos = await r.json();
      for (const repo of repos) if (!repo.fork) added += ins.run(repo.name, repo.name, Date.now()).changes;
      if (repos.length < 100) break;
    }
    audit({ action: 'esteira.importar_github', detail: { adicionados: added } });
    res.redirect('/esteira');
  });

  app.post(both('/esteira/:id'), requireLogin, form, (req, res) => {
    const before = db.prepare('SELECT * FROM pipeline WHERE id = ?').get(req.params.id);
    if (!before || !STAGES.includes(req.body.etapa)) return res.status(400).send('Dados inválidos');
    const after = { etapa: req.body.etapa, proxima_acao: String(req.body.proxima_acao || '').trim().slice(0, 200) || null, notas: String(req.body.notas || '').trim().slice(0, 1000) || null };
    db.prepare('UPDATE pipeline SET etapa=@etapa, proxima_acao=@proxima_acao, notas=@notas, atualizado_em=@at WHERE id=@id').run({ ...after, at: Date.now(), id: before.id });
    audit({ action: 'esteira.atualizar', target: before.repo, detail: { antes: { etapa: before.etapa, proxima_acao: before.proxima_acao, notas: before.notas }, depois: after } });
    res.redirect(`${prefix(groupOfReq(req))}/esteira`);
  });
};
