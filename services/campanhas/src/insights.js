// Métricas do Instagram, do Facebook e dos anúncios (Graph API da Meta), para a página Métricas e para a IA (MCP).
// As listas de métricas abaixo foram conferidas contra a API (v23): "impressions" não existe mais desde a v22.
const social = require('./social');

const { graph } = social;

// Métricas por tipo de mídia do Instagram.
const IG_METRICS = {
  FEED: ['reach', 'views', 'likes', 'comments', 'saved', 'shares', 'total_interactions', 'profile_visits', 'follows'],
  REELS: ['reach', 'views', 'likes', 'comments', 'saved', 'shares', 'total_interactions', 'ig_reels_avg_watch_time', 'ig_reels_video_view_total_time'],
  STORY: ['reach', 'views', 'replies', 'navigation', 'shares', 'total_interactions', 'follows', 'profile_visits'],
};
const FB_POST_METRICS = ['post_clicks', 'post_media_view', 'post_total_media_view_unique', 'post_video_views', 'post_reactions_by_type_total'];
const FB_PAGE_METRICS = ['page_post_engagements', 'page_daily_follows_unique', 'page_daily_unfollows_unique', 'page_views_total', 'page_media_view', 'page_total_media_view_unique', 'page_video_views'];

// Cache curto: a Meta limita chamadas e as métricas mudam devagar.
const cache = new Map();
async function cached(key, ms, fn) {
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const value = await fn();
  cache.set(key, { value, until: Date.now() + ms });
  if (cache.size > 3000) cache.delete(cache.keys().next().value);
  return value;
}

// Pede várias métricas de uma vez; se a Meta recusar alguma, pede uma a uma e fica com as que vierem.
async function metrics(path, token, list, params = {}) {
  const read = (data) => Object.fromEntries((data || []).map((d) => [d.name, d.total_value?.value ?? d.values?.at(-1)?.value ?? null]));
  try {
    return read((await graph(path, { token, params: { metric: list.join(','), ...params } })).data);
  } catch (err) {
    if (err.code !== 100) throw err;
    const out = {};
    for (const m of list) {
      try { Object.assign(out, read((await graph(path, { token, params: { metric: m, ...params } })).data)); } catch {}
    }
    return out;
  }
}

// Executa no máximo n de cada vez.
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}

const brt = (iso) => new Date(new Date(iso).getTime() - 3 * 3600000); // horário de Brasília (sem horário de verão)
const WEEKDAY = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const when = (iso) => { const d = brt(iso); return { data: d.toISOString().slice(0, 16).replace('T', ' '), dia_semana: WEEKDAY[d.getUTCDay()], hora: d.getUTCHours() }; };
const rate = (a, b) => (b ? Math.round((a / b) * 10000) / 100 : null);
const sinceUntil = (dias, max) => { const until = Math.floor(Date.now() / 1000); return { since: until - Math.min(Math.max(Number(dias) || 28, 1), max) * 86400, until }; };

// ---------- Instagram ----------
function igType(m) {
  if (m.media_product_type === 'STORY') return 'Story';
  if (m.media_product_type === 'REELS') return 'Reels';
  return m.media_type === 'CAROUSEL_ALBUM' ? 'Carrossel' : m.media_type === 'VIDEO' ? 'Vídeo' : 'Foto';
}

