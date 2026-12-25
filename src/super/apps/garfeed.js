const PLANO = { ESSENTIAL: 'Essencial', PRO: 'Pro', NETWORK: 'Rede' };
const SITUACAO = { TRIAL: ['Em teste', 'warning'], ACTIVE: ['Ativo', 'ok'], SUSPENDED: ['Suspenso', 'critical'] };
const COBRANCA = { NONE: 'Sem assinatura', OK: ['Em dia', 'ok'], PENDING: ['Pendente', 'warning'], OVERDUE: ['Vencida', 'critical'], CANCELED: 'Cancelada' };
const CICLO = { MONTHLY: 'Mensal', YEARLY: 'Anual' };
const FATURA = { PENDING: ['Em aberto', 'warning'], OVERDUE: ['Vencida', 'critical'], CONFIRMED: ['Paga', 'ok'], RECEIVED: ['Paga', 'ok'], RECEIVED_IN_CASH: ['Paga em dinheiro', 'ok'], REFUNDED: 'Devolvida', DELETED: 'Removida' };

const assinatura = [
  ['plan', 'Plano', 'escolha', { opcoes: PLANO, req: true }],
  ['cycle', 'Cobrança', 'escolha', { opcoes: CICLO, req: true, padrao: 'MONTHLY' }],
  ['valueCents', 'Valor de cada cobrança (R$)', 'centavos', { dica: 'Vazio usa o preço da tabela. Obrigatório no plano Rede.' }],
];

