const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { t, servidor: falso } = require('./falso-tiktok')();
const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'fuzitalk-'));
const TODOS = t.escopos;
let base, servidor, banco, publicador;

// MP4 mínimo: ftyp + moov/mvhd com a duração pedida.
function mp4(segundos) {
  const caixa = (nome, ...c) => { const d = Buffer.concat(c); const h = Buffer.alloc(8); h.writeUInt32BE(d.length + 8); h.write(nome, 4, 'latin1'); return Buffer.concat([h, d]); };
  const mvhd = Buffer.alloc(100);
  mvhd.writeUInt32BE(1000, 12);
  mvhd.writeUInt32BE(segundos * 1000, 16);
  return Buffer.concat([caixa('ftyp', Buffer.from('isom0000')), caixa('mdat', Buffer.alloc(5000)), caixa('moov', caixa('mvhd', mvhd))]);
}
let ips = 0;
function navegador() {
  let cookie = '';
  const ip = `10.0.0.${++ips}`;
  const ir = async (caminho, { metodo = 'GET', dados, corpo, cab = {} } = {}) => {
    const r = await fetch(base + caminho, { method: metodo, redirect: 'manual', body: corpo ?? (dados && JSON.stringify(dados)),
      headers: { 'x-fuzitalk': '1', 'x-forwarded-for': ip, cookie, ...(dados && { 'content-type': 'application/json' }), ...cab } });
    const novo = r.headers.get('set-cookie');
    if (novo) cookie = novo.split(';')[0];
    const txt = await r.text();
    let json = null;
    try { json = JSON.parse(txt); } catch { /* página */ }
    return { status: r.status, json, txt, local: r.headers.get('location'), r };
  };
  return { ir, cookie: () => cookie };
}
const linkDoEmail = () => t.email.text.match(/https?:\/\/\S+/)[0].replace(/^https?:\/\/[^/]+/, '');
let n = 0;
async function cliente({ conectar = true } = {}) {
  const nav = navegador();
  nav.email = `ana${++n}@exemplo.com`;
  const r = await nav.ir('/api/cadastro', { metodo: 'POST', dados: { nome: 'Ana', email: nav.email, senha: 'segredo123', termos: true } });
  assert.equal(r.status, 201, r.txt);
  await nav.ir(linkDoEmail());
  if (conectar) {
    const ida = await nav.ir('/conectar/tiktok');
    const estado = new URL(ida.local).searchParams.get('state');
    assert.equal((await nav.ir(`/conectar/tiktok/volta?code=abc&state=${estado}`)).local, '/painel?aviso=conectada');
    nav.conta = (await nav.ir('/api/eu')).json.contas[0].id;
  }
  nav.video = async (s = 20) => (await nav.ir('/api/arquivos?nome=v.mp4', { metodo: 'POST', corpo: mp4(s), cab: { 'content-type': 'video/mp4' } }));
  nav.postar = async (extra = {}) => nav.ir('/api/posts', { metodo: 'POST', dados: { contaId: nav.conta, arquivos: [(await nav.video()).json.id], legenda: 'Oi #loja',
    privacidade: 'PUBLIC_TO_EVERYONE', aceite: true, quando: new Date(Date.now() + 3600e3).toISOString(), ...extra } });
  return nav;
}
const vencer = (id) => banco.db.prepare('UPDATE posts SET quando = 0 WHERE id = ?').run(id);
const arquivoDe = (id) => banco.db.prepare('SELECT arquivo_id FROM post_arquivos WHERE post_id = ?').pluck().get(id);
const post = (id) => banco.db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
const inits = () => t.pedidos.filter((p) => p.caminho.endsWith('/init/'));

