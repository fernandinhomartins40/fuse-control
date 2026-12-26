// Bora Marca não tem super-admin próprio: a área do dono é a padrão do conector.
module.exports = require('../padrao')({
  id: 'boramarca',
  tem: ['health', 'metrics', 'users', 'actions', 'billing'],
  acoes: ['set_plan'],
  planos: { essencial: 'Essencial', maos_livres: 'Mãos Livres', salao: 'Salão', premium: 'Premium' },
  extras: { salon: 'Espaço', team: 'Pessoas na equipe', subscription: 'Assinatura' },
  nota: 'Cada conta é o dono de um espaço. Quem tem assinatura paga troca de plano pela própria assinatura.',
});
