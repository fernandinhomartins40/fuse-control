// Área das startups que não têm super-admin próprio (ou só o básico): usa as rotas comuns do Fuse Admin v1.
// `mais` acrescenta o que só aquele app tem: { acoes, lista(c), conta(c, u, extra) }.
// `tem` é a lista de features do app; `acoes`, as ações de conta que ele aceita; `planos`, o que set_plan aceita.
const CONTA = { active: ['Ativa', 'ok'], pending: ['Aguardando', 'warning'], blocked: ['Bloqueada', 'critical'] };
const ASSINATURA = { active: ['Em dia', 'ok'], past_due: ['Atrasada', 'critical'], canceled: 'Cancelada', trialing: ['Em teste', 'info'] };
const PERIODO = { 7: '7 dias', 30: '30 dias', 90: '90 dias', 365: '12 meses' };
const MOTIVO = ['reason', 'Motivo (fica no histórico)', 'texto', { req: true, max: 300, largo: true }];
const ROTA = 'POST /users/:id/actions';
const agir = (action, resto) => ({ chamada: ROTA, campos: [MOTIVO], corpo: (b) => ({ ...b, action, actor: 'painel' }), ...resto });
const ACOES = {
  approve: agir('approve', { rotulo: 'Aprovar' }),
  block: agir('block', { rotulo: 'Bloquear', aviso: 'A pessoa deixa de entrar.', perigo: true, sensivel: true }),
  unblock: agir('unblock', { rotulo: 'Desbloquear' }),
  reset_access: agir('reset_access', { rotulo: 'Mandar redefinição de senha', aviso: 'O app envia o e-mail para a pessoa.', feito: 'E-mail enviado.' }),
};

module.exports = ({ id, tem, acoes = [], planos = {}, extras = {}, nota = '', mais = {} }) => {
  const usa = (f) => tem.includes(f);
  const troca = acoes.includes('set_plan');
  const botoes = (c, u) => [
    acoes.includes('approve') && u.status === 'pending' ? c.acao('approve', { id: u.id }) : '',
    acoes.includes('block') && u.status !== 'blocked' ? c.acao('block', { id: u.id }) : '',
    acoes.includes('unblock') && u.status === 'blocked' ? c.acao('unblock', { id: u.id }) : '',
    acoes.includes('reset_access') ? c.acao('reset_access', { id: u.id }) : '',
    troca ? c.acao('set_plan', { id: u.id }, { plan: u.plan }) : '',
  ];
  const plano = (v) => planos[v] || v || '—';
  return {
    id, raiz: '', padrao: true,
    paginas: [
      {
        id: '', nome: 'Visão geral',
        async ver(c) {
          const dias = PERIODO[c.q.dias] ? Number(c.q.dias) : 30, to = new Date();
          const [s, m] = await Promise.all([c.get('GET /health'), usa('metrics') ? c.get('GET /metrics/summary', {}, { from: new Date(to - dias * 86_400_000).toISOString(), to: to.toISOString() }) : null]);
          return [
            nota ? c.text(nota, '') : '',
            s.ok ? '' : c.notice('O app respondeu, mas alguma parte dele falhou.', 'critical'),
            m ? [c.filtros([['dias', 'Período', 'escolha', { opcoes: PERIODO, req: true, padrao: 30 }]]), c.stats([['Cadastros novos', c.num(m.signups)], ['Ativos hoje', c.num(m.active_daily)], ['Ativos no mês', c.num(m.active_monthly)], ['Pagantes', c.num(m.paying)], ['Recebido no período', c.money(m.revenue_cents)]])] : '',
            c.section('Funcionamento', c.kv([['App', s.ok ? c.pill('No ar', 'ok') : c.pill('Com falha', 'critical')], ...Object.entries(s.checks || {}).map(([k, v]) => [k === 'db' ? 'Banco de dados' : c.human(k), v === 'ok' ? c.pill('Certo', 'ok') : c.pill(v, 'critical')]), ['Versão', s.version ? String(s.version).slice(0, 12) : '—']])),
          ];
        },
      },
      usa('users') && {
        id: 'contas', nome: 'Contas',
        async ver(c) {
          const r = await c.get('GET /users', {}, { q: c.q.q, status: c.q.status, page: c.q.page, per_page: 50 });
          return [
            c.filtros([['q', 'Nome ou e-mail'], ['status', 'Situação', 'escolha', { opcoes: CONTA, nenhum: 'Todas' }]]),
            mais.lista ? c.row(...mais.lista(c)) : '',
            c.table(r.users, [['Conta', (u) => c.lines(c.link(u.name || 'Sem nome', `conta/${u.id}`), c.muted(u.email))], ['Telefone', 'phone'], ['Plano', 'plan', plano], ['Situação', 'status', c.status(CONTA)], ['Cadastro', 'created_at', c.day]], { empty: 'Ninguém com este filtro.' }),
            c.paginas(r.page, Math.ceil(r.total / 50), r.total),
          ];
        },
      },
      usa('users') && {
        id: 'conta', nome: 'Conta', menu: 'contas', oculta: true,
        async ver(c) {
          const { user: u, extra } = await c.get('GET /users/:id', { id: c.id });
          c.titulo(u.name || 'Sem nome', u.email, [c.url('contas'), 'Contas']);
          return [c.kv([['Situação', c.status(CONTA)(u.status)], ['Plano', plano(u.plan)], ['Telefone', u.phone], ['Cadastro', c.when(u.created_at)], ...Object.entries(extra || {}).map(([k, v]) => [extras[k] || c.human(k), c.auto(v)])]), c.row(...botoes(c, u), ...(mais.conta ? mais.conta(c, u, extra || {}) : []))];
        },
      },
      usa('pending') && {
        id: 'aguardando', nome: 'Aguardando',
        async ver(c) {
          const { users } = await c.get('GET /users/pending');
          return c.table(users, [['Conta', (u) => c.lines(c.link(u.name || 'Sem nome', `conta/${u.id}`), c.muted(u.email))], ['Cadastro', 'created_at', c.when], ['Ações', (u) => botoes(c, u)]], { empty: 'Ninguém aguardando.' });
        },
      },
      usa('billing') && {
        id: 'assinaturas', nome: 'Assinaturas',
        async ver(c) {
          const { subscriptions } = await c.get('GET /billing/subscriptions', {}, { status: c.q.status });
          return [c.filtros([['status', 'Situação', 'escolha', { opcoes: ASSINATURA, nenhum: 'Todas' }]]), c.table(subscriptions, [['Conta', (x) => c.link('Abrir conta', `conta/${x.user_id}`)], ['Plano', 'plan', plano], ['Situação', 'status', c.status(ASSINATURA)], ['Valor', (x) => `${c.money(x.amount_cents)} por ${x.interval === 'year' ? 'ano' : 'mês'}`], ['Vale até', 'current_period_end', c.day]], { empty: 'Nenhuma assinatura.' })];
        },
      },
    ].filter(Boolean),
    comuns: acoes,
    acoes: { ...mais.acoes, ...Object.fromEntries(acoes.map((a) => [a, a === 'set_plan' ? agir('set_plan', { rotulo: 'Trocar plano', campos: [['plan', 'Plano', 'escolha', { opcoes: planos, req: true }], MOTIVO], sensivel: true }) : ACOES[a]])) },
  };
};
