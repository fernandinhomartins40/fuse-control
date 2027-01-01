// Servidor MCP (Model Context Protocol) por HTTP: POST /mcp com "Authorization: Bearer zf_...".
// Sem estado; respostas em JSON. Dá a uma IA (ex.: Claude Code) o controle do app inteiro: mídias, envios
// programados, recorrentes, campanhas, contatos, ajustes do envio automático e verificação de números.
const db = require('./db');
const wa = require('./whatsapp');
const posts = require('./posts');
const poll = require('./poll');
const atend = require('./atendimento');
const conversas = require('./conversas');
// Conversa do atendimento por id ou telefone.
function convOf(uid, a) {
  const c = a.id ? atend.convById(uid, Number(a.id)) : atend.listConvs(uid, { limit: 5000 }).find((x) => x.phone === require('./phone').normalizePhone(a.telefone));
  if (!c) throw new Error('Conversa não encontrada (use conversas_atendimento)');
  return c;
}
const nativo = require('./nativo');
const waClient = (uid) => wa.get(uid);
// Cria e administra grupo por outro número da conta (o dono divide a criação entre os números).
const waNumero = (uid, slot = '1') => {
  if (!Object.hasOwn(numeros.LABEL, slot)) throw new Error('WhatsApp inválido: use 1 a 10 ou v (verificador)');
  const c = numeros.client(uid, slot);
  if (!numeros.isOn(uid, slot) || c.state !== 'ready') throw new Error(`${numeros.LABEL[slot]} não está conectado`);
  return c;
};
const media = require('./media');
const engine = require('./engine');
const ritmo = require('./ritmo');
const store = require('./store');
const checker = require('./checker');
const numeros = require('./numeros');
const { SLOTS } = numeros;
const social = require('./social');
const insights = require('./insights');
const trafego = require('./trafego');
const outreach = require('./outreach');
const studio = require('./studio');
const arte = require('./arte');
const fs = require('fs');
const path = require('path');
const { parseList } = require('./phone');
const { VAR_NAME } = require('./template');
const { FORMAT_GUIDE } = require('./guide');

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const INSTRUCTIONS = `ZapFuse gerencia mensagens de WhatsApp e posts no Instagram e no Facebook (Página): envios programados por data (grupos e pessoas), recorrentes (todo dia no mesmo horário),
campanhas para contatos (poucas por dia, com proteção do número), contatos com etiquetas, biblioteca de mídia e verificação de números.
Fluxo típico para conteúdo do dia (ex.: questões às 8h e respostas às 20h): listar_grupos -> subir mídias (subir_midia_por_link ou subir_midia_base64)
-> agendar_lote com simular=true -> agendar_lote -> listar_programados. Para campanhas: adicionar_contatos (com etiquetas) -> criar_campanha
(texto, midias, publico) -> ativar com status_campanha -> envio_automatico ligado=true. Horários de Brasília, "AAAA-MM-DD HH:MM".
Contatos: extrair_contatos (grupos/conversas/agenda, com etiquetas e campanha), listar_contatos com filtro (etiquetas, campanha, situação),
etiquetar_contatos por filtro (ex.: todos da campanha 3 -> "campanha-natal"), listar_etiquetas, renomear_etiqueta. Use etiquetas para organizar origem e campanhas.
Para redes sociais: listar_redes -> subir mídias -> agendar_lote com "rede": "instagram" e/ou "facebook" (ou "redes": [...]),
"formato": "story" para story do Instagram; vídeo vira Reels; "teste" = Reels de teste (só para quem não segue a conta). Instagram só aceita foto JPG e vídeo MP4/MOV e precisa de mídia.
Campanhas por canal (além do WhatsApp): e-mail pelo Velomail (adicionar_emails -> criar_campanha_canal canal=email), Instagram Direct e Messenger
(sincronizar_conversas -> criar_campanha_canal; a Meta só entrega a quem falou com a conta nas últimas 24h). E-mail de publicidade só para quem aceitou receber.
Métricas: melhores_conteudos (o que engaja por formato, dia e hora) e metricas_posts/metricas_conta antes de sugerir conteúdo;
anúncios (gestão de tráfego): contas_anuncio -> metricas_anuncios (nivel campaign/ad) -> alterar_anuncio só com confirmação do usuário.
Central de vendas e campanhas novas: vendas (cadastros, compras, receita e custo por venda por campanha) antes de sugerir anúncio;
criar campanha: pixels_anuncio (ou criar_pixel) -> configurar_vendas -> buscar_cidade_anuncio -> subir o vídeo -> criar_campanha_anuncio (sai PAUSADA,
dentro do teto diário) -> mostre o resumo ao usuário -> ativar_campanha_anuncio só depois do ok dele. Objetivo "cadastro" enquanto houver menos de
10 a 15 compras por semana; depois "venda".
Mídias são citadas pelo nome do arquivo na biblioteca ou por "#id". Mantenha a biblioteca organizada em pastas: ao subir, passe "pasta"
(ex.: "Instagram - Reels", "Aulas de março"); para arrumar o que já existe, listar_pastas + listar_midias -> mover_midias / renomear_pasta. Marcas (Estúdio): antes de criar peças para um app/produto, ver_marca traz o guia e o acervo (logo e referências, por id); nunca altere o logo. Configurar uma marca: salvar_marca + acervo_marca (o logo pode ir direto em base64 ou url). Os agentes do Estúdio (Claude Code e Codex na VPS): estudio_entrar, uso_agentes, estudio_pedir e estudio_mensagens. Artes estáticas são EM CAMADAS e editáveis: fundo/cena gerado sem texto + textos de verdade + logo original do acervo, salvos com criar_arte (formato em guia_arte; modelos prontos em listar_modelos), conferidos pela imagem devolvida e ajustados com editar_arte; imagem chapada só se o usuário pedir. Comece por painel para ver o estado. Ritmo Inteligente (limite por dia, plano progressivo e divisão entre campanhas): ver_ritmo / configurar_ritmo. Depois de criar campanhas, use iniciar_envios e leia os bloqueios (diagnostico_envios explica por que não sai). Não é para envio em massa a desconhecidos.`;

const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const str = (description) => ({ type: 'string', ...(description && { description }) });
const int = (description) => ({ type: 'integer', ...(description && { description }) });
const bool = (description) => ({ type: 'boolean', ...(description && { description }) });
const arr = (items, description) => ({ type: 'array', items, ...(description && { description }) });
const FILTRO_CONTATOS = obj({ busca: str('Nome ou parte do número'), etiquetas: arr(str(), 'Tem qualquer uma destas'), todas_etiquetas: arr(str(), 'Tem todas estas'), sem_as_etiquetas: arr(str(), 'Não tem nenhuma destas'), sem_etiqueta: bool('Só quem não tem etiqueta'), situacao: { type: 'string', enum: ['sem_nome', 'respondeu', 'saiu', 'sem_whatsapp', 'quente', 'verificado', 'nao_verificado'] }, campanha: int('Só quem está nesta campanha (id)'), status_na_campanha: { type: 'string', enum: ['na_fila', 'enviado', 'falhou', 'respondeu'] }, fora_da_campanha: int('Só quem NÃO está nesta campanha'), criado_de: str('"AAAA-MM-DD"'), criado_ate: str('"AAAA-MM-DD"') });
const MIDIAS = arr(str(), 'Nomes na biblioteca, "#id" ou links http(s) públicos (são baixados)');
const DIAS = str('"todos", "seg-sab", "seg-sex", "dias uteis", "fim de semana", lista como "seg,qua,sex" ou dígitos 0-6 (0 = domingo)');
// Opções nativas do WhatsApp num envio (ver nativo.js e guia_formato).
const NUM = { type: 'number' };
const OPCOES = {
  mencionar_todos: bool('Grupo: marca todos (avisa até quem silenciou). Use pouco.'), mencionar: arr(str(), 'Telefones a marcar'),
  fixar: { type: 'string', enum: ['24h', '7d', '30d'], description: 'Fixa a mensagem no topo da conversa (no grupo, o número precisa ser admin)' },
  voz: bool('Áudios vão como mensagem de voz (gravada)'), figurinha: bool('Imagens vão como figurinha'), visualizacao_unica: bool('Foto/vídeo de visualização única'),
  previa_link: bool('false = sem o cartão do link (padrão: mostra)'),
  localizacao: obj({ latitude: NUM, longitude: NUM, nome: str(), endereco: str() }, ['latitude', 'longitude']),
  contato: obj({ nome: str(), telefone: str() }, ['nome', 'telefone']),
  evento: obj({ nome: str(), descricao: str(), inicio: str('"AAAA-MM-DD HH:MM"'), fim: str('"AAAA-MM-DD HH:MM"'), local: str(), link: str('Link da chamada/aula') }, ['nome']),
  acao_grupo: obj({ fechar: bool('true = só admins enviam; false = todos'), travar: bool('true = só admins mudam nome/foto/descrição'), nome: str(), descricao: str(), mensagens_temporarias: { type: 'string', enum: ['off', '24h', '7d', '90d'] } }),
};
const NULLABLE = Object.fromEntries(Object.entries(OPCOES).map(([k, v]) => [k, { ...v, type: [].concat(v.type || 'string', 'null') }]));
const ENQUETE = obj({
  pergunta: str('Até 255 caracteres'), opcoes: arr(str(), `Alternativas: de 2 a ${poll.MAX_OPTIONS}, até 100 caracteres cada`),
  varias_respostas: bool('A pessoa pode marcar mais de uma (não vale para quiz)'),
  resposta_certa: { description: 'Vira quiz: número da alternativa certa (1 = primeira) ou o texto dela. O WhatsApp mostra a quem votou se acertou.' },
}, ['pergunta', 'opcoes']);
const ENVIO = obj({
  quando: str('"AAAA-MM-DD HH:MM" (Brasília)'), grupo: str('Nome ou id do grupo'), para: str('Telefone com DDD'),
  rede: str('"instagram", "facebook" ou "status" (Status do WhatsApp) em vez de grupo/pessoa'), redes: arr(str(), 'Várias redes de uma vez: ["instagram","facebook"]'),
  conta: str('@usuario do Instagram ou nome da Página, se houver mais de uma conectada'), formato: str('Só Instagram: "story"; "teste" = Reels de teste, mostrado só a quem não segue e que vai aos seguidores sozinho se for bem; "teste_manual" = teste que só vai aos seguidores pelo app do Instagram. Vazio = post/Reels'),
  texto: str('Aceita {periodo} e, para pessoas, {nome}'), midias: MIDIAS, midia_primeiro: bool(),
  enquete: { ...ENQUETE, description: 'Enquete ou quiz nativo do WhatsApp, enviado logo depois do texto e das mídias (só WhatsApp). Pode ir sozinho, sem texto.' },
  canal: str('Canal do WhatsApp (nome ou id de listar_canais) no lugar de grupo/para'),
  ...OPCOES,
}, ['quando']);
const CONTEUDO = obj({ texto: str(), midia: str('Nome na biblioteca ou "#id" (opcional)'), enquete: { ...ENQUETE, description: 'Enquete ou quiz do WhatsApp, enviado logo depois do texto e da mídia' }, ...OPCOES });
const MUDANCAS = arr(obj({
  camada: str('Nome da camada (campo "nome"); "Fundo" muda o fundo (cor ou src)'), pagina: int('Carrossel: só nesta página (1 = primeira); sem = todas'),
  texto: str(), cor: { description: 'Cor "#RRGGBB" ou degradê' }, fonte: str(), tamanho: NUM, peso: NUM, alinhamento: str('esquerda, centro, direita, justificado'),
  x: NUM, y: NUM, largura: NUM, altura: NUM, angulo: NUM, opacidade: NUM, oculta: bool(), src: str('"midia:<id>" ou "arquivo:<caminho>"'),
}, ['camada']), 'Mudanças simples por nome de camada');

