// Super-admin do MercadoFlow: contas, assinaturas e cobrança, clientes, IA, Bipaê, artes, catálogo, vendas, indústria e parceiros.
const PLANO = { FREE: 'Grátis', ESSENCIAL: 'Essencial', PROFISSIONAL: 'Profissional', REDE: 'Rede' };
const ANTIGO = { BASIC: 'FREE', INTERMEDIATE: 'ESSENCIAL', ADVANCED: 'REDE' }; // nomes antigos que ainda aparecem no banco
const plano = (v) => PLANO[ANTIGO[v] || v] || v || '—';
const COBRANCA = { FREE: 'Grátis', PENDING: ['Pendente', 'warning'], TRIAL: ['Em teste', 'info'], ACTIVE: ['Ativa', 'ok'], EXPIRING_SOON: ['Vence em breve', 'warning'], PAST_DUE: ['Em atraso', 'critical'], RESTRICTED: ['Só consulta', 'warning'], PAUSED: 'Pausada', BLOCKED: ['Bloqueada', 'critical'], SUSPENDED: ['Suspensa', 'critical'], CANCELLED: 'Cancelada', EXPIRED: ['Vencida', 'critical'] };
const SITUACAO = { PENDING: 'Pendente', ACTIVE: 'Ativa', TRIAL: 'Em teste', PAST_DUE: 'Em atraso', SUSPENDED: 'Suspensa', CANCELLED: 'Cancelada' };
const PAPEL = { MARKET_OWNER: 'Dono do mercado', MARKET_MANAGER: 'Gerente do mercado', ADMIN: 'Administrador', INDUSTRY_USER: 'Portal da indústria', SELLER_USER: 'Portal de vendas', SUPER_ADMIN: 'Superadmin' };
const FAIXA = { SAUDAVEL: ['Saudável', 'ok'], ATENCAO: ['Atenção', 'warning'], RISCO: ['Risco', 'critical'] };
const SAIDA = { PRECO: 'Preço', POUCO_USO: 'Pouco uso', FALTOU_RECURSO: 'Faltou recurso', SAZONAL: 'Temporada fraca', FECHOU_LOJA: 'Fechou a loja', OUTRO: 'Outro' };
const EXCECAO = { PAYMENT_REFUNDED: 'Estorno', PAYMENT_CHARGEBACK_REQUESTED: 'Contestação', PAYMENT_CHARGEBACK_DISPUTE: 'Disputa de contestação', NFSE_ERROR: 'Nota fiscal recusada', NFSE_CONFIG: 'Nota fiscal não configurada', UNKNOWN_SUBSCRIPTION: 'Pagamento sem assinatura' };
const FATURA = { draft: 'Rascunho', open: ['Em aberto', 'warning'], paid: ['Paga', 'ok'], void: 'Cancelada', uncollectible: ['Não recebida', 'critical'] };
const CONTATO = { NOTE: 'Anotação', CALL: 'Ligação', EMAIL: 'E-mail', MEETING: 'Reunião', WHATSAPP: 'WhatsApp' };
const HISTORICO = { ...CONTATO, PLAN_CHANGE: 'Troca de plano', PAYMENT: 'Pagamento', INVOICE_SENT: 'Fatura enviada', LIMIT_REACHED: 'Limite atingido', SIGNUP: 'Cadastro' };
const PRIORIDADE = { LOW: 'Baixa', NORMAL: 'Normal', HIGH: ['Alta', 'critical'] };
const REGUA = { RESEND_INVOICE: 'Reenviar a fatura', CREATE_TASK: 'Criar tarefa', NOTIFY_ADMIN: 'Avisar o admin', MARK_PAST_DUE: 'Marcar em atraso' };
const PEDIDO = { PENDING: ['Aguardando', 'warning'], PAID: ['Pago', 'ok'], CANCELED: 'Cancelado' };
const PROVEDOR = { DEEPSEEK: 'DeepSeek', JEV: 'Jev (TypeSafe)', OPENROUTER: 'OpenRouter', DEEPGRAM: 'Deepgram (voz)', WHATSAPP: 'WhatsApp Business', EMAIL: 'E-mail (VeloMail)', ASAAS: 'Asaas (Pix e boleto)' };
const USO = { DEEPSEEK: 'Escreve as respostas: conversa, explicações e planos.', JEV: 'Decisões fechadas: ferramenta, alerta, relevância.', OPENROUTER: 'Modelos de reserva.', DEEPGRAM: 'Fala para texto, pacote Pro.', WHATSAPP: 'Canal de mensagens dos agentes.', EMAIL: 'Confirmação, nova senha, convites e avisos de cobrança.', ASAAS: 'Assinatura por Pix ou boleto, créditos e nota fiscal.' };
const CAMADA = { TEMPLATE: 'Texto pronto', JEV: 'Jev', FLASH: 'Flash', PRO: 'Pro', VOZ: 'Voz', CANAL: 'Canal' };
const EMAIL = { sent: 'Enviado', delivered: ['Entregue', 'ok'], queued: ['Na fila', 'warning'], failed: ['Falhou', 'critical'] };
const AUDITORIA = { AUTONOMY_SAVE: 'Autonomia alterada', CONSOLE: 'Teste no console', FALLBACK_REMOVE: 'Reserva removida', FALLBACK_SAVE: 'Reserva salva', ORDER_CANCEL: 'Pedido cancelado', ORDER_CONFIRM: 'Pagamento confirmado', PILOT_ADD: 'Mercado no piloto', PILOT_REMOVE: 'Mercado fora do piloto', PLAN_SAVE: 'Pacote salvo', PROVIDER_KEY_REMOVE: 'Chave removida', PROVIDER_SAVE: 'Chave salva', PROVIDER_TEST: 'Chave testada', ROUTE_SAVE: 'Tarefa alterada', SETTINGS_SAVE: 'Orçamento ou interruptor', WALLET_ADJUST: 'Saldo ajustado', WALLET_CAP: 'Teto mensal', WHATSAPP_CONFIG: 'WhatsApp configurado', WHATSAPP_NOTIFY: 'Avisos enviados' };
const FORMATO = { story: 'Story', post: 'Post', square: 'Quadrado', a4: 'A4', tv: 'TV' };
const AREA = { products: 'Produtos', logo: 'Logo', footer: 'Rodapé', seal: 'Selo' };
const ROBO = { RUNNING: ['Executando', 'info'], QUEUED: ['Na fila', 'warning'], SUCCESS: ['Concluído', 'ok'], FAILED: ['Falhou', 'critical'], CANCELLED: 'Cancelado' };
const VENDEDOR = { EM_ANALISE: ['Em análise', 'warning'], ATIVO: ['Ativo', 'ok'], SUSPENSO: ['Suspenso', 'critical'], ENCERRADO: 'Encerrado' };
const TIPO = { DISTRIBUIDOR: 'Distribuidor ou atacadista', INDUSTRIA: 'Indústria' };
const COMPRA = { ENVIADO: ['Aguardando o vendedor', 'warning'], CONFIRMADO: 'Confirmado', FATURADO: 'Faturado', ENTREGUE: ['Entregue', 'ok'], RECUSADO: ['Recusado', 'critical'], CANCELADO: 'Cancelado' };
const VENDE = { DIRETO: 'direto', DISTRIBUIDOR: 'só por distribuidor', MISTO: 'direto e por distribuidor' };
const INDUSTRIA = { EM_ANALISE: ['Em análise', 'warning'], ATIVA: ['Ativa', 'ok'], SUSPENSA: ['Suspensa', 'critical'], ENCERRADA: 'Encerrada' };
const CONTRATO = { RASCUNHO: ['Rascunho', 'warning'], ATIVO: ['Ativo', 'ok'], SUSPENSO: ['Suspenso', 'critical'], ENCERRADO: 'Encerrado' };
const CARTEIRA = { PEDIDO: ['Em análise', 'warning'], APROVADO: ['Liberado', 'ok'], NEGADO: ['Negado', 'critical'], REVOGADO: 'Retirado' };
const COR = { VERDE: ['Verde', 'ok'], AMARELO: ['Amarelo', 'warning'], VERMELHO: ['Vermelho', 'critical'] };
const RECURSO = { SELLOUT: 'Venda (unidades e faturamento)', PRECO: 'Preço praticado', RUPTURA: 'Possível ruptura', PROMO: 'Promoções', SELLIN: 'Entradas (sell-in)', HORA: 'Venda por hora', CATEGORIA: 'Participação na categoria', EXPORTACAO: 'Exportação' };
const OCULTO = { PUBLICADA: 'Publicadas', POUCAS_LOJAS: 'Poucas lojas', DOMINANCIA: 'Uma loja domina', SECUNDARIA: 'Proteção do resto da região', TEMPORAL: 'Proteção entre períodos', PAI_OCULTO: 'Região maior oculta', DESLIGADO: 'Bairro desligado' };
const COBRANCA_IND = { ABERTA: ['Em aberto', 'warning'], PAGA: ['Paga', 'ok'], VENCIDA: ['Vencida', 'critical'], CANCELADA: 'Cancelada' };
const PARCEIRO = { REGISTRADO: ['Em teste', 'info'], HOMOLOGADO: ['Homologado', 'ok'], SUSPENSO: ['Suspenso', 'critical'] };

const lim = (c) => (v) => (Number(v) === -1 ? 'Ilimitado' : c.num(v));
const preco = (c) => (v) => (v === null || v === undefined || Number(v) < 0 ? 'Sob consulta' : Number(v) === 0 ? 'Grátis' : c.money(v));
const usd = (v) => (v === null || v === undefined ? '—' : `US$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`);
const cnpj = (v) => String(v || '').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') || '—';
const linhas = (r) => (Array.isArray(r) ? r : r?.content || []);
const pag = (c) => ({ page: Math.max(0, (Number(c.q.page) || 1) - 1) }); // o app conta as páginas a partir do zero
const rodape = (c, r) => c.paginas((r.number || 0) + 1, r.totalPages, r.totalElements);
const mercados = (l) => linhas(l).map((x) => [x.id, x.cnpj ? `${x.name} (${cnpj(x.cnpj)})` : x.name]);
const area = (a) => a.scope_ufs?.join(', ') || (a.scope_cities?.length ? `${a.scope_cities.length} cidades` : 'Brasil');
// O app guarda data e hora em UTC, sem o "Z" no fim.
const semZ = (b) => { for (const k of ['accessExpiresAt', 'trialEndsAt']) if (b[k]) b[k] = b[k].replace(/\.\d+Z$|Z$/, ''); return b; };
const feitoCom = (texto) => (r, ui) => ui.text(texto(r, ui), '');
const segredo = (titulo, pares) => (r, ui) => ui.card(ui.bold(titulo), ui.text('Copie agora: este segredo não aparece de novo.'), ...pares(r).map(([l, v]) => ui.html(`<p>${ui.esc(l)}</p>${ui.pre(v || '—')}`)));

const VAZIO = ['reason', 'Motivo (fica no histórico)', 'texto', { largo: true }];
const PLANO_CAMPO = ['plan', 'Plano', 'escolha', { opcoes: PLANO, req: true }];
const LIMITES = [['invoiceLimit', 'Notas por semana', 'int', { nulo: true }], ['branchLimit', 'Lojas', 'int', { nulo: true }], ['pdvPerBranchLimit', 'Caixas por loja', 'int', { nulo: true }], ['pdvLimit', 'Caixas no total', 'int', { nulo: true }], ['seatLimit', 'Usuários', 'int', { nulo: true }]];
const CONTA = [
  ['name', 'Nome', 'texto', { req: true }], ['cnpj', 'CNPJ', 'texto'], ['planType', 'Plano', 'escolha', { opcoes: PLANO, req: true }], ['billingStatus', 'Situação da cobrança', 'escolha', { opcoes: SITUACAO, req: true, padrao: 'ACTIVE' }],
  ['userSeatLimit', 'Limite de usuários', 'int', { dica: 'Vazio usa o do plano.' }], ['accessExpiresAt', 'Acesso até', 'fimdodia', { nulo: true }], ['trialEndsAt', 'Teste até', 'fimdodia', { nulo: true }],
  ['contactName', 'Contato', 'texto', { nulo: true }], ['contactEmail', 'E-mail do contato', 'email', { nulo: true }], ['contactPhone', 'Telefone', 'texto', { nulo: true }], ['notes', 'Observações internas', 'area', { nulo: true }],
];
// O app troca estes campos a cada gravação: a ação rápida reenvia o que já existe para não apagar.
const MANTER = [['contactName', '', 'oculto', { nulo: true }], ['contactEmail', '', 'oculto', { nulo: true }], ['contactPhone', '', 'oculto', { nulo: true }], ['notes', '', 'oculto', { nulo: true }]];
const DATAS = [['accessExpiresAt', '', 'oculto', { nulo: true }], ['trialEndsAt', '', 'oculto', { nulo: true }]];
const USUARIO = [['name', 'Nome', 'texto', { req: true }], ['email', 'E-mail', 'email', { req: true }], ['role', 'Papel', 'escolha', { opcoes: PAPEL, req: true, padrao: 'MARKET_OWNER' }], ['marketId', 'Mercado', 'escolha', { opcoes: (d) => d.mercados || [], nulo: true, nenhum: 'Nenhum (superadmin)' }], ['isActive', 'Acesso liberado', 'sim', { padrao: true }]];
const ACESSO = [['name', 'Nome', 'texto', { req: true }], ['email', 'E-mail', 'email', { req: true }], ['password', 'Senha provisória', 'senha', { req: true, dica: 'Pelo menos 10 caracteres.' }]];
const PRODUTO = [
  ['gtin', 'Código de barras', 'texto', { req: true, dica: '8 a 14 números' }], ['name', 'Nome', 'texto', { req: true, de: 'canonicalName', largo: true }], ['brand', 'Marca'], ['category', 'Categoria'], ['packageDescription', 'Embalagem'], ['unit', 'Unidade'],
  ['manufacturer', 'Fabricante'], ['ncm', 'NCM'], ['description', 'Descrição', 'area'], ['imageUrl', 'Endereço da imagem', 'texto', { largo: true }], ['provider', 'Origem', 'texto', { req: true, padrao: 'MANUAL_SUPER_ADMIN' }], ['providerProductId', 'Código na origem'],
  ['sourceLicense', 'Licença da origem', 'texto', { req: true, padrao: 'Cadastro manual do super admin' }], ['confidenceScore', 'Confiança (0 a 1)', 'dec', { req: true, padrao: 0.99 }], ['attributesJson', 'Atributos (JSON)', 'json'], ['rawPayload', 'Dados brutos (JSON)', 'json'],
];
const doProduto = (b) => ({ ...b, gtin: b.gtin.replace(/\D/g, ''), provider: b.provider.toUpperCase(), ...Object.fromEntries(['attributesJson', 'rawPayload'].filter((k) => b[k] !== undefined).map((k) => [k, JSON.stringify(b[k])])) });
const VENDEDOR_CAMPOS = [['legalName', 'Razão social', 'texto', { req: true, de: 'legal_name' }], ['tradeName', 'Nome fantasia', 'texto', { vazio: true, de: 'trade_name' }], ['monthlyFeeCents', 'Mensalidade (R$)', 'centavos', { de: 'monthly_fee_cents', padrao: 0 }], ['orderFeePct', 'Taxa por pedido (%)', 'dec', { de: 'order_fee_pct', padrao: 0, dica: 'Vale para os pedidos novos.' }], ['contactName', 'Contato', 'texto', { vazio: true, de: 'contact_name' }], ['contactEmail', 'E-mail', 'email', { vazio: true, de: 'contact_email' }], ['contactPhone', 'Telefone', 'texto', { vazio: true, de: 'contact_phone' }], ['notes', 'Observações internas', 'area', { vazio: true }]];
const INDUSTRIA_CAMPOS = [['legalName', 'Razão social', 'texto', { req: true, de: 'legal_name' }], ['tradeName', 'Nome fantasia', 'texto', { vazio: true, de: 'trade_name' }], ['gs1Prefixes', 'Prefixos GS1', 'lista', { vazio: true, de: 'gs1_prefixes', linhas: 2, dica: 'Do certificado GS1; decide o que é verde na carteira.' }], ['brands', 'Marcas', 'lista', { vazio: true, linhas: 2 }], ['contactName', 'Contato', 'texto', { vazio: true, de: 'contact_name' }], ['contactEmail', 'E-mail de cobrança', 'email', { vazio: true, de: 'contact_email' }], ['contactPhone', 'Telefone', 'texto', { vazio: true, de: 'contact_phone' }], ['notes', 'Observações internas', 'area', { vazio: true }]];
const CONTRATO_CAMPOS = [
  ['scopeUfs', 'Estados', 'lista', { vazio: true, de: 'scope_ufs', linhas: 2, dica: 'Siglas. Vazio, com cidades também vazias, é o Brasil inteiro.' }], ['scopeCities', 'Cidades (código IBGE)', 'lista', { vazio: true, de: 'scope_cities', linhas: 2 }], ['gtinLimit', 'Produtos no contrato', 'int', { req: true, de: 'gtin_limit', padrao: 50 }],
  ['baseFeeCents', 'Taxa base por mês (R$)', 'centavos', { de: 'base_fee_cents', dica: 'Vazio usa a do pacote.' }], ['pricePerGtinCents', 'Preço por produto por mês (R$)', 'centavos', { de: 'price_per_gtin_cents', dica: 'Cai 15% acima de 100 produtos e 30% acima de 500.' }], ['discountPct', 'Desconto (%)', 'dec', { de: 'discount_pct', padrao: 0 }], ['billingDay', 'Dia de vencimento (1 a 28)', 'int', { de: 'billing_day', padrao: 10 }],
  ['startsOn', 'Início', 'data', { de: 'starts_on' }], ['endsOn', 'Fim', 'data', { de: 'ends_on', dica: 'Vazio dura um ano.' }], ['signedDocumentRef', 'Contrato assinado (número ou link)', 'texto', { vazio: true, de: 'signed_document_ref', dica: 'Obrigatório para ativar.' }], ['allowNeighborhood', 'Detalhe por bairro', 'sim', { de: 'allow_neighborhood', padrao: true }],
  ['features', 'Recursos', 'varios', { opcoes: RECURSO, padrao: ['SELLOUT'] }], ['notes', 'Observações', 'area', { vazio: true }],
];
const doContrato = (b) => ({ ...b, features: [...new Set(['SELLOUT', ...b.features])] });
const DESCONTO = { DOCUMENTO: 'Documento de titularidade', LICENCA: 'Licença do titular' };
const ROTA_IA = [
  ['layer', 'Camada', 'escolha', { opcoes: CAMADA, req: true }], ['provider', 'Provedor', 'escolha', { opcoes: PROVEDOR }], ['model', 'Modelo', 'texto', { dica: 'Vazio usa o padrão do provedor.' }], ['creditsPerUse', 'Créditos por uso', 'dec', { req: true }], ['maxContextTokens', 'Teto de entrada (tokens)', 'int', { req: true }], ['maxOutputTokens', 'Teto de resposta (tokens)', 'int', { req: true }],
  ['temperature', 'Temperatura', 'dec', { req: true }], ['jevThreshold', 'Confiança mínima do Jev (0 a 1)', 'dec', { req: true }], ['inputPriceUsdM', 'US$ por milhão (entrada)', 'dec', { req: true }], ['outputPriceUsdM', 'US$ por milhão (saída)', 'dec', { req: true }], ['enabled', 'Ligada', 'sim'], ['shadow', 'Em sombra (só observa, não decide)', 'sim'],
];
const RESERVA = [['provider', 'Provedor', 'escolha', { opcoes: { OPENROUTER: 'OpenRouter', DEEPSEEK: 'DeepSeek' }, req: true, padrao: 'OPENROUTER' }], ['model', 'Modelo', 'texto', { req: true }], ['inputPriceUsdM', 'US$ por milhão (entrada)', 'dec', { req: true }], ['outputPriceUsdM', 'US$ por milhão (saída)', 'dec', { req: true }], ['enabled', 'Ligada', 'sim', { padrao: true }]];
const IMAGEM = 'image/png,image/jpeg,image/webp';
// Retângulo na tela em porcentagem; no app, de 0 a 1.
const doRetangulo = (s, nome) => { const n = s.trim().split(/[\s;x]+/).map((x) => Number(x.replace(',', '.'))); if (n.length !== 4 || n.some((x) => !(x >= 0 && x <= 100))) throw new Error(`Área "${nome}": escreva quatro números de 0 a 100 (esquerda, topo, largura, altura).`); const [x, y, w, h] = n.map((v) => Math.round(v * 100) / 10000); return { x, y, w, h }; };
const praTela = (r) => (r ? [r.x, r.y, r.w, r.h].map((v) => String(Math.round(v * 10000) / 100).replace('.', ',')).join(' ') : '');
const AREAS = Object.entries(AREA).map(([k, l]) => [k, l, 'texto', { ex: '5 20 90 60', dica: 'Esquerda, topo, largura e altura, em % da arte. Vazio tira a área.' }]);
const doArea = (b) => ({ regions: Object.fromEntries(Object.entries(b).filter(([, v]) => v).map(([k, v]) => [k, doRetangulo(v, AREA[k])])) });

