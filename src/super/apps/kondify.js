const { randomUUID } = require('crypto');

const SITUACAO = { piloto: ['Em teste', 'warning'], ativa: ['Ativa', 'ok'], inadimplente: ['Inadimplente', 'critical'], suspensa: ['Suspensa', 'critical'], cancelada: 'Cancelada' };
const FATURA = { pendente: ['Pendente', 'warning'], paga: ['Paga', 'ok'], vencida: ['Vencida', 'critical'], cancelada: 'Cancelada', estornada: 'Estornada' };
const JOB = { pendente: 'Na fila', executando: ['Executando', 'warning'], concluido: ['Concluído', 'ok'], falhou: ['Falhou, vai tentar de novo', 'warning'], morto: ['Falha definitiva', 'critical'] };
const EMAIL = { pendente: 'Na fila', enviado: ['Enviado', 'ok'], falhou: ['Falhou', 'critical'] };
const SAUDE = { ok: ['Ok', 'ok'], atencao: ['Atenção', 'warning'], falha: ['Falha', 'critical'], sem_informacao: 'Sem informação' };
const ACESSO = { bloqueio_manual: 'Bloqueado por você', liberacao_manual: 'Liberado por você', situacao: 'Pela situação da assinatura', vencida: 'Assinatura vencida', em_dia: 'Em dia' };
const FORMA = { pix: 'Pix', boleto: 'Boleto' };
const AMBIENTE = { producao: 'Produção', sandbox: ['Teste', 'warning'] };
const TIPO = { residencial: 'Residencial', comercial: 'Comercial', misto: 'Misto' };
const PAPEL = { sindico: 'Síndico', subsindico: 'Subsíndico', administrativo: 'Administrativo', conselheiro: 'Conselheiro', morador: 'Morador', porteiro: 'Porteiro' };
const PENDENCIA = { criacao_sem_resposta: 'Criação sem resposta', falha_asaas: 'Falha no Asaas', evento_morto: 'Aviso não processado', ambiente_divergente: 'Outro ambiente', valor_desatualizado: 'Valor desatualizado' };
const COBRANCA = { rascunho: 'Rascunho', emitida: 'Emitida', registrada: 'Registrada', paga: ['Paga', 'ok'], vencida: ['Vencida', 'critical'], paga_em_atraso: ['Paga em atraso', 'ok'], em_acordo: 'Em acordo', cedida: 'Cedida', cancelada: 'Cancelada' };
const CONTA = { rascunho: 'Rascunho', aguardando_aprovacao: ['Aguardando aprovação', 'warning'], aprovada: ['Aprovada', 'ok'], reprovada: ['Reprovada', 'critical'], paga: ['Paga', 'ok'], cancelada: 'Cancelada' };
const ABAS = { painel: 'Painel', cobrancas: 'Cobranças', receitas: 'Receitas', despesas: 'Despesas', contas: 'Contas a pagar' };

const motivo = ['motivo', 'Motivo (fica na auditoria do Kondify)', 'texto', { req: true, max: 500, largo: true }];
// O mesmo formulário enviado duas vezes vale uma só: a chave nasce com a tela.
const chave = ['chave', '', 'oculto', { padrao: () => randomUUID() }];
const cadastro = [
  ['razaoSocial', 'Razão social', 'texto', { req: true, max: 200 }], ['nomeFantasia', 'Nome', 'texto', { req: true, max: 200 }], ['cnpj', 'CNPJ', 'texto', { req: true, max: 18 }], ['tipo', 'Tipo', 'escolha', { req: true, opcoes: TIPO }],
  ['endereco.cep', 'CEP', 'texto', { req: true, max: 9 }], ['endereco.logradouro', 'Rua', 'texto', { req: true, max: 200 }], ['endereco.numero', 'Número', 'texto', { req: true, max: 20 }], ['endereco.complemento', 'Complemento', 'texto', { max: 100 }], ['endereco.bairro', 'Bairro', 'texto', { req: true, max: 100 }], ['endereco.cidade', 'Cidade', 'texto', { req: true, max: 100 }], ['endereco.uf', 'Estado (sigla)', 'texto', { req: true, max: 2 }],
];
const lerCadastro = (b) => ({ ...b, endereco: { ...b.endereco, uf: b.endereco.uf.toUpperCase() } });
const publico = ({ tipo, status, condominioIds, ...b }) => {
  if (tipo === 'situacao' && !status.length) throw new Error('Marque pelo menos uma situação.');
  if (tipo === 'escolhidos' && !condominioIds.length) throw new Error('Marque pelo menos um condomínio.');
  return { ...b, publico: tipo === 'situacao' ? { tipo, status } : tipo === 'escolhidos' ? { tipo, condominioIds } : { tipo } };
};
const operacao = (r, ui) => ui.card(ui.kv([['Pedido', ui.status(JOB)(r.status)], ['Erro', r.ultimoErro], ['Acompanhar', ui.html(`<a href="/startups/kondify/operacao/${encodeURIComponent(r.id)}">Ver andamento</a>`)]]));
const csv = (r) => ({ name: r.nome, type: 'text/csv; charset=utf-8', body: r.conteudo });
const condominios = async (c) => { const l = []; let cursor; do { const r = await c.get('GET /super/condominios', {}, { cursor, limite: 100 }); l.push(...r.itens); cursor = r.proximoCursor; } while (cursor && l.length < 1000); return l; };

