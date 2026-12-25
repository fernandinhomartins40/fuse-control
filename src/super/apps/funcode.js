// Admin do Fun Code: pessoas, turmas, chamada, lista de espera, inscrições, curso e avisos.
const PAPEL = { ALUNO: 'Aluno', INSTRUTOR: 'Professor', ADMIN: 'Admin' };
const TURMA = { RASCUNHO: 'Rascunho', INSCRICOES_ABERTAS: ['Inscrições abertas', 'info'], EM_ANDAMENTO: ['Em andamento', 'ok'], CONCLUIDA: 'Concluída', CANCELADA: ['Cancelada', 'critical'] };
const MODALIDADE = { ONLINE: 'Online', PRESENCIAL: 'Presencial', HIBRIDA: 'Híbrida' };
const PRESENCA = { PRESENTE: ['Presente', 'ok'], FALTA: ['Falta', 'critical'], JUSTIFICADA: ['Falta justificada', 'warning'] };
const PAGAMENTO = { PENDENTE: ['Aguardando', 'warning'], PAGO: ['Pago', 'ok'], ATRASADO: ['Vencido', 'critical'], CANCELADO: 'Cancelado', ESTORNADO: 'Devolvido', CONTESTADO: ['Contestado', 'critical'] };
const ACESSO = { ATIVA: ['Ativa', 'ok'], PENDENTE: ['Aguardando pagamento', 'warning'], INADIMPLENTE: ['Inadimplente', 'critical'], SUSPENSA: ['Suspensa', 'critical'], CANCELADA: 'Cancelada', EXPIRADA: 'Expirada' };
const FORMA = { PIX: 'Pix', CREDIT_CARD: 'Cartão' };
const MODO = { desligado: 'Pagamento desligado: a compra não aparece para o aluno.', simulado: 'Pagamento de teste: as cobranças são de mentira.', asaas: 'Pagamento pelo Asaas: cobranças de verdade. Devolução se faz no painel do Asaas.' };
const TIPO = { conta: 'Contas', acesso: 'Acesso', turma: 'Turmas', pagamento: 'Pagamentos', curso: 'Curso', aviso: 'Avisos' };
const FILTRO = { alunos: 'Alunos', 'sem-acesso': 'Sem acesso', 'sem-entrar': 'Sem entrar há 7 dias', parados: 'Sem lição há 7 dias', 'sem-turma': 'Sem turma', suspensos: 'Suspensos', equipe: 'Equipe' };
const FILTRO_INSCRICAO = { aguardando: 'Aguardando', pagas: 'Pagas', 'sem-vaga': 'Pagas sem vaga', problema: 'Precisam da equipe', encerradas: 'Encerradas' };

// Data de encontro e de turma é gravada à meia-noite UTC: só o dia conta.
const dia = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '—');
const hora = (e) => [e.horaInicio, e.horaFim].filter(Boolean).join(' às ');
const vagas = (c, t) => (t.vagas ? `${c.num(t._count.membros)} de ${c.num(t.vagas)} vagas` : `${c.plural(t._count.membros, 'aluno', 'alunos')}, sem limite`);
const registro = (c) => [['Quando', 'criadoEm', c.when], ['O quê', (x) => c.lines(c.bold(x.nome), c.muted(x.resumo))], ['Quem', 'atorNome']];
const recado = (r, ui) => ui.text(r.mensagem, '');
const fila = (c) => [['Pessoa', (x) => c.lines(x.user ? c.link(x.user.nome, `pessoa/${x.user.id}`) : x.nome, c.muted(x.user?.email || x.email), c.muted(x.user?.telefone || x.telefone))], ['Entrou', 'criadoEm', c.when], ['Situação', (x) => c.lines(x.pagaEm ? c.pill('Já pagou', 'ok') : 'Esperando', x.user?.situacao === 'SUSPENSO' && c.pill('Suspenso, não é chamado', 'critical'))], ['Ação', (x) => (x.pagaEm ? '—' : c.acao('tirarDaFila', { id: x.id }))]];

