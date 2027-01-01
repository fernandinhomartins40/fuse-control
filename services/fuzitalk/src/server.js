const fs = require('node:fs');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');
const express = require('express');
const C = require('./config');
const { db, caminho } = require('./banco');
const { sorteio, resumo, guardarSenha, conferirSenha } = require('./cofre');
const { Aviso } = require('./erro');
const { duracao } = require('./mp4');
const email = require('./email');
const tiktok = require('./tiktok');
const publicador = require('./publicador');

const DIA = 86400e3;
const PUBLICO = path.join(__dirname, '..', 'public');
const SEGURO = C.APP_URL.startsWith('https:');
const COOKIE = SEGURO ? '__Host-fz' : 'fz';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // só o nginx do host fala com este serviço
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' https: data: blob:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    ...(SEGURO && { 'Strict-Transport-Security': 'max-age=31536000' }),
  });
  next();
});
app.get('/healthz', (req, res) => { db.prepare('SELECT 1').get(); res.send('ok'); });

// Entrega do vídeo ao TikTok: endereço sorteado, que só funciona durante o envio daquela publicação.
app.get('/midia/:chave/:arquivo', (req, res) => {
  const a = db.prepare(`SELECT a.arquivo FROM posts p JOIN post_arquivos pa ON pa.post_id = p.id JOIN arquivos a ON a.id = pa.arquivo_id
    WHERE p.midia = ? AND pa.ordem = ? AND p.estado IN ('enviando', 'processando') AND a.apagado = 0`).get(req.params.chave, parseInt(req.params.arquivo, 10));
  if (!a) return res.sendStatus(404);
  res.sendFile(caminho(a.arquivo), { cacheControl: false });
});

// ---- Limite de tentativas, em memória ----
const contagem = new Map();
function limite(nome, max, minutos) {
  return (req, res, next) => {
    const chave = `${nome}|${req.usuario?.id ?? req.ip}`;
    const agora = Date.now();
    let c = contagem.get(chave);
    if (!c || c.ate < agora) contagem.set(chave, c = { n: 0, ate: agora + minutos * 60000 });
    if (++c.n > max) return next(new Aviso('Muitas tentativas seguidas. Espere alguns minutos e tente de novo.', 429));
    next();
  };
}
setInterval(() => { for (const [k, c] of contagem) if (c.ate < Date.now()) contagem.delete(k); }, 10 * 60000).unref();