const colunasCliente = (c) => [
  ['Condomínio', (x) => c.lines(c.link(x.nomeFantasia, `cliente/${x.id}`), c.muted(x.cnpj))], ['Assinatura', 'statusAssinatura', c.status(SITUACAO)], ['Acesso', (x) => c.lines(x.escrita ? c.pill('Liberado', 'ok') : c.pill('Limitado', 'critical'), c.muted(ACESSO[x.motivoAcesso]), x.acessoManualAte && c.muted(`até ${c.day(x.acessoManualAte)}`))],
  ['Teste até', 'pilotoAte', c.day], ['Unidades', 'unidades', c.num], ['Pessoas', 'membrosAtivos', c.num], ['Desde', 'criadoEm', c.day],
];
const colunasFatura = (c, cliente = true) => [...(cliente ? [['Condomínio', (x) => c.link(x.condominioNome, `cliente/${x.condominioId}`)]] : []), ['Mês', (x) => c.link(x.competencia.split('-').reverse().slice(-2).join('/'), `fatura/${x.id}`)], ['Valor', 'valorCentavos', c.money], ['Vencimento', 'vencimento', c.day], ['Situação', 'status', c.status(FATURA)], ['Paga em', 'pagoEm', c.when]];
const colunasEmail = (c, cliente = true) => [['Quando', 'criadoEm', c.when], ['Tipo', (x) => c.human(x.tipo)], ['Para', 'destinatario'], ...(cliente ? [['Condomínio', 'condominioNome']] : []), ['Situação', 'status', c.status(EMAIL)], ['Enviado', 'enviadoEm', c.when]];

