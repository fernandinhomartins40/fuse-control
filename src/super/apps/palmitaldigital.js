const PAPEL = { USER: 'Usuário', BUSINESS_OWNER: 'Dono de empresa', JOURNALIST: 'Jornalista', DRIVER: 'Motorista', RESTAURANT_OWNER: 'Dono de restaurante', ADMIN: 'Administrador' };
const PEDIDO = { PENDING: ['Aguardando', 'warning'], APPROVED: ['Aprovado', 'ok'], REJECTED: ['Recusado', 'critical'] };
const FILTRO = ['verified', 'Situação', 'escolha', { opcoes: { false: 'Aguardando', true: 'Verificadas' }, nenhum: 'Todas' }];

const pessoa = (c, u) => (u ? c.lines(u.profile?.displayName || 'Sem nome', c.muted(u.email)) : '—');
const selo = (c, v) => (v ? c.pill('Verificado', 'ok') : c.pill('Aguardando', 'warning'));
const verificar = (c, acao) => ['Ação', (x) => c.acao(acao, { id: x.id, verified: !x.isVerified }, {}, {}, { rotulo: x.isVerified ? 'Tirar verificação' : 'Verificar' })];
const corpoVerificar = (b, p) => ({ verified: p.verified });

module.exports = {
  id: 'palmitaldigital',
  raiz: '/internal',
  paginas: [
    {
      id: '', nome: 'Visão geral',
      async ver(c) {
        const d = await c.get('GET /admin/dashboard');
        const fila = (n) => [c.num(n), n ? 'warning' : ''];
        return [
          c.stats([['Usuários', c.num(d.totalUsers)], ['Empresas', c.num(d.totalCompanies)], ['Restaurantes', c.num(d.totalRestaurants)], ['Denúncias abertas', ...fila(d.openReports)]]),
          c.section(`Aguardando você: ${c.num(d.totalPending)}`, c.stats([
            [c.link('Empresas', 'empresas', { verified: 'false' }), ...fila(d.pendingCompanies)], [c.link('Restaurantes', 'restaurantes', { verified: 'false' }), ...fila(d.pendingRestaurants)], [c.link('Motoristas', 'motoristas', { verified: 'false' }), ...fila(d.pendingDrivers)],
            [c.link('Jornalistas', 'jornalistas', { status: 'PENDING' }), ...fila(d.pendingJournalists)], [c.link('Notícias', 'noticias'), ...fila(d.pendingArticles)],
          ])),
        ];
      },
    },
    {
      id: 'usuarios', nome: 'Usuários',
      async ver(c) {
        const lista = await c.get('GET /admin/users', {}, { q: c.q.q, role: c.q.role });
        return [
          c.filtros([['q', 'Buscar por nome ou e-mail'], ['role', 'Papel', 'escolha', { opcoes: PAPEL, nenhum: 'Todos' }]]),
          c.table(lista, [
            ['Usuário', (x) => pessoa(c, x)], ['Cidade', 'profile.city'], ['Papel', 'role', c.label(PAPEL)], ['Situação', (x) => (x.isActive ? c.pill('Ativo', 'ok') : c.pill('Bloqueado', 'critical'))], ['Criado', 'createdAt', c.day],
            ['Ações', (x) => c.row(c.acao('papel', { id: x.id }, x), c.acao('ativar', { id: x.id }, {}, {}, { rotulo: x.isActive ? 'Bloquear' : 'Desbloquear' }))],
          ]),
          lista.length === 50 ? c.text('Mostrando os 50 mais recentes. Use a busca para achar os outros.') : '',
        ];
      },
    },
    {
      id: 'empresas', nome: 'Empresas',
      async ver(c) {
        const lista = await c.get('GET /admin/companies', {}, { verified: c.q.verified });
        return [c.filtros([FILTRO]), c.table(lista, [['Empresa', (x) => c.lines(c.bold(x.name), c.muted(x.category))], ['Dono', (x) => pessoa(c, x.owner)], ['Cidade', 'city'], ['Telefone', (x) => x.whatsapp || x.phone], ['Produtos', '_count.products', c.num], ['Pedidos', '_count.orders', c.num], ['Situação', (x) => selo(c, x.isVerified)], ['Criada', 'createdAt', c.day], verificar(c, 'verificarEmpresa')])];
      },
    },
    {
      id: 'restaurantes', nome: 'Restaurantes',
      async ver(c) {
        const lista = await c.get('GET /admin/restaurants', {}, { verified: c.q.verified });
        return [c.filtros([FILTRO]), c.table(lista, [['Restaurante', (x) => c.lines(c.bold(x.name), c.muted(x.cuisine))], ['Dono', (x) => pessoa(c, x.owner)], ['Cidade', 'city'], ['Telefone', 'phone'], ['Pratos', '_count.menu', c.num], ['Pedidos', '_count.orders', c.num], ['Entrega', 'deliveryFee', c.reais], ['Situação', (x) => selo(c, x.isVerified)], ['Criado', 'createdAt', c.day], verificar(c, 'verificarRestaurante')])];
      },
    },
    {
      id: 'motoristas', nome: 'Motoristas',
      async ver(c) {
        const [lista, tarifa] = await Promise.all([c.get('GET /admin/drivers', {}, { verified: c.q.verified }), c.get('GET /admin/ride-fare')]);
        const numeros = tarifa.active && { baseFare: Number(tarifa.active.baseFare), perKm: Number(tarifa.active.perKm), minFare: Number(tarifa.active.minFare) };
        return [
          c.filtros([FILTRO]),
          c.table(lista, [['Motorista', (x) => pessoa(c, x.user)], ['Veículo', (x) => c.lines([x.vehicleModel, x.vehicleColor, x.vehicleYear].filter(Boolean).join(', '), c.muted(x.licensePlate))], ['Documento', (x) => c.ext(x.documentUrl, 'Abrir')], ['Nota', (x) => `${c.num(x.ratingAvg)} (${c.num(x.ratingCount)})`], ['Corridas', '_count.rides', c.num], ['Situação', (x) => selo(c, x.isVerified)], verificar(c, 'verificarMotorista')]),
          c.section('Tarifa das corridas', c.acao('tarifa', {}, numeros || {}, {}, { aberto: true, semTitulo: true }),
            c.table(tarifa.history, [['Desde', 'createdAt', c.when], ['Bandeirada', 'baseFare', c.reais], ['Por km', 'perKm', c.reais], ['Mínima', 'minFare', c.reais], ['Em uso', 'isActive', c.yes]])),
        ];
      },
    },
    {
      id: 'jornalistas', nome: 'Jornalistas',
      async ver(c) {
        const lista = await c.get('GET /admin/journalist-applications', {}, { status: c.q.status });
        return [
          c.filtros([['status', 'Situação', 'escolha', { opcoes: PEDIDO, nenhum: 'Todas' }]]),
          c.table(lista, [['Pessoa', (x) => pessoa(c, x.user)], ['Sobre', (x) => c.lines(x.bio, c.muted(x.reason))], ['Portfólio', (x) => c.ext(x.portfolio, 'Abrir')], ['Situação', 'status', c.status(PEDIDO)], ['Observação', 'notes'], ['Pedido em', 'createdAt', c.day], ['Ação', (x) => c.acao('avaliarJornalista', { id: x.id }, x.status === 'PENDING' ? {} : x)]]),
        ];
      },
    },
    {
      id: 'noticias', nome: 'Notícias',
      async ver(c) {
        const [lista, cats] = await Promise.all([c.get('GET /admin/articles/pending'), c.get('GET /admin/news-categories')]);
        return [
          c.section('Aguardando revisão', lista.length ? lista.map((x) => c.card(c.html(`<h3>${c.esc(x.title)}</h3>`), c.text(`${x.author?.profile?.displayName || 'Sem nome'}, ${x.category?.name || 'sem categoria'}, ${c.when(x.createdAt)}`), x.excerpt ? c.text(x.excerpt, '') : '', c.fold('Ler a notícia', c.pre(x.body)), c.acao('avaliarNoticia', { id: x.id }))) : c.text('Nenhuma notícia para revisar.')),
          c.section('Categorias', c.table(cats, [['Nome', 'name'], ['Endereço', 'slug'], ['Cor', 'color']]), c.acao('criarCategoria')),
        ];
      },
    },
    {
      id: 'creditos', nome: 'Créditos',
      async ver(c) {
        const r = await c.get('GET /admin/credit-plans');
        return [
          r.message ? c.notice(r.message) : '',
          c.section('Pacotes de créditos', c.table(r.plans, [['Pacote', (x) => c.lines(c.bold(x.name), c.muted(x.description))], ['Créditos', 'credits', c.num], ['Preço', 'price', c.reais]])),
          c.section('Assinaturas', c.table(r.subscriptions, [['Assinatura', (x) => c.lines(c.bold(x.name), c.muted(x.description))], ['Preço por mês', 'price', c.reais]])),
        ];
      },
    },
  ],
  acoes: {
    papel: { chamada: 'PATCH /admin/users/:id/role', rotulo: 'Mudar papel', sensivel: true, campos: [['role', 'Papel', 'escolha', { req: true, opcoes: PAPEL }]] },
    ativar: { chamada: 'PATCH /admin/users/:id/toggle-active', rotulo: 'Bloquear', perigo: true, aviso: 'Bloquear encerra todas as sessões da pessoa.' },
    verificarEmpresa: { chamada: 'PATCH /admin/companies/:id/verify', rotulo: 'Verificar', corpo: corpoVerificar },
    verificarRestaurante: { chamada: 'PATCH /admin/restaurants/:id/verify', rotulo: 'Verificar', corpo: corpoVerificar },
    verificarMotorista: { chamada: 'PATCH /admin/drivers/:id/verify', rotulo: 'Verificar', corpo: corpoVerificar },
    tarifa: { chamada: 'PATCH /admin/ride-fare', rotulo: 'Mudar tarifa', campos: [['baseFare', 'Bandeirada (R$)', 'reais', { req: true }], ['perKm', 'Por km (R$)', 'reais', { req: true }], ['minFare', 'Corrida mínima (R$)', 'reais', { req: true }]] },
    avaliarJornalista: { chamada: 'PATCH /admin/journalist-applications/:id/review', rotulo: 'Avaliar', campos: [['status', 'Decisão', 'escolha', { req: true, opcoes: { APPROVED: 'Aprovar', REJECTED: 'Recusar' } }], ['notes', 'Observação', 'area']] },
    avaliarNoticia: { chamada: 'PATCH /admin/articles/:id/review', rotulo: 'Decidir', campos: [['status', 'Decisão', 'escolha', { req: true, opcoes: { PUBLISHED: 'Publicar', REJECTED: 'Recusar' } }], ['isFeatured', 'Destacar na capa', 'sim']] },
    criarCategoria: { chamada: 'POST /admin/news-categories', rotulo: 'Nova categoria', campos: [['name', 'Nome', 'texto', { req: true }], ['slug', 'Endereço (letras minúsculas e hífen)', 'texto', { req: true }], ['color', 'Cor (ex.: #1f7dff)', 'texto', { req: true }]] },
  },
};
