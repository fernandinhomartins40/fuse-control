const PAPEL = { operator: 'Operador', admin: 'Administrador', super_admin: 'Superadmin' };
const SITUACAO = { active: ['Ativa', 'ok'], trial: ['Em teste', 'warning'], inactive: 'Inativa', blocked: ['Bloqueada', 'critical'], suspended: ['Suspensa', 'critical'] };
const ASSINATURA = { active: ['Em dia', 'ok'], trialing: ['Em teste', 'warning'], past_due: ['Atrasada', 'critical'], unpaid: ['Não paga', 'critical'], pending: ['Aguardando pagamento', 'warning'], canceled: 'Cancelada' };
const EXTRAS = { advancedReports: 'Relatórios avançados', accountSplitting: 'Divisão de contas', apiAccess: 'Acesso à API', prioritySupport: 'Suporte prioritário' };

// Recursos e limites ficam no TagFlow como texto JSON; aqui viram campos comuns.
const abrir = (v) => { try { return JSON.parse(v); } catch { return null; } };
const itens = (v) => { const x = abrir(v); return Array.isArray(x) ? x : typeof v === 'string' && !x ? v.split(/\n|,/).map((s) => s.trim()).filter(Boolean) : []; };
const limites = (v) => { const x = abrir(v) || {}; return { maxBranches: x.maxBranches ?? 1, maxUsers: x.maxUsers ?? 2, maxCustomers: x.maxCustomers ?? 100, maxBookingsPerMonth: x.maxBookingsPerMonth ?? x.maxBookings ?? 10, extras: Object.keys(EXTRAS).filter((k) => x.features?.[k]) }; };
const planoNaTela = (p) => ({ ...p, priceMonthly: Number(p.priceMonthly), features: itens(p.features), tools: itens(p.tools), ...limites(p.limits) });
const planoNoApp = ({ maxBranches, maxUsers, maxCustomers, maxBookingsPerMonth, extras, features, tools, priceMonthly, ...b }) => ({
  ...b, priceMonthly: priceMonthly.toFixed(2), features: features?.length ? JSON.stringify(features) : '', tools: tools?.length ? JSON.stringify(tools) : '',
  limits: JSON.stringify({ maxBranches, maxUsers, maxCustomers, maxBookingsPerMonth, features: Object.fromEntries(Object.keys(EXTRAS).map((k) => [k, extras.includes(k)])) }),
});

const empresa = [
  ['name', 'Nome', 'texto', { req: true }], ['cnpj', 'CNPJ', 'texto', { req: true }], ['plan', 'Plano', 'escolha', { req: true, opcoes: (d) => d.planos.map((p) => p.name) }],
  ['status', 'Situação', 'escolha', { req: true, padrao: 'active', opcoes: SITUACAO }], ['domain', 'Domínio', 'texto', { vazio: true }], ['theme', 'Tema', 'texto', { vazio: true }], ['logoUrl', 'Endereço do logo', 'texto', { vazio: true, largo: true }],
];
const usuario = [
  ['name', 'Nome', 'texto', { req: true }], ['email', 'E-mail', 'email', { req: true }], ['role', 'Papel', 'escolha', { req: true, opcoes: PAPEL, padrao: 'operator' }],
  ['companyId', 'Empresa', 'escolha', { req: true, opcoes: (d) => d.empresas.map((e) => [e.id, e.name]) }], ['active', 'Ativo', 'sim', { padrao: true }],
];
const plano = [
  ['name', 'Nome', 'texto', { req: true }], ['priceMonthly', 'Preço por mês (R$)', 'reais', { req: true }], ['currency', 'Moeda', 'texto', { padrao: 'brl', req: true }], ['stripePriceId', 'Preço no Stripe (código)', 'texto', { vazio: true }],
  ['maxBranches', 'Filiais', 'int', { req: true, padrao: 1 }], ['maxUsers', 'Usuários', 'int', { req: true, padrao: 2 }], ['maxCustomers', 'Clientes', 'int', { req: true, padrao: 100 }], ['maxBookingsPerMonth', 'Reservas por mês', 'int', { req: true, padrao: 10 }],
  ['extras', 'Incluído no plano', 'varios', { opcoes: EXTRAS }], ['features', 'Recursos mostrados (um por linha)', 'lista'], ['tools', 'Ferramentas extras (uma por linha)', 'lista'], ['description', 'Descrição', 'area', { vazio: true }], ['active', 'Plano ativo', 'sim', { padrao: true }],
];

