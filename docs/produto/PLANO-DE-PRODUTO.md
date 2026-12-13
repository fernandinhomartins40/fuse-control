# Fuse Control: plano de produto
> Gerado em 13/12/2026 a partir da auditoria FUSE e de pesquisa de mercado. Commit: 522770b (main, 12/12/2026). Para implementar com o Claude Code: comece pela seção 9.

Este arquivo é para morar em `docs/produto/PLANO-DE-PRODUTO.md` do repositório `fuse-control`. Os caminhos de arquivo citados são relativos à raiz desse repositório.

---

## 1. Resumo em uma página

**O que é.** O Fuse Control é o "centro de comando" da FUSE: um painel web (Express + SQLite, HTML gerado no servidor) que junta num lugar só o catálogo de todas as aplicações da agência, a saúde das duas VPS e dos contêineres (por um agente systemd que só lê), uptime, SSL e validade dos domínios, o último workflow do GitHub Actions de cada app, os usuários e a receita de cada app (pelo contrato "Fuse Admin v1"), o financeiro por app (receita, custo, margem), uma esteira (kanban) de projetos, um assistente de IA com voz (Fuseco), um servidor MCP para o Claude operar tudo, controle remoto de um PC e, desde 11/12/2026, o módulo **Campanhas** (o antigo Zap Fuse, em `services/campanhas`).

**Para quem.** Hoje: o dono da FUSE (um usuário administrador). Amanhã, se virar produto: agências pequenas, software houses e desenvolvedores solo que mantêm 5 a 50 aplicações próprias e de clientes em VPS próprias e precisam enxergar "o negócio" (usuários, receita, custos, domínios vencendo) e não só "o servidor".

**Por que alguém pagaria (inferido).** Os painéis do mercado (Coolify, Easypanel, Dokploy, CapRover) resolvem o deploy; os monitores (UptimeRobot) resolvem o "está no ar?". Nenhum dos que pesquisei mostra, na mesma tela, usuários, assinaturas, receita e margem de cada app ao lado da saúde da VPS e do vencimento do domínio, nem expõe tudo isso a uma IA por MCP. Esse é o espaço.

**Estado atual em uma frase.** Em produção em painel.fuseagencia.com.br, com deploy por GitHub Actions, login com senha (scrypt) e TOTP, 55 testes `node:test` no painel, mas feito para um único dono, sem multi-inquilino, sem notificações fora do painel e com duas correções do piloto ainda não enviadas à main.

**Nota da matriz de maturidade:** 55/100 (classe B, "em construção"). Pontos fracos: testes (3/18), arquitetura e documentação (3/12), produto SaaS (4/12).

**Recomendação: manter como ferramenta interna e reposicionar depois.** Fases 0 a 2 deixam o painel sólido para a FUSE (é ele que segura todos os outros produtos). A versão comercial ("Fuse Control Cloud", com `fusecontrol.com.br`, que está livre) só deve começar na Fase 3, depois de o painel provar valor internamente e de o contrato Fuse Admin v1 estar implantado em pelo menos 10 apps da casa.

**Três próximos passos.**
1. Enviar à main as duas correções do piloto (volta do deploy que de fato funciona e testes do módulo Campanhas), depois de rebase sobre a main atual (tarefas 1 e 2 da seção 9).
2. Ligar notificações de alertas fora do painel (e-mail pelo VeloMail e, opcional, WhatsApp pelo módulo Campanhas), porque hoje um alerta crítico só aparece para quem abre o painel (tarefa 4).
3. Escrever o `CLAUDE.md` do repositório e separar `src/server.js` em módulos testáveis, para que o Claude Code trabalhe com segurança (tarefas 3 e 6).

---

## 2. Nome, marca e domínio

- **Nome atual:** Fuse Control. **Domínio em uso:** `painel.fuseagencia.com.br` (subdomínio do site da agência, VPS-A segundo o mapa de DNS; o README chama o mesmo IP de "VPS B", ver item FC-005).
- **O nome combina?** Sim. "Control" diz exatamente o que o produto faz e "Fuse" amarra à marca da agência. Para uso interno, manter.
- **Se virar produto comercial:** conferi em 13/12/2026 com a ferramenta da Hostinger:

| Domínio | Situação em 13/12/2026 |
|---|---|
| fusecontrol.com.br | livre (exige CPF ou CNPJ) |
| fusecontrol.com | ocupado |

Sugestão: registrar `fusecontrol.com.br` só quando a Fase 3 for aprovada (decisão do Charles, seção 11). Até lá, o subdomínio atual basta.

- **Marcas internas a padronizar:** "Fuseco" (assistente) e "Campanhas" (antigo Zap Fuse). O catálogo `apps.json` ainda lista o item `zapfuse` com nome "Zap Fuse" e `repo: fuse-control`; decidir o nome final conforme o plano do ZapFuse (pasta `zapfuselink` destes planos).

---

## 3. O que o produto faz hoje

### 3.1 Núcleo do painel

| Funcionalidade | Evidência |
|---|---|
| Login com senha (hash scrypt) e código TOTP; primeiro acesso por `/setup?token=` | `src/auth.js` (funções `hashPassword`, `totp`, `verifyTotp`), `src/server.js` rotas `/setup`, `/login`, `/logout` |
| Limite de tentativas de login em memória (zera ao reiniciar) | `src/server.js` linha 84 (comentário "shortcut") e 127 |
| Dois painéis com as mesmas telas: Startups (raiz) e Clientes (`/clientes/...`) | `src/groups.js` |
| Catálogo de 31 aplicações (id, VPS, domínios, prefixos de contêiner, conector) | `apps.json` |
| Página de cada app | `src/server.js` rota `/apps/:id`, `src/views.js` |
| Ícone de cada app buscado do favicon do site, guardado no banco, servido com CSP `sandbox` | `src/applogo.js`, rota `/icones/:id` em `src/server.js` |
| PWA (manifesto, ícones, modo app no celular) | `src/public/manifest.webmanifest`, `src/views.js` linha 34 |
| Início com resumo do assistente, números, pendências e situação de cada área | `src/dashboard.js` |
| Auditoria de toda ação (quem, quando, app, motivo, detalhe) | `src/audit.js`, tela `/auditoria` em `src/routes/conector.js` |

### 3.2 Infraestrutura e monitoramento

| Funcionalidade | Evidência |
|---|---|
| Agente nas duas VPS (systemd timer a cada minuto) que só lê `docker ps`, disco e RAM e envia ao painel | `agent/fuse-agent.sh`, `agent/fuse-agent.timer`, `agent/install-agent.sh`, rota `POST /api/agent/report` em `src/server.js` |
| Cálculo de problemas (contêiner em loop, site fora, SSL e domínio vencendo, créditos de IA), abertura e fechamento de alertas | `src/monitor.js` (`computeProblems`, `syncAlerts`), tabela `alerts` em `src/db.js` |
| Checagem de domínios a cada 5 min, de deploys do Actions a cada 10 min, de registros a cada 12 h | `src/server.js` linhas 220 a 228 |
| Domínios: lista da Hostinger (API), manuais e os do catálogo; vencimento; "não vou renovar" desliga o lembrete | `src/domains.js`, `src/routes/dominios.js`, `src/domains-seed.json` |
| Último workflow de cada app (com `GH_TOKEN` opcional) | `monitor.checkDeploys` chamado em `src/server.js` |

### 3.3 Negócio (contrato Fuse Admin v1)

