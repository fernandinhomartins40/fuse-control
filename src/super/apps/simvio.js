const ASSINATURA = { active: ['Ativa', 'ok'], suspended: ['Suspensa', 'critical'], cancelled: 'Cancelada', sandbox: 'Só testes' };
const VERIFICACAO = { verified: ['Verificado', 'ok'], pending: ['Aguardando', 'warning'], failed: ['Falhou', 'critical'], expired: 'Expirou' };
const APARELHO = { active: ['Ativo', 'ok'], revoked: ['Desligado', 'critical'], pending: ['Aguardando', 'warning'] };
const PAPEL = { owner: 'Dono', admin: 'Administrador', member: 'Membro', developer: 'Desenvolvedor' };
const AMBIENTE = { live: 'Produção', sandbox: 'Teste', test: 'Teste' };
const motivo = ['reason', 'Motivo (fica na auditoria do Simvio)', 'texto', { req: true, max: 500, largo: true }];
const plano = [
  ['name', 'Nome', 'texto', { req: true, max: 60 }], ['price_cents', 'Preço por mês (R$)', 'centavos', { req: true }],
  ['max_live_applications', 'Aplicações em produção', 'int', { req: true }], ['max_devices', 'Aparelhos', 'int', { req: true }], ['active', 'Aberto para novos clientes', 'sim'],
];

