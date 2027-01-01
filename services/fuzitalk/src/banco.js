const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');
const { DATA_DIR } = require('./config');

const PASTA = path.resolve(DATA_DIR, 'arquivos');
fs.mkdirSync(PASTA, { recursive: true });

const db = new Database(path.join(DATA_DIR, 'fuzitalk.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY, nome TEXT NOT NULL, email TEXT NOT NULL UNIQUE, senha TEXT NOT NULL,
  email_confirmado INTEGER NOT NULL DEFAULT 0, chave_api TEXT UNIQUE, termos_em INTEGER NOT NULL, criado_em INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessoes (
  hash TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE, expira_em INTEGER NOT NULL
);
-- Links de uso único: confirmação de e-mail, troca de senha e a volta do TikTok.
CREATE TABLE IF NOT EXISTS links (
  hash TEXT PRIMARY KEY, tipo TEXT NOT NULL, usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  sessao TEXT, expira_em INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS contas (
  id INTEGER PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  open_id TEXT NOT NULL, nome TEXT NOT NULL, escopos TEXT NOT NULL, acesso TEXT NOT NULL, renovacao TEXT NOT NULL,
  acesso_expira INTEGER NOT NULL, renovacao_expira INTEGER NOT NULL, precisa_reconectar INTEGER NOT NULL DEFAULT 0,
  criada_em INTEGER NOT NULL, UNIQUE (usuario_id, open_id)
);
-- tipo: video ou foto. preparado: chegou por outro programa e espera a confirmação da pessoa, com legenda e horário sugeridos.
CREATE TABLE IF NOT EXISTS arquivos (
  id INTEGER PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL, arquivo TEXT NOT NULL UNIQUE, nome TEXT NOT NULL, bytes INTEGER NOT NULL, segundos REAL,
  preparado INTEGER NOT NULL DEFAULT 0, legenda TEXT NOT NULL DEFAULT '', quando INTEGER,
  apagado INTEGER NOT NULL DEFAULT 0, criado_em INTEGER NOT NULL
);
-- tipo: video ou fotos. modo: direto (publica) ou rascunho (a pessoa termina no aplicativo do TikTok).
-- estado: agendado, enviando, processando, publicado, rascunho, falhou, cancelado
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  conta_id INTEGER REFERENCES contas(id) ON DELETE SET NULL, conta_nome TEXT NOT NULL,
  tipo TEXT NOT NULL, modo TEXT NOT NULL, titulo TEXT NOT NULL, legenda TEXT NOT NULL, privacidade TEXT, musica INTEGER NOT NULL, comentarios INTEGER NOT NULL, dueto INTEGER NOT NULL, stitch INTEGER NOT NULL,
  marca_propria INTEGER NOT NULL, marca_terceiro INTEGER NOT NULL, feito_com_ia INTEGER NOT NULL,
  quando INTEGER NOT NULL, aceite_em INTEGER NOT NULL, estado TEXT NOT NULL, motivo TEXT,
  tentativas INTEGER NOT NULL DEFAULT 0, publish_id TEXT, midia TEXT UNIQUE, enviado_em INTEGER, mudou_em INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS post_arquivos (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  arquivo_id INTEGER NOT NULL REFERENCES arquivos(id) ON DELETE CASCADE,
  ordem INTEGER NOT NULL, PRIMARY KEY (post_id, ordem)
);
CREATE INDEX IF NOT EXISTS post_arquivos_arquivo ON post_arquivos (arquivo_id);
CREATE INDEX IF NOT EXISTS posts_fila ON posts (estado, quando);
CREATE INDEX IF NOT EXISTS posts_usuario ON posts (usuario_id, quando);
`);

const caminho = (arquivo) => path.join(PASTA, arquivo);
module.exports = { db, PASTA, caminho };
