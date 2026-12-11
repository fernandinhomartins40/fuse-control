#!/usr/bin/env bash
# Uma vez só, NA VPS B: leva os dados do Zap Fuse antigo (para2026-whatsapp) para o Campanhas e desliga o antigo.
# O volume antigo (para2026_data) fica intacto como cópia de segurança.
set -Eeuo pipefail
trap 'echo SAIDA=$?' EXIT
OLD=para2026-whatsapp NEW=fuse-control-campanhas
PAINEL=https://painel.fuseagencia.com.br/campanhas
MARK=/root/fuse-control/migracao-zapfuse.ok
[ ! -f "$MARK" ] || { echo "Já migrado em $(cat "$MARK")"; exit 0; }

mnt() { docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app/data"}}{{.Source}}{{end}}{{end}}' "$1"; }
SRC=$(mnt $OLD) DST=$(mnt $NEW)
[ -n "$SRC" ] && [ -n "$DST" ] && [ "$SRC" != "$DST" ] || { echo "ERRO: volumes"; exit 1; }
[ "$(docker inspect -f '{{.State.Running}}' $OLD)" = true ] || { echo "ERRO: o antigo não está rodando"; exit 1; }
command -v rsync >/dev/null

COUNTS='const d=new(require("better-sqlite3"))("/app/data/envios.db",{readonly:true});const o={};for(const t of ["users","contacts","campaigns","campaign_items","media","posts","send_log","social_accounts","api_keys","wa_book","outreach_items","studio_artes","settings"])try{o[t]=d.prepare("SELECT COUNT(*) n FROM "+t).get().n}catch{o[t]=-1}console.log(JSON.stringify(o))'
echo "Campanhas antes: $(docker exec $NEW node -e "$COUNTS")"
docker exec $NEW node -e 'const d=new(require("better-sqlite3"))("/app/data/envios.db",{readonly:true});let n=0;for(const t of ["contacts","campaigns","media","posts","social_accounts"])try{n+=d.prepare("SELECT COUNT(*) n FROM "+t).get().n}catch{}if(n){console.log("ERRO: o Campanhas já tem dados:",n);process.exit(1)}'
docker exec $OLD node -e 'const d=new(require("better-sqlite3"))("/app/data/envios.db",{readonly:true});if(d.prepare("SELECT COUNT(*) n FROM users").get().n!==1){console.log("ERRO: mais de um usuário no antigo");process.exit(1)}'
echo "Tamanho: $(du -sh --exclude=wa-sessions "$SRC" | cut -f1); disco: $(df -h / | tail -1)"

BK=/root/backups-zapfuse/$(date +%Y%m%d-%H%M%S)
mkdir -p "$BK"; chmod 700 /root/backups-zapfuse
cp -a "$DST" "$BK/campanhas-antes"
IMG=$(docker inspect -f '{{.Image}}' $NEW)

parado=0
volta() {
  echo "FALHOU na linha $1"
  if [ $parado = 1 ]; then
    docker stop -t 30 $NEW || true
    docker update --restart=unless-stopped $OLD >/dev/null || true
    docker start $OLD || true
    echo "Zap Fuse antigo religado."
  fi
  exit 1
}
trap 'volta $LINENO' ERR

docker stop -t 40 $NEW >/dev/null
# As sessões do Chrome antigo (wa-sessions) não são mais usadas; ficam só no volume antigo.
SYNC=(rsync -a --delete --exclude=/wa-sessions)
"${SYNC[@]}" "$SRC/" "$DST/" || [ $? = 24 ]   # primeira passada, com o antigo ainda no ar
T0=$(date +%s)
parado=1
docker update --restart=no $OLD >/dev/null
docker stop -t 40 $OLD >/dev/null
"${SYNC[@]}" "$SRC/" "$DST/"
mkdir -p "$BK/banco"; cp -a "$SRC"/envios.db* "$BK/banco/"

docker run --rm -i --network none -e PAINEL="$PAINEL" -v "$DST:/app/data" --entrypoint node "$IMG" - <<'JS'
const db = new (require('better-sqlite3'))('/app/data/envios.db');
if (db.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('banco com problema');
const P = process.env.PAINEL;
db.transaction(() => {
  // O painel entra sempre como este usuário (src/auth.js, SSO_EMAIL).
  if (db.prepare("UPDATE users SET email = 'admin@fuse-control.local'").run().changes !== 1) throw new Error('usuários');
  for (const t of ['social_apps', 'email_settings']) console.log('endereço em', t, db.prepare(`UPDATE ${t} SET base_url = ? WHERE base_url LIKE '%zap.fuselink.com.br%'`).run(P).changes);
})();
for (const { name: t } of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all())
  for (const c of db.prepare(`PRAGMA table_info("${t}")`).all()) {
    const n = db.prepare(`SELECT COUNT(*) n FROM "${t}" WHERE CAST("${c.name}" AS TEXT) LIKE '%zap.fuselink%'`).get().n;
    if (n) console.log('ainda cita o endereço antigo:', t, c.name, n);
  }
JS

docker start $NEW >/dev/null
ok=0
for i in $(seq 1 45); do
  docker exec $NEW node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" && { ok=1; break; } || sleep 2
done
[ $ok = 1 ] || volta saude
trap - ERR
date > "$MARK"
echo "No ar; ficou parado $(( $(date +%s) - T0 )) segundos. Cópia em $BK e no volume antigo."
echo "Campanhas depois: $(docker exec $NEW node -e "$COUNTS")"
echo "Arquivos: antigo $(find "$SRC" -path "$SRC/wa-sessions" -prune -o -type f -print | wc -l), novo $(find "$DST" -type f | wc -l)"

for i in 1 2 3 4 5 6; do
  sleep 10
  docker exec -i $NEW node - <<'JS' || true
const h = { 'x-fuse-auth': require('/app/src/sso').sign(process.env.CAMPANHAS_SSO_SECRET) };
const g = (p) => fetch('http://127.0.0.1:3000/api/' + p, { headers: h }).then((r) => r.json());
(async () => {
  const s = await g('status'), d = await g('dashboard');
  console.log('WhatsApp:', s.state, '| verificador:', s.checker?.state, '| automático:', d.autoOn, '| saúde:', d.health, '| motivo:', d.reason || d.healthText || '');
})();
JS
done

# O endereço antigo leva para o painel enquanto o domínio ainda responder.
SITE=/etc/nginx/sites-available/para2026
if [ -f $SITE ]; then
  cp -p $SITE "$BK/nginx-para2026"
  python3 - "$SITE" "$PAINEL" <<'PY'
import re, sys
f, p = sys.argv[1:]
s = open(f).read()
n, k = re.subn(r'location / \{\s*proxy_pass.*?\n    \}', 'location / { return 308 %s$request_uri; }' % p, s, flags=re.S)
if k != 1: sys.exit('nginx: formato inesperado')
open(f, 'w').write(n)
PY
  if nginx -t 2>/dev/null; then systemctl reload nginx; echo "Endereço antigo redireciona."; else cp -p "$BK/nginx-para2026" $SITE; echo "AVISO: redirecionamento não aplicado"; fi
fi
docker ps -a --filter name=$OLD --filter name=$NEW --format '{{.Names}} {{.Status}}'
echo FIM-OK
