const UF = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];
const PORTE = { P: 'Pequeno', M: 'Médio', G: 'Grande', XG: 'Muito grande' };
const AMBITO = { NATIONAL: 'Nacional', STATE: 'Estadual', MUNICIPAL: 'Municipal' };
const TIPO = { REGULAR: 'Comum', CARNIVAL: 'Carnaval', NEW_YEAR: 'Ano-novo' };

const evento = [
  ['name', 'Nome', 'texto', { req: true, largo: true }], ['city', 'Cidade', 'texto', { req: true }], ['state', 'Estado', 'escolha', { req: true, opcoes: UF }], ['lat', 'Latitude', 'dec', { req: true }], ['lng', 'Longitude', 'dec', { req: true }],
  ['startDate', 'Começa', 'data', { req: true }], ['endDate', 'Termina', 'data', { req: true }], ['size', 'Porte', 'escolha', { req: true, opcoes: PORTE }], ['radiusKm', 'Raio de efeito (km)', 'dec', { req: true, padrao: 5 }], ['source', 'Fonte', 'texto', { req: true, padrao: 'manual' }], ['verified', 'Conferido', 'sim'],
];
const feriado = [
  ['name', 'Nome', 'texto', { req: true, largo: true }], ['date', 'Data', 'data', { req: true }], ['scope', 'Âmbito', 'escolha', { req: true, opcoes: AMBITO }], ['state', 'Estado', 'escolha', { nulo: true, opcoes: UF, nenhum: 'Nenhum (nacional)' }], ['ibgeCode', 'Código IBGE da cidade', 'texto', { nulo: true, dica: 'Só para feriado municipal.' }],
  ['kind', 'Tipo', 'escolha', { req: true, opcoes: TIPO, padrao: 'REGULAR' }], ['isBridge', 'É emenda', 'sim'],
];
const ferias = [['state', 'Estado', 'escolha', { req: true, opcoes: UF }], ['startDate', 'Começa', 'data', { req: true }], ['endDate', 'Termina', 'data', { req: true }], ['year', 'Ano letivo', 'int', { req: true }]];
const acoesDe = (c, editar, excluir) => ['Ações', (x) => c.row(c.acao(editar, { id: x.id }, x), c.acao(excluir, { id: x.id }))];

