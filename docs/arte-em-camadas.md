# Arte em camadas (`zapfuse-arte`, versões 1 e 2)

Formato JSON das artes editáveis do Estúdio. O editor (tela Estúdio) salva e abre neste formato, e o servidor
desenha o mesmo JSON em PNG, JPG ou PDF com **o mesmo código do editor** (`public/arte.js` + Fabric.js numa página
headless). Foi pensado para um agente de IA conseguir escrever à mão.

## Regras gerais

- Medidas em **pixels da arte** (não da tela). Origem no canto de cima à esquerda.
- `x`, `y` = canto de cima à esquerda da caixa da camada **antes de girar**. `angulo` (graus, sentido horário) gira pelo centro da caixa.
- A **primeira** camada da lista fica **atrás**; a última fica na frente.
- Campos opcionais podem ser omitidos. Valores desconhecidos são ignorados.
- Cores: `"#RRGGBB"`, `"#RRGGBBAA"` ou `"rgba(r,g,b,a)"`. Onde aceita cor, também aceita **degradê** (ver abaixo).
- Imagens: sempre de **Mídias** do usuário. Use `"midia:12"` (id), `"#12"` ou o nome do arquivo (`"logo.png"`; vale o mais recente com esse nome). Ao salvar, o servidor troca por `"midia:<id>"`. Links externos não são aceitos.
- Agentes do Estúdio (só pelo MCP: `criar_arte` / `editar_arte`): `"arquivo:camadas/fundo.png"` usa uma imagem gerada na pasta da marca (ou em `$CODEX_HOME/generated_images/`); ela vai para Mídias e vira `"midia:<id>"`. Caminho fora dessas pastas é recusado; até 25 MB; só PNG, JPG ou WEBP.
- Limites: largura/altura de 16 a 5000; até 20 páginas; até 500 camadas (somando as páginas); grupos até 6 níveis; texto até 5000 letras por camada; JSON até 1,5 MB.

## Documento

```text
{
  "formato": "zapfuse-arte",   obrigatório
  "versao": 1,                 obrigatório
  "largura": 1080, "altura": 1350,
  "fundo": { ... },            cor, degradê ou imagem (cobre a arte toda)
  "camadas": [ ... ]
}
```

### Carrossel (versão 2)

Várias páginas do mesmo tamanho numa arte só. No lugar de `fundo` e `camadas`, use `paginas`:

```text
{
  "formato": "zapfuse-arte",
  "versao": 2,
  "largura": 1080, "altura": 1350,
  "paginas": [
    { "fundo": { ... }, "camadas": [ ... ] },   página 1 (capa)
    { "fundo": { ... }, "camadas": [ ... ] }    página 2 ...
  ]
}
```

A versão 1 continua valendo (é uma arte de uma página). O editor salva como versão 1 quando só há uma página.
Export: PNG/JPG de uma página (`pagina`, 1 = primeira) ou PDF com todas; no editor, "Baixar PNG/JPG" baixa um
arquivo por página (`nome-01.png`, `nome-02.png`...).

### Fundo

| Campo | Exemplo | O que faz |
|---|---|---|
| `cor` | `"#ffffff"` | Cor sólida (padrão branco). |
| `degrade` | `{ "tipo": "linear", "angulo": 180, "cores": [...] }` | Degradê no lugar da cor. |
| `imagem` | `"midia:12"` | Imagem cobrindo a arte inteira (corta o que sobrar, centralizada). |

### Degradê

```json
{ "tipo": "linear", "angulo": 135, "cores": [ { "pos": 0, "cor": "#1E3A8A" }, { "pos": 1, "cor": "#FACC15" } ] }
```

- `tipo`: `"linear"` ou `"radial"` (do centro para fora).
- `angulo` (só linear) igual ao CSS: `180` = de cima para baixo, `90` = da esquerda para a direita.
- `cores`: 2 ou mais paradas, `pos` de 0 a 1.

### Campos comuns a todas as camadas

| Campo | Tipo | Padrão |
|---|---|---|
| `tipo` | `texto`, `imagem`, `retangulo`, `elipse`, `linha`, `seta`, `estrela`, `poligono`, `selo`, `grupo` | — |
| `nome` | nome que aparece no painel de camadas | — |
| `x`, `y` | número | 0 |
| `largura`, `altura` | número | 300 |
| `angulo` | graus | 0 |
| `opacidade` | 0 a 1 | 1 |
| `sombra` | `{ "cor": "rgba(0,0,0,.45)", "desfoque": 16, "x": 0, "y": 6 }` | sem sombra |
| `oculta` | `true` esconde | false |
| `travada` | `true` não deixa mover no editor | false |

### `texto`

