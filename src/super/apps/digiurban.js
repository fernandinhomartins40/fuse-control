const SITUACAO = { ACTIVE: ['Ativo', 'ok'], TRIAL: ['Em teste', 'warning'], SUSPENDED: ['Suspenso', 'critical'], INACTIVE: 'Inativo', EXPIRED: ['Vencido', 'critical'], CANCELLED: 'Cancelado' };
const PAGAMENTO = { active: ['Em dia', 'ok'], pending: ['Pendente', 'warning'], overdue: ['Atrasado', 'critical'], cancelled: 'Cancelado' };
const FATURA = { PENDING: ['Pendente', 'warning'], PAID: ['Paga', 'ok'], OVERDUE: ['Vencida', 'critical'], FAILED: ['Falhou', 'critical'], CANCELLED: 'Cancelada' };
const LEAD = { NEW: ['Novo', 'warning'], CONTACTED: 'Contatado', QUALIFIED: 'Qualificado', WON: ['Fechou', 'ok'], LOST: ['Perdido', 'critical'] };
const ORIGEM = { DEMO_REQUEST: 'Pediu demonstração', TRIAL_SIGNUP: 'Pediu teste', NEWSLETTER: 'Newsletter', CONTACT_FORM: 'Formulário de contato' };
const EQUIPE = { PLATFORM_ADMIN: 'Administrador', PLATFORM_SUPPORT: 'Suporte (só consulta)' };
const PAPEL = { SUPER_ADMIN: 'Super admin', ADMIN: 'Administrador', MANAGER: 'Gestor', COORDINATOR: 'Coordenador', USER: 'Servidor', GUEST: 'Convidado' };
const EMAIL = { QUEUED: 'Na fila', PROCESSING: 'Enviando', SENT: ['Enviado', 'ok'], DELIVERED: ['Entregue', 'ok'], FAILED: ['Falhou', 'critical'], BOUNCED: ['Voltou', 'critical'], COMPLAINED: ['Marcado como spam', 'critical'], UNSUBSCRIBED: 'Descadastrado' };
const FILA = { waiting: 'Aguardando', active: 'Enviando', delayed: 'Agendados', failed: 'Falharam', completed: 'Concluídos', prioritized: 'Prioritários' };
const REGIAO = { CN: 'China', US: 'Estados Unidos', GLOBAL: 'Vários países' };
const NIVEL_IA = { decision: 'Decisão', fast: 'Rápido', smart: 'Inteligente' };
const INTENCAO = { solicitar_servico: 'Pedir um serviço', consultar_protocolo: 'Consultar um pedido', atendimento_humano: 'Falar com uma pessoa', ajuda: 'Ajuda' };
const PERIODO = { '1h': 'Última hora', '24h': 'Últimas 24 horas', '7d': 'Últimos 7 dias', '30d': 'Últimos 30 dias', all: 'Tudo' };
const LOG = { error: ['Erro', 'critical'], warn: ['Atenção', 'warning'], info: 'Informação', http: 'Acesso', debug: 'Detalhe' };
const GUARDA = { botMessages: 'Mensagens com o DigiBot', chatMessages: 'Mensagens com servidores', flowStates: 'Etapas de autoatendimento', legacyBotMessages: 'Mensagens antigas do robô', assistantConversations: 'Conversas do assistente de IA', aiReceipts: 'Recibos de uso da IA' };

const limite = (c, usado, max) => `${c.num(usado)} de ${max < 0 ? 'ilimitados' : c.num(max)}`;
const modulos = (d) => d.modulos.map((m) => [m.slug, m.label]);
const planos = (d) => d.planos.map((p) => [p.code, p.name]);
const desligados = (f) => Object.keys(f || {}).filter((k) => f[k] === false);
const lerModulos = (l) => Object.fromEntries((l || []).map((k) => [k, false]));
const nomeDe = (lista) => (id) => { const t = lista.find((x) => x.id === id); return t ? `${t.nomeMunicipio}/${t.ufMunicipio}` : 'Plataforma'; };
const senha = (titulo) => (r, ui) => ui.card(ui.text(`${titulo}, mostrada só agora:`), ui.pre(r.temporaryPassword || r.admin?.temporaryPassword), ui.text('A pessoa troca no primeiro acesso.'));
const teste = (r, ui) => ui.notice(ui.lines(r.message, r.detail), r.ok ? 'ok' : 'critical');
const cadastro = [
  ['nome', 'Nome da prefeitura', 'texto', { req: true }], ['cnpj', 'CNPJ', 'texto', { req: true, max: 18 }], ['nomeMunicipio', 'Município', 'texto', { req: true }], ['ufMunicipio', 'Estado (sigla)', 'texto', { req: true, max: 2 }],
  ['codigoIbge', 'Código do IBGE', 'texto'], ['slug', 'Endereço curto', 'texto', { req: true, max: 40, ex: 'minha-cidade', dica: 'Letras minúsculas, números e hífen.' }], ['customDomain', 'Domínio próprio', 'texto'],
];
const cores = [['corPrimaria', 'Cor principal', 'texto', { ex: '#2563eb', max: 7 }], ['corSecundaria', 'Cor secundária', 'texto', { ex: '#f59e0b', max: 7 }]];
const limites = [['maxUsers', 'Limite de usuários', 'int', { dica: 'Vazio usa o do plano. -1 é sem limite.' }], ['maxCitizens', 'Limite de cidadãos', 'int', { dica: 'Vazio usa o do plano. -1 é sem limite.' }]];
const plano = [
  ['name', 'Nome', 'texto', { req: true, max: 120 }], ['description', 'Descrição', 'area', { nulo: true, max: 500 }], ['monthlyPrice', 'Mensalidade (R$)', 'reais', { req: true }], ['maxUsers', 'Limite de usuários (-1 é sem limite)', 'int', { req: true, padrao: 10 }], ['maxCitizens', 'Limite de cidadãos (-1 é sem limite)', 'int', { req: true, padrao: 10000 }],
  ['sortOrder', 'Ordem na lista', 'int', { req: true, padrao: 0 }], ['desligados', 'Módulos que ficam fora do plano', 'varios', { opcoes: modulos }], ['isActive', 'Ativo', 'sim', { padrao: true }],
];
const lerPlano = ({ desligados: d, ...b }) => ({ ...b, features: lerModulos(d) });
const pacote = [['id', '', 'oculto'], ['code', 'Código', 'texto', { req: true, max: 40 }], ['name', 'Nome', 'texto', { req: true, max: 80 }], ['description', 'Descrição', 'texto', { nulo: true, max: 200, largo: true }], ['credits', 'Créditos', 'int', { req: true }], ['priceBrl', 'Preço (R$)', 'reais', { req: true }], ['sortOrder', 'Ordem', 'int', { req: true, padrao: 0 }], ['isActive', 'À venda', 'sim', { padrao: true }]];
const modeloIa = [['id', '', 'oculto'], ['provider', 'Provedor', 'escolha', { req: true, opcoes: (d) => d.provedores.map((p) => [p.provider, p.label]) }], ['modelId', 'Código do modelo', 'texto', { req: true, max: 160 }], ['label', 'Nome', 'texto', { req: true, max: 120 }], ['tier', 'Uso', 'escolha', { req: true, opcoes: NIVEL_IA }],
  ['inputPricePerMUsd', 'Entrada (US$ por milhão)', 'dec', { req: true }], ['outputPricePerMUsd', 'Saída (US$ por milhão)', 'dec', { req: true }], ['cachedInputPricePerMUsd', 'Entrada em cache (US$ por milhão)', 'dec', { nulo: true }], ['isEnabled', 'Ligado', 'sim', { padrao: true }]];
const modeloEmail = [['subject', 'Assunto', 'texto', { req: true, largo: true }], ['htmlContent', 'Conteúdo (HTML)', 'area', { req: true, linhas: 16 }], ['textContent', 'Versão só texto', 'area', { vazio: true }], ['variables', 'Variáveis, uma por linha', 'linhas', { vazio: true }], ['category', 'Categoria', 'texto'], ['isActive', 'Ativo', 'sim', { padrao: true }]];

