const fs = require('node:fs/promises');
const C = require('./config');
const { db, caminho, PASTA } = require('./banco');
const { sorteio } = require('./cofre');
const tiktok = require('./tiktok');

const HORA = 3600e3;
const MAX_TENTATIVAS = 4;

const mudar = (id, estado, motivo = null) =>
  db.prepare('UPDATE posts SET estado = ?, motivo = ?, mudou_em = ? WHERE id = ?').run(estado, motivo, Date.now(), id);

// Falha antes de o TikTok aceitar o pedido, em que tentar de novo não duplica a publicação.
const podeRepetir = (e) => e.codigo === 'rate_limit_exceeded' || (e.antesDoPedido && (e.status === 0 || e.status >= 500));

const arquivosDo = (postId) => db.prepare('SELECT a.* FROM post_arquivos pa JOIN arquivos a ON a.id = pa.arquivo_id WHERE pa.post_id = ? ORDER BY pa.ordem').all(postId);

// Corpo do pedido ao TikTok para cada combinação de tipo (vídeo ou fotos) e modo (direto ou rascunho).
function pedido(post, info, enderecos) {
  const fotos = post.tipo === 'fotos';
  const direto = post.modo === 'direto';
  const escolhas = direto && {
    privacy_level: post.privacidade,
    disable_comment: !post.comentarios || info.comment_disabled,
    brand_organic_toggle: Boolean(post.marca_propria),
    brand_content_toggle: Boolean(post.marca_terceiro),
  };
  const ia = Boolean(post.feito_com_ia);
  if (fotos) {
    return {
      media_type: 'PHOTO',
      post_mode: direto ? 'DIRECT_POST' : 'MEDIA_UPLOAD',
      ...(direto && { is_aigc: ia }),
      post_info: { title: post.titulo, description: post.legenda, ...escolhas, ...(direto && { auto_add_music: Boolean(post.musica) }) },
      source_info: { source: 'PULL_FROM_URL', photo_cover_index: 0, photo_images: enderecos },
    };
  }
  return {
    ...(direto && { post_info: {
      title: post.legenda, ...escolhas, is_aigc: ia,
      disable_duet: !post.dueto || info.duet_disabled,
      disable_stitch: !post.stitch || info.stitch_disabled,
    } }),
    source_info: { source: 'PULL_FROM_URL', video_url: enderecos[0] },
  };
}

async function publicar(post) {
  // Só quem muda de "agendado" para "enviando" publica: impede envio em dobro e disputa com o cancelamento.
  const pegou = db.prepare("UPDATE posts SET estado = 'enviando', tentativas = tentativas + 1, mudou_em = ? WHERE id = ? AND estado = 'agendado'")
    .run(Date.now(), post.id).changes;
  if (!pegou) return;
  try {
    if (!post.conta_id) return mudar(post.id, 'falhou', 'A conta do TikTok foi desconectada antes do horário.');
    const arquivos = arquivosDo(post.id);
    let info;
    if (post.modo === 'direto') {
      // A conta pode ter mudado entre o agendamento e a publicação.
      try {
        info = await tiktok.criador(post.conta_id);
      } catch (e) {
        e.antesDoPedido = true;
        throw e;
      }
      if (!info.privacy_level_options.includes(post.privacidade)) return mudar(post.id, 'falhou', tiktok.explicar('privacy_level_option_mismatch'));
      if (post.tipo === 'video' && arquivos[0].segundos > info.max_video_post_duration_sec) {
        return mudar(post.id, 'falhou', `O vídeo passa do limite desta conta, que é de ${info.max_video_post_duration_sec} segundos.`);
      }
    }
    const midia = sorteio();
    db.prepare('UPDATE posts SET midia = ? WHERE id = ?').run(midia, post.id);
    const enderecos = arquivos.map((a, i) => `${C.APP_URL}/midia/${midia}/${i}.${a.arquivo.split('.').pop()}`);
    const { publish_id: publishId } = await tiktok.iniciar(post.conta_id, post.tipo === 'fotos' ? 'fotos' : post.modo, pedido(post, info, enderecos));
    db.prepare("UPDATE posts SET estado = 'processando', publish_id = ?, enviado_em = ?, mudou_em = ? WHERE id = ?")
      .run(publishId, Date.now(), Date.now(), post.id);
  } catch (e) {
    console.warn(`Publicação ${post.id}: ${e.message}`);
    if (podeRepetir(e) && post.tentativas + 1 < MAX_TENTATIVAS) {
      db.prepare("UPDATE posts SET estado = 'agendado', quando = ?, mudou_em = ? WHERE id = ?").run(Date.now() + 2 * 60000, Date.now(), post.id);
    } else if (e.codigo === 'sem_resposta' || e.status >= 500) {
      mudar(post.id, 'falhou', e.antesDoPedido ? 'O TikTok não respondeu. Agende de novo.'
        : 'O TikTok não confirmou o envio. Confira no seu perfil antes de tentar de novo.');
    } else {
      mudar(post.id, 'falhou', e.codigo ? tiktok.explicar(e.codigo) : 'Não conseguimos publicar. Agende de novo.');
    }
  }
}