A caixa tem `largura` fixa; a altura cresce com o texto (quebra de linha automática; `\n` força quebra).

| Campo | Exemplo | Padrão |
|---|---|---|
| `texto` | `"Natal com 50% off"` | — |
| `fonte` | qualquer família do Google Fonts (`"Montserrat"`), uma fonte enviada pelo usuário ou `Arial`/`Georgia`/`Impact` | Arial |
| `tamanho` | 96 | 64 |
| `peso` | 100 a 900 (400 normal, 700 negrito) | 400 |
| `italico` | true | false |
| `sublinhado` | true | false |
| `cor` | cor ou degradê | `#000000` |
| `alinhamento` | `esquerda`, `centro`, `direita`, `justificado` | esquerda |
| `contorno` | `{ "cor": "#ffffff", "espessura": 6 }` | sem contorno |
| `destaque` | cor do fundo atrás de cada linha (marca-texto) | sem |
| `espacamento` | espaço entre letras em milésimos do tamanho (100 = 0,1 em) | 0 |
| `entrelinhas` | 1.16 | 1.16 |

### `imagem`

| Campo | Exemplo | O que faz |
|---|---|---|
| `src` | `"midia:12"`, `"logo.png"` | Obrigatório. |
| `largura`, `altura` | 400, 300 | Tamanho na arte. Só `largura` mantém a proporção. Sem os dois, usa o tamanho original. |
| `recorte` | `{ "x": 100, "y": 0, "largura": 800, "altura": 800 }` | Pedaço da imagem original (em pixels dela) que aparece. |
| `mascara` | `circulo`, `cantos`, `estrela`, `poligono`, `selo` | Formato da imagem. |
| `raio` | 40 | Raio dos cantos quando `mascara` = `cantos`. |
| `pontas`, `lados` | 5, 6 | Para máscara `estrela`/`selo` e `poligono`. |
| `filtros` | `{ "brilho": 0.1, "contraste": 0.2, "saturacao": -0.3, "desfoque": 0.1, "pb": true, "tinta": { "cor": "#1E3A8A", "forca": 0.5 } }` | Brilho, contraste e saturação de -1 a 1; desfoque de 0 a 1; `pb` = preto e branco; `tinta` pinta a imagem com uma cor. |
| `espelharH`, `espelharV` | true | Espelha na horizontal / vertical. |

Logo da marca: use o arquivo original do acervo como `imagem` (nunca redesenhe).

### Formas

`retangulo`, `elipse`, `linha`, `seta` (aponta para a direita; gire com `angulo`), `estrela`, `poligono`, `selo` (estrela de muitas pontas, para "OFERTA", "NOVO").

| Campo | Exemplo | Vale para |
|---|---|---|
| `cor` | cor ou degradê | todas |
| `borda` | `{ "cor": "#000000", "espessura": 4 }` | todas |
| `cantos` | 32 | retangulo (cantos arredondados) |
| `altura` | 8 | linha (é a espessura) |
| `pontas` | 5 (estrela), 20 (selo) | estrela, selo |
| `interno` | 0.45 (estrela), 0.84 (selo) | quão funda é a ponta (0 a 1) |
| `lados` | 6 | poligono |

### `grupo`

`{ "tipo": "grupo", "nome": "Selo de preço", "camadas": [ ... ] }`. As camadas de dentro usam as **mesmas coordenadas da arte** (não relativas ao grupo). O grupo move e gira tudo junto no editor.

## Exemplo completo

