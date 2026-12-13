# ZapFuse: plano de produto
> Gerado em 13/12/2026 a partir da auditoria FUSE e de pesquisa de mercado. Commit: o código foi lido na cópia mantida por `git subtree` em `fuse-control/services/campanhas` (fuse-control 522770b, 12/12/2026) e conferido contra a main do zapfuselink (2b627c9, 11/12/2026): os mesmos arquivos de `src/`, `public/` e `motor/`, e o fuse-control tem a mais só `src/sso.js`, `public/fuse.css` e `public/fuse.js`. Para implementar com o Claude Code: comece pela seção 9.

Este arquivo é para morar em `docs/produto/PLANO-DE-PRODUTO.md` do repositório `zapfuselink` (e uma cópia em `fuse-control/docs/produto/campanhas.md`, se o Charles quiser). **Caminhos de arquivo:** no zapfuselink os arquivos estão na raiz (`src/`, `motor/`, `public/`); no fuse-control estão em `services/campanhas/`. Escrevo os caminhos sem o prefixo.

---

## 1. Resumo em uma página

**O que é.** O ZapFuse é um sistema de comunicação pelo WhatsApp "com ritmo": poucas mensagens por dia, espalhadas em horário comercial, com aquecimento do número, descanso entre envios para a mesma pessoa, pausa automática quando o WhatsApp barra, e saída da lista quando a pessoa responde "sair". Cresceu muito além disso: agenda conteúdos para grupos (ex.: questões às 8h e respostas às 20h), publica e mede Instagram e Facebook pela API oficial da Meta, tem caixa de entrada, atendimento automático com IA, enquetes e quiz, verificação de números, campanhas por e-mail (VeloMail), Direct e Messenger, um estúdio de marcas com artes em camadas e vídeos (Remotion), agentes Claude Code e Codex na VPS e um servidor MCP com cerca de 140 ferramentas. O WhatsApp roda num motor próprio em Rust (sobre a biblioteca `whatsapp-rust`), sem navegador e **sem a API oficial do WhatsApp**.

**Para quem.** Produtores de conteúdo com grupos de WhatsApp (cursos, concursos, comunidades), pequenos negócios que vendem pelo WhatsApp e Instagram, e agências que cuidam dessas contas.

**Por que alguém pagaria.** 82% dos pequenos negócios brasileiros vendem pelo WhatsApp (Sebrae, abril de 2026) e 75% das empresas apontam o WhatsApp como o melhor canal de primeiro contato (RD Station, Panorama 2026). O ZapFuse junta agendamento de conteúdo, campanhas com proteção do número, redes sociais e IA num lugar só, em português, com uma IA (MCP) que opera tudo.

**Estado atual em uma frase.** Funcional e rico, mas o domínio `fuselink.com.br` expirou em 01/12/2026, o app original foi desligado em 11/12/2026 e vive agora como módulo **Campanhas** dentro do Fuse Control (só o dono entra, via SSO), sem testes na main, sem cobrança e com um risco de política da Meta que impede vendê-lo como está.

**Nota da matriz:** 33/100 (classe C, "inicial"; testes 0/18, arquitetura e documentação 0/12, ajuste de -5 pelo domínio expirado).

**Recomendação: reposicionar em duas frentes.**
1. **Agora:** o motor não oficial continua **dentro do Fuse Control** (módulo Campanhas), para uso da própria FUSE e como serviço gerenciado da agência para clientes com consentimento dos contatos. Nada de venda em autoatendimento com o motor não oficial.
2. **Depois (Fase 2 em diante):** um produto separado, vendido em autoatendimento, construído só sobre APIs oficiais (Instagram e Facebook pela Graph API, que já existe no código; WhatsApp pela Cloud API oficial para campanhas e atendimento com opt-in; e-mail pelo VeloMail), com o Estúdio de IA e o MCP como diferenciais. Nome novo sugerido: **Cadenzap** (`cadenzap.com.br` e `cadenzap.com` livres em 13/12/2026). Não renovar `fuselink.com.br`.

**Três próximos passos.**
1. Proteger o repositório `zapfuselink`: desligar os workflows de deploy (um push hoje tenta publicar o app desligado) e marcar o README como "migrado para fuse-control/services/campanhas" (tarefa 1).
2. No Fuse Control, enviar os 12 testes do módulo e corrigir a documentação do módulo (tarefas 2 e 3).
3. Decisões do Charles: aprovar o nome e o domínio da versão oficial, abrir a conta Meta Business e a Cloud API, e decidir o preço do serviço gerenciado (seção 11).

---

## 2. Nome, marca e domínio

**Situação.** O app respondia em `zap.fuselink.com.br`. O domínio `fuselink.com.br` expirou em 01/12/2026. Na consulta de 13/12/2026 ele aparece como **não disponível** (provavelmente ainda no período em que o antigo titular pode renovar; inferido). "FuseLink" não descreve o produto; não recomendo renovar.

**O nome "ZapFuse" combina?** Em parte. "Zap" é como o brasileiro chama o WhatsApp e comunica bem o canal; "Fuse" amarra à agência. Mas o produto já é mais que WhatsApp (Instagram, Facebook, e-mail, IA). Risco: a Meta protege a marca WhatsApp; "zap" é gíria e muitas empresas brasileiras usam (Z-API, por exemplo), mas o Charles deve consultar um advogado de marcas e fazer busca no INPI antes de registrar qualquer nome com "zap" (inferido, não é parecer jurídico).

**Nomes conferidos em 13/12/2026 (ferramenta da Hostinger, operação de leitura `domains_availability_check`):**

| Nome | .com.br | .com | Comentário |
|---|---|---|---|
| **Cadenzap** (recomendado) | livre | livre | "Cadência" + "zap": fala do ritmo inteligente, que é o coração do produto e o que o separa do disparo em massa |
| Pautazap | livre | livre | "Pauta" de conteúdo: forte para o agendamento de grupos e redes |
| Ritmozap | livre | livre | Mesmo conceito de ritmo, mais direto |
| ZapFuse | livre | ocupado | Mantém o nome atual e a ligação com a FUSE; o MCP já se chama `zapfuse` |
| FuseZap | livre | ocupado | Variante da marca da agência |
| Cadencio | livre | ocupado | Sem "zap": evita o risco de marca e serve se o produto crescer além do WhatsApp |
| FuseLink (atual) | não disponível | ocupado | Expirado em 01/12/2026; não renovar |

**Recomendação.** Para a versão comercial oficial: **Cadenzap** (registrar `.com.br` e `.com` juntos, ambos livres). Se o advogado desaconselhar "zap": **Cadencio** (`.com.br` livre). Para o módulo interno: manter "Campanhas" dentro do Fuse Control.

---

## 3. O que o produto faz hoje

### 3.1 Conexão com o WhatsApp

| Funcionalidade | Evidência |
|---|---|
| Motor próprio em Rust, um processo por número, conversa por linhas JSON (QR, envio, checagem) | `motor/src/main.rs`, `src/whatsapp.js` |
| Funções nativas extras: editar, apagar, reagir, fixar, eventos, Status, Canais, administração de grupos | `motor/src/extra.rs`, `src/nativo.js` |
| Até 4 WhatsApps por conta: principal, dois extras de envio e um verificador que só confere | `src/numeros.js`, `src/checker.js` |
| Sessão salva, envios continuam com a página fechada | `README.md` (do módulo), `src/engine.js` |

### 3.2 Campanhas com proteção do número

