#!/usr/bin/env bash
# Executado NA VPS B pelo GitHub Actions. Mexe só no Fuzitalk.
# Recebe FUZITALK_IMAGE no ambiente e os segredos (linhas NOME=valor) pela entrada padrão.
set -euo pipefail

DIR=/root/fuzitalk
HOST=fuzitalk.fuseagencia.com.br
VPS_IP=72.60.10.108
case "${FUZITALK_IMAGE:?imagem não informada}" in *@sha256:*) ;; *) echo "ERRO: imagem sem digest"; exit 1 ;; esac
cd "$DIR"

umask 077
# Protege as autorizações do TikTok no banco. Criada uma vez e guardada só aqui.
[ -s chave.env ] || printf 'FUZITALK_CHAVE=%s\n' "$(openssl rand -hex 32)" > chave.env
{ printf 'APP_URL=https://%s\nTZ=America/Sao_Paulo\n' "$HOST"; cat chave.env; cat; } > app.env
umask 022

imagem_nova=$FUZITALK_IMAGE
unset FUZITALK_IMAGE # o compose daria prioridade a ela e a volta não funcionaria
printf 'FUZITALK_IMAGE=%s\n' "$imagem_nova" > images.env.new
docker compose --env-file images.env.new pull -q
[ -f images.env ] && cp images.env images.env.previous
mv images.env.new images.env

responde() {
  for _ in $(seq 1 30); do
    curl -fsS --max-time 3 http://127.0.0.1:3720/healthz >/dev/null 2>&1 && return 0
    sleep 2
  done
  return 1
}
if ! { docker compose --env-file images.env up -d --remove-orphans && responde; }; then
  echo "ERRO: a versão nova não respondeu. Logs:"
  docker compose --env-file images.env logs --tail 50 || true
  if [ -f images.env.previous ]; then
    cp images.env.previous images.env
    docker compose --env-file images.env up -d && responde && echo "Versão anterior de volta no ar."
  fi
  exit 1
fi
echo "OK: fuzitalk no ar"

# nginx e HTTPS: só quando o modelo muda (o certbot edita a cópia instalada).
CONF=$HOST.conf
AVAIL=/etc/nginx/sites-available/$CONF
if [ -f "$AVAIL" ] && cmp -s "$CONF" instalado.conf; then exit 0; fi
ip=$(getent ahostsv4 "$HOST" | awk '{print $1}' | head -1 || true)
[ "$ip" = "$VPS_IP" ] || { echo "ERRO: $HOST aponta para '${ip:-nada}', não para $VPS_IP."; exit 1; }
anterior=$(mktemp)
tinha=0; [ -f "$AVAIL" ] && { cp -p "$AVAIL" "$anterior"; tinha=1; }
desfazer() {
  echo "ERRO: $1; desfazendo."
  if [ "$tinha" = 1 ]; then cp -p "$anterior" "$AVAIL"; else rm -f "$AVAIL" "/etc/nginx/sites-enabled/$CONF"; fi
  nginx -t && systemctl reload nginx
  exit 1
}
install -m 644 "$CONF" "$AVAIL"
ln -sf "$AVAIL" "/etc/nginx/sites-enabled/$CONF"
nginx -t || desfazer "configuração inválida"
systemctl reload nginx
certbot --nginx --non-interactive --agree-tos --redirect --keep-until-expiring \
  --register-unsafely-without-email --cert-name "$HOST" -d "$HOST" || desfazer "certificado não emitido"
nginx -t && systemctl reload nginx
cp "$CONF" instalado.conf
rm -f "$anterior"
echo "OK: https://$HOST"
