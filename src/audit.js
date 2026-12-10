// Registro de toda ação feita pelo painel: quem, quando, em qual app, motivo e detalhe.
module.exports = (db) => {
  const ins = db.prepare('INSERT INTO audit (at, actor, action, app_id, target, reason, detail) VALUES (?, ?, ?, ?, ?, ?, ?)');
  return ({ actor = 'admin', action, appId = null, target = null, reason = null, detail = null }) =>
    ins.run(Date.now(), actor, action, appId, target, reason, detail == null ? null : typeof detail === 'string' ? detail : JSON.stringify(detail)).lastInsertRowid;
};