before(async () => {
  await new Promise((ok) => falso.listen(0, ok));
  const api = `http://127.0.0.1:${falso.address().port}`;
  Object.assign(process.env, { DATA_DIR: pasta, FUZITALK_CHAVE: 'x'.repeat(40), TIKTOK_CLIENT_KEY: 'chave', TIKTOK_CLIENT_SECRET: 'segredo-do-app', TIKTOK_API: api,
    VELOMAIL_URL: api, VELOMAIL_API_KEY: 'teste', MAX_VIDEO_MB: '1', MAX_CONTA_MB: '1' });
  const { app } = require('../src/server');
  banco = require('../src/banco');
  publicador = require('../src/publicador');
  servidor = app.listen(0);
  await new Promise((ok) => servidor.once('listening', ok));
  base = `http://127.0.0.1:${servidor.address().port}`;
});
after(() => { servidor.close(); servidor.closeAllConnections(); falso.close(); falso.closeAllConnections(); banco.db.close(); fs.rmSync(pasta, { recursive: true, force: true }); });
beforeEach(() => {
  banco.db.exec('DELETE FROM posts');
  Object.assign(t, { pedidos: [], erros: {}, status: 'PROCESSING_DOWNLOAD', motivo: undefined, validade: 7200, escopos: TODOS });
  t.criador.privacy_level_options = ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'];
});

test('páginas públicas abrem, com termos e privacidade à vista', async () => {
  const nav = navegador();
  for (const p of ['/', '/termos', '/privacidade', '/entrar', '/criar-conta', '/esqueci', '/nova-senha']) {
    const r = await nav.ir(p);
    assert.equal(r.status, 200, p);
    assert.match(r.txt, /href="\/termos"/);
    assert.match(r.txt, /href="\/privacidade"/);
  }
  assert.equal((await nav.ir('/nao-existe')).status, 404);
  assert.equal((await nav.ir('/painel')).local, '/entrar');
});

test('cadastro exige termos, senha e e-mail; conta repetida e senha errada são recusadas', async () => {
  const nav = navegador();
  const bom = { nome: 'Bia', email: 'bia@exemplo.com', senha: 'segredo123', termos: true };
  for (const ruim of [{ termos: false }, { senha: '123' }, { email: 'bia' }, { nome: ' ' }]) {
    assert.equal((await nav.ir('/api/cadastro', { metodo: 'POST', dados: { ...bom, ...ruim } })).status, 400);
  }
  assert.equal((await nav.ir('/api/cadastro', { metodo: 'POST', dados: bom })).status, 201);
  assert.equal((await navegador().ir('/api/cadastro', { metodo: 'POST', dados: { ...bom, email: 'BIA@exemplo.com' } })).status, 409);
  assert.equal((await navegador().ir('/api/entrar', { metodo: 'POST', dados: { email: bom.email, senha: 'errada123' } })).status, 401);
  // Sem confirmar o e-mail não conecta nem envia vídeo.
  assert.equal((await nav.ir('/conectar/tiktok')).local, '/painel?aviso=confirme-email');
  assert.equal((await nav.ir('/api/arquivos', { metodo: 'POST', corpo: mp4(5), cab: { 'content-type': 'video/mp4' } })).status, 403);
});

test('pedido de outro site, sem o cabeçalho próprio, é recusado', async () => {
  const nav = await cliente();
  const r = await nav.ir('/api/sair', { metodo: 'POST', cab: { 'x-fuzitalk': '' } });
  assert.equal(r.status, 403);
  assert.equal((await nav.ir('/api/eu')).status, 200);
});

test('troca de senha pelo e-mail vale uma vez e encerra as outras sessões', async () => {
  const nav = await cliente({ conectar: false });
  const outro = navegador();
  await outro.ir('/api/esqueci', { metodo: 'POST', dados: { email: nav.email } });
  await new Promise((ok) => setTimeout(ok, 100));
  const token = new URL(linkDoEmail(), base).searchParams.get('t');
  assert.equal((await outro.ir('/api/nova-senha', { metodo: 'POST', dados: { token, senha: 'novinha123' } })).status, 200);
  assert.equal((await outro.ir('/api/nova-senha', { metodo: 'POST', dados: { token, senha: 'novinha123' } })).status, 400);
  assert.equal((await nav.ir('/api/eu')).status, 401);
  assert.equal((await nav.ir('/api/entrar', { metodo: 'POST', dados: { email: nav.email, senha: 'novinha123' } })).status, 200);
});

