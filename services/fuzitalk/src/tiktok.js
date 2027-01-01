const C = require('./config');
const { db } = require('./banco');
const { cifrar, decifrar } = require('./cofre');
const { Aviso } = require('./erro');

const ESCOPOS = 'user.info.basic,user.info.profile,user.info.stats,video.list,video.publish,video.upload';
// Sem estas duas não há o que fazer; as outras a pessoa pode recusar e perde só o recurso ligado a elas.
const ESSENCIAIS = ['user.info.basic', 'video.publish'];
const VOLTA = `${C.APP_URL}/conectar/tiktok/volta`;
const ligado = () => Boolean(C.TIKTOK_CLIENT_KEY && C.TIKTOK_CLIENT_SECRET);

class ErroTikTok extends Error {
  constructor(codigo, status, detalhe) {
    super(`TikTok ${status || 'sem resposta'} ${codigo}${detalhe ? `: ${detalhe}` : ''}`);
    this.codigo = codigo;
    this.status = status;
  }
}

// O que mostrar à pessoa em cada recusa do TikTok (códigos da documentação da Content Posting API).
const MENSAGENS = {
  access_token_invalid: 'A autorização do TikTok venceu ou foi retirada. Conecte a conta de novo.',
  scope_not_authorized: 'Falta a permissão para publicar vídeos. Conecte a conta de novo e aceite essa permissão.',
  reached_active_user_cap: 'O Fuzitalk atingiu o limite de contas que o TikTok permite por dia. Tente amanhã.',
  spam_risk_too_many_posts: 'Esta conta atingiu o limite diário de publicações do TikTok. Tente de novo mais tarde.',
  spam_risk_user_banned_from_posting: 'O TikTok bloqueou novas publicações desta conta. Confira os avisos no aplicativo do TikTok.',
  privacy_level_option_mismatch: 'A opção "Quem pode ver" não está mais disponível nesta conta. Agende de novo e escolha outra.',
  unaudited_client_can_only_post_to_private_accounts: 'Enquanto o TikTok analisa o Fuzitalk, só contas privadas podem publicar. Deixe sua conta do TikTok privada e tente de novo.',
  url_ownership_unverified: 'O endereço do Fuzitalk ainda não foi confirmado no TikTok. Avise a nossa equipe.',
  spam_risk_too_many_pending_share: 'Você já tem 5 rascunhos esperando no TikTok. Publique ou descarte algum no aplicativo e tente de novo.',
  app_version_check_failed: 'Atualize o aplicativo do TikTok no celular para receber rascunhos de fotos.',
  photo_pull_failed: 'O TikTok não conseguiu baixar as fotos. Agende de novo.',
  rate_limit_exceeded: 'O TikTok recebeu pedidos demais agora. Tente de novo em alguns minutos.',
  duration_check_failed: 'O TikTok recusou a duração do vídeo.',
  file_format_check_failed: 'O TikTok não aceita o formato deste vídeo. Use MP4 com H.264.',
  frame_rate_check_failed: 'O TikTok recusou a quantidade de quadros por segundo do vídeo.',
  picture_size_check_failed: 'O TikTok recusou o tamanho da imagem.',
  auth_removed: 'A autorização foi retirada no TikTok durante o envio.',
  video_pull_failed: 'O TikTok não conseguiu baixar o vídeo. Agende de novo.',
  spam_risk: 'O TikTok recusou a publicação por segurança.',
  spam_risk_text: 'O TikTok recusou o texto da legenda.',
  internal: 'O TikTok teve um problema interno. Agende de novo.',
};
const explicar = (codigo) => MENSAGENS[codigo] || `O TikTok recusou a publicação (${codigo}).`;

async function pedir(caminho, { metodo = 'POST', acesso, json, form } = {}) {
  let r, corpo;
  try {
    r = await fetch(C.TIKTOK_API + caminho, {
      method: metodo,
      headers: {
        ...(acesso && { authorization: `Bearer ${acesso}` }),
        'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json; charset=UTF-8',
      },
      body: form ? new URLSearchParams(form).toString() : json && JSON.stringify(json),
      signal: AbortSignal.timeout(30000),
    });
    corpo = await r.json().catch(() => ({}));
  } catch (e) {
    throw new ErroTikTok('sem_resposta', 0, e.name);
  }
  // A API v2 manda { error: { code } }; os endereços de autorização mandam { error, error_description }.
  const codigo = typeof corpo.error === 'string' ? corpo.error : corpo.error?.code;
  if (!r.ok || (codigo && codigo !== 'ok')) throw new ErroTikTok(codigo || 'erro_http', r.status, corpo.error_description);
  return corpo;
}

const cliente = () => ({ client_key: C.TIKTOK_CLIENT_KEY, client_secret: C.TIKTOK_CLIENT_SECRET });

function enderecoAutorizar(estado) {
  return `${C.TIKTOK_AUTORIZAR}?${new URLSearchParams({
    client_key: C.TIKTOK_CLIENT_KEY, response_type: 'code', scope: ESCOPOS, redirect_uri: VOLTA, state: estado, disable_auto_auth: '1',
  })}`;
}