| Funcionalidade | Evidência |
|---|---|
| Campanhas com nome, texto, imagem, ordem e lista (por etiqueta, números colados ou aba Contatos); prévia em forma de celular | `src/store.js`, `public/app.js`, `README.md` seção Campanhas |
| Variáveis `{nome}`, `{nome_completo}`, `{periodo}` (Bom dia, Boa tarde, Boa noite em horário de Brasília) | `src/template.js` |
| Limite por dia dividido em períodos, intervalo mínimo com sorteio, dias permitidos | `src/engine.js`, `src/ritmo.js` |
| Aquecimento por número (começa com 5 e sobe 5 por dia bom), descanso de 7 dias por pessoa, prioridade para quem já conversou | `src/engine.js`, `README.md` seção "Como o envio automático decide" |
| Reação a erros: sem WhatsApp, código 463 (pausa até o dia seguinte e corta o limite), falha passageira, 3 falhas seguidas, desconexão | `src/engine.js` |
| Ritmo Inteligente: plano por data, aumento máximo seguro por dia, teto de 200, nível reduzido por 3 dias depois de bloqueio | `src/ritmo.js` |
| Opt-out por palavra ("sair", "parar", "stop"... lista editável) e link público de descadastro | `src/store.js` linhas 22 e 115, rota `/u/:token` em `src/server.js` linha 63, `src/outreach.js` |

### 3.3 Agendamentos e conteúdo para grupos

| Funcionalidade | Evidência |
|---|---|
| Recorrentes por grupo ou pessoa, nos dias escolhidos, com conteúdos em ordem, em rodízio ou fixos; cadastro em lote com `---` | `src/store.js`, `README.md` seção Agendamentos |
| Programados por data com mídias (foto, vídeo, áudio, documento até 100 MB) e biblioteca de mídia em pastas | `src/posts.js`, `src/media.js` (`MAX_BYTES`) |
| Importação de lote JSON validado inteiro antes de gravar | `src/posts.js`, `public/exemplo-lote.json`, `public/guia.html`, `src/guide.js` |
| Enquetes e quiz com resultado e ranking | `src/poll.js`, ferramentas `resultado_enquete` e `ranking_quiz` em `src/mcp.js` |

### 3.4 Redes sociais e outros canais

| Funcionalidade | Evidência |
|---|---|
| Instagram e Facebook pela Graph API oficial com o app da Meta do próprio usuário: posts, stories, reels, programados | `src/social.js` |
| Métricas de Instagram, Facebook e anúncios (Graph API v23), melhores conteúdos por formato, dia e hora; alterar anúncio com confirmação | `src/insights.js`, ferramentas `metricas_*`, `melhores_conteudos`, `alterar_anuncio` em `src/mcp.js` |
| Comentários: listar e responder | ferramentas `comentarios`, `responder_comentario` em `src/mcp.js` |
| Campanhas por e-mail (VeloMail), Instagram Direct e Messenger (regra das 24 horas da Meta respeitada) | `src/outreach.js` |

### 3.5 Relacionamento e IA

| Funcionalidade | Evidência |
|---|---|
| Caixa de entrada estilo WhatsApp (pessoas e grupos) | `src/conversas.js`, tabelas `wa_chats` e `wa_msgs` |
| Atendimento automático com IA usando só a base de conhecimento (marcas e produtos com preço, pagamento, links), passa para humano e para quando o dono responde pelo celular | `src/atendimento.js` (usa a IA da FusAI: variáveis `ATEND_FUSAI_KEY`, `FUSAI_API_KEY`, `FUSAI_MODEL`) |
| Contatos com etiquetas, situação, extração de grupos, conversas e agenda, importação de quem já recebeu | `src/store.js`, ferramentas `extrair_contatos`, `importar_ja_enviados` em `src/mcp.js` |
| Verificação de números devagar (2,5 a 6 s por número) sem enviar mensagem | `src/checker.js` |
| Estúdio: marcas com acervo (logo, identidade, referências), artes em camadas editáveis (Fabric) desenhadas no servidor igual ao editor, 10 modelos prontos, remoção de fundo | `src/studio.js`, `src/arte.js`, `public/arte.js`, `public/modelos/*.json`, `scripts/sem-fundo.py`, `docs/arte-em-camadas.md` |
| Vídeos de anúncio com Remotion, narração em português, legendas e trilha | `studio-video/` (`package.json` com `remotion` 4.0.539, `SKILL.md`, `scripts/narrar.py`, `scripts/trilha.py`) |
| Agentes Claude Code e Codex rodando na VPS na pasta de cada marca, com o MCP do ZapFuse | `src/studio.js` linhas 1 a 3 e 93 a 94 |
| Chaves de API (`zf_...`, só o hash no banco) e servidor MCP por HTTP com 141 ferramentas | `src/apikeys.js`, `src/mcp.js` (contagem de `{ name: '...'` em 13/12/2026) |

### 3.6 Contas, segurança e publicação

| Funcionalidade | Evidência |
|---|---|
| Cadastro e login próprios (scrypt), limite de tentativas, sessão por cookie, Google opcional; cadastro aberto por padrão (`ALLOW_REGISTRATION` diferente de `false`) | `src/auth.js` linhas 10 e 58 |
| Modo Fuse Control: com `CAMPANHAS_SSO_SECRET`, só entra quem vem do painel com `X-Fuse-Auth` assinado; todos como usuário "admin" | `src/auth.js` linhas 114 a 125, `src/sso.js` |
| Tudo filtrado por `user_id` | `src/store.js` linha 2 |
| Imagens no GHCR (base Chromium, dependências, motor Rust, app) e deploy por SSH; workflows de diagnóstico, rollback por pull, apagar lote de contatos e sondar métricas da Meta | `.github/workflows/*.yml`, `docker/*.Dockerfile`, `scripts/vps-deploy.sh` |
| 35 tabelas SQLite (usuários, contatos, campanhas, envios, redes, estúdio, atendimento, verificação) | `src/db.js` e `CREATE TABLE` espalhados em `src/*.js` |

---

## 4. O que falta ou está quebrado

