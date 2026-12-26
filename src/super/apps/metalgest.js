// MetalGest: cada cadastro é uma conta própria. A área do dono é a padrão do conector.
module.exports = require('../padrao')({
  id: 'metalgest',
  tem: ['health', 'metrics', 'users', 'actions', 'pending'],
  acoes: ['approve', 'block', 'unblock', 'reset_access'],
  planos: { FREE: 'Gratuito' },
  extras: { ultimo_acesso: 'Último acesso', assinatura: 'Assinatura' },
  nota: 'Aguardando é quem ainda não confirmou o e-mail.',
});