async function igPosts(userId, ref, { limite = 25, stories = false } = {}) {
  const acc = social.findAccount(userId, 'instagram', ref);
  const n = Math.min(Math.max(Number(limite) || 25, 1), 100);
  const list = await cached(`igm:${acc.ext_id}:${n}:${stories}`, 10 * 60000, async () => {
    const fields = 'id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count,thumbnail_url,media_url';
    const r = await graph(`/${acc.ext_id}/${stories ? 'stories' : 'media'}`, { token: acc.token, params: { fields, limit: String(n) } });
    return r.data || [];
  });
  const rows = await pool(list, 5, async (m) => {
    const kind = m.media_product_type === 'STORY' ? 'STORY' : m.media_product_type === 'REELS' ? 'REELS' : 'FEED';
    const v = await cached(`igi:${m.id}`, 30 * 60000, () => metrics(`/${m.id}/insights`, acc.token, IG_METRICS[kind])).catch(() => ({}));
    const interacoes = v.total_interactions ?? (m.like_count || 0) + (m.comments_count || 0);
    return {
      id: m.id, rede: 'instagram', conta: acc.username ? '@' + acc.username : acc.name, tipo: igType(m), ...when(m.timestamp),
      legenda: String(m.caption || '').slice(0, 500), link: m.permalink, imagem: m.thumbnail_url || (m.media_type !== 'VIDEO' ? m.media_url : null),
      alcance: v.reach ?? null, visualizacoes: v.views ?? null, curtidas: v.likes ?? m.like_count ?? 0, comentarios: v.comments ?? m.comments_count ?? 0,
      salvamentos: v.saved ?? null, compartilhamentos: v.shares ?? null, interacoes, visitas_perfil: v.profile_visits ?? null, seguidores_ganhos: v.follows ?? null,
      respostas: v.replies ?? null,
      tempo_medio_assistido_s: v.ig_reels_avg_watch_time != null ? Math.round(v.ig_reels_avg_watch_time / 100) / 10 : null,
      engajamento_pct: rate(interacoes, v.reach),
    };
  });
  return rows;
}

async function igAccount(userId, ref, dias = 28) {
  const acc = social.findAccount(userId, 'instagram', ref);
  return cached(`iga:${acc.ext_id}:${dias}`, 30 * 60000, async () => {
    const { since, until } = sinceUntil(dias, 30);
    const info = await graph(`/${acc.ext_id}`, { token: acc.token, params: { fields: 'followers_count,follows_count,media_count' } });
    const totals = await metrics(`/${acc.ext_id}/insights`, acc.token, ['reach', 'views', 'accounts_engaged', 'total_interactions', 'likes', 'comments', 'saves', 'shares', 'replies', 'profile_links_taps', 'website_clicks', 'profile_views', 'follows_and_unfollows'], { period: 'day', metric_type: 'total_value', since, until });
    const series = await graph(`/${acc.ext_id}/insights`, { token: acc.token, params: { metric: 'reach,follower_count', period: 'day', since, until } }).catch(() => ({ data: [] }));
    const byDay = {};
    for (const s of series.data || []) for (const p of s.values || []) (byDay[p.end_time.slice(0, 10)] ||= {})[s.name === 'reach' ? 'alcance' : 'novos_seguidores'] = p.value;
    const demo = {};
    for (const b of ['age', 'gender', 'city']) {
      const r = await graph(`/${acc.ext_id}/insights`, { token: acc.token, params: { metric: 'follower_demographics', period: 'lifetime', metric_type: 'total_value', breakdown: b } }).catch(() => null);
      const rows = r?.data?.[0]?.total_value?.breakdowns?.[0]?.results || [];
      demo[{ age: 'idade', gender: 'genero', city: 'cidades' }[b]] = rows.map((x) => ({ [b === 'gender' ? 'genero' : b === 'age' ? 'faixa' : 'cidade']: x.dimension_values?.[0], seguidores: x.value })).sort((a, z) => z.seguidores - a.seguidores).slice(0, b === 'city' ? 10 : 12);
    }
    const fu = totals.follows_and_unfollows;
    return {
      rede: 'instagram', conta: acc.username ? '@' + acc.username : acc.name, periodo_dias: Math.round((until - since) / 86400),
      seguidores: info.followers_count, seguindo: info.follows_count, posts: info.media_count,
      alcance: totals.reach ?? null, visualizacoes: totals.views ?? null, contas_engajadas: totals.accounts_engaged ?? null, interacoes: totals.total_interactions ?? null,
      curtidas: totals.likes ?? null, comentarios: totals.comments ?? null, salvamentos: totals.saves ?? null, compartilhamentos: totals.shares ?? null, respostas: totals.replies ?? null,
      visitas_perfil: totals.profile_views ?? null, cliques_link: totals.profile_links_taps ?? totals.website_clicks ?? null,
      seguiram_deixaram: typeof fu === 'object' ? fu : fu ?? null,
      por_dia: Object.entries(byDay).map(([dia, v]) => ({ dia, ...v })),
      publico: demo,
    };
  });
}