| # | Problema | Evidência | Gravidade |
|---|---|---|---|
| Z1 | **Risco de política da Meta.** O motor fala com o WhatsApp sem a API oficial. Os Termos do WhatsApp proíbem "uso não pessoal" sem autorização, envio de "mensagens em massa, mensagens automáticas, discagem automática" e criar ou oferecer a terceiros software que funcione substancialmente como os serviços deles. Vender isso em autoatendimento expõe a FUSE e os clientes a banimento de números e a disputa com a Meta. | https://www.whatsapp.com/legal/terms-of-service ; `motor/src/main.rs` linha 1 | Crítica para venda |
| Z2 | A API oficial de grupos da Meta só permite grupos de até 8 participantes e exige Conta Comercial Oficial. O caso de uso "conteúdo diário em grupos grandes" não tem caminho oficial hoje. | https://developers.facebook.com/documentation/business-messaging/whatsapp/groups/ | Alta (define o escopo do produto oficial) |
| Z3 | Domínio expirado; app original desligado; o repositório público `zapfuselink` ainda tem workflow de deploy que roda a cada push na main. | ficha do inventário; `26-pilots/zapfuse/REGISTRO.md` | Alta |
| Z4 | Zero testes na main do zapfuselink e do módulo no fuse-control. 8 + 4 testes escritos no piloto (commits locais 1d26a9b no zapfuselink e 6537526 no fuse-control), não enviados. | `26-pilots/zapfuse/REGISTRO.md`, `26-pilots/fuse-control/REGISTRO.md` | Alta |
| Z5 | Sem cobrança, planos ou limites por conta (sinais `payments=0`); qualquer um se cadastra no modo sozinho. | `src/auth.js` linha 10; ficha | Alta para venda |
| Z6 | Sem organização ou equipe: cada usuário é uma ilha; no modo Fuse Control todos são "admin". Agência não consegue dar acesso a um cliente só à marca dele. | `src/auth.js`; `src/store.js` | Alta para venda |
| Z7 | Sem registro de consentimento (LGPD): de onde veio o contato, quando aceitou receber, base legal. Só existe a marcação de saída. | `src/store.js` coluna `opted_out` | Alta |
| Z8 | A extração de contatos de grupos e da agenda e a importação "de outra conta sua, com e-mail e senha dela" ajudam a mandar mensagem para quem não pediu, o que vai contra o próprio aviso do README ("não é para envio em massa") e contra a LGPD se não houver base legal. | `README.md` seção Contatos; ferramentas `extrair_contatos`, `importar_ja_enviados` | Alta |
| Z9 | Agentes Claude Code e Codex rodando na VPS por usuário: custo, isolamento entre clientes e termos de uso dessas ferramentas precisam de revisão antes de abrir para terceiros (inferido). | `src/studio.js` | Alta para venda |
| Z10 | Remotion exige licença de empresa para uso comercial acima de um certo porte (conferir os termos atuais no site do Remotion antes de vender vídeos gerados). | `studio-video/package.json` | Média |
| Z11 | Documentação desatualizada: `package.json` chama o pacote de `whatsapp-envio-manual` com descrição "Playwright"; a seção Estrutura do README diz que `whatsapp.js` é automação Playwright, mas é o motor Rust; compose ainda usa prefixo `para2026-`. | `package.json`, `README.md`, `docker-compose.vps.yml` | Baixa |
| Z12 | No fuse-control, `services/campanhas/.github/workflows/` são cópias inertes (o GitHub só lê workflows da raiz), o que confunde quem lê. | `services/campanhas/.github/workflows/` | Baixa |
| Z13 | Mídia até 100 MB por arquivo e até 60 arquivos por envio no disco da VPS; sem cota por usuário nem limpeza. | `src/media.js` (`MAX_BYTES`), `src/server.js` linha 613 | Média |
| Z14 | Arquivo `src/server.js` com 920 linhas e `src/mcp.js` com 1.103 linhas; difícil testar e revisar. | contagem de linhas | Média |
| Z15 | Atendimento com IA no WhatsApp: a política da Meta (desde 15/01/2026) proíbe assistentes de IA de uso geral na API oficial; bot de atendimento da própria empresa continua permitido. O atendimento do ZapFuse se encaixa no permitido, mas precisa ficar restrito à base de conhecimento do negócio. | https://techcrunch.com/2025/10/18/whatssapp-changes-its-terms-to-bar-general-purpose-chatbots-from-its-platform ; `src/atendimento.js` linha 2 | Média |

---

## 5. Pesquisa de mercado

### 5.1 Público e problema

- **Pequenos negócios que vendem pelo WhatsApp.** 82% dos MEIs e micro e pequenas empresas usam o WhatsApp para vender (Sebrae, Pulso dos Pequenos Negócios, 12ª edição, mais de 8.200 entrevistas entre fevereiro e março de 2026; reportagem de 16/04/2026).
- **Times de vendas.** 75% apontam o WhatsApp como o canal de maior sucesso no primeiro contato com um lead, 78% usam no dia a dia, e só 43% usam a API oficial (os outros 57% citam falta de entendimento, 37%; satisfação com o app comum, 26%; custo, 17%) (RD Station, Panorama de Marketing e Vendas 2026, 1.360 respostas).
- **Produtores de conteúdo com grupos** (cursos, concursos, comunidades): precisam publicar conteúdo diário em horário certo, com mídia e enquete, sem ficar no celular (inferido do caso de uso que o README cita: "questões às 8h e respostas às 20h").
- **O problema:** mandar mensagem no ritmo errado bane o número; agendar em grupos não existe no app comum; juntar WhatsApp, Instagram e Facebook exige três ferramentas.

### 5.2 Concorrentes

Preços vistos em 12 e 13/12/2026.

| Nome | País | O que faz | Preço público | Ponto forte | Ponto fraco | Fonte |
|---|---|---|---|---|---|---|
| WhatsApp Business Platform (Cloud API, Meta) | EUA | API oficial por mensagem | No Brasil: marketing R$ 0,3217, utilidade R$ 0,0350, autenticação R$ 0,0350, serviço R$ 0,0350 por mensagem (vigente desde 01/10/2026); 1.000 mensagens de serviço grátis por número por mês | Oficial, sem risco de banimento por uso da API | Caro para marketing; grupos só até 8 pessoas | https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing ; https://chatmaxima.com/whatsapp-api-pricing/brazil/ |
| Z-API | Brasil | API de WhatsApp por número próprio (QR), Instagram e Telegram | R$ 99,99 por canal/mês (até 9 canais); R$ 89,99 a partir de 10 | Simples, popular no Brasil | A página não diz se é oficial; é infraestrutura, não produto final | https://www.z-api.io/ |
| Evolution API | Brasil (código aberto) | API de WhatsApp auto-hospedada | Software grátis; VPS estimada em R$ 50 a 200/mês (artigo de 07/11/2026) | Grátis e com comunidade grande | Exige técnico; mesmo risco de política | https://cupomonline.com.br/melhores-api-whatsapp/ |
| Whapi Cloud | Internacional | API não oficial de WhatsApp | A partir de US$ 30 por canal/mês (artigo de 07/11/2026) | Mensagens ilimitadas | Não oficial | https://cupomonline.com.br/melhores-api-whatsapp/ |
| mLabs | Brasil | Agendamento e gestão de redes sociais para agências | Valores de plano não aparecem na página; adicional "Inbox + Automações e WhatsApp" a R$ 19,90 por perfil/mês no plano anual | Marca forte entre agências brasileiras | WhatsApp só como adicional | https://mlabs.com.br/planos |
| Canva (Pro e app no ChatGPT) | Austrália | Design de peças, com app dentro do ChatGPT | Pro R$ 35/mês; Pro+ R$ 49 por pessoa/mês | Padrão de mercado em design | Não envia nem agenda WhatsApp | https://www.canva.com/pt_br/precos/?countryCode=br ; https://openai.com/business/apps/canva/ |
| SendFlow | Brasil | Gestão de grupos de WhatsApp para lançamentos (vendido via Hotmart) | Não achei preço público | Conhecido no mercado de infoprodutos | Foco em lançamentos | https://hotmart.com/pt-br/marketplace/produtos/add-on-sendflow-pro/C97634385W |

### 5.3 Tamanho e tendências

- Uso: 82% dos pequenos negócios vendem pelo WhatsApp (Sebrae, 2026); 68% dos times de vendas usam o WhatsApp de forma ativa, contra 60% em 2023 (RD Station 2026).
- **Mudança de preço da Meta:** desde 01/07/2025 a cobrança é por mensagem entregue; desde 01/10/2026 mensagens de utilidade dentro da janela de 24 h passaram a ser cobradas e há 1.000 mensagens de serviço grátis por número; faturamento em reais pela Facebook Brasil em implantação, com migração obrigatória até 30/06/2027 (documentação oficial da Meta).
- **Regra de IA:** desde 15/01/2026 a API oficial não aceita assistentes de IA de uso geral; atendimento de uma empresa com IA continua permitido (TechCrunch, 18/10/2025).
- **MCP Apps** virou extensão oficial em 26/01/2026 com suporte em Claude e ChatGPT, o que valoriza o MCP do ZapFuse (blog oficial do MCP).
- Não achei número confiável do tamanho do mercado brasileiro de ferramentas de WhatsApp em reais.