| Funcionalidade | Evidência |
|---|---|
| Contrato assinado com HMAC (timestamp + método + caminho + corpo), janela de 5 min | `docs/fuse-admin-v1.md`, `src/connector.js` |
| Kit para integrar um app Express em minutos | `connector-kit/fuse-admin-express.js`, `connector-kit/README.md` |
| Usuários de todos os apps: busca, detalhe, pendentes, ações (aprovar, bloquear, desbloquear, trocar plano, resetar acesso) | `src/routes/conector.js` (`/usuarios`, `/usuarios/:id`) |
| Métricas por app (cadastros, ativos, pagantes, receita) e histórico diário ("pulso") | `src/routes/conector.js` (`/metricas`), `src/pulse.js`, tabelas `pulse` e `pulse_daily` |
| Financeiro: receita recorrente por app a partir das assinaturas, custos lançados à mão, rateio das VPS, margem | `src/finance.js` (funções puras), `src/routes/financeiro.js`, tabela `costs` |
| Administração completa da FusAI (IAs, chaves, créditos, modelos, clientes, pagamentos, preços) | `src/routes/fusai.js`, `src/ai.js` |
| Super admin do VeloMail pelo conector | `src/routes/velomail.js` |

### 3.4 Produtividade e IA

| Funcionalidade | Evidência |
|---|---|
| Esteira (kanban) de projetos: ideia, desenvolvimento, beta, produção, pausado, arquivado; arrastar e soltar; importação do GitHub | `src/routes/esteira.js`, `src/pipeline-seed.js`, `src/public/esteira.js` |
| Chaves de serviços externos coladas no painel, testadas, guardadas com AES-256-GCM (nome como dado autenticado) e nunca mostradas de volta | `src/secrets.js`, `src/routes/chaves.js` |
| Fuseco: regras sempre ligadas sobre os números + conversa com IA (só números e nomes de apps, nunca dado pessoal), propostas para confirmar, voz no navegador | `src/assistant.js`, `src/routes/assistente.js`, `src/public/fuseco.js` |
| Fuseco por voz no celular: contêiner OpenClaw em `fuseco.fuseagencia.com.br` | `deploy/docker-compose.yml` serviço `fuseco`, `deploy/fuseco/workspace/IDENTITY.md`, `deploy/host-nginx/fuseco.fuseagencia.com.br.conf` |
| Servidor MCP (Streamable HTTP mínimo, Bearer `MCP_TOKEN`): listar apps, alertas, saúde das VPS, buscar usuários, agir num usuário, métricas, financeiro, esteira; ações auditadas como "claude (MCP)" | `src/routes/mcp.js` |
| Computador remoto: agente Python no PC manda a tela e busca comandos; o dono vê e controla pelo painel | `src/routes/remoto.js`, `src/public/remoto.js`, `desktop/fuse-remoto.py`, `desktop/instalar.ps1` |

### 3.5 Módulo Campanhas (antigo Zap Fuse)

| Funcionalidade | Evidência |
|---|---|
| Serviço próprio no contêiner `fuse-control-campanhas`, sem porta publicada; o painel faz proxy de `/campanhas/*` e assina cada pedido (`X-Fuse-Auth`, HMAC, 60 s) | `src/routes/campanhas.js`, `src/sso.js`, `services/campanhas/src/sso.js` |
| Links públicos sem login (descadastro, mídia para a Meta, webhooks) | `src/routes/campanhas.js` comentário do topo |
| Público "usuários de um app" vindo do conector | rota `/internal/audiences/:appId` em `src/routes/campanhas.js` |
| Todas as funções do Zap Fuse (WhatsApp por motor Rust, campanhas com aquecimento, agendamentos, Instagram e Facebook, atendimento com IA, estúdio de artes, MCP com cerca de 140 ferramentas) | `services/campanhas/README.md`, `services/campanhas/src/*.js`; detalhes no plano do ZapFuse |

### 3.6 Publicação e qualidade

- Deploy por push na `main`: testes, imagens no GHCR (painel, base Chromium, dependências, motor Rust, app Campanhas), SSH com `known_hosts` fixado, agente nas duas VPS, teste do domínio público (`.github/workflows/deploy.yml`, `deploy/deploy.sh`).
- 55 casos de teste em 14 arquivos (`test/*.test.js`; contagem por `test(` em 13/12/2026). O registro do piloto citava 46 em 11/12; a main ganhou testes desde então.
- nginx do host com CSP restrita (`deploy/host-nginx/painel.fuseagencia.com.br.conf`).

---

## 4. O que falta ou está quebrado

| # | Problema | Evidência | Gravidade |
|---|---|---|---|
| Q1 | A "volta para a versão anterior" do deploy não funcionava: o compose dá prioridade ao ambiente sobre o `--env-file`, então a volta subia a imagem nova de novo; `up` com falha encerrava o script (`set -e`); pull com erro deixava `images.env` apontando para imagem inexistente. Correção feita no piloto (commit local 9f9c5bf), **não enviada**: `deploy/deploy.sh` da main atual não tem `unset`. | `26-pilots/fuse-control/REGISTRO.md`; `grep unset deploy/deploy.sh` sem resultado em 522770b | Alta |
| Q2 | O módulo Campanhas entrou sem nenhum teste. O piloto escreveu 12 (API e SSO, commit local 6537526), **não enviados**: `services/campanhas/test/` não existe na main. | idem; `ls services/campanhas/test` falha | Alta |
| Q3 | Alertas só aparecem dentro do painel. Não há envio por e-mail, WhatsApp ou Telegram para alertas de infraestrutura (só os créditos de IA da FusAI geram aviso, via `POST /notify` do conector da FusAI). | `src/ai.js` função `notify`; `src/monitor.js` só grava na tabela `alerts` | Alta |
| Q4 | Limite de tentativas de login em memória: zera a cada reinício do contêiner. | `src/server.js` linha 84 | Média |
| Q5 | Um único administrador; sem perfis (sócio, financeiro, suporte), sem convite de usuário. | tabela `admin` em `src/db.js`; sinais `rbac_roles=0` na ficha | Média (alta para virar produto) |
| Q6 | Computador remoto guarda tudo em memória, um PC só, com chave fixa `REMOTE_TOKEN`; é uma superfície de ataque grande para um painel que também controla produção. | `src/routes/remoto.js` linhas 2 e 3 | Média |
| Q7 | A chave que cifra as chaves coladas no painel é derivada (HKDF) de `CAMPANHAS_SSO_SECRET`; trocar o segredo do SSO invalida todas as chaves guardadas, e um vazamento de um segredo vale pelos dois propósitos. | `src/secrets.js` função `encKey` | Média |
| Q8 | `src/server.js` concentra rotas, ciclos de coleta e estado (241 linhas) e `src/views.js` gera HTML em strings; difícil testar telas. | arquivos citados | Média |
| Q9 | Nomes das VPS inconsistentes: README diz "VPS B, 72.60.10.108"; o mapa de DNS chama esse IP de VPS-A; `apps.json` põe `fuse-acesso` na "A" enquanto o README do fuse-acesso diz 72.60.10.112. | `README.md`, `apps.json`, ficha do inventário | Baixa (mas confunde alertas) |
| Q10 | Sem documento para agentes (`CLAUDE.md`/`AGENTS.md`) e sem validação de entrada declarativa (Zod ou similar). | ficha: `docs_para_agentes: []`, `zod_validation: 0` | Média |
| Q11 | Sem testes de ponta a ponta (Playwright) das telas principais. | matriz: "E2E Playwright: não" | Média |
| Q12 | Sem backup automático visível do SQLite do painel (`fuse-control.db`) nem teste de restauração. | não há script de backup em `deploy/` (inferido pela listagem de arquivos) | Alta |
| Q13 | Domínio `fuselink.com.br` (Zap Fuse) expirou em 01/12/2026 e `fusesite.com.br` em 10/12/2026; o painel tem a função "não vou renovar", mas o catálogo ainda lista `fusesite.com.br` como domínio ativo do app FuseSite. | `apps.json`; ficha do inventário | Baixa |
| Q14 | Só 12 de 31 apps têm `connector` no catálogo; o valor do painel (usuários e receita de tudo) depende do contrato implantado nos outros. | `apps.json` | Média |
| Q15 | `services/campanhas/package.json` ainda se chama `whatsapp-envio-manual` e descreve "Playwright", e o README do módulo descreve `whatsapp.js` como automação Playwright, mas o envio já é pelo motor Rust. Documentação desatualizada confunde o Claude Code. | `services/campanhas/package.json`, `services/campanhas/README.md` seção Estrutura, `services/campanhas/src/whatsapp.js` linha 1 | Baixa |

