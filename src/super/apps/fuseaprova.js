const { randomUUID, randomInt } = require('crypto');

const PEDIDO = { pendente: ['Pendente', 'warning'], pago: ['Pago', 'ok'], vencido: 'Vencido', estornado: ['Estornado', 'critical'] };
const METODO = { asaas: 'Asaas', manual: 'Manual' };
const PRODUTO = { concurso: 'Preparatório', apostilas: 'Apostilas em PDF', apostila_online: 'Apostila online', apostila_simulados_10: '10 simulados', apostila_simulados_20: '20 simulados', apostila_simulados_30: '30 simulados', apostila_intensivo: 'Intensivão', apostila_combo: 'Combo reta final' };
const VENDIDOS_APOSTILA = Object.fromEntries(Object.entries(PRODUTO).filter(([k]) => k.startsWith('apostila_')));
const PAPEL = { aluno: 'Aluno', admin: 'Equipe de conteúdo', superadmin: 'Super-admin' };
const FORMA = { transferencia: 'Transferência', dinheiro: 'Dinheiro', pix_direto: 'Pix direto', outro: 'Outro' };
const CANAL = { email: 'E-mail', push: 'Notificação no celular' };
const SEGMENTO = { todos: 'Todos os alunos', pagos: 'Quem pagou', inativos: 'Quem parou de estudar', sem_pagamento: 'Quem não pagou' };
const ENVIO = { na_fila: 'Na fila', enviando: ['Enviando', 'warning'], concluida: ['Concluída', 'ok'], cancelada: 'Cancelada', pausada: ['Pausada', 'critical'] };
const INDICADOR = { ok: ['Ok', 'ok'], atencao: ['Atenção', 'warning'], falhou: ['Falhou', 'critical'], nao_testado: 'Não testado', nao_configurado: 'Não configurado', atrasado: ['Atrasado', 'warning'], nunca_rodou: 'Nunca rodou' };
const CONCURSO = { aguardando_edital: 'Aguardando edital', edital_publicado: ['Edital publicado', 'ok'], prova_realizada: 'Prova realizada', homologado: 'Homologado' };
const VENDA = { em_preparacao: 'Em preparação', vendendo: ['Vendendo', 'ok'], vendas_encerradas: 'Vendas encerradas' };
const AREA = { administrativo: 'Administrativo', saude_medio: 'Saúde (médio)', saude_superior: 'Saúde (superior)', educacao: 'Educação', operacional: 'Operacional', servicos_gerais: 'Serviços gerais', social_juridico: 'Social e jurídico' };
const ESCOLARIDADE = { fundamental: 'Fundamental', medio: 'Médio', tecnico: 'Técnico', superior: 'Superior' };
const DISCIPLINA = { portugues: 'Português', matematica: 'Matemática', gerais: 'Conhecimentos gerais', especificos: 'Específicos' };
const QUESTAO = { rascunho: 'Rascunho', revisao: ['Em revisão', 'warning'], publicada: ['Publicada', 'ok'], anulada: 'Anulada', retirada: ['Retirada', 'critical'] };
const ORIGEM = { fau_real: 'Prova real', autoral: 'Autoral' };
const PROVA = { ativa: ['Ativa', 'ok'], retirada: ['Retirada', 'critical'], quarentena: ['Quarentena', 'warning'] };
const CERTAME = { aberto: 'Aberto', andamento: 'Em andamento', encerrado: 'Encerrado' };
const LICAO = { normal: 'Normal', bau: 'Baú', desafio: 'Desafio' };
const IMPORTACAO = { baixado: 'Baixado', extraido: 'Extraído', confrontado: 'Confrontado', concluido: ['Concluído', 'ok'], erro: ['Erro', 'critical'] };
const TIPO_AVISO = { gabarito_errado: 'Gabarito errado', enunciado_com_erro: 'Enunciado com erro', explicacao_confusa: 'Explicação confusa', outro: 'Outro' };
const AVISO = { aberto: ['Aberto', 'warning'], resolvido: ['Resolvido', 'ok'], descartado: 'Descartado' };
const RADAR = { novo: ['Novo', 'warning'], na_fila: 'Na fila', aberto_no_app: ['Aberto no app', 'ok'], descartado: 'Descartado' };
const COLETA = { ok: ['Ok', 'ok'], erro: ['Erro', 'critical'], bloqueada: ['Bloqueada', 'warning'] };
const ORIGEM_CHAVE = { painel: 'Salva no painel', ambiente: 'Do servidor', nenhuma: ['Nenhuma', 'critical'] };
const GRUPO_IA = { cupons: 'Cupons', alunos: 'Alunos e acesso', comunicacao: 'Comunicação', precos: 'Preços', conteudo: 'Conteúdo', configuracoes: 'Configurações' };
const ALUNO_APOSTILA = { pago: ['Pago', 'ok'], teste: 'Conta de teste', pix_pendente: ['Pix pendente', 'warning'], sem_pagamento: 'Sem pagamento', estornado: ['Estornado', 'critical'] };
const AMBIENTE = { sandbox: ['Teste', 'warning'], producao: ['Produção', 'ok'], outro: 'Outro' };
const SIM_NAO = { true: 'Sim', false: 'Não' };
const LETRAS = ['A', 'B', 'C', 'D', 'E'];

const motivo = ['motivo', 'Motivo', 'texto', { req: true, max: 500, largo: true, dica: 'Pelo menos 5 letras. Fica no histórico do Fuse Aprova.' }];
const motivoCurto = ['motivo', 'Motivo', 'texto', { req: true, max: 300, largo: true }];
const recado = (r, ui) => ui.notice(r.mensagem, 'ok');
const csv = (r) => ({ name: r.nomeArquivo, type: 'text/csv; charset=utf-8', body: r.conteudo });
const opcoes = (chave) => (d) => (d[chave] || []).map((x) => [x.id, x.nome]);
const concursoSel = (extra = {}) => ['concursoId', 'Concurso', 'escolha', { opcoes: opcoes('concursos'), ...extra }];
const deLinks = (l) => (l || []).map((x) => `${x.titulo} | ${x.url}`);
const paraLinks = (l) => (l || []).map((x) => { const i = x.lastIndexOf('|'); if (i < 1) throw new Error('Cada link vai em uma linha, assim: Título | https://endereço'); return { titulo: x.slice(0, i).trim(), url: x.slice(i + 1).trim() }; });
const campoLinks = ['links', 'Links oficiais, um por linha', 'linhas', { vazio: true, ex: 'Edital | https://...' }];
const comLinks = (b) => (b.links ? { ...b, links: paraLinks(b.links) } : b);
const dia30 = () => { const h = (n) => new Date(Date.now() - 3 * 3600_000 - n * 864e5).toISOString().slice(0, 10); return { de: h(29), ate: h(0) }; };

// Sorteio: 1 chance por comentário que marca 3 perfis novos; o mesmo cálculo da tela do Fuse Aprova.
const RUIDO = /^(responder|reply|curtir|like|ver tradução|see translation|editado|edited|fixado|pinned|autor|author|ocultar respostas|ver respostas.*|view replies.*|\d+\s*(s|sem|w|d|h|min|m|a|y)|\d+\s+curtidas?|\d+\s+likes?|•)$/i;
function apurar(bruto, promotor = 'fuseaprova') {
  const lidos = [];
  for (const crua of bruto.split(/\r?\n/)) {
    const linha = crua.trim();
    if (!linha || RUIDO.test(linha)) continue;
    const junto = /^@?([a-z0-9._]{1,30}):\s*(.+)$/i.exec(linha), so = /^([a-z0-9._]{1,30})$/i.exec(linha);
    if (junto) lidos.push({ usuario: junto[1].toLowerCase(), texto: junto[2] });
    else if (so) lidos.push({ usuario: so[1].toLowerCase(), texto: '' });
    else if (lidos.length) lidos.at(-1).texto = `${lidos.at(-1).texto} ${linha}`.trim();
  }
  const por = new Map();
  for (const x of lidos) {
    if (!x.texto || x.usuario === promotor) continue;
    const p = por.get(x.usuario) || { usuario: x.usuario, chances: 0, marcados: [] };
    por.set(x.usuario, p);
    const novos = [...new Set([...x.texto.matchAll(/@([a-z0-9._]{1,30})/gi)].map((m) => m[1].toLowerCase().replace(/\.$/, '')))].filter((m) => m !== x.usuario && m !== promotor && !p.marcados.includes(m));
    if (novos.length >= 3) { p.chances += 1; p.marcados.push(...novos); }
  }
  return [...por.values()];
}
function sortear(lista, n = 3) {
  const urna = lista.flatMap((p) => Array(p.chances).fill(p.usuario)), ganhadores = [];
  while (ganhadores.length < n) {
    const resto = urna.filter((u) => !ganhadores.includes(u));
    if (!resto.length) break;
    ganhadores.push(resto[randomInt(resto.length)]);
  }
  if (!ganhadores.length) throw new Error('Ninguém com chance no sorteio. Marque quem repostou.');
  return ganhadores;
}
const sorteado = (g, teste) => ({ usuarios: g.join(','), motivo: `${teste ? 'TESTE' : 'Sorteio'}: ${g.map((u, i) => `${i + 1}º @${u}`).join(', ')}` });
const podio = (r, ui, { corpo }) => { const nomes = Object.fromEntries(r.itens.map((p) => [p.usuario.toLowerCase(), p.nome])); return ui.card(ui.bold(corpo.motivo.startsWith('TESTE') ? 'Teste, não vale' : 'Ganhadores'), ui.table(corpo.usuarios.split(','), [['Lugar', (u) => `${corpo.usuarios.split(',').indexOf(u) + 1}º`], ['Perfil', (u) => `@${u}`], ['Nome', (u) => nomes[u]]])); };

const camposConcurso = [
  ['nome', 'Nome', 'texto', { req: true }], ['slug', 'Endereço (letras minúsculas e hífen)', 'texto', { req: true }], ['banca', 'Banca', 'texto', { req: true }], ['orgao', 'Órgão', 'texto', { req: true }], ['municipio', 'Município', 'texto', { req: true }], ['uf', 'Estado (sigla)', 'texto', { req: true, max: 2 }], ['ano', 'Ano', 'int', { req: true }], ['dataProva', 'Data da prova', 'data', { nulo: true }], campoLinks,
];
const camposConcursoTudo = [
  ...camposConcurso, ['status', 'Situação', 'escolha', { req: true, opcoes: CONCURSO, padrao: 'aguardando_edital' }], ['venda', 'Venda', 'escolha', { req: true, opcoes: VENDA, padrao: 'em_preparacao' }],
  ['homologadoEm', 'Homologado em', 'data', { nulo: true, dica: 'Encerra o acesso pago no fim desse dia.' }], ['intensivoInicio', 'Início do intensivão', 'data', { nulo: true, dica: 'Vazio: 30 dias antes da prova.' }], ['intensivoLigado', 'Intensivão ligado', 'sim', { padrao: true }],
  ['brasao', 'Arquivo do brasão', 'texto', { nulo: true, ex: 'palmital-pr.png' }], ['ativo', 'Concurso ativo', 'sim'],
];
const camposDistribuicao = [
  ...Object.entries(DISCIPLINA).map(([k, l]) => [`distribuicao.${k}`, `Questões de ${l.toLowerCase()}`, 'int', { req: true, padrao: k === 'especificos' ? 25 : 5 }]), ['distribuicao.pesos', 'Pesos por matéria (só se o edital mudar o padrão)', 'json', { linhas: 2 }],
];
const camposCargo = [
  ['nome', 'Nome do cargo', 'texto', { req: true }], ['area', 'Área', 'escolha', { req: true, opcoes: AREA }], ['escolaridade', 'Escolaridade', 'escolha', { opcoes: ESCOLARIDADE, nulo: true }], ['vagas', 'Vagas', 'int', { nulo: true }], ...camposDistribuicao, ['conteudoProgramatico', 'Conteúdo programático', 'area', { nulo: true, linhas: 6 }],
];
const camposProva = [
  ['orgao', 'Órgão', 'texto', { req: true }], ['banca', 'Banca', 'texto', { req: true, padrao: 'FAU-Unicentro' }], ['nome', 'Nome', 'texto', { nulo: true }], ['tipo', 'Tipo', 'texto', { nulo: true }], ['municipio', 'Município', 'texto', { nulo: true }], ['uf', 'Estado (sigla)', 'texto', { nulo: true, max: 2 }], ['ano', 'Ano', 'int', { nulo: true }], ['dataProva', 'Data da prova', 'data', { nulo: true }], ['cargo', 'Cargo', 'texto', { nulo: true }], ['nivel', 'Nível', 'texto', { nulo: true }],
  ['urlPagina', 'Página', 'url', { nulo: true }], ['urlCaderno', 'Caderno', 'url', { nulo: true }], ['urlGabarito', 'Gabarito', 'url', { nulo: true }], ['urlRecursos', 'Recursos', 'url', { nulo: true }], ['slugFau', 'Endereço na FAU', 'texto', { nulo: true }], ['status', 'Situação', 'escolha', { req: true, opcoes: PROVA, padrao: 'ativa' }], ['situacaoCertame', 'Andamento do concurso', 'escolha', { opcoes: CERTAME, nulo: true }], ['relevanciaPalmital', 'Relevante para Palmital', 'sim'],
];
const camposQuestao = [
  ['origem', 'Origem', 'escolha', { req: true, opcoes: ORIGEM, padrao: 'autoral' }], ['provaOrigemId', 'Código da prova de origem', 'texto', { nulo: true, dica: 'Só para questão de prova real. O código está na tela da prova.' }], ['numeroOrigem', 'Número na prova', 'int', { nulo: true }],
  ['assuntoId', 'Assunto', 'escolha', { req: true, opcoes: (d) => (d.assuntos || []).map((x) => [x.id, x.rotulo]) }], ['areas', 'Áreas', 'varios', { opcoes: AREA }], ['dificuldade', 'Dificuldade', 'escolha', { req: true, numero: true, padrao: 2, opcoes: { 1: 'Fácil', 2: 'Média', 3: 'Difícil' } }],
  ['textoApoio', 'Texto de apoio', 'area', { nulo: true, linhas: 5 }], ['enunciado', 'Enunciado', 'area', { req: true, linhas: 6 }], ...LETRAS.map((l, i) => [`alt.${l}`, `Alternativa ${l}`, 'area', { req: i < 2, linhas: 2 }]), ['gabarito', 'Resposta certa', 'escolha', { req: true, opcoes: LETRAS }],
  ['dica', 'Pista', 'area', { nulo: true }], ['explicacao', 'Explicação', 'area', { nulo: true, linhas: 5 }], ['dicaBolso', 'Dica de bolso', 'area', { nulo: true }],
  ['aula.titulo', 'Mini-aula: título', 'texto', { max: 160 }], ['aula.texto', 'Mini-aula: texto', 'area', { max: 2000, linhas: 5 }], ['aula.exemplos', 'Mini-aula: exemplos, um por linha', 'linhas', { vazio: true }], ['aula.macete', 'Mini-aula: macete', 'texto', { max: 400 }], ['aula.atencao', 'Mini-aula: atenção', 'texto', { max: 400 }],
  ['status', 'Situação', 'escolha', { req: true, opcoes: QUESTAO, padrao: 'rascunho' }], ['anuladaMotivo', 'Motivo, se anulada', 'texto', { nulo: true }], ['revisada', 'Eu revisei esta questão', 'sim'],
];
const lerQuestao = ({ alt = {}, assuntoId, aula, ...b }) => {
  const [assunto, disciplinaId] = assuntoId.split(' ');
  return { ...b, assuntoId: assunto, disciplinaId, alternativas: LETRAS.filter((l) => alt[l]).map((letra) => ({ letra, texto: alt[letra] })), aula: aula.titulo || aula.texto ? aula : null };
};
const dica = [['dicaTitulo', 'Dica: título', 'texto', { nulo: true }], ['dicaTexto', 'Dica: texto', 'area', { nulo: true }], ['dicaExemplo', 'Dica: exemplo', 'area', { nulo: true }]];
const camposAssunto = [['disciplinaId', 'Disciplina', 'escolha', { req: true, opcoes: opcoes('disciplinas') }], ['nome', 'Nome', 'texto', { req: true }], ['slug', 'Endereço (letras minúsculas e hífen)', 'texto', { req: true }], ...dica];
const camposUnidade = [['titulo', 'Título', 'texto', { req: true }], ['disciplinaId', 'Disciplina', 'escolha', { req: true, opcoes: opcoes('disciplinas') }], ['area', 'Área', 'escolha', { opcoes: AREA, nulo: true, nenhum: 'Comum a todas' }], ['ordem', 'Ordem', 'int', { req: true, padrao: (d) => d.proxima ?? 1 }]];
const camposSecao = [['titulo', 'Título', 'texto', { req: true }], ['assuntoId', 'Assunto', 'escolha', { req: true, opcoes: opcoes('assuntos') }], ['ordem', 'Ordem', 'int', { req: true, padrao: (d) => d.proxima ?? 1 }], ['noEdital', 'Está no edital', 'escolha', { opcoes: SIM_NAO, nulo: true, nenhum: 'Não informado' }]];
const camposLicao = [['tipo', 'Tipo', 'escolha', { req: true, opcoes: LICAO, padrao: 'normal' }], ['tamanho', 'Questões', 'escolha', { req: true, numero: true, opcoes: { 5: '5', 10: '10' }, padrao: 5, dica: 'O desafio tem 10.' }], ['ordem', 'Ordem', 'int', { req: true, padrao: (d) => d.proxima ?? 1 }], ['titulo', 'Título', 'texto', { nulo: true }], ...dica];

