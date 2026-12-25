// Admin da plataforma Rapidinho Entrega: pedidos, lojas, entregadores, usuários, cidades, planos, financeiro e campanhas.
const CADASTRO = { PENDING_APPROVAL: ['Aguardando aprovação', 'warning'], ACTIVE: ['Ativo', 'ok'], SUSPENDED: ['Suspenso', 'critical'], REJECTED: 'Recusado' };
const PEDIDO = { PENDING_PAYMENT: 'Aguardando pagamento', RECEIVED: ['Pedido recebido', 'warning'], ACCEPTED: ['Pedido aceito', 'info'], PREPARING: ['Em preparo', 'info'], READY: ['Pronto', 'info'], OUT_FOR_DELIVERY: ['Saiu para entrega', 'info'], DELIVERED: ['Entregue', 'ok'], CANCELLED: ['Cancelado', 'critical'], REJECTED: ['Recusado pela loja', 'critical'] };
const FORMA = { PIX: 'Pix', CREDIT_CARD_ONLINE: 'Cartão de crédito (online)', CASH_ON_DELIVERY: 'Dinheiro na entrega', CARD_ON_DELIVERY: 'Cartão na entrega' };
const PAGAMENTO = { PENDING: 'Aguardando', AUTHORIZED: 'Autorizado', PAID: 'Pago', REFUNDED: 'Estornado', FAILED: 'Falhou', CANCELLED: 'Cancelado', ON_DELIVERY: 'Paga na entrega' };
const ENTREGA = { PENDING: 'Aguardando entregador', ASSIGNED: 'Entregador designado', ACCEPTED: 'Aceita pelo entregador', PICKED_UP: 'Em rota', DELIVERED: 'Entregue', CANCELLED: 'Cancelada', REFUSED: 'Recusada' };
const SEGMENTO = { MARKET: 'Mercado', PHARMACY: 'Farmácia', RESTAURANT: 'Restaurante', OTHER: 'Outros' };
const COBRANCA = { FIXED: 'Taxa fixa', BY_DISTANCE: 'Por distância', BY_ZONE: 'Por bairro', FREE: 'Entrega grátis' };
const VEICULO = { MOTORCYCLE: 'Moto', BICYCLE: 'Bicicleta', CAR: 'Carro', ON_FOOT: 'A pé' };
const PAPEL = { CUSTOMER: 'Cliente', STORE_OWNER: 'Dono da loja', STORE_STAFF: 'Funcionário da loja', COURIER: 'Entregador', ADMIN: 'Administrador', SUPER_ADMIN: 'Super administrador' };
const EQUIPE = { OWNER: 'Dono', MANAGER: 'Gerente', OPERATOR: 'Operador' };
const COM_SENHA = ['STORE_OWNER', 'STORE_STAFF', 'ADMIN', 'SUPER_ADMIN'];
const BANNER = { TOP: 'Carrossel do topo da home', HOME_STRIP: 'Faixa no meio da home', CATEGORY: 'Tela de categoria', ORDERS: 'Aba de pedidos' };
const DESTAQUE = { HOME_HIGHLIGHT: 'Destaque na home', TOP_BANNER: 'Banner de topo', CATEGORY_HIGHLIGHT: 'Destaque na categoria', SEARCH_PRIORITY: 'Prioridade na busca' };
const DESCONTO = { PERCENTAGE: 'Percentual', FIXED_AMOUNT: 'Valor fixo', FREE_DELIVERY: 'Frete grátis' };
const PERFIL = { CUSTOMER: 'Quer pedir', STORE: 'Tem loja', COURIER: 'Quer entregar' };
const SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const ABA = { andamento: 'Em andamento', atrasados: 'Atrasados', entregues: 'Entregues', cancelados: 'Cancelados', todos: 'Todos' };
const PERIODO = { hoje: 'Hoje', '7d': '7 dias', '30d': '30 dias', tudo: 'Tudo' };
const ACAO = {
  'store.approved': 'Aprovou loja', 'store.rejected': 'Recusou loja', 'store.suspended': 'Suspendeu loja', 'store.reactivated': 'Reativou loja', 'store.updated': 'Editou loja', 'user.blocked': 'Bloqueou usuário', 'user.unblocked': 'Desbloqueou usuário', 'user.role_changed': 'Alterou papel', 'user.password_changed': 'Trocou senha',
  'courier.approved': 'Aprovou entregador', 'courier.rejected': 'Recusou entregador', 'plan.created': 'Criou plano', 'plan.updated': 'Editou plano', 'plan.deleted': 'Removeu plano', 'city.created': 'Criou cidade', 'city.updated': 'Editou cidade', 'coupon.created': 'Criou cupom', 'coupon.updated': 'Editou cupom', 'boost.created': 'Alterou impulsionamento ou banner',
  'invoice.paid': 'Deu baixa em fatura', 'subscription.changed': 'Trocou o plano da loja', 'impersonation.started': 'Entrou como outro usuário', 'impersonation.ended': 'Saiu do modo lojista', 'payout.created': 'Gerou repasse', 'payout.paid': 'Confirmou repasse', 'order.cancelled_by_platform': 'Cancelou pedido', 'lgpd.data_exported': 'Exportou dados (LGPD)', 'lgpd.data_deleted': 'Excluiu dados (LGPD)', 'sms_gateway.token_viewed': 'Viu o token do celular de SMS',
};

