const senha = ['senha', 'Senha (8 ou mais caracteres)', 'senha', { req: true }];

module.exports = {
  id: 'fuse-acesso',
  raiz: '/internal',
  paginas: [
    {
      id: '', nome: 'Amigos',
      async ver(c) {
        const r = await c.get('GET /amigos');
        const nome = Object.fromEntries(r.apps.map((a) => [a.id, a.nome]));
        return [
          c.table(r.amigos, [['Amigo', (x) => c.lines(c.link(x.nome, `amigo/${x.id}`), c.muted(x.email))], ['Aplicativos liberados', (x) => x.apps.map((a) => nome[a] || a).join(', ') || 'Nenhum'], ['Aparelhos', 'aparelhos', c.num]], { empty: 'Nenhum amigo ainda.' }),
          c.acao('criar'),
        ];
      },
    },
    {
      id: 'amigo', nome: 'Amigo', menu: '', oculta: true,
      async ver(c) {
        const a = await c.get('GET /amigos/:id', { id: c.id });
        c.titulo(a.nome, a.email, [c.url(''), 'Amigos']);
        const p = { id: c.id };
        return [
          c.section('Aplicativos', c.table(a.apps, [['Aplicativo', 'nome'], ['Situação', (x) => (a.liberados.includes(x.id) ? c.pill('Liberado', 'ok') : c.pill('Bloqueado'))],
            ['Ação', (x) => { const sim = !a.liberados.includes(x.id); return c.acao('aplicativo', { ...p, app: x.id, liberar: sim }, {}, {}, { rotulo: sim ? 'Liberar' : 'Bloquear' }); }]])),
          c.section(`Aparelhos (limite ${a.max_aparelhos})`, c.table(a.aparelhos, [['Aparelho', (x) => c.lines(x.nome || 'Sem nome', c.muted(x.aparelho.slice(0, 12)))], ['Último uso', 'ultimo_uso', c.when], ['Situação', (x) => (x.revogado ? c.pill('Desconectado') : c.acao('desconectar', { ...p, aparelho: x.aparelho }))]])),
          c.section('Administrar', c.acao('trocarSenha', p), c.acao('excluir', p)),
        ];
      },
    },
  ],
  acoes: {
    criar: { chamada: 'POST /amigos', rotulo: 'Novo amigo', botao: 'Criar', campos: [['nome', 'Nome', 'texto', { req: true, max: 100 }], ['email', 'E-mail', 'email', { req: true }], senha], depois: (r) => `amigo/${r.id}` },
    aplicativo: { chamada: 'POST /amigos/:id/app', rotulo: 'Liberar', corpo: (b, p) => ({ app: p.app, liberar: p.liberar }) },
    desconectar: { chamada: 'POST /amigos/:id/aparelho', rotulo: 'Desconectar', corpo: (b, p) => ({ aparelho: p.aparelho }) },
    trocarSenha: { chamada: 'POST /amigos/:id/senha', rotulo: 'Trocar senha', sensivel: true, campos: [senha], feito: 'Senha trocada.' },
    excluir: { chamada: 'POST /amigos/:id/excluir', rotulo: 'Excluir amigo', perigo: true, sensivel: true, aviso: 'Apaga o amigo e todos os aparelhos dele.', depois: () => '' },
  },
};
