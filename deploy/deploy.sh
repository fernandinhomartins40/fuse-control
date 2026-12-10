#!/usr/bin/env bash
# Executado NA VPS B pelo GitHub Actions. Mexe só no projeto compose "fuse-control".
set -euo pipefail

APP_DIR="${APP_DIR:-/root/fuse-control/deploy}"
: "${FUSE_CONTROL_IMAGE:?imagem não informada}"
: "${AGENT_TOKEN:?}" "${SETUP_TOKEN:?}"
PORT=3710

cd "$APP_DIR"

case "$FUSE_CONTROL_IMAGE" in
  *@sha256:*) ;;
  *) echo "ERRO: imagem sem digest: $FUSE_CONTROL_IMAGE"; exit 1 ;;
esac

umask 077
printf 'AGENT_TOKEN=%s\nSETUP_TOKEN=%s\nGH_TOKEN=%s\n' "$AGENT_TOKEN" "$SETUP_TOKEN" "${GH_TOKEN:-}" > app.env
umask 022

[ -f images.env ] && cp images.env images.env.previous
printf 'FUSE_CONTROL_IMAGE=%s\n' "$FUSE_CONTROL_IMAGE" > images.env

docker compose --env-file images.env pull
docker compose --env-file images.env up -d --remove-orphans

echo "Aguardando o painel responder em 127.0.0.1:$PORT..."
for i in $(seq 1 30); do
  if curl -fsS --max-time 3 "http://127.0.0.1:$PORT/healthz" >/dev/null; then
    echo "OK: fuse-control-web no ar ($FUSE_CONTROL_IMAGE)"
    exit 0
  fi
  sleep 2
done

echo "ERRO: o painel não respondeu. Logs:"
docker compose --env-file images.env logs --tail 50 web || true
if [ -f images.env.previous ]; then
  echo "Voltando para a versão anterior..."
  cp images.env.previous images.env
  docker compose --env-file images.env up -d
fi
exit 1