### 5.4 O que faz o cliente pagar e o que reclama dos concorrentes

- **Paga por (inferido a partir das pesquisas citadas):** não perder o número, economizar tempo (36% citam ganho de tempo como principal benefício, RD Station 2026), responder mais rápido (36%), e ter tudo num lugar só.
- **Reclamações:** o principal motivo para não usar a API oficial é não entender como funciona (37%) e o custo (17%) (RD Station 2026). Isso abre espaço para um produto oficial que esconda a complexidade e mostre o custo da Meta antes de enviar.
- Avaliações de usuários dos concorrentes não foram levantadas nesta rodada.

### 5.5 Diferencial possível

1. **Ritmo Inteligente** (aquecimento, períodos, descanso, reação a bloqueios): raro de ver explicado e configurável; na versão oficial vira "controle de custo e de qualidade" (respeitar limites de qualidade do número na Meta).
2. **Conteúdo programado com lote JSON e IA**: a IA prepara a semana de conteúdo e o sistema publica em WhatsApp, Instagram e Facebook.
3. **Estúdio de artes em camadas** com logo original preservado, que a IA monta e o usuário edita.
4. **MCP com 141 ferramentas**: "opere seu marketing pelo Claude ou pelo ChatGPT".
5. **Tudo em português e pensado para o pequeno negócio brasileiro** (períodos "Bom dia, Boa tarde, Boa noite" em horário de Brasília, Pix no plano de cobrança).

---

## 6. Proposta de produto

**Posicionamento em uma frase (versão oficial, Cadenzap).** "Marketing de relacionamento no ritmo certo: WhatsApp oficial, Instagram e Facebook, com IA que cria e agenda por você."

**Cliente ideal.** Pequeno negócio ou criador brasileiro com 500 a 20.000 contatos que aceitaram receber mensagens, que já posta no Instagram e quer vender mais pelo WhatsApp sem arriscar o número; e agências que cuidam de 3 a 30 marcas assim.

**Proposta de valor.** Uma tela para planejar, criar (com IA e marca preservada), agendar, enviar, responder e medir, com custo da Meta visível antes de cada envio.

**Duas ofertas.**

| Oferta | Para quem | Como funciona | Preço sugerido (inferido) |
|---|---|---|---|
| Serviço gerenciado FUSE (módulo Campanhas no Fuse Control) | Clientes da agência com grupos e listas com consentimento | A FUSE opera, com o motor atual, números do cliente; contrato com termo de responsabilidade sobre consentimento e risco de bloqueio | A definir pelo Charles; referência de mercado: Z-API cobra R$ 99,99 por canal só pela API |
| Cadenzap (SaaS oficial) | Autoatendimento | Cloud API oficial para WhatsApp, Graph API para Instagram e Facebook, VeloMail para e-mail | Ver tabela abaixo |

**Planos do SaaS (sugestão).**

| Plano | Preço sugerido | Inclui | Lógica |
|---|---|---|---|
| Essencial | R$ 97/mês | 1 marca, 1 número WhatsApp oficial, Instagram e Facebook, 2.000 contatos, agendamentos ilimitados, Estúdio básico | Próximo do preço de um canal de API (Z-API R$ 99,99) e entregando o produto completo, não só a API |
| Pro | R$ 247/mês | 3 marcas, 3 números, atendimento com IA, Estúdio completo, MCP, 10.000 contatos | Soma aproximada de API + agendador + design que o cliente pagaria separado (inferido) |
| Agência | R$ 597/mês | 10 marcas, usuários por marca, relatórios em marca própria, 50.000 contatos | Para quem revende a gestão de redes |
| Mensagens Meta | Repasse ao custo | Marketing R$ 0,3217, utilidade R$ 0,0350 por mensagem (tabela vigente) | Transparência; margem só na assinatura |

Cobrança sugerida por Asaas (sem mensalidade; Pix R$ 1,99 por cobrança na tabela padrão; cartão R$ 0,49 + 2,99%; cópia da página de 27/10/2026).

**Canais de venda e aquisição (inferidos).** Conteúdo e vídeos "como mandar mensagem sem perder o número"; parceria com contadores e associações comerciais da região (Guarapuava e Paraná); clientes da própria agência; diretório de apps do ChatGPT e conectores do Claude (o MCP já existe); afiliados.

**Funil.** Página com calculadora de custo da Meta e demonstração do Estúdio; teste grátis de 14 dias sem cartão com número de teste da Cloud API; onboarding guiado (conectar Meta, importar contatos com origem e consentimento, criar a primeira arte, agendar a primeira semana); oferta do plano no dia 10.

---

## 7. Inventário completo de melhorias

Prioridade P0 a P3; esforço P (até 1 dia), M (2 a 5 dias), G (mais de 1 semana). Itens marcados (O) são da versão oficial (Cadenzap); (G) são do serviço gerenciado no Fuse Control; sem marca valem para ambos.

