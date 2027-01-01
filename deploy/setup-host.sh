#!/usr/bin/env bash
# Executado NA VPS B a cada deploy (idempotente). Instala o site no nginx do host e
# emite/renova o certificado. Não toca nos sites das outras aplicações.
set -euo pipefail

APP_DIR="${APP_DIR:-/root/fuse-control/deploy}"
VPS_IP=72.60.10.108

# Site estático do Fuzitalk: os arquivos são atualizados a cada deploy.
mkdir -p /var/www/fuzitalk
rsync -rt --delete --chmod=D755,F644 "$APP_DIR/fuzitalk/" /var/www/fuzitalk/

# Sites novos (Fuseco e Fuzitalk): instala, testa e pede o certificado só na primeira vez.
for HOST in fuseco.fuseagencia.com.br fuzitalk.fuseagencia.com.br; do
  CONF=$HOST.conf AVAIL=/etc/nginx/sites-available/$HOST.conf
  [ -f "$AVAIL" ] && continue
  ip=$(getent ahostsv4 "$HOST" | awk '{print $1}' | head -1 || true)
  [ "$ip" = "$VPS_IP" ] || { echo "PENDENTE: $HOST ainda não aponta para $VPS_IP."; continue; }
  install -m 644 "$APP_DIR/host-nginx/$CONF" "$AVAIL"
  ln -sf "$AVAIL" "/etc/nginx/sites-enabled/$CONF"
  nginx -t || { rm -f "/etc/nginx/sites-enabled/$CONF" "$AVAIL"; echo "ERRO: nginx de $HOST inválido."; exit 1; }
  systemctl reload nginx
  certbot --nginx --non-interactive --agree-tos --redirect --keep-until-expiring \
    --register-unsafely-without-email --cert-name "$HOST" -d "$HOST"
  nginx -t && systemctl reload nginx
  echo "OK: https://$HOST"
done

HOST=painel.fuseagencia.com.br
CONF=$HOST.conf
AVAIL=/etc/nginx/sites-available/$CONF
ENABLED=/etc/nginx/sites-enabled/$CONF

ip=$(getent ahostsv4 "$HOST" | awk '{print $1}' | head -1 || true)
if [ "$ip" != "$VPS_IP" ]; then
  echo "PENDENTE: $HOST aponta para '${ip:-nada}', ainda não para $VPS_IP. HTTPS fica para o próximo deploy."
  exit 0
fi

if [ -f "$AVAIL" ] && grep -q "managed by Certbot" "$AVAIL"; then
  echo "Site já configurado com HTTPS."
  # Envio de vídeos e fotos no Campanhas: só muda os dois limites, sem tocar no que o certbot escreveu.
  tmp=$(mktemp)
  sed -e 's/client_max_body_size 2m;/client_max_body_size 200m;/' -e 's/proxy_read_timeout 30s;/proxy_read_timeout 300s;/' "$AVAIL" > "$tmp"
  # WebSocket (túnel do codefuse em /api/ponte e telas em /projetos/): repassa o Upgrade ao painel.
  grep -q 'proxy_set_header Upgrade' "$tmp" || sed -i 's|^\( *\)proxy_set_header Host \$host;|&\n\1proxy_set_header Upgrade $http_upgrade;\n\1proxy_set_header Connection "upgrade";|' "$tmp"
  if ! cmp -s "$tmp" "$AVAIL"; then
    mkdir -p /root/backups-nginx
    bak="/root/backups-nginx/$CONF.$(date +%s)"
    cp -p "$AVAIL" "$bak"
    cat "$tmp" > "$AVAIL"
    if nginx -t; then
      systemctl reload nginx
    else
      cp -p "$bak" "$AVAIL"
      rm -f "$tmp"
      echo "ERRO: configuração inválida; voltei para a anterior."
      exit 1
    fi
  fi
  rm -f "$tmp"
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
