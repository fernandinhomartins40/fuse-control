// Admin do Aprender IA: alunos, turmas, conteúdo, planos, cobranças, avisos, página inicial e configurações.
const PAPEL = { ALUNO: 'Aluno', INSTRUTOR: 'Instrutor', ADMIN: 'Administrador' };
const CONTA = { ATIVO: ['Ativa', 'ok'], SUSPENSO: ['Suspensa', 'critical'] };
const PEDIDO = { PENDENTE: ['Aguardando', 'warning'], APROVADA: ['Aprovado', 'ok'], RECUSADA: 'Recusado' };
const MODALIDADE = { ONLINE: 'Online', PRESENCIAL: 'Presencial', HIBRIDA: 'Híbrida' };
const TURMA = { RASCUNHO: 'Rascunho', INSCRICOES_ABERTAS: ['Inscrições abertas', 'ok'], EM_ANDAMENTO: ['Em andamento', 'info'], CONCLUIDA: 'Concluída', CANCELADA: ['Cancelada', 'critical'] };
const ENCONTRO = { PRESENCIAL: 'Presencial', REMOTO: 'Remoto' };
const ASSINATURA = { ATIVA: ['Ativa', 'ok'], PENDENTE: ['Pendente', 'warning'], INADIMPLENTE: ['Inadimplente', 'critical'], SUSPENSA: ['Suspensa', 'critical'], CANCELADA: 'Cancelada', EXPIRADA: 'Expirada' };
const COBRANCA = { PENDENTE: ['Pendente', 'warning'], PAGO: ['Pago', 'ok'], ATRASADO: ['Atrasado', 'critical'], CANCELADO: 'Cancelado' };
const PERIODICIDADE = { MENSAL: 'Mensal', TRIMESTRAL: 'Trimestral', SEMESTRAL: 'Semestral', ANUAL: 'Anual', UNICA: 'Pagamento único' };
const MISSAO = { DIARIA: 'Diária', SEMANAL: 'Semanal', ESPECIAL: 'Especial' };
const META = { licoes: 'Lições concluídas', prompts: 'Prompts praticados', sequencia: 'Dias de sequência', tipos_atividade: 'Tipos diferentes', modulo: 'Módulos concluídos', curso: 'Percentual da trilha', ofensiva: 'Dias de sequência' };
const so = (mapa, ...chaves) => Object.fromEntries(chaves.map((k) => [k, mapa[k]]));
const ICONE = { metas: 'Metas', desafios: 'Desafios', progresso: 'Progresso', recompensas: 'Recompensas', calendario: 'Calendário', conquistas: 'Conquistas', certificados: 'Certificados' };
const CANAL = { PLATAFORMA: 'Na plataforma', EMAIL: 'E-mail', WHATSAPP: 'WhatsApp' };
const ENVIO = { PENDENTE: ['Pendente', 'warning'], ENVIADA: ['Enviada', 'ok'], FALHOU: ['Falhou', 'critical'], REGISTRADA: ['Falta enviar', 'warning'] };
const CATEGORIA = { ESSENCIAL: 'Sistema', ESTUDO: 'Estudo', DESAFIO: 'Desafio', CONQUISTA: 'Conquista', MISSAO: 'Missão' };
const DESTINO = { aluno: 'Um aluno', turma: 'Uma turma', todos: 'Todos os alunos', inadimplentes: 'Com cobrança atrasada', free_a_vencer: 'Acesso gratuito a vencer', free_expirado: 'Acesso gratuito vencido' };
const PUBLICO = { todos: 'Todos os alunos', turma: 'Uma turma', inativos: 'Inativos há 7 dias ou mais' };
const SELO = { verde: 'Gratuito', amarelo: 'Com limite', vermelho: 'Pago' };
const RELATORIO = { alunos: 'Alunos', financeiro: 'Financeiro', progresso: 'Progresso', presenca: 'Presença' };
const GRUPO = { acesso_free: 'Acesso gratuito', alunos: 'Alunos', financeiro: 'Financeiro', geral: 'Geral', notificacoes: 'Notificações' };
const SABER = ['Documento educacional', 'BNCC', 'Planejamento', 'Avaliação', 'Inclusão', 'Metodologias', 'Uso de IA', 'Segurança', 'A plataforma'];

// Turmas, encontros e vencimentos são dias, gravados à meia-noite de Greenwich: o fuso tiraria um dia.
const dia = (v) => (v ? String(v).slice(0, 10) : '');
const comDias = (x, ...ks) => ({ ...x, ...Object.fromEntries(ks.map((k) => [k, dia(x[k])])) });
const nomes = (lista, rotulo = 'nome') => (d) => (d[lista] || []).map((x) => [x.id, x[rotulo]]);
const cursos = nomes('cursos', 'titulo');
const alunos = (d) => (d.alunos || []).map((x) => [x.id, `${x.nome}, ${x.email}`]);
const planos = (d) => (d.planos || []).map((x) => [x.id, x.ativo === false ? `${x.nome} (inativo)` : x.nome]);
const licoes = (d) => (d.licoes || []).map((x) => [x.id, `${x.module.titulo}: ${x.titulo}`]);
const recado = (r, ui) => ui.text(r.mensagem, '');
const senhaNova = (r, ui) => ui.card(ui.text(r.mensagem, ''), r.senhaProvisoria && ui.text(ui.lines('Senha provisória, mostrada só agora:', ui.bold(r.senhaProvisoria)), ''));
const zap = (c, v, texto) => { const n = String(v || '').replace(/\D/g, ''); return n ? c.ext(`https://wa.me/${n.length <= 11 ? `55${n}` : n}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`, v) : '—'; };
const pessoa = (c, u) => c.lines(c.link(u.nome, `aluno/${u.id}`), c.muted(u.email));
const filtroCurso = (r) => ['curso', 'Curso', 'escolha', { opcoes: r.cursos.map((x) => [x.id, x.titulo]), nenhum: 'Todos' }];
const sim = (v) => (v ? '1' : '0');