// ---------- Facebook ----------
async function fbPosts(userId, ref, { limite = 25 } = {}) {
  const acc = social.findAccount(userId, 'facebook', ref);
  const n = Math.min(Math.max(Number(limite) || 25, 1), 100);
  const list = await cached(`fbp:${acc.ext_id}:${n}`, 10 * 60000, async () => (await graph(`/${acc.ext_id}/posts`, { token: acc.token, params: {
    fields: 'id,message,created_time,permalink_url,full_picture,status_type,shares,reactions.summary(true).limit(0),comments.summary(true).limit(0),attachments.limit(1){media_type,type}', limit: String(n) } })).data || []);
  return pool(list, 5, async (p) => {
    const v = await cached(`fbi:${p.id}`, 30 * 60000, () => metrics(`/${p.id}/insights`, acc.token, FB_POST_METRICS)).catch(() => ({}));
    const att = p.attachments?.data?.[0];
    const video = /video/.test(att?.media_type || att?.type || p.status_type || '');
    const reacoes = p.reactions?.summary?.total_count ?? 0;
    const comentarios = p.comments?.summary?.total_count ?? 0;
    const compartilhamentos = p.shares?.count ?? 0;
    const interacoes = reacoes + comentarios + compartilhamentos;
    return {
      id: p.id, rede: 'facebook', conta: acc.name, tipo: video ? (/reel/i.test(att?.type || '') ? 'Reels' : 'Vídeo') : att?.media_type === 'album' ? 'Álbum' : p.full_picture ? 'Foto' : 'Texto', ...when(p.created_time),
      legenda: String(p.message || '').slice(0, 500), link: p.permalink_url, imagem: p.full_picture || null,
      alcance: v.post_total_media_view_unique ?? null, visualizacoes: v.post_media_view ?? null, visualizacoes_video: v.post_video_views ?? null, cliques: v.post_clicks ?? null,
      reacoes, reacoes_por_tipo: v.post_reactions_by_type_total || undefined, comentarios, compartilhamentos, interacoes,
      engajamento_pct: rate(interacoes, v.post_total_media_view_unique),
    };
  });
}

async function fbPage(userId, ref, dias = 28) {
  const acc = social.findAccount(userId, 'facebook', ref);
  return cached(`fba:${acc.ext_id}:${dias}`, 30 * 60000, async () => {
    const { since, until } = sinceUntil(dias, 90);
    const info = await graph(`/${acc.ext_id}`, { token: acc.token, params: { fields: 'followers_count,fan_count,link' } });
    const r = await graph(`/${acc.ext_id}/insights`, { token: acc.token, params: { metric: FB_PAGE_METRICS.join(','), period: 'day', since, until } }).catch(() => ({ data: [] }));
    const sum = {}, byDay = {};
    const NAME = { page_post_engagements: 'interacoes', page_daily_follows_unique: 'novos_seguidores', page_daily_unfollows_unique: 'deixaram_de_seguir', page_views_total: 'visitas_pagina', page_media_view: 'visualizacoes', page_total_media_view_unique: 'alcance', page_video_views: 'visualizacoes_video' };
    for (const s of r.data || []) {
      const k = NAME[s.name] || s.name;
      for (const p of s.values || []) { if (typeof p.value !== 'number') continue; sum[k] = (sum[k] || 0) + p.value; (byDay[p.end_time.slice(0, 10)] ||= {})[k] = p.value; }
    }
    return { rede: 'facebook', conta: acc.name, periodo_dias: Math.round((until - since) / 86400), seguidores: info.followers_count ?? info.fan_count, curtidas_pagina: info.fan_count, link: info.link, ...sum, por_dia: Object.entries(byDay).map(([dia, v]) => ({ dia, ...v })) };
  });
}