| ID | Área | Melhoria | Por que importa | Prio | Esforço | Critério de pronto |
|---|---|---|---|---|---|---|
| ZF-001 | infraestrutura | Desligar o deploy automático do repositório `zapfuselink` (gatilho só manual) e anunciar no README que o código vive em `fuse-control/services/campanhas` | Push hoje tenta publicar o app desligado (Z3) | P0 | P | `on: workflow_dispatch` apenas; README com aviso no topo |
| ZF-002 | infraestrutura | Arquivar o repositório `zapfuselink` no GitHub (somente leitura) ou torná-lo privado | Repositório público com o motor e o MCP; evita confusão sobre onde desenvolver | P1 | P | Repositório arquivado ou privado (decisão do Charles) |
| ZF-003 | qualidade | Enviar os 12 testes do módulo no fuse-control (piloto 6537526) | Módulo sem teste (Z4) | P0 | P | Job `test-campanhas` verde no fuse-control |
| ZF-004 | qualidade | Corrigir `package.json` (nome `fuse-campanhas`), README (motor Rust), compose (prefixo `para2026-`) | Documentação errada (Z11) | P1 | P | Textos coerentes com o código |
| ZF-005 | qualidade | Apagar `services/campanhas/.github/workflows/` no fuse-control ou mover o que ainda for útil para a raiz | Arquivos inertes (Z12) | P2 | P | Pasta removida; workflows úteis portados |
| ZF-006 | qualidade | `CLAUDE.md` do módulo com mapa dos arquivos, regras do motor e de envio | Claude Code precisa de mapa | P0 | P | Arquivo revisado pelo Charles |
| ZF-007 | qualidade | Separar `src/server.js` em rotas por área (`routes/contatos.js`, `routes/campanhas.js`...) | 920 linhas (Z14) | P2 | M | Nenhum arquivo de rotas acima de 300 linhas; testes passam |
| ZF-008 | qualidade | Separar `src/mcp.js` por grupo de ferramentas com registro único | 1.103 linhas (Z14) | P2 | M | Ferramentas em `mcp/*.js`; teste lista as 141 |
| ZF-009 | qualidade | Testes do motor de envio (`engine.js`, `ritmo.js`) com relógio falso: períodos, aquecimento, 463, descanso, opt-out | É o coração e o que protege o número | P0 | M | 20+ casos cobrindo as regras do README |
| ZF-010 | qualidade | Testes de contrato do motor Rust (linhas JSON) com processo falso | Mudança no motor quebra o Node em silêncio | P1 | M | Teste envia pedidos e confere formatos de resposta e eventos |
| ZF-011 | qualidade | Testes do lote JSON (validação total, nada gravado com erro) | Lote é a porta da IA | P1 | P | Casos válido, inválido parcial, mídia ausente |
| ZF-012 | qualidade | Testes do MCP: lista de ferramentas, chave inválida, isolamento entre usuários | 141 ferramentas sem teste | P1 | M | Teste por grupo de ferramentas com banco temporário |
| ZF-013 | LGPD | Registro de consentimento por contato: origem, data, texto aceito, base legal; importação exige escolher a origem | Prova de opt-in (Z7) | P0 | M | Nenhum contato entra sem origem; relatório por origem |
| ZF-014 | LGPD | Campanhas só para contatos com consentimento registrado (bloqueio configurável no gerenciado, obrigatório no oficial) | Evitar envio a quem não pediu (Z8) | P0 | M | Campanha recusa iniciar com contatos sem consentimento no modo estrito |
| ZF-015 | LGPD | Revisar `extrair_contatos` e `importar_ja_enviados`: marcar origem "grupo"/"agenda", desligados por padrão para campanhas | Extração de grupo não é consentimento (Z8) | P0 | P | Contatos extraídos ficam fora das campanhas até consentirem |
| ZF-016 | LGPD | Exportar e apagar dados de um contato a pedido (direitos do titular) | Exigência da LGPD | P1 | M | Ação "exportar" gera JSON; "apagar" remove contato, conversas e envios |
| ZF-017 | LGPD | Política de retenção: apagar mensagens e mídias após N meses (configurável) | Minimização | P2 | M | Rotina diária aplica a retenção |
| ZF-018 | LGPD | Política de privacidade e termos do serviço gerenciado e do SaaS | Contrato com o cliente | P1 | M | Documentos publicados e aceitos |
| ZF-019 | segurança | Revisar o Estúdio com agentes na VPS: isolamento por usuário (usuário do sistema, cota de disco, tempo máximo), desligado por padrão | Agente com acesso ao disco da VPS (Z9) | P1 | M | Cada marca roda com usuário próprio e limites; teste de fuga de pasta |
| ZF-020 | segurança | Cota de mídia por conta e limpeza de órfãos | Disco da VPS (Z13) | P1 | M | Cota configurável; upload acima da cota recusado |
| ZF-021 | segurança | Chaves de API com escopo (leitura, envio, administração) e expiração | MCP com poder total | P1 | M | Chave de leitura não agenda nem envia |
| ZF-022 | segurança | Trilha de auditoria de ações sensíveis (apagar contatos, iniciar campanha, alterar anúncio) | Prestação de contas | P2 | M | Tabela de auditoria e tela |
| ZF-023 | segurança | Cadastro fechado por padrão no modo sozinho (`ALLOW_REGISTRATION=false` como padrão) | Evitar contas de terceiros num servidor da FUSE | P1 | P | Padrão invertido; documentado |
| ZF-024 | segurança | Revisão de SSRF do download por link e dos links públicos `/pub/m/` (validade, assinatura) | Endpoints públicos | P2 | P | Testes de URL interna recusada e link vencido |
| ZF-025 | produto (G) | Uma conta por cliente no serviço gerenciado (hoje todos entram como "admin") | Separar dados dos clientes da agência (Z6) | P1 | M | Painel escolhe a conta do cliente ao abrir Campanhas; dados isolados |
| ZF-026 | produto (G) | Relatório mensal por cliente: envios, respostas, saídas, saúde do número, posts e métricas | O cliente vê o valor do serviço | P2 | M | PDF ou página por cliente no dia 1 |
| ZF-027 | produto (G) | Termo de responsabilidade do cliente sobre a origem dos contatos, guardado com data | Proteção jurídica da agência | P1 | P | Aceite registrado antes de ativar campanhas |
| ZF-028 | produto (O) | Provedor de WhatsApp plugável: interface `CanalWhatsApp` com duas implementações (motor atual e Cloud API) | Base da versão oficial | P1 | G | Mesmo fluxo de campanha funciona com as duas implementações em teste |
| ZF-029 | produto (O) | Integração com a Cloud API: cadastro do número (Embedded Signup), templates, webhooks de status e respostas | Envio oficial | P1 | G | Template aprovado enviado e status "entregue" e "lido" recebidos em homologação |
| ZF-030 | produto (O) | Gestão de templates (criar, enviar para aprovação, ver status, variáveis) | Marketing oficial exige templates | P1 | M | Tela e ferramentas MCP de templates |
| ZF-031 | produto (O) | Custo da Meta antes de enviar: categoria, quantidade, preço por mensagem do Brasil, total | Cliente teme custo (RD 2026: 17% citam custo) | P1 | M | Prévia mostra custo estimado com a tabela vigente |
| ZF-032 | produto (O) | Respeitar janela de 24 h, limite de qualidade e nível de envio do número na Meta no Ritmo Inteligente | Evitar restrição do número oficial | P1 | M | Ritmo lê a qualidade do número e reduz o limite quando cai |
| ZF-033 | produto (O) | Janela grátis de anúncios "Clique para WhatsApp" (7 dias) aproveitada no ritmo | Reduz custo do cliente | P3 | M | Contatos vindos de anúncio marcados e priorizados na janela |
| ZF-034 | produto (O) | Grupos oficiais (até 8 pessoas) para atendimento em grupo pequeno; deixar claro que grupos grandes não são suportados no oficial | Expectativa correta (Z2) | P2 | M | Recurso documentado e testado no oficial |
| ZF-035 | produto | Calendário editorial visual (semana e mês) com arrastar e soltar entre WhatsApp, Instagram e Facebook | O que o cliente procura num agendador | P1 | G | Calendário mostra todos os programados e permite reagendar |
| ZF-036 | produto | Aprovação de conteúdo pelo cliente (link de aprovação por post) | Agências precisam | P2 | M | Cliente aprova ou pede ajuste sem login de equipe |
| ZF-037 | produto | Biblioteca de modelos de campanha por segmento (varejo, clínica, curso) com textos em português | Primeiro valor rápido | P2 | M | 20 modelos prontos |
| ZF-038 | produto | Atendimento com IA restrito à base do negócio, com limite de assunto e passagem para humano registrada | Política da Meta (Z15) | P1 | M | Pergunta fora da base gera "vou chamar um atendente"; teste cobre |
| ZF-039 | produto | Caixa de entrada com atribuição a pessoas da equipe e etiquetas de conversa | Equipes de atendimento | P2 | G | Conversa atribuída aparece só para o responsável |
| ZF-040 | produto | Integração de CRM simples: funil de oportunidades a partir de conversas | 40% das empresas deixam cada vendedor gerir do seu jeito (RD 2026) | P3 | G | Cartões de oportunidade ligados à conversa |
| ZF-041 | produto | Métricas de campanha: entregues, lidas, respondidas, saídas, conversão por link rastreado | Mostrar resultado | P1 | M | Painel por campanha com os cinco números |
| ZF-042 | produto | Encurtador de link com UTM e contagem de cliques | Medir venda | P2 | M | Links da campanha medidos |
| ZF-043 | produto | Estúdio: exportar arte em vários formatos de uma vez (feed, story, banner) mantendo camadas | Produtividade | P2 | M | Uma arte gera 3 formatos ajustados |
| ZF-044 | produto | Estúdio: licença do Remotion conferida e, se necessário, comprada antes de oferecer vídeo a clientes | Risco de licença (Z10) | P1 | P | Decisão registrada |
| ZF-045 | produto | Instagram e Facebook: login com Facebook pelo app da FUSE (não exigir que o cliente crie app da Meta) | Hoje o usuário informa ID e chave do próprio app da Meta: barreira enorme | P1 | G | App da Meta da FUSE aprovado na revisão; cliente só clica "Conectar" |
| ZF-046 | produto | Pinterest, LinkedIn e TikTok (via APIs oficiais) | Paridade com agendadores | P3 | G | Ao menos uma rede nova |
| ZF-047 | vendas/cobrança (O) | Organizações, planos, limites (marcas, números, contatos) e cobrança recorrente pelo Asaas | Receita (Z5) | P1 | G | Assinatura cria, renova, atrasa e cancela; limites aplicados |
| ZF-048 | vendas/cobrança (O) | Repasse do custo da Meta: fatura mensal com mensagens por categoria | Transparência | P2 | M | Extrato por categoria no fim do mês |
| ZF-049 | onboarding (O) | Assistente de primeiros passos: conectar Meta, importar contatos com origem, primeira arte, primeira semana agendada | Ativação | P1 | M | 70% dos testes chegam ao primeiro agendamento (meta) |
| ZF-050 | onboarding | Guia em vídeo curto por tela | Reduz suporte | P3 | M | 6 vídeos de até 2 min |
| ZF-051 | UX | Revisar a interface para celular (o dono do negócio usa o celular) | Uso real | P2 | M | Todas as telas utilizáveis em 390 px |
| ZF-052 | UX | Estados vazios que ensinam (primeira campanha, primeiro agendamento) | Ativação | P3 | P | Cada aba vazia tem explicação e botão |
| ZF-053 | UX | Explicar bloqueios em linguagem simples ("por que não saiu") na tela, como o `diagnostico_envios` do MCP | Confiança | P2 | P | Tela Hoje mostra o motivo de cada pausa |
| ZF-054 | infraestrutura | Backup diário do SQLite e das sessões, com restauração testada | Perder sessões obriga a reconectar todos os números | P0 | M | Backup e teste de restauração no CI (no fuse-control, junto do FC-003) |
| ZF-055 | infraestrutura | Monitorar a saúde de cada número no Fuse Control (alerta quando cai ou é barrado) | Reação rápida | P1 | M | Alerta no painel e por e-mail |
| ZF-056 | infraestrutura (O) | Banco Postgres e armazenamento de mídia em bucket para o SaaS | Escala e isolamento | P2 | G | Migração testada |
| ZF-057 | infraestrutura | Fila de trabalhos persistente para envios e renderizações (hoje ciclos a cada 15 s no processo) | Reinício não perde trabalho | P2 | G | Trabalhos sobrevivem a reinício; teste |
| ZF-058 | infraestrutura | Limites de CPU e memória por subprocesso (motor, Chromium, agentes) | Hoje o contêiner tem `mem_limit: 5g` para tudo | P2 | M | Limites e alertas por tipo de processo |
| ZF-059 | marketing/SEO (O) | Página do Cadenzap com calculadora de custo da Meta, comparativo honesto e demonstração | Aquisição | P1 | M | Página no ar com formulário de teste |
| ZF-060 | marketing/SEO (O) | Conteúdo: "como mandar mensagem sem perder o número", "API oficial explicada" | 37% não entendem a API oficial (RD 2026) | P2 | M | 6 artigos |
| ZF-061 | marketing/SEO (O) | Publicar o MCP como app no diretório do ChatGPT e conector do Claude | Canal novo de aquisição | P2 | M | App aprovado em pelo menos um diretório |
| ZF-062 | suporte | Central de ajuda com as regras do ritmo e da Meta | Reduz suporte | P2 | M | 15 artigos |
| ZF-063 | suporte | Canal de suporte no próprio produto (o atendimento com IA atendendo os clientes do Cadenzap) | Usar o próprio produto | P3 | M | Atendimento ativo no número de suporte |
| ZF-064 | produto (G) | Público "usuários de um app" (já existe via conector) com consentimento vindo do app de origem | Campanhas para usuários dos apps FUSE | P2 | P | Público só traz usuários que aceitaram comunicação |
| ZF-065 | qualidade | Testes de ponta a ponta das abas principais com WhatsApp falso | Regressões de tela | P2 | M | 6 cenários no CI |
| ZF-066 | qualidade | Atualização controlada da biblioteca `whatsapp-rust` com teste de fumaça | Mudança de protocolo quebra o motor | P2 | M | Workflow semanal compila e roda o teste de contrato |

