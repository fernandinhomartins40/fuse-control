#!/usr/bin/env bash
# Testa deploy/deploy.sh sem Docker: docker, curl e sleep falsos no PATH.
# O docker falso imita o compose: a variável do ambiente vence o --env-file.
set -uo pipefail

RAIZ="$(cd "$(dirname "$0")/../../.." && pwd)"
SCRIPT="${DEPLOY_SCRIPT:-$RAIZ/deploy/deploy.sh}"
FALHAS=0; TOTAL=0

confere() { # descrição, condição
  TOTAL=$((TOTAL + 1))
  if eval "$2"; then echo "  ok  $1"; else echo "  FALHOU  $1"; FALHAS=$((FALHAS + 1)); fi
}

prepara() {
  T="$(mktemp -d)"; mkdir -p "$T/bin" "$T/app"
  cat > "$T/bin/docker" <<'D'
#!/usr/bin/env bash
envf=""; args=("$@")
for i in "${!args[@]}"; do [ "${args[$i]}" = "--env-file" ] && envf="${args[$((i+1))]}"; done
img="${FUSE_CONTROL_IMAGE:-}"
[ -z "$img" ] && [ -n "$envf" ] && img="$(grep '^FUSE_CONTROL_IMAGE=' "$envf" | cut -d= -f2-)"
case " $* " in
  *" pull"*) echo "pull $img" >> "$ESTADO/log"; grep -qxF "$img" "$ESTADO/pull_falha" 2>/dev/null && exit 1; exit 0 ;;
  *" up "*) echo "up $img" >> "$ESTADO/log"; grep -qxF "$img" "$ESTADO/up_falha" 2>/dev/null && exit 1; echo "$img" > "$ESTADO/rodando"; exit 0 ;;
  *" logs "*) exit 0 ;;
esac
exit 0
D
  cat > "$T/bin/curl" <<'C'
#!/usr/bin/env bash
img="$(cat "$ESTADO/rodando" 2>/dev/null)"
[ -n "$img" ] && ! grep -qxF "$img" "$ESTADO/sem_resposta" 2>/dev/null
C
  printf '#!/bin/sh\nexit 0\n' > "$T/bin/sleep"
  printf '#!/bin/sh\nexit 0\n' > "$T/bin/chown"
  mkdir -p "$T/app/fuseco/workspace"; echo '{}' > "$T/app/fuseco/openclaw.json"; echo x > "$T/app/fuseco/workspace/SOUL.md"
  chmod +x "$T/bin/"*
  : > "$T/log"
}

roda() { # imagem nova do painel
  ( export PATH="$T/bin:$PATH" ESTADO="$T" APP_DIR="$T/app" FUSECO_DIR="$T/fuseco" HEALTH_ATTEMPTS=3 HEALTH_SLEEP=0
    FUSE_CONTROL_IMAGE="$1" CAMPANHAS_IMAGE="ghcr.io/x/campanhas@sha256:c1" \
    AGENT_TOKEN=ficticio SETUP_TOKEN=ficticio CAMPANHAS_SSO_SECRET=ficticio \
    bash "$SCRIPT" ) > "$T/saida" 2>&1
  echo $? > "$T/codigo"
}

anterior() { printf 'FUSE_CONTROL_IMAGE=%s\nCAMPANHAS_IMAGE=ghcr.io/x/campanhas@sha256:c0\n' "$1" > "$T/app/images.env"; echo "$1" > "$T/rodando"; }
img_atual() { grep '^FUSE_CONTROL_IMAGE=' "$T/app/images.env" | cut -d= -f2-; }

V1=ghcr.io/x/painel@sha256:v1
V2=ghcr.io/x/painel@sha256:v2

echo "1. versão nova responde"
prepara; anterior "$V1"; roda "$V2"
confere "sai com 0" '[ "$(cat $T/codigo)" = 0 ]'
confere "images.env aponta para a nova" '[ "$(img_atual)" = "$V2" ]'
confere "images.env.previous guarda a anterior" 'grep -q "$V1" "$T/app/images.env.previous"'
confere "a nova está rodando" '[ "$(cat $T/rodando)" = "$V2" ]'
confere "app.env gravado sem permissão para outros" '[ "$(stat -c %a $T/app/app.env)" = 600 ]'

echo "2. versão nova sobe mas não responde"
prepara; anterior "$V1"; echo "$V2" > "$T/sem_resposta"; roda "$V2"
confere "sai com 1" '[ "$(cat $T/codigo)" = 1 ]'
confere "a anterior volta a rodar" '[ "$(cat $T/rodando)" = "$V1" ]'
confere "images.env volta para a anterior" '[ "$(img_atual)" = "$V1" ]'
confere "images.env.failed guarda a quebrada" 'grep -q "$V2" "$T/app/images.env.failed"'
confere "avisa que a anterior voltou" 'grep -q "Versão anterior de volta no ar" "$T/saida"'

echo "3. versão nova nem sobe (up falha)"
prepara; anterior "$V1"; echo "$V2" > "$T/up_falha"; roda "$V2"
confere "sai com 1" '[ "$(cat $T/codigo)" = 1 ]'
confere "a anterior volta a rodar" '[ "$(cat $T/rodando)" = "$V1" ]'
confere "o compose tentou subir a anterior" 'grep -qx "up $V1" "$T/log"'

echo "4. pull falha"
prepara; anterior "$V1"; echo "$V2" > "$T/pull_falha"; roda "$V2"
confere "sai com erro" '[ "$(cat $T/codigo)" != 0 ]'
confere "images.env continua na anterior" '[ "$(img_atual)" = "$V1" ]'
confere "nenhum up foi feito" '! grep -q "^up " "$T/log"'

echo "5. primeiro deploy sem versão anterior e sem resposta"
prepara; echo "$V2" > "$T/sem_resposta"; roda "$V2"
confere "sai com 1" '[ "$(cat $T/codigo)" = 1 ]'
confere "não tenta voltar" '! grep -q "Voltando para a versão anterior" "$T/saida"'

echo "6. a anterior também não responde"
prepara; anterior "$V1"; printf '%s\n%s\n' "$V1" "$V2" > "$T/sem_resposta"; roda "$V2"
confere "sai com 1" '[ "$(cat $T/codigo)" = 1 ]'
confere "avisa que a anterior também falhou" 'grep -q "a versão anterior também não respondeu" "$T/saida"'

echo "7. imagem sem digest"
prepara; roda "ghcr.io/x/painel:latest"
confere "recusa" '[ "$(cat $T/codigo)" = 1 ] && grep -q "imagem sem digest" "$T/saida"'
confere "nenhum comando do docker" '[ ! -s "$T/log" ]'

echo "$((TOTAL - FALHAS))/$TOTAL conferências passaram"
[ "$FALHAS" = 0 ]