// ---------- Ranking e padrões ----------
const SORT = { engajamento: 'engajamento_pct', alcance: 'alcance', visualizacoes: 'visualizacoes', salvamentos: 'salvamentos', compartilhamentos: 'compartilhamentos', comentarios: 'comentarios', curtidas: 'curtidas', interacoes: 'interacoes', seguidores: 'seguidores_ganhos' };
async function posts(userId, { rede, conta, limite, ordenar } = {}) {
  const net = /^f/i.test(rede || '') ? 'facebook' : 'instagram';
  const rows = net === 'facebook' ? await fbPosts(userId, conta, { limite }) : await igPosts(userId, conta, { limite });
  const key = SORT[ordenar];
  return key ? [...rows].sort((a, b) => (b[key] ?? -1) - (a[key] ?? -1)) : rows;
}
function avg(rows, key) { const v = rows.map((r) => r[key]).filter((x) => typeof x === 'number'); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null; }
function groupBy(rows, by) {
  const g = {};
  for (const r of rows) (g[r[by]] ||= []).push(r);
  return Object.entries(g).map(([k, list]) => ({ [by]: k, posts: list.length, alcance_medio: avg(list, 'alcance'), interacoes_media: avg(list, 'interacoes'), engajamento_medio_pct: avg(list, 'engajamento_pct'), salvamentos_medio: avg(list, 'salvamentos'), compartilhamentos_medio: avg(list, 'compartilhamentos') }))
    .sort((a, b) => (b.engajamento_medio_pct ?? b.interacoes_media ?? 0) - (a.engajamento_medio_pct ?? a.interacoes_media ?? 0));
}
// Resumo para criar conteúdo: os melhores e os piores, e o que funciona por formato, dia e horário.
async function best(userId, { rede, conta, limite = 50, ordenar = 'engajamento', top = 5 } = {}) {
  const rows = await posts(userId, { rede, conta, limite, ordenar });
  const k = Math.min(Number(top) || 5, 20);
  const slim = (r) => ({ id: r.id, tipo: r.tipo, data: r.data, legenda: r.legenda, link: r.link, imagem: r.imagem, alcance: r.alcance, visualizacoes: r.visualizacoes, interacoes: r.interacoes, salvamentos: r.salvamentos, compartilhamentos: r.compartilhamentos, comentarios: r.comentarios, engajamento_pct: r.engajamento_pct, tempo_medio_assistido_s: r.tempo_medio_assistido_s });
  return {
    rede: rows[0]?.rede || rede, conta: rows[0]?.conta, analisados: rows.length, ordenado_por: ordenar,
    media_geral: { alcance: avg(rows, 'alcance'), interacoes: avg(rows, 'interacoes'), engajamento_pct: avg(rows, 'engajamento_pct'), salvamentos: avg(rows, 'salvamentos'), compartilhamentos: avg(rows, 'compartilhamentos') },
    melhores: rows.slice(0, k).map(slim),
    piores: rows.length > k * 2 ? rows.slice(-k).reverse().map(slim) : [],
    por_formato: groupBy(rows, 'tipo'),
    por_dia_da_semana: groupBy(rows, 'dia_semana'),
    por_hora: groupBy(rows, 'hora'),
  };
}

