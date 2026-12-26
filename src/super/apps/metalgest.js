// MetalGest: cada cadastro é uma conta própria. Área padrão do conector, mais o que a tela "Usuários" do app faz.
const PAPEL = { USER: 'Usuário', MANAGER: 'Gerente', ADMIN: 'Administrador' };
const papel = ['role', 'Papel', 'escolha', { opcoes: PAPEL, req: true, padrao: 'USER' }];
const SENHA = '8 ou mais caracteres.';

module.exports = require('../padrao')({
  id: 'metalgest',
  tem: ['health', 'metrics', 'users', 'actions', 'pending'],
  acoes: ['approve', 'block', 'unblock', 'reset_access'],
  planos: { FREE: 'Gratuito' },
  extras: { ultimo_acesso: 'Último acesso', servicos: 'Serviços', ordens_de_servico: 'Ordens de serviço', lancamentos: 'Lançamentos', lancamentos_valor: 'Soma dos lançamentos (R$)', orcamentos: 'Orçamentos' },
  nota: 'Aguardando é quem ainda não confirmou o e-mail.',
  mais: {
    lista: (c) => [c.acao('criar')],
    conta: (c, u, x) => [
      c.acao('editar', { id: u.id }, { name: u.name, email: u.email, role: x.papel, emailVerified: u.status === 'active' }),
      c.acao('trocarSenha', { id: u.id }),
      c.acao('excluir', { id: u.id }),
    ],
    acoes: {
      criar: { chamada: 'POST /internal/users', rotulo: 'Nova conta', botao: 'Criar', campos: [['name', 'Nome', 'texto', { req: true, max: 200 }], ['email', 'E-mail', 'email', { req: true }], ['password', 'Senha inicial', 'senha', { req: true, dica: SENHA }], papel], sensivel: true, feito: 'Conta criada.', depois: (r) => `conta/${r.id}` },
      editar: { chamada: 'PUT /internal/users/:id', rotulo: 'Editar', campos: [['name', 'Nome', 'texto', { req: true, max: 200 }], ['email', 'E-mail', 'email', { req: true }], papel, ['emailVerified', 'E-mail confirmado', 'sim']], sensivel: true },
      trocarSenha: { chamada: 'POST /internal/users/:id/reset-password', rotulo: 'Definir senha', campos: [['newPassword', 'Senha nova', 'senha', { req: true, dica: SENHA }]], aviso: 'A senha atual deixa de valer e a pessoa sai de todos os aparelhos.', perigo: true, sensivel: true, feito: 'Senha trocada.' },
      excluir: { chamada: 'DELETE /internal/users/:id', rotulo: 'Excluir conta', aviso: 'Apaga para sempre a conta e tudo dela: clientes, produtos, orçamentos, ordens de serviço e lançamentos.', perigo: true, sensivel: true, feito: 'Conta excluída.', depois: () => 'contas' },
    },
  },
});
