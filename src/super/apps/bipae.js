const SITUACAO = { active: ['Ativo', 'ok'], trial: ['Em teste', 'warning'], suspended: ['Suspenso', 'critical'], cancelled: 'Cancelado' };
const COBRANCA = { none: 'Sem mensalidade', ok: ['Em dia', 'ok'], due_soon: ['Fatura aberta', 'warning'], grace: ['Venceu, na tolerância', 'warning'], blocked: ['Passou da tolerância', 'critical'] };
const FATURA = { open: ['Em aberto', 'warning'], paid: ['Paga', 'ok'], canceled: 'Cancelada' };
const MEIO = { pix: 'Pix', boleto: 'Boleto', card: 'Cartão' };
const TIPO = { subscription: 'Mensalidade', upgrade: 'Troca de plano' };
const RECURSOS = { companies: 'Empresas', stores: 'Lojas', terminals: 'Caixas', users: 'Usuários', products: 'Produtos' };
const PAPEL = { owner: 'Administrador', support: 'Suporte', viewer: 'Consulta' };
const NIVEL = { info: 'Informação', warning: ['Atenção', 'warning'], critical: ['Urgente', 'critical'] };
const REGIME = { mei: 'MEI', simples: 'Simples Nacional', 'simples-excesso': 'Simples acima do sublimite', presumido: 'Lucro Presumido', real: 'Lucro Real' };
const EVENTO = {
  created: 'Conta criada', plan_changed: 'Plano alterado', trial_set: 'Teste definido', suspended: 'Suspenso', reactivated: 'Reativado', cancelled: 'Cancelado', limits_changed: 'Limites especiais',
  note: 'Anotação', support_session: 'Acesso de suporte', billing_paused: 'Cobrança pausada', billing_resumed: 'Cobrança retomada', billing_waived: 'Fatura perdoada',
};
const UF = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];
const POR_PAGINA = 50;

const motivo = ['reason', 'Motivo (fica na auditoria do Bipaê)', 'texto', { req: true, max: 500, largo: true }];
const planos = (d) => d.planos.filter((p) => p.active || p.id === d.atual).map((p) => [p.id, p.name]);
const limite = (v) => (v === null || v === undefined ? 'Sem limite' : Number(v).toLocaleString('pt-BR'));
const plano = [
  ['name', 'Nome', 'texto', { req: true, max: 40 }], ['description', 'Descrição', 'texto', { nulo: true, max: 200, largo: true }], ['priceCents', 'Preço por mês (R$)', 'centavos', { nulo: true, dica: 'Vazio aparece como "sob consulta".' }],
  ...Object.entries(RECURSOS).map(([k, l]) => [`limits.${k}`, l, 'int', { nulo: true, dica: 'Vazio é sem limite.' }]),
  ['features', 'Recursos (um por linha)', 'linhas', { vazio: true }], ['sort', 'Ordem na lista', 'int', { padrao: 0 }], ['public', 'Aparece no site', 'sim'], ['active', 'Aberto para uso', 'sim'],
];
const aviso = [
  ['title', 'Título', 'texto', { req: true, max: 120, largo: true }], ['body', 'Mensagem', 'area', { req: true, max: 1000 }], ['level', 'Importância', 'escolha', { req: true, opcoes: NIVEL, padrao: 'info' }],
  ['startsAt', 'Começa', 'hora', { dica: 'Vazio começa agora.' }], ['endsAt', 'Termina', 'hora', { nulo: true, dica: 'Vazio fica até você encerrar.' }],
  ['planIds', 'Só para os planos (nenhum marcado vale para todos)', 'varios', { opcoes: (d) => d.planos.map((p) => [p.id, p.name]) }],
];
const dias = (c, lista, valor) => c.table(lista.slice().reverse(), [['Dia', 'day', c.day], ['Quantidade', 'count', c.num], ...(valor ? [['Total', 'totalCents', c.money]] : [])], { empty: 'Nada nos últimos 30 dias.' });