---

## 5. Pesquisa de mercado

### 5.1 Público e problema

- **Público principal (inferido):** agências digitais pequenas e médias, software houses e desenvolvedores independentes que hospedam aplicações próprias e de clientes em VPS (Hostinger, Contabo, Hetzner) com Docker, em vez de Vercel ou Heroku.
- **Problema:** a informação está espalhada em cinco lugares (painel da VPS, painel do registrador de domínio, GitHub Actions, um monitor de uptime e o banco de cada aplicação para saber usuários e receita). Ninguém sabe quanto cada app custa e rende, e domínio vencendo só aparece quando o site cai. Este problema é real na própria FUSE: dois domínios (`fuselink.com.br` e `fusesite.com.br`) expiraram em dezembro de 2026.
- **Contexto de tamanho:** o mercado brasileiro de TI chegou a US$ 67,8 bilhões em 2025, com previsão de crescer 5,3% em 2026 (ABES, publicado em 01/04/2026). Não achei número específico de quantas agências brasileiras operam VPS próprias.

### 5.2 Concorrentes

Preços vistos em 12 e 13/12/2026 (cópias das páginas guardadas pela ferramenta de leitura com datas entre 10 e 12/12/2026).

| Nome | País | O que faz | Preço público | Ponto forte | Ponto fraco | Fonte |
|---|---|---|---|---|---|---|
| Coolify | Internacional (código aberto) | PaaS auto-hospedado: deploy de apps e bancos em VPS própria | Auto-hospedado sem preço anunciado; Coolify Cloud "a partir de US$ 5/mês", você traz os servidores | Comunidade grande, muitos templates | Foco em deploy, nada de usuários, receita ou margem por app | https://coolify.io/cloud |
| Easypanel | Internacional | Painel de servidor com Docker | Grátis (até 3 projetos); Hobby US$ 10,9, Growth US$ 16,9, Business US$ 29,9 por servidor/mês | Interface simples; a Hostinger vende VPS com Easypanel | Mesmo foco em deploy; multiusuário só no Growth | https://easypanel.io/pricing |
| Dokploy | Internacional (código aberto) | PaaS auto-hospedado; versão Cloud com servidor incluso | Cloud de US$ 19,99 a US$ 159,99 por servidor/mês | Docker Compose e Swarm | Mesmo foco em deploy | https://dokploy.com/pricing |
| CapRover | Internacional (Apache 2.0) | PaaS auto-hospedado com 300+ apps de um clique | Grátis; sem plano pago | Grátis e maduro, rollback de imagem | Interface antiga; sem visão de negócio | https://caprover.com/ |
| UptimeRobot | Internacional | Monitor de uptime, SSL e páginas de status | Free (50 monitores, 5 min); Solo US$ 12; Team US$ 39; Scale US$ 79 por mês (anual) | Barato e conhecido | Só diz se está no ar | https://uptimerobot.com/pricing/ |
| Hostinger hPanel e VPS com Easypanel | Brasil e internacional | Painel do provedor | Incluso na hospedagem | Já está onde o cliente compra | Preso a um provedor | https://hostinger.com/vps/easypanel-hosting |

Não achei, nas buscas, uma ferramenta que junte saúde de servidor, domínios e **usuários, assinaturas e margem por aplicação** via um contrato padrão, com MCP. Isso é inferido a partir das páginas acima, não de um levantamento exaustivo.

### 5.3 Tamanho e tendências

- Mercado brasileiro de TI: US$ 67,8 bi em 2025, crescimento de 18,5% em 2025 e previsão de 5,3% em 2026 (ABES, 01/04/2026). A própria fonte tem números que não fecham (67,8 contra 58,6 dá cerca de 15,7%); use com cautela.
- Tendência: os painéis de deploy estão migrando para modelo "por servidor" (Easypanel US$ 10,9 a 29,9 por servidor; Dokploy US$ 19,99 a 159,99 por servidor), o que mostra disposição a pagar por servidor gerenciado.
- Tendência: MCP virou padrão; a extensão oficial "MCP Apps" saiu em 26/01/2026 com suporte em Claude, ChatGPT, VS Code e Goose (blog oficial do MCP). Um painel que já fala MCP sai na frente para "operar a empresa pelo Claude".

### 5.4 O que faz o cliente pagar e o que reclama dos concorrentes

- **Paga por (inferido):** não ser surpreendido (domínio, SSL, disco cheio), saber o que cada app rende e custa, operar várias contas de clientes num lugar só, e delegar tarefas repetitivas a uma IA com trilha de auditoria.
- **Reclamações dos concorrentes:** não fiz levantamento de avaliações nesta rodada. O que dá para afirmar pelas páginas oficiais: Coolify e Dokploy exigem que o usuário traga e gerencie seus servidores; Easypanel limita o plano grátis a 3 projetos e cobra multiusuário à parte.

### 5.5 Diferencial possível

1. **Visão de negócio por app** (usuários, pagantes, receita, custo rateado e margem), que nenhum painel de deploy pesquisado mostra.
2. **Contrato aberto Fuse Admin v1** com kit pronto: integra qualquer app Express em uma tarde (`connector-kit/`).
3. **MCP nativo com auditoria**: "Claude, bloqueie o usuário X do app Y e me diga a margem do mês".
4. **Domínios integrados ao registrador** (Hostinger hoje) com lembrete de vencimento.
5. **Agente leve e só leitura** nas VPS: convive com Coolify, Easypanel ou CapRover em vez de competir.

---

## 6. Proposta de produto

**Posicionamento em uma frase.** "O painel do dono: veja e opere todas as suas aplicações (servidores, domínios, usuários e dinheiro) num lugar só, inclusive pelo Claude."

**Cliente ideal.** Agência ou software house brasileira com 1 a 10 VPS, 5 a 50 aplicações e 1 a 5 pessoas técnicas, que já usa Docker e GitHub Actions.

**Proposta de valor.** Menos surpresa (alertas antes de cair), mais clareza (margem por app), menos trabalho (ações em lote e por IA com auditoria), sem trocar a ferramenta de deploy.

**Planos e preços sugeridos (Fase 3, inferidos).**

| Plano | Preço sugerido | Limites | Lógica |
|---|---|---|---|
| Grátis | R$ 0 | 1 VPS, 5 apps, alertas no painel e por e-mail | Igual ao "grátis com limite" de Easypanel e UptimeRobot, para entrar sem atrito |
| Pro | R$ 59/mês | 3 VPS, 30 apps, conector, financeiro, MCP | Abaixo de um Easypanel Hobby por servidor (US$ 10,9 cada) somado a um UptimeRobot Solo (US$ 12) |
| Agência | R$ 189/mês | 10 VPS, apps ilimitados, 5 usuários com perfis, painel do cliente em marca própria | Comparável ao Easypanel Business (US$ 29,9 por servidor) para quem tem vários servidores |

