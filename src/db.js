const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const dir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(dir, { recursive: true });

const db = new Database(path.join(dir, 'fuse-control.db'));
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS admin (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    email TEXT NOT NULL,
    password TEXT NOT NULL,
    totp_secret TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS reports (
    vps TEXT PRIMARY KEY,
    at INTEGER NOT NULL,
    json TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS checks (
    domain TEXT PRIMARY KEY,
    at INTEGER NOT NULL,
    ok INTEGER NOT NULL,
    status INTEGER,
    ms INTEGER,
    cert_expires INTEGER,
    error TEXT
  );
  CREATE TABLE IF NOT EXISTS deploys (
    repo TEXT PRIMARY KEY,
    at INTEGER NOT NULL,
    status TEXT,
    conclusion TEXT,
    url TEXT,
    created_at TEXT
  );
  CREATE TABLE IF NOT EXISTS registrations (
    name TEXT PRIMARY KEY,
    at INTEGER NOT NULL,
    registered INTEGER NOT NULL,
    expires INTEGER
  );
  -- domínios do usuário, com ou sem app (a validade oficial fica em registrations)
  CREATE TABLE IF NOT EXISTS domains (
    name TEXT PRIMARY KEY,
    source TEXT NOT NULL,           -- hostinger | manual
    expires INTEGER,                -- validade informada por quem vendeu
    project TEXT,                   -- repositório para o qual está reservado
    notes TEXT,
    muted INTEGER NOT NULL DEFAULT 0, -- 1 = não vou renovar: sem lembrete
    ip TEXT
  );
  CREATE TABLE IF NOT EXISTS icons (
    app_id TEXT PRIMARY KEY,
    at INTEGER NOT NULL,
    type TEXT NOT NULL,
    body BLOB NOT NULL
  );
  -- chaves coladas na tela Chaves, criptografadas (src/secrets.js)
  CREATE TABLE IF NOT EXISTS secrets (
    name TEXT PRIMARY KEY,
    value BLOB NOT NULL,
    at INTEGER NOT NULL
  );
  -- créditos das IAs da Fusai: última leitura, e o que o usuário informou
  CREATE TABLE IF NOT EXISTS ai_credits (
    provider_id TEXT PRIMARY KEY,
    at INTEGER NOT NULL,
    json TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS ai_mailed (
    key TEXT PRIMARY KEY,           -- alerta já avisado por e-mail
    level TEXT NOT NULL,
    at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS ai_manual (
    provider_id TEXT PRIMARY KEY,
    amount REAL,                    -- saldo em dólar no momento 'at'
    at INTEGER NOT NULL,
    low REAL                        -- avisar abaixo deste valor
  );
  -- números dos apps ligados (src/pulse.js): última leitura e evolução por dia
  CREATE TABLE IF NOT EXISTS pulse (
    app_id TEXT PRIMARY KEY,
    at INTEGER NOT NULL,            -- 0 = nunca leu
    json TEXT NOT NULL,
    error TEXT
  );
  CREATE TABLE IF NOT EXISTS pulse_daily (
    app_id TEXT NOT NULL,
    day TEXT NOT NULL,
    signups INTEGER NOT NULL,
    revenue_cents INTEGER NOT NULL,
    PRIMARY KEY (app_id, day)
  );
  -- conversa e análises do assistente
  CREATE TABLE IF NOT EXISTS assistant (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    role TEXT NOT NULL,             -- user | assistant | erro | analise
    text TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS alerts (
    key TEXT NOT NULL,
    level TEXT NOT NULL,
    msg TEXT NOT NULL,
    opened_at INTEGER NOT NULL,
    closed_at INTEGER
  );
  CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    app_id TEXT,
    target TEXT,
    reason TEXT,
    detail TEXT
  );
  -- pendências que o dono adiou (ate) ou mandou ignorar até resolver (ate nulo); piorou de nível, volta a aparecer
  CREATE TABLE IF NOT EXISTS alertas_adiados (
    key TEXT PRIMARY KEY,
    ate INTEGER,
    level TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS alerts_open ON alerts (closed_at, key);
  -- área financeiro/esteira
  CREATE TABLE IF NOT EXISTS costs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    app_id TEXT NOT NULL,
    description TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    period TEXT NOT NULL CHECK (period IN ('mensal', 'anual')),
    category TEXT NOT NULL CHECK (category IN ('vps', 'domínio', 'api', 'outro'))
  );
  CREATE TABLE IF NOT EXISTS pipeline (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    repo TEXT NOT NULL UNIQUE,
    nome TEXT NOT NULL,
    tipo TEXT NOT NULL DEFAULT 'startup',
    etapa TEXT NOT NULL,
    proxima_acao TEXT,
    notas TEXT,
    atualizado_em INTEGER NOT NULL
  );
`);

module.exports = db;
