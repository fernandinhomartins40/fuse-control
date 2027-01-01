# Fuzitalk

App aberto a clientes em https://fuzitalk.fuseagencia.com.br: agenda e publica vídeos e fotos no TikTok, envia rascunhos e mostra resultados.
Não divide banco, contêiner nem login com o painel.

- **Rodar:** `FUZITALK_CHAVE=$(openssl rand -hex 32) npm start`. **Testar:** `npm test` (usa um TikTok de mentira).
- **Publicar:** push na main (`.github/workflows/fuzitalk.yml`) leva para `/root/fuzitalk` na VPS B, porta 3720.
- **Segredos no GitHub:** `FUZITALK_TIKTOK_CLIENT_KEY`, `FUZITALK_TIKTOK_CLIENT_SECRET`, `FUZITALK_VELOMAIL_KEY`. Sem os do TikTok, o app abre com a conexão desligada.
- **`/root/fuzitalk/chave.env`** só existe na VPS e cifra as autorizações do TikTok. Se for perdida, todos precisam conectar de novo.
- **No portal do TikTok:** volta do login em `/conectar/tiktok/volta`, domínio `fuzitalk.fuseagencia.com.br` verificado (o TikTok baixa os arquivos de `/midia/`).
- **Permissões:** `user.info.basic`, `user.info.profile`, `user.info.stats`, `video.list`, `video.publish`, `video.upload`.

## Enviar vídeos por outro programa

A pessoa cria a chave no painel. O vídeo fica em "Esperando sua confirmação" e só é publicado quando ela confirma (regra do TikTok).

1. `POST /api/externo/videos?nome=dia1.mp4`, com `x-api-key`, `content-type: video/mp4` e o arquivo no corpo. Devolve `{ id }`.
2. `PATCH /api/externo/videos/:id` com `{ "legenda": "...", "quando": "2027-01-10T15:00:00Z" }`.