const PESSOAS_EMAIL = { type: 'array', description: 'Uma a uma, na ordem, com variáveis próprias para {portal}, {link}...', items: { type: 'object', properties: { email: { type: 'string' }, nome: { type: 'string' }, variaveis: { type: 'object', additionalProperties: { type: 'string' } } }, required: ['email'] } };
const TOOLS = [
  // visão geral
  { name: 'painel', description: 'Estado de hoje: WhatsApp conectado (número), saúde do número, envios de campanha, agendamentos e programados do dia, pausas e últimos eventos.', inputSchema: obj({}) },
  { name: 'historico', description: 'Últimos envios feitos (campanha, programado, recorrente), com situação e erro.', inputSchema: obj({ limite: int('Padrão 50, máx. 300') }) },
  { name: 'listar_grupos', description: 'Grupos do WhatsApp conectado (id, nome, participantes). whatsapp = de qual número (padrão 1).', inputSchema: obj({ whatsapp: { type: 'string', enum: SLOTS } }) },
  // funções nativas do WhatsApp
  { name: 'listar_canais', description: 'Canais do WhatsApp que este número segue ou administra (id, nome, seguidores, papel). Para publicar: envio com "canal".', inputSchema: obj({}) },
  { name: 'listar_enquetes', description: 'Enquetes e quizzes enviados, com quantos votaram e a % de acerto.', inputSchema: obj({ grupo: str('Nome ou id do grupo (opcional)'), limite: int() }) },
  { name: 'resultado_enquete', description: 'Resultado de uma enquete/quiz: votos por alternativa, % de acerto e quem votou em quê.', inputSchema: obj({ programado: int('id do programado que levou a enquete'), enquete: str('ou o id da enquete (listar_enquetes)') }) },
  { name: 'ranking_quiz', description: 'Quem mais acertou os quizzes de um grupo num período. enviar=true manda o ranking no grupo.', inputSchema: obj({ grupo: str(), de: str('"AAAA-MM-DD"'), ate: str('"AAAA-MM-DD"'), limite: int('Quantos no ranking (padrão 10)'), enviar: bool(), titulo: str('Primeira linha da mensagem') }, ['grupo']) },
  { name: 'mensagem_enviada', description: 'Age numa mensagem já enviada por um programado: editar o texto (até 15 min depois do envio), apagar para todos, reagir com emoji, fixar ou desafixar.', inputSchema: obj({ programado: int(), acao: { type: 'string', enum: ['editar', 'apagar', 'reagir', 'fixar', 'desafixar'] }, texto: str('Novo texto (editar)'), emoji: str('Reagir; vazio tira a reação'), duracao: { type: 'string', enum: ['24h', '7d', '30d'] }, parte: int('Qual mensagem do envio (1 = primeira; padrão: o texto). apagar sem parte apaga todas') }, ['programado', 'acao']) },
  { name: 'contato_whatsapp', description: 'Na agenda do WhatsApp do número: salvar contato (com nome), remover, bloquear ou desbloquear.', inputSchema: obj({ telefone: str(), acao: { type: 'string', enum: ['salvar', 'remover', 'bloquear', 'desbloquear'] }, nome: str('Para salvar') }, ['telefone', 'acao']) },
  { name: 'conversa_whatsapp', description: 'Na conversa com um grupo ou pessoa: arquivar, desarquivar, fixar, desafixar, silenciar (horas; sem = para sempre), reativar o som, marcar como lida ou não lida.', inputSchema: obj({ grupo: str(), para: str(), acao: { type: 'string', enum: ['arquivar', 'desarquivar', 'fixar', 'desafixar', 'silenciar', 'reativar_som', 'marcar_lida', 'marcar_nao_lida'] }, horas: int() }, ['acao']) },
  { name: 'etiquetas_whatsapp', description: 'Etiquetas do WhatsApp Business do número: listar, criar, marcar ou desmarcar uma conversa (grupo ou pessoa).', inputSchema: obj({ acao: { type: 'string', enum: ['listar', 'criar', 'marcar', 'desmarcar'] }, nome: str('Nome da etiqueta (criar)'), etiqueta: str('Nome ou id (marcar/desmarcar)'), grupo: str(), para: str() }, ['acao']) },
  // atendimento automático pelo WhatsApp
  { name: 'atendimento_ajustes', description: 'Vê ou muda o atendimento por IA: ligado, em quais WhatsApps ela responde sozinha (whatsapps; o protegido nunca; eles continuam nas campanhas), telefone para avisar quando precisar de humano, horário da equipe ("08:00-18:00", seg a sex), empresa que atende (marca), chave da IA (Fusai) e modelo. Sem campos = só mostra.', inputSchema: obj({ ligado: bool(), whatsapps: arr({ type: 'string', enum: SLOTS }), whatsapp: { type: 'string', enum: ['2', '3'] }, avisar: str('Telefone do dono'), horario: str('"08:00-18:00"'), empresa: str('Marca (nome ou id)'), saudacao: str(), chave_ia: str('Chave fai_live_ da Fusai'), modelo: str('Padrão fuse/auto') }) },
  { name: 'direct_automatico', description: 'Instagram Direct e Messenger no automático. Sem campos = mostra as contas, em quais a IA responde e as respostas prontas. contas_ia: lista completa de ids de conta em que a IA responde quem escreve (até 24 h, regra da Meta). regra: cria ou muda uma resposta pronta; tipo comentario (comentou a palavra, recebe no Direct), story (respondeu um story) ou palavra (mandou a palavra no Direct). Nasce desligada: só use ativa=true se o usuário aprovou o texto.', inputSchema: obj({ contas_ia: arr(str()), regra: obj({ id: int(), conta: str('id da conta'), tipo: { type: 'string', enum: ['comentario', 'story', 'palavra'] }, nome: str(), palavras: str('Separadas por vírgula; vazio = qualquer comentário ou resposta'), post: str('id de uma publicação; vazio = todas'), texto: str('Mensagem que vai no Direct, com {nome}'), publica: str('Resposta embaixo do comentário (opcional)'), produto: int(), ativa: bool(), apagar: bool() }) }) },
  { name: 'listar_produtos', description: 'Base de conhecimento do atendimento: produtos de cada empresa (marca) com preço, pagamento, links e dúvidas.', inputSchema: obj({ marca: str(), todos: bool('Inclui desativados') }) },
  { name: 'salvar_produto', description: 'Cria ou altera um produto da base do atendimento (passe id para alterar; campos ausentes ficam como estão). A IA só responde o que estiver aqui.', inputSchema: obj({ id: int(), marca: str('Empresa (nome ou id da marca)'), nome: str(), resumo: str('O que é e para quem'), planos: str('Planos e preços, um por linha'), pagamento: str('Formas de pagamento'), links: str('Um por linha: "Rótulo: https://..."'), duvidas: str('P: pergunta / R: resposta, uma por linha'), nunca_dizer: str(), quando_chamar_humano: str(), palavras_chave: str(), ativo: bool() }) },
  { name: 'apagar_produto', description: 'Apaga um produto da base do atendimento.', inputSchema: obj({ id: int() }, ['id']) },
  { name: 'testar_atendimento', description: 'Mostra o que a IA do atendimento responderia a uma mensagem (não envia nada). Use para conferir a base.', inputSchema: obj({ mensagem: str(), produto: int(), campanha: bool('Como resposta a uma campanha: a IA só conhece o produto'), nome: str(), variaveis: { type: 'object', additionalProperties: { type: 'string' } }, historico: arr(obj({ quem: { type: 'string', enum: ['ia', 'cliente'] }, texto: str() }, ['quem', 'texto'])) }, ['mensagem']) },
  { name: 'conversas_atendimento', description: 'Conversas do atendimento: com a IA ou com a equipe, o produto, a última mensagem. Também traz os números (resolvidas, leads).', inputSchema: obj({ situacao: { type: 'string', enum: ['ia', 'humano', 'todas'] }, limite: int(), dias_numeros: int() }) },
  { name: 'ver_conversa', description: 'Mensagens de uma conversa do atendimento.', inputSchema: obj({ id: int(), telefone: str() }) },
  { name: 'responder_conversa', description: 'Responde um cliente pelo número de atendimento como equipe (a IA fica quieta nessa conversa por 1 h).', inputSchema: obj({ id: int(), telefone: str(), texto: str() }, ['texto']) },
  { name: 'situacao_conversa', description: 'Passa a conversa para a equipe (a IA para) ou devolve para a IA.', inputSchema: obj({ id: int(), telefone: str(), para: { type: 'string', enum: ['ia', 'equipe'] }, motivo: str() }, ['para']) },
  { name: 'listar_conversas_whatsapp', description: 'Conversas de um WhatsApp (1, 2, 3 ou v): pessoas e grupos, última mensagem e não lidas, como no WhatsApp.', inputSchema: obj({ whatsapp: { type: 'string', enum: SLOTS }, busca: str(), limite: int() }) },
  { name: 'ver_mensagens_whatsapp', description: 'Mensagens de uma conversa (grupo ou pessoa) de um WhatsApp, da mais antiga para a mais nova.', inputSchema: obj({ whatsapp: { type: 'string', enum: SLOTS }, grupo: str(), para: str(), limite: int() }) },
  { name: 'enviar_mensagem_whatsapp', description: 'Manda agora uma mensagem (texto e/ou mídias da biblioteca) por um WhatsApp para um grupo ou pessoa. Sem "whatsapp", o painel escolhe um número que esteja no grupo.', inputSchema: obj({ whatsapp: { type: 'string', enum: SLOTS }, grupo: str(), para: str(), texto: str(), midias: MIDIAS }) },
  { name: 'criar_grupo', description: 'Cria um grupo do WhatsApp com o número escolhido como admin (padrão 1). Para o painel cuidar do grupo depois, inclua o número do WhatsApp 1 nos participantes e promova com membros_grupo.', inputSchema: obj({ whatsapp: { type: 'string', enum: SLOTS }, nome: str(), telefones: arr(str(), 'Participantes (com DDD)'), descricao: str() }, ['nome']) },
  { name: 'configurar_grupo', description: 'Muda nome, descrição ou foto e abre/fecha o grupo agora (o número precisa ser admin). Para fazer num horário, agende um envio com acao_grupo.', inputSchema: obj({ grupo: str(), nome: str(), descricao: str(), foto: str('Imagem da biblioteca'), fechar: bool('true = só admins enviam'), travar: bool('true = só admins mudam os dados'), mensagens_temporarias: { type: 'string', enum: ['off', '24h', '7d', '90d'] } }, ['grupo']) },
  { name: 'convite_grupo', description: 'Link de convite do grupo (novo_link=true cancela o antigo e cria outro).', inputSchema: obj({ grupo: str(), novo_link: bool() }, ['grupo']) },
  { name: 'entrar_grupos', description: 'Fila para entrar em grupos pelo link de convite, bem devagar para não bloquear o número: 3 no primeiro dia, sobe 1 por dia até 6, das 9h às 20h, com 60 a 110 minutos entre eles. Só entra, não manda mensagem. O número protegido é recusado. Para sozinha se o WhatsApp der um erro estranho. Sem parâmetros, mostra a situação.', inputSchema: obj({ whatsapp: { type: 'string', enum: SLOTS }, grupos: { type: 'array', items: obj({ link: str('https://chat.whatsapp.com/...'), nome: str(), cidade: str() }, ['link']) }, acao: { type: 'string', enum: ['pausar', 'retomar', 'limpar'], description: 'limpar = tira os que ainda não entraram' } }) },
  { name: 'pedidos_grupo', description: 'Quem pediu para entrar no grupo (quando a aprovação de entrada está ligada).', inputSchema: obj({ grupo: str() }, ['grupo']) },
  { name: 'membros_grupo', description: 'Adiciona, remove, promove a admin, rebaixa, aprova ou recusa pedidos de entrada. Vai de 5 em 5 com pausa (adicionar muita gente de uma vez bloqueia o número). whatsapp = qual número faz (padrão 1; precisa ser admin; nos outros, passe o id ...@g.us).', inputSchema: obj({ whatsapp: { type: 'string', enum: SLOTS }, grupo: str(), acao: { type: 'string', enum: ['adicionar', 'remover', 'promover', 'rebaixar', 'aprovar', 'recusar'] }, telefones: arr(str()) }, ['grupo', 'acao', 'telefones']) },
  { name: 'foto_perfil_pagina', description: 'Troca a foto de perfil de uma Página do Facebook por uma foto da biblioteca (suba antes com subir_midia_*). Quadrada, mínimo 320x320.', inputSchema: obj({ pagina: str('Nome da Página (listar_redes)'), midia: str('Nome na biblioteca ou "#id"') }, ['pagina', 'midia']) },
  { name: 'capa_pagina', description: 'Troca a capa de uma Página do Facebook por uma foto da biblioteca. Tamanho recomendado 1640x624 (mínimo 400x150).', inputSchema: obj({ pagina: str('Nome da Página (listar_redes)'), midia: str('Nome na biblioteca ou "#id"') }, ['pagina', 'midia']) },
  { name: 'ver_pagina', description: 'Informações de uma Página do Facebook: nome, sobre, descrição, site, telefone, curtidas, seguidores, foto e capa.', inputSchema: obj({ pagina: str('Nome da Página (listar_redes)') }, ['pagina']) },
  { name: 'editar_info_pagina', description: 'Altera textos da Página do Facebook. Só os campos enviados mudam.', inputSchema: obj({ pagina: str(), sobre: str('Texto curto do "Sobre" (até 255)'), descricao: str('Descrição longa'), site: str(), telefone: str() }, ['pagina']) },
  { name: 'email_status', description: 'Configuração do envio de e-mail pelo Velomail (remetente, chave colada, limite por minuto).', inputSchema: obj({}) },
  { name: 'enviar_email_teste', description: 'Manda um e-mail de teste (opcionalmente com o conteúdo de uma campanha de e-mail).', inputSchema: obj({ para: str('e-mail'), campanha: int('id da campanha de e-mail (opcional)'), variaveis: { type: 'object', additionalProperties: { type: 'string' } } }, ['para']) },
  { name: 'adicionar_emails', description: 'Adiciona pessoas ao público de e-mail (só quem aceitou receber). Texto com um por linha ("Nome email") ou lista; etiquetas opcionais. Não duplica.', inputSchema: obj({ texto: str(), contatos: arr(obj({ nome: str(), email: str() }, ['email'])), etiquetas: arr(str()) }) },
  { name: 'sincronizar_conversas', description: 'Traz para o público de Direct (instagram) ou Messenger (facebook) quem conversou com a conta, com a hora da última mensagem. A Meta só deixa enviar a quem falou nas últimas 24h.', inputSchema: obj({ canal: { type: 'string', enum: ['instagram', 'facebook'] }, conta: str() }, ['canal']) },
  { name: 'publico_canal', description: 'Pessoas do público de um canal (e-mail, Direct ou Messenger), com etiquetas, se saiu e se pode receber agora.', inputSchema: obj({ canal: { type: 'string', enum: ['email', 'instagram', 'facebook'], description: 'email (Velomail), instagram (Direct) ou facebook (Messenger)' }, busca: str(), etiqueta: str(), limite: int() }, ['canal']) },
  { name: 'listar_campanhas_canal', description: 'Campanhas de e-mail, Direct e Messenger com fila, enviados, falhas e (e-mail) aberturas e cliques.', inputSchema: obj({ canal: { type: 'string', enum: ['email', 'instagram', 'facebook'], description: 'email (Velomail), instagram (Direct) ou facebook (Messenger)' } }) },
  { name: 'criar_campanha_canal', description: 'Cria campanha de e-mail, Instagram Direct ou Messenger e já põe o público (etiquetas ou todos). Fica pausada, a não ser que ativar=true. E-mail: assunto + texto ou HTML; o rodapé com descadastro é posto sozinho. Aceita {nome} e {periodo}.', inputSchema: obj({ canal: { type: 'string', enum: ['email', 'instagram', 'facebook'], description: 'email (Velomail), instagram (Direct) ou facebook (Messenger)' }, nome: str(), assunto: str('só e-mail'), texto: str('texto ou HTML (e-mail)'), conta: str('Instagram/Página (Direct/Messenger)'), midia: str('Direct/Messenger: nome ou "#id" na biblioteca'), etiquetas: arr(str()), todos: bool(), pessoas: PESSOAS_EMAIL, comecar_em: str('AAAA-MM-DD HH:MM'), horario: str('Só em horário comercial, seg a sex: "09:00-18:00"'), por_dia: int('máximo por dia, padrão 300'), ativar: bool() }, ['canal', 'nome']) },
  { name: 'editar_campanha_canal', description: 'Altera nome, assunto, texto, mídia ou limite diário de uma campanha de e-mail/Direct/Messenger.', inputSchema: obj({ id: int(), nome: str(), assunto: str(), texto: str(), midia: str(), por_dia: int(), comecar_em: { type: ['string', 'null'] }, horario: { type: ['string', 'null'] } }, ['id']) },
  { name: 'publico_campanha_canal', description: 'Coloca mais gente numa campanha de e-mail/Direct/Messenger (etiquetas ou todos).', inputSchema: obj({ id: int(), etiquetas: arr(str()), todos: bool(), pessoas: PESSOAS_EMAIL }, ['id']) },
  { name: 'status_campanha_canal', description: 'Ativa ou pausa uma campanha de e-mail/Direct/Messenger.', inputSchema: obj({ id: int(), status: { type: 'string', enum: ['active', 'paused'] } }, ['id', 'status']) },
  { name: 'ver_campanha_canal', description: 'Detalhes de uma campanha de e-mail/Direct/Messenger e quem recebeu, abriu, clicou ou falhou.', inputSchema: obj({ id: int(), status: { type: 'string', enum: ['pending', 'sent', 'failed', 'skipped'] } }, ['id']) },
  { name: 'apagar_campanha_canal', description: 'Apaga uma campanha de e-mail/Direct/Messenger.', inputSchema: obj({ id: int() }, ['id']) },
  { name: 'metricas_conta', description: 'Números da conta do Instagram ou da Página do Facebook no período: seguidores, alcance, visualizações, interações, salvamentos, visitas ao perfil, cliques no link, novos seguidores por dia e o público (idade, gênero, cidades).', inputSchema: obj({ rede: { type: 'string', enum: ['instagram', 'facebook'] }, conta: str('Conta/Página (listar_redes); opcional se só houver uma'), dias: int('Padrão 28; Instagram até 30, Facebook até 90') }, ['rede']) },
  { name: 'metricas_posts', description: 'Posts recentes com o desempenho de cada um: alcance, visualizações, curtidas, comentários, salvamentos, compartilhamentos, engajamento (% do alcance), tempo médio assistido (Reels), dia e hora, legenda e link.', inputSchema: obj({ rede: { type: 'string', enum: ['instagram', 'facebook'] }, conta: str(), limite: int('Quantos posts, padrão 25, máx. 100'), ordenar: { type: 'string', enum: ['recentes', 'engajamento', 'alcance', 'visualizacoes', 'salvamentos', 'compartilhamentos', 'comentarios', 'curtidas', 'interacoes', 'seguidores'] } }, ['rede']) },
  { name: 'melhores_conteudos', description: 'Análise para criar conteúdo que engaja: melhores e piores posts, médias, e o que funciona por formato (Reels, carrossel, foto), dia da semana e horário. Use antes de sugerir pautas, legendas ou horários.', inputSchema: obj({ rede: { type: 'string', enum: ['instagram', 'facebook'] }, conta: str(), limite: int('Posts analisados, padrão 50, máx. 100'), ordenar: { type: 'string', enum: ['engajamento', 'alcance', 'visualizacoes', 'salvamentos', 'compartilhamentos', 'comentarios', 'interacoes', 'seguidores'] }, top: int('Quantos melhores/piores, padrão 5') }, ['rede']) },
  { name: 'perfis_instagram', description: 'Foto (profile_picture_url) e nome de perfis do Instagram pelo @ (até 20). Só contas profissionais (comercial ou criador) têm foto pela API; as pessoais voltam com foto null.', inputSchema: obj({ conta: str('conta conectada que consulta, ex.: @fuseaprova'), usuarios: { type: 'array', items: { type: 'string' } } }, ['usuarios']) },
  { name: 'comentarios', description: 'Comentários de um post (id de metricas_posts), com autor, texto e respostas.', inputSchema: obj({ rede: { type: 'string', enum: ['instagram', 'facebook'] }, conta: str(), post: str('id do post'), limite: int() }, ['rede', 'post']) },
  { name: 'responder_comentario', description: 'Responde a um comentário em nome da conta. Só quando o usuário pedir ou aprovar o texto.', inputSchema: obj({ rede: { type: 'string', enum: ['instagram', 'facebook'] }, conta: str(), comentario: str('id do comentário'), texto: str() }, ['rede', 'comentario', 'texto']) },
  { name: 'contas_anuncio', description: 'Contas de anúncio da Meta liberadas, com situação, moeda e gasto total.', inputSchema: obj({}) },
  { name: 'campanhas_anuncio', description: 'Campanhas de anúncio de uma conta: status, objetivo e orçamento.', inputSchema: obj({ conta_anuncio: str('Nome ou id (contas_anuncio); opcional se só houver uma') }) },
  { name: 'metricas_anuncios', description: 'Desempenho dos anúncios (gestão de tráfego): gasto, alcance, impressões, frequência, cliques no link, CTR, CPC, CPM, resultados (leads, conversas, compras...) e custo por resultado, por conta, campanha, conjunto ou anúncio.', inputSchema: obj({ conta_anuncio: str(), nivel: { type: 'string', enum: ['account', 'campaign', 'adset', 'ad'] }, periodo: { type: 'string', enum: insights.PRESETS }, de: str('"AAAA-MM-DD" (em vez de periodo)'), ate: str('"AAAA-MM-DD"') }) },
  { name: 'alterar_anuncio', description: 'Pausa/ativa ou muda o orçamento diário (na moeda da conta, ex.: 30 = R$ 30/dia) de uma campanha, conjunto ou anúncio. Mexe em dinheiro: só faça quando o usuário pedir e confirme o valor com ele antes.', inputSchema: obj({ id: str('id da campanha, conjunto ou anúncio'), status: { type: 'string', enum: ['ACTIVE', 'PAUSED'] }, orcamento_diario: { type: 'number' } }, ['id']) },
  { name: 'perfil_instagram', description: 'Perfil público de outra conta profissional do Instagram: seguidores, bio e os últimos posts com curtidas, comentários, tipo, legenda e link.', inputSchema: obj({ perfil: str('@ do perfil'), limite: int('posts, até 60'), conta: str('Nossa conta usada na consulta') }, ['perfil']) },
  { name: 'parceiros', description: 'Parceiros que divulgam por link com comissão. Sem campos: cada parceiro com cadastros, vendas, receita e comissão a pagar. salvar: cria ou altera pelo código (o link leva utm_campaign=<código>). Venda só é liberada para pagar depois do prazo de reembolso (7 dias): confira os reembolsos antes de pagar.', inputSchema: obj({ salvar: arr(obj({ codigo: str('p-nome'), nome: str(), cidade: str(), email: str(), telefone: str(), link: str(), percentual: { type: 'number' } }, ['codigo', 'nome', 'link'])), so_com_venda: bool() }) },
  { name: 'vendas', description: 'Central de vendas: cadastros, compras e receita por dia e por campanha (com gasto e custo por cadastro/compra da Meta), vindos dos produtos (ex.: Fuse Aprova).', inputSchema: obj({ dias: { type: 'number' }, origem: str('ex.: fuseaprova (opcional)'), conta_anuncio: str() }) },
  { name: 'configurar_vendas', description: 'Pixel (conjunto de dados) que recebe os eventos de venda e teto de orçamento diário por campanha (padrão 50 = R$ 50/dia). Mudar o teto só quando o usuário pedir.', inputSchema: obj({ pixel_id: str(), teto_diario: { type: 'number' }, origem: str('Produto com pixel próprio, ex.: apostilacerta. Sem isso, muda o pixel geral. Com pixel_id "nenhum", os eventos do produto ficam só na central, sem ir à Meta.') }) },
  { name: 'pixels_anuncio', description: 'Pixels (conjuntos de dados) da conta de anúncio, com o último evento recebido.', inputSchema: obj({ conta_anuncio: str() }) },
  { name: 'criar_pixel', description: 'Cria um pixel (conjunto de dados) na conta de anúncio. Só quando não houver um para o produto.', inputSchema: obj({ conta_anuncio: str(), nome: str() }, ['nome']) },
  { name: 'buscar_cidade_anuncio', description: 'Chave de cidade da Meta para o público do anúncio (ex.: Palmital).', inputSchema: obj({ cidade: str() }, ['cidade']) },
  { name: 'criar_campanha_anuncio', description: 'Cria campanha + conjunto + anúncio com um vídeo ou imagem da biblioteca, tudo PAUSADO (nada é gasto), otimizando para cadastro ou venda no pixel do produto (pelo site do link; sem pixel próprio, o geral). O link ganha utm_campaign com o id da campanha para a central de vendas. Recusa orçamento acima do teto.', inputSchema: obj({ nome: str(), objetivo: { type: 'string', enum: ['cadastro', 'venda', 'visita'], description: 'visita = cliques no link (convite de grupo do WhatsApp)' }, orcamento_diario: { type: 'number' }, midia: str('nome do arquivo ou #id na biblioteca'), texto: str('texto principal do anúncio'), titulo: str(), link: str('https://...'), botao: { type: 'string', enum: ['cadastrar', 'saiba_mais', 'comprar', 'assinar'] }, cidades: { type: 'array', items: obj({ chave: str(), raio_km: { type: 'number' } }, ['chave']) }, idade_min: { type: 'number' }, idade_max: { type: 'number' }, pagina: str('Página do Facebook (opcional se só houver uma)'), instagram: str('@conta (opcional)'), post_instagram: str('Id de um post já publicado no Instagram (metricas_posts), no lugar de midia: anuncia o próprio post, como o Impulsionar'), conta_anuncio: str() }, ['nome', 'orcamento_diario', 'texto', 'link', 'cidades']) },
  { name: 'ativar_campanha_anuncio', description: 'Ativa (ou pausa) a campanha inteira: campanha, conjuntos e anúncios. Começa a gastar: só depois do ok explícito do usuário.', inputSchema: obj({ id: str(), status: { type: 'string', enum: ['ACTIVE', 'PAUSED'] }, ate: str('Fim da campanha: "AAAA-MM-DD HH:MM" de Brasília (para sozinha)') }, ['id']) },
  { name: 'listar_redes', description: 'Contas do Instagram e Páginas do Facebook conectadas (para usar em "rede"/"conta" no agendar_lote).', inputSchema: obj({}) },
  { name: 'guia_formato', description: 'Formato completo do lote de envios programados, com exemplo.', inputSchema: obj({}) },
  // mídias
  { name: 'listar_midias', description: 'Biblioteca de mídia, com a pasta e onde cada arquivo é usado.', inputSchema: obj({ busca: str('Parte do nome'), tipo: { type: 'string', enum: ['image', 'video', 'audio', 'document'] }, pasta: str('Só desta pasta; "" = só as sem pasta') }) },
  // estúdio (marcas e acervo visual)
  { name: 'listar_marcas', description: 'Marcas do Estúdio (cada app/produto do usuário) com o acervo: logo, identidade visual e referências.', inputSchema: obj({}) },
  { name: 'ver_marca', description: 'Guia completo de uma marca (descrição, tom de voz, cores, o que nunca fazer, acervo com ids das mídias). Leia antes de criar peças: use as imagens do acervo como referência e nunca altere o logo.', inputSchema: obj({ marca: str('Nome ou id') }, ['marca']) },
  { name: 'salvar_marca', description: 'Cria ou altera uma marca (passe id para alterar). Campos vazios ficam como estão ao alterar.', inputSchema: obj({ id: int(), nome: str(), sobre: str('O que é, para quem, oferta'), tom_de_voz: str(), cores: str('Cores (hex) e fontes'), nunca_fazer: str() }) },
  { name: 'acervo_marca', description: 'Põe imagens no acervo da marca (ou tira com remover=true). Use midias (já na biblioteca) ou mande o arquivo junto: url (link público) ou base64 + nome (até 8 MB; ex.: o logo do computador). Mudar papel/nota de uma imagem que já está no acervo: mande de novo com o novo papel. papel: logo, identidade, produto, referencia, pessoa.', inputSchema: obj({ marca: str('Nome ou id'), midias: arr(str(), 'Nomes ou "#id"'), url: str('Link público de uma imagem para baixar e pôr no acervo'), base64: str('Imagem em base64 (até 8 MB)'), nome: str('Nome do arquivo com extensão, para url/base64 (ex.: logo.png)'), papel: { type: 'string', enum: ['logo', 'identidade', 'produto', 'referencia', 'pessoa'] }, nota: str('Ex.: "logo principal, fundo transparente"'), remover: bool() }, ['marca']) },
  { name: 'apagar_marca', description: 'Apaga a marca com as conversas do Estúdio. As imagens continuam em Mídias.', inputSchema: obj({ marca: str('Nome ou id') }, ['marca']) },
  { name: 'estudio_entrar', description: 'Conecta as contas dos agentes do Estúdio (sem chave de API). codex: devolve um link e um código; o usuário abre o link, entra no ChatGPT e digita o código (a conta precisa da "autorização por código de dispositivo" ligada em ChatGPT > Configurações > Segurança); confira com uso_agentes. claude: sem codigo devolve um link; o usuário abre, autoriza e recebe um código; chame de novo com codigo.', inputSchema: obj({ agente: { type: 'string', enum: ['claude', 'codex'] }, codigo: str('Só claude: o código que a página do Claude mostrou') }, ['agente']) },
  { name: 'estudio_sair', description: 'Desconecta a conta do Claude Code ou do Codex do Estúdio.', inputSchema: obj({ agente: { type: 'string', enum: ['claude', 'codex'] } }, ['agente']) },
  { name: 'estudio_voz', description: 'Voz da narração dos vídeos do Estúdio (feitos pelo Claude Code). Sem argumentos, mostra a configuração. motor: edge (grátis, padrão) ou elevenlabs (voz Matheus, mais natural; gasta créditos da conta ElevenLabs do usuário). chave: a API key da ElevenLabs (o usuário pega em elevenlabs.io > Developers > API Keys; nunca é devolvida). voz: id de outra voz da ElevenLabs ("" = Matheus).', inputSchema: obj({ motor: { type: 'string', enum: ['edge', 'elevenlabs'] }, chave: str('API key da ElevenLabs (opcional)'), apagar_chave: { type: 'boolean' }, voz: str('Id da voz na ElevenLabs ("" = Matheus)') }) },
  { name: 'estudio_modelos', description: 'Modelos que dá para escolher em cada agente do Estúdio ("" = padrão da conta).', inputSchema: obj({}) },
  { name: 'estudio_conversas', description: 'Conversas do Estúdio (de uma marca ou todas), com agente, modelo e se está trabalhando.', inputSchema: obj({ marca: str('Nome ou id (opcional)') }) },
  { name: 'estudio_pedir', description: 'Manda um pedido ao agente do Estúdio na VPS (cria peças, vídeos e campanhas com o acervo da marca). Sem conversa, abre uma nova. O agente trabalha sozinho: acompanhe com estudio_mensagens (as peças prontas vêm com id de mídia).', inputSchema: obj({ texto: str(), marca: str('Nome ou id (obrigatório para conversa nova)'), conversa: int('Id para continuar uma conversa'), agente: { type: 'string', enum: ['claude', 'codex'], description: 'Conversa nova: claude (planeja, escreve, faz vídeo e chama o Codex) ou codex (gera imagens). Padrão claude' }, modelo: str('Opcional; ver estudio_modelos'), midias: arr(str(), 'Imagens anexadas: nomes ou "#id"') }, ['texto']) },
  { name: 'estudio_mensagens', description: 'Mensagens de uma conversa do Estúdio (depois = só as com id maior), se o agente ainda está trabalhando e as peças criadas (mídias).', inputSchema: obj({ conversa: int(), depois: int() }, ['conversa']) },
  { name: 'estudio_parar', description: 'Para o agente no meio da resposta.', inputSchema: obj({ conversa: int() }, ['conversa']) },
  { name: 'estudio_apagar_conversa', description: 'Apaga uma conversa do Estúdio (as peças continuam em Mídias).', inputSchema: obj({ conversa: int() }, ['conversa']) },
  { name: 'listar_modelos', description: 'Modelos prontos de arte por tipo de peça (oferta, depoimento, aviso, evento, antes e depois, dica/carrossel, lançamento, citação), com os nomes das camadas. Use com criar_arte (modelo + mudancas): o modelo já vem com as cores, fontes e o logo da marca.', inputSchema: obj({}) },
  { name: 'guia_arte', description: 'Formato completo das artes em camadas (zapfuse-arte), com exemplo. Leia antes de montar uma arte do zero.', inputSchema: obj({}) },
  { name: 'criar_arte', description: 'Cria uma arte EDITÁVEL em camadas (formato zapfuse-arte, ver guia_arte) na marca: valida, desenha o PNG, guarda em Mídias e abre no editor do Estúdio. Mande "arte" (o JSON) ou "modelo" (id de listar_modelos) com "mudancas". Imagens: "midia:<id>" ou "arquivo:<caminho>" (arquivo gerado na pasta da marca ou em $CODEX_HOME/generated_images; vai para Mídias sozinho). Devolve id, link, o PNG (caminho e imagem) para você conferir.', inputSchema: obj({ marca: str('Nome ou id'), nome: str('Nome da arte'), arte: { type: 'object', description: 'Documento zapfuse-arte (versao 1, ou 2 com "paginas" para carrossel)' }, modelo: str('Id do modelo (listar_modelos), no lugar de arte'), mudancas: MUDANCAS }, ['marca']) },
  { name: 'ver_arte', description: 'Uma arte salva: o JSON (camadas), o PNG em Mídias (caminho e link) e a imagem renderizada para conferir.', inputSchema: obj({ id: int(), pagina: int('Carrossel: página da imagem (1 = primeira)') }, ['id']) },
  { name: 'editar_arte', description: 'Altera uma arte salva: troca o JSON inteiro (arte) ou aplica mudancas simples pelo nome da camada (texto, cor, fonte, tamanho, posição, esconder...). O PNG em Mídias é regravado e a arte reabre no editor. Devolve a imagem nova para conferir.', inputSchema: obj({ id: int(), nome: str('Novo nome (opcional)'), arte: { type: 'object', description: 'Documento zapfuse-arte completo (substitui o atual)' }, mudancas: MUDANCAS }, ['id']) },
  { name: 'exportar_arte', description: 'Exporta uma arte salva para Mídias (pasta da marca): png ou jpg = um arquivo por página (numerados no carrossel), pdf = um arquivo com todas as páginas. Devolve ids, links e caminhos.', inputSchema: obj({ id: int(), formato: { type: 'string', enum: ['png', 'jpg', 'pdf'] } }, ['id']) },
  { name: 'listar_artes', description: 'Artes em camadas salvas (de uma marca ou todas), com id, nome e o PNG em Mídias.', inputSchema: obj({ marca: str('Nome ou id (opcional)') }) },
  { name: 'apagar_arte', description: 'Apaga o projeto editável de uma arte (o PNG continua em Mídias).', inputSchema: obj({ id: int() }, ['id']) },
  { name: 'remover_fundo', description: 'Tira o fundo de uma imagem (produto, pessoa, ícone) e guarda a versão PNG transparente em Mídias. Mande midia (nome ou "#id") ou marca + arquivo (imagem gerada na pasta da marca, ex.: "camadas/produto.png"). Use o id devolvido como "midia:<id>" na arte.', inputSchema: obj({ midia: str('Nome ou "#id" em Mídias'), marca: str('Nome ou id (com arquivo)'), arquivo: str('Caminho na pasta da marca ou em $CODEX_HOME/generated_images') }) },
  { name: 'uso_agentes', description: 'Conta conectada e quanto do limite do plano já foi usado no Claude Code e no Codex do Estúdio (sessão de 5 horas, semana, quando renova).', inputSchema: obj({}) },
  { name: 'listar_pastas', description: 'Pastas da biblioteca de mídia, com quantos arquivos cada uma tem ("" = sem pasta).', inputSchema: obj({}) },
  { name: 'mover_midias', description: 'Organiza: põe mídias numa pasta (cria a pasta se não existe). pasta "" tira da pasta. Use nomes claros, ex.: "Instagram - Reels", "Aulas de março", "Campanha Natal".', inputSchema: obj({ midias: arr(str(), 'Nomes ou "#id"'), pasta: str() }, ['midias', 'pasta']) },
  { name: 'renomear_pasta', description: 'Renomeia uma pasta (os arquivos vão junto). nome "" desfaz a pasta: os arquivos ficam sem pasta, nada é apagado.', inputSchema: obj({ pasta: str(), nome: str() }, ['pasta', 'nome']) },
  { name: 'subir_midia_por_link', description: 'Baixa um arquivo público (até 100 MB) para a biblioteca. Devolve o nome a usar.', inputSchema: obj({ url: str(), nome: str('Nome com extensão, ex.: aula-03.mp4'), pasta: str('Pasta onde guardar (opcional)') }, ['url']) },
  { name: 'subir_midia_base64', description: 'Guarda um arquivo pequeno (até 8 MB) enviado em base64. Para arquivos locais maiores, use a API POST /api/media (multipart) com a mesma chave.', inputSchema: obj({ nome: str('Nome com extensão'), base64: str(), pasta: str('Pasta onde guardar (opcional)') }, ['nome', 'base64']) },
  { name: 'renomear_midia', description: 'Renomeia uma mídia (mantém a extensão).', inputSchema: obj({ midia: str('Nome ou "#id"'), nome: str() }, ['midia', 'nome']) },
  { name: 'apagar_midia', description: 'Apaga uma mídia que não está em envio programado pendente.', inputSchema: obj({ midia: str('Nome ou "#id"') }, ['midia']) },
  // programados por data
  { name: 'agendar_lote', description: 'Agenda vários envios com data e hora. Valida tudo antes; se houver erro nada é gravado. simular=true só valida. No WhatsApp, cada envio pode levar "enquete" (comum ou quiz) e opções nativas: mencionar_todos, fixar, voz, figurinha, visualizacao_unica, localizacao, contato, evento e acao_grupo (abrir/fechar o grupo no horário). rede "status" = Status do WhatsApp; canal = Canal do WhatsApp. Leia guia_formato.', inputSchema: obj({ lote: str('Nome do lote'), padrao: obj({ grupo: str(), para: str(), rede: str(), redes: arr(str()), conta: str(), formato: str(), midia_primeiro: bool() }), envios: arr(ENVIO), simular: bool() }, ['envios']) },
  { name: 'listar_programados', description: 'Envios e posts programados por data (WhatsApp, Instagram e Facebook).', inputSchema: obj({ status: { type: 'string', enum: ['pending', 'sent', 'failed', 'canceled', 'all'] }, rede: { type: 'string', enum: ['whatsapp', 'instagram', 'facebook'] }, lote: str(), de: str('AAAA-MM-DD'), ate: str('AAAA-MM-DD') }) },
  { name: 'postar_agora', description: 'Publica/envia na hora (sem esperar o motor) e devolve o link do post. Mesmos campos de um envio do lote, sem "quando": rede/redes + conta (Instagram/Facebook) ou grupo/para (WhatsApp). No WhatsApp aceita "enquete" (comum ou quiz), as opções nativas (mencionar_todos, fixar, voz, figurinha, localizacao, contato, evento...), rede "status" e "canal".', inputSchema: obj({ rede: str('"instagram" ou "facebook"'), redes: arr(str()), conta: str(), formato: str('"story" (só Instagram)'), grupo: str(), para: str(), texto: str(), midias: MIDIAS, enquete: ENQUETE, canal: str('Canal do WhatsApp'), ...OPCOES }) },
  { name: 'editar_programado', description: 'Muda texto/legenda, data e hora, as mídias ou a enquete de um programado que ainda não saiu. enquete: null tira a enquete.', inputSchema: obj({ id: int(), texto: str(), quando: str('"AAAA-MM-DD HH:MM"'), midias: MIDIAS, enquete: { ...ENQUETE, type: ['object', 'null'] }, ...NULLABLE }, ['id']) },
  { name: 'listar_lotes', description: 'Lotes com contagem de pendentes, enviados e falhas.', inputSchema: obj({}) },
  { name: 'cancelar_programados', description: 'Cancela envios ainda não enviados, por ids ou lote inteiro.', inputSchema: obj({ ids: arr(int()), lote: str() }) },
  { name: 'enviar_programado_agora', description: 'Adianta um envio programado: manda agora.', inputSchema: obj({ id: int() }, ['id']) },
  { name: 'reprogramar', description: 'Programa de novo um envio que falhou ou foi cancelado.', inputSchema: obj({ id: int(), quando: str('"AAAA-MM-DD HH:MM"') }, ['id', 'quando']) },
  // recorrentes
  { name: 'listar_recorrentes', description: 'Recorrentes (mesmo horário nos dias marcados) com seus conteúdos.', inputSchema: obj({}) },
  { name: 'criar_recorrente', description: 'Cria um recorrente para um grupo ou pessoa. modo: sequence (um diferente por dia), loop (recomeça no fim) ou fixed (sempre o mesmo).', inputSchema: obj({ nome: str(), grupo: str(), para: str(), horario: str('"HH:MM"'), dias: DIAS, modo: { type: 'string', enum: ['sequence', 'loop', 'fixed'] }, ativo: bool(), conteudos: arr(CONTEUDO) }, ['nome', 'horario']) },
  { name: 'editar_recorrente', description: 'Altera nome, destino, horário, dias, modo ou liga/desliga um recorrente.', inputSchema: obj({ id: int(), nome: str(), grupo: str(), para: str(), horario: str(), dias: DIAS, modo: { type: 'string', enum: ['sequence', 'loop', 'fixed'] }, ativo: bool() }, ['id']) },
  { name: 'adicionar_conteudos_recorrente', description: 'Acrescenta conteúdos (texto e/ou mídia) ao fim da lista de um recorrente.', inputSchema: obj({ id: int(), conteudos: arr(CONTEUDO) }, ['id', 'conteudos']) },
  { name: 'apagar_recorrente', description: 'Apaga um recorrente e seus conteúdos.', inputSchema: obj({ id: int() }, ['id']) },
  { name: 'recorrente_agora', description: 'Manda agora o próximo conteúdo de um recorrente. adiantar=true marca o de hoje como feito; pular_hoje=true só pula o de hoje sem enviar.', inputSchema: obj({ id: int(), adiantar: bool(), pular_hoje: bool() }, ['id']) },
  // campanhas
  { name: 'listar_campanhas', description: 'Campanhas com contagens (na fila, enviados, falhas, respostas).', inputSchema: obj({}) },
  { name: 'ver_campanha', description: 'Detalhes de uma campanha, mídias e os primeiros da fila.', inputSchema: obj({ id: int() }, ['id']) },
  { name: 'criar_campanha', description: 'Cria campanha (texto com {periodo}/{nome}, mídias) e já define o público. Fica pausada, a não ser que ativar=true.', inputSchema: obj({ nome: str(), texto: str(), midias: MIDIAS, midia_primeiro: bool(), etiquetas: arr(str(), 'Contatos com qualquer destas etiquetas entram'), todos_contatos: bool(), telefones: str('Um por linha, com ou sem nome; também entram nos contatos'), ativar: bool(), voz: OPCOES.voz, figurinha: OPCOES.figurinha, visualizacao_unica: OPCOES.visualizacao_unica, previa_link: OPCOES.previa_link, localizacao: OPCOES.localizacao, contato: OPCOES.contato, ia_responde: { type: ['integer', 'null'], description: 'Id do produto da base do atendimento: a IA responde, no mesmo número, quem responder esta campanha (e a campanha só sai com a IA funcionando)' }, comecar_em: { type: ['string', 'null'], description: 'AAAA-MM-DD HH:MM: antes disso não sai nada' }, pelo_whatsapp: { type: ['string', 'null'], description: 'Só este WhatsApp manda (2 a 10)' }, lembrete_de: { type: ['integer', 'null'], description: 'Id da campanha anterior: esta vira lembrete dela, só para quem a recebeu e não respondeu, sem esperar os 7 dias' }, parar_ao_comprar: { type: ['string', 'null'], description: 'Produto da central de vendas (ex.: fuseaprova): quem comprar sai da fila' }, enviar_ate: { type: ['string', 'null'], description: 'Hora limite do dia, HH:MM' }, pessoas: arr(obj({ telefone: str(), nome: str(), enviar_em: str('AAAA-MM-DD: só sai neste dia'), variaveis: { type: 'object', additionalProperties: { type: 'string' }, description: 'Valores do texto, ex.: { "link": "https://..." } para {link}' } }, ['telefone']), 'Uma a uma, com dia marcado e variáveis próprias') }, ['nome']) },
  { name: 'editar_campanha', description: 'Altera nome, texto, mídias (lista completa), a ordem ou as opções do WhatsApp (voz, figurinha, visualização única, prévia de link, localização, contato; null tira) de uma campanha.', inputSchema: obj({ id: int(), nome: str(), texto: str(), midias: MIDIAS, midia_primeiro: bool(), voz: NULLABLE.voz, figurinha: NULLABLE.figurinha, visualizacao_unica: NULLABLE.visualizacao_unica, previa_link: NULLABLE.previa_link, localizacao: NULLABLE.localizacao, contato: NULLABLE.contato, ia_responde: { type: ['integer', 'null'], description: 'Id do produto da base do atendimento: a IA responde, no mesmo número, quem responder esta campanha (e a campanha só sai com a IA funcionando)' }, comecar_em: { type: ['string', 'null'], description: 'AAAA-MM-DD HH:MM: antes disso não sai nada' }, pelo_whatsapp: { type: ['string', 'null'], description: 'Só este WhatsApp manda (2 a 10)' }, lembrete_de: { type: ['integer', 'null'], description: 'Id da campanha anterior: esta vira lembrete dela, só para quem a recebeu e não respondeu, sem esperar os 7 dias' }, parar_ao_comprar: { type: ['string', 'null'], description: 'Produto da central de vendas (ex.: fuseaprova): quem comprar sai da fila' }, enviar_ate: { type: ['string', 'null'], description: 'Hora limite do dia, HH:MM' } }, ['id']) },
  { name: 'publico_campanha', description: 'Coloca mais gente na campanha (por etiquetas, todos, telefones ou filtro, ex.: quem respondeu a campanha 2). reenviar=true volta para a fila quem já recebeu esta campanha.', inputSchema: obj({ id: int(), etiquetas: arr(str()), todos_contatos: bool(), telefones: str(), filtro: FILTRO_CONTATOS, reenviar: bool(), pessoas: arr(obj({ telefone: str(), nome: str(), enviar_em: str('AAAA-MM-DD: só sai neste dia'), variaveis: { type: 'object', additionalProperties: { type: 'string' }, description: 'Valores do texto, ex.: { "link": "https://..." } para {link}' } }, ['telefone']), 'Uma a uma, com dia marcado e variáveis próprias') }, ['id']) },
  { name: 'status_campanha', description: 'Ativa (entra no envio automático) ou pausa uma campanha.', inputSchema: obj({ id: int(), status: { type: 'string', enum: ['active', 'paused'] } }, ['id', 'status']) },
  { name: 'apagar_campanha', description: 'Apaga uma campanha (os contatos continuam).', inputSchema: obj({ id: int() }, ['id']) },
  // contatos
  { name: 'editar_conteudo_recorrente', description: 'Muda o texto ou a enquete de um conteúdo de um recorrente, ou marca como já usado/não usado. enquete: null tira a enquete.', inputSchema: obj({ conteudo: int('id do conteúdo (listar_recorrentes)'), texto: str(), enquete: { ...ENQUETE, type: ['object', 'null'] }, ja_usado: bool(), ...NULLABLE }, ['conteudo']) },
  { name: 'apagar_conteudo_recorrente', description: 'Apaga um conteúdo de um recorrente.', inputSchema: obj({ conteudo: int() }, ['conteudo']) },
  { name: 'parar_verificacao', description: 'Pausa a verificação de números.', inputSchema: obj({}) },
  { name: 'limpar_verificacao', description: 'Tira da lista de verificação os números conferidos com WhatsApp, sem WhatsApp, ou todos (inclusive a fila; pare antes).', inputSchema: obj({ quais: { type: 'string', enum: ['com_whatsapp', 'sem_whatsapp', 'todos'] } }, ['quais']) },
  { name: 'atualizar_contas_redes', description: 'Busca de novo na Meta as Páginas e os Instagram ligados (quando liga um Instagram a uma Página ou muda a foto).', inputSchema: obj({}) },
  { name: 'apagar_publico_canal', description: 'Apaga pessoas do público de e-mail/Direct/Messenger (ids de publico_canal).', inputSchema: obj({ ids: arr(int()) }, ['ids']) },
  { name: 'listar_contatos', description: 'Contatos com etiquetas e situação, com filtros (etiquetas, campanha e situação na campanha, data de entrada...). Devolve o total e a lista.', inputSchema: obj({ filtro: FILTRO_CONTATOS, busca: str(), etiqueta: str(), situacao: { type: 'string', enum: ['sem_nome', 'respondeu', 'saiu', 'sem_whatsapp', 'quente', 'verificado', 'nao_verificado'] }, limite: int('Padrão 200, máx. 5000') }) },
  { name: 'fila_campanha', description: 'Pessoas de uma campanha do WhatsApp com a situação de cada uma (na fila, enviado, falhou), erro e se respondeu.', inputSchema: obj({ id: int(), status: { type: 'string', enum: ['pending', 'sent', 'failed'] }, limite: int('Padrão 200') }, ['id']) },
  { name: 'remover_da_campanha', description: 'Tira pessoas de uma campanha do WhatsApp (os contatos continuam): por telefones, ids de contato ou filtro.', inputSchema: obj({ id: int(), telefones: arr(str()), ids: arr(int(), 'ids de contato'), filtro: FILTRO_CONTATOS }, ['id']) },
  { name: 'voltar_para_fila', description: 'Põe de volta na fila de uma campanha do WhatsApp: as falhas (padrão) ou todos que já receberam (todos=true, reenvia).', inputSchema: obj({ id: int(), todos: bool() }, ['id']) },
  { name: 'enviar_da_campanha_agora', description: 'Envia já a mensagem da campanha para uma pessoa da fila (item de fila_campanha), sem esperar o horário.', inputSchema: obj({ item: int('item_id de fila_campanha') }, ['item']) },
  { name: 'listar_etiquetas', description: 'Todas as etiquetas dos contatos, com quantos contatos têm cada uma.', inputSchema: obj({}) },
  { name: 'renomear_etiqueta', description: 'Renomeia uma etiqueta em todos os contatos (se o novo nome já existir, junta as duas). nome "" apaga a etiqueta (os contatos ficam).', inputSchema: obj({ etiqueta: str(), nome: str() }, ['etiqueta', 'nome']) },
  { name: 'extrair_contatos', description: 'Extrai contatos do WhatsApp conectado: dos participantes de grupos, das conversas ou da agenda. Já põe etiquetas e, se quiser, coloca numa campanha. Grupos pelo nome ou id (listar_grupos). Espera até ~60s; se demorar, use status_extracao.', inputSchema: obj({ fonte: { type: 'string', enum: ['grupos', 'conversas', 'agenda'] }, grupos: arr(str(), 'Nomes ou ids dos grupos (fonte=grupos), até 50'), etiquetas: arr(str(), 'Etiquetas para quem entrar, ex.: ["grupo-concurso-tj", "campanha-dezembro"]'), campanha: int('Colocar todos nesta campanha (id)') }, ['fonte']) },
  { name: 'status_extracao', description: 'Andamento e resultado da última extração de contatos.', inputSchema: obj({}) },
  { name: 'buscar_nomes_contatos', description: 'Procura no WhatsApp o nome de contatos que estão sem nome (todos, ou os do filtro).', inputSchema: obj({ filtro: FILTRO_CONTATOS }) },
  { name: 'importar_ja_enviados', description: 'Traz para os contatos todos que já receberam mensagens com sucesso desta conta (com etiquetas opcionais).', inputSchema: obj({ etiquetas: arr(str()) }) },
  { name: 'adicionar_contatos', description: 'Adiciona contatos (lista ou texto com um por linha) e põe etiquetas. Quem já existe não duplica.', inputSchema: obj({ contatos: arr(obj({ nome: str(), telefone: str() }, ['telefone'])), texto: str(), etiquetas: arr(str()) }) },
  { name: 'editar_contato', description: 'Altera nome, etiquetas (lista completa) ou marca que pediu para sair.', inputSchema: obj({ telefone: str(), id: int(), nome: str(), etiquetas: arr(str()), saiu_da_lista: bool() }) },
  { name: 'etiquetar_contatos', description: 'Põe ou tira etiquetas de vários contatos: por telefones, ids ou por filtro (ex.: todos da campanha 3 -> etiqueta "campanha-natal"; todos com a etiqueta X que responderam).', inputSchema: obj({ telefones: arr(str()), ids: arr(int()), filtro: FILTRO_CONTATOS, adicionar: arr(str()), remover: arr(str()) }) },
  { name: 'apagar_contatos', description: 'Apaga contatos (saem também das campanhas): por telefones, ids ou filtro. Com filtro, exige confirmar=true e devolve antes quantos seriam apagados.', inputSchema: obj({ telefones: arr(str()), ids: arr(int()), filtro: FILTRO_CONTATOS, confirmar: bool() }) },
  // ajustes
  { name: 'ver_ajustes', description: 'Ajustes do envio automático das campanhas.', inputSchema: obj({}) },
  { name: 'alterar_ajustes', description: 'Altera os ajustes do envio automático. Só os campos enviados mudam.', inputSchema: obj({
    limite_diario: int('Máximo de mensagens de campanha por dia em cada WhatsApp (1-200); chip novo começa em 5 e sobe sozinho até aqui'), intervalo_minimo_s: int('Segundos mínimos entre duas (30-3600)'), dias: DIAS,
    periodos: arr(obj({ inicio: str('"HH:MM"'), fim: str('"HH:MM"'), parte: int('Porcentagem do dia') }, ['inicio', 'fim', 'parte'])),
    aquecimento: bool(), limite_aquecimento: int(), aumento_por_dia: int(), dias_descanso: int(), palavras_saida: str('Separadas por vírgula'),
  }) },
  { name: 'ver_ritmo', description: 'Ritmo Inteligente: limite de mensagens de campanha de hoje (e de onde vem), dos próximos dias de envio, o plano, como o dia se divide entre as campanhas, quanto cada uma manda hoje e quando termina, e as regras de proteção do número.', inputSchema: obj({}) },
  { name: 'configurar_ritmo', description: 'Configura o Ritmo Inteligente. limites: sequência por dia de envio a partir de comecar_em (ex.: [30, 15, 20, 20] = hoje 30, próximo dia de envio 15...). por_data: limite em datas certas ({"2026-12-24": 10}; null tira). depois: limite fixo quando o plano acabar (0/null = volta ao limite diário/aquecimento). Proteção: aumento acima de +50% ou +10 por dia é reduzido, a não ser com forcar=true; máximo 200/dia. distribuicao: equilibrada (cada campanha ativa recebe a sua parte pelo peso; sobra vai para as outras) ou em_ordem (termina uma antes da próxima). prioridades: peso (0.1 a 10, padrão 1) e maximo_por_dia de cada campanha. Agendamentos e programados não contam no limite.', inputSchema: obj({ limites: arr(int()), comecar_em: str('AAAA-MM-DD (padrão hoje)'), por_data: { type: 'object', additionalProperties: { type: ['integer', 'null'] } }, depois: int(), limpar_plano: bool('Apaga o plano antes de aplicar'), forcar: bool('Aceita aumentos acima do seguro'), distribuicao: { type: 'string', enum: ['equilibrada', 'em_ordem'] }, prioridades: arr(obj({ campanha: int(), peso: { type: 'number' }, maximo_por_dia: { type: ['integer', 'null'] } }, ['campanha'])) }) },
  { name: 'iniciar_envios', description: 'Começa os envios das campanhas e diz o que ainda impede. WhatsApp (campanhas): ativa as campanhas pedidas, liga o envio automático, abre/reconecta o WhatsApp e roda o motor na hora. E-mail/Direct/Messenger (campanhas_canal): ativa se nada impedir e envia já. Sempre use depois de criar campanhas e leia bloqueios.', inputSchema: obj({ campanhas: arr(int(), 'Ids das campanhas do WhatsApp (opcional: sem ids só liga o automático e reconecta)'), campanhas_canal: arr(int(), 'Ids das campanhas de e-mail/Direct/Messenger') }) },
  { name: 'andamento_campanha', description: 'Andamento de uma campanha: enviados x total, últimos envios (com hora e falhas), próximos da fila e quando sai o próximo. canal: whatsapp (padrão) ou email/instagram/facebook.', inputSchema: obj({ id: int(), canal: { type: 'string', enum: ['whatsapp', 'email', 'instagram', 'facebook'] } }, ['id']) },
  { name: 'diagnostico_envios', description: 'Por que não está enviando? WhatsApp: conexão, envio automático, pausa, horário, limite do dia, fila e descanso de 7 dias. Com campanha_canal, também a campanha de e-mail/Direct/Messenger.', inputSchema: obj({ campanha_canal: int() }) },
  { name: 'envio_automatico', description: 'Liga ou desliga o envio automático das campanhas ativas.', inputSchema: obj({ ligado: bool() }, ['ligado']) },
  { name: 'gerenciar_whatsapps', description: 'WhatsApps da conta: 1 (principal), 2 a 10 (extras de envio) e v (verificador). As campanhas se dividem entre os conectados; grupos, agendamentos e programados saem do 1. "proteger": o número fica só como administrador dos grupos e não envia mais nada; os programados saem por outro número conectado que esteja no grupo ("desproteger" desfaz, só com ordem do usuário). "protegido_envia"/"protegido_nao_envia": o protegido ajuda ou não nas campanhas para pessoas (até 15 por dia), sem nunca falar nos grupos. "so_grupos"/"com_pessoas": desliga ou volta a permitir mensagem para pessoas, em todos os números. "fixar_grupos": os grupos passados saem sempre por esse whatsapp; se ele cair, esperam por ele. Sem acao lista todos; com whatsapp e sem acao devolve o QR Code, se houver. "trocar" e "remover" desconectam o celular: confirme com o usuário antes. "enviar"/"nao_enviar" só para v: usar ou não o verificador também nas campanhas.', inputSchema: obj({
    acao: { type: 'string', enum: ['listar', 'conectar', 'reconectar', 'trocar', 'remover', 'enviar', 'nao_enviar', 'proteger', 'desproteger', 'protegido_envia', 'protegido_nao_envia', 'so_grupos', 'com_pessoas', 'fixar_grupos'] }, whatsapp: { type: 'string', enum: SLOTS }, grupos: arr(str(), 'Só para fixar_grupos: ids ...@g.us') }) },
  { name: 'retomar_envios', description: 'Tira a pausa de proteção antes da hora (use com cuidado: a pausa existe porque o WhatsApp reclamou).', inputSchema: obj({}) },
  // verificação
  { name: 'verificar_numeros', description: 'Põe números na fila do WhatsApp verificador e começa a conferir. Precisa do verificador conectado.', inputSchema: obj({ texto: str('Um por linha, com ou sem nome'), contatos_nao_verificados: bool('Põe na fila os contatos ainda não verificados'), iniciar: bool('Padrão true') }) },
  { name: 'status_verificacao', description: 'Andamento e resultado da verificação (com WhatsApp, sem WhatsApp, na fila).', inputSchema: obj({}) },
  { name: 'salvar_verificados', description: 'Salva como contatos os números com WhatsApp da verificação.', inputSchema: obj({ etiquetas: arr(str()) }) },
];

