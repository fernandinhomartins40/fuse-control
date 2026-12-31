// Chaves: o usuário cola aqui as chaves dos serviços externos. O painel testa, guarda criptografado e nunca mostra de volta.
const secrets = require('../secrets');
const domains = require('../domains');
const assistant = require('../assistant');
const connector = require('../connector');

module.exports = (app, ctx) => {
  const { db, apps, monitor, views, requireLogin, form, owner, audit } = ctx;
  const { esc, plural } = views;
  const ext = (href, label) => `<a href="${href}" target="_blank" rel="noopener">${label}</a>`;

  const KEYS = {
    HOSTINGER_API_TOKEN: {
      name: 'Hostinger', of: 'da Hostinger',
      why: 'Atualiza sozinho os domínios, as datas de vencimento e o custo das VPS.',
      steps: [
        `Abra ${ext('https://hpanel.hostinger.com/profile/api', 'a página de API da Hostinger')} e entre na sua conta. Pelo menu: ícone do perfil, Informações da conta, API.`,
        'Clique em <b>Gerar novo token</b>.',
        'No nome, escreva <b>Fuse Control</b>. Na validade, escolha 1 ano.',
        'Clique em gerar e copie o código na hora: ele só aparece uma vez.',
        'Cole no campo abaixo e clique em Testar e salvar.',
      ],
      note: 'Essa chave tem os mesmos poderes da sua conta na Hostinger. O painel só usa para consultar. Não mande para ninguém.',
      test: () => ['https://developers.hostinger.com/api/domains/v1/portfolio', { Accept: 'application/json' }],
      after: (token) => domains.sync(db, token),
    },
    GH_TOKEN: {
      name: 'GitHub', of: 'do GitHub',
      why: 'Mostra se a última publicação de cada app deu certo e importa seus projetos para a Esteira.',
      steps: [
        `Abra ${ext('https://github.com/settings/personal-access-tokens/new', 'a página de chaves do GitHub')}.`,
        'Em <b>Token name</b>, escreva Fuse Control. Em <b>Expiration</b>, escolha 1 ano.',
        'Em <b>Repository access</b>, marque <b>All repositories</b>.',
        'Em <b>Permissions</b>, adicione <b>Actions</b> e deixe como <b>Read-only</b>.',
        'Clique em <b>Generate token</b>, copie o código, cole no campo abaixo e clique em Testar e salvar.',
      ],
      note: 'Com essas permissões, a chave só consegue ler. Ela não altera nada no seu código.',
      test: () => [`https://api.github.com/repos/${owner}/fuse-control/actions/runs?per_page=1`, { Accept: 'application/vnd.github+json', 'User-Agent': 'fuse-control' }],
      after: (token) => monitor.checkDeploys(db, apps, token, owner),
    },
    FUSAI_API_KEY: {
      name: 'Assistente', of: 'do assistente',
      why: 'Liga o assistente e a IA das Mensagens (separar prioridades, sugerir e responder), usando a sua própria Fusai.',
      steps: [
        `Abra ${ext('https://www.fusai.com.br/app/projetos', 'seus projetos na Fusai')} e entre na sua conta.`,
        'Crie um projeto chamado <b>Fuse Control</b> (ou abra um que já tenha).',
        'Dentro dele, abra <b>Chaves</b>, crie uma chave secreta e copie o código, que começa com <b>fai_live_</b>.',
        'Confira se a conta tem crédito: cada conversa gasta alguns centavos.',
        'Cole no campo abaixo e clique em Testar e salvar.',
      ],
      note: 'O assistente só recebe números dos apps, avisos e domínios. Já a IA das Mensagens envia para a Fusai o texto das conversas que esperam resposta, com o nome da pessoa. O telefone protegido fica de fora.',
      test: () => [`${assistant.URL_API}/models`, { Accept: 'application/json' }],
      after: () => assistant.analyze(db, ctx.loadState()),
    },
    GROQ_API_KEY: {
      name: 'Ditado', of: 'do ditado',
      why: 'Opcional. O microfone já usa o Codex do seu computador; com esta chave ele fica mais rápido e funciona com o computador desligado.',
      steps: [
        `Abra ${ext('https://console.groq.com/keys', 'a página de chaves da Groq')} e entre com a sua conta Google. O plano grátis serve para começar.`,
        'Clique em <b>Create API Key</b> e, no nome, escreva <b>Fuse Control</b>.',
        'Copie o código na hora: ele começa com <b>gsk_</b> e só aparece uma vez.',
        'Cole no campo abaixo e clique em Testar e salvar.',
      ],
      note: 'O áudio do que você dita é enviado para a Groq, nos Estados Unidos, só para virar texto. O painel não guarda a gravação. O plano grátis tem limite por dia.',
      test: () => ['https://api.groq.com/openai/v1/models', { Accept: 'application/json' }],
      after: () => {},
    },
  };
  const ERRORS = {
    formato: 'Isso não parece uma chave. Copie o código inteiro, sem espaços, e cole de novo.',
    recusada: 'o serviço recusou essa chave. Confira se copiou inteira e se ela tem as permissões do passo a passo.',
    rede: 'não consegui testar agora porque o serviço não respondeu. Nada foi salvo. Tente de novo em alguns minutos.',
    guardar: 'a chave funciona, mas o servidor não conseguiu guardar. Me avise no chat para corrigir.',
  };

  app.get('/chaves', requireLogin, (req, res) => {
    const saved = Object.fromEntries(db.prepare('SELECT name, at FROM secrets').all().map((r) => [r.name, r.at]));
    const about = KEYS[req.query.k]?.name;
    const msg = about && ERRORS[req.query.erro] ? `<p class="notice critical" role="alert">${about}: ${ERRORS[req.query.erro]}</p>`
      : about && req.query.ok === 'salva' ? `<p class="notice ok" role="status">Chave ${KEYS[req.query.k].of} salva. Ela foi testada e está funcionando.</p>`
        : about && req.query.ok === 'removida' ? `<p class="notice ok" role="status">Chave removida: ${about}.</p>` : '';

    const card = ([id, k]) => {
      const on = Boolean(process.env[id]);
      const state = on ? ['ok', 'Ligada'] : saved[id] ? ['critical', 'Cole de novo'] : ['warning', 'Falta colar'];
      return `<div class="card key" id="${id}"><div class="sec-head"><h2>${k.name}</h2><span class="pill ${state[0]}">${state[1]}</span></div>
<p>${k.why}</p>${saved[id] ? `<p class="muted">Salva em ${views.fmtDate(saved[id])}.</p>` : on ? '<p class="muted">Configurada no servidor.</p>' : ''}
<details${on ? '' : ' open'}><summary>Como criar a chave</summary><ol>${k.steps.map((s) => `<li>${s}</li>`).join('')}</ol><p class="muted">${k.note}</p></details>
<form method="post" action="/chaves/${id}"><label for="f-${id}">${on ? 'Trocar a chave' : `Chave ${k.of}`}</label>
<div class="search"><input id="f-${id}" name="value" type="password" autocomplete="off" spellcheck="false" placeholder="Cole a chave aqui" maxlength="500" required><button>Testar e salvar</button></div></form>
${saved[id] ? `<form method="post" action="/chaves/${id}/remover"><button class="danger small">Remover chave</button></form>` : ''}</div>`;
    };
    const linked = connector.appsWithConnector(apps);
    const missing = apps.filter((a) => !linked.includes(a));
    res.send(views.page('Chaves, Fuse Control', `${views.header('/chaves')}<main>
<div class="head"><div><h1>Chaves</h1><p>Cole aqui as chaves dos serviços. O painel testa na hora, guarda protegida e não mostra de novo.</p></div></div>${msg}
<section class="grid keys">${Object.entries(KEYS).map(card).join('')}</section>
<section><div class="sec-head"><h2>Outras ligações</h2></div>
<div class="card"><p><b>WhatsApp, Instagram, e-mail e SMS</b><br><span class="muted">São configurados dentro das Campanhas, porque pedem login em cada rede.</span></p><a class="btn ghost small" href="/campanhas/#ajustes">Abrir ajustes das Campanhas</a></div>
<div class="card" style="margin-top:14px"><p><b>Seus aplicativos</b><br><span class="muted">Você não precisa colar nada: a chave de cada app é criada junto com a ligação dele.</span></p>
<p>${plural(linked.length, 'app ligado', 'apps ligados')}: ${linked.map((a) => esc(a.name)).join(', ') || 'nenhum'}.</p>${missing.length ? `<details><summary>${plural(missing.length, 'app ainda sem ligação', 'apps ainda sem ligação')}</summary><p class="muted">${missing.map((a) => esc(a.name)).join(', ')}.</p></details>` : ''}</div></section></main>`));
  });

  app.post('/chaves/:id', requireLogin, form, async (req, res) => {
    const { id } = req.params;
    const k = Object.hasOwn(KEYS, id) && KEYS[id];
    if (!k) return res.status(404).send('Chave desconhecida');
    const back = (q) => res.redirect(303, `/chaves?k=${id}&${q}`);
    const value = String(req.body?.value || '').trim();
    if (!/^[\x21-\x7e]{20,500}$/.test(value)) return back('erro=formato');
    try {
      const [url, headers] = k.test();
      const r = await fetch(url, { headers: { ...headers, Authorization: `Bearer ${value}` }, signal: AbortSignal.timeout(20_000) });
      if ([401, 403, 404].includes(r.status)) return back('erro=recusada');
      if (!r.ok) return back('erro=rede');
    } catch { return back('erro=rede'); }
    try { secrets.save(db, id, value); } catch (e) { console.error('guardar chave:', e.message); return back('erro=guardar'); }
    audit({ action: 'chave.salvar', target: k.name });
    // Já busca os dados com a chave nova, sem segurar a página.
    Promise.resolve(k.after(value)).catch((e) => console.error(`primeira busca (${k.name}):`, e.message));
    back('ok=salva');
  });

  app.post('/chaves/:id/remover', requireLogin, (req, res) => {
    const { id } = req.params;
    if (!Object.hasOwn(KEYS, id)) return res.status(404).send('Chave desconhecida');
    if (secrets.remove(db, id)) audit({ action: 'chave.remover', target: KEYS[id].name });
    res.redirect(303, `/chaves?k=${id}&ok=removida`);
  });
};
