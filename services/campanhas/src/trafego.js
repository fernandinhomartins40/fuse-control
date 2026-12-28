// Gestão de tráfego: central de vendas (eventos de cadastro e compra que os produtos mandam, repassados ao Meta pela
// API de Conversões) e criação de campanhas na Meta, sempre PAUSADAS e dentro do teto de orçamento diário do usuário.
const crypto = require('crypto');
const db = require('./db');
const social = require('./social');
const store = require('./store');
const insights = require('./insights');

const sql = db.raw;
sql.exec(`
  CREATE TABLE IF NOT EXISTS vendas_config (
    user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    pixel_id    TEXT,
    teto_diario REAL NOT NULL DEFAULT 50
  );
  -- Produto com pixel próprio (duas marcas nunca dividem o mesmo): os outros usam o pixel de vendas_config.
  CREATE TABLE IF NOT EXISTS vendas_pixels (
    user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    origem   TEXT NOT NULL,
    pixel_id TEXT NOT NULL,
    PRIMARY KEY (user_id, origem)
  );
  CREATE TABLE IF NOT EXISTS vendas_eventos (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    origem     TEXT NOT NULL,
    evento     TEXT NOT NULL,
    event_id   TEXT NOT NULL,
    cliente    TEXT,
    valor      REAL,
    moeda      TEXT,
    campanha   TEXT,
    criado_em  TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    meta_ok    INTEGER NOT NULL DEFAULT 0,
    meta_erro  TEXT,
    UNIQUE (user_id, event_id)
  );
  CREATE INDEX IF NOT EXISTS vendas_eventos_cliente ON vendas_eventos (user_id, cliente);
`);

sql.exec(`
  -- Quem divulga por link próprio e recebe comissão sobre as vendas dele.
  CREATE TABLE IF NOT EXISTS parceiros (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    codigo  TEXT NOT NULL, nome TEXT NOT NULL, cidade TEXT, email TEXT, telefone TEXT, link TEXT NOT NULL,
    percentual REAL NOT NULL DEFAULT 35,
    PRIMARY KEY (user_id, codigo)
  );
`);

// A Graph API recebe objetos (targeting, promoted_object, data...) como JSON no corpo.
const g = (path, { params = {}, ...o } = {}) =>
  social.graph(path, { ...o, params: Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)])) });

/* ---------- Ajustes ---------- */
function config(userId) {
  return sql.prepare('SELECT pixel_id, teto_diario FROM vendas_config WHERE user_id = ?').get(userId) || { pixel_id: null, teto_diario: 50 };
}
const normOrigem = (o) => String(o || '').trim().toLowerCase().slice(0, 60);
/** O pixel do produto (origem); sem um próprio, o geral. Produto marcado como "nenhum" (guardado vazio) nunca usa o geral. */
function pixelDe(userId, origem) {
  const proprio = sql.prepare('SELECT pixel_id FROM vendas_pixels WHERE user_id = ? AND origem = ?').get(userId, normOrigem(origem));
  return proprio ? proprio.pixel_id || null : config(userId).pixel_id;
}
/** Produto pelo site do link: https://www.apostilacerta.com/x -> "apostilacerta". */
const origemDoLink = (link) => { try { return new URL(link).hostname.toLowerCase().replace(/^www\./, '').split('.')[0]; } catch { return ''; } };
function configurar(userId, { pixel_id, teto_diario, origem } = {}) {
  const c = config(userId);
  const nenhum = !!normOrigem(origem) && pixel_id === 'nenhum';
  if (!nenhum && pixel_id !== undefined && pixel_id !== null && !/^\d+$/.test(String(pixel_id))) throw new Error('pixel_id: só números (veja pixels_anuncio)');
  // Com origem, o pixel vale só para aquele produto; o geral não muda.
  if (normOrigem(origem)) {
    if (pixel_id === undefined) throw new Error('Informe o pixel_id do produto');
    if (teto_diario !== undefined) throw new Error('O teto diário é geral: mude sem informar a origem');
    if (pixel_id) sql.prepare('INSERT INTO vendas_pixels (user_id, origem, pixel_id) VALUES (?, ?, ?) ON CONFLICT(user_id, origem) DO UPDATE SET pixel_id = excluded.pixel_id').run(userId, normOrigem(origem), nenhum ? '' : String(pixel_id));
    else sql.prepare('DELETE FROM vendas_pixels WHERE user_id = ? AND origem = ?').run(userId, normOrigem(origem));
    return { origem: normOrigem(origem), pixel_id: pixelDe(userId, origem) };
  }
  const teto = teto_diario === undefined ? c.teto_diario : Number(teto_diario);
  if (!(teto >= 1)) throw new Error('teto_diario inválido');
  const pixel = pixel_id === undefined ? c.pixel_id : pixel_id ? String(pixel_id) : null;
  sql.prepare('INSERT INTO vendas_config (user_id, pixel_id, teto_diario) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET pixel_id = excluded.pixel_id, teto_diario = excluded.teto_diario').run(userId, pixel, teto);
  return config(userId);
}
function confereTeto(userId, valor) {
  const { teto_diario } = config(userId);
  if (Number(valor) > teto_diario) throw new Error(`orçamento de ${valor}/dia passa do teto de ${teto_diario}/dia. O dono muda o teto em configurar_vendas.`);
}