const DADOS_TURMA = [
  ['nome', 'Nome da turma', 'texto', { req: true }], ['courseId', 'Curso', 'escolha', { opcoes: (d) => d.cursos || [], req: true }], ['situacao', 'Situação', 'escolha', { opcoes: TURMA, req: true, padrao: 'RASCUNHO', dica: 'Com inscrições abertas, o aluno vê a turma e pode entrar na lista de espera.' }], ['modalidade', 'Modalidade', 'escolha', { opcoes: MODALIDADE, req: true, padrao: 'ONLINE' }],
  ['linkOnline', 'Link da sala virtual', 'texto', { dica: 'Obrigatório na online. Começa com https://' }], ['local', 'Local', 'texto', { dica: 'Obrigatório na presencial e na híbrida.' }], ['sala', 'Sala ou bloco'], ['endereco', 'Endereço'], ['cidade', 'Cidade'], ['uf', 'Estado', 'texto', { max: 2 }],
  ['inicioEm', 'Início', 'data'], ['fimEm', 'Término', 'data'], ['vagas', 'Vagas', 'int', { dica: 'Vazio é sem limite.' }], ['instrutorId', 'Professor', 'escolha', { opcoes: (d) => d.instrutores || [], nenhum: 'Sem responsável' }], ['descricao', 'Descrição (o aluno vê)', 'area'], ['observacoes', 'Observações internas', 'area'],
];
const ENCONTRO = [['data', 'Data', 'data', { req: true }], ['horaInicio', 'Começa', 'relogio'], ['horaFim', 'Termina', 'relogio'], ['modalidade', 'Como', 'escolha', { opcoes: { PRESENCIAL: 'Presencial', REMOTO: 'Remoto' }, req: true, padrao: 'PRESENCIAL' }], ['titulo', 'Título'], ['local', 'Local'], ['sala', 'Sala'], ['endereco', 'Endereço'], ['linkOnline', 'Link da sala virtual', 'texto', { dica: 'Começa com https://' }], ['pauta', 'Pauta', 'area']];
const escolhas = (o) => ({ cursos: o.cursos.map((x) => [x.id, x.titulo]), instrutores: o.instrutores.map((x) => [x.id, `${x.nome} (${PAPEL[x.papel]})`]) });