// ---- ajudantes ----
const DAY_WORDS = { dom: 0, domingo: 0, seg: 1, segunda: 1, ter: 2, terca: 2, qua: 3, quarta: 3, qui: 4, quinta: 4, sex: 5, sexta: 5, sab: 6, sabado: 6 };
const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
function parseDays(v) {
  if (v === undefined || v === null || v === '') return undefined;
  const t = norm(Array.isArray(v) ? v.join(',') : v);
  if (/^[0-6]+$/.test(t)) return t;
  if (/todos|todo dia|diario/.test(t)) return '0123456';
  if (/uteis|seg.*sex/.test(t)) return '12345';
  if (/seg.*sab/.test(t)) return '123456';
  if (/fim de semana|fds/.test(t)) return '06';
  const days = t.split(/[^a-z0-9]+/).map((w) => (/^[0-6]$/.test(w) ? Number(w) : DAY_WORDS[w])).filter((d) => d !== undefined);
  if (!days.length) throw new Error(`Não entendi os dias "${v}". Use "seg-sab", "todos" ou "seg,qua,sex"`);
  return [...new Set(days)].sort().join('');
}
async function groupsOf(userId) {
  const c = wa.get(userId);
  return c.state === 'ready' ? c.listGroups() : null;
}
// Canais só são buscados quando algum envio usa "canal" (e o WhatsApp está conectado).
async function channelsOf(userId, data) {
  const used = data?.padrao?.canal !== undefined || [].concat(data?.envios || []).some((e) => e?.canal !== undefined);
  const c = wa.get(userId);
  return used && c.state === 'ready' ? c.action('channels', {}).then((l) => l.map((x) => ({ id: x.id, name: x.name }))).catch(() => null) : null;
}
async function targetOf(userId, { grupo, para }) {
  if (grupo) {
    const groups = await groupsOf(userId);
    const g = posts.findGroup(groups, grupo);
    if (!g) throw new Error(groups ? `Não achei o grupo "${grupo}"` : 'Conecte o WhatsApp para eu achar o grupo pelo nome (ou informe o id ...@g.us)');
    return { target: g.id, targetName: g.name };
  }
  if (para) {
    const p = require('./phone').normalizePhone(para);
    if (!p) throw new Error(`Telefone "${para}" inválido`);
    return { target: p, targetName: store.contactByPhone(userId, p)?.name || null };
  }
  return {};
}
async function mediaIds(userId, refs) {
  const ids = [];
  for (const ref of [].concat(refs || [])) {
    const m = /^https?:\/\//i.test(ref) ? await media.addFromUrl(userId, ref) : media.findByRef(userId, ref);
    if (!m) throw new Error(`Mídia "${ref}" não encontrada na biblioteca`);
    ids.push(m.id);
  }
  return ids;
}
const CANAL_ID = { email: 'email', instagram: 'ig', facebook: 'fb' };
const extractionOut = (j) => j && { estado: { running: 'em andamento', done: 'concluída', error: 'erro' }[j.state] || j.state, lidos: j.done, total: j.total, erro: j.error,
  resultado: j.result && { contatos: j.result.total, novos: j.result.added, ja_existiam: j.result.existing, sem_numero: j.result.unresolved, campanha: j.result.campanha } };