// ---------- Comentários ----------
async function comments(userId, { rede, conta, post, limite = 50 }) {
  const net = /^f/i.test(rede || '') ? 'facebook' : 'instagram';
  const acc = social.findAccount(userId, net, conta);
  const n = String(Math.min(Number(limite) || 50, 100));
  if (net === 'instagram') {
    // A Graph API entrega no máximo 100 por página: segue o cursor até o limite pedido (até 2000, para sorteios).
    const max = Math.min(Number(limite) || 50, 2000);
    const todos = [];
    let after;
    do {
      const r = await graph(`/${post}/comments`, { token: acc.token, params: { fields: 'id,text,username,timestamp,like_count,replies{id,text,username,timestamp}', limit: n, ...(after ? { after } : {}) } });
      todos.push(...(r.data || []));
      after = r.paging?.next ? r.paging?.cursors?.after : undefined;
    } while (after && todos.length < max);
    return todos.slice(0, max).map((c) => ({ id: c.id, autor: c.username, texto: c.text, quando: when(c.timestamp).data, curtidas: c.like_count, respostas: (c.replies?.data || []).map((x) => ({ id: x.id, autor: x.username, texto: x.text })) }));
  }
  const r = await graph(`/${post}/comments`, { token: acc.token, params: { fields: 'id,message,from,created_time,like_count,comment_count', limit: n, order: 'reverse_chronological' } });
  return (r.data || []).map((c) => ({ id: c.id, autor: c.from?.name || null, texto: c.message, quando: when(c.created_time).data, curtidas: c.like_count, respostas: c.comment_count }));
}
// Foto e nome de perfis do Instagram pelo business_discovery (só contas profissionais; as pessoais voltam sem foto).
async function profiles(userId, { conta, usuarios = [] }) {
  const acc = social.findAccount(userId, 'instagram', conta);
  const lista = [...new Set((Array.isArray(usuarios) ? usuarios : String(usuarios).split(/[\s,]+/)).map((u) => String(u).replace(/^@/, '').toLowerCase()).filter((u) => /^[a-z0-9._]{1,30}$/.test(u)))].slice(0, 20);
  return Promise.all(lista.map(async (u) => {
    try {
      const r = await graph(`/${acc.ext_id}`, { token: acc.token, params: { fields: `business_discovery.username(${u}){username,name,profile_picture_url}` } });
      const b = r.business_discovery || {};
      return { usuario: u, nome: b.name || null, foto: b.profile_picture_url || null };
    } catch {
      return { usuario: u, nome: null, foto: null };
    }
  }));
}
// Perfil público de outra conta profissional: seguidores e os últimos posts (para estudar o que funciona no nicho).
async function publicProfile(userId, { conta, perfil, limite }) {
  const u = String(perfil || '').replace(/^@/, '').toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/.test(u)) throw new Error('perfil: o @ do Instagram');
  const acc = social.findAccount(userId, 'instagram', conta);
  const n = Math.min(Math.max(Number(limite) || 30, 1), 60);
  const r = await graph(`/${acc.ext_id}`, { token: acc.token, params: { fields: `business_discovery.username(${u}){username,name,biography,website,followers_count,media_count,media.limit(${n}){caption,like_count,comments_count,media_type,media_product_type,permalink,timestamp}}` } });
  const b = r.business_discovery;
  return { perfil: b.username, nome: b.name, bio: b.biography, site: b.website, seguidores: b.followers_count, posts: b.media_count,
    ultimos: (b.media?.data || []).map((m) => ({ quando: when(m.timestamp).data, tipo: m.media_product_type === 'REELS' ? 'reels' : { CAROUSEL_ALBUM: 'carrossel', IMAGE: 'imagem', VIDEO: 'vídeo' }[m.media_type] || m.media_type, curtidas: m.like_count ?? null, comentarios: m.comments_count, legenda: String(m.caption || '').slice(0, 500), link: m.permalink })) };
}
async function replyComment(userId, { rede, conta, comentario, texto }) {
  const net = /^f/i.test(rede || '') ? 'facebook' : 'instagram';
  const acc = social.findAccount(userId, net, conta);
  if (!String(texto || '').trim()) throw new Error('Escreva a resposta');
  const r = await graph(`/${comentario}/${net === 'instagram' ? 'replies' : 'comments'}`, { method: 'POST', token: acc.token, params: { message: String(texto).slice(0, 2000) } });
  return { ok: true, id: r.id };
}

