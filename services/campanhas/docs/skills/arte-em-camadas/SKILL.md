---
name: arte-em-camadas
description: Cria artes estáticas (post de feed, story, anúncio, carrossel, capa) EDITÁVEIS no Estúdio do ZapFuse - fundo gerado sem texto, elementos separados, textos de verdade e o logo original, montados em camadas pelo MCP (criar_arte). Use para qualquer pedido de arte, post, imagem com texto, banner ou carrossel.
---

# Arte em camadas (editável no Estúdio)

Toda arte é montada em camadas no formato `zapfuse-arte` e salva pelo MCP do ZapFuse. Assim o usuário abre no
editor do Estúdio e muda texto, cor, posição ou logo sem gerar de novo. O formato completo está em `formato.md`,
nesta mesma pasta (leia antes da primeira arte). **Imagem chapada (tudo dentro de uma imagem só) só se o usuário pedir.**

## Fluxo padrão

1. **Entenda a marca.** Leia o guia (AGENTS.md / CLAUDE.md da pasta) e veja o acervo em `marca/`. Cores e fontes do
   guia mandam. Se ajudar, `listar_modelos` mostra modelos prontos por tipo de peça (oferta, depoimento, aviso,
   evento, antes e depois, dica/carrossel, lançamento, citação).
2. **Fundo / cena com $imagegen, SEM NENHUM texto, letra, número, logo ou marca d'água.** No tamanho da arte
   (feed 1080x1350, quadrado 1080x1080, story 1080x1920), com as imagens do acervo como referência de estilo e cor.
   Deixe áreas calmas onde o texto vai entrar (ex.: "espaço vazio no terço de cima para título").
   Salve o resultado em `camadas/` (ex.: `camadas/fundo.png`). Não salve camadas em `saida/` (saida/ vira peça pronta).
3. **Elementos separados quando fizer sentido** (produto, pessoa, ícone, selo, tela do app): um $imagegen por
   elemento, pedindo fundo transparente. Se vier com fundo, chame `remover_fundo` com `marca` e `arquivo`
   (ex.: `"camadas/produto.png"`): devolve a versão sem fundo em Mídias (use `"midia:<id>"`).
4. **Monte o JSON** (`formato.md`):
   - `fundo.imagem`: a cena gerada (`"arquivo:camadas/fundo.png"`).
   - Elementos como camadas `imagem`.
   - **Textos de verdade** (camadas `texto`), nunca dentro da imagem: título curto e forte, apoio, chamada para ação.
     Hierarquia clara (título 80 a 130 px numa arte de 1080 de largura; apoio 34 a 48 px; botão 40 a 56 px).
     Fontes do guia da marca ou do Google Fonts (ex.: "Montserrat", "Bricolage Grotesque", "Inter").
   - **Contraste**: texto sobre foto pede faixa, retângulo com degradê (escuro → transparente) atrás, `sombra` ou
     `contorno`. Degradê no texto só em título grande.
   - **Logo ORIGINAL do acervo** como camada `imagem` com `"src": "midia:<id>"` (o id está na lista do acervo do guia,
     ex.: `marca/logo-12.png` = `midia:12`). Nunca gere, redesenhe, recolora ou distorça o logo. Só `largura`
     (mantém a proporção), com margem de pelo menos 48 px da borda.
   - Formas para faixas, botões, selos (`retangulo` com `cantos`, `selo`, `linha`).
   - Margens de 64 a 80 px; em story deixe 250 px livres em cima e embaixo.
   - Dê `nome` claro a cada camada ("Título", "Preço", "Botão", "Logo"): é por ele que se edita depois.
5. **Salve**: `criar_arte` com `marca`, `nome` e `arte`. A resposta traz o id, a imagem renderizada e o caminho do
   PNG (`png`). A arte aparece sozinha no Estúdio, aberta no editor.
6. **Confira olhando a imagem** (a resposta já mostra; ou abra o arquivo de `png`): texto cortado ou fora da arte,
   pouco contraste, texto em cima do rosto/produto, logo deformado ou cortado, erro de português, tudo apertado.
   Corrija com `editar_arte`: `mudancas` por nome de camada (`{"camada": "Título", "texto": "...", "tamanho": 96}`,
   `"cor"`, `"oculta": true`, `"x"`, `"y"`, `"largura"`) ou o JSON inteiro em `arte`. Confira de novo.
7. Responda curto: o que fez e o nome da arte. Não copie o PNG para `saida/` (a arte já está em Mídias).

## Imagens na arte

- `"midia:<id>"`: qualquer imagem de Mídias (acervo, peças, sem fundo).
- `"arquivo:<caminho>"`: arquivo que você gerou nesta pasta da marca (ex.: `"arquivo:camadas/fundo.png"`) ou em
  `$CODEX_HOME/generated_images/` (caminho completo). Ao salvar, o ZapFuse põe o arquivo em Mídias e troca por
  `midia:<id>`. PNG, JPG ou WEBP, até 25 MB. Caminho fora dessas pastas é recusado.
- Links da internet não são aceitos: baixe antes com `subir_midia_por_link`.

## Modelos prontos

`listar_modelos` -> `criar_arte` com `modelo` (id) e `mudancas` com os textos novos. O modelo já vem com as cores,
fontes e o logo da marca. Bom para pedidos rápidos; para campanha especial, crie do zero com fundo gerado.

## Carrossel

Use `"versao": 2` e `"paginas": [{ "fundo": {...}, "camadas": [...] }, ...]` (até 20 páginas, mesmo tamanho).
Capa com gancho forte, uma ideia por página, última página com chamada para ação. Mantenha o mesmo estilo em todas.
`exportar_arte` com `formato` png gera um PNG por página (numerados) em Mídias; `pdf` gera um PDF com todas.

## Ferramentas do MCP "zapfuse"

`listar_modelos`, `criar_arte`, `ver_arte`, `editar_arte`, `exportar_arte`, `listar_artes`, `apagar_arte`,
`remover_fundo`, `guia_arte` (o formato completo), `ver_marca`.
