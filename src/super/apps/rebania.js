const ETAPA = { lead: 'Negociação', onboarding: ['Em implantação', 'warning'], active: ['Ativo', 'ok'], suspended: ['Suspenso', 'critical'], churned: 'Encerrado' };
// Para onde cada etapa pode ir; o app recusa o resto.
const PASSA = { lead: ['onboarding', 'churned'], onboarding: ['active', 'suspended', 'churned'], active: ['suspended', 'churned'], suspended: ['active', 'churned'], churned: ['active'] };
const ACESSO = { full: ['Completo', 'ok'], read_only: ['Somente leitura', 'critical'] };
const CONTRATO = { draft: 'Rascunho', active: ['Ativo', 'ok'], suspended: ['Suspenso', 'warning'], ended: 'Encerrado' };
const FATURA = { pending: ['A vencer', 'warning'], overdue: ['Vencida', 'critical'], paid: ['Paga', 'ok'], failed: ['Falhou', 'critical'], cancelled: 'Cancelada' };
const TIPO = { implementation: 'Implantação', monthly: 'Mensalidade', credits: 'Créditos', other: 'Outro' };
const CHAMADO = { open: ['Aguardando equipe', 'warning'], waiting_customer: 'Aguardando cliente', resolved: ['Resolvido', 'ok'], closed: 'Fechado' };
const PRIORIDADE = { low: 'Baixa', normal: 'Normal', high: ['Alta', 'warning'], urgent: ['Urgente', 'critical'] };
const CANAL = { app: 'Aplicativo', whatsapp: 'WhatsApp', email: 'E-mail', phone: 'Telefone', other: 'Outro' };
const PRAZO = { met: ['No prazo', 'ok'], ok: ['No prazo', 'ok'], at_risk: ['Perto do fim', 'warning'], breached: ['Estourado', 'critical'] };
const TAREFA = { todo: 'A fazer', doing: ['Fazendo', 'warning'], done: ['Feita', 'ok'], skipped: 'Pulada' };
const CAPACIDADE = { farms: 'Fazendas', activeAnimals: 'Animais ativos', users: 'Usuários', mediaGb: 'Fotos e anexos (GB)' };
const USO = { ok: ['Dentro', 'ok'], near: ['Perto do limite', 'warning'], over: ['Passou', 'critical'], unlimited: 'Sem limite' };
const PAPEL = { owner: 'Proprietário', manager: 'Gerente', field: 'Funcionário de campo', veterinarian: 'Veterinário ou inseminador', finance: 'Administrativo' };
const EQUIPE = { admin: 'Administrador', finance: 'Financeiro', support: 'Suporte', onboarding: 'Implantação' };
const EMAIL = { queued: 'Na fila', sent: ['Enviado', 'ok'], delivered: ['Entregue', 'ok'], failed: ['Falhou', 'critical'], bounced: ['Voltou', 'critical'], skipped: ['Não enviado', 'warning'] };
const NIVEL = { info: 'Informação', warning: ['Atenção', 'warning'], maintenance: ['Manutenção', 'warning'] };
const GRAVIDADE = { critical: ['Urgente', 'critical'], warning: ['Atenção', 'warning'], info: 'Informação' };
const LANCAMENTO = { grant: 'Concessão', purchase: 'Compra', adjustment: 'Ajuste', reserve: 'Reserva', consume: 'Uso', release: 'Devolução da reserva', refund: 'Estorno' };
const PEDIDO = { pending: ['Aguardando', 'warning'], approved: ['Aprovado', 'ok'], denied: ['Negado', 'critical'], cancelled: 'Cancelado', paid: ['Pago', 'ok'], failed: ['Falhou', 'critical'] };
const ANIMAL = { active: 'Ativos', sold: 'Vendidos', dead: 'Mortos', culled: 'Descartados', transferred_out: 'Transferidos' };
const FUSOS = { 'America/Sao_Paulo': 'Brasília', 'America/Cuiaba': 'Cuiabá', 'America/Campo_Grande': 'Campo Grande', 'America/Manaus': 'Manaus', 'America/Porto_Velho': 'Porto Velho', 'America/Boa_Vista': 'Boa Vista', 'America/Rio_Branco': 'Rio Branco', 'America/Belem': 'Belém', 'America/Araguaina': 'Araguaína', 'America/Fortaleza': 'Fortaleza', 'America/Bahia': 'Salvador', 'America/Recife': 'Recife', 'America/Maceio': 'Maceió' };
const PRECO = { ask: 'Pergunta ao assistente' };

const motivo = (min = 3) => ['reason', 'Motivo (fica na auditoria do Rebania)', 'texto', { req: true, max: 300, largo: true, dica: `Pelo menos ${min} letras.` }];
const emReais = (c) => (c === null || c === undefined ? null : c / 100);
const dia = (v, fim) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? new Date(`${v}T${fim ? '23:59:59' : '00:00:00'}-03:00`).toISOString() : undefined);
const pessoas = (d) => d.equipe.map((x) => [x.userId, x.name]);
const equipe = async (c) => (await c.get('GET /staff')).items;
const planos = async (c) => (await c.get('GET /plans')).items;
const modelos = async (c) => (await c.get('GET /onboarding-templates')).items;
const limites = Object.entries(CAPACIDADE).map(([k, l]) => [`limits.${k}`, l, 'int', { dica: 'Vazio é sem limite.' }]);
const cadastro = [
  ['document', 'CPF ou CNPJ', 'texto', { nulo: true, max: 20 }], ['phone', 'Telefone', 'texto', { nulo: true, max: 30 }], ['city', 'Cidade', 'texto', { nulo: true, max: 80 }], ['state', 'Estado (sigla)', 'texto', { nulo: true, max: 2 }],
  ['accountManagerId', 'Responsável na equipe', 'escolha', { nulo: true, opcoes: pessoas, nenhum: 'Ninguém', de: 'accountManager.id' }],
];
const contato = [['name', 'Nome', 'texto', { req: true, max: 120 }], ['email', 'E-mail', 'email', { nulo: true }], ['phone', 'Telefone', 'texto', { nulo: true, max: 30 }], ['role', 'Função', 'texto', { nulo: true, max: 60 }], ['billing', 'Recebe as faturas', 'sim']];
const plano = [['name', 'Nome', 'texto', { req: true, max: 80 }], ['description', 'Descrição', 'area', { nulo: true, max: 1000 }], ['implementation', 'Implantação (R$)', 'reais', { nulo: true }], ['monthly', 'Mensalidade (R$)', 'reais', { nulo: true }], ...limites];
const etapa = [['title', 'O que fazer', 'texto', { req: true, max: 160, largo: true }], ['description', 'Detalhes', 'area', { max: 1000 }], ['assigneeUserId', 'Responsável', 'escolha', { nulo: true, opcoes: pessoas, nenhum: 'Ninguém', de: 'assignee.id' }], ['dueOn', 'Prazo', 'data', { nulo: true }]];
// Modelo de implantação: uma etapa por linha, "título | detalhes".
const linhasDeEtapas = ['steps', 'Etapas, uma por linha (título | detalhes)', 'linhas', { req: true, linhas: 10 }];
const lerEtapas = ({ steps, ...b }) => ({ ...b, steps: steps.map((l) => { const [title, ...d] = l.split('|'); return { title: title.trim(), ...(d.length ? { description: d.join('|').trim() } : {}) }; }) });
const escreverEtapas = (m) => ({ name: m.name, steps: m.steps.map((s) => (s.description ? `${s.title} | ${s.description.replace(/\n/g, ' ')}` : s.title)) });

