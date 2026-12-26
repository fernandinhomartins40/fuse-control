// Vigia Escolar: cada conta é uma rede de escolas, representada pelo dono. O app só manda contagens, nunca dado de aluno.
module.exports = require('../padrao')({
  id: 'vigiaescolar',
  tem: ['health', 'metrics', 'users', 'actions'],
  acoes: ['set_plan', 'block', 'unblock'],
  planos: { STARTER: 'Inicial', PRO: 'Profissional', ENTERPRISE: 'Empresarial' },
  extras: { dono: 'Dono', ultimo_acesso: 'Último acesso', pessoas: 'Pessoas com acesso', cameras: 'Câmeras', cameras_por_situacao: 'Câmeras por situação', computadores: 'Computadores nas escolas', computadores_ligados: 'Computadores ligados agora' },
  nota: 'Bloquear uma conta também tira o acesso dos responsáveis dos alunos. O app ainda não cobra.',
});