module.exports = {
  id: 'precisari',
  raiz: '/internal',
  paginas: [
    {
      id: '', nome: 'Eventos',
      async ver(c) {
        const lista = await c.get('GET /admin/events', {}, { city: c.q.city, state: c.q.state, from: c.q.from, to: c.q.to, verified: c.q.verified });
        return [
          c.filtros([['city', 'Cidade'], ['state', 'Estado', 'escolha', { opcoes: UF, nenhum: 'Todos' }], ['from', 'De', 'data'], ['to', 'Até', 'data'], ['verified', 'Conferido', 'escolha', { opcoes: { true: 'Sim', false: 'Não' }, nenhum: 'Todos' }]]),
          c.acao('criarEvento', {}, { verified: true }),
          c.table(lista, [['Evento', (x) => c.lines(c.bold(x.name), c.muted(`${x.city}, ${x.state}`))], ['Período', (x) => `${c.day(x.startDate)} a ${c.day(x.endDate)}`], ['Porte', 'size', c.label(PORTE)], ['Raio', (x) => `${c.num(x.radiusKm)} km`], ['Fonte', 'source'], ['Conferido', 'verified', c.yes], acoesDe(c, 'editarEvento', 'excluirEvento')]),
        ];
      },
    },
    {
      id: 'feriados', nome: 'Feriados',
      async ver(c) {
        const lista = await c.get('GET /admin/holidays', {}, { state: c.q.state, year: c.q.year, scope: c.q.scope });
        return [
          c.filtros([['year', 'Ano', 'int'], ['state', 'Estado', 'escolha', { opcoes: UF, nenhum: 'Todos' }], ['scope', 'Âmbito', 'escolha', { opcoes: AMBITO, nenhum: 'Todos' }]]),
          c.acao('criarFeriado'),
          c.table(lista, [['Data', 'date', c.day], ['Feriado', 'name', c.bold], ['Âmbito', 'scope', c.label(AMBITO)], ['Estado', 'state'], ['Cidade (IBGE)', 'ibgeCode'], ['Tipo', 'kind', c.label(TIPO)], ['Emenda', 'isBridge', c.yes], acoesDe(c, 'editarFeriado', 'excluirFeriado')]),
        ];
      },
    },
    {
      id: 'ferias', nome: 'Férias escolares',
      async ver(c) {
        const lista = await c.get('GET /admin/school-vacations', {}, { state: c.q.state, year: c.q.year });
        return [
          c.filtros([['year', 'Ano', 'int'], ['state', 'Estado', 'escolha', { opcoes: UF, nenhum: 'Todos' }]]),
          c.acao('criarFerias'),
          c.table(lista, [['Estado', 'state'], ['Ano', 'year'], ['Começa', 'startDate', c.day], ['Termina', 'endDate', c.day], acoesDe(c, 'editarFerias', 'excluirFerias')]),
        ];
      },
    },
    {
      id: 'saude', nome: 'Saúde',
      async ver(c) {
        const h = await c.get('GET /admin/health');
        return [
          c.stats([['Calendários com erro', c.num(h.brokenCalendars), h.brokenCalendars ? 'critical' : ''], ['Integrações funcionando', `${h.integrations.filter((x) => x.ok).length} de ${h.integrations.length}`]]),
          c.section('Tarefas automáticas', c.table(h.jobs, [['Tarefa', 'name'], ['Na fila', 'waiting', c.num], ['Rodando', 'active', c.num], ['Falharam', 'failed', (v) => (v ? c.pill(c.num(v), 'critical') : '0')], ['Concluídas', 'completed', c.num], ['Última', 'lastFinishedAt', c.when]])),
          c.section('Integrações', c.table(h.integrations, [['Integração', 'name'], ['Fornecedor', 'provider'], ['Situação', (x) => (x.ok ? c.pill('Funcionando', 'ok') : c.pill('Com problema', 'critical'))], ['Detalhe', 'detail']])),
          c.acao('carregarDados'),
        ];
      },
    },
  ],
  acoes: {
    criarEvento: { chamada: 'POST /admin/events', rotulo: 'Novo evento', campos: evento },
    editarEvento: { chamada: 'PATCH /admin/events/:id', rotulo: 'Editar', campos: evento },
    excluirEvento: { chamada: 'DELETE /admin/events/:id', rotulo: 'Excluir', perigo: true },
    criarFeriado: { chamada: 'POST /admin/holidays', rotulo: 'Novo feriado', campos: feriado },
    editarFeriado: { chamada: 'PATCH /admin/holidays/:id', rotulo: 'Editar', campos: feriado },
    excluirFeriado: { chamada: 'DELETE /admin/holidays/:id', rotulo: 'Excluir', perigo: true },
    criarFerias: { chamada: 'POST /admin/school-vacations', rotulo: 'Novo período', campos: ferias },
    editarFerias: { chamada: 'PATCH /admin/school-vacations/:id', rotulo: 'Editar', campos: ferias },
    excluirFerias: { chamada: 'DELETE /admin/school-vacations/:id', rotulo: 'Excluir', perigo: true },
    carregarDados: {
      chamada: 'POST /admin/seed', rotulo: 'Carregar feriados e férias que faltam', tempo: 120_000, aviso: 'Só acrescenta o que falta; não apaga nem altera o que já existe.',
      mostrar: (r, ui) => ui.stats([['Feriados nacionais', ui.num(r.nationalHolidays)], ['Estaduais', ui.num(r.stateHolidays)], ['Municipais', ui.num(r.municipalHolidays)], ['Férias escolares', ui.num(r.schoolVacations)]]),
    },
  },
};