module.exports = {
  id: 'garfeed',
  raiz: '/internal',
  paginas: [
    {
      id: '', nome: 'Restaurantes',
      async ver(c) {
        const [s, lista] = await Promise.all([c.get('GET /admin/stats'), c.get('GET /admin/restaurants')]);
        const busca = String(c.q.busca || '').toLowerCase();
        const linhas = lista.filter((r) => (!busca || `${r.name} ${r.slug}`.toLowerCase().includes(busca)) && (!c.q.situacao || r.status === c.q.situacao));
        return [
          c.stats([['Restaurantes ativos', c.num(s.activeRestaurants)], ['Pedidos hoje', c.num(s.ordersToday)], ['Placas ativas', c.num(s.activeTags)]]),
          c.section('Restaurantes', c.filtros([['busca', 'Buscar'], ['situacao', 'Situação', 'escolha', { opcoes: SITUACAO, nenhum: 'Todas' }]]), c.table(linhas, [
            ['Restaurante', (r) => c.lines(c.link(r.name, `restaurante/${r.id}`), c.muted(r.slug))],
            ['Plano', 'plan', c.label(PLANO)], ['Situação', 'status', c.status(SITUACAO)],
            ['Mesas', 'tableCount', c.num], ['Placas', 'activeTagCount', c.num], ['Pedidos hoje', 'ordersToday', c.num], ['Desde', 'createdAt', c.day],
          ])),
          c.acao('criar'), c.acao('testarEmail'),
        ];
      },
    },
    {
      id: 'restaurante', nome: 'Restaurante', menu: '', oculta: true,
      async ver(c) {
        const r = await c.get('GET /admin/billing/:id', { id: c.id });
        c.titulo(r.name, r.slug, [c.url(''), 'Restaurantes']);
        const b = r.billing;
        const p = { id: c.id };
        return [
          c.kv([['Situação', c.status(SITUACAO)(r.status)], ['Plano', PLANO[r.plan]], ['Teste vencido', r.trialExpired ? 'Sim' : 'Não'], ['Desde', c.day(r.createdAt)]]),
          c.acao('editar', p, r, {}, { aberto: true }),
          c.section('Assinatura', b ? c.kv([['Situação', c.status(COBRANCA)(b.status)], ['Cobrança', CICLO[b.cycle]], ['Valor', c.money(b.valueCents)], ['Próximo vencimento', c.day(b.nextDueDate)], ['CPF ou CNPJ', b.cpfCnpj]]) : c.text('Sem dados de cobrança. Preencha abaixo antes de ativar a assinatura.'),
            c.acao('cobranca', p, b || {}),
            b && !b.subscribed ? c.acao('ativar', p, { plan: r.plan }) : '',
            b?.subscribed ? [c.acao('trocar', p, { plan: r.plan, cycle: b.cycle, valueCents: b.valueCents }), c.acao('cancelar', p)] : ''),
          c.section('Faturas', c.table(r.payments, [['Vencimento', 'dueDate', c.day], ['Valor', 'valueCents', c.money], ['Situação', 'status', c.status(FATURA)], ['Paga em', 'paidAt', c.day], ['Fatura', (x) => c.ext(x.invoiceUrl, 'Abrir')]])),
        ];
      },
    },
    {
      id: 'planos', nome: 'Planos e cobrança',
      async ver(c) {
        const r = await c.get('GET /admin/billing');
        return [
          r.enabled ? '' : c.notice('A cobrança pelo Asaas está desligada no Garfeed.'),
          c.table(r.restaurants, [
            ['Restaurante', (x) => c.link(x.name, `restaurante/${x.restaurantId}`)], ['Plano', 'plan', c.label(PLANO)],
            ['Situação', (x) => c.join(c.status(SITUACAO)(x.status), x.trialExpired && c.pill('Teste vencido', 'critical'))],
            ['Assinatura', (x) => c.status(COBRANCA)(x.billing?.status || 'NONE')], ['Valor', 'billing.valueCents', c.money], ['Cobrança', 'billing.cycle', c.label(CICLO)], ['Vencimento', 'billing.nextDueDate', c.day],
          ]),
        ];
      },
    },
    {
      id: 'placas', nome: 'Lotes de placas',
      async ver(c) {
        const [lotes, rest] = await Promise.all([c.get('GET /admin/tag-batches'), c.get('GET /admin/restaurants')]);
        return [
          c.acao('criarLote', {}, {}, { rest }),
          c.table(lotes, [['Lote', 'batch'], ['Restaurante', 'restaurant.name'], ['Total', 'total', c.num], ['Livres', 'unassigned', c.num], ['Ativas', 'active', c.num], ['Bloqueadas', 'blocked', c.num], ['Criado', 'createdAt', c.day], ['Códigos', (x) => c.baixar('Baixar CSV', 'placas', { batch: x.batch })]]),
        ];
      },
    },
  ],
  arquivos: { placas: { chamada: 'GET /admin/tag-batches/:batch/csv', nome: 'placas.csv' } },
  acoes: {
    criar: {
      chamada: 'POST /admin/restaurants', rotulo: 'Novo restaurante', botao: 'Criar restaurante', feito: 'Restaurante criado. O dono recebe o e-mail de boas-vindas.', depois: (r) => `restaurante/${r.id}`,
      campos: [['name', 'Nome', 'texto', { req: true, max: 80 }], ['slug', 'Endereço (só letras, números e hífen)', 'texto', { req: true, max: 60 }], ['plan', 'Plano', 'escolha', { opcoes: PLANO, req: true }], ['status', 'Situação', 'escolha', { opcoes: SITUACAO, req: true, padrao: 'TRIAL' }],
        ['owner.name', 'Nome do dono', 'texto', { req: true }], ['owner.email', 'E-mail do dono', 'email', { req: true }], ['owner.password', 'Senha inicial', 'senha', { dica: 'Vazio: o dono define a senha pelo link do e-mail.' }]],
    },
    editar: { chamada: 'PATCH /admin/restaurants/:id', rotulo: 'Dados do restaurante', campos: [['name', 'Nome', 'texto', { req: true, max: 80 }], ['plan', 'Plano', 'escolha', { opcoes: PLANO, req: true }], ['status', 'Situação', 'escolha', { opcoes: SITUACAO, req: true, dica: 'Suspender para os pedidos e avisa o dono por e-mail.' }]] },
    testarEmail: { chamada: 'POST /admin/test-email', rotulo: 'Enviar e-mail de teste', feito: 'E-mail de teste enviado para o administrador do Garfeed.' },
    criarLote: {
      chamada: 'POST /admin/tag-batches', rotulo: 'Gerar lote de placas', botao: 'Gerar', feito: 'Lote gerado. Baixe o CSV na lista.',
      campos: [['quantity', 'Quantidade (até 1.000)', 'int', { req: true }], ['restaurantId', 'Já reservar para', 'escolha', { opcoes: (d) => d.rest.map((r) => [r.id, r.name]), nenhum: 'Nenhum restaurante' }]],
    },
    cobranca: { chamada: 'PUT /admin/billing/:id/customer', rotulo: 'Dados de cobrança', campos: [['cpfCnpj', 'CPF ou CNPJ', 'texto', { req: true }], ['email', 'E-mail', 'email', { nulo: true }], ['phone', 'Telefone com DDD', 'texto', { nulo: true }]] },
    ativar: { chamada: 'POST /admin/billing/:id/subscription', rotulo: 'Ativar assinatura', sensivel: true, feito: 'Assinatura ativada no Asaas.', campos: [...assinatura, ['nextDueDate', 'Primeiro vencimento', 'data', { dica: 'Vazio: daqui a 3 dias.' }]] },
    trocar: { chamada: 'PATCH /admin/billing/:id/subscription', rotulo: 'Trocar plano ou valor da assinatura', sensivel: true, campos: assinatura },
    cancelar: { chamada: 'DELETE /admin/billing/:id/subscription', rotulo: 'Cancelar assinatura', sensivel: true, perigo: true, aviso: 'Remove a assinatura e as faturas em aberto no Asaas. O restaurante continua na situação atual.', feito: 'Assinatura cancelada.' },
  },
};