module.exports = {
  id: 'tagflow',
  raiz: '/internal',
  paginas: [
    {
      id: '', nome: 'Empresas',
      async ver(c) {
        const [e, p] = await Promise.all([c.get('GET /superadmin/companies'), c.get('GET /superadmin/plans')]);
        const busca = String(c.q.busca || '').toLowerCase();
        const lista = e.data.filter((x) => !busca || `${x.name} ${x.cnpj} ${x.plan} ${x.status} ${x.domain || ''}`.toLowerCase().includes(busca));
        return [
          c.stats([['Empresas', c.num(e.meta.total)], ['Ativas', c.num(e.data.filter((x) => x.status === 'active').length)], ['Com assinatura em dia', c.num(e.data.filter((x) => x.subscription?.status === 'active').length)]]),
          c.filtros([['busca', 'Buscar por nome, CNPJ, plano ou domínio']]),
          c.table(lista, [
            ['Empresa', (x) => c.lines(c.link(x.name, `empresa/${x.id}`), c.muted(x.cnpj))], ['Plano', 'plan'], ['Situação', 'status', c.status(SITUACAO)],
            ['Assinatura', (x) => c.status(ASSINATURA)(x.subscription?.status)], ['Vence', 'subscription.currentPeriodEnd', c.day], ['Domínio', 'domain'], ['Criada', 'createdAt', c.day],
          ]),
          c.acao('criarEmpresa', {}, {}, { planos: p.data }),
        ];
      },
    },
    {
      id: 'empresa', nome: 'Empresa', menu: '', oculta: true,
      async ver(c) {
        const [e, p, u] = await Promise.all([c.get('GET /superadmin/companies'), c.get('GET /superadmin/plans'), c.get('GET /superadmin/users', {}, { companyId: c.id })]);
        const x = e.data.find((y) => y.id === c.id);
        if (!x) return c.notice('Empresa não encontrada.', 'critical');
        c.titulo(x.name, x.cnpj, [c.url(''), 'Empresas']);
        const s = x.subscription;
        const dados = { planos: p.data };
        return [
          c.acao('editarEmpresa', { id: x.id }, x, dados, { aberto: true }),
          c.section('Assinatura', c.kv([
            ['Situação', c.status(ASSINATURA)(s?.status)], ['Plano cobrado', x.planDetails?.name], ['Preço por mês', c.reais(x.planDetails?.priceMonthly)], ['Vence', c.day(s?.currentPeriodEnd)], ['Cancela no fim do período', c.yes(s?.cancelAtPeriodEnd)],
            ['Cliente no Stripe', s?.stripeCustomerId], ['Assinatura no Stripe', s?.stripeSubscriptionId],
          ]), c.acao('cobrar', { id: x.id }, {}, dados)),
          c.section('Usuários', c.table(u.data, [['Nome', 'name'], ['E-mail', 'email'], ['Papel', 'role', c.label(PAPEL)], ['Ativo', 'active', c.yes]]), c.row(c.botao('Administrar usuários desta empresa', 'usuarios', { companyId: x.id }))),
          c.section('Excluir', c.acao('excluirEmpresa', { id: x.id })),
        ];
      },
    },
    {
      id: 'usuarios', nome: 'Usuários',
      async ver(c) {
        const [u, e] = await Promise.all([c.get('GET /superadmin/users', {}, { companyId: c.q.companyId, search: c.q.search }), c.get('GET /superadmin/companies')]);
        const nome = new Map(e.data.map((x) => [x.id, x.name]));
        const dados = { empresas: e.data };
        return [
          c.filtros([['search', 'Buscar por nome ou e-mail'], ['companyId', 'Empresa', 'escolha', { opcoes: e.data.map((x) => [x.id, x.name]), nenhum: 'Todas' }]]),
          c.acao('criarUsuario', {}, { companyId: c.q.companyId, active: true }, dados),
          c.table(u.data, [
            ['Usuário', (x) => c.lines(c.bold(x.name), c.muted(x.email))], ['Papel', 'role', c.label(PAPEL)], ['Empresa', (x) => (nome.has(x.companyId) ? c.link(nome.get(x.companyId), `empresa/${x.companyId}`) : '—')], ['Situação', (x) => (x.active ? c.pill('Ativo', 'ok') : c.pill('Desativado', 'critical'))], ['Criado', 'createdAt', c.day],
            ['Ações', (x) => c.row(c.acao('editarUsuario', { id: x.id }, x, dados), c.acao('trocarSenha', { id: x.id }), c.acao('excluirUsuario', { id: x.id }))],
          ]),
        ];
      },
    },
    {
      id: 'planos', nome: 'Planos',
      async ver(c) {
        const p = (await c.get('GET /superadmin/plans')).data;
        return [
          c.table(p, [
            ['Plano', (x) => c.lines(c.bold(x.name), c.muted(x.description))], ['Preço por mês', 'priceMonthly', c.reais],
            ['Limites', (x) => { const l = limites(x.limits); return c.lines(`${c.num(l.maxBranches)} filiais, ${c.num(l.maxUsers)} usuários`, `${c.num(l.maxCustomers)} clientes, ${c.num(l.maxBookingsPerMonth)} reservas por mês`, c.muted(l.extras.map((k) => EXTRAS[k]).join(', '))); }],
            ['Stripe', 'stripePriceId'], ['Ativo', 'active', c.yes], ['Ações', (x) => c.row(c.acao('editarPlano', { id: x.id }, planoNaTela(x)), c.acao('excluirPlano', { id: x.id }))],
          ]),
          c.acao('criarPlano', {}, { active: true }),
        ];
      },
    },
  ],
  acoes: {
    criarEmpresa: { chamada: 'POST /superadmin/companies', rotulo: 'Nova empresa', campos: empresa, depois: (r) => `empresa/${r.id}` },
    editarEmpresa: { chamada: 'PUT /superadmin/companies/:id', rotulo: 'Dados da empresa', campos: empresa },
    excluirEmpresa: { chamada: 'DELETE /superadmin/companies/:id', rotulo: 'Excluir empresa', perigo: true, sensivel: true, aviso: 'Não tem volta. A assinatura no Stripe não é cancelada por aqui.', depois: () => '' },
    cobrar: {
      chamada: 'POST /superadmin/companies/:id/checkout', rotulo: 'Gerar link de pagamento', botao: 'Gerar link', sensivel: true, feito: 'Link de pagamento criado. Envie para a empresa.',
      campos: [['planId', 'Plano', 'escolha', { req: true, opcoes: (d) => d.planos.filter((p) => p.stripePriceId).map((p) => [p.id, p.name]), dica: 'Só aparecem planos com preço cadastrado no Stripe.' }]],
      mostrar: (r, ui) => ui.card(ui.html(`<label>Link de pagamento<input readonly value="${ui.esc(r.url)}"></label>`)),
    },
    criarUsuario: { chamada: 'POST /superadmin/users', rotulo: 'Novo usuário', campos: [...usuario, ['password', 'Senha inicial (6 ou mais caracteres)', 'senha', { req: true }]] },
    editarUsuario: { chamada: 'PUT /superadmin/users/:id', rotulo: 'Editar', campos: usuario },
    trocarSenha: { chamada: 'POST /superadmin/users/:id/reset-password', rotulo: 'Trocar senha', sensivel: true, feito: 'Senha trocada.', campos: [['password', 'Nova senha (6 ou mais caracteres)', 'senha', { req: true }]] },
    excluirUsuario: { chamada: 'DELETE /superadmin/users/:id', rotulo: 'Excluir', perigo: true, sensivel: true },
    criarPlano: { chamada: 'POST /superadmin/plans', rotulo: 'Novo plano', campos: plano, corpo: planoNoApp },
    editarPlano: { chamada: 'PUT /superadmin/plans/:id', rotulo: 'Editar', campos: plano, corpo: planoNoApp },
    excluirPlano: { chamada: 'DELETE /superadmin/plans/:id', rotulo: 'Excluir', perigo: true, sensivel: true },
  },
};