// ---- Sessão ----
const biscoito = (req) => (req.headers.cookie || '').split(/;\s*/).find((p) => p.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
const opcoesCookie = { httpOnly: true, secure: SEGURO, sameSite: 'lax', path: '/' };
function abrirSessao(res, usuarioId) {
  const token = sorteio();
  db.prepare('INSERT INTO sessoes VALUES (?, ?, ?)').run(resumo(token), usuarioId, Date.now() + 30 * DIA);
  res.cookie(COOKIE, token, { ...opcoesCookie, maxAge: 30 * DIA });
}
app.use((req, res, next) => {
  const token = biscoito(req);
  if (token) {
    req.sessao = resumo(token);
    req.usuario = db.prepare('SELECT u.* FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id WHERE s.hash = ? AND s.expira_em > ?').get(req.sessao, Date.now());
  }
  next();
});
const logado = (req, res, next) => next(req.usuario ? undefined : new Aviso('Entre na sua conta para continuar.', 401, 'entrar'));
const confirmado = (req, res, next) => next(req.usuario.email_confirmado ? undefined : new Aviso('Confirme seu e-mail para continuar.', 403, 'confirmar'));

// ---- Links de uso único ----
function criarLink(tipo, usuarioId, duraMs, sessao = null) {
  const token = sorteio();
  db.prepare('INSERT INTO links VALUES (?, ?, ?, ?, ?)').run(resumo(token), tipo, usuarioId, sessao, Date.now() + duraMs);
  return token;
}
const gastarLink = (tipo, token) =>
  db.prepare('DELETE FROM links WHERE hash = ? AND tipo = ? AND expira_em > ? RETURNING *').get(resumo(token || ''), tipo, Date.now());

// ---- Páginas ----
const pagina = (nome) => (req, res) => res.sendFile(path.join(PUBLICO, `${nome}.html`));
const soVisitante = (req, res, next) => (req.usuario ? res.redirect('/painel') : next());
app.get('/entrar', soVisitante, pagina('entrar'));
app.get('/criar-conta', soVisitante, pagina('criar-conta'));
app.get('/painel', (req, res, next) => (req.usuario ? next() : res.redirect('/entrar')), (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
}, pagina('painel'));
app.get('/confirmar', (req, res) => {
  const link = gastarLink('confirmar', req.query.t);
  if (link) db.prepare('UPDATE usuarios SET email_confirmado = 1 WHERE id = ?').run(link.usuario_id);
  res.redirect(`/${req.usuario ? 'painel' : 'entrar'}?aviso=${link ? 'email-confirmado' : 'link-vencido'}`);
});

// ---- Conexão com o TikTok ----
app.get('/conectar/tiktok', (req, res, next) => (req.usuario ? next() : res.redirect('/entrar')), (req, res) => {
  if (!req.usuario.email_confirmado) return res.redirect('/painel?aviso=confirme-email');
  if (!tiktok.ligado()) return res.redirect('/painel?aviso=tiktok-desligado');
  res.redirect(tiktok.enderecoAutorizar(criarLink('tiktok', req.usuario.id, 15 * 60000, req.sessao)));
});
app.get('/conectar/tiktok/volta', async (req, res) => {
  // O pedido precisa voltar para a mesma sessão que o começou.
  const link = gastarLink('tiktok', req.query.state);
  if (!link || link.sessao !== req.sessao || !req.usuario) return res.redirect('/painel?aviso=conexao-vencida');
  if (!req.query.code) return res.redirect('/painel?aviso=conexao-cancelada');
  try {
    await tiktok.conectar(req.usuario.id, String(req.query.code));
    res.redirect('/painel?aviso=conectada');
  } catch (e) {
    console.warn('Conexão com o TikTok:', e.message);
    res.redirect(`/painel?aviso=${e instanceof Aviso ? 'faltou-permissao' : 'conexao-falhou'}`);
  }
});

// ---- API ----
const api = express.Router();
app.use('/api', api);
api.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  // Cabeçalho próprio: outro site não consegue enviá-lo, então não age no lugar da pessoa.
  if (req.method !== 'GET' && req.get('x-fuzitalk') !== '1' && !req.path.startsWith('/externo/')) return next(new Aviso('Pedido recusado.', 403));
  next();
});
api.use(express.json({ limit: '20kb' }));
const rota = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (e) { next(e); } };

const texto = (v, max) => String(v ?? '').trim().slice(0, max);
const lerEmail = (v) => {
  const e = texto(v, 200).toLowerCase();
  if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(e)) throw new Aviso('Digite um e-mail válido.');
  return e;
};
const lerSenha = (v) => {
  if (typeof v !== 'string' || v.length < 8) throw new Aviso('A senha precisa ter pelo menos 8 caracteres.');
  if (v.length > 200) throw new Aviso('A senha é longa demais.');
  return v;
};
const porEmail = (e) => db.prepare('SELECT * FROM usuarios WHERE email = ?').get(e);