const fatura = (c) => [['Mercado', (x) => (x.market ? c.link(x.market.name, `cliente/${x.market.id}`) : '—')], ['Número', 'invoiceNumber'], ['Situação', 'status', c.status(FATURA)], ['Valor', 'amountDueCents', c.money], ['Pago', 'amountPaidCents', c.money], ['Vencimento', 'dueDate', c.day], ['Paga em', 'paidAt', c.day], ['Abrir', (x) => c.join(x.hostedInvoiceUrl && c.ext(x.hostedInvoiceUrl, 'Fatura'), x.invoicePdfUrl && c.ext(x.invoicePdfUrl, 'PDF'))], ['Ação', (x) => (x.status === 'open' ? c.acao('reenviarFatura', { id: x.id }) : '—')]];
const assinatura = (c) => [
  ['Mercado', (x) => c.lines(c.link(x.marketName, `cliente/${x.marketId}`), c.muted(x.parentMarketName ? `Filial de ${x.parentMarketName}` : cnpj(x.cnpj)))], ['Plano', (x) => c.lines(plano(x.planCode), x.unlimited && c.pill('Sem limites'))], ['Situação', (x) => c.lines(c.status(COBRANCA)(x.billingStatus), !x.active && c.pill('Bloqueada', 'critical'))],
  ['Notas na semana', (x) => c.lines(`${c.num(x.invoicesUsed)} de ${lim(c)(x.invoiceLimit)}`, x.limitReached && c.pill('No limite', 'critical'), x.invoicesRejected > 0 && c.muted(`${c.num(x.invoicesRejected)} de fora`))], ['Lojas', (x) => `${c.num(x.branchCount)} de ${lim(c)(x.branchLimit)}`], ['Caixas', (x) => `${c.num(x.pdvCount)} de ${lim(c)(x.pdvLimit)}`], ['Usuários', (x) => `${c.num(x.seatCount)} de ${lim(c)(x.seatLimit)}`], ['Última nota', 'lastIngestAt', c.when],
];
const tarefas = (c, comMercado) => [comMercado && ['Mercado', (x) => (x.market ? c.link(x.market.name, `cliente/${x.market.id}`) : '—')], ['Tarefa', (x) => c.lines(c.bold(x.title), c.muted(x.description))], ['Prioridade', 'priority', c.status(PRIORIDADE)], ['Prazo', 'dueDate', c.day], ['Responsável', 'assigneeEmail'], ['Ações', (x) => (x.status === 'OPEN' ? [c.acao('concluirTarefa', { id: x.id }), c.acao('cancelarTarefa', { id: x.id })] : c.status({ DONE: ['Feita', 'ok'], CANCELLED: 'Cancelada' })(x.status))]].filter(Boolean);
const rodadas = (c) => [['Situação', 'status', c.status(ROBO)], ['Fonte', (x) => c.link(x.sources?.join(', ') || 'Ver', `rodada/${x.id}`)], ['Quando', (x) => c.when(x.startedAt || x.requestedAt)], ['Fim', 'finishedAt', c.when], ['Captados', 'scannedProducts', c.num], ['Importados', 'importedProducts', c.num], ['Erros', 'errors', c.num], ['Mensagem', 'message'], ['Quem', 'triggeredBy'], ['Ações', (x) => [['QUEUED', 'RUNNING'].includes(x.status) ? c.acao('pararRodada', { id: x.id }) : '', x.sources?.length === 1 ? c.acao('repetirRodada', { id: x.id }) : '']]];
const listaMercados = async (c) => mercados(await c.get('GET /super-admin/markets', {}, { size: 200 }));

