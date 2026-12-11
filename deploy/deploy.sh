#!/usr/bin/env bash
# Executado NA VPS B pelo GitHub Actions. Mexe só no projeto compose "fuse-control".
set -euo pipefail

APP_DIR="${APP_DIR:-/root/fuse-control/deploy}"
: "${FUSE_CONTROL_IMAGE:?imagem não informada}"
: "${CAMPANHAS_IMAGE:?imagem do serviço campanhas não informada}"
: "${AGENT_TOKEN:?}" "${SETUP_TOKEN:?}" "${CAMPANHAS_SSO_SECRET:?}"
PORT=3710

cd "$APP_DIR"

for img in "$FUSE_CONTROL_IMAGE" "$CAMPANHAS_IMAGE"; do
  case "$img" in
    *@sha256:*) ;;
    *) echo "ERRO: imagem sem digest: $img"; exit 1 ;;
  esac
done

umask 077
printf 'AGENT_TOKEN=%s\nSETUP_TOKEN=%s\nGH_TOKEN=%s\nCAMPANHAS_URL=http://campanhas:3000\nCAMPANHAS_SSO_SECRET=%s\n' \
  "$AGENT_TOKEN" "$SETUP_TOKEN" "${GH_TOKEN:-}" "$CAMPANHAS_SSO_SECRET" > app.env
# Chaves dos conectores (FUSE_KEY_<APP>) e HOSTINGER_API_TOKEN, vindas do workflow em base64.
[ -n "${EXTRA_ENV_B64:-}" ] && printf '%s' "$EXTRA_ENV_B64" | base64 -d >> app.env
# O serviço Campanhas recebe só o segredo do SSO (não os tokens do painel).
printf 'CAMPANHAS_SSO_SECRET=%s\n' "$CAMPANHAS_SSO_SECRET" > campanhas.env
# Fuseco (OpenClaw): só as chaves dele.
grep -E '^(OPENCLAW_GATEWAY_TOKEN|FUSECO_FUSAI_KEY|MCP_TOKEN)=' app.env > fuseco.env || true
umask 022

# Configuração e personalidade do Fuseco a cada deploy; o resto do estado (aparelhos pareados, conversas) fica.
mkdir -p /root/fuse-control/fuseco/workspace
cp fuseco/openclaw.json /root/fuse-control/fuseco/openclaw.json
cp fuseco/workspace/*.md /root/fuse-control/fuseco/workspace/
chown -R 1000:1000 /root/fuse-control/fuseco

[ -f images.env ] && cp images.env images.env.previous
printf 'FUSE_CONTROL_IMAGE=%s\nCAMPANHAS_IMAGE=%s\n' "$FUSE_CONTROL_IMAGE" "$CAMPANHAS_IMAGE" > images.env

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