const ALUNO = [['nome', 'Nome', 'texto', { req: true }], ['email', 'E-mail', 'email', { dica: 'Sem e-mail, a pessoa entra com o telefone.' }], ['telefone', 'Telefone com DDD', 'texto']];
const TURMA_CAMPOS = [
  ['nome', 'Nome', 'texto', { req: true }], ['courseId', 'Curso', 'escolha', { opcoes: cursos, req: true }], ['modalidade', 'Modalidade', 'escolha', { opcoes: MODALIDADE, req: true, padrao: 'ONLINE' }], ['situacao', 'Situação', 'escolha', { opcoes: TURMA, req: true, padrao: 'RASCUNHO' }],
  ['instrutorId', 'Instrutor', 'escolha', { opcoes: nomes('instrutores'), nenhum: 'Sem instrutor' }], ['vagas', 'Vagas', 'int', { dica: 'Vazio é sem limite.' }], ['inicioEm', 'Começa em', 'data'], ['fimEm', 'Termina em', 'data'], ['local', 'Local'], ['endereco', 'Endereço'], ['cidade', 'Cidade'], ['uf', 'Estado', 'texto', { max: 2 }], ['sala', 'Sala'], ['linkOnline', 'Link da aula online', 'url'], ['descricao', 'Descrição', 'area'], ['observacoes', 'Observações internas', 'area'],
];
const ENCONTRO_CAMPOS = [['data', 'Dia', 'data', { req: true }], ['horaInicio', 'Começa às', 'relogio'], ['horaFim', 'Termina às', 'relogio'], ['modalidade', 'Modalidade', 'escolha', { opcoes: ENCONTRO, req: true, padrao: 'PRESENCIAL' }], ['titulo', 'Título'], ['local', 'Local'], ['endereco', 'Endereço'], ['sala', 'Sala'], ['linkOnline', 'Link', 'url'], ['pauta', 'Pauta', 'area']];
const VERBETE = [
  ['termo', 'Termo', 'texto', { req: true }], ['slug', 'Endereço', 'texto', { dica: 'Vazio usa o termo.' }], ['categoria', 'Categoria', 'escolha', { opcoes: SABER, req: true, padrao: 'Uso de IA' }], ['resumo', 'Resumo', 'area', { req: true }], ['explicacao', 'Explicação', 'area', { req: true, linhas: 8 }], ['sinonimos', 'Sinônimos, um por linha', 'area'], ['relacionadoSlugs', 'Relacionados, um endereço por linha', 'area'],
  ['importancias', 'Por que importa', 'area', { dica: 'Uma linha por item, no formato "público: motivo".' }], ['fonteNome', 'Fonte'], ['fonteUrl', 'Endereço da fonte', 'texto', { ex: 'https://' }], ['saibaMaisUrl', 'Saiba mais', 'texto', { ex: 'https://' }], ['publicado', 'Publicado', 'sim', { padrao: true }],
];
const FERRAMENTA = [['nome', 'Nome', 'texto', { req: true }], ['chave', 'Identificador', 'texto', { req: true, ex: 'chatgpt' }], ['url', 'Endereço', 'url', { req: true, ex: 'https://' }], ['urlCadastro', 'Endereço de cadastro', 'url'], ['categoria', 'Categoria', 'texto', { padrao: 'Outras ferramentas' }], ['courseId', 'Curso', 'escolha', { opcoes: cursos, nenhum: 'Todos os cursos' }], ['ordem', 'Ordem', 'int', { padrao: 0 }], ['descricao', 'Descrição', 'area'], ['ativo', 'Ativa', 'sim', { padrao: true }]];
const MISSAO_CAMPOS = [['titulo', 'Título', 'texto', { req: true }], ['descricao', 'Descrição', 'area'], ['tipo', 'Tipo', 'escolha', { opcoes: MISSAO, req: true, padrao: 'SEMANAL' }], ['criterio', 'O que conta', 'escolha', { opcoes: so(META, 'licoes', 'prompts', 'sequencia', 'tipos_atividade'), req: true }], ['alvo', 'Meta', 'int', { req: true, padrao: 1 }], ['icone', 'Ícone', 'escolha', { opcoes: ICONE, req: true, padrao: 'metas' }], ['recompensaTitulo', 'Título ganho'], ['lessonId', 'Só nesta atividade', 'escolha', { opcoes: licoes, nenhum: 'Qualquer uma' }], ['iniciaEm', 'Começa em', 'hora'], ['terminaEm', 'Termina em', 'hora'], ['ativo', 'Ativa', 'sim', { padrao: true }], ['oculto', 'Escondida até ser descoberta', 'sim']];
const CONQUISTA = [['titulo', 'Título', 'texto', { req: true }], ['descricao', 'Descrição', 'area'], ['criterioTipo', 'O que conta', 'escolha', { opcoes: so(META, 'licoes', 'prompts', 'ofensiva', 'modulo', 'curso'), req: true, de: 'criterio.tipo' }], ['criterioValor', 'Meta', 'int', { req: true, padrao: 1, de: 'criterio.valor' }], ['icone', 'Ícone', 'escolha', { opcoes: ICONE, req: true, padrao: 'conquistas' }], ['recompensaTitulo', 'Título ganho'], ['oculto', 'Escondida até desbloquear', 'sim']];
const SECAO = [['selo', 'Selo'], ['titulo', 'Título'], ['subtitulo', 'Subtítulo', 'area'], ['texto', 'Texto', 'area'], ['ctaTexto', 'Texto do botão'], ['ctaLink', 'Destino do botão'], ['cta2Texto', 'Texto do segundo botão'], ['cta2Link', 'Destino do segundo botão'], ['imagem', 'Endereço da imagem'], ['video', 'Endereço do vídeo']].map(([k, l, t = 'texto']) => [k, l, t, { vazio: true }]);
const ITEM = [['titulo', 'Título', 'texto', { req: true }], ['texto', 'Texto', 'area'], ['extra', 'Complemento'], ['icone', 'Ícone', 'texto', { dica: 'Nome do ícone no app, como metas, prompts ou certificados.' }], ['cor', 'Cor', 'texto', { ex: '#6366F1' }], ['selo', 'Selo', 'escolha', { opcoes: SELO }], ['imagem', 'Endereço da imagem'], ['link', 'Destino'], ['visivel', 'Aparece na página', 'sim', { padrao: true }]];
const PLANO = [
  ['nome', 'Nome', 'texto', { req: true }], ['descricao', 'Descrição', 'area'], ['gratuito', 'Plano gratuito', 'sim'], ['preco', 'Preço', 'reais', { padrao: 0 }], ['periodicidade', 'Cobrança', 'escolha', { opcoes: PERIODICIDADE, req: true, padrao: 'MENSAL' }], ['diasAcesso', 'Dias de acesso', 'int', { dica: 'Vazio acompanha a cobrança.' }], ['diasTeste', 'Dias de teste', 'int', { padrao: 0 }], ['diasFree', 'Dias do acesso gratuito', 'int', { dica: 'Só para plano gratuito.' }],
  ['ordem', 'Ordem', 'int', { padrao: 0 }], ['beneficios', 'Benefícios, um por linha', 'area', { linhas: 5 }], ['ativo', 'Ativo', 'sim', { padrao: true }], ['publico', 'Aparece no site', 'sim', { padrao: true }], ['destaque', 'Em destaque', 'sim'],
];
const FORMA = [['formaPagamento', 'Como foi pago', 'texto', { ex: 'Pix' }]];
const encontroPara = (e) => comDias(e, 'data');
const verbetePara = (v) => ({ ...v, sinonimos: v.sinonimos.join('\n'), relacionadoSlugs: v.relacionadoSlugs.join('\n'), importancias: Object.entries(v.importancias || {}).map(([k, x]) => `${k}: ${x}`).join('\n') });

