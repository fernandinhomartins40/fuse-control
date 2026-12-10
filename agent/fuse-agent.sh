#!/bin/sh
# Agente do Fuse Control. Só LÊ o estado da VPS e envia ao painel; não altera nada.
# Roda a cada minuto pelo fuse-agent.timer. Config em /etc/fuse-agent.env (FUSE_URL, FUSE_TOKEN, FUSE_VPS).
set -eu
. /etc/fuse-agent.env

containers=$(docker ps -a --format '{"Names":{{json .Names}},"State":{{json .State}},"Status":{{json .Status}},"Image":{{json .Image}}}' | paste -sd, -)
disk=$(df -P -B1 / | awk 'NR==2 {print $2 "," $3}')
mem=$(awk '/^MemTotal:/ {t=$2*1024} /^MemAvailable:/ {a=$2*1024} END {printf "%.0f,%.0f", t, a}' /proc/meminfo)
load=$(cut -d' ' -f1 /proc/loadavg)
cpus=$(nproc)

printf '{"vps":"%s","cpus":%s,"load1":%s,"disk":[%s],"mem":[%s],"containers":[%s]}' \
  "$FUSE_VPS" "$cpus" "$load" "$disk" "$mem" "$containers" |
  curl -fsS --max-time 20 -X POST \
    -H "Authorization: Bearer $FUSE_TOKEN" -H 'Content-Type: application/json' \
    --data-binary @- "$FUSE_URL/api/agent/report" >/dev/null
