# ZapFuse

Aplicação web **multiusuário** (cadastro com e-mail e senha) para **comunicação de qualidade pelo WhatsApp**: poucas mensagens por dia, espalhadas em horário comercial, para quem você quer falar — e mensagens agendadas para grupos. **Não é para envio em massa.**

- Conecta ao WhatsApp **sem navegador**, com um motor próprio em Rust (pasta `motor/`, sobre o [whatsapp-rust](https://github.com/oxidezap/whatsapp-rust), MIT, o mesmo protocolo do ZapFast), e mostra o **QR Code** na própria página. A sessão fica salva.
- Cada usuário tem seu próprio WhatsApp, contatos, campanhas, agendamentos e histórico.
- Tudo roda no servidor: os envios continuam com a página fechada.

## Requisitos

- Node.js 22 ou superior
- Rust 1.95 ou superior (só para compilar o motor do WhatsApp)

## Instalação

```bash
npm install
npx playwright install chromium   # só para desenhar artes
cargo build --release --manifest-path motor/Cargo.toml   # uns 15 minutos na primeira vez
```

## Uso

```bash
npm start
```

Abra http://localhost:3000, crie sua conta e leia o QR Code (botão de conexão no topo → WhatsApp no celular → Aparelhos conectados → Conectar aparelho). A tela tem cinco abas:

### Hoje

O painel do dia: quantas mensagens de campanha saíram e qual o limite de hoje, quando sai a próxima, o andamento de cada período do dia, a **saúde do número** (verde, amarelo, vermelho), os agendamentos de hoje e o histórico **"O que aconteceu"** (pausas, pedidos de saída, falhas, agendamentos enviados). O botão **Ligar envio automático** liga e desliga o envio das campanhas.

### Campanhas

Cada campanha tem **nome, mensagem, imagem opcional, ordem (texto/imagem) e a sua lista**. Só as **ativas** são enviadas, todas juntas dentro do limite diário. Quem recebe: **por etiqueta** (vazio = todos), **colando números** ou pela aba Contatos. A prévia em forma de celular mostra a mensagem como ela vai chegar. Quando todos da lista são atendidos, a campanha fica **Concluída**.

Variáveis no texto: `{periodo}` vira "Bom dia" / "Boa tarde" / "Boa noite" (horário de Brasília); `{nome}` vira o primeiro nome; `{nome_completo}` o nome inteiro.

### Como o envio automático decide

- **Limite por dia** (padrão 30) dividido entre **períodos** (padrão 9h–12h 30%, 13h–17h30 45%, 17h30–20h 25%), **só nos dias permitidos** (padrão segunda a sábado). Nada sai fora dos períodos. O que não sair de manhã passa para a tarde.
- Dentro do período, as mensagens são **espalhadas até o fim dele, com sorteio**, nunca com menos que o intervalo mínimo (padrão 90 s).
- **Aquecimento por WhatsApp** (ligado por padrão): cada número começa com 5 por dia e sobe 5 a cada dia que correu bem, até o limite. O total do dia é a soma. Número barrado pelo WhatsApp descansa e volta com metade; dois barrados em 3 dias param tudo.
- **Descanso**: a mesma pessoa não recebe outra campanha em menos de 7 dias.
- **Prioridade** para quem já conversou com você (tem conversa aberta, veio de "Das conversas" ou respondeu).
- **Erros**:
  - número sem WhatsApp → marcado e nunca mais tentado; segue para o próximo;
  - **código 463** (WhatsApp impedindo conversas novas) → **pausa até o próximo período do dia seguinte** e corta o limite pela metade; se repetir em 3 dias, pausa 3 dias. Ninguém é marcado como falha;
  - falha passageira → tenta de novo em 30 min (até 3 vezes);
  - 3 falhas seguidas → pausa de 2 horas;
  - WhatsApp desconectado → espera e avisa no painel.
- **Respostas**: quem responde fica marcado (e conta na campanha). Quem responde **"sair", "parar", "pare", "stop"...** (lista editável) sai de todas as listas e não recebe mais campanhas.

### Agendamentos

Mensagens que saem **sozinhas no horário marcado**, para um **grupo** ou uma **pessoa**, nos dias escolhidos. Ex.: *questões às 8h e respostas às 20h no grupo*. Cada agendamento tem **conteúdos**:

- **Um diferente por dia, em ordem**: sai o próximo ainda não enviado; avisa quando estiverem acabando.
- **Um por dia, recomeça quando acabar**.
- **Sempre a mesma mensagem**.

Para cadastrar vários de uma vez, separe cada conteúdo com uma linha só com `---`. Se o WhatsApp ou o servidor estiver fora no horário, o envio sai assim que voltar (até 2 h de atraso); depois disso fica para o próximo dia. Agendamentos não contam no limite das campanhas.

### Programados por data, lote e biblioteca de mídia

Em **Agendamentos → Programados por data**, cada envio tem dia e hora certos, para um grupo ou uma pessoa, com texto e mídias (foto, vídeo, áudio, documento — até 100 MB cada, guardados no volume de dados da VPS, na **Biblioteca de mídia**). Crie em lote com **Importar lote**: um arquivo `.json` (exemplo em `public/exemplo-lote.json`) junto com os vídeos e fotos. O lote é validado inteiro antes; com erro, nada é gravado. Formato completo, API e MCP em **/guia.html** (link "Guia" no menu).

### Instagram e Facebook

Em **Ajustes → Instagram e Facebook**, informe o ID e a chave secreta do seu app da Meta e toque em **Conectar com Facebook** (ou cole um token do Explorador da Graph API). Ficam guardados os tokens das Páginas e as contas do Instagram profissional ligadas a elas. Programados com `"rede": "instagram"`/`"facebook"` (tela, lote, API ou MCP) são publicados pela Graph API na hora marcada, sem depender do WhatsApp; a Meta baixa as mídias por um link público assinado e temporário (`/pub/m/...`, 6 h).

### API e IA (MCP)

Em **Ajustes → Chaves de API**, gere uma chave (`Authorization: Bearer zf_...`). Ela vale para a API (`/api/posts/batch`, `/api/media`, `/api/dashboard`...) e para o servidor **MCP** em `POST /mcp`, que dá a uma IA ferramentas para listar grupos, subir mídias, simular e agendar lotes, listar e cancelar programados. A chave não troca senha nem gera outras chaves.

### Verificar números

Conecte um **WhatsApp verificador** (opcional, na janela de conexões): ele **nunca envia mensagens**, só confere devagar (2,5 a 6 s por número) se cada número existe no WhatsApp e traz o nome quando o WhatsApp mostra. Na aba **Verificar**: fila "A verificar", colunas "Têm WhatsApp" (salvar como contatos, com etiquetas; pôr nome nos que faltam) e "Sem WhatsApp". Contatos sem WhatsApp saem das filas de campanha.

### Contatos

Lista única de contatos com **etiquetas** (clientes, interessados...), situação (já conversou, respondeu, pediu para sair, sem WhatsApp) e data do último envio. Em lote: pôr/tirar etiqueta, colocar numa campanha, apagar. Em **Adicionar contatos**: colar a lista (nome e número em qualquer ordem; números sem o 55 recebem o código), buscar no seu WhatsApp (conversas, agenda, grupos) ou trazer quem já recebeu mensagens (desta conta ou de outra conta sua, com e-mail e senha dela).

### Ajustes

Limite diário, intervalo mínimo, dias, períodos e a parte de cada um, aquecimento, dias de descanso e palavras de saída.

- Login com Google é opcional: só aparece se `GOOGLE_CLIENT_ID` for preenchido nos workflows.

## Estrutura

```
src/server.js     API Express + arquivos estáticos
src/whatsapp.js   Automação do WhatsApp Web (Playwright), um cliente por usuário; escuta respostas
src/engine.js     Motor de envio: agendamentos, ritmo das campanhas, aquecimento, pausas e respostas
src/store.js      Campanhas, agendamentos, etiquetas, eventos e a migração da fila antiga para campanha
src/posts.js      Envios programados por data e importação de lote (JSON)
src/social.js     Instagram e Facebook pela Graph API (conexão, regras de cada rede, publicação)
src/media.js      Biblioteca de mídia (upload, download por link com proteção SSRF)
src/checker.js    WhatsApp verificador e fila da página Verificar
src/apikeys.js    Chaves de API (hash SHA-256)
src/mcp.js        Servidor MCP por HTTP para IA
src/guide.js      Formato do lote para a IA
src/db.js         SQLite (usuários, sessões, contatos, histórico e configurações por usuário)
src/auth.js       Cadastro/login com e-mail e senha (scrypt), limite de tentativas, sessão por cookie e Google opcional
src/phone.js      Normalização e leitura da lista de números
public/           Interface web
docker/            Dockerfiles das imagens base (Chromium), deps (node_modules) e motor (WhatsApp)
scripts/vps-deploy.sh  Executado na VPS pelos workflows (pull + up)
data/             Criado em tempo de execução (banco, imagem, sessão) — não versionado
```

## Observações

- Envie apenas para pessoas que esperam receber sua mensagem. Envios em ritmo alto para desconhecidos podem levar ao bloqueio do número pelo WhatsApp.