api.post('/cadastro', limite('cadastro', 10, 60), rota(async (req, res) => {
  if (!C.CADASTRO_ABERTO) throw new Aviso('O cadastro está fechado no momento.', 403);
  const nome = texto(req.body.nome, 80);
  if (!nome) throw new Aviso('Digite seu nome.');
  const e = lerEmail(req.body.email);
  const senha = lerSenha(req.body.senha);
  if (req.body.termos !== true) throw new Aviso('Para criar a conta, aceite os Termos de Uso e a Política de Privacidade.');
  const guardada = await guardarSenha(senha);
  if (porEmail(e)) throw new Aviso('Já existe uma conta com este e-mail. Entre ou crie uma nova senha.', 409);
  const agora = Date.now();
  const id = db.prepare('INSERT INTO usuarios (nome, email, senha, termos_em, criado_em) VALUES (?, ?, ?, ?, ?)').run(nome, e, guardada, agora, agora).lastInsertRowid;
  const enviado = await email.confirmacao({ nome, email: e }, criarLink('confirmar', id, DIA));
  abrirSessao(res, id);
  res.status(201).json({ enviado });
}));

let senhaFalsa;
api.post('/entrar', limite('entrar', 20, 15), rota(async (req, res) => {
  const u = porEmail(texto(req.body.email, 200).toLowerCase());
  // Confere uma senha mesmo sem conta: o tempo de resposta não revela quem é cadastrado.
  senhaFalsa ??= await guardarSenha(sorteio());
  const ok = await conferirSenha(String(req.body.senha ?? '').slice(0, 200), u ? u.senha : senhaFalsa);
  if (!u || !ok) throw new Aviso('E-mail ou senha incorretos.', 401);
  abrirSessao(res, u.id);
  res.json({});
}));
api.post('/sair', (req, res) => {
  if (req.sessao) db.prepare('DELETE FROM sessoes WHERE hash = ?').run(req.sessao);
  res.clearCookie(COOKIE, opcoesCookie).json({});
});
api.post('/esqueci', limite('esqueci', 5, 60), rota(async (req, res) => {
  const u = porEmail(lerEmail(req.body.email));
  if (u) email.novaSenha(u, criarLink('senha', u.id, 3600e3));
  res.json({});
}));
api.post('/nova-senha', limite('nova-senha', 10, 60), rota(async (req, res) => {
  const guardada = await guardarSenha(lerSenha(req.body.senha));
  const link = gastarLink('senha', req.body.token);
  if (!link) throw new Aviso('Este link venceu ou já foi usado. Peça outro.');
  // Quem abriu o link provou que o e-mail é seu. Trocar a senha encerra as sessões abertas.
  db.prepare('UPDATE usuarios SET senha = ?, email_confirmado = 1 WHERE id = ?').run(guardada, link.usuario_id);
  db.prepare('DELETE FROM sessoes WHERE usuario_id = ?').run(link.usuario_id);
  abrirSessao(res, link.usuario_id);
  res.json({});
}));

// Entrada de outros programas: só deixa vídeos prontos no painel. Publicar depende sempre da confirmação da pessoa.
const externo = express.Router();
api.use('/externo', externo);
externo.use((req, res, next) => {
  req.usuario = db.prepare('SELECT * FROM usuarios WHERE chave_api = ?').get(resumo(req.get('x-api-key') || ''));
  next(req.usuario ? undefined : new Aviso('Chave inválida.', 401));
}, confirmado);
externo.post('/videos', (req, res, next) => receber(req, res, next));
externo.patch('/videos/:id', rota((req, res) => {
  const a = meuArquivo(req, req.params.id);
  if (a.tipo !== 'video' || emPublicacao(a.id)) throw new Aviso('Este arquivo não pode ser preparado.', 409);
  const legenda = lerLegenda(req.body.legenda, 2200);
  db.prepare('UPDATE arquivos SET preparado = 1, legenda = ?, quando = ? WHERE id = ?').run(legenda, req.body.quando ? lerQuando(req.body.quando) : null, a.id);
  res.json({ id: a.id });
}));

api.use(logado);