module.exports = {
  id: 'bipae',
  raiz: '/internal',
  paginas: [
    {
      id: '', nome: 'Visão geral',
      async ver(c) {
        const o = await c.get('GET /admin/dashboard');
        const total = Object.values(o.tenants).reduce((a, b) => a + b, 0);
        return [
          c.stats([
            ['Clientes', c.num(total), '', `${c.num(o.tenants.active || 0)} ativos`], ['Em teste', c.num(o.tenants.trial || 0)], ['Suspensos', c.num(o.tenants.suspended || 0), o.tenants.suspended ? 'warning' : ''], ['Cancelados', c.num(o.tenants.cancelled || 0)],
            ['Receita por mês', c.money(o.mrrCents), '', 'soma dos planos em uso'], ['Clientes que entraram em 7 dias', c.num(o.activeTenants7d)], ['Caixas em uso em 24 horas', c.num(o.activeTerminals24h)],
          ]),
          c.section('Testes acabando', c.table(o.trialsEnding, [['Cliente', (x) => c.link(x.name, `cliente/${x.id}`)], ['Termina', 'trialEndsAt', c.day]], { empty: 'Nenhum teste termina nos próximos 7 dias.' })),
          c.section('Clientes por plano', c.table(o.byPlan, [['Plano', 'name'], ['Clientes', 'tenants', c.num]])),
          c.section('Últimos 30 dias', c.fold('Contas novas por dia', dias(c, o.signups)), c.fold('Vendas por dia', dias(c, o.sales, true))),
        ];
      },
    },
    {
      id: 'clientes', nome: 'Clientes',
      async ver(c) {
        const n = Number(c.q.page) || 1;
        const [r, lista] = await Promise.all([c.get('GET /admin/tenants', {}, { q: c.q.q, status: c.q.status, planId: c.q.planId, limit: POR_PAGINA, offset: (n - 1) * POR_PAGINA }), c.get('GET /admin/plans')]);
        return [
          c.filtros([['q', 'Buscar por nome, CNPJ ou e-mail'], ['status', 'Situação', 'escolha', { opcoes: SITUACAO, nenhum: 'Todas' }], ['planId', 'Plano', 'escolha', { opcoes: lista.map((p) => [p.id, p.name]), nenhum: 'Todos' }]]),
          c.table(r.items, [
            ['Cliente', (x) => c.lines(c.link(x.name, `cliente/${x.id}`), c.muted(x.owner))], ['Plano', 'planName'], ['Situação', 'status', c.status(SITUACAO)], ['Fim do teste', 'trialEndsAt', c.day], ['Usuários', 'users', c.num], ['Caixas', 'terminals', c.num],
            ['Produtos', 'products', c.num], ['Vendas em 30 dias', 'sales30d', c.num], ['Última atividade', 'lastActivity', c.when], ['Criado', 'createdAt', c.day],
          ]),
          c.paginas(n, Math.ceil(r.total / POR_PAGINA), r.total),
          c.acao('criarCliente', {}, {}, { planos: lista }),
        ];
      },
    },
    {
      id: 'cliente', nome: 'Cliente', menu: 'clientes', oculta: true,
      async ver(c) {
        const p = { id: c.id };
        const [d, b, lista] = await Promise.all([c.get('GET /admin/tenants/:id', p), c.get('GET /admin/tenants/:id/billing', p), c.get('GET /admin/plans')]);
        const t = d.tenant;
        const especiais = Object.fromEntries(Object.entries(t.limitOverrides || {}).map(([k, v]) => [k, v === null ? 'sem limite' : v]));
        c.titulo(t.name, d.plan.name, [c.url('clientes'), 'Clientes']);
        return [
          t.statusReason ? c.notice(`${SITUACAO[t.status]?.[0] || t.status}: ${t.statusReason}`, 'critical') : '',
          c.stats([['Situação', c.status(SITUACAO)(t.status)], ['Vendas em 30 dias', c.num(d.sales30d.count), '', c.money(d.sales30d.totalCents)], ['Cobrança', b.paused ? c.pill('Pausada', 'warning') : c.status(COBRANCA)(b.state)], ['Pago até', c.day(b.paidUntil)]]),
          c.kv([['Código', t.id], ['Plano', d.plan.name], ['Preço', c.money(d.plan.priceCents)], ['Fim do teste', c.day(t.trialEndsAt)], ['Criado', c.when(t.createdAt)], ['Situação mudou em', c.when(t.statusChangedAt)], ['Dados excluídos em', c.when(t.purgedAt)]]),
          c.section('Uso e limites', c.table(Object.keys(RECURSOS), [['Recurso', (k) => RECURSOS[k]], ['Em uso', (k) => c.num(d.usage[k])], ['Limite', (k) => limite(d.limits[k])], ['De onde vem', (k) => (Object.hasOwn(t.limitOverrides || {}, k) ? c.pill('Especial deste cliente') : 'Do plano')]])),
          c.section('Administrar',
            c.acao('mudarPlano', p, { planId: t.planId, trialEndsAt: t.trialEndsAt }, { planos: lista, atual: t.planId }), c.acao('limites', p, especiais), c.acao('anotar', p),
            t.status === 'active' ? '' : c.acao('reativar', p), t.status === 'suspended' ? '' : c.acao('suspender', p), t.status === 'cancelled' ? '' : c.acao('cancelar', p), c.acao('acessar', p)),
          c.section('Cobrança', c.kv([
            ['Fatura em aberto', c.money(b.openInvoiceAmountCents)], ['Vencimento', c.day(b.openInvoiceDueAt)], ['Dias de atraso', c.num(b.daysLate)], ['Troca de plano pendente', b.pendingPlan?.name], ['Cartão', b.card ? `${b.card.brand || 'Cartão'} final ${b.card.last4 || '—'}` : '—'], ['Pausada em', c.when(b.pausedAt)], ['Motivo da pausa', b.pausedReason],
          ]), b.paused ? c.acao('retomarCobranca', p) : c.acao('pausarCobranca', p),
          c.table(b.invoices, [
            ['Vencimento', 'dueAt', c.day], ['Tipo', 'kind', c.label(TIPO)], ['Plano', 'planName'], ['Valor', 'amountCents', c.money], ['Situação', (x) => (x.waivedAt ? c.lines(c.pill('Perdoada'), c.muted(x.waivedReason)) : c.status(FATURA)(x.status))], ['Meio', 'method', c.label(MEIO)], ['Paga em', 'paidAt', c.when], ['Erro do cartão', 'cardError'],
            ['Ação', (x) => (x.status === 'open' ? c.acao('perdoarFatura', { id: c.id, invoiceId: x.id }) : '—')],
          ], { empty: 'Nenhuma fatura.' })),
          c.section('Pessoas', c.table(d.members, [['Nome', (x) => c.lines(c.bold(x.name), c.muted(x.email))], ['Papel', 'role'], ['Ativo', 'active', c.yes], ['Último acesso', 'lastLogin', c.when], ['Ação', (x) => c.acao('encerrarSessoesCliente', { id: c.id, userId: x.userId })]])),
          c.section('Empresas', c.table(d.companies, [['Razão social', (x) => c.lines(x.legalName, c.muted(x.tradeName))], ['CNPJ', 'taxId'], ['Estado', 'uf'], ['Regime', 'taxRegime', c.label(REGIME)]])),
          c.section('Lojas', c.table(d.stores, [['Loja', 'name'], ['Criada', 'createdAt', c.day]])),
          c.section('Caixas', c.table(d.terminals, [['Caixa', 'name'], ['Onde roda', 'platform'], ['Série da NFC-e', 'nfceSeries'], ['Ativo', (x) => c.yes(x.status === 'active')], ['Último envio', 'lastSync', c.when], ['Eventos enviados', 'lastSeq', c.num]])),
          c.section('Histórico', c.table(d.events, [['Quando', 'createdAt', c.when], ['O que', 'kind', c.label(EVENTO)], ['Quem', 'adminName'], ['Detalhe', (x) => (x.kind === 'note' ? x.data?.note : x.data ? c.auto(x.data) : '—')]])),
          c.fold('Auditoria do próprio cliente (últimas 50)', c.table(d.audit, [['Quando', 'createdAt', c.when], ['Ação', 'action'], ['Detalhe', (x) => (x.data ? c.pre(x.data) : '—')]])),
          c.row(c.botao('Ver o que a equipe fez neste cliente', 'auditoria', { tenantId: t.id })),
        ];
      },
    },
    {
      id: 'cobranca', nome: 'Cobrança',
      async ver(c) {
        const n = Number(c.q.page) || 1;
        const r = await c.get('GET /admin/billing', {}, { filter: c.q.filter, q: c.q.q, limit: POR_PAGINA, offset: (n - 1) * POR_PAGINA });
        return [
          c.stats([['Faturas vencidas', c.num(r.overdue.count), r.overdue.count ? 'critical' : ''], ['Valor vencido', c.money(r.overdue.amountCents), r.overdue.amountCents ? 'critical' : '']]),
          c.filtros([['q', 'Buscar cliente'], ['filter', 'Mostrar', 'escolha', { opcoes: { overdue: 'Vencidas', open: 'Em aberto', paused: 'Cobrança pausada' }, nenhum: 'Todos' }]]),
          c.table(r.items, [
            ['Cliente', (x) => c.link(x.name, `cliente/${x.tenantId}`)], ['Plano', 'planName'], ['Cobrança', (x) => (x.paused ? c.pill('Pausada', 'warning') : c.status(COBRANCA)(x.state))], ['Pago até', 'paidUntil', c.day], ['Fatura em aberto', 'openInvoiceAmountCents', c.money], ['Vencimento', 'openInvoiceDueAt', c.day], ['Dias de atraso', 'daysLate', c.num],
          ]),
          n > 1 || r.items.length === POR_PAGINA ? c.paginas(n, r.items.length === POR_PAGINA ? n + 1 : n) : '',
        ];
      },
    },
    {
      id: 'pessoas', nome: 'Pessoas',
      async ver(c) {
        const busca = String(c.q.q || '').trim();
        const lista = busca.length >= 2 ? await c.get('GET /admin/users', {}, { q: busca }) : null;
        return [
          c.filtros([['q', 'Nome ou e-mail (pelo menos 2 letras)', 'texto', { req: true }]]),
          lista ? c.table(lista, [
            ['Pessoa', (x) => c.lines(c.bold(x.name), c.muted(x.email), x.staffRole && c.pill(`Equipe: ${PAPEL[x.staffRole] || x.staffRole}`))], ['Clientes', (x) => c.lines(...x.clients.map((k) => c.join(c.link(k.name, `cliente/${k.tenantId}`), c.status(SITUACAO)(k.status), k.active ? '' : c.muted('sem acesso'))))], ['Criada', 'createdAt', c.day],
            ['Ações', (x) => c.row(c.acao('encerrarSessoes', { userId: x.id }), c.acao('zerar2fa', { userId: x.id }))],
          ], { empty: 'Ninguém encontrado.' }) : c.text('Busque uma pessoa para ver em quais clientes ela está, encerrar sessões ou zerar a verificação em duas etapas.'),
        ];
      },
    },
    {
      id: 'planos', nome: 'Planos',
      async ver(c) {
        const lista = await c.get('GET /admin/plans');
        return [
          c.table(lista, [['Plano', (x) => c.lines(c.bold(x.name), c.muted(x.id), c.muted(x.description))], ['Preço', (x) => (x.priceCents === null ? 'Sob consulta' : c.money(x.priceCents))], ...Object.entries(RECURSOS).map(([k, l]) => [l, (x) => limite(x.limits[k])]), ['No site', 'public', c.yes], ['Aberto', 'active', c.yes], ['Clientes', 'tenants', c.num]]),
          ...lista.map((x) => c.acao('editarPlano', { id: x.id }, x, {}, { rotulo: `Editar ${x.name}` })),
          c.acao('criarPlano', {}, { public: true, active: true }),
        ];
      },
    },
    {
      id: 'avisos', nome: 'Avisos',
      async ver(c) {
        const [lista, todos] = await Promise.all([c.get('GET /admin/announcements'), c.get('GET /admin/plans')]);
        const nome = (id) => todos.find((p) => p.id === id)?.name || id;
        const acabou = (x) => x.endsAt && new Date(x.endsAt) <= new Date();
        return [
          c.acao('criarAviso', {}, {}, { planos: todos }),
          c.table(lista, [
            ['Aviso', (x) => c.lines(c.bold(x.title), x.body)], ['Importância', 'level', c.status(NIVEL)], ['Para quem', (x) => (x.planIds?.length ? x.planIds.map(nome).join(', ') : 'Todos')], ['Começa', 'startsAt', c.when], ['Termina', (x) => (acabou(x) ? c.lines(c.when(x.endsAt), c.pill('Encerrado')) : c.when(x.endsAt))],
            ['Ações', (x) => c.row(c.acao('editarAviso', { id: x.id }, x, { planos: todos }), acabou(x) ? '' : c.acao('encerrarAviso', { id: x.id }))],
          ]),
        ];
      },
    },
    {
      id: 'equipe', nome: 'Equipe',
      async ver(c) {
        const lista = await c.get('GET /admin/admins');
        return [
          c.table(lista, [
            ['Pessoa', (x) => c.lines(c.bold(x.name), c.muted(x.email))], ['Papel', 'role', c.label(PAPEL)], ['Ativa', 'active', c.yes], ['Duas etapas', (x) => (x.totpEnabled ? c.pill('Ligada', 'ok') : c.pill('Desligada', 'warning'))], ['Último acesso', 'lastLogin', c.when],
            ['Ações', (x) => c.row(c.acao('editarAdmin', { userId: x.userId }, x), c.acao('zerar2faAdmin', { userId: x.userId }))],
          ]),
          c.acao('criarAdmin'),
        ];
      },
    },
    {
      id: 'auditoria', nome: 'Auditoria',
      async ver(c) {
        const n = Number(c.q.page) || 1;
        const [r, equipe] = await Promise.all([c.get('GET /admin/audit', {}, { tenantId: c.q.tenantId, actorId: c.q.actorId, limit: POR_PAGINA, offset: (n - 1) * POR_PAGINA }), c.get('GET /admin/admins')]);
        const quem = (id) => equipe.find((x) => x.userId === id)?.name || id;
        return [
          c.filtros([['actorId', 'Quem fez', 'escolha', { opcoes: equipe.map((x) => [x.userId, x.name]), nenhum: 'Todos' }], ['tenantId', 'Código do cliente']]),
          c.acao('conferirAuditoria'),
          c.table(r.items, [['Nº', 'seq'], ['Quando', 'createdAt', c.when], ['Ação', 'action'], ['Quem', (x) => quem(x.actorId)], ['Cliente', (x) => (x.tenantId ? c.link('Abrir', `cliente/${x.tenantId}`) : '—')], ['Alvo', 'target'], ['Detalhe', (x) => (x.data ? c.fold('Ver', c.pre(x.data)) : '—')]]),
          c.paginas(n, Math.ceil(r.total / POR_PAGINA), r.total),
        ];
      },
    },
    {
      id: 'fiscal', nome: 'Cobertura fiscal',
      async ver(c) {
        const r = await c.get('GET /admin/fiscal-coverage');
        const regimes = r.rows[0]?.cells.map((x) => x.regime) || [];
        return [
          c.stats([['Combinações prontas', `${c.num(r.complete)} de ${c.num(r.total)}`, r.complete === r.total ? 'ok' : 'warning']]),
          c.table(r.rows, [['Estado', 'uf', c.bold], ['ICMS', (x) => (x.rate === null ? 'Falta confirmar' : `${String(x.rate).replace('.', ',')}%`)], ...regimes.map((g, i) => [REGIME[g] || g, (x) => (x.cells[i].complete ? c.pill('Pronto', 'ok') : c.lines(c.pill('Falta', 'warning'), c.muted(x.cells[i].pending.join('; '))))]), ['Lei', 'law']]),
        ];
      },
    },
    {
      id: 'sistema', nome: 'Sistema',
      async ver(c) {
        const s = await c.get('GET /admin/system');
        const minimas = Object.entries(s.config.minimumClientVersions || {}).map(([k, v]) => `${k} ${v}`).join(', ');
        return [
          c.stats([['Versão', s.api.version, '', String(s.api.commit).slice(0, 7)], ['No ar há', `${c.num(Math.floor(s.uptimeSeconds / 3600))} h`], ['Memória', `${c.num(s.memoryMb.rss)} MB`], ['Banco', s.database.size]]),
          c.kv([['Node', s.node], ['Banco de dados', s.database.version], ['Duas etapas obrigatória na equipe', c.yes(s.config.requireTotp)], ['Acesso de suporte dura', `${c.num(s.config.supportSessionMinutes)} minutos`], ['Versões mínimas dos aplicativos', minimas || 'Nenhuma exigida']]),
          c.section('Maiores tabelas', c.table(s.tables, [['Tabela', 'name'], ['Linhas', 'rows', c.num], ['Tamanho', 'size']])),
          c.fold('Mudanças aplicadas no banco', c.table(s.migrations, [['Nome', 'name'], ['Quando', 'applied_at', c.when]])),
        ];
      },
    },
  ],
  acoes: {
    criarCliente: {
      chamada: 'POST /admin/tenants', rotulo: 'Novo cliente', feito: 'Cliente criado.', depois: (r) => `cliente/${r.id}`,
      campos: [['businessName', 'Nome do negócio', 'texto', { req: true, max: 120 }], ['ownerName', 'Nome do dono', 'texto', { req: true, max: 120 }], ['ownerEmail', 'E-mail do dono', 'email', { req: true }], ['password', 'Senha inicial', 'senha', { req: true }],
        ['planId', 'Plano', 'escolha', { req: true, opcoes: planos, padrao: 'gratis' }], ['trialEndsAt', 'Teste até', 'fimdodia', { dica: 'Vazio entra direto no plano.' }], ['uf', 'Estado', 'escolha', { opcoes: UF }]],
    },
    mudarPlano: { chamada: 'POST /admin/tenants/:id/plan', rotulo: 'Mudar plano ou teste', campos: [['planId', 'Plano', 'escolha', { req: true, opcoes: planos }], ['trialEndsAt', 'Em teste até', 'fimdodia', { nulo: true, dica: 'Vazio: sem teste.' }], motivo] },
    limites: {
      chamada: 'POST /admin/tenants/:id/limits', rotulo: 'Limites especiais', aviso: 'Vazio usa o limite do plano. Escreva "sem limite" para liberar.',
      campos: [...Object.entries(RECURSOS).map(([k, l]) => [k, l]), motivo],
      corpo: ({ reason, ...b }) => ({
        reason,
        overrides: Object.fromEntries(Object.entries(b).map(([k, v]) => {
          if (/^sem/i.test(v)) return [k, null];
          const n = v.replace(/\./g, '');
          if (!/^\d+$/.test(n)) throw new Error(`Campo "${RECURSOS[k]}": use um número ou "sem limite".`);
          return [k, Number(n)];
        })),
      }),
    },
    anotar: { chamada: 'POST /admin/tenants/:id/notes', rotulo: 'Anotar na ficha', campos: [['note', 'Anotação', 'area', { req: true, max: 2000 }]] },
    suspender: { chamada: 'POST /admin/tenants/:id/suspend', rotulo: 'Suspender', perigo: true, aviso: 'Todas as sessões caem na hora. Vendas feitas sem internet continuam sendo recebidas.', campos: [motivo] },
    reativar: { chamada: 'POST /admin/tenants/:id/reactivate', rotulo: 'Reativar', campos: [motivo] },
    cancelar: { chamada: 'POST /admin/tenants/:id/cancel', rotulo: 'Cancelar a conta', perigo: true, sensivel: true, aviso: 'Todas as sessões caem na hora e, depois do prazo da LGPD (90 dias, se não foi mudado), os dados são excluídos para sempre. Reativar antes disso desfaz.', campos: [motivo] },
    acessar: {
      chamada: 'POST /admin/tenants/:id/impersonate', rotulo: 'Acesso de suporte', botao: 'Gerar acesso', sensivel: true, aviso: 'Gera um acesso curto ao sistema do cliente, como o dono da conta. O cliente vê esse acesso na auditoria dele.', feito: 'Acesso gerado.',
      campos: [motivo, ['readOnly', 'Somente leitura', 'sim', { padrao: true }]],
      mostrar: (r, ui) => ui.card(ui.text(`Vale por ${Math.round(r.expiresIn / 60)} minutos${r.readOnly ? ', somente leitura' : ', com permissão para alterar'}.`), ui.ext(`https://www.bipae.com.br/app/suporte#token=${encodeURIComponent(r.accessToken)}&exp=${Date.now() + r.expiresIn * 1000}`, `Abrir ${r.tenantName}`)),
    },
    encerrarSessoesCliente: { chamada: 'POST /admin/tenants/:id/users/:userId/revoke-sessions', rotulo: 'Encerrar sessões', perigo: true, semCorpo: true, feito: 'Sessões encerradas neste cliente.' },
    pausarCobranca: { chamada: 'POST /admin/tenants/:id/billing/pause', rotulo: 'Pausar a cobrança', aviso: 'Sem faturas novas, sem cobrança no cartão e sem bloqueio por atraso.', campos: [motivo] },
    retomarCobranca: { chamada: 'POST /admin/tenants/:id/billing/resume', rotulo: 'Retomar a cobrança', aviso: 'Uma fatura já vencida passa a vencer hoje.', semCorpo: true },
    perdoarFatura: { chamada: 'POST /admin/tenants/:id/billing/invoices/:invoiceId/waive', rotulo: 'Perdoar', perigo: true, sensivel: true, aviso: 'A fatura é cancelada e o período conta como pago.', feito: 'Fatura perdoada.', campos: [motivo] },
    encerrarSessoes: { chamada: 'POST /admin/users/:userId/revoke-sessions', rotulo: 'Encerrar sessões', perigo: true, semCorpo: true, feito: 'Sessões encerradas em todos os clientes.' },
    zerar2fa: { chamada: 'POST /admin/users/:userId/reset-totp', rotulo: 'Zerar duas etapas', perigo: true, sensivel: true, semCorpo: true, aviso: 'Para quem perdeu o celular. As sessões abertas também caem.' },
    criarPlano: { chamada: 'POST /admin/plans', rotulo: 'Novo plano', campos: [['id', 'Código (letras minúsculas, números e hífen)', 'texto', { req: true, max: 30 }], ...plano] },
    editarPlano: { chamada: 'PUT /admin/plans/:id', rotulo: 'Editar', aviso: 'Preço e limites mudam para todos os clientes do plano.', campos: plano },
    criarAviso: { chamada: 'POST /admin/announcements', rotulo: 'Novo aviso', botao: 'Publicar', campos: aviso },
    editarAviso: { chamada: 'PUT /admin/announcements/:id', rotulo: 'Editar', campos: aviso },
    encerrarAviso: { chamada: 'POST /admin/announcements/:id/end', rotulo: 'Encerrar', semCorpo: true, feito: 'Aviso encerrado.' },
    criarAdmin: { chamada: 'POST /admin/admins', rotulo: 'Dar acesso à equipe', sensivel: true, aviso: 'A pessoa precisa já ter uma conta no Bipaê.', campos: [['email', 'E-mail', 'email', { req: true }], ['role', 'Papel', 'escolha', { req: true, opcoes: PAPEL }]] },
    editarAdmin: { chamada: 'PATCH /admin/admins/:userId', rotulo: 'Mudar acesso', sensivel: true, campos: [['role', 'Papel', 'escolha', { req: true, opcoes: PAPEL }], ['active', 'Com acesso', 'sim']] },
    zerar2faAdmin: { chamada: 'POST /admin/admins/:userId/reset-totp', rotulo: 'Zerar duas etapas', perigo: true, sensivel: true, semCorpo: true, aviso: 'A pessoa configura de novo no próximo acesso.' },
    conferirAuditoria: {
      chamada: 'GET /admin/audit/verify', rotulo: 'Conferir se a auditoria está intacta', feito: 'Conferência feita.', tempo: 60_000,
      mostrar: (r, ui) => (r.valid ? ui.notice(`Tudo certo: ${ui.plural(r.entries, 'registro', 'registros')} sem alteração.`, 'ok') : ui.notice(`Atenção: o registro ${r.brokenAt} foi alterado ou falta algum antes dele.`, 'critical')),
    },
  },
};
