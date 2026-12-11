// Domínios: quais tenho, quem usa cada um, o que vence e quais apps estão sem domínio.
const domains = require('../domains');
const { groupOf, inGroup, prefix, both, groupOfReq } = require('../groups');
const { registrable } = require('../monitor');

const NAME = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;
const VIEWS = { todos: 'Todos', vencendo: 'Vencidos ou vencendo', app: 'Com aplicação', livres: 'Sem aplicação', naorenovar: 'Não vou renovar' };

module.exports = (app, ctx) => {
  const { db, apps, views, requireLogin, form, audit } = ctx;
  const { esc, icon, appLogo, plural } = views;
  domains.seed(db);

  const day = (ms) => new Date(ms).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const when = (d) => (d.missing ? 'não registrado' : d.days === null ? 'sem data' : d.days < 0 ? `vencido há ${plural(-d.days, 'dia', 'dias')}` : d.days === 0 ? 'vence hoje' : `vence em ${plural(d.days, 'dia', 'dias')}`);
  const renewUrl = (d) => (d.source === 'hostinger' ? 'https://hpanel.hostinger.com/domains' : d.name.endsWith('.br') ? 'https://registro.br' : `https://www.whois.com/whois/${d.name}`);
  // Domínio sem app fica em Startups; de app de cliente, em Clientes.
  const groupOfDomain = (d) => (d.users.length && d.users.every((a) => groupOf(a) === 'clientes') ? 'clientes' : 'startups');
  const isDue = (d) => !d.muted && d.level !== 'ok';

  app.get(both('/dominios'), requireLogin, (req, res) => {
    const group = groupOfReq(req);
    const base = `${prefix(group)}/dominios`;
    const state = ctx.loadState();
    const list = domains.all(db, apps).map((d) => domains.describe(d, { ...state, apps })).filter((d) => groupOfDomain(d) === group)
      .sort((x, y) => (x.missing ? -1e6 : x.days ?? 1e6) - (y.missing ? -1e6 : y.days ?? 1e6) || x.name.localeCompare(y.name));
    const ver = VIEWS[req.query.ver] ? req.query.ver : 'todos';
    const tests = { todos: () => true, vencendo: isDue, app: (d) => d.use === 'app', livres: (d) => d.use !== 'app', naorenovar: (d) => d.muted };
    const projects = inGroup(db.prepare("SELECT repo, nome, tipo, etapa FROM pipeline ORDER BY nome COLLATE NOCASE").all(), group);
    const projName = (repo) => projects.find((p) => p.repo === repo)?.nome || repo;

    const due = list.filter(isDue);
    const free = list.filter((d) => d.use !== 'app');

    const usedBy = (d) => (d.use === 'app'
      ? d.users.map((a) => `<a class="id" style="gap:8px" href="/apps/${esc(a.id)}">${appLogo(a, state.icons, 'sm')}${esc(a.name)}</a>`).join('')
      : d.use === 'servidor' ? `<span class="pill warning">Aponta para o Servidor ${d.vps}, sem app</span>`
        : d.use === 'reservado' ? `<span class="pill">Reservado para ${esc(projName(d.project))}</span>` : '<span class="pill warning">Sem aplicação</span>');
    const hosts = (d) => d.users.flatMap((a) => a.domains).filter((h) => registrable(h) === d.name && h !== d.name);

    const edit = (d) => `<details><summary class="muted">Editar</summary><form method="post" action="${base}/${esc(d.name)}">
${d.use === 'app' ? '' : `<label>Reservado para<select name="project"><option value="">Ninguém ainda</option>${projects.map((p) => `<option value="${esc(p.repo)}"${p.repo === d.project ? ' selected' : ''}>${esc(p.nome)}</option>`).join('')}</select></label>`}
<label>Anotação<input name="notes" value="${esc(d.notes)}" maxlength="300"></label>
<label class="check"><input type="checkbox" name="muted" value="1"${d.muted ? ' checked' : ''}> Não vou renovar (desliga o lembrete)</label>
<button class="small" style="margin-top:12px">Salvar</button>${d.source === 'manual' ? ` <button class="danger small" formaction="${base}/${esc(d.name)}/remover">Tirar da lista</button>` : ''}</form></details>`;

    const rows = list.filter(tests[ver]).map((d) => {
      const site = state.checks[d.name];
      const status = d.missing ? ['critical', 'Não existe'] : site?.ok ? ['ok', 'Abre'] : site ? ['critical', 'Não abre'] : ['', 'Ainda não testado'];
      return `<tr><td><a href="https://${esc(d.name)}" target="_blank" rel="noopener">${esc(d.name)}</a>${hosts(d).length ? `<br><span class="muted">${hosts(d).map(esc).join(', ')}</span>` : ''}${d.notes ? `<br><span class="muted">${esc(d.notes)}</span>` : ''}</td>
<td data-l="Usado por">${usedBy(d)}</td><td data-l="Site"><span class="pill ${status[0]}">${status[1]}</span></td>
<td data-l="Validade"><span class="${d.muted || d.level === 'ok' ? '' : d.level}">${when(d)}</span>${d.expires ? `<br><span class="muted">${day(d.expires)}</span>` : ''}${d.muted ? '<br><span class="muted">sem lembrete</span>' : ''}</td><td>${edit(d)}</td></tr>`;
    }).join('');

    const reminders = due.map((d) => `<li><span class="sign ${d.level}">${icon('calendar-clock')}</span><div><b>${esc(d.name)}</b><span class="${d.level}">${when(d)}</span>${d.expires ? `, ${day(d.expires)}` : ''} <small>${d.users.length ? `usado por ${d.users.map((a) => esc(a.name)).join(', ')}` : 'sem aplicação'}</small></div>
<a class="btn ghost small" href="${esc(renewUrl(d))}" target="_blank" rel="noopener">${d.missing ? 'Registrar' : 'Renovar'}${icon('external-link')}</a></li>`).join('');

    // Apps sem domínio próprio: nenhum cadastrado, ou só um subdomínio emprestado de outro.
    const noDomain = inGroup(apps, group).map((a) => {
      if (!a.domains.length) return { a, why: 'nenhum domínio' };
      return a.domains.every((h) => registrable(h) !== h) ? { a, why: `usa o subdomínio ${a.domains[0]}` } : null;
    }).filter(Boolean);
    const taken = new Set([...apps.map((a) => a.repo), ...list.map((d) => d.project).filter(Boolean)]);
    const ideas = projects.filter((p) => !taken.has(p.repo) && ['desenvolvimento', 'beta', 'produção'].includes(p.etapa));

    const stat = (label, value, cls = '') => `<div class="card"><span>${label}</span><b class="${cls}">${value}</b></div>`;
    const erro = req.query.erro ? '<p class="notice critical" role="alert">Domínio inválido. Escreva só o endereço, por exemplo: meusite.com.br</p>' : '';
    res.send(views.page('Domínios, Fuse Control', `${views.header('/dominios', group)}<main>
<div class="head"><div><h1>Domínios</h1><p>Tudo o que você tem registrado: quem usa, o que vence e o que está parado.</p></div></div>${erro}
<div class="stats">${stat('Domínios', list.length)}${stat('Vencidos ou vencendo', due.length, due.length ? 'critical' : '')}${stat('Sem aplicação', free.length)}${stat('Apps sem domínio próprio', noDomain.length)}</div>
<section><div class="sec-head"><h2>Lembretes</h2><span>vencidos ou a menos de 30 dias</span></div>${reminders ? `<ul class="todo">${reminders}</ul>` : `<div class="card calm"><span class="sign ok">${icon('circle-check')}</span><div><h3>Nada para renovar</h3><p class="muted">Nenhum domínio vence nos próximos 30 dias.</p></div></div>`}</section>
<section><div class="sec-head"><h2>Seus domínios</h2></div>
<nav class="chips tabs" aria-label="Filtrar domínios">${Object.entries(VIEWS).map(([k, label]) => `<a class="pill" href="${base}?ver=${k}"${k === ver ? ' aria-current="true"' : ''}>${label} (${list.filter(tests[k]).length})</a>`).join('')}</nav>
${rows ? `<div class="table"><table class="stack"><tr><th>Domínio</th><th>Usado por</th><th>Site</th><th>Validade</th><th></th></tr>${rows}</table></div>` : '<p class="muted">Nenhum domínio neste filtro.</p>'}
${group === 'startups' ? `<form class="card search" style="margin-top:14px" method="post" action="${base}"><label class="vh" for="novo">Novo domínio</label><input id="novo" name="name" placeholder="Domínio comprado em outro lugar, ex.: meusite.com.br" required><button>${icon('plus')}Adicionar domínio</button></form>` : ''}</section>
<section><div class="sec-head"><h2>Aplicações sem domínio próprio</h2></div>${noDomain.length ? `<div class="apps">${noDomain.map(({ a, why }) => `<a class="app-tile" href="/apps/${esc(a.id)}">${appLogo(a, state.icons)}<div style="min-width:0"><h3>${esc(a.name)}</h3><small>${esc(why)}</small></div></a>`).join('')}</div>` : '<p class="muted">Todas as aplicações têm domínio.</p>'}
${ideas.length ? `<details class="fold" style="margin-top:14px"><summary>${plural(ideas.length, 'projeto da esteira ainda sem domínio', 'projetos da esteira ainda sem domínio')}</summary><div class="chips">${ideas.map((p) => `<span class="pill">${esc(p.nome)}</span>`).join('')}</div></details>` : ''}</section>
</main>`));
  });

  app.post('/dominios', requireLogin, form, (req, res) => {
    const name = String(req.body.name || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
    if (!NAME.test(name)) return res.redirect('/dominios?erro=1');
    const root = registrable(name);
    if (db.prepare("INSERT OR IGNORE INTO domains (name, source) VALUES (?, 'manual')").run(root).changes) audit({ action: 'dominio.adicionar', target: root });
    res.redirect('/dominios');
  });

  app.post(both('/dominios/:name'), requireLogin, form, (req, res) => {
    const name = req.params.name;
    if (!domains.all(db, apps).some((d) => d.name === name)) return res.status(404).send('Domínio não encontrado');
    const repo = String(req.body.project || '');
    const after = {
      project: db.prepare('SELECT 1 FROM pipeline WHERE repo = ?').get(repo) ? repo : null,
      notes: String(req.body.notes || '').trim().slice(0, 300) || null,
      muted: req.body.muted === '1' ? 1 : 0,
    };
    const before = db.prepare('SELECT project, notes, muted FROM domains WHERE name = ?').get(name) || null;
    // Domínio que só existia no catálogo passa a ter linha própria aqui.
    db.prepare("INSERT INTO domains (name, source, project, notes, muted) VALUES (@name, 'catalogo', @project, @notes, @muted) ON CONFLICT(name) DO UPDATE SET project = @project, notes = @notes, muted = @muted").run({ name, ...after });
    audit({ action: 'dominio.editar', target: name, detail: { antes: before, depois: after } });
    res.redirect(`${prefix(groupOfReq(req))}/dominios`);
  });

  app.post(both('/dominios/:name/remover'), requireLogin, (req, res) => {
    const before = db.prepare("SELECT * FROM domains WHERE name = ? AND source = 'manual'").get(req.params.name);
    if (!before) return res.status(404).send('Só dá para tirar da lista um domínio adicionado à mão');
    db.prepare('DELETE FROM domains WHERE name = ?').run(before.name);
    audit({ action: 'dominio.remover', target: before.name, detail: before });
    res.redirect(`${prefix(groupOfReq(req))}/dominios`);
  });
};
