# node_modules de produção. Usa a imagem completa (tem python3, make e g++)
# para compilar módulos nativos como o better-sqlite3 quando não há binário pronto.
FROM node:22-bookworm

WORKDIR /app
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

COPY package.json package-lock.json ./
# --omit=optional: o fabric traz canvas/jsdom opcionais (só para rodar no Node); aqui ele roda no navegador.
RUN npm ci --omit=dev --omit=optional \
 && rm -rf /root/.npm
