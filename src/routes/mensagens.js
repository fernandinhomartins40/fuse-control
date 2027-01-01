// Mensagens: uma caixa só para WhatsApp, Instagram Direct e Messenger. A tela (public/mensagens.js) conversa direto
// com o serviço Campanhas pelo /campanhas/api, que já passa pelo login do painel.
module.exports = function mensagens(app, ctx) {
  const { views, requireLogin } = ctx;
  const ICONES = ['play', 'pause', 'map-pin', 'vote', 'calendar', 'user-round', 'reply', 'smile', 'check', 'check-check', 'clock', 'zap', 'arrow-down', 'chevron-down', 'plus', 'trash-2', 'pencil', 'copy', 'paperclip', 'file', 'triangle-alert', 'download', 'keyboard', 'arrow-left', 'arrow-up', 'mic', 'image', 'sparkles', 'circle-check', 'x', 'search', 'bot', 'users', 'chevron-right', 'external-link', 'square', 'sliders'];
  app.get('/mensagens', requireLogin, (req, res) => {
    res.set('Content-Security-Policy', `${res.get('Content-Security-Policy') || "default-src 'self'"}; media-src 'self' blob:`);
    res.send(views.page('Mensagens · Fuse Control', `${views.header('/mensagens')}<main id="msg" class="msg"><p class="muted">Abrindo…</p></main>
<div hidden>${ICONES.map((n) => `<i data-i="${n}">${views.icon(n)}</i>`).join('')}</div>`, { styles: ['mensagens.css'], scripts: ['/static/microfone.js', '/static/mensagens.js'] }));
  });
};