---

## 8. Roteiro em fases

**Fase 0: arrumar a casa (1 semana).**
Objetivo: nada de deploy acidental, testes no CI, mapa para o Claude Code.
Itens: ZF-001, ZF-003, ZF-004, ZF-006, ZF-054, ZF-002 (após decisão).
Critério de saída: repositório zapfuselink sem deploy automático; módulo com testes no CI do fuse-control; backup testado.

**Fase 1: serviço gerenciado seguro (3 a 5 semanas).**
Objetivo: a FUSE pode operar Campanhas para clientes com segurança jurídica e técnica.
Itens: ZF-009, ZF-011, ZF-013, ZF-014, ZF-015, ZF-016, ZF-018, ZF-019, ZF-020, ZF-021, ZF-023, ZF-025, ZF-027, ZF-038, ZF-044, ZF-055.
Critério de saída: um cliente piloto operado por 30 dias com consentimento registrado, sem número barrado e com relatório mensal.

**Fase 2: Cadenzap mínimo vendável (2 a 3 meses).**
Objetivo: SaaS oficial com Instagram, Facebook e WhatsApp Cloud API.
Itens: ZF-028 a ZF-032, ZF-035, ZF-041, ZF-045, ZF-047, ZF-049, ZF-059, ZF-010, ZF-012, ZF-007, ZF-008.
Critério de saída: 10 contas de teste externas, 3 pagantes, nenhum envio pelo motor não oficial no SaaS.

**Fase 3: crescimento (contínuo).**
Itens: ZF-033, ZF-034, ZF-036, ZF-037, ZF-039, ZF-040, ZF-042, ZF-043, ZF-046, ZF-048, ZF-050 a ZF-053, ZF-056, ZF-057, ZF-058, ZF-060 a ZF-066, ZF-017, ZF-022, ZF-024, ZF-026.
Critério de saída: 50 pagantes, cancelamento mensal abaixo de 5%.

---

## 9. Plano de execução para o Claude Code

Regras: o código ativo está em `fuse-control/services/campanhas`; abra o Claude Code no repositório `fuse-control` para tudo, exceto a tarefa 1. Push na `main` do fuse-control faz deploy em produção: sempre branch e PR. Não há `CLAUDE.md` hoje (a tarefa 3 cria).

### Tarefa 1: desligar o deploy do repositório antigo
- **Objetivo:** impedir que um push no `zapfuselink` publique o app desligado.
- **Fecha:** ZF-001.
- **Arquivos:** `.github/workflows/deploy.yml`, `README.md` (no repositório `zapfuselink`).
- **Passos:** trocar o gatilho `push` por `workflow_dispatch`; aviso no topo do README; não apagar nada.
- **Aceite:** um push de teste numa branch não dispara deploy.
- **Como testar:** abrir a aba Actions após o merge e conferir que só há execução manual.
- **Prompt para o Claude Code:**
```
Neste repositório zapfuselink, o app foi migrado para fernandinhomartins40/fuse-control na pasta services/campanhas e desligado em 11/12/2026. Edite .github/workflows/deploy.yml (e qualquer outro workflow que rode em push) para rodar só por workflow_dispatch, sem apagar os jobs. No topo do README.md, adicione um aviso curto: "Este repositório está congelado. O desenvolvimento continua em fuse-control/services/campanhas." Não altere código da aplicação. Mostre o diff antes de commitar e não faça push na main sem eu confirmar.
```