const findMedia = (userId, ref) => {
  const m = media.findByRef(userId, ref);
  if (!m) throw new Error(`Mídia "${ref}" não encontrada`);
  return m;
};
function contactIdsFrom(userId, { telefones, ids }) {
  const out = [...(ids || []).map(Number)];
  for (const t of telefones || []) {
    const p = require('./phone').normalizePhone(t);
    const c = p && store.contactByPhone(userId, p);
    if (c) out.push(c.id);
  }
  return [...new Set(out)];
}
function sequence(uid, a) {
  const numeros = require('./numeros');
  if (a.ia_responde && !atend.product(uid, a.ia_responde)) throw new Error('ia_responde: produto não encontrado (veja listar_produtos)');
  let numero = a.pelo_whatsapp;
  if (numero) {
    const c = numeros.SLOTS.includes(String(numero)) ? numeros.client(uid, String(numero)) : null;
    if (!c?.me || numeros.isProtected(uid, c)) throw new Error('pelo_whatsapp: escolha um WhatsApp conectado e não protegido');
    numero = c.me;
  }
  return { followId: a.lembrete_de, stopOrigin: a.parar_ao_comprar, sendUntil: a.enviar_ate, startAt: a.comecar_em, iaProduct: a.ia_responde, numero };
}
function audience(userId, campaignId, { etiquetas, todos_contatos: all, telefones, reenviar, filtro, pessoas }) {
  let ids = [];
  let invalid = [];
  const marcados = [];
  for (const p of pessoas || []) {
    if (p.enviar_em && !/^\d{4}-\d{2}-\d{2}$/.test(p.enviar_em)) throw new Error(`enviar_em inválido: ${p.enviar_em}`);
    for (const k of Object.keys(p.variaveis || {})) if (!VAR_NAME.test(k)) throw new Error(`Variável inválida: ${k}`);
    const parsed = parseList(String(p.telefone));
    if (!parsed.valid.length) { invalid.push(p.telefone); continue; }
    if (!store.contactByPhone(userId, parsed.valid[0].phone)) db.addContacts(userId, [{ ...parsed.valid[0], name: p.nome || null }]);
    const id = store.contactByPhone(userId, parsed.valid[0].phone)?.id;
    if (id) { ids.push(id); marcados.push([id, p]); }
  }
  if (telefones) {
    const parsed = parseList(telefones);
    invalid = parsed.invalid;
    db.addContacts(userId, parsed.valid);
    ids.push(...parsed.valid.map((c) => store.contactByPhone(userId, c.phone)?.id).filter(Boolean));
  }
  if (etiquetas?.length || all) ids.push(...store.contactIdsByTags(userId, all ? [] : etiquetas));
  if (filtro) ids.push(...store.filterContacts(userId, filtro).map((c) => c.id));
  ids = [...new Set(ids)];
  if (!ids.length) return { added: 0, requeued: 0, skipped: 0, invalid };
  const r = store.addToCampaign(userId, campaignId, ids, { requeue: !!reenviar });
  for (const [id, p] of marcados) store.setItem(campaignId, id, { sendOn: p.enviar_em, vars: p.variaveis });
  return { ...r, invalid };
}
const campaignView = (userId, c) => c && ({
  id: c.id, nome: c.name, status: c.status, texto: c.text, midia_primeiro: !!c.image_first,
  midias: String(c.media_ids || '').split(',').filter(Boolean).map((id) => media.get(userId, Number(id))?.name).filter(Boolean),
  lembrete_de: c.follow_id || undefined, parar_ao_comprar: c.stop_origin || undefined, enviar_ate: c.send_until || undefined,
  imagem_antiga: c.image || undefined, opcoes: nativo.view(c.extras), total: c.total, na_fila: c.pending, enviados: c.sent, falhas: c.failed, respostas: c.replied,
});
const scheduleView = (userId, s) => ({
  id: s.id, nome: s.name, destino: s.target_name || s.target, horario: s.time, dias: s.days, modo: s.mode, ativo: !!s.active,
  conteudos: store.scheduleItems(s.id).map((i) => ({ id: i.id, texto: i.text, midia: i.media_id ? media.get(userId, i.media_id)?.name : i.image || undefined, enquete: poll.view(poll.fromJson(i.poll)), opcoes: nativo.view(i.extras), ja_enviado: !!i.used_at })),
});