// ---------- Anúncios ----------
const ACT_STATUS = { 1: 'ativa', 2: 'desativada', 3: 'pendente de pagamento', 7: 'em análise', 9: 'em carência', 100: 'encerrando', 101: 'encerrada' };
// Todas as contas, de todas as empresas conectadas, cada uma com o token que a enxerga (nunca sai daqui para a tela).
async function adAccountsTok(userId) {
  const res = await Promise.allSettled(social.adTokens(userId).map(async (token) => ((await graph('/me/adaccounts', { token, params: { fields: 'id,name,account_status,currency,amount_spent,business_name', limit: '100' } })).data || []).map((a) => ({ ...a, token }))));
  if (res.every((r) => r.status === 'rejected')) throw res[0].reason;
  const byId = new Map();
  for (const a of res.flatMap((r) => r.value || [])) if (!byId.has(a.id)) byId.set(a.id, a);
  return [...byId.values()];
}
async function adAccounts(userId) {
  return (await adAccountsTok(userId)).map((a) => ({ id: a.id, nome: a.name, situacao: ACT_STATUS[a.account_status] || String(a.account_status), moeda: a.currency, gasto_total: Number(a.amount_spent || 0) / 100, empresa: a.business_name || undefined }));
}
async function findAdAccount(userId, ref) {
  const list = (await adAccountsTok(userId)).map((a) => ({ id: a.id, nome: a.name, moeda: a.currency, token: a.token }));
  if (!list.length) throw new Error('Nenhuma conta de anúncio liberada para o app. No token, marque as contas de anúncio.');
  const s = String(ref || '').trim().toLowerCase();
  if (!s) { if (list.length === 1) return list[0]; throw new Error(`há ${list.length} contas de anúncio: diga qual em "conta_anuncio" (${list.map((a) => a.nome).join(', ')})`); }
  const hit = list.find((a) => a.id.toLowerCase() === s || a.id.toLowerCase() === 'act_' + s || a.nome.toLowerCase() === s);
  if (!hit) throw new Error(`não achei a conta de anúncio "${ref}" (${list.map((a) => a.nome).join(', ')})`);
  return hit;
}
const PRESETS = ['today', 'yesterday', 'last_7d', 'last_14d', 'last_30d', 'last_90d', 'this_month', 'last_month', 'maximum'];
const ACTION_LABEL = { link_click: 'cliques_no_link', landing_page_view: 'visitas_pagina', lead: 'leads', 'onsite_conversion.messaging_conversation_started_7d': 'conversas_iniciadas', purchase: 'compras', 'offsite_conversion.fb_pixel_purchase': 'compras_site', video_view: 'visualizacoes_video', post_engagement: 'engajamento', page_engagement: 'engajamento_pagina', 'onsite_conversion.post_save': 'salvamentos', like: 'curtidas_pagina', comment: 'comentarios' };
const actions = (list) => Object.fromEntries((list || []).filter((a) => ACTION_LABEL[a.action_type]).map((a) => [ACTION_LABEL[a.action_type], Number(a.value)]));
async function adInsights(userId, { conta_anuncio, nivel = 'campaign', periodo = 'last_30d', de, ate } = {}) {
  const act = await findAdAccount(userId, conta_anuncio);
  const token = act.token;
  const level = ['account', 'campaign', 'adset', 'ad'].includes(nivel) ? nivel : 'campaign';
  const params = { level, limit: '200', fields: 'campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,objective,spend,impressions,reach,frequency,clicks,inline_link_clicks,ctr,inline_link_click_ctr,cpc,cpm,actions,cost_per_action_type,purchase_roas' };
  if (de) params.time_range = JSON.stringify({ since: String(de).slice(0, 10), until: String(ate || new Date().toISOString()).slice(0, 10) });
  else params.date_preset = PRESETS.includes(periodo) ? periodo : 'last_30d';
  const r = await cached(`ads:${act.id}:${JSON.stringify(params)}`, 10 * 60000, () => graph(`/${act.id}/insights`, { token, params }));
  const rows = (r.data || []).map((x) => {
    const cost = Object.fromEntries((x.cost_per_action_type || []).filter((a) => ACTION_LABEL[a.action_type]).map((a) => [ACTION_LABEL[a.action_type], Number(a.value)]));
    return {
      campanha: x.campaign_name, campanha_id: x.campaign_id, conjunto: x.adset_name, conjunto_id: x.adset_id, anuncio: x.ad_name, anuncio_id: x.ad_id, objetivo: x.objective,
      gasto: Number(x.spend || 0), alcance: Number(x.reach || 0), impressoes: Number(x.impressions || 0), frequencia: Number(Number(x.frequency || 0).toFixed(2)),
      cliques: Number(x.clicks || 0), cliques_no_link: Number(x.inline_link_clicks || 0), ctr_pct: Number(Number(x.inline_link_click_ctr || x.ctr || 0).toFixed(2)),
      cpc: x.cpc ? Number(Number(x.cpc).toFixed(2)) : null, cpm: x.cpm ? Number(Number(x.cpm).toFixed(2)) : null,
      resultados: actions(x.actions), custo_por_resultado: cost, roas: x.purchase_roas?.[0] ? Number(x.purchase_roas[0].value) : undefined,
    };
  }).sort((a, b) => b.gasto - a.gasto);
  const total = rows.reduce((t, x) => ({ gasto: t.gasto + x.gasto, alcance: t.alcance + x.alcance, impressoes: t.impressoes + x.impressoes, cliques_no_link: t.cliques_no_link + x.cliques_no_link }), { gasto: 0, alcance: 0, impressoes: 0, cliques_no_link: 0 });
  return { conta_anuncio: act.nome, moeda: act.moeda, nivel: level, periodo: de ? `${de} a ${ate || 'hoje'}` : params.date_preset, total: { ...total, gasto: Math.round(total.gasto * 100) / 100 }, linhas: rows };
}
async function adCampaigns(userId, { conta_anuncio } = {}) {
  const act = await findAdAccount(userId, conta_anuncio);
  const token = act.token;
  const r = await graph(`/${act.id}/campaigns`, { token, params: { fields: 'id,name,status,effective_status,objective,daily_budget,lifetime_budget,start_time,stop_time,adsets.limit(50){daily_budget}', limit: '200' } });
  // Orçamento no conjunto (campanhas criadas pelo painel): soma o dos conjuntos.
  const doConjunto = (c) => (c.adsets?.data || []).reduce((s, a) => s + (Number(a.daily_budget) || 0), 0);
  return (r.data || []).map((c) => ({ id: c.id, nome: c.name, status: c.status, situacao: c.effective_status, objetivo: c.objective, orcamento_diario: c.daily_budget ? Number(c.daily_budget) / 100 : doConjunto(c) ? doConjunto(c) / 100 : null, orcamento_total: c.lifetime_budget ? Number(c.lifetime_budget) / 100 : null, inicio: c.start_time, fim: c.stop_time || null }));
}
// Saldo da conta (pré-paga mostra "Saldo disponível") e quanto falta para o limite de gastos.
async function adSaldo(userId, { conta_anuncio } = {}) {
  const act = await findAdAccount(userId, conta_anuncio);
  const a = await graph(`/${act.id}`, { token: act.token, params: { fields: 'currency,amount_spent,spend_cap,is_prepay_account,funding_source_details' } });
  const gasto = Number(a.amount_spent || 0) / 100;
  const limite = Number(a.spend_cap || 0) / 100;
  return { moeda: a.currency, pre_paga: !!a.is_prepay_account, saldo: a.funding_source_details?.display_string || null, gasto_total: gasto, limite_restante: limite ? Math.round((limite - gasto) * 100) / 100 : null };
}
// Pausar/ativar e mudar o orçamento diário de uma campanha, conjunto ou anúncio (mexe em dinheiro: só quando pedido).
async function adUpdate(userId, { id, status, orcamento_diario }) {
  const tokens = social.adTokens(userId);
  if (!/^\d+$/.test(String(id || ''))) throw new Error('Informe o id da campanha, do conjunto ou do anúncio');
  const params = {};
  if (status) { if (!['ACTIVE', 'PAUSED'].includes(status)) throw new Error('status: ACTIVE ou PAUSED'); params.status = status; }
  if (orcamento_diario != null) {
    const v = Number(orcamento_diario);
    if (!(v >= 1)) throw new Error('orçamento diário inválido');
    params.daily_budget = String(Math.round(v * 100));
  }
  if (!Object.keys(params).length) throw new Error('Nada para mudar: informe status e/ou orcamento_diario');
  // O token da empresa dona do anúncio é o que consegue ler o id.
  let token = tokens[0];
  if (tokens.length > 1) for (const t of tokens) { try { await graph(`/${id}`, { token: t, params: { fields: 'id' } }); token = t; break; } catch { /* de outra empresa */ } }
  await graph(`/${id}`, { method: 'POST', token, params });
  cache.clear();
  return { ok: true, id, ...params, daily_budget: undefined, orcamento_diario: orcamento_diario ?? undefined };
}

module.exports = { igPosts, igAccount, fbPosts, fbPage, posts, best, comments, profiles, publicProfile, replyComment, adAccounts, findAdAccount, adInsights, adCampaigns, adSaldo, adUpdate, PRESETS };