### Tarefa 2: testes do módulo no CI do fuse-control
- **Fecha:** ZF-003 (é a mesma Tarefa 2 do plano do Fuse Control).
- **Prompt para o Claude Code:** use o prompt da Tarefa 2 do `docs/produto/PLANO-DE-PRODUTO.md` do fuse-control.

### Tarefa 3: CLAUDE.md do módulo e documentação correta
- **Fecha:** ZF-004, ZF-006, ZF-005.
- **Arquivos:** `services/campanhas/CLAUDE.md` (novo), `services/campanhas/package.json`, `services/campanhas/README.md`, `services/campanhas/docker-compose.vps.yml`, `services/campanhas/.github/`.
- **Aceite:** README e `package.json` descrevem o motor Rust; `CLAUDE.md` explica módulos, regras do ritmo e testes.
- **Como testar:** leitura e `npm test` no módulo.
- **Prompt para o Claude Code:**
```
No fuse-control, pasta services/campanhas: (1) crie CLAUDE.md em português com o mapa dos arquivos de src/ (whatsapp.js e motor/ em Rust, engine.js e ritmo.js para o envio, store.js, posts.js, social.js, insights.js, outreach.js, atendimento.js, studio.js, arte.js, mcp.js), as regras do envio automático tiradas do README, como rodar os testes, e a regra de que o serviço roda atrás do painel com SSO (X-Fuse-Auth); (2) no package.json, troque o nome para fuse-campanhas e a descrição para o que o serviço faz hoje (motor Rust, não Playwright); (3) no README, corrija a seção Estrutura (whatsapp.js fala com o motor Rust); (4) liste o que há em services/campanhas/.github/workflows e proponha, sem apagar ainda, o que pode sair porque o GitHub só lê workflows da raiz. Não mude código.
```

### Tarefa 4: testes do motor de envio
- **Fecha:** ZF-009.
- **Arquivos:** `services/campanhas/src/engine.js`, `services/campanhas/src/ritmo.js`, `services/campanhas/test/engine.test.js` (novo), `services/campanhas/test/ritmo.test.js` (novo).
- **Passos:** se necessário, injetar relógio e WhatsApp falso por parâmetro sem mudar o comportamento.
- **Aceite:** pelo menos 20 casos: nada fora dos períodos; distribuição por período; intervalo mínimo; aquecimento sobe 5 por dia bom; 463 pausa até o próximo período do dia seguinte e corta pela metade; segundo 463 em 3 dias pausa 3 dias; sem WhatsApp marca e pula; 3 falhas seguidas pausam 2 h; descanso de 7 dias; resposta "sair" tira de todas as listas.
- **Como testar:** `cd services/campanhas && npm test`.
- **Prompt para o Claude Code:**
```
No fuse-control, services/campanhas: escreva testes node:test para o motor de envio (src/engine.js) e o Ritmo Inteligente (src/ritmo.js) cobrindo as regras descritas no README do módulo, seção "Como o envio automático decide" e no comentário do topo de ritmo.js. Use SQLite temporário (DATA_DIR) e um WhatsApp falso. Se o código não permitir injetar o relógio, faça a menor mudança possível (parâmetro opcional now ou um módulo clock.js) sem alterar o comportamento em produção. Quero pelo menos 20 casos, incluindo o código 463, o aquecimento, o descanso de 7 dias e as palavras de saída. Rode e mostre o resultado.
```

### Tarefa 5: consentimento por contato
- **Fecha:** ZF-013, ZF-014, ZF-015.
- **Arquivos:** `services/campanhas/src/store.js`, `services/campanhas/src/db.js`, `services/campanhas/src/engine.js`, `services/campanhas/src/mcp.js` (ferramentas de contatos), `services/campanhas/public/app.js`, testes.
- **Passos:** colunas `origem`, `consentiu_em`, `texto_consentimento`, `base_legal`; importação pede origem; extração de grupos e agenda grava origem sem consentimento; ajuste `modo_estrito` que impede campanha para quem não consentiu; MCP aceita os novos campos.
- **Aceite:** testes provam que, no modo estrito, contato sem consentimento não recebe campanha e aparece no diagnóstico como "sem consentimento".
- **Prompt para o Claude Code:**
```
No fuse-control, services/campanhas: adicione registro de consentimento aos contatos. Em src/store.js e src/db.js, novas colunas na tabela contacts: origem (texto: formulario, importacao, grupo, agenda, conversa, app), consentiu_em (data ou nulo), texto_consentimento, base_legal. A importação na tela e as ferramentas MCP adicionar_contatos e extrair_contatos passam a gravar a origem; extrair de grupo ou agenda nunca marca consentimento. Crie o ajuste modo_estrito (padrão desligado no modo Fuse Control, eu ligo depois) que faz o motor (src/engine.js) pular contatos sem consentimento e registrar o motivo para o diagnostico_envios. Atualize a interface (public/app.js) com o campo origem na importação e um filtro "sem consentimento". Testes cobrindo importação, extração e o motor no modo estrito.
```

### Tarefa 6: estúdio isolado e desligado por padrão
- **Fecha:** ZF-019.
- **Arquivos:** `services/campanhas/src/studio.js`, `services/campanhas/Dockerfile`, testes.
- **Aceite:** sem `STUDIO_AGENTS=1` as rotas dos agentes respondem 404; caminhos fora da pasta da marca são recusados; tempo máximo por pedido.
- **Prompt para o Claude Code:**
```
No fuse-control, services/campanhas/src/studio.js executa agentes Claude Code e Codex na VPS na pasta de cada marca. Faça: (1) os agentes só ficam disponíveis com STUDIO_AGENTS=1; (2) toda operação de arquivo do Estúdio passa por uma função que resolve o caminho e recusa qualquer coisa fora da pasta da marca (teste com ../ e links simbólicos); (3) tempo máximo configurável por pedido (padrão 10 minutos), com encerramento do processo; (4) registrar início, fim e duração de cada pedido. Não mude o formato das artes. Escreva os testes.
```

### Tarefa 7: cota de mídia
- **Fecha:** ZF-020. **Arquivos:** `services/campanhas/src/media.js`, `services/campanhas/src/server.js`, testes.
- **Aceite:** upload acima da cota responde 413 com mensagem em português; rotina apaga arquivos órfãos com mais de 30 dias.
- **Prompt para o Claude Code:**
```
No fuse-control, services/campanhas/src/media.js aceita arquivos de até 100 MB e até 60 por envio, sem cota por usuário. Crie MEDIA_QUOTA_MB (padrão 5000) por usuário, conferida antes de gravar; acima dela, responda 413 com mensagem em português. Crie rotina diária que apaga arquivos em uploads/ sem registro na tabela media e com mais de 30 dias, com modo simulação que só lista. Testes para cota e limpeza.
```