test('conexão: estado de outra sessão, repetido ou sem as permissões não conecta; segredos ficam cifrados', async () => {
  const a = await cliente({ conectar: false });
  const b = await cliente({ conectar: false });
  const pedir = async () => new URL((await a.ir('/conectar/tiktok')).local).searchParams;
  const q = await pedir();
  assert.equal(q.get('scope'), TODOS);
  assert.equal((await b.ir(`/conectar/tiktok/volta?code=x&state=${q.get('state')}`)).local, '/painel?aviso=conexao-vencida');
  assert.equal((await a.ir(`/conectar/tiktok/volta?code=x&state=${q.get('state')}`)).local, '/painel?aviso=conexao-vencida');
  t.escopos = 'user.info.basic';
  assert.equal((await a.ir(`/conectar/tiktok/volta?code=x&state=${(await pedir()).get('state')}`)).local, '/painel?aviso=faltou-permissao');
  assert.equal((await a.ir(`/conectar/tiktok/volta?error=access_denied&state=${(await pedir()).get('state')}`)).local, '/painel?aviso=conexao-cancelada');
  assert.equal((await a.ir('/api/eu')).json.contas.length, 0);
  t.escopos = TODOS;
  const c = await cliente();
  assert.doesNotMatch(JSON.stringify(banco.db.prepare('SELECT * FROM contas').all()), /acesso-|renova-/);
  assert.doesNotMatch((await c.ir('/api/eu')).txt, /acesso|renova/);
});

test('um cliente não alcança conta, vídeo nem publicação do outro', async () => {
  const a = await cliente();
  const b = await cliente();
  const id = (await a.postar()).json.id;
  const arquivoId = arquivoDe(id);
  assert.equal((await b.ir(`/api/contas/${a.conta}/criador`)).status, 404);
  assert.equal((await b.ir(`/api/contas/${a.conta}`, { metodo: 'DELETE' })).status, 404);
  assert.equal((await b.ir(`/api/arquivos/${arquivoId}`)).status, 404);
  assert.equal((await b.ir(`/api/posts/${id}`, { metodo: 'DELETE' })).status, 409);
  assert.equal((await b.postar({ contaId: a.conta })).status, 404);
  assert.equal((await b.postar({ arquivos: [arquivoId] })).status, 404);
  assert.deepEqual((await b.ir('/api/posts')).json, []);
  assert.equal(post(id).estado, 'agendado');
});

test('arquivo: só vídeo ou foto legível e dentro do tamanho', async () => {
  const nav = await cliente();
  const mandar = (corpo, tipo) => nav.ir('/api/arquivos', { metodo: 'POST', corpo, cab: { 'content-type': tipo } });
  assert.equal((await mandar(mp4(5), 'image/png')).status, 415);
  assert.equal((await mandar(Buffer.from('não é vídeo nenhum'), 'video/mp4')).status, 415);
  assert.equal((await mandar(Buffer.from('não é foto'), 'image/jpeg')).status, 415);
  assert.equal((await mandar(Buffer.alloc(1048577), 'video/mp4')).status, 413);
  const antes = fs.readdirSync(banco.PASTA).length;
  const bom = await mandar(mp4(12), 'video/mp4');
  assert.deepEqual([bom.status, bom.json.segundos], [201, 12]);
  assert.equal(fs.readdirSync(banco.PASTA).length, antes + 1);
});

test('regras da publicação: privacidade, publicidade, duração, aceite e horário', async () => {
  const nav = await cliente();
  const longe = new Date(Date.now() + 90 * 864e5).toISOString();
  const casos = [
    { privacidade: undefined }, { privacidade: 'FOLLOWER_OF_CREATOR' }, { aceite: false }, { divulga: true },
    { divulga: true, marcaTerceiro: true, privacidade: 'SELF_ONLY' }, { quando: '2020-01-01T00:00:00Z' }, { quando: longe }, { quando: 'x' },
    { legenda: 'a'.repeat(2201) }, { arquivos: [(await nav.video(301)).json.id] }, { arquivos: [] },
  ];
  for (const c of casos) assert.equal((await nav.postar(c)).status, 400, JSON.stringify(c).slice(0, 80));
  assert.equal(banco.db.prepare('SELECT COUNT(*) FROM posts').pluck().get(), 0);
});

