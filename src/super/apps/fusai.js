// Complemento da seção FusAI (/fusai): pessoas, provedores, avisos recebidos, histórico e funcionamento.
const PAPEL = { USER: 'Cliente', SUPER_ADMIN: 'Super administrador' };
const EQUIPE = { OWNER: 'Dono', ADMIN: 'Administrador', MEMBER: 'Membro' };
const EVENTO = { pending: 'Na fila', error: 'Com erro', processed: 'Processados' };
const ACOES = { '': 'Todas', wallet: 'Saldo', org: 'Clientes', user: 'Usuários', provider: 'Provedores', model: 'Modelos', settings: 'Ajustes', package: 'Pacotes', payment: 'Pagamentos', webhook: 'Avisos recebidos', privacy: 'Privacidade' };
const TELA = { provider: '/fusai', model: '/fusai/modelos', packages: '/fusai/ajustes', rate: '/fusai/ajustes' };
const ms = (v) => (v === null || v === undefined ? '—' : `${v.toLocaleString('pt-BR')} ms`);
const tempo = (s) => { const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600); return d ? `${d} d ${h} h` : `${h} h ${Math.floor((s % 3600) / 60)} min`; };
const usd = (v) => `US$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

module.exports = {
  id: 'fusai',
  raiz: '/internal/admin',
  volta: ['/fusai', 'FusAI'],
  paginas: [
    {
      id: '', nome: 'Pronto para vender',
      async ver(c) {
        const [r, o, fx] = await Promise.all([c.get('GET /readiness'), c.get('GET /overview'), c.get('GET /fx')]);
        return [
          r.ready ? c.notice('Tudo certo para vender.', 'ok') : c.notice('Falta resolver os itens marcados.', 'warning'),
          c.table(r.checks, [['Item', (x) => (TELA[x.id] ? c.html(`<a href="${TELA[x.id]}">${c.esc(x.label)}</a>`) : x.label)], ['Situação', (x) => (x.ok ? c.pill('Certo', 'ok') : c.pill('Falta', 'warning'))], ['Detalhe', 'detail']]),
          c.stats([['Usuários', c.num(o.users)], ['Clientes', c.num(o.organizations)], ['Provedores', c.num(o.providers)], ['Modelos à venda', c.num(o.activeModels)]]),
          c.section('Dólar', c.kv([['Cotação usada', `R$ ${c.num(fx.rate)}`], ['Atualização', fx.auto ? 'Automática, todo dia' : 'Manual'], ['Mudou em', c.when(fx.rateUpdatedAt)], fx.lastRun && ['Última consulta', fx.lastRun.status === 'updated' ? `Atualizada em ${c.when(fx.lastRun.at)}` : c.lines(`Recusada em ${c.when(fx.lastRun.at)}`, c.muted('A variação passou do limite de segurança.'))]])),
        ];
      },
    },
    {
      id: 'usuarios', nome: 'Usuários',
      async ver(c) {
        const r = await c.get('GET /users', {}, { q: c.q.q, cursor: c.q.cursor });
        return [
          c.filtros([['q', 'Nome ou e-mail']]),
          c.table(r.items, [['Pessoa', (u) => c.lines(c.bold(u.name || 'Sem nome'), c.muted(u.email), !u.emailVerified && c.muted('E-mail não confirmado'))], ['Papel', 'role', c.label(PAPEL)], ['Empresas', (u) => (u.organizations.length ? c.lines(...u.organizations.map((o) => c.html(`<a href="/fusai/clientes/${encodeURIComponent(o.id)}">${c.esc(o.name)}</a> <span class="muted">${c.esc(EQUIPE[o.role] || o.role)}</span>`))) : 'Nenhuma')], ['Situação', (u) => (u.banned ? c.lines(c.pill('Bloqueado', 'critical'), c.muted(u.banReason)) : c.pill('Ativo', 'ok'))], ['Último acesso', 'lastSeenAt', c.when], ['Cadastro', 'createdAt', c.day], ['Ações', (u) => [u.role === 'SUPER_ADMIN' ? '' : c.acao(u.banned ? 'desbloquear' : 'bloquear', { id: u.id }), c.acao('desconectar', { id: u.id })]]], { empty: 'Ninguém com este filtro.' }),
          c.proxima('cursor', r.nextCursor),
        ];
      },
    },
    {
      id: 'provedores', nome: 'Provedores',
      async ver(c) {
        const [{ providers }, saude, creditos] = await Promise.all([c.get('GET /providers'), c.get('GET /providers/health'), c.tentar('GET /providers/credits')]);
        const h = (p) => saude.providers.find((x) => x.providerId === p.id) || {}, k = (p) => creditos?.providers.find((x) => x.id === p.id);
        return [
          c.text('Chaves, saldo e modelos ficam em FusAI, na tela IAs e créditos.'),
          c.table(providers, [['Provedor', (p) => c.lines(c.html(`<a href="/fusai/ias/${encodeURIComponent(p.id)}">${c.esc(p.name)}</a>`), c.muted(p.baseUrl))], ['Situação', (p) => c.lines(p.status === 'ACTIVE' ? c.pill('Ligado', 'ok') : c.pill('Desligado'), p.keyError ? c.pill('Chave ilegível', 'critical') : !p.hasKey && c.pill('Sem chave', 'warning'), h(p).circuitOpen && c.pill('Pausado por falhas', 'critical'))], ['Últimas 24 horas', (p) => c.lines(c.plural(h(p).requests || 0, 'pedido', 'pedidos'), h(p).errorPct && `${h(p).errorPct.replace('.', ',')}% com erro`, h(p).p95LatencyMs && c.muted(`até ${ms(h(p).p95LatencyMs)}`))], ['Gasto', (p) => (k(p) ? c.lines(`${usd(k(p).spentUsd.d7)} em 7 dias`, c.muted(`${usd(k(p).spentUsd.d30)} em 30 dias`)) : '—')], ['Ordem', 'priority'], ['Espera máxima', (p) => ms(p.timeoutMs)], ['Modelos', 'modelCount', c.num],
            ['Ações', (p) => [c.acao('editarProvedor', { id: p.id }, { ...p, segundos: Math.round(p.timeoutMs / 1000) }), p.modelCount ? '' : c.acao('excluirProvedor', { id: p.id })]]]),
        ];
      },
    },
    {
      id: 'avisos', nome: 'Avisos recebidos',
      async ver(c) {
        const r = await c.get('GET /webhook-events', {}, { state: c.q.state, provider: c.q.provider, cursor: c.q.cursor });
        return [
          c.text('Mensagens que o Asaas e outros serviços mandam para o FusAI, como a confirmação de um Pix.'), c.filtros([['state', 'Situação', 'escolha', { opcoes: EVENTO, nenhum: 'Todas' }], ['provider', 'Serviço', 'texto', { ex: 'asaas' }]]),
          c.table(r.items, [['Quando', 'createdAt', c.when], ['Aviso', (x) => c.lines(c.bold(x.type), c.muted(x.provider))], ['Pagamento', (x) => c.lines(x.summary.valueCents !== null && c.money(x.summary.valueCents), c.muted(x.summary.providerPaymentId))], ['Situação', (x) => (x.error ? c.lines(c.pill('Erro', 'critical'), c.muted(x.error)) : x.processedAt ? c.pill('Processado', 'ok') : c.pill('Na fila', 'warning'))], ['Ações', (x) => (x.provider === 'asaas' ? c.acao('reprocessar', { id: x.id }) : '—')]], { empty: 'Nenhum aviso com este filtro.' }),
          c.proxima('cursor', r.nextCursor),
        ];
      },
    },
    {
      id: 'auditoria', nome: 'Auditoria',
      async ver(c) {
        const r = await c.get('GET /audit', {}, { action: c.q.action, q: c.q.q, cursor: c.q.cursor });
        return [
          c.filtros([['action', 'Assunto', 'escolha', { opcoes: ACOES }], ['q', 'E-mail de quem fez ou código do alvo']]),
          c.table(r.items, [['Quando', 'createdAt', c.when], ['Quem', (x) => (x.actor ? c.lines(x.actor.name || (x.actor.id === 'fuse-control' ? 'Fuse Control' : x.actor.id), c.muted(x.actor.email)) : 'Sistema')], ['Ação', 'action'], ['Alvo', 'target'], ['Detalhes', (x) => (x.metadata ? c.fold('Ver', c.auto(x.metadata)) : '—')]], { empty: 'Nada com este filtro.' }),
          c.proxima('cursor', r.nextCursor),
        ];
      },
    },
    {
      id: 'sistema', nome: 'Sistema',
      async ver(c) {
        const [s, g] = await Promise.all([c.get('GET /system'), c.get('GET /privacy/retention')]);
        const vivo = (x) => (x.ok ? c.lines(c.pill('Certo', 'ok'), ms(x.latencyMs)) : c.lines(c.pill('Falhou', 'critical'), x.error));
        return [
          c.kv([['Banco de dados', vivo(s.database)], ['Memória rápida (Redis)', vivo(s.redis)], ['No ar há', tempo(s.uptimeSeconds)], ['Versão', String(s.version).slice(0, 12)], ['Última mudança no banco', s.lastMigration]]),
          c.stats([['Avisos na fila', c.num(s.pendingInboundWebhooks)], ['Envios que falharam', c.num(s.failedOutboundWebhooks), s.failedOutboundWebhooks ? 'warning' : ''], ['Saldos reservados agora', c.num(s.activeHolds)]]),
          c.section('Fila de tarefas', s.queue ? c.auto(s.queue) : c.notice('A fila não respondeu.', 'critical')),
          c.section('Guarda dos registros de uso', c.text(g.days ? `Registros com mais de ${g.days} dias são apagados.` : 'Os registros são guardados para sempre.', ''), c.acao('mudarGuarda', {}, g)),
        ];
      },
    },
  ],
  acoes: {
    bloquear: { chamada: 'POST /users/:id/ban', rotulo: 'Bloquear', campos: [['reason', 'Motivo', 'texto', { req: true, max: 300, largo: true }]], aviso: 'A pessoa é desconectada e não entra mais.', perigo: true, sensivel: true },
    desbloquear: { chamada: 'POST /users/:id/unban', rotulo: 'Desbloquear', semCorpo: true },
    desconectar: { chamada: 'POST /users/:id/revoke-sessions', rotulo: 'Desconectar de tudo', semCorpo: true, aviso: 'A pessoa precisa entrar de novo em todos os aparelhos.', perigo: true },
    editarProvedor: { chamada: 'PATCH /providers/:id', rotulo: 'Editar', campos: [['name', 'Nome', 'texto', { req: true }], ['baseUrl', 'Endereço', 'url', { req: true }], ['priority', 'Ordem', 'int', { req: true, dica: 'O menor número é usado primeiro.' }], ['segundos', 'Espera máxima, em segundos', 'int', { req: true }]], corpo: ({ segundos, ...b }) => ({ ...b, timeoutMs: segundos * 1000 }), sensivel: true },
    excluirProvedor: { chamada: 'DELETE /providers/:id', rotulo: 'Excluir', perigo: true, sensivel: true },
    reprocessar: { chamada: 'POST /webhook-events/:id/reprocess', rotulo: 'Processar de novo', semCorpo: true, aviso: 'Um pagamento já creditado não é creditado outra vez.', perigo: true, feito: 'Voltou para a fila.' },
    mudarGuarda: { chamada: 'PUT /privacy/retention', rotulo: 'Mudar prazo', campos: [['days', 'Dias', 'int', { req: true, dica: 'No mínimo 180. Zero guarda para sempre.' }]], aviso: 'Diminuir o prazo apaga registros antigos para sempre.', perigo: true, sensivel: true },
  },
};
