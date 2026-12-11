const { STAGES, seedRows } = require('../pipeline-seed');
const { inGroup, prefix, both, groupOfReq } = require('../groups');

module.exports = (app, ctx) => {
  const { db, apps, views, requireLogin, form, audit, owner } = ctx;
  const { esc } = views;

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
    const cols = STAGES.map((st) => {
      const items = rows.filter((r) => r.etapa === st);
      const cards = items.map((r) => `<details class="card" style="margin-bottom:8px;padding:10px 12px">
<summary style="color:var(--ink);margin:0"><b>${esc(r.nome)}</b> ${r.tipo !== 'startup' ? `<span class="tag">${esc(r.tipo)}</span>` : ''}${r.proxima_acao ? `<br><span class="muted">${esc(r.proxima_acao)}</span>` : ''}</summary>
<form method="post" action="${prefix(group)}/esteira/${r.id}" style="margin-top:8px">
<a href="https://github.com/${esc(owner)}/${esc(r.repo)}" target="_blank" rel="noopener" class="muted">${esc(r.repo)}</a>
<label for="e${r.id}">Etapa</label><select id="e${r.id}" name="etapa">${STAGES.map((s) => `<option${s === r.etapa ? ' selected' : ''}>${s}</option>`).join('')}</select>
<label for="p${r.id}">Próxima ação</label><input id="p${r.id}" name="proxima_acao" value="${esc(r.proxima_acao)}" maxlength="200">
<label for="n${r.id}">Notas</label><input id="n${r.id}" name="notas" value="${esc(r.notas)}" maxlength="1000">
<button>Salvar</button></form></details>`).join('');
      return `<section style="min-width:220px;flex:1"><h2 style="margin-top:12px">${st} <span class="muted">(${items.length})</span></h2>${cards || '<p class="muted">Vazio.</p>'}</section>`;
    }).join('');
    const ghBtn = group === 'clientes' ? '' : process.env.GH_TOKEN
      ? '<form method="post" action="/esteira/importar-github" style="margin:0"><button>Importar todos os repositórios do GitHub</button></form>'
      : '<p class="muted">Para importar todos os repositórios do GitHub, configure o secret GH_TOKEN.</p>';
    res.send(views.page('Esteira · Fuse Control', `${views.header('/esteira', group)}<main style="max-width:none">
<div style="display:flex;align-items:center;gap:16px;flex-wrap:wrap"><p class="muted" style="flex:1">${rows.length} projetos. Abra um cartão para mudar a etapa ou anotar a próxima ação.</p>${ghBtn}</div>
<div style="display:flex;gap:12px;overflow-x:auto;align-items:flex-start">${cols}</div></main>`));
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