test('publica no horário, com as escolhas da pessoa, e confirma pelo TikTok', async () => {
  const nav = await cliente();
  const id = (await nav.postar({ comentarios: true, stitch: true, divulga: true, marcaPropria: true, feitoComIa: true })).json.id;
  await publicador.ciclo();
  assert.equal(inits().length, 0, 'não publica antes da hora');
  vencer(id);
  await publicador.ciclo();
  const { dados } = inits()[0];
  assert.deepEqual(dados.post_info, { title: 'Oi #loja', privacy_level: 'PUBLIC_TO_EVERYONE', disable_comment: false, disable_duet: true,
    disable_stitch: true, brand_organic_toggle: true, brand_content_toggle: false, is_aigc: true });
  const midia = dados.source_info.video_url.replace('http://localhost:3000', '');
  const baixado = await navegador().ir(midia);
  assert.equal(baixado.status, 200);
  assert.equal(baixado.r.headers.get('content-type'), 'video/mp4');
  await publicador.ciclo();
  assert.equal(post(id).estado, 'processando');
  t.status = 'PUBLISH_COMPLETE';
  await publicador.ciclo();
  await publicador.ciclo();
  assert.equal(post(id).estado, 'publicado');
  assert.equal(inits().length, 1, 'uma publicação só');
  assert.equal((await navegador().ir(midia)).status, 404, 'o endereço do vídeo morre depois');
});

test('falhas: recusa explica, dúvida não repete, limite momentâneo volta para a fila', async () => {
  const nav = await cliente();
  const init = '/v2/post/publish/video/init/';
  const rodar = async () => { const id = (await nav.postar()).json.id; vencer(id); await publicador.ciclo(); return post(id); };
  t.erros[init] = { status: 403, codigo: 'unaudited_client_can_only_post_to_private_accounts' };
  let p = await rodar();
  assert.equal(p.estado, 'falhou');
  assert.match(p.motivo, /contas privadas/);
  t.erros[init] = { cair: true };
  p = await rodar();
  assert.equal(p.estado, 'falhou');
  assert.match(p.motivo, /Confira no seu perfil/);
  t.erros[init] = { status: 429, codigo: 'rate_limit_exceeded' };
  p = await rodar();
  assert.deepEqual([p.estado, p.tentativas, p.quando > Date.now()], ['agendado', 1, true]);
  banco.db.prepare('UPDATE posts SET tentativas = 3, quando = 0 WHERE id = ?').run(p.id);
  await publicador.ciclo();
  assert.equal(post(p.id).estado, 'falhou');
  t.erros = {};
  t.status = 'FAILED';
  t.motivo = 'file_format_check_failed';
  p = await rodar();
  await publicador.ciclo();
  assert.match(post(p.id).motivo, /formato/);
});

test('privacidade retirada depois de agendar impede a publicação', async () => {
  const nav = await cliente();
  const id = (await nav.postar()).json.id;
  t.criador.privacy_level_options = ['SELF_ONLY'];
  vencer(id);
  await publicador.ciclo();
  assert.equal(post(id).estado, 'falhou');
  assert.equal(inits().length, 0);
});

test('autorização vencida é renovada uma vez só; recusada pede nova conexão', async () => {
  const nav = await cliente();
  const vencerAcesso = () => banco.db.prepare('UPDATE contas SET acesso_expira = 0 WHERE id = ?').run(nav.conta);
  vencerAcesso();
  const antes = t.renovacoes;
  const url = `/api/contas/${nav.conta}/criador`;
  await Promise.all([nav.ir(url), nav.ir(url), nav.ir(url)]);
  assert.equal(t.renovacoes, antes + 1);
  vencerAcesso();
  t.erros['/v2/oauth/token/'] = { status: 400, codigo: 'invalid_grant' };
  assert.equal((await nav.ir(url)).status, 409);
  assert.equal((await nav.ir('/api/eu')).json.contas[0].precisaReconectar, 1);
});