const hora = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const fone = (v) => { const n = String(v || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''); return n.length >= 10 ? `(${n.slice(0, 2)}) ${n.slice(2, -4)}-${n.slice(-4)}` : v || '—'; };
const zap = (c, v) => (v ? c.ext(`https://wa.me/${String(v).replace(/\D/g, '')}`, fone(v)) : '—');
const doc = (v) => { const n = String(v || ''); return n.length === 11 ? n.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : n.length === 14 ? n.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5') : n || '—'; };
const cidade = (x) => (x ? `${x.name}, ${x.state}` : 'Todas');
const taxa = (c, x) => (x.impressions > 0 ? c.pct(Math.round((x.clicks / x.impressions) * 1000) / 10) : '0%');
const recado = (r, ui) => ui.text(r.message, '');
const listaDe = (nome) => (d) => (d[nome] || []).map((x) => [x.id, x.state ? cidade(x) : x.name]);
const noAr = (c, x, sim, nao) => (x.isActive ? c.pill(sim, 'ok') : c.pill(nao));
const desconto = (c, x) => (x.discountType === 'FREE_DELIVERY' ? 'Frete grátis' : x.discountType === 'PERCENTAGE' ? `${x.discountValue}%${x.maxDiscountCents ? ` (até ${c.money(x.maxDiscountCents)})` : ''}` : c.money(x.discountValue));

const CIDADE = [
  ['name', 'Cidade', 'texto', { req: true, max: 120 }], ['state', 'Estado', 'texto', { req: true, max: 2, ex: 'PR' }], ['ibgeCode', 'Código do IBGE', 'texto', { max: 10 }],
  ['latitude', 'Latitude do centro', 'dec', { dica: 'Com as coordenadas, a cidade é detectada e a taxa por distância funciona.' }], ['longitude', 'Longitude do centro', 'dec'], ['serviceRadiusKm', 'Raio de atendimento (km)', 'dec', { padrao: 15 }],
  ['defaultCommissionRate', 'Comissão padrão (%)', 'dec', { padrao: 10 }], ['defaultDeliveryFee', 'Taxa de entrega padrão', 'reais', { padrao: 5 }], ['defaultPricePerKm', 'Preço por km padrão', 'reais', { padrao: 1.5 }], ['isActive', 'Aberta para pedidos', 'sim'],
];
const RECURSOS = { reports: 'Relatórios e histórico financeiro', coupons: 'Cupons próprios da loja', boost: 'Comprar impulsionamento', csvImport: 'Importar catálogo por planilha', ownCouriers: 'Entregadores próprios' };
const PLANO = [
  ['name', 'Nome', 'texto', { req: true, max: 60 }], ['description', 'Descrição', 'area', { max: 500 }], ['monthlyPrice', 'Mensalidade', 'reais', { padrao: 0 }], ['commissionRate', 'Comissão por pedido (%)', 'dec', { req: true, padrao: 10 }], ['trialDays', 'Dias grátis', 'int', { padrao: 0 }],
  ['maxProducts', 'Limite de produtos', 'int', { dica: 'Vazio é ilimitado.' }], ['maxPhotos', 'Limite de fotos', 'int'], ['maxStaff', 'Limite de equipe', 'int'],
  ...Object.entries(RECURSOS).map(([k, nome]) => [`feature_${k}`, nome, 'sim']),
  ['segments', 'Quem pode assinar', 'varios', { opcoes: SEGMENTO, dica: 'Nenhum marcado é todos.' }], ['isActive', 'Disponível para contratar', 'sim', { padrao: true }], ['isDefault', 'Plano padrão de loja nova', 'sim', { dica: 'Marcar aqui desmarca o padrão atual.' }],
];
const PACOTE = [['name', 'Nome', 'texto', { req: true, max: 80, largo: true }], ['description', 'Descrição para o lojista', 'texto', { max: 500, largo: true }], ['placement', 'Posição', 'escolha', { opcoes: DESTAQUE, req: true, padrao: 'HOME_HIGHLIGHT' }], ['price', 'Preço', 'reais', { req: true }], ['durationDays', 'Duração em dias', 'int', { req: true, padrao: 7 }], ['priority', 'Prioridade', 'int', { padrao: 0 }], ['isActive', 'À venda', 'sim', { padrao: true }]];
const PUBLICO = [['publico', 'Público', 'escolha', { opcoes: { CUSTOMERS: 'Clientes', STORE_OWNERS: 'Lojistas', COURIERS: 'Entregadores' }, req: true, padrao: 'CUSTOMERS' }], ['inativoHaDias', 'Sem pedir há', 'escolha', { opcoes: { 15: '15 dias', 30: '30 dias', 60: '60 dias', 90: '90 dias' }, nenhum: 'Não filtrar' }], ['cityIds', 'Cidades', 'varios', { opcoes: listaDe('cidades'), dica: 'Nenhuma marcada é todas.' }], ['apenasComPedido', 'Só quem já fez pedido', 'sim']];
const motivo = (rotulo) => [['reason', rotulo, 'texto', { req: true, max: 300, largo: true }]];

module.exports = {
  id: 'rapidinho',
  raiz: '/internal',
  paginas: [
    {
      id: '', nome: 'Visão geral',
      async ver(c) {
        const v = await c.get('GET /visao');
        return [
          v.lojasPendentes + v.entregadoresPendentes > 0 ? c.section('Esperando aprovação', c.row(v.lojasPendentes > 0 ? c.botao(c.plural(v.lojasPendentes, 'loja', 'lojas'), 'lojas', { status: 'PENDING_APPROVAL' }) : '', v.entregadoresPendentes > 0 ? c.botao(c.plural(v.entregadoresPendentes, 'entregador', 'entregadores'), 'entregadores', { status: 'PENDING_APPROVAL' }) : '')) : '',
          c.stats([['Vendas entregues no mês', c.money(v.gmvCents)], v.comissaoHabilitada && ['Comissão do mês', c.money(v.comissaoCents)], ['Pedidos no mês', c.num(v.pedidos), '', `ticket médio ${c.money(v.ticketMedioCents)}`], ['Cancelados', c.pct(v.pedidos ? Math.round((v.cancelados / v.pedidos) * 1000) / 10 : 0), '', 'cancelados ou recusados'], ['Lojas ativas', c.num(v.lojasAtivas)], ['Clientes', c.num(v.clientes)], ['Cidades abertas', c.num(v.cidades)]]),
          c.section('Pedidos por cidade no mês', c.table(v.porCidade, [['Cidade', (x) => c.link(cidade(x), 'pedidos', { aba: 'todos', periodo: '30d', cidade: x.id })], ['Lojas ativas', '_count.stores', c.num], ['Pedidos', '_count.orders', c.num]], { empty: 'Nenhuma cidade aberta.' })),
          c.section('Lojas que mais vendem', c.table(v.topLojas, [['Loja', (x) => c.link(x.name, `loja/${x.id}`)], ['Pedidos', 'orderCount', c.num]], { empty: 'Ainda não há vendas.' })),
        ];
      },
    },
    {
      id: 'pedidos', nome: 'Pedidos',
      async ver(c) {
        const f = { aba: c.q.aba, periodo: c.q.periodo, cidade: c.q.cidade, loja: c.q.loja, q: c.q.q };
        const r = await c.get('GET /pedidos', {}, { ...f, page: c.q.page }), h = r.hoje;
        return [
          c.stats([['Pedidos hoje', c.num(h.total)], ['Em andamento', c.num(h.andamento)], ['Atrasados', c.num(h.atrasados), h.atrasados ? 'critical' : '', 'passaram do preparo mais 30 min'], ['Cancelados hoje', c.num(h.cancelados)], ['Vendas de hoje', c.money(h.faturamentoCents), '', r.comissaoHabilitada ? `comissão ${c.money(h.comissaoCents)}` : '']]),
          c.filtros([['aba', 'Mostrar', 'escolha', { opcoes: ABA, req: true, padrao: 'andamento' }], ['periodo', 'Período', 'escolha', { opcoes: PERIODO, req: true, padrao: '7d' }], ['cidade', 'Cidade', 'escolha', { opcoes: r.cidades.map((x) => [x.id, cidade(x)]), nenhum: 'Todas' }], ['q', 'Número, cliente, telefone ou loja'], ['loja', '', 'oculto']]),
          r.loja ? c.row(c.text(`Só os pedidos de ${r.loja.name}.`), c.botao('Ver de todas as lojas', 'pedidos', { ...f, loja: undefined })) : '',
          c.table(r.pedidos, [['Pedido', (x) => c.lines(c.link(`#${x.number}`, `pedido/${x.id}`), c.muted(`${x.type === 'PICKUP' ? 'Retirada' : 'Entrega'}, ${x.city.name}`))], ['Loja', (x) => c.link(x.store.name, 'pedidos', { ...f, loja: x.store.id })], ['Cliente', (x) => c.lines(x.customerName, c.muted(fone(x.customerPhone)))], ['Total', (x) => c.lines(c.money(x.totalCents), c.muted(FORMA[x.payment?.method] || '—'))], ['Situação', (x) => c.lines(c.status(PEDIDO)(x.status), x.atrasado && c.pill('Atrasado', 'critical'))], ['Feito', 'createdAt', c.when]], { empty: 'Nenhum pedido com este filtro.' }),
          c.paginas(r.pagina, r.paginas, r.total),
        ];
      },
    },
    {
      id: 'pedido', nome: 'Pedido', menu: 'pedidos', oculta: true,
      async ver(c) {
        const { pedido: x } = await c.get('GET /pedidos/:id', { id: c.id }), quem = x.delivery?.courier?.user;
        c.titulo(`Pedido #${x.number}`, `${x.store.name} · ${cidade(x.city)}`, [c.url('pedidos'), 'Pedidos']);
        return [
          x.cancelReason ? c.notice(`Motivo do cancelamento: ${x.cancelReason}`, 'critical') : '',
          c.kv([['Situação', c.lines(c.status(PEDIDO)(x.status), x.atrasado && c.pill('Atrasado', 'critical'))], ['Feito em', c.when(x.createdAt)], ['Loja', c.lines(c.link(x.store.name, `loja/${x.store.id}`), zap(c, x.store.whatsapp || x.store.phone))], ['Cliente', c.lines(x.customerName, zap(c, x.customerPhone))], ['Endereço', x.endereco || (x.type === 'PICKUP' ? 'Retira na loja' : 'Não informado')], ['Pagamento', x.payment ? c.lines(FORMA[x.payment.method] || x.payment.method, c.muted(PAGAMENTO[x.payment.status] || x.payment.status)) : '—'], x.payment?.changeForCents && ['Troco para', c.money(x.payment.changeForCents)], x.delivery && ['Entrega', ENTREGA[x.delivery.status] || x.delivery.status], x.delivery && ['Entregador', quem ? c.lines(quem.name || 'Sem nome', zap(c, quem.phone)) : 'Ainda não designado']].filter(Boolean)),
          x.podeCancelar ? c.acao('cancelarPedido', { orderId: x.id }) : '',
          c.section('Itens', c.table(x.items, [['Item', (i) => c.lines(c.bold(`${i.weightGrams ? `${c.num(i.weightGrams / 1000)} kg de` : `${i.quantity} x`} ${i.productName}${i.pizzaExtraName ? ` + ${i.pizzaExtraName}` : ''}`), i.flavors.length > 0 && c.muted(`Sabores: ${i.flavors.map((s) => s.flavorName).join(', ')}`), i.complements.length > 0 && c.muted(i.complements.map((p) => `${p.optionName}${p.priceCents > 0 ? ` (+${c.money(p.priceCents)})` : ''}`).join(', ')), i.notes)], ['Valor', 'totalCents', c.money]]), x.notes ? c.text(`Observação do cliente: ${x.notes}`, '') : '', c.kv([['Subtotal', c.money(x.subtotalCents)], ['Entrega', x.type === 'PICKUP' ? 'Retirada no balcão' : c.money(x.deliveryFeeCents)], x.discountCents > 0 && [`Desconto${x.coupon ? ` (${x.coupon.code})` : ''}`, `- ${c.money(x.discountCents)}`], ['Total', c.money(x.totalCents)], [`Comissão da plataforma (${Number(x.commissionRate)}%)`, c.money(x.commissionCents)]].filter(Boolean))),
          c.section('Linha do tempo', c.table(x.statusHistory, [['Quando', 'createdAt', c.when], ['O quê', (p) => c.lines([PEDIDO[p.status] || p.status].flat()[0], c.muted(p.note))]])),
          c.section('Avaliações', c.table(x.reviews, [['De quem', (a) => (a.courierId ? 'Entregador' : 'Loja')], ['Nota', (a) => `${a.rating} de 5`], ['Comentário', (a) => c.lines(a.comment || 'Sem comentário', a.hiddenAt && c.pill('Oculto na loja', 'warning'), a.replyText && c.muted(`Resposta da loja: ${a.replyText}`))], ['Ação', (a) => (a.comment && a.storeId ? c.acao(a.hiddenAt ? 'mostrarAvaliacao' : 'ocultarAvaliacao', { reviewId: a.id }) : '—')]], { empty: 'O cliente ainda não avaliou.' })),
        ];
      },
    },
    {
      id: 'lojas', nome: 'Lojas',
      async ver(c) {
        const { lojas } = await c.get('GET /lojas', {}, { q: c.q.q, status: c.q.status });
        return [
          c.filtros([['q', 'Nome ou CNPJ'], ['status', 'Situação', 'escolha', { opcoes: CADASTRO, nenhum: 'Todas' }]]),
          c.table(lojas, [['Loja', (x) => c.lines(c.link(x.name, `loja/${x.id}`), c.muted(`${x.category?.name || SEGMENTO[x.segment]}, ${fone(x.phone)}`))], ['Cidade', 'city', cidade], ['Situação', 'status', c.status(CADASTRO)], ['Documento', 'document', doc], ['Produtos', '_count.products', c.num], ['Pedidos', '_count.orders', c.num]], { empty: 'Nenhuma loja com este filtro.' }),
          lojas.length >= 100 ? c.text('Mostrando as 100 primeiras. Use a busca para achar outra.') : '',
        ];
      },
    },
    {
      id: 'loja', nome: 'Loja', menu: 'lojas', oculta: true,
      async ver(c) {
        const r = await c.get('GET /lojas/:id', { id: c.id }), x = r.loja, p = { storeId: c.id }, plano = x.subscription?.plan;
        c.titulo(x.name, `${x.category?.name || SEGMENTO[x.segment]} · ${cidade(x.city)}`, [c.url('lojas'), 'Lojas']);
        return [
          c.row(c.status(CADASTRO)(x.status), c.botao('Pedidos desta loja', 'pedidos', { aba: 'todos', periodo: 'tudo', loja: x.id })), x.suspendedForNonPaymentAt ? c.notice('Suspensa por falta de pagamento. Volta sozinha quando a fatura recebe baixa.', 'warning') : '',
          x.status === 'PENDING_APPROVAL' ? [c.acao('aprovarLoja', p), c.acao('recusarLoja', p)] : x.status === 'ACTIVE' ? c.acao('suspenderLoja', p) : x.status === 'SUSPENDED' ? c.acao('reativarLoja', p) : c.acao('aprovarLoja', p),
          r.donoSemSenha ? c.section('Acesso do dono', c.text('O dono ainda não tem senha e não consegue entrar no painel dele. Gere uma provisória e envie junto com o e-mail.'), c.acao('gerarSenha', { userId: r.donoSemSenha }, { email: x.email }, {}, { aberto: true })) : '',
          c.section('Cadastro', c.kv([['Documento', `${doc(x.document)} (${x.documentType})`], ['Razão social', x.legalName], ['Telefone', fone(x.phone)], ['WhatsApp', zap(c, x.whatsapp)], ['E-mail', x.email], ['Cadastrada em', c.day(x.createdAt)], ['Endereço', c.lines(`${x.street}${x.number ? `, ${x.number}` : ' (sem número)'}, ${x.neighborhood}`, x.referencePoint && c.muted(`Referência: ${x.referencePoint}`))]]), x.documents.length ? c.table(x.documents, [['Documento enviado', 'label'], ['Conferido', (d) => (d.isApproved === null ? 'A revisar' : d.isApproved ? 'Aprovado' : 'Recusado')]]) : ''),
          c.section('Operação', c.kv([['Plano', plano ? `${plano.name}, comissão de ${Number(plano.commissionRate)}%` : 'Sem plano'], ['Cobrança de entrega', `${COBRANCA[x.deliveryFeeMode]}: ${c.money(x.deliveryFeeCents)}${x.deliveryFeeMode === 'BY_DISTANCE' ? ` + ${c.money(x.pricePerKmCents)} por km` : ''}`], ['Pedido mínimo', c.money(x.minOrderCents)], ['Tempo de preparo', `${x.avgPrepTimeMinutes} min`], ['Produtos', c.num(x._count.products)], ['Pedidos', c.num(x._count.orders)], ['Entregadores próprios', c.num(x._count.couriers)], ['Vendas entregues', c.money(r.faturamentoCents)], ['Comissão gerada', c.money(r.comissaoCents)]])),
          c.section('Horário', c.table(x.hours, [['Dia', (d) => SEMANA[d.weekday]], ['Aberta', (d) => `${hora(d.opensAt)} às ${hora(d.closesAt)}${d.closesAt > 1440 ? ' (do dia seguinte)' : ''}`]], { empty: 'Nenhum horário cadastrado: a loja aparece sempre fechada.' })),
          c.section('Equipe', c.table(x.staff, [['Pessoa', (m) => c.lines(m.user.name || 'Sem nome', c.muted(fone(m.user.phone)))], ['Função', 'role', c.label(EQUIPE)], ['Tem senha', 'temSenha']])),
          c.section('Últimos pedidos', c.table(r.ultimosPedidos, [['Pedido', (o) => c.link(`#${o.number}`, `pedido/${o.id}`)], ['Quando', 'createdAt', c.when], ['Situação', 'status', c.status(PEDIDO)], ['Total', 'totalCents', c.money]], { empty: 'Ainda não recebeu pedidos.' })),
        ];
      },
    },
    {
      id: 'entregadores', nome: 'Entregadores',
      async ver(c) {
        const { entregadores } = await c.get('GET /entregadores', {}, { status: c.q.status });
        return [
          c.filtros([['status', 'Situação', 'escolha', { opcoes: CADASTRO, nenhum: 'Todos' }]]),
          c.table(entregadores, [['Entregador', (x) => c.lines(c.bold(x.user.name || 'Sem nome'), zap(c, x.user.phone), c.muted(doc(x.document)), c.muted([VEICULO[x.vehicleType], x.vehiclePlate].filter(Boolean).join(', ')))], ['Cidade', 'city', cidade], ['Vínculo', (x) => x.store?.name || 'Frota da plataforma'], ['Situação', (x) => c.lines(c.status(CADASTRO)(x.status), x.isOnline && 'Online agora')], ['Documentos', (x) => (x.documents.length ? c.lines(...x.documents.map((d) => `${d.label}: ${d.isApproved === null ? 'a revisar' : d.isApproved ? 'aprovado' : 'recusado'}`)) : 'Nenhum enviado')], ['Entregas', '_count.deliveries', c.num],
            ['Ações', (x) => { const p = { courierId: x.id }; return x.status === 'PENDING_APPROVAL' ? [c.acao('aprovarEntregador', p), c.acao('recusarEntregador', p)] : x.status === 'ACTIVE' ? c.acao('suspenderEntregador', p) : x.status === 'SUSPENDED' ? c.acao('reativarEntregador', p) : '—'; }]], { empty: 'Nenhum entregador com este filtro.' }),
        ];
      },
    },
    {
      id: 'usuarios', nome: 'Usuários',
      async ver(c) {
        const { usuarios } = await c.get('GET /usuarios', {}, { q: c.q.q, papel: c.q.papel });
        return [
          c.filtros([['q', 'Nome, telefone ou e-mail'], ['papel', 'Tipo', 'escolha', { opcoes: { CUSTOMER: 'Clientes', STORE_OWNER: 'Lojistas', STORE_STAFF: 'Funcionários', COURIER: 'Entregadores', ADMIN: 'Equipe' }, nenhum: 'Todos' }]]),
          c.table(usuarios, [['Pessoa', (x) => c.lines(c.bold(x.name || 'Sem nome'), c.muted(x.phone && fone(x.phone)), c.muted(x.email))], ['Papel', 'role', c.label(PAPEL)], ['Situação', (x) => (x.status === 'ACTIVE' ? c.pill('Ativo', 'ok') : c.pill('Bloqueado', 'critical'))], ['Pedidos', '_count.orders', c.num], ['Último acesso', (x) => (x.lastLoginAt ? c.day(x.lastLoginAt) : 'Nunca entrou')], ['Ações', (x) => { const p = { userId: x.id }; return [c.acao('alterarPapel', p, x), COM_SENHA.includes(x.role) ? c.acao('gerarSenha', p, x) : '', c.acao(x.status === 'ACTIVE' ? 'bloquearUsuario' : 'desbloquearUsuario', p)]; }]], { empty: 'Ninguém com este filtro.' }),
          usuarios.length >= 100 ? c.text('Mostrando os 100 mais novos. Use a busca para achar outra pessoa.') : '',
        ];
      },
    },
    {
      id: 'cidades', nome: 'Cidades',
      async ver(c) {
        const r = await c.get('GET /cidades');
        return [
          c.acao('criarCidade'),
          c.table(r.cidades, [['Cidade', (x) => c.lines(c.bold(cidade(x)), c.muted(`/${x.slug}`))], ['Situação', (x) => noAr(c, x, 'Aberta', 'Fechada')], ['Lojas', '_count.stores', c.num], ['Bairros', '_count.neighborhoods', c.num], ['Comissão', (x) => c.pct(x.defaultCommissionRate)], ['Taxa padrão', 'defaultDeliveryFeeCents', c.money], ['Ações', (x) => [c.acao('editarCidade', { id: x.id }, { ...x, serviceRadiusKm: x.serviceRadiusMeters / 1000, defaultDeliveryFee: x.defaultDeliveryFeeCents / 100, defaultPricePerKm: x.defaultPricePerKmCents / 100 }), c.acao(x.isActive ? 'fecharCidade' : 'abrirCidade', { id: x.id })]]], { empty: 'Nenhuma cidade cadastrada.' }),
          c.section('Onde abrir a seguir', c.text('Quem pediu o Rapidinho na própria cidade. As que têm loja e entregador interessados vêm primeiro.'), r.demanda.length ? r.demanda.map((d) => c.fold(`${d.nome}: ${d.clientes} querem pedir, ${c.plural(d.lojas, 'loja', 'lojas')}, ${c.plural(d.entregadores, 'entregador', 'entregadores')}`, c.table(d.contatos, [['Contato', (x) => c.lines(c.bold(x.name), c.muted(x.businessName))], ['Perfil', 'profile', c.label(PERFIL)], ['WhatsApp', (x) => zap(c, x.phone)], ['Pediu em', 'createdAt', c.day]]))) : c.text('Ninguém pediu outra cidade ainda.')),
        ];
      },
    },
    {
      id: 'planos', nome: 'Planos',
      async ver(c) {
        const r = await c.get('GET /planos');
        const valores = (x) => ({ ...x, monthlyPrice: x.monthlyPriceCents / 100, ...Object.fromEntries(Object.keys(RECURSOS).map((k) => [`feature_${k}`, !!x.features?.[k]])) });
        return [
          c.acao('criarPlano'),
          c.table(r.planos, [['Plano', (x) => c.lines(c.bold(x.name), c.muted(x.description), x.isDefault && c.pill('Padrão', 'info'), !x.isActive && c.pill('Inativo'))], ['Preço', (x) => c.lines(x.monthlyPriceCents ? `${c.money(x.monthlyPriceCents)} por mês` : 'Grátis', c.muted(`${Number(x.commissionRate)}% por pedido`), x.trialDays > 0 && c.muted(`${x.trialDays} dias grátis`))], ['Limites', (x) => c.lines(`Produtos: ${x.maxProducts ?? 'ilimitado'}`, `Fotos: ${x.maxPhotos ?? 'ilimitado'}`, `Equipe: ${x.maxStaff ?? 'ilimitado'}`)], ['Recursos', (x) => c.lines(...r.recursos.filter((k) => x.features?.[k.chave]).map((k) => k.rotulo))], ['Quem pode', (x) => x.segments.map((s) => SEGMENTO[s]).join(', ') || 'Todos'], ['Lojas', '_count.subscriptions', c.num], ['Ações', (x) => [c.acao('editarPlano', { id: x.id }, valores(x)), c.acao(x.isActive ? 'desativarPlano' : 'reativarPlano', { id: x.id })]]], { empty: 'Nenhum plano. Crie um e marque como padrão.' }),
        ];
      },
    },
    {
      id: 'financeiro', nome: 'Financeiro',
      async ver(c) {
        const v = await c.get('GET /financeiro'), vencidas = v.faturas.filter((x) => x.vencida), deve = vencidas.reduce((s, x) => s + x.amountCents + (v.comissaoHabilitada ? x.commissionCents : 0), 0);
        const comissao = (titulo, chave) => (v.comissaoHabilitada ? [[titulo, chave, c.money]] : []);
        return [
          c.text('Mês corrente, só pedidos entregues.'),
          c.stats([['Vendas', c.money(v.gmvCents), '', c.plural(v.pedidos, 'pedido entregue', 'pedidos entregues')], v.comissaoHabilitada && ['Comissão a receber', c.money(v.comissaoCents)], ['Repasses a fazer', c.money(v.repassesCents), '', `${c.num(v.repasses)} em aberto`], ['Faturas vencidas', c.money(deve), deve ? 'critical' : '', c.plural(vencidas.length, 'fatura', 'faturas')], ['Impulsionamento', c.money(v.boostCents)], ['Taxas de entrega', c.money(v.entregaCents)]]),
          c.section('Faturas em aberto', c.table(v.faturas, [['Loja', (x) => c.link(x.store.name, `loja/${x.store.id}`)], ['Vencimento', 'dueDate', c.day], ['Mensalidade', 'amountCents', c.money], ...comissao('Comissão do período', 'commissionCents'), ['Situação', (x) => (x.vencida ? c.pill('Vencida', 'critical') : 'A vencer')], ['Ação', (x) => c.acao('baixarFatura', { id: x.id })]], { empty: 'Nenhuma fatura em aberto.' })),
          c.section('Vendas por loja', c.table(v.porLoja, [['Loja', (x) => c.link(x.nome, `loja/${x.storeId}`)], ['Pedidos', 'pedidos', c.num], ['Vendas', 'gmvCents', c.money], ...comissao('Comissão', 'comissaoCents')], { empty: 'Nenhum pedido entregue neste mês.' })),
        ];
      },
    },
    {
      id: 'cupons', nome: 'Cupons',
      async ver(c) {
        const r = await c.get('GET /cupons');
        return [
          c.text('O desconto destes cupons sai da plataforma, não do lojista.'), c.acao('criarCupom', {}, {}, r),
          c.table(r.cupons, [['Código', (x) => c.lines(c.bold(x.code), c.muted(x.description))], ['Desconto', (x) => desconto(c, x)], ['Regras', (x) => c.lines(x.minOrderCents > 0 && `Mínimo ${c.money(x.minOrderCents)}`, x.firstOrderOnly && 'Só no 1º pedido', x.usagePerUser && `${x.usagePerUser} por cliente`)], ['Cidade', 'city', cidade], ['Usos', (x) => `${c.num(x._count.redemptions)}${x.usageLimit ? ` de ${c.num(x.usageLimit)}` : ''}`], ['Validade', (x) => (x.endsAt ? c.day(x.endsAt) : 'Sem prazo')], ['Situação', (x) => noAr(c, x, 'Ativo', 'Inativo')], ['Ação', (x) => c.acao(x.isActive ? 'desativarCupom' : 'reativarCupom', { id: x.id })]], { empty: 'Nenhum cupom da plataforma.' }),
        ];
      },
    },
    {
      id: 'banners', nome: 'Banners',
      async ver(c) {
        const r = await c.get('GET /banners');
        return [
          c.acao('criarBanner', {}, {}, r),
          c.table(r.banners, [['Banner', (x) => c.lines(c.bold(x.title), x.imagemUrl && c.ext(x.imagemUrl, 'Ver a imagem'), x.linkUrl && c.muted(x.linkUrl))], ['Onde', (x) => c.lines(`${BANNER[x.placement]}${x.category ? ` (${x.category.name})` : ''}`, c.muted(cidade(x.city)), c.muted(x.store?.name))], ['Ordem', 'sortOrder', c.num], ['Resultado', (x) => c.lines(`${c.num(x.impressions)} exibições`, c.muted(`${c.num(x.clicks)} cliques (${taxa(c, x)})`))], ['Até', (x) => (x.endsAt ? c.day(x.endsAt) : 'Sem prazo')], ['Situação', (x) => noAr(c, x, 'No ar', 'Fora do ar')], ['Ações', (x) => [c.acao(x.isActive ? 'tirarBanner' : 'publicarBanner', { id: x.id }), c.acao('excluirBanner', { id: x.id })]]], { empty: 'Nenhum banner.' }),
        ];
      },
    },
    {
      id: 'impulsionamento', nome: 'Impulsionamento',
      async ver(c) {
        const r = await c.get('GET /impulsionamento');
        return [
          c.stats([['Receita acumulada', c.money(r.receitaCents)], ['No ar agora', c.num(r.ativos.length)]]), c.acao('criarPacote'),
          c.section('Pacotes', c.table(r.pacotes, [['Pacote', (x) => c.lines(c.bold(x.name), c.muted(x.description), !x.isActive && c.pill('Fora da vitrine'))], ['Posição', 'placement', c.label(DESTAQUE)], ['Preço', 'priceCents', c.money], ['Duração', (x) => c.plural(x.durationDays, 'dia', 'dias')], ['Prioridade', 'priority', c.num], ['Vendas', '_count.boosts', c.num], ['Ações', (x) => [c.acao('editarPacote', { id: x.id }, { ...x, price: x.priceCents / 100 }), c.acao(x.isActive ? 'tirarPacote' : 'venderPacote', { id: x.id })]]], { empty: 'Sem pacote, o lojista não tem o que comprar.' })),
          c.section('No ar agora', c.table(r.ativos, [['Loja', (x) => c.link(x.store.name, `loja/${x.store.id}`)], ['Pacote', 'package.name'], ['Termina em', 'endsAt', c.day], ['Exibições', 'impressions', c.num], ['Cliques', (x) => `${c.num(x.clicks)} (${taxa(c, x)})`], ['Pedidos gerados', 'conversions', c.num]], { empty: 'Nenhum impulsionamento no ar.' })),
        ];
      },
    },
    {
      id: 'notificacoes', nome: 'Notificações',
      async ver(c) {
        const r = await c.get('GET /notificacoes');
        return [
          c.text(`Só recebe quem aceitou novidades e tem o app: hoje, ${c.plural(r.alcancaveis, 'pessoa', 'pessoas')}.`), c.acao('contarAlcance', {}, {}, r), c.acao('enviarCampanha', {}, {}, r),
          c.section('Enviadas', c.table(r.campanhas, [['Mensagem', (x) => c.lines(c.bold(x.title), x.body, x.linkUrl && c.muted(`Abre ${x.linkUrl}`))], ['Público', 'publico'], ['Pessoas', 'recipientCount', c.num], ['Situação', (x) => (x.sentAt ? c.lines(c.pill('Enviada', 'ok'), c.when(x.sentAt)) : c.pill('Na fila', 'warning'))]], { empty: 'Nenhuma campanha enviada.' })),
        ];
      },
    },
    {
      id: 'mapas', nome: 'Google Maps',
      async ver(c) {
        const r = await c.get('GET /mapas');
        return [
          r.ligado ? c.text(`Mapa ligado. A chave termina em ${r.final}.`, '') : c.notice('Mapa desligado. Sem a chave, o app só abre o Google Maps por fora.', 'warning'), c.acao('salvarChave'), r.ligado ? c.acao('removerChave') : '',
          c.section('Como criar a chave', c.table([['1', 'Em console.cloud.google.com, crie um projeto e ative a cobrança. O Google pede cartão, mas dá uma cota mensal gratuita.'], ['2', 'Em "APIs e serviços", "Biblioteca", ative a Maps JavaScript API.'], ['3', 'Em "Credenciais", crie uma chave de API.'], ['4', 'Restrinja a chave a Sites, com https://rapidinhoentrega.com.br/*, e só à Maps JavaScript API.'], ['5', 'Copie a chave e cole acima.']], [['Passo', '0'], ['O que fazer', '1']])),
        ];
      },
    },
    {
      id: 'sms', nome: 'Login por SMS',
      async ver(c) {
        const r = await c.get('GET /sms'), s = r.sinal, online = s && Date.now() - new Date(s.em) < 40 * 60_000;
        return [
          !r.ativo ? c.notice(`Desligado: o login ainda usa o código enviado pela plataforma (${r.provedor}). Para ligar, cadastre o segredo SMS_GATEWAY_NUMBER no GitHub e publique o app.`, 'warning') : !online ? c.notice('Celular sem sinal: os clientes não conseguem entrar. Confira se ele está ligado, com internet e com o app aberto.', 'critical') : '',
          c.stats([['Celular da operação', r.numero ? fone(r.numero) : '—', '', online ? 'Online' : 'Sem sinal'], ['Último sinal', c.when(s?.em), '', s?.bateria !== undefined && s?.bateria !== null ? `Bateria ${s.bateria}%` : ''], ['Último login por SMS', c.when(s?.ultimoSms), '', s?.pendentes ? `${s.pendentes} SMS esperando internet` : 'Nada pendente']]),
          c.section('Configurar o app no celular', c.text(`Instale o app Rapidinho SMS${s?.versao ? ` (versão em uso: ${s.versao})` : ''}, informe o servidor e o token, permita receber SMS e tire o app da economia de bateria.`), r.temToken ? c.acao('verToken') : c.text('Token ainda não gerado: sai na próxima publicação do app.')),
        ];
      },
    },
    {
      id: 'auditoria', nome: 'Auditoria',
      async ver(c) {
        const r = await c.get('GET /auditoria', {}, { page: c.q.page });
        return [
          c.section('Histórico', c.table(r.registros, [['Quando', 'createdAt', c.when], ['Quem', (x) => c.lines(x.actor?.name || 'Sistema', /^fuse.control/i.test(x.userAgent || '') && c.muted(x.userAgent))], ['Ação', 'action', c.label(ACAO)], ['Alvo', (x) => c.lines(x.entityType, c.muted(x.entityId))], ['Endereço IP', 'ipAddress']], { empty: 'Nada registrado.' }), c.paginas(r.pagina, r.paginas, r.total)),
          c.section('Acessos como outro usuário', c.table(r.acessos, [['Quem entrou', 'impersonator.name'], ['Como quem', 'impersonated.name'], ['Motivo', 'reason'], ['Início', 'startedAt', c.when], ['Situação', (x) => (x.endedAt ? 'Encerrado' : c.pill('Em andamento', 'warning'))]], { empty: 'Nenhum acesso.' })),
        ];
      },
    },
  ],
  acoes: {
    cancelarPedido: { chamada: 'POST /pedidos/:orderId/cancelar', rotulo: 'Cancelar pedido', campos: motivo('Motivo (o cliente recebe)'), botao: 'Cancelar pedido', aviso: 'Cliente, loja e entregador são avisados. Estoque e cupom voltam.', perigo: true, sensivel: true, mostrar: recado },
    ocultarAvaliacao: { chamada: 'POST /avaliacoes/:reviewId/ocultar', rotulo: 'Ocultar comentário', aviso: 'Só para ofensa. A nota continua na média.' },
    mostrarAvaliacao: { chamada: 'POST /avaliacoes/:reviewId/mostrar', rotulo: 'Mostrar comentário' },
    aprovarLoja: { chamada: 'POST /lojas/:storeId/decidir', rotulo: 'Aprovar loja', corpo: () => ({ approved: 'true' }), aviso: 'A loja entra no ar na hora.', mostrar: recado },
    recusarLoja: { chamada: 'POST /lojas/:storeId/decidir', rotulo: 'Recusar cadastro', campos: motivo('Motivo'), corpo: (b) => ({ ...b, approved: 'false' }), perigo: true },
    suspenderLoja: { chamada: 'POST /lojas/:storeId/suspensao', rotulo: 'Suspender loja', campos: motivo('Motivo'), aviso: 'Sai do ar e a equipe da loja é desconectada.', perigo: true, sensivel: true },
    reativarLoja: { chamada: 'POST /lojas/:storeId/suspensao', rotulo: 'Reativar loja' },
    aprovarEntregador: { chamada: 'POST /entregadores/:courierId/decidir', rotulo: 'Aprovar', corpo: () => ({ approved: 'true' }), aviso: 'Confira os documentos antes. Aprovado já recebe corridas.' },
    recusarEntregador: { chamada: 'POST /entregadores/:courierId/decidir', rotulo: 'Recusar', campos: motivo('Motivo'), corpo: (b) => ({ ...b, approved: 'false' }), perigo: true },
    suspenderEntregador: { chamada: 'POST /entregadores/:courierId/suspensao', rotulo: 'Suspender', aviso: 'Sai da fila de corridas na hora.', perigo: true },
    reativarEntregador: { chamada: 'POST /entregadores/:courierId/suspensao', rotulo: 'Reativar' },
    alterarPapel: { chamada: 'POST /usuarios/:userId/papel', rotulo: 'Mudar papel', campos: [['role', 'Papel', 'escolha', { opcoes: PAPEL, req: true }]], aviso: 'A pessoa precisa entrar de novo.', sensivel: true },
    gerarSenha: { chamada: 'POST /usuarios/:userId/senha', rotulo: 'Gerar senha provisória', campos: [['email', 'E-mail de acesso', 'email', { req: true }]], aviso: 'A senha atual deixa de valer. A nova aparece uma vez só.', perigo: true, sensivel: true, feito: 'Senha gerada.', mostrar: recado },
    bloquearUsuario: { chamada: 'POST /usuarios/:userId/bloqueio', rotulo: 'Bloquear', aviso: 'A pessoa é desconectada na hora.', perigo: true, sensivel: true },
    desbloquearUsuario: { chamada: 'POST /usuarios/:userId/bloqueio', rotulo: 'Desbloquear' },
    criarCidade: { chamada: 'POST /cidades', rotulo: 'Nova cidade', campos: CIDADE },
    editarCidade: { chamada: 'POST /cidades/:id', rotulo: 'Editar', campos: CIDADE },
    abrirCidade: { chamada: 'POST /cidades/:id/alternar', rotulo: 'Abrir', aviso: 'A cidade passa a aparecer no app.' },
    fecharCidade: { chamada: 'POST /cidades/:id/alternar', rotulo: 'Fechar', aviso: 'A cidade some do app. As lojas continuam cadastradas.', perigo: true, sensivel: true },
    criarPlano: { chamada: 'POST /planos', rotulo: 'Novo plano', campos: PLANO },
    editarPlano: { chamada: 'POST /planos/:id', rotulo: 'Editar', campos: PLANO, aviso: 'A nova comissão vale só para os próximos pedidos.', sensivel: true },
    desativarPlano: { chamada: 'POST /planos/:id/alternar', rotulo: 'Desativar', aviso: 'Quem já assinou continua nele.', perigo: true },
    reativarPlano: { chamada: 'POST /planos/:id/alternar', rotulo: 'Reativar' },
    baixarFatura: { chamada: 'POST /faturas/:id/paga', rotulo: 'Marcar como paga', aviso: 'Use quando o lojista pagou por fora. Se a loja estava suspensa só por falta de pagamento, ela volta ao ar.', sensivel: true, mostrar: recado },
    criarCupom: { chamada: 'POST /cupons', rotulo: 'Novo cupom', campos: [['code', 'Código', 'texto', { req: true, ex: 'BEMVINDO' }], ['description', 'Descrição', 'texto', { max: 200, largo: true }], ['discountType', 'Tipo', 'escolha', { opcoes: DESCONTO, req: true, padrao: 'PERCENTAGE' }], ['discountValue', 'Desconto', 'dec', { dica: 'Em % no percentual, em reais no valor fixo. Vazio no frete grátis.' }], ['maxDiscount', 'Teto do desconto', 'reais', { dica: 'Sem teto, um pedido grande vira prejuízo.' }], ['minOrder', 'Pedido mínimo', 'reais'], ['cityId', 'Cidade', 'escolha', { opcoes: listaDe('cidades'), nenhum: 'Todas' }], ['usageLimit', 'Limite de usos', 'int', { dica: 'Vazio é sem limite.' }], ['usagePerUser', 'Usos por cliente', 'int', { padrao: 1 }], ['startsAt', 'Começa em', 'data'], ['endsAt', 'Vale até', 'fimdodia'], ['firstOrderOnly', 'Só no primeiro pedido', 'sim'], ['isActive', 'Ativo', 'sim', { padrao: true }]], sensivel: true },
    desativarCupom: { chamada: 'POST /cupons/:id/alternar', rotulo: 'Desativar', perigo: true },
    reativarCupom: { chamada: 'POST /cupons/:id/alternar', rotulo: 'Reativar' },
    criarBanner: { chamada: 'POST /banners', rotulo: 'Novo banner', campos: [['title', 'Título', 'texto', { req: true, max: 120, largo: true }], ['imagem', 'Imagem', 'arquivo', { req: true, aceita: 'image/png,image/jpeg,image/webp,image/avif', dica: 'Já recortada em faixa larga, 21 por 9 (por exemplo 2100 x 900). Até 8 MB.' }], ['linkUrl', 'Abre ao tocar', 'url'], ['placement', 'Onde aparece', 'escolha', { opcoes: BANNER, req: true, padrao: 'TOP' }], ['categoryId', 'Categoria', 'escolha', { opcoes: listaDe('categorias'), nenhum: 'Todas', dica: 'Só vale na tela de categoria.' }], ['cityId', 'Cidade', 'escolha', { opcoes: listaDe('cidades'), nenhum: 'Todas' }], ['storeId', 'Loja em destaque', 'escolha', { opcoes: listaDe('lojas'), nenhum: 'Nenhuma' }], ['sortOrder', 'Ordem', 'int', { padrao: 0 }], ['startsAt', 'Começa em', 'data'], ['endsAt', 'Vai até', 'fimdodia'], ['isActive', 'No ar', 'sim', { padrao: true }]], tempo: 120_000 },
    publicarBanner: { chamada: 'POST /banners/:id/alternar', rotulo: 'Pôr no ar' },
    tirarBanner: { chamada: 'POST /banners/:id/alternar', rotulo: 'Tirar do ar' },
    excluirBanner: { chamada: 'POST /banners/:id/excluir', rotulo: 'Excluir', aviso: 'Apaga de vez, com os números de exibição e clique.', perigo: true, sensivel: true },
    criarPacote: { chamada: 'POST /pacotes', rotulo: 'Novo pacote', campos: PACOTE },
    editarPacote: { chamada: 'POST /pacotes/:id', rotulo: 'Editar', campos: PACOTE, aviso: 'O que já foi comprado não muda.' },
    tirarPacote: { chamada: 'POST /pacotes/:id/alternar', rotulo: 'Tirar da vitrine' },
    venderPacote: { chamada: 'POST /pacotes/:id/alternar', rotulo: 'Pôr à venda' },
    contarAlcance: { chamada: 'POST /notificacoes/alcance', rotulo: 'Quantas pessoas recebem?', campos: PUBLICO, botao: 'Contar', feito: 'Contagem feita. Nada foi enviado.', mostrar: recado },
    enviarCampanha: { chamada: 'POST /notificacoes', rotulo: 'Nova campanha', campos: [['title', 'Título', 'texto', { req: true, max: 60, largo: true }], ['body', 'Mensagem', 'area', { req: true, max: 180 }], ['linkUrl', 'Abre no app', 'texto', { ex: '/palmital-pr', dica: 'Caminho dentro do app, começando com /. Link para fora não é aceito.' }], ...PUBLICO], botao: 'Enviar', aviso: 'Vai para o celular das pessoas e não tem como desfazer.', sensivel: true, mostrar: recado },
    salvarChave: { chamada: 'POST /mapas', rotulo: 'Salvar chave', campos: [['chave', 'Chave da API', 'senha', { req: true, dica: 'Começa com AIza.' }]], sensivel: true },
    removerChave: { chamada: 'POST /mapas', rotulo: 'Remover chave', corpo: () => ({ remover: '1' }), aviso: 'O mapa some da tela do pedido.', perigo: true, sensivel: true },
    verToken: { chamada: 'POST /sms/token', rotulo: 'Mostrar servidor e token', aviso: 'Quem tem este token consegue confirmar o login de qualquer número. Fica registrado na auditoria.', perigo: true, sensivel: true, feito: 'Não compartilhe.', mostrar: recado },
  },
};