module.exports = {
  id: 'simvio',
  raiz: '/internal',
  paginas: [
    {
      id: '', nome: 'Visão geral',
      async ver(c) {
        const o = await c.get('GET /v1/admin/overview');
        return [
          c.stats([
            ['Organizações', c.num(o.organizations.total), '', `${c.num(o.organizations.signups_7d)} nos últimos 7 dias`], ['Pagantes', c.num(o.organizations.paying)], ['Suspensas', c.num(o.organizations.suspended), o.organizations.suspended ? 'warning' : ''],
            ['Receita por mês', c.money(o.monthly_revenue_cents)], ['Usuários', c.num(o.users.total), '', `${c.num(o.users.unverified)} sem confirmar o e-mail`],
            ['Aparelhos ativos', c.num(o.devices.active), '', `${c.num(o.devices.offline)} desconectados`], ['Verificações em 30 dias', c.num(o.verifications_30d.created), '', `${c.num(o.verifications_30d.verified)} confirmadas`],
            ['Webhooks que falharam em 30 dias', c.num(o.failed_webhooks_30d), o.failed_webhooks_30d ? 'critical' : ''],
          ]),
          c.section('Organizações novas', c.table(o.recent_organizations, [['Organização', (x) => c.link(x.name, `organizacao/${x.id}`)], ['Criada', 'created_at', c.when]])),
          c.section('Aparelhos desconectados', c.table(o.offline_devices, [['Aparelho', 'name'], ['Organização', (x) => c.link(x.organization.name, `organizacao/${x.organization.id}`)], ['Visto por último', 'last_seen_at', c.when]], { empty: 'Todos conectados.' })),
        ];
      },
    },
    {
      id: 'organizacoes', nome: 'Organizações',
      async ver(c) {
        const r = await c.get('GET /v1/admin/organizations', {}, { q: c.q.q, status: c.q.status, cursor: c.q.cursor });
        return [
          c.filtros([['q', 'Buscar por nome, código ou e-mail'], ['status', 'Situação', 'escolha', { opcoes: { paying: 'Pagantes', sandbox: 'Só testes', suspended: 'Suspensas' }, nenhum: 'Todas' }]]),
          c.table(r.data, [
            ['Organização', (x) => c.link(x.name, `organizacao/${x.id}`)], ['Plano', 'plan.name'], ['Situação', (x) => (x.suspended ? c.pill('Suspensa', 'critical') : c.status(ASSINATURA)(x.subscription_status))],
            ['Vence', 'current_period_end', c.day], ['Membros', 'usage.members', c.num], ['Aparelhos', 'usage.active_devices', c.num], ['Em produção', 'usage.live_applications', c.num], ['Criada', 'created_at', c.day],
          ]),
          c.proxima('cursor', r.next_cursor),
        ];
      },
    },
    {
      id: 'organizacao', nome: 'Organização', menu: 'organizacoes', oculta: true,
      async ver(c) {
        const [o, planos] = await Promise.all([c.get('GET /v1/admin/organizations/:id', { id: c.id }), c.get('GET /v1/admin/plans')]);
        c.titulo(o.name, '', [c.url('organizacoes'), 'Organizações']);
        const p = { id: c.id };
        const s = o.subscription;
        return [
          o.suspended_at ? c.notice(`Suspensa em ${c.when(o.suspended_at)}: ${o.suspended_reason || 'sem motivo'}`, 'critical') : '',
          c.stats([['Plano', o.entitlements.plan_name], ['Verificados em 30 dias', c.num(o.stats.verified_30d)], ['Webhooks com falha em 30 dias', c.num(o.stats.failed_webhooks_30d)]]),
          c.kv([['Código', o.id], ['Criada', c.when(o.created_at)], ['Aplicações em produção permitidas', c.num(o.entitlements.max_live_applications)], ['Aparelhos permitidos', c.num(o.entitlements.max_devices)]]),
          c.section('Assinatura', c.kv([
            ['Situação', c.status(ASSINATURA)(s?.status || 'sandbox')], ['Vence', c.day(s?.current_period_end)], ['Anotações', s?.notes], ['Atualizada', c.when(s?.updated_at)],
            ['Cliente no Asaas', o.billing.asaas_customer_id], ['Assinatura no Asaas', o.billing.asaas_subscription_id], ['Plano cobrado', o.billing.plan_code], ['Fatura', c.ext(o.billing.invoice_url, 'Abrir fatura')], ['Atrasada desde', c.day(o.billing.overdue_since)], ['Termina em', c.day(o.billing.ends_at)],
          ]), c.acao('assinatura', p, s ? { ...s, current_period_end: s.current_period_end?.slice(0, 10) } : {}, { planos })),
          c.section('Membros', c.table(o.members, [['Nome', 'name'], ['E-mail', 'email'], ['Papel', 'role', c.label(PAPEL)], ['E-mail confirmado', 'email_verified', c.yes]])),
          c.section('Aplicações', c.table(o.applications, [['Nome', 'name'], ['Em produção', 'live_enabled', c.yes], ['Arquivada', 'archived', c.yes]])),
          c.section('Aparelhos', c.table(o.devices, [
            ['Aparelho', (x) => c.lines(x.name, c.muted(x.model))], ['Situação', 'status', c.status(APARELHO)], ['Saúde', (x) => c.auto(x.health)], ['Linha', (x) => (x.line ? c.lines(x.line.phone_masked, c.muted(x.line.status)) : '—')], ['Visto por último', 'last_seen_at', c.when],
            ['Ação', (x) => (x.status === 'revoked' ? '—' : c.acao('desligarAparelho', { id: c.id, deviceId: x.id }))],
          ])),
          c.section('Webhooks', c.table(o.webhooks, [['Endereço', 'url'], ['Aplicação', 'application'], ['Ambiente', 'environment', c.label(AMBIENTE)], ['Ligado', 'enabled', c.yes]])),
          c.section('Últimas verificações', c.table(o.verifications, [['Quando', 'created_at', c.when], ['Aplicação', 'application'], ['Ambiente', 'environment', c.label(AMBIENTE)], ['Telefone', 'phone_masked'], ['Situação', 'status', c.status(VERIFICACAO)], ['Motivo da falha', 'failure_reason']])),
          c.section('Administrar', c.acao('renomear', p, o), o.suspended_at ? c.acao('reativar', p) : c.acao('suspender', p), c.acao('excluir', p), c.row(c.botao('Ver auditoria desta organização', 'auditoria', { organization_id: o.id }))),
        ];
      },
    },
    {
      id: 'usuarios', nome: 'Usuários',
      async ver(c) {
        const r = await c.get('GET /v1/admin/users', {}, { q: c.q.q, cursor: c.q.cursor });
        const agir = (x) => c.row(
          x.email_verified ? '' : [c.acao('usuario', { id: x.id, action: 'confirm-email' }, {}, {}, { rotulo: 'Confirmar e-mail' }), c.acao('usuario', { id: x.id, action: 'resend-confirmation' }, {}, {}, { rotulo: 'Reenviar confirmação' })],
          c.acao('usuario', { id: x.id, action: 'send-reset' }, {}, {}, { rotulo: 'Enviar nova senha' }), c.acao('usuario', { id: x.id, action: 'end-sessions' }, {}, {}, { rotulo: 'Encerrar sessões' }));
        return [
          c.filtros([['q', 'Buscar por nome ou e-mail']]),
          c.table(r.data, [
            ['Usuário', (x) => c.lines(c.bold(x.name || 'Sem nome'), c.muted(x.email), x.is_super_admin && c.pill('Superadmin'))], ['E-mail confirmado', 'email_verified', c.yes],
            ['Organizações', (x) => c.lines(...x.organizations.map((o) => c.link(o.name, `organizacao/${o.id}`)))], ['Último acesso', 'last_login_at', c.when], ['Criado', 'created_at', c.day], ['Ações', agir],
          ]),
          c.proxima('cursor', r.next_cursor),
        ];
      },
    },
    {
      id: 'planos', nome: 'Planos',
      async ver(c) {
        const planos = await c.get('GET /v1/admin/plans');
        return [
          c.table(planos, [['Plano', (x) => c.lines(x.name, c.muted(x.code))], ['Preço', 'price_cents', c.money], ['Em produção', 'max_live_applications', c.num], ['Aparelhos', 'max_devices', c.num], ['Aberto', 'active', c.yes], ['Assinantes', 'subscribers', c.num]]),
          ...planos.map((x) => c.acao('editarPlano', { code: x.code }, x, {}, { rotulo: `Editar ${x.name}` })),
          c.acao('criarPlano', {}, { active: true }),
        ];
      },
    },
    {
      id: 'auditoria', nome: 'Auditoria',
      async ver(c) {
        const r = await c.get('GET /v1/admin/audit-logs', {}, { organization_id: c.q.organization_id, action: c.q.action, cursor: c.q.cursor });
        return [
          c.filtros([['action', 'Ação começa com'], ['organization_id', 'Código da organização']]),
          c.table(r.data, [['Quando', 'at', c.when], ['Ação', 'action'], ['Quem', (x) => c.lines(x.actor_type, c.muted(x.actor_id))], ['Organização', (x) => (x.organization ? c.link(x.organization.name || x.organization.id, `organizacao/${x.organization.id}`) : '—')], ['Alvo', (x) => c.lines(x.target_type, c.muted(x.target_id))], ['Detalhe', (x) => (x.metadata ? c.pre(x.metadata) : '—')]]),
          c.proxima('cursor', r.next_cursor),
        ];
      },
    },
  ],
  acoes: {
    assinatura: {
      chamada: 'PUT /v1/admin/organizations/:id/subscription', rotulo: 'Mudar plano, situação ou vencimento', sensivel: true,
      campos: [['plan_code', 'Plano', 'escolha', { nulo: true, nenhum: 'Nenhum (só testes)', opcoes: (d) => d.planos.filter((p) => p.active).map((p) => [p.code, p.name]) }], ['status', 'Situação', 'escolha', { req: true, opcoes: { active: 'Ativa', suspended: 'Suspensa', cancelled: 'Cancelada' } }],
        ['current_period_end', 'Vale até', 'data', { nulo: true }], ['notes', 'Anotações', 'area', { nulo: true, max: 1000 }]],
    },
    renomear: { chamada: 'PATCH /v1/admin/organizations/:id', rotulo: 'Trocar o nome', campos: [['name', 'Nome', 'texto', { req: true, max: 80 }]] },
    suspender: { chamada: 'POST /v1/admin/organizations/:id/suspend', rotulo: 'Suspender', perigo: true, aviso: 'Novas verificações ficam bloqueadas; as pendentes seguem até expirar.', campos: [motivo] },
    reativar: { chamada: 'POST /v1/admin/organizations/:id/reactivate', rotulo: 'Reativar', campos: [motivo] },
    excluir: { chamada: 'POST /v1/admin/organizations/:id/delete', rotulo: 'Excluir para sempre', perigo: true, sensivel: true, aviso: 'Não tem volta. Cancela a assinatura no Asaas e apaga as contas que só pertencem a esta organização.', feito: 'Organização excluída.', depois: () => 'organizacoes', campos: [['confirm_name', 'Digite o nome da organização', 'texto', { req: true }], motivo] },
    desligarAparelho: { chamada: 'POST /v1/admin/organizations/:id/devices/:deviceId/revoke', rotulo: 'Desligar', perigo: true, campos: [motivo] },
    usuario: { chamada: 'POST /v1/admin/users/:id/:action', rotulo: 'Agir', semCorpo: true, feito: 'Feito.' },
    criarPlano: { chamada: 'POST /v1/admin/plans', rotulo: 'Novo plano', campos: [['code', 'Código (letras minúsculas, números e hífen)', 'texto', { req: true, max: 40 }], ...plano] },
    editarPlano: { chamada: 'PUT /v1/admin/plans/:code', rotulo: 'Editar', aviso: 'Os limites mudam na hora para todos os assinantes do plano.', campos: plano },
  },
};