/* ---------- Pixels (conjuntos de dados) ---------- */
async function pixels(userId, { conta_anuncio } = {}) {
  const act = await insights.findAdAccount(userId, conta_anuncio);
  const r = await g(`/${act.id}/adspixels`, { token: act.token, params: { fields: 'id,name,last_fired_time,creation_time,is_unavailable', limit: 50 } });
  const em_uso = config(userId).pixel_id;
  const produtos = sql.prepare('SELECT origem, pixel_id FROM vendas_pixels WHERE user_id = ?').all(userId);
  return (r.data || []).map((p) => ({ id: p.id, nome: p.name, ultimo_evento: p.last_fired_time || null, criado: p.creation_time, em_uso: p.id === em_uso, produtos: produtos.filter((x) => x.pixel_id === p.id).map((x) => x.origem) }));
}
async function criarPixel(userId, { conta_anuncio, nome }) {
  const act = await insights.findAdAccount(userId, conta_anuncio);
  if (!String(nome || '').trim()) throw new Error('Informe o nome do pixel');
  const name = String(nome).trim().slice(0, 100);
  try {
    const r = await g(`/${act.id}/adspixels`, { method: 'POST', token: act.token, params: { name } });
    return { id: r.id, nome: name };
  } catch (err) {
    if (!/#6200\b/.test(err.message)) throw err;
  }
  return pixelNoNegocio(act, name);
}

/**
 * A conta de anúncio só cria um pixel (erro 6200). Os outros nascem no portfólio dono da conta e são compartilhados com ela.
 * Pode repetir: o pixel de mesmo nome é reaproveitado, então uma falha no meio não deixa duplicado.
 */
async function pixelNoNegocio(act, name) {
  const { token } = act;
  const negocio = (await g(`/${act.id}`, { token, params: { fields: 'business' } })).business?.id;
  if (!negocio) throw new Error('a conta de anúncio não está num portfólio da Meta: não dá para criar outro pixel');
  const lista = await g(`/${negocio}/adspixels`, { token, params: { fields: 'id,name', limit: 100 } });
  const id = (lista.data || []).find((p) => p.name === name)?.id
    || (await g(`/${negocio}/adspixels`, { method: 'POST', token, params: { name } })).id;
  const etapa = async (oQue, fn) => { try { await fn(); } catch (err) { throw new Error(`o pixel ${id} existe no portfólio, mas não deu para ${oQue}: ${err.message}`); } };
  await etapa('dar acesso ao usuário do painel', async () => {
    const eu = await g('/me', { token, params: { fields: 'id' } });
    await g(`/${id}/assigned_users`, { method: 'POST', token, params: { user: eu.id, business: negocio, tasks: ['ADVERTISE', 'ANALYZE', 'EDIT'] } });
  });
  await etapa('compartilhar com a conta de anúncio', () => g(`/${id}/shared_accounts`, { method: 'POST', token, params: { account_id: act.id.replace('act_', ''), business: negocio } }));
  return { id, nome: name };
}

/* ---------- Eventos de venda ---------- */
const EVENTO = { cadastro: 'CompleteRegistration', compra: 'Purchase' };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const normEmail = (e) => String(e || '').trim().toLowerCase();
function normFone(f) {
  const d = String(f || '').replace(/\D/g, '');
  if (!d) return '';
  return d.length <= 11 ? '55' + d : d; // celular brasileiro sem o 55
}

// Um token que enxergue o pixel: o de cada empresa e o da conexão comum, na ordem.
async function comToken(userId, fn) {
  let erro;
  for (const token of social.adTokens(userId)) {
    try { return await fn(token); } catch (err) { erro = err; }
  }
  throw erro;
}

/**
 * Registra um evento (vindo do produto pela chave de API) e repassa ao Meta. Idempotente por event_id.
 * Campos: evento (cadastro|compra), event_id, origem, email, telefone, cliente_id, valor, moeda, url, ip, navegador, fbc, campanha.
 */
async function registrarEvento(userId, e = {}) {
  const evento = String(e.evento || '');
  // Comprou (ou pagou por fora: "parar", que não conta como venda): sai das campanhas do WhatsApp daquele produto.
  if (['compra', 'parar'].includes(evento) && e.telefone) store.stopForBuyer(userId, String(e.origem || 'site').trim(), normFone(e.telefone));
  if (evento === 'parar') return { ok: true };
  if (!EVENTO[evento]) throw new Error('evento: cadastro ou compra');
  const eventId = String(e.event_id || '').trim().slice(0, 120);
  if (!eventId) throw new Error('event_id obrigatório (o mesmo id não conta duas vezes)');
  const origem = String(e.origem || 'site').trim().slice(0, 60);
  const cliente = e.cliente_id ? sha(`${origem}:${e.cliente_id}`) : e.email ? sha(normEmail(e.email)) : null;
  const valor = e.valor == null ? null : Number(e.valor);
  if (evento === 'compra' && !(valor > 0)) throw new Error('valor da compra obrigatório');
  // A campanha da compra é a do cadastro do mesmo cliente, quando a compra não traz a sua.
  const campanha = String(e.campanha || '').trim().slice(0, 60)
    || (cliente && sql.prepare("SELECT campanha FROM vendas_eventos WHERE user_id = ? AND cliente = ? AND campanha IS NOT NULL ORDER BY id DESC LIMIT 1").get(userId, cliente)?.campanha) || null;

  const ins = sql.prepare('INSERT OR IGNORE INTO vendas_eventos (user_id, origem, evento, event_id, cliente, valor, moeda, campanha) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(userId, origem, evento, eventId, cliente, valor, valor == null ? null : String(e.moeda || 'BRL'), campanha);
  if (!ins.changes) return { ok: true, repetido: true };
  if (evento === 'compra') require('./avisos').daVenda({ origem, valor });

  const pixel_id = pixelDe(userId, origem);
  if (!pixel_id) {
    sql.prepare('UPDATE vendas_eventos SET meta_erro = ? WHERE id = ?').run('sem pixel configurado', ins.lastInsertRowid);
    return { ok: true, meta: 'sem pixel configurado (configurar_vendas)' };
  }
  const user_data = {
    em: e.email ? [sha(normEmail(e.email))] : undefined,
    ph: normFone(e.telefone) ? [sha(normFone(e.telefone))] : undefined,
    external_id: e.cliente_id ? [sha(String(e.cliente_id))] : undefined,
    client_ip_address: e.ip || undefined,
    client_user_agent: e.navegador || undefined,
    fbc: e.fbc || undefined,
  };
  const data = [{
    event_name: EVENTO[evento],
    event_time: Math.floor(Date.now() / 1000),
    event_id: eventId,
    action_source: 'website',
    event_source_url: e.url || undefined,
    user_data: JSON.parse(JSON.stringify(user_data)),
    custom_data: valor == null ? undefined : { value: valor, currency: String(e.moeda || 'BRL') },
  }];
  try {
    await comToken(userId, (token) => g(`/${pixel_id}/events`, { method: 'POST', token, params: { data } }));
    sql.prepare('UPDATE vendas_eventos SET meta_ok = 1 WHERE id = ?').run(ins.lastInsertRowid);
    return { ok: true, meta: 'enviado' };
  } catch (err) {
    sql.prepare('UPDATE vendas_eventos SET meta_erro = ? WHERE id = ?').run(String(err.message).slice(0, 300), ins.lastInsertRowid);
    return { ok: true, meta: `falhou: ${err.message}` };
  }
}

/** Resumo da central: cadastros, compras e receita por dia e por campanha (com o gasto da Meta e o custo por venda). */
async function resumo(userId, { dias = 30, origem, conta_anuncio } = {}) {
  const n = Math.min(Math.max(Number(dias) || 30, 1), 365);
  const where = `user_id = ? AND criado_em >= datetime('now', 'localtime', ?)${origem ? ' AND origem = ?' : ''}`;
  const args = [userId, `-${n} days`, ...(origem ? [origem] : [])];
  const tot = sql.prepare(`SELECT SUM(evento = 'cadastro') AS cadastros, SUM(evento = 'compra') AS compras, ROUND(SUM(CASE WHEN evento = 'compra' THEN valor ELSE 0 END), 2) AS receita, SUM(meta_ok = 0) AS nao_enviados_meta FROM vendas_eventos WHERE ${where}`).get(...args);
  const porDia = sql.prepare(`SELECT substr(criado_em, 1, 10) AS dia, SUM(evento = 'cadastro') AS cadastros, SUM(evento = 'compra') AS compras, ROUND(SUM(CASE WHEN evento = 'compra' THEN valor ELSE 0 END), 2) AS receita FROM vendas_eventos WHERE ${where} GROUP BY dia ORDER BY dia DESC`).all(...args);
  const porCampanha = sql.prepare(`SELECT COALESCE(campanha, 'sem campanha') AS campanha, SUM(evento = 'cadastro') AS cadastros, SUM(evento = 'compra') AS compras, ROUND(SUM(CASE WHEN evento = 'compra' THEN valor ELSE 0 END), 2) AS receita FROM vendas_eventos WHERE ${where} GROUP BY 1 ORDER BY compras DESC, cadastros DESC`).all(...args);
  const ultimoErro = sql.prepare(`SELECT meta_erro FROM vendas_eventos WHERE ${where} AND meta_ok = 0 AND meta_erro IS NOT NULL ORDER BY id DESC LIMIT 1`).get(...args)?.meta_erro;
  // Gasto por campanha na Meta (o link dos anúncios leva utm_campaign={{campaign.id}}).
  let gastos = {};
  try {
    const r = await insights.adInsights(userId, { conta_anuncio, nivel: 'campaign', de: new Date(Date.now() - n * 86400000).toISOString().slice(0, 10) });
    gastos = Object.fromEntries(r.linhas.map((l) => [l.campanha_id, { nome: l.campanha, gasto: l.gasto }]));
  } catch { /* sem anúncios conectados: o resumo sai sem gasto */ }
  const campanhas = porCampanha.map((c) => {
    const m = gastos[c.campanha];
    return { ...c, nome: m?.nome, gasto: m?.gasto, custo_por_cadastro: m && c.cadastros ? Math.round((m.gasto / c.cadastros) * 100) / 100 : undefined, custo_por_compra: m && c.compras ? Math.round((m.gasto / c.compras) * 100) / 100 : undefined };
  });
  return { dias: n, ...tot, pixel: pixelDe(userId, origem), ultimo_erro_meta: ultimoErro || undefined, por_campanha: campanhas, por_dia: porDia };
}

/* ---------- Campanhas ---------- */
// Parceiros: o código vai no link (utm_campaign), então cadastro e compra chegam com ele em `campanha`.
function parceiros(userId, { salvar, so_com_venda } = {}) {
  sql.transaction(() => {
    for (const p of salvar || []) {
      const codigo = String(p.codigo || '').trim();
      if (!/^p-[a-z0-9-]{2,50}$/.test(codigo)) throw new Error(`Código inválido: ${codigo} (use p-nome, em minúsculas)`);
      const url = new URL(p.link);
      if (url.searchParams.get('utm_campaign') !== codigo) throw new Error(`${codigo}: o link precisa ter utm_campaign=${codigo}`);
      const pct = p.percentual === undefined ? 35 : Number(p.percentual);
      if (!(pct > 0 && pct <= 90)) throw new Error('percentual entre 1 e 90');
      sql.prepare(`INSERT INTO parceiros (user_id, codigo, nome, cidade, email, telefone, link, percentual) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, codigo) DO UPDATE SET nome = excluded.nome, cidade = excluded.cidade, email = excluded.email, telefone = excluded.telefone, link = excluded.link, percentual = excluded.percentual`)
        .run(userId, codigo, String(p.nome).trim(), p.cidade || null, p.email || null, p.telefone || null, p.link, pct);
    }
  })();
  const r2 = (v) => Math.round(v * 100) / 100;
  const lista = sql.prepare(`SELECT p.*, COALESCE(SUM(e.evento = 'cadastro'), 0) AS cadastros, COALESCE(SUM(e.evento = 'compra'), 0) AS vendas,
      COALESCE(SUM(CASE WHEN e.evento = 'compra' THEN e.valor END), 0) AS receita,
      COALESCE(SUM(CASE WHEN e.evento = 'compra' AND e.criado_em <= datetime('now', 'localtime', '-7 days') THEN e.valor END), 0) AS fora_do_prazo
    FROM parceiros p LEFT JOIN vendas_eventos e ON e.user_id = p.user_id AND e.campanha = p.codigo WHERE p.user_id = ? GROUP BY p.codigo ORDER BY receita DESC, cadastros DESC, p.nome`).all(userId)
    .filter((p) => !so_com_venda || p.vendas)
    .map((p) => ({ codigo: p.codigo, nome: p.nome, cidade: p.cidade || undefined, email: p.email || undefined, telefone: p.telefone || undefined, link: p.link, percentual: p.percentual, cadastros: p.cadastros, vendas: p.vendas, receita: r2(p.receita),
      comissao: r2(p.receita * p.percentual / 100), comissao_liberada: r2(p.fora_do_prazo * p.percentual / 100) }));
  return { total: lista.length, comissao_total: r2(lista.reduce((a, p) => a + p.comissao, 0)), comissao_liberada: r2(lista.reduce((a, p) => a + p.comissao_liberada, 0)), parceiros: lista };
}

async function buscarCidade(userId, { cidade }) {
  if (!String(cidade || '').trim()) throw new Error('Informe a cidade');
  const r = await comToken(userId, (token) => g('/search', { token, params: { type: 'adgeolocation', location_types: ['city'], q: cidade, country_code: 'BR', limit: 10 } }));
  return (r.data || []).map((c) => ({ chave: c.key, cidade: c.name, estado: c.region, pais: c.country_code }));
}

async function videoPronto(id, token) {
  for (let i = 0; i < 60; i++) {
    const v = await g(`/${id}`, { token, params: { fields: 'status' } });
    const s = v.status?.video_status;
    if (s === 'ready') return;
    if (s === 'error') throw new Error('a Meta recusou o vídeo (formato ou tamanho)');
    await new Promise((r) => setTimeout(r, criarCampanha.espera));
  }
  throw new Error('o vídeo demorou demais para processar na Meta; tente de novo em alguns minutos');
}

const OBJETIVO = {
  cadastro: { meta: 'OUTCOME_LEADS', evento: 'COMPLETE_REGISTRATION' },
  venda: { meta: 'OUTCOME_SALES', evento: 'PURCHASE' },
  visita: { meta: 'OUTCOME_TRAFFIC' },
};
const CTA = { cadastrar: 'SIGN_UP', saiba_mais: 'LEARN_MORE', comprar: 'SHOP_NOW', assinar: 'SUBSCRIBE' };

/**
 * Cria campanha + conjunto + criativo + anúncio, tudo PAUSADO. Objetivo "cadastro" otimiza para CompleteRegistration;
 * "venda" para Purchase (precisa do pixel); "visita" para cliques no link (ex.: convite de grupo do WhatsApp, onde o pixel não conta). Se uma etapa falhar, apaga a campanha criada.
 */
async function criarCampanha(userId, a = {}) {
  const objetivo = a.objetivo || 'cadastro';
  if (!OBJETIVO[objetivo]) throw new Error(`objetivo: ${Object.keys(OBJETIVO).join(', ')}`);
  const orcamento = Number(a.orcamento_diario);
  if (!(orcamento >= 1)) throw new Error('orcamento_diario obrigatório (ex.: 30 = R$ 30/dia)');
  confereTeto(userId, orcamento);
  const pixel_id = pixelDe(userId, a.origem || origemDoLink(a.link));
  if (!pixel_id && OBJETIVO[objetivo].evento) throw new Error('Configure o pixel primeiro (pixels_anuncio -> configurar_vendas)');
  if (!String(a.nome || '').trim()) throw new Error('Informe o nome da campanha');
  if (!/^https:\/\//.test(String(a.link || ''))) throw new Error('link: endereço https da página de destino');
  if (!String(a.texto || '').trim()) throw new Error('Informe o texto do anúncio');
  const cidades = (a.cidades || []).map((c) => ({ key: String(c.chave), radius: Math.min(Math.max(Number(c.raio_km) || 25, 17), 80), distance_unit: 'kilometer' }));
  if (!cidades.length) throw new Error('Informe ao menos uma cidade (buscar_cidade_anuncio dá a chave)');
  const midia = a.midia;
  // Post já publicado no Instagram (como o Impulsionar): não cria post novo, o que app em desenvolvimento não pode.
  const postIg = String(a.post_instagram || '').trim();
  if (postIg && !/^\d+$/.test(postIg)) throw new Error('post_instagram: id numérico do post (metricas_posts)');
  if (!postIg && (!midia || !midia.id)) throw new Error('Informe a mídia (vídeo ou imagem da biblioteca) ou o post_instagram');
  const cta = CTA[a.botao || 'cadastrar'];
  if (!cta) throw new Error(`botao: ${Object.keys(CTA).join(', ')}`);

  const act = await insights.findAdAccount(userId, a.conta_anuncio);
  const token = act.token;
  const pagina = social.findAccount(userId, 'facebook', a.pagina);
  let instagram;
  try { instagram = social.findAccount(userId, 'instagram', a.instagram); } catch { instagram = null; }
  if (postIg && !instagram) throw new Error('post_instagram precisa da conta do Instagram (instagram: "@conta")');
  const nome = String(a.nome).trim().slice(0, 200);

  const campanha = await g(`/${act.id}/campaigns`, { method: 'POST', token, params: { name: nome, objective: OBJETIVO[objetivo].meta, status: 'PAUSED', special_ad_categories: [], is_adset_budget_sharing_enabled: false } });
  try {
    const conjunto = await g(`/${act.id}/adsets`, {
      method: 'POST', token, params: {
        name: nome, campaign_id: campanha.id, status: 'PAUSED', daily_budget: Math.round(orcamento * 100),
        billing_event: 'IMPRESSIONS', optimization_goal: OBJETIVO[objetivo].evento ? 'OFFSITE_CONVERSIONS' : 'LINK_CLICKS', bid_strategy: 'LOWEST_COST_WITHOUT_CAP', destination_type: 'WEBSITE',
        ...(OBJETIVO[objetivo].evento ? { promoted_object: { pixel_id, custom_event_type: OBJETIVO[objetivo].evento } } : {}),
        targeting: { geo_locations: { cities: cidades }, age_min: Math.max(Number(a.idade_min) || 18, 18), age_max: Math.min(Number(a.idade_max) || 65, 65), targeting_automation: { advantage_audience: 0 } },
      },
    });
    const texto = String(a.texto).slice(0, 2000);
    const titulo = String(a.titulo || '').slice(0, 255) || undefined;
    let spec;
    if (postIg) spec = null;
    else if (midia.kind === 'video') {
      const v = await g(`/${act.id}/advideos`, { method: 'POST', token, params: { file_url: social.publicUrl(userId, midia), name: midia.name } });
      await videoPronto(v.id, token);
      const th = await g(`/${v.id}/thumbnails`, { token, params: {} });
      const capa = (th.data || []).find((t) => t.is_preferred) || (th.data || [])[0];
      spec = { video_data: { video_id: v.id, image_url: capa?.uri, message: texto, title: titulo, call_to_action: { type: cta, value: { link: a.link } } } };
    } else {
      spec = { link_data: { link: a.link, message: texto, name: titulo, picture: social.publicUrl(userId, midia), call_to_action: { type: cta, value: { link: a.link } } } };
    }
    const url_tags = 'utm_source=meta&utm_medium=pago&utm_campaign={{campaign.id}}&utm_content={{ad.id}}';
    const criativo = await g(`/${act.id}/adcreatives`, {
      method: 'POST', token, params: postIg
        ? { name: nome, object_id: pagina.ext_id, instagram_user_id: instagram.ext_id, source_instagram_media_id: postIg, call_to_action: { type: cta, value: { link: a.link } }, url_tags }
        : { name: nome, object_story_spec: { page_id: pagina.ext_id, ...(instagram ? { instagram_user_id: instagram.ext_id } : {}), ...spec }, url_tags },
    });
    const anuncio = await g(`/${act.id}/ads`, { method: 'POST', token, params: { name: nome, adset_id: conjunto.id, creative: { creative_id: criativo.id }, status: 'PAUSED' } });
    return {
      situacao: 'PAUSADA: nada foi gasto. Mostre o resumo ao dono e só ative (ativar_campanha_anuncio) depois do ok dele.',
      campanha_id: campanha.id, conjunto_id: conjunto.id, anuncio_id: anuncio.id,
      objetivo, pixel_id: OBJETIVO[objetivo].evento ? pixel_id : undefined, orcamento_diario: orcamento, cidades: a.cidades, pagina: pagina.name, instagram: instagram ? '@' + instagram.username : null, link: a.link,
      gerenciador: `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${act.id.replace('act_', '')}&selected_campaign_ids=${campanha.id}`,
    };
  } catch (err) {
    await g(`/${campanha.id}`, { method: 'DELETE', token }).catch(() => {});
    throw new Error(`não deu para criar a campanha (nada ficou na conta): ${err.message}`);
  }
}
criarCampanha.espera = 5000;

/** Ativa (ou pausa) a campanha com os conjuntos e anúncios dela. Mexe em dinheiro: só com o ok do dono. */
async function statusCampanha(userId, { id, status = 'ACTIVE', ate }) {
  if (!/^\d+$/.test(String(id || ''))) throw new Error('Informe o id da campanha');
  if (!['ACTIVE', 'PAUSED'].includes(status)) throw new Error('status: ACTIVE ou PAUSED');
  // "AAAA-MM-DD HH:MM" de Brasília: no fim, a Meta para de gastar sozinha.
  const fim = ate && /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(ate) ? new Date(`${ate.replace(' ', 'T')}:00-03:00`) : null;
  if (ate && !(fim > new Date())) throw new Error('ate: data futura no formato "AAAA-MM-DD HH:MM"');
  return comToken(userId, async (token) => {
    const c = await g(`/${id}`, { token, params: { fields: 'id,name,daily_budget' } });
    const conjuntos = (await g(`/${id}/adsets`, { token, params: { fields: 'id,daily_budget', limit: 100 } })).data || [];
    if (status === 'ACTIVE') for (const s of conjuntos) if (s.daily_budget) confereTeto(userId, Number(s.daily_budget) / 100);
    if (fim) for (const s of conjuntos) await g(`/${s.id}`, { method: 'POST', token, params: { end_time: Math.floor(fim / 1000) } });
    const anuncios = (await g(`/${id}/ads`, { token, params: { fields: 'id', limit: 200 } })).data || [];
    // Ao ativar, de baixo para cima (anúncio, conjunto, campanha); ao pausar, a campanha primeiro.
    const ordem = status === 'ACTIVE' ? [...anuncios, ...conjuntos, c] : [c, ...conjuntos, ...anuncios];
    for (const x of ordem) await g(`/${x.id}`, { method: 'POST', token, params: { status } });
    return { ok: true, campanha: c.name, status, ate, conjuntos: conjuntos.length, anuncios: anuncios.length };
  });
}

module.exports = { parceiros, config, configurar, pixelDe, confereTeto, pixels, criarPixel, registrarEvento, resumo, buscarCidade, criarCampanha, statusCampanha, normFone };
