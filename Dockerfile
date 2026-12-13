# Imagem final da aplicação: junta a base (Chromium) com o node_modules já compilado.
# BASE_IMAGE e DEPS_IMAGE são passados pelo workflow com a tag do commit.
ARG BASE_IMAGE=ghcr.io/fernandinhomartins40/para2026-whatsapp-base:latest
ARG DEPS_IMAGE=ghcr.io/fernandinhomartins40/para2026-whatsapp-deps:latest
ARG MOTOR_IMAGE=ghcr.io/fernandinhomartins40/para2026-whatsapp-motor:latest

FROM ${DEPS_IMAGE} AS deps
FROM ${MOTOR_IMAGE} AS motor

FROM ${BASE_IMAGE}

ENV NODE_ENV=production \
    TZ=America/Sao_Paulo \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    DATA_DIR=/app/data \
    PORT=3000 \
    MOTOR_PATH=/usr/local/bin/zapfuse-motor \
    U2NET_HOME=/opt/u2net

WORKDIR /app

# Estúdio: agentes Claude Code, Codex e Antigravity CLI (agy) (rodam na pasta de cada marca), Python/Pillow para o logo
# original nas artes, e o kit de vídeo: Remotion (com o navegador de render), narração edge-tts (grátis) e numpy para a trilha.
# "Remover fundo" do editor: rembg com o modelo u2net (livre), já baixado na imagem. Não usar bria-rmbg (licença comercial).
# O agy guarda o login no chaveiro do sistema: dbus + gnome-keyring, abertos pelo scripts/agy-run a cada execução.
ENV PATH=/opt/agy/.local/bin:$PATH \
    AGY_CLI_DISABLE_AUTO_UPDATE=true
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-pil python3-numpy python3-pip git ripgrep curl dbus gnome-keyring \
 && rm -rf /var/lib/apt/lists/* \
 && pip3 install --no-cache-dir --break-system-packages edge-tts "rembg[cpu]" \
 && python3 -c "from rembg import new_session; new_session('u2net')" \
 && npm install -g @anthropic-ai/claude-code @openai/codex \
 && npm cache clean --force \
 && mkdir -p /opt/agy && curl -fsSL https://antigravity.google/cli/install.sh | HOME=/opt/agy bash \
 && /opt/agy/.local/bin/agy --version
COPY --chmod=755 scripts/agy-run /usr/local/bin/agy-run

COPY studio-video/package.json studio-video/package-lock.json ./studio-video/
RUN cd studio-video && npm ci --no-audit --no-fund && npx remotion browser ensure && npm cache clean --force
COPY studio-video ./studio-video

COPY --from=motor /zapfuse-motor /usr/local/bin/zapfuse-motor
COPY --from=deps /app/node_modules ./node_modules
COPY package.json package-lock.json ./
COPY src ./src
COPY public ./public
COPY docs ./docs
COPY scripts/sem-fundo.py ./scripts/

RUN mkdir -p /app/data
VOLUME ["/app/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "src/server.js"]
