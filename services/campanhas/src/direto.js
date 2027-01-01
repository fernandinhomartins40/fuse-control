// Mensagens do Instagram Direct e do Messenger com tudo que vem nelas: foto, figurinha, vídeo, áudio, arquivo, story e publicação.
// Os arquivos ficam na Meta, em links que vencem: o painel busca por aqui (rota caixa/meta), sem guardar cópia.
const social = require('./social');

// Campos do maior para o menor: se a Meta recusar um deles nesta rede, tenta a lista seguinte e lembra dela.
const CAMPOS = [
  'id,message,from,created_time,is_unsupported,attachments{id,mime_type,name,size,file_url,image_data,video_data},story,shares{link,name,description,type,url},reactions',
  'id,message,from,created_time,attachments{id,mime_type,name,size,file_url,image_data,video_data},shares',
  'id,message,from,created_time,attachments',
  'id,message,from,created_time',
];
const nivel = new Map();
// montar(campos) devolve os "fields" do pedido.
async function pedir(rede, caminho, token, montar, mais = {}) {
  for (let i = nivel.get(rede) || 0; ; i++) {
    try { const r = await social.graph(caminho, { token, params: { ...mais, fields: montar(CAMPOS[i]) } }); nivel.set(rede, i); return r; } catch (err) {
      if (err.code !== 100 || i === CAMPOS.length - 1) throw err;
    }
  }
}

// Mensagem que veio vazia na lista: pergunta à Meta só por ela (uma vez; a Meta detalha as 20 mais novas).
const detalhes = new Map();
async function detalhar(rede, token, msgs) {
  const vazia = (m) => !m.message && !m.is_unsupported && !m.attachments?.data?.length && !m.shares?.data?.length && !m.story;
  await Promise.all(msgs.slice(-20).filter(vazia).slice(-10).map(async (m) => {
    if (!detalhes.has(m.id)) {
      const d = await pedir(rede, `/${m.id}`, token, (c) => c).catch((err) => (err.code ? { falhou: String(err.message).slice(0, 160) } : null));
      if (!d) return; // sem internet: tenta na próxima
      detalhes.set(m.id, d); if (detalhes.size > 3000) detalhes.delete(detalhes.keys().next().value);
    }
    Object.assign(m, detalhes.get(m.id));
  }));
}

const DA_META = /(^|\.)(fbcdn\.net|cdninstagram\.com|fbsbx\.com|facebook\.com|instagram\.com)$/;
const daMeta = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && DA_META.test(x.hostname); } catch { return false; } };
const arquivoDaMeta = (u) => daMeta(u) && !/(^|\.)(www\.)?(facebook|instagram)\.com$/.test(new URL(u).hostname);
function tipoDe(a) {
  if (a.image_data) return { tipo: a.image_data.render_as_sticker ? 'sticker' : 'image', url: a.image_data.animated_gif_url || a.image_data.url };
  const mime = String(a.mime_type || ''), url = a.video_data?.url || a.file_url;
  const ext = (/\.(\w{2,4})(?:\?|$)/.exec(a.name || url || '') || [])[1]?.toLowerCase() || '';
  if (/^audio\//.test(mime) || /audio/i.test(a.name || '') || ['mp3', 'm4a', 'aac', 'ogg', 'opus', 'wav'].includes(ext)) return { tipo: 'audio', url };
  if (a.video_data || /^video\//.test(mime)) return { tipo: 'video', url };
  if (/^image\//.test(mime)) return { tipo: 'image', url };
  return { tipo: 'document', url };
}
// Uma mensagem da Meta vira uma ou mais bolhas: [{ tipo, texto, url, link }].
function partes(m) {
  const out = [], st = m.story;
  if (st) { const l = (st.mention || st.reply_to || st).link; out.push({ tipo: 'story', texto: st.mention ? 'Mencionou você no story' : 'Respondeu a um story', url: l && arquivoDaMeta(l) ? l : null }); }
  for (const a of m.attachments?.data || []) { const t = tipoDe(a); out.push({ ...t, texto: t.tipo === 'document' ? a.name || '' : '' }); }
  for (const s of m.shares?.data || []) {
    const l = s.link || s.url, texto = [s.name, s.description].filter(Boolean).join('\n');
    if (!l && !texto) continue;
    if (l && arquivoDaMeta(l)) { if (!out.some((x) => x.url)) out.push({ tipo: 'post', texto, url: l }); } else out.push({ tipo: 'post', texto, url: null, link: /^https?:/.test(l || '') ? l : null });
  }
  if (m.message) out.push({ tipo: 'chat', texto: m.message, url: null });
  return out.length ? out : [{ tipo: 'indisponivel', texto: '', url: null }];
}

// O código da mensagem traz o da conversa: dá para abrir a conversa certa no Instagram (ideia do FewChat, licença MIT).
function linkDaConversa(mid) {
  const s = String(mid || '').replace(/-/g, '+').replace(/_/g, '/');
  for (let k = 0; k < 4; k++) { const m = Buffer.from(s.slice(k), 'base64').toString('latin1').match(/\d{10,}:(\d{25,}):\d{10,}/); if (m) return `https://www.instagram.com/direct/t/${m[1]}/`; }
  return null;
}

const links = new Map(); // endereço de cada arquivo, até o painel pedir
function guardar(chave, url) { links.delete(chave); links.set(chave, url); if (links.size > 8000) links.delete(links.keys().next().value); }
// Traz o arquivo da Meta para a tela. Só endereços da própria Meta, conferidos a cada redirecionamento.
async function trazer(url, faixa) {
  for (let i = 0; i < 4; i++) {
    if (!daMeta(url)) throw new Error('Endereço inválido');
    const r = await fetch(url, { redirect: 'manual', headers: faixa ? { Range: faixa } : {}, signal: AbortSignal.timeout(60000) });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { await r.body?.cancel(); url = new URL(r.headers.get('location'), url).href; continue; }
    return r;
  }
  throw new Error('Arquivo indisponível');
}
module.exports = { linkDaConversa, detalhar, pedir, partes, links, guardar, trazer };
