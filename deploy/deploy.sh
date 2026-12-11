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
FUSECO_DIR="${FUSECO_DIR:-/root/fuse-control/fuseco}"
mkdir -p "$FUSECO_DIR/workspace"
cp fuseco/openclaw.json "$FUSECO_DIR/openclaw.json"
cp fuseco/workspace/*.md "$FUSECO_DIR/workspace/"
chown -R 1000:1000 "$FUSECO_DIR"

# As imagens novas vão primeiro para images.env.new. images.env só muda depois do pull, então um
# pull que falha não deixa images.env apontando para uma imagem que nunca subiu.
printf 'FUSE_CONTROL_IMAGE=%s\nCAMPANHAS_IMAGE=%s\n' "$FUSE_CONTROL_IMAGE" "$CAMPANHAS_IMAGE" > images.env.new
# O compose dá prioridade às variáveis do ambiente sobre o --env-file. Sem este unset, a volta para
# a versão anterior subiria de novo as imagens novas.
unset FUSE_CONTROL_IMAGE CAMPANHAS_IMAGE

docker compose --env-file images.env.new pull
[ -f images.env ] && cp images.env images.env.previous
mv images.env.new images.env

painel_responde() {
  for _ in $(seq 1 "${HEALTH_ATTEMPTS:-30}"); do
    curl -fsS --max-time 3 "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1 && return 0
    sleep "${HEALTH_SLEEP:-2}"
  done
  return 1
}

echo "Subindo $(grep '^FUSE_CONTROL_IMAGE=' images.env | cut -d= -f2-)..."
if docker compose --env-file images.env up -d --remove-orphans && painel_responde; then
  echo "OK: fuse-control-web no ar"
  exit 0
fi

echo "ERRO: a versão nova não subiu ou o painel não respondeu. Logs:"
docker compose --env-file images.env logs --tail 50 web || true
if [ -f images.env.previous ] && ! cmp -s images.env images.env.previous; then
  echo "Voltando para a versão anterior..."
  cp images.env images.env.failed
  cp images.env.previous images.env
  if docker compose --env-file images.env up -d --remove-orphans && painel_responde; then
    echo "Versão anterior de volta no ar. O deploy fica marcado como falho."
  else
    echo "ERRO: a versão anterior também não respondeu."
  fi
fi
exit 1