### Tarefa 8: uma conta por cliente no modo Fuse Control
- **Fecha:** ZF-025. **Arquivos:** `services/campanhas/src/auth.js`, `services/campanhas/src/sso.js`, `src/sso.js` e `src/routes/campanhas.js` do painel, testes nos dois.
- **Aceite:** o painel envia no token assinado o identificador da conta; o serviço abre a conta certa; uma conta não vê dados da outra.
- **Prompt para o Claude Code:**
```
No fuse-control, hoje o painel abre o serviço Campanhas sempre como o usuário "admin" (services/campanhas/src/auth.js, modo SSO). Quero uma conta por cliente da agência. Proposta: o token X-Fuse-Auth passa a assinar também o identificador da conta ("<ts>.<conta>.<hmac>"), mantendo compatibilidade com o formato antigo por 30 dias. No painel (src/routes/campanhas.js), uma tela escolhe a conta antes de abrir o módulo. No serviço, a conta vira o user_id. Atualize src/sso.js e services/campanhas/src/sso.js (o teste confere que são idênticos) e escreva testes de isolamento entre contas. Me mostre o plano antes de codar.
```

### Tarefa 9: interface do canal de WhatsApp plugável (base do Cadenzap)
- **Fecha:** ZF-028 (primeira parte).
- **Arquivos:** `services/campanhas/src/canais/whatsapp-motor.js` (novo, envolve `whatsapp.js`), `services/campanhas/src/canais/whatsapp-cloud.js` (novo, esqueleto), `services/campanhas/src/engine.js`.
- **Aceite:** o motor de envio só conversa com a interface; testes rodam com um canal falso; nenhuma mudança de comportamento com o motor atual.
- **Prompt para o Claude Code:**
```
No fuse-control, services/campanhas: crie uma interface de canal de WhatsApp com os métodos usados pelo motor de envio (enviar texto, enviar mídia, checar número, status de conexão, eventos de resposta). Implemente src/canais/whatsapp-motor.js envolvendo o src/whatsapp.js atual e um esqueleto src/canais/whatsapp-cloud.js que lança "não implementado". Faça src/engine.js usar a interface. Nenhuma mudança de comportamento: os testes existentes e os novos com canal falso devem passar. Liste no PR os pontos onde o motor depende de algo que a Cloud API não oferece (ex.: grupos grandes, verificação de número).
```

Tarefas seguintes, uma por PR, na ordem do roteiro: ZF-011, ZF-016, ZF-018 (texto pelo Charles), ZF-021, ZF-023, ZF-027, ZF-038, ZF-044 (decisão), ZF-055, ZF-029, ZF-030, ZF-031, ZF-032, ZF-035, ZF-041, ZF-045, ZF-047, ZF-049. Modelo de prompt: "No fuse-control, services/campanhas, implemente o item ZF-0XX do plano de produto: [melhoria]. Critério de pronto: [critério]. Testes obrigatórios, branch própria, sem push na main."

---

## 10. Métricas de sucesso

| Métrica | Hoje | Meta Fase 1 | Meta Fase 2 |
|---|---|---|---|
| Testes automatizados do módulo | 0 na main | 40 | 80 |
| Contatos com origem registrada | 0% | 100% dos novos | 100% |
| Números barrados por mês (serviço gerenciado) | não medido | 0 | 0 |
| Taxa de saída por campanha | não medida | abaixo de 2% | abaixo de 2% |
| Clientes do serviço gerenciado | 0 | 1 piloto | 5 |
| (Cadenzap) Contas de teste ativadas (primeiro agendamento) | n/a | n/a | 70% |
| (Cadenzap) Pagantes | n/a | n/a | 3, depois 50 na Fase 3 |
| (Cadenzap) Cancelamento mensal | n/a | n/a | abaixo de 5% |

---

## 11. Riscos, dependências e decisões do Charles

**Decisões que só o Charles pode tomar.**
1. **Modelo:** confirmar que o motor não oficial fica só no serviço gerenciado e que o produto vendido em autoatendimento será oficial.
2. **Nome e domínio** da versão oficial: Cadenzap (`.com.br` e `.com` livres em 13/12/2026) ou outro da seção 2; consultar advogado de marcas sobre "zap"; registrar o domínio.
3. Deixar `fuselink.com.br` expirar de vez (recomendado) ou renovar.
4. Arquivar ou tornar privado o repositório `zapfuselink`.
5. Abrir conta Meta Business, verificar a empresa, criar o app da Meta da FUSE (para o "Conectar com Facebook" sem app do cliente) e pedir a Cloud API.
6. Preço do serviço gerenciado e dos planos do Cadenzap.
7. Texto jurídico: termos, privacidade, termo de responsabilidade sobre a origem dos contatos (com advogado).
8. Licença do Remotion para uso comercial.
9. Autorizar o envio dos testes do piloto na main do fuse-control.

**Riscos.**
- **Política da Meta:** banimento de números operados pelo motor não oficial, inclusive de clientes. Mitigação: só serviço gerenciado, consentimento registrado, Ritmo Inteligente conservador, migração para a Cloud API.
- **Mudança do protocolo do WhatsApp** pode quebrar o motor a qualquer momento (ZF-066).
- **Custo da Meta** pode tornar campanhas de marketing caras para pequenos negócios (R$ 0,3217 por mensagem de marketing); o produto oficial deve mostrar isso antes de enviar e priorizar respostas e janela grátis.
- **Dependência da FusAI** para a IA do atendimento: se a FusAI cair, o atendimento para.
- **LGPD:** contatos sem base legal expõem a FUSE e o cliente.

---

## 12. Fontes

Consultadas em 12 e 13/12/2026.

- Termos de Serviço do WhatsApp: https://www.whatsapp.com/legal/terms-of-service
- Preços da Plataforma WhatsApp Business (Meta): https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing
- Tabela de preços do Brasil (outubro de 2026): https://chatmaxima.com/whatsapp-api-pricing/brazil/
- API de grupos da Meta: https://developers.facebook.com/documentation/business-messaging/whatsapp/groups/
- Regra sobre assistentes de IA no WhatsApp (TechCrunch, 18/10/2025): https://techcrunch.com/2025/10/18/whatssapp-changes-its-terms-to-bar-general-purpose-chatbots-from-its-platform
- Riscos de clientes não oficiais (fonte de um fornecedor oficial, use com cautela): https://chatfuel.com/blog/self-hosted-whatsapp-api-warning
- Z-API: https://www.z-api.io/
- Comparativo de APIs de WhatsApp (atualizado em 07/11/2026): https://cupomonline.com.br/melhores-api-whatsapp/
- mLabs, planos: https://mlabs.com.br/planos
- Canva, preços no Brasil: https://www.canva.com/pt_br/precos/?countryCode=br
- Canva no ChatGPT: https://openai.com/business/apps/canva/
- SendFlow na Hotmart: https://hotmart.com/pt-br/marketplace/produtos/add-on-sendflow-pro/C97634385W
- Sebrae, Pulso dos Pequenos Negócios (reportagem de 16/04/2026): https://metropoles.com/brasil/whatsapp-se-consolida-nas-vendas-on-line-diz-pesquisa-do-sebrae
- RD Station, Panorama de Marketing e Vendas 2026, vendas conversacionais: https://www.rdstation.com/pesquisas/panorama-marketing-vendas/edicao-2026/conversas/vendas-conversacionais/
- MCP Apps (26/01/2026): https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps/
- Asaas, preços e taxas (cópia de 27/10/2026): https://www.asaas.com:443/precos-e-taxas
- Disponibilidade de domínios: ferramenta `domains_availability_check` da Hostinger, 13/12/2026.
- Dados internos: `27-planos-de-produto/_contexto/zapfuselink.md`, `26-pilots/zapfuse/REGISTRO.md`, `26-pilots/fuse-control/REGISTRO.md`, código em `fuse-control/services/campanhas` no commit 522770b.