const capacidade = (c, l) => c.lines(...Object.entries(l || {}).filter(([k]) => CAPACIDADE[k]).map(([k, v]) => `${CAPACIDADE[k]}: ${c.num(v)}`)) || '—';
const alertas = (c, lista) => c.table(lista, [['Gravidade', 'severity', c.status(GRAVIDADE)], ['Aviso', (x) => c.lines(c.bold(x.title), c.muted(x.detail))], ['Onde resolver', (x) => (x.href ? c.link('Abrir', x.href.replace('/console/', '')) : '—')]], { empty: 'Nenhum alerta. Tudo certo por aqui.' });
const convite = (r, ui) => ui.card(ui.text(r.emailQueued ? 'O convite foi por e-mail. Se precisar, envie também este link:' : 'O e-mail não saiu (envio desligado). Envie este link ao proprietário:'), ui.pre(r.acceptUrl), ui.text(`Vale até ${ui.when(r.expiresAt)}.`));
const acoesFatura = (c, x) => (['pending', 'overdue', 'failed'].includes(x.displayStatus) ? c.row(c.acao('baixarFatura', { id: x.id }), c.acao('cancelarFatura', { id: x.id }), c.acao('reenviarFatura', { id: x.id }), c.acao('editarFatura', { id: x.id }, { ...x, vencimento: x.dueOn })) : c.acao('editarFatura', { id: x.id }, x, {}, { rotulo: 'Editar link e notas' }));
const colunasFatura = (c) => [['Vencimento', 'dueOn', c.day], ['Tipo', 'kind', c.label(TIPO)], ['Descrição', (x) => c.lines(x.description, c.muted(x.reference), c.muted(x.notes), x.paymentUrl && c.ext(x.paymentUrl, 'Link de pagamento'))], ['Valor', 'amountCents', c.money], ['Situação', 'displayStatus', c.status(FATURA)], ['Paga em', 'paidAt', c.when], ['Ações', (x) => acoesFatura(c, x)]];
const colunasChamado = (c, cliente = true) => [
  ['Chamado', (x) => c.link(`#${x.number} ${x.subject}`, `chamado/${x.id}`)], ...(cliente ? [['Cliente', (x) => c.link(x.organizationName, `cliente/${x.organizationId}`)]] : []), ['Situação', 'status', c.status(CHAMADO)], ['Prioridade', 'priority', c.status(PRIORIDADE)],
  ...(cliente ? [['Canal', 'channel', c.label(CANAL)], ['Responsável', 'assignee.name'], ['1ª resposta', 'sla.firstResponse', c.status(PRAZO)], ['Solução', 'sla.resolution', c.status(PRAZO)], ['Última mensagem', (x) => c.lines(c.when(x.lastMessageAt), c.muted({ customer: 'do cliente', staff: 'da equipe', system: 'do sistema' }[x.lastMessageBy]))]] : []), ['Aberto', 'createdAt', c.when],
];

