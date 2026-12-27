// Avisos no celular: página /avisos (ligar, escolher, histórico), o service worker e as entradas de quem avisa
// (Campanhas, computador e o backup das VPS).
const express = require('express');
const path = require('path');
const sso = require('../sso');
const avisos = require('../avisos');

module.exports = function rotas(app, ctx, env = process.env) {
  const { db, views, requireLogin, auth } = ctx;
  const { esc, icon } = views;
  const json = express.json({ limit: '20kb' });
  const chave = (nome) => (req, res, next) => {
    const token = (req.get('authorization') || '').replace(/^Bearer /, '');
    if ((env[nome] || '').length < 32 || !auth.safeEqual(token, env[nome])) return res.status(401).end();
    next();
  };

  // ---------- Quem avisa ----------
  const receber = (req, res) => {
    const b = req.body || {};
    if (!avisos.TIPOS[b.tipo] || typeof b.titulo !== 'string' || !b.titulo.trim()) return res.status(400).json({ error: 'aviso inválido' });
    const id = avisos.enviar(db, { tipo: b.tipo, titulo: b.titulo, texto: String(b.texto || ''), url: String(b.url || '/avisos'), chave: b.chave ? String(b.chave).slice(0, 200) : null, janela: Math.min(Math.max(Number(b.janela) || 30 * 60_000, 0), 7 * 86_400_000) });
    res.json({ ok: true, repetido: id === null });
  };
  app.post('/internal/avisos', (req, res, next) => (sso.verify(env.CAMPANHAS_SSO_SECRET || '', req.get('x-fuse-auth')) ? next() : res.status(401).end()), json, receber);
  app.post('/api/pc/aviso', chave('REMOTE_TOKEN'), json, (req, res) => { req.body = { ...req.body, tipo: 'claude' }; receber(req, res); });
  app.post('/api/agent/backup', chave('AGENT_TOKEN'), json, (req, res) => {
    const b = req.body || {};
    if (typeof b.ok !== 'boolean') return res.status(400).end();
    db.prepare('INSERT INTO backups (at, ok, fora, bytes, arquivo, etapa) VALUES (?, ?, ?, ?, ?, ?)').run(Date.now(), b.ok ? 1 : 0, b.fora ? 1 : 0, Number(b.bytes) || 0, String(b.arquivo || '').slice(0, 120), String(b.etapa || '').slice(0, 80));
    db.prepare('DELETE FROM backups WHERE at < ?').run(Date.now() - 120 * 86_400_000);
    res.status(204).end();
  });

  // ---------- O aparelho ----------
  // Na raiz para poder valer no painel inteiro.
  app.get('/sw.js', (req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(__dirname, '..', 'public', 'sw.js')));
  app.get('/avisos/chave', requireLogin, (req, res) => res.json({ chave: avisos.chavePublica(db) }));
  app.post('/avisos/aparelho', requireLogin, json, async (req, res) => {
    try {
      avisos.inscrever(db, req.body?.inscricao, req.body?.nome);
      res.json({ ok: true });
    } catch (e) { res.status(400).json({ erro: e.message }); }
  });
  app.post('/avisos/aparelho/tirar', requireLogin, json, (req, res) => {
    db.prepare('DELETE FROM aparelhos WHERE endpoint = ?').run(String(req.body?.endpoint || ''));
    res.json({ ok: true });
  });
  app.post('/avisos/testar', requireLogin, async (req, res) => {
    const n = await avisos.tocar(db, { titulo: 'Fuse Control', texto: 'Os avisos estão funcionando neste aparelho.', url: '/avisos', marca: 'teste' });
    res.json({ ok: n > 0, n });
  });
  app.post('/avisos/tipos', requireLogin, json, (req, res) => {
    avisos.desligar(db, Array.isArray(req.body?.desligados) ? req.body.desligados : []);
    res.json({ ok: true });
  });

  // ---------- Página ----------
  app.get('/avisos', requireLogin, (req, res) => {
    const lista = db.prepare('SELECT * FROM avisos ORDER BY id DESC LIMIT 60').all();
    const fora = avisos.desligados(db);
    const bk = avisos.ultimoBackup(db);
    const agora = Date.now();
    const html = views.page('Avisos · Fuse Control', `${views.header('/avisos')}<main class="avisos">
<div class="head"><div><h1>Avisos</h1><p>Tudo que pediu a sua atenção.</p></div></div>
<section id="ligar" class="card liga-avisos"><div><h3>Receber neste aparelho</h3><p class="muted" id="estado">Verificando…</p></div>
<div class="chips"><button id="ligar-btn" hidden>${icon('bell')}Ligar avisos</button><button id="testar" class="ghost" hidden>Enviar um teste</button><button id="desligar" class="ghost" hidden>Desligar aqui</button></div></section>
<section><div class="sec-head"><h2>Últimos avisos</h2></div>${lista.length ? `<ul class="todo">${lista.map((a) => `<li${a.visto ? '' : ' class="novo"'}><span class="sign">${icon(avisos.TIPOS[a.tipo]?.icone || 'bell')}</span>
<div><a class="name" href="/avisos/${a.id}"><b>${esc(a.titulo)}</b></a>${esc(a.texto)} <small>há ${views.ago(Math.max(0, agora - a.at))}</small></div></li>`).join('')}</ul>` : '<p class="muted">Nenhum aviso ainda.</p>'}</section>
<section><div class="sec-head"><h2>O que toca no celular</h2></div><div class="card checks" id="tipos">${Object.entries(avisos.TIPOS).map(([id, t]) => `<label class="check"><input type="checkbox" value="${id}"${fora.includes(id) ? '' : ' checked'}><span><b>${t.nome}</b><br><small class="muted">${t.texto}</small></span></label>`).join('')}</div></section>
<section><div class="sec-head"><h2>Backup</h2></div><div class="card"><p>${bk ? `Último backup há ${views.ago(agora - bk.at)}, com ${(bk.bytes / 1e6).toFixed(1).replace('.', ',')} MB${bk.fora ? ' e cópia no outro servidor' : ''}.` : 'O primeiro backup ainda não terminou.'}</p><p class="muted">Todo dia de madrugada: painel, contatos, conversas, campanhas e conexões do WhatsApp. Fotos e vídeos também têm cópia.</p></div></section>
</main>`, { scripts: ['/static/avisos.js'] });
    db.prepare('UPDATE avisos SET visto = 1 WHERE visto = 0').run();
    res.send(html);
  });
  app.get('/avisos/:id(\\d+)', requireLogin, (req, res) => {
    const a = db.prepare('SELECT * FROM avisos WHERE id = ?').get(req.params.id);
    if (a) db.prepare('UPDATE avisos SET visto = 1 WHERE id = ?').run(a.id);
    res.redirect(a?.url || '/avisos');
  });
};
