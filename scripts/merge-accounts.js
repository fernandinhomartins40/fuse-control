// Une todas as contas numa só e apaga as demais. Uso único, rodado com o app PARADO:
//   TARGET_EMAIL_SHA256=<sha256 do e-mail> DRY_RUN=1 node merge-accounts.js /app/data/envios.db
// O e-mail vai como hash para não aparecer no repositório nem nos logs (ambos públicos). Só imprime contagens.
// - Faz backup do banco antes (envios.backup-<data>.db, mesma pasta).
// - Contatos: o número que não existe na conta destino é movido; o que existe é mesclado
//   (enviado vale mais que pendente, que vale mais que falha; nome vazio é preenchido).
// - Histórico (send_log) inteiro, enviados e falhas, passa para a conta destino.
// - Mensagem/imagem/ordem da conta destino são mantidas; as das outras contas somem com elas.
const path = require('path');
const crypto = require('crypto');
const Database = require(process.env.SQLITE_MODULE || 'better-sqlite3');

const [dbPath] = process.argv.slice(2);
const hash = String(process.env.TARGET_EMAIL_SHA256 || '').toLowerCase();
const dryRun = process.env.DRY_RUN === '1';
if (!dbPath || !/^[0-9a-f]{64}$/.test(hash)) throw new Error('uso: TARGET_EMAIL_SHA256=<hash> node merge-accounts.js <banco>');

const RANK = { sent: 3, pending: 2, failed: 1 };
const sha = (s) => crypto.createHash('sha256').update(String(s).trim().toLowerCase()).digest('hex');

(async () => {
  const db = new Database(dbPath);
  db.pragma('foreign_keys = ON');
  const users = db.prepare('SELECT id, email FROM users ORDER BY id').all();
  const target = users.find((u) => sha(u.email) === hash);
  if (!target) throw new Error('Conta destino não encontrada; nada foi alterado.');
  const others = users.filter((u) => u.id !== target.id).map((u) => u.id);
  const count = (sql, ...a) => db.prepare(sql).get(...a).n;
  const summary = (label) => console.log(label, JSON.stringify({
    contas: count('SELECT COUNT(*) n FROM users'),
    contatos_destino: count('SELECT COUNT(*) n FROM contacts WHERE user_id = ?', target.id),
    por_status_destino: db.prepare('SELECT status, COUNT(*) n FROM contacts WHERE user_id = ? GROUP BY status').all(target.id),
    historico_destino: count('SELECT COUNT(*) n FROM send_log WHERE user_id = ?', target.id),
    historico_total: count('SELECT COUNT(*) n FROM send_log'),
    numeros_distintos_total: count('SELECT COUNT(DISTINCT phone) n FROM contacts'),
  }));
  console.log('conta destino id', target.id, '| contas a unir:', others.join(', ') || 'nenhuma');
  summary('ANTES');

  const byPhone = db.prepare('SELECT * FROM contacts WHERE user_id = ? AND phone = ?');
  const merge = db.transaction(() => {
    let moved = 0;
    let merged = 0;
    for (const o of others) {
      for (const c of db.prepare('SELECT * FROM contacts WHERE user_id = ?').all(o)) {
        const t = byPhone.get(target.id, c.phone);
        if (!t) {
          db.prepare('UPDATE contacts SET user_id = ? WHERE id = ?').run(target.id, c.id);
          moved++;
          continue;
        }
        const best = (RANK[c.status] || 0) > (RANK[t.status] || 0) ? c : t;
        const sentAt = [t.sent_at, c.sent_at].filter(Boolean).sort().pop() || null;
        db.prepare('UPDATE contacts SET status = ?, error = ?, sent_at = ?, name = COALESCE(NULLIF(name, \'\'), ?) WHERE id = ?')
          .run(best.status, best.status === 'failed' ? best.error : null, best.status === 'sent' ? sentAt : null, c.name, t.id);
        db.prepare('UPDATE send_log SET contact_id = ? WHERE contact_id = ?').run(t.id, c.id);
        db.prepare('DELETE FROM contacts WHERE id = ?').run(c.id);
        merged++;
      }
      db.prepare('UPDATE send_log SET user_id = ? WHERE user_id = ?').run(target.id, o);
      db.prepare('DELETE FROM users WHERE id = ?').run(o); // sessões e configurações da conta saem junto (cascade)
    }
    console.log('contatos movidos:', moved, '| números repetidos mesclados:', merged);
  });

  if (dryRun) {
    // Simulação: aplica e desfaz, para mostrar o resultado sem alterar nada.
    db.exec('SAVEPOINT simulacao');
    merge();
    summary('DEPOIS (simulação, desfeito)');
    db.exec('ROLLBACK TO simulacao; RELEASE simulacao');
    return;
  }
  const backup = path.join(path.dirname(dbPath), `envios.backup-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  await db.backup(backup);
  console.log('backup criado:', path.basename(backup));
  merge();
  summary('DEPOIS');
  db.close();
})().catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