module.exports = {
  id: 'aprenderia',
  raiz: '/internal',
  paginas: [
    {
      id: '', nome: 'Visão geral',
      async ver(c) {
        const v = await c.get('GET /visao', {}, { periodo: c.q.periodo }), a = v.alunos, f = v.financeiro, p = v.progresso, s = v.series;
        const fila = v.avisos.freeAVencer + v.avisos.freeExpirado + v.avisos.cobrancaVencendo;
        return [
          c.filtros([['periodo', 'Período', 'escolha', { opcoes: v.periodos.map((x) => [x.chave, x.rotulo]), req: true, padrao: v.periodo }]]),
          v.pendentes ? c.notice(c.join(c.plural(v.pendentes, 'pedido de acesso esperando', 'pedidos de acesso esperando'), c.link('Ver pedidos', 'solicitacoes', { status: 'PENDENTE' })), 'warning') : '',
          c.stats([['Alunos', c.num(a.total), '', `${c.num(a.novosNoPeriodo)} novos no período`], ['Ativos', c.num(a.ativos), '', `acessaram nos últimos ${a.diasInativo} dias`], ['Nunca entraram', c.num(a.nuncaAcessaram)], ['Pagantes', c.num(a.premium), '', `${c.pct(Math.round(a.conversao * 10) / 10)} dos alunos`], ['Gratuitos', c.num(a.free), '', `${c.num(a.freeExpirados)} sem acesso, ${c.num(a.freeExpirando)} vencem em 7 dias`], ['Contas suspensas', c.num(a.suspensos), a.suspensos ? 'warning' : ''], ['Inativos', c.num(a.inativos)], ['Pagos vencendo em 7 dias', c.num(a.premiumVencendo)]]),
          c.section('Dinheiro', c.stats([['Recebido no período', c.money(f.recebido), '', c.plural(f.qtdRecebido, 'pagamento', 'pagamentos')], ['A receber', c.money(f.aReceber), '', c.plural(f.qtdAReceber, 'cobrança', 'cobranças')], ['Atrasado', c.money(f.atrasado), f.atrasado ? 'critical' : '', c.plural(f.inadimplentes, 'aluno', 'alunos')], ['Recorrente', c.money(f.receitaRecorrente)], ['Valor médio', c.money(f.ticketMedio)]])),
          c.section('Aprendizado', c.stats([['Matrículas', c.num(p.matriculas), '', c.plural(p.concluidas, 'concluída', 'concluídas')], ['Progresso médio', c.pct(p.progressoMedio)], ['Parados há 14 dias', c.num(p.parados)]]), c.table(p.faixas, [['Progresso', 'rotulo'], ['Matrículas', 'valor', c.num]])),
          c.section('Avisos automáticos', c.text(fila ? `${c.plural(v.avisos.freeAVencer, 'acesso gratuito a vencer', 'acessos gratuitos a vencer')}, ${v.avisos.freeExpirado} vencidos e ${c.plural(v.avisos.cobrancaVencendo, 'cobrança vencendo', 'cobranças vencendo')}. Quem já foi avisado não recebe de novo.` : 'Ninguém para avisar agora.'), fila ? c.acao('enviarAvisos') : ''),
          c.fold('Dia a dia no período', c.table(s.cadastros.map((x, i) => ({ ...x, m: s.matriculas[i]?.valor, l: s.licoesConcluidas[i]?.valor, r: s.receita[i]?.valor })), [[s.granularidade === 'dia' ? 'Dia' : 'Mês', 'rotulo'], ['Cadastros', 'valor', c.num], ['Matrículas', 'm', c.num], ['Lições concluídas', 'l', c.num], ['Recebido', 'r', c.money]])),
          c.section('Ferramentas mais usadas', c.table(v.ferramentas, [['Ferramenta', 'ferramenta'], ['Usos', 'usos', c.num]])),
          c.section('Últimas mudanças', c.table(v.atividade, [['Quando', 'criadoEm', c.when], ['Quem', 'atorNome'], ['O quê', 'resumo']])),
        ];
      },
    },
    {
      id: 'alunos', nome: 'Alunos',
      async ver(c) {
        const r = await c.get('GET /alunos', {}, { busca: c.q.busca, curso: c.q.curso, page: c.q.page });
        return [
          c.row(c.acao('criarAluno', {}, {}, r), c.acao('importarAlunos', {}, {}, r)),
          c.filtros([['busca', 'Nome, e-mail, telefone ou escola'], filtroCurso(r)]), r.semTurma ? c.text(`${c.plural(r.semTurma, 'aluno está', 'alunos estão')} sem turma.`) : '',
          c.table(r.usuarios, [['Aluno', (x) => c.lines(pessoa(c, x), c.muted([x.escola, x.disciplina].filter(Boolean).join(', ')))], ['Telefone', (x) => zap(c, x.telefone)], ['Papel', 'papel', c.label(PAPEL)], ['Planos', (x) => (x.assinaturas.length ? c.lines(...x.assinaturas.map((s) => s.plan.nome)) : 'Nenhum')], ['Turmas', (x) => (x.membroTurmas.length ? c.lines(...x.membroTurmas.map((m) => c.link(m.cohort.nome, `turma/${m.cohort.id}`))) : 'Nenhuma')], ['Progresso', (x) => (x.matriculas.length ? c.lines(...x.matriculas.map((m) => `${m.progressoPct}%, ${c.num(m.xpTotal)} XP`)) : '—')], ['Último acesso', (x) => (x.ultimoAcessoEm ? c.when(x.ultimoAcessoEm) : 'Nunca entrou')]], { empty: 'Ninguém com este filtro.' }),
          c.paginas(r.pagina, r.paginas, r.total),
          r.usuarios.length ? c.section('Dar um plano a vários', c.acao('concederVarios', {}, {}, r)) : '',
        ];
      },
    },
    {
      id: 'aluno', nome: 'Aluno', menu: 'alunos', oculta: true,
      async ver(c) {
        const r = await c.get('GET /alunos/:id', { id: c.id }), x = r.aluno, p = { userId: x.id }, z = r.prazo, suspensa = x.situacao === 'SUSPENSO';
        const curso = (id) => r.cursos.find((k) => k.id === id);
        c.titulo(x.nome, x.email, [c.url('alunos'), 'Alunos']);
        return [
          c.kv([['Papel', PAPEL[x.papel]], ['Conta', c.status(CONTA)(x.situacao)], ['Telefone', zap(c, x.telefone)], ['Escola', z.escola], ['Disciplina', z.disciplina], ['Cadastro', c.when(z.criadoEm)], ['Último acesso', z.ultimoAcessoEm ? c.when(z.ultimoAcessoEm) : 'Nunca entrou'], ['Acesso gratuito', z.freeRevogadoEm ? c.pill('Encerrado', 'critical') : z.freeAte ? `Até ${c.day(z.freeAte)}` : 'Sem prazo'], ['Turmas', z.membroTurmas.length ? c.lines(...z.membroTurmas.map((m) => c.link(m.cohort.nome, `turma/${m.cohort.id}`))) : 'Nenhuma']]),
          c.row(c.acao('editarAluno', p, x), c.acao('novaSenha', p), c.acao('mudarPapel', p, x), c.acao(suspensa ? 'reativarConta' : 'suspenderConta', p)),
          c.section('O que a pessoa acessa hoje', r.acesso.contaSuspensa ? c.notice('Conta suspensa: nada é liberado.', 'critical') : r.acesso.irrestrito ? c.text('Tudo, por ser da equipe.') : c.table(r.acesso.porCurso, [['Curso', (a) => curso(a.courseId)?.titulo || a.courseId], ['Acesso', (a) => (a.tipo === 'completo' ? 'Curso inteiro' : a.tipo === 'parcial' ? c.lines(...a.moduleIds.map((m) => curso(a.courseId)?.modulos.find((k) => k.id === m)?.titulo || m)) : 'Nenhum')], ['Vem de', (a) => (a.porPlanos || []).join(', ')]], { empty: 'Nenhum curso liberado.' })),
          c.section('Planos', c.table(x.assinaturas, [['Plano', (s) => c.lines(c.bold(s.plan.nome), s.concedidaManualmente && c.muted('Dado pela equipe'))], ['Situação', 'status', c.status(ASSINATURA)], ['Valor', (s) => (s.plan.gratuito ? 'Gratuito' : `${c.money(s.precoCentavos)}, ${(PERIODICIDADE[s.periodicidade] || '').toLowerCase()}`)], ['Vale', (s) => c.lines(`De ${c.day(s.inicioEm)}`, s.semExpiracao ? 'Sem data para acabar' : s.cicloFimEm && `Até ${c.day(s.cicloFimEm)}`)], ['Ações', (s) => [c.acao('mudarAcesso', { id: s.id }, s), c.acao('tirarAcesso', { id: s.id })]]], { empty: 'Nenhum plano.' }), c.acao('darPlano', p, {}, r)),
          c.section('Prazo do acesso gratuito', c.row(c.acao('definirPrazo', p), c.acao('prorrogar', p), z.freeRevogadoEm ? c.acao('reativarGratis', p) : c.acao('encerrarGratis', p))),
          c.section('Histórico', c.table(r.historico, [['Quando', 'criadoEm', c.when], ['Quem', 'atorNome'], ['O quê', 'resumo']])),
        ];
      },
    },
    {
      id: 'solicitacoes', nome: 'Pedidos de acesso',
      async ver(c) {
        const r = await c.get('GET /solicitacoes', {}, { status: c.q.status });
        return [
          c.filtros([['status', 'Situação', 'escolha', { opcoes: PEDIDO, nenhum: 'Todas' }]]),
          c.table(r.pedidos, [['Aluno', (x) => c.lines(pessoa(c, x.user), zap(c, x.user.telefone), x.ordem > 1 && c.muted(`${x.ordem}º pedido`))], ['Pediu em', 'criadoEm', c.when], ['Motivo', 'motivo'], ['Progresso', 'progresso', c.pct], ['Situação', (x) => c.lines(c.status(PEDIDO)(x.status), x.decididoEm && c.muted(`${x.decisorNome || 'Equipe'}, ${c.when(x.decididoEm)}`), x.diasConcedidos && `${x.diasConcedidos} dias`, x.observacao)], ['Ações', (x) => (x.status === 'PENDENTE' ? [c.acao('aprovarPedido', { id: x.id }, { dias: r.diasSugeridos }), c.acao('recusarPedido', { id: x.id })] : '—')]], { empty: 'Nenhum pedido com este filtro.' }),
        ];
      },
    },
    {
      id: 'turmas', nome: 'Turmas',
      async ver(c) {
        const r = await c.get('GET /turmas', {}, { curso: c.q.curso });
        return [
          c.acao('criarTurma', {}, {}, r), c.filtros([filtroCurso(r)]),
          c.table(r.turmas, [['Turma', (x) => c.lines(c.link(x.nome, `turma/${x.id}`), c.muted(x.course.titulo))], ['Código', 'codigo'], ['Situação', (x) => c.lines(c.status(TURMA)(x.situacao), c.muted(MODALIDADE[x.modalidade]))], ['Instrutor', 'instrutor.nome'], ['Alunos', (x) => `${x._count.membros}${x.vagas ? ` de ${x.vagas}` : ''}`], ['Encontros', '_count.encontros', c.num], ['Começa', (x) => c.day(dia(x.inicioEm))]], { empty: 'Nenhuma turma.' }),
        ];
      },
    },
    {
      id: 'turma', nome: 'Turma', menu: 'turmas', oculta: true,
      async ver(c) {
        const r = await c.get('GET /turmas/:id', { id: c.id }), x = r.turma, p = { id: x.id }, abertas = x.situacao === 'INSCRICOES_ABERTAS';
        const lista = { membros: x.membros.map((m) => m.user) };
        const marcados = (e, s) => e.presencas.filter((k) => k.situacao === s).map((k) => k.userId);
        c.titulo(x.nome, x.course.titulo, [c.url('turmas'), 'Turmas']);
        return [
          c.kv([['Situação', c.status(TURMA)(x.situacao)], ['Modalidade', MODALIDADE[x.modalidade]], ['Código de entrada', x.codigo], ['Instrutor', x.instrutor?.nome], ['Alunos', `${x.membros.length}${x.vagas ? ` de ${x.vagas}` : ''}`], ['Período', [x.inicioEm, x.fimEm].filter(Boolean).map((d) => c.day(dia(d))).join(' a ')], ['Local', [x.local, x.sala, x.endereco, x.cidade, x.uf].filter(Boolean).join(', ')], x.linkOnline && ['Aula online', c.ext(x.linkOnline, x.linkOnline)], ['Descrição', x.descricao], ['Observações', x.observacoes]]),
          c.row(c.acao('editarTurma', p, comDias(x, 'inicioEm', 'fimEm'), r), c.acao(abertas ? 'fecharInscricoes' : 'abrirInscricoes', p), c.acao('trocarCodigo', p), c.acao('duplicarTurma', p, { nome: `${x.nome} (cópia)` })),
          c.section('Encontros', c.row(c.acao('novoEncontro', { cohortId: x.id }, { local: x.local, endereco: x.endereco, sala: x.sala, linkOnline: x.linkOnline }), c.acao('gerarSerie', { cohortId: x.id })),
            c.table(x.encontros, [['Encontro', (e) => c.lines(c.bold(`${e.ordem}. ${e.titulo || 'Encontro'}`), e.pauta && c.muted(e.pauta))], ['Quando', (e) => c.lines(c.day(dia(e.data)), [e.horaInicio, e.horaFim].filter(Boolean).join(' às '))], ['Onde', (e) => c.lines(ENCONTRO[e.modalidade], c.muted([e.local, e.sala].filter(Boolean).join(', ')))], ['Presença', (e) => (e.canceladoEm ? c.lines(c.pill('Cancelado', 'critical'), e.motivoCancelamento) : `${marcados(e, 'PRESENTE').length} presentes, ${marcados(e, 'FALTA').length} faltas`)],
              ['Ações', (e) => { const q = { cohortId: x.id, id: e.id }; return e.canceladoEm ? [c.acao('reativarEncontro', q), c.acao('removerEncontro', q)] : [c.acao('chamada', { cohortId: x.id, meetingId: e.id }, { presentes: marcados(e, 'PRESENTE'), faltas: marcados(e, 'FALTA'), justificadas: marcados(e, 'JUSTIFICADA') }, lista), c.acao('editarEncontro', q, encontroPara(e)), c.acao('cancelarEncontro', q), c.acao('removerEncontro', q)]; }]], { empty: 'Nenhum encontro marcado.' })),
          c.section('Alunos', c.table(x.membros, [['Aluno', (m) => c.lines(pessoa(c, m.user), c.muted(m.user.escola))], ['Telefone', (m) => zap(c, m.user.telefone)], ['Entrou na turma', 'entrouEm', c.day], ['Senha', (m) => (m.user.precisaTrocarSenha ? 'Ainda é a provisória' : 'Já trocou')]], { empty: 'Ninguém na turma ainda.' })),
        ];
      },
    },
    {
      id: 'aulas', nome: 'Aula ao vivo',
      async ver(c) {
        const r = await c.get('GET /aulas', {}, { curso: c.q.curso });
        return [c.text('Daqui você abre, acompanha e encerra a aula. Os slides são projetados pelo próprio Aprender IA.'), c.filtros([filtroCurso(r)]), c.table(r.roteiros, [['Aula', (x) => c.lines(c.link(x.titulo, `aula/${x.id}`), c.muted(x.course?.titulo))], ['Passos', '_count.passos', c.num], ['Agora', (x) => (x.sessoes[0] ? c.lines(c.pill('No ar', 'ok'), `Passo ${x.sessoes[0].passoAtual}`) : 'Fechada')]], { empty: 'Nenhuma aula preparada.' })];
      },
    },
    {
      id: 'aula', nome: 'Aula', menu: 'aulas', oculta: true,
      async ver(c) {
        const { roteiro: x, sessao: s, panorama: v } = await c.get('GET /aulas/:id', { id: c.id });
        c.titulo(x.titulo, x.course?.titulo, [c.url('aulas'), 'Aula ao vivo']);
        return [
          s ? c.row(c.acao('irAoPasso', { id: s.id }, { passo: s.passoAtual }, x), c.acao('encerrarAula', { id: s.id })) : c.acao('abrirAula', { id: x.id }),
          v ? c.section('A turma agora', c.stats([['No ar desde', c.when(s.iniciadaEm)], ['Acompanhando', c.num(v.acompanhando), '', 'nos últimos 10 minutos'], ['Responderam', c.num(v.responderam)], ['Passo atual', c.num(s.passoAtual), '', v.passoTitulo || '']]), v.checklist.length ? c.table(v.checklist, [['Item', 'item'], ['Fizeram', 'feitos', c.num]]) : '') : '',
          c.section('Passos', c.table(x.passos, [['Nº', 'ordem'], ['Passo', 'titulo']])),
        ];
      },
    },
    {
      id: 'praticas', nome: 'Práticas',
      async ver(c) {
        const r = await c.get('GET /praticas', {}, { curso: c.q.curso });
        return [
          c.filtros([filtroCurso(r)]), c.stats([['Respostas', c.num(r.total)], ['Completas', c.num(r.completas), '', `das ${r.respostas.length} mais novas`]]),
          c.section('O que mais falta nas respostas', c.table(r.lacunas, [['Parte', 'rotulo'], ['Vezes', 'quantas', c.num]])),
          c.section('Respostas', c.table(r.respostas, [['Aluno', (x) => c.lines(c.link(x.aluno.nome, `aluno/${x.aluno.id}`), c.muted(x.aluno.escola))], ['Lição', 'licao.titulo'], ['Resposta', (x) => c.fold(`${x.texto.slice(0, 80)}${x.texto.length > 80 ? '…' : ''}`, c.text(x.texto, ''))], ['Partes', (x) => c.lines(`${x.completas} de 4`, x.faltando.length > 0 && c.muted(`Falta: ${x.faltando.join(', ')}`))], ['Tentativa', 'tentativa'], ['Quando', 'atualizadoEm', c.when]])),
        ];
      },
    },
    {
      id: 'cursos', nome: 'Cursos',
      async ver(c) {
        const r = await c.get('GET /cursos');
        return r.cursos.map((x) => c.section(x.titulo,
          c.kv([['No ar', x.publicado ? c.pill('Publicado', 'ok') : c.pill('Escondido')], ['Cobrança', x.pago ? c.money(x.precoCentavos) : 'Gratuito'], ['Matrículas', c.num(x._count.matriculas)], ['Turmas', c.num(x._count.turmas)]]),
          c.row(c.acao(x.publicado ? 'esconderCurso' : 'publicarCurso', { id: x.id }), c.acao('cobrarCurso', { id: x.id }, { pago: x.pago, preco: (x.precoCentavos || 0) / 100 })),
          c.fold(c.plural(x._count.modulos, 'módulo', 'módulos'), c.table(x.modulos, [['Módulo', 'titulo'], ['Faixa', 'faixa'], ['Pago', 'pago'], ['Lições', '_count.licoes', c.num]]))));
      },
    },
    {
      id: 'conhecimento', nome: 'Base de conhecimento',
      async ver(c) {
        const r = await c.get('GET /conhecimento', {}, { curso: c.q.curso });
        return [
          c.acao('criarVerbete'), c.filtros([filtroCurso(r)]),
          c.table(r.verbetes, [['Termo', (x) => c.lines(c.bold(x.termo), c.muted(x.categoria))], ['Resumo', 'resumo'], ['Situação', (x) => (x.publicado ? c.pill('Publicado', 'ok') : c.pill('Escondido'))], ['Ações', (x) => [c.acao('editarVerbete', { id: x.id }, verbetePara(x)), c.acao(x.publicado ? 'esconderVerbete' : 'publicarVerbete', { id: x.id }), c.acao('excluirVerbete', { id: x.id })]]]),
        ];
      },
    },
    {
      id: 'ferramentas', nome: 'Ferramentas de IA',
      async ver(c) {
        const r = await c.get('GET /ferramentas', {}, { curso: c.q.curso });
        return [
          c.acao('criarFerramenta', {}, {}, r), c.filtros([filtroCurso(r)]),
          c.table(r.ferramentas, [['Ferramenta', (x) => c.lines(c.ext(x.url, x.nome), c.muted(x.categoria))], ['Descrição', 'descricao'], ['Curso', (x) => r.cursos.find((k) => k.id === x.courseId)?.titulo || 'Todos'], ['Ordem', 'ordem'], ['Situação', (x) => (x.ativo ? c.pill('Ativa', 'ok') : c.pill('Desligada'))], ['Ações', (x) => [c.acao('editarFerramenta', { id: x.id }, x, r), c.acao('excluirFerramenta', { id: x.id })]]]),
        ];
      },
    },
    {
      id: 'gamificacao', nome: 'Missões e conquistas',
      async ver(c) {
        const r = await c.get('GET /gamificacao', {}, { curso: c.q.curso });
        return [
          c.filtros([filtroCurso(r)]),
          c.section('Missões', c.acao('criarMissao', {}, {}, r), c.table(r.missoes, [['Missão', (x) => c.lines(c.bold(x.titulo), c.muted(x.descricao))], ['Tipo', 'tipo', c.label(MISSAO)], ['Meta', (x) => `${x.alvo}: ${String(META[x.criterio] || x.criterio).toLowerCase()}`], ['Vale', (x) => c.lines(x.iniciaEm && `De ${c.when(x.iniciaEm)}`, x.terminaEm && `Até ${c.when(x.terminaEm)}`)], ['Situação', (x) => c.lines(x.ativo ? c.pill('Ativa', 'ok') : c.pill('Pausada'), x.oculto && 'Escondida')], ['Ações', (x) => [c.acao('editarMissao', { id: x.id }, x, r), c.acao(x.ativo ? 'pausarMissao' : 'ativarMissao', { id: x.id })]]])),
          c.section('Conquistas', c.acao('criarConquista'), c.table(r.conquistas, [['Conquista', (x) => c.lines(c.bold(x.titulo), c.muted(x.descricao))], ['Meta', (x) => `${x.criterio?.valor ?? '—'}: ${String(META[x.criterio?.tipo] || x.criterio?.tipo || '').toLowerCase()}`], ['Título ganho', 'recompensaTitulo'], ['Escondida', 'oculto'], ['Ações', (x) => c.acao('editarConquista', { id: x.id }, x)]])),
          c.fold('Pontos por lição', c.table(r.licoes, [['Lição', (x) => c.lines(x.titulo, c.muted(x.module.titulo))], ['Pontos', 'xpRecompensa', c.num], ['Ações', (x) => c.acao('mudarPontos', { id: x.id }, { xp: x.xpRecompensa })]])),
        ];
      },
    },
    {
      id: 'planos', nome: 'Planos',
      async ver(c) {
        const r = await c.get('GET /planos', {}, { curso: c.q.curso });
        return [
          c.acao('criarPlano'), c.filtros([filtroCurso(r)]),
          c.table(r.planos, [['Plano', (x) => c.lines(c.link(x.nome, `plano/${x.id}`), c.muted(x.descricao), x.destaque && c.pill('Destaque', 'info'))], ['Preço', (x) => (x.gratuito ? 'Gratuito' : c.lines(c.money(x.precoCentavos), c.muted(PERIODICIDADE[x.periodicidade])))], ['Assinaturas', (x) => c.lines(c.num(x._count.assinaturas), c.muted(`${x.assinaturas.length} em vigor`))], ['Cursos', '_count.cursos', c.num], ['Situação', (x) => c.lines(x.ativo ? c.pill('Ativo', 'ok') : c.pill('Desligado'), !x.publico && c.muted('Fora do site'))], ['Ações', (x) => [c.acao('editarPlano', { id: x.id }, { ...x, preco: x.precoCentavos / 100, beneficios: x.beneficios.join('\n') }), c.acao('excluirPlano', { id: x.id })]]]),
        ];
      },
    },
    {
      id: 'plano', nome: 'Plano', menu: 'planos', oculta: true,
      async ver(c) {
        const { plano: x, cursos: todos } = await c.get('GET /planos/:id', { id: c.id });
        const no = (id) => x.cursos.find((k) => k.courseId === id), inteiro = (id) => no(id)?.abrangencia === 'CURSO_COMPLETO';
        const modulos = todos.flatMap((k) => k.modulos.map((m) => [`${k.id}:${m.id}`, `${k.titulo}: ${m.titulo}`]));
        const valores = { completos: todos.filter((k) => inteiro(k.id)).map((k) => k.id), modulos: x.cursos.flatMap((k) => k.modulos.map((m) => `${k.courseId}:${m.moduleId}`)) };
        c.titulo(x.nome, 'O que o plano libera', [c.url('planos'), 'Planos']);
        return [
          c.table(todos, [['Curso', (k) => c.lines(k.titulo, !k.publicado && c.muted('Escondido'))], ['Libera', (k) => (inteiro(k.id) ? 'Curso inteiro' : no(k.id) ? c.lines(...no(k.id).modulos.map((m) => k.modulos.find((y) => y.id === m.moduleId)?.titulo || m.moduleId)) : 'Nada')]]),
          c.acao('conteudoPlano', { planId: x.id }, valores, { cursos: todos, modulos }, { aberto: true }),
        ];
      },
    },
    {
      id: 'assinaturas', nome: 'Assinaturas',
      async ver(c) {
        const r = await c.get('GET /assinaturas', {}, { status: c.q.status }), i = r.indicadores;
        return [
          c.stats([['Em vigor', c.num(i.totalAtivas), '', `${c.num(i.novasNoMes)} novas no mês`], ['Receita mensal', c.money(i.mrr), '', `média de ${c.money(i.ticketMedio)}`], ['Recebido no mês', c.money(i.recebidoMes)], ['A receber', c.money(i.aReceber)], ['Inadimplentes', c.num(i.inadimplentes), i.inadimplentes ? 'critical' : ''], ['Cancelamento no mês', c.pct(i.churnPct), '', c.plural(i.canceladasNoMes, 'assinatura', 'assinaturas')]]),
          c.row(c.acao('criarAssinatura', {}, {}, r), c.acao('conferirVencimentos', {}, {}, {}, { rotulo: `Conferir vencimentos (suspende após ${r.diasTolerancia} dias)` })), c.filtros([['status', 'Situação', 'escolha', { opcoes: ASSINATURA, nenhum: 'Todas' }]]),
          r.inadimplentes.length ? c.section('Cobranças atrasadas', c.table(r.inadimplentes, [['Aluno', (x) => c.lines(pessoa(c, x.user), zap(c, x.user.telefone, `Olá, ${x.user.nome}! A cobrança "${x.descricao}", de ${c.money(x.valorCentavos)}, está em aberto desde ${c.day(dia(x.vencimentoEm))}.`))], ['Cobrança', (x) => c.lines(x.descricao, c.muted(x.assinatura?.plan.nome))], ['Valor', 'valorCentavos', c.money], ['Venceu', (x) => c.day(dia(x.vencimentoEm))], ['Conta', (x) => c.status(CONTA)(x.user.situacao)], ['Ações', (x) => c.acao('quitarAssinatura', { paymentId: x.id })]])) : '',
          c.section('Assinaturas', c.table(r.assinaturas, [['Aluno', (x) => pessoa(c, x.user)], ['Plano', (x) => c.lines(x.plan.nome, c.muted(`${c.money(x.precoCentavos)}, ${(PERIODICIDADE[x.periodicidade] || '').toLowerCase()}`))], ['Situação', (x) => c.lines(c.status(ASSINATURA)(x.status), x.motivoCancelamento && c.muted(x.motivoCancelamento))], ['Próxima', (x) => c.day(dia(x.proximaEm))], ['Em aberto', (x) => (x.cobrancas.length ? x.cobrancas.map((k) => c.lines(`${c.money(k.valorCentavos)}, ${c.day(dia(k.vencimentoEm))}`, c.acao('quitarAssinatura', { paymentId: k.id }))) : '—')], ['Ações', (x) => { const p = { id: x.id }; return x.status === 'ATIVA' || x.status === 'INADIMPLENTE' ? [c.acao('proximaCobranca', p), c.acao('cancelarAssinatura', p)] : c.acao('reativarAssinatura', p); }]], { empty: 'Nenhuma assinatura com este filtro.' })),
        ];
      },
    },
    {
      id: 'cobrancas', nome: 'Cobranças',
      async ver(c) {
        const r = await c.get('GET /cobrancas', {}, { status: c.q.status }), s = r.resumo;
        return [
          c.stats([['Recebido no mês', c.money(s.recebidoMes), '', c.plural(s.qtdRecebidoMes, 'pagamento', 'pagamentos')], ['A receber', c.money(s.aReceber), '', c.plural(s.qtdAReceber, 'cobrança', 'cobranças')], ['Atrasado', c.money(s.atrasado), s.atrasado ? 'critical' : '', c.plural(s.qtdAtrasado, 'cobrança', 'cobranças')], ['Pagantes', c.num(s.premium), '', `de ${c.num(s.totalAlunos)} alunos`], ['Contas suspensas', c.num(s.suspensos)]]),
          c.acao('criarCobranca', {}, {}, r), c.filtros([['status', 'Situação', 'escolha', { opcoes: COBRANCA, nenhum: 'Todas' }]]),
          c.table(r.lancamentos, [['Aluno', (x) => c.lines(pessoa(c, x.user), zap(c, x.user.telefone))], ['Cobrança', (x) => c.lines(x.descricao, c.muted(x.tipo === 'RECORRENTE' ? 'Todo mês' : 'Uma vez'))], ['Valor', 'valorCentavos', c.money], ['Vence', (x) => c.day(dia(x.vencimentoEm))], ['Situação', (x) => c.lines(c.status(COBRANCA)(x.status), x.pagoEm && c.muted(`${c.day(x.pagoEm)}${x.formaPagamento ? `, ${x.formaPagamento}` : ''}`))], ['Ações', (x) => { const p = { paymentId: x.id }; return [['PENDENTE', 'ATRASADO'].includes(x.status) ? [c.acao('quitarCobranca', p), c.acao('cancelarCobranca', p)] : '', x.tipo === 'RECORRENTE' ? c.acao('proximaMensalidade', p) : '']; }]], { empty: 'Nenhuma cobrança com este filtro.' }),
        ];
      },
    },
    {
      id: 'notificacoes', nome: 'Notificações',
      async ver(c) {
        const r = await c.get('GET /notificacoes', {}, { page: c.q.page });
        return [
          c.row(c.acao('enviarNotificacao', {}, {}, r), c.acao('criarConteudo', {}, {}, r)),
          c.section('Conteúdos preparados', c.table(r.conteudos, [['Conteúdo', (x) => c.lines(c.bold(x.titulo), x.subtitulo, c.muted(CATEGORIA[x.categoria]))], ['Público', 'publico', c.label(PUBLICO)], ['Situação', 'status', c.label({ RASCUNHO: 'Rascunho', AGENDADO: 'Agendado', PUBLICADO: 'Publicado' })], ['Publica em', 'publicarEm', c.when], ['Entregues', '_count.entregas', c.num]])),
          c.section('Enviadas', c.table(r.registros, [['Para', (x) => pessoa(c, x.user)], ['Mensagem', (x) => c.lines(c.bold(x.titulo), c.fold('Ler', c.text(x.corpo, '')))], ['Canal', 'canal', c.label(CANAL)], ['Situação', (x) => c.lines(c.status(ENVIO)(x.status), x.erro && c.muted(x.erro), x.lidoEm && c.muted(`Lida ${c.when(x.lidoEm)}`))], ['Quando', 'criadoEm', c.when], ['Ações', (x) => (x.canal === 'WHATSAPP' && x.status !== 'ENVIADA' ? c.lines(zap(c, x.user.telefone, `${x.titulo}\n\n${x.corpo}`), c.acao('confirmarWhatsapp', { notificationId: x.id })) : '—')]])),
          c.paginas(r.pagina, r.paginas, r.total),
        ];
      },
    },
    {
      id: 'relatorios', nome: 'Relatórios',
      async ver(c) {
        const f = { tipo: c.q.tipo || 'alunos', turmaId: c.q.turmaId, curso: c.q.curso, desde: c.q.desde, ate: c.q.ate, situacao: c.q.situacao };
        const r = await c.get('GET /relatorios', {}, f), x = r.relatorio;
        const situacoes = f.tipo === 'financeiro' ? { pago: 'Pago', pendente: 'Pendente', atrasado: 'Atrasado', cancelado: 'Cancelado' } : { ativos: 'Ativos', inativos: 'Inativos', premium: 'Pagantes', free: 'Gratuitos', suspensos: 'Suspensos' };
        return [
          c.filtros([['tipo', 'Relatório', 'escolha', { opcoes: RELATORIO, req: true, padrao: 'alunos' }], ['turmaId', 'Turma', 'escolha', { opcoes: r.turmas.map((t) => [t.id, t.nome]), nenhum: 'Todas' }], filtroCurso(r), ['desde', 'De', 'data'], ['ate', 'Até', 'data'], ['situacao', 'Situação', 'escolha', { opcoes: situacoes, nenhum: 'Todas' }]]),
          c.baixar('Baixar planilha', 'relatorio', {}, f), c.section(x.titulo, c.stats(x.resumo.map((k) => [k.rotulo, k.valor])), c.table(x.linhas, x.colunas.map((k) => [k, (l) => l[k]]), { empty: 'Nada com este filtro.' })),
        ];
      },
    },
    {
      id: 'landing', nome: 'Página inicial',
      async ver(c) {
        const { secoes } = await c.get('GET /landing');
        return c.table(secoes, [['Seção', (x) => c.lines(c.link(x.rotulo, `secao/${x.chave}`), c.muted(x.ajuda))], ['Na página', (x) => (x.visivel ? c.pill('Aparece', 'ok') : c.pill('Escondida'))], ['Conteúdo', (x) => (x.personalizada ? c.lines('Editado', c.muted(`${x.atualizadoPor || 'Equipe'}, ${c.when(x.atualizadoEm)}`)) : 'Original')], ['Itens', (x) => c.num(x.itens.length)]]);
      },
    },
    {
      id: 'secao', nome: 'Seção', menu: 'landing', oculta: true,
      async ver(c) {
        const x = (await c.get('GET /landing')).secoes.find((s) => s.chave === c.id), p = { chave: c.id };
        if (!x) return c.notice('Seção não encontrada.', 'critical');
        c.titulo(x.rotulo, x.ajuda, [c.url('landing'), 'Página inicial']);
        const usa = x.campos.flatMap((k) => (k === 'cta' || k === 'cta2' ? [`${k}Texto`, `${k}Link`] : [k]));
        const item = ['titulo', ...x.camposItem, 'visivel'];
        return [
          c.row(c.acao(x.visivel ? 'esconderSecao' : 'mostrarSecao', p), x.personalizada ? c.acao('restaurarSecao', p) : ''), usa.length ? c.acao('editarSecao', p, x, {}, { aberto: true, so: usa }) : '',
          x.listaRotulo ? c.section(x.listaRotulo, c.acao('criarItem', p, {}, {}, { so: item }), c.table(x.itens, [['Item', (i) => c.lines(c.bold(i.titulo), i.texto, i.extra && c.muted(i.extra))], ['Aparece', 'visivel'], ['Ações', (i) => { const q = { ...p, id: i.id }; return [c.acao('editarItem', q, i, {}, { so: item }), i.padrao ? '' : [c.acao('subirItem', q), c.acao('descerItem', q), c.acao('excluirItem', q)]]; }]])) : '',
        ];
      },
    },
    {
      id: 'aparencia', nome: 'Ícone do app',
      async ver(c) {
        const r = await c.get('GET /aparencia');
        return [c.text(r.personalizado ? 'O app usa um ícone enviado pela equipe.' : 'O app usa o ícone original.', ''), c.acao('trocarIcone', {}, {}, {}, { aberto: true }), r.personalizado ? c.acao('restaurarIcone') : '', c.fold('Tamanhos', c.table(r.tamanhos, [['Tamanho', (t) => `${t.lado} x ${t.lado}`], ['Uso', 'chave'], ['Personalizado', 'gerado']]))];
      },
    },
    {
      id: 'email', nome: 'E-mail',
      async ver(c) {
        const r = await c.get('GET /email'), k = r.chave;
        return [
          c.kv([['Chave do VeloMail', k.configurada ? c.lines(k.mascarada, c.muted(k.origem === 'banco' ? 'Definida no painel' : 'Definida no servidor')) : c.pill('Falta configurar', 'critical')], k.atualizadoEm && ['Alterada', `${k.atualizadoPor || 'Equipe'}, ${c.when(k.atualizadoEm)}`], ['Remetente', `${r.envio.remetenteNome} <${r.envio.remetenteEmail}>`], ['Acompanha abertura e clique', c.yes(r.envio.tracking)]]), k.aviso ? c.notice(k.aviso, 'warning') : '',
          c.row(c.acao('salvarChave'), k.origem === 'banco' ? c.acao('removerChave') : '', c.acao('salvarEnvio', {}, { remetente_email: r.envio.remetenteEmail, remetente_nome: r.envio.remetenteNome, tracking: r.envio.tracking }), c.acao('testarEmail')),
          c.section('Modelos do VeloMail', c.table(r.templates, [['E-mail', (t) => c.lines(c.bold(t.rotulo), c.muted(t.descricao))], ['Modelo', (t) => t.valor || 'Texto padrão'], ['Ações', (t) => c.acao('salvarModelo', { chave: t.chave }, t)]])),
          c.section('Histórico', c.table(r.historico, [['Quando', 'quando', c.when], ['Quem', 'quem'], ['O quê', 'resumo']])),
        ];
      },
    },
    {
      id: 'configuracoes', nome: 'Configurações',
      async ver(c) {
        const { itens } = await c.get('GET /configuracoes');
        const acao = { NUMERO: 'configNumero', BOOLEANO: 'configLigar' };
        return [...new Set(itens.map((x) => x.grupo))].map((g) => c.section(GRUPO[g] || c.human(g), c.table(itens.filter((x) => x.grupo === g), [['Configuração', (x) => c.lines(c.bold(x.rotulo), c.muted(x.descricao))], ['Valor', (x) => (x.tipo === 'BOOLEANO' ? (x.valor === 'true' ? 'Ligado' : 'Desligado') : x.valor)], ['Origem', (x) => (x.personalizada ? c.lines('Alterada', c.muted(`${x.atualizadoPor || 'Equipe'}, ${c.when(x.atualizadoEm)}`)) : 'Original')], ['Ações', (x) => [c.acao(acao[x.tipo] || 'configTexto', { chave: x.chave }, x), x.personalizada ? c.acao('configRestaurar', { chave: x.chave }) : '']]])));
      },
    },
    {
      id: 'auditoria', nome: 'Auditoria',
      async ver(c) {
        const r = await c.get('GET /auditoria', {}, { acao: c.q.acao, entidade: c.q.entidade, page: c.q.page });
        return [
          c.filtros([['acao', 'Ação', 'escolha', { opcoes: r.acoesDisponiveis.map((a) => [a.acao, `${a.acao} (${a.usos})`]), nenhum: 'Todas' }], ['entidade', '', 'oculto']]),
          c.table(r.registros, [['Quando', 'criadoEm', c.when], ['Quem', 'atorNome'], ['O quê', (x) => c.lines(x.resumo, c.muted(x.acao))], ['Detalhes', (x) => (x.dados ? c.fold('Ver', c.auto(x.dados)) : '—')]]), c.paginas(r.pagina, r.paginas, r.total),
        ];
      },
    },
  ],
  acoes: {
    enviarAvisos: { chamada: 'POST /avisos/enviar', rotulo: 'Enviar avisos agora', aviso: 'Manda e-mail e aviso na plataforma para quem está na fila.', perigo: true, tempo: 120_000, mostrar: recado },
    criarAluno: { chamada: 'POST /alunos', rotulo: 'Novo aluno', campos: [...ALUNO, ['senha', 'Senha', 'texto', { dica: 'Vazia, o app cria uma provisória.' }], ['diasFree', 'Dias de acesso gratuito', 'int', { dica: 'Vazio usa o padrão.' }], ['courseId', 'Curso', 'escolha', { opcoes: cursos, nenhum: 'Nenhum' }], ['cohortId', 'Turma', 'escolha', { opcoes: nomes('turmas'), nenhum: 'Nenhuma' }]], mostrar: senhaNova },
    importarAlunos: {
      chamada: 'POST /alunos/importar', rotulo: 'Importar lista', tempo: 180_000, botao: 'Importar',
      campos: [['lista', 'Alunos', 'area', { req: true, linhas: 8, dica: 'Uma linha por aluno: Nome - Telefone.' }], ['courseId', 'Curso', 'escolha', { opcoes: cursos, req: true }], ['cohortId', 'Turma', 'escolha', { opcoes: nomes('turmas'), nenhum: 'Criar uma turma nova' }], ['turmaNovaNome', 'Nome da turma nova'], ['turmaNovaModalidade', 'Modalidade da turma nova', 'escolha', { opcoes: MODALIDADE, req: true, padrao: 'ONLINE' }], ['turmaNovaLocal', 'Local da turma nova'], ['turmaNovaInicio', 'Início da turma nova', 'data']],
      corpo: (b) => ({ ...b, modoTurma: b.cohortId ? 'existente' : 'nova' }),
      mostrar: (r, ui) => ui.card(ui.text(r.mensagem, ''), r.turmaCriada && ui.text(`Turma ${r.turmaCriada.nome}, código ${r.turmaCriada.codigo}.`, ''), r.credenciais?.length ? ui.table(r.credenciais, [['Aluno', 'nome'], ['Telefone', 'telefone'], ['Senha provisória, mostrada só agora', 'senha']]) : '', r.falhas?.length ? ui.table(r.falhas, [['Não entrou', 'nome'], ['Telefone', 'telefone'], ['Motivo', 'motivo']]) : ''),
    },
    concederVarios: { chamada: 'POST /alunos/conceder', rotulo: 'Dar plano a alunos desta página', campos: [['userIds', 'Alunos', 'varios', { opcoes: nomes('usuarios') }], ['planId', 'Plano', 'escolha', { opcoes: planos, req: true }], ['dias', 'Dias de acesso', 'int', { dica: 'Vazio usa o do plano. Zero é sem data para acabar.' }], ['inicioEm', 'Começa em', 'data']], perigo: true, sensivel: true, botao: 'Dar plano' },
    editarAluno: { chamada: 'POST /alunos/:userId', rotulo: 'Editar cadastro', campos: [...ALUNO, ['situacao', 'Conta', 'escolha', { opcoes: CONTA, req: true }]], mostrar: recado },
    novaSenha: { chamada: 'POST /alunos/:userId/senha', rotulo: 'Gerar nova senha', campos: [['senha', 'Senha', 'texto', { dica: 'Vazia, o app cria uma.' }]], botao: 'Gerar', aviso: 'A senha atual deixa de valer.', perigo: true, sensivel: true, feito: 'Senha gerada.', mostrar: senhaNova },
    mudarPapel: { chamada: 'POST /alunos/:userId/papel', rotulo: 'Mudar papel', campos: [['papel', 'Papel', 'escolha', { opcoes: PAPEL, req: true }]], aviso: 'Instrutor e administrador acessam todo o conteúdo.', sensivel: true },
    suspenderConta: { chamada: 'POST /alunos/:userId/situacao', rotulo: 'Suspender conta', corpo: () => ({ situacao: 'SUSPENSO' }), aviso: 'A pessoa perde o acesso até ser reativada.', perigo: true, sensivel: true },
    reativarConta: { chamada: 'POST /alunos/:userId/situacao', rotulo: 'Reativar conta', corpo: () => ({ situacao: 'ATIVO' }) },
    definirPrazo: { chamada: 'POST /alunos/:userId/prazo', rotulo: 'Definir prazo', campos: [['dias', 'Dias a partir de hoje', 'int', { req: true, dica: 'Zero é sem prazo.' }]] },
    prorrogar: { chamada: 'POST /alunos/:userId/prorrogar', rotulo: 'Dar mais dias', campos: [['dias', 'Dias a mais', 'int', { req: true, padrao: 7 }]] },
    encerrarGratis: { chamada: 'POST /alunos/:userId/revogar', rotulo: 'Encerrar acesso gratuito', perigo: true, aviso: 'O progresso fica guardado.' },
    reativarGratis: { chamada: 'POST /alunos/:userId/reativar', rotulo: 'Reativar acesso gratuito', campos: [['dias', 'Dias', 'int', { dica: 'Vazio usa o padrão.' }]] },
    darPlano: { chamada: 'POST /alunos/:userId/planos', rotulo: 'Dar um plano', campos: [['planId', 'Plano', 'escolha', { opcoes: planos, req: true }], ['inicioEm', 'Começa em', 'data'], ['cicloFimEm', 'Termina em', 'data'], ['semExpiracao', 'Sem data para acabar', 'sim'], ['observacoes', 'Observações', 'area']], sensivel: true },
    mudarAcesso: { chamada: 'POST /acessos/:id', rotulo: 'Alterar', campos: [['status', 'Situação', 'escolha', { opcoes: ASSINATURA, req: true }], ['cicloFimEm', 'Termina em', 'data'], ['semExpiracao', 'Sem data para acabar', 'sim']], sensivel: true },
    tirarAcesso: { chamada: 'POST /acessos/:id/remover', rotulo: 'Tirar plano', aviso: 'A pessoa perde o que só este plano liberava.', perigo: true, sensivel: true },
    aprovarPedido: { chamada: 'POST /solicitacoes/:id/aprovar', rotulo: 'Aprovar', campos: [['dias', 'Dias', 'int', { req: true }], ['observacao', 'Recado', 'area']], aviso: 'O aluno é avisado.', mostrar: recado },
    recusarPedido: { chamada: 'POST /solicitacoes/:id/recusar', rotulo: 'Recusar', campos: [['observacao', 'Motivo', 'area']], aviso: 'O aluno é avisado.', perigo: true, mostrar: recado },
    criarTurma: { chamada: 'POST /turmas', rotulo: 'Nova turma', campos: TURMA_CAMPOS, mostrar: recado },
    editarTurma: { chamada: 'POST /turmas/:id', rotulo: 'Editar turma', campos: TURMA_CAMPOS, mostrar: recado },
    abrirInscricoes: { chamada: 'POST /turmas/:id/inscricoes', rotulo: 'Abrir inscrições', corpo: () => ({ abrir: '1' }) },
    fecharInscricoes: { chamada: 'POST /turmas/:id/inscricoes', rotulo: 'Fechar inscrições', corpo: () => ({ abrir: '0' }) },
    trocarCodigo: { chamada: 'POST /turmas/:id/codigo', rotulo: 'Trocar código', aviso: 'O código atual deixa de funcionar.', perigo: true },
    duplicarTurma: { chamada: 'POST /turmas/:id/duplicar', rotulo: 'Duplicar turma', campos: [['nome', 'Nome da nova', 'texto', { req: true }], ['primeiraData', 'Primeiro encontro em', 'data', { dica: 'Os outros encontros acompanham.' }]], mostrar: recado },
    novoEncontro: { chamada: 'POST /turmas/:cohortId/encontros', rotulo: 'Novo encontro', campos: ENCONTRO_CAMPOS, mostrar: recado },
    gerarSerie: { chamada: 'POST /turmas/:cohortId/serie', rotulo: 'Gerar vários encontros', campos: [['primeiraData', 'Primeiro dia', 'data', { req: true }], ['quantidade', 'Quantos encontros', 'int', { req: true, padrao: 4 }], ['intervaloSemanas', 'A cada quantas semanas', 'int', { req: true, padrao: 1 }], ['horaInicio', 'Começa às', 'relogio'], ['horaFim', 'Termina às', 'relogio']], mostrar: recado },
    editarEncontro: { chamada: 'POST /turmas/:cohortId/encontros/:id', rotulo: 'Editar', campos: ENCONTRO_CAMPOS, mostrar: recado },
    cancelarEncontro: { chamada: 'POST /turmas/:cohortId/encontros/:id/cancelar', rotulo: 'Cancelar', campos: [['motivo', 'Motivo']], botao: 'Cancelar encontro', perigo: true },
    reativarEncontro: { chamada: 'POST /turmas/:cohortId/encontros/:id/reativar', rotulo: 'Reativar' },
    removerEncontro: { chamada: 'POST /turmas/:cohortId/encontros/:id/remover', rotulo: 'Remover', aviso: 'Apaga o encontro e as presenças dele.', perigo: true },
    chamada: { chamada: 'POST /turmas/:cohortId/encontros/:meetingId/chamada', rotulo: 'Fazer chamada', campos: [['presentes', 'Presentes', 'varios', { opcoes: nomes('membros') }], ['faltas', 'Faltaram', 'varios', { opcoes: nomes('membros') }], ['justificadas', 'Falta justificada', 'varios', { opcoes: nomes('membros') }]], aviso: 'Quem não for marcado fica sem registro.', mostrar: recado },
    abrirAula: { chamada: 'POST /aulas/:id/abrir', rotulo: 'Abrir aula' },
    irAoPasso: { chamada: 'POST /apresentacoes/:id/passo', rotulo: 'Ir para o passo', campos: [['passo', 'Passo', 'escolha', { opcoes: (d) => (d.passos || []).map((p) => [p.ordem, `${p.ordem}. ${p.titulo}`]), req: true }]], botao: 'Ir' },
    encerrarAula: { chamada: 'POST /apresentacoes/:id/encerrar', rotulo: 'Encerrar aula', perigo: true },
    publicarCurso: { chamada: 'POST /cursos/:id/publicacao', rotulo: 'Publicar', corpo: () => ({ publicar: '1' }) },
    esconderCurso: { chamada: 'POST /cursos/:id/publicacao', rotulo: 'Esconder', corpo: () => ({ publicar: '0' }), aviso: 'O curso some para os alunos.', perigo: true, sensivel: true },
    cobrarCurso: { chamada: 'POST /cursos/:id/cobranca', rotulo: 'Mudar cobrança', campos: [['pago', 'Curso pago', 'sim'], ['preco', 'Preço', 'reais']], corpo: (b) => ({ ...b, pago: sim(b.pago) }), sensivel: true },
    criarVerbete: { chamada: 'POST /conhecimento', rotulo: 'Novo verbete', campos: VERBETE },
    editarVerbete: { chamada: 'POST /conhecimento/:id', rotulo: 'Editar', campos: VERBETE },
    publicarVerbete: { chamada: 'POST /conhecimento/:id/alternar', rotulo: 'Publicar' },
    esconderVerbete: { chamada: 'POST /conhecimento/:id/alternar', rotulo: 'Esconder' },
    excluirVerbete: { chamada: 'POST /conhecimento/:id/excluir', rotulo: 'Excluir', aviso: 'Apaga de vez.', perigo: true },
    criarFerramenta: { chamada: 'POST /ferramentas', rotulo: 'Nova ferramenta', campos: FERRAMENTA },
    editarFerramenta: { chamada: 'POST /ferramentas/:id', rotulo: 'Editar', campos: FERRAMENTA },
    excluirFerramenta: { chamada: 'POST /ferramentas/:id/excluir', rotulo: 'Excluir', aviso: 'Apaga de vez.', perigo: true },
    criarMissao: { chamada: 'POST /missoes', rotulo: 'Nova missão', campos: MISSAO_CAMPOS },
    editarMissao: { chamada: 'POST /missoes/:id', rotulo: 'Editar', campos: MISSAO_CAMPOS },
    ativarMissao: { chamada: 'POST /missoes/:id/alternar', rotulo: 'Ativar', corpo: () => ({ ativa: 'true' }) },
    pausarMissao: { chamada: 'POST /missoes/:id/alternar', rotulo: 'Pausar', corpo: () => ({ ativa: 'false' }) },
    criarConquista: { chamada: 'POST /conquistas', rotulo: 'Nova conquista', campos: CONQUISTA },
    editarConquista: { chamada: 'POST /conquistas/:id', rotulo: 'Editar', campos: CONQUISTA },
    mudarPontos: { chamada: 'POST /licoes/:id/xp', rotulo: 'Mudar pontos', campos: [['xp', 'Pontos', 'int', { req: true }]] },
    criarPlano: { chamada: 'POST /planos', rotulo: 'Novo plano', campos: PLANO, mostrar: recado },
    editarPlano: { chamada: 'POST /planos/:id', rotulo: 'Editar', campos: PLANO, sensivel: true, mostrar: recado },
    excluirPlano: { chamada: 'POST /planos/:id/excluir', rotulo: 'Excluir', aviso: 'Plano que já teve assinatura é só desligado.', perigo: true, sensivel: true },
    conteudoPlano: { chamada: 'POST /planos/:planId/conteudo', rotulo: 'Mudar o que o plano libera', campos: [['completos', 'Cursos inteiros', 'varios', { opcoes: cursos }], ['modulos', 'Ou só estes módulos', 'varios', { opcoes: (d) => d.modulos || [] }], ['confirmarVazio', 'Deixar o plano sem conteúdo', 'sim']], aviso: 'Vale na hora para todos os assinantes do plano.', sensivel: true },
    criarAssinatura: { chamada: 'POST /assinaturas', rotulo: 'Nova assinatura', campos: [['userId', 'Aluno', 'escolha', { opcoes: alunos, req: true }], ['planId', 'Plano', 'escolha', { opcoes: planos, req: true }], ['inicioEm', 'Começa em', 'data'], ['jaPago', 'O primeiro pagamento já foi feito', 'sim'], ['formaPagamento', 'Como foi pago'], ['observacoes', 'Observações', 'area']], sensivel: true, mostrar: recado },
    conferirVencimentos: { chamada: 'POST /assinaturas/conciliar', rotulo: 'Conferir vencimentos', aviso: 'Marca cobranças vencidas, suspende quem passou do prazo e encerra assinaturas terminadas.', perigo: true, sensivel: true, tempo: 120_000, mostrar: recado },
    cancelarAssinatura: { chamada: 'POST /assinaturas/:id/cancelar', rotulo: 'Cancelar', campos: [['motivo', 'Motivo']], botao: 'Cancelar assinatura', perigo: true, sensivel: true },
    reativarAssinatura: { chamada: 'POST /assinaturas/:id/reativar', rotulo: 'Reativar', sensivel: true },
    proximaCobranca: { chamada: 'POST /assinaturas/:id/cobranca', rotulo: 'Gerar próxima cobrança' },
    quitarAssinatura: { chamada: 'POST /assinaturas/cobrancas/:paymentId/quitar', rotulo: 'Marcar como paga', campos: FORMA, aviso: 'Renova o acesso do aluno.', sensivel: true },
    criarCobranca: { chamada: 'POST /cobrancas', rotulo: 'Nova cobrança', campos: [['userId', 'Aluno', 'escolha', { opcoes: alunos, req: true }], ['descricao', 'Descrição', 'texto', { req: true }], ['valor', 'Valor', 'reais', { req: true }], ['vencimentoEm', 'Vence em', 'data', { req: true }], ['tipo', 'Repete', 'escolha', { opcoes: { UNICO: 'Uma vez', RECORRENTE: 'Todo mês' }, req: true }]] },
    quitarCobranca: { chamada: 'POST /cobrancas/:paymentId/quitar', rotulo: 'Marcar como paga', campos: FORMA, sensivel: true },
    cancelarCobranca: { chamada: 'POST /cobrancas/:paymentId/cancelar', rotulo: 'Cancelar', perigo: true },
    proximaMensalidade: { chamada: 'POST /cobrancas/:paymentId/proxima', rotulo: 'Gerar próximo mês' },
    enviarNotificacao: { chamada: 'POST /notificacoes', rotulo: 'Enviar aviso', campos: [['destino', 'Para quem', 'escolha', { opcoes: DESTINO, req: true }], ['aluno', 'Se for um aluno', 'escolha', { opcoes: alunos }], ['turma', 'Se for uma turma', 'escolha', { opcoes: nomes('turmas') }], ['titulo', 'Título', 'texto', { req: true, largo: true }], ['corpo', 'Mensagem', 'area', { req: true, linhas: 6 }], ['porEmail', 'Mandar também por e-mail', 'sim']], corpo: ({ aluno, turma, ...b }) => ({ ...b, alvoId: b.destino === 'aluno' ? aluno : b.destino === 'turma' ? turma : undefined }), botao: 'Enviar', perigo: true, sensivel: true, tempo: 180_000, mostrar: recado },
    criarConteudo: {
      chamada: 'POST /notificacoes/conteudos', rotulo: 'Novo conteúdo com imagem', botao: 'Publicar ou agendar', tempo: 180_000, sensivel: true, mostrar: recado,
      campos: [['titulo', 'Título', 'texto', { req: true }], ['subtitulo', 'Subtítulo'], ['corpo', 'Texto', 'area', { req: true, linhas: 6 }], ['imagem', 'Imagem', 'arquivo', { aceita: 'image/png,image/jpeg,image/webp' }], ['video', 'Vídeo de até 4 MB', 'arquivo', { aceita: 'video/mp4,video/webm' }], ['categoria', 'Categoria', 'escolha', { opcoes: CATEGORIA, req: true }], ['icone', 'Ícone', 'escolha', { opcoes: { notificacoes: 'Aviso', desafios: 'Desafio', conquistas: 'Conquista', metas: 'Missão' }, req: true }], ['prioridade', 'Prioridade, de 0 a 9', 'int', { padrao: 0 }], ['ctaRotulo', 'Texto do botão'],
        ['ctaLink', 'O botão abre', 'escolha', { opcoes: (d) => [['/app/trilha', 'Trilha'], ['/app/missoes', 'Missões'], ['/app/prompts', 'Banco de prompts'], ...licoes(d).map(([id, l]) => [`/app/licao/${id}`, l])], nenhum: 'Nada' }], ['ctaLinkExterno', 'Ou um endereço de fora', 'url', { ex: 'https://' }], ['publico', 'Para quem', 'escolha', { opcoes: PUBLICO, req: true }], ['publicoId', 'Se for uma turma', 'escolha', { opcoes: nomes('turmas') }], ['publicarEm', 'Publicar em', 'hora', { dica: 'Vazio publica agora.' }], ['expiraEm', 'Some em', 'hora']],
      corpo: (b) => ({ ...b, ctaExterno: Boolean(b.ctaLinkExterno) }),
    },
    confirmarWhatsapp: { chamada: 'POST /notificacoes/:notificationId/whatsapp', rotulo: 'Já enviei' },
    editarSecao: { chamada: 'POST /landing/:chave', rotulo: 'Textos da seção', campos: SECAO, mostrar: recado },
    mostrarSecao: { chamada: 'POST /landing/:chave/visibilidade', rotulo: 'Mostrar na página' },
    esconderSecao: { chamada: 'POST /landing/:chave/visibilidade', rotulo: 'Esconder da página', perigo: true },
    restaurarSecao: { chamada: 'POST /landing/:chave/restaurar', rotulo: 'Voltar ao original', aviso: 'As mudanças feitas nesta seção são apagadas.', perigo: true },
    criarItem: { chamada: 'POST /landing/:chave/itens', rotulo: 'Novo item', campos: ITEM, mostrar: recado },
    editarItem: { chamada: 'POST /landing/:chave/itens/:id', rotulo: 'Editar', campos: ITEM, mostrar: recado },
    subirItem: { chamada: 'POST /landing/:chave/itens/:id/mover', rotulo: 'Subir', corpo: () => ({ direcao: 'cima' }) },
    descerItem: { chamada: 'POST /landing/:chave/itens/:id/mover', rotulo: 'Descer', corpo: () => ({ direcao: 'baixo' }) },
    excluirItem: { chamada: 'POST /landing/:chave/itens/:id/excluir', rotulo: 'Excluir', perigo: true },
    trocarIcone: { chamada: 'POST /aparencia', rotulo: 'Trocar ícone', campos: [['origem', 'Imagem quadrada', 'arquivo', { req: true, aceita: 'image/png,image/jpeg,image/webp', dica: 'Se não for quadrada, o app usa o centro.' }]], tempo: 120_000, sensivel: true, mostrar: recado },
    restaurarIcone: { chamada: 'POST /aparencia/restaurar', rotulo: 'Voltar ao ícone original', perigo: true },
    salvarChave: { chamada: 'POST /email/chave', rotulo: 'Trocar chave', campos: [['chave', 'Chave do VeloMail', 'senha', { req: true }]], sensivel: true, mostrar: recado },
    removerChave: { chamada: 'POST /email/chave/remover', rotulo: 'Remover chave', aviso: 'Volta a valer a chave do servidor, se houver.', perigo: true, sensivel: true, mostrar: recado },
    salvarEnvio: { chamada: 'POST /email/envio', rotulo: 'Mudar remetente', campos: [['remetente_email', 'E-mail', 'email', { req: true }], ['remetente_nome', 'Nome'], ['tracking', 'Acompanhar abertura e clique', 'sim']], mostrar: recado },
    testarEmail: { chamada: 'POST /email/teste', rotulo: 'Enviar teste', campos: [['destino', 'Para', 'email', { req: true }]], botao: 'Enviar', tempo: 60_000, mostrar: recado },
    salvarModelo: { chamada: 'POST /email/templates/:chave', rotulo: 'Mudar', campos: [['valor', 'Número do modelo no VeloMail', 'texto', { vazio: true, dica: 'Vazio usa o texto padrão.' }]], mostrar: recado },
    configTexto: { chamada: 'POST /configuracoes/:chave', rotulo: 'Mudar', campos: [['valor', 'Valor', 'area', { vazio: true }]], mostrar: recado },
    configNumero: { chamada: 'POST /configuracoes/:chave', rotulo: 'Mudar', campos: [['valor', 'Valor', 'int', { req: true }]], mostrar: recado },
    configLigar: { chamada: 'POST /configuracoes/:chave', rotulo: 'Mudar', campos: [['valor', 'Valor', 'escolha', { opcoes: { true: 'Ligado', false: 'Desligado' }, req: true }]], corpo: (b) => ({ valor: String(b.valor) }), mostrar: recado },
    configRestaurar: { chamada: 'POST /configuracoes/:chave/restaurar', rotulo: 'Voltar ao original' },
  },
  arquivos: { relatorio: { chamada: 'GET /relatorios/csv', nome: 'relatorio.csv' } },
};
