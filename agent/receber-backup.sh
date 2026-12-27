#!/usr/bin/env bash
# Executado NA VPS A pelo GitHub Actions: aceita os backups da VPS B.
# A chave só grava dentro desta pasta (rrsync -wo): não abre terminal, não lê e não apaga nada.
set -euo pipefail
: "${CHAVE_PUBLICA:?}"
DIR=/root/backups-fuse-control
AUT=/root/.ssh/authorized_keys
case "$CHAVE_PUBLICA" in ssh-ed25519\ *) ;; *) echo "ERRO: chave pública inválida"; exit 1 ;; esac
install -d -m 700 "$DIR" "$DIR/diario" "$DIR/arquivos"
corpo=$(printf '%s' "$CHAVE_PUBLICA" | cut -d' ' -f1,2)
linha="command=\"/usr/bin/rrsync -wo -no-del $DIR\",restrict,from=\"72.60.10.108\" $corpo fuse-backup"
if ! grep -qxF "$linha" "$AUT"; then
  cp -p "$AUT" "$AUT.antes-fuse-backup"
  tmp=$(mktemp /root/.ssh/.aut.XXXXXX)
  { grep -v ' fuse-backup$' "$AUT" || true; } > "$tmp"
  [ -z "$(tail -c1 "$tmp")" ] || echo >> "$tmp"
  printf '%s\n' "$linha" >> "$tmp"
  chmod 600 "$tmp" && mv "$tmp" "$AUT"
fi
# Aqui ficam 30 dias (a chave da VPS B não consegue apagar).
cat > /etc/cron.daily/fuse-backup-limpeza <<LIMPA
#!/bin/sh
find $DIR/diario -maxdepth 1 -name 'fuse-control-*.tar.gz' -mtime +30 -delete
LIMPA
chmod 755 /etc/cron.daily/fuse-backup-limpeza
echo "OK: VPS A pronta para receber backups."