const chatOut = (c) => ({ id: c.id, marca: c.brand_id, agente: c.engine, modelo: c.model || 'padrão', titulo: c.title, trabalhando: c.running, atualizada: c.updated_at });
function findBrand(uid, ref) {
  const all = studio.brands(uid);
  const s = String(ref ?? '').trim().toLowerCase();
  const b = all.find((x) => String(x.id) === s.replace(/^#/, '')) || all.find((x) => x.name.toLowerCase() === s) || all.find((x) => x.name.toLowerCase().includes(s));
  if (!b) throw new Error(`Marca "${ref}" não encontrada. Marcas: ${all.map((x) => x.name).join(', ') || 'nenhuma'}`);
  return b;
}
// ---- artes em camadas ----
const docOf = (v) => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { throw new Error('"arte" não é um JSON válido'); } };
const CHANGE_KEYS = ['texto', 'cor', 'fonte', 'tamanho', 'peso', 'alinhamento', 'x', 'y', 'largura', 'altura', 'angulo', 'opacidade', 'oculta', 'src'];
// Mudanças por nome de camada (sem diferenciar maiúsculas), em todas as páginas ou só numa.
function applyChanges(doc, list) {
  doc = arte.parse(JSON.parse(JSON.stringify(doc)));
  const pgs = arte.pages(doc);
  const flat = (ls) => ls.flatMap((l) => (l && l.tipo === 'grupo' ? [l, ...flat(l.camadas || [])] : [l]));
  for (const ch of [].concat(list || [])) {
    const nome = norm(ch.camada);
    const vals = Object.fromEntries(CHANGE_KEYS.filter((k) => ch[k] !== undefined).map((k) => [k, ch[k]]));
    const scope = ch.pagina ? [pgs[Number(ch.pagina) - 1]].filter(Boolean) : pgs;
    if (!scope.length) throw new Error(`A arte não tem a página ${ch.pagina}`);
    const hits = scope.flatMap((p) => flat(p.camadas)).filter((l) => l && norm(l.nome) === nome);
    if (hits.length) { hits.forEach((l) => Object.assign(l, vals)); continue; }
    if (nome === 'fundo') {
      for (const p of scope) {
        p.fundo = { ...(p.fundo || {}) };
        if (vals.cor !== undefined) { delete p.fundo.degrade; delete p.fundo.cor; Object.assign(p.fundo, typeof vals.cor === 'object' ? { degrade: vals.cor } : { cor: vals.cor }); }
        if (vals.src !== undefined) p.fundo.imagem = vals.src || undefined;
      }
      continue;
    }
    const names = [...new Set(scope.flatMap((p) => flat(p.camadas)).map((l) => l?.nome).filter(Boolean))];
    throw new Error(`Camada "${String(ch.camada).slice(0, 60)}" não existe. Camadas: ${names.join(', ') || 'nenhuma com nome'}`);
  }
  return doc;
}
// "arquivo:<caminho>" (imagem gerada pelo agente) vira mídia da marca.
function resolveFiles(uid, brandId, doc) {
  doc = arte.parse(doc);
  arte.eachImage(doc, (src) => (/^arquivo:/.test(String(src)) ? `midia:${studio.workFile(uid, brandId, src).id}` : src));
  return doc;
}
async function artOut(uid, a, pagina = 1) {
  const m = a.midia && media.get(uid, a.midia.id);
  const n = arte.pages(a.arte).length;
  const prev = await arte.render(uid, a.arte, 'jpg', { pagina: Math.min(n, Math.max(1, Number(pagina) || 1)) - 1, escala: 0.5 });
  return {
    id: a.id, nome: a.nome, marca: a.marca, paginas: n, link: `/#estudio/arte-${a.id}`,
    midia: m ? { id: m.id, nome: m.name, url: `/api/media/${m.id}/file` } : null, png: m ? media.fullPath(uid, m) : null,
    proximo_passo: 'Olhe a imagem: texto cortado, contraste, logo íntegro, nada em cima de rosto/produto. Corrija com editar_arte.',
    _imagem: { data: prev.toString('base64'), mimeType: 'image/jpeg' },
  };
}
const fileOut = (uid, m) => ({ id: m.id, nome: m.name, url: `/api/media/${m.id}/file`, caminho: media.fullPath(uid, media.get(uid, m.id)) });

const numbersOut = (uid) => engine.numberList(uid).map((n) => ({
  whatsapp: n.slot, nome: n.label, ligado: n.enabled, estado: n.enabled ? n.state : 'desligado', numero: n.me, protegido: n.protected || undefined, envia_campanhas: n.sends && (!n.protected || n.protectedSends), enviados_hoje: n.sentToday, limite_hoje: n.limit, saude: { green: 'verde', yellow: 'amarelo', red: 'vermelho' }[n.color], motivo: n.why || undefined,
  descansa_ate: n.restUntil ? new Date(n.restUntil).toLocaleString('pt-BR') : undefined, aviso: n.repeated ? 'Este número já está conectado em outro WhatsApp da lista' : undefined,
}));

async function callTool(user, name, a = {}) {
  const uid = user.id;
  switch (name) {
    case 'painel': {
      const d = engine.dashboard(uid);
      return { whatsapps: numbersOut(uid), ...d, events: d.events.slice(0, 15) };
    }
    case 'gerenciar_whatsapps': {
      const slot = String(a.whatsapp || '');
      if (['so_grupos', 'com_pessoas'].includes(a.acao)) db.setSetting(uid, 'wa_so_grupos', a.acao === 'so_grupos' ? '1' : '0');
      else if (a.acao === 'fixar_grupos') numeros.fixGroups(uid, slot, a.grupos);
      else if (a.acao && a.acao !== 'listar') await numeros.act(uid, slot, a.acao);
      // Abrir o navegador leva alguns segundos: espera o QR Code (ou a conexão) para já devolver.
      const c = ['conectar', 'reconectar', 'trocar'].includes(a.acao) || (slot && !a.acao) ? numeros.client(uid, slot) : null;
      for (let i = 0; c && i < 40 && !['qr', 'ready', 'error', 'waiting'].includes(c.state); i++) await new Promise((r) => setTimeout(r, 1000));
      const qr = c?.getStatus().qr;
      return { so_grupos: numeros.groupsOnly(uid), grupos_fixos: numeros.fixedGroups(uid), whatsapps: numbersOut(uid), ...(qr ? { qr_code: 'Na imagem. No celular: WhatsApp > Aparelhos conectados > Conectar aparelho. Muda a cada poucos segundos; se expirar, peça de novo.', _imagem: { data: qr.split(',')[1], mimeType: 'image/png' } } : {}) };
    }
    case 'historico':
      return db.raw.prepare('SELECT created_at AS quando, kind AS tipo, phone AS destino, status, error AS erro, substr(message, 1, 120) AS texto FROM send_log WHERE user_id = ? ORDER BY id DESC LIMIT ?')
        .all(uid, Math.min(Number(a.limite) || 50, 300));
    // ---- Funções nativas do WhatsApp ----
    case 'listar_canais': return (await waClient(uid).action('channels', {})).map((c) => ({ id: c.id, nome: c.name, seguidores: c.followers, papel: c.role || 'seguidor' }));
    case 'listar_enquetes': {
      const g = a.grupo ? await targetOf(uid, { grupo: a.grupo }).catch(() => ({ target: a.grupo })) : null;
      return nativo.list(uid, { chat: g?.target, limit: Math.min(Number(a.limite) || 30, 200) });
    }
    case 'resultado_enquete': return nativo.result(uid, a.enquete || a.programado);
    case 'ranking_quiz': {
      const g = await targetOf(uid, { grupo: a.grupo });
      const r = nativo.ranking(uid, g.target, { from: a.de, to: a.ate, limit: Math.min(Number(a.limite) || 10, 50) });
      if (a.enviar) {
        if (!r.ranking.length) throw new Error('Ninguém respondeu os quizzes nesse período: nada enviado');
        const from = await engine.pickSender(uid, g.target);
        if (!from) throw new Error('Nenhum WhatsApp de envio conectado participa deste grupo');
        await from.client.sendMessage({ chatId: g.target, template: nativo.rankingText(r, a.titulo) });
        store.event(uid, 'ok', `Ranking do quiz enviado para ${g.targetName} pela IA.`);
      }
      return { grupo: g.targetName, ...r, enviado: !!a.enviar };
    }
    case 'mensagem_enviada': {
      const p = posts.get(uid, Number(a.programado));
      if (!p || p.status !== 'sent') throw new Error('Programado não encontrado ou ainda não enviado');
      if (!p.wa_ids.length) throw new Error('Este envio é de antes desta função (não guardei as mensagens) ou foi para rede social');
      if (p.target === 'st:status' && a.acao !== 'apagar') throw new Error('No Status só dá para apagar');
      const chat = p.target === 'st:status' ? 'status@broadcast' : p.target.replace(/^nl:/, '');
      const pick = a.parte ? p.wa_ids[Number(a.parte) - 1] : (a.acao === 'editar' ? p.wa_ids.find((m) => m.kind === 'texto') : p.wa_ids[0]);
      if (!pick && !(a.acao === 'apagar' && !a.parte)) throw new Error('Essa parte do envio não existe');
      const c = numeros.client(uid, p.numero || '1');
      if (a.acao === 'editar') {
        if (pick.kind !== 'texto') throw new Error('Só dá para editar mensagem de texto');
        if (!String(a.texto || '').trim()) throw new Error('Informe o novo "texto"');
        await c.action('edit', { chat, id: pick.id, text: a.texto });
      } else if (a.acao === 'apagar') {
        for (const m of a.parte ? [pick] : p.wa_ids) await c.action('revoke', { chat, id: m.id });
      } else if (a.acao === 'reagir') await c.action('react', { chat, id: pick.id, emoji: a.emoji || '' });
      else await c.action('pin', { chat, id: pick.id, days: a.acao === 'desafixar' ? 0 : nativo.PIN[a.duracao || '24h'] });
      store.event(uid, 'info', `Mensagem do programado #${p.id}: ${a.acao} (pela IA).`);
      return { ok: true, acao: a.acao };
    }
    case 'contato_whatsapp': {
      const phone = require('./phone').normalizePhone(a.telefone);
      if (!phone) throw new Error('Telefone inválido');
      const c = waClient(uid);
      if (a.acao === 'salvar') await c.action('contact_save', { phone, name: a.nome || store.contactByPhone(uid, phone)?.name || '' });
      else if (a.acao === 'remover') await c.action('contact_remove', { phone });
      else await c.action('block', { phone, on: a.acao === 'bloquear' });
      store.event(uid, 'info', `WhatsApp: ${a.acao} +${phone} (pela IA).`);
      return { ok: true, telefone: phone, acao: a.acao };
    }
    case 'conversa_whatsapp': {
      const t = await targetOf(uid, a);
      if (!t.target) throw new Error('Informe "grupo" ou "para"');
      const chat = t.target.includes('@') ? t.target : `${t.target}@s.whatsapp.net`;
      const [action, on] = { arquivar: ['archive', true], desarquivar: ['archive', false], fixar: ['pin', true], desafixar: ['pin', false], silenciar: ['mute', true], reativar_som: ['mute', false], marcar_lida: ['read', true], marcar_nao_lida: ['read', false] }[a.acao] || [];
      if (!action) throw new Error('acao inválida');
      await waClient(uid).action('chat', { chat, action, on, hours: a.horas });
      return { ok: true, conversa: t.targetName || t.target, acao: a.acao };
    }
    case 'etiquetas_whatsapp': {
      const c = waClient(uid);
      const labels = await c.action('labels', {}).catch((err) => { throw new Error(`Etiquetas só existem no WhatsApp Business (${err.message})`); });
      if (a.acao === 'listar') return labels.map((l) => ({ id: l.id, nome: l.name, conversas: l.chats }));
      if (a.acao === 'criar') { if (!a.nome) throw new Error('Informe o "nome"'); return { criada: (await c.action('label_create', { name: a.nome })).id, nome: a.nome }; }
      const ref = String(a.etiqueta || '').trim().toLowerCase();
      const l = labels.find((x) => x.id === ref || x.name.toLowerCase() === ref);
      if (!l) throw new Error(`Não achei a etiqueta "${a.etiqueta}"`);
      const t = await targetOf(uid, a);
      if (!t.target) throw new Error('Informe "grupo" ou "para"');
      await c.action('label_chat', { chat: t.target.includes('@') ? t.target : `${t.target}@s.whatsapp.net`, label: l.id, on: a.acao === 'marcar' });
      return { ok: true, etiqueta: l.name, conversa: t.targetName || t.target };
    }
    case 'atendimento_ajustes': {
      const ch = {};
      if (a.ligado !== undefined) ch.on = a.ligado;
      if (a.whatsapp !== undefined) ch.slot = a.whatsapp;
      if (a.whatsapps !== undefined) ch.slots = a.whatsapps;
      if (a.avisar !== undefined) ch.owner = a.avisar;
      if (a.horario !== undefined) ch.hours = a.horario;
      if (a.empresa !== undefined) ch.company = a.empresa ? findBrand(uid, a.empresa).id : '';
      if (a.saudacao !== undefined) ch.greeting = a.saudacao;
      if (a.chave_ia !== undefined) ch.key = a.chave_ia;
      if (a.modelo !== undefined) ch.model = a.modelo;
      if (Object.keys(ch).length) { atend.saveConfig(uid, ch); store.event(uid, 'info', 'Ajustes do atendimento mudados pela IA.'); }
      const c = atend.config(uid);
      return { ligado: c.on, whatsapp: c.slot, whatsapps: c.slots, avisar: c.owner || null, horario: c.hours, empresa: c.company ? studio.brand(uid, c.company).name : null, chave_ia: c.hasKey ? 'configurada' : 'falta', modelo: c.model, produtos_ativos: atend.products(uid).length, conectado: wa.get(`${uid}-${c.slot}`).state === 'ready' };
    }
    case 'listar_produtos': {
      const b = a.marca ? findBrand(uid, a.marca) : null;
      return atend.products(uid, { all: !!a.todos }).filter((p) => !b || p.brand_id === b.id).map(atend.productView);
    }
    case 'salvar_produto': {
      const p = atend.saveProduct(uid, a, (ref) => findBrand(uid, ref).id);
      store.event(uid, 'info', `Atendimento: produto "${p.name}" salvo pela IA.`);
      return atend.productView(p);
    }
    case 'direct_automatico': {
      const auto = require('./auto');
      if (a.contas_ia) auto.escolherContas(uid, a.contas_ia);
      return a.regra ? auto.salvarRegra(uid, a.regra) : auto.ver(uid);
    }
    case 'apagar_produto': return { apagado: atend.removeProduct(uid, Number(a.id)) };
    case 'testar_atendimento': return atend.simulate(uid, a.mensagem, { productId: a.produto, campanha: a.campanha, nome: a.nome, vars: a.variaveis, historico: (a.historico || []).map((h) => ({ role: h.quem === 'ia' ? 'assistant' : 'user', content: h.texto })) });
    case 'conversas_atendimento': {
      const list = atend.listConvs(uid, { status: a.situacao === 'todas' ? null : a.situacao, limit: Math.min(Number(a.limite) || 50, 300) });
      return { numeros: atend.stats(uid, a.dias_numeros || 30), conversas: list.map((c) => ({ id: c.id, nome: c.name, telefone: c.phone, produto: c.product, com: c.human ? 'equipe' : 'ia', motivo: c.human ? c.reason : undefined, lead: !!c.lead, ultima: c.last_text && `${c.last_role}: ${c.last_text.slice(0, 160)}`, quando: c.last_at })) };
    }
    case 'ver_conversa': {
      const c = convOf(uid, a);
      return { id: c.id, nome: c.name, telefone: c.phone, produto: c.product_id ? atend.product(uid, c.product_id)?.name : null, com: c.status === 'humano' && (!c.human_until || c.human_until > Date.now()) ? 'equipe' : 'ia', mensagens: atend.history(c.id, 200).map((m) => ({ quem: m.role, texto: m.text, quando: m.at })) };
    }
    case 'responder_conversa': {
      const c = await atend.humanReply(uid, convOf(uid, a).id, a.texto);
      return { ok: true, conversa: c.id, com: 'equipe' };
    }
    case 'situacao_conversa': {
      const c = atend.setStatus(uid, convOf(uid, a).id, a.para === 'equipe' ? 'humano' : 'ia', { reason: a.motivo });
      return { ok: true, conversa: c.id, com: a.para };
    }
    case 'listar_conversas_whatsapp': {
      const key = String(numeros.key(uid, a.whatsapp || '1'));
      const groups = wa.get(key).state === 'ready' ? await wa.get(key).listGroups().catch(() => null) : null;
      return conversas.chats(key, { search: a.busca || '', groups, limit: Math.min(Number(a.limite) || 50, 300) })
        .map((c) => ({ conversa: c.chat, nome: c.name, grupo: c.group, telefone: c.phone || undefined, ultima: `${c.last_me ? 'eu: ' : ''}${c.last_body || c.last_type}`.slice(0, 160), quando: new Date(c.ts * 1000).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }), nao_lidas: c.unread || 0 }));
    }
    case 'ver_mensagens_whatsapp': {
      const key = String(numeros.key(uid, a.whatsapp || '1'));
      const t = a.grupo && /@g\.us$/.test(a.grupo) ? { target: a.grupo } : await targetOf(uid, a);
      if (!t.target) throw new Error('Informe "grupo" ou "para"');
      const chat = t.target.includes('@') ? t.target : `${t.target}@s.whatsapp.net`;
      return conversas.messages(key, chat, { limit: Math.min(Number(a.limite) || 40, 200) })
        .map((m) => ({ de: m.from_me ? 'eu' : m.name || m.sender || 'contato', tipo: m.type, texto: m.body, quando: new Date(m.ts * 1000).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) }));
    }
    case 'enviar_mensagem_whatsapp': {
      const t = await targetOf(uid, a);
      if (!t.target) throw new Error('Informe "grupo" ou "para"');
      const from = a.whatsapp ? { slot: a.whatsapp, client: waNumero(uid, a.whatsapp) } : await engine.pickSender(uid, t.target);
      if (!from) throw new Error('Nenhum WhatsApp de envio conectado participa deste grupo');
      const c = from.client;
      const files = (await mediaIds(uid, a.midias)).map((id) => { const m = media.get(uid, id); return { path: media.fullPath(uid, m), kind: m.kind, mime: m.mime, name: m.name }; });
      const isGroup = t.target.endsWith('@g.us');
      const r = await c.sendMessage({ chatId: isGroup ? t.target : undefined, phone: isGroup ? undefined : t.target, template: a.texto || '', files });
      store.event(uid, 'info', `Mensagem enviada pelo ${numeros.LABEL[from.slot]} para ${t.targetName || t.target} (pela IA).`);
      return { ok: true, mensagens: r.ids.length };
    }
    case 'criar_grupo': {
      const phones = (a.telefones || []).map((t) => require('./phone').normalizePhone(t)).filter(Boolean);
      const r = await waNumero(uid, a.whatsapp).action('group_create', { name: a.nome, members: phones, description: a.descricao });
      store.event(uid, 'ok', `Grupo "${a.nome}" criado pelo ${numeros.LABEL[a.whatsapp || '1']} (pela IA).`);
      return { id: r.id, nome: r.name || a.nome, participantes: phones.length };
    }
    case 'configurar_grupo': {
      const g = await targetOf(uid, { grupo: a.grupo });
      const c = waClient(uid);
      const x = nativo.parseExtras({ acao_grupo: Object.fromEntries(['fechar', 'travar', 'nome', 'descricao', 'mensagens_temporarias'].filter((k) => a[k] !== undefined).map((k) => [k, a[k]])) }, { group: true });
      if (!x && !a.foto) throw new Error('Diga o que mudar');
      const feito = [];
      if (x?.group) {
        const gr = x.group;
        if (gr.name) { await c.action('group_subject', { chat: g.target, name: gr.name }); feito.push('nome'); }
        if (gr.description !== undefined) { await c.action('group_description', { chat: g.target, description: gr.description }); feito.push('descrição'); }
        if (gr.closed !== undefined || gr.locked !== undefined || gr.ephemeral !== undefined) { await c.action('group_settings', { chat: g.target, closed: gr.closed, locked: gr.locked, ephemeral: gr.ephemeral }); feito.push('ajustes'); }
      }
      if (a.foto) { const m = findMedia(uid, a.foto); await c.action('group_picture', { chat: g.target, path: media.fullPath(uid, m) }); feito.push('foto'); }
      store.event(uid, 'info', `Grupo ${g.targetName}: ${feito.join(', ')} mudado(s) pela IA.`);
      return { grupo: g.targetName, mudou: feito };
    }
    case 'convite_grupo': {
      const g = await targetOf(uid, { grupo: a.grupo });
      return { grupo: g.targetName, link: (await waClient(uid).action('group_invite', { chat: g.target, reset: !!a.novo_link })).link };
    }
    case 'entrar_grupos': {
      const entradas = require('./entradas');
      const novos = a.grupos?.length ? entradas.adicionar(uid, a.whatsapp, a.grupos) : undefined;
      if (a.acao) entradas.mudar(uid, a.acao);
      return { novos, ...entradas.resumo(uid) };
    }
    case 'pedidos_grupo': {
      const g = await targetOf(uid, { grupo: a.grupo });
      const list = await waClient(uid).action('group_requests', { chat: g.target });
      return list.map((r) => ({ telefone: r.phone || undefined, nome: (r.phone && store.contactByPhone(uid, r.phone)?.name) || undefined, id: r.jid }));
    }
    case 'membros_grupo': {
      const c = waNumero(uid, a.whatsapp);
      const g = /@g\.us$/.test(a.grupo) && (a.whatsapp || '1') !== '1' ? { target: a.grupo, targetName: a.grupo } : await targetOf(uid, { grupo: a.grupo });
      const action = { adicionar: 'add', remover: 'remove', promover: 'promote', rebaixar: 'demote', aprovar: 'approve', recusar: 'reject' }[a.acao];
      if (!action) throw new Error('acao inválida');
      const who = (a.telefones || []).map((t) => require('./phone').normalizePhone(t)).filter(Boolean);
      if (!who.length) throw new Error('Informe telefones com DDD');
      if (who.length > 50) throw new Error('No máximo 50 de cada vez');
      const out = [];
      for (let i = 0; i < who.length; i += 5) {
        if (i) await new Promise((r) => setTimeout(r, 5000));
        out.push(...(await c.action('group_members', { chat: g.target, action, members: who.slice(i, i + 5) }, 90000)).result);
      }
      store.event(uid, 'info', `Grupo ${g.targetName}: ${a.acao} ${who.length} pessoa(s) pela IA.`);
      return { grupo: g.targetName, resultado: out };
    }
    case 'listar_grupos': {
      const g = a.whatsapp ? await waNumero(uid, a.whatsapp).listGroups() : await groupsOf(uid);
      if (!g) throw new Error('O WhatsApp de envio não está conectado');
      return g;
    }
    case 'email_status': { const e = outreach.emailOut(uid); return { chave_colada: e.hasKey, remetente: e.fromEmail, nome_remetente: e.fromName, responder_para: e.replyTo, por_minuto: e.perMinute }; }
    case 'enviar_email_teste': return outreach.sendTestEmail(uid, a.para, outreach.emailSettings(uid).base_url || social.getApp(uid).base_url, a.campanha, a.variaveis);
    case 'adicionar_emails': return outreach.addEmails(uid, { text: a.texto, contatos: a.contatos, tags: a.etiquetas });
    case 'sincronizar_conversas': return outreach.syncConversations(uid, CANAL_ID[a.canal], a.conta);
    case 'publico_canal': return outreach.people(uid, { channel: CANAL_ID[a.canal], q: a.busca, tag: a.etiqueta, limit: a.limite || 200 });
    case 'listar_campanhas_canal': return outreach.campaigns(uid, CANAL_ID[a.canal]);
    case 'criar_campanha_canal': {
      const channel = CANAL_ID[a.canal];
      const c = outreach.createCampaign(uid, { channel, name: a.nome, subject: a.assunto, body: a.texto, account: a.conta, perDay: a.por_dia, mediaId: a.midia ? findMedia(uid, a.midia).id : null });
      outreach.setSchedule(uid, c.id, { startAt: a.comecar_em, hours: a.horario });
      let r = outreach.campaignOut(uid, outreach.getCampaign(uid, c.id));
      if (a.pessoas?.length) { const pub = outreach.addPeople(uid, c.id, a.pessoas); r = { ...outreach.campaignOut(uid, outreach.getCampaign(uid, c.id)), publico: pub }; }
      if (a.etiquetas?.length || a.todos) r = outreach.addAudience(uid, c.id, { tags: a.etiquetas, all: a.todos }).campanha;
      if (a.ativar) { const envio = await outreach.startCampaign(uid, c.id); r = { ...outreach.campaignOut(uid, outreach.getCampaign(uid, c.id)), envio }; }
      store.event(uid, 'info', `Campanha de ${outreach.CHANNELS[channel]} "${c.nome}" criada pela IA.`);
      return r;
    }
    case 'editar_campanha_canal': outreach.setSchedule(uid, a.id, { startAt: a.comecar_em, hours: a.horario }); return outreach.updateCampaign(uid, a.id, { name: a.nome, subject: a.assunto, body: a.texto, perDay: a.por_dia, mediaId: a.midia !== undefined ? (a.midia ? findMedia(uid, a.midia).id : null) : undefined });
    case 'publico_campanha_canal': return a.pessoas?.length ? outreach.addPeople(uid, a.id, a.pessoas) : outreach.addAudience(uid, a.id, { tags: a.etiquetas, all: a.todos });
    case 'status_campanha_canal': return a.status === 'active' ? outreach.startCampaign(uid, a.id) : outreach.setStatus(uid, a.id, a.status);
    case 'ver_campanha_canal': { const c = outreach.getCampaign(uid, a.id); if (!c) throw new Error('Campanha não encontrada'); return { ...outreach.campaignOut(uid, c), pessoas: outreach.campaignItems(uid, c.id, { status: a.status, limit: 200 }) }; }
    case 'apagar_campanha_canal': return { apagada: outreach.removeCampaign(uid, a.id) };
    case 'metricas_conta': return a.rede === 'facebook' ? insights.fbPage(uid, a.conta, a.dias) : insights.igAccount(uid, a.conta, a.dias);
    case 'metricas_posts': return insights.posts(uid, { ...a, ordenar: a.ordenar === 'recentes' ? undefined : a.ordenar });
    case 'melhores_conteudos': return insights.best(uid, a);
    case 'comentarios': return insights.comments(uid, a);
    case 'perfis_instagram': return insights.profiles(uid, a);
    case 'responder_comentario': {
      const r = await insights.replyComment(uid, a);
      store.event(uid, 'info', `Comentário respondido pela IA no ${a.rede === 'facebook' ? 'Facebook' : 'Instagram'}.`);
      return r;
    }
    case 'contas_anuncio': return insights.adAccounts(uid);
    case 'campanhas_anuncio': return insights.adCampaigns(uid, a);
    case 'metricas_anuncios': return insights.adInsights(uid, a);
    case 'perfil_instagram': return insights.publicProfile(uid, a);
    case 'parceiros': return trafego.parceiros(uid, a);
    case 'vendas': return trafego.resumo(uid, a);
    case 'configurar_vendas': return trafego.configurar(uid, a);
    case 'pixels_anuncio': return trafego.pixels(uid, a);
    case 'criar_pixel': { const r = await trafego.criarPixel(uid, a); store.event(uid, 'info', `Pixel "${a.nome}" criado pela IA.`); return r; }
    case 'buscar_cidade_anuncio': return trafego.buscarCidade(uid, a);
    case 'criar_campanha_anuncio': {
      const m = a.post_instagram ? null : findMedia(uid, a.midia);
      const r = await trafego.criarCampanha(uid, { ...a, midia: m });
      store.event(uid, 'info', `Campanha de anúncio "${a.nome}" criada PAUSADA pela IA (${a.orcamento_diario}/dia).`);
      return r;
    }
    case 'ativar_campanha_anuncio': {
      const r = await trafego.statusCampanha(uid, a);
      store.event(uid, 'info', `Campanha de anúncio ${r.campanha} ${r.status === 'ACTIVE' ? 'ativada' : 'pausada'} pela IA.`);
      return r;
    }
    case 'alterar_anuncio': {
      if (a.orcamento_diario != null) trafego.confereTeto(uid, a.orcamento_diario);
      const r = await insights.adUpdate(uid, a);
      store.event(uid, 'info', `Anúncio ${a.id} alterado pela IA${a.status ? ` (${a.status === 'PAUSED' ? 'pausado' : 'ativado'})` : ''}${a.orcamento_diario != null ? ` · orçamento diário ${a.orcamento_diario}` : ''}.`);
      return r;
    }
    case 'listar_redes': {
      const list = social.accounts(uid).map((x) => ({ rede: x.network, conta: x.username ? '@' + x.username : x.name, pagina: x.name }));
      if (!list.length) throw new Error('Nenhuma rede conectada. O usuário conecta em Ajustes > Instagram e Facebook, na tela.');
      return list;
    }
    case 'foto_perfil_pagina':
    case 'capa_pagina': {
      const r = await social.setPageImage(uid, a.pagina, media.findByRef(uid, a.midia), name === 'capa_pagina' ? 'capa' : 'perfil');
      store.event(uid, 'ok', `${name === 'capa_pagina' ? 'Capa' : 'Foto de perfil'} da Página ${r.pagina} trocada pela IA.`);
      return r;
    }
    case 'guia_formato': return FORMAT_GUIDE;

    case 'listar_midias': {
      const q = String(a.busca || '').toLowerCase();
      const use = media.usage(uid);
      const pasta = a.pasta === undefined ? null : media.cleanFolder(a.pasta).toLowerCase();
      return media.list(uid).filter((m) => (!q || m.name.toLowerCase().includes(q)) && (!a.tipo || m.kind === a.tipo) && (pasta === null || m.folder.toLowerCase() === pasta)).slice(0, 300)
        .map((m) => ({ ...media.out(m), usada_em: (use.get(m.id) || []).map((p) => ({ id: p.id, quando: p.send_at, destino: p.target, status: p.status })) }));
    }
    case 'subir_midia_por_link':
    case 'subir_midia_base64': {
      let m;
      if (name === 'subir_midia_por_link') m = await media.addFromUrl(uid, a.url, a.nome);
      else {
        const buf = Buffer.from(String(a.base64 || '').replace(/^data:[^,]*,/, ''), 'base64');
        if (buf.length > 8 * 1024 * 1024) throw new Error('Arquivo maior que 8 MB: use subir_midia_por_link ou a API POST /api/media (campo folder para a pasta)');
        m = media.addBuffer(uid, a.nome, buf);
      }
      if (a.pasta) media.move(uid, [m.id], a.pasta);
      return media.out(media.get(uid, m.id));
    }
    case 'listar_marcas': return studio.brands(uid).map((b) => ({ id: b.id, nome: b.name, pasta_das_pecas: b.folder, acervo: b.assets.map((m) => ({ id: m.id, nome: m.name, papel: m.role })) }));
    case 'ver_marca': { const b = findBrand(uid, a.marca); return { id: b.id, guia: studio.guideText(uid, b) }; }
    case 'salvar_marca': { const b = studio.saveBrand(uid, { id: a.id, name: a.nome, about: a.sobre, voice: a.tom_de_voz, colors: a.cores, rules: a.nunca_fazer }); return { id: b.id, nome: b.name }; }
    case 'acervo_marca': {
      const b = findBrand(uid, a.marca);
      const ids = (a.midias || []).map((r) => findMedia(uid, r).id);
      if (!a.remover && (a.url || a.base64)) {
        let m;
        if (a.url) m = await media.addFromUrl(uid, a.url, a.nome);
        else {
          if (!a.nome) throw new Error('Mande nome com a extensão (ex.: logo.png) junto do base64');
          const buf = Buffer.from(String(a.base64).replace(/^data:[^,]*,/, ''), 'base64');
          if (buf.length > 8 * 1024 * 1024) throw new Error('Arquivo maior que 8 MB: use url ou a API POST /api/media');
          m = media.addBuffer(uid, a.nome, buf);
        }
        media.move(uid, [m.id], `Acervo - ${b.name}`);
        ids.push(m.id);
      }
      if (!ids.length) throw new Error('Mande midias, url ou base64 + nome');
      if (a.remover) return { removidas: ids.reduce((n, id) => n + studio.removeAsset(uid, b.id, id).removed, 0) };
      return { adicionadas: studio.addAssets(uid, b.id, ids, a.papel, a.nota).adicionadas };
    }
    case 'uso_agentes': {
      const c = await studio.credsOut(uid);
      return { conectado: { claude: c.claude.ok, codex: c.codex.ok }, instalado: c.installed, ...(c.owner ? await studio.usage(uid, true) : { aviso: 'Só a conta dona do ZapFuse usa o Estúdio' }) };
    }
    case 'apagar_marca': return studio.removeBrand(uid, findBrand(uid, a.marca).id);
    case 'listar_modelos': return arte.modelos(uid);
    case 'guia_arte': return fs.readFileSync(path.join(__dirname, '..', 'docs', 'arte-em-camadas.md'), 'utf8');
    case 'criar_arte': {
      const b = findBrand(uid, a.marca);
      let doc = a.arte !== undefined ? docOf(a.arte) : a.modelo ? arte.modelo(uid, b.id, a.modelo) : null;
      if (!doc) throw new Error('Mande "arte" (o JSON zapfuse-arte) ou "modelo" (listar_modelos)');
      if (a.mudancas) doc = applyChanges(doc, a.mudancas);
      const r = await arte.save(uid, { brand: b.id, nome: a.nome, arte: resolveFiles(uid, b.id, doc) });
      studio.notePiece(uid, b.id, `Arte em camadas "${r.nome}" pronta. Ela abriu no editor: mude textos, cores e posições à vontade.`, [r.midia.id]);
      return artOut(uid, r);
    }
    case 'ver_arte': {
      const r = arte.get(uid, a.id);
      return { ...(await artOut(uid, r, a.pagina)), arte: r.arte, proximo_passo: undefined };
    }
    case 'editar_arte': {
      const cur = arte.get(uid, a.id);
      if (a.arte === undefined && !a.mudancas && a.nome === undefined) throw new Error('Mande arte, mudancas ou nome');
      let doc = a.arte !== undefined ? docOf(a.arte) : cur.arte;
      if (a.mudancas) doc = applyChanges(doc, a.mudancas);
      const r = await arte.save(uid, { id: cur.id, nome: a.nome, arte: resolveFiles(uid, cur.marca, doc) });
      studio.notePiece(uid, r.marca, `Arte "${r.nome}" atualizada.`, [r.midia.id]);
      return artOut(uid, r);
    }
    case 'exportar_arte': return (await arte.exportMedia(uid, a.id, a.formato || 'png')).map((m) => fileOut(uid, m));
    case 'listar_artes': return arte.list(uid, a.marca ? findBrand(uid, a.marca).id : null).map((x) => ({ id: x.id, nome: x.nome, marca: x.marca, atualizada: x.atualizada, link: `/#estudio/arte-${x.id}`, midia: x.midia && { id: x.midia.id, nome: x.midia.name } }));
    case 'apagar_arte': return arte.remove(uid, a.id);
    case 'remover_fundo': {
      const m = a.arquivo ? studio.workFile(uid, findBrand(uid, a.marca).id, a.arquivo) : findMedia(uid, a.midia);
      return fileOut(uid, await arte.removeBg(uid, m.id));
    }
    case 'estudio_entrar': {
      if (a.agente === 'claude') {
        if (a.codigo) { await studio.claudeLoginCode(uid, a.codigo); return { conectado: true }; }
        const r = await studio.claudeLoginStart(uid);
        return { link: r.url, proximo_passo: 'Peça ao usuário para abrir o link, entrar na conta Claude, clicar em Autorizar e te passar o código; depois chame estudio_entrar com agente=claude e codigo (vale por alguns minutos).' };
      }
      const r = await studio.codexLogin(uid);
      return { link: r.url, codigo: r.code, proximo_passo: 'Peça ao usuário para abrir o link, entrar no ChatGPT e digitar o código. Se a página não pedir código, a conta precisa da "autorização por código de dispositivo" (ChatGPT > Configurações > Segurança). Depois confira com uso_agentes.' };
    }
    case 'estudio_sair': return a.agente === 'claude' ? studio.claudeLogout(uid) : studio.codexLogout(uid);
    case 'estudio_voz': {
      if (a.motor === undefined && a.chave === undefined && a.voz === undefined && !a.apagar_chave) { if (!studio.isOwner(uid)) throw new Error('Só a conta dona do ZapFuse usa o Estúdio'); return studio.voiceOut(uid); }
      if (a.chave && user.keyName === studio.AGENT_KEY_NAME) throw new Error('A chave da ElevenLabs é cadastrada pelo usuário, não pelos agentes');
      return studio.setVoice(uid, { motor: a.motor, chave: a.chave, apagarChave: a.apagar_chave, voz: a.voz });
    }
    case 'estudio_modelos': return studio.models(uid);
    case 'estudio_conversas': return studio.chats(uid, a.marca ? findBrand(uid, a.marca).id : null).map(chatOut);
    case 'estudio_pedir': {
      if (user.keyName === studio.AGENT_KEY_NAME) throw new Error('Os agentes do Estúdio não abrem conversas no próprio Estúdio');
      let id = a.conversa;
      if (!id) id = studio.createChat(uid, findBrand(uid, a.marca).id, a.agente || 'claude', a.modelo).id;
      else if (a.modelo !== undefined) studio.setChatModel(uid, id, a.modelo);
      await studio.sendMessage(uid, id, { text: a.texto, mediaIds: (a.midias || []).map((r) => findMedia(uid, r).id) });
      return { conversa: id, trabalhando: true, proximo_passo: 'Acompanhe com estudio_mensagens (a cada 20-30 s).' };
    }
    case 'estudio_mensagens': {
      const r = studio.messages(uid, a.conversa, a.depois);
      return { conversa: chatOut(r.chat), mensagens: r.messages.map((m) => ({ id: m.id, quem: m.role, texto: m.text, pecas: m.media.length ? m.media.map((x) => ({ id: x.id, nome: x.name, tipo: x.kind })) : undefined })) };
    }
    case 'estudio_parar': return studio.stop(uid, a.conversa);
    case 'estudio_apagar_conversa': return studio.removeChat(uid, a.conversa);
    case 'listar_pastas': return media.folders(uid).map((f) => ({ pasta: f.name, arquivos: f.count, tamanho: f.size }));
    case 'mover_midias': return media.move(uid, (a.midias || []).map((r) => findMedia(uid, r).id), a.pasta);
    case 'renomear_pasta': return media.renameFolder(uid, a.pasta, a.nome);
    case 'renomear_midia': return media.out(media.rename(uid, findMedia(uid, a.midia).id, a.nome));
    case 'apagar_midia': return { apagada: media.remove(uid, findMedia(uid, a.midia).id) };

    case 'agendar_lote': {
      const { simular, ...data } = a;
      const r = await posts.importBatch(uid, data, { groups: await groupsOf(uid).catch(() => null), channels: await channelsOf(uid, data), dryRun: !!simular });
      if (r.created && !r.dryRun) store.event(uid, 'info', `Lote "${r.batch}": ${r.created} envio(s) programado(s) pela IA.`);
      return r;
    }
    case 'listar_programados':
      return posts.list(uid, { status: a.status || 'pending', batch: a.lote, from: a.de, to: a.ate, net: { whatsapp: 'wa', instagram: 'ig', facebook: 'fb' }[a.rede], limit: 300 })
        .map((p) => ({ id: p.id, lote: p.batch, quando: p.send_at, destino: p.target_name || p.target, formato: p.format || undefined, texto: p.text, midias: p.media.map((m) => m.name), enquete: poll.view(p.poll), opcoes: nativo.view(p.extras), mensagens: p.wa_ids.length || undefined, status: p.status, erro: p.error, link: p.link || undefined }));
    case 'listar_lotes': return posts.batches(uid);
    case 'cancelar_programados': {
      const n = posts.cancel(uid, { ids: (a.ids || []).map(Number), batch: a.lote });
      if (n) store.event(uid, 'info', `${n} envio(s) programado(s) cancelado(s) pela IA.`);
      return { cancelados: n };
    }
    case 'postar_agora': {
      const pad = (n) => String(n).padStart(2, '0');
      const d = new Date(Date.now() + 2 * 60000); // 2 min à frente: o motor não pega o mesmo post enquanto ele é publicado aqui
      const envio = { ...a, quando: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}` };
      const r = await posts.importBatch(uid, { lote: 'Postado agora', envios: [envio] }, { groups: await groupsOf(uid).catch(() => null), channels: await channelsOf(uid, { envios: [envio] }) });
      if (!r.ok) throw new Error(r.errors.join(' | '));
      const out = [];
      for (const id of r.ids) {
        // Se não saiu agora, cancela: "postar agora" não deve sair sozinho mais tarde.
        try { await engine.runPostNow(uid, id); } catch (err) { posts.cancel(uid, { ids: [id] }); out.push({ id, ok: false, erro: err.message }); continue; }
        const p = posts.list(uid, { status: 'sent', limit: 50 }).find((x) => x.id === id);
        out.push({ id, ok: true, destino: p?.target_name, link: p?.link || undefined });
      }
      return out;
    }
    case 'editar_programado': {
      const p = posts.update(uid, Number(a.id), { texto: a.texto, quando: a.quando, midias: a.midias, enquete: a.enquete, ...posts.pickExtras(a) });
      return { id: p.id, quando: p.send_at, destino: p.target_name, texto: p.text, midias: p.media.map((m) => m.name), enquete: poll.view(p.poll), opcoes: nativo.view(p.extras) };
    }
    case 'ver_pagina': return social.pageInfo(uid, a.pagina);
    case 'editar_info_pagina': {
      const r = await social.updatePageInfo(uid, a.pagina, a);
      store.event(uid, 'ok', `Informações da Página ${r.nome} alteradas pela IA.`);
      return r;
    }
    case 'enviar_programado_agora': await engine.runPostNow(uid, Number(a.id)); return { enviado: true };
    case 'reprogramar': {
      if (!posts.parseWhen(a.quando)) throw new Error('"quando" inválido');
      return { alterado: posts.retry(uid, Number(a.id), a.quando) };
    }

    case 'listar_recorrentes': return store.listSchedules(uid).map((s) => scheduleView(uid, s));
    case 'criar_recorrente': {
      const t = await targetOf(uid, a);
      if (!t.target) throw new Error('Informe "grupo" ou "para"');
      const s = store.saveSchedule(uid, null, { name: a.nome, target: t.target, targetName: t.targetName, time: a.horario, days: parseDays(a.dias) || '0123456', mode: a.modo, active: a.ativo !== false });
      for (const c of a.conteudos || []) store.addScheduleItem(uid, s.id, { text: c.texto, mediaId: c.midia ? findMedia(uid, c.midia).id : null, poll: poll.toJson(poll.parsePoll(c.enquete)), extras: nativo.toJson(nativo.parseExtras(posts.pickExtras(c), { group: t.target.endsWith('@g.us') })) });
      return scheduleView(uid, store.getSchedule(uid, s.id));
    }
    case 'editar_recorrente': {
      const t = await targetOf(uid, a);
      const s = store.saveSchedule(uid, Number(a.id), { name: a.nome, target: t.target, targetName: t.targetName, time: a.horario, days: parseDays(a.dias), mode: a.modo, active: a.ativo });
      return scheduleView(uid, s);
    }
    case 'adicionar_conteudos_recorrente': {
      const s = store.getSchedule(uid, Number(a.id));
      if (!s) throw new Error('Recorrente não encontrado');
      for (const c of a.conteudos || []) {
        const p = poll.parsePoll(c.enquete);
        const x = nativo.parseExtras(posts.pickExtras(c), { group: s.target.endsWith('@g.us') });
        if (!String(c.texto || '').trim() && !c.midia && !p && !nativo.sendsSomething(x)) throw new Error('Cada conteúdo precisa de texto, mídia, enquete ou outra coisa para enviar');
        store.addScheduleItem(uid, s.id, { text: c.texto, mediaId: c.midia ? findMedia(uid, c.midia).id : null, poll: poll.toJson(p), extras: nativo.toJson(x) });
      }
      return scheduleView(uid, store.getSchedule(uid, s.id));
    }
    case 'apagar_recorrente': return { apagado: store.deleteSchedule(uid, Number(a.id)) };
    case 'recorrente_agora': {
      if (a.pular_hoje) { engine.skipScheduleToday(uid, Number(a.id)); return { pulado_hoje: true }; }
      await engine.runScheduleNow(uid, Number(a.id), { advance: !!a.adiantar });
      return { enviado: true };
    }

    case 'listar_campanhas': return store.listCampaigns(uid).map((c) => campaignView(uid, c));
    case 'ver_campanha': {
      const c = store.getCampaign(uid, Number(a.id));
      if (!c) throw new Error('Campanha não encontrada');
      const fila = store.listItems(uid, c.id, 'pending').slice(0, 30).map((i) => ({ nome: i.name, telefone: i.phone }));
      return { ...campaignView(uid, c), primeiros_da_fila: fila };
    }
    case 'criar_campanha': {
      const c = store.createCampaign(uid, { name: a.nome, text: a.texto || '', imageFirst: !!a.midia_primeiro, mediaIds: await mediaIds(uid, a.midias), extras: nativo.toJson(nativo.parseExtras(posts.pickExtras(a), { group: false })) });
      store.setSequence(uid, c.id, sequence(uid, a));
      const pub = audience(uid, c.id, a);
      if (a.ativar) {
        if (!store.getCampaign(uid, c.id).pending) throw new Error('Campanha criada, mas sem ninguém na fila: não ativei');
        store.updateCampaign(uid, c.id, { status: 'active' });
      }
      store.event(uid, 'info', `Campanha "${c.name}" criada pela IA.`);
      return { ...campaignView(uid, store.getCampaign(uid, c.id)), publico: pub, envio: a.ativar ? engine.diagnose(uid) : undefined, aviso: a.ativar ? undefined : 'Campanha pausada. Para começar: iniciar_envios com campanhas=[id].' };
    }
    case 'editar_campanha': {
      const fields = { name: a.nome, text: a.texto, imageFirst: a.midia_primeiro };
      if (a.midias !== undefined) fields.mediaIds = await mediaIds(uid, a.midias);
      const changed = posts.pickExtras(a);
      if (Object.keys(changed).length) {
        const merged = { ...nativo.view(store.getCampaign(uid, Number(a.id))?.extras), ...changed };
        for (const k of Object.keys(merged)) if (merged[k] === null) delete merged[k];
        fields.extras = nativo.toJson(nativo.parseExtras(merged, { group: false }));
      }
      store.setSequence(uid, Number(a.id), sequence(uid, a));
      return campaignView(uid, store.updateCampaign(uid, Number(a.id), fields));
    }
    case 'publico_campanha': return audience(uid, Number(a.id), a);
    case 'status_campanha': {
      const c = store.getCampaign(uid, Number(a.id));
      if (!c) throw new Error('Campanha não encontrada');
      if (a.status === 'active' && !c.text.trim() && !c.image && !c.media_ids) throw new Error('A campanha não tem texto nem mídia');
      if (a.status === 'active' && !c.pending) throw new Error('A campanha não tem ninguém na fila');
      const view = campaignView(uid, store.updateCampaign(uid, c.id, { status: a.status }));
      return a.status === 'active' ? { ...view, envio: engine.diagnose(uid) } : view;
    }
    case 'apagar_campanha': return { apagada: store.deleteCampaign(uid, Number(a.id)) };

    case 'listar_contatos': {
      const f = { ...(a.filtro || {}), ...(a.busca && { busca: a.busca }), ...(a.etiqueta && { etiqueta: a.etiqueta }), ...(a.situacao && { situacao: a.situacao }) };
      const list = store.filterContacts(uid, f);
      return { total: list.length, contatos: list.slice(0, Math.min(Number(a.limite) || 200, 5000))
        .map((c) => ({ id: c.id, nome: c.name, telefone: c.phone, etiquetas: c.tags, saiu: !!c.opted_out, sem_whatsapp: !!c.no_whatsapp, respondeu_em: c.replied_at, ultimo_envio: c.last_sent_at, entrou_em: c.created_at })) };
    }
    case 'fila_campanha': return store.listItems(uid, Number(a.id), a.status).slice(0, Math.min(Number(a.limite) || 200, 2000))
      .map((i) => ({ item_id: i.id, contato_id: i.contact_id, nome: i.name, telefone: i.phone, status: i.status, enviar_em: i.send_on || undefined, variaveis: i.vars ? JSON.parse(i.vars) : undefined, erro: i.error || undefined, enviado_em: i.sent_at || undefined, respondeu_em: i.replied_at || undefined }));
    case 'remover_da_campanha': {
      const cids = new Set(a.filtro ? store.filterContacts(uid, a.filtro).map((c) => c.id) : contactIdsFrom(uid, a));
      const items = store.listItems(uid, Number(a.id)).filter((i) => cids.has(i.contact_id)).map((i) => i.id);
      return { removidos: store.removeItems(uid, Number(a.id), items) };
    }
    case 'voltar_para_fila': {
      const ids = a.todos ? [] : store.listItems(uid, Number(a.id), 'failed').map((i) => i.id);
      return { voltaram: store.resetItems(uid, Number(a.id), ids, !!a.todos) };
    }
    case 'enviar_da_campanha_agora': return { item: await engine.sendItemNow(uid, Number(a.item)) };
    case 'editar_conteudo_recorrente': {
      const changed = posts.pickExtras(a);
      let extras;
      if (Object.keys(changed).length) {
        const cur = store.getScheduleItem(uid, Number(a.conteudo));
        if (!cur) throw new Error('Conteúdo não encontrado');
        const merged = { ...nativo.view(cur.extras), ...changed };
        for (const k of Object.keys(merged)) if (merged[k] === null) delete merged[k];
        extras = nativo.toJson(nativo.parseExtras(merged));
      }
      return store.updateScheduleItem(uid, Number(a.conteudo), { text: a.texto, used: a.ja_usado, poll: a.enquete === undefined ? undefined : poll.toJson(poll.parsePoll(a.enquete)), extras });
    }
    case 'apagar_conteudo_recorrente': return { apagado: !!store.deleteScheduleItem(uid, Number(a.conteudo)) };
    case 'parar_verificacao': return checker.stop(uid);
    case 'limpar_verificacao': {
      const cols = { com_whatsapp: ['valid'], sem_whatsapp: ['invalid'], todos: ['valid', 'invalid', 'pending'] }[a.quais] || [];
      return { removidos: cols.reduce((n, st) => n + checker.clear(uid, st), 0) };
    }
    case 'atualizar_contas_redes': return social.refreshAccounts(uid);
    case 'apagar_publico_canal': return { apagados: outreach.removePeople(uid, a.ids || []) };
    case 'listar_etiquetas': return store.allTags(uid).map((t) => ({ etiqueta: t.tag, contatos: t.n }));
    case 'renomear_etiqueta': return { contatos_alterados: store.renameTag(uid, a.etiqueta, a.nome) };
    case 'extrair_contatos': {
      const c = wa.get(uid);
      if (c.state !== 'ready') throw new Error('O WhatsApp de envio não está conectado');
      const source = { grupos: 'groups', conversas: 'chats', agenda: 'contacts' }[a.fonte];
      let groupIds = [];
      if (source === 'groups') {
        const all = await c.listGroups();
        const miss = [];
        for (const ref of a.grupos || []) {
          const r = norm(ref);
          const g = all.find((x) => x.id === ref) || all.find((x) => norm(x.name) === r) || (all.filter((x) => norm(x.name).includes(r)).length === 1 ? all.find((x) => norm(x.name).includes(r)) : null);
          if (g) groupIds.push(g.id); else miss.push(ref);
        }
        if (miss.length) throw new Error(`Grupo(s) não encontrado(s) ou com nome repetido: ${miss.join(', ')}. Use o id de listar_grupos.`);
      }
      const tags = store.parseTags(a.etiquetas);
      const job = c.startExtraction({ source, groupIds }, (contacts) => {
        const { added, existing } = db.addContacts(uid, contacts);
        if (source === 'chats') store.markWarm(uid, contacts.map((x) => x.phone));
        const ids = contacts.map((x) => store.contactByPhone(uid, x.phone)?.id).filter(Boolean);
        if (tags.length) store.updateContactTags(uid, ids, tags, []);
        let campanha;
        if (a.campanha) campanha = store.addToCampaign(uid, Number(a.campanha), ids, { requeue: false });
        store.event(uid, 'info', `Extração pela IA: ${contacts.length} contato(s) (${added} novos)${tags.length ? `, etiquetas ${tags.join(', ')}` : ''}.`);
        return { added, existing, total: contacts.length, campanha };
      });
      for (let i = 0; i < 60 && job.state === 'running'; i++) await new Promise((r) => setTimeout(r, 1000));
      return extractionOut(c.getExtraction());
    }
    case 'status_extracao': return extractionOut(wa.get(uid).getExtraction()) || { estado: 'nenhuma extração ainda' };
    case 'buscar_nomes_contatos': {
      const ids = a.filtro ? store.filterContacts(uid, a.filtro).filter((c) => !c.name).map((c) => c.id) : null;
      if (ids && !ids.length) return { encontrados: 0, aviso: 'Ninguém sem nome nesse filtro' };
      return checker.fillContactNames(uid, ids);
    }
    case 'importar_ja_enviados': {
      const items = db.sentPhones(uid);
      const { added } = db.addContacts(uid, items);
      const tags = store.parseTags(a.etiquetas);
      if (tags.length) store.updateContactTags(uid, items.map((c) => store.contactByPhone(uid, c.phone)?.id).filter(Boolean), tags, []);
      return { total: items.length, novos: added };
    }
    case 'adicionar_contatos': {
      const lines = [...(a.contatos || []).map((c) => `${c.nome || ''} ${c.telefone}`), ...String(a.texto || '').split(/\r?\n/)].join('\n');
      const { valid, invalid } = parseList(lines);
      const r = db.addContacts(uid, valid);
      const tags = store.parseTags(a.etiquetas);
      if (tags.length) store.updateContactTags(uid, valid.map((c) => store.contactByPhone(uid, c.phone)?.id).filter(Boolean), tags, []);
      return { novos: r.added, ja_existiam: r.existing, invalidos: invalid };
    }
    case 'editar_contato': {
      const id = a.id || contactIdsFrom(uid, { telefones: [a.telefone] })[0];
      if (!id) throw new Error('Contato não encontrado');
      store.updateContact(uid, Number(id), { name: a.nome, tags: a.etiquetas, optedOut: a.saiu_da_lista });
      if (a.saiu_da_lista) store.closeBlockedItems(uid);
      return { ok: true };
    }
    case 'etiquetar_contatos': {
      const ids = a.filtro ? store.filterContacts(uid, a.filtro).map((c) => c.id) : contactIdsFrom(uid, a);
      if (!ids.length) throw new Error('Nenhum contato encontrado (informe telefones, ids ou um filtro)');
      return { contatos: ids.length, alterados: store.updateContactTags(uid, ids, store.parseTags(a.adicionar), store.parseTags(a.remover)) };
    }
    case 'apagar_contatos': {
      if (a.filtro) {
        const ids = store.filterContacts(uid, a.filtro).map((c) => c.id);
        if (!a.confirmar) return { seriam_apagados: ids.length, aviso: 'Nada foi apagado. Confirme com o usuário e chame de novo com confirmar=true.' };
        return { apagados: store.deleteContacts(uid, ids) };
      }
      return { apagados: store.deleteContacts(uid, contactIdsFrom(uid, a)) };
    }

    case 'ver_ajustes': {
      const { warmupDay, strikes, lastRestrictedDay, nums, ...cfg } = store.getConfig(uid);
      return cfg;
    }
    case 'alterar_ajustes': {
      const input = {};
      const map = { limite_diario: 'dailyLimit', intervalo_minimo_s: 'minGap', aquecimento: 'warmup', limite_aquecimento: 'warmupLevel', aumento_por_dia: 'warmupStep', dias_descanso: 'cooldownDays', palavras_saida: 'optoutWords' };
      for (const [k, v] of Object.entries(map)) if (a[k] !== undefined) input[v] = a[k];
      if (a.dias !== undefined) input.days = parseDays(a.dias);
      if (a.periodos) input.windows = a.periodos.map((p) => ({ start: p.inicio, end: p.fim, share: p.parte }));
      const cfg = store.saveConfig(uid, store.sanitizeConfig(input, store.getConfig(uid)));
      store.event(uid, 'info', 'Ajustes do envio automático alterados pela IA.');
      const { warmupDay, strikes, lastRestrictedDay, nums, ...out } = cfg;
      return out;
    }
    case 'ver_ritmo': return ritmo.overview(uid);
    case 'configurar_ritmo': {
      const r = ritmo.configure(uid, a);
      store.event(uid, 'info', `Ritmo Inteligente ajustado pela IA: hoje até ${r.hoje.limite}; próximos dias ${r.proximos_dias.slice(0, 4).map((d) => d.limite).join(', ')}.`);
      return r;
    }
    case 'iniciar_envios': {
      const out = {};
      if (a.campanhas?.length || !a.campanhas_canal?.length) out.whatsapp = await engine.startSending(uid, a.campanhas || []);
      if (a.campanhas_canal?.length) out.canais = [];
      for (const id of a.campanhas_canal || []) out.canais.push(await outreach.startCampaign(uid, id));
      return out;
    }
    case 'andamento_campanha': return !a.canal || a.canal === 'whatsapp' ? engine.progress(uid, a.id) : outreach.progress(uid, a.id);
    case 'diagnostico_envios': return { whatsapp: engine.diagnose(uid), ...(a.campanha_canal ? { canal: outreach.diagnose(uid, a.campanha_canal) } : {}) };
    case 'envio_automatico': {
      const cfg = store.getConfig(uid);
      cfg.autoOn = !!a.ligado;
      store.saveConfig(uid, cfg);
      engine.state(uid).nextAt = null;
      store.event(uid, 'info', `Envio automático de campanhas ${cfg.autoOn ? 'ligado' : 'desligado'} pela IA.`);
      return engine.dashboard(uid);
    }
    case 'retomar_envios': {
      store.saveConfig(uid, store.sanitizeConfig({ clearPause: true }, store.getConfig(uid)));
      return { ok: true };
    }

    case 'verificar_numeros': {
      let r = {};
      if (a.texto) {
        const { valid, invalid } = parseList(a.texto);
        r = { ...checker.enqueue(uid, valid.map((c) => ({ phone: c.phone, name: c.name }))), invalidos: invalid };
      }
      if (a.contatos_nao_verificados) r.contatos = checker.enqueueContacts(uid);
      if (a.iniciar !== false) r.verificacao = checker.start(uid);
      return r;
    }
    case 'status_verificacao': {
      const items = checker.list(uid);
      const pick = (s) => items.filter((i) => i.status === s).map((i) => ({ nome: i.name || i.contact_name || i.wa_name, telefone: i.phone }));
      return { andamento: checker.getJob(uid), na_fila: pick('pending').length, com_whatsapp: pick('valid'), sem_whatsapp: pick('invalid') };
    }
    case 'salvar_verificados': return checker.saveAsContacts(uid, [], a.etiquetas);
    default: throw Object.assign(new Error(`Ferramenta desconhecida: ${name}`), { rpc: -32602 });
  }
}

async function handleMessage(user, msg) {
  const { id, method, params } = msg || {};
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
  if (!msg || msg.jsonrpc !== '2.0' || typeof method !== 'string') return fail(-32600, 'Requisição inválida');
  if (id === undefined) return null; // notificação (ex.: notifications/initialized)
  switch (method) {
    case 'initialize':
      return reply({
        protocolVersion: VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'zapfuse', version: '2.0.0' },
        instructions: INSTRUCTIONS,
      });
    case 'ping': return reply({});
    case 'tools/list': return reply({ tools: TOOLS });
    case 'tools/call': {
      try {
        const out = await callTool(user, params?.name, params?.arguments || {});
        const img = out?._imagem; // prévia da arte: o agente "vê" o resultado
        if (img) delete out._imagem;
        return reply({ content: [{ type: 'text', text: typeof out === 'string' ? out : JSON.stringify(out, null, 2) }, ...(img ? [{ type: 'image', ...img }] : [])] });
      } catch (err) {
        if (err.rpc) return fail(err.rpc, err.message);
        return reply({ content: [{ type: 'text', text: 'Erro: ' + err.message }], isError: true });
      }
    }
    default: return fail(-32601, `Método não suportado: ${method}`);
  }
}

async function handle(req, res) {
  const body = req.body;
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handleMessage(req.user, m)))).filter(Boolean);
    return out.length ? res.json(out) : res.status(202).end();
  }
  const out = await handleMessage(req.user, body);
  return out ? res.json(out) : res.status(202).end();
}

module.exports = { handle, TOOLS, callTool, parseDays };