Os valores em real são sugestões; o preço final é decisão do Charles (seção 11). Cobrança recomendada por Asaas (Pix sem mensalidade, R$ 1,99 por Pix recebido na tabela padrão, vista em 13/12/2026 numa cópia de 27/10/2026, https://www.asaas.com:443/precos-e-taxas).

**Canais de venda e aquisição (inferidos).** Comunidades brasileiras de Docker, Coolify e Easypanel; conteúdo "como eu cuido de 30 apps sozinho" (caso real da FUSE); integração listada como "app de um clique" em Coolify e Easypanel (instalar o agente); vídeo curto do MCP em ação.

**Funil.** Página com vídeo de 60 s, cadastro grátis, instalação do agente com um comando, primeiro alerta em menos de 10 minutos, convite para conectar o primeiro app pelo kit, oferta do Pro quando passar de 5 apps.

---

## 7. Inventário completo de melhorias

Prioridade: P0 (agora, risco ou bloqueio), P1 (necessário para o objetivo da fase), P2 (importante), P3 (desejável). Esforço: P (até 1 dia), M (2 a 5 dias), G (mais de 1 semana).

| ID | Área | Melhoria | Por que importa | Prio | Esforço | Critério de pronto |
|---|---|---|---|---|---|---|
| FC-001 | infraestrutura | Enviar a correção da volta do deploy (piloto 9f9c5bf) após rebase na main | Hoje um deploy quebrado pode ficar no ar (Q1) | P0 | P | `deploy/deploy.sh` com `unset` das variáveis de imagem; `.github/scripts/testes/deploy.test.sh` 22/22 no CI |
| FC-002 | qualidade | Enviar os 12 testes do módulo Campanhas (piloto 6537526) e o job `test-campanhas` | Módulo sem teste em produção (Q2) | P0 | P | Job `test-campanhas` verde e `build-campanhas` depende dele |
| FC-003 | infraestrutura | Backup diário do SQLite do painel e do volume do Campanhas, com retenção e teste de restauração | Perder o banco perde auditoria, custos, esteira e chaves (Q12) | P0 | M | Cron na VPS gera cópia consistente (`VACUUM INTO`), guarda 14 dias fora da VPS, script de restauração testado no CI |
| FC-004 | produto | Notificações de alerta por e-mail (VeloMail) com agrupamento e silêncio | Alerta crítico ninguém vê (Q3) | P0 | M | Alerta crítico novo gera e-mail em até 2 min; repetição só a cada 6 h; fechar alerta manda "resolvido" |
| FC-005 | qualidade | Padronizar nomes das VPS (A e B) entre README, `apps.json`, agente e mapa de DNS | Alerta com VPS errada leva a ação errada (Q9) | P1 | P | Uma tabela única em `docs/infra.md`; teste confere que todo `vps` do catálogo existe na lista de VPS |
| FC-006 | qualidade | `CLAUDE.md` com arquitetura, comandos, regras (não commitar segredos, deploy só por Actions, testes obrigatórios) | Claude Code precisa de mapa (Q10) | P0 | P | Arquivo na raiz, revisado pelo Charles |
| FC-007 | segurança | Limite de tentativas de login persistido no SQLite (por IP e por usuário) | Reinício zera a proteção (Q4) | P1 | P | Teste: 10 falhas, reinicia o app, a 11ª continua bloqueada |
| FC-008 | segurança | Chave própria para cifrar as chaves coladas (`FUSE_SECRETS_KEY`), com migração das já gravadas | Separar propósitos e permitir girar o segredo do SSO (Q7) | P1 | M | Migração única recifra tudo; trocar `CAMPANHAS_SSO_SECRET` não quebra `/chaves` |
| FC-009 | segurança | Revisar o computador remoto: desligado por padrão (variável), confirmação a cada sessão, registro na auditoria, expiração da chave | Superfície de ataque no painel de produção (Q6) | P1 | M | Sem `REMOTE_ENABLED=1` as rotas respondem 404; cada sessão aparece em `/auditoria` |
| FC-010 | segurança | Sessão com expiração por inatividade e lista de sessões ativas com "sair de todas" | Painel controla produção | P1 | P | Sessão expira em 12 h sem uso; tela lista e encerra sessões |
| FC-011 | segurança | Cabeçalhos de segurança também no Express (HSTS, CSP com nonce) e teste que os confere | Defesa em profundidade além do nginx | P2 | P | Teste HTTP confere cabeçalhos em `/login` e `/` |
| FC-012 | segurança | Validação declarativa de entrada (Zod ou esquema próprio) nas rotas POST | Evitar dados inválidos no banco | P2 | M | Todas as rotas POST com esquema; testes de entrada inválida retornam 400 |
| FC-013 | qualidade | Separar `src/server.js` em `src/app.js` (monta o Express, exporta) e `src/ciclos.js` (coletas) | Testar rotas sem subir ciclos (Q8) | P1 | M | `require('./src/app')` não abre porta nem agenda ciclos; testes usam o app exportado |
| FC-014 | qualidade | Testes de ponta a ponta com Playwright das telas Login, Início, Domínios, Usuários, Financeiro | Matriz: E2E ausente (Q11) | P2 | M | 5 cenários rodando no CI com banco temporário |
| FC-015 | qualidade | Cobertura de testes medida (`node --test --experimental-test-coverage`) e meta de 70% em `src/` | Saber o que não está coberto | P2 | P | Relatório no CI; meta registrada no `CLAUDE.md` |
| FC-016 | qualidade | Atualizar `services/campanhas/package.json` (nome, descrição) e o README do módulo (motor Rust, não Playwright) | Documentação errada confunde (Q15) | P2 | P | Nome `fuse-campanhas`, seção Estrutura correta |
| FC-017 | produto | Catálogo editável pela tela (hoje só por `apps.json` e push) com histórico | Incluir app sem deploy | P2 | M | Criar, editar e arquivar app pela tela; `apps.json` vira semente |
| FC-018 | produto | Implantar o Fuse Admin v1 nos apps que ainda não têm conector, por ordem de receita | Valor do painel depende disso (Q14) | P1 | G | Pelo menos 15 apps com `connector` e métricas aparecendo |
| FC-019 | produto | Tela "Saúde do contrato": para cada app com conector, versão, features anunciadas, última resposta e erro | Saber quando um conector quebra | P2 | P | Tela lista os apps e o resultado de `/capabilities` e `/health` |
| FC-020 | produto | Página de status pública opcional por app (subdomínio `status.`) | Clientes da agência veem incidentes sem ligar | P3 | M | Página estática gerada a partir dos checks, sem dados internos |
| FC-021 | produto | Relatório mensal automático por e-mail: uptime, incidentes, receita, custo, margem por app | O dono recebe o resumo sem abrir o painel | P2 | M | E-mail no dia 1 de cada mês com os números do mês anterior |
| FC-022 | produto | Alertas de disco e RAM com tendência ("disco enche em 9 dias") | Prevenir queda | P2 | M | Regra calcula tendência de 7 dias e abre alerta quando a previsão é menor que 14 dias |
| FC-023 | produto | Certificados: aviso de renovação automática falhando (certbot) a partir da data de validade | SSL vencido derruba confiança | P2 | P | Alerta quando faltam menos de 10 dias e a data não muda em 48 h |
| FC-024 | produto | Domínios: ação "renovar" com link direto para o registrador e campo de custo anual que entra no financeiro | Domínio expirado custou dois apps em dezembro | P1 | P | Cada domínio tem custo anual; vencimento aparece no financeiro do app |
| FC-025 | produto | Integração com outros registradores (Registro.br por e-mail de aviso, GoDaddy) | Nem todo domínio está na Hostinger | P3 | G | Ao menos um registrador além da Hostinger |
| FC-026 | produto | Financeiro: importação de custos recorrentes (VPS, domínios, APIs de IA) e projeção de 12 meses | Margem real | P2 | M | Custos recorrentes geram lançamentos mensais; gráfico de projeção |
| FC-027 | produto | Financeiro: exportar CSV por mês e por app | Contabilidade | P3 | P | Botão gera CSV com receita, custo e margem |
| FC-028 | produto | Esteira: próxima ação com data e lembrete; link para o plano de produto de cada app (`docs/produto/`) | Os planos destes documentos viram trabalho acompanhado | P2 | P | Cartão mostra próxima ação vencida em destaque e link para o plano |
| FC-029 | produto | Fuseco: proposta de ação só com confirmação explícita e registro na auditoria (conferir e testar o fluxo atual) | IA agindo em produção | P1 | P | Teste: proposta sem confirmação não executa; confirmada aparece na auditoria |
| FC-030 | produto | MCP: ferramentas de leitura de domínios, deploys e auditoria; paginação; limites | Claude enxergar tudo que o painel enxerga | P2 | M | Novas ferramentas com testes em `test/mcp.test.js` |
| FC-031 | segurança | MCP: tokens múltiplos com escopo (só leitura, operação) e expiração, em vez de um `MCP_TOKEN` único | Dar ao Claude só o necessário | P1 | M | Tela cria token com escopo; ferramenta de escrita recusa token só leitura |
| FC-032 | produto | Campanhas: decidir o futuro do módulo conforme o plano do ZapFuse e refletir no catálogo | Hoje o item `zapfuse` aponta para `fuse-control` sem domínio | P1 | P | `apps.json` e README coerentes com a decisão |
| FC-033 | infraestrutura | Limites de memória e CPU para todos os contêineres do compose (painel, campanhas, fuseco) | Um serviço não derruba os outros | P1 | P | `deploy/docker-compose.yml` com `mem_limit` e `cpus` em cada serviço |
| FC-034 | infraestrutura | Healthcheck no compose do serviço Campanhas e do Fuseco | Saber quando um subserviço cai | P1 | P | `docker ps` mostra `healthy` nos três |
| FC-035 | infraestrutura | Agente: enviar também versão do kernel, atualizações pendentes e uso por contêiner | Planejar manutenção | P3 | M | Novos campos no relatório e na tela da VPS |
| FC-036 | infraestrutura | Agente: assinatura HMAC do relatório em vez de token fixo | Um token vazado permitiria relatórios falsos | P2 | P | Relatório sem assinatura válida é recusado |
| FC-037 | infraestrutura | Deploy com aprovação manual opcional para o painel (ambiente "production" do GitHub) | Charles faz push frequente; evita deploy acidental | P3 | P | Ambiente com revisor configurável |
| FC-038 | infraestrutura | Log estruturado (JSON) com nível e correlação, e retenção | Diagnosticar falha de ciclo | P2 | M | Logs JSON; ciclo com falha mostra erro na tela de saúde |
| FC-039 | qualidade | Tela "Saúde do painel": última execução de cada ciclo, erros recentes, tamanho do banco | Saber se o próprio painel está coletando | P2 | P | Tela lista os 7 ciclos com horário e erro |
| FC-040 | LGPD | Mapa de dados pessoais que passam pelo painel (usuários dos apps via conector) e política de retenção | O painel exibe nome, e-mail e telefone de usuários de vários apps | P1 | P | Documento em `docs/lgpd.md`; nada pessoal é gravado no banco do painel além do necessário |
| FC-041 | LGPD | Auditoria de leitura: registrar quem abriu o detalhe de um usuário de outro app | Prestação de contas | P2 | P | Abrir `/usuarios/:id` gera linha na auditoria |
| FC-042 | UX | Busca global (apps, domínios, usuários) com atalho de teclado | Velocidade | P3 | M | Atalho abre busca; resultados em menos de 300 ms |
| FC-043 | UX | Modo escuro e claro consistentes e tela de Início que cabe no celular | Uso pelo celular (PWA) | P3 | M | Teste visual em 390 px sem rolagem horizontal |
| FC-044 | UX | Linha do tempo por app (deploys, alertas, ações, mudanças de plano) | Contexto num lugar só | P2 | M | Página do app mostra os últimos 50 eventos |
| FC-045 | UX | Notificações push do PWA para alertas críticos | Avisar no celular sem e-mail | P3 | M | Permissão pedida uma vez; alerta crítico chega como push |
| FC-046 | suporte | Página "Como integrar um app" dentro do painel com o passo a passo do `docs/fuse-admin-v1.md` e teste de conexão | Facilita implantar o contrato | P2 | P | Botão "testar conector" mostra o resultado de `/capabilities` |
| FC-047 | suporte | `docs/runbook.md`: o que fazer em cada tipo de alerta | Responder rápido | P2 | P | Um parágrafo por tipo de alerta, ligado na tela do alerta |
| FC-048 | produto (comercial) | Multi-inquilino: organizações, usuários por organização, todas as tabelas com `org_id` | Pré-requisito para vender | P1 (Fase 3) | G | Teste de isolamento: usuário da org A não lê nada da org B |
| FC-049 | produto (comercial) | Perfis (dono, técnico, financeiro, leitura) com permissões por tela e por ação | Equipes | P1 (Fase 3) | M | Matriz de permissões testada |
| FC-050 | vendas/cobrança | Planos, limites e cobrança recorrente (Asaas: Pix e cartão) com webhooks | Receita | P1 (Fase 3) | G | Assinatura cria, renova, atrasa e cancela; limites aplicados |
| FC-051 | onboarding | Instalador do agente de uma linha com token por servidor e verificação | Primeiro valor em 10 minutos | P1 (Fase 3) | M | Novo servidor aparece no painel menos de 2 min após o comando |
| FC-052 | onboarding | Catálogo inicial sugerido a partir dos contêineres encontrados e dos domínios do registrador | Menos digitação | P2 (Fase 3) | M | Assistente propõe apps a partir do `docker ps` |
| FC-053 | produto (comercial) | Conectores prontos para PaaS: ler apps do Coolify, Easypanel e CapRover por API | Conviver com quem já usa essas ferramentas | P2 (Fase 3) | G | Pelo menos um PaaS importado automaticamente |
| FC-054 | produto (comercial) | Kit Fuse Admin v1 para outras pilhas (Next.js, NestJS, Laravel, Django) | Mais apps integráveis | P2 (Fase 3) | G | Kits publicados com testes da assinatura |
| FC-055 | produto (comercial) | Painel do cliente da agência em marca própria (só os apps daquele cliente) | Agência mostra valor ao cliente | P2 (Fase 3) | G | Cliente entra e vê só seus apps, com logo da agência |
| FC-056 | marketing/SEO | Página do produto em `fusecontrol.com.br` com vídeo, preços e documentação | Aquisição | P1 (Fase 3) | M | Página no ar com Search Console e formulário |
| FC-057 | marketing/SEO | Conteúdo: série "como operamos 31 apps com 2 VPS" (blog do site da agência) | Prova social real | P2 | M | 4 artigos publicados |
| FC-058 | suporte | Termos de uso, política de privacidade e contrato de tratamento de dados para clientes | Exigência legal para vender | P1 (Fase 3) | M | Documentos publicados e aceite registrado no cadastro |
| FC-059 | segurança | Teste de invasão leve (OWASP Top 10) antes de abrir para clientes | Painel com acesso a produção | P1 (Fase 3) | M | Relatório sem achado alto aberto |
| FC-060 | infraestrutura | Trocar SQLite por Postgres só na versão comercial (ou SQLite por inquilino) | Escala e isolamento | P2 (Fase 3) | G | Decisão registrada; migração testada |
| FC-061 | qualidade | Testes de contrato do Fuse Admin v1 reutilizáveis (pacote que qualquer app roda no CI) | Evitar conector quebrado | P2 | M | Pacote roda contra um app e valida rotas, assinatura e formatos |
| FC-062 | produto | Ação em lote no conector (ex.: aprovar todos os pendentes de um app) com motivo único | Produtividade | P3 | P | Seleção múltipla com confirmação e auditoria |

---

## 8. Roteiro em fases

**Fase 0: arrumar a casa (1 a 2 semanas).**
Objetivo: nada quebra sem aviso e o Claude Code tem mapa.
Itens: FC-001, FC-002, FC-003, FC-004, FC-006, FC-005, FC-016.
Critério de saída: deploy com volta testada, Campanhas com testes no CI, backup diário com restauração testada, e-mail de alerta crítico funcionando, `CLAUDE.md` revisado.

**Fase 1: painel interno confiável (2 a 4 semanas).**
Objetivo: o painel vira a fonte única da operação da FUSE.
Itens: FC-007 a FC-010, FC-013, FC-018 (primeiros 5 apps), FC-024, FC-029, FC-031, FC-032, FC-033, FC-034, FC-040.
Critério de saída: 15 apps com conector, MCP com tokens por escopo, segredos com chave própria, nenhum alerta "crítico" sem notificação.

**Fase 2: maturidade (4 a 6 semanas).**
Objetivo: qualidade de produto, ainda interno.
Itens: FC-011, FC-012, FC-014, FC-015, FC-017, FC-019, FC-021, FC-022, FC-023, FC-026, FC-028, FC-030, FC-036, FC-038, FC-039, FC-041, FC-044, FC-046, FC-047, FC-061.
Critério de saída: nota da matriz acima de 75; E2E verde; relatório mensal chegando por e-mail.

**Fase 3: versão comercial (se aprovada, 2 a 3 meses).**
Objetivo: vender o Fuse Control Cloud.
Itens: FC-048 a FC-060, FC-020, FC-025, FC-027, FC-035, FC-042, FC-043, FC-045, FC-057, FC-062.
Critério de saída: 10 contas de teste externas ativas por 30 dias, 3 pagantes, nenhum incidente de isolamento.

---

## 9. Plano de execução para o Claude Code

Regras gerais para todas as tarefas: trabalhar numa branch por tarefa; rodar `npm test` na raiz e, quando tocar o módulo, `cd services/campanhas && npm test`; não commitar segredos nem `.env`; um push na `main` dispara deploy em produção, então abrir PR e esperar o Charles. O repositório não tem `CLAUDE.md` hoje; a tarefa 3 cria.

### Tarefa 1: aplicar a correção da volta do deploy
- **Objetivo:** fazer a volta para a versão anterior funcionar de verdade.
- **Fecha:** FC-001.
- **Arquivos:** `deploy/deploy.sh`, `.github/scripts/testes/deploy.test.sh` (novo), `.github/workflows/deploy.yml`.
- **Passos:** aplicar o patch `26-pilots/fuse-control/0001-deploy-volta-anterior.patch` (conferir com `SHA256SUMS`) sobre a main atual; resolver conflitos; rodar o teste.
- **Aceite:** teste do deploy 22/22; workflow com o teste no job `test`.
- **Como testar:** `bash .github/scripts/testes/deploy.test.sh`; `shellcheck deploy/deploy.sh`.
- **Prompt para o Claude Code:**
```
Neste repositório fuse-control, aplique o patch 0001-deploy-volta-anterior.patch (vou colar o conteúdo ou o caminho) sobre a main atual. O objetivo: em deploy/deploy.sh, gravar as imagens novas em images.env.new, fazer pull, só então mover para images.env; dar unset em FUSE_CONTROL_IMAGE e CAMPANHAS_IMAGE antes do docker compose (o compose prioriza o ambiente sobre o --env-file); se o up falhar ou o /healthz não responder, voltar para a imagem anterior e conferir de novo; guardar a quebrada em images.env.failed. Inclua o teste .github/scripts/testes/deploy.test.sh com docker, curl e sleep falsos e chame-o no job test do .github/workflows/deploy.yml. Rode o teste e o shellcheck. Não faça push na main; abra uma branch fix/deploy-volta e me mostre o diff.
```

### Tarefa 2: testes do módulo Campanhas no CI
- **Objetivo:** nenhum build do Campanhas sem testes verdes.
- **Fecha:** FC-002.
- **Arquivos:** `services/campanhas/src/server.js`, `services/campanhas/test/api.test.js`, `services/campanhas/test/sso.test.js`, `services/campanhas/package.json`, `package.json` da raiz, `.github/workflows/deploy.yml`.
- **Passos:** aplicar `26-pilots/fuse-control/0002-testes-campanhas.patch`; garantir que `server.js` só abre porta e ciclos com `require.main === module`; job `test-campanhas`; `build-campanhas` com `needs: test-campanhas`.
- **Aceite:** 12/12 no módulo e os testes da raiz continuam passando.
- **Como testar:** `npm test` na raiz; `cd services/campanhas && npm ci && npm test`.
- **Prompt para o Claude Code:**
```
No fuse-control, aplique o patch 0002-testes-campanhas.patch. Em services/campanhas/src/server.js, exporte o app Express e só abra a porta e inicie os ciclos (engine, outreach) quando rodar como node src/server.js. Adicione test/api.test.js (contatos, envio, opt-out, isolamento entre usuários, com SQLite temporário em DATA_DIR e WhatsApp falso) e test/sso.test.js (sem header, assinatura errada, outro segredo e token vencido recusados; token válido entra; cadastro e login próprios fechados no modo SSO). Ajuste o package.json da raiz para node --test 'test/**/*.test.js'. No deploy.yml crie o job test-campanhas e faça build-campanhas depender dele. Rode tudo e me mostre os resultados. Branch test/campanhas, sem push na main.
```

### Tarefa 3: CLAUDE.md do repositório
- **Objetivo:** dar ao Claude Code o mapa do projeto e as regras.
- **Fecha:** FC-006.
- **Arquivos:** `CLAUDE.md` (novo).
- **Passos:** descrever pastas (`src/`, `src/routes/`, `services/campanhas/`, `agent/`, `deploy/`, `desktop/`, `connector-kit/`), comandos, variáveis de ambiente (só nomes), regras de deploy, padrão de testes, padrão de texto da interface (português, sem jargão).
- **Aceite:** Charles revisa e aprova.
- **Como testar:** abrir uma sessão nova do Claude Code e pedir "explique como rodar os testes"; a resposta deve vir do arquivo.
- **Prompt para o Claude Code:**
```
Crie um CLAUDE.md na raiz do fuse-control. Leia README.md, package.json, apps.json, docs/fuse-admin-v1.md, src/server.js, src/routes/*.js, services/campanhas/README.md, deploy/ e .github/workflows/deploy.yml. Escreva em português: o que o painel faz, mapa das pastas, como rodar local (npm install, npm test, npm start com AGENT_TOKEN e SETUP_TOKEN de teste), como rodar os testes do módulo Campanhas, a regra de que push na main faz deploy em produção (sempre branch e PR), a lista de variáveis de ambiente apenas pelo nome (nunca valores), o contrato Fuse Admin v1, e as convenções de código (CommonJS, Node 22, node:test, HTML gerado em src/views.js, textos da interface em português simples). Não invente nada que não esteja no código; marque dúvidas como TODO.
```

### Tarefa 4: notificação de alertas por e-mail
- **Objetivo:** alerta crítico chega por e-mail.
- **Fecha:** FC-004.
- **Arquivos:** `src/monitor.js` (`syncAlerts`), `src/notify.js` (novo), `src/db.js` (tabela de envios), `src/routes/velomail.js` ou conector do VeloMail, `test/notify.test.js` (novo).
- **Passos:** função pura que decide o que enviar (novo crítico, escalou para crítico, resolvido) com janela de silêncio; envio pelo VeloMail usando o conector existente; variável `ALERT_EMAIL_TO`; tela de ajustes para ligar e desligar.
- **Aceite:** teste com relógio falso: crítico novo envia 1 e-mail; repetido em 1 h não envia; resolvido envia "resolvido".
- **Como testar:** `node --test test/notify.test.js`; em homologação, derrubar um contêiner de teste.
- **Prompt para o Claude Code:**
```
No fuse-control, os alertas são calculados em src/monitor.js (computeProblems e syncAlerts) e gravados na tabela alerts, mas ninguém é avisado fora do painel. Crie src/notify.js com uma função pura decidir(anteriores, atuais, agora, envios) que devolve a lista de mensagens: alerta crítico novo, alerta que subiu para crítico, e alerta resolvido; sem repetir o mesmo alerta antes de 6 horas. Grave os envios numa tabela nova alert_notifications em src/db.js. Envie por e-mail pelo VeloMail usando o conector já usado em src/routes/velomail.js (descubra a rota de envio lendo o código; se não houver, pare e me diga). Destinatário em ALERT_EMAIL_TO. Chame a notificação logo depois de syncAlerts no ciclo evaluate de src/server.js. Escreva test/notify.test.js cobrindo os quatro casos com relógio falso. Não envie e-mail real nos testes.
```

### Tarefa 5: backup do SQLite com restauração testada
- **Objetivo:** recuperar o painel em caso de perda da VPS.
- **Fecha:** FC-003.
- **Arquivos:** `deploy/backup.sh` (novo), `deploy/restore.sh` (novo), `deploy/setup-host.sh`, `.github/scripts/testes/backup.test.sh` (novo).
- **Passos:** cópia consistente com `sqlite3 .backup` ou `VACUUM INTO` dentro do contêiner; compactar; reter 14 dias; enviar para armazenamento fora da VPS (decisão do Charles: outra VPS, bucket S3 compatível); cron diário instalado pelo `setup-host.sh`.
- **Aceite:** teste cria banco falso, faz backup, apaga, restaura e confere linhas.
- **Como testar:** `bash .github/scripts/testes/backup.test.sh`.
- **Prompt para o Claude Code:**
```
No fuse-control, crie deploy/backup.sh e deploy/restore.sh. O backup roda na VPS, faz cópia consistente do banco SQLite do painel (descubra o caminho em src/db.js e no deploy/docker-compose.yml) e do banco do serviço Campanhas (services/campanhas/src/db.js, volume de dados), usando VACUUM INTO, compacta com gzip, guarda em /root/fuse-control/backups com nome por data e apaga os de mais de 14 dias. Deixe um gancho BACKUP_REMOTE (vazio por padrão) para copiar para fora da VPS, sem implementar provedor. restore.sh recebe o arquivo e restaura com o contêiner parado. Instale o cron diário em deploy/setup-host.sh. Escreva .github/scripts/testes/backup.test.sh que cria um banco de exemplo, faz backup, restaura e confere a contagem de linhas; rode no job test do deploy.yml. shellcheck limpo.
```

### Tarefa 6: separar app e ciclos
- **Objetivo:** testar rotas sem efeitos colaterais.
- **Fecha:** FC-013.
- **Arquivos:** `src/server.js`, `src/app.js` (novo), `src/ciclos.js` (novo), testes que hoje sobem o servidor.
- **Passos:** mover a montagem do Express para `app.js` (exporta `criarApp(ctx)`), mover `every(...)` para `ciclos.js`, deixar `server.js` só com `listen` e início dos ciclos.
- **Aceite:** todos os testes passam; `require('./src/app')` não agenda nada.
- **Como testar:** `npm test`; teste novo que confere que nenhum timer fica pendurado.
- **Prompt para o Claude Code:**
```
Refatore o fuse-control sem mudar comportamento: hoje src/server.js monta o Express, define rotas, e agenda 7 ciclos (domínios, deploys, registros, créditos de IA, pulso, análise do assistente, ícones, evaluate). Crie src/app.js exportando criarApp(ctx) que só monta o app e as rotas; crie src/ciclos.js exportando iniciarCiclos(ctx); deixe src/server.js chamando os dois e o listen. Ajuste os testes para usar criarApp. Adicione um teste que importa src/app.js e verifica que o processo termina sem timers pendentes. Rode npm test e mostre o resultado. Não mude textos nem rotas.
```

### Tarefa 7: limite de tentativas persistente
- **Fecha:** FC-007. **Arquivos:** `src/server.js` (ou `src/app.js` após a tarefa 6), `src/db.js`, `test/auth.test.js`.
- **Aceite:** 10 falhas bloqueiam por 15 min mesmo após reiniciar.
- **Como testar:** `node --test test/auth.test.js`.
- **Prompt para o Claude Code:**
```
No fuse-control, o limite de tentativas de login (função tooMany em src/server.js) fica em memória e zera quando o contêiner reinicia. Mova para uma tabela login_attempts no SQLite (src/db.js), contando falhas por IP e por usuário numa janela de 15 minutos, com limpeza das antigas. Mantenha a mensagem atual. Escreva teste em test/auth.test.js que faz 10 falhas, recria o app com o mesmo banco e confirma que a 11ª tentativa recebe 429.
```

### Tarefa 8: chave própria para os segredos do painel
- **Fecha:** FC-008. **Arquivos:** `src/secrets.js`, `src/routes/chaves.js`, `test/chaves.test.js`, `README.md` (tabela de secrets), `.github/workflows/deploy.yml` (nova variável).
- **Aceite:** com `FUSE_SECRETS_KEY` definida, as chaves gravadas com a derivação antiga são recifradas uma vez; trocar `CAMPANHAS_SSO_SECRET` depois não quebra nada.
- **Prompt para o Claude Code:**
```
No fuse-control, src/secrets.js deriva a chave de cifra (HKDF) de CAMPANHAS_SSO_SECRET. Crie a variável FUSE_SECRETS_KEY (32+ caracteres) como chave própria. Na inicialização: se FUSE_SECRETS_KEY existir e houver linhas cifradas com a chave antiga, decifre com a antiga e recifre com a nova numa transação, e marque a versão da cifra em cada linha. Sem FUSE_SECRETS_KEY, continue como hoje e escreva um aviso no log. Atualize a tabela de secrets do README e passe a variável no deploy.yml (só o nome, eu cadastro o valor). Testes: migração, leitura depois da migração, e que trocar CAMPANHAS_SSO_SECRET depois não impede abrir as chaves.
```

### Tarefa 9: computador remoto desligado por padrão e auditado
- **Fecha:** FC-009. **Arquivos:** `src/routes/remoto.js`, `src/audit.js`, `test/remoto.test.js`.
- **Aceite:** sem `REMOTE_ENABLED=1` todas as rotas `/remoto` e `/api/remoto` respondem 404; cada abertura de sessão e cada comando gravam auditoria.
- **Prompt para o Claude Code:**
```
No fuse-control, o módulo de computador remoto (src/routes/remoto.js) fica sempre ligado se REMOTE_TOKEN existir. Faça: só registrar as rotas quando REMOTE_ENABLED=1; registrar na auditoria (src/audit.js) quem abriu a tela remota e cada comando enviado (tipo do comando, sem conteúdo digitado); encerrar a sessão de controle após 15 minutos sem comando. Atualize test/remoto.test.js com os casos ligado e desligado. Não altere o desktop/fuse-remoto.py.
```

### Tarefa 10: tokens do MCP com escopo
- **Fecha:** FC-031. **Arquivos:** `src/routes/mcp.js`, `src/db.js`, nova tela em `src/routes/chaves.js` ou `src/routes/mcp.js`, `test/mcp.test.js`.
- **Aceite:** token "leitura" lista apps e recebe erro em `acao_usuario` e `mover_esteira`; token "operação" executa e a auditoria mostra o nome do token.
- **Prompt para o Claude Code:**
```
No fuse-control, o MCP (src/routes/mcp.js) aceita um único MCP_TOKEN com poder total. Crie uma tabela mcp_tokens (nome, hash SHA-256, escopo 'leitura' ou 'operacao', criado_em, expira_em, ultimo_uso). Tela no painel para criar (mostra o token uma vez), listar e revogar. As ferramentas que alteram algo (acao_usuario, mover_esteira e outras que você achar) exigem escopo 'operacao'. A auditoria grava o nome do token como actor. Mantenha MCP_TOKEN funcionando como token de operação legado, com aviso no log. Testes em test/mcp.test.js para os dois escopos e para token expirado.
```

### Tarefa 11: padronizar VPS e catálogo
- **Fecha:** FC-005, FC-032. **Arquivos:** `README.md`, `apps.json`, `agent/install-agent.sh`, `docs/infra.md` (novo), `test/catalogo.test.js` (novo).
- **Aceite:** um teste confere que todo app tem `vps` válida, ids únicos, e domínios sem duplicata; README e `docs/infra.md` usam os mesmos nomes do mapa de DNS.
- **Prompt para o Claude Code:**
```
No fuse-control há confusão de nomes de VPS: o README chama 72.60.10.108 de "VPS B", mas o mapa de DNS da auditoria chama esse IP de VPS-A, e o apps.json coloca fuse-acesso na A. Crie docs/infra.md com uma tabela única (nome, IP, provedor, o que roda) e deixe um TODO para eu confirmar cada linha antes do merge. Ajuste o README para apontar para docs/infra.md. Crie test/catalogo.test.js que valida o apps.json: ids únicos, vps em {A, B}, domínios sem repetição entre apps, connector começando com https://. Não altere valores do apps.json sem me perguntar; liste as divergências encontradas.
```

### Tarefa 12: limites e healthchecks no compose
- **Fecha:** FC-033, FC-034. **Arquivos:** `deploy/docker-compose.yml`, `services/campanhas/Dockerfile`.
- **Aceite:** `docker compose config` válido; cada serviço com `mem_limit`, `cpus` e `healthcheck`.
- **Prompt para o Claude Code:**
```
No fuse-control, em deploy/docker-compose.yml, adicione mem_limit, cpus e healthcheck para os serviços do painel, do Campanhas e do Fuseco. Use os endpoints de saúde que já existem (/healthz no painel, /health no Campanhas; para o Fuseco descubra pela imagem ou deixe um TODO). Proponha limites conservadores e liste-os no PR para eu aprovar. Rode docker compose -f deploy/docker-compose.yml config para validar.
```

### Tarefa 13: domínios com custo e vencimento no financeiro
- **Fecha:** FC-024. **Arquivos:** `src/domains.js`, `src/routes/dominios.js`, `src/finance.js`, `test/dominios.test.js`, `test/finance.test.js`.
- **Aceite:** domínio com custo anual aparece como custo mensal (anual dividido por 12) no app dono; vencimento em menos de 30 dias aparece no Início.
- **Prompt para o Claude Code:**
```
No fuse-control, acrescente custo anual (centavos) e app dono a cada domínio (src/domains.js, tabela domains em src/db.js). Na tela Domínios (src/routes/dominios.js), permita editar o custo. Em src/finance.js, some o custo mensal (anual/12, arredondado) ao custo do app dono. Mantenha as funções de finance puras e cubra com testes em test/finance.test.js e test/dominios.test.js.
```

### Tarefa 14: testes de ponta a ponta
- **Fecha:** FC-014. **Arquivos:** `e2e/` (novo), `package.json`, `.github/workflows/deploy.yml`.
- **Aceite:** 5 cenários (login com TOTP calculado no teste, Início, Domínios, Usuários com conector falso, Financeiro) verdes no CI.
- **Prompt para o Claude Code:**
```
Adicione testes de ponta a ponta com Playwright ao fuse-control em e2e/. Suba o app com banco temporário e SETUP_TOKEN de teste, crie o admin pelo /setup, calcule o código TOTP no próprio teste usando src/auth.js, e cubra: login, Início, Domínios, Usuários (com um servidor falso que implementa o Fuse Admin v1 usando connector-kit/fuse-admin-express.js) e Financeiro. Script npm run e2e. Novo job e2e no deploy.yml que roda antes do build. Peça minha confirmação antes de adicionar a dependência @playwright/test.
```

Tarefas seguintes (uma por PR, na ordem do roteiro): FC-010, FC-011, FC-012, FC-015, FC-016, FC-017, FC-018 (um app por PR, no repositório de cada app), FC-019, FC-021, FC-022, FC-023, FC-026, FC-028, FC-029, FC-030, FC-036, FC-038, FC-039, FC-040, FC-041, FC-044, FC-046, FC-047, FC-061. Para cada uma, use o modelo de prompt: "No fuse-control, implemente o item FC-0XX do docs/produto/PLANO-DE-PRODUTO.md: [melhoria]. Critério de pronto: [critério]. Escreva testes, rode npm test, branch própria, sem push na main."

---

## 10. Métricas de sucesso

| Métrica | Hoje | Meta Fase 1 | Meta Fase 2 |
|---|---|---|---|
| Alertas críticos com notificação fora do painel | 0% | 100% | 100% |
| Tempo entre problema e aviso (mediana) | indefinido | menos de 5 min | menos de 2 min |
| Apps com conector Fuse Admin v1 | 12 de 31 | 15 | 25 |
| Domínios expirados sem decisão registrada | 2 em dez/2026 | 0 | 0 |
| Testes automatizados (raiz + módulo) | 55 + 0 na main | 70 + 12 | 100 + 30, com E2E |
| Nota da matriz de maturidade | 55 | 65 | 75 |
| Deploys com volta automática testada | não | sim | sim |
| (Fase 3) Contas externas ativas em 30 dias | 0 | n/a | 10 |
| (Fase 3) Conversão grátis para pago | n/a | n/a | 10% |

---

## 11. Riscos, dependências e decisões do Charles

**Decisões que só o Charles pode tomar.**
1. Autorizar o envio (push) das correções do piloto na main (tarefas 1 e 2). Cada push faz deploy em produção.
2. Onde guardar os backups fora da VPS (outra VPS, bucket S3 compatível, Google Drive) e criar a conta ou chave.
3. Endereço de e-mail que recebe os alertas e confirmação de que o VeloMail pode enviar para ele.
4. Manter ou desligar o computador remoto em produção.
5. Confirmar a tabela de VPS (nome, IP) da tarefa 11.
6. Aprovar a Fase 3 (versão comercial), o preço final e registrar `fusecontrol.com.br`.
7. Decidir o futuro do módulo Campanhas (ver plano do ZapFuse).
8. Cadastrar os novos secrets (`FUSE_SECRETS_KEY`, `ALERT_EMAIL_TO` e outros) no GitHub; o Claude Code só usa os nomes.

**Riscos.**
- O Charles faz push frequente na main: cada tarefa precisa de rebase antes do PR (registro do piloto).
- O painel concentra acesso a produção (SSH no deploy, conector com poder de bloquear usuários, controle remoto): um vazamento de sessão é grave. Mitigação: FC-007 a FC-011, FC-031.
- Dependência de APIs externas (Hostinger, GitHub, OpenRouter para preços de modelos em `src/ai.js`): mudança de API quebra coletas em silêncio. Mitigação: FC-039.
- Versão comercial exige reescrita multi-inquilino (FC-048), que é o item mais caro do inventário.

---

## 12. Fontes

Consultadas em 12 e 13/12/2026 (a ferramenta de leitura devolveu cópias guardadas; a data da cópia aparece quando era antiga).

- Coolify Cloud: https://coolify.io/cloud
- Easypanel, preços: https://easypanel.io/pricing
- Dokploy, preços: https://dokploy.com/pricing
- CapRover: https://caprover.com/
- UptimeRobot, preços: https://uptimerobot.com/pricing/
- Hostinger VPS com Easypanel: https://hostinger.com/vps/easypanel-hosting
- ABES, mercado brasileiro de TI 2025 e previsão 2026 (01/04/2026): https://abes.org.br/brasil-mantem-lideranca-em-ti-na-america-latina-cresce-acima-da-expectativa-em-2025-mas-desacelera-ritmo-de-crescimento-neste-ano-e-consolida-nova-fase-do-mercado-aponta-estudo-da-abes/
- MCP Apps como extensão oficial (26/01/2026): https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps/
- Asaas, preços e taxas (cópia de 27/10/2026): https://www.asaas.com:443/precos-e-taxas
- Disponibilidade de domínio: ferramenta `domains_availability_check` da Hostinger, 13/12/2026.
- Dados internos: `27-planos-de-produto/_contexto/fuse-control.md`, `26-pilots/fuse-control/REGISTRO.md`, código do repositório no commit 522770b.