api.get('/eu', (req, res) => {
  const { id, nome, email: e, email_confirmado: conf, chave_api: chave } = req.usuario;
  res.json({
    nome, email: e, emailConfirmado: Boolean(conf), temChave: Boolean(chave), tiktokLigado: tiktok.ligado(), maxVideo: C.MAX_VIDEO, maxDias: C.MAX_DIAS_AGENDA,
    contas: db.prepare('SELECT id, nome, precisa_reconectar AS precisaReconectar, escopos FROM contas WHERE usuario_id = ? ORDER BY id').all(id)
      .map(({ escopos, ...c }) => ({ ...c, rascunho: escopos.includes('video.upload'), resultados: escopos.includes('user.info.stats') && escopos.includes('video.list') })),
  });
});
api.post('/reenviar', limite('reenviar', 4, 60), rota(async (req, res) => {
  if (!req.usuario.email_confirmado && !(await email.confirmacao(req.usuario, criarLink('confirmar', req.usuario.id, DIA)))) {
    throw new Aviso('Não conseguimos enviar o e-mail agora. Tente de novo em alguns minutos.', 502);
  }
  res.json({});
}));
api.post('/senha', limite('senha', 10, 60), rota(async (req, res) => {
  const nova = await guardarSenha(lerSenha(req.body.nova));
  if (!(await conferirSenha(String(req.body.atual ?? '').slice(0, 200), req.usuario.senha))) throw new Aviso('A senha atual está incorreta.');
  db.prepare('UPDATE usuarios SET senha = ? WHERE id = ?').run(nova, req.usuario.id);
  db.prepare('DELETE FROM sessoes WHERE usuario_id = ? AND hash <> ?').run(req.usuario.id, req.sessao);
  res.json({});
}));
api.post('/chave', confirmado, (req, res) => {
  const chave = `fz_${sorteio()}`;
  db.prepare('UPDATE usuarios SET chave_api = ? WHERE id = ?').run(resumo(chave), req.usuario.id);
  res.status(201).json({ chave });
});
api.delete('/chave', (req, res) => {
  db.prepare('UPDATE usuarios SET chave_api = NULL WHERE id = ?').run(req.usuario.id);
  res.json({});
});
api.delete('/conta', limite('excluir', 10, 60), rota(async (req, res) => {
  const u = req.usuario;
  if (!(await conferirSenha(String(req.body.senha ?? '').slice(0, 200), u.senha))) throw new Aviso('Senha incorreta.');
  if (db.prepare("SELECT 1 FROM posts WHERE usuario_id = ? AND estado = 'enviando'").get(u.id)) {
    throw new Aviso('Há um vídeo sendo enviado agora. Tente de novo em um minuto.', 409);
  }
  db.prepare("UPDATE posts SET estado = 'cancelado', mudou_em = ? WHERE usuario_id = ? AND estado = 'agendado'").run(Date.now(), u.id);
  for (const id of db.prepare('SELECT id FROM contas WHERE usuario_id = ?').pluck().all(u.id)) await tiktok.desconectar(id);
  for (const a of db.prepare('SELECT arquivo FROM arquivos WHERE usuario_id = ?').pluck().all(u.id)) fs.rmSync(caminho(a), { force: true });
  db.prepare('DELETE FROM usuarios WHERE id = ?').run(u.id);
  res.clearCookie(COOKIE, opcoesCookie).json({});
}));