const camposManual = [
  ['recebidoEm', 'Recebido em', 'data', { req: true }], ['forma', 'Como pagou', 'escolha', { req: true, opcoes: FORMA }], ['observacao', 'Observação', 'texto', { req: true, max: 500, largo: true, dica: 'Pelo menos 5 letras.' }], ['referencia', 'Referência', 'texto', { max: 120 }], ['comprovante', 'Comprovante (código do arquivo enviado)', 'texto'],
  ['acaoAsaas', 'Se houver Pix aberto no Asaas', 'escolha', { req: true, padrao: 'receber_em_dinheiro', opcoes: { receber_em_dinheiro: 'Marcar como recebido em dinheiro', cancelar: 'Cancelar a cobrança' } }],
];
const arquivoComprovante = ['arquivo', 'Comprovante (imagem ou PDF, até 4 MB)', 'arquivo', { req: true, aceita: 'image/png,image/jpeg,image/webp,application/pdf' }];
const camposCupom = [
  ['codigo', 'Código', 'texto', { req: true, max: 40 }], ['descricao', 'Descrição', 'texto', { vazio: true, max: 200 }], ['tipo', 'Tipo', 'escolha', { req: true, opcoes: { percentual: 'Porcentagem', fixo: 'Valor em reais' } }], ['valor', 'Desconto (em % ou em R$)', 'dec', { req: true }], ['valorCartao', 'Desconto no cartão, se for outro', 'dec', { nulo: true }],
  ['validoDe', 'Vale a partir de', 'hora', { nulo: true }], ['validoAte', 'Vale até', 'hora', { nulo: true }], ['limiteUsos', 'Limite de usos', 'int', { nulo: true }], concursoSel({ nulo: true, nenhum: 'Qualquer concurso' }), ['umPorAluno', 'Uma vez por aluno', 'sim'], ['valePix', 'Vale no Pix', 'sim', { padrao: true }], ['valeCartao', 'Vale no cartão', 'sim', { padrao: true }], ['ativo', 'Ativo', 'sim', { padrao: true }], ['emails', 'Só para estes e-mails', 'lista', { nulo: true }], motivo,
];
const lerCupom = (b) => (b.tipo === 'fixo' ? { ...b, valor: Math.round(b.valor * 100), valorCartao: b.valorCartao === null ? null : Math.round(b.valorCartao * 100) } : b);
const verCupom = (x) => (x.tipo === 'fixo' ? { ...x, valor: x.valor / 100, valorCartao: x.valorCartao === null ? null : x.valorCartao / 100 } : x);
const camposComunicacao = [
  ['canal', 'Por onde', 'escolha', { req: true, opcoes: CANAL }], ['segmento', 'Para quem', 'escolha', { req: true, opcoes: SEGMENTO }], ['diasInativo', 'Parado há quantos dias', 'int', { dica: 'Só para quem parou de estudar.' }], ['assunto', 'Assunto', 'texto', { req: true, max: 120, largo: true }], ['mensagem', 'Mensagem', 'area', { req: true, max: 4000, linhas: 8 }], ['link', 'Tela que abre no botão', 'texto', { ex: '/aprender' }],
];
const camposPreco = [['precoCentavos', 'Primeiro concurso', 'centavos', { req: true }], ['precoAdicionalCentavos', 'Cada concurso a mais', 'centavos', { req: true }], ['precoDeCentavos', 'Preço riscado', 'centavos', { nulo: true }], motivo];
const camposPrecoConcurso = [['precoCentavos', 'Preço cheio', 'centavos', { nulo: true, dica: 'Vazio: vale o preço geral.' }], ['precoDeCentavos', 'Preço riscado', 'centavos', { nulo: true }], ['promoCentavos', 'Preço da promoção', 'centavos', { nulo: true }], ['promoAte', 'Promoção até', 'data', { nulo: true }], motivo];
// O edital é salvo inteiro: cada formulário leva o que já existe e troca só a sua parte.
const base = ['base', '', 'oculto'];
const comBase = (b, troca) => { const { base: s, ...resto } = b; const e = JSON.parse(s); return troca(e, resto); };

const colunasPedido = (c, dono = true) => [
  ['Pedido', (x) => c.link(c.when(x.criadoEm), `pagamento/${x.id}`)], ...(dono ? [['Aluno', (x) => c.lines(c.link(x.usuario.nome, `usuario/${x.usuario.id}`), c.muted(x.usuario.email))]] : []), ['O que', (x) => c.lines(c.label(PRODUTO)(x.produto), c.muted(x.concurso?.nome))], ['Valor', (x) => c.lines(c.money(x.valorCentavos), x.cupomCodigo && c.muted(`cupom ${x.cupomCodigo}`))],
  ['Situação', 'status', c.status(PEDIDO)], ['Forma', 'metodo', c.label(METODO)], ['Pago em', 'pagoEm', c.when], ['Acesso', (x) => (x.concursoLiberado ? c.pill('Liberado', 'ok') : '—')],
];
const colunasAuditoria = (c) => [['Quando', 'criadoEm', c.when], ['Quem', (x) => x.admin?.nome], ['O que', (x) => c.lines(c.human(x.acao.replace('.', ': ')), c.muted(x.alvo))], ['Motivo', 'motivo'], ['Detalhes', (x) => (x.antes || x.depois || x.detalhes ? c.fold('Ver', c.auto({ antes: x.antes, depois: x.depois, detalhes: x.detalhes })) : '—')], ['De onde', 'ip']];
const colunasWebhook = (c) => [['Recebido', 'recebidoEm', c.when], ['Evento', (x) => c.lines(x.evento, c.muted(x.paymentId))], ['Pedido', (x) => (x.pedidoId ? c.link('Abrir', `pagamento/${x.pedidoId}`) : '—')], ['Resultado', (x) => (x.erro ? c.lines(c.pill('Erro', 'critical'), c.muted(x.erro)) : x.processadoEm ? c.lines(c.pill('Processado', 'ok'), c.muted(x.resultado)) : c.pill('Pendente', 'warning'))], ['Tentativas', 'tentativas', c.num], ['Conteúdo', (x) => c.fold('Ver', c.pre(x.corpo))], ['Ação', (x) => c.acao('reprocessar', { id: x.id })]];
const colunasPagApostila = (c) => [['Quando', 'criadoEm', c.when], ['Aluno', (x) => c.lines(c.link(x.aluno, `apostila-aluno/${x.alunoId}`), c.muted(x.email))], ['Produto', 'produto'], ['Valor', 'valorCentavos', c.money], ['Situação', (x) => (x.estornadoEm ? c.status(PEDIDO)('estornado') : x.reembolsoSolicitadoEm ? c.pill('Estorno pedido', 'warning') : c.status(PEDIDO)(x.status))], ['Forma', 'metodo', c.label(METODO)], ['Pago em', 'pagoEm', c.when],
  ['Ações', (x) => c.join(x.metodo === 'asaas' && c.acao('apostilaConciliar', { id: x.id }), x.status === 'pendente' && c.acao('apostilaCancelarPix', { id: x.id }), x.status === 'pago' && c.acao('apostilaReenviarEmail', { id: x.id }), x.status === 'pago' && c.acao('apostilaEstornar', { id: x.id }))]];
