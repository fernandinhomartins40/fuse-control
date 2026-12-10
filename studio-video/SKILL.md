---
name: video-anuncio
description: Faz vídeos de anúncio (Reels, Stories, feed) da marca com Remotion, narração em português e trilha autoral. Use quando o pedido for vídeo, reels, story animado, motion ou animação.
---

# Vídeo de anúncio (Remotion)

O kit está na pasta `video/` da marca, já com o Remotion instalado. Trabalhe sempre dentro de `video/`.

## Regras de roteiro para o vídeo bombar (o dono exige; valem antes de qualquer efeito)

1. **Comece pelo conflito, nunca pelo contexto.** A primeira fala é a tensão ou a crença errada do público, não a
   apresentação do tema. Flopa: "Hoje eu quero falar sobre canetas emagrecedoras." Viraliza: "Você engorda porque acha
   que está comendo sem açúcar, mas essa é a maior mentira da indústria."
2. **Título forte na tela desde o primeiro segundo.** Nunca comece com a tela vazia ou só com imagem: a cena 1 tem
   `titulo` curto, específico e fácil de entender (até 6 a 8 palavras), visível já no primeiro segundo.
3. **Abra amplo e depois seja específico.** O gancho fala com muita gente ("Ninguém valoriza a sua hora porque você
   precifica errado"); só depois vêm os exemplos concretos ("Aqui está exatamente o que fazer: ..."). Não abra
   restrito a um nicho pequeno ("Doutor, é isso que deixa sua agenda vazia").
4. **Edição orgânica e simples.** Cortes no momento certo; imagem, zoom ou transição só quando a fala pede. Nada de
   efeito, zoom e transição o tempo todo: no máximo uma transição chamativa no vídeo inteiro.
5. **Intenção antes de gravar.** Antes do props.json, escreva em 3 linhas: o gancho (cena 1), o roteiro (o que cada
   cena prova) e a chamada para ação (cena final, com `botao`). Mostre isso ao usuário no fim da resposta.
6. **Chamada para ação clara no fim**, dizendo o que fazer e por quê (seguir, comprar, chamar no WhatsApp).

## Passo a passo

1. **Roteiro**: copie `props.exemplo.json` para `props.json` e escreva as cenas:
   - `formato`: `story` (1080×1920, Reels/Stories), `feed` (1080×1350) ou `quadrado`;
   - `cores` e `fonte` (do Google Fonts) do guia da marca;
   - `logo`: copie o arquivo ORIGINAL do logo de `../marca/` para `public/marca/` e aponte, ex.: `"marca/logo-12.png"`;
   - cada cena: `titulo` (curto, `*palavra*` vira destaque com brilho), `subtitulo`, `imagem` (opcional), `narracao`
     (o que a voz fala), `botao` (só na última), `logoGrande: true` na cena final de marca.
   - Anúncio bom: 15 a 30 s, de 4 a 7 cenas, uma ideia por cena, seguindo as regras de roteiro acima.
2. **Imagens das cenas**: gere com o Codex (`$imagegen`), SEM texto na imagem (o texto entra animado pelo modelo), com o acervo
   da marca como referência, no formato do vídeo. Salve em `public/cenas/` e aponte em `imagem` (ex.: `"cenas/1.png"`).
3. **Narração** (grátis, sem chave): `python3 scripts/narrar.py props.json` (voz padrão feminina pt-BR-ThalitaMultilingualNeural;
   `--voz pt-BR-AntonioNeural` para masculina). Ele grava o áudio de cada cena e ajusta a duração no props.json.
4. **Trilha**: `python3 scripts/trilha.py <segundos> --clima alegre|calmo|tenso --bpm 118` e ponha
   `"trilha": "audio/trilha.wav"` no props.json. Se o usuário mandar uma música, use a dele.
5. **Conferir antes de renderizar o vídeo todo**: tire quadros do meio das animações, não só do fim:
   `npx remotion still src/index.ts Anuncio out/q.png --props=props.json --frame=45`. Abra e olhe o PNG
   (texto cortado, contraste, logo íntegro, áreas livres do Instagram: 250 px no topo e 340 px na base dos stories).
6. **Render**: `python3 scripts/render.py props.json nome-do-video`. O MP4 final (áudio normalizado) vai para `../saida/`
   e aparece na hora no Estúdio. Não copie arquivos pela metade para `saida/`.

## Regras de motion (com moderação: a edição orgânica da regra 4 vem primeiro)

- Easing de mola: acelera e freia como objeto real; nunca movimento linear.
- Motion blur em movimentos rápidos.
- Pullback: a câmera começa colada num detalhe e recua até revelar tudo. Parallax: camadas em velocidades diferentes.
- Transições: prefira corte seco e match cut; track matte, wipe ou glitch só uma vez, no ponto de virada da história.
- Texto: mask reveal (a palavra surge de trás de uma linha) e split text (palavra por palavra no tempo da voz).
- Acabamento: grão leve, glow só no que importa e som em cada movimento importante.
- O modelo `src/Anuncio.tsx` já faz mola, mask reveal, split text, pullback, parallax, grão e glow. Para algo especial,
  crie componentes novos em `src/` mantendo essas regras.

## Nunca

- Redesenhar, recolorir ou distorcer o logo: use sempre o arquivo original.
- Prometer o que a marca não oferece (veja o guia da marca em ../CLAUDE.md ou ../AGENTS.md).
- Renderizar vídeos longos (acima de 60 s) sem o usuário pedir: o servidor é compartilhado e o render usa CPU.