module.exports = {
  id: 'mercadoflow',
  raiz: '/internal',
  paginas: [
    {
      id: '', nome: 'Visão geral',
      async ver(c) {
        const [o, a, r] = await Promise.all([c.get('GET /super-admin/overview'), c.tentar('GET /admin/stats'), c.tentar('GET /super-admin/billing/revenue')]);
        return [
          c.stats([['Contas', c.num(o.totalMarkets), '', `${c.num(o.activeMarkets)} ativas`], ['Em teste', c.num(o.trialMarkets)], ['Em atraso', c.num(o.pastDueMarkets), o.pastDueMarkets ? 'critical' : ''], ['Vencem em 7 dias', c.num(o.expiringMarkets), o.expiringMarkets ? 'warning' : ''], ['Pendentes', c.num(o.pendingMarkets)], ['Suspensas', c.num(o.suspendedMarkets)], r && ['Receita por mês', c.money(r.mrrCents), '', `${c.num(r.payingAccounts)} pagantes`], r && ['Exceções abertas', c.num(r.openExceptions), r.openExceptions ? 'critical' : '']]),
          c.section('Pessoas e catálogo', c.kv([['Usuários', `${c.num(o.totalUsers)} (${c.num(o.activeUsers)} ativos, ${c.num(o.blockedUsers)} bloqueados)`], ['Usuários sem conta', c.num(o.orphanUsers)], ['Usuários permitidos', `${c.num(o.seatUsedTotal)} de ${c.num(o.seatLimitTotal)}`], ['Produtos no catálogo', c.num(o.totalCatalogProducts)], ['Fichas de produto', c.num(o.totalCatalogEnrichments)], a && ['Vendas observadas', c.num(a.productObservations)]])),
        ];
      },
    },
    {
      id: 'contas', nome: 'Contas',
      async ver(c) {
        const r = await c.get('GET /super-admin/markets', {}, { search: c.q.search, planType: c.q.planType, billingStatus: c.q.billingStatus, active: c.q.active, ...pag(c) });
        return [
          c.filtros([['search', 'Buscar por nome ou CNPJ'], ['planType', 'Plano', 'escolha', { opcoes: PLANO, nenhum: 'Todos' }], ['billingStatus', 'Situação', 'escolha', { opcoes: SITUACAO, nenhum: 'Todas' }], ['active', 'Acesso', 'escolha', { opcoes: { true: 'Liberado', false: 'Bloqueado' }, nenhum: 'Todos' }]]),
          c.acao('criarConta', {}, { planType: 'FREE' }),
          c.table(r.content, [['Conta', (x) => c.lines(c.link(x.name, `conta/${x.id}`, { nome: x.name }), c.muted(cnpj(x.cnpj)))], ['Plano', 'planType', plano], ['Acesso', (x) => c.lines(c.status(COBRANCA)(x.accessStatus), c.muted(x.accessReason))], ['Usuários', (x) => `${c.num(x.activeUsersCount)} de ${x.userSeatLimit ? c.num(x.userSeatLimit) : 'sem limite'}`], ['Acesso até', 'accessExpiresAt', c.day], ['Contato', (x) => c.lines(x.contactName, c.muted(x.contactEmail), c.muted(x.contactPhone))], ['Criada em', 'createdAt', c.day]], { empty: 'Nenhuma conta encontrada.' }),
          rodape(c, r),
        ];
      },
    },
    {
      id: 'conta', nome: 'Conta', menu: 'contas', oculta: true,
      async ver(c) {
        const [l, u] = await Promise.all([c.get('GET /super-admin/markets', {}, { size: 200, search: c.q.nome }), c.get('GET /super-admin/users', {}, { marketId: c.id, size: 200 })]);
        const m = linhas(l).find((x) => x.id === c.id) || linhas(await c.get('GET /super-admin/markets', {}, { size: 200 })).find((x) => x.id === c.id);
        if (!m) return c.notice('Conta não encontrada.', 'critical');
        const p = { id: c.id }, v = { ...m, planType: ANTIGO[m.planType] || m.planType };
        c.titulo(m.name, cnpj(m.cnpj), [c.url('contas'), 'Contas']);
        return [
          c.stats([['Acesso', c.status(COBRANCA)(m.accessStatus)], ['Plano', plano(m.planType)], ['Usuários', `${c.num(m.activeUsersCount)} de ${c.num(m.usersCount)}`], ['Acesso até', c.day(m.accessExpiresAt)], ['Teste até', c.day(m.trialEndsAt)]]), m.accessReason ? c.text(m.accessReason) : '',
          c.row(c.botao('Assinatura, uso e histórico', `cliente/${c.id}`), c.botao('Carteira de IA', `carteira/${c.id}`)),
          c.section('Ações rápidas', c.acao('liberarTeste', p, v), c.acao('ativarConta', p, v), m.isActive ? c.acao('bloquearConta', p, v) : c.acao('desbloquearConta', p, v)),
          c.section('Dados da conta', c.acao('salvarConta', p, v, {}, { aberto: true, semTitulo: true })),
          c.section('Usuários', c.table(u.content, [['Pessoa', (x) => c.lines(c.link(x.name, `usuario/${x.id}`, { email: x.email }), c.muted(x.email))], ['Papel', 'role', c.label(PAPEL)], ['Acesso', (x) => (x.isActive ? c.pill('Liberado', 'ok') : c.pill('Bloqueado', 'critical'))], ['Último acesso', 'lastLoginAt', c.when]], { empty: 'Nenhum usuário.' }), c.acao('criarUsuario', {}, { marketId: c.id }, { mercados: mercados([m]) })),
        ];
      },
    },
    {
      id: 'usuarios', nome: 'Usuários',
      async ver(c) {
        const [r, l] = await Promise.all([c.get('GET /super-admin/users', {}, { search: c.q.search, role: c.q.role, active: c.q.active, marketId: c.q.marketId, ...pag(c) }), listaMercados(c)]);
        return [
          c.filtros([['search', 'Buscar por nome ou e-mail'], ['role', 'Papel', 'escolha', { opcoes: PAPEL, nenhum: 'Todos' }], ['active', 'Acesso', 'escolha', { opcoes: { true: 'Liberado', false: 'Bloqueado' }, nenhum: 'Todos' }], ['marketId', 'Mercado', 'escolha', { opcoes: l, nenhum: 'Todos' }]]),
          c.acao('criarUsuario', {}, {}, { mercados: l }),
          c.table(r.content, [['Pessoa', (x) => c.lines(c.link(x.name, `usuario/${x.id}`, { email: x.email }), c.muted(x.email))], ['Papel', 'role', c.label(PAPEL)], ['Mercado', (x) => (x.marketId ? c.lines(c.link(x.marketName, `conta/${x.marketId}`, { nome: x.marketName }), c.muted(plano(x.marketPlan))) : '—')], ['Acesso', (x) => c.lines(x.isActive ? c.pill('Liberado', 'ok') : c.pill('Bloqueado', 'critical'), c.status(COBRANCA)(x.accessStatus), c.muted(x.accessReason))], ['Último acesso', 'lastLoginAt', c.when]], { empty: 'Ninguém encontrado.' }),
          rodape(c, r),
        ];
      },
    },
    {
      id: 'usuario', nome: 'Usuário', menu: 'usuarios', oculta: true,
      async ver(c) {
        const [r, l] = await Promise.all([c.get('GET /super-admin/users', {}, { search: c.q.email, size: 200 }), listaMercados(c)]);
        const u = linhas(r).find((x) => x.id === c.id);
        if (!u) return c.notice('Usuário não encontrado.', 'critical');
        const p = { id: c.id };
        c.titulo(u.name, u.email, [c.url('usuarios'), 'Usuários']);
        return [
          c.kv([['Papel', PAPEL[u.role] || u.role], ['Mercado', u.marketId ? c.link(u.marketName, `conta/${u.marketId}`, { nome: u.marketName }) : '—'], ['Acesso', u.isActive ? c.pill('Liberado', 'ok') : c.pill('Bloqueado', 'critical')], ['Criado em', c.when(u.createdAt)], ['Último acesso', c.when(u.lastLoginAt)]]),
          c.section('Administrar', c.acao(u.isActive ? 'bloquearUsuario' : 'liberarUsuario', p), c.acao('trocarPapel', p, u), c.acao('salvarUsuario', p, u, { mercados: l })),
        ];
      },
    },
    {
      id: 'clientes', nome: 'Clientes',
      async ver(c) {
        const l = await c.get('GET /super-admin/crm/customers'), q = String(c.q.busca || '').toLowerCase();
        const v = l.filter((x) => (!q || `${x.name} ${x.cnpj} ${x.contactEmail}`.toLowerCase().includes(q)) && (!c.q.faixa || x.healthBand === c.q.faixa));
        return [
          c.stats([['Clientes', c.num(l.length)], ['Em risco', c.num(l.filter((x) => x.healthBand === 'RISCO').length), 'critical'], ['Atenção', c.num(l.filter((x) => x.healthBand === 'ATENCAO').length), 'warning'], ['Vencido', c.money(l.reduce((s, x) => s + (x.overdueCents || 0), 0))]]),
          c.filtros([['busca', 'Nome, CNPJ ou e-mail'], ['faixa', 'Saúde', 'escolha', { opcoes: FAIXA, nenhum: 'Todas' }]]),
          c.row(c.baixar('Clientes em planilha', 'clientes'), c.baixar('Faturas em planilha', 'faturas'), c.baixar('Vencidos em planilha', 'vencidos')), c.acao('atualizarSaude'),
          c.table(v, [['Cliente', (x) => c.lines(c.link(x.name, `cliente/${x.marketId}`), c.muted(cnpj(x.cnpj)))], ['Saúde', (x) => c.lines(c.status(FAIXA)(x.healthBand), c.muted(`${c.num(x.healthScore)} de 100`))], ['Plano', (x) => c.lines(x.planName, c.muted(preco(c)(x.monthlyPriceCents)))], ['Situação', (x) => c.lines(c.status(COBRANCA)(x.billingStatus), !x.active && c.pill('Bloqueado', 'critical'))], ['Uso', (x) => c.lines(`${c.num(x.invoicesUsed)} notas`, x.usagePercent >= 0 && c.muted(c.pct(x.usagePercent)))], ['Lojas e caixas', (x) => `${c.num(x.branchCount)} / ${c.num(x.pdvCount)}`], ['Vencido', 'overdueCents', c.money], ['Responsável', 'accountOwnerEmail']], { empty: 'Nenhum cliente.' }),
        ];
      },
    },
    {
      id: 'cliente', nome: 'Cliente', menu: 'clientes', oculta: true,
      async ver(c) {
        const p = { id: c.id };
        const [r, f, s, u, h, i, n, k, l] = await Promise.all([
          c.get('GET /super-admin/crm/customers/:id', p), c.tentar('GET /super-admin/billing/accounts/:id', p), c.tentar('GET /super-admin/billing/subscriptions/:id', p), c.tentar('GET /super-admin/subscriptions/:id/usage', p), c.tentar('GET /super-admin/subscriptions/:id/history', p),
          c.tentar('GET /super-admin/subscriptions/:id/invoices', p), c.tentar('GET /super-admin/subscriptions/:id/network', p), c.tentar('GET /super-admin/subscriptions/:id/contract', p), listaMercados(c),
        ]);
        c.titulo(r.name, [cnpj(r.cnpj), r.city, r.state].filter(Boolean).join(' · '), [c.url('clientes'), 'Clientes']);
        const contrato = k?.contract ?? (k?.id ? k : r.contract), uso = u || r.usage;
        return [
          c.stats([['Situação', c.status(COBRANCA)(r.billingStatus), '', r.active ? '' : 'acesso bloqueado'], ['Plano', r.planName, '', preco(c)(r.monthlyPriceCents)], ['Saúde', c.status(FAIXA)(r.health?.band), '', `${c.num(r.health?.score)} de 100`], ['Em aberto', c.money(r.openCents)], ['Vencido', c.money(r.overdueCents), r.overdueCents ? 'critical' : ''], ['Já pagou', c.money(r.lifetimeCents)], ['Cliente há', `${c.num(r.customerDays)} dias`]]),
          r.health?.reasons?.length ? c.text(r.health.reasons.join('; ')) : '', f?.subscription?.bannerMessage ? c.notice(f.subscription.bannerMessage, 'warning') : '',
          c.row(c.botao('Dados da conta e usuários', `conta/${c.id}`, { nome: r.name }), c.botao('Carteira de IA', `carteira/${c.id}`)),
          c.kv([['Contato', c.lines(r.contactName, r.contactEmail, r.contactPhone)], ['Responsável', r.accountOwnerEmail], ['Assinatura', c.lines(c.status(COBRANCA)(f?.subscription?.status), c.muted(f?.subscription?.provider), c.muted(f?.subscription?.paymentMethod))], ['Teste até', c.day(f?.subscription?.trialEndsAt)], ['Pago até', c.day(f?.subscription?.currentPeriodEnd || s?.currentPeriodEnd)], ['Créditos de IA', c.num(f?.wallet?.available ?? f?.wallet?.balance)]]),
          uso ? c.section('Uso', c.table([uso], [['Notas na semana', (x) => `${c.num(x.invoicesUsed)} de ${lim(c)(x.invoiceLimit)}`], ['De fora', 'invoicesRejected', c.num], ['Acervo', 'historicalIngested', c.num], ['Lojas', (x) => `${c.num(x.branchCount)} de ${lim(c)(x.branchLimit)}`], ['Caixas', (x) => `${c.num(x.pdvCount)} de ${lim(c)(x.pdvLimit)}`], ['Usuários', (x) => `${c.num(x.seatCount)} de ${lim(c)(x.seatLimit)}`], ['Histórico (dias)', 'historyDays', lim(c)]])) : '',
          c.section('Assinatura', c.acao('trocarPlano', p, { plan: ANTIGO[r.planCode] || r.planCode }), c.acao('trocarSituacao', p, { status: r.billingStatus }), c.acao('ajustarLimites', p), c.acao('prorrogarTeste', p), c.acao('cortesia', p), c.acao('darCreditos', p), c.acao('trocarSemCobrar', p)),
          c.section('Contrato de rede', contrato ? c.kv([['Situação', c.status({ ACTIVE: ['Ativo', 'ok'], SUSPENDED: ['Suspenso', 'critical'], ENDED: 'Encerrado' })(contrato.status)], ['Valor por mês', c.money(contrato.monthlyPriceCents)], ['Prazo para pagar', `${c.num(contrato.daysUntilDue)} dias`], ['Desde', c.day(contrato.startedAt)], ['Contato', c.lines(contrato.contactName, contrato.contactEmail)], ['Observações', contrato.notes]]) : c.text('Sem contrato.'), c.acao('salvarContrato', p, contrato || {}), contrato && contrato.status !== 'ENDED' ? c.acao('encerrarContrato', p) : ''),
          c.section('Lojas da rede', c.table(n, [['Loja', (x) => c.lines(c.link(x.name, `cliente/${x.marketId}`), c.muted(x.branchLabel || cnpj(x.cnpj)))], ['Tipo', (x) => (x.headquarters ? 'Matriz' : 'Filial')], ['Caixas', 'pdvCount', c.num], ['Usuários', 'seatCount', c.num], ['Ação', (x) => (x.headquarters ? '—' : c.acao('soltarFilial', { filial: x.marketId }))]], { empty: 'Só esta loja.' }), c.acao('ligarFilial', p, {}, { mercados: l })),
          c.section('Tarefas', c.table(r.tasks, tarefas(c), { empty: 'Nenhuma tarefa.' }), c.acao('criarTarefa', p)),
          c.section('Relacionamento', c.acao('registrarContato', p), c.acao('trocarResponsavel', p, r), c.table(r.timeline, [['Quando', 'createdAt', c.when], ['Tipo', 'activityType', c.label(HISTORICO)], ['O quê', (x) => c.lines(c.bold(x.title), c.muted(x.body))], ['Quem', (x) => (x.automated ? 'Automático' : x.actorEmail)]], { empty: 'Nada registrado.' })),
          c.section('Faturas', c.table(i || r.invoices, fatura(c).slice(1), { empty: 'Nenhuma fatura.' })),
          f ? [
            c.section('Pagamentos', c.table(f.payments, [['Pago em', 'paid_at', c.when], ['Valor', 'value_cents', c.money], ['O quê', 'kind', c.label({ SUBSCRIPTION: 'Assinatura', AI: 'Créditos de IA' })], ['Forma', 'method'], ['Por onde', 'provider']], { empty: 'Nenhum pagamento.' })),
            c.section('Avisos enviados', c.table(f.notices, [['Quando', 'created_at', c.when], ['Aviso', 'title'], ['E-mail', 'emailed_at', c.when], ['WhatsApp', 'whatsapp_at', c.when], ['Lido', 'read_at', c.when]], { empty: 'Nenhum aviso.' })),
            f.exits?.length ? c.section('Saídas', c.table(f.exits, [['Quando', 'created_at', c.day], ['O que fez', (x) => (x.outcome === 'PAUSED' ? 'Pausou' : 'Cancelou')], ['Motivo', 'reason', c.label(SAIDA)], ['Comentário', 'comment']])) : '',
            f.exceptions?.length ? c.section('Exceções', c.table(f.exceptions, [['Tipo', 'kind', c.label(EXCECAO)], ['Detalhe', 'detail'], ['Situação', 'status', c.status({ OPEN: ['Aberta', 'critical'], RESOLVED: ['Resolvida', 'ok'] })]])) : '',
          ] : '',
          c.section('Histórico da assinatura', c.table(h || r.subscriptionEvents, [['Quando', 'createdAt', c.when], ['O quê', (x) => c.lines(c.human(String(x.eventType).toLowerCase()), x.fromPlan !== x.toPlan && c.muted(`${plano(x.fromPlan)} → ${plano(x.toPlan)}`), x.fromStatus !== x.toStatus && c.muted(`${SITUACAO[x.fromStatus] || x.fromStatus || '—'} → ${SITUACAO[x.toStatus] || x.toStatus || '—'}`))], ['Motivo', 'reason'], ['Quem', 'actorEmail']], { empty: 'Nada ainda.' })),
        ];
      },
    },
    {
      id: 'tarefas', nome: 'Tarefas',
      async ver(c) { return c.table(await c.get('GET /super-admin/crm/tasks'), tarefas(c, true), { empty: 'Nenhuma tarefa aberta.' }); },
    },
    {
      id: 'assinaturas', nome: 'Assinaturas',
      async ver(c) {
        const [o, l, cand, sus] = await Promise.all([c.get('GET /super-admin/subscriptions/overview'), c.get('GET /super-admin/subscriptions'), c.get('GET /super-admin/subscriptions/upgrade-candidates'), c.tentar('GET /super-admin/subscriptions/suspected-networks')]);
        const m = o.metrics, q = String(c.q.busca || '').toLowerCase();
        const v = linhas(l).filter((x) => (!q || `${x.marketName} ${x.cnpj} ${x.contactEmail}`.toLowerCase().includes(q)) && (!c.q.plano || x.planCode === c.q.plano) && (!c.q.situacao || x.billingStatus === c.q.situacao));
        return [
          c.stats([['Contas', c.num(m.totalMarkets), '', `${c.num(m.activeMarkets)} ativas`], ['Grátis', c.num(m.freeMarkets)], ['Essencial', c.num(m.essencialMarkets)], ['Profissional', c.num(m.profissionalMarkets)], ['Rede', c.num(m.redeMarkets)], ['No limite', c.num(m.marketsAtLimit), m.marketsAtLimit ? 'critical' : '', `${c.num(m.marketsNearLimit)} perto`], ['Conversão', c.pct(m.conversionRatePercent)], ['Notas na semana', c.num(m.invoicesThisCycle), '', `${c.num(m.invoicesRejectedThisCycle)} de fora`]]),
          c.section('Prontas para subir de plano', c.table(cand, assinatura(c), { empty: 'Nenhuma agora.' })),
          c.section('Todas', c.filtros([['busca', 'Nome, CNPJ ou e-mail'], ['plano', 'Plano', 'escolha', { opcoes: PLANO, nenhum: 'Todos' }], ['situacao', 'Situação', 'escolha', { opcoes: SITUACAO, nenhum: 'Todas' }]]), c.table(v, assinatura(c), { empty: 'Nenhuma assinatura.' })),
          sus?.length ? c.section('Possíveis redes soltas', c.text('Contas separadas com o mesmo CNPJ raiz.'), ...sus.map((x) => c.fold(`${x.cnpjRoot}: ${c.num(x.accountCount)} contas, ${c.num(x.totalPdvs)} caixas`, c.table(x.accounts, [['Conta', (y) => c.link(y.name, `cliente/${y.marketId}`)], ['CNPJ', 'cnpj', cnpj], ['Tipo', (y) => (y.headquarters ? 'Matriz' : 'Filial ou solta')], ['Caixas', 'pdvCount', c.num]])))) : '',
        ];
      },
    },
    {
      id: 'planos', nome: 'Planos e preços',
      async ver(c) {
        const [l, h, f, a, v] = await Promise.all([c.get('GET /super-admin/subscriptions/catalog'), c.get('GET /super-admin/subscriptions/catalog/price-history'), c.get('GET /super-admin/billing/features'), c.get('GET /super-admin/billing/addons'), c.tentar('GET /super-admin/subscriptions/plans')]);
        return [
          c.section('Planos', c.table(l, [['Plano', (x) => c.lines(c.bold(x.displayName), c.muted(x.description), !x.isActive && c.pill('Desligado', 'critical'), !x.purchasable && c.pill('Só com o comercial'))], ['Preço', 'monthlyPriceCents', preco(c)], ['Notas por semana', 'monthlyInvoiceLimit', lim(c)], ['Lojas', 'branchLimit', lim(c)], ['Caixas', (x) => `${lim(c)(x.pdvPerBranchLimit)} por loja, ${lim(c)(x.pdvLimit)} no total`], ['Usuários', 'userSeatLimit', lim(c)], ['Histórico (dias)', 'historyRetentionDays', lim(c)], ['Ações', (x) => [c.acao('mudarPreco', { codigo: x.code }, { priceCents: x.monthlyPriceCents >= 0 ? x.monthlyPriceCents : undefined }), c.acao('editarPlano', { codigo: x.code }, x)]]]), v ? c.fold('Como o cliente vê', c.table(v, [['Plano', 'name'], ['Preço', 'monthlyPriceCents', preco(c)], ['Contas', 'marketCount', c.num], ['Destaques', (x) => x.highlights?.join('; ')]])) : ''),
          c.section('O que cada plano dá', c.text('Mudou aqui, vale na hora para todos os assinantes do plano.'), c.table(f.definitions, [['Recurso', (d) => c.lines(c.link(d.label, `recurso/${encodeURIComponent(d.key)}`), c.muted(d.group))], ...Object.entries(PLANO).map(([k, n]) => [n, (d) => { const x = f.plans[k]?.find((y) => y.key === d.key); return !x?.enabled ? 'Não' : d.kind === 'BOOL' ? c.pill('Sim', 'ok') : `${lim(c)(x.amount)} ${d.unit || ''}`; }])])),
          c.section('Adicionais', c.table(a, [['Adicional', (x) => c.lines(c.bold(x.name), c.muted(x.code))], ['Por mês', 'monthly_price_cents', c.money], ['Ligado', 'active', c.yes], ['Ação', (x) => c.acao('salvarAdicional', { codigo: x.code }, x)]], { empty: 'Nenhum adicional.' })),
          c.section('Histórico de preços', c.table(h, [['Quando', 'createdAt', c.when], ['Plano', 'planCode', plano], ['De', 'fromPriceCents', preco(c)], ['Para', 'toPriceCents', preco(c)], ['Motivo', 'reason'], ['Quem', 'actorEmail']], { empty: 'Nenhuma mudança.' })),
          c.section('Mudanças de recursos', c.table(f.changes, [['Quando', 'created_at', c.when], ['Plano', 'plan_code', plano], ['Recurso', 'feature_key'], ['De', 'old_value'], ['Para', 'new_value'], ['Quem', 'actor']], { empty: 'Nenhuma mudança.' })),
        ];
      },
    },
    {
      id: 'recurso', nome: 'Recurso dos planos', menu: 'planos', oculta: true,
      async ver(c) {
        const f = await c.get('GET /super-admin/billing/features'), d = f.definitions.find((x) => x.key === c.id);
        if (!d) return c.notice('Recurso não encontrado.', 'critical');
        c.titulo(d.label, d.group, [c.url('planos'), 'Planos e preços']);
        return Object.entries(PLANO).map(([k, n]) => c.acao(d.kind === 'BOOL' ? 'recursoLigado' : 'recursoNumero', { plan: k, feature: c.id }, f.plans[k]?.find((x) => x.key === c.id) || {}, {}, { rotulo: `Plano ${n}`, aberto: true }));
      },
    },
    {
      id: 'contratos', nome: 'Contratos e a receber',
      async ver(c) {
        const [l, r] = await Promise.all([c.get('GET /super-admin/subscriptions/contracts'), c.get('GET /super-admin/subscriptions/receivables')]);
        const s = r.summary;
        return [
          c.stats([['Em aberto', c.money(s.openCents), '', c.plural(s.openCount, 'fatura', 'faturas')], ['Vencido', c.money(s.overdueCents), s.overdueCents ? 'critical' : '', c.plural(s.overdueCount, 'fatura', 'faturas')], ['Maior atraso', `${c.num(s.worstDelayDays)} dias`], ['Recebido em 30 dias', c.money(s.paidLast30DaysCents)], ['Recebido em 90 dias', c.money(s.paidLast90DaysCents)]]),
          c.section('Contratos de rede', c.table(l, [['Cliente', (x) => (x.market ? c.link(x.market.name, `cliente/${x.market.id}`) : '—')], ['Por mês', 'monthlyPriceCents', c.money], ['Prazo', (x) => `${c.num(x.daysUntilDue)} dias`], ['Situação', 'status', c.status({ ACTIVE: ['Ativo', 'ok'], SUSPENDED: ['Suspenso', 'critical'], ENDED: 'Encerrado' })], ['Desde', 'startedAt', c.day], ['Contato', (x) => c.lines(x.contactName, c.muted(x.contactEmail))]], { empty: 'Nenhum contrato. Para criar, abra o cliente.' })),
          c.section('Faturas vencidas', c.table(r.overdue, fatura(c), { empty: 'Nenhuma.' })), c.section('Faturas em aberto', c.table(r.open, fatura(c), { empty: 'Nenhuma.' })),
        ];
      },
    },
    {
      id: 'receita', nome: 'Receita e exceções',
      async ver(c) {
        const [r, x, b, s] = await Promise.all([c.get('GET /super-admin/billing/revenue'), c.get('GET /super-admin/billing/exceptions', {}, { status: c.q.todas ? undefined : 'OPEN' }), c.get('GET /super-admin/subscriptions/reports/billing'), c.get('GET /super-admin/billing/exits')]);
        const conta = [['Cliente', (y) => c.link(y.marketName, `cliente/${y.marketId}`)], ['Plano', 'planName'], ['Por mês', 'monthlyPriceCents', c.money], ['Situação', 'billingStatus', c.status(COBRANCA)], ['Cobrança automática', 'hasAutomaticBilling', c.yes], ['Pago até', 'currentPeriodEnd', c.day], ['Vai cancelar', 'cancelAtPeriodEnd', c.yes]];
        return [
          c.stats([['Receita por mês', c.money(r.mrrCents), '', `${c.num(r.payingAccounts)} pagantes`], ['Por ano', c.money(b.arrCents)], ['Recebido no mês', c.money(r.receivedThisMonthCents), '', `${c.money(r.receivedSubscriptionsThisMonthCents)} assinaturas, ${c.money(r.receivedCreditsThisMonthCents)} créditos`], ['Previsão do mês', c.money(r.forecastMonthCents)], ['Créditos em 30 dias', c.money(r.creditsLast30Cents)], ['Saídas em 30 dias', c.pct(r.churnRate30), '', c.plural(r.churned30, 'conta', 'contas')], ['Teste para pago', c.pct(r.trialConversionRate), '', `${c.num(r.trialsConverted)} de ${c.num(r.trialsFinished)}; ${c.num(r.trialsRunning)} em teste`], ['Valor médio', c.money(b.averageTicketCents)], ['Em atraso', c.money(b.pastDueCents), b.pastDueCents ? 'critical' : '', c.plural(b.pastDueAccounts, 'conta', 'contas')], ['Vão cancelar', c.num(b.cancelingAccounts)]]),
          c.section('Exceções a resolver', c.text('Só o que o automático não resolveu.'), c.filtros([['todas', 'Mostrar as resolvidas', 'sim']]), c.table(x, [['Tipo', 'kind', c.label(EXCECAO)], ['Cliente', 'market_name'], ['Detalhe', (y) => c.lines(y.detail, c.muted(y.provider_ref))], ['Quando', 'created_at', c.when], ['Ação', (y) => (y.status === 'OPEN' ? c.acao('resolverExcecao', { id: y.id }) : c.lines(c.pill('Resolvida', 'ok'), c.muted([y.resolved_by, y.resolution].filter(Boolean).join(': '))))]], { empty: 'Nada para resolver.' })),
          c.section('Por plano', c.table(r.mrrByPlan, [['Plano', 'plan_code', plano], ['Contas', 'accounts', c.num], ['Por mês', 'cents', c.money]], { empty: 'Nenhuma conta pagante.' })), c.section('Por adicional', c.table(r.mrrByAddon, [['Adicional', 'name'], ['Quantidade', 'quantity', c.num], ['Por mês', 'cents', c.money]], { empty: 'Nenhum adicional contratado.' })),
          c.section('Atraso por idade', c.table(r.delinquency, [['Faixa', 'bucket'], ['Contas', 'accounts', c.num], ['Valor', 'cents', c.money]], { empty: 'Ninguém em atraso.' })),
          c.section('Em plano pago sem cobrança', c.table(b.unbilled, conta, { empty: 'Nenhuma.' })), c.section('Maiores contas', c.table(b.topAccounts, conta, { empty: 'Nenhuma.' })),
          c.section('Por que saíram', c.table(s, [['Quando', 'created_at', c.day], ['Cliente', 'market_name'], ['O que fez', (y) => (y.outcome === 'PAUSED' ? 'Pausou' : 'Cancelou')], ['Motivo', 'reason', c.label(SAIDA)], ['Comentário', 'comment']], { empty: 'Nenhum cancelamento ou pausa.' })),
        ];
      },
    },
    {
      id: 'cobranca', nome: 'Asaas e regras',
      async ver(c) {
        const [a, s] = await Promise.all([c.get('GET /super-admin/billing/asaas'), c.get('GET /super-admin/billing/settings')]);
        return [
          a.configured ? '' : c.notice('Falta a chave do Asaas. Cadastre em Chaves e canais.', 'warning'), a.sandbox ? c.notice('A chave é de teste (sandbox): nenhum pagamento é de verdade.', 'warning') : '',
          c.section('Pix e boleto (Asaas)', c.kv([['Chave', a.configured ? c.pill('Configurada', 'ok') : c.pill('Falta', 'critical')], ['Avisos de pagamento', a.webhookRegistered ? c.lines(c.pill('Conectados', 'ok'), c.muted(c.when(a.webhookAt))) : c.pill('Não conectados', 'critical')], ['Endereço dos avisos', a.webhookUrl]]), c.acao('conectarAvisos')),
          c.section('Nota fiscal de serviço', c.acao('salvarNota', {}, a, {}, { aberto: true, semTitulo: true })),
          c.section('Regras da assinatura', c.acao('salvarRegras', {}, s, {}, { aberto: true, semTitulo: true }), c.acao('rodarCiclo')),
        ];
      },
    },
    {
      id: 'regua', nome: 'Régua de cobrança',
      async ver(c) {
        const [r, l] = await Promise.all([c.get('GET /super-admin/crm/dunning/rules'), c.get('GET /super-admin/crm/dunning/logs')]);
        return [
          c.acao('rodarRegua'), c.acao('salvarRegra', {}, { isActive: true }),
          c.table(r, [['Regra', 'name', c.bold], ['Quando', (x) => (x.daysOffset < 0 ? `${-x.daysOffset} dias antes de vencer` : x.daysOffset === 0 ? 'No vencimento' : `${x.daysOffset} dias depois`)], ['O que faz', 'action', c.label(REGUA)], ['Mensagem', 'message'], ['Ligada', 'isActive', c.yes], ['Ações', (x) => [c.acao('salvarRegra', {}, x, {}, { rotulo: 'Editar' }), c.acao('excluirRegra', { id: x.id })]]], { empty: 'Nenhuma regra.' }),
          c.section('Últimas execuções', c.table(l, [['Quando', 'executedAt', c.when], ['O que fez', 'action', c.label(REGUA)], ['Deu certo', (x) => (x.success ? c.pill('Sim', 'ok') : c.pill('Não', 'critical'))], ['Detalhe', 'detail'], ['Cliente', (x) => (x.marketId ? c.link('Abrir', `cliente/${x.marketId}`) : '—')]], { empty: 'Nada executado ainda.' })),
        ];
      },
    },
    {
      id: 'avisos', nome: 'Avisos automáticos',
      async ver(c) {
        const l = await c.get('GET /super-admin/billing/templates');
        return [c.text('Use {nome}, {loja}, {plano}, {data}, {dias} e {valor}. O WhatsApp só sai para quem aceitou receber.'), c.table(l, [['Aviso', (x) => c.link(x.label, `aviso/${encodeURIComponent(x.kind)}`)], ['Título', 'title'], ['Sai por', (x) => [x.sendApp && 'app', x.sendEmail && 'e-mail', x.sendWhatsapp && 'WhatsApp'].filter(Boolean).join(', ') || 'desligado'], ['Mudado em', 'updatedAt', c.when]])];
      },
    },
    {
      id: 'aviso', nome: 'Aviso', menu: 'avisos', oculta: true,
      async ver(c) {
        const p = { tipo: c.id };
        const [l, v] = await Promise.all([c.get('GET /super-admin/billing/templates'), c.get('GET /super-admin/billing/templates/:tipo/preview', p)]);
        const x = l.find((y) => y.kind === c.id);
        c.titulo(x?.label || c.id, '', [c.url('avisos'), 'Avisos automáticos']);
        return [c.section('Como fica, com valores de exemplo', c.card(c.bold(v.title), c.text(v.body, ''))), c.acao('salvarAviso', p, x, {}, { aberto: true }), c.acao('restaurarAviso', p)];
      },
    },
    {
      id: 'ia', nome: 'IA',
      async ver(c) {
        const dias = Number(c.q.dias) || 30;
        const [o, u, a] = await Promise.all([c.get('GET /super-admin/ai/overview'), c.get('GET /super-admin/ai/usage', {}, { days: dias }), c.get('GET /super-admin/ai/autonomy')]);
        const s = o.settings, fx = Number(u.cambio) || 0, t = u.totais || {}, custo = (v) => (v === null || v === undefined ? '—' : c.reais(Number(v) * fx)), ac = u.aceiteDasDecisoes || {};
        const taxa = (x, y) => (Number(y) > 0 ? c.pct(Math.round((Number(x) / Number(y)) * 100)) : '—');
        return [
          s.encryptionReady ? '' : c.notice('O servidor está sem a chave mestra (AI_ENCRYPTION_KEY): nenhuma chave pode ser guardada.', 'critical'),
          c.stats([['IA da plataforma', s.enabled ? c.pill('Ligada', 'ok') : c.pill('Desligada')], ['Quem usa', s.pilotOnly ? 'Só mercados de teste' : 'Todos com créditos'], ['Gasto de hoje', usd(u.gastoHojeUsd), Number(u.gastoHojeUsd) >= Number(s.dailyBudgetUsd) ? 'critical' : '', `teto de ${usd(s.dailyBudgetUsd)}`], ['Mercados de teste', c.num(o.pilots.length)], ['Chamadas', c.num(t.chamadas), '', `${dias} dias`], ['Custo', custo(t.custo_usd)], ['Receita de pacotes', c.money(u.receitaCentavos)], ['Créditos usados', c.num(t.creditos)]]),
          c.section('Ajustes', c.acao('salvarIA', {}, s), c.acao('salvarAutonomia', {}, a), c.acao('testarIA', {}, {}, { pilotos: o.pilots.map((x) => [x.marketId, x.name]) })),
          c.section('Uso', c.filtros([['dias', 'Período', 'escolha', { opcoes: { 1: '1 dia', 7: '7 dias', 30: '30 dias', 90: '90 dias' }, req: true, padrao: '30' }]]), c.table(u.porTarefa, [['Tarefa', 'tarefa'], ['Camada', 'camada', c.label(CAMADA)], ['Chamadas', 'chamadas', c.num], ['Tokens de entrada', 'tokens_entrada', c.num], ['Tokens de saída', 'tokens_saida', c.num], ['Custo', 'custo_usd', custo], ['Créditos', 'creditos', c.num], ['Tempo (ms)', 'tempo_medio_ms', c.num]], { empty: 'Sem uso no período.' })),
          c.fold('Custo por modelo', c.table(u.porModelo, [['Tarefa', 'tarefa'], ['Provedor', 'provedor'], ['Modelo', 'modelo'], ['Chamadas', 'chamadas', c.num], ['Sucesso', 'taxa_sucesso', c.pct], ['Custo por resolvida', 'custo_por_resolvida_usd', custo], ['Tempo (ms)', 'tempo_medio_ms', c.num]]), c.text(`Decisões aceitas pelos lojistas: ${taxa(ac.aprovadas, ac.decididas)} no geral e ${taxa(ac.aprovadas_com_porque, ac.decididas_com_porque)} quando pediram o porquê.`)),
          c.fold('Por provedor, mercado e dia', c.table(u.porProvedor, [['Provedor', 'provedor'], ['Chamadas', 'chamadas', c.num], ['Custo', 'custo_usd', custo]]), c.table(u.porMercado, [['Mercado', 'mercado'], ['Chamadas', 'chamadas', c.num], ['Custo', 'custo_usd', custo], ['Créditos', 'creditos', c.num]]), c.table(u.porDia, [['Dia', 'dia', c.day], ['Chamadas', 'chamadas', c.num], ['Custo', 'custo_usd', custo], ['Créditos', 'creditos', c.num]])),
          c.fold('Jev em modo sombra', c.text('Quando a concordância confiante passar de 90%, dá para tirar a tarefa da sombra.'), c.table(u.sombra, [['Tarefa', 'tarefa'], ['Amostras', 'amostras', c.num], ['Concordância', 'concordancia', c.pct], ['Concordância confiante', 'concordancia_confiante', c.pct], ['Amostras confiantes', 'amostras_confiantes', c.num], ['Confiança média', 'confianca_media', c.pct], ['Tempo (ms)', 'tempo_medio_ms', c.num]])),
          c.section('Registro de mudanças', c.table(await c.get('GET /super-admin/ai/audit'), [['Quando', 'createdAt', c.when], ['O quê', 'action', c.label(AUDITORIA)], ['Detalhe', 'detail'], ['Quem', 'actor']], { empty: 'Nada registrado.' })),
        ];
      },
    },
    {
      id: 'chaves', nome: 'Chaves e canais',
      async ver(c) {
        const [o, w, e] = await Promise.all([c.get('GET /super-admin/ai/overview'), c.get('GET /super-admin/ai/whatsapp'), c.get('GET /super-admin/ai/emails')]);
        return [
          c.text('DeepSeek, Jev e e-mail são obrigatórias. As outras ligam recursos extras.'),
          c.table(o.providers, [['Serviço', (x) => c.lines(c.bold(PROVEDOR[x.provider] || x.provider), c.muted(USO[x.provider]))], ['Chave', (x) => (x.configured ? `termina em ${x.keyHint}` : c.pill('Falta', 'warning'))], ['Situação', (x) => (!x.configured ? '—' : c.lines(x.enabled ? c.pill('Ligado', 'ok') : c.pill('Desligado'), x.lastCheckOk === false && c.pill('Falhou no teste', 'critical'), c.muted(x.lastCheckAt ? `teste em ${c.when(x.lastCheckAt)}` : 'nunca testado'), c.muted(x.lastCheckError)))], ['Modelo', 'defaultModel'], ['Ações', (x) => [c.acao('salvarChave', { servico: x.provider }, { ...x, model: x.defaultModel }, { enderecos: x.allowedBaseUrls }), x.configured ? [c.acao('testarChave', { servico: x.provider }), c.acao('removerChave', { servico: x.provider })] : '']]]),
          c.section('WhatsApp', c.kv([['Modelo aprovado', w.templateName], ['Token de verificação', w.verifyTokenSet ? 'Cadastrado' : 'Falta'], ['Segredo do app', w.appSecretSet ? `termina em ${w.appSecretHint ?? '…'}` : 'Falta'], ['Endereço para cadastrar na Meta', 'https://mercadoflow.com/api/v1/public/whatsapp/webhook']]), c.acao('salvarWhatsapp', {}, w), o.pilots.length ? c.acao('avisarWhatsapp', {}, {}, { pilotos: o.pilots.map((x) => [x.marketId, x.name]) }) : ''),
          c.section('E-mails dos últimos 7 dias', c.stats(Object.entries(EMAIL).map(([k, v]) => [[v].flat()[0], c.num(e.totals?.[k] || 0)])), c.table(e.rows, [['Quando', 'createdAt', c.when], ['Situação', 'status', c.status(EMAIL)], ['Assunto', 'subject'], ['Para', 'recipient'], ['Tentativas', 'attempts', c.num], ['Erro', 'error']], { empty: 'Nenhum e-mail.' })),
        ];
      },
    },
    {
      id: 'tarefasia', nome: 'Tarefas da IA',
      async ver(c) {
        const o = await c.get('GET /super-admin/ai/overview');
        return [c.text('Quem atende cada tarefa e quanto ela custa. Muda na hora.'), c.table(o.routes, [['Tarefa', (x) => c.lines(c.link(x.label, `tarefaia/${encodeURIComponent(x.task)}`), c.muted(x.notes))], ['Camada', 'layer', c.label(CAMADA)], ['Provedor', (x) => c.lines(PROVEDOR[x.provider] || x.provider, c.muted(x.model))], ['Créditos', 'creditsPerUse', c.num], ['Situação', (x) => (!x.enabled ? c.pill('Desligada') : x.shadow ? c.pill('Em sombra', 'warning') : c.pill('Ligada', 'ok'))], ['Reservas', (x) => c.num(o.fallbacks.filter((f) => f.task === x.task).length)]])];
      },
    },
    {
      id: 'tarefaia', nome: 'Tarefa da IA', menu: 'tarefasia', oculta: true,
      async ver(c) {
        const o = await c.get('GET /super-admin/ai/overview'), r = o.routes.find((x) => x.task === c.id);
        if (!r) return c.notice('Tarefa não encontrada.', 'critical');
        const p = { tarefa: c.id }, f = o.fallbacks.filter((x) => x.task === c.id), livre = [1, 2, 3, 4, 5].find((n) => !f.some((x) => x.position === n));
        c.titulo(r.label, r.task, [c.url('tarefasia'), 'Tarefas da IA']);
        return [
          c.acao('salvarTarefaIA', p, r, {}, { aberto: true }),
          c.section('Se este modelo falhar', c.text('As reservas são tentadas na ordem. O lojista paga o mesmo crédito.'), c.table(f, [['Ordem', 'position'], ['Modelo', (x) => c.lines(c.bold(x.model), c.muted(PROVEDOR[x.provider] || x.provider))], ['Preço (US$ por milhão)', (x) => `${usd(x.inputPriceUsdM)} / ${usd(x.outputPriceUsdM)}`], ['Ligada', 'enabled', c.yes], ['Ações', (x) => [c.acao('salvarReserva', { ...p, ordem: x.position }, x, {}, { rotulo: 'Editar' }), c.acao('removerReserva', { ...p, ordem: x.position })]]], { empty: 'Sem reserva.' }), livre ? c.acao('salvarReserva', { ...p, ordem: livre }, {}, {}, { rotulo: 'Adicionar reserva' }) : ''),
        ];
      },
    },
    {
      id: 'creditos', nome: 'Créditos de IA',
      async ver(c) {
        const status = c.q.status ?? 'PENDING';
        const [o, l, b] = await Promise.all([c.get('GET /super-admin/ai/overview'), c.get('GET /super-admin/ai/orders', {}, { status }), c.q.q ? c.get('GET /super-admin/ai/markets', {}, { q: c.q.q }) : null]);
        const pilotos = new Set(o.pilots.map((x) => x.marketId));
        return [
          c.section('Pedidos', c.filtros([['status', 'Situação', 'escolha', { opcoes: PEDIDO, nenhum: 'Todos', padrao: 'PENDING' }]]), c.table(l, [['Mercado', (x) => c.link(x.marketName, `carteira/${x.marketId}`)], ['Créditos', 'credits', c.num], ['Valor', 'amountCents', c.money], ['Identificador do Pix', 'txid'], ['Pedido em', 'createdAt', c.when], ['Situação', 'status', c.status(PEDIDO)], ['Ações', (x) => (x.status === 'PENDING' ? [c.acao('confirmarPedidoIA', { id: x.id }), c.acao('cancelarPedidoIA', { id: x.id })] : c.when(x.paidAt))]], { empty: 'Nenhum pedido.' })),
          c.section('Pacotes', c.table(o.plans, [['Pacote', 'name', c.bold], ['Créditos', 'credits', c.num], ['Preço', 'priceCents', c.money], ['Por crédito', (x) => c.money(x.priceCents / x.credits)], ['Ligado', 'active', c.yes], ['Ação', (x) => c.acao('salvarPacote', {}, x, {}, { rotulo: 'Editar' })]], { empty: 'Nenhum pacote.' }), c.acao('salvarPacote', {}, { active: true, sortOrder: o.plans.length + 1 }, {}, { rotulo: 'Novo pacote' })),
          c.section('Mercados de teste', c.text(`Ao entrar, cada um ganha ${c.num(o.settings.pilotGrantCredits)} créditos, uma vez.`), c.table(o.pilots, [['Mercado', (x) => c.lines(c.link(x.name, `carteira/${x.marketId}`), c.muted(cnpj(x.cnpj)))], ['Saldo', 'balance', c.num], ['Desde', 'addedAt', c.day], ['Ação', (x) => c.acao('tirarPiloto', { mercado: x.marketId })]], { empty: 'Nenhum mercado de teste.' })),
          c.section('Achar um mercado', c.filtros([['q', 'Nome ou CNPJ']]), b ? c.table(b, [['Mercado', (x) => c.lines(c.link(x.name, `carteira/${x.id}`), c.muted(cnpj(x.cnpj)))], ['Ação', (x) => (pilotos.has(x.id) ? 'Já está em teste' : c.acao('porPiloto', {}, { marketId: x.id }))]], { empty: 'Nenhum mercado.' }) : ''),
        ];
      },
    },
    {
      id: 'carteira', nome: 'Carteira de IA', menu: 'creditos', oculta: true,
      async ver(c) {
        const p = { mercado: c.id }, { wallet: w, ledger } = await c.get('GET /super-admin/ai/wallets/:mercado', p);
        c.titulo('Carteira de IA', '', [c.url('creditos'), 'Créditos de IA']);
        return [
          c.stats([['Disponível', c.num(w.available ?? w.balance)], ['Comprados', c.num(w.balance)], ['Inclusos no mês', `${c.num(w.included ?? 0)} de ${c.num(w.includedMonthly ?? 0)}`], ['Usados no mês', c.num(w.monthUsed), '', `teto de ${c.num(w.effectiveCap)}`]]),
          c.row(c.botao('Ver o cliente', `cliente/${c.id}`)), c.acao('ajustarCarteira', p), c.acao('tetoCarteira', p, w),
          c.section('Movimentos', c.table(ledger, [['Quando', 'createdAt', c.when], ['Créditos', (x) => (x.delta > 0 ? `+${c.num(x.delta)}` : c.num(x.delta))], ['O quê', (x) => c.lines(x.note || c.human(x.kind), c.muted(x.task))]], { empty: 'Sem movimento.' })),
        ];
      },
    },
    {
      id: 'bipae', nome: 'Bipaê: notas',
      async ver(c) {
        const status = c.q.status ?? 'PENDING';
        const [t, l, a, p] = await Promise.all([c.get('GET /super-admin/confere/stats'), c.get('GET /super-admin/confere/orders', {}, { status }), c.get('GET /super-admin/confere/accounts'), c.get('GET /super-admin/confere/plans')]);
        return [
          c.stats([['Mercados', c.num(t.accounts), '', `${c.num(t.withCertificate)} com certificado`], ['Leituras no mês', c.num(t.readsMonth), '', `${c.num(t.paidReadsMonth)} pagas`], ['Receita do mês', c.money(t.revenueMonthCents)], ['Pedidos esperando', c.num(t.pendingOrders), t.pendingOrders ? 'warning' : ''], ['Notas guardadas', c.num(t.documents)]]),
          c.section('Pedidos de créditos', c.filtros([['status', 'Situação', 'escolha', { opcoes: PEDIDO, nenhum: 'Todos', padrao: 'PENDING' }]]), c.table(l, [['Mercado', 'marketName', c.bold], ['Plano', (x) => x.planName || `${x.reads} leituras`], ['Valor', 'amountCents', c.money], ['Identificador do Pix', 'txid'], ['Pedido em', 'createdAt', c.when], ['Situação', (x) => c.lines(c.status(PEDIDO)(x.status), c.muted(x.confirmedBy))], ['Ações', (x) => (x.status === 'PENDING' ? [c.acao('confirmarLeituras', { id: x.id }), c.acao('cancelarLeituras', { id: x.id })] : '—')]], { empty: 'Nenhum pedido aqui.' })),
          c.section('Planos de leituras', c.table(p, [['Plano', 'name', c.bold], ['Leituras', 'reads', c.num], ['Preço', 'priceCents', c.money], ['Por leitura', (x) => c.money(x.priceCents / x.reads)], ['Ligado', 'active', c.yes], ['Ações', (x) => [c.acao('editarPlanoLeituras', { id: x.id }, x), c.acao('excluirPlanoLeituras', { id: x.id })]]], { empty: 'Nenhum plano.' }), c.acao('criarPlanoLeituras')),
          c.section('Mercados', c.table(a, [['Mercado', (x) => c.lines(c.bold(x.marketName), c.muted(cnpj(x.cnpj)))], ['Saldo', 'balance', c.num], ['Certificado', 'hasCertificate', c.yes], ['Leituras em 30 dias', 'reads30d', c.num], ['Notas', 'documents', c.num], ['Aceitou os termos', 'termsAcceptedAt', c.day], ['Ação', (x) => c.acao('ajustarLeituras', { mercado: x.marketId })]], { empty: 'Nenhum mercado aceitou os termos.' })),
        ];
      },
    },
    {
      id: 'bipaeajustes', nome: 'Bipaê: ajustes',
      async ver(c) {
        const [s, i] = await Promise.all([c.get('GET /super-admin/confere/settings'), c.get('GET /super-admin/confere/icons')]);
        return [
          s.encryptionReady ? '' : c.notice('O servidor está sem a chave mestra: a chave do Meu Danfe e os certificados não podem ser guardados.', 'critical'),
          c.kv([['Serviço', s.enabled ? c.pill('Ligado', 'ok') : c.pill('Desligado')], ['Chave do Meu Danfe', s.meuDanfeConfigured ? `termina em ${s.meuDanfeKeyHint}` : 'Falta'], ['Versão dos termos', s.termsVersion], ['Mudado em', c.when(s.updatedAt)]]),
          c.acao('salvarBipae', {}, s), c.acao('testarMeuDanfe'), c.acao('diagnosticarNota'),
          c.section('Ícone do app', c.text(i.custom ? 'Ícone próprio.' : 'Ícone padrão do Bipaê.'), c.acao('trocarIcones', {}, i), i.custom ? c.acao('restaurarIcones') : ''),
        ];
      },
    },
    {
      id: 'inteligencia', nome: 'Bipaê: inteligência',
      async ver(c) {
        const r = await c.get('GET /super-admin/confere/intelligence', {}, { uf: c.q.uf, gtin: c.q.gtin }), v = r.coverage;
        return [
          c.stats([['Mercados', c.num(v.markets), '', `${c.num(v.marketsWithLocation)} com endereço`], ['Visíveis ao fabricante', c.num(v.optedIn)], ['Notas', c.num(v.documents)], ['Itens', c.num(v.items), '', `${c.num(v.itemsWithGtin)} com código`], ['Entradas de estoque', c.num(v.stockEntries)], ['Recortes', c.num(v.cells)], ['Mínimo de lojas', c.num(v.minStores)]]),
          c.acao('recalcularInteligencia'), c.acao('minimoLojas', {}, { value: v.minStores }), c.filtros([['uf', 'Estado'], ['gtin', 'Código de barras']]),
          c.section('Produtos em alta', c.table(r.traction, [['Produto', (x) => c.lines(c.bold(x.productName || x.gtin), c.muted(x.gtin))], ['Estado', 'uf'], ['Unidades em 4 semanas', 'units4w', c.num], ['4 semanas antes', 'unitsPrev4w', c.num], ['Mudança', 'growthPercent', c.pct], ['Lojas', 'stores', c.num], ['Custo médio', 'avgCost', c.reais]], { empty: 'Sem dados suficientes.' })),
          c.section('Por mês', c.table(r.seasonality, [['Estado', 'uf'], ['Mês', 'month'], ['Unidades', 'units', c.num], ['Lojas', 'stores', c.num]], { empty: 'Sem dados.' })), c.section('Por cidade', c.table(r.cities, [['Cidade', (x) => `${x.city} (${x.uf})`], ['Unidades', 'units', c.num], ['Lojas', 'stores', c.num], ['Menor custo', 'min_cost', c.reais], ['Custo médio', 'avg_cost', c.reais], ['Maior custo', 'max_cost', c.reais]], { empty: 'Sem dados.' })),
        ];
      },
    },
    {
      id: 'artes', nome: 'Temas de encarte',
      async ver(c) {
        const [l, s, k, m] = await Promise.all([c.get('GET /super-admin/art/themes'), c.get('GET /super-admin/art/ai-settings'), c.get('GET /super-admin/art/api-keys'), c.get('GET /super-admin/art/meta')]);
        return [
          c.acao('criarTema', {}, {}, { ocasioes: m.occasions }),
          c.table(l, [['Tema', (x) => c.lines(c.link(x.name, `tema/${x.id}`), c.muted(x.occasion))], ['Situação', 'status', c.status({ PUBLISHED: ['Publicado', 'ok'], DRAFT: 'Rascunho' })], ['Formatos', (x) => x.formats.map((f) => FORMATO[f.format] || f.format).join(', ')], ['Selo', (x) => c.yes(!!x.sealUrl)], ['Ordem', 'sortOrder'], ['Mudado em', 'updatedAt', c.when]], { empty: 'Nenhum tema.' }),
          c.section('IA que sugere as áreas', c.kv([['Chave', s.configured ? `termina em ${s.keyHint}` : 'Falta'], ['Modelo', s.model]]), c.acao('salvarIAArtes', {}, s), s.configured ? [c.acao('testarIAArtes'), c.acao('removerIAArtes')] : ''),
          c.section('Chaves da API de temas', c.table(k, [['Nome', 'name', c.bold], ['Começa com', 'keyPrefix'], ['Criada em', 'createdAt', c.when], ['Último uso', 'lastUsedAt', c.when], ['Chamadas', 'calls', c.num], ['Ação', (x) => (x.revokedAt ? c.pill('Revogada') : c.acao('revogarChaveArtes', { id: x.id }))]], { empty: 'Nenhuma chave.' }), c.acao('criarChaveArtes')),
        ];
      },
    },
    {
      id: 'tema', nome: 'Tema', menu: 'artes', oculta: true,
      async ver(c) {
        const p = { id: c.id };
        const [t, m] = await Promise.all([c.get('GET /super-admin/art/themes/:id', p), c.get('GET /super-admin/art/meta')]);
        c.titulo(t.name, t.occasion || '', [c.url('artes'), 'Temas de encarte']);
        const abrir = (u) => (u ? c.ext(u.startsWith('/') ? `https://mercadoflow.com${u}` : u, 'Ver a imagem') : '—');
        return [
          c.stats([['Situação', c.status({ PUBLISHED: ['Publicado', 'ok'], DRAFT: 'Rascunho' })(t.status)], ['Formatos', c.num(t.formats.length)]]), t.status === 'PUBLISHED' ? c.acao('despublicarTema', p) : c.acao('publicarTema', p),
          c.acao('salvarTema', p, t, { ocasioes: m.occasions }), c.acao('visualTema', p, t),
          c.section('Selo', c.kv([['Imagem', abrir(t.sealUrl)]]), c.acao('enviarSelo', p), t.sealUrl ? c.acao('tirarSelo', p) : ''),
          ...Object.entries(FORMATO).map(([k, n]) => {
            const f = t.formats.find((x) => x.format === k), q = { ...p, formato: k }, areas = Object.fromEntries(Object.keys(AREA).map((a) => [a, praTela(f?.regions?.[a])]));
            return c.section(n, f ? c.kv([['Fundo', abrir(f.backgroundUrl)], ['Tamanho', `${f.width} x ${f.height}`], ['Camadas', c.num(f.layers?.length || 0)], ...Object.entries(AREA).map(([a, l]) => [l, areas[a] || 'Sem área'])]) : c.text('Sem fundo ainda.'), c.acao('enviarFundo', q), f ? [c.acao('salvarAreas', q, areas), c.acao('sugerirAreas', { ...p }, { format: k, candidatas: Object.values(areas).filter(Boolean) }), c.acao('salvarCamadas', q, { layers: f.layers || [] }), c.acao('excluirFormato', q)] : c.acao('salvarCamadas', q, { layers: [] }));
          }),
          c.section('Arquivos para camadas', c.acao('enviarElemento', p)), c.section('Excluir', c.acao('excluirTema', p)),
        ];
      },
    },
    {
      id: 'catalogo', nome: 'Catálogo',
      async ver(c) {
        const r = await c.get('GET /super-admin/catalog/products', {}, { search: c.q.search, provider: c.q.provider, brand: c.q.brand, category: c.q.category, imageStatus: c.q.imageStatus, size: 25, ...pag(c) });
        return [
          c.filtros([['search', 'Código, nome ou marca'], ['provider', 'Origem'], ['brand', 'Marca'], ['category', 'Categoria'], ['imageStatus', 'Situação da imagem']]), c.acao('criarProduto'),
          c.table(r.content, [['Produto', (x) => c.lines(c.link(x.canonicalName, `produto/${x.productId}`, { gtin: x.gtin }), c.muted(x.packageDescription))], ['Código', 'gtin'], ['Marca', 'brand'], ['Categoria', 'category'], ['Origem', 'provider'], ['Imagem', (x) => (/^https?:/.test(x.imageUrl || '') ? c.ext(x.imageUrl, 'Ver') : c.yes(!!x.imageUrl))], ['Conferido em', (x) => c.when(x.lastVerifiedAt || x.fetchedAt)]], { empty: 'Nenhum produto.' }), rodape(c, r),
        ];
      },
    },
    {
      id: 'produto', nome: 'Produto', menu: 'catalogo', oculta: true,
      async ver(c) {
        const r = await c.get('GET /super-admin/catalog/products', {}, { search: c.q.gtin, size: 200 }), x = r.content.find((y) => y.productId === c.id);
        if (!x) return c.notice('Produto não encontrado.', 'critical');
        const p = { id: c.id, provider: x.provider };
        c.titulo(x.canonicalName, x.gtin, [c.url('catalogo'), 'Catálogo']);
        return [
          c.kv([['Marca', x.brand], ['Categoria', x.category], ['Fabricante', x.manufacturer], ['NCM', x.ncm], ['Embalagem', x.packageDescription], ['Unidade', x.unit], ['Origem', x.provider], ['Vezes visto', c.num(x.observationCount)], ['Confiança', x.confidenceScore === null ? '—' : c.pct(Math.round(x.confidenceScore * 100))], ['Imagem', x.imageUrl ? c.ext(x.imageUrl.startsWith('/') ? `https://mercadoflow.com${x.imageUrl}` : x.imageUrl, 'Ver a imagem') : 'Sem imagem'], ['Descrição', x.description]]),
          c.acao('trocarImagem', p), x.imageUrl ? c.acao('tirarImagem', p) : '', c.acao('salvarProduto', { id: c.id }, x, {}, { aberto: true }),
        ];
      },
    },
    {
      id: 'manutencao', nome: 'Manutenção do catálogo',
      async ver(c) {
        const [p, g, s, l] = await Promise.all([c.tentar('GET /super-admin/catalog/image-lookups/pending', {}, { limit: 50 }), c.tentar('GET /super-admin/catalog/image-lookups/generic/pending', {}, { limit: 50 }), c.tentar('GET /super-admin/catalog/generic-images/summary'), c.tentar('GET /admin/catalog/products', {}, { size: 25, provider: c.q.provider, imageStatus: c.q.imageStatus })]);
        return [
          c.section('Ferramentas', c.acao('consertarImagens'), c.acao('completarCatalogo'), c.acao('importarDaWeb'), c.acao('gravarFicha')),
          c.section('Imagens genéricas', s ? c.auto(s) : c.text('Sem resposta agora.')),
          c.section('Produtos esperando imagem', c.auto(p || [])), c.section('Produtos esperando imagem genérica', c.auto(g || [])),
          c.section('Fichas por origem', c.filtros([['provider', 'Origem'], ['imageStatus', 'Situação da imagem']]), c.table(l?.content, [['Produto', 'canonicalName', c.bold], ['Código', 'gtin'], ['Origem', 'provider'], ['Conferido em', 'lastVerifiedAt', c.when]])),
        ];
      },
    },
    {
      id: 'robo', nome: 'Robô de coleta',
      async ver(c) {
        const [k, j, m] = await Promise.all([c.get('GET /super-admin/catalog/crawler/config'), c.get('GET /super-admin/catalog/crawler/jobs'), c.get('GET /super-admin/catalog/crawler/monitor', {}, { size: 20 })]);
        return [
          c.stats([['Coleta automática', k.enabled === false ? c.pill('Desligada') : c.pill('Ligada', 'ok'), '', `pausa de ${c.num(k.intervalMinutes)} min`], ['Fontes', c.num(j.length)], ['Na fila', c.num(m.queuedRuns)], ['Executando', c.num(m.runningRuns)]]),
          c.acao('salvarRobo', {}, k), c.acao('rodarRobo'),
          c.section('Fontes', c.table(j, [['Fonte', (x) => c.lines(c.link(x.name, `fonte/${x.provider}`), c.muted(x.scopeLabel))], ['Situação', (x) => (x.enabled === false ? c.pill('Desligada') : c.status(ROBO)(x.lastRun?.status))], ['Fila', (x) => `${c.num(x.queuedRuns)} na fila, ${c.num(x.runningRuns)} rodando`], ['Última rodada', (x) => (x.lastRun ? c.lines(c.link(c.when(x.lastRun.finishedAt || x.lastRun.startedAt || x.lastRun.requestedAt), `rodada/${x.lastRun.id}`), c.muted(`${c.num(x.lastRun.importedProducts)} de ${c.num(x.lastRun.scannedProducts)} importados`)) : 'Nunca rodou')]])),
          c.section('Últimas rodadas', c.table(m.recentRuns, rodadas(c), { empty: 'Nenhuma rodada.' })), c.fold('Configuração completa', c.pre(await c.get('GET /super-admin/catalog/crawler/export-config'))),
        ];
      },
    },
    {
      id: 'fonte', nome: 'Fonte de coleta', menu: 'robo', oculta: true,
      async ver(c) {
        const p = { fonte: c.id }, status = c.q.status || 'COMPLETED';
        const [j, k, l] = await Promise.all([c.get('GET /super-admin/catalog/crawler/jobs'), c.tentar('GET /super-admin/catalog/crawler/jobs/:fonte/categories', p), c.tentar('GET /super-admin/catalog/crawler/checkpoints', {}, { provider: c.id, scopeType: c.q.scopeType, status, limit: 100 })]);
        const x = j.find((y) => y.provider === c.id) || {};
        c.titulo(x.name || c.id, x.scopeLabel || '', [c.url('robo'), 'Robô de coleta']);
        return [
          x.description ? c.text(x.description) : '', c.kv([['Licença', x.sourceLicense], ['Traz remédios', c.yes(x.includesMedication)], ['Baixa imagens', c.yes(x.downloadsImages)]]),
          x.enabled === false ? c.notice('Esta fonte está desligada.', 'warning') : c.acao('coletarFonte', p, {}, { categorias: (k || []).map((y) => [y.value, y.childrenCount ? `${y.label} (${y.childrenCount})` : y.label]) }, { aberto: true }),
          c.section('Pontos de retomada', c.filtros([['status', 'Situação', 'escolha', { opcoes: { COMPLETED: 'Concluídos', RUNNING: 'Rodando', FAILED: 'Com falha' }, req: true, padrao: 'COMPLETED' }], ['scopeType', 'Tipo']]), c.table(l, [['O quê', (y) => c.lines(y.scopeKey, c.muted(y.scopeType))], ['Itens', 'itemCount', c.num], ['Erro', 'errorMessage'], ['Quando', 'updatedAt', c.when]], { empty: 'Nenhum.' })),
        ];
      },
    },
    {
      id: 'rodada', nome: 'Rodada de coleta', menu: 'robo', oculta: true,
      async ver(c) {
        const p = { id: c.id }, n = Math.max(1, Number(c.q.page) || 1);
        const d = await c.tentar('GET /super-admin/catalog/crawler/runs/:id/details', p, { offset: (n - 1) * 50, limit: 50 }), r = d?.run || await c.get('GET /super-admin/catalog/crawler/runs/:id', p);
        c.titulo(r.sources?.join(', ') || 'Rodada', c.when(r.requestedAt), [c.url('robo'), 'Robô de coleta']);
        return [
          c.stats([['Situação', c.status(ROBO)(r.status)], ['Captados', c.num(r.scannedProducts)], ['Importados', c.num(r.importedProducts)], ['Erros', c.num(r.errors), r.errors ? 'critical' : ''], d && ['Ritmo', d.importedPerMinute || d.capturedPerMinute ? `${c.num(Math.round(d.importedPerMinute || d.capturedPerMinute))} por min` : '—'], d && ['Duração', d.durationSeconds ? `${c.num(Math.round(d.durationSeconds / 60))} min` : '—']]),
          r.message ? c.text(r.message) : '', d?.active ? c.acao('pararRodada', p) : '', !d?.active && d?.canResumeFromCheckpoint ? c.acao('retomarRodada', p) : '', r.sources?.length === 1 ? c.acao('repetirRodada', p) : '',
          c.kv([['Pedida em', c.when(r.requestedAt)], ['Começou', c.when(r.startedAt)], ['Terminou', c.when(r.finishedAt)], ['Categorias', r.selectedCategories?.join(', ') || 'Catálogo completo'], ['Quem', r.triggeredBy], ['Último sinal', c.when(d?.heartbeatAt)], ['Código inválido', c.num(r.skippedInvalidGtin)], ['Sem nome', c.num(r.skippedMissingName)], ['Remédios pulados', c.num(r.skippedMedication)], ['Repetidos', c.num(r.skippedDuplicateGtin)]]),
          d ? [
            d.errorHighlights?.length ? c.section('Erros em destaque', c.pre(d.errorHighlights.join('\n'))) : '', d.recentFailedCheckpoints?.length ? c.section('Onde falhou', c.table(d.recentFailedCheckpoints, [['O quê', (x) => `${x.scopeType || ''}: ${x.scopeKey || ''}`], ['Erro', 'errorMessage'], ['Quando', 'updatedAt', c.when]])) : '',
            c.section('Produtos', c.table(d.records, [['Produto', (x) => c.lines(c.bold(x.name), c.muted(x.sourceUrl))], ['Código', 'code'], ['Marca', 'brand'], ['Categoria', 'category']], { empty: 'Nenhum produto ainda.' }), c.paginas(n, Math.ceil((d.recordsTotal || 0) / 50), d.recordsTotal)),
            c.fold('Andamento e arquivos', c.auto({ progresso: d.liveProgress, pontos: d.checkpointStatusCounts, resumo: d.summary, arquivos: d.manifests })), c.fold('Registro do robô', c.pre(d.logText || 'Nenhum registro.')),
          ] : '',
        ];
      },
    },
    {
      id: 'precos', nome: 'Preços por estado',
      async ver(c) {
        const [s, f, u, r] = await Promise.all([c.get('GET /state-prices/stats'), c.get('GET /state-prices/sources'), c.get('GET /state-prices/states'), c.get('GET /state-prices/products', {}, { search: c.q.search, state: c.q.state, provider: c.q.provider, size: 20, ...pag(c) })]);
        return [
          c.stats([['Produtos', c.num(s.totalProducts)], ['Preços vistos', c.num(s.totalObservations)], ['Fontes', c.num(s.totalSources)], ['Estados', c.num(s.totalStates)], ['Último', c.when(s.latestObservedAt)]]),
          c.filtros([['search', 'Produto'], ['state', 'Estado', 'escolha', { opcoes: u, nenhum: 'Todos' }], ['provider', 'Fonte', 'escolha', { opcoes: f.map((x) => [x.provider, x.name]), nenhum: 'Todas' }]]),
          c.table(r.content, [['Produto', (x) => c.lines(c.link(x.productName, `preco/${x.productId}`), c.muted([x.gtin, x.brand].filter(Boolean).join(' · ')))], ['Menor', (x) => c.lines(c.reais(x.lowestPrice), c.muted([x.bestStore, x.bestCity, x.bestState].filter(Boolean).join(', ')))], ['Médio', 'averagePrice', c.reais], ['Maior', (x) => c.lines(c.reais(x.highestPrice), c.muted([x.worstStore, x.worstCity, x.worstState].filter(Boolean).join(', ')))], ['Preços vistos', 'observationCount', c.num], ['Último', 'latestObservedAt', c.when]], { empty: 'Nenhum produto.' }), rodape(c, r),
          c.section('Fontes', c.table(f, [['Fonte', (x) => c.lines(c.bold(x.name), c.muted(x.provider))], ['Estados', (x) => x.coverageStates || x.stateCode], ['Preços', 'observationCount', c.num], ['Último', 'latestObservedAt', c.when], ['Ligada', 'active', c.yes], ['Site', (x) => c.ext(x.serviceUrl, 'Abrir')]], { empty: 'Nenhuma fonte.' })), c.acao('importarPrecos'),
        ];
      },
    },
    {
      id: 'preco', nome: 'Preços do produto', menu: 'precos', oculta: true,
      async ver(c) {
        const r = await c.get('GET /state-prices/products/:id', { id: c.id }), s = r.summary;
        c.titulo(s.productName, s.gtin || '', [c.url('precos'), 'Preços por estado']);
        return [c.stats([['Menor', c.reais(s.lowestPrice)], ['Médio', c.reais(s.averagePrice)], ['Maior', c.reais(s.highestPrice)], ['Estados', c.num(s.stateCount)]]), c.table(r.observations, [['Preço', 'price', c.reais], ['Loja', 'observedStore'], ['Cidade', (x) => [x.observedCity, x.observedState].filter(Boolean).join(', ')], ['Fonte', 'sourceName'], ['Quando', 'observedAt', c.when], ['Origem', (x) => c.ext(x.sourceUrl, 'Abrir')]])];
      },
    },
    {
      id: 'vendas', nome: 'Vendas às lojas',
      async ver(c) {
        const [o, l, p] = await Promise.all([c.get('GET /super-admin/commerce/overview'), c.get('GET /super-admin/commerce/sellers'), c.get('GET /super-admin/commerce/products/pending')]);
        const soma = (k, st) => o.orders.filter((x) => !st || st.includes(x.status)).reduce((s, x) => s + Number(x[k] || 0), 0), qtd = (st) => o.sellers.filter((x) => x.status === st).reduce((s, x) => s + Number(x.n), 0);
        return [
          c.stats([['Vendedores ativos', c.num(qtd('ATIVO')), '', `${c.num(qtd('EM_ANALISE'))} em análise`], ['Pedidos', c.num(soma('n')), '', `${c.money(soma('cents', ['CONFIRMADO', 'FATURADO', 'ENTREGUE']))} confirmados`], ['Taxas dos entregues', c.money(soma('fee_cents'))], ['Mensalidades', c.money(o.monthlyFeesCents)], ['Produtos a conferir', c.num(o.pendingProducts), o.pendingProducts ? 'warning' : '']]),
          c.section('Pedidos parados', c.text('Enviados há mais de 2 dias, sem resposta do vendedor.'), c.table(o.stuckOrders, [['Pedido', 'number', c.bold], ['Loja', 'market_name'], ['Vendedor', 'seller_name'], ['Valor', 'total_cents', c.money], ['Enviado em', 'created_at', c.when]], { empty: 'Nenhum pedido parado.' })),
          c.section('Vendedores', c.table(l, [['Vendedor', (x) => c.lines(c.link(x.trade_name || x.legal_name, `vendedor/${x.id}`), c.muted(cnpj(x.cnpj)))], ['Tipo', (x) => c.lines(TIPO[x.kind] || x.kind, x.industry_id && c.muted('com portal de dados'))], ['Produtos', (x) => c.lines(c.num(x.products), Number(x.pending_products) > 0 && c.pill(`${x.pending_products} a conferir`, 'warning'))], ['Pedidos', 'orders', c.num], ['Cobrança', (x) => c.lines(`${c.money(x.monthly_fee_cents)} por mês`, c.muted(`${c.pct(x.order_fee_pct)} por pedido`))], ['Situação', 'status', c.status(VENDEDOR)]], { empty: 'Nenhum vendedor.' }), c.acao('criarVendedor')),
          c.section('Produtos a conferir', c.text('Uma indústria só vende como dona o produto que é dela.'), c.table(p, [['Produto', (x) => c.lines(c.bold(x.name), c.muted([x.gtin, x.brand].filter(Boolean).join(' · ')), x.claimed_by && c.pill(`Já é de ${x.claimed_by}`, 'critical'))], ['Indústria', 'seller_name'], ['Preço base', 'base_price', c.reais], ['Ações', (x) => [c.acao('aprovarTitular', { id: x.id }), c.acao('recusarTitular', { id: x.id })]]], { empty: 'Nada a conferir.' })),
          c.section('Pedidos e campanhas', c.table(o.orders, [['Situação', 'status', c.status(COMPRA)], ['Pedidos', 'n', c.num], ['Valor', 'cents', c.money], ['Taxas', 'fee_cents', c.money]], { empty: 'Nenhum pedido.' }), c.table(o.campaigns, [['Campanhas', 'status', (v) => c.human(String(v).toLowerCase())], ['Quantas', 'n', c.num]], { empty: 'Nenhuma campanha.' })),
        ];
      },
    },
    {
      id: 'vendedor', nome: 'Vendedor', menu: 'vendas', oculta: true,
      async ver(c) {
        const p = { id: c.id }, d = await c.get('GET /super-admin/commerce/sellers/:id', p);
        c.titulo(d.name || d.legal_name, `${TIPO[d.kind] || d.kind} · ${cnpj(d.cnpj)}`, [c.url('vendas'), 'Vendas às lojas']);
        return [
          c.stats([['Situação', c.status(VENDEDOR)(d.status)], ['Mensalidade', c.money(d.monthly_fee_cents)], ['Taxa por pedido', c.pct(d.order_fee_pct)], ['Vende', VENDE[d.sales_mode] || d.sales_mode]]), d.status_reason ? c.text(`Motivo: ${d.status_reason}`) : '',
          d.status !== 'ATIVO' ? c.acao('liberarVendedor', p) : c.acao('suspenderVendedor', p), d.status !== 'ENCERRADO' ? c.acao('encerrarVendedor', p) : '', c.acao('salvarVendedor', p, d),
          c.section('Acessos', c.table(d.users, [['Pessoa', (x) => c.lines(c.bold(x.name), c.muted(x.email))], ['Último acesso', 'last_login_at', c.when], ['Ação', (x) => c.acao(x.is_active ? 'bloquearVendedorUsuario' : 'liberarVendedorUsuario', { ...p, usuario: x.id })]], { empty: 'Nenhum acesso próprio.' }), c.acao('criarVendedorUsuario', p)),
          c.section('Acordos de distribuição', d.attested_at ? c.text(`Termo aceito em ${c.day(d.attested_at)}.`) : '', c.table(d.agreements, [['Distribuidor', (x) => c.lines(c.bold(x.distributor_name), c.muted(cnpj(x.distributor_cnpj)))], ['Tipo', (x) => (x.exclusivity === 'EXCLUSIVO' ? 'Exclusivo' : 'Não exclusivo')], ['Área', area], ['Situação', 'status', c.status({ ATIVO: ['Ativo', 'ok'], ENCERRADO: 'Encerrado' })]], { empty: 'Nenhum acordo.' })),
          d.directAccounts?.length ? c.section('Lojas atendidas direto', c.table(d.directAccounts, [['CNPJ', 'cnpj', cnpj], ['Nome', 'label']])) : '',
          c.section('Produtos', c.table(d.products, [['Produto', (x) => c.lines(c.bold(x.name), c.muted(x.gtin), x.owner && c.muted('da própria indústria'))], ['Preço base', 'base_price', c.reais], ['Situação', (x) => c.lines(c.status({ PENDENTE: ['A conferir', 'warning'], ATIVO: ['Ativo', 'ok'], PAUSADO: 'Pausado', NEGADO: ['Recusado', 'critical'] })(x.status), c.muted(x.status_note))]], { empty: 'Nenhum produto.' })),
          c.section('Registro', c.table(d.events, [['Quando', 'at', c.when], ['O quê', 'action', (v) => c.human(String(v).toLowerCase())], ['Detalhe', (x) => (x.detail && x.detail !== '{}' ? String(typeof x.detail === 'string' ? x.detail : JSON.stringify(x.detail)) : '—')], ['Quem', 'actor']], { empty: 'Nada ainda.' })),
        ];
      },
    },
    {
      id: 'canais', nome: 'Canais de venda',
      async ver(c) {
        const [a, l, s, r] = await Promise.all([c.get('GET /super-admin/commerce/agreements'), c.get('GET /super-admin/commerce/alerts'), c.get('GET /super-admin/commerce/stores'), c.q.marketId && c.q.gtin ? c.get('GET /super-admin/commerce/simulate', {}, { marketId: c.q.marketId, gtin: c.q.gtin }) : null]);
        return [
          c.section('Por que esta loja vê, ou não, este produto', c.filtros([['marketId', 'Loja', 'escolha', { opcoes: s.map((x) => [x.id, `${x.name}${x.city ? `, ${x.city} (${x.uf})` : ', sem endereço'}`]), req: true }], ['gtin', 'Código de barras', 'texto', { req: true }]]), r ? [c.text(`${r.store.name}: ${r.store.located ? `${r.store.city} (${r.store.uf})` : 'sem endereço'}${r.store.receiveCampaigns ? '' : ', não recebe campanhas'}`), c.table(r.decisions, [['Vendedor', (x) => c.lines(c.bold(x.seller), c.muted(`${TIPO[x.kind] || x.kind}${x.owner ? ', dona do produto' : ''}`))], ['Resultado', (x) => (!x.allowed ? c.pill('Não chega', 'critical') : x.channel === 'DISTRIBUIDOR' ? c.pill(`Via ${x.distributor}`, 'warning') : c.pill('Direto', 'ok'))], ['Por quê', (x) => c.lines(x.reason, c.muted(x.code))]], { empty: 'Nenhum vendedor tem este produto.' })] : ''),
          c.section('Alertas pelas notas de entrada', c.table(l, [['Indústria', 'industry_name', c.bold], ['Alerta', (x) => (x.kind === 'NAO_DECLARADO' ? c.pill('Distribuidor não declarado', 'warning') : c.pill('Exclusivo sem evidência', 'critical'))], ['Fornecedor', (x) => c.lines(x.supplier_name, c.muted(cnpj(x.supplier_cnpj)))], ['Alcance', (x) => (x.kind === 'NAO_DECLARADO' ? `${c.num(x.stores)} lojas, ${c.num(x.products)} produtos; última nota ${c.day(x.last_at)}` : `Acordo desde ${c.day(x.starts_on)}, nenhuma nota`)]], { empty: 'Nenhuma divergência.' })),
          c.section('Acordos', c.table(a, [['Indústria', (x) => c.lines(c.bold(x.industry_name), c.muted(`vende ${VENDE[x.sales_mode] || x.sales_mode}`))], ['Distribuidor', (x) => c.lines(x.distributor_name, c.muted(cnpj(x.distributor_cnpj)))], ['Tipo', (x) => c.lines(x.exclusivity === 'EXCLUSIVO' ? 'Exclusivo' : 'Não exclusivo', x.block_other_sellers && c.muted('bloqueia outros'))], ['Área', area], ['Vigência', (x) => `${c.day(x.starts_on)} a ${x.ends_on ? c.day(x.ends_on) : 'sem fim'}`], ['Situação', 'status', c.status({ ATIVO: ['Ativo', 'ok'], ENCERRADO: 'Encerrado' })]], { empty: 'Nenhum acordo.' })),
        ];
      },
    },
    {
      id: 'industrias', nome: 'Indústrias',
      async ver(c) {
        const [l, r] = await Promise.all([c.get('GET /super-admin/industry/industries'), c.get('GET /super-admin/industry/revenue')]);
        return [
          c.stats([['Indústrias', c.num(l.length)], ['Contratos ativos', c.num(r.activeContracts)], ['Por mês', c.money(r.monthlyRecurringCents)], ['Produtos cobrados', c.num(r.billedGtins)], ['Produtos em análise', c.num(l.reduce((s, x) => s + Number(x.pending || 0), 0))]]),
          c.table(l, [['Indústria', (x) => c.lines(c.link(x.trade_name || x.legal_name, `industria/${x.id}`), c.muted(cnpj(x.cnpj)))], ['Situação', 'status', c.status(INDUSTRIA)], ['Contrato', (x) => c.lines(c.status(CONTRATO)(x.contract_status), c.muted(x.plan))], ['Produtos', (x) => c.lines(`${c.num(x.approved)} liberados`, Number(x.pending) > 0 && c.pill(`${x.pending} em análise`, 'warning'))], ['Acessos', 'users', c.num], ['Último acesso', 'last_access', c.when]], { empty: 'Nenhuma indústria.' }), c.acao('criarIndustria'),
        ];
      },
    },
    {
      id: 'industria', nome: 'Indústria', menu: 'industrias', oculta: true,
      async ver(c) {
        const p = { id: c.id }, status = c.q.status ?? 'PEDIDO';
        const [d, k, pl, a, o] = await Promise.all([c.get('GET /super-admin/industry/industries/:id', p), c.get('GET /super-admin/industry/industries/:id/portfolio', p, { status }), c.get('GET /super-admin/industry/plans'), c.tentar('GET /super-admin/industry/industries/:id/audit', p), c.tentar('GET /super-admin/industry/industries/:id/suppressed', p, { days: 28 })]);
        c.titulo(d.trade_name || d.legal_name, cnpj(d.cnpj), [c.url('industrias'), 'Indústrias']);
        const verdes = k.filter((x) => x.status === 'PEDIDO' && x.classification === 'VERDE').map((x) => x.gtin), opcoes = k.map((x) => [x.gtin, `${x.product_name || 'sem nome'} (${x.gtin})`]);
        return [
          c.stats([['Situação', c.status(INDUSTRIA)(d.status)], ...['PEDIDO', 'APROVADO'].map((s) => [s === 'PEDIDO' ? 'Em análise' : 'Liberados', c.num(d.portfolioSummary.filter((x) => x.status === s).reduce((n, x) => n + Number(x.n), 0))])]), d.status_reason ? c.text(`Motivo: ${d.status_reason}`) : '',
          d.status !== 'ATIVA' ? c.acao('aprovarIndustria', p) : c.acao('suspenderIndustria', p), d.status !== 'ENCERRADA' ? c.acao('encerrarIndustria', p) : '', c.acao('salvarIndustria', p, d),
          c.section('Acessos ao portal', c.table(d.users, [['Pessoa', (x) => c.lines(c.bold(x.name), c.muted(x.email))], ['Último acesso', 'last_login_at', c.when], ['Ação', (x) => c.acao(x.is_active ? 'bloquearIndustriaUsuario' : 'liberarIndustriaUsuario', { ...p, usuario: x.id })]], { empty: 'Nenhum acesso.' }), c.acao('criarIndustriaUsuario', p)),
          c.section('Contratos', c.table(d.contracts, [['Contrato', (x) => c.lines(c.link(x.number, `contrato/${x.id}`), c.muted(pl.find((y) => y.code === x.plan)?.name || x.plan))], ['Situação', 'status', c.status(CONTRATO)], ['Vigência', (x) => `${c.day(x.starts_on)} a ${c.day(x.ends_on)}`], ['Área', area], ['Preço', (x) => `${c.money(x.base_fee_cents)} + ${c.money(x.price_per_gtin_cents)} por produto`]], { empty: 'Nenhum contrato.' }), c.acao('criarContratoIndustria', p, {}, { planos: pl.map((x) => [x.code, `${x.name}: ${c.money(x.base_fee_cents)} + ${c.money(x.price_per_gtin_cents)} por produto`]) })),
          c.section('Carteira de produtos', c.text('Verde: prefixo da empresa. Amarelo: só a marca confere, exige documento. Vermelho: de outra empresa, só com licença.'), c.filtros([['status', 'Mostrar', 'escolha', { opcoes: CARTEIRA, nenhum: 'Todos', padrao: 'PEDIDO' }]]),
            c.table(k, [['Produto', (x) => c.lines(c.bold(x.product_name || 'Sem nome no catálogo'), c.muted([x.gtin, x.brand].filter(Boolean).join(' · ')), x.owned_by && c.pill(`Já é de ${x.owned_by}`, 'critical'))], ['Conferência', (x) => c.lines(c.status(COR)(x.classification), c.muted(x.classification_reason))], ['Situação', (x) => c.lines(c.status(CARTEIRA)(x.status), c.muted([x.evidence_type, x.evidence_ref].filter(Boolean).join(': ')), c.muted(x.decision_note))]], { empty: 'Nada nesta lista.' }),
            verdes.length ? c.acao('liberarVerdes', p, { gtins: verdes }) : '', k.length ? c.acao('decidirCarteira', p, {}, { produtos: opcoes }) : '', c.acao('incluirCarteira', p)),
          o ? c.section('O que a regra de anonimato escondeu', c.table(o.byReason, [['Nível', 'level', (v) => c.human(String(v).toLowerCase())], ['Motivo', 'reason', c.label(OCULTO)], ['Números', 'cells', c.num]], { empty: 'Nada escondido.' }), o.noData?.length ? c.text(`Sem venda somada: ${o.noData.map((x) => x.product_name || x.gtin).slice(0, 20).join(', ')}`) : '', o.samples?.length ? c.fold('Exemplos', c.auto(o.samples)) : '') : '',
          a ? c.section('Consultas da indústria', c.table(a.days, [['Dia', 'day', c.day], ['Consultas', 'queries', c.num], ['Por bairro', 'neighborhood_queries', c.num], ['Recortes', 'distinct_filters', c.num], ['Sinais', (x) => (x.flags?.length ? x.flags.map((f) => c.pill(f, 'critical')) : '—')]], { empty: 'Nenhuma consulta.' }), c.fold('Últimas consultas', c.table(a.recent, [['Quando', 'at', c.when], ['Quem', (x) => (x.preview ? 'Prévia do superadmin' : x.user_email)], ['Consulta', (x) => c.lines(x.endpoint, c.muted(typeof x.filters === 'string' ? x.filters : JSON.stringify(x.filters)))], ['Linhas', 'cells_returned', c.num]]))) : '',
          c.section('Registro', c.table(d.events, [['Quando', 'at', c.when], ['O quê', 'action', (v) => c.human(String(v).toLowerCase())], ['Quem', 'actor']], { empty: 'Nada ainda.' })),
        ];
      },
    },
    {
      id: 'contrato', nome: 'Contrato da indústria', menu: 'industrias', oculta: true,
      async ver(c) {
        const p = { id: c.id }, x = await c.get('GET /super-admin/industry/contracts/:id', p), dias = 28;
        const [v, m, b, k, h, g] = await Promise.all([c.tentar('GET /super-admin/industry/contracts/:id/preview/overview', p), c.tentar('GET /super-admin/industry/contracts/:id/preview/map', p, { level: 'CIDADE', days: dias }), c.tentar('GET /super-admin/industry/contracts/:id/preview/map', p, { level: 'BAIRRO', days: dias }), x.features?.includes('CATEGORIA') ? c.tentar('GET /super-admin/industry/contracts/:id/preview/category', p) : null, x.features?.includes('HORA') ? c.tentar('GET /super-admin/industry/contracts/:id/preview/hourly', p) : null, c.q.gtin ? c.tentar('GET /super-admin/industry/contracts/:id/preview/products/:gtin', { ...p, gtin: c.q.gtin }) : null]);
        c.titulo(`Contrato ${x.number}`, x.industry_name || '', [c.url(`industria/${x.industry_id}`), 'Indústria']);
        const lugar = [['Lugar', (y) => [y.neighborhood, y.city, y.uf].filter(Boolean).join(', ')], ['Unidades', 'units', c.num], ['Mudança', 'growthPercent', c.pct], ['Preço médio', 'avgPrice', c.reais], ['Faturamento', 'revenue', c.reais]];
        return [
          c.stats([['Situação', c.status(CONTRATO)(x.status)], ['Vigência', `${c.day(x.starts_on)} a ${c.day(x.ends_on)}`], ['Produtos', c.num(x.gtin_limit), '', x.approved_gtins === undefined ? '' : `${c.num(x.approved_gtins)} liberados`], ['Prévia', x.preview_approved_at ? c.pill('Aprovada', 'ok') : c.pill('Falta aprovar', 'warning')]]), x.status_reason ? c.text(`Motivo: ${x.status_reason}`) : '',
          c.kv([['Área', area(x)], ['Preço', `${c.money(x.base_fee_cents)} + ${c.money(x.price_per_gtin_cents)} por produto`], ['Desconto', c.pct(x.discount_pct)], ['Vence dia', x.billing_day], ['Recursos', x.features?.map((f) => RECURSO[f] || f).join(', ')], ['Contrato assinado', x.signed_document_ref || 'Não registrado'], ['Prévia aprovada', x.preview_approved_at ? `${c.when(x.preview_approved_at)}, ${x.preview_approved_by}` : 'Não']]),
          x.status === 'RASCUNHO' ? c.acao('salvarContratoIndustria', p, x) : '', x.status !== 'ENCERRADO' ? c.acao('aprovarPrevia', p) : '', ['RASCUNHO', 'SUSPENSO'].includes(x.status) ? c.acao('ativarContratoIndustria', p) : '', x.status === 'ATIVO' ? c.acao('suspenderContratoIndustria', p) : '', x.status !== 'ENCERRADO' ? c.acao('encerrarContratoIndustria', p) : '', c.acao('emitirFaturaIndustria', p),
          c.section('O que a indústria vai ver', v ? [c.stats([['Unidades em 7 dias', c.num(v.week.units), '', c.pct(v.weekGrowthPercent)], ['Faturamento em 7 dias', c.reais(v.week.revenue)], ['Produtos com venda', c.num(v.products.length)], ['Cidades', c.num(m?.places?.length)], ['Bairros', c.num(b?.places?.length)]]), c.table(v.products, [['Produto', (y) => c.link(y.name || y.gtin, `contrato/${c.id}`, { gtin: y.gtin })], ['Unidades', 'units', c.num], ['Faturamento', 'revenue', c.reais], ['Mudança', 'growthPercent', c.pct]], { empty: 'Nenhum produto com venda.' })] : c.notice('A prévia não pôde ser montada agora.', 'warning')),
          g ? c.section(g.name || 'Produto', c.table(g.series, [['Período', 'period', c.day], ['Unidades', 'units', c.num], ['Faturamento', 'revenue', c.reais], ['Preço médio', 'avgPrice', c.reais], ['Lojas', 'stores', c.num]]), c.table(g.cities, [['Cidade', (y) => `${y.city} (${y.uf})`], ['Unidades', 'units', c.num], ['Faturamento', 'revenue', c.reais]])) : '',
          c.fold('Cidades que ela verá', c.table(m?.places, lugar, { empty: 'Nenhuma.' })), c.fold('Bairros que ela verá', c.table(b?.places, lugar, { empty: 'Nenhum.' })),
          k ? c.fold('Participação na categoria', c.table(k.places, [['Categoria', 'category'], ['Lugar', (y) => [y.city, y.uf].filter(Boolean).join(', ')], ['Semana', 'week_start', c.day], ['Participação', 'sharePercent', c.pct]], { empty: 'Nada publicado.' })) : '', h ? c.fold('Venda por hora', c.table(h.hours, [['Hora', 'hour', c.when], ['Unidades', 'units', c.num], ['Faturamento', 'revenue', c.reais]], { empty: 'Nada publicado.' })) : '',
        ];
      },
    },
    {
      id: 'dados', nome: 'Privacidade e dados',
      async ver(c) {
        const [r, s] = await Promise.all([c.get('GET /super-admin/industry/policy'), c.get('GET /super-admin/industry/data/status')]);
        const g = r.policy, sem = s.stores.filter((x) => !x.city_code);
        return [
          c.stats([['Lojas com endereço', `${c.num(s.stores.length - sem.length)} de ${c.num(s.stores.length)}`, sem.length ? 'warning' : ''], ['Mínimo de lojas por número', c.num(g.minStoresPerCell)], ['Peso máximo de uma loja', c.pct(Math.round(g.maxStoreShare * 100))], ['Produtos esperando histórico', c.num(s.pendingBackfill)]]),
          c.section('Regras de anonimato', c.acao('salvarRegrasDados', {}, { ...g, maxStoreShare: Math.round(g.maxStoreShare * 100), categoryMaxBrandShare: Math.round(g.categoryMaxBrandShare * 100) }), c.fold('Histórico de mudanças', c.table(r.history, [['Quando', 'changed_at', c.when], ['Quem', 'changed_by'], ['Afrouxou', (x) => (x.loosened ? c.pill('Sim', 'critical') : 'Não')], ['Como ficou', 'after', (v) => (typeof v === 'string' ? v : JSON.stringify(v))]], { empty: 'Nenhuma mudança.' }))),
          c.section('Números somados', c.acao('recalcularDados'), c.acao('historicoDados'), c.table(s.cells, [['Período', 'grain'], ['Publicados', 'published', c.num], ['Escondidos', 'suppressed', c.num]], { empty: 'Nada calculado.' }), c.fold('Últimos recálculos', c.table(s.runs, [['Quando', 'started_at', c.when], ['Período', (x) => `${c.day(x.from_day)} a ${c.day(x.to_day)}`], ['Resultado', (x) => (x.error ? c.pill(`Falhou: ${x.error}`, 'critical') : x.finished_at ? `${c.num(x.published)} publicados, ${c.num(x.suppressed)} escondidos` : 'Rodando')]])), c.fold('Cobertura por lugar', c.table(s.coverage, [['Lugar', (x) => [x.city, x.uf].filter(Boolean).join(', ')], ['Nível', 'level'], ['Lojas', 'stores', c.num], ['Publicado', 'published', c.yes]]))),
          c.section('Lojas', c.text('Sem cidade e bairro a loja não entra nos dados.'), c.table([...sem, ...s.stores.filter((x) => x.city_code)], [['Loja', (x) => c.lines(c.bold(x.name), c.muted(`${plano(x.plan_type || 'FREE')} · ${cnpj(x.cnpj)}`))], ['Endereço', (x) => (x.city_code ? c.lines([x.neighborhood, x.city, x.uf].filter(Boolean).join(', '), c.muted(x.source)) : c.pill('Sem endereço', 'warning'))], ['Participa', (x) => (x.participation === 'SAIU' ? 'Saiu' : 'Sim')], ['Última venda', 'last_sale', c.day], ['Ações', (x) => [x.cnpj ? c.acao('enderecoPeloCnpj', { mercado: x.id }) : '', c.acao('digitarEndereco', { mercado: x.id }, x)]]])),
        ];
      },
    },
    {
      id: 'faturasindustria', nome: 'Cobrança da indústria',
      async ver(c) {
        const mes = /^\d{4}-\d{2}$/.test(c.q.mes || '') ? c.q.mes : new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 7);
        const [b, i, r] = await Promise.all([c.get('GET /super-admin/industry/billing', {}, { month: mes }), c.get('GET /super-admin/industry/invoices', {}, { industryId: c.q.industria }), c.get('GET /super-admin/industry/revenue')]);
        return [
          c.stats([['Por mês', c.money(r.monthlyRecurringCents), '', `${c.num(r.billedGtins)} produtos`], ...r.invoices.map((x) => [`Faturas: ${[COBRANCA_IND[x.status] || x.status].flat()[0].toLowerCase()}`, c.money(x.cents), x.status === 'VENCIDA' ? 'critical' : '', c.num(x.n)])]),
          c.section(`Mês ${mes.split('-').reverse().join('/')}`, c.filtros([['mes', 'Mês (ano-mês)', 'texto', { ex: '2026-12' }]]), c.table(b.contracts, [['Indústria', (x) => c.lines(c.link(x.bill.industry, `industria/${x.bill.industryId}`), c.muted(x.bill.number), x.bill.activeFraction < 1 && c.muted(`${Math.round(x.bill.activeFraction * 100)}% do mês`))], ['Produtos', 'bill.gtins', c.num], ['Base', 'bill.baseCents', c.money], ['Produtos (R$)', 'bill.gtinCents', c.money], ['Desconto', 'bill.discountCents', c.money], ['Total', 'bill.amountCents', c.money], ['Fatura', (x) => (x.invoice ? c.status(COBRANCA_IND)(x.invoice.status) : c.acao('emitirFaturaIndustria', { id: x.bill.contractId }, { month: mes }))]], { empty: 'Nenhum contrato valeu neste mês.' }), c.text(`Total: ${c.money(b.totalCents)}`, '')),
          c.section('Faturas', c.table(i, [['Fatura', (x) => c.lines(c.bold(x.number), c.muted(String(x.month).slice(0, 7).split('-').reverse().join('/')))], ['Valor', 'amount_cents', c.money], ['Vence', 'due_date', c.day], ['Situação', (x) => c.lines(c.status(COBRANCA_IND)(x.status), x.paid_at && c.muted(c.day(x.paid_at)))], ['Abrir', (x) => c.ext(x.invoice_url, 'Fatura')], ['Ações', (x) => (['ABERTA', 'VENCIDA'].includes(x.status) ? [c.acao('baixarFaturaIndustria', { id: x.id }), c.acao('cancelarFaturaIndustria', { id: x.id })] : '—')]], { empty: 'Nenhuma fatura.' })),
          c.section('Renovações em 60 dias', c.table(r.renewals, [['Indústria', 'industry', c.bold], ['Contrato', (x) => c.link(x.number, `contrato/${x.id}`)], ['Vence em', 'ends_on', c.day]], { empty: 'Nenhuma.' })),
        ];
      },
    },
    {
      id: 'parceiros', nome: 'Parceiros (ERPs)',
      async ver(c) {
        const l = await c.get('GET /super-admin/partners');
        return [c.acao('criarParceiro'), ...(l.length ? l.map((x) => {
          const p = { id: x.id }, itens = Object.entries(x.checklist || {});
          return c.section(x.name,
            c.kv([['Situação', c.join(c.status(PARCEIRO)(x.status), x.publicListing && c.pill('Na lista pública'), x.firstParty && c.pill('Sistema da casa'))], ['Identificador', x.clientId], ['Lojas', c.num(x.markets)], ['Última chamada', c.when(x.lastCallAt)], ['Contato', x.contactEmail], ['Site', x.website], ['Avisos ligados', c.yes(x.webhook)], x.firstParty && ['Clientes ativos', `${c.num(x.activeCustomers)} (${c.num(x.accountsCreated)} contas criadas)`], ['Homologação', `${itens.filter(([, ok]) => ok).length} de ${itens.length}`]]),
            c.fold('Roteiro de homologação', c.table(itens, [['Passo', '0'], ['Feito', '1', c.yes]])),
            x.status !== 'HOMOLOGADO' ? c.acao('homologarParceiro', p) : x.publicListing ? c.acao('tirarDaLista', p) : c.acao('porNaLista', p), x.status === 'SUSPENSO' ? c.acao('reativarParceiro', p) : c.acao('suspenderParceiro', p), c.acao(x.firstParty ? 'tirarDaCasa' : 'porNaCasa', p), x.firstParty ? c.acao('descontoParceiro', p, { percent: x.planDiscountPercent }) : '', c.acao('novoSegredo', p));
        }) : [c.text('Nenhum ERP cadastrado.')])];
      },
    },
  ],
  acoes: {
    // Contas e usuários
    criarConta: { chamada: 'POST /super-admin/markets', rotulo: 'Nova conta', campos: [...CONTA, ['active', 'Acesso liberado', 'sim', { padrao: true }]], corpo: semZ, depois: (r) => [`conta/${r.id}`, { nome: r.name }] },
    salvarConta: { chamada: 'PATCH /super-admin/markets/:id', rotulo: 'Editar conta', campos: CONTA, corpo: semZ },
    liberarTeste: { chamada: 'PATCH /super-admin/markets/:id', rotulo: 'Liberar teste', campos: MANTER, corpo: (b) => ({ ...b, billingStatus: 'TRIAL', active: true, accessExpiresAt: null, trialEndsAt: null }), aviso: 'Põe a conta em teste, com o prazo padrão.' },
    ativarConta: { chamada: 'PATCH /super-admin/markets/:id', rotulo: 'Ativar conta', campos: [...MANTER, ...DATAS], corpo: (b) => ({ ...b, billingStatus: 'ACTIVE', active: true }), aviso: 'Marca a cobrança como ativa e libera o acesso.' },
    bloquearConta: { chamada: 'PATCH /super-admin/markets/:id', rotulo: 'Bloquear conta', campos: [...MANTER, ...DATAS], corpo: (b) => ({ ...b, active: false }), aviso: 'Todos os usuários desta conta perdem o acesso.', perigo: true, sensivel: true },
    desbloquearConta: { chamada: 'PATCH /super-admin/markets/:id', rotulo: 'Desbloquear conta', campos: [...MANTER, ...DATAS], corpo: (b) => ({ ...b, active: true }) },
    criarUsuario: { chamada: 'POST /super-admin/users', rotulo: 'Novo usuário', campos: [...USUARIO.slice(0, 2), ['password', 'Senha', 'senha', { req: true }], ...USUARIO.slice(2)], sensivel: true },
    salvarUsuario: { chamada: 'PUT /super-admin/users/:id', rotulo: 'Editar usuário', campos: [...USUARIO.slice(0, 2), ['password', 'Nova senha', 'senha', { dica: 'Vazio mantém a atual.' }], ...USUARIO.slice(2)], sensivel: true },
    trocarPapel: { chamada: 'PATCH /super-admin/users/:id/role', rotulo: 'Trocar papel', campos: [USUARIO[2]], sensivel: true },
    bloquearUsuario: { chamada: 'PATCH /super-admin/users/:id/status', rotulo: 'Bloquear acesso', corpo: () => ({ active: false }), perigo: true },
    liberarUsuario: { chamada: 'PATCH /super-admin/users/:id/status', rotulo: 'Liberar acesso', corpo: () => ({ active: true }) },
    // Clientes
    atualizarSaude: { chamada: 'POST /super-admin/crm/health/refresh', rotulo: 'Recalcular a saúde', mostrar: feitoCom((r) => `${r.updated} clientes recalculados.`), tempo: 120_000 },
    trocarResponsavel: { chamada: 'PATCH /super-admin/crm/customers/:id/owner', rotulo: 'Trocar responsável', campos: [['ownerEmail', 'E-mail do responsável', 'email', { vazio: true, de: 'accountOwnerEmail' }]] },
    registrarContato: { chamada: 'POST /super-admin/crm/customers/:id/activities', rotulo: 'Registrar contato', campos: [['activityType', 'Tipo', 'escolha', { opcoes: CONTATO, req: true, padrao: 'NOTE' }], ['title', 'Resumo', 'texto', { req: true }], ['body', 'Detalhes', 'area']] },
    criarTarefa: { chamada: 'POST /super-admin/crm/customers/:id/tasks', rotulo: 'Nova tarefa', campos: [['title', 'O que fazer', 'texto', { req: true }], ['dueDate', 'Prazo', 'data'], ['priority', 'Prioridade', 'escolha', { opcoes: PRIORIDADE, req: true, padrao: 'NORMAL' }], ['assigneeEmail', 'Responsável (e-mail)', 'email'], ['description', 'Detalhes', 'area']] },
    concluirTarefa: { chamada: 'POST /super-admin/crm/tasks/:id/complete', rotulo: 'Concluir', semCorpo: true },
    cancelarTarefa: { chamada: 'DELETE /super-admin/crm/tasks/:id', rotulo: 'Cancelar tarefa', perigo: true },
    // Assinatura
    trocarPlano: { chamada: 'PATCH /super-admin/subscriptions/:id/plan', rotulo: 'Trocar plano', campos: [PLANO_CAMPO, VAZIO], sensivel: true },
    trocarSituacao: { chamada: 'PATCH /super-admin/subscriptions/:id/status', rotulo: 'Trocar situação', campos: [['status', 'Situação', 'escolha', { opcoes: SITUACAO, req: true }], ['cancelBilling', 'E a cobrança', 'escolha', { opcoes: { KEEP: 'Manter', AT_PERIOD_END: 'Encerrar no fim do período', IMMEDIATELY: 'Encerrar agora' }, req: true, padrao: 'KEEP' }], VAZIO], aviso: 'Bloquear por aqui não cancela a cobrança no Asaas: confira lá também.', sensivel: true },
    ajustarLimites: { chamada: 'PATCH /super-admin/subscriptions/:id/limits', rotulo: 'Ajustar limites', campos: [...LIMITES, ['customPriceCents', 'Preço combinado (R$)', 'centavos', { nulo: true }], ['unlimited', 'Sem nenhum limite', 'sim'], VAZIO], aviso: 'Campo vazio volta para o padrão do plano. Preencha todos os que devem continuar diferentes. Use -1 para ilimitado.', sensivel: true },
    prorrogarTeste: { chamada: 'POST /super-admin/billing/accounts/:id/actions', rotulo: 'Prorrogar teste', campos: [['days', 'Dias a mais (1 a 60)', 'int', { req: true, padrao: 7 }], VAZIO], corpo: (b) => ({ ...b, action: 'EXTEND_TRIAL' }) },
    cortesia: { chamada: 'POST /super-admin/billing/accounts/:id/actions', rotulo: 'Dar plano de cortesia', campos: [PLANO_CAMPO, ['days', 'Dias (1 a 365)', 'int', { req: true, padrao: 30 }], VAZIO], corpo: (b) => ({ ...b, action: 'COURTESY' }), sensivel: true },
    darCreditos: { chamada: 'POST /super-admin/billing/accounts/:id/actions', rotulo: 'Dar créditos de IA', campos: [['credits', 'Créditos', 'int', { req: true, padrao: 100 }], VAZIO], corpo: (b) => ({ ...b, action: 'CREDITS' }), sensivel: true },
    trocarSemCobrar: { chamada: 'POST /super-admin/billing/accounts/:id/actions', rotulo: 'Trocar de plano sem cobrar', campos: [PLANO_CAMPO, VAZIO], corpo: (b) => ({ ...b, action: 'CHANGE_PLAN' }), aviso: 'Sem data de fim.', sensivel: true },
    salvarContrato: { chamada: 'POST /super-admin/subscriptions/:id/contract', rotulo: 'Contrato de rede', campos: [['monthlyPriceCents', 'Valor por mês (R$)', 'centavos', { req: true }], ['daysUntilDue', 'Dias para pagar', 'int', { padrao: 10 }], ...LIMITES, ['contactName', 'Contato'], ['contactEmail', 'E-mail do financeiro', 'email'], ['notes', 'Observações', 'area']], mostrar: (r, ui) => (r.warning ? ui.notice(r.warning, 'warning') : ''), sensivel: true },
    encerrarContrato: { chamada: 'DELETE /super-admin/subscriptions/:id/contract', rotulo: 'Encerrar contrato', campos: [['immediately', 'Encerrar agora, sem esperar o fim do período', 'sim'], VAZIO], naConsulta: true, mostrar: (r, ui) => (r.warning ? ui.notice(r.warning, 'warning') : ''), perigo: true, sensivel: true },
    reenviarFatura: { chamada: 'POST /super-admin/subscriptions/invoices/:id/resend', rotulo: 'Reenviar', semCorpo: true, feito: 'Pedido enviado.', mostrar: (r, ui) => (r.warning ? ui.notice(r.warning, 'warning') : '') },
    ligarFilial: { chamada: 'POST /super-admin/subscriptions/:id/branches', rotulo: 'Ligar uma filial', campos: [['branchMarketId', 'Mercado', 'escolha', { opcoes: (d) => d.mercados || [], req: true }]], sensivel: true },
    soltarFilial: { chamada: 'DELETE /super-admin/subscriptions/branches/:filial', rotulo: 'Soltar da rede', perigo: true, sensivel: true },
    mudarPreco: { chamada: 'PATCH /super-admin/subscriptions/catalog/:codigo/price', rotulo: 'Mudar preço', campos: [['priceCents', 'Novo preço por mês (R$)', 'centavos', { req: true }], VAZIO], aviso: 'Vale para novas contratações.', mostrar: (r, ui) => (r.warning ? ui.notice(r.warning, 'warning') : ''), sensivel: true },
    editarPlano: { chamada: 'PATCH /super-admin/subscriptions/catalog/:codigo', rotulo: 'Editar plano', campos: [['displayName', 'Nome', 'texto', { req: true }], ['description', 'Descrição', 'area'], ['monthlyInvoiceLimit', 'Notas por semana', 'int'], ['branchLimit', 'Lojas', 'int'], ['pdvPerBranchLimit', 'Caixas por loja', 'int'], ['pdvLimit', 'Caixas no total', 'int'], ['userSeatLimit', 'Usuários', 'int'], ['historyRetentionDays', 'Histórico (dias)', 'int'], ['fullInsights', 'Análises completas', 'sim'], ['purchasable', 'Pode ser comprado pelo site', 'sim'], ['isActive', 'Ligado', 'sim']], aviso: 'Use -1 para ilimitado.', sensivel: true },
    recursoLigado: { chamada: 'PUT /super-admin/billing/features/:plan/:feature', rotulo: 'Recurso', campos: [['enabled', 'Incluído', 'sim']] },
    recursoNumero: { chamada: 'PUT /super-admin/billing/features/:plan/:feature', rotulo: 'Recurso', campos: [['enabled', 'Incluído', 'sim'], ['amount', 'Quantidade', 'int']] },
    salvarAdicional: { chamada: 'PUT /super-admin/billing/addons/:codigo', rotulo: 'Editar', campos: [['monthlyPriceCents', 'Preço por mês (R$)', 'centavos', { req: true, de: 'monthly_price_cents' }], ['active', 'Ligado', 'sim']], sensivel: true },
    resolverExcecao: { chamada: 'POST /super-admin/billing/exceptions/:id/resolve', rotulo: 'Resolver', campos: [['resolution', 'Como foi resolvido', 'texto', { largo: true }]] },
    conectarAvisos: { chamada: 'POST /super-admin/billing/asaas/webhook', rotulo: 'Conectar avisos de pagamento', campos: [['email', 'E-mail de alerta', 'email', { dica: 'Opcional.' }]], aviso: 'Cadastra no Asaas um aviso com senha nova. O anterior deixa de valer.', sensivel: true, tempo: 60_000 },
    salvarNota: { chamada: 'PUT /super-admin/billing/invoice-settings', rotulo: 'Nota fiscal', campos: [['nfseEnabled', 'Emitir nota a cada pagamento', 'sim'], ['nfseServiceCode', 'Código do serviço municipal', 'texto', { nulo: true }], ['nfseServiceName', 'Descrição do serviço', 'texto', { nulo: true, largo: true }], ['nfseIssRate', 'ISS (%, de 0 a 5)', 'dec', { nulo: true }], ['nfseObservations', 'Observações na nota', 'area', { nulo: true }]], aviso: 'Vale para as próximas assinaturas.', sensivel: true },
    salvarRegras: { chamada: 'PUT /super-admin/billing/settings', rotulo: 'Regras', campos: [['trialDays', 'Dias de teste (0 a 60)', 'int', { req: true }], ['graceDays', 'Tolerância no atraso (0 a 60)', 'int', { req: true }], ['restrictedDays', 'Dias em só consulta antes de voltar ao grátis (1 a 365)', 'int', { req: true }]], sensivel: true },
    rodarCiclo: { chamada: 'POST /super-admin/billing/lifecycle/run', rotulo: 'Rodar o ciclo agora', semCorpo: true, aviso: 'Encerra testes, restringe contas em atraso e manda avisos. Roda sozinho às 8h15.', mostrar: (r, ui) => ui.kv([['Testes encerrados', r.trialsEnded], ['Lembretes de teste', r.trialReminders], ['Contas restritas', r.restricted], ['Voltaram ao grátis', r.backToFree], ['Canceladas no fim', r.canceledAtEnd], ['Retomadas', r.resumed], ['Avisos de uso', r.usageNotices]]), sensivel: true, tempo: 180_000 },
    salvarRegra: { chamada: 'POST /super-admin/crm/dunning/rules', rotulo: 'Nova regra', campos: [['id', '', 'oculto'], ['name', 'Nome', 'texto', { req: true }], ['daysOffset', 'Dias do vencimento', 'int', { req: true, dica: 'Negativo é antes de vencer.' }], ['action', 'O que faz', 'escolha', { opcoes: REGUA, req: true }], ['message', 'Mensagem', 'area'], ['isActive', 'Ligada', 'sim']] },
    excluirRegra: { chamada: 'DELETE /super-admin/crm/dunning/rules/:id', rotulo: 'Excluir', perigo: true },
    rodarRegua: { chamada: 'POST /super-admin/crm/dunning/run', rotulo: 'Rodar a régua agora', semCorpo: true, aviso: 'Pode mandar cobranças aos clientes.', mostrar: (r, ui) => ui.card(ui.bold(`${r.invoicesChecked} faturas vistas, ${r.actionsExecuted} ações feitas`), ui.pre((r.details || []).join('\n') || 'Nada a fazer.')), sensivel: true, tempo: 120_000 },
    salvarAviso: { chamada: 'PUT /super-admin/billing/templates/:tipo', rotulo: 'Texto do aviso', campos: [['title', 'Título', 'texto', { req: true, max: 160, largo: true }], ['body', 'Texto', 'area', { req: true, max: 600 }], ['sendApp', 'No app', 'sim'], ['sendEmail', 'Por e-mail', 'sim'], ['sendWhatsapp', 'Pelo WhatsApp', 'sim']] },
    restaurarAviso: { chamada: 'PUT /super-admin/billing/templates/:tipo', rotulo: 'Voltar ao texto padrão', corpo: () => ({ reset: true }), perigo: true },
    // IA
    salvarIA: { chamada: 'PUT /super-admin/ai/settings', rotulo: 'Ligar, desligar e orçamento', campos: [['enabled', 'IA da plataforma ligada', 'sim'], ['pilotOnly', 'Só para mercados de teste', 'sim'], ['dailyBudgetUsd', 'Teto de gasto por dia (US$)', 'dec', { req: true }], ['lowBalanceAlertUsd', 'Avisar com saldo abaixo de (US$)', 'dec', { req: true }], ['defaultMonthlyCapCredits', 'Teto mensal por mercado (créditos)', 'int', { req: true }], ['usdBrl', 'Câmbio (R$ por US$)', 'dec', { req: true }], ['pilotGrantCredits', 'Créditos ao entrar no teste', 'int', { req: true }]], sensivel: true },
    salvarAutonomia: { chamada: 'PUT /super-admin/ai/autonomy', rotulo: 'Agentes agindo sozinhos', campos: [['enabled', 'Liberado', 'sim'], ['maxActionCap', 'Teto por pedido (R$)', 'dec', { req: true }]], aviso: 'Liberado, o lojista pode deixar o agente montar o rascunho de compra. Nada vai ao fornecedor sem revisão.', sensivel: true },
    testarIA: { chamada: 'POST /super-admin/ai/console', rotulo: 'Testar uma tarefa', campos: [['marketId', 'Mercado de teste', 'escolha', { opcoes: (d) => d.pilotos || [], req: true }], ['task', 'Tarefa', 'escolha', { opcoes: { CHAT: 'Pergunta no chat', EXPLAIN: 'Por quê de uma oportunidade', JEV: 'Decisão do Jev' }, req: true, padrao: 'CHAT' }], ['input', 'Pergunta', 'area'], ['opportunityId', 'Código da oportunidade', 'texto', { dica: 'Opcional. Vazio usa a mais importante.' }]], botao: 'Rodar teste', feito: 'Teste feito, sem gastar créditos do mercado.', mostrar: (r, ui) => ui.html(`${ui.kv([['Camada', r.camada], ['Provedor', r.provedor], ['Portão', r.portao], ['Tokens', `${r.tokensEntrada ?? 0} / ${r.tokensSaida ?? 0}`], ['Custo', ui.reais(r.custoBrl)], ['Tempo', `${r.tempoMs} ms`], ['Oportunidade', r.oportunidade], ['Consultas', r.consultas?.join(', ')]])}${ui.pre(r.resposta)}`), tempo: 120_000 },
    salvarChave: { chamada: 'PUT /super-admin/ai/providers/:servico', rotulo: 'Configurar', campos: [['apiKey', 'Chave', 'senha', { dica: 'Vazia mantém a atual.' }], ['model', 'Modelo, número ou remetente', 'texto', { vazio: true, dica: 'IA: modelo padrão. WhatsApp: ID do número. E-mail: remetente. Asaas: e-mail de alerta.' }], ['baseUrl', 'Endereço', 'escolha', { opcoes: (d) => d.enderecos || [] }], ['priority', 'Prioridade', 'int'], ['enabled', 'Ligado', 'sim']], sensivel: true, tempo: 60_000 },
    testarChave: { chamada: 'POST /super-admin/ai/providers/:servico/test', rotulo: 'Testar', feito: 'Teste feito.', mostrar: (r, ui) => ui.notice(`${r.message} (${r.latencyMs} ms)${r.balance ? `. Saldo: ${r.balance}` : ''}`, r.ok ? 'ok' : 'critical'), tempo: 60_000 },
    removerChave: { chamada: 'DELETE /super-admin/ai/providers/:servico/key', rotulo: 'Remover chave', perigo: true, sensivel: true },
    salvarWhatsapp: { chamada: 'PUT /super-admin/ai/whatsapp', rotulo: 'Configurar WhatsApp', campos: [['templateName', 'Modelo aprovado na Meta', 'texto', { vazio: true }], ['templateLang', 'Idioma', 'texto', { vazio: true }], ['verifyToken', 'Novo token de verificação', 'texto', { dica: 'Vazio mantém. Use o mesmo na Meta.' }], ['appSecret', 'Novo segredo do app', 'senha', { dica: 'Vazio mantém.' }]], sensivel: true },
    avisarWhatsapp: { chamada: 'POST /super-admin/ai/whatsapp/notify/:mercado', rotulo: 'Enviar avisos agora', campos: [['mercado', 'Mercado', 'escolha', { opcoes: (d) => d.pilotos || [], req: true }]], aviso: 'Manda mensagem de verdade para quem aceitou receber.', botao: 'Enviar', feito: 'Feito.', mostrar: feitoCom((r) => (r.enviadas ? `${r.enviadas} mensagens enviadas.` : 'Nada enviado: sem aceite, horário de silêncio ou sem novidade.')) },
    salvarTarefaIA: { chamada: 'PUT /super-admin/ai/routes/:tarefa', rotulo: 'Como a tarefa funciona', campos: ROTA_IA, sensivel: true },
    salvarReserva: { chamada: 'PUT /super-admin/ai/routes/:tarefa/fallbacks/:ordem', rotulo: 'Reserva', campos: RESERVA },
    removerReserva: { chamada: 'DELETE /super-admin/ai/routes/:tarefa/fallbacks/:ordem', rotulo: 'Remover', perigo: true },
    confirmarPedidoIA: { chamada: 'POST /super-admin/ai/orders/:id/confirm', rotulo: 'Confirmar pagamento', semCorpo: true, aviso: 'Confira o Pix no extrato: os créditos entram na hora.', sensivel: true },
    cancelarPedidoIA: { chamada: 'POST /super-admin/ai/orders/:id/cancel', rotulo: 'Cancelar pedido', semCorpo: true, perigo: true },
    salvarPacote: { chamada: 'PUT /super-admin/ai/plans', rotulo: 'Pacote', campos: [['id', '', 'oculto'], ['name', 'Nome', 'texto', { req: true }], ['credits', 'Créditos', 'int', { req: true }], ['priceCents', 'Preço (R$)', 'centavos', { req: true }], ['sortOrder', 'Ordem', 'int', { req: true }], ['active', 'Ligado', 'sim']], sensivel: true },
    porPiloto: { chamada: 'POST /super-admin/ai/pilots', rotulo: 'Pôr em teste', campos: [['marketId', '', 'oculto', { req: true }]], botao: 'Pôr em teste' },
    tirarPiloto: { chamada: 'DELETE /super-admin/ai/pilots/:mercado', rotulo: 'Tirar do teste', perigo: true },
    ajustarCarteira: { chamada: 'POST /super-admin/ai/wallets/:mercado/adjust', rotulo: 'Ajustar créditos', campos: [['delta', 'Créditos (negativo tira)', 'int', { req: true }], ['note', 'Motivo', 'texto', { req: true, largo: true }]], sensivel: true },
    tetoCarteira: { chamada: 'PUT /super-admin/ai/wallets/:mercado/cap', rotulo: 'Teto mensal', campos: [['monthlyCap', 'Créditos por mês', 'int', { nulo: true, dica: 'Vazio usa o padrão.' }]] },
    // Bipaê
    confirmarLeituras: { chamada: 'POST /super-admin/confere/orders/:id/confirm', rotulo: 'Confirmar pagamento', semCorpo: true, aviso: 'Confira o Pix no extrato: as leituras entram na hora.', sensivel: true },
    cancelarLeituras: { chamada: 'POST /super-admin/confere/orders/:id/cancel', rotulo: 'Cancelar pedido', semCorpo: true, perigo: true },
    criarPlanoLeituras: { chamada: 'POST /super-admin/confere/plans', rotulo: 'Novo plano', campos: [['name', 'Nome', 'texto', { req: true }], ['reads', 'Leituras', 'int', { req: true }], ['priceCents', 'Preço (R$)', 'centavos', { req: true }], ['active', 'Ligado', 'sim', { padrao: true }]] },
    editarPlanoLeituras: { chamada: 'PUT /super-admin/confere/plans/:id', rotulo: 'Editar', campos: [['name', 'Nome', 'texto', { req: true }], ['reads', 'Leituras', 'int', { req: true }], ['priceCents', 'Preço (R$)', 'centavos', { req: true }], ['active', 'Ligado', 'sim']] },
    excluirPlanoLeituras: { chamada: 'DELETE /super-admin/confere/plans/:id', rotulo: 'Excluir', perigo: true },
    ajustarLeituras: { chamada: 'POST /super-admin/confere/accounts/:mercado/adjust', rotulo: 'Ajustar saldo', campos: [['delta', 'Leituras (negativo tira)', 'int', { req: true }], ['note', 'Motivo', 'texto', { req: true, padrao: 'Ajuste pelo superadmin' }]], sensivel: true },
    salvarBipae: { chamada: 'PUT /super-admin/confere/settings', rotulo: 'Configurar o Bipaê', campos: [['enabled', 'Bipaê ligado', 'sim'], ['meuDanfeApiKey', 'Chave do Meu Danfe', 'senha', { dica: 'Vazia mantém a atual.' }], ['pricePerReadCents', 'Preço da leitura avulsa (R$)', 'centavos', { req: true }], ['trialReads', 'Leituras grátis', 'int', { req: true }], ['pixKey', 'Chave Pix', 'texto', { nulo: true }], ['pixMerchantName', 'Nome do recebedor', 'texto', { nulo: true, max: 25 }], ['pixMerchantCity', 'Cidade', 'texto', { nulo: true, max: 15 }], ['termsText', 'Termos que o mercado aceita', 'area', { req: true, linhas: 10 }]], aviso: 'Mudar os termos obriga todos os mercados a aceitar de novo.', sensivel: true, tempo: 60_000 },
    testarMeuDanfe: { chamada: 'POST /super-admin/confere/settings/test', rotulo: 'Testar a chave do Meu Danfe', feito: 'Teste feito.', mostrar: (r, ui) => ui.notice(r.message, r.ok ? 'ok' : 'critical'), tempo: 60_000 },
    diagnosticarNota: { chamada: 'POST /super-admin/confere/diagnose', rotulo: 'Investigar uma nota', campos: [['accessKey', 'Chave de acesso (44 números)', 'texto', { req: true, largo: true }]], botao: 'Investigar', feito: 'Consulta feita.', mostrar: (r, ui) => ui.html(`${ui.kv([['Resultado', r.outcome], ['Chave válida', ui.yes(r.validKey)], ['Modelo', r.model], ['Emitente', r.emitter], ['Itens', ui.num(r.items)], ['Mensagem', r.message]])}${ui.pre((r.trace || []).join('\n'))}`), tempo: 120_000 },
    trocarIcones: { chamada: 'POST /super-admin/confere/icons', rotulo: 'Trocar ícone', campos: [['icon192', 'Android, 192 x 192', 'arquivo', { req: true, aceita: 'image/png' }], ['icon512', 'Android, 512 x 512', 'arquivo', { req: true, aceita: 'image/png' }], ['maskable', 'Android com margem, 512 x 512', 'arquivo', { req: true, aceita: 'image/png' }], ['apple', 'iPhone, 180 x 180', 'arquivo', { req: true, aceita: 'image/png' }], ['background', 'Cor de fundo', 'texto', { req: true, ex: '#0F3A29' }]], tempo: 90_000 },
    restaurarIcones: { chamada: 'DELETE /super-admin/confere/icons', rotulo: 'Voltar ao ícone padrão', perigo: true },
    recalcularInteligencia: { chamada: 'POST /super-admin/confere/intelligence/rebuild', rotulo: 'Recalcular agora', mostrar: feitoCom((r) => `${r.cells} recortes desde ${String(r.from).split('-').reverse().join('/')}, mínimo de ${r.minStores} lojas.`), tempo: 120_000 },
    minimoLojas: { chamada: 'PUT /super-admin/confere/intelligence/min-stores', rotulo: 'Mínimo de lojas por número', campos: [['value', 'Lojas', 'int', { req: true }]], sensivel: true },
    // Artes
    criarTema: { chamada: 'POST /super-admin/art/themes', rotulo: 'Novo tema', campos: [['name', 'Nome', 'texto', { req: true }], ['occasion', 'Ocasião', 'escolha', { opcoes: (d) => d.ocasioes || [] }]], depois: (r) => `tema/${r.id}` },
    salvarTema: { chamada: 'PATCH /super-admin/art/themes/:id', rotulo: 'Nome, ocasião e cores', campos: [['name', 'Nome', 'texto', { req: true }], ['occasion', 'Ocasião', 'escolha', { opcoes: (d) => d.ocasioes || [], nulo: true }], ['tags', 'Palavras-chave', 'lista', { vazio: true, linhas: 2 }], ['sortOrder', 'Ordem', 'int'], ['palette.tag', 'Fundo da etiqueta de preço'], ['palette.tagText', 'Número do preço'], ['palette.card', 'Fundo do cartão'], ['palette.cardText', 'Nome do produto'], ['palette.accent', 'Detalhes']] },
    visualTema: { chamada: 'PATCH /super-admin/art/themes/:id', rotulo: 'Estilo e animação (avançado)', campos: [['style', 'Estilo', 'json', { req: true, linhas: 12, padrao: {} }], ['animation', 'Animação', 'json', { req: true, padrao: {}, dica: 'presets: respirar, parallax, entrada, selo, zoom, festa; duration em segundos.' }]] },
    publicarTema: { chamada: 'PATCH /super-admin/art/themes/:id', rotulo: 'Publicar tema', corpo: () => ({ status: 'PUBLISHED' }) },
    despublicarTema: { chamada: 'PATCH /super-admin/art/themes/:id', rotulo: 'Voltar a rascunho', corpo: () => ({ status: 'DRAFT' }) },
    excluirTema: { chamada: 'DELETE /super-admin/art/themes/:id', rotulo: 'Excluir tema', perigo: true, sensivel: true, depois: () => 'artes' },
    enviarSelo: { chamada: 'POST /super-admin/art/themes/:id/seal', rotulo: 'Enviar selo', campos: [['file', 'Imagem com fundo transparente', 'arquivo', { req: true, aceita: 'image/png,image/webp' }]], tempo: 120_000 },
    tirarSelo: { chamada: 'DELETE /super-admin/art/themes/:id/seal', rotulo: 'Tirar selo', perigo: true },
    enviarFundo: { chamada: 'POST /super-admin/art/themes/:id/formats/:formato/background', rotulo: 'Enviar fundo', campos: [['file', 'Imagem (até 4 MB)', 'arquivo', { req: true, aceita: IMAGEM }]], tempo: 120_000 },
    salvarAreas: { chamada: 'PUT /super-admin/art/themes/:id/formats/:formato/regions', rotulo: 'Áreas do fundo', campos: AREAS, corpo: doArea },
    sugerirAreas: { chamada: 'POST /super-admin/art/themes/:id/suggest', rotulo: 'Pedir sugestão à IA', campos: [['format', '', 'oculto', { req: true }], ['image', 'O fundo em tamanho reduzido (até 2 MB)', 'arquivo', { req: true, aceita: 'image/png,image/jpeg' }], ['candidatas', 'Áreas para a IA avaliar', 'linhas', { req: true, dica: 'Uma por linha: esquerda, topo, largura e altura, em %.' }]], corpo: ({ candidatas, ...b }) => ({ ...b, candidates: candidatas.map((l, i) => ({ id: i + 1, ...doRetangulo(l, `linha ${i + 1}`) })) }), botao: 'Pedir sugestão', feito: 'A IA respondeu. Nada foi mudado: use a sugestão em Áreas do fundo.', mostrar: (r, ui, { corpo }) => ui.kv([...Object.entries(AREA).map(([k, l]) => [l, praTela(corpo.candidates.find((x) => x.id === r.assignment?.[k])) || 'Nenhuma']), ['Nome', r.name], ['Ocasião', r.occasion], ['Palavras-chave', r.tags?.join(', ')], ['Cores', Object.entries(r.palette || {}).map(([k, v]) => `${k}: ${v}`).join(', ')], ['Observação', r.notes]]), tempo: 90_000 },
    salvarCamadas: { chamada: 'POST /super-admin/art/themes/:id/formats/:formato/layers', rotulo: 'Camadas (avançado)', campos: [['layers', 'Camadas, de trás para a frente', 'json', { req: true, linhas: 12 }], ['composite', 'Imagem com as camadas juntas', 'arquivo', { aceita: IMAGEM, dica: 'Opcional: sem ela, o servidor monta.' }]], corpo: (b) => ({ ...b, layers: JSON.stringify(b.layers) }), tempo: 120_000 },
    enviarElemento: { chamada: 'POST /super-admin/art/themes/:id/assets', rotulo: 'Enviar elemento', campos: [['file', 'Imagem', 'arquivo', { req: true, aceita: IMAGEM }]], feito: 'Enviado. Use o endereço nas camadas.', mostrar: (r, ui) => ui.pre({ url: r.url, w: r.width, h: r.height }), tempo: 120_000 },
    excluirFormato: { chamada: 'DELETE /super-admin/art/themes/:id/formats/:formato', rotulo: 'Excluir este formato', perigo: true },
    salvarIAArtes: { chamada: 'PUT /super-admin/art/ai-settings', rotulo: 'Configurar IA', campos: [['apiKey', 'Chave', 'senha', { dica: 'Vazia mantém a atual.' }], ['model', 'Modelo', 'texto', { req: true }]], sensivel: true },
    testarIAArtes: { chamada: 'POST /super-admin/art/ai-settings/test', rotulo: 'Testar IA', feito: 'Teste feito.', mostrar: (r, ui) => ui.notice(`${r.message} (${r.latencyMs} ms)`, r.ok ? 'ok' : 'critical'), tempo: 60_000 },
    removerIAArtes: { chamada: 'DELETE /super-admin/art/ai-settings/key', rotulo: 'Remover chave da IA', perigo: true, sensivel: true },
    criarChaveArtes: { chamada: 'POST /super-admin/art/api-keys', rotulo: 'Nova chave da API', campos: [['name', 'Nome', 'texto', { req: true }]], feito: 'Chave criada.', mostrar: segredo('Chave da API de temas', (r) => [['Segredo', r.secret]]), sensivel: true },
    revogarChaveArtes: { chamada: 'DELETE /super-admin/art/api-keys/:id', rotulo: 'Revogar', perigo: true },
    // Catálogo e coleta
    criarProduto: { chamada: 'POST /super-admin/catalog/products', rotulo: 'Novo produto', campos: PRODUTO, corpo: doProduto },
    salvarProduto: { chamada: 'PUT /super-admin/catalog/products/:id', rotulo: 'Editar produto', campos: PRODUTO, corpo: doProduto },
    trocarImagem: { chamada: 'POST /super-admin/catalog/products/:id/image', rotulo: 'Trocar imagem', campos: [['file', 'Imagem', 'arquivo', { req: true, aceita: IMAGEM, dica: 'Encaixada num quadrado, sem corte.' }]], corpo: (b, p) => ({ ...b, provider: p.provider }), tempo: 60_000 },
    tirarImagem: { chamada: 'DELETE /super-admin/catalog/products/:id/image', rotulo: 'Tirar imagem', naConsulta: true, corpo: (b, p) => ({ provider: p.provider }), perigo: true },
    consertarImagens: { chamada: 'POST /super-admin/catalog/images/repair', rotulo: 'Consertar imagens', campos: [['provider', 'Só desta origem'], ['maxItems', 'Máximo de produtos', 'int', { req: true, padrao: 200 }], ['batchSize', 'Por vez', 'int', { req: true, padrao: 100 }]], corpo: (b) => ({ ...b, triggeredBy: 'FUSE_CONTROL' }), mostrar: (r, ui) => ui.kv([['Vistos', r.scannedEnrichments], ['Já tinham', r.alreadyPresent], ['Consertados', r.repairedImages], ['Falharam', r.failedRepairs], ['Mensagem', r.message]]), tempo: 300_000 },
    completarCatalogo: { chamada: 'POST /admin/catalog/backfill', rotulo: 'Completar pelo que foi vendido', campos: [['batchSize', 'Itens por vez', 'int', { req: true, padrao: 500 }], ['maxBatches', 'Quantas vezes', 'int', { req: true, padrao: 20 }]], naConsulta: true, mostrar: (r, ui) => ui.kv([['Itens de nota vistos', r.invoiceItemsScanned], ['Preços guardados', r.observationsCreated], ['Produtos atualizados', r.productsUpdated]]), tempo: 300_000 },
    importarDaWeb: { chamada: 'POST /admin/catalog/import/web', rotulo: 'Importar de fontes públicas', campos: [['maxPagesPerSource', 'Páginas por fonte', 'int', { req: true, padrao: 25 }], ['pageSize', 'Produtos por página', 'int', { req: true, padrao: 100 }]], naConsulta: true, aviso: 'Pode levar vários minutos.', mostrar: (r, ui) => ui.kv([['Vistos', r.scannedProducts], ['Importados', r.importedProducts], ['Repetidos', r.skippedDuplicateGtin], ['Erros', r.errors]]), tempo: 600_000 },
    gravarFicha: { chamada: 'POST /admin/catalog/enrichments', rotulo: 'Gravar ficha de uma origem', campos: [['gtin', 'Código de barras', 'texto', { req: true }], ['provider', 'Origem', 'texto', { req: true }], ['canonicalName', 'Nome', 'texto', { req: true, largo: true }], ['providerProductId', 'Código na origem'], ['brand', 'Marca'], ['category', 'Categoria'], ['ncm', 'NCM'], ['unit', 'Unidade'], ['manufacturer', 'Fabricante'], ['packageDescription', 'Embalagem'], ['imageUrl', 'Endereço da imagem', 'texto', { largo: true }], ['sourceLicense', 'Licença'], ['confidenceScore', 'Confiança (0 a 1)', 'dec'], ['description', 'Descrição', 'area']] },
    salvarRobo: { chamada: 'PUT /super-admin/catalog/crawler/config', rotulo: 'Coleta automática', campos: [['enabled', 'Ligada', 'sim'], ['intervalMinutes', 'Pausa entre fontes (minutos)', 'int', { req: true, dica: 'No mínimo 5.' }]] },
    rodarRobo: { chamada: 'POST /super-admin/catalog/crawler/runs/trigger', rotulo: 'Rodar a coleta completa', semCorpo: true },
    coletarFonte: { chamada: 'POST /super-admin/catalog/crawler/jobs/:fonte/trigger', rotulo: 'Rodar esta fonte', campos: [['selectedCategories', 'Categorias (nenhuma marcada roda tudo)', 'varios', { opcoes: (d) => d.categorias || [] }]], corpo: (b) => ({ ...b, triggeredBy: 'MANUAL_SUPER_ADMIN' }), botao: 'Rodar', depois: (r) => (r.id ? `rodada/${r.id}` : 'robo') },
    pararRodada: { chamada: 'POST /super-admin/catalog/crawler/runs/:id/cancel', rotulo: 'Parar', semCorpo: true, perigo: true, feito: 'Vai parar no próximo ponto seguro.' },
    repetirRodada: { chamada: 'POST /super-admin/catalog/crawler/runs/:id/restart', rotulo: 'Repetir', semCorpo: true, depois: (r) => (r.id ? `rodada/${r.id}` : 'robo') },
    retomarRodada: { chamada: 'POST /super-admin/catalog/crawler/runs/:id/resume', rotulo: 'Continuar de onde parou', semCorpo: true, depois: (r) => (r.id ? `rodada/${r.id}` : 'robo') },
    importarPrecos: { chamada: 'POST /state-prices/import', rotulo: 'Importar preços', campos: [['lote', 'Lote (JSON)', 'json', { req: true, linhas: 14, padrao: { provider: '', name: '', stateCode: 'PR', serviceName: '', serviceUrl: '', coverageStates: 'PR', notes: '', observations: [{ productName: '', gtin: '', observedState: 'PR', observedCity: '', observedStore: '', providerProductId: '', price: '0.00', observedAt: '' }] } }]], corpo: (b) => { if (!b.lote?.provider || !b.lote.observations?.length) throw new Error('O lote precisa de "provider" e de pelo menos um item em "observations".'); return b.lote; }, mostrar: feitoCom((r) => `${r.importedObservations} preços importados, ${r.createdProducts} produtos novos.`), tempo: 120_000 },
    // Vendas
    criarVendedor: { chamada: 'POST /super-admin/commerce/sellers', rotulo: 'Novo vendedor', campos: [['kind', 'Tipo', 'escolha', { opcoes: TIPO, req: true, padrao: 'DISTRIBUIDOR' }], ['cnpj', 'CNPJ', 'texto', { req: true }], ...VENDEDOR_CAMPOS], aviso: 'Nasce em análise. Indústria com portal de dados é ligada pelo CNPJ.', depois: (r) => `vendedor/${r.id}` },
    salvarVendedor: { chamada: 'PUT /super-admin/commerce/sellers/:id', rotulo: 'Dados e cobrança', campos: VENDEDOR_CAMPOS },
    liberarVendedor: { chamada: 'POST /super-admin/commerce/sellers/:id/status', rotulo: 'Liberar vendas', corpo: () => ({ status: 'ATIVO' }), sensivel: true },
    suspenderVendedor: { chamada: 'POST /super-admin/commerce/sellers/:id/status', rotulo: 'Suspender', campos: [['reason', 'Motivo (o vendedor vai ler)', 'area', { req: true }]], corpo: (b) => ({ ...b, status: 'SUSPENSO' }), perigo: true, sensivel: true },
    encerrarVendedor: { chamada: 'POST /super-admin/commerce/sellers/:id/status', rotulo: 'Encerrar', campos: [['reason', 'Motivo', 'area', { req: true }]], corpo: (b) => ({ ...b, status: 'ENCERRADO' }), perigo: true, sensivel: true },
    criarVendedorUsuario: { chamada: 'POST /super-admin/commerce/sellers/:id/users', rotulo: 'Criar acesso', campos: ACESSO, sensivel: true, feito: 'Acesso criado. Envie a senha por um canal seguro.' },
    bloquearVendedorUsuario: { chamada: 'POST /super-admin/commerce/sellers/:id/users/:usuario/active', rotulo: 'Bloquear', corpo: () => ({ active: false }), perigo: true },
    liberarVendedorUsuario: { chamada: 'POST /super-admin/commerce/sellers/:id/users/:usuario/active', rotulo: 'Liberar', corpo: () => ({ active: true }) },
    aprovarTitular: { chamada: 'POST /super-admin/commerce/products/:id/decide', rotulo: 'É dela', corpo: () => ({ approve: true }) },
    recusarTitular: { chamada: 'POST /super-admin/commerce/products/:id/decide', rotulo: 'Recusar', campos: [['note', 'Motivo (a indústria vai ler)', 'area', { req: true }]], corpo: (b) => ({ ...b, approve: false }), perigo: true },
    // Indústria
    criarIndustria: { chamada: 'POST /super-admin/industry/industries', rotulo: 'Nova indústria', campos: [['cnpj', 'CNPJ', 'texto', { req: true }], ...INDUSTRIA_CAMPOS], depois: (r) => `industria/${r.id}` },
    salvarIndustria: { chamada: 'PUT /super-admin/industry/industries/:id', rotulo: 'Dados da empresa', campos: INDUSTRIA_CAMPOS },
    aprovarIndustria: { chamada: 'POST /super-admin/industry/industries/:id/status', rotulo: 'Aprovar cadastro', corpo: () => ({ status: 'ATIVA' }), sensivel: true },
    suspenderIndustria: { chamada: 'POST /super-admin/industry/industries/:id/status', rotulo: 'Suspender acesso', campos: [['reason', 'Motivo', 'area', { req: true }]], corpo: (b) => ({ ...b, status: 'SUSPENSA' }), aviso: 'Ela perde o acesso aos dados na hora.', perigo: true, sensivel: true },
    encerrarIndustria: { chamada: 'POST /super-admin/industry/industries/:id/status', rotulo: 'Encerrar cadastro', campos: [['reason', 'Motivo', 'area', { req: true }]], corpo: (b) => ({ ...b, status: 'ENCERRADA' }), perigo: true, sensivel: true },
    criarIndustriaUsuario: { chamada: 'POST /super-admin/industry/industries/:id/users', rotulo: 'Criar acesso', campos: ACESSO, sensivel: true, feito: 'Acesso criado. Envie a senha por um canal seguro.' },
    bloquearIndustriaUsuario: { chamada: 'POST /super-admin/industry/industries/:id/users/:usuario/active', rotulo: 'Bloquear', corpo: () => ({ active: false }), perigo: true },
    liberarIndustriaUsuario: { chamada: 'POST /super-admin/industry/industries/:id/users/:usuario/active', rotulo: 'Liberar', corpo: () => ({ active: true }) },
    incluirCarteira: { chamada: 'POST /super-admin/industry/industries/:id/portfolio', rotulo: 'Incluir produtos para análise', campos: [['gtins', 'Códigos de barras', 'lista'], ['brand', 'Ou a marca inteira']], corpo: (b) => { if (!b.brand && !b.gtins) throw new Error('Informe os códigos ou a marca.'); return b.brand ? { brand: b.brand } : { gtins: b.gtins.flatMap((x) => x.split(/\s+/)) }; }, mostrar: feitoCom((r) => `${r.received} códigos recebidos.${r.invalid?.length ? ` Não reconhecidos: ${r.invalid.join(', ')}.` : ''}`) },
    liberarVerdes: { chamada: 'POST /super-admin/industry/industries/:id/portfolio/decide', rotulo: 'Liberar todos os verdes', campos: [['gtins', 'Produtos', 'lista', { req: true }]], corpo: (b) => ({ ...b, decision: 'APROVADO' }), botao: 'Liberar', mostrar: feitoCom((r) => `${r.done} liberados.${r.errors?.length ? ` Não feitos: ${r.errors.join('; ')}` : ''}`), sensivel: true },
    decidirCarteira: { chamada: 'POST /super-admin/industry/industries/:id/portfolio/decide', rotulo: 'Decidir produtos', campos: [['gtins', 'Produtos', 'varios', { opcoes: (d) => d.produtos || [] }], ['decision', 'Decisão', 'escolha', { opcoes: { APROVADO: 'Liberar', NEGADO: 'Negar', REVOGADO: 'Retirar da carteira' }, req: true }], ['evidenceType', 'Prova', 'escolha', { opcoes: DESCONTO, nenhum: 'Prefixo GS1 (verdes)' }], ['evidenceRef', 'Referência do documento'], ['note', 'Observação', 'texto', { largo: true }]], corpo: (b) => { if (!b.gtins.length) throw new Error('Marque pelo menos um produto.'); return b; }, aviso: 'Ao retirar, a indústria deixa de ver os dados na hora.', mostrar: feitoCom((r) => `${r.done} feitos.${r.errors?.length ? ` Não feitos: ${r.errors.join('; ')}` : ''}`), sensivel: true },
    criarContratoIndustria: { chamada: 'POST /super-admin/industry/industries/:id/contracts', rotulo: 'Novo contrato', campos: [['plan', 'Pacote', 'escolha', { opcoes: (d) => d.planos || [], req: true }], ...CONTRATO_CAMPOS], corpo: doContrato, depois: (r) => `contrato/${r.id}` },
    salvarContratoIndustria: { chamada: 'PUT /super-admin/industry/contracts/:id', rotulo: 'Editar contrato', campos: [['plan', '', 'oculto'], ...CONTRATO_CAMPOS], corpo: doContrato, aviso: 'Depois de salvar, aprove a prévia de novo.' },
    aprovarPrevia: { chamada: 'POST /super-admin/industry/contracts/:id/preview-approve', rotulo: 'Aprovar a prévia', semCorpo: true, aviso: 'Confirme abaixo o que a indústria vai ver.' },
    ativarContratoIndustria: { chamada: 'POST /super-admin/industry/contracts/:id/activate', rotulo: 'Ativar contrato', semCorpo: true, aviso: 'A indústria passa a ver os dados e a ser cobrada.', sensivel: true },
    suspenderContratoIndustria: { chamada: 'POST /super-admin/industry/contracts/:id/status', rotulo: 'Suspender contrato', campos: [['reason', 'Motivo', 'area', { req: true }]], corpo: (b) => ({ ...b, status: 'SUSPENSO' }), perigo: true, sensivel: true },
    encerrarContratoIndustria: { chamada: 'POST /super-admin/industry/contracts/:id/status', rotulo: 'Encerrar contrato', campos: [['reason', 'Motivo', 'area', { req: true }]], corpo: (b) => ({ ...b, status: 'ENCERRADO' }), perigo: true, sensivel: true },
    emitirFaturaIndustria: { chamada: 'POST /super-admin/industry/contracts/:id/invoices', rotulo: 'Emitir fatura', campos: [['month', 'Mês (ano-mês)', 'texto', { req: true, ex: '2026-12' }]], botao: 'Emitir', aviso: 'Gera cobrança de verdade para a indústria.', feito: 'Fatura emitida.', mostrar: (r, ui) => (r.note ? ui.text(r.note, '') : ''), sensivel: true, tempo: 60_000 },
    baixarFaturaIndustria: { chamada: 'POST /super-admin/industry/invoices/:id/paid', rotulo: 'Dar baixa', semCorpo: true, aviso: 'Marca como paga por fora.', sensivel: true },
    cancelarFaturaIndustria: { chamada: 'POST /super-admin/industry/invoices/:id/cancel', rotulo: 'Cancelar fatura', semCorpo: true, perigo: true, sensivel: true },
    salvarRegrasDados: { chamada: 'PUT /super-admin/industry/policy', rotulo: 'Mudar as regras', campos: [['minStoresPerCell', 'Mínimo de lojas por número (2 a 50)', 'int', { req: true }], ['maxStoreShare', 'Peso máximo de uma loja (%, 30 a 95)', 'dec', { req: true }], ['publishDelayMinutes', 'Atraso da venda por hora (min, 30 a 1440)', 'int', { req: true }], ['categoryMinBrands', 'Marcas mínimas na categoria (3 a 30)', 'int', { req: true }], ['categoryMaxBrandShare', 'Peso máximo de uma marca (%, 30 a 90)', 'dec', { req: true }], ['maxQueriesPerDay', 'Consultas por dia por indústria', 'int', { req: true }], ['secondarySuppression', 'Proteger o resto da região', 'sim'], ['neighborhoodEnabled', 'Publicar por bairro', 'sim'], ['hourlyEnabled', 'Publicar venda por hora', 'sim'], ['confirm', 'Para afrouxar a proteção, digite AFROUXAR']], corpo: (b) => ({ ...b, maxStoreShare: b.maxStoreShare / 100, categoryMaxBrandShare: b.categoryMaxBrandShare / 100 }), aviso: 'Vale a partir do próximo recálculo. Afrouxar facilita descobrir qual loja vendeu.', sensivel: true },
    recalcularDados: { chamada: 'POST /super-admin/industry/data/rebuild', rotulo: 'Recalcular as últimas semanas', campos: [['weeks', 'Semanas', 'int', { req: true, padrao: 2 }]], corpo: (b) => ({ ...b, backfill: false }), mostrar: feitoCom((r) => `${r.published} números publicados e ${r.suppressed} escondidos, ${r.gtins} produtos, ${r.stores} lojas.`), tempo: 600_000 },
    historicoDados: { chamada: 'POST /super-admin/industry/data/rebuild', rotulo: 'Somar o histórico dos produtos novos', corpo: () => ({ weeks: 56, backfill: true }), aviso: 'Pode levar vários minutos.', mostrar: feitoCom((r) => `${r.published} números publicados e ${r.suppressed} escondidos.`), tempo: 600_000 },
    enderecoPeloCnpj: { chamada: 'POST /super-admin/industry/data/locations/:mercado/cnpj', rotulo: 'Buscar pelo CNPJ', semCorpo: true, feito: 'Endereço preenchido pela Receita.', tempo: 60_000 },
    digitarEndereco: { chamada: 'PUT /super-admin/industry/data/locations/:mercado', rotulo: 'Digitar endereço', campos: [['neighborhood', 'Bairro'], ['city', 'Cidade', 'texto', { req: true }], ['cityCode', 'Código IBGE', 'texto', { req: true, de: 'city_code' }], ['uf', 'Estado', 'texto', { req: true, max: 2 }]] },
    // Parceiros
    criarParceiro: { chamada: 'POST /super-admin/partners', rotulo: 'Cadastrar ERP', campos: [['name', 'Nome', 'texto', { req: true }], ['contactEmail', 'E-mail técnico', 'email'], ['website', 'Site']], feito: 'Cadastrado.', mostrar: segredo('Credenciais do parceiro', (r) => [['client_id', r.clientId], ['client_secret', r.clientSecret]]), sensivel: true },
    novoSegredo: { chamada: 'POST /super-admin/partners/:id/rotate-secret', rotulo: 'Gerar segredo novo', semCorpo: true, aviso: 'O segredo atual para de funcionar na hora.', feito: 'Segredo trocado.', mostrar: segredo('Credenciais do parceiro', (r) => [['client_id', r.clientId], ['client_secret', r.clientSecret]]), perigo: true, sensivel: true },
    homologarParceiro: { chamada: 'POST /super-admin/partners/:id/status', rotulo: 'Homologar', corpo: () => ({ status: 'HOMOLOGADO', publicListing: true }) },
    porNaLista: { chamada: 'POST /super-admin/partners/:id/status', rotulo: 'Pôr na lista pública', corpo: () => ({ status: 'HOMOLOGADO', publicListing: true }) },
    tirarDaLista: { chamada: 'POST /super-admin/partners/:id/status', rotulo: 'Tirar da lista pública', corpo: () => ({ status: 'HOMOLOGADO', publicListing: false }) },
    suspenderParceiro: { chamada: 'POST /super-admin/partners/:id/status', rotulo: 'Suspender', corpo: () => ({ status: 'SUSPENSO' }), aviso: 'As lojas perdem a integração na hora.', perigo: true, sensivel: true },
    reativarParceiro: { chamada: 'POST /super-admin/partners/:id/status', rotulo: 'Reativar', corpo: () => ({ status: 'REGISTRADO' }) },
    porNaCasa: { chamada: 'POST /super-admin/partners/:id/first-party', rotulo: 'Marcar como sistema da casa', corpo: () => ({ firstParty: true }), aviso: 'Passa a poder receber vendas, catálogo, decisões e encartes das lojas que autorizarem.', sensivel: true },
    tirarDaCasa: { chamada: 'POST /super-admin/partners/:id/first-party', rotulo: 'Tirar da casa', corpo: () => ({ firstParty: false }), aviso: 'Perde vendas, catálogo, decisões e encartes em todas as lojas.', perigo: true, sensivel: true },
    descontoParceiro: { chamada: 'POST /super-admin/partners/:id/plan-discount', rotulo: 'Desconto no plano', campos: [['percent', 'Desconto para clientes deste sistema (%)', 'int', { req: true }]], aviso: 'As assinaturas ativas são recalculadas ao salvar.', mostrar: feitoCom((r) => `${r.repriced} assinaturas recalculadas.`), sensivel: true, tempo: 120_000 },
  },
  arquivos: {
    clientes: { chamada: 'GET /super-admin/crm/export/customers', nome: 'mercadoflow-clientes.csv' },
    faturas: { chamada: 'GET /super-admin/crm/export/invoices', nome: 'mercadoflow-faturas.csv' },
    vencidos: { chamada: 'GET /super-admin/crm/export/overdue', nome: 'mercadoflow-vencidos.csv' },
  },
};
