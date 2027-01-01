// Tudo vem do ambiente. Sem as chaves do TikTok, o app abre e avisa que a conexão está desligada.
const MB = 1024 * 1024;
const env = process.env;

module.exports = {
  PORT: Number(env.PORT || 3000),
  DATA_DIR: env.DATA_DIR || './data',
  APP_URL: (env.APP_URL || 'http://localhost:3000').replace(/\/+$/, ''),
  // Protege no banco as autorizações do TikTok. Trocar a chave obriga todos a conectar de novo.
  CHAVE: env.FUZITALK_CHAVE || '',
  CADASTRO_ABERTO: env.CADASTRO_ABERTO !== 'nao',
  TIKTOK_CLIENT_KEY: env.TIKTOK_CLIENT_KEY || '',
  TIKTOK_CLIENT_SECRET: env.TIKTOK_CLIENT_SECRET || '',
  TIKTOK_API: env.TIKTOK_API || 'https://open.tiktokapis.com',
  TIKTOK_AUTORIZAR: env.TIKTOK_AUTORIZAR || 'https://www.tiktok.com/v2/auth/authorize/',
  VELOMAIL_API_KEY: env.VELOMAIL_API_KEY || '',
  VELOMAIL_URL: env.VELOMAIL_URL || 'https://www.velomail.com.br/api',
  EMAIL_DE: env.EMAIL_DE || 'fuzitalk@fuseagencia.com.br',
  // Limites de armazenamento: o disco do servidor é dividido com outros sites.
  MAX_VIDEO: Number(env.MAX_VIDEO_MB || 250) * MB,
  MAX_CONTA: Number(env.MAX_CONTA_MB || 1000) * MB,
  MAX_TOTAL: Number(env.MAX_TOTAL_MB || 10000) * MB,
  MAX_DIAS_AGENDA: 60,
  CICLO_MS: Number(env.CICLO_MS ?? 15000),
};