```json
{
  "formato": "zapfuse-arte",
  "versao": 1,
  "largura": 1080,
  "altura": 1350,
  "fundo": { "degrade": { "tipo": "linear", "angulo": 160, "cores": [ { "pos": 0, "cor": "#1E3A8A" }, { "pos": 1, "cor": "#0B1437" } ] } },
  "camadas": [
    { "tipo": "elipse", "nome": "Brilho", "x": 540, "y": -200, "largura": 900, "altura": 900, "cor": { "tipo": "radial", "cores": [ { "pos": 0, "cor": "rgba(250,204,21,0.45)" }, { "pos": 1, "cor": "rgba(250,204,21,0)" } ] } },
    { "tipo": "imagem", "nome": "Logo", "src": "logo.png", "x": 80, "y": 80, "largura": 260 },
    { "tipo": "texto", "nome": "Título", "texto": "Passe no concurso\ncom 7 dias grátis", "x": 80, "y": 400, "largura": 920, "fonte": "Montserrat", "tamanho": 84, "peso": 800, "entrelinhas": 1.05, "cor": { "tipo": "linear", "angulo": 90, "cores": [ { "pos": 0, "cor": "#FFFFFF" }, { "pos": 1, "cor": "#FACC15" } ] }, "sombra": { "cor": "rgba(0,0,0,0.35)", "desfoque": 24, "x": 0, "y": 8 } },
    { "tipo": "texto", "nome": "Apoio", "texto": "Questões comentadas do TJ, no celular.", "x": 80, "y": 640, "largura": 820, "fonte": "Atkinson Hyperlegible", "tamanho": 44, "cor": "#E5E9FF", "destaque": "rgba(255,255,255,0.08)" },
    { "tipo": "linha", "nome": "Divisor", "x": 80, "y": 780, "largura": 240, "altura": 8, "cor": "#FACC15" },
    { "tipo": "grupo", "nome": "Selo", "camadas": [
      { "tipo": "selo", "x": 760, "y": 980, "largura": 260, "altura": 260, "pontas": 22, "cor": "#FACC15", "angulo": 12 },
      { "tipo": "texto", "texto": "7 DIAS\nGRÁTIS", "x": 790, "y": 1060, "largura": 200, "fonte": "Montserrat", "tamanho": 40, "peso": 900, "alinhamento": "centro", "cor": "#1E3A8A", "angulo": 12 }
    ] },
    { "tipo": "retangulo", "nome": "Botão", "x": 80, "y": 1120, "largura": 520, "altura": 120, "cantos": 60, "cor": "#FACC15", "sombra": { "cor": "rgba(0,0,0,0.3)", "desfoque": 30, "x": 0, "y": 10 } },
    { "tipo": "texto", "nome": "Texto do botão", "texto": "Baixe agora", "x": 80, "y": 1150, "largura": 520, "fonte": "Montserrat", "tamanho": 52, "peso": 800, "alinhamento": "centro", "cor": "#1E3A8A" }
  ]
}
```

## API (exige login ou chave de API `Authorization: Bearer zf_...`)

| Rota | O que faz |
|---|---|
| `GET /api/studio/artes?marca=<id>` | Lista as artes da marca (id, nome, miniatura em Mídias). |
| `GET /api/studio/artes/<id>` | Uma arte com o JSON em `arte`. |
| `POST /api/studio/artes` `{ "marca": 1, "nome": "Post Natal", "arte": {...} }` | Cria: valida, desenha o PNG, guarda em Mídias (pasta "Estúdio - <marca>") e devolve a arte. |
| `PUT /api/studio/artes/<id>` `{ "nome"?, "arte"? }` | Atualiza (o PNG em Mídias é regravado na mesma mídia). |
| `DELETE /api/studio/artes/<id>` | Apaga o projeto editável (o PNG continua em Mídias). |
| `GET /api/studio/artes/<id>/export?formato=png\|jpg\|pdf` | Baixa a arte salva desenhada pelo servidor. |
| `POST /api/studio/render` `{ "arte": {...}, "formato": "png", "pagina": 1 }` | Desenha um JSON sem salvar (prévia, miniatura). |
| `GET /api/studio/modelos?marca=<id>` | Modelos prontos (`public/modelos/*.json`) já com as cores, fontes e logo da marca. |

`/export` também aceita `pagina=<n>` (carrossel; png/jpg). O PDF sempre leva todas as páginas.

## Modelos prontos

Ficam em `public/modelos/*.json`: um documento `zapfuse-arte` com `"modelo": { "id", "nome", "tipo", "descricao" }` e
marcadores trocados pela marca ao abrir: `"$primaria"`, `"$secundaria"`, `"$destaque"`, `"$escuro"`, `"$claro"`,
`"$sobre_primaria"` / `"$sobre_secundaria"` / `"$sobre_destaque"` (cor de texto legível em cima dessa cor),
`"$fonte_titulo"`, `"$fonte_texto"` e `"$logo"` (logo do acervo; sem logo a camada sai). Cor com opacidade:
`"$primaria@40"` (40%). As cores e fontes vêm do campo "Cores e fontes" do guia da marca (#hex e nomes do Google Fonts).

## MCP

`listar_modelos`, `guia_arte`, `criar_arte` (JSON ou `modelo` + `mudancas`), `ver_arte`, `editar_arte` (JSON inteiro ou
`mudancas` por nome de camada: `{ "camada": "Título", "texto": "...", "cor": "#fff", "oculta": true, "pagina": 2 }`;
`"camada": "Fundo"` muda o fundo), `exportar_arte`, `listar_artes`, `apagar_arte`, `remover_fundo`. `criar_arte`,
`editar_arte` e `ver_arte` devolvem a prévia como imagem e o caminho do PNG, para o agente conferir o resultado.

Erros voltam com status 400 e `{ "error": "mensagem em português" }`, por exemplo uma imagem que não existe em Mídias.