test('mudar horário, cancelar, desconectar e excluir a conta', async () => {
  const nav = await cliente();
  const a = (await nav.postar()).json.id;
  const novo = new Date(Date.now() + 7200e3).toISOString();
  assert.equal((await nav.ir(`/api/posts/${a}`, { metodo: 'PATCH', dados: { quando: novo } })).status, 200);
  assert.equal(post(a).quando, Date.parse(novo));
  assert.equal((await nav.ir(`/api/posts/${a}`, { metodo: 'DELETE' })).status, 200);
  assert.equal((await nav.ir(`/api/posts/${a}`, { metodo: 'PATCH', dados: { quando: novo } })).status, 409);
  const b = (await nav.postar()).json.id;
  const arquivo = banco.db.prepare('SELECT arquivo FROM arquivos WHERE id = ?').pluck().get(arquivoDe(b));
  assert.equal((await nav.ir(`/api/contas/${nav.conta}`, { metodo: 'DELETE' })).status, 200);
  assert.equal(post(b).estado, 'cancelado');
  assert.ok(t.pedidos.some((p) => p.caminho === '/v2/oauth/revoke/'));
  assert.equal((await nav.ir('/api/conta', { metodo: 'DELETE', dados: { senha: 'errada123' } })).status, 400);
  assert.equal((await nav.ir('/api/conta', { metodo: 'DELETE', dados: { senha: 'segredo123' } })).status, 200);
  assert.equal(banco.db.prepare('SELECT COUNT(*) FROM usuarios WHERE email = ?').pluck().get(nav.email), 0);
  assert.equal(fs.existsSync(banco.caminho(arquivo)), false);
});

test('limpeza apaga o vídeo usado e guarda o que ainda vai ao ar', async () => {
  const nav = await cliente();
  const velho = (await nav.postar()).json.id;
  const futuro = (await nav.postar()).json.id;
  banco.db.exec('UPDATE arquivos SET criado_em = 0');
  banco.db.prepare("UPDATE posts SET estado = 'publicado', mudou_em = 0 WHERE id = ?").run(velho);
  await publicador.limpar();
  const apagado = (id) => banco.db.prepare('SELECT apagado FROM arquivos WHERE id = ?').pluck().get(arquivoDe(id));
  assert.deepEqual([apagado(velho), apagado(futuro)], [1, 0]);
});

const foto = (nav) => nav.ir('/api/arquivos?nome=f.jpg', { metodo: 'POST', corpo: Buffer.from('ffd8ffe000', 'hex'), cab: { 'content-type': 'image/jpeg' } });

test('fotos: carrossel na ordem escolhida, sem Dueto nem Stitch, e não mistura com vídeo', async () => {
  const nav = await cliente();
  const [a, b] = [(await foto(nav)).json.id, (await foto(nav)).json.id];
  assert.equal((await nav.postar({ arquivos: [a, (await nav.video()).json.id] })).status, 400);
  assert.equal((await nav.postar({ arquivos: [a], titulo: 'a'.repeat(91) })).status, 400);
  const id = (await nav.postar({ arquivos: [b, a], titulo: 'Novidades', musica: true, comentarios: true, dueto: true, quando: 'agora' })).json.id;
  while (post(id).estado !== 'processando') await new Promise((ok) => setTimeout(ok, 20));
  const { caminho, dados } = inits()[0];
  assert.equal(caminho, '/v2/post/publish/content/init/');
  assert.deepEqual(dados.post_info, { title: 'Novidades', description: 'Oi #loja', privacy_level: 'PUBLIC_TO_EVERYONE', disable_comment: false,
    brand_organic_toggle: false, brand_content_toggle: false, auto_add_music: true });
  assert.equal(dados.post_mode, 'DIRECT_POST');
  assert.equal(dados.source_info.photo_images.length, 2);
  for (const u of dados.source_info.photo_images) {
    const r = await navegador().ir(new URL(u).pathname);
    assert.deepEqual([r.status, r.r.headers.get('content-type')], [200, 'image/jpeg']);
  }
  assert.equal(banco.db.prepare('SELECT arquivo_id FROM post_arquivos WHERE post_id = ? AND ordem = 0').pluck().get(id), b);
});

