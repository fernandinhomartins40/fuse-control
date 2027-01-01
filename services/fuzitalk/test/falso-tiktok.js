// TikTok de mentira para os testes: guarda o que recebeu e devolve o que o teste mandar.
const http = require('node:http');

const TODOS = 'user.info.basic,user.info.profile,user.info.stats,video.list,video.publish,video.upload';

module.exports = function criar() {
  const t = { pedidos: [], escopos: TODOS, renovacoes: 0, erros: {}, status: 'PROCESSING_DOWNLOAD', criador: {
    creator_avatar_url: '', creator_username: 'loja', creator_nickname: 'Loja da Ana', privacy_level_options: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'],
    comment_disabled: false, duet_disabled: false, stitch_disabled: true, max_video_post_duration_sec: 300 }, validade: 7200 };
  const servidor = http.createServer(async (req, res) => {
    let corpo = '';
    for await (const p of req) corpo += p;
    const caminho = req.url.split('?')[0];
    const form = (req.headers['content-type'] || '').includes('urlencoded');
    const dados = form ? Object.fromEntries(new URLSearchParams(corpo)) : JSON.parse(corpo || '{}');
    t.pedidos.push({ caminho, dados, acesso: req.headers.authorization });
    const mandar = (status, obj) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(obj));
    const erro = t.erros[caminho];
    if (erro) return erro.cair ? req.socket.destroy() : mandar(erro.status, { error: { code: erro.codigo } });
    const ok = (data) => mandar(200, { data, error: { code: 'ok' } });
    if (caminho === '/v2/oauth/token/') {
      if (dados.grant_type === 'refresh_token') t.renovacoes++;
      return mandar(200, { access_token: `acesso-${t.renovacoes}`, refresh_token: `renova-${t.renovacoes}`, open_id: 'aberto-1', scope: t.escopos, expires_in: t.validade, refresh_expires_in: 1e7 });
    }
    if (caminho === '/v2/user/info/') return ok({ user: { open_id: 'aberto-1', display_name: 'Loja da Ana', username: 'loja', follower_count: 120, following_count: 3, likes_count: 900, video_count: 2, profile_deep_link: 'https://vm.tiktok.com/x' } });
    if (caminho === '/v2/video/list/') return ok({ videos: [{ id: '9', title: 'Promo', create_time: 1767225600, share_url: 'https://tiktok.com/9', view_count: 50, like_count: 5, comment_count: 1, share_count: 2 }], cursor: 77, has_more: !dados.cursor });
    if (caminho === '/v2/oauth/revoke/') return mandar(200, {});
    if (caminho.endsWith('/creator_info/query/')) return ok(t.criador);
    if (caminho.endsWith('/init/')) return ok({ publish_id: `pub-${t.pedidos.length}` });
    if (caminho.endsWith('/status/fetch/')) return ok({ status: t.status, fail_reason: t.motivo });
    if (caminho === '/emails/send') { t.email = dados; return mandar(200, { message_id: '1' }); }
    mandar(404, {});
  });
  return { t, servidor };
};