const acoesFatura = (c, x) => c.row(x.status === 'PAID' ? '' : c.acao('pagarFatura', { invoiceId: x.id }), c.acao('situacaoFatura', { invoiceId: x.id }, x));
const colunasFatura = (c) => [['Fatura', (x) => c.lines(c.bold(x.number), c.muted(x.description), x.paymentUrl && c.ext(x.paymentUrl, 'Link de pagamento'))], ['Período', 'period'], ['Valor', 'amount', c.reais], ['Situação', 'status', c.status(FATURA)], ['Vencimento', 'dueDate', c.day], ['Paga em', 'paidAt', c.when], ['Ações', (x) => acoesFatura(c, x)]];
const acoesPessoa = (c, id, u) => c.row(c.acao('senhaUsuario', { id, userId: u.id }), u.isActive ? c.acao('desativarUsuario', { id, userId: u.id }) : c.acao('ativarUsuario', { id, userId: u.id }));

module.exports = {
  id: 'digiurban',
  raiz: '/internal',
  paginas: [
    {
      id: '', nome: 'Visão geral',
      async ver(c) {
        const { overview: o } = await c.get('GET /platform/overview');
        return [
          c.stats([
            ['Municípios ativos', c.num(o.tenants.active), '', `${c.num(o.tenants.total)} no total`], ['Suspensos', c.num(o.tenants.suspended), o.tenants.suspended ? 'critical' : ''], ['Usuários ativos', c.num(o.usage.activeUsers)], ['Cidadãos', c.num(o.usage.citizens)], ['Protocolos', c.num(o.usage.protocols), '', `${c.num(o.usage.protocolsLast30Days)} em 30 dias`],
            ['Recebido no mês', c.reais(o.billing.paidThisMonth)], ['A receber', c.reais(o.billing.openAmount), '', `${c.num(o.billing.openCount)} faturas`], ['Vencido', c.reais(o.billing.overdueAmount), o.billing.overdueCount ? 'critical' : '', `${c.num(o.billing.overdueCount)} faturas`],
            ['Leads novos', c.num(o.leads.new), '', `${c.num(o.leads.last30Days)} em 30 dias`], ['Banco de dados', o.health.database ? 'Funcionando' : 'Fora do ar', o.health.database ? 'ok' : 'critical'], ['Memória do servidor', c.pct(o.health.memoryUsedPct), o.health.memoryUsedPct > 90 ? 'critical' : ''],
          ]),
          c.section('Precisam de atenção', c.table(o.attention, [['Município', (x) => c.link(`${x.name}/${x.uf}`, `municipio/${x.tenantId}`)], ['Motivo', (x) => c.lines(...x.reasons.map((r) => r.detail))]], { empty: 'Nenhum município precisa de atenção.' })),
        ];
      },
    },
    {
      id: 'municipios', nome: 'Municípios',
      async ver(c) {
        const [t, p, m, i] = await Promise.all([c.get('GET /platform/tenants'), c.get('GET /platform/plans'), c.get('GET /platform/modules'), c.get('GET /platform/platform-info')]);
        const q = (c.q.q || '').toLowerCase();
        const lista = t.tenants.filter((x) => (!q || `${x.nome} ${x.nomeMunicipio} ${x.slug} ${x.cnpj}`.toLowerCase().includes(q)) && (!c.q.status || x.status === c.q.status));
        return [
          c.filtros([['q', 'Buscar'], ['status', 'Situação', 'escolha', { opcoes: SITUACAO, nenhum: 'Todas' }]]),
          c.table(lista, [
            ['Município', (x) => c.lines(c.link(`${x.nomeMunicipio}/${x.ufMunicipio}`, `municipio/${x.id}`), c.muted(x.nome))], ['Endereço', (x) => x.customDomain || (i.tenantBaseDomain ? `${x.slug}.${i.tenantBaseDomain}` : x.slug)], ['Situação', 'status', c.status(SITUACAO)], ['Plano', 'plan'],
            ['Usuários', (x) => limite(c, x._counts.users, x.maxUsers)], ['Cidadãos', (x) => limite(c, x._counts.citizens, x.maxCitizens)], ['Protocolos', '_counts.protocols', c.num], ['Desde', 'createdAt', c.day],
          ], { empty: 'Nenhum município encontrado.' }),
          i.subdomainEnabled ? '' : c.notice('O domínio base ainda não está configurado no servidor. O endereço curto de cada município só funciona depois disso.', 'warning'),
          c.acao('criarMunicipio', {}, {}, { planos: p.plans.filter((x) => x.isActive), modulos: m.modules }),
          c.text(`Endereços curtos que não podem ser usados: ${i.reservedSlugs.join(', ')}.`),
        ];
      },
    },
    {
      id: 'municipio', nome: 'Município', menu: 'municipios', oculta: true,
      async ver(c) {
        const p = { id: c.id };
        const [{ tenant: t }, f, pl, m, i] = await Promise.all([c.get('GET /platform/tenants/:id', p), c.get('GET /platform/tenants/:id/invoices', p), c.get('GET /platform/plans'), c.get('GET /platform/modules'), c.get('GET /platform/platform-info')]);
        const d = { planos: pl.plans, modulos: m.modules };
        const off = desligados(t.features);
        const b = t.branding || {};
        const site = t.customDomain || (i.tenantBaseDomain && `${t.slug}.${i.tenantBaseDomain}`);
        c.titulo(`${t.nomeMunicipio}/${t.ufMunicipio}`, t.nome, [c.url('municipios'), 'Municípios']);
        return [
          t.status === 'SUSPENDED' ? c.notice(`Suspenso${t.suspensionReason ? `: ${t.suspensionReason}` : ''}`, 'critical') : '',
          c.stats([['Situação', c.status(SITUACAO)(t.status)], ['Pagamento', c.status(PAGAMENTO)(t.paymentStatus)], ['Usuários', limite(c, t.usage.users, t.usage.maxUsers)], ['Cidadãos', limite(c, t.usage.citizens, t.usage.maxCitizens)], ['Protocolos', c.num(t.usage.protocols)]]),
          c.kv([['Endereço', site ? c.ext(`https://${site}`, site) : t.slug], ['CNPJ', t.cnpj], ['Código do IBGE', t.codigoIbge], ['Plano', pl.plans.find((x) => x.code.toLowerCase() === t.plan.toLowerCase())?.name || t.plan], ['Plano vai até', c.day(t.planEndsAt)], ['Módulos desligados', off.length ? off.map((s) => m.modules.find((x) => x.slug === s)?.label || s).join(', ') : 'Nenhum'], ['Desde', c.day(t.createdAt)]]),
          c.section('Administrar',
            c.acao('editarMunicipio', p, t), c.acao('planoMunicipio', p, { ...t, plan: pl.plans.find((x) => x.code.toLowerCase() === t.plan.toLowerCase())?.code || t.plan, desligados: off }, d),
            t.status === 'SUSPENDED' ? c.acao('reativarMunicipio', p) : c.acao('suspenderMunicipio', p), c.acao('situacaoMunicipio', p, t), c.acao('catalogoServicos', p)),
          c.section('Identidade visual', c.kv([['Cor principal', b.corPrimaria], ['Cor secundária', b.corSecundaria], ['Logo', b.logoUrl ? c.ext(/^https?:/.test(b.logoUrl) ? b.logoUrl : `https://www.digiurban.com.br${b.logoUrl}`, 'Ver o logo') : 'Sem logo']]), c.acao('cores', p, { ...b, atual: JSON.stringify(b) }), c.acao('logo', p)),
          c.section('Administradores', c.table(t.admins, [['Pessoa', (x) => c.lines(c.bold(x.name), c.muted(x.email), !x.isActive && c.pill('Desativada', 'critical'), x.mustChangePassword && c.pill('Senha provisória', 'warning'))], ['Papel', 'role', c.label(PAPEL)], ['Último acesso', 'lastLogin', c.when], ['Desde', 'createdAt', c.day], ['Ações', (x) => acoesPessoa(c, t.id, x)]], { empty: 'Nenhum administrador.' }), c.acao('novoAdmin', p), c.row(c.botao('Todos os servidores', `servidores/${t.id}`))),
          c.section('Faturas', c.table(f.invoices, colunasFatura(c), { empty: 'Nenhuma fatura.' }), c.acao('novaFatura', p, {}, d)),
          c.section('Créditos de IA', c.acao('creditosIa', { tenantId: t.id })),
        ];
      },
    },
    {
      id: 'servidores', nome: 'Servidores', menu: 'municipios', oculta: true,
      async ver(c) {
        const r = await c.get('GET /platform/tenants/:id/users', { id: c.id });
        const q = (c.q.q || '').toLowerCase();
        c.titulo('Servidores', '', [c.url(`municipio/${c.id}`), 'Município']);
        return [
          c.filtros([['q', 'Buscar por nome ou e-mail']]),
          c.table(r.users.filter((x) => !q || `${x.name} ${x.email}`.toLowerCase().includes(q)), [['Pessoa', (x) => c.lines(c.bold(x.name), c.muted(x.email), !x.isActive && c.pill('Desativada', 'critical'))], ['Papel', 'role', c.label(PAPEL)], ['Secretaria', 'department.name'], ['Último acesso', 'lastLogin', c.when], ['Ações', (x) => acoesPessoa(c, c.id, x)]], { empty: 'Ninguém encontrado.' }),
          r.users.length === 500 ? c.text('A lista mostra no máximo 500 pessoas.') : '',
        ];
      },
    },
    {
      id: 'planos', nome: 'Planos',
      async ver(c) {
        const [r, m] = await Promise.all([c.get('GET /platform/plans'), c.get('GET /platform/modules')]);
        const d = { modulos: m.modules };
        return [
          c.stats([['Planos ativos', c.num(r.stats.activePlans), '', `${c.num(r.stats.totalPlans)} no total`], ['Municípios com plano', c.num(r.stats.totalSubscribers)], ['Receita por mês', c.reais(r.stats.totalMRR)]]),
          c.table(r.plans, [['Plano', (x) => c.lines(c.bold(x.name), c.muted(x.code), c.muted(x.description))], ['Mensalidade', 'monthlyPrice', c.reais], ['Usuários', (x) => (x.maxUsers < 0 ? 'Sem limite' : c.num(x.maxUsers))], ['Cidadãos', (x) => (x.maxCitizens < 0 ? 'Sem limite' : c.num(x.maxCitizens))], ['Módulos fora', (x) => c.num(desligados(x.features).length)], ['Municípios', 'tenants', c.num], ['Situação', (x) => (x.isActive ? c.pill('Ativo', 'ok') : c.pill('Desativado'))],
            ['Ações', (x) => c.row(c.acao('editarPlano', { id: x.id }, { ...x, desligados: desligados(x.features) }, d), c.acao('removerPlano', { id: x.id }))]], { empty: 'Nenhum plano.' }),
          c.acao('novoPlano', {}, {}, d),
        ];
      },
    },
    {
      id: 'faturas', nome: 'Faturas',
      async ver(c) {
        const [r, t] = await Promise.all([c.get('GET /platform/invoices', {}, { status: c.q.status }), c.get('GET /platform/tenants')]);
        const soma = (s) => r.invoices.filter((x) => s.includes(x.status)).reduce((a, x) => a + x.amount, 0);
        const nome = nomeDe(t.tenants);
        return [
          c.stats([['Faturas nesta lista', c.num(r.invoices.length)], ['Em aberto', c.reais(soma(['PENDING', 'OVERDUE']))], ['Pago', c.reais(soma(['PAID']))]]),
          c.filtros([['status', 'Situação', 'escolha', { opcoes: FATURA, nenhum: 'Todas' }]]),
          c.table(r.invoices, [['Município', (x) => (x.tenantId ? c.link(nome(x.tenantId), `municipio/${x.tenantId}`) : '—')], ...colunasFatura(c)], { empty: 'Nenhuma fatura.' }),
          c.text('Para gerar uma fatura, abra o município.'),
        ];
      },
    },
    {
      id: 'leads', nome: 'Leads',
      async ver(c) {
        const r = await c.get('GET /platform/leads', {}, { status: c.q.status });
        return [
          c.filtros([['status', 'Etapa', 'escolha', { opcoes: LEAD, nenhum: 'Todas' }]]),
          c.table(r.leads, [['Contato', (x) => c.lines(c.bold(x.name), x.email, x.phone)], ['Onde trabalha', (x) => c.lines(x.company, c.muted(x.position))], ['Origem', 'source', c.label(ORIGEM)], ['Mensagem', 'message'], ['Etapa', 'status', c.status(LEAD)], ['Chegou', 'createdAt', c.when], ['Ação', (x) => c.acao('etapaLead', { leadId: x.id }, x)]], { empty: 'Nenhum lead.' }),
        ];
      },
    },
    {
      id: 'ia', nome: 'IA',
      async ver(c) {
        const [r, b, mo, pr, tk] = await Promise.all([c.get('GET /platform/ai/report', {}, { days: c.q.days }), c.get('GET /platform/ai/billing'), c.get('GET /platform/ai/models'), c.get('GET /platform/ai/providers'), c.get('GET /platform/ai/internal-token')]);
        const x = r.report;
        const d = { provedores: pr.providers };
        return [
          c.stats([['Chamadas', c.num(x.totals.calls), '', `em ${x.days} dias`], ['Custo', c.reais(x.totals.costBrl)], ['Receita de uso', c.reais(x.totals.revenueBrl)], ['Margem', c.reais(x.totals.marginBrl), x.totals.marginBrl < 0 ? 'critical' : ''], ['Pacotes vendidos', c.reais(x.packagesSoldBrl)]]),
          c.filtros([['days', 'Período', 'escolha', { opcoes: { 7: '7 dias', 30: '30 dias', 90: '90 dias', 365: '1 ano' }, padrao: '30', req: true }]]),
          c.section('Por município', c.table(x.rows, [['Município', (t) => c.link(t.name, `municipio/${t.tenantId}`)], ['Saldo de créditos', 'balance', c.num], ['Chamadas', 'calls', c.num], ['Créditos usados', 'creditsUsed', c.num], ['Custo', 'costBrl', c.reais], ['Receita', 'revenueBrl', c.reais], ['Margem', 'marginBrl', c.reais], ['Ação', (t) => c.acao('creditosIa', { tenantId: t.tenantId })]])),
          c.section('Provedores e chaves', c.table(pr.providers, [
            ['Provedor', (p) => c.lines(c.bold(p.label), c.muted(p.notes), p.signupUrl && c.ext(p.signupUrl, 'Criar chave'))], ['Ligado', (p) => (p.isEnabled ? c.pill('Ligado', 'ok') : c.pill('Desligado'))], ['Chave', (p) => (!p.hasKey ? c.pill('Falta', 'warning') : p.keyReadable ? `Salva, final ${p.apiKeyLast4 || '—'}` : c.pill('Salve de novo: não dá mais para ler', 'critical'))], ['Dados em', 'dataRegion', c.label(REGIAO)], ['Não guarda dados', 'zeroRetention', c.yes],
            ['Último teste', (p) => (p.lastTestAt ? c.lines(p.lastTestOk ? c.pill('Funcionou', 'ok') : c.pill('Falhou', 'critical'), c.muted(c.when(p.lastTestAt)), c.muted(p.lastTestError)) : 'Nunca')],
            ['Ações', (p) => c.row(c.acao('salvarProvedor', { provider: p.provider }, p), p.hasKey ? c.acao('testarProvedor', { provider: p.provider }) : '', p.hasKey ? c.acao('removerChave', { provider: p.provider }) : '')],
          ])),
          c.section('Modelos', c.table(mo.models, [['Modelo', (m) => c.lines(c.bold(m.label), c.muted(`${m.provider}: ${m.modelId}`))], ['Uso', 'tier', c.label(NIVEL_IA)], ['US$ por milhão', (m) => c.lines(`Entrada ${c.num(m.inputPricePerMUsd)}`, `Saída ${c.num(m.outputPricePerMUsd)}`, m.cachedInputPricePerMUsd !== null && `Cache ${c.num(m.cachedInputPricePerMUsd)}`)], ['Chamadas', (m) => c.lines(c.num(m.calls), m.failures ? c.muted(`${c.num(m.failures)} falhas`) : '')], ['Tempo médio', (m) => `${c.num(m.avgLatencyMs)} ms`], ['Última falha', (m) => c.lines(m.lastFailureAt && c.when(m.lastFailureAt), c.muted(m.lastError)) || '—'], ['Ligado', 'isEnabled', c.yes], ['Ação', (m) => c.acao('salvarModelo', {}, m, d)]]), c.acao('salvarModelo', {}, {}, d, { rotulo: 'Novo modelo' })),
          c.section('Cobrança', c.kv([['Dólar', c.reais(b.settings.usdToBrl)], ['Multiplicador sobre o custo', c.num(b.settings.markup)], ['Valor do crédito', `R$ ${String(b.settings.creditValueBrl).replace('.', ',')}`], ['Mínimo por chamada', `${c.num(b.settings.minChargeCredits)} créditos`], ['Aviso de saldo baixo', `${c.num(b.settings.lowBalanceCredits)} créditos`], ['Aceita provedor com dados na China', c.yes(b.settings.allowChinaHosted)], ['Tira CPF, telefone e e-mail antes de enviar', c.yes(b.settings.redactPii)]]), c.acao('cobrancaIa', {}, b.settings)),
          c.section('Pacotes de créditos', c.table(b.packages, [['Pacote', (p) => c.lines(c.bold(p.name), c.muted(p.code), c.muted(p.description))], ['Créditos', 'credits', c.num], ['Preço', 'priceBrl', c.reais], ['À venda', 'isActive', c.yes], ['Ação', (p) => c.acao('salvarPacote', {}, p)]], { empty: 'Nenhum pacote.' }), c.acao('salvarPacote', {}, {}, {}, { rotulo: 'Novo pacote' })),
          c.section('Experimentar', c.acao('experimentarIa', {}, {}, {}, { aberto: true, semTitulo: true })),
          c.section('Chave interna entre o robô e o sistema', c.kv([['Gerada pelo painel', c.yes(tk.status.generatedByPanel)], ['Trocada em', c.when(tk.status.rotatedAt)]]), !tk.status.generatedByPanel && tk.status.envUsesKnownDefault ? c.notice('O servidor está com a chave padrão, que é conhecida. Gere uma nova.', 'critical') : '', c.acao('trocarChaveInterna')),
        ];
      },
    },
    {
      id: 'emails', nome: 'E-mail',
      async ver(c) {
        const r = await c.get('GET /platform/mail');
        return [
          c.stats([['Envio', r.settings.enabled ? 'Ligado' : 'Desligado', r.settings.enabled ? 'ok' : 'warning'], ...Object.entries(r.last24h).map(([k, n]) => [`${[EMAIL[k] || k].flat()[0]} em 24 h`, c.num(n)])]),
          c.kv([['Remetente', `${r.settings.fromName} <${r.settings.fromEmail}>`], ['E-mail da equipe', r.settings.teamEmail], ['Chave do VeloMail', r.hasApiKey ? `Salva (${r.apiKeyPreview})` : c.pill('Falta', 'warning')], ['Segredo do aviso de entrega', r.hasWebhookSecret ? c.pill('Salvo', 'ok') : c.pill('Falta', 'warning')], ['Endereço do aviso de entrega', r.webhookUrl]]),
          r.queue ? c.section('Fila', c.table(Object.entries(r.queue), [['Situação', ([k]) => FILA[k] || k], ['Quantidade', ([, n]) => c.num(n)]])) : c.notice('A fila de envio não respondeu.', 'critical'),
          c.section('Falhas em 24 horas', c.table(r.lastFailures, [['Quando', 'createdAt', c.when], ['Para', 'toEmail'], ['Assunto', 'subject'], ['Erro', 'errorMessage']], { empty: 'Nenhuma falha.' })),
          c.section('Administrar', c.acao('salvarEmail', {}, r.settings), c.acao('segredoEmail'), c.acao('testarEmail')),
        ];
      },
    },
    {
      id: 'modelos', nome: 'Modelos de e-mail',
      async ver(c) {
        const r = await c.get('GET /email-templates');
        return [
          c.table(r.data, [['Modelo', (x) => c.lines(c.link(x.info?.label || x.name, `modelo/${x.id}`), c.muted(x.name), x.info?.critical && c.pill('Essencial', 'warning'))], ['Quando sai', 'info.when'], ['Para quem', 'info.audience'], ['Assunto', 'subject'], ['Ativo', 'isActive', c.yes], ['Atualizado', 'updatedAt', c.when]], { empty: 'Nenhum modelo.' }),
          c.acao('novoModeloEmail'),
        ];
      },
    },
    {
      id: 'modelo', nome: 'Modelo de e-mail', menu: 'modelos', oculta: true,
      async ver(c) {
        const p = { id: c.id };
        const { data: x } = await c.get('GET /email-templates/:id', p);
        c.titulo(x.name, x.subject, [c.url('modelos'), 'Modelos de e-mail']);
        return [
          c.section('Como fica', c.previa(x.htmlContent)),
          c.section('Administrar', c.acao('editarModeloEmail', p, x), c.acao('testarModeloEmail', p, { variables: Object.fromEntries((Array.isArray(x.variables) ? x.variables : []).map((v) => [v, ''])) }), c.acao('duplicarModeloEmail', p), c.acao('excluirModeloEmail', p)),
        ];
      },
    },
    {
      id: 'mapas', nome: 'Mapas',
      async ver(c) {
        const r = await c.get('GET /platform/maps');
        return [
          c.stats([['Mapa em uso', r.provider === 'google' ? 'Google' : 'OpenStreetMap'], ['Buscas guardadas', c.num(r.cache?.total)], ['Reaproveitadas', c.num(r.cache?.reaproveitadas)]]),
          c.kv([['Chave do navegador', r.hasBrowserKey ? r.browserKeyPreview : c.pill('Falta', 'warning')], ['Chave do servidor', r.hasServerKey ? r.serverKeyPreview : c.pill('Falta', 'warning')], ['Código do mapa', r.mapId], ['Guardar buscas do Google por', r.googleRetentionDays ? `${c.num(r.googleRetentionDays)} dias` : '0 dias'], ...Object.entries(r.cache?.porFonte || {}).map(([k, n]) => [`Buscas de ${k}`, c.num(n)])]),
          c.section('Administrar', c.acao('salvarMapas', {}, r), c.acao('removerChavesMapas'), r.hasServerKey ? c.acao('testarMapas') : ''),
        ];
      },
    },
    {
      id: 'aplicativos', nome: 'Aplicativos',
      async ver(c) {
        const r = await c.get('GET /platform/native-apps');
        const ok = (v) => (v ? c.pill('Pronto', 'ok') : c.pill('Falta configurar', 'warning'));
        return [
          c.section('Android', c.kv([['Avisos', ok(r.android.configured)], ['Projeto no Firebase', r.android.projectId], ['Conta de serviço', r.android.clientEmail], ['Aparelhos', c.num(r.android.devices)]])),
          c.section('iPhone', c.kv([['Avisos', ok(r.ios.configured)], ['Chave da Apple', c.yes(r.ios.hasKey)], ['Key ID', r.ios.keyId], ['Team ID', r.ios.teamId], ['Identificador do app', r.ios.bundleId], ['Ambiente', r.ios.production ? 'Produção' : 'Teste'], ['Aparelhos', c.num(r.ios.devices)]])),
          c.section('Administrar', c.acao('salvarAndroid'), c.acao('salvarIphone', {}, { apnsKeyId: r.ios.keyId, apnsTeamId: r.ios.teamId, apnsBundleId: r.ios.bundleId, apnsProduction: r.ios.production }), c.acao('testarAplicativo')),
        ];
      },
    },
    {
      id: 'privacidade', nome: 'Privacidade',
      async ver(c) {
        const [r, f, s] = await Promise.all([c.get('GET /platform/privacy/retention'), c.get('GET /platform/privacy/face-settings'), c.get('GET /platform/privacy/doc-scanner')]);
        const x = r.settings;
        const contagem = (o) => c.table(Object.entries(o || {}), [['O que', ([k]) => GUARDA[k] || c.human(k)], ['Quantidade', ([, n]) => (typeof n === 'number' ? c.num(n) : c.auto(n))]]);
        const modelo = f.models.find((m) => m.id === f.settings.recognitionModel);
        return [
          c.section('Prazo de guarda das conversas', c.stats([['Limpeza automática', x.enabled ? 'Ligada' : 'Desligada', x.enabled ? 'ok' : 'warning'], ['Última limpeza', c.when(x.lastRunAt)], ['Última limpeza da biometria', c.when(x.faceLastRunAt)]]),
            c.fold('O que já passou do prazo', contagem(r.pending)), x.lastRunSummary ? c.fold('O que a última limpeza apagou', contagem(x.lastRunSummary)) : '', x.faceLastRunSummary ? c.fold('Última limpeza da biometria', c.auto(x.faceLastRunSummary)) : '',
            c.acao('salvarGuarda', {}, x), x.enabled ? c.acao('rodarGuarda') : '', c.acao('rodarGuardaFace')),
          c.section('Reconhecimento facial', c.kv([['Modelo', modelo?.label || f.settings.recognitionModel], ['Licença', modelo?.license], ['Reconhece a partir de', c.num(f.settings.matchThreshold)], ['Pede revisão a partir de', c.num(f.settings.reviewThreshold)]]), c.acao('salvarFace', {}, f.settings, { modelos: f.models })),
          c.section('Leitura de documentos', c.kv([['Leitor', s.engineOnline ? c.pill('Funcionando', 'ok') : c.pill('Fora do ar', 'critical')]]), c.acao('salvarDocumentos', {}, s.settings)),
        ];
      },
    },
    {
      id: 'equipe', nome: 'Equipe',
      async ver(c) {
        const r = await c.get('GET /platform/team');
        return [
          c.table(r.team, [['Pessoa', (x) => c.lines(c.bold(x.name), c.muted(x.email), !x.isActive && c.pill('Desativada', 'critical'), x.mustChangePassword && c.pill('Senha provisória', 'warning'), x.isYou && c.muted('o painel age em nome desta pessoa'))], ['Papel', 'role', c.label(EQUIPE)], ['Último acesso', 'lastLoginAt', c.when], ['Desde', 'createdAt', c.day],
            ['Ações', (x) => { const p = { id: x.id }; return c.row(c.acao('editarPessoa', p, x), c.acao('senhaPessoa', p)); }]]),
          c.acao('novaPessoa'),
        ];
      },
    },
    {
      id: 'servidor', nome: 'Servidor e backups',
      async ver(c) {
        const [h, m, b] = await Promise.all([c.get('GET /super-admin/system/health'), c.get('GET /platform/system/metrics'), c.get('GET /platform/system/backups')]);
        const s = h.data, x = m.data;
        return [
          c.stats([['Banco de dados', s.database.status === 'healthy' ? 'Funcionando' : 'Lento', s.database.status === 'healthy' ? 'ok' : 'warning', `${c.num(s.database.responseTime)} ms`], ['Memória', c.pct(Math.round(s.system.memory.usagePercent)), s.checks.memory ? '' : 'critical', `${c.bytes(x.system.freeMemory)} livres de ${c.bytes(x.system.totalMemory)}`], ['No ar há', `${c.num(Math.floor(s.system.uptime / 3600))} h`], ['Carga (1, 5 e 15 min)', x.system.loadAverage.map((n) => c.num(n)).join(' / '), '', `${s.system.cpu.cores} núcleos`], ['Memória do sistema', c.bytes(x.process.memoryUsage.rss)], ['Tabelas', c.num(x.database.stats[0]?.table_count)]]),
          c.kv([['Processador', s.system.cpu.model], ['Node', s.system.nodeVersion], ['Sistema', `${s.system.platform} ${s.system.arch}`], ['Máquina', s.system.hostname]]),
          c.section('Backups', c.table(b.data, [['Arquivo', 'fileName'], ['Criado', 'createdAt', c.when], ['Tamanho', 'size', c.bytes], ['Completo', (f) => (f.complete ? c.pill('Sim', 'ok') : c.pill('Formato antigo, parcial', 'warning'))], ['Ações', (f) => c.row(c.baixar('Baixar', 'backup', { fileName: f.fileName }), c.acao('excluirBackup', { fileName: f.fileName }))]], { empty: 'Nenhum backup.' }), c.acao('criarBackup'), c.fold('Como restaurar', c.auto(b.restoreInstructions))),
        ];
      },
    },
    {
      id: 'banco', nome: 'Banco de dados',
      async ver(c) {
        const { data: r } = await c.get('GET /platform/schema');
        const q = (c.q.q || '').toLowerCase();
        return [
          c.stats([['Tabelas', c.num(r.info.totalTables)], ['Registros', c.num(r.info.totalRecords)], ['Tamanho', r.info.databaseSize], ['Versão', `${r.info.type} ${r.info.version}`]]),
          c.filtros([['q', 'Buscar tabela']]),
          c.table(r.tables.filter((t) => !q || t.name.toLowerCase().includes(q)), [['Tabela', 'name', c.bold], ['Registros', 'recordCount', c.num], ['Tamanho', 'size'], ['Índices', 'indexes', c.num], ['Ligada a', (t) => t.relations.join(', ') || '—']]),
          c.section('Últimas mudanças de estrutura', c.table(r.migrations, [['Mudança', 'name'], ['Quando', 'timestamp', c.when], ['Situação', 'status', c.status({ applied: ['Aplicada', 'ok'], failed: ['Falhou', 'critical'], pending: ['Pendente', 'warning'] })], ['Duração', (t) => `${c.num(t.executionTime)} ms`]], { empty: 'Sem histórico.' })),
        ];
      },
    },
    {
      id: 'auditoria', nome: 'Auditoria',
      async ver(c) {
        const periodo = c.q.dateRange || '24h';
        const f = { dateRange: periodo, status: c.q.status, action: c.q.action, resource: c.q.resource, userId: c.q.userId, tenantId: c.q.tenantId };
        const [r, s, t] = await Promise.all([c.get('GET /super-admin/audit', {}, { ...f, page: c.q.page, limit: 50 }), c.get('GET /super-admin/audit/stats', {}, { dateRange: periodo }), c.get('GET /platform/tenants')]);
        const x = s.data, p = r.data.pagination;
        return [
          c.stats([['Ações', c.num(x.totalActions)], ['Com sucesso', c.pct(x.successRate)], ['Falhas', c.num(x.failedActions), x.failedActions ? 'warning' : ''], ['Críticas', c.num(x.criticalActions), x.criticalActions ? 'critical' : ''], ['Servidores', c.num(x.uniqueUsers)], ['Cidadãos', c.num(x.uniqueTenants)]]),
          c.filtros([['dateRange', 'Período', 'escolha', { opcoes: PERIODO, padrao: '24h', req: true }], ['status', 'Resultado', 'escolha', { opcoes: { success: 'Sucesso', failed: 'Falha' }, nenhum: 'Todos' }], ['tenantId', 'Município', 'escolha', { opcoes: t.tenants.map((m) => [m.id, `${m.nomeMunicipio}/${m.ufMunicipio}`]), nenhum: 'Todos' }], ['action', 'Ação começa com'], ['resource', 'Endereço contém'], ['userId', 'Código da pessoa']]),
          c.row(c.baixar('Baixar em planilha', 'auditoria', {}, { format: 'csv', dateRange: periodo, status: c.q.status, action: c.q.action }), c.baixar('Baixar completo (JSON)', 'auditoria', {}, { format: 'json', dateRange: periodo, status: c.q.status, action: c.q.action })),
          c.table(r.data.logs, [['Quando', 'timestamp', c.when], ['Quem', (l) => c.lines(l.userName, c.muted(l.userEmail))], ['Ação', 'action'], ['Onde', 'resource'], ['Resultado', 'status', c.status({ success: ['Sucesso', 'ok'], failed: ['Falha', 'critical'] })], ['IP', 'ipAddress'], ['Detalhe', (l) => c.fold('Ver', c.lines(l.errorMessage, c.muted(l.userAgent)), c.pre(l.metadata))]], { empty: 'Nada encontrado.' }),
          c.paginas(p.page, p.totalPages, p.total),
        ];
      },
    },
    {
      id: 'registros', nome: 'Registros do sistema',
      async ver(c) {
        const periodo = c.q.dateRange || '24h';
        const [r, s] = await Promise.all([c.get('GET /super-admin/system-logs'), c.get('GET /super-admin/system-logs/stats', {}, { dateRange: periodo })]);
        const x = s.data;
        return [
          c.stats([['Erros', c.num(x.errors), x.errors ? 'critical' : ''], ['Atenção', c.num(x.warnings), x.warnings ? 'warning' : ''], ['Informações', c.num(x.info)], ['Acessos', c.num(x.httpRequests)], ['Tempo médio', `${c.num(x.avgResponseTime)} ms`]]),
          c.filtros([['dateRange', 'Período', 'escolha', { opcoes: { '1h': 'Última hora', '24h': 'Hoje', '7d': '7 dias' }, padrao: '24h', req: true }]]),
          c.table(r.data.logs, [['Arquivo', (f) => c.link(f.fileName, `registro/${encodeURIComponent(f.fileName)}`)], ['Tipo', 'type'], ['Dia', 'date', c.day], ['Tamanho', 'size', c.bytes], ['Atualizado', 'modifiedAt', c.when], ['Baixar', (f) => c.baixar('Baixar', 'registro', { fileName: f.fileName })]], { empty: 'Nenhum arquivo de registro.' }),
        ];
      },
    },
    {
      id: 'registro', nome: 'Registro', menu: 'registros', oculta: true,
      async ver(c) {
        const pg = Math.max(1, Number(c.q.page) || 1);
        const { data: r } = await c.get('GET /super-admin/system-logs/:fileName', { fileName: c.id }, { offset: (pg - 1) * 100, limit: 100, level: c.q.level, search: c.q.search });
        c.titulo(c.id, 'Do mais novo para o mais antigo. Atualize a página para ver o que chegou.', [c.url('registros'), 'Registros do sistema']);
        return [
          c.filtros([['search', 'Buscar'], ['level', 'Nível', 'escolha', { opcoes: LOG, nenhum: 'Todos' }]]),
          c.table(r.lines, [['Quando', 'timestamp', c.when], ['Nível', 'level', c.status(LOG)], ['Mensagem', 'message'], ['Detalhe', (l) => c.fold('Ver', l.stack ? c.pre(l.stack) : '', c.pre(l.meta))]], { empty: 'Nada encontrado.' }),
          c.paginas(pg, Math.ceil(r.total / 100), r.total),
        ];
      },
    },
  ],
  acoes: {
    criarMunicipio: {
      chamada: 'POST /platform/tenants', rotulo: 'Novo município', botao: 'Criar município', sensivel: true, tempo: 180_000, feito: 'Município criado.', aviso: 'Cria o ambiente completo, com secretarias, serviços e o primeiro administrador.', depois: (r) => `municipio/${r.tenant.id}`,
      campos: [...cadastro, ['plan', 'Plano', 'escolha', { req: true, opcoes: planos }], ...limites, ['desligados', 'Módulos desligados', 'varios', { opcoes: modulos, dica: 'Nenhum marcado usa os do plano.' }], ...cores, ['logoUrl', 'Endereço do logo', 'texto', { dica: 'Dá para enviar o arquivo depois, na ficha do município.' }], ['adminName', 'Nome do administrador', 'texto', { req: true }], ['adminEmail', 'E-mail do administrador', 'email', { req: true }]],
      corpo: ({ desligados: d, corPrimaria, corSecundaria, logoUrl, ...b }) => { const marca = Object.fromEntries(Object.entries({ corPrimaria, corSecundaria, logoUrl }).filter(([, v]) => v)); return { ...b, ufMunicipio: b.ufMunicipio.toUpperCase(), ...(d.length ? { features: lerModulos(d) } : {}), ...(Object.keys(marca).length ? { branding: marca } : {}) }; },
      mostrar: (r, ui) => ui.card(ui.kv([['Endereço', r.accessUrl], ['Administrador', r.admin.email], ['Secretarias', ui.num(r.departmentsCreated)], ['Serviços', ui.num(r.servicesCreated)]]), ui.text('Senha provisória, mostrada só agora:'), ui.pre(r.temporaryPassword)),
    },
    editarMunicipio: { chamada: 'PATCH /platform/tenants/:id', rotulo: 'Editar cadastro', sensivel: true, aviso: 'Mudar o endereço curto muda o link de acesso do município.', campos: cadastro, corpo: (b) => ({ ...b, ufMunicipio: b.ufMunicipio.toUpperCase() }) },
    planoMunicipio: { chamada: 'PATCH /platform/tenants/:id', rotulo: 'Plano, limites e módulos', sensivel: true, campos: [['plan', 'Plano', 'escolha', { req: true, opcoes: planos }], ...limites, ['planEndsAt', 'Plano vai até', 'fimdodia', { nulo: true, dica: 'Vazio é sem data para acabar.' }], ['desligados', 'Módulos desligados', 'varios', { opcoes: modulos }]], corpo: ({ desligados: d, ...b }) => ({ ...b, features: lerModulos(d) }) },
    suspenderMunicipio: { chamada: 'PATCH /platform/tenants/:id', rotulo: 'Suspender', perigo: true, sensivel: true, feito: 'Município suspenso.', aviso: 'A prefeitura e os cidadãos perdem o acesso até você reativar.', campos: [['suspensionReason', 'Motivo', 'texto', { req: true, largo: true }]], corpo: (b) => ({ ...b, status: 'SUSPENDED' }) },
    reativarMunicipio: { chamada: 'PATCH /platform/tenants/:id', rotulo: 'Reativar', sensivel: true, feito: 'Município reativado.', corpo: () => ({ status: 'ACTIVE', suspensionReason: null }) },
    situacaoMunicipio: { chamada: 'PATCH /platform/tenants/:id', rotulo: 'Outra situação', perigo: true, sensivel: true, campos: [['status', 'Situação', 'escolha', { req: true, opcoes: SITUACAO }], ['paymentStatus', 'Pagamento', 'escolha', { opcoes: PAGAMENTO, nenhum: 'Não mudar' }]] },
    catalogoServicos: { chamada: 'POST /platform/tenants/:id/service-catalog', rotulo: 'Aplicar o catálogo de serviços', perigo: true, tempo: 180_000, semCorpo: true, feito: 'Catálogo aplicado.', aviso: 'Acrescenta o que falta e atualiza o que o município não editou. Não apaga nada.', mostrar: (r, ui) => ui.text(r.message) },
    cores: { chamada: 'PATCH /platform/tenants/:id', rotulo: 'Mudar as cores', campos: [...cores, ['atual', '', 'oculto']], corpo: ({ atual, ...b }) => { for (const v of Object.values(b)) if (!/^#[0-9a-f]{6}$/i.test(v)) throw new Error(`"${v}" não é uma cor. Use o formato #2563eb.`); return { branding: { ...JSON.parse(atual || '{}'), ...b } }; } },
    logo: { chamada: 'POST /platform/tenants/:id/logo', rotulo: 'Trocar o logo', botao: 'Enviar', feito: 'Logo trocado.', campos: [['logo', 'Imagem', 'arquivo', { req: true, aceita: 'image/png,image/jpeg,image/svg+xml,image/webp', dica: 'PNG, JPG, SVG ou WEBP de até 2 MB.' }]] },
    novoAdmin: { chamada: 'POST /platform/tenants/:id/admins', rotulo: 'Novo administrador', sensivel: true, feito: 'Administrador criado.', mostrar: senha('Senha provisória'), campos: [['name', 'Nome', 'texto', { req: true }], ['email', 'E-mail', 'email', { req: true }]] },
    senhaUsuario: { chamada: 'POST /platform/tenants/:id/users/:userId/reset-password', rotulo: 'Nova senha', perigo: true, sensivel: true, semCorpo: true, feito: 'Senha trocada.', aviso: 'A senha atual deixa de funcionar.', mostrar: senha('Nova senha provisória') },
    desativarUsuario: { chamada: 'PATCH /platform/tenants/:id/users/:userId', rotulo: 'Desativar', perigo: true, sensivel: true, feito: 'Pessoa desativada.', corpo: () => ({ isActive: false }) },
    ativarUsuario: { chamada: 'PATCH /platform/tenants/:id/users/:userId', rotulo: 'Reativar', feito: 'Pessoa reativada.', corpo: () => ({ isActive: true }) },
    novaFatura: { chamada: 'POST /platform/tenants/:id/invoices', rotulo: 'Gerar fatura', sensivel: true, feito: 'Fatura gerada.', aviso: 'Tudo vazio gera a mensalidade do plano atual, deste mês, para daqui a 15 dias.', campos: [['amount', 'Valor (R$)', 'reais'], ['plan', 'Plano', 'escolha', { opcoes: planos, nenhum: 'O atual' }], ['period', 'Período (ano-mês)', 'texto', { ex: '2027-01', max: 7 }], ['dueDate', 'Vencimento', 'fimdodia'], ['description', 'Descrição', 'texto', { largo: true }]] },
    pagarFatura: { chamada: 'PATCH /platform/invoices/:invoiceId', rotulo: 'Marcar como paga', perigo: true, sensivel: true, feito: 'Fatura paga.', aviso: 'Se for de um pacote de IA, os créditos entram na hora.', corpo: () => ({ status: 'PAID' }) },
    situacaoFatura: { chamada: 'PATCH /platform/invoices/:invoiceId', rotulo: 'Mudar situação', perigo: true, sensivel: true, campos: [['status', 'Situação', 'escolha', { req: true, opcoes: FATURA }]] },
    novoPlano: { chamada: 'POST /platform/plans', rotulo: 'Novo plano', feito: 'Plano criado.', campos: [['code', 'Código', 'texto', { req: true, max: 40, dica: 'Não muda depois.' }], ...plano], corpo: lerPlano },
    editarPlano: { chamada: 'PUT /platform/plans/:id', rotulo: 'Editar', sensivel: true, campos: plano, corpo: lerPlano },
    removerPlano: { chamada: 'DELETE /platform/plans/:id', rotulo: 'Remover', perigo: true, sensivel: true, feito: 'Feito.', aviso: 'Plano em uso é só desativado.', mostrar: (r, ui) => ui.text(r.message) },
    etapaLead: { chamada: 'PATCH /platform/leads/:leadId', rotulo: 'Mudar etapa', campos: [['status', 'Etapa', 'escolha', { req: true, opcoes: LEAD }]] },
    salvarProvedor: { chamada: 'PUT /platform/ai/providers/:provider', rotulo: 'Configurar', sensivel: true, campos: [['apiKey', 'Trocar a chave', 'senha', { de: 'nova', dica: 'Vazio mantém a atual.' }], ['baseUrl', 'Endereço da API', 'url'], ['dataRegion', 'Onde ficam os dados', 'escolha', { req: true, opcoes: REGIAO }], ['zeroRetention', 'O provedor declara que não guarda os dados', 'sim'], ['isEnabled', 'Ligado', 'sim']] },
    testarProvedor: { chamada: 'POST /platform/ai/providers/:provider/test', rotulo: 'Testar', semCorpo: true, tempo: 60_000, feito: 'Teste feito.', mostrar: ({ result: r }, ui) => ui.notice(ui.lines(r.ok ? 'Funcionou.' : 'Falhou.', r.detail, r.models?.length && `Modelos: ${r.models.slice(0, 20).join(', ')}`), r.ok ? 'ok' : 'critical') },
    removerChave: { chamada: 'PUT /platform/ai/providers/:provider', rotulo: 'Remover chave', perigo: true, sensivel: true, feito: 'Chave removida.', corpo: () => ({ removeKey: true }) },
    salvarModelo: { chamada: 'PUT /platform/ai/models', rotulo: 'Editar', campos: modeloIa },
    cobrancaIa: { chamada: 'PUT /platform/ai/billing', rotulo: 'Mudar a cobrança', sensivel: true, campos: [['usdToBrl', 'Dólar (R$)', 'dec', { req: true }], ['markup', 'Multiplicador sobre o custo', 'dec', { req: true }], ['creditValueBrl', 'Valor de 1 crédito (R$)', 'dec', { req: true }], ['minChargeCredits', 'Mínimo por chamada (créditos)', 'dec', { req: true }], ['lowBalanceCredits', 'Avisar saldo baixo em (créditos)', 'dec', { req: true }], ['allowChinaHosted', 'Aceitar provedor com dados na China', 'sim'], ['redactPii', 'Tirar CPF, telefone e e-mail antes de enviar', 'sim']] },
    salvarPacote: { chamada: 'PUT /platform/ai/packages', rotulo: 'Editar', sensivel: true, campos: pacote },
    creditosIa: { chamada: 'POST /platform/ai/wallets/:tenantId/grant', rotulo: 'Dar ou tirar créditos', sensivel: true, feito: 'Créditos lançados.', campos: [['credits', 'Quantidade (negativa tira)', 'int', { req: true }], ['reason', 'Motivo', 'texto', { req: true, max: 200, largo: true }]], mostrar: (r, ui) => ui.text(`Saldo agora: ${ui.num(r.balance)} créditos.`) },
    experimentarIa: {
      chamada: 'POST /platform/ai/playground', rotulo: 'Experimentar', botao: 'Enviar', tempo: 90_000, feito: 'Resposta recebida.', campos: [['mode', 'O que testar', 'escolha', { req: true, opcoes: { decide: 'Entender a intenção do cidadão', complete: 'Escrever uma resposta' } }], ['tier', 'Modelo da resposta', 'escolha', { opcoes: { fast: 'Rápido', smart: 'Inteligente' }, nenhum: 'Padrão' }], ['text', 'Mensagem', 'area', { req: true, max: 2000 }]],
      mostrar: ({ result: r }, ui) => ui.card(r.content !== undefined ? ui.lines(r.content, ui.muted(`${r.provider}: ${r.model}`)) : ui.kv([['Intenção', INTENCAO[r.choice] || r.choice || 'Não entendeu'], ['Certeza', ui.pct(Math.round(r.confidence * 100))], ['Quem decidiu', r.via], ...(r.top || []).map((t) => [INTENCAO[t.id] || t.id, ui.pct(Math.round(t.p * 100))])])),
    },
    trocarChaveInterna: { chamada: 'POST /platform/ai/internal-token/rotate', rotulo: 'Gerar uma nova', perigo: true, sensivel: true, semCorpo: true, feito: 'Chave trocada.', aviso: 'O robô e o sistema passam a usar a nova sozinhos.' },
    salvarEmail: { chamada: 'PUT /platform/mail', rotulo: 'Configurar', sensivel: true, campos: [['enabled', 'Envio ligado', 'sim'], ['fromEmail', 'Remetente', 'email', { req: true }], ['fromName', 'Nome do remetente', 'texto', { req: true, max: 80 }], ['teamEmail', 'E-mail da equipe', 'email', { nulo: true }], ['apiBaseUrl', 'Endereço da API', 'url', { req: true }], ['apiKey', 'Trocar a chave do VeloMail', 'senha', { de: 'nova', dica: 'Começa com re_. Vazio mantém a atual.' }], ['webhookSecret', 'Trocar o segredo do aviso de entrega', 'senha', { de: 'nova', dica: 'Vazio mantém o atual.' }]] },
    segredoEmail: { chamada: 'POST /platform/mail/webhook-secret', rotulo: 'Gerar segredo do aviso de entrega', perigo: true, sensivel: true, semCorpo: true, feito: 'Segredo criado.', aviso: 'O atual deixa de valer. O novo precisa ser colocado também no VeloMail.', mostrar: (r, ui) => ui.card(ui.text('Copie agora, porque não aparece de novo:'), ui.pre(r.webhookSecret)) },
    testarEmail: { chamada: 'POST /platform/mail/test', rotulo: 'Enviar um teste', feito: 'Teste pedido.', campos: [['to', 'Para', 'email', { req: true }]], mostrar: (r, ui) => (r.queued ? ui.notice('Na fila de envio. Confira a caixa de entrada.', 'ok') : ui.notice(ui.lines('Não foi enviado.', r.reason || r.error), 'critical')) },
    novoModeloEmail: { chamada: 'POST /email-templates', rotulo: 'Novo modelo', feito: 'Modelo criado.', depois: (r) => `modelo/${r.data.id}`, campos: [['name', 'Código do modelo', 'texto', { req: true }], ...modeloEmail] },
    editarModeloEmail: { chamada: 'PUT /email-templates/:id', rotulo: 'Editar', aviso: 'Modelo usado pelo sistema não pode mudar de código.', campos: [['name', 'Código do modelo', 'texto', { req: true }], ...modeloEmail] },
    testarModeloEmail: { chamada: 'POST /email-templates/:id/test', rotulo: 'Enviar um teste', feito: 'Teste enviado.', campos: [['email', 'Para', 'email', { req: true }], ['variables', 'Valores das variáveis', 'json']] },
    duplicarModeloEmail: { chamada: 'POST /email-templates/:id/duplicate', rotulo: 'Duplicar', semCorpo: true, feito: 'Cópia criada, desativada.', depois: (r) => `modelo/${r.data.id}` },
    excluirModeloEmail: { chamada: 'DELETE /email-templates/:id', rotulo: 'Excluir', perigo: true, feito: 'Modelo excluído.', aviso: 'Modelo usado pelo sistema não pode ser excluído, só desativado.', depois: () => 'modelos' },
    salvarMapas: { chamada: 'PUT /platform/maps', rotulo: 'Configurar', sensivel: true, campos: [['enabled', 'Usar o Google Maps', 'sim'], ['browserKey', 'Trocar a chave do navegador', 'texto', { de: 'nova', max: 100, dica: 'Começa com AIza. Vazio mantém a atual.' }], ['serverKey', 'Trocar a chave do servidor', 'senha', { de: 'nova', dica: 'Vazio mantém a atual.' }], ['mapId', 'Código do mapa', 'texto', { vazio: true, max: 100 }], ['googleRetentionDays', 'Guardar buscas do Google por quantos dias', 'int', { req: true }]] },
    removerChavesMapas: { chamada: 'PUT /platform/maps', rotulo: 'Remover as chaves', perigo: true, sensivel: true, feito: 'Chaves removidas. O mapa voltou ao OpenStreetMap.', corpo: () => ({ enabled: false, browserKey: '', serverKey: '' }) },
    testarMapas: { chamada: 'POST /platform/maps/test', rotulo: 'Testar', semCorpo: true, feito: 'Teste feito.', mostrar: teste },
    salvarAndroid: { chamada: 'PUT /platform/native-apps', rotulo: 'Configurar o Android', sensivel: true, campos: [['fcmServiceAccount', 'Conteúdo do arquivo .json da conta de serviço do Firebase', 'area', { req: true, linhas: 8 }]] },
    salvarIphone: { chamada: 'PUT /platform/native-apps', rotulo: 'Configurar o iPhone', sensivel: true, campos: [['apnsKey', 'Conteúdo do arquivo .p8 da Apple', 'area', { dica: 'Vazio mantém o atual.' }], ['apnsKeyId', 'Key ID', 'texto', { vazio: true, max: 20 }], ['apnsTeamId', 'Team ID', 'texto', { vazio: true, max: 20 }], ['apnsBundleId', 'Identificador do app', 'texto', { vazio: true, max: 200 }], ['apnsProduction', 'Ambiente de produção', 'sim']] },
    testarAplicativo: { chamada: 'POST /platform/native-apps/test', rotulo: 'Enviar um aviso de teste', feito: 'Teste feito.', mostrar: teste, campos: [['platform', 'Aparelho', 'escolha', { req: true, opcoes: { ANDROID: 'Android', IOS: 'iPhone' } }], ['token', 'Código do aparelho', 'texto', { largo: true, dica: 'Vazio manda para o último aparelho que usou o app, que pode ser de um cidadão.' }]] },
    salvarGuarda: {
      chamada: 'PUT /platform/privacy/retention', rotulo: 'Mudar os prazos', perigo: true, sensivel: true, aviso: 'Com a limpeza ligada, o que passar do prazo é apagado sozinho e não volta.',
      campos: [['enabled', 'Limpeza automática ligada', 'sim'], ['botChatDays', 'Conversas com o DigiBot (dias)', 'int', { req: true }], ['humanChatDays', 'Conversas com servidores (dias)', 'int', { req: true }], ['assistantDays', 'Assistente de IA (dias)', 'int', { req: true }], ['faceUnmatchedImageDays', 'Foto de quem não foi reconhecido (dias, até 30)', 'int', { req: true }], ['faceEventImageDays', 'Foto das passagens (dias)', 'int', { req: true }], ['faceEventDays', 'Registro das passagens (dias)', 'int', { req: true }]],
    },
    rodarGuarda: { chamada: 'POST /platform/privacy/retention/run', rotulo: 'Limpar agora', perigo: true, sensivel: true, semCorpo: true, tempo: 180_000, feito: 'Limpeza feita.', aviso: 'Apaga o que já passou do prazo. Não dá para desfazer.', mostrar: (r, ui) => ui.kv(Object.entries(r.summary).map(([k, n]) => [GUARDA[k] || ui.human(k), ui.num(n)])) },
    rodarGuardaFace: { chamada: 'POST /platform/privacy/retention/face/run', rotulo: 'Limpar a biometria agora', perigo: true, sensivel: true, semCorpo: true, tempo: 180_000, feito: 'Limpeza feita.', aviso: 'Apaga fotos e registros faciais que já passaram do prazo. Não dá para desfazer.', mostrar: (r, ui) => ui.card(ui.auto(r.summary)) },
    salvarFace: {
      chamada: 'PUT /platform/privacy/face-settings', rotulo: 'Ajustar o reconhecimento', perigo: true, sensivel: true, aviso: 'Trocar o modelo recalcula todas as biometrias já cadastradas.', mostrar: (r, ui) => (r.notice ? ui.notice(r.notice) : ''),
      campos: [['recognitionModel', 'Modelo', 'escolha', { req: true, opcoes: (d) => d.modelos.map((m) => [m.id, m.label]) }], ['matchThreshold', 'Reconhecer a partir de (0,30 a 0,90)', 'dec', { req: true }], ['reviewThreshold', 'Pedir revisão a partir de (0,20 a 0,85)', 'dec', { req: true }], ['minQuality', 'Qualidade mínima da foto (0,30 a 0,95)', 'dec', { req: true }], ['minLiveness', 'Prova de vida mínima (0,34 a 1)', 'dec', { req: true }], ['challengeYawDegrees', 'Giro do rosto no desafio (8 a 35 graus)', 'dec', { req: true }]],
    },
    salvarDocumentos: { chamada: 'PUT /platform/privacy/doc-scanner', rotulo: 'Ajustar', campos: [['smartCameraEnabled', 'Câmera inteligente', 'sim'], ['readingEnabled', 'Leitura automática dos dados', 'sim']] },
    novaPessoa: { chamada: 'POST /platform/team', rotulo: 'Nova pessoa na equipe', sensivel: true, feito: 'Pessoa adicionada.', mostrar: senha('Senha provisória'), campos: [['name', 'Nome', 'texto', { req: true, max: 120 }], ['email', 'E-mail', 'email', { req: true, max: 160 }], ['role', 'Papel', 'escolha', { req: true, opcoes: EQUIPE, padrao: 'PLATFORM_SUPPORT' }]] },
    editarPessoa: { chamada: 'PATCH /platform/team/:id', rotulo: 'Editar', sensivel: true, campos: [['name', 'Nome', 'texto', { req: true, max: 120 }], ['role', 'Papel', 'escolha', { req: true, opcoes: EQUIPE }], ['isActive', 'Ativa', 'sim']] },
    senhaPessoa: { chamada: 'POST /platform/team/:id/reset-password', rotulo: 'Nova senha', perigo: true, sensivel: true, semCorpo: true, feito: 'Senha trocada.', aviso: 'A senha atual deixa de funcionar.', mostrar: senha('Nova senha provisória') },
    criarBackup: { chamada: 'POST /platform/system/backup', rotulo: 'Fazer backup agora', perigo: true, semCorpo: true, tempo: 600_000, feito: 'Backup feito.', aviso: 'Copia o banco inteiro, de todos os municípios. Pode levar alguns minutos.', mostrar: (r, ui) => ui.text(r.message) },
    excluirBackup: { chamada: 'DELETE /platform/system/backup/:fileName', rotulo: 'Excluir', perigo: true, sensivel: true, feito: 'Backup excluído.' },
  },
  arquivos: {
    backup: { chamada: 'GET /platform/system/backup/:fileName' },
    registro: { chamada: 'GET /super-admin/system-logs/:fileName/download' },
    auditoria: { chamada: 'POST /super-admin/audit/export', nome: 'auditoria-digiurban.csv', corpo: ({ format, dateRange, status, action }) => ({ format, dateRange, filters: { ...(status ? { status } : {}), ...(action ? { action } : {}) } }) },
  },
};