module.exports = {
  id: 'funcode',
  raiz: '/internal',
  paginas: [
    {
      id: '', nome: 'Visão geral',
      async ver(c) {
        const v = await c.get('GET /visao'), i = v.inscricoes;
        const atencao = [
          [i['sem-vaga'], 'Pagaram e estão sem vaga', 'inscricoes', { filtro: 'sem-vaga' }], [i.problema, 'Pagamentos que precisam da equipe', 'inscricoes', { filtro: 'problema' }], [v.cursoFechado, 'Cursos com lições ainda em rascunho', 'curso'],
          ...v.paraChamar.map((t) => [t.vagas === null ? 1 : t.vagas - t._count.membros - t._count.inscricoes, `Vagas com gente na fila em ${t.nome}`, `turma/${t.id}`]),
          [v.esperando, 'Lugares na lista de espera', 'espera'], [v.semAcesso, 'Alunos sem acesso ao curso', 'pessoas', { filtro: 'sem-acesso' }], [v.semEntrar, 'Com acesso, sem entrar há 7 dias', 'pessoas', { filtro: 'sem-entrar' }], [v.licoes ? v.parados : 0, 'Entraram, mas não concluíram lição em 7 dias', 'pessoas', { filtro: 'parados' }], [v.semTurma, 'Com acesso e sem turma', 'pessoas', { filtro: 'sem-turma' }],
        ].filter(([n]) => n > 0);
        return [
          c.stats([['Alunos', c.num(v.alunos), '', `${c.num(v.novos)} em 7 dias`], ['Com acesso ao curso', c.num(v.ativos)], ['Entraram em 7 dias', c.num(v.entraram)], ['Turmas abertas', c.num(v.turmas.filter((t) => t.situacao !== 'RASCUNHO').length)]]),
          c.section('Precisa de atenção', c.table(atencao, [['Quantos', '0', c.num], ['O quê', (x) => c.link(x[1], x[2], x[3])]], { empty: 'Nada pendente.' })),
          c.section('Turmas', c.table(v.turmas, [['Turma', (x) => c.lines(c.link(x.nome, `turma/${x.id}`), c.muted(x.instrutor?.nome || 'Sem professor'))], ['Alunos', (x) => vagas(c, x)], ['Situação', 'situacao', c.status(TURMA)]], { empty: 'Nenhuma turma aberta.' })),
          c.section('Próximos encontros', c.table(v.encontros, [['Quando', (x) => c.lines(dia(x.data), c.muted(hora(x)))], ['Turma', (x) => c.link(x.cohort.nome, `turma/${x.cohort.id}`)], ['Alunos', 'cohort._count.membros', c.num], ['Professor', 'cohort.instrutor.nome']], { empty: 'Nenhum encontro marcado.' })),
          c.section('Quem concluiu cada semana', c.table(v.semanas, [['Semana', (x) => `${x.ordem}. ${x.titulo}`], ['Concluíram', 'concluiram', c.num]], { empty: 'Nenhuma lição carregada.' })),
          c.section('Contas novas por semana', c.table(v.porSemana, [['A partir de', 'inicio', c.day], ['Contas', 'quantos', c.num]])),
          c.section('Atividade recente', c.table(v.atividade, registro(c), { empty: 'Nada registrado.' })),
        ];
      },
    },
    {
      id: 'pessoas', nome: 'Pessoas',
      async ver(c) {
        const r = await c.get('GET /pessoas', {}, { q: c.q.q, filtro: c.q.filtro, page: c.q.page });
        return [
          c.filtros([['q', 'Nome ou e-mail'], ['filtro', 'Mostrar', 'escolha', { opcoes: FILTRO, nenhum: 'Todos' }]]), c.row(c.baixar('Alunos em planilha', 'alunos')), c.acao('criarPessoa'),
          c.table(r.pessoas, [['Pessoa', (x) => c.lines(c.link(x.nome, `pessoa/${x.id}`), c.muted(x.email))], ['Acesso', (x) => (x.situacao === 'SUSPENSO' ? c.pill('Suspenso', 'critical') : x.papel !== 'ALUNO' ? c.pill(PAPEL[x.papel], 'info') : x.comAcesso ? c.pill('Com acesso', 'ok') : c.pill('Sem acesso', 'warning'))], ['Turma', (x) => x.turmas.map((t) => t.nome).join(', ') || 'Sem turma'], ['Lições', (x) => (x.papel === 'ALUNO' && r.licoes ? `${c.num(x.feitas)} de ${c.num(r.licoes)}` : '—')], ['Último acesso', 'ultimoAcessoEm', c.when]], { empty: 'Ninguém neste filtro.' }),
          c.paginas(r.pagina, r.paginas, r.total),
        ];
      },
    },
    {
      id: 'pessoa', nome: 'Pessoa', menu: 'pessoas', oculta: true,
      async ver(c) {
        const { pessoa: x, lugares, cursos, historico, progresso: g } = await c.get('GET /pessoas/:id', { id: c.id }), p = { id: c.id };
        c.titulo(x.nome, x.email, [c.url('pessoas'), 'Pessoas']);
        return [
          c.kv([['Papel', PAPEL[x.papel]], ['Situação', x.situacao === 'SUSPENSO' ? c.pill('Suspenso', 'critical') : g?.situacao === 'sem-acesso' ? c.pill('Sem acesso', 'warning') : c.pill('Ativo', 'ok')], ['Telefone', x.telefone || 'Não informado'], ['18 anos', x.maioridadeConfirmadaEm ? 'Confirmado' : 'Não confirmado'], ['Conta criada', c.when(x.criadoEm)], ['Último acesso', c.when(x.ultimoAcessoEm)]]),
          c.section('Acesso ao curso', c.table(x.assinaturas, [['Plano', 'plan.nome', c.bold], ['Até', (a) => (a.semExpiracao ? 'Sem prazo' : c.day(a.cicloFimEm))], ['Situação', 'status', c.status(ACESSO)], ['Ação', (a) => (a.status === 'ATIVA' ? c.acao('encerrarAcesso', { ...p, assinaturaId: a.id }) : '—')]], { empty: 'Nenhum acesso liberado.' }), c.acao('liberarAcesso', p, { courseId: cursos[0]?.id }, { cursos: cursos.map((k) => [k.id, k.titulo]) })),
          g ? c.section('Progresso', c.text(`${c.num(g.feitas)} de ${c.num(g.total)} lições concluídas.`), g.semanas.length ? c.table(g.semanas, [['Semana', 'numero'], ['Lições', (s) => `${s.feitas} de ${s.total}`]]) : '') : '',
          c.section('Turmas e presença', c.table(x.membroTurmas, [['Turma', (m) => c.link(m.cohort.nome, `turma/${m.cohort.id}`)]], { empty: 'Não está em nenhuma turma.' }), lugares.length ? c.table(lugares, [['Lista de espera', (l) => c.link(l.nome, l.porCidade ? 'espera' : `turma/${l.fila}`)], ['Posição', (l) => `${l.posicao}º`], ['Desde', 'desde', c.when]]) : '', x.presencas.length ? c.table(x.presencas, [['Encontro', (r) => c.lines(r.meeting.titulo || `Encontro ${r.meeting.ordem}`, c.muted(r.meeting.cohort.nome))], ['Data', 'meeting.data', dia], ['Presença', 'situacao', c.status(PRESENCA)]]) : ''),
          c.section('Conta', x.situacao === 'SUSPENSO' ? c.acao('reativarPessoa', p) : c.acao('suspenderPessoa', p), c.acao('trocarPapel', p, x), c.acao('senhaProvisoria', p)),
          c.section('Histórico desta conta', c.table(historico, registro(c), { empty: 'Nenhuma ação da equipe.' })),
        ];
      },
    },
    {
      id: 'turmas', nome: 'Turmas',
      async ver(c) {
        const [r, o] = await Promise.all([c.get('GET /turmas', {}, { situacao: c.q.situacao }), c.get('GET /opcoes')]);
        return [
          c.filtros([['situacao', 'Situação', 'escolha', { opcoes: TURMA, nenhum: 'Todas' }]]), c.row(c.botao(`Lista de espera (${c.num(r.esperando)})`, 'espera')), c.acao('criarTurma', {}, { cidade: c.q.cidade, uf: c.q.uf, modalidade: c.q.cidade ? 'PRESENCIAL' : undefined }, escolhas(o), { aberto: !!c.q.cidade }),
          c.table(r.turmas, [['Turma', (x) => c.lines(c.link(x.nome, `turma/${x.id}`), c.muted(x.instrutor?.nome || 'Sem professor'))], ['Onde', (x) => (x.modalidade === 'ONLINE' ? 'Online' : c.lines([x.cidade, x.uf].filter(Boolean).join(', ') || 'Sem cidade', c.muted(MODALIDADE[x.modalidade])))], ['Situação', 'situacao', c.status(TURMA)], ['Alunos', (x) => c.lines(vagas(c, x), x.naFila > 0 && c.pill(`${x.naFila} na espera`, 'warning'))], ['Próximo encontro', (x) => (x.encontros[0] ? dia(x.encontros[0].data) : x._count.encontros ? 'Todos já passaram' : 'Sem datas')]], { empty: 'Nenhuma turma.' }),
        ];
      },
    },
    {
      id: 'turma', nome: 'Turma', menu: 'turmas', oculta: true,
      async ver(c) {
        const [r, o] = await Promise.all([c.get('GET /turmas/:id', { id: c.id }), c.get('GET /opcoes')]);
        const t = r.turma, p = { cohortId: c.id }, alunos = t.membros.map((m) => m.user), validos = t.encontros.filter((e) => !e.canceladoEm);
        const marcas = validos.flatMap((e) => e.presencas), presentes = marcas.filter((m) => m.situacao === 'PRESENTE').length;
        const proximo = r.daTurma.length ? c.acao('chamar', p, { fila: c.id }) : '', cheia = r.fechada || r.livres === 0;
        c.titulo(t.nome, [MODALIDADE[t.modalidade], t.cidade, t.instrutor ? `Professor: ${t.instrutor.nome}` : 'Sem professor'].filter(Boolean).join(' · '), [c.url('turmas'), 'Turmas']);
        return [
          c.stats([['Situação', c.status(TURMA)(t.situacao)], ['Alunos', c.num(alunos.length), '', t.vagas ? `de ${c.num(t.vagas)} vagas` : 'sem limite'], ['Vagas livres', r.livres === null ? 'Sem limite' : c.num(r.livres), '', t._count.inscricoes ? `${c.num(t._count.inscricoes)} guardadas para quem está pagando` : ''], ['Presença', marcas.length ? c.pct(Math.round((presentes / marcas.length) * 100)) : 'Sem chamada'], ['Na espera', c.num(r.daTurma.length + r.daCidade.length)]]),
          c.section('Encontros', c.table(t.encontros, [['Encontro', (e) => c.lines(c.bold(e.titulo || `Encontro ${e.ordem}`), c.muted(e.pauta))], ['Quando', (e) => c.lines(dia(e.data), c.muted(hora(e)))], ['Onde', (e) => (e.modalidade === 'REMOTO' ? (e.linkOnline ? c.ext(e.linkOnline, 'Sala virtual') : 'Remoto') : [e.local, e.sala].filter(Boolean).join(', ') || '—')], ['Chamada', (e) => (e.canceladoEm ? c.lines(c.pill('Cancelado', 'critical'), c.muted(e.motivoCancelamento)) : !alunos.length ? 'Sem alunos' : c.link(e.presencas.length ? `${e.presencas.filter((x) => x.situacao === 'PRESENTE').length} de ${e.presencas.length} vieram` : 'Fazer chamada', `chamada/${c.id}/${e.id}`))], ['Ações', (e) => { const q = { ...p, id: e.id }; return [c.acao('editarEncontro', q, { ...e, data: String(e.data).slice(0, 10) }), e.canceladoEm ? c.acao('reativarEncontro', q) : c.acao('cancelarEncontro', q), e.presencas.length ? '' : c.acao('excluirEncontro', q)]; }]], { empty: 'Nenhum encontro marcado.' }), c.acao('gerarEncontros', p), c.acao('criarEncontro', p, { modalidade: t.modalidade === 'ONLINE' ? 'REMOTO' : 'PRESENCIAL' })),
          c.section('Alunos', c.table(t.membros, [['Aluno', (m) => c.lines(c.link(m.user.nome, `pessoa/${m.user.id}`), c.muted(m.user.email))], ['Telefone', 'user.telefone'], ['Presença', (m) => { const d = marcas.filter((x) => x.userId === m.user.id); return d.length ? `${d.filter((x) => x.situacao === 'PRESENTE').length} de ${d.length}` : 'Sem chamada'; }], ['Ação', (m) => c.acao('tirarAluno', { ...p, userId: m.user.id })]], { empty: 'Ninguém na turma ainda.' }), r.fechada ? c.text('Turma encerrada: não recebe mais alunos.') : r.livres === 0 ? c.text('Turma lotada. Para incluir mais gente, aumente as vagas.') : [c.acao('porAluno', p), r.semTurma.length ? c.fold('Alunos com acesso e sem turma', c.table(r.semTurma, [['Nome', 'nome'], ['E-mail', 'email']])) : '']),
          c.section('Lista de espera', c.text('Quem já pagou vem primeiro; depois, a ordem de chegada. Ninguém entra sozinho.'), cheia ? '' : proximo, c.table(r.daTurma, fila(c), { empty: 'Ninguém esperando por esta turma.' })),
          r.daCidade.length ? c.section(`Esperando uma turma em ${t.cidade}`, cheia ? '' : c.acao('chamar', p, { fila: r.chaveDaCidade }), c.table(r.daCidade, fila(c))) : '',
          c.section('Dados da turma', c.acao('salvarTurma', { id: c.id }, { ...t, inicioEm: String(t.inicioEm || '').slice(0, 10), fimEm: String(t.fimEm || '').slice(0, 10) }, escolhas(o))),
        ];
      },
    },
    {
      id: 'chamada', nome: 'Chamada', menu: 'turmas', oculta: true,
      async ver(c) {
        const { turma: t } = await c.get('GET /turmas/:id', { id: c.id }), e = t.encontros.find((x) => x.id === c.sub);
        if (!e) return c.notice('Encontro não encontrado.', 'critical');
        c.titulo(`Chamada: ${e.titulo || `Encontro ${e.ordem}`}`, `${t.nome} · ${dia(e.data)}`, [c.url(`turma/${c.id}`), t.nome]);
        const de = (s) => t.membros.map((m) => m.user.id).filter((id) => e.presencas.some((x) => x.userId === id && x.situacao === s));
        return [
          c.table(t.membros, [['Aluno', 'user.nome', c.bold], ['Agora', (m) => { const x = e.presencas.find((y) => y.userId === m.user.id); return x ? c.status(PRESENCA)(x.situacao) : 'Não chamado'; }]]),
          c.acao('fazerChamada', { meetingId: e.id }, { presentes: de('PRESENTE'), faltas: de('FALTA'), justificadas: de('JUSTIFICADA') }, { alunos: t.membros.map((m) => [m.user.id, m.user.nome]) }, { aberto: true }),
        ];
      },
    },
    {
      id: 'espera', nome: 'Lista de espera',
      async ver(c) {
        const { filas } = await c.get('GET /filas');
        if (!filas.length) return c.text('Ninguém está esperando.');
        return filas.map((f) => c.section(f.turma?.nome || `${f.cidade}, ${f.uf || ''}`, c.text(f.uf && !f.turmasDaCidade.length ? 'Sem turma nesta cidade.' : c.plural(f.pessoas.length, 'pessoa', 'pessoas')), c.row(f.turma ? c.botao('Abrir a turma', `turma/${f.turma.id}`) : f.turmasDaCidade.length ? c.botao('Chamar na turma', `turma/${f.turmasDaCidade[0].id}`) : c.botao('Criar turma', 'turmas', { cidade: f.cidade, uf: f.uf })), c.table(f.pessoas, fila(c))));
      },
    },
    {
      id: 'inscricoes', nome: 'Inscrições',
      async ver(c) {
        const r = await c.get('GET /inscricoes', {}, { q: c.q.q, filtro: c.q.filtro, page: c.q.page }), n = r.contas;
        return [
          c.text(MODO[r.modo]), r.impedimento ? c.notice(`O modo pedido na configuração foi recusado. ${r.impedimento}`, 'critical') : '',
          c.stats([['Confirmado', c.money(r.confirmadoCentavos), '', c.plural(n.pagas, 'inscrição paga', 'inscrições pagas')], ['Aguardando', c.num(n.aguardando)], ['Pagas sem vaga', c.num(n['sem-vaga']), n['sem-vaga'] ? 'warning' : ''], ['Precisam da equipe', c.num(n.problema), n.problema ? 'critical' : '']]),
          c.filtros([['q', 'Nome, e-mail, turma ou cidade'], ['filtro', 'Mostrar', 'escolha', { opcoes: FILTRO_INSCRICAO, nenhum: 'Todas' }]]),
          c.table(r.inscricoes, [['Pessoa', (x) => c.lines(c.link(x.user.nome, `inscricao/${x.id}`), c.muted(x.user.email))], ['Inscrição', (x) => c.lines(x.inscricao?.modalidade === 'ONLINE' ? 'Só online' : 'Presencial e online', c.muted(x.inscricao?.turma?.nome))], ['Valor', (x) => c.lines(c.money(x.valorCentavos), c.muted(FORMA[x.formaPagamento]))], ['Situação', (x) => c.lines(c.status(PAGAMENTO)(x.status), x.semVaga && c.pill('Sem vaga', 'warning'), x.problema && c.pill('Conferir', 'critical'))], ['Pedido', 'criadoEm', c.when]], { empty: 'Nenhuma inscrição.' }), c.paginas(r.pagina, r.paginas, r.total),
        ];
      },
    },
    {
      id: 'inscricao', nome: 'Inscrição', menu: 'inscricoes', oculta: true,
      async ver(c) {
        const r = await c.get('GET /inscricoes/:id', { id: c.id }), x = r.pagamento, i = x.inscricao, minhas = x.user.membroTurmas.map((m) => m.cohort);
        c.titulo(`Inscrição de ${x.user.nome}`, x.user.email, [c.url('inscricoes'), 'Inscrições']);
        return [
          r.alerta ? c.notice(r.alerta, 'critical') : '', x.semVaga ? c.notice('Pagou e está sem lugar na turma. Aumente as vagas e chame da fila, coloque em outra turma ou devolva o valor no provedor.', 'warning') : '', c.row(c.botao('Abrir a ficha', `pessoa/${x.user.id}`), i?.turma ? c.botao('Abrir a turma', `turma/${i.turma.id}`) : ''),
          c.section('Pagamento', c.kv([['Situação', c.status(PAGAMENTO)(x.status)], ['Valor', c.money(x.valorCentavos)], ['Forma', FORMA[x.formaPagamento] || 'Não informada'], ['Vence em', dia(x.vencimentoEm)], ['Pago em', c.when(x.pagoEm)], x.estornadoEm && ['Devolvido em', c.when(x.estornadoEm)], ['Provedor', x.provedor === 'simulado' ? 'De teste' : 'Asaas'], ['Situação no provedor', r.noProvedor || 'Não conferida'], ['Última conferência', c.when(x.conferidoEm)]].filter(Boolean)), r.podeConferir ? c.acao('conferirPagamento', { id: c.id }) : ''),
          c.section('Inscrição', c.kv([['Modalidade', i ? (i.modalidade === 'ONLINE' ? 'Só online' : MODALIDADE[i.modalidade]) : x.descricao], ['Cidade', i?.cidade], ['Turma pedida', i?.turma?.nome || 'Sem turma'], ['Lugar', minhas.length ? `Na turma ${minhas.map((t) => t.nome).join(', ')}` : i?.listaDeEspera ? 'Na lista de espera' : i?.reservaAte && new Date(i.reservaAte) > new Date() ? `Vaga guardada até ${c.when(i.reservaAte)}` : 'Nenhum'], ['Acesso', x.assinatura ? c.lines(c.status(ACESSO)(x.assinatura.status), c.muted(`até ${c.day(x.assinatura.cicloFimEm)}`)) : 'Não liberado'], ['18 anos', i ? c.when(i.maioridadeConfirmadaEm) : 'Sem registro'], ['Aceite', i ? `${c.when(i.aceiteEm)}${i.aceiteVersao ? `, versão ${i.aceiteVersao}` : ''}` : 'Sem registro']])),
          c.section('O que aconteceu', c.table(r.historico, registro(c), { empty: 'Nada registrado.' })),
        ];
      },
    },
    {
      id: 'curso', nome: 'Curso',
      async ver(c) {
        const r = await c.get('GET /cursos');
        return [
          ...r.cursos.map((x) => c.section(x.titulo, c.kv([['Situação', x.publicado ? c.pill('Publicado', 'ok') : c.pill('Rascunho', 'warning')], ['Lições', c.num(x.modulos.reduce((s, m) => s + m.licoes, 0))], ['Alunos com acesso', c.num(r.alcance)]]), c.acao(x.publicado ? 'despublicarCurso' : 'publicarCurso', { courseId: x.id }), c.table(x.modulos, [['Semana', (m) => `${m.ordem}. ${m.titulo}`], ['Lições', (m) => (m.licoes ? c.num(m.licoes) : 'Fechada, sem lição')], ['Exercícios', 'exercicios', c.num]]))),
          c.section('Publicações', c.table(r.historico, registro(c), { empty: 'Nenhuma ainda.' })),
        ];
      },
    },
    {
      id: 'avisos', nome: 'Avisos',
      async ver(c) {
        const r = await c.get('GET /avisos');
        return [r.emailLigado ? '' : c.notice('O envio por e-mail ainda não está ligado: o aviso sai só no portal.', 'warning'), c.acao('enviarAviso', {}, {}, { turmas: r.turmas.map((t) => [t.id, `${t.nome} (${t._count.membros})`]) }, { aberto: true }), c.section('Enviados', c.table(r.enviados, [['Aviso', 'titulo', c.bold], ['Quando', 'enviadoEm', c.when], ['Lido por', (x) => `${c.num(x.lidos)} de ${c.num(x.total)}`], ['Quem', 'autor']], { empty: 'Nenhum aviso enviado.' }))];
      },
    },
    {
      id: 'historico', nome: 'Histórico',
      async ver(c) { return [c.filtros([['q', 'Quem fez ou o quê'], ['tipo', 'Assunto', 'escolha', { opcoes: TIPO, nenhum: 'Tudo' }]]), c.table((await c.get('GET /historico', {}, { q: c.q.q, tipo: c.q.tipo })).registros, registro(c), { empty: 'Nada encontrado.' })]; },
    },
  ],
  acoes: {
    criarPessoa: { chamada: 'POST /pessoas', rotulo: 'Criar conta', campos: [['nome', 'Nome', 'texto', { req: true }], ['email', 'E-mail', 'email', { req: true }], ['papel', 'Papel', 'escolha', { opcoes: PAPEL, req: true, padrao: 'ALUNO' }]], sensivel: true, feito: 'Conta criada.', mostrar: recado },
    senhaProvisoria: { chamada: 'POST /pessoas/:id/senha', rotulo: 'Gerar senha provisória', aviso: 'A senha atual deixa de valer e a pessoa sai de todos os aparelhos. A nova aparece uma vez só.', perigo: true, sensivel: true, feito: 'Senha trocada.', mostrar: recado },
    trocarPapel: { chamada: 'POST /pessoas/:id/papel', rotulo: 'Mudar papel', campos: [['papel', 'Papel', 'escolha', { opcoes: PAPEL, req: true }]], sensivel: true },
    suspenderPessoa: { chamada: 'POST /pessoas/:id/situacao', rotulo: 'Suspender acesso', corpo: () => ({ situacao: 'SUSPENSO' }), aviso: 'O curso fecha na hora. Progresso, turma e prazo continuam guardados.', perigo: true, sensivel: true },
    reativarPessoa: { chamada: 'POST /pessoas/:id/situacao', rotulo: 'Reativar acesso', corpo: () => ({ situacao: 'ATIVO' }) },
    liberarAcesso: { chamada: 'POST /pessoas/:id/acessos', rotulo: 'Liberar curso por 1 ano', campos: [['courseId', 'Curso', 'escolha', { opcoes: (d) => d.cursos || [], req: true }]], botao: 'Liberar', aviso: 'Sem cobrança.', sensivel: true },
    encerrarAcesso: { chamada: 'POST /pessoas/:id/acessos/:assinaturaId/encerrar', rotulo: 'Encerrar', aviso: 'Deixa de valer agora. O progresso fica guardado.', perigo: true, sensivel: true },
    criarTurma: { chamada: 'POST /turmas', rotulo: 'Nova turma', campos: DADOS_TURMA, depois: (r) => `turma/${r.cohortId}` },
    salvarTurma: { chamada: 'POST /turmas/:id', rotulo: 'Editar turma', campos: DADOS_TURMA },
    gerarEncontros: { chamada: 'POST /turmas/:cohortId/encontros-em-serie', rotulo: 'Gerar encontros semanais', campos: [['primeiraData', 'Primeiro encontro', 'data', { req: true }], ['quantidade', 'Quantos (1 a 60)', 'int', { req: true, padrao: 12 }], ['intervaloSemanas', 'A cada', 'escolha', { opcoes: { 1: '1 semana', 2: '2 semanas', 3: '3 semanas', 4: '4 semanas' }, req: true, padrao: '1' }], ['horaInicio', 'Começa', 'relogio'], ['horaFim', 'Termina', 'relogio']], botao: 'Gerar', mostrar: recado },
    criarEncontro: { chamada: 'POST /turmas/:cohortId/encontros', rotulo: 'Adicionar um encontro', campos: ENCONTRO },
    editarEncontro: { chamada: 'POST /turmas/:cohortId/encontros/:id', rotulo: 'Editar', campos: ENCONTRO },
    cancelarEncontro: { chamada: 'POST /turmas/:cohortId/encontros/:id/cancelar', rotulo: 'Cancelar encontro', campos: [['motivo', 'Motivo (o aluno vê)', 'texto', { largo: true }]], botao: 'Cancelar encontro', perigo: true },
    reativarEncontro: { chamada: 'POST /turmas/:cohortId/encontros/:id/reativar', rotulo: 'Reativar' },
    excluirEncontro: { chamada: 'POST /turmas/:cohortId/encontros/:id/remover', rotulo: 'Excluir', perigo: true },
    fazerChamada: { chamada: 'POST /encontros/:meetingId/chamada', rotulo: 'Registrar chamada', campos: [['presentes', 'Presentes', 'varios', { opcoes: (d) => d.alunos || [] }], ['faltas', 'Faltas', 'varios', { opcoes: (d) => d.alunos || [] }], ['justificadas', 'Faltas justificadas', 'varios', { opcoes: (d) => d.alunos || [] }]], aviso: 'Quem não for marcado fica como não chamado, e não como falta.', corpo: (b) => {
      const r = {};
      for (const [k, s] of [['presentes', 'PRESENTE'], ['faltas', 'FALTA'], ['justificadas', 'JUSTIFICADA']]) for (const id of b[k] || []) { if (r[`presenca_${id}`]) throw new Error('Um aluno foi marcado em mais de uma lista. Nada foi gravado.'); r[`presenca_${id}`] = s; }
      return r;
    }, mostrar: recado },
    porAluno: { chamada: 'POST /turmas/:cohortId/alunos', rotulo: 'Colocar aluno na turma', campos: [['email', 'E-mail da conta', 'email', { req: true }]] },
    tirarAluno: { chamada: 'POST /turmas/:cohortId/alunos/:userId/remover', rotulo: 'Tirar da turma', aviso: 'As presenças ficam guardadas e o acesso ao curso não muda.', perigo: true },
    chamar: { chamada: 'POST /turmas/:cohortId/chamar', rotulo: 'Chamar o próximo da fila', campos: [['fila', '', 'oculto', { req: true }]], botao: 'Chamar', aviso: 'Coloca o primeiro na turma e avisa a pessoa.', mostrar: recado },
    tirarDaFila: { chamada: 'POST /filas/:id/remover', rotulo: 'Tirar da fila', aviso: 'Se entrar de novo, vai para o fim.', perigo: true },
    conferirPagamento: { chamada: 'POST /inscricoes/:id/conferir', rotulo: 'Conferir no provedor', aviso: 'Só pergunta a situação. Dar por pago ou devolver dinheiro não se faz aqui.', feito: 'Conferência feita.', mostrar: recado, tempo: 60_000 },
    publicarCurso: { chamada: 'POST /cursos/:courseId/publicacao', rotulo: 'Publicar o curso', corpo: () => ({ publicado: 'sim' }), aviso: 'Os alunos com acesso passam a ver as aulas.', sensivel: true },
    despublicarCurso: { chamada: 'POST /cursos/:courseId/publicacao', rotulo: 'Voltar para rascunho', corpo: () => ({ publicado: 'nao' }), aviso: 'As aulas somem da tela dos alunos. O progresso fica guardado.', perigo: true, sensivel: true },
    enviarAviso: { chamada: 'POST /avisos', rotulo: 'Novo aviso', campos: [['cohortId', 'Para', 'escolha', { opcoes: (d) => d.turmas || [], nenhum: 'Todos os alunos' }], ['titulo', 'Título', 'texto', { req: true, max: 120, largo: true }], ['corpo', 'Mensagem', 'area', { req: true, max: 2000 }], ['email', 'Mandar também por e-mail', 'sim']], botao: 'Enviar aviso', mostrar: recado, tempo: 180_000 },
  },
  arquivos: { alunos: { chamada: 'GET /alunos.csv', nome: 'funcode-alunos.csv' } },
};
