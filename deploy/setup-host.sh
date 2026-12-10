#!/usr/bin/env bash
# Executado NA VPS B a cada deploy (idempotente). Instala o site no nginx do host e
# emite/renova o certificado. Não toca nos sites das outras aplicações.
set -euo pipefail

APP_DIR="${APP_DIR:-/root/fuse-control/deploy}"
HOST=painel.fuseagencia.com.br
CONF=$HOST.conf
AVAIL=/etc/nginx/sites-available/$CONF
ENABLED=/etc/nginx/sites-enabled/$CONF
VPS_IP=72.60.10.108

ip=$(getent ahostsv4 "$HOST" | awk '{print $1}' | head -1 || true)
if [ "$ip" != "$VPS_IP" ]; then
  echo "PENDENTE: $HOST aponta para '${ip:-nada}', ainda não para $VPS_IP. HTTPS fica para o próximo deploy."
  exit 0
fi

if [ -f "$AVAIL" ] && grep -q "managed by Certbot" "$AVAIL"; then
  echo "Site já configurado com HTTPS."
else
  install -m 644 "$APP_DIR/host-nginx/$CONF" "$AVAIL"
  ln -sf "$AVAIL" "$ENABLED"
  if ! nginx -t; then
    echo "ERRO: configuração inválida; removendo o site novo."
    rm -f "$ENABLED"
    exit 1
  fi
  systemctl reload nginx
  certbot --nginx --non-interactive --agree-tos --redirect --keep-until-expiring \
    --register-unsafely-without-email --cert-name "$HOST" -d "$HOST"
  nginx -t && systemctl reload nginx
fi
echo "OK: https://$HOST"