module.exports = {
  id: 'rebania',
  raiz: '/internal/v1/platform',
  paginas: [
    {
      id: '', nome: 'Visão geral',
      async ver(c) {
        const o = await c.get('GET /overview');
        return [
          c.stats([
            ['Clientes ativos', c.num(o.customers.byStage.active), '', `${c.num(o.customers.newThisMonth)} novos e ${c.num(o.customers.churnedThisMonth)} encerrados no mês`], ['Em implantação', c.num(o.customers.byStage.onboarding), '', `${c.num(o.onboarding.overdueSteps)} etapas atrasadas`],
            ['Receita por mês', c.money(o.finance.mrrCents)], ['Recebido no mês', c.money(o.finance.receivedThisMonthCents)], ['A receber', c.money(o.finance.receivableCents)], ['Vencido', c.money(o.finance.overdueCents), o.finance.overdueCents ? 'critical' : '', `${c.num(o.finance.overdueCount)} faturas`],
            ['Chamados abertos', c.num(o.support.active), o.support.breached ? 'critical' : '', `${c.num(o.support.waitingTeam)} esperando a equipe, ${c.num(o.support.unassigned)} sem responsável, ${c.num(o.support.breached)} fora do prazo`],
            ['Pessoas usando em 7 dias', c.num(o.usage.activeUsers7d)], ['Perguntas à IA em 30 dias', c.num(o.usage.aiQuestions30d), '', `${c.num(o.usage.aiCredits30d)} créditos`],
          ]),
          c.section('Alertas', alertas(c, o.alerts)),
          c.section('Clientes por etapa', c.table(Object.entries(o.customers.byStage), [['Etapa', ([k]) => c.link(c.status(ETAPA)(k), 'clientes', { stage: k })], ['Clientes', ([, n]) => c.num(n)]])),
        ];
      },
    },
    {
      id: 'clientes', nome: 'Clientes',
      async ver(c) {
        const [r, eq, mods] = await Promise.all([c.get('GET /customers', {}, { search: c.q.search, stage: c.q.stage, access: c.q.access, manager: c.q.manager, demo: c.q.demo }), equipe(c), modelos(c)]);
        return [
          c.filtros([['search', 'Buscar por nome, documento ou cidade'], ['stage', 'Etapa', 'escolha', { opcoes: ETAPA, nenhum: 'Todas' }], ['access', 'Acesso', 'escolha', { opcoes: ACESSO, nenhum: 'Todos' }], ['manager', 'Responsável', 'escolha', { opcoes: eq.map((x) => [x.userId, x.name]), nenhum: 'Todos' }], ['demo', 'Demonstração', 'escolha', { opcoes: { include: 'Incluir', only: 'Só demonstração' }, nenhum: 'Fora' }]]),
          c.table(r.items, [
            ['Cliente', (x) => c.lines(c.link(x.name, `cliente/${x.id}`), c.muted([x.city, x.state].filter(Boolean).join(', ')), x.isDemo && c.pill('Demonstração'))], ['Etapa', 'stage', c.status(ETAPA)], ['Acesso', 'accessMode', c.status(ACESSO)], ['Contrato', (x) => (x.contract ? c.lines(x.contract.plan, c.muted(c.money(x.contract.monthlyCents))) : '—')],
            ['Tamanho', (x) => c.lines(`${c.num(x.farms)} fazendas`, `${c.num(x.activeAnimals)} animais`, `${c.num(x.members)} pessoas`)], ['Em aberto', (x) => c.lines(c.money(x.openCents), x.overdueCents ? c.pill(`${c.money(x.overdueCents)} vencido`, 'critical') : '')], ['Créditos', 'credits', c.num], ['IA em 30 dias', 'aiQuestions30d', c.num],
            ['Implantação', (x) => (x.onboarding ? `${x.onboarding.done} de ${x.onboarding.total}` : '—')], ['Chamados', 'openTickets', c.num], ['Responsável', 'accountManager.name'],
          ], { empty: 'Nenhum cliente encontrado.' }),
          c.section('Administrar', c.acao('criarCliente', {}, {}, { equipe: eq, modelos: mods }), c.acao('buscarDocumento')),
        ];
      },
    },
    {
      id: 'cliente', nome: 'Cliente', menu: 'clientes', oculta: true,
      async ver(c) {
        const p = { id: c.id };
        const [o, us, notas, sinais, eq, mods, cat, pacotes] = await Promise.all([
          c.get('GET /customers/:id', p), c.get('GET /customers/:id/users', p), c.get('GET /customers/:id/notes', p), c.get('GET /customers/:id/onboarding', p), equipe(c), modelos(c), planos(c), c.get('GET /credit-packages'),
        ]);
        const d = { equipe: eq, modelos: mods, planos: cat.filter((x) => !x.archived), pacotes: pacotes.items, contratos: o.contracts };
        const vivo = o.contracts.filter((x) => x.status !== 'ended');
        c.titulo(o.name, [o.city, o.state].filter(Boolean).join(', '), [c.url('clientes'), 'Clientes']);
        return [
          o.accessMode === 'read_only' ? c.notice(`Acesso somente leitura desde ${c.when(o.accessChangedAt)}${o.accessReason ? `: ${o.accessReason}` : ''}`, 'critical') : '',
          c.stats([['Etapa', c.status(ETAPA)(o.stage)], ['Acesso', c.status(ACESSO)(o.accessMode)], ['Mensalidade', c.money(o.currentMonthlyCents)], ['Créditos de IA', c.num(o.credits.balance)], ['Última atividade', c.when(o.lastActivityAt)]]),
          c.kv([['CPF ou CNPJ', o.document], ['Telefone', o.phone], ['Responsável na equipe', o.accountManager?.name], ['Cliente desde', c.day(o.createdAt)], ['Endereço curto', o.slug], ['Demonstração', c.yes(o.isDemo)]]),
          c.section('Administrar', c.acao('editarCliente', p, o, d), c.acao('mudarEtapa', p, {}, { etapas: PASSA[o.stage] || [] }), c.acao('convidarDono', p), c.acao('anotar', p), c.row(c.botao('Linha do tempo', `historico/${o.id}`), c.botao('Faturas no financeiro', 'cobranca', { orgId: o.id }), c.botao('E-mails enviados', 'emails', { orgId: o.id }))),
          c.section('Capacidade contratada', c.table(o.capacity, [['Item', 'key', c.label(CAPACIDADE)], ['Em uso', 'used', c.num], ['Limite', (x) => (x.limit === null ? 'Sem limite' : c.num(x.limit))], ['Uso', (x) => (x.ratio === null ? '—' : c.pct(Math.round(x.ratio * 100)))], ['Situação', 'status', c.status(USO)]])),
          c.section('Fazendas', c.table(o.farms, [['Fazenda', 'name'], ['Fuso', 'timezone', c.label(FUSOS)], ['Arquivada', 'archived', c.yes], ['Criada', 'createdAt', c.day], ['Suporte', (x) => (o.supportGrants.some((g) => g.active) ? c.link('Ver resumo', `fazenda/${o.id}/${x.id}`) : c.muted('Precisa de permissão do dono'))]]), c.acao('novaFazenda', p)),
          c.section('Contratos', c.table(o.contracts, [
            ['Plano', (x) => c.lines(c.bold(x.plan), x.planVersion && c.muted(`versão ${x.planVersion}`), c.muted(x.notes))], ['Situação', 'status', c.status(CONTRATO)], ['Implantação', 'implementationCents', c.money], ['Mensalidade', 'monthlyCents', c.money], ['Capacidade', (x) => capacidade(c, x.limits)], ['Período', (x) => c.lines(c.day(x.startsOn), x.endsOn && `até ${c.day(x.endsOn)}`)], ['Dia da cobrança', 'billingDay'],
            ['Aditivos', (x) => (x.amendments.length ? c.lines(...x.amendments.map((a) => `${c.day(a.effectiveOn)}: ${a.description}${a.monthlyCents === null ? '' : ` (${c.money(a.monthlyCents)})`}`)) : '—')],
            ['Ações', (x) => (x.status === 'ended' ? '—' : c.row(c.acao('editarContrato', { id: x.id }, x), c.acao('aditivo', { id: x.id }), c.acao('situacaoContrato', { id: x.id })))],
          ], { empty: 'Nenhum contrato.' }), c.acao('novoContrato', p, {}, d), vivo.length ? c.text('Ativar um contrato encerra o que estiver em vigor.') : ''),
          c.section('Faturas', c.table(o.invoices, colunasFatura(c), { empty: 'Nenhuma fatura.' }), c.acao('novaFatura', p, {}, d), c.acao('rodarCobranca', {}, { organizationId: o.id }, {}, { rotulo: 'Rodar a cobrança deste cliente agora' })),
          c.section('Créditos de IA', c.acao('creditos', p), c.acao('pedidoCreditos', p, {}, d),
            c.table(o.credits.orders, [['Pedido', 'createdAt', c.when], ['Créditos', 'credits', c.num], ['Valor', 'priceCents', c.money], ['Situação', 'status', c.status(PEDIDO)]], { empty: 'Nenhum pedido de créditos.' }),
            c.fold('Extrato (últimos 100)', c.table(o.credits.ledger, [['Quando', 'createdAt', c.when], ['Tipo', 'kind', c.label(LANCAMENTO)], ['Quantidade', 'amount', c.num], ['Saldo', 'balanceAfter', c.num], ['Nota', 'note'], ['Ação', (x) => (x.kind === 'consume' && x.reservationId ? c.acao('estornar', { id: x.reservationId }) : '—')]]))),
          c.section('Pessoas', c.table(us.items, [
            ['Pessoa', (x) => c.lines(c.bold(x.name), c.muted(x.email), x.disabled && c.pill('Desativada', 'critical'), x.mustChangePassword && c.pill('Senha provisória', 'warning'))], ['Papel', 'role', c.label(PAPEL)], ['Fazendas', (x) => (x.allFarms ? 'Todas' : c.num(x.farms))], ['Último uso', 'lastSeenAt', c.when], ['Sessões', 'activeSessions', c.num], ['Desde', 'memberSince', c.day],
            ['Ações', (x) => { const u = { userId: x.userId }; return x.disabled ? c.acao('ativarUsuario', u) : c.row(c.acao('linkSenha', u), c.acao('encerrarSessoes', u), c.acao('desativarUsuario', u)); }],
          ], { empty: 'Ninguém entrou ainda.' }), o.pendingInvitations.length ? c.table(o.pendingInvitations, [['Convite aberto para', 'email'], ['Papel', 'role', c.label(PAPEL)], ['Vale até', 'expiresAt', c.when]]) : ''),
          c.section('Contatos', c.table(o.contacts, [['Nome', 'name', c.bold], ['E-mail', 'email'], ['Telefone', 'phone'], ['Função', 'role'], ['Recebe faturas', 'billing', c.yes], ['Ações', (x) => { const k = { id: c.id, contactId: x.id }; return c.row(c.acao('editarContato', k, x), c.acao('arquivarContato', k)); }]], { empty: 'Nenhum contato.' }), c.acao('novoContato', p)),
          c.section('Implantação', c.table(sinais.signals, [['O que já aconteceu no app', 'label'], ['Feito', (x) => (x.done ? c.pill('Sim', 'ok') : c.pill('Ainda não'))]]),
            c.table(o.onboarding, [['Etapa', (x) => c.lines(c.bold(x.title), c.muted(x.description))], ['Situação', 'status', c.status(TAREFA)], ['Responsável', 'assignee.name'], ['Prazo', 'dueOn', c.day], ['Feita em', 'doneAt', c.day], ['Ação', (x) => c.acao('editarEtapa', { stepId: x.id }, x, d)]], { empty: 'Nenhuma etapa.' }), c.acao('novaEtapa', p, {}, d), c.acao('aplicarModelo', p, {}, d)),
          c.section('Chamados', c.table(o.tickets, colunasChamado(c, false), { empty: 'Nenhum chamado.' }), c.acao('registrarChamado', p)),
          c.section('Acesso de suporte', c.text('Para ver o resumo de uma fazenda, o proprietário precisa aprovar o pedido no aplicativo.'),
            c.table(o.accessRequests, [['Pedido', 'createdAt', c.when], ['Quem pediu', 'platformUserName'], ['Motivo', 'reason'], ['Horas', 'hours', c.num], ['Situação', 'status', c.status(PEDIDO)], ['Ação', (x) => (x.status === 'pending' ? c.acao('cancelarPedido', { id: x.id }) : '—')]], { empty: 'Nenhum pedido.' }),
            o.supportGrants.length ? c.table(o.supportGrants, [['Permissão para', 'platformUserName'], ['Motivo', 'reason'], ['Vale até', 'expiresAt', c.when], ['Em vigor', 'active', c.yes]]) : '', c.acao('pedirAcesso', p)),
          c.section('Anotações da equipe', c.table(notas.items, [['Quando', 'createdAt', c.when], ['Quem', 'author'], ['Anotação', 'body']], { empty: 'Nenhuma anotação.' })),
        ];
      },
    },
    {
      id: 'historico', nome: 'Linha do tempo', menu: 'clientes', oculta: true,
      async ver(c) {
        const r = await c.get('GET /customers/:id/timeline', { id: c.id }, { before: c.q.before });
        c.titulo('Linha do tempo', '', [c.url(`cliente/${c.id}`), 'Cliente']);
        return [
          c.table(r.items, [['Quando', 'createdAt', c.when], ['O que', 'action'], ['Quem', (x) => (x.actor ? c.lines(x.actor.name, x.actor.staff && c.muted('equipe Rebania')) : 'Automático')], ['Onde', 'entityType'], ['Detalhe', (x) => (x.data && Object.keys(x.data).length ? c.fold('Ver', c.pre(x.data)) : '—')]]),
          c.proxima('before', r.items.length === 100 ? r.items.at(-1).createdAt : null),
        ];
      },
    },
    {
      id: 'fazenda', nome: 'Resumo da fazenda', menu: 'clientes', oculta: true,
      async ver(c) {
        const r = await c.get('GET /support/:orgId/farms/:farmId/summary', { orgId: c.id, farmId: c.sub });
        c.titulo(r.farm.name, 'Leitura de suporte', [c.url(`cliente/${c.id}`), 'Cliente']);
        return [
          c.notice(`Acesso permitido pelo proprietário até ${c.when(r.grantExpiresAt)}. Esta leitura fica registrada.`),
          c.stats([...Object.entries(r.animalsByStatus).map(([k, n]) => [`Animais: ${(ANIMAL[k] || k).toLowerCase()}`, c.num(n)]), ['Registros recusados ou em conflito', c.num(r.rejectedOrConflictMutations), r.rejectedOrConflictMutations ? 'warning' : ''], ['Tarefas abertas', c.num(r.openTasks)]]),
          c.kv([['Fuso', c.label(FUSOS)(r.farm.timezone)]]),
        ];
      },
    },
    {
      id: 'implantacoes', nome: 'Implantações',
      async ver(c) {
        const [r, mods] = await Promise.all([c.get('GET /onboarding'), modelos(c)]);
        return [
          c.table(r.items, [
            ['Cliente', (x) => c.link(x.name, `cliente/${x.id}`)], ['Etapa', 'stage', c.status(ETAPA)], ['Andamento', (x) => `${x.done} de ${x.total}`], ['Atrasadas', (x) => (x.overdue ? c.pill(c.num(x.overdue), 'critical') : '0')], ['Próximo passo', (x) => (x.next ? c.lines(x.next.title, c.muted([x.next.assignee, x.next.dueOn && c.day(x.next.dueOn)].filter(Boolean).join(', '))) : '—')],
            ['Já aconteceu', (x) => c.lines(...x.signals.filter((s) => s.done).map((s) => s.label)) || '—'], ['Responsável', 'accountManager'], ['Desde', 'createdAt', c.day],
          ], { empty: 'Nenhuma implantação em andamento.' }),
          c.section('Modelos de etapas', c.table(mods, [['Modelo', 'name', c.bold], ['Etapas', (x) => c.fold(`${x.steps.length} etapas`, c.lines(...x.steps.map((s) => s.title)))], ['Criado', 'createdAt', c.day], ['Ações', (x) => c.row(c.acao('editarModelo', { id: x.id }, escreverEtapas(x)), c.acao('arquivarModelo', { id: x.id }))]], { empty: 'Nenhum modelo.' }), c.acao('novoModelo')),
        ];
      },
    },
    {
      id: 'cobranca', nome: 'Cobrança',
      async ver(c) {
        const r = await c.get('GET /invoices', {}, { status: c.q.status, kind: c.q.kind, orgId: c.q.orgId, from: c.q.from, to: c.q.to });
        return [
          c.stats([['Faturas nesta lista', c.num(r.totals.count)], ['Total', c.money(r.totals.amountCents)], ['Vencido', c.money(r.totals.overdueCents), r.totals.overdueCents ? 'critical' : '']]),
          c.filtros([['status', 'Situação', 'escolha', { opcoes: { open: 'Em aberto', overdue: 'Vencidas', pending: 'A vencer', paid: 'Pagas', cancelled: 'Canceladas', failed: 'Com falha' }, nenhum: 'Todas' }], ['kind', 'Tipo', 'escolha', { opcoes: TIPO, nenhum: 'Todos' }], ['from', 'Vence de', 'data'], ['to', 'até', 'data'], ['orgId', 'Cliente', 'oculto']]),
          c.table(r.items, [['Cliente', (x) => c.link(x.organizationName, `cliente/${x.organizationId}`)], ...colunasFatura(c)], { empty: 'Nenhuma fatura.' }),
          c.acao('rodarCobranca'),
        ];
      },
    },
    {
      id: 'financeiro', nome: 'Financeiro',
      async ver(c) {
        const f = await c.get('GET /finance', {}, { months: c.q.months });
        return [
          c.stats([['Receita por mês', c.money(f.mrrCents), '', `${c.money(f.arrCents)} por ano`], ['Contratos ativos', c.num(f.activeContracts)], ['Recebido no mês', c.money(f.receivedThisMonthCents)], ['A receber', c.money(f.receivableCents)], ['Vencido', c.money(f.overdueCents), f.overdueCents ? 'critical' : '', `${c.num(f.overdueCount)} faturas`], ['Em somente leitura', c.num(f.readOnlyCustomers), f.readOnlyCustomers ? 'warning' : '']]),
          c.filtros([['months', 'Meses', 'escolha', { opcoes: { 6: '6 meses', 12: '12 meses', 24: '24 meses' }, padrao: '12', req: true }]]),
          c.section('Mês a mês', c.table(f.series.slice().reverse(), [['Mês', (x) => x.month.split('-').reverse().join('/')], ['Emitido', 'issuedCents', c.money], ['Recebido', 'receivedCents', c.money], ...Object.entries(TIPO).map(([k, l]) => [l, (x) => c.money(x.byKind[k] || 0)])], { empty: 'Nenhuma fatura no período.' })),
          c.section('Quem mais deve', c.table(f.debtors, [['Cliente', (x) => c.link(x.name, `cliente/${x.id}`)], ['Vencido', 'overdueCents', c.money], ['Desde', 'oldestDueOn', c.day]], { empty: 'Ninguém em atraso.' })),
        ];
      },
    },
    {
      id: 'planos', nome: 'Planos e créditos',
      async ver(c) {
        const [lista, cartoes, pacotes] = await Promise.all([planos(c), c.get('GET /rate-cards'), c.get('GET /credit-packages')]);
        const atual = cartoes.items[0];
        const valores = (x) => ({ ...x, implementation: emReais(x.implementationCents), monthly: emReais(x.monthlyCents) });
        return [
          c.table(lista, [
            ['Plano', (x) => c.lines(c.bold(x.name), c.muted(x.description), x.archived && c.pill('Arquivado'))], ['Versão', (x) => `${x.version} de ${x.versions}`], ['Implantação', 'implementationCents', c.money], ['Mensalidade', 'monthlyCents', c.money], ['Capacidade', (x) => capacidade(c, x.limits)], ['Contratos ativos', 'activeContracts', c.num],
            ['Ações', (x) => c.row(c.acao('novaVersao', { code: x.code }, valores(x)), x.archived ? '' : c.acao('arquivarPlano', { code: x.code }))],
          ], { empty: 'Nenhum plano no catálogo.' }), c.acao('novoPlano'),
          c.section('Quanto custa cada ação da IA', c.table(cartoes.items, [['Versão', 'version'], ['Créditos', (x) => c.lines(...Object.entries(x.actions).map(([k, n]) => `${PRECO[k] || k}: ${c.num(n)}`))], ['Desde', 'createdAt', c.when]], { empty: 'Sem tabela. O assistente fica desligado.' }), c.acao('novaTabela', {}, { actions: Object.entries(atual?.actions || { ask: 1 }).map(([k, n]) => `${k} = ${n}`) })),
          c.section('Pacotes de créditos', c.table(pacotes.items, [['Pacote', 'name', c.bold], ['Créditos', 'credits', c.num], ['Preço', 'priceCents', c.money], ['Ação', (x) => c.acao('arquivarPacote', { id: x.id })]], { empty: 'Nenhum pacote.' }), c.acao('novoPacote')),
        ];
      },
    },
    {
      id: 'suporte', nome: 'Suporte',
      async ver(c) {
        const [r, eq] = await Promise.all([c.get('GET /tickets', {}, { status: c.q.status, priority: c.q.priority, assignee: c.q.assignee }), equipe(c)]);
        return [
          c.filtros([['status', 'Situação', 'escolha', { opcoes: CHAMADO, nenhum: 'Em andamento' }], ['priority', 'Prioridade', 'escolha', { opcoes: PRIORIDADE, nenhum: 'Todas' }], ['assignee', 'Responsável', 'escolha', { opcoes: [['none', 'Sem responsável'], ...eq.map((x) => [x.userId, x.name])], nenhum: 'Todos' }]]),
          c.table(r.items, colunasChamado(c), { empty: 'Nenhum chamado.' }),
          c.text('Para registrar um atendimento que chegou por outro canal, abra a ficha do cliente.'),
        ];
      },
    },
    {
      id: 'chamado', nome: 'Chamado', menu: 'suporte', oculta: true,
      async ver(c) {
        const p = { id: c.id };
        const [t, eq] = await Promise.all([c.get('GET /tickets/:id', p), equipe(c)]);
        c.titulo(`#${t.number} ${t.subject}`, t.organization.name, [c.url('suporte'), 'Suporte']);
        return [
          c.stats([['Situação', c.status(CHAMADO)(t.status)], ['Prioridade', c.status(PRIORIDADE)(t.priority)], ['1ª resposta', c.status(PRAZO)(t.sla.firstResponse), '', c.when(t.firstRespondedAt || t.firstResponseDueAt)], ['Solução', c.status(PRAZO)(t.sla.resolution), '', c.when(t.resolvedAt || t.resolutionDueAt)]]),
          c.kv([['Cliente', c.link(t.organization.name, `cliente/${t.organization.id}`)], ['Etapa do cliente', c.status(ETAPA)(t.organization.stage)], ['Acesso do cliente', c.status(ACESSO)(t.organization.accessMode)], ['Aberto por', t.openedBy], ['Canal', c.label(CANAL)(t.channel)], ['Responsável', t.assignee?.name], ['Aberto em', c.when(t.createdAt)]]),
          c.section('Conversa', c.table(t.messages, [['Quando', 'createdAt', c.when], ['Quem', (x) => c.lines(x.authorKind === 'system' ? 'Sistema' : x.authorName || (x.authorKind === 'staff' ? 'Equipe' : 'Cliente'), x.internal && c.pill('Só a equipe vê', 'warning'), x.channel && c.muted(CANAL[x.channel]))], ['Mensagem', 'body']]), c.acao('responder', p, {}, {}, { aberto: true })),
          c.section('Administrar', c.acao('editarChamado', p, t, { equipe: eq }), c.acao('pedirAcesso', { id: t.organization.id }, { ticketId: t.id })),
          t.accessRequests.length ? c.section('Pedidos de acesso', c.table(t.accessRequests, [['Quando', 'createdAt', c.when], ['Motivo', 'reason'], ['Horas', 'hours', c.num], ['Situação', 'status', c.status(PEDIDO)], ['Ação', (x) => (x.status === 'pending' ? c.acao('cancelarPedido', { id: x.id }) : '—')]])) : '',
          t.activeGrants.length ? c.notice(`O proprietário permitiu o acesso de suporte até ${c.when(t.activeGrants[0].expiresAt)}.`, 'ok') : '',
        ];
      },
    },
    {
      id: 'comunicados', nome: 'Comunicados',
      async ver(c) {
        const [r, cl] = await Promise.all([c.get('GET /announcements'), c.get('GET /customers', {}, { demo: 'include' })]);
        const nome = (id) => cl.items.find((x) => x.id === id)?.name || id;
        return [
          c.acao('novoComunicado', {}, {}, { clientes: cl.items }),
          c.table(r.items, [['Comunicado', (x) => c.lines(c.bold(x.title), x.body)], ['Tipo', 'level', c.status(NIVEL)], ['Para quem', (x) => (x.organizationIds.length ? x.organizationIds.map(nome).join(', ') : 'Todos')], ['Começa', 'startsAt', c.when], ['Termina', 'endsAt', c.when], ['Situação', (x) => (x.archived ? c.pill('Arquivado') : x.live ? c.pill('No ar', 'ok') : c.pill('Fora do ar'))], ['Ação', (x) => (x.archived ? '—' : c.acao('arquivarComunicado', { id: x.id }))]], { empty: 'Nenhum comunicado.' }),
        ];
      },
    },
    {
      id: 'operacao', nome: 'Operação',
      async ver(c) {
        const s = await c.get('GET /ops');
        return [
          c.stats([['Versão', String(s.version).slice(0, 12)], ['No ar há', `${c.num(Math.floor(s.uptimeSeconds / 3600))} h`], ['Banco', c.bytes(s.databaseBytes)], ['Tarefas na fila', c.num(s.jobs.queued), s.jobs.oldestQueuedMinutes > 15 ? 'critical' : '', `${c.num(s.jobs.running)} rodando, a mais antiga há ${c.num(s.jobs.oldestQueuedMinutes)} min`],
            ['Registros recusados em 24 h', c.num(s.syncProblems24h)], ['Pagamentos sem processar', c.num(s.unprocessedPayments), s.unprocessedPayments ? 'warning' : ''], ['Fotos presas', c.num(s.stuckMedia), s.stuckMedia ? 'warning' : '']]),
          c.section('Alertas', alertas(c, s.alerts)),
          c.kv([['E-mail ligado', c.yes(s.mail.enabled)], ['Remetente', s.mail.fromEmail], ['Chave do e-mail', c.yes(s.mail.apiKeyConfigured)], ['Cofre de chaves', c.yes(s.secretsKeyConfigured)], ['Node', s.node]]),
          c.section('Tarefas que falharam', c.table(s.jobs.failed24h, [['Fila', 'queue'], ['Em 24 h', 'count', c.num]], { empty: 'Nenhuma falha em 24 horas.' }), c.fold('Últimas falhas', c.table(s.jobs.recentFailures, [['Quando', 'at', c.when], ['Fila', 'queue'], ['Tentativas', 'attempts', c.num], ['Erro', 'error']]))),
          c.section('E-mails em 24 horas', c.table(Object.entries(s.email24h), [['Situação', ([k]) => c.status(EMAIL)(k)], ['Quantidade', ([, n]) => c.num(n)]], { empty: 'Nenhum e-mail.' }), c.fold('Últimas falhas', c.table(s.recentEmailFailures, [['Quando', 'createdAt', c.when], ['Para', 'toEmail'], ['Modelo', 'template'], ['Erro', 'error'], ['Ação', (x) => c.acao('reenviarEmail', { id: x.id })]])), c.row(c.botao('Todos os e-mails', 'emails'))),
        ];
      },
    },
    {
      id: 'emails', nome: 'E-mails',
      async ver(c) {
        const r = await c.get('GET /emails', {}, { status: c.q.status, orgId: c.q.orgId });
        return [
          c.filtros([['status', 'Situação', 'escolha', { opcoes: EMAIL, nenhum: 'Todas' }], ['orgId', 'Cliente', 'oculto']]),
          c.table(r.items, [['Quando', 'createdAt', c.when], ['Para', 'toEmail'], ['Assunto', (x) => c.lines(x.subject, c.muted(x.template))], ['Situação', 'status', c.status(EMAIL)], ['Tentativas', 'attempts', c.num], ['Enviado', 'sentAt', c.when], ['Entregue', 'deliveredAt', c.when], ['Erro', 'error'], ['Ação', (x) => (['failed', 'skipped', 'bounced'].includes(x.status) ? c.acao('reenviarEmail', { id: x.id }) : '—')]], { empty: 'Nenhum e-mail.' }),
        ];
      },
    },
    {
      id: 'equipe', nome: 'Equipe',
      async ver(c) {
        const r = await c.get('GET /team');
        return [
          c.table(r.items, [
            ['Pessoa', (x) => c.lines(c.bold(x.name), c.muted(x.email), x.disabled && c.pill('Desativada', 'critical'))], ['Papel', 'role', c.label(EQUIPE)], ['Duas etapas', (x) => (x.mfaEnabled ? c.pill('Ligada', 'ok') : c.pill('Desligada', 'warning'))], ['Na equipe desde', 'grantedAt', c.day], ['Último uso', 'lastSeenAt', c.when],
            ['Ações', (x) => { const u = { userId: x.userId }; return c.row(c.acao('mudarPapel', u, x), c.acao('zerar2fa', u), c.acao('tirarAcesso', u)); }],
          ]),
          c.acao('novaPessoa'),
        ];
      },
    },
    {
      id: 'auditoria', nome: 'Auditoria',
      async ver(c) {
        const f = { orgId: c.q.orgId, actorId: c.q.actorId, action: c.q.action, from: dia(c.q.from), to: dia(c.q.to, true), staffOnly: c.q.staffOnly };
        const [r, eq] = await Promise.all([c.get('GET /audit', {}, { ...f, before: c.q.before }), equipe(c)]);
        return [
          c.filtros([['action', 'Ação começa com', 'texto', { ex: 'invoice.' }], ['actorId', 'Quem fez', 'escolha', { opcoes: eq.map((x) => [x.userId, x.name]), nenhum: 'Todos' }], ['staffOnly', 'Mostrar', 'escolha', { opcoes: { true: 'Só a equipe' }, nenhum: 'Todos' }], ['from', 'De', 'data'], ['to', 'até', 'data'], ['orgId', 'Cliente', 'oculto']]),
          c.row(c.baixar('Baixar em planilha', 'auditoria', {}, f)),
          c.table(r.items, [['Quando', 'createdAt', c.when], ['Ação', 'action'], ['Cliente', (x) => (x.organizationId ? c.link(x.organizationName || 'Abrir', `cliente/${x.organizationId}`) : '—')], ['Quem', (x) => (x.actor ? c.lines(x.actor.name, c.muted(x.actor.email), x.actor.staff && c.muted('equipe')) : 'Automático')], ['IP', 'ip'], ['Detalhe', (x) => (x.data && Object.keys(x.data).length ? c.fold('Ver', c.pre(x.data)) : '—')]], { empty: 'Nada encontrado.' }),
          c.proxima('before', r.items.length === 200 ? r.items.at(-1).createdAt : null),
        ];
      },
    },
    {
      id: 'configuracoes', nome: 'Configurações',
      async ver(c) {
        const s = await c.get('GET /settings');
        const chave = (k) => (k?.configured ? c.pill('Salva', 'ok') : c.pill('Falta', 'warning'));
        return [
          s.secretsKeyConfigured ? '' : c.notice('O cofre de chaves está sem senha no servidor (PLATFORM_SECRETS_KEY). Sem ela não dá para salvar as chaves do e-mail.', 'warning'),
          c.section('E-mail', c.kv([['Envio ligado', c.yes(s.mail.enabled)], ['Chave da API', chave(s.mail.apiKey)], ['Segredo do aviso de entrega', chave(s.mail.webhookSecret)], ['Endereço do aviso de entrega', s.mail.webhookUrl]]), c.acao('salvarEmail', {}, s.mail), c.acao('testarEmail')),
          c.section('Pagamento', c.acao('salvarPagamento', {}, s.billing, {}, { aberto: true })),
        ];
      },
    },
  ],
  acoes: {
    criarCliente: {
      chamada: 'POST /customers', rotulo: 'Novo cliente', botao: 'Criar e convidar', feito: 'Cliente criado.', aviso: 'Cria o cliente e a primeira fazenda, e manda o convite ao proprietário.', mostrar: convite, depois: (r) => `cliente/${r.organizationId}`,
      campos: [
        ['orgName', 'Nome do cliente', 'texto', { req: true, max: 120 }], ['farmName', 'Nome da fazenda', 'texto', { req: true, max: 120 }], ['ownerName', 'Nome do proprietário', 'texto', { max: 120 }], ['ownerEmail', 'E-mail do proprietário', 'email', { req: true }], ['timezone', 'Fuso', 'escolha', { req: true, opcoes: FUSOS, padrao: 'America/Sao_Paulo' }],
        ['stage', 'Etapa', 'escolha', { req: true, opcoes: { onboarding: 'Em implantação', lead: 'Negociação' } }], ['templateId', 'Modelo de implantação', 'escolha', { opcoes: (d) => d.modelos.map((m) => [m.id, m.name]), nenhum: 'Sem etapas' }], ...cadastro,
      ],
    },
    buscarDocumento: {
      chamada: 'GET /customers/lookup', rotulo: 'Procurar por CPF ou CNPJ', botao: 'Procurar', feito: 'Busca feita.', campos: [['document', 'CPF ou CNPJ', 'texto', { req: true, max: 20 }]],
      mostrar: ({ customer: x }, ui) => (x ? ui.card(ui.kv([['Cliente', ui.html(`<a href="/startups/rebania/cliente/${encodeURIComponent(x.id)}">${ui.esc(x.name)}</a>`)], ['Etapa', ui.status(ETAPA)(x.stage)], ['Cidade', [x.city, x.state].filter(Boolean).join(', ')], ['Fazendas', `${x.farms.map((f) => f.name).join(', ') || 'nenhuma'}${x.farmLimit ? ` (contratadas: ${x.farmLimit})` : ''}`]])) : ui.notice('Nenhum cliente com esse documento.')),
    },
    editarCliente: { chamada: 'PATCH /customers/:id', rotulo: 'Editar cadastro', campos: [['name', 'Nome', 'texto', { req: true, max: 120 }], ...cadastro] },
    mudarEtapa: { chamada: 'POST /customers/:id/stage', rotulo: 'Mudar etapa', perigo: true, aviso: 'Suspender ou encerrar deixa o cliente em somente leitura. Voltar para ativo devolve o acesso.', campos: [['stage', 'Nova etapa', 'escolha', { req: true, opcoes: (d) => d.etapas.map((k) => [k, [ETAPA[k]].flat()[0]]) }], motivo()] },
    convidarDono: { chamada: 'POST /customers/:id/owner-invitation', rotulo: 'Convidar proprietário', feito: 'Convite criado.', aviso: 'O convite anterior, se ainda estiver aberto, deixa de valer.', mostrar: convite, campos: [['email', 'E-mail', 'email', { req: true }]] },
    novaFazenda: { chamada: 'POST /customers/:id/farms', rotulo: 'Adicionar fazenda', feito: 'Fazenda criada.', campos: [['name', 'Nome', 'texto', { req: true, max: 120 }], ['timezone', 'Fuso', 'escolha', { req: true, opcoes: FUSOS, padrao: 'America/Sao_Paulo' }]] },
    anotar: { chamada: 'POST /customers/:id/notes', rotulo: 'Anotar', campos: [['body', 'Anotação (só a equipe vê)', 'area', { req: true, max: 4000 }]] },
    novoContato: { chamada: 'POST /customers/:id/contacts', rotulo: 'Novo contato', campos: contato },
    editarContato: { chamada: 'PATCH /customers/:id/contacts/:contactId', rotulo: 'Editar', campos: contato },
    arquivarContato: { chamada: 'POST /customers/:id/contacts/:contactId/archive', rotulo: 'Remover', perigo: true, semCorpo: true, feito: 'Contato removido.' },
    novaEtapa: { chamada: 'POST /customers/:id/onboarding/steps', rotulo: 'Nova etapa', campos: etapa },
    aplicarModelo: { chamada: 'POST /customers/:id/onboarding/apply-template', rotulo: 'Usar um modelo', feito: 'Etapas acrescentadas.', campos: [['templateId', 'Modelo', 'escolha', { req: true, opcoes: (d) => d.modelos.map((m) => [m.id, m.name]) }]] },
    editarEtapa: { chamada: 'PATCH /onboarding/steps/:stepId', rotulo: 'Editar', campos: [['status', 'Situação', 'escolha', { req: true, opcoes: TAREFA }], ...etapa.map((f) => (f[0] === 'description' ? ['description', 'Detalhes', 'area', { nulo: true, max: 1000 }] : f))] },
    novoModelo: { chamada: 'POST /onboarding-templates', rotulo: 'Novo modelo', campos: [['name', 'Nome', 'texto', { req: true, max: 120 }], linhasDeEtapas], corpo: lerEtapas },
    editarModelo: { chamada: 'PATCH /onboarding-templates/:id', rotulo: 'Editar', aviso: 'Não muda as implantações que já usaram este modelo.', campos: [['name', 'Nome', 'texto', { req: true, max: 120 }], linhasDeEtapas], corpo: lerEtapas },
    arquivarModelo: { chamada: 'POST /onboarding-templates/:id/archive', rotulo: 'Arquivar', perigo: true, semCorpo: true, feito: 'Modelo arquivado.' },
    novoPlano: { chamada: 'POST /plans', rotulo: 'Novo plano', campos: plano },
    novaVersao: { chamada: 'POST /plans/:code/versions', rotulo: 'Nova versão', botao: 'Publicar versão', aviso: 'Contratos já feitos continuam na versão em que nasceram.', campos: plano },
    arquivarPlano: { chamada: 'POST /plans/:code/archive', rotulo: 'Arquivar', perigo: true, semCorpo: true, aviso: 'Sai do catálogo. Contratos em vigor não mudam.', feito: 'Plano arquivado.' },
    novoContrato: {
      chamada: 'POST /customers/:id/contracts', rotulo: 'Novo contrato', sensivel: true, aviso: 'Valores e limites vazios usam os do plano. Criar já ativo encerra o contrato em vigor e emite a fatura de implantação.',
      campos: [['planId', 'Plano do catálogo', 'escolha', { opcoes: (d) => d.planos.map((p) => [p.id, p.name]), nenhum: 'Fora do catálogo' }], ['plan', 'Nome no contrato', 'texto', { max: 120, dica: 'Obrigatório fora do catálogo.' }], ['implementation', 'Implantação (R$)', 'reais'], ['monthly', 'Mensalidade (R$)', 'reais'], ...Object.entries(CAPACIDADE).map(([k, l]) => [`limits.${k}`, l, 'int']),
        ['startsOn', 'Começa', 'data', { req: true }], ['endsOn', 'Termina', 'data'], ['billingDay', 'Dia da cobrança (1 a 28)', 'int'], ['status', 'Situação', 'escolha', { req: true, opcoes: { draft: 'Rascunho', active: 'Ativo' } }], ['notes', 'Observações', 'area', { max: 1000 }]],
    },
    editarContrato: { chamada: 'PATCH /contracts/:id', rotulo: 'Editar', campos: [['billingDay', 'Dia da cobrança (1 a 28)', 'int', { nulo: true }], ['endsOn', 'Termina', 'data', { nulo: true }], ['notes', 'Observações', 'area', { nulo: true, max: 1000 }]] },
    situacaoContrato: { chamada: 'POST /contracts/:id/status', rotulo: 'Mudar situação', perigo: true, sensivel: true, aviso: 'Ativar encerra outro contrato em vigor. Um contrato encerrado não volta.', campos: [['status', 'Situação', 'escolha', { req: true, opcoes: { active: 'Ativo', suspended: 'Suspenso', ended: 'Encerrado' } }], ['reason', 'Motivo', 'texto', { max: 300, largo: true }]] },
    aditivo: { chamada: 'POST /contracts/:id/amendments', rotulo: 'Aditivo', sensivel: true, aviso: 'Muda a mensalidade ou a capacidade a partir de uma data. Preencha pelo menos um dos dois. A capacidade informada substitui a anterior inteira.', campos: [['description', 'O que muda', 'texto', { req: true, max: 300, largo: true }], ['monthly', 'Nova mensalidade (R$)', 'reais'], ...limites, ['effectiveOn', 'Vale a partir de', 'data', { req: true }]] },
    novaFatura: {
      chamada: 'POST /customers/:id/invoices', rotulo: 'Nova fatura', feito: 'Fatura criada.',
      campos: [['description', 'Descrição', 'texto', { req: true, max: 200 }], ['amount', 'Valor (R$)', 'reais', { req: true }], ['dueOn', 'Vencimento', 'data', { req: true }], ['kind', 'Tipo', 'escolha', { req: true, opcoes: TIPO, padrao: 'other' }], ['contractId', 'Contrato', 'escolha', { opcoes: (d) => d.contratos.map((x) => [x.id, x.plan]), nenhum: 'Nenhum' }], ['paymentUrl', 'Link de pagamento', 'url'], ['notes', 'Observações', 'area', { max: 500 }], ['notify', 'Avisar o cliente por e-mail', 'sim', { padrao: true }]],
    },
    editarFatura: { chamada: 'PATCH /invoices/:id', rotulo: 'Editar', campos: [['dueOn', 'Vencimento', 'data', { dica: 'Fatura paga ou cancelada não muda de vencimento: deixe vazio.', de: 'vencimento' }], ['paymentUrl', 'Link de pagamento', 'url', { nulo: true }], ['notes', 'Observações', 'area', { nulo: true, max: 500 }]] },
    baixarFatura: { chamada: 'POST /invoices/:id/mark', rotulo: 'Marcar como paga', sensivel: true, feito: 'Fatura paga. O acesso do cliente foi recalculado.', campos: [['note', 'Como foi pago', 'texto', { req: true, max: 300, largo: true }]], corpo: (b) => ({ ...b, status: 'paid' }) },
    cancelarFatura: { chamada: 'POST /invoices/:id/mark', rotulo: 'Cancelar', perigo: true, sensivel: true, feito: 'Fatura cancelada.', campos: [['note', 'Motivo', 'texto', { req: true, max: 300, largo: true }]], corpo: (b) => ({ ...b, status: 'cancelled' }) },
    reenviarFatura: { chamada: 'POST /invoices/:id/resend', rotulo: 'Reenviar por e-mail', semCorpo: true, feito: 'Reenvio pedido.', mostrar: (r, ui) => (r.recipients ? ui.text(`Vai para ${ui.plural(r.recipients, 'destinatário', 'destinatários')}.`) : ui.notice('Ninguém recebeu: falta e-mail de contato ou o envio está desligado.', 'warning')) },
    rodarCobranca: { chamada: 'POST /billing/run', rotulo: 'Rodar a cobrança agora', perigo: true, sensivel: true, tempo: 120_000, aviso: 'Emite as faturas do dia, manda os lembretes e recalcula o acesso. Rodar de novo não duplica nada.', feito: 'Cobrança rodada.', campos: [['organizationId', 'Cliente', 'oculto']], mostrar: (r, ui) => ui.card(ui.auto(r)) },
    creditos: { chamada: 'POST /customers/:id/credits', rotulo: 'Dar ou ajustar créditos', sensivel: true, feito: 'Créditos lançados.', campos: [['amount', 'Quantidade (negativa só no ajuste)', 'int', { req: true }], ['kind', 'Tipo', 'escolha', { req: true, opcoes: { grant: 'Concessão', adjustment: 'Ajuste' } }], motivo(5)] },
    pedidoCreditos: { chamada: 'POST /customers/:id/credit-orders', rotulo: 'Pedido de créditos', feito: 'Pedido criado, aguardando pagamento.', campos: [['packageId', 'Pacote', 'escolha', { req: true, opcoes: (d) => d.pacotes.map((x) => [x.id, x.name]) }]] },
    estornar: { chamada: 'POST /reservations/:id/refund', rotulo: 'Estornar', perigo: true, sensivel: true, feito: 'Créditos devolvidos.', campos: [motivo(5)] },
    novaTabela: {
      chamada: 'POST /rate-cards', rotulo: 'Mudar a tabela', sensivel: true, aviso: 'Vale para todos os clientes a partir de agora.', campos: [['actions', 'Uma ação por linha (ação = créditos)', 'linhas', { req: true, dica: '"ask" é a pergunta ao assistente.' }]],
      corpo: ({ actions }) => ({ actions: Object.fromEntries(actions.map((l) => { const [k, n] = l.split('=').map((x) => x.trim()); if (!/^\d+$/.test(n || '')) throw new Error(`Linha "${l}": use o formato ask = 1.`); return [k, Number(n)]; })) }),
    },
    novoPacote: { chamada: 'POST /credit-packages', rotulo: 'Novo pacote', campos: [['name', 'Nome', 'texto', { req: true, max: 80 }], ['credits', 'Créditos', 'int', { req: true }], ['price', 'Preço (R$)', 'reais', { req: true }]] },
    arquivarPacote: { chamada: 'POST /credit-packages/:id/archive', rotulo: 'Arquivar', perigo: true, semCorpo: true, feito: 'Pacote arquivado.' },
    encerrarSessoes: { chamada: 'POST /users/:userId/revoke-sessions', rotulo: 'Encerrar sessões', perigo: true, feito: 'Sessões encerradas.', campos: [motivo()] },
    linkSenha: { chamada: 'POST /users/:userId/password-link', rotulo: 'Redefinir senha', feito: 'Link criado.', campos: [motivo()], mostrar: (r, ui) => (r.url ? ui.card(ui.text('O e-mail não saiu (envio desligado). Entregue este link, que serve uma vez e vale 1 hora:'), ui.pre(r.url)) : ui.text('O link foi por e-mail e vale 1 hora.')) },
    desativarUsuario: { chamada: 'POST /users/:userId/disable', rotulo: 'Desativar', perigo: true, sensivel: true, aviso: 'A pessoa perde o acesso em todos os clientes em que participa.', campos: [motivo()] },
    ativarUsuario: { chamada: 'POST /users/:userId/enable', rotulo: 'Reativar', campos: [motivo()] },
    registrarChamado: { chamada: 'POST /customers/:id/tickets', rotulo: 'Registrar atendimento', depois: (r) => `chamado/${r.id}`, feito: 'Chamado registrado.', campos: [['subject', 'Assunto', 'texto', { req: true, max: 160, largo: true }], ['body', 'O que o cliente disse', 'area', { req: true, max: 8000 }], ['channel', 'Por onde chegou', 'escolha', { req: true, opcoes: Object.entries(CANAL).filter(([k]) => k !== 'app'), padrao: 'whatsapp' }], ['priority', 'Prioridade', 'escolha', { req: true, opcoes: PRIORIDADE, padrao: 'normal' }]] },
    responder: { chamada: 'POST /tickets/:id/messages', rotulo: 'Escrever', botao: 'Enviar', feito: 'Mensagem registrada.', campos: [['body', 'Mensagem', 'area', { req: true, max: 8000 }], ['channel', 'Canal', 'escolha', { opcoes: CANAL, nenhum: 'Pelo aplicativo' }], ['internal', 'Nota interna (o cliente não vê)', 'sim'], ['fromCustomer', 'É uma mensagem do cliente que chegou por fora', 'sim']] },
    editarChamado: { chamada: 'PATCH /tickets/:id', rotulo: 'Situação, prioridade e responsável', campos: [['status', 'Situação', 'escolha', { req: true, opcoes: CHAMADO }], ['priority', 'Prioridade', 'escolha', { req: true, opcoes: PRIORIDADE }], ['assigneeUserId', 'Responsável', 'escolha', { nulo: true, opcoes: pessoas, nenhum: 'Ninguém', de: 'assignee.id' }]] },
    pedirAcesso: { chamada: 'POST /customers/:id/access-requests', rotulo: 'Pedir acesso de suporte', feito: 'Pedido enviado ao proprietário.', aviso: 'O proprietário decide no aplicativo. O acesso é só de leitura.', campos: [['reason', 'Motivo', 'texto', { req: true, max: 300, largo: true, dica: 'O proprietário vê. Pelo menos 10 letras.' }], ['hours', 'Por quantas horas (1 a 72)', 'int', { req: true, padrao: 24 }], ['ticketId', 'Chamado', 'oculto']] },
    cancelarPedido: { chamada: 'POST /access-requests/:id/cancel', rotulo: 'Cancelar pedido', semCorpo: true, feito: 'Pedido cancelado.' },
    novoComunicado: {
      chamada: 'POST /announcements', rotulo: 'Novo comunicado', botao: 'Publicar', campos: [['title', 'Título', 'texto', { req: true, max: 120, largo: true }], ['body', 'Mensagem', 'area', { req: true, max: 2000 }], ['level', 'Tipo', 'escolha', { req: true, opcoes: NIVEL }], ['startsAt', 'Começa', 'hora', { dica: 'Vazio começa agora.' }], ['endsAt', 'Termina', 'hora', { nulo: true, dica: 'Vazio fica até você arquivar.' }], ['organizationIds', 'Só para (nenhum marcado vale para todos)', 'varios', { opcoes: (d) => d.clientes.map((x) => [x.id, x.name]) }]],
      corpo: (b) => ({ ...b, startsAt: b.startsAt || new Date().toISOString() }),
    },
    arquivarComunicado: { chamada: 'POST /announcements/:id/archive', rotulo: 'Arquivar', perigo: true, semCorpo: true, feito: 'Comunicado arquivado.' },
    reenviarEmail: { chamada: 'POST /emails/:id/retry', rotulo: 'Reenviar', semCorpo: true, feito: 'E-mail de volta na fila.' },
    novaPessoa: { chamada: 'POST /team', rotulo: 'Nova pessoa na equipe', sensivel: true, feito: 'Pessoa adicionada.', campos: [['name', 'Nome', 'texto', { req: true, max: 120 }], ['email', 'E-mail', 'email', { req: true }], ['role', 'Papel', 'escolha', { req: true, opcoes: EQUIPE, padrao: 'support' }]], mostrar: (r, ui) => (r.provisionalPassword ? ui.card(ui.text('O e-mail não saiu (envio desligado). Senha provisória, mostrada só agora:'), ui.pre(r.provisionalPassword)) : r.emailQueued ? ui.text('A pessoa recebe um e-mail para definir a senha.') : ui.text('A pessoa já tinha conta e entra com a senha dela.')) },
    mudarPapel: { chamada: 'PATCH /team/:userId', rotulo: 'Mudar papel', sensivel: true, campos: [['role', 'Papel', 'escolha', { req: true, opcoes: EQUIPE }]] },
    zerar2fa: { chamada: 'POST /team/:userId/reset-mfa', rotulo: 'Zerar duas etapas', perigo: true, sensivel: true, semCorpo: true, aviso: 'Para quem perdeu o celular. A pessoa sai do console e configura de novo.' },
    tirarAcesso: { chamada: 'POST /team/:userId/revoke', rotulo: 'Tirar da equipe', perigo: true, sensivel: true, semCorpo: true, aviso: 'A pessoa perde o acesso ao console na hora.' },
    salvarEmail: { chamada: 'PUT /settings/mail', rotulo: 'Configurar o e-mail', sensivel: true, campos: [['enabled', 'Envio ligado', 'sim'], ['fromEmail', 'Remetente', 'email', { vazio: true }], ['fromName', 'Nome do remetente', 'texto', { req: true, max: 80 }], ['replyTo', 'Responder para', 'email', { nulo: true }], ['teamEmail', 'E-mail da equipe', 'email', { nulo: true }], ['apiBaseUrl', 'Endereço da API', 'url', { req: true }], ['apiKey', 'Trocar a chave da API', 'senha', { de: 'nova', dica: 'Vazio mantém a atual.' }], ['webhookSecret', 'Trocar o segredo do aviso de entrega', 'senha', { de: 'nova', dica: 'Vazio mantém o atual.' }]] },
    testarEmail: { chamada: 'POST /settings/mail/test', rotulo: 'Enviar um teste', feito: 'Teste pedido.', campos: [['to', 'Para', 'email', { req: true }]], mostrar: (r, ui) => ui.card(ui.kv([['Situação', ui.status(EMAIL)(r.status)], ['Erro', r.error]])) },
    salvarPagamento: { chamada: 'PUT /settings/billing', rotulo: 'Instruções de pagamento', campos: [['paymentInstructions', 'Texto que vai nas faturas (Pix, dados bancários)', 'area', { nulo: true, max: 1000 }]] },
  },
  arquivos: { auditoria: { chamada: 'GET /audit.csv', nome: 'auditoria-rebania.csv' } },
};