module.exports = {
  id: 'kondify',
  raiz: '/internal',
  paginas: [
    {
      id: '', nome: 'Visão geral',
      async ver(c) {
        const [v, m] = await Promise.all([c.get('GET /super/visao-geral'), c.get('GET /super/metricas')]);
        return [
          c.stats([
            ['Receita por mês', c.money(v.receitaRecorrenteCentavos), '', `${c.num(v.clientesPagantes)} clientes pagantes`], ['Recebido no mês', c.money(v.recebidoMesCentavos)], ['A receber', c.money(v.emAbertoCentavos)], ['Vencido', c.money(v.vencidoCentavos), v.vencidoCentavos ? 'critical' : ''],
            ['Testes acabando', c.num(v.testesVencendo), v.testesVencendo ? 'warning' : ''], ['Cortesias', c.num(v.cortesias)], ['Novos no mês', c.num(v.novosMes)], ['Cancelados no mês', c.num(v.canceladosMes)],
          ]),
          c.section('Alertas', c.table(v.alertas, [['Gravidade', 'gravidade', c.status(SAUDE)], ['Aviso', 'texto'], ['Onde resolver', (x) => { const [p, q] = x.link.replace('/super/', '').split('?'); return c.link('Abrir', p, Object.fromEntries(new URLSearchParams(q))); }]], { empty: 'Nenhum alerta. Tudo certo por aqui.' })),
          c.section('Clientes por situação', c.table(Object.entries(v.porSituacao), [['Situação', ([k]) => c.link(c.status(SITUACAO)(k), 'clientes', { status: k })], ['Condomínios', ([, n]) => c.num(n)]])),
          c.section('Uso', c.stats([['Condomínios ativos', c.num(m.condominiosAtivos)], ['Unidades ativas', c.num(m.unidadesAtivas)], ['Moradores ativos na semana', c.num(m.moradoresAtivosSemana)], ['Cobranças emitidas no mês', c.num(m.cobrancasEmitidasMes)], ['Cobranças pagas no mês', c.num(m.cobrancasPagasMes)]])),
          c.text(`Calculado em ${c.when(v.calculadoEm)}.`),
        ];
      },
    },
    {
      id: 'clientes', nome: 'Clientes',
      async ver(c) {
        const f = { busca: c.q.busca, status: c.q.status, acesso: c.q.acesso };
        const r = await c.get('GET /super/condominios', {}, { ...f, cursor: c.q.cursor });
        return [
          c.filtros([['busca', 'Buscar por nome ou CNPJ'], ['status', 'Assinatura', 'escolha', { opcoes: SITUACAO, nenhum: 'Todas' }], ['acesso', 'Acesso', 'escolha', { opcoes: { liberado: 'Liberado por você', bloqueado: 'Bloqueado por você', limitado: 'Limitado' }, nenhum: 'Todos' }]]),
          c.row(c.baixar('Baixar em planilha', 'clientes', {}, f)),
          c.table(r.itens, colunasCliente(c), { empty: 'Nenhum condomínio encontrado.' }), c.proxima('cursor', r.proximoCursor),
          c.acao('criarCliente'),
        ];
      },
    },
    {
      id: 'cliente', nome: 'Cliente', menu: 'clientes', oculta: true,
      async ver(c) {
        const p = { id: c.id };
        const d = await c.get('GET /super/condominios/:id/detalhe', p);
        const x = d.cliente, a = d.assinatura;
        c.titulo(x.nomeFantasia, x.cnpj, [c.url('clientes'), 'Clientes']);
        const e = d.cadastro.endereco || {};
        return [
          c.stats([['Assinatura', c.status(SITUACAO)(x.statusAssinatura)], ['Acesso', x.escrita ? 'Liberado' : 'Limitado', x.escrita ? 'ok' : 'critical', ACESSO[x.motivoAcesso]], ['Mensalidade', c.money(d.preco.atualCentavos)], ['Unidades', c.num(d.numeros.unidades)], ['Moradores', c.num(d.numeros.moradores), '', `${c.num(d.numeros.membrosAtivos)} pessoas ativas`]]),
          c.kv([['Razão social', d.cadastro.razaoSocial], ['Tipo', c.label(TIPO)(d.cadastro.tipo)], ['Endereço', [e.logradouro, e.numero, e.complemento, e.bairro, e.cidade, e.uf, e.cep].filter(Boolean).join(', ')], ['Teste até', c.day(x.pilotoAte)], ['Desde', c.day(x.criadoEm)]]),
          c.section('Administrar', c.acao('editarCliente', p, d.cadastro), c.acao('anotar', p), c.row(c.botao('Faturas', 'pagamentos', { condominioId: c.id }), c.botao('Visita de suporte', `visita/${c.id}/painel`))),
          c.section('Acesso', x.acessoManual ? c.kv([['Decisão manual', x.acessoManual === 'liberado' ? c.pill('Liberado', 'ok') : c.pill('Bloqueado', 'critical')], ['Vale até', x.acessoManualAte ? c.day(x.acessoManualAte) : 'Sem prazo'], ['Motivo', d.acesso.acessoManualMotivo], ['Quem', d.acesso.acessoManualPorNome], ['Quando', c.when(d.acesso.acessoManualEm)]]) : c.text('Segue a regra normal da assinatura.'),
            c.acao('liberar', p, { ate: x.acessoManualAte }), x.acessoManual === 'bloqueado' ? '' : c.acao('bloquear', p), x.acessoManual ? c.acao('regraNormal', p) : '', c.acao('piloto', p, { pilotoAte: x.pilotoAte }), c.acao('situacao', p, { status: x.statusAssinatura })),
          c.section('Assinatura', a.criacaoSemResposta ? c.notice('O Asaas não respondeu à criação. O sistema confere antes de tentar de novo.', 'warning') : '',
            c.kv([['No Asaas', c.yes(a.vinculada)], ['Ambiente', c.status(AMBIENTE)(a.ambiente)], ['Forma de pagamento', c.label(FORMA)(a.formaPagamento)], ['Valor', c.money(a.valorCentavos)], ['Próximo vencimento', c.day(a.proximoVencimento)], ['Em processamento', c.yes(a.emProcessamento)]]),
            a.vinculada ? [c.acao('mudarAssinatura', p), c.acao('sincronizar', p)] : c.acao('criarAssinatura', p)),
          c.section('Preço', c.kv([['Cobrado hoje', c.money(d.preco.atualCentavos)], ['Pelo cálculo de hoje', c.money(d.preco.calculadoCentavos)]]),
            c.table(d.preco.precosCliente, [['Preço próprio', (k) => (k.valorMensalCentavos !== null ? c.money(k.valorMensalCentavos) : `${k.descontoPercentual}% de desconto`)], ['Vale até', (k) => (k.validoAte ? c.day(k.validoAte) : 'Sem prazo')], ['Motivo', 'motivo'], ['Criado', 'criadoEm', c.when], ['Situação', (k) => (k.revogadoEm ? c.pill('Encerrado') : c.pill('Vale', 'ok'))], ['Ação', (k) => (k.revogadoEm ? '—' : c.acao('encerrarPreco', { id: c.id, precoId: k.id }))]], { empty: 'Sem preço próprio.' }), c.acao('precoCliente', p)),
          c.section('Faturas', c.table(d.faturas, colunasFatura(c, false), { empty: 'Nenhuma fatura.' })),
          c.section('Responsáveis', c.table(d.responsaveis, [['Nome', 'nome', c.bold], ['E-mail', 'email'], ['Papel', 'papel', c.label(PAPEL)]], { empty: 'Nenhum síndico ainda.' }), d.convitesSindico.length ? c.table(d.convitesSindico, [['Convite para', 'email'], ['Situação', (k) => c.human(k.status)], ['Vale até', 'expiraEm', c.when]]) : ''),
          c.section('Anotações', c.table(d.notas, [['Quando', 'criadoEm', c.when], ['Quem', 'autorNome'], ['Anotação', 'texto']], { empty: 'Nenhuma anotação.' })),
          c.fold('E-mails enviados', c.table(d.emails, colunasEmail(c, false), { empty: 'Nenhum e-mail.' })),
          c.fold('Histórico', c.table(d.historico, [['Quando', 'em', c.when], ['O que', (k) => c.human(k.acao.replace(/^\w+\./, ''))], ['Quem', 'usuarioNome'], ['Motivo', 'motivo']], { empty: 'Nada ainda.' })),
        ];
      },
    },
    {
      id: 'visita', nome: 'Visita de suporte', menu: 'suporte', oculta: true,
      async ver(c) {
        const p = { condominioId: c.id }, aba = ABAS[c.sub] ? c.sub : 'painel';
        c.titulo('Visita de suporte', ABAS[aba], [c.url(`cliente/${c.id}`), 'Cliente']);
        const topo = [c.notice('Só leitura, e só com o acesso concedido pelo síndico. Cada consulta fica na auditoria do condomínio, e ele é avisado.', 'warning'), c.row(...Object.entries(ABAS).map(([k, l]) => c.botao(l, `visita/${c.id}/${k}`)))];
        const { cursor } = c.q;
        try {
          if (aba === 'cobrancas') {
            const r = await c.get('GET /visita/:condominioId/cobrancas', p, { cursor, competencia: c.q.competencia, status: c.q.status });
            return [topo, c.filtros([['competencia', 'Mês (ano-mês)', 'texto', { ex: '2026-12' }], ['status', 'Situação', 'escolha', { opcoes: COBRANCA, nenhum: 'Todas' }]]), c.table(r.itens, [['Unidade', 'unidadeRotulo'], ['Mês', 'competencia'], ['Vencimento', 'vencimento', c.day], ['Valor', 'valorCentavos', c.money], ['Situação', 'status', c.status(COBRANCA)], ['Pago', (x) => (x.valorPagoCentavos === null ? '—' : c.lines(c.money(x.valorPagoCentavos), c.muted(c.day(x.pagoEm))))], ['Itens', (x) => c.fold('Ver', c.auto(x.itens))], ['Erro no banco', 'erroRegistro']], { empty: 'Nenhuma cobrança.' }), c.proxima('cursor', r.proximoCursor)];
          }
          if (aba === 'receitas' || aba === 'despesas') {
            const [r, k] = await Promise.all([c.get('GET /visita/:condominioId/lancamentos', p, { cursor, tipo: aba.slice(0, -1), de: c.q.de, ate: c.q.ate }), c.get('GET /visita/:condominioId/contas-financeiras', p)]);
            return [topo, c.filtros([['de', 'De', 'data'], ['ate', 'Até', 'data']]), c.table(r.itens, [['Data', 'data', c.day], ['Descrição', 'historico'], ['Categoria', 'planoContaNome'], ['Conta', (x) => k.itens.find((y) => y.id === x.contaFinanceiraId)?.nome], ['Valor', 'valorCentavos', c.money], ['Estorno', (x) => (x.estornadoPor ? c.pill('Estornado') : x.estornoDe ? c.pill('É um estorno') : '—')]], { empty: 'Nenhum lançamento.' }), c.proxima('cursor', r.proximoCursor)];
          }
          if (aba === 'contas') {
            const r = await c.get('GET /visita/:condominioId/contas-a-pagar', p, { cursor, status: c.q.status });
            return [topo, c.filtros([['status', 'Situação', 'escolha', { opcoes: CONTA, nenhum: 'Todas' }]]), c.table(r.itens, [['Conta', (x) => c.lines(c.bold(x.descricao), c.muted(x.fornecedorNome))], ['Vencimento', 'vencimento', c.day], ['Valor', 'valorCentavos', c.money], ['Situação', 'status', c.status(CONTA)], ['Aprovações', (x) => c.lines(`${x.aprovacoes.filter((y) => y.decisao === 'aprovada').length} de ${x.aprovacoesNecessarias}`, ...x.aprovacoes.map((y) => c.muted(`${y.membroNome}: ${y.decisao}${y.comentario ? ` (${y.comentario})` : ''}`)))], ['Paga em', 'pagoEm', c.day]], { empty: 'Nenhuma conta.' }), c.proxima('cursor', r.proximoCursor)];
          }
          const g = await c.get('GET /visita/:condominioId/gestao/painel', p);
          return [
            topo, c.stats([['Inadimplência', c.money(g.inadimplencia.valorCentavos), '', c.pct(g.inadimplencia.percentual)], ['Arrecadado', c.money(g.arrecadacao.realizadoCentavos), '', `de ${c.money(g.arrecadacao.previstoCentavos)} previstos`], ['Despesas a aprovar', c.num(g.despesasAAprovar)], ['Assembleias abertas', c.num(g.assembleiasAbertas)]]),
            c.section('Saldos', c.table(g.saldos, [['Conta', 'nome'], ['Saldo', 'saldoCentavos', c.money]])), c.section('Alertas', c.table(g.alertas, [['Aviso', 'mensagem']], { empty: 'Nenhum alerta.' })), c.section('Próximas manutenções', c.table(g.proximasManutencoes, [['Manutenção', 'titulo'], ['Quando', 'vencimento', c.day]], { empty: 'Nenhuma.' })),
          ];
        } catch (e) {
          if (e.status !== 403) throw e;
          return [topo, c.notice('O síndico não concedeu acesso de suporte, ou o acesso terminou. Só ele pode conceder, no Kondify, por 72 horas.', 'critical')];
        }
      },
    },
    {
      id: 'assinaturas', nome: 'Assinaturas',
      async ver(c) {
        const [p, r] = await Promise.all([c.get('GET /super/pendencias'), c.get('GET /super/condominios', {}, { status: c.q.status, cursor: c.q.cursor })]);
        return [
          c.section('Pendências', c.table(p.itens, [['Tipo', 'tipo', c.label(PENDENCIA)], ['Condomínio', (x) => (x.condominioId ? c.link(x.condominioNome || 'Abrir', `cliente/${x.condominioId}`) : '—')], ['O que houve', 'texto'], ['Desde', 'desde', c.when], ['Ação', (x) => (x.jobId ? c.acao('reprocessar', { id: x.jobId }) : '—')]], { empty: 'Nenhuma pendência.' })),
          c.section('Assinaturas', c.filtros([['status', 'Situação', 'escolha', { opcoes: SITUACAO, nenhum: 'Todas' }]]), c.table(r.itens, colunasCliente(c)), c.proxima('cursor', r.proximoCursor)),
        ];
      },
    },
    {
      id: 'pagamentos', nome: 'Pagamentos',
      async ver(c) {
        const f = { status: c.q.status, condominioId: c.q.condominioId, de: c.q.de, ate: c.q.ate };
        const r = await c.get('GET /super/faturas', {}, { ...f, cursor: c.q.cursor });
        return [
          c.stats([['Faturas', c.num(r.totais.quantidade)], ['Total', c.money(r.totais.valorCentavos)]]),
          c.filtros([['status', 'Situação', 'escolha', { opcoes: FATURA, nenhum: 'Todas' }], ['de', 'Vence de', 'data'], ['ate', 'até', 'data'], ['condominioId', '', 'oculto']]),
          c.row(c.baixar('Baixar em planilha', 'faturas', {}, f), f.condominioId ? c.botao('Ver de todos', 'pagamentos') : ''),
          c.table(r.itens, colunasFatura(c), { empty: 'Nenhuma fatura.' }), c.proxima('cursor', r.proximoCursor),
        ];
      },
    },
    {
      id: 'fatura', nome: 'Fatura', menu: 'pagamentos', oculta: true,
      async ver(c) {
        const p = { id: c.id };
        const x = await c.get('GET /super/faturas/:id', p);
        c.titulo(`Fatura de ${x.competencia.split('-').reverse().slice(-2).join('/')}`, x.condominioNome, [c.url('pagamentos'), 'Pagamentos']);
        const aberta = ['pendente', 'vencida'].includes(x.status);
        return [
          c.stats([['Situação', c.status(FATURA)(x.status)], ['Valor', c.money(x.valorCentavos)], ['Vencimento', c.day(x.vencimento)], ['Paga em', c.when(x.pagoEm)]]),
          c.kv([['Condomínio', c.link(x.condominioNome, `cliente/${x.condominioId}`)], ['Forma', c.label(FORMA)(x.formaPagamento)], ['Boleto', x.urlBoleto ? c.ext(x.urlBoleto, 'Abrir') : '—'], ['Última operação', x.operacao ? c.lines(c.status(JOB)(x.operacao.status), c.muted(x.operacao.ultimoErro)) : '—']]),
          x.pixCopiaECola ? c.fold('Pix copia e cola', c.pre(x.pixCopiaECola)) : '',
          c.section('Administrar', aberta ? [c.acao('reenviarFatura', p), c.acao('prorrogarFatura', p), c.acao('receberDinheiro', p), c.acao('cancelarFatura', p)] : '', x.status === 'paga' ? c.acao('estornarFatura', p) : ''),
        ];
      },
    },
    {
      id: 'operacao', nome: 'Andamento do pedido', menu: 'jobs', oculta: true,
      async ver(c) {
        const r = await c.get('GET /super/operacoes/:id', { id: c.id });
        return [c.stats([['Situação', c.status(JOB)(r.status)]]), c.kv([['O que', c.human(r.tipo.replace('.', ' '))], ['Erro', r.ultimoErro]]), ['pendente', 'executando'].includes(r.status) ? c.text('Atualize a página em alguns segundos.') : ''];
      },
    },
    {
      id: 'usuarios', nome: 'Usuários',
      async ver(c) {
        const r = await c.get('GET /super/usuarios', {}, { busca: c.q.busca, cursor: c.q.cursor });
        return [
          c.filtros([['busca', 'Buscar por nome ou e-mail']]),
          c.table(r.itens, [
            ['Pessoa', (x) => c.lines(c.bold(x.nome), c.muted(x.email), x.bloqueado && c.pill('Bloqueada', 'critical'), !x.emailConfirmado && c.pill('E-mail não confirmado', 'warning'), x.superadmin && c.pill('Administra a plataforma'))], ['Duas etapas', 'totpAtivo', c.yes], ['Condomínios', (x) => (x.vinculos.length ? c.lines(...x.vinculos.map((v) => c.join(c.link(v.condominioNome, `cliente/${v.condominioId}`), c.muted(PAPEL[v.papel] || v.papel)))) : '—')], ['Último acesso', 'ultimoAcessoEm', c.when],
            ['Ação', (x) => c.acao('acaoUsuario', { id: x.id })],
          ], { empty: 'Ninguém encontrado.' }), c.proxima('cursor', r.proximoCursor),
        ];
      },
    },
    {
      id: 'planos', nome: 'Planos e preços',
      async ver(c) {
        const r = await c.get('GET /super/planos'), v = r.vigente;
        return [
          v ? c.stats([['Preço base', c.money(v.precoBaseCentavos)], ['Por unidade', c.money(v.precoPorUnidadeCentavos)], ['Dias de teste', c.num(v.diasTeste)], ['Tolerância', `${c.num(v.diasTolerancia)} dias`]]) : c.notice('Nenhum preço configurado.', 'critical'),
          r.origem === 'ambiente' ? c.text('O preço atual vem da configuração do servidor. O primeiro que você salvar aqui passa a valer.') : '',
          r.divergentes ? c.notice(`${c.num(r.divergentes)} assinaturas têm no Asaas um valor diferente do calculado hoje.`, 'warning') : '',
          c.acao('novoPreco', {}, v || {}),
          c.section('Histórico', c.table(r.historico, [['Vale desde', 'vigenteDesde', c.when], ['Preço base', 'precoBaseCentavos', c.money], ['Por unidade', 'precoPorUnidadeCentavos', c.money], ['Teste', 'diasTeste', c.num], ['Tolerância', 'diasTolerancia', c.num], ['Motivo', 'motivo'], ['Quem', 'criadoPorNome']], { empty: 'Nenhuma mudança ainda.' })),
        ];
      },
    },
    {
      id: 'comunicacao', nome: 'Comunicação',
      async ver(c) {
        const [r, m, k, l] = await Promise.all([c.get('GET /super/emails', {}, { tipo: c.q.tipo, status: c.q.status, cursor: c.q.cursor }), c.get('GET /super/emails/modelos'), c.get('GET /super/comunicados'), condominios(c)]);
        return [
          c.section('Comunicado aos síndicos', c.acao('preverComunicado', {}, {}, { condominios: l }), c.table(k.itens, [['Título', 'titulo', c.bold], ['Destinatários', 'destinatarios', c.num], ['Enviados', 'enviados', c.num], ['Falhas', 'falhas', c.num], ['Quem', 'criadoPorNome'], ['Quando', 'criadoEm', c.when]], { empty: 'Nenhum comunicado enviado.' })),
          c.section('Modelos de e-mail', c.table(m.itens, [['Modelo', (x) => c.link(x.nome, `modelo/${x.id}`)], ['Para quem', 'para']])),
          c.section('E-mails enviados', c.filtros([['tipo', 'Tipo'], ['status', 'Situação', 'escolha', { opcoes: EMAIL, nenhum: 'Todas' }]]), c.table(r.itens, colunasEmail(c), { empty: 'Nenhum e-mail.' }), c.proxima('cursor', r.proximoCursor)),
        ];
      },
    },
    {
      id: 'modelo', nome: 'Modelo de e-mail', menu: 'comunicacao', oculta: true,
      async ver(c) {
        const p = { modelo: c.id };
        const [t, h] = await Promise.all([c.get('GET /super/emails/modelos/:modelo/texto', p), c.bruto('GET /super/emails/modelos/:modelo/previa', p)]);
        c.titulo(t.assunto, 'Com dados fictícios', [c.url('comunicacao'), 'Comunicação']);
        return [c.previa(h), c.fold('Versão em texto', c.pre(t.texto)), c.acao('testarModelo', p)];
      },
    },
    {
      id: 'asaas', nome: 'Asaas',
      async ver(c) {
        const a = await c.get('GET /super/asaas');
        const teste = (t) => (t ? c.lines(t.ok ? c.pill('Ok', 'ok') : c.pill('Falhou', 'critical'), t.mensagem, c.muted(c.when(t.em)), t.eventosFaltando?.length && c.muted(`Faltam: ${t.eventosFaltando.join(', ')}`)) : 'Nunca');
        return [
          a.configurado ? '' : c.notice('A chave do Asaas não está no servidor.', 'critical'),
          a.vinculosOutroAmbiente ? c.notice(`${c.num(a.vinculosOutroAmbiente)} assinaturas foram criadas em outro ambiente e estão paradas.`, 'critical') : '',
          c.stats([['Ambiente', c.status(AMBIENTE)(a.ambiente)], ['Avisos na fila', c.num(a.eventosPendentes)], ['Falhas', c.num(a.falhas), a.falhas ? 'critical' : '']]),
          c.kv([['Último contato', c.when(a.ultimoContatoEm)], ['Último aviso recebido', c.when(a.ultimoEventoEm)], ['Avisos configurados', c.yes(a.webhookConfigurado)], ['Teste da conexão', teste(a.teste)], ['Conferência dos avisos', teste(a.webhook)], ['Pedido em andamento', a.operacao ? c.lines(c.status(JOB)(a.operacao.status), c.muted(a.operacao.ultimoErro)) : '—']]),
          c.row(c.acao('testarAsaas'), c.acao('conferirAvisos')),
        ];
      },
    },
    {
      id: 'saude', nome: 'Saúde',
      async ver(c) {
        const s = await c.get('GET /super/saude');
        return [
          c.stats([['Último backup', c.when(s.ultimoBackup), s.backupAtrasado ? 'critical' : 'ok'], ['Bancos com erro', c.num(s.conexoesComErro), s.conexoesComErro ? 'critical' : ''], ...Object.entries(s.fila).map(([k, n]) => [`Fila: ${[JOB[k]].flat()[0].toLowerCase()}`, c.num(n), k === 'morto' && n ? 'critical' : ''])]),
          c.table(s.itens, [['Parte', 'nome', c.bold], ['Situação', 'situacao', c.status(SAUDE)], ['Detalhe', 'detalhe'], ['O que fazer', 'acao'], ['Lido em', 'lidoEm', c.when]]),
          c.section('Erros por endereço', c.table(s.errosPorRota, [['Endereço', 'rota'], ['Erros', 'erros', c.num]], { empty: 'Nenhum erro.' })), c.text(`Versão ${s.versao}`),
        ];
      },
    },
    {
      id: 'jobs', nome: 'Fila de tarefas',
      async ver(c) {
        const r = await c.get('GET /super/jobs', {}, { status: c.q.status, tipo: c.q.tipo, cursor: c.q.cursor });
        return [
          c.filtros([['status', 'Situação', 'escolha', { opcoes: JOB, nenhum: 'Todas' }], ['tipo', 'Tipo']]),
          c.table(r.itens, [['Tarefa', 'tipo'], ['Situação', 'status', c.status(JOB)], ['Tentativas', 'tentativas', c.num], ['Último erro', 'ultimoErro'], ['Rodar em', 'executarEm', c.when], ['Ação', (x) => (x.status === 'morto' ? c.acao('reprocessar', { id: x.id }) : '—')]], { empty: 'Nenhuma tarefa.' }), c.proxima('cursor', r.proximoCursor),
        ];
      },
    },
    {
      id: 'suporte', nome: 'Suporte',
      async ver(c) {
        const r = await c.get('GET /super/acessos-suporte', {}, { todos: c.q.todos });
        return [
          c.text('Só o síndico concede o acesso, por 72 horas. A visita é só de leitura e cada consulta fica na auditoria do condomínio.'),
          c.filtros([['todos', 'Mostrar', 'escolha', { opcoes: { 1: 'Todos (últimos 200)' }, nenhum: 'Só os que valem agora' }]]),
          c.table(r.itens, [['Condomínio', (x) => c.link(x.condominioNome, `cliente/${x.condominioId}`)], ['Quem concedeu', 'concedidoPorNome'], ['Motivo', 'motivo'], ['Vale até', 'expiraEm', c.when], ['Uso', (x) => c.lines(`${c.num(x.usos)} leituras`, x.ultimoUsoEm && c.muted(`última em ${c.when(x.ultimoUsoEm)}`))], ['Situação', (x) => (x.revogadoEm ? c.pill('Revogado') : new Date(x.expiraEm) < new Date() ? c.pill('Terminou') : c.link('Abrir visita', `visita/${x.condominioId}/painel`))]], { empty: 'Nenhum acesso de suporte.' }),
        ];
      },
    },
    {
      id: 'auditoria', nome: 'Auditoria',
      async ver(c) {
        const f = { entidade: c.q.entidade, usuarioId: c.q.usuarioId, de: c.q.de, ate: c.q.ate };
        const r = await c.get('GET /super/auditoria', {}, { ...f, cursor: c.q.cursor });
        return [
          c.filtros([['entidade', 'Onde (ex.: usuario, assinatura_saas)'], ['usuarioId', 'Código da pessoa'], ['de', 'De', 'data'], ['ate', 'Até', 'data']]), c.row(c.baixar('Baixar em planilha', 'auditoria', {}, f)),
          c.table(r.itens, [['Quando', 'em', c.when], ['Quem', (x) => x.usuarioNome || 'Automático'], ['O que', (x) => c.human(x.acao.replace(/^\w+\./, ''))], ['Onde', 'entidade'], ['IP', 'ip'], ['Detalhe', (x) => (x.antes || x.depois ? c.fold('Ver', c.pre({ antes: x.antes, depois: x.depois })) : '—')]], { empty: 'Nada encontrado.' }), c.proxima('cursor', r.proximoCursor),
        ];
      },
    },
    {
      id: 'administradores', nome: 'Administradores',
      async ver(c) {
        const [r, a] = await Promise.all([c.get('GET /super/administradores'), c.get('GET /super/alertas')]);
        return [
          c.table(r.itens, [['Pessoa', (x) => c.lines(c.bold(x.nome), c.muted(x.email), x.euMesmo && c.muted('o painel age em nome desta pessoa'))], ['Duas etapas', (x) => (x.totpAtivo ? c.pill('Ligada', 'ok') : c.pill('Desligada', 'warning'))], ['Último acesso', 'ultimoAcessoEm', c.when], ['Ação', (x) => (x.euMesmo ? '—' : c.acao('removerAdmin', { id: x.id }))]]),
          c.acao('novoAdmin'),
          c.section('Alertas por e-mail', c.table(a.categorias, [['Alerta', 'nome'], ['Ligado', (x) => (x.ativa ? c.pill('Sim', 'ok') : c.pill('Não'))], ['Essencial', 'critica', c.yes]]), c.acao('salvarAlertas', {}, { desligadas: a.categorias.filter((x) => !x.ativa).map((x) => x.id) }, { categorias: a.categorias.filter((x) => !x.critica) })),
        ];
      },
    },
  ],
  acoes: {
    criarCliente: { chamada: 'POST /super/condominios', rotulo: 'Novo condomínio', botao: 'Cadastrar e convidar', sensivel: true, feito: 'Condomínio cadastrado. O síndico recebe o convite por e-mail.', depois: (r) => `cliente/${r.id}`, campos: [...cadastro, ['diaVencimento', 'Dia do vencimento das taxas (1 a 28)', 'int', { req: true, padrao: 10 }], ['sindico.nome', 'Nome do síndico', 'texto', { req: true, max: 120 }], ['sindico.email', 'E-mail do síndico', 'email', { req: true }], motivo, chave], corpo: lerCadastro },
    editarCliente: { chamada: 'PATCH /super/condominios/:id', rotulo: 'Editar cadastro', campos: [...cadastro, motivo], corpo: lerCadastro },
    anotar: { chamada: 'POST /super/condominios/:id/notas', rotulo: 'Anotar', campos: [['texto', 'Anotação (só a equipe vê)', 'area', { req: true, max: 2000 }]] },
    liberar: { chamada: 'POST /super/condominios/:id/acesso', rotulo: 'Liberar acesso', sensivel: true, feito: 'Acesso liberado.', aviso: 'Vale mesmo sem pagamento.', campos: [['ate', 'Até quando', 'data', { nulo: true, dica: 'Vazio é sem prazo.' }], motivo], corpo: (b) => ({ ...b, acao: 'liberar' }) },
    bloquear: { chamada: 'POST /super/condominios/:id/acesso', rotulo: 'Bloquear acesso', perigo: true, sensivel: true, feito: 'Acesso bloqueado.', aviso: 'O condomínio só consegue consultar, mesmo com o pagamento em dia.', campos: [motivo], corpo: (b) => ({ ...b, acao: 'bloquear' }) },
    regraNormal: { chamada: 'POST /super/condominios/:id/acesso', rotulo: 'Voltar à regra normal', sensivel: true, feito: 'Voltou à regra normal.', campos: [motivo], corpo: (b) => ({ ...b, acao: 'regra_normal' }) },
    piloto: { chamada: 'PATCH /super/condominios/:id/piloto', rotulo: 'Dar ou prorrogar teste', sensivel: true, campos: [['pilotoAte', 'Teste até', 'data', { nulo: true, dica: 'Vazio é sem prazo.' }], motivo] },
    situacao: { chamada: 'PATCH /super/condominios/:id/status', rotulo: 'Mudar situação da assinatura', perigo: true, sensivel: true, aviso: 'Cancelada também cancela a cobrança no Asaas.', campos: [['status', 'Situação', 'escolha', { req: true, opcoes: SITUACAO }], motivo] },
    criarAssinatura: { chamada: 'POST /super/condominios/:id/assinatura', rotulo: 'Criar assinatura no Asaas', perigo: true, sensivel: true, feito: 'Pedido enviado.', aviso: 'Começa a cobrar o condomínio de verdade.', mostrar: operacao, campos: [['formaPagamento', 'Forma de pagamento', 'escolha', { req: true, opcoes: FORMA }], motivo, chave] },
    mudarAssinatura: { chamada: 'POST /super/condominios/:id/assinatura/alterar', rotulo: 'Mudar pagamento ou vencimento', sensivel: true, feito: 'Pedido enviado.', aviso: 'Preencha pelo menos um dos dois.', mostrar: operacao, campos: [['formaPagamento', 'Forma de pagamento', 'escolha', { opcoes: FORMA, nenhum: 'Não mudar' }], ['proximoVencimento', 'Próximo vencimento', 'data'], motivo, chave] },
    sincronizar: { chamada: 'POST /super/condominios/:id/assinatura/sincronizar', rotulo: 'Consultar o Asaas agora', semCorpo: true, feito: 'Consulta pedida.', mostrar: operacao },
    precoCliente: { chamada: 'POST /super/condominios/:id/precos', rotulo: 'Dar preço próprio ou desconto', sensivel: true, aviso: 'Preencha só um: valor fixo ou desconto.', campos: [['valorMensalCentavos', 'Valor fixo por mês (R$)', 'centavos'], ['descontoPercentual', 'Desconto (%)', 'int'], ['validoAte', 'Vale até', 'data', { nulo: true, dica: 'Vazio é sem prazo.' }], motivo] },
    encerrarPreco: { chamada: 'POST /super/condominios/:id/precos/:precoId/revogar', rotulo: 'Encerrar', perigo: true, sensivel: true, feito: 'Preço próprio encerrado.', campos: [motivo] },
    reprocessar: { chamada: 'POST /super/jobs/:id/reprocessar', rotulo: 'Tentar de novo', perigo: true, sensivel: true, semCorpo: true, feito: 'De volta à fila.' },
    reenviarFatura: { chamada: 'POST /super/faturas/:id/acao', rotulo: 'Reenviar por e-mail', sensivel: true, feito: 'Reenvio pedido.', mostrar: operacao, campos: [motivo, chave], corpo: (b) => ({ ...b, acao: 'reenviar_email' }) },
    prorrogarFatura: { chamada: 'POST /super/faturas/:id/acao', rotulo: 'Prorrogar', sensivel: true, feito: 'Prorrogação pedida.', mostrar: operacao, campos: [['vencimento', 'Novo vencimento', 'data', { req: true }], motivo, chave], corpo: (b) => ({ ...b, acao: 'prorrogar' }) },
    receberDinheiro: { chamada: 'POST /super/faturas/:id/acao', rotulo: 'Recebi em dinheiro', perigo: true, sensivel: true, feito: 'Recebimento pedido.', mostrar: operacao, campos: [['pagoEm', 'Recebido em', 'data', { req: true }], motivo, chave], corpo: (b) => ({ ...b, acao: 'receber_dinheiro' }) },
    cancelarFatura: { chamada: 'POST /super/faturas/:id/acao', rotulo: 'Cancelar', perigo: true, sensivel: true, feito: 'Cancelamento pedido.', mostrar: operacao, campos: [motivo, chave], corpo: (b) => ({ ...b, acao: 'cancelar' }) },
    estornarFatura: { chamada: 'POST /super/faturas/:id/acao', rotulo: 'Estornar', perigo: true, sensivel: true, feito: 'Estorno pedido.', aviso: 'Devolve o dinheiro ao condomínio.', mostrar: operacao, campos: [motivo, chave], corpo: (b) => ({ ...b, acao: 'estornar' }) },
    acaoUsuario: { chamada: 'POST /super/usuarios/:id/acao', rotulo: 'Administrar', perigo: true, sensivel: true, campos: [['acao', 'O que fazer', 'escolha', { req: true, opcoes: { reenviar_confirmacao: 'Reenviar confirmação de e-mail', enviar_recuperacao: 'Enviar link de nova senha', encerrar_sessoes: 'Encerrar sessões', bloquear: 'Bloquear', desbloquear: 'Desbloquear' } }], motivo] },
    novoPreco: { chamada: 'POST /super/planos', rotulo: 'Mudar preço e prazos', sensivel: true, aviso: 'Só vale para frente. Não muda assinaturas que já existem.', campos: [['precoBaseCentavos', 'Preço base por mês (R$)', 'centavos', { req: true }], ['precoPorUnidadeCentavos', 'Por unidade (R$)', 'centavos', { req: true }], ['diasTeste', 'Dias de teste', 'int', { req: true }], ['diasTolerancia', 'Dias de tolerância (até 15)', 'int', { req: true }], ['vigenteDesde', 'Vale a partir de', 'hora', { dica: 'Vazio vale já.' }], motivo] },
    preverComunicado: {
      chamada: 'POST /super/comunicados/previa', rotulo: 'Escrever comunicado', botao: 'Ver prévia', feito: 'Confira a prévia. Nada foi enviado ainda.', corpo: publico,
      campos: [['titulo', 'Título', 'texto', { req: true, max: 120, largo: true }], ['texto', 'Mensagem', 'area', { req: true, max: 4000, linhas: 8 }], ['tipo', 'Para quem', 'escolha', { req: true, opcoes: { todos: 'Todos os condomínios', situacao: 'Pela situação da assinatura', escolhidos: 'Só os marcados' } }], ['status', 'Situações', 'varios', { opcoes: SITUACAO }], ['condominioIds', 'Condomínios', 'varios', { opcoes: (d) => d.condominios.map((x) => [x.id, x.nomeFantasia]) }]],
      mostrar: (r, ui, { corpo, acao }) => ui.card(ui.kv([['Vai para', ui.plural(r.destinatarios, 'síndico', 'síndicos')], ['Assunto', r.assunto]]), ui.pre(r.texto), r.destinatarios ? acao('enviarComunicado', {}, { dados: JSON.stringify(corpo), destinatariosConfirmados: r.destinatarios }, {}, { aberto: true, semTitulo: true }) : ui.notice('Ninguém receberia este comunicado.', 'warning')),
    },
    enviarComunicado: { chamada: 'POST /super/comunicados', rotulo: 'Enviar comunicado', botao: 'Enviar agora', perigo: true, sensivel: true, feito: 'Comunicado na fila de envio.', campos: [['dados', '', 'oculto'], ['destinatariosConfirmados', '', 'oculto'], chave], corpo: (b) => ({ ...JSON.parse(b.dados), destinatariosConfirmados: Number(b.destinatariosConfirmados), chave: b.chave }) },
    testarModelo: { chamada: 'POST /super/emails/modelos/:modelo/teste', rotulo: 'Enviar um teste', semCorpo: true, feito: 'Teste enviado ao e-mail do administrador do Kondify.' },
    testarAsaas: { chamada: 'POST /super/asaas/testar', rotulo: 'Testar conexão', semCorpo: true, feito: 'Teste pedido.', mostrar: operacao },
    conferirAvisos: { chamada: 'POST /super/asaas/verificar-webhook', rotulo: 'Conferir avisos', semCorpo: true, feito: 'Conferência pedida.', mostrar: operacao },
    novoAdmin: { chamada: 'POST /super/administradores', rotulo: 'Novo administrador', perigo: true, sensivel: true, aviso: 'A pessoa precisa já ter conta com e-mail confirmado. Ela passa a ver e mudar tudo.', campos: [['email', 'E-mail', 'email', { req: true }], motivo] },
    removerAdmin: { chamada: 'POST /super/administradores/:id/remover', rotulo: 'Remover', perigo: true, sensivel: true, feito: 'Administrador removido.', campos: [motivo] },
    salvarAlertas: { chamada: 'PUT /super/alertas', rotulo: 'Escolher alertas', campos: [['desligadas', 'Não avisar sobre', 'varios', { opcoes: (d) => d.categorias.map((x) => [x.id, x.nome]) }]] },
  },
  arquivos: { clientes: { chamada: 'GET /super/condominios/csv', ler: csv }, faturas: { chamada: 'GET /super/faturas/csv', ler: csv }, auditoria: { chamada: 'GET /super/auditoria/csv', ler: csv } },
};