const paginar = (c, r) => c.paginas(r.pagina, Math.ceil(r.total / r.porPagina), r.total);
const pg = (c) => c.q.page;
const subir = (c, lista, i, nivel, paiId) => { if (!i) return ''; const ids = lista.map((x) => x.id); [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; return c.acao('reordenar', { nivel, paiId, ids }); };
const porOrdem = (l) => [...l].sort((a, b) => a.ordem - b.ordem);
const proxima = (l) => Math.max(0, ...l.map((x) => x.ordem)) + 1;
const assuntosDe = async (c) => (await c.get('GET /admin/assuntos')).itens;
const rotularAssuntos = (assuntos, disciplinas) => assuntos.map((x) => ({ ...x, rotulo: `${disciplinas.find((d) => d.id === x.disciplinaId)?.nome}: ${x.nome}` })).sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
const formAssuntos = async (c) => { const [a, d] = await Promise.all([assuntosDe(c), c.get('GET /admin/disciplinas')]); return { assuntos: rotularAssuntos(a, d.itens).map((x) => ({ ...x, id: `${x.id} ${x.disciplinaId}` })) }; };
const filtroPeriodo = [['de', 'De', 'data'], ['ate', 'Até', 'data']];

module.exports = {
  id: 'fuseaprova',
  raiz: '/internal',
  paginas: [
    {
      id: '', nome: 'Visão geral',
      async ver(c) {
        const f = { de: c.q.de, ate: c.q.ate, agrupamento: c.q.agrupamento, metodo: c.q.metodo, concursoId: c.q.concursoId };
        const [r, m, k] = await Promise.all([c.get('GET /super/financeiro', {}, f), c.get('GET /super/metricas'), c.get('GET /super/concursos')]);
        const t = r.totais, x = m.metricas;
        const meta = (v, alvo, menor) => (v === null ? '' : (menor ? v <= alvo : v >= alvo) ? 'ok' : 'warning');
        return [
          c.filtros([...filtroPeriodo, ['agrupamento', 'Agrupar por', 'escolha', { opcoes: { dia: 'Dia', semana: 'Semana', mes: 'Mês' }, nenhum: 'Dia' }], ['metodo', 'Forma', 'escolha', { opcoes: METODO, nenhum: 'Todas' }], ['concursoId', 'Concurso', 'escolha', { opcoes: k.itens.map((y) => [y.id, y.nome]), nenhum: 'Todos' }]]),
          c.stats([['Recebido', c.money(t.brutoCentavos), '', `${c.num(t.pagos)} pagamentos`], ['Taxas', c.money(t.taxasCentavos)], ['Estornos', c.money(t.reembolsos.centavos), '', c.num(t.reembolsos.quantidade)], ['Líquido', c.money(t.liquidoCentavos), 'ok'], ['Pelo Asaas', c.money(t.asaas.centavos), '', c.num(t.asaas.quantidade)], ['Manual', c.money(t.manual.centavos), '', c.num(t.manual.quantidade)]]),
          t.semValorLiquido ? c.notice(`${c.num(t.semValorLiquido)} pagamento(s) sem a taxa informada pelo Asaas. O líquido pode ser um pouco menor.`, 'warning') : '',
          c.section('Alunos', c.stats([['Novos', c.num(r.alunos.novos)], ['Viraram pagantes', c.pct(r.alunos.conversaoCadastroPago)], ['Com acesso', c.num(r.alunos.comAcesso)], ['Ativos no dia', c.num(r.alunos.dau)], ['Ativos na semana', c.num(r.alunos.wau)], ['Ativos no mês', c.num(r.alunos.mau)]])),
          c.section('Pix', c.stats([['Gerados', c.num(r.pix.gerados)], ['Pagos', c.num(r.pix.pagos)], ['Pendentes', c.num(r.pix.pendentes)], ['Vencidos', c.num(r.pix.expirados)], ['Cancelados', c.num(r.pix.cancelados)]])),
          c.section('Metas do produto', c.stats([['Cadastro que vira pago', c.pct(x.conversaoCadastroPago), meta(x.conversaoCadastroPago, 40), 'meta 40%'], ['Voltam após 7 dias', c.pct(x.retencaoD7), meta(x.retencaoD7, 30), 'meta 30%'], ['Lições por aluno na semana', c.num(x.licoesPorAlunoSemana), meta(x.licoesPorAlunoSemana, 5), 'meta 5'], ['Pagantes com 7 dias seguidos', c.pct(x.pagantesOfensiva7), meta(x.pagantesOfensiva7, 25), 'meta 25%'], ['Pedidos de reembolso', c.pct(x.pedidosReembolso), meta(x.pedidosReembolso, 5, true), 'meta até 5%'], ['Melhora de acerto', x.melhoraAcertoPp === null ? '—' : `${c.num(x.melhoraAcertoPp)} pontos`, meta(x.melhoraAcertoPp, 20), 'meta 20']])),
          c.section('Período', c.row(c.baixar('Baixar em planilha', 'financeiro', {}, f)), c.table([...r.serie].reverse(), [['Início', 'periodo', c.day], ['Pagos', 'pagos', c.num], ['Recebido', 'brutoCentavos', c.money], ['Taxas', 'taxasCentavos', c.money], ['Estornos', 'reembolsosCentavos', c.money], ['Líquido', 'liquidoCentavos', c.money], ['Alunos novos', 'novosAlunos', c.num]])),
          c.section('Pedidos por situação', c.table(Object.entries(r.pedidosPorStatus), [['Situação', ([s]) => c.link(c.status(PEDIDO)(s), 'pagamentos', { status: s })], ['Pedidos', ([, n]) => c.num(n)]])),
          c.text(`De ${c.day(r.de)} a ${c.day(r.ate)}. Calculado em ${c.when(r.geradoEm)}.`),
        ];
      },
    },
    {
      id: 'usuarios', nome: 'Alunos',
      async ver(c) {
        const f = Object.fromEntries(['q', 'papel', 'acesso', 'pago', 'bloqueado', 'ativoDias', 'inativoDias', 'incluirExcluidos', 'de', 'ate'].map((k) => [k, c.q[k]]));
        const r = await c.get('GET /super/usuarios', {}, { ...f, pagina: pg(c) });
        return [
          c.filtros([['q', 'Buscar por nome, e-mail ou CPF'], ['papel', 'Tipo', 'escolha', { opcoes: PAPEL, nenhum: 'Todos' }], ['acesso', 'Com acesso', 'escolha', { opcoes: SIM_NAO, nenhum: 'Tanto faz' }], ['pago', 'Pagou', 'escolha', { opcoes: SIM_NAO, nenhum: 'Tanto faz' }], ['bloqueado', 'Bloqueado', 'escolha', { opcoes: SIM_NAO, nenhum: 'Tanto faz' }], ['ativoDias', 'Estudou nos últimos (dias)', 'int'], ['inativoDias', 'Parado há (dias)', 'int'], ['incluirExcluidos', 'Mostrar excluídos', 'escolha', { opcoes: SIM_NAO }], ['de', 'Cadastro de', 'data'], ['ate', 'até', 'data']]),
          c.row(c.baixar('Baixar em planilha', 'usuarios', {}, f)),
          c.table(r.itens, [['Nome', (x) => c.lines(c.link(x.nome, `usuario/${x.id}`), c.muted(x.email))], ['Tipo', 'papel', c.label(PAPEL)], ['Situação', (x) => (x.excluidoEm ? c.pill('Excluído') : x.bloqueado ? c.pill('Bloqueado', 'critical') : x.pago ? c.pill('Pagou', 'ok') : x.acesso ? c.pill('Com acesso', 'ok') : c.pill('Sem acesso'))], ['Teste até', 'testeAte', c.when], ['Pontos', 'xpTotal', c.num], ['Dias seguidos', 'ofensiva', c.num], ['Última atividade', 'ultimaAtividadeEm', c.when], ['Cadastro', 'criadoEm', c.day]], { empty: 'Ninguém encontrado.' }),
          paginar(c, r),
        ];
      },
    },
    {
      id: 'usuario', nome: 'Aluno', menu: 'usuarios', oculta: true,
      async ver(c) {
        const p = { id: c.id };
        const [d, k] = await Promise.all([c.get('GET /super/usuarios/:id', p), c.get('GET /super/concursos')]);
        const u = d.usuario, g = d.progresso, aluno = u.papel === 'aluno', dados = { concursos: k.itens };
        c.titulo(u.nome, u.email, [c.url('usuarios'), 'Alunos']);
        return [
          u.excluidoEm ? c.notice(`Conta excluída em ${c.when(u.excluidoEm)}.`, 'warning') : u.bloqueado ? c.notice(`Bloqueado em ${c.when(u.bloqueadoEm)}. ${u.bloqueioMotivo || ''}`, 'critical') : '',
          c.stats([['Tipo', c.label(PAPEL)(u.papel)], ['Acesso', u.acesso ? 'Liberado' : 'Sem acesso', u.acesso ? 'ok' : ''], ['Pagou', c.yes(u.pago)], ['Teste até', c.when(u.testeAte)]]),
          c.kv([['CPF', u.cpfOculto], ['Celular', u.celular], ['Cargo', u.cargo], ['Área', c.label(AREA)(u.area)], ['Cadastro', c.when(u.criadoEm)], ['Última atividade', c.when(u.ultimaAtividadeEm)], ['Aceita novidades', c.yes(u.marketing)], ['Notificações', c.yes(u.notificacoes)], ['Lembrete', u.lembreteHora], ['Aceitou os termos', `${c.when(u.aceiteTermosEm)}${u.versaoTermos ? ` (versão ${u.versaoTermos})` : ''}`], ['Verificação em duas etapas', c.when(u.doisFatoresAtivadoEm)]]),
          c.section('Administrar', c.acao('editarUsuario', p, u), aluno ? [c.acao('testeLiberar', p), u.testeAte ? c.acao('testeRevogar', p) : ''] : '', aluno && !u.bloqueado ? c.acao('definirSenha', p) : '', c.acao('forcarSenha', p), u.bloqueado ? c.acao('desbloquear', p) : c.acao('bloquear', p), c.acao('mudarPapel', p, { papel: u.papel }), c.acao('exportarUsuario', p), c.acao('anonimizar', p)),
          c.section('Concursos', c.table(d.concursos, [['Concurso', (x) => c.lines(c.bold(x.nome), x.ativo && c.muted('estudando agora'))], ['Cargo', 'cargo'], ['Acesso', (x) => (x.acesso ? c.pill('Liberado', 'ok') : c.pill('Sem acesso'))], ['Desde', 'acessoEm', c.when], ['Pedido', (x) => (x.pedidoPagoId ? c.link('Abrir', `pagamento/${x.pedidoPagoId}`) : '—')], ['Ação', (x) => c.acao(x.acesso ? 'concursoRevogar' : 'concursoLiberar', { id: c.id, concursoId: x.id })]], { empty: 'Nenhum concurso.' }), aluno ? c.acao('concursoLiberarOutro', p, {}, dados) : ''),
          c.section('Pedidos', c.table(d.pedidos, colunasPedido(c, false), { empty: 'Nenhum pedido.' }), aluno ? [c.acao('comprovanteUsuario', {}, { usuarioId: c.id }, dados), c.acao('aprovarUsuario', p, {}, dados)] : ''),
          c.section('Estudo', c.stats([['Pontos', c.num(g.xpTotal)], ['Dias seguidos', c.num(g.ofensiva), '', `recorde ${c.num(g.ofensivaRecorde)}`], ['Lições', c.num(g.licoesConcluidas)], ['Questões', c.num(g.questoesFeitas), '', `${c.pct(g.precisao)} de acerto`], ['Simulados', c.num(g.simuladosEntregues)], ['Revisões pendentes', c.num(g.revisoesPendentes)], ['Gemas', c.num(g.gemas)], ['Vidas', c.num(g.vidas)], ['Divisão', c.human(g.divisao)], ['Sessões de estudo', c.num(g.sessoesEstudo)], ['Último dia', c.day(g.ultimoDiaEstudo)]]), c.table(g.dominio, [['Disciplina', 'nome'], ['Domínio', 'valor', c.pct]])),
          c.fold('Aparelhos conectados', c.table(d.sessoes, [['Aparelho', 'userAgent'], ['De onde', 'ip'], ['Entrou', 'criadoEm', c.when], ['Último uso', 'ultimoUsoEm', c.when], ['Vale até', 'expiraEm', c.when], ['Ação', (x) => c.acao('revogarSessao', { id: c.id, sessaoId: x.id })]], { empty: 'Nenhum.' }), c.table(d.push, [['Recebe notificação em', 'navegador'], ['Desde', 'criadoEm', c.when]], { empty: 'Não recebe notificações.' })),
          c.fold('Histórico', c.table(d.auditoria, colunasAuditoria(c), { empty: 'Nada ainda.' })),
        ];
      },
    },
    {
      id: 'pagamentos', nome: 'Pagamentos',
      async ver(c) {
        const f = Object.fromEntries(['q', 'status', 'metodo', 'produto', 'concursoId', 'de', 'ate'].map((k) => [k, c.q[k]]));
        const [r, k] = await Promise.all([c.get('GET /super/pagamentos', {}, { ...f, pagina: pg(c) }), c.get('GET /super/concursos')]);
        return [
          c.filtros([['q', 'Buscar por nome, e-mail, CPF ou código'], ['status', 'Situação', 'escolha', { opcoes: PEDIDO, nenhum: 'Todas' }], ['metodo', 'Forma', 'escolha', { opcoes: METODO, nenhum: 'Todas' }], ['produto', 'O que', 'escolha', { opcoes: PRODUTO, nenhum: 'Tudo' }], ['concursoId', 'Concurso', 'escolha', { opcoes: k.itens.map((x) => [x.id, x.nome]), nenhum: 'Todos' }], ...filtroPeriodo]),
          c.row(c.baixar('Baixar em planilha', 'pagamentos', {}, f)),
          c.table(r.itens, colunasPedido(c), { empty: 'Nenhum pagamento.' }), paginar(c, r),
          c.acao('conciliarLote', {}, dia30()),
        ];
      },
    },
    {
      id: 'pagamento', nome: 'Pagamento', menu: 'pagamentos', oculta: true,
      async ver(c) {
        const p = { id: c.id };
        const [d, k] = await Promise.all([c.get('GET /super/pagamentos/:id', p), c.get('GET /super/concursos')]);
        const x = d.pagamento, m = x.manual, asaas = x.metodo === 'asaas', aberto = ['pendente', 'vencido'].includes(x.status);
        c.titulo(`Pedido de ${c.day(x.criadoEm)}`, x.usuario.nome, [c.url('pagamentos'), 'Pagamentos']);
        return [
          c.stats([['Situação', c.status(PEDIDO)(x.status)], ['Valor', c.money(x.valorCentavos), '', x.descontoCentavos ? `era ${c.money(x.valorOriginalCentavos)}` : ''], ['Líquido', c.money(x.valorLiquidoCentavos)], ['Acesso', x.concursoLiberado ? 'Liberado' : 'Não liberado', x.concursoLiberado ? 'ok' : x.status === 'pago' ? 'critical' : '']]),
          c.kv([['Aluno', c.link(x.usuario.nome, `usuario/${x.usuario.id}`)], ['O que', c.label(PRODUTO)(x.produto)], ['Concurso', x.concurso?.nome], ['Forma', c.label(METODO)(x.metodo)], ['Cupom', x.cupomCodigo], ['Pago em', c.when(x.pagoEm)], ['Pix vence', c.when(x.pixExpiraEm)], ['Dentro dos 7 dias', c.yes(x.dentroDoArrependimento)], ['Estorno pedido', c.when(x.reembolsoSolicitadoEm)], ['Estornado', c.when(x.estornadoEm)], ['Conferido no Asaas', c.when(x.conciliadoEm)], ['Código no Asaas', x.asaasPaymentId]]),
          m ? c.section('Pagamento manual', c.kv([['Como pagou', c.label(FORMA)(m.forma)], ['Recebido em', c.day(m.recebidoEm)], ['Observação', m.observacao], ['Referência', m.referencia], ['Aprovado por', m.aprovadoPor?.nome], ['Comprovante', m.comprovante ? c.baixar('Baixar', 'comprovante', { nome: m.comprovante }) : '—']])) : '',
          c.section('Administrar',
            asaas ? c.acao('conciliar', p) : '', x.status === 'pago' ? [c.acao('reenviarEmail', p), x.concursoLiberado ? '' : c.acao('liberarPedido', p), x.concurso ? c.acao('transferir', p, {}, { concursos: k.itens.filter((y) => y.id !== x.concurso.id) }) : '', c.acao('estornar', p)] : '',
            aberto ? [c.acao('comprovantePedido', {}, { pedidoId: c.id }), c.acao('aprovarPedido', p)] : '', x.status === 'pendente' && asaas ? c.acao('cancelarPix', p) : ''),
          c.section('O que aconteceu', c.table(d.linhaDoTempo, [['Quando', 'em', c.when], ['O que', (y) => c.lines(c.bold(y.titulo), c.muted(y.detalhe))], ['Erro', 'erro']])),
          c.fold('Avisos do Asaas', c.table(d.webhooks, colunasWebhook(c), { empty: 'Nenhum.' })),
        ];
      },
    },
    {
      id: 'precos', nome: 'Preços e cupons',
      async ver(c) {
        const [g, k, q, l] = await Promise.all([c.get('GET /super/precos'), c.get('GET /super/concursos-precos'), c.get('GET /super/cupons'), c.get('GET /super/concursos')]);
        return [
          c.stats([['Primeiro concurso', c.money(g.valores.precoCentavos)], ['Cada um a mais', c.money(g.valores.precoAdicionalCentavos)], ['Preço riscado', c.money(g.valores.precoDeCentavos)], ['Pix à espera', c.num(g.pixPendentes)]]),
          c.acao('salvarPrecos', {}, g.valores), g.atualizadoEm ? c.text(`Última mudança em ${c.when(g.atualizadoEm)}${g.atualizadoPor ? `, por ${g.atualizadoPor.nome}` : ''}.`) : '',
          c.section('Preço de cada concurso', c.table(k.itens, [['Concurso', (x) => c.link(x.nome, `preco/${x.slug}`)], ['Venda', 'venda', c.status(VENDA)], ['Cobra agora', (x) => c.money(x.vigente.centavos)], ['Preço próprio', (x) => (x.precoCentavos === null ? 'Geral' : c.money(x.precoCentavos))], ['Promoção', (x) => (x.promoCentavos === null ? '—' : `${c.money(x.promoCentavos)} até ${c.day(x.promoAte)}`)], ['Grupo', (x) => c.ext(x.grupoUrl, 'Abrir')], ['Pix à espera', 'pixPendentes', c.num]], { empty: 'Nenhum concurso.' })),
          c.section('Cupons', c.table(q.itens, [['Código', (x) => c.lines(c.link(x.codigo, `cupom/${x.id}`), c.muted(x.descricao))], ['Desconto', (x) => (x.tipo === 'fixo' ? c.money(x.valor) : `${x.valor}%`)], ['Vale até', (x) => (x.validoAte ? c.when(x.validoAte) : 'Sem prazo')], ['Usos', (x) => `${c.num(x.usos)}${x.limiteUsos ? ` de ${c.num(x.limiteUsos)}` : ''}`], ['Situação', (x) => (x.ativo ? c.pill('Ativo', 'ok') : c.pill('Desligado'))]], { empty: 'Nenhum cupom.' }), c.acao('criarCupom', {}, {}, { concursos: l.itens })),
        ];
      },
    },
    {
      id: 'preco', nome: 'Preço do concurso', menu: 'precos', oculta: true,
      async ver(c) {
        const p = { slug: c.id };
        const x = await c.get('GET /super/concursos-precos/:slug', p);
        c.titulo(x.nome, 'Preço', [c.url('precos'), 'Preços e cupons']);
        return [
          c.stats([['Cobra agora', c.money(x.vigente.centavos), '', x.vigente.deCentavos ? `riscado: ${c.money(x.vigente.deCentavos)}` : ''], ['Venda', c.status(VENDA)(x.venda)], ['Pix à espera', c.num(x.pixPendentes)]]),
          c.acao('salvarPrecoConcurso', p, x), c.kv([['Grupo de estudos', c.ext(x.grupoUrl, x.grupoUrl)]]), c.acao('salvarGrupo', p, { url: x.grupoUrl }),
        ];
      },
    },
    {
      id: 'cupom', nome: 'Cupom', menu: 'precos', oculta: true,
      async ver(c) {
        const [q, l] = await Promise.all([c.get('GET /super/cupons'), c.get('GET /super/concursos')]);
        const x = q.itens.find((y) => y.id === c.id);
        if (!x) return c.notice('Cupom não encontrado.', 'critical');
        c.titulo(x.codigo, x.descricao, [c.url('precos'), 'Preços e cupons']);
        return [
          c.stats([['Situação', x.ativo ? 'Ativo' : 'Desligado', x.ativo ? 'ok' : ''], ['Usos pagos', c.num(x.usos)], ['Pix à espera', c.num(x.pendentes)], ['Contam para o limite', c.num(x.reservados), '', x.limiteUsos ? `de ${c.num(x.limiteUsos)}` : 'sem limite']]),
          c.kv([['Concurso', x.concursoNome || 'Qualquer um'], ['Link pronto', c.ext(x.link, x.link)]]), c.acao('salvarCupom', { id: c.id }, verCupom(x), { concursos: l.itens }),
          c.section('Quem usou', c.table(x.usadoPor, [['Aluno', (y) => c.lines(c.link(y.nome, `usuario/${y.usuarioId}`), c.muted(y.email))], ['Pago em', 'pagoEm', c.when], ['Valor', 'valorCentavos', c.money], ['Forma', (y) => (y.cartao ? 'Cartão' : 'Pix')]], { empty: 'Ninguém ainda.' })),
        ];
      },
    },
    {
      id: 'comunicacao', nome: 'Comunicação',
      async ver(c) {
        const r = await c.get('GET /super/comunicacoes', {}, { pagina: pg(c) });
        return [
          c.acao('previaComunicacao'),
          c.table(r.itens, [['Quando', 'criadoEm', c.when], ['Mensagem', (x) => c.lines(c.bold(x.assunto), c.fold('Ler', c.text(x.mensagem, ''), x.link && c.muted(x.link)))], ['Para', (x) => c.lines(c.label(SEGMENTO)(x.segmento), x.diasInativo && c.muted(`${x.diasInativo} dias`), c.muted(c.label(CANAL)(x.canal)))], ['Situação', (x) => c.lines(c.status(ENVIO)(x.status), c.muted(x.pausadaMotivo))], ['Enviados', (x) => `${c.num(x.enviados)} de ${c.num(x.total)}`], ['Falhas', 'falhas', c.num], ['Ignorados', 'ignorados', c.num], ['Quem', (x) => x.criadoPor?.nome],
            ['Ação', (x) => c.join(['na_fila', 'enviando', 'pausada'].includes(x.status) && c.acao('cancelarComunicacao', { id: x.id }), x.status === 'pausada' && c.acao('retomarComunicacao', { id: x.id }))]], { empty: 'Nenhuma comunicação.' }), paginar(c, r),
        ];
      },
    },
    {
      id: 'concursos', nome: 'Concursos',
      async ver(c) {
        const r = await c.get('GET /admin/concursos');
        return [
          c.table(r.itens, [['Concurso', (x) => c.lines(c.link(x.nome, `concurso/${x.id}`), c.muted(`${x.municipio}/${x.uf}, ${x.banca}`))], ['Situação', 'status', c.status(CONCURSO)], ['Venda', 'venda', c.status(VENDA)], ['Prova', 'dataProva', c.day], ['Ativo', 'ativo', c.yes], ['Homologado', 'homologadoEm', c.day]], { empty: 'Nenhum concurso.' }),
          c.acao('criarConcurso'),
        ];
      },
    },
    {
      id: 'concurso', nome: 'Concurso', menu: 'concursos', oculta: true,
      async ver(c) {
        const p = { id: c.id };
        const [x, k] = await Promise.all([c.get('GET /admin/concursos/:id', p), c.get('GET /admin/cargos', {}, { concursoId: c.id })]);
        const v = { ...x, links: deLinks(x.links) };
        c.titulo(x.nome, `${x.municipio}/${x.uf}`, [c.url('concursos'), 'Concursos']);
        return [
          c.stats([['Situação', c.status(CONCURSO)(x.status)], ['Venda', c.status(VENDA)(x.venda)], ['Prova', c.day(x.dataProva)], ['Edital publicado', c.when(x.editalPublicadoEm)]]),
          c.kv([['Órgão', x.orgao], ['Banca', x.banca], ['Ano', x.ano], ['Ativo', c.yes(x.ativo)], ['Intensivão', x.intensivoLigado ? `Ligado${x.intensivoInicio ? `, desde ${c.day(x.intensivoInicio)}` : ''}` : 'Desligado'], ['Links', x.links.length ? c.lines(...x.links.map((l) => c.ext(l.url, l.titulo))) : '—']]),
          c.section('Administrar', c.row(c.botao('Edital e prova', `edital/${c.id}`), c.botao('Trilha de estudo', `trilhas/${c.id}`), c.botao('Preço', `preco/${x.slug}`)), c.acao('editarConcurso', p, v), c.acao('editalPublico', p, { edital: x.edital }), c.acao('clonarConcurso', p, { ...v, nome: '', slug: '', dataProva: null })),
          c.section('Cargos', c.table(k.itens, [['Cargo', (y) => c.lines(c.bold(y.nome), y.generico && c.muted('genérico, antes do edital'))], ['Área', 'area', c.label(AREA)], ['Escolaridade', 'escolaridade', c.label(ESCOLARIDADE)], ['Vagas', 'vagas', c.num], ['Questões', (y) => Object.keys(DISCIPLINA).map((d) => y.distribuicao[d]).join(' + ')], ['Ativo', 'ativo', c.yes], ['Editar', (y) => c.acao('editarCargo', { id: y.id }, y)]], { empty: 'Nenhum cargo.' }), c.acao('criarCargo', { concursoId: c.id }, { ativo: true })),
        ];
      },
    },
    {
      id: 'edital', nome: 'Edital', menu: 'concursos', oculta: true,
      async ver(c) {
        const r = await c.get('GET /admin/edital', {}, { concursoId: c.id });
        const cargos = porOrdem(r.cargos.filter((x) => !x.generico));
        const b = JSON.stringify({ concursoId: c.id, dataProva: r.concurso.dataProva, links: r.concurso.links, cargos: cargos.map((x) => ({ id: x.id, nome: x.nome, area: x.area, escolaridade: x.escolaridade, vagas: x.vagas, distribuicao: x.distribuicao, conteudoProgramatico: x.conteudoProgramatico })), secoes: r.secoes.filter((x) => x.noEdital !== null).map((x) => ({ secaoId: x.id, noEdital: x.noEdital })) });
        c.titulo('Edital e prova', r.concurso.nome, [c.url(`concurso/${c.id}`), 'Concurso']);
        return [
          c.stats([['Situação', c.status(CONCURSO)(r.concurso.status)], ['Prova', c.day(r.concurso.dataProva)], ['Cargos do edital', c.num(cargos.length)]]),
          c.notice('Salvar aqui não muda nada para o aluno. As mudanças valem quando você publica o edital.'),
          c.section('Cargos do edital', c.table(cargos.map((x, i) => ({ ...x, i })), [['Cargo', 'nome', c.bold], ['Área', 'area', c.label(AREA)], ['Vagas', 'vagas', c.num], ['Questões', (y) => Object.keys(DISCIPLINA).map((d) => y.distribuicao[d]).join(' + ')], ['Ações', (y) => c.join(c.acao('editalCargo', { indice: y.i }, { ...y, base: b }), cargos.length > 1 && c.acao('editalTirarCargo', { indice: y.i }, { base: b }))]], { empty: 'Nenhum cargo do edital ainda.' }), c.acao('editalCargo', {}, { base: b }, {}, { rotulo: 'Incluir cargo' })),
          cargos.length ? [
            c.section('Prova, links e assuntos', c.acao('editalDados', {}, { base: b, dataProva: r.concurso.dataProva, links: deLinks(r.concurso.links), noEdital: r.secoes.filter((x) => x.noEdital).map((x) => x.id) }, { secoes: r.secoes.map((x) => ({ id: x.id, nome: `${x.unidadeTitulo}: ${x.titulo}${x.area ? ` (${AREA[x.area]})` : ''}` })) })),
            c.section('Publicar', c.acao('publicarEdital', { concursoId: c.id })),
          ] : c.text('Inclua o primeiro cargo para liberar o resto do edital.'),
        ];
      },
    },
    {
      id: 'trilhas', nome: 'Trilha de estudo', menu: 'concursos', oculta: true,
      async ver(c) {
        const [r, x, d] = await Promise.all([c.get('GET /admin/trilhas', {}, { concursoId: c.id, area: c.q.area }), c.get('GET /admin/concursos/:id', { id: c.id }), c.get('GET /admin/disciplinas')]);
        const l = porOrdem(r.unidades), dados = { disciplinas: d.itens, proxima: proxima(l) };
        c.titulo('Trilha de estudo', x.nome, [c.url(`concurso/${c.id}`), 'Concurso']);
        return [
          c.filtros([['area', 'Área', 'escolha', { opcoes: { comum: 'Comum a todas', ...AREA }, nenhum: 'Todas' }]]),
          c.table(l.map((u, i) => ({ ...u, i })), [['Ordem', 'ordem'], ['Unidade', (u) => c.link(u.titulo, `unidade/${u.id}`, { concurso: c.id })], ['Disciplina', (u) => d.itens.find((y) => y.id === u.disciplinaId)?.nome], ['Área', (u) => (u.area ? AREA[u.area] : 'Comum')], ['Seções', (u) => c.num(u.secoes.length)], ['Lições', (u) => c.num(u.secoes.reduce((s, y) => s + y.licoes.length, 0))], ['Mover', (u) => (c.q.area ? '' : subir(c, l, u.i, 'unidades', c.id))]], { empty: 'Nenhuma unidade.' }),
          c.acao('criarUnidade', { concursoId: c.id }, {}, dados),
        ];
      },
    },
    {
      id: 'unidade', nome: 'Unidade', menu: 'concursos', oculta: true,
      async ver(c) {
        const concursoId = c.q.concurso;
        const [r, d, a] = await Promise.all([c.get('GET /admin/trilhas', {}, { concursoId }), c.get('GET /admin/disciplinas'), assuntosDe(c)]);
        const u = r.unidades.find((x) => x.id === c.id);
        if (!u) return c.notice('Unidade não encontrada.', 'critical');
        const secoes = porOrdem(u.secoes), dados = { disciplinas: d.itens, assuntos: rotularAssuntos(a, d.itens).map((x) => ({ id: x.id, nome: x.rotulo })) };
        c.titulo(u.titulo, 'Unidade', [c.url(`trilhas/${u.concursoId}`), 'Trilha']);
        return [
          c.acao('editarUnidade', { id: u.id }, u, dados), c.acao('excluirUnidade', { id: u.id, concursoId: u.concursoId }),
          secoes.map((s, i) => { const l = porOrdem(s.licoes); return c.section(`${s.ordem}. ${s.titulo}`,
            c.kv([['Assunto', a.find((x) => x.id === s.assuntoId)?.nome], ['Está no edital', c.yes(s.noEdital)]]),
            c.table(l.map((x, j) => ({ ...x, j })), [['Ordem', 'ordem'], ['Lição', (x) => x.titulo || c.label(LICAO)(x.tipo)], ['Tipo', 'tipo', c.label(LICAO)], ['Questões', 'tamanho'], ['Ações', (x) => c.join(subir(c, l, x.j, 'licoes', s.id), c.acao('editarLicao', { id: x.id }, x), c.acao('excluirLicao', { id: x.id }))]], { empty: 'Nenhuma lição.' }),
            c.acao('criarLicao', { secaoId: s.id }, {}, { proxima: proxima(l) }), c.acao('editarSecao', { id: s.id }, { ...s, noEdital: s.noEdital === null ? null : String(s.noEdital) }, dados), subir(c, secoes, i, 'secoes', u.id), c.acao('excluirSecao', { id: s.id })); }),
          c.section('Nova seção', c.acao('criarSecao', { unidadeId: u.id }, {}, { ...dados, proxima: proxima(secoes) })),
        ];
      },
    },
    {
      id: 'questoes', nome: 'Questões',
      async ver(c) {
        const f = Object.fromEntries(['q', 'disciplina', 'assuntoId', 'status', 'origem', 'area', 'dificuldade', 'comReports', 'ordenar', 'provaOrigemId'].map((k) => [k, c.q[k]]));
        const [r, p, a, d] = await Promise.all([c.get('GET /admin/questoes', {}, { ...f, pagina: pg(c), porPagina: 50 }), c.get('GET /admin/painel'), assuntosDe(c), c.get('GET /admin/disciplinas')]);
        return [
          c.stats([...Object.entries(p.questoesPorStatus).map(([k, n]) => [c.status(QUESTAO)(k), c.num(n)]), ['Avisos de erro abertos', c.link(c.num(p.reportsAbertos), 'avisos', { status: 'aberto' }), p.reportsAbertos ? 'warning' : '']]),
          c.filtros([['q', 'Buscar no enunciado'], ['disciplina', 'Disciplina', 'escolha', { opcoes: DISCIPLINA, nenhum: 'Todas' }], ['assuntoId', 'Assunto', 'escolha', { opcoes: rotularAssuntos(a, d.itens).map((x) => [x.id, x.rotulo]), nenhum: 'Todos' }], ['status', 'Situação', 'escolha', { opcoes: QUESTAO, nenhum: 'Todas' }], ['origem', 'Origem', 'escolha', { opcoes: ORIGEM, nenhum: 'Todas' }], ['area', 'Área', 'escolha', { opcoes: AREA, nenhum: 'Todas' }], ['dificuldade', 'Dificuldade', 'escolha', { opcoes: { 1: 'Fácil', 2: 'Média', 3: 'Difícil' }, nenhum: 'Todas' }], ['comReports', 'Com aviso de erro', 'escolha', { opcoes: { true: 'Sim' }, nenhum: 'Tanto faz' }], ['ordenar', 'Ordem', 'escolha', { opcoes: { recentes: 'Mais novas', antigas: 'Mais antigas', numero: 'Número na prova', reports: 'Mais avisos' }, nenhum: 'Mais novas' }], ['provaOrigemId', '', 'oculto']]),
          c.row(c.botao('Nova questão', 'nova-questao'), c.botao('Assuntos', 'assuntos'), c.botao('Provas de origem', 'provas'), c.botao('Importações', 'importacoes')),
          c.table(r.itens, [['Questão', (x) => c.lines(c.link(x.trecho || 'Abrir', `questao/${x.id}`), c.muted(x.provaOrigem ? `${x.provaOrigem.orgao} ${x.provaOrigem.ano || ''}, nº ${x.numeroOrigem || '?'}` : ORIGEM[x.origem]))], ['Assunto', (x) => c.lines(x.assunto.nome, c.muted(x.disciplina.nome))], ['Situação', 'status', c.status(QUESTAO)], ['Avisos', 'reportsAbertos', c.num], ['Atualizada', 'atualizadoEm', c.when]], { empty: 'Nenhuma questão.' }),
          paginar(c, r), r.itens.length ? c.acao('questoesLote', {}, {}, { questoes: r.itens }) : '', c.acao('retirarOrigem', {}, { provaOrigemId: c.q.provaOrigemId }),
          c.stats([['Lições por aluno na semana', c.num(p.metricas.licoesPorAlunoSemana)], ['Melhora de acerto', p.metricas.melhoraAcertoPp === null ? '—' : `${c.num(p.metricas.melhoraAcertoPp)} pontos`]]),
        ];
      },
    },
    { id: 'nova-questao', nome: 'Nova questão', menu: 'questoes', oculta: true, async ver(c) { c.titulo('Nova questão', '', [c.url('questoes'), 'Questões']); return [c.acao('enviarImagem'), c.acao('criarQuestao', {}, {}, await formAssuntos(c), { aberto: true })]; } },
    {
      id: 'questao', nome: 'Questão', menu: 'questoes', oculta: true,
      async ver(c) {
        const p = { id: c.id };
        const [x, v, a] = await Promise.all([c.get('GET /admin/questoes/:id', p), c.tentar('GET /admin/questoes/:id/previa', p), formAssuntos(c)]);
        const q = v?.questao;
        c.titulo('Questão', x.prova ? `${x.prova.orgao} ${x.prova.ano || ''}, nº ${x.numeroOrigem || '?'}` : ORIGEM[x.origem], [c.url('questoes'), 'Questões']);
        return [
          c.stats([['Situação', c.status(QUESTAO)(x.status)], ['Resposta certa', x.gabarito], ['Versão', c.num(x.versao)], ['Avisos de erro', c.num(x.reportsAbertos), x.reportsAbertos ? 'warning' : '']]),
          x.pendencias.length ? c.notice(`Falta para publicar: ${x.pendencias.join('; ')}.`, 'warning') : '',
          q ? c.section('Como o aluno vê', c.card(c.muted(`${q.chipOrigem}, ${q.disciplina.nome}, ${q.assunto.nome}`), q.textoApoio ? c.pre(q.textoApoio) : '', c.pre(q.enunciado), c.lines(...q.alternativas.map((y) => (y.letra === v.gabarito ? c.bold(`${y.letra}) ${y.texto}`) : `${y.letra}) ${y.texto}`))), v.explicacao ? c.text(`Explicação: ${v.explicacao}`) : '', v.dicaBolso ? c.text(`Dica de bolso: ${v.dicaBolso}`) : '')) : '',
          imagens(c, x),
          c.section('Editar', c.row(c.botao('Avisos desta questão', 'avisos', { questaoId: c.id }), x.provaOrigemId ? c.botao('Prova de origem', `prova/${x.provaOrigemId}`) : ''), c.acao('enviarImagem'), c.acao('editarQuestao', p, { ...x, assuntoId: `${x.assuntoId} ${x.disciplinaId}`, alt: Object.fromEntries(x.alternativas.map((y) => [y.letra, y.texto])), aula: x.aula || {} }, a)),
          c.text(`Criada em ${c.when(x.criadoEm)}. ${x.publicadoEm ? `Publicada em ${c.when(x.publicadoEm)}.` : ''} ${x.revisadoPor ? 'Já revisada por uma pessoa.' : 'Ainda sem revisão humana.'}`),
        ];
      },
    },
    {
      id: 'assuntos', nome: 'Assuntos', menu: 'questoes', oculta: true,
      async ver(c) {
        const [r, d] = await Promise.all([c.get('GET /admin/assuntos', {}, { disciplina: c.q.disciplina, q: c.q.q }), c.get('GET /admin/disciplinas')]);
        const dados = { disciplinas: d.itens };
        c.titulo('Assuntos', '', [c.url('questoes'), 'Questões']);
        return [c.filtros([['q', 'Buscar'], ['disciplina', 'Disciplina', 'escolha', { opcoes: DISCIPLINA, nenhum: 'Todas' }]]), c.acao('criarAssunto', {}, {}, dados), c.table(r.itens, [['Assunto', (x) => c.link(x.nome, 'questoes', { assuntoId: x.id })], ['Disciplina', (x) => d.itens.find((y) => y.id === x.disciplinaId)?.nome], ['Questões', 'totalQuestoes', c.num], ['Publicadas', 'publicadas', c.num], ['Tem dica', (x) => c.yes(!!x.dicaTexto)], ['Editar', (x) => c.acao('editarAssunto', { id: x.id }, x, dados)]], { empty: 'Nenhum assunto.' })];
      },
    },
    {
      id: 'provas', nome: 'Provas de origem', menu: 'questoes', oculta: true,
      async ver(c) {
        const r = await c.get('GET /admin/provas', {}, { q: c.q.q, banca: c.q.banca, uf: c.q.uf, ano: c.q.ano, status: c.q.status, relevanciaPalmital: c.q.relevanciaPalmital, pagina: pg(c), porPagina: 50 });
        c.titulo('Provas de origem', '', [c.url('questoes'), 'Questões']);
        return [c.filtros([['q', 'Buscar'], ['banca', 'Banca'], ['uf', 'Estado'], ['ano', 'Ano', 'int'], ['status', 'Situação', 'escolha', { opcoes: PROVA, nenhum: 'Todas' }], ['relevanciaPalmital', 'Relevante para Palmital', 'escolha', { opcoes: SIM_NAO, nenhum: 'Tanto faz' }]]), c.table(r.itens, [['Prova', (x) => c.lines(c.link(x.nome || x.orgao, `prova/${x.id}`), c.muted([x.orgao, x.cargo, x.ano].filter(Boolean).join(', ')))], ['Banca', 'banca'], ['Questões', 'totalQuestoes', c.num], ['Situação', 'status', c.status(PROVA)], ['Concurso', 'situacaoCertame', c.label(CERTAME)]], { empty: 'Nenhuma prova.' }), paginar(c, r), c.acao('criarProva')];
      },
    },
    {
      id: 'prova', nome: 'Prova de origem', menu: 'questoes', oculta: true,
      async ver(c) {
        const x = await c.get('GET /admin/provas/:id', { id: c.id });
        c.titulo(x.nome || x.orgao, [x.cargo, x.ano].filter(Boolean).join(', '), [c.url('provas'), 'Provas']);
        return [c.stats([['Situação', c.status(PROVA)(x.status)], ['Questões', c.num(x.totalQuestoes)], ['Banca', x.banca]]), c.kv([['Código', x.id], ['Órgão', x.orgao], ['Página', c.ext(x.urlPagina, 'Abrir')], ['Caderno', c.ext(x.urlCaderno, 'Abrir')], ['Gabarito', c.ext(x.urlGabarito, 'Abrir')], ['Recursos', c.ext(x.urlRecursos, 'Abrir')]]), c.row(c.botao('Ver as questões', 'questoes', { provaOrigemId: x.id })), c.acao('editarProva', { id: c.id }, x), c.acao('retirarOrigem', {}, { provaOrigemId: x.id }, {}, { rotulo: 'Tirar do ar as questões desta prova' })];
      },
    },
    {
      id: 'importacoes', nome: 'Importações', menu: 'questoes', oculta: true,
      async ver(c) {
        c.titulo('Importações', '', [c.url('questoes'), 'Questões']);
        const r = await c.get('GET /admin/importacoes', {}, { status: c.q.status, pagina: pg(c) });
        return [c.filtros([['status', 'Situação', 'escolha', { opcoes: IMPORTACAO, nenhum: 'Todas' }]]), c.table(r.itens, [['Prova', (x) => c.lines(c.link(x.provaOrigem?.orgao || 'Abrir', `importacao/${x.id}`), c.muted([x.cargo || x.provaOrigem?.cargo, x.provaOrigem?.ano].filter(Boolean).join(', ')))], ['Situação', 'status', c.status(IMPORTACAO)], ['Questões', 'questoesExtraidas', c.num], ['Divergências', 'divergencias', c.num], ['Atualizada', 'atualizadoEm', c.when]], { empty: 'Nenhuma importação.' }), paginar(c, r)];
      },
    },
    {
      id: 'importacao', nome: 'Importação', menu: 'questoes', oculta: true,
      async ver(c) {
        const x = await c.get('GET /admin/importacoes/:id', { id: c.id });
        c.titulo(x.provaOrigem?.orgao || 'Importação', x.cargo, [c.url('importacoes'), 'Importações']);
        return [c.stats([['Situação', c.status(IMPORTACAO)(x.status)], ['Questões', c.num(x.questoesExtraidas)], ['Divergências', c.num(x.divergencias), x.divergencias ? 'warning' : '']]), c.kv([['Caderno', x.arquivoCaderno], ['Gabarito', x.arquivoGabarito], ['Gabarito preliminar', x.arquivoPreliminar]]), c.acao('mudarImportacao', { id: c.id }, x), c.section('Conferência com o gabarito', c.table(x.confronto, [['Nº', 'numero'], ['Questão', (y) => (y.questaoId ? c.link('Abrir', `questao/${y.questaoId}`) : '—')], ['Definitivo', 'gabaritoDefinitivo'], ['No caderno', 'gabaritoExtraido'], ['Preliminar', 'letraPreliminar'], ['Gravada como', 'statusGravado', c.status(QUESTAO)], ['Observação', 'observacao']], { empty: 'Sem conferência.' })), x.log ? c.fold('Registro técnico', c.pre(x.log)) : ''];
      },
    },
    {
      id: 'avisos', nome: 'Avisos de erro',
      async ver(c) {
        const r = await c.get('GET /admin/reports', {}, { status: c.q.status, tipo: c.q.tipo, questaoId: c.q.questaoId, pagina: pg(c) });
        return [c.filtros([['status', 'Situação', 'escolha', { opcoes: AVISO, nenhum: 'Todas' }], ['tipo', 'Tipo', 'escolha', { opcoes: TIPO_AVISO, nenhum: 'Todos' }], ['questaoId', '', 'oculto']]), c.table(r.itens, [['Quando', 'criadoEm', c.when], ['Questão', (x) => c.lines(c.link(x.questao.trecho || 'Abrir', `questao/${x.questao.id}`), c.status(QUESTAO)(x.questao.status))], ['Problema', (x) => c.lines(c.bold(c.label(TIPO_AVISO)(x.tipo)), x.texto)], ['Aluno', (x) => (x.usuario ? c.link(x.usuario.nome, `usuario/${x.usuario.id}`) : '—')], ['Situação', 'status', c.status(AVISO)], ['Ação', (x) => (x.status === 'aberto' ? c.acao('resolverAviso', { id: x.id }) : '—')]], { empty: 'Nenhum aviso.' }), paginar(c, r)];
      },
    },
    {
      id: 'radar', nome: 'Radar de concursos',
      async ver(c) {
        const [r, fila, fontes, ia, k] = await Promise.all([c.get('GET /super/radar', {}, { semana: c.q.semana, status: c.q.status }), c.get('GET /super/radar/fila'), c.get('GET /super/radar/fontes'), c.get('GET /super/ia/radar'), c.get('GET /super/concursos')]);
        return [
          c.filtros([['semana', 'Semana', 'escolha', { opcoes: r.semanas.map((s) => [s, c.day(s)]), nenhum: 'A mais nova' }], ['status', 'Situação', 'escolha', { opcoes: RADAR, nenhum: 'Todas' }]]),
          c.table(r.itens, [['Nota', 'nota', c.num], ['Concurso', (x) => c.lines(c.ext(x.url, x.titulo), c.muted([x.orgao, x.municipio && `${x.municipio}/${x.uf}`, x.banca].filter(Boolean).join(', ')), x.editalUrl && c.ext(x.editalUrl, 'Edital'))], ['Vagas', 'vagas', c.num], ['Maior salário', 'salarioMaxCentavos', c.money], ['Inscrição até', 'inscricoesAte', c.day], ['Prova', 'dataProva', c.day], ['Já temos', 'cobertura', c.pct], ['Mais', (x) => c.fold('Ver', c.auto({ cargos: x.cargos.map((y) => ({ nome: y.nome, vagas: y.vagas, salario: c.money(y.salarioCentavos), escolaridade: y.escolaridade })), disciplinas: x.disciplinas, notaPor: x.notaPartes, fonte: x.fonte?.nome }))], ['Situação', 'status', c.status(RADAR)], ['Decidir', (x) => c.acao('radarDecidir', { id: x.id }, { status: x.status, concursoId: x.concursoId }, { concursos: k.itens })]], { empty: 'O radar ainda não achou concursos.' }),
          c.section('Na fila, por banca', c.table(fila.bancas, [['Banca', (x) => x.nome || 'Ainda não informada'], ['Concursos', (x) => c.lines(...x.concursos.map((y) => c.ext(y.url, y.titulo)))]], { empty: 'Fila vazia.' })),
          c.section('Fontes', c.table(fontes.itens, [['Fonte', (x) => c.lines(c.ext(x.url, x.nome), c.muted(x.banca))], ['Tipo', 'tipo', c.human], ['Última leitura', 'ultimaColetaEm', c.when], ['Resultado', (x) => c.lines(c.status(COLETA)(x.ultimoResultado), c.muted(x.ultimoErro))], ['Itens', 'itensUltimaColeta', c.num], ['Ligada', 'ativa', c.yes], ['Ação', (x) => c.acao(x.ativa ? 'fonteDesligar' : 'fonteLigar', { id: x.id })]], { empty: 'Nenhuma fonte.' }), c.acao('fontesImportar')),
          c.section('IA do radar', c.stats([['Chave', c.status(ORIGEM_CHAVE)(ia.origem), '', ia.chaveFinal ? `final ${ia.chaveFinal}` : ''], ['Gasto no mês', c.money(ia.gastoMesCentavos), '', `limite ${c.money(ia.tetoMensalCentavos)}`], ['Chamadas no mês', c.num(ia.chamadasMes)], ['Textos lidos e escritos', `${c.num(ia.tokensEntradaMes)} / ${c.num(ia.tokensSaidaMes)}`]]), c.acao('radarIa', {}, ia)),
        ];
      },
    },
    {
      id: 'sorteio', nome: 'Sorteio',
      async ver(c) {
        if (!c.id) {
          const r = await c.get('GET /super/sorteio/posts');
          return [c.text('Escolha o post do sorteio. Os comentários chegam direto do Instagram.'), c.table(r.itens, [['Data', 'data'], ['Post', (x) => c.link((x.legenda || '(sem legenda)').slice(0, 140), `sorteio/${x.id}`)], ['Tipo', 'tipo'], ['Comentários', 'comentarios', c.num], ['No Instagram', (x) => c.ext(x.link, 'Abrir')]], { empty: 'Nenhum post.' }), c.acao('sortearColado')];
        }
        const r = await c.get('GET /super/sorteio/posts/:post/comentarios', { post: c.id });
        const l = apurar(r.texto), com = l.filter((x) => x.chances), dados = { pessoas: com };
        c.titulo('Sorteio', '', [c.url('sorteio'), 'Posts']);
        return [
          c.stats([['Comentários lidos', c.num(r.total)], ['Pessoas', c.num(l.length)], ['Com chance', c.num(com.length)], ['Chances', c.num(com.reduce((s, x) => s + x.chances, 0))]]),
          c.text('Cada comentário que marca 3 perfis novos vale 1 chance. Marque só quem repostou nos Stories. São 3 ganhadores, e ninguém ganha duas vezes.'),
          com.length ? [c.acao('testarSorteio', {}, {}, dados), c.acao('sortear', {}, {}, dados)] : c.notice('Ninguém marcou 3 perfis ainda.', 'warning'),
          c.fold('Todos que comentaram', c.table(l, [['Perfil', (x) => `@${x.usuario}`], ['Chances', 'chances', c.num], ['Marcou', (x) => x.marcados.map((m) => `@${m}`).join(', ')]])),
          c.fold('Comentários', c.pre(r.texto)),
        ];
      },
    },
    {
      id: 'asaas', nome: 'Asaas',
      async ver(c) {
        const f = { de: c.q.de, ate: c.q.ate }, offset = Number(c.q.offset) || 0;
        const [s, saldo, e, est, w] = await Promise.all([c.get('GET /super/asaas'), c.tentar('GET /super/asaas/saldo'), c.tentar('GET /super/asaas/extrato', {}, { ...f, offset }), c.tentar('GET /super/asaas/estatisticas', {}, f), c.tentar('GET /super/asaas/webhook')]);
        const webhook = (x) => [['Endereço', x.url], ['Ligado', c.yes(x.ativo)], ['Fila parada', x.filaInterrompida ? c.pill('Parada', 'critical') : 'Não'], ['E-mail de aviso', x.email], ['Falhas seguidas', c.num(x.penalizadas)], ['Avisos ligados', x.eventos.join(', ')]];
        return [
          s.erro ? c.notice(s.erro, 'critical') : '',
          c.stats([['Ambiente', c.status(AMBIENTE)(s.ambiente)], ['Chave', s.chaveConfigurada ? 'Configurada' : 'Falta', s.chaveConfigurada ? 'ok' : 'critical'], ['Senha dos avisos', s.tokenWebhookConfigurado ? 'Configurada' : 'Falta', s.tokenWebhookConfigurado ? 'ok' : 'critical'], ['Saldo', saldo ? c.money(saldo.saldoCentavos) : 'Sem resposta']]),
          saldo ? c.text(saldo.aviso) : '', s.conta ? c.kv([['Conta', s.conta.nome], ['E-mail', s.conta.email], ['CPF ou CNPJ', s.conta.cpfCnpjOculto], ['Situação', s.conta.status], ['Cidade', s.conta.cidade]]) : '', c.acao('asaasTestar'), c.fold('Como trocar a chave', c.text(s.comoTrocarChave)),
          c.filtros(filtroPeriodo),
          c.section('Cobranças no período', est ? c.table(est.porStatus, [['Situação', 'status', c.human], ['Quantidade', 'quantidade', c.num], ['Valor', 'valorCentavos', c.money], ['Líquido', 'liquidoCentavos', c.money]]) : c.text('O Asaas não respondeu.')),
          c.section('Extrato', e ? [e.incompleto ? c.notice('Período grande demais para ler tudo. Escolha um menor.', 'warning') : '', c.table(e.itens, [['Data', 'data', c.day], ['O que', (x) => c.lines(x.descricao, c.muted(x.tipo))], ['Valor', 'valorCentavos', c.money], ['Código', 'paymentId']], { empty: 'Nenhum lançamento.' }), e.temMais ? c.proxima('offset', String(offset + e.limit)) : ''] : c.text('O Asaas não respondeu.')),
          c.section('Avisos de pagamento', w ? [w.doApp ? c.kv(webhook(w.doApp)) : c.notice('Os avisos do Asaas para o Fuse Aprova não estão configurados.', 'critical'), c.acao('webhookSalvar', {}, { email: w.doApp?.email }), w.doApp?.filaInterrompida || w.doApp?.ativo === false ? c.acao('webhookReativar') : '', c.fold('Todos da conta', w.todos.map((x) => c.kv([['Nome', x.nome], ...webhook(x)])))] : c.text('O Asaas não respondeu.'), c.row(c.botao('Avisos recebidos', 'webhooks'))),
        ];
      },
    },
    {
      id: 'webhooks', nome: 'Avisos do Asaas', menu: 'asaas', oculta: true,
      async ver(c) {
        const r = await c.get('GET /super/webhooks', {}, { situacao: c.q.situacao, evento: c.q.evento, q: c.q.q, pagina: pg(c) });
        c.titulo('Avisos do Asaas', '', [c.url('asaas'), 'Asaas']);
        return [c.filtros([['q', 'Buscar'], ['situacao', 'Situação', 'escolha', { opcoes: { erro: 'Com erro', pendente: 'Pendentes', processado: 'Processados' }, nenhum: 'Todos' }], ['evento', 'Evento']]), c.table(r.itens, colunasWebhook(c), { empty: 'Nenhum aviso.' }), paginar(c, r), c.acao('reprocessarLote')];
      },
    },
    {
      id: 'apostila', nome: 'Apostila Certa',
      async ver(c) {
        const r = await c.get('GET /apostila/painel/resumo');
        return [
          c.row(c.botao('Alunos', 'apostila-alunos'), c.botao('Pagamentos', 'apostila-pagamentos'), c.botao('Preços', 'apostila-precos'), c.botao('Histórico', 'apostila-historico')),
          c.stats([['Receita', c.money(r.receitaCentavos)], ['Alunos', c.num(r.alunos), '', `${c.num(r.contasTeste)} de teste`], ['Pagos', c.num(r.pagos)], ['Pix pendentes', c.num(r.pixPendentes)], ['Cadastros em 7 dias', c.num(r.cadastros7d)], ['Pagos em 7 dias', c.num(r.pagos7d)], ['Estudaram em 7 dias', c.num(r.ativos7d)], ['Respostas', c.num(r.respostas), '', r.respostas ? `${c.pct(Math.round((r.acertos / r.respostas) * 100))} de acerto` : '']]),
          c.section('Extras vendidos', c.table(r.extras, [['Produto', 'nome'], ['Vendas', 'vendas', c.num], ['Receita', 'receitaCentavos', c.money]])), c.section('Últimos 14 dias', c.table([...r.dias].reverse(), [['Dia', 'dia', c.day], ['Cadastros', 'cadastros', c.num], ['Pagos', 'pagos', c.num]])),
        ];
      },
    },
    {
      id: 'apostila-alunos', nome: 'Alunos da apostila', menu: 'apostila', oculta: true,
      async ver(c) {
        const f = { busca: c.q.busca, situacao: c.q.situacao };
        const r = await c.get('GET /apostila/painel/alunos', {}, f);
        c.titulo('Alunos da Apostila Certa', c.plural(r.total, 'aluno', 'alunos'), [c.url('apostila'), 'Apostila Certa']);
        return [c.filtros([['busca', 'Buscar'], ['situacao', 'Situação', 'escolha', { opcoes: ALUNO_APOSTILA, nenhum: 'Todas' }]]), c.row(c.baixar('Baixar em planilha', 'apostilaAlunos', {}, f)), c.table(r.alunos, [['Nome', (x) => c.lines(c.link(x.nome, `apostila-aluno/${x.id}`), c.muted(x.email))], ['Celular', 'celular'], ['Cargo', 'cargo'], ['Situação', (x) => (x.bloqueado ? c.pill('Bloqueado', 'critical') : c.status(ALUNO_APOSTILA)(x.situacao))], ['Respostas', 'respostas', c.num], ['Acertos', 'acertos', c.num], ['Última resposta', 'ultimaRespostaEm', c.when], ['Cadastro', 'criadoEm', c.day]], { empty: 'Ninguém encontrado.' })];
      },
    },
    {
      id: 'apostila-aluno', nome: 'Aluno da apostila', menu: 'apostila', oculta: true,
      async ver(c) {
        const p = { id: c.id };
        const d = await c.get('GET /apostila/painel/alunos/:id', p);
        const x = d.aluno, e = d.extras;
        c.titulo(x.nome, x.email, [c.url('apostila-alunos'), 'Alunos']);
        return [
          x.bloqueado ? c.notice(`Bloqueado. ${e.bloqueioMotivo || ''}`, 'critical') : '',
          c.stats([['Situação', c.status(ALUNO_APOSTILA)(x.situacao)], ['Respostas', c.num(x.respostas), '', `${c.num(x.acertos)} certas`], ['Simulados a fazer', c.num(e.creditos), '', `${c.num(e.simulados)} feitos`], ['Aparelhos conectados', c.num(e.sessoesAtivas)]]), c.kv([['Celular', x.celular], ['Cargo', x.cargo], ['Trocas de cargo', c.num(e.trocasDeCargo)], ['Cadastro', c.when(x.criadoEm)], ['Pagou em', c.when(x.pagoEm)]]),
          c.section('Administrar', c.acao('apostilaCortesia', p), c.acao('apostilaLinkSenha', p), c.acao('apostilaLiberarCargo', p), c.acao('apostilaEncerrarSessoes', p), x.bloqueado ? c.acao('apostilaDesbloquear', p) : c.acao('apostilaBloquear', p), c.acao('apostilaExportar', p), c.acao('apostilaAnonimizar', p)),
          c.section('Pedidos', c.table(d.pedidos, [['Quando', 'criadoEm', c.when], ['Produto', 'produto'], ['Valor', 'valorCentavos', c.money], ['Situação', 'status', c.status(PEDIDO)], ['Forma', 'metodo', c.label(METODO)], ['Pago em', 'pagoEm', c.when]], { empty: 'Nenhum pedido.' }), c.row(c.botao('Administrar os pagamentos', 'apostila-pagamentos', { busca: x.email }))), c.section('Desempenho', c.table(d.disciplinas, [['Disciplina', 'nome'], ['Respostas', 'respostas', c.num], ['Acertos', 'acertos', c.num]], { empty: 'Ainda não respondeu.' })),
        ];
      },
    },
    { id: 'apostila-pagamentos', nome: 'Pagamentos da apostila', menu: 'apostila', oculta: true, async ver(c) { const f = { status: c.q.status, busca: c.q.busca }; const r = await c.get('GET /apostila/painel/pagamentos', {}, f); c.titulo('Pagamentos da Apostila Certa', '', [c.url('apostila'), 'Apostila Certa']); return [c.filtros([['busca', 'Buscar'], ['status', 'Situação', 'escolha', { opcoes: PEDIDO, nenhum: 'Todas' }]]), c.row(c.baixar('Baixar em planilha', 'apostilaPagamentos', {}, f)), c.table(r.pagamentos, colunasPagApostila(c), { empty: 'Nenhum pagamento.' })]; } },
    { id: 'apostila-precos', nome: 'Preços da apostila', menu: 'apostila', oculta: true, async ver(c) { const r = await c.get('GET /apostila/painel/precos'); c.titulo('Preços da Apostila Certa', '', [c.url('apostila'), 'Apostila Certa']); return [c.table(r.itens, [['Produto', 'nome'], ['Preço', 'precoCentavos', c.money], ['Preço de fábrica', 'padraoCentavos', c.money]]), c.acao('apostilaPrecos', {}, { p: Object.fromEntries(r.itens.map((x) => [x.produto, x.precoCentavos])) })]; } },
    { id: 'apostila-historico', nome: 'Histórico da apostila', menu: 'apostila', oculta: true, async ver(c) { const r = await c.get('GET /apostila/painel/auditoria'); c.titulo('Histórico da Apostila Certa', '', [c.url('apostila'), 'Apostila Certa']); return c.table(r.itens, [['Quando', 'em', c.when], ['Quem', 'quem'], ['O que', (x) => c.lines(c.human(x.acao.replace('.', ': ')), c.muted(x.alvo))], ['Motivo', 'motivo'], ['De onde', 'ip']]); } },
    {
      id: 'equipe', nome: 'Equipe',
      async ver(c) {
        const r = await c.get('GET /super/equipe');
        return [c.table(r.itens, [['Nome', (x) => c.lines(c.link(x.nome, `usuario/${x.id}`), c.muted(x.email))], ['Tipo', 'papel', c.label(PAPEL)], ['Duas etapas', 'doisFatores', c.yes], ['Situação', (x) => (x.bloqueado ? c.pill('Bloqueado', 'critical') : x.convitePendente ? c.pill('Convite enviado', 'warning') : c.pill('Ativo', 'ok'))], ['Último acesso', 'ultimoAcessoEm', c.when], ['Ação', (x) => (x.convitePendente ? c.join(c.acao('conviteReenviar', { id: x.id }), c.acao('conviteCancelar', { id: x.id })) : '—')]]), c.acao('convidar')];
      },
    },
    {
      id: 'ia', nome: 'Chaves da IA',
      async ver(c) {
        const r = await c.get('GET /super/ia/chaves');
        return [c.text(`Chaves para uma IA operar o Fuse Aprova. Endereço: ${r.endereco}`), c.table(r.itens, [['Nome', (x) => c.lines(c.bold(x.nome), c.muted(x.prefixo))], ['Pode mexer em', (x) => x.permissoes.map((p) => GRUPO_IA[p] || p).join(', ') || 'Só leitura'], ['Criada', (x) => c.lines(c.when(x.criadoEm), c.muted(x.criadoPor))], ['Último uso', 'ultimoUsoEm', c.when], ['Situação', (x) => (x.revogadaEm ? c.pill('Cancelada') : c.pill('Ativa', 'ok'))], ['Ação', (x) => (x.revogadaEm ? '—' : c.acao('chaveRevogar', { id: x.id }))]], { empty: 'Nenhuma chave.' }), c.acao('chaveCriar')];
      },
    },
    {
      id: 'sistema', nome: 'Sistema',
      async ver(c) {
        const s = await c.get('GET /super/sistema');
        const i = c.status(INDICADOR);
        return [
          s.resumo.problemas.length ? s.resumo.problemas.map((p) => c.notice(p, s.resumo.estado === 'falhou' ? 'critical' : 'warning')) : c.notice('Tudo certo.', 'ok'),
          c.stats([['Banco', s.banco.ok ? 'Ok' : 'Falhou', s.banco.ok ? 'ok' : 'critical', `${c.bytes(s.banco.tamanhoBytes)}, ${c.num(s.banco.conexoes)} de ${c.num(s.banco.maxConexoes)} conexões`], ['Cópia de segurança', i(s.backup.estado), '', c.when(s.backup.ultimoEm)], ['E-mail', i(s.smtp.estado), '', s.smtp.mensagem], ['Asaas', i(s.asaas.estado), '', s.asaas.mensagem], ['Notificações', i(s.push.estado), '', s.push.mensagem], s.disco && ['Disco livre', c.pct(s.disco.percentualLivre), '', c.bytes(s.disco.livreBytes)], ['Tarefas automáticas', s.worker.parado ? 'Paradas' : 'Rodando', s.worker.parado ? 'critical' : 'ok', c.when(s.worker.ultimoSinalEm)], ['Erros em 24 horas', c.num(s.erros5xx.ultimas24h), s.erros5xx.ultimas24h ? 'warning' : 'ok', c.when(s.erros5xx.ultimaEm)]]),
          c.section('Tarefas automáticas', c.table(s.worker.jobs, [['Tarefa', (x) => c.lines(c.bold(x.nome), c.muted(x.descricao))], ['Situação', 'estado', i], ['Última vez', (x) => (x.ultima ? c.lines(c.when(x.ultima.iniciadoEm), c.muted(x.ultima.erro)) : '—')], ['Deu certo em', 'ultimoSucessoEm', c.when], ['Falhas em 24 horas', 'falhas24h', c.num]])),
          s.erros5xx.porRota.length ? c.section('Erros por endereço', c.table(s.erros5xx.porRota, [['Endereço', 'rota'], ['Código', 'status'], ['Vezes', 'quantidade', c.num]])) : '', c.fold('Versão', c.auto({ api: s.api, banco: s.banco, backup: s.backup, email: s.smtp })),
        ];
      },
    },
    {
      id: 'configuracoes', nome: 'Configurações',
      async ver(c) {
        const r = await c.get('GET /super/configuracoes');
        return [r.valores.manutencao.ativa ? c.notice('O Fuse Aprova está em manutenção: os alunos não conseguem estudar.', 'critical') : '', c.acao('salvarConfiguracoes', {}, r.valores, {}, { aberto: true }), r.atualizadoEm ? c.text(`Última mudança em ${c.when(r.atualizadoEm)}${r.atualizadoPor ? `, por ${r.atualizadoPor.nome}` : ''}.`) : ''];
      },
    },
    {
      id: 'auditoria', nome: 'Histórico',
      async ver(c) {
        const [r, e] = await Promise.all([c.get('GET /super/auditoria', {}, { acao: c.q.acao, adminId: c.q.adminId, alvo: c.q.alvo, de: c.q.de, ate: c.q.ate, pagina: pg(c) }), c.get('GET /super/equipe')]);
        return [c.filtros([['acao', 'O que'], ['adminId', 'Quem', 'escolha', { opcoes: e.itens.map((x) => [x.id, x.nome]), nenhum: 'Todos' }], ['alvo', 'Em quem ou no quê'], ...filtroPeriodo]), c.table(r.itens, colunasAuditoria(c), { empty: 'Nada encontrado.' }), paginar(c, r)];
      },
    },
  ],
  acoes: {
    // Alunos
    editarUsuario: { chamada: 'PATCH /super/usuarios/:id', rotulo: 'Editar dados (nome, e-mail, celular)', campos: [['nome', 'Nome'], ['email', 'E-mail', 'email'], ['celular', 'Celular'], motivo], sensivel: true },
    forcarSenha: { chamada: 'POST /super/usuarios/:id/forcar-senha', rotulo: 'Enviar link para nova senha', campos: [['revogarSessoes', 'Desconectar dos aparelhos', 'sim', { padrao: true }], motivo], botao: 'Enviar link', sensivel: true, feito: 'Link enviado por e-mail.' },
    definirSenha: { chamada: 'POST /super/usuarios/:id/senha', rotulo: 'Definir senha nova', aviso: 'Para quem perdeu o e-mail. O aluno sai de todos os aparelhos e entra com a senha que você passar.', campos: [['senha', 'Senha nova', 'texto', { req: true, max: 200, dica: 'Pelo menos 8 caracteres.' }], motivo], botao: 'Salvar senha', sensivel: true, feito: 'Senha trocada. Passe a senha nova ao aluno.', mostrar: (r, ui, { corpo }) => ui.pre(corpo.senha) },
    bloquear: { chamada: 'POST /super/usuarios/:id/bloquear', rotulo: 'Bloquear', campos: [motivo], botao: 'Bloquear', perigo: true, sensivel: true, feito: 'Conta bloqueada.' },
    desbloquear: { chamada: 'POST /super/usuarios/:id/desbloquear', rotulo: 'Desbloquear', campos: [motivo], botao: 'Desbloquear', sensivel: true, feito: 'Conta desbloqueada.' },
    mudarPapel: { chamada: 'POST /super/usuarios/:id/papel', rotulo: 'Mudar o tipo da conta', aviso: 'Super-admin controla tudo no Fuse Aprova.', campos: [['papel', 'Tipo', 'escolha', { req: true, opcoes: PAPEL }], motivo], sensivel: true, perigo: true },
    exportarUsuario: { chamada: 'POST /super/usuarios/:id/exportar', rotulo: 'Exportar todos os dados', aviso: 'Sai com o CPF completo. Use só a pedido do titular.', campos: [motivo], botao: 'Exportar', sensivel: true, feito: 'Dados exportados abaixo.', mostrar: (r, ui) => ui.fold('Dados exportados', ui.pre(r)) },
    anonimizar: { chamada: 'POST /super/usuarios/:id/anonimizar', rotulo: 'Excluir a conta', aviso: 'Apaga os dados pessoais para sempre. Os pedidos ficam.', campos: [['emailConfirmado', 'Digite o e-mail do aluno', 'texto', { req: true }], motivo], botao: 'Excluir para sempre', perigo: true, sensivel: true, feito: 'Conta excluída.' },
    testeLiberar: { chamada: 'POST /super/usuarios/:id/teste-24h', rotulo: 'Liberar teste de 24 horas', semCorpo: true, feito: 'Teste liberado.' },
    testeRevogar: { chamada: 'DELETE /super/usuarios/:id/teste-24h', rotulo: 'Encerrar o teste', feito: 'Teste encerrado.' },
    revogarSessao: { chamada: 'DELETE /super/usuarios/:id/sessoes/:sessaoId', rotulo: 'Desconectar', feito: 'Aparelho desconectado.' },
    concursoLiberar: { chamada: 'POST /super/usuarios/:id/concursos/:concursoId/liberar', rotulo: 'Liberar', campos: [motivo], botao: 'Liberar', sensivel: true, mostrar: recado },
    concursoLiberarOutro: { chamada: 'POST /super/usuarios/:id/concursos/:concursoId/liberar', rotulo: 'Liberar outro concurso', campos: [concursoSel({ req: true }), motivo], botao: 'Liberar', sensivel: true, mostrar: recado },
    concursoRevogar: { chamada: 'POST /super/usuarios/:id/concursos/:concursoId/revogar', rotulo: 'Tirar o acesso', campos: [motivo], botao: 'Tirar o acesso', perigo: true, sensivel: true, mostrar: recado },
    comprovanteUsuario: { chamada: 'POST /super/comprovantes', rotulo: 'Aprovar pagamento por fora, com comprovante', campos: [['usuarioId', '', 'oculto'], concursoSel({ req: true }), arquivoComprovante], botao: 'Enviar e continuar', feito: 'Comprovante guardado. Falta aprovar abaixo.', mostrar: (r, ui, { corpo, acao }) => acao('aprovarUsuario', { id: corpo.usuarioId }, { concursoId: corpo.concursoId, comprovante: r.arquivo }, { concursos: [{ id: corpo.concursoId, nome: 'O que você escolheu' }] }, { aberto: true }) },
    aprovarUsuario: { chamada: 'POST /super/usuarios/:id/aprovar-pagamento', rotulo: 'Aprovar pagamento por fora, sem comprovante', aviso: 'O valor é o preço do concurso para este aluno.', campos: [concursoSel({ req: true }), ...camposManual], botao: 'Aprovar', sensivel: true, mostrar: recado },
    // Pagamentos
    conciliar: { chamada: 'POST /super/pagamentos/:id/conciliar', rotulo: 'Conferir no Asaas', campos: [['motivo', 'Observação', 'texto', { max: 500 }]], botao: 'Conferir', tempo: 60_000, mostrar: recado },
    conciliarLote: { chamada: 'POST /super/pagamentos/conciliar-lote', rotulo: 'Conferir um período no Asaas', campos: [['de', 'De', 'data', { req: true }], ['ate', 'Até', 'data', { req: true }], ['corrigir', 'Corrigir as diferenças', 'sim'], ['motivo', 'Observação', 'texto', { max: 500 }]], botao: 'Conferir', sensivel: true, tempo: 120_000, feito: 'Conferência feita.', mostrar: (r, ui) => ui.card(ui.kv([['Conferidos', ui.num(r.verificados)], ['Com diferença', ui.num(r.divergentes)], ['Corrigidos', ui.num(r.corrigidos)], ['Erros', ui.num(r.erros)], ['Sem conferir', ui.num(r.naoConferidos)], ['Aviso', r.mensagem]]), ui.table(r.itens.filter((x) => x.divergente || !x.statusAsaas), [['Aluno', 'usuario'], ['Aqui', 'statusLocalAntes', ui.status(PEDIDO)], ['No Asaas', 'statusAsaas'], ['Resultado', 'mensagem']], { empty: 'Nenhuma diferença.' })) },
    cancelarPix: { chamada: 'POST /super/pagamentos/:id/cancelar', rotulo: 'Cancelar o Pix', campos: [motivo], botao: 'Cancelar o Pix', perigo: true, feito: 'Pix cancelado.' },
    reenviarEmail: { chamada: 'POST /super/pagamentos/:id/reenviar-email', rotulo: 'Reenviar o e-mail de confirmação', semCorpo: true, feito: 'E-mail enviado.', mostrar: (r, ui) => ui.text(`Foi para ${r.para}.`) },
    comprovantePedido: { chamada: 'POST /super/comprovantes', rotulo: 'Aprovar pagamento por fora, com comprovante', campos: [['pedidoId', '', 'oculto'], arquivoComprovante], botao: 'Enviar e continuar', feito: 'Comprovante guardado. Falta aprovar abaixo.', mostrar: (r, ui, { corpo, acao }) => acao('aprovarPedido', { id: corpo.pedidoId }, { comprovante: r.arquivo }, {}, { aberto: true }) },
    aprovarPedido: { chamada: 'POST /super/pagamentos/:id/aprovar-manual', rotulo: 'Aprovar pagamento por fora, sem comprovante', aviso: 'Antes, o Asaas é consultado. Se já estiver pago lá, o pedido é confirmado como pago pelo Asaas.', campos: camposManual, botao: 'Aprovar', sensivel: true, mostrar: recado },
    liberarPedido: { chamada: 'POST /super/pagamentos/:id/liberar', rotulo: 'Liberar o concurso deste pedido', campos: [motivo], botao: 'Liberar', sensivel: true, mostrar: recado },
    transferir: { chamada: 'POST /super/pagamentos/:id/transferir', rotulo: 'Trocar de concurso', aviso: 'Só até 7 dias depois do pagamento. O concurso antigo perde o acesso.', campos: [concursoSel({ req: true }), motivo], botao: 'Trocar', sensivel: true, mostrar: recado },
    estornar: { chamada: 'POST /super/pagamentos/:id/estornar', rotulo: 'Estornar', aviso: 'Devolve o dinheiro pelo Asaas, ou desfaz a aprovação manual. O aluno perde o acesso a este concurso.', campos: [motivo, ['foraDoPrazo', 'Passou dos 7 dias e quero estornar mesmo assim', 'sim']], botao: 'Estornar', perigo: true, sensivel: true, tempo: 60_000, mostrar: recado },
    reprocessar: { chamada: 'POST /super/webhooks/:id/reprocessar', rotulo: 'Processar de novo', semCorpo: true, mostrar: (r, ui) => ui.notice(r.erro || r.resultado, r.ok ? 'ok' : 'critical') },
    reprocessarLote: { chamada: 'POST /super/webhooks/reprocessar-lote', rotulo: 'Processar de novo todos com erro', campos: [motivo], botao: 'Processar', sensivel: true, tempo: 120_000, mostrar: (r, ui) => ui.text(`${r.ok} de ${r.total} deram certo.`) },
    asaasTestar: { chamada: 'POST /super/asaas/testar', rotulo: 'Testar a ligação', semCorpo: true, feito: 'Teste feito.', mostrar: (r, ui) => ui.notice(`${r.mensagem} (${r.ms} ms)`, r.ok ? 'ok' : 'critical') },
    webhookSalvar: { chamada: 'PUT /super/asaas/webhook', rotulo: 'Configurar os avisos', campos: [['email', 'E-mail para problemas', 'email', { req: true }], motivo], sensivel: true },
    webhookReativar: { chamada: 'POST /super/asaas/webhook/reativar', rotulo: 'Reativar a fila de avisos', campos: [motivo], botao: 'Reativar', sensivel: true },
    // Preços
    salvarPrecos: { chamada: 'PUT /super/precos', rotulo: 'Mudar o preço geral', aviso: 'Os Pix ainda não pagos com valor diferente são cancelados e refeitos.', campos: camposPreco, sensivel: true, mostrar: (r, ui) => (r.cobrancasCanceladas ? ui.text(`${r.cobrancasCanceladas} Pix pendentes cancelados.`) : '') },
    salvarPrecoConcurso: { chamada: 'PUT /super/concursos-precos/:slug', rotulo: 'Mudar o preço deste concurso', aviso: 'Os Pix ainda não pagos com valor diferente são cancelados e refeitos.', campos: camposPrecoConcurso, sensivel: true, mostrar: (r, ui) => (r.cobrancasCanceladas ? ui.text(`${r.cobrancasCanceladas} Pix pendentes cancelados.`) : '') },
    salvarGrupo: { chamada: 'PUT /super/concursos-precos/:slug/grupo', rotulo: 'Mudar o grupo de estudos', campos: [['url', 'Convite do WhatsApp', 'url', { nulo: true, ex: 'https://chat.whatsapp.com/...' }], motivo] },
    criarCupom: { chamada: 'POST /super/cupons', rotulo: 'Criar cupom', campos: camposCupom, corpo: lerCupom, botao: 'Criar', sensivel: true, feito: 'Cupom criado.' },
    salvarCupom: { chamada: 'PUT /super/cupons/:id', rotulo: 'Editar cupom', campos: camposCupom, corpo: lerCupom, sensivel: true, mostrar: (r, ui) => (r.cobrancasCanceladas ? ui.text(`${r.cobrancasCanceladas} Pix pendentes cancelados.`) : '') },
    // Comunicação
    previaComunicacao: { chamada: 'POST /super/comunicacoes/previa', rotulo: 'Nova comunicação', campos: camposComunicacao, botao: 'Ver antes de enviar', feito: 'Confira abaixo. Nada foi enviado ainda.', mostrar: (r, ui, { corpo, acao }) => [ui.card(ui.kv([['Vai para', `${r.destinatarios} pessoas`], ['Não aceitam receber', ui.num(r.semOptIn)], ['Por exemplo', r.amostra.join(', ')], ['Tempo de envio', `${r.minutosEstimados} min`]]), r.html ? ui.previa(r.html) : ui.pre(r.texto)), acao('enviarComunicacao', {}, corpo, {}, { aberto: true })] },
    enviarComunicacao: { chamada: 'POST /super/comunicacoes', rotulo: 'Enviar esta comunicação', aviso: 'Vai para todos os alunos do grupo escolhido.', campos: [...camposComunicacao, motivo, ['chaveIdempotencia', '', 'oculto', { padrao: () => randomUUID() }]], botao: 'Enviar', sensivel: true, feito: 'Na fila de envio.' },
    cancelarComunicacao: { chamada: 'POST /super/comunicacoes/:id/cancelar', rotulo: 'Cancelar', perigo: true, semCorpo: true, feito: 'Envio cancelado.' },
    retomarComunicacao: { chamada: 'POST /super/comunicacoes/:id/retomar', rotulo: 'Retomar', campos: [motivo], botao: 'Retomar', feito: 'De volta à fila.' },
    // Conteúdo
    criarConcurso: { chamada: 'POST /admin/concursos', rotulo: 'Criar concurso', campos: camposConcursoTudo, corpo: comLinks, botao: 'Criar', feito: 'Concurso criado.', depois: (r) => `concurso/${r.id}` },
    editarConcurso: { chamada: 'PATCH /admin/concursos/:id', rotulo: 'Editar concurso', campos: camposConcursoTudo, corpo: comLinks },
    editalPublico: { chamada: 'PATCH /admin/concursos/:id', rotulo: 'Página pública do edital', aviso: 'É o que a página do concurso mostra. Corrija só com a fonte oficial.', campos: [['edital', 'Edital (formato técnico, JSON)', 'json', { nulo: true, linhas: 20 }]] },
    clonarConcurso: { chamada: 'POST /admin/concursos/:id/clonar', rotulo: 'Criar outro com a mesma trilha', campos: camposConcurso, corpo: comLinks, botao: 'Criar', feito: 'Concurso criado com a mesma trilha.', depois: (r) => `concurso/${r.concurso.id}` },
    criarCargo: { chamada: 'POST /admin/cargos', rotulo: 'Incluir cargo', campos: [...camposCargo, ['generico', 'Genérico (antes do edital)', 'sim'], ['ordem', 'Ordem', 'int', { req: true, padrao: 0 }], ['ativo', 'Ativo', 'sim']], corpo: (b, p) => ({ ...b, concursoId: p.concursoId }), botao: 'Incluir' },
    editarCargo: { chamada: 'PATCH /admin/cargos/:id', rotulo: 'Editar', campos: [...camposCargo, ['generico', 'Genérico (antes do edital)', 'sim'], ['ordem', 'Ordem', 'int', { req: true }], ['ativo', 'Ativo', 'sim']] },
    editalCargo: { chamada: 'PUT /admin/edital', rotulo: 'Editar', campos: [base, ...camposCargo], corpo: (b, p) => comBase(b, (e, x) => { if (p.indice === undefined) e.cargos.push(x); else e.cargos[p.indice] = { id: e.cargos[p.indice].id, ...x }; return e; }) },
    editalTirarCargo: { chamada: 'PUT /admin/edital', rotulo: 'Tirar', campos: [base], corpo: (b, p) => comBase(b, (e) => ({ ...e, cargos: e.cargos.filter((_, i) => i !== p.indice) })), botao: 'Tirar do edital', perigo: true },
    editalDados: { chamada: 'PUT /admin/edital', rotulo: 'Editar', campos: [base, ['dataProva', 'Data da prova', 'data', { nulo: true }], campoLinks, ['noEdital', 'Assuntos que caem neste edital', 'varios', { opcoes: opcoes('secoes') }], ['todas', '', 'oculto', { padrao: (d) => (d.secoes || []).map((x) => x.id).join(',') }]], corpo: (b) => comBase(b, (e, x) => ({ ...e, dataProva: x.dataProva, links: paraLinks(x.links), secoes: (x.todas || '').split(',').filter(Boolean).map((id) => ({ secaoId: id, noEdital: x.noEdital.includes(id) })) })) },
    publicarEdital: { chamada: 'POST /admin/edital/publicar', rotulo: 'Publicar o edital', aviso: 'Os alunos deste concurso passam a ver o edital e confirmam o cargo.', corpo: (b, p) => ({ concursoId: p.concursoId }), botao: 'Publicar', perigo: true, feito: 'Edital publicado.', mostrar: (r, ui) => ui.text(`${r.usuariosParaConfirmar} alunos vão confirmar o cargo.`) },
    reordenar: { chamada: 'PUT /admin/trilhas/ordem', rotulo: 'Subir', corpo: (b, p) => ({ nivel: p.nivel, paiId: p.paiId, ids: p.ids }), feito: 'Ordem mudada.' },
    criarUnidade: { chamada: 'POST /admin/unidades', rotulo: 'Nova unidade', campos: camposUnidade, corpo: (b, p) => ({ ...b, concursoId: p.concursoId }), botao: 'Criar' },
    editarUnidade: { chamada: 'PATCH /admin/unidades/:id', rotulo: 'Editar unidade', campos: camposUnidade },
    excluirUnidade: { chamada: 'DELETE /admin/unidades/:id', rotulo: 'Excluir unidade', aviso: 'Leva junto as seções e lições dela.', perigo: true, sensivel: true, depois: (r, p) => `trilhas/${p.concursoId}` },
    criarSecao: { chamada: 'POST /admin/secoes', rotulo: 'Incluir seção', campos: camposSecao, corpo: (b, p) => ({ ...b, unidadeId: p.unidadeId }), botao: 'Incluir' },
    editarSecao: { chamada: 'PATCH /admin/secoes/:id', rotulo: 'Editar seção', campos: camposSecao },
    excluirSecao: { chamada: 'DELETE /admin/secoes/:id', rotulo: 'Excluir seção', aviso: 'Leva junto as lições dela.', perigo: true, sensivel: true },
    criarLicao: { chamada: 'POST /admin/licoes', rotulo: 'Incluir lição', campos: camposLicao, corpo: (b, p) => ({ ...b, secaoId: p.secaoId }), botao: 'Incluir' },
    editarLicao: { chamada: 'PATCH /admin/licoes/:id', rotulo: 'Editar', campos: camposLicao },
    excluirLicao: { chamada: 'DELETE /admin/licoes/:id', rotulo: 'Excluir', perigo: true, sensivel: true },
    criarQuestao: { chamada: 'POST /admin/questoes', rotulo: 'Nova questão', campos: camposQuestao, corpo: lerQuestao, botao: 'Criar', feito: 'Questão criada.', depois: (r) => `questao/${r.id}` },
    editarQuestao: { chamada: 'PUT /admin/questoes/:id', rotulo: 'Editar questão', campos: camposQuestao, corpo: lerQuestao },
    enviarImagem: { chamada: 'POST /admin/uploads', rotulo: 'Enviar imagem para o enunciado', campos: [['arquivo', 'Imagem (até 2 MB)', 'arquivo', { req: true, aceita: 'image/png,image/jpeg,image/webp,image/gif' }]], botao: 'Enviar', feito: 'Imagem guardada.', mostrar: (r, ui) => ui.card(ui.text('Copie este texto para o ponto do enunciado em que a imagem deve aparecer:'), ui.pre(`![imagem](${r.url})`)) },
    questoesLote: { chamada: 'POST /admin/questoes/lote', rotulo: 'Mudar várias de uma vez', campos: [['ids', 'Questões', 'varios', { opcoes: (d) => (d.questoes || []).map((x) => [x.id, `${QUESTAO[x.status]?.[0]?.length > 1 ? QUESTAO[x.status][0] : QUESTAO[x.status]}: ${x.trecho}`]) }], ['acao', 'O que fazer', 'escolha', { req: true, opcoes: { publicar: 'Publicar', revisao: 'Mandar para revisão', rascunho: 'Voltar a rascunho', retirar: 'Tirar do ar', anular: 'Anular' } }], ['motivo', 'Motivo', 'texto', { max: 500, dica: 'Obrigatório para tirar do ar ou anular.' }]], botao: 'Aplicar', mostrar: (r, ui) => ui.card(ui.text(`${r.atualizadas} questões mudadas.`), r.ignoradas.length ? ui.table(r.ignoradas, [['Não mudou', 'id'], ['Por quê', 'motivo']]) : '') },
    retirarOrigem: { chamada: 'POST /admin/questoes/retirar-origem', rotulo: 'Tirar do ar uma prova ou banca inteira', campos: [['provaOrigemId', 'Código da prova'], ['banca', 'ou nome da banca'], ['motivo', 'Motivo', 'texto', { req: true, max: 500 }]], botao: 'Tirar do ar', perigo: true, sensivel: true, mostrar: (r, ui) => ui.text(`${r.questoesRetiradas} questões saíram do ar.`) },
    criarAssunto: { chamada: 'POST /admin/assuntos', rotulo: 'Novo assunto', campos: camposAssunto, botao: 'Criar' },
    editarAssunto: { chamada: 'PATCH /admin/assuntos/:id', rotulo: 'Editar', campos: camposAssunto },
    criarProva: { chamada: 'POST /admin/provas', rotulo: 'Cadastrar prova', campos: camposProva, botao: 'Cadastrar', depois: (r) => `prova/${r.id}` },
    editarProva: { chamada: 'PATCH /admin/provas/:id', rotulo: 'Editar prova', campos: camposProva },
    mudarImportacao: { chamada: 'PATCH /admin/importacoes/:id', rotulo: 'Mudar a situação', campos: [['status', 'Situação', 'escolha', { req: true, opcoes: IMPORTACAO }]] },
    resolverAviso: { chamada: 'PATCH /admin/reports/:id', rotulo: 'Responder', campos: [['status', 'Decisão', 'escolha', { req: true, opcoes: { resolvido: 'Corrigido', descartado: 'Não era erro' } }], ['nota', 'Anotação', 'texto', { max: 500 }]] },
    // Radar e sorteio
    radarDecidir: { chamada: 'POST /super/radar/:id/status', rotulo: 'Decidir', campos: [['status', 'Situação', 'escolha', { req: true, opcoes: RADAR }], concursoSel({ nenhum: 'Só se já abriu no app' })], corpo: (b) => { if (b.status !== 'aberto_no_app') return { status: b.status }; if (!b.concursoId) throw new Error('Escolha qual concurso do app é este.'); return b; } },
    fonteLigar: { chamada: 'POST /super/radar/fontes/:id/ativa', rotulo: 'Ligar', corpo: () => ({ ativa: true }), feito: 'Fonte ligada.' },
    fonteDesligar: { chamada: 'POST /super/radar/fontes/:id/ativa', rotulo: 'Desligar', corpo: () => ({ ativa: false }), feito: 'Fonte desligada.' },
    fontesImportar: { chamada: 'POST /super/radar/fontes/importar', rotulo: 'Trocar a lista de fontes', campos: [['fontes', 'Conteúdo do arquivo fontes.json', 'json', { req: true, linhas: 12 }]], corpo: (b) => ({ fontes: Array.isArray(b.fontes) ? b.fontes : b.fontes.fontes }), botao: 'Carregar', mostrar: (r, ui) => ui.text(`${r.total} fontes: ${r.ativas} ligadas e ${r.desligadas} desligadas.`) },
    radarIa: { chamada: 'PUT /super/ia/radar', rotulo: 'Configurar a IA do radar', campos: [['apiKey', 'Chave nova (vazio mantém a atual)', 'senha'], ['removerChave', 'Apagar a chave salva', 'sim'], ['baseUrl', 'Endereço', 'url', { req: true }], ['modelo', 'Modelo', 'texto', { req: true }], ['tetoMensalCentavos', 'Limite por mês', 'centavos', { req: true }], ['entradaPorMilhaoCentavos', 'Custo por milhão, leitura', 'centavos', { req: true }], ['saidaPorMilhaoCentavos', 'Custo por milhão, escrita', 'centavos', { req: true }]], corpo: ({ apiKey, ...b }) => (apiKey ? { ...b, apiKey } : b), sensivel: true },
    testarSorteio: { chamada: 'GET /super/sorteio/perfis', rotulo: 'Testar (não vale)', campos: [['aptos', 'Quem repostou', 'varios', { opcoes: (d) => (d.pessoas || []).map((x) => [`${x.usuario}:${x.chances}`, `@${x.usuario} (${x.chances})`]) }]], corpo: (b) => sorteado(sortear(lerAptos(b.aptos)), true), botao: 'Testar', feito: 'Teste feito.', mostrar: podio },
    sortear: { chamada: 'GET /super/sorteio/perfis', rotulo: 'Sortear para valer', aviso: 'O resultado fica no histórico do Fuse Control.', campos: [['aptos', 'Quem repostou', 'varios', { opcoes: (d) => (d.pessoas || []).map((x) => [`${x.usuario}:${x.chances}`, `@${x.usuario} (${x.chances})`]) }]], corpo: (b) => sorteado(sortear(lerAptos(b.aptos))), botao: 'Sortear', feito: 'Sorteio feito.', mostrar: podio },
    sortearColado: { chamada: 'GET /super/sorteio/perfis', rotulo: 'Colar os comentários à mão (se o Instagram falhar)', campos: [['comentarios', 'Comentários, um por linha: usuario: texto', 'area', { req: true, linhas: 10 }], ['repostaram', 'Quem repostou', 'lista', { req: true }], ['teste', 'É só um teste', 'sim', { padrao: true }]], corpo: (b) => { const ok = new Set(b.repostaram.map((x) => x.replace(/^@/, '').toLowerCase())); return sorteado(sortear(apurar(b.comentarios).filter((x) => ok.has(x.usuario))), b.teste); }, botao: 'Sortear', feito: 'Sorteio feito.', mostrar: podio },
    // Apostila Certa
    apostilaConciliar: { chamada: 'POST /apostila/painel/pagamentos/:id/conciliar', rotulo: 'Conferir no Asaas', semCorpo: true, tempo: 60_000, mostrar: recado },
    apostilaCancelarPix: { chamada: 'POST /apostila/painel/pagamentos/:id/cancelar-pix', rotulo: 'Cancelar o Pix', perigo: true, semCorpo: true, mostrar: recado },
    apostilaReenviarEmail: { chamada: 'POST /apostila/painel/pagamentos/:id/reenviar-email', rotulo: 'Reenviar o e-mail', semCorpo: true, mostrar: recado },
    apostilaEstornar: { chamada: 'POST /apostila/painel/pagamentos/:id/estornar', rotulo: 'Estornar', campos: [['foraDoPrazo', 'Passou dos 7 dias e quero estornar mesmo assim', 'sim']], botao: 'Estornar', perigo: true, sensivel: true, tempo: 60_000, mostrar: recado },
    apostilaCortesia: { chamada: 'POST /apostila/painel/alunos/:id/cortesia', rotulo: 'Dar um produto de cortesia', campos: [['produto', 'Produto', 'escolha', { req: true, opcoes: VENDIDOS_APOSTILA }], motivoCurto], botao: 'Dar cortesia', sensivel: true, mostrar: recado },
    apostilaBloquear: { chamada: 'POST /apostila/painel/alunos/:id/bloquear', rotulo: 'Bloquear', campos: [motivoCurto], botao: 'Bloquear', perigo: true, sensivel: true, mostrar: recado },
    apostilaDesbloquear: { chamada: 'POST /apostila/painel/alunos/:id/desbloquear', rotulo: 'Desbloquear', semCorpo: true, mostrar: recado },
    apostilaLinkSenha: { chamada: 'POST /apostila/painel/alunos/:id/link-senha', rotulo: 'Gerar link para nova senha', campos: [['enviarEmail', 'Mandar também por e-mail', 'sim', { padrao: true }]], botao: 'Gerar', sensivel: true, feito: 'Link gerado.', mostrar: (r, ui) => ui.card(ui.pre(r.link), ui.text(`Vale até ${ui.when(r.expiraEm)}. ${r.emailEnviado ? 'Foi por e-mail também.' : 'Não foi por e-mail.'}`)) },
    apostilaEncerrarSessoes: { chamada: 'POST /apostila/painel/alunos/:id/encerrar-sessoes', rotulo: 'Desconectar de todos os aparelhos', semCorpo: true, mostrar: recado },
    apostilaLiberarCargo: { chamada: 'POST /apostila/painel/alunos/:id/liberar-cargo', rotulo: 'Permitir trocar de cargo', semCorpo: true, mostrar: recado },
    apostilaExportar: { chamada: 'POST /apostila/painel/alunos/:id/exportar', rotulo: 'Exportar todos os dados', aviso: 'Use só a pedido do titular.', botao: 'Exportar', sensivel: true, feito: 'Dados exportados abaixo.', mostrar: (r, ui) => ui.fold('Dados exportados', ui.pre(r)) },
    apostilaAnonimizar: { chamada: 'POST /apostila/painel/alunos/:id/anonimizar', rotulo: 'Excluir a conta', aviso: 'Apaga os dados pessoais para sempre. Os pedidos ficam.', botao: 'Excluir para sempre', perigo: true, sensivel: true, mostrar: recado },
    apostilaPrecos: { chamada: 'PUT /apostila/painel/precos', rotulo: 'Mudar os preços', campos: Object.entries(VENDIDOS_APOSTILA).map(([k, l]) => [`p.${k}`, l, 'centavos', { req: true }]), corpo: (b) => ({ precos: Object.entries(b.p).map(([produto, precoCentavos]) => ({ produto, precoCentavos })) }), sensivel: true },
    // Equipe, IA e configurações
    convidar: { chamada: 'POST /super/equipe/convites', rotulo: 'Convidar pessoa', campos: [['nome', 'Nome', 'texto', { req: true }], ['email', 'E-mail', 'email', { req: true }], ['papel', 'Tipo', 'escolha', { req: true, opcoes: { admin: PAPEL.admin, superadmin: PAPEL.superadmin } }], motivo], botao: 'Convidar', sensivel: true, feito: 'Convite enviado. Vale 72 horas.' },
    conviteReenviar: { chamada: 'POST /super/equipe/convites/:id/reenviar', rotulo: 'Reenviar convite', campos: [motivo], botao: 'Reenviar', feito: 'Convite reenviado.' },
    conviteCancelar: { chamada: 'POST /super/equipe/convites/:id/cancelar', rotulo: 'Cancelar convite', campos: [motivo], botao: 'Cancelar convite', perigo: true },
    chaveCriar: { chamada: 'POST /super/ia/chaves', rotulo: 'Criar chave', campos: [['nome', 'Nome', 'texto', { req: true, max: 60 }], ['permissoes', 'Pode mexer em', 'varios', { opcoes: GRUPO_IA, dica: 'Sem marcar nada, só lê.' }]], botao: 'Criar', sensivel: true, feito: 'Chave criada. Copie agora: ela não aparece de novo.', mostrar: (r, ui) => ui.card(ui.pre(r.token), ui.text(`Endereço: ${r.endereco}`)) },
    chaveRevogar: { chamada: 'POST /super/ia/chaves/:id/revogar', rotulo: 'Cancelar chave', perigo: true, semCorpo: true, feito: 'Chave cancelada.' },
    salvarConfiguracoes: {
      chamada: 'PUT /super/configuracoes', rotulo: 'Configurações do produto', sensivel: true,
      campos: [['suporteWhatsapp', 'WhatsApp do suporte', 'texto', { vazio: true, ex: '5542999999999' }], ['suporteEmail', 'E-mail do suporte', 'texto', { vazio: true }], ['grupoEstudos', 'Grupo de estudos da vez', 'texto', { vazio: true, ex: 'https://chat.whatsapp.com/...' }], ['appVersaoMinima', 'Versão mínima do aplicativo', 'texto', { req: true }], ['appVersaoAtual', 'Versão atual do aplicativo', 'texto', { req: true }], ['avisoEdital', 'Aviso sobre o edital', 'area', { vazio: true, max: 600 }],
        ['aviso.ativo', 'Mostrar o aviso no topo', 'sim'], ['aviso.texto', 'Texto do aviso', 'texto', { vazio: true, max: 300, largo: true }], ['aviso.tom', 'Tipo do aviso', 'escolha', { req: true, opcoes: { info: 'Informação', aviso: 'Atenção', sucesso: 'Boa notícia' } }], ['manutencao.ativa', 'Colocar em manutenção (ninguém estuda)', 'sim'], ['manutencao.mensagem', 'Mensagem da manutenção', 'texto', { vazio: true, max: 300, largo: true }], motivo],
    },
  },
  arquivos: {
    financeiro: { chamada: 'GET /super/financeiro/csv', ler: csv },
    pagamentos: { chamada: 'GET /super/pagamentos/csv', ler: csv },
    usuarios: { chamada: 'GET /super/usuarios/csv', ler: csv },
    apostilaAlunos: { chamada: 'GET /apostila/painel/alunos.csv', ler: csv },
    apostilaPagamentos: { chamada: 'GET /apostila/painel/pagamentos.csv', ler: csv },
    comprovante: { chamada: 'GET /super/comprovantes/:nome' },
    imagem: { chamada: 'GET /admin/uploads/:nome' },
  },
};

function lerAptos(l) { return l.map((x) => { const [usuario, n] = x.split(':'); return { usuario, chances: Number(n) }; }); }
function imagens(c, x) {
  const nomes = [...new Set([...JSON.stringify([x.textoApoio, x.enunciado, x.alternativas]).matchAll(/\/api\/arquivos\/uploads\/([\w-]+\.\w+)/g)].map((m) => m[1]))];
  return nomes.length ? c.row(...nomes.map((nome, i) => c.baixar(`Baixar a imagem ${i + 1}`, 'imagem', { nome }))) : '';
}