test('rascunho: vai para a caixa do TikTok sem exigir privacidade, e exige a permissão', async () => {
  const nav = await cliente();
  const id = (await nav.postar({ modo: 'rascunho', privacidade: undefined })).json.id;
  vencer(id);
  await publicador.ciclo();
  assert.equal(inits()[0].caminho, '/v2/post/publish/inbox/video/init/');
  assert.deepEqual(Object.keys(inits()[0].dados), ['source_info']);
  t.status = 'SEND_TO_USER_INBOX';
  await publicador.ciclo();
  assert.equal(post(id).estado, 'rascunho');
  const f = (await nav.postar({ modo: 'rascunho', arquivos: [(await foto(nav)).json.id] })).json.id;
  vencer(f);
  await publicador.ciclo();
  assert.deepEqual([inits()[1].dados.post_mode, inits()[1].dados.post_info], ['MEDIA_UPLOAD', { title: '', description: 'Oi #loja' }]);
  t.escopos = 'user.info.basic,video.publish';
  const sem = await cliente();
  assert.deepEqual((await sem.ir('/api/eu')).json.contas.map((c) => [c.rascunho, c.resultados]), [[false, false]]);
  assert.equal((await sem.postar({ modo: 'rascunho' })).status, 409);
  assert.equal((await sem.ir(`/api/contas/${sem.conta}/resultados`)).status, 409);
});

test('resultados da conta, com a próxima página de vídeos', async () => {
  const nav = await cliente();
  const r = (await nav.ir(`/api/contas/${nav.conta}/resultados`)).json;
  assert.deepEqual([r.perfil.seguidores, r.perfil.usuario, r.videos[0].visualizacoes, r.cursor], [120, 'loja', 50, 77]);
  const mais = (await nav.ir(`/api/contas/${nav.conta}/resultados?cursor=77`)).json;
  assert.deepEqual([mais.perfil ?? null, mais.cursor], [null, null]);
});

test('outro programa deixa o vídeo pronto, mas só a pessoa publica', async () => {
  const nav = await cliente();
  const { chave } = (await nav.ir('/api/chave', { metodo: 'POST' })).json;
  const robo = navegador();
  const cab = { 'x-api-key': chave, 'x-fuzitalk': '' };
  const ir = (c, o) => robo.ir(`/api/externo${c}`, { ...o, cab: { ...cab, ...o.cab } });
  const { id } = (await ir('/videos?nome=dia1.mp4', { metodo: 'POST', corpo: mp4(10), cab: { 'content-type': 'video/mp4' } })).json;
  const quando = new Date(Date.now() + 864e5).toISOString();
  assert.equal((await ir(`/videos/${id}`, { metodo: 'PATCH', dados: { legenda: 'Dia 1', quando } })).status, 200);
  const [p] = (await nav.ir('/api/preparados')).json;
  assert.deepEqual([p.id, p.legenda, p.quando, p.segundos], [id, 'Dia 1', Date.parse(quando), 10]);
  await publicador.ciclo();
  assert.equal(inits().length, 0);
  // A chave não abre mais nada da conta.
  for (const c of ['/eu', '/posts']) assert.equal((await robo.ir(`/api${c}`, { cab })).status, 401);
  assert.equal((await nav.postar({ arquivos: [id] })).status, 201);
  assert.deepEqual((await nav.ir('/api/preparados')).json, []);
  await nav.ir('/api/chave', { metodo: 'DELETE' });
  assert.equal((await ir('/videos', { metodo: 'POST', corpo: mp4(3), cab: { 'content-type': 'video/mp4' } })).status, 401);
});
