#!/usr/bin/env bash
# Backup diário do Fuse Control (roda NA VPS B pelo timer fuse-backup).
# Bancos do painel e do Campanhas (com conferência), conexões do WhatsApp e estado do Fuseco num arquivo por dia;
# fotos e vídeos são espelhados. Tudo vai também para a VPS A, que só aceita escrita nessa pasta.
set -euo pipefail
. /etc/fuse-agent.env

DIR="${BACKUP_DIR:-/root/backups-fuse-control}"
CHAVE="${BACKUP_CHAVE:-/root/.ssh/fuse_backup}"
DESTINO="${BACKUP_DESTINO:-root@72.60.10.112}"
DADOS="${BACKUP_DADOS:-/var/lib/docker/volumes/fuse-control_campanhas-data/_data}"
GUARDAR=14
umask 077
mkdir -p "$DIR/diario"
exec 9> "$DIR/.trava"
flock -n 9 || { echo "Já tem um backup rodando."; exit 0; }

etapa=inicio arquivo="" tam=0 fora=false
avisar() { # ok(true|false)
  printf '{"vps":"%s","ok":%s,"fora":%s,"bytes":%s,"arquivo":"%s","etapa":"%s"}' "$FUSE_VPS" "$1" "$fora" "$tam" "$arquivo" "$etapa" |
    curl -fsS --max-time 20 -H "Authorization: Bearer $FUSE_TOKEN" -H 'Content-Type: application/json' --data-binary @- "$FUSE_URL/api/agent/backup" || echo "AVISO: o painel não recebeu o resultado."
}
tmp=$(mktemp -d "$DIR/.fazendo.XXXXXX")
fim() {
  c=$?
  rm -rf "$tmp"
  docker exec fuse-control-web rm -f /tmp/bk.db 2>/dev/null || true
  docker exec fuse-control-campanhas rm -rf /tmp/bk 2>/dev/null || true
  [ "$c" = 0 ] || avisar false
}
trap fim EXIT

# Cópia consistente com o banco em uso, já conferida.
COPIA='const B=require("better-sqlite3");module.exports=async(de,para)=>{const d=new B(de,{readonly:true});await d.backup(para);d.close();const c=new B(para);const r=c.pragma("integrity_check",{simple:true});c.close();if(r!=="ok")throw new Error(de+": "+r)}'

etapa="banco do painel"
docker exec -w /app fuse-control-web node -e "const m={};(function(module){$COPIA})(m);m.exports('/data/fuse-control.db','/tmp/bk.db').catch(e=>{console.error(e.message);process.exit(1)})"
docker exec fuse-control-web cat /tmp/bk.db > "$tmp/painel.db"

etapa="banco do Campanhas"
docker exec fuse-control-campanhas rm -rf /tmp/bk
docker exec -w /app fuse-control-campanhas node -e "const m={};(function(module){$COPIA})(m);const fs=require('fs'),p=require('path');(async()=>{fs.mkdirSync('/tmp/bk',{recursive:true});await m.exports('/app/data/envios.db','/tmp/bk/envios.db');const w='/app/data/wa-motor';for(const n of fs.existsSync(w)?fs.readdirSync(w):[]){const de=p.join(w,n,'motor.db');if(!fs.existsSync(de))continue;const para=p.join('/tmp/bk/wa-motor',n);fs.mkdirSync(para,{recursive:true});await m.exports(de,p.join(para,'motor.db'));for(const f of fs.readdirSync(p.join(w,n),{withFileTypes:true}))if(f.isFile()&&!f.name.startsWith('motor.db'))fs.copyFileSync(p.join(w,n,f.name),p.join(para,f.name))}})().catch(e=>{console.error(e.message);process.exit(1)})"
docker exec fuse-control-campanhas tar -C /tmp/bk -cf - . > "$tmp/campanhas.tar"
mkdir "$tmp/campanhas" && tar -C "$tmp/campanhas" -xf "$tmp/campanhas.tar" && rm "$tmp/campanhas.tar"

etapa="arquivo do dia"
[ -d /root/fuse-control/fuseco ] && cp -a /root/fuse-control/fuseco "$tmp/fuseco"
[ -s "$tmp/painel.db" ] && [ -s "$tmp/campanhas/envios.db" ]
arquivo="fuse-control-$(date +%F-%H%M).tar.gz"
tar -C "$tmp" -czf "$DIR/diario/$arquivo.parte" painel.db campanhas $([ -d "$tmp/fuseco" ] && echo fuseco)
gzip -t "$DIR/diario/$arquivo.parte"
mv "$DIR/diario/$arquivo.parte" "$DIR/diario/$arquivo"
tam=$(stat -c %s "$DIR/diario/$arquivo")
# Guarda os 14 mais novos; só apaga o que este script criou.
ls -1t "$DIR/diario"/fuse-control-*.tar.gz | tail -n +$((GUARDAR + 1)) | xargs -r rm -f

etapa="cópia no outro servidor"
SSH="ssh -i $CHAVE -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=/opt/fuse-agent/known_hosts -o ConnectTimeout=30"
rsync -t -e "$SSH" "$DIR/diario/$arquivo" "$DESTINO:diario/"
etapa="fotos e vídeos"
cd "$DADOS"
pastas=(); for p in uploads studio wa-motor/*/midia; do [ -d "$p" ] && pastas+=("$p"); done
nice -n 15 rsync -rltR --bwlimit=20000 -e "$SSH" "${pastas[@]}" "$DESTINO:arquivos/"
fora=true etapa=pronto
avisar true
echo "OK: $arquivo ($tam bytes), com cópia no outro servidor."