// ---- Contas do TikTok ----
const minhaConta = (req, id) => {
  const c = db.prepare('SELECT * FROM contas WHERE id = ? AND usuario_id = ?').get(Number(id) || 0, req.usuario.id);
  if (!c) throw new Aviso('Conta do TikTok não encontrada.', 404);
  return c;
};
const consultar = async (pergunta) => {
  try {
    return await pergunta();
  } catch (e) {
    if (!(e instanceof tiktok.ErroTikTok)) throw e;
    console.warn(e.message);
    if (e.status === 0 || e.status >= 500) throw new Aviso('O TikTok não respondeu agora. Tente de novo em instantes.', 502);
    throw new Aviso(tiktok.explicar(e.codigo), 409, e.codigo);
  }
};
const dadosDoCriador = (contaId) => consultar(() => tiktok.criador(contaId));
// Exigência do TikTok: a tela de publicação sempre usa os dados atuais da conta.
api.get('/contas/:id/criador', confirmado, limite('criador', 60, 5), rota(async (req, res) => {
  const i = await dadosDoCriador(minhaConta(req, req.params.id).id);
  res.json({
    apelido: i.creator_nickname, usuario: i.creator_username, foto: i.creator_avatar_url, privacidades: i.privacy_level_options,
    semComentarios: i.comment_disabled, semDueto: i.duet_disabled, semStitch: i.stitch_disabled, maxSegundos: i.max_video_post_duration_sec,
  });
}));
api.get('/contas/:id/resultados', confirmado, limite('resultados', 60, 5), rota(async (req, res) => {
  const c = minhaConta(req, req.params.id);
  const cursor = Number(req.query.cursor) || undefined;
  const tem = (e) => c.escopos.split(',').includes(e);
  if (!tem('user.info.stats') || !tem('video.list')) throw new Aviso('Conecte a conta de novo e aceite a permissão para ver os resultados.', 409);
  const campos = `display_name,avatar_url,follower_count,following_count,likes_count,video_count${tem('user.info.profile') ? ',username,is_verified,profile_deep_link' : ''}`;
  const [perfil, lista] = await consultar(() => Promise.all([cursor ? null : tiktok.perfil(c.id, campos), tiktok.videos(c.id, cursor)]));
  const u = perfil?.user;
  res.json({
    perfil: u && { nome: u.display_name, foto: u.avatar_url, usuario: u.username, verificado: Boolean(u.is_verified), link: u.profile_deep_link,
      seguidores: u.follower_count, seguindo: u.following_count, curtidas: u.likes_count, videos: u.video_count },
    videos: (lista.videos || []).map((v) => ({ id: v.id, titulo: v.title || v.video_description || '', em: v.create_time * 1000, capa: v.cover_image_url, link: v.share_url,
      visualizacoes: v.view_count, curtidas: v.like_count, comentarios: v.comment_count, compartilhamentos: v.share_count })),
    cursor: lista.has_more ? lista.cursor : null,
  });
}));
api.delete('/contas/:id', rota(async (req, res) => {
  const c = minhaConta(req, req.params.id);
  if (db.prepare("SELECT 1 FROM posts WHERE conta_id = ? AND estado IN ('enviando', 'processando')").get(c.id)) {
    throw new Aviso('Há um vídeo sendo publicado nesta conta. Espere terminar e tente de novo.', 409);
  }
  db.prepare("UPDATE posts SET estado = 'cancelado', motivo = 'A conta do TikTok foi desconectada.', mudou_em = ? WHERE conta_id = ? AND estado = 'agendado'").run(Date.now(), c.id);
  await tiktok.desconectar(c.id);
  res.json({});
}));

