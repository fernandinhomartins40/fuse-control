#!/usr/bin/env bash
# Executado NA VPS pelo GitHub Actions. Instala/atualiza só o agente do Fuse Control.
set -euo pipefail
: "${FUSE_URL:?}" "${FUSE_TOKEN:?}" "${FUSE_VPS:?}"
SRC="${SRC:-/root/fuse-control/agent}"

install -d -m 755 /opt/fuse-agent
install -m 755 "$SRC/fuse-agent.sh" /opt/fuse-agent/fuse-agent.sh
install -m 644 "$SRC/fuse-agent.service" /etc/systemd/system/fuse-agent.service
install -m 644 "$SRC/fuse-agent.timer" /etc/systemd/system/fuse-agent.timer
umask 077
printf 'FUSE_URL=%s\nFUSE_TOKEN=%s\nFUSE_VPS=%s\n' "$FUSE_URL" "$FUSE_TOKEN" "$FUSE_VPS" > /etc/fuse-agent.env

systemctl daemon-reload
systemctl enable --now fuse-agent.timer
# Primeiro envio já agora; se o painel ainda não estiver acessível, só avisa.
systemctl start fuse-agent.service || echo "AVISO: primeiro envio falhou (painel ainda não acessível?). O timer tenta a cada minuto."

# Backup diário: só na VPS B, onde o painel mora. O primeiro roda já agora, em segundo plano.
if [ "$FUSE_VPS" = B ]; then
  install -m 755 "$SRC/fuse-backup.sh" /opt/fuse-agent/fuse-backup.sh
  install -m 644 "$SRC/known_hosts" /opt/fuse-agent/known_hosts
  install -m 644 "$SRC/fuse-backup.service" /etc/systemd/system/fuse-backup.service
  install -m 644 "$SRC/fuse-backup.timer" /etc/systemd/system/fuse-backup.timer
  systemctl daemon-reload
  systemctl enable --now fuse-backup.timer
  ls /root/backups-fuse-control/diario/fuse-control-*.tar.gz >/dev/null 2>&1 || systemctl start --no-block fuse-backup.service
fi
echo "OK: agente instalado na VPS $FUSE_VPS -> $FUSE_URL"