async function conectar(usuarioId, codigo) {
  const t = await pedir('/v2/oauth/token/', { form: { ...cliente(), code: codigo, grant_type: 'authorization_code', redirect_uri: VOLTA } });
  const dados = String(t.scope || '').split(',');
  if (!ESSENCIAIS.every((e) => dados.includes(e))) {
    await revogar(t.access_token);
    throw new Aviso('Para funcionar, o Fuzitalk precisa de permissão para ver seu perfil básico e publicar. Conecte de novo e aceite as duas.');
  }
  const { data } = await pedir('/v2/user/info/?fields=open_id,display_name', { metodo: 'GET', acesso: t.access_token });
  const agora = Date.now();
  db.prepare(`INSERT INTO contas (usuario_id, open_id, nome, escopos, acesso, renovacao, acesso_expira, renovacao_expira, criada_em)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (usuario_id, open_id) DO UPDATE SET nome = excluded.nome, escopos = excluded.escopos, acesso = excluded.acesso, renovacao = excluded.renovacao,
      acesso_expira = excluded.acesso_expira, renovacao_expira = excluded.renovacao_expira, precisa_reconectar = 0`)
    .run(usuarioId, t.open_id, data.user.display_name || 'Conta do TikTok', dados.join(','), cifrar(t.access_token), cifrar(t.refresh_token),
      agora + t.expires_in * 1000, agora + t.refresh_expires_in * 1000, agora);
}

// O TikTok troca a chave de renovação a cada uso: duas renovações juntas derrubariam a conexão.
const renovando = new Map();
function acessoDa(contaId) {
  const conta = db.prepare('SELECT * FROM contas WHERE id = ?').get(contaId);
  if (!conta) throw new Aviso('Esta conta do TikTok foi desconectada.', 404);
  if (conta.precisa_reconectar) throw new ErroTikTok('access_token_invalid', 401);
  if (conta.acesso_expira > Date.now() + 5 * 60000) return decifrar(conta.acesso);
  if (!renovando.has(contaId)) renovando.set(contaId, renovar(conta).finally(() => renovando.delete(contaId)));
  return renovando.get(contaId);
}
async function renovar(conta) {
  let t;
  try {
    t = await pedir('/v2/oauth/token/', { form: { ...cliente(), grant_type: 'refresh_token', refresh_token: decifrar(conta.renovacao) } });
  } catch (e) {
    if (e.status < 400 || e.status >= 500 || e.status === 429) throw e;
    marcarReconectar(conta.id);
    throw new ErroTikTok('access_token_invalid', 401);
  }
  const agora = Date.now();
  db.prepare('UPDATE contas SET acesso = ?, renovacao = ?, acesso_expira = ?, renovacao_expira = ? WHERE id = ?')
    .run(cifrar(t.access_token), cifrar(t.refresh_token), agora + t.expires_in * 1000, agora + t.refresh_expires_in * 1000, conta.id);
  return t.access_token;
}
const marcarReconectar = (id) => db.prepare('UPDATE contas SET precisa_reconectar = 1 WHERE id = ?').run(id);

// Chamada com a autorização da conta. Autorização recusada marca a conta para conectar de novo.
async function pela(contaId, caminho, json, metodo = 'POST') {
  const acesso = await acessoDa(contaId);
  try {
    return (await pedir(caminho, { acesso, json, metodo })).data;
  } catch (e) {
    if (e.codigo === 'access_token_invalid') marcarReconectar(contaId);
    throw e;
  }
}
const criador = (contaId) => pela(contaId, '/v2/post/publish/creator_info/query/', {});
const INICIAR = { direto: '/v2/post/publish/video/init/', rascunho: '/v2/post/publish/inbox/video/init/', fotos: '/v2/post/publish/content/init/' };
const iniciar = (contaId, tipo, json) => pela(contaId, INICIAR[tipo], json);
const perfil = (contaId, campos) => pela(contaId, `/v2/user/info/?fields=${campos}`, undefined, 'GET');
const videos = (contaId, cursor) => pela(contaId,
  '/v2/video/list/?fields=id,title,video_description,create_time,cover_image_url,share_url,view_count,like_count,comment_count,share_count',
  { max_count: 12, ...(cursor && { cursor }) });
const situacao = (contaId, publishId) => pela(contaId, '/v2/post/publish/status/fetch/', { publish_id: publishId });

async function revogar(acesso) {
  try {
    await pedir('/v2/oauth/revoke/', { form: { ...cliente(), token: acesso } });
  } catch (e) {
    console.warn('Revogação não confirmada:', e.message);
  }
}
async function desconectar(contaId) {
  let acesso = null;
  try { acesso = await acessoDa(contaId); } catch { /* autorização já não vale: basta apagar aqui */ }
  if (acesso) await revogar(acesso);
  db.prepare('DELETE FROM contas WHERE id = ?').run(contaId);
}

module.exports = { ligado, ErroTikTok, explicar, enderecoAutorizar, conectar, criador, iniciar, situacao, perfil, videos, desconectar };