async function acompanhar(post) {
  const venceu = Date.now() - post.enviado_em > 2 * HORA;
  const semConfirmacao = 'O TikTok não confirmou a publicação. Confira no seu perfil.';
  if (!post.conta_id) return mudar(post.id, 'falhou', 'A conta foi desconectada durante o envio. Confira no seu perfil.');
  try {
    const s = await tiktok.situacao(post.conta_id, post.publish_id);
    if (s.status === 'PUBLISH_COMPLETE') mudar(post.id, 'publicado');
    else if (s.status === 'SEND_TO_USER_INBOX') mudar(post.id, 'rascunho');
    else if (s.status === 'FAILED') mudar(post.id, 'falhou', tiktok.explicar(s.fail_reason));
    else if (venceu) mudar(post.id, 'falhou', semConfirmacao);
  } catch (e) {
    console.warn(`Situação da publicação ${post.id}: ${e.message}`);
    if (venceu || e.codigo === 'access_token_invalid') mudar(post.id, 'falhou', semConfirmacao);
  }
}

// Limpeza: arquivo sem publicação pendente sai do disco um dia depois do último uso.
// O que espera confirmação fica guardado por 30 dias.
async function limpar() {
  const agora = Date.now();
  const velhos = db.prepare(`SELECT a.* FROM arquivos a WHERE a.apagado = 0
    AND a.criado_em < CASE WHEN a.preparado = 1 THEN @mes ELSE @dia END AND NOT EXISTS (
      SELECT 1 FROM post_arquivos pa JOIN posts p ON p.id = pa.post_id
      WHERE pa.arquivo_id = a.id AND (p.estado IN ('agendado', 'enviando', 'processando') OR p.mudou_em > @dia))`)
    .all({ dia: agora - 24 * HORA, mes: agora - 30 * 24 * HORA });
  for (const a of velhos) {
    await fs.rm(caminho(a.arquivo), { force: true });
    db.prepare('UPDATE arquivos SET apagado = 1, preparado = 0 WHERE id = ?').run(a.id);
  }
  db.prepare('DELETE FROM sessoes WHERE expira_em < ?').run(agora);
  db.prepare('DELETE FROM links WHERE expira_em < ?').run(agora);
  // Sobras de envios interrompidos e de contas excluídas.
  const conhecidos = new Set(db.prepare('SELECT arquivo FROM arquivos WHERE apagado = 0').pluck().all());
  for (const nome of await fs.readdir(PASTA)) {
    if (conhecidos.has(nome)) continue;
    const st = await fs.stat(caminho(nome)).catch(() => null);
    if (st && agora - st.mtimeMs > 6 * HORA) await fs.rm(caminho(nome), { force: true });
  }
}

let rodando = false;
async function ciclo() {
  if (rodando) return;
  rodando = true;
  try {
    const fila = db.prepare("SELECT * FROM posts WHERE estado = 'agendado' AND quando <= ? ORDER BY quando LIMIT 20").all(Date.now());
    const abertos = db.prepare("SELECT * FROM posts WHERE estado = 'processando' LIMIT 50").all();
    await Promise.all([...fila.map(publicar), ...abertos.map(acompanhar)]);
  } finally {
    rodando = false;
  }
}

function ligar() {
  // Reinício no meio do envio: não dá para saber se o TikTok recebeu, então não repete.
  db.prepare("UPDATE posts SET estado = 'falhou', motivo = ?, mudou_em = ? WHERE estado = 'enviando'")
    .run('O envio foi interrompido. Confira no seu perfil antes de tentar de novo.', Date.now());
  const registrar = (e) => console.error(e);
  setInterval(() => ciclo().catch(registrar), C.CICLO_MS).unref();
  setInterval(() => limpar().catch(registrar), HORA).unref();
  limpar().catch(registrar);
}

module.exports = { ligar, ciclo, limpar };