// ---- Arquivos: vídeos e fotos ----
const FORMATOS = { 'video/mp4': ['mp4', 'video'], 'video/quicktime': ['mov', 'video'], 'image/jpeg': ['jpg', 'foto'] };
const MAX_FOTO = 20 * 1048576;
const mb = (b) => `${Math.round(b / 1048576)} MB`;
const enviando = new Set();
const ehJpeg = async (arquivo) => {
  const fh = await fs.promises.open(arquivo);
  try { return (await fh.read(Buffer.alloc(3), 0, 3, 0)).buffer.toString('hex') === 'ffd8ff'; } finally { await fh.close(); }
};
const receber = rota(async (req, res) => {
  const [extensao, tipo] = FORMATOS[String(req.get('content-type')).split(';')[0]] || [];
  if (!tipo) throw new Aviso('Envie um vídeo MP4 ou MOV, ou fotos.', 415);
  const maximo = tipo === 'foto' ? MAX_FOTO : C.MAX_VIDEO;
  const tamanho = Number(req.get('content-length'));
  if (!tamanho) throw new Aviso('O arquivo chegou vazio. Escolha de novo.', 411);
  if (tamanho > maximo) throw new Aviso(`O arquivo passa do limite de ${mb(maximo)}.`, 413);
  if (enviando.has(req.usuario.id)) throw new Aviso('Espere o outro arquivo terminar de enviar.', 409);
  const usados = db.prepare('SELECT COALESCE(SUM(bytes), 0) total, COALESCE(SUM(CASE WHEN usuario_id = ? THEN bytes END), 0) meu FROM arquivos WHERE apagado = 0').get(req.usuario.id);
  if (usados.meu + tamanho > C.MAX_CONTA) throw new Aviso(`Seus arquivos já ocupam ${mb(usados.meu)} dos ${mb(C.MAX_CONTA)}. Espere alguns serem publicados ou cancele um.`, 413);
  if (usados.total + tamanho > C.MAX_TOTAL) throw new Aviso('O Fuzitalk está sem espaço para novos arquivos agora. Tente mais tarde.', 507);

  const arquivo = `${sorteio()}.${extensao}`;
  let lidos = 0;
  const medidor = new Transform({
    transform(pedaco, _, ok) { lidos += pedaco.length; ok(lidos > maximo ? new Aviso('O arquivo passa do limite.', 413) : null, pedaco); },
  });
  enviando.add(req.usuario.id);
  try {
    await pipeline(req, medidor, fs.createWriteStream(caminho(arquivo), { flags: 'wx' }));
    const segundos = tipo === 'video' ? await duracao(caminho(arquivo)) : null;
    if (tipo === 'video' ? !segundos : !(await ehJpeg(caminho(arquivo)))) {
      throw new Aviso(tipo === 'video' ? 'Não conseguimos ler este vídeo. Exporte em MP4 e envie de novo.' : 'Não conseguimos ler esta foto.', 415);
    }
    const id = db.prepare('INSERT INTO arquivos (usuario_id, tipo, arquivo, nome, bytes, segundos, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(req.usuario.id, tipo, arquivo, texto(req.query.nome, 120) || tipo, lidos, segundos, Date.now()).lastInsertRowid;
    res.status(201).json({ id, segundos });
  } catch (e) {
    fs.rmSync(caminho(arquivo), { force: true });
    throw e;
  } finally {
    enviando.delete(req.usuario.id);
  }
});
api.post('/arquivos', confirmado, limite('arquivos', 200, 60), receber);
const meuArquivo = (req, id) => {
  const a = db.prepare('SELECT * FROM arquivos WHERE id = ? AND usuario_id = ? AND apagado = 0').get(Number(id) || 0, req.usuario.id);
  if (!a) throw new Aviso('Este arquivo não está mais guardado. Envie de novo.', 404);
  return a;
};
const emPublicacao = (id) => db.prepare('SELECT 1 FROM post_arquivos WHERE arquivo_id = ?').get(id);
api.get('/arquivos/:id', rota((req, res) => res.sendFile(caminho(meuArquivo(req, req.params.id).arquivo), { cacheControl: false })));
api.delete('/arquivos/:id', rota((req, res) => {
  const a = meuArquivo(req, req.params.id);
  if (emPublicacao(a.id)) throw new Aviso('Este arquivo está em uma publicação.', 409);
  fs.rmSync(caminho(a.arquivo), { force: true });
  db.prepare('DELETE FROM arquivos WHERE id = ?').run(a.id);
  res.json({});
}));
api.get('/preparados', (req, res) => {
  res.json(db.prepare('SELECT id, nome, segundos, legenda, quando FROM arquivos WHERE usuario_id = ? AND preparado = 1 AND apagado = 0 ORDER BY quando IS NULL, quando, id').all(req.usuario.id));
});

// ---- Publicações ----
const lerQuando = (v) => {
  const agora = Date.now();
  if (v === 'agora') return agora;
  const t = Date.parse(v);
  if (!Number.isFinite(t)) throw new Aviso('Escolha o dia e a hora.');
  if (t < agora - 60000) throw new Aviso('Este horário já passou. Escolha outro.');
  if (t > agora + C.MAX_DIAS_AGENDA * DIA) throw new Aviso(`Dá para agendar com até ${C.MAX_DIAS_AGENDA} dias de antecedência.`);
  return t;
};
const PRIVACIDADES = ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY'];

const lerLegenda = (v, max) => {
  const l = String(v ?? '').trim();
  if (l.length > max) throw new Aviso(`O texto passa de ${max.toLocaleString('pt-BR')} caracteres.`);
  return l;
};

api.post('/posts', confirmado, limite('posts', 60, 60), rota(async (req, res) => {
  const b = req.body;
  const conta = minhaConta(req, b.contaId);
  const ids = Array.isArray(b.arquivos) ? [...new Set(b.arquivos)] : [];
  if (!ids.length) throw new Aviso('Escolha um vídeo ou fotos.');
  if (ids.length > 35) throw new Aviso('O TikTok aceita até 35 fotos por publicação.');
  const arquivos = ids.map((id) => meuArquivo(req, id));
  const fotos = arquivos[0].tipo === 'foto';
  if (arquivos.some((a) => (a.tipo === 'foto') !== fotos) || (!fotos && arquivos.length > 1)) throw new Aviso('Envie um vídeo só, ou apenas fotos.');
  const rascunho = b.modo === 'rascunho';
  const titulo = fotos ? lerLegenda(b.titulo, 90) : '';
  const legenda = fotos || !rascunho ? lerLegenda(b.legenda, fotos ? 4000 : 2200) : '';
  if (b.aceite !== true) throw new Aviso('Confirme a publicação para continuar.');
  const quando = lerQuando(b.quando);

  const p = { privacidade: null, comentarios: 0, dueto: 0, stitch: 0, musica: 0, propria: 0, terceiro: 0, ia: 0 };
  let nomeConta = conta.nome;
  if (rascunho) {
    if (!conta.escopos.split(',').includes('video.upload')) throw new Aviso('Conecte a conta de novo e aceite a permissão para enviar rascunhos.', 409);
  } else {
    if (!PRIVACIDADES.includes(b.privacidade)) throw new Aviso('Escolha quem pode ver a publicação.');
    const divulga = b.divulga === true;
    p.propria = Number(divulga && b.marcaPropria === true);
    p.terceiro = Number(divulga && b.marcaTerceiro === true);
    if (divulga && !p.propria && !p.terceiro) throw new Aviso('Indique se o conteúdo divulga você, outra empresa ou os dois.');
    if (p.terceiro && b.privacidade === 'SELF_ONLY') throw new Aviso('Conteúdo de marca não pode ser publicado como "Somente eu".');
    const info = await dadosDoCriador(conta.id);
    if (!info.privacy_level_options.includes(b.privacidade)) throw new Aviso('Esta conta não permite a opção escolhida em "Quem pode ver".');
    if (!fotos && arquivos[0].segundos > info.max_video_post_duration_sec) throw new Aviso(`O vídeo passa do limite desta conta, que é de ${info.max_video_post_duration_sec} segundos.`);
    const sim = (v, bloqueado) => Number(v === true && !bloqueado);
    p.privacidade = b.privacidade;
    p.comentarios = sim(b.comentarios, info.comment_disabled);
    p.dueto = sim(b.dueto, fotos || info.duet_disabled);
    p.stitch = sim(b.stitch, fotos || info.stitch_disabled);
    p.musica = sim(b.musica, !fotos);
    p.ia = sim(b.feitoComIa);
    nomeConta = info.creator_nickname || nomeConta;
  }
  const agora = Date.now();
  const id = db.transaction(() => {
    const novo = db.prepare(`INSERT INTO posts (usuario_id, conta_id, conta_nome, tipo, modo, titulo, legenda, privacidade, musica, comentarios, dueto, stitch,
        marca_propria, marca_terceiro, feito_com_ia, quando, aceite_em, estado, mudou_em)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'agendado', ?)`)
      .run(req.usuario.id, conta.id, nomeConta, fotos ? 'fotos' : 'video', rascunho ? 'rascunho' : 'direto', titulo, legenda, p.privacidade, p.musica,
        p.comentarios, p.dueto, p.stitch, p.propria, p.terceiro, p.ia, quando, agora, agora).lastInsertRowid;
    arquivos.forEach((a, i) => {
      db.prepare('INSERT INTO post_arquivos VALUES (?, ?, ?)').run(novo, a.id, i);
      db.prepare('UPDATE arquivos SET preparado = 0 WHERE id = ?').run(a.id);
    });
    return novo;
  })();
  if (b.quando === 'agora') publicador.ciclo().catch(console.error);
  res.status(201).json({ id });
}));
api.get('/posts', (req, res) => {
  res.json(db.prepare(`SELECT p.id, p.conta_nome AS conta, p.tipo, p.modo, COALESCE(NULLIF(p.titulo, ''), p.legenda) AS legenda, p.privacidade, p.quando, p.estado, p.motivo,
      CASE WHEN a.apagado = 0 THEN a.id END AS arquivoId, a.nome AS nome, (SELECT COUNT(*) FROM post_arquivos WHERE post_id = p.id) AS quantos
    FROM posts p JOIN post_arquivos pa ON pa.post_id = p.id AND pa.ordem = 0 JOIN arquivos a ON a.id = pa.arquivo_id WHERE p.usuario_id = ?
    ORDER BY p.estado IN ('agendado', 'enviando', 'processando') DESC, CASE WHEN p.estado = 'agendado' THEN p.quando ELSE -p.quando END LIMIT 200`).all(req.usuario.id));
});
// Só muda o que ainda está na agenda; se o envio já começou, avisa.
const naAgenda = (req, sql, ...valores) => {
  const r = db.prepare(`UPDATE posts SET ${sql}, mudou_em = ? WHERE id = ? AND usuario_id = ? AND estado = 'agendado'`)
    .run(...valores, Date.now(), Number(req.params.id) || 0, req.usuario.id);
  if (!r.changes) throw new Aviso('Esta publicação já saiu da agenda. Atualize a página.', 409);
};
api.patch('/posts/:id', rota((req, res) => { naAgenda(req, 'quando = ?', lerQuando(req.body.quando)); res.json({}); }));
api.delete('/posts/:id', rota((req, res) => { naAgenda(req, "estado = 'cancelado'"); res.json({}); }));
api.use((req, res, next) => next(new Aviso('Não encontrado.', 404)));

app.use(express.static(PUBLICO, { extensions: ['html'] }));
app.use((req, res) => res.status(404).sendFile(path.join(PUBLICO, '404.html')));
app.use((e, req, res, next) => {
  if (res.headersSent) return next(e);
  if (e.code === 'ERR_STREAM_PREMATURE_CLOSE') return res.destroy();
  const conhecido = e instanceof Aviso || (e.status >= 400 && e.status < 500);
  if (!conhecido) console.error(e);
  res.status(conhecido ? e.status : 500).json({ erro: e instanceof Aviso ? e.message : conhecido ? 'Pedido inválido.' : 'Algo deu errado por aqui. Tente de novo.', codigo: e.codigo });
});

if (require.main === module) {
  publicador.ligar();
  const servidor = app.listen(C.PORT, () => console.log(`Fuzitalk na porta ${C.PORT}`));
  servidor.requestTimeout = 20 * 60000; // vídeo grande em internet lenta
  process.on('SIGTERM', () => servidor.close(() => process.exit(0)));
}
module.exports = { app };
