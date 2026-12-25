// Testes da central de vendas e da criação de campanhas (src/trafego.js) com a Graph API da Meta falsa. Nada sai para a internet.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'trafego-teste-'));
const db = require('../src/db');
const social = require('../src/social');
const insights = require('../src/insights');
const trafego = require('../src/trafego');

const uid = db.raw.prepare("INSERT INTO users (email, name) VALUES ('dono@teste.com', 'Dono')").run().lastInsertRowid;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

let chamadas;
let resposta; // (path, method, params) => objeto ou erro
social.graph = async (p, { method = 'GET', params = {} } = {}) => {
  chamadas.push({ p, method, params });
  const r = resposta(p, method, params);
  if (r instanceof Error) throw r;
  return r;
};
social.adTokens = () => ['tok'];
social.findAccount = (u, rede) => (rede === 'facebook' ? { ext_id: '111', name: 'Fuse Aprova' } : { ext_id: '222', username: 'fuseaprova' });
social.publicUrl = () => 'https://painel.teste/pub/m/x/video.mp4';
insights.findAdAccount = async () => ({ id: 'act_9', nome: '9', token: 'tok' });
insights.adInsights = async () => ({ linhas: [{ campanha_id: '500', campanha: 'Natal', gasto: 40 }] });
trafego.criarCampanha.espera = 0;

beforeEach(() => {
  chamadas = [];
  resposta = () => ({ id: String(500 + chamadas.length) });
  db.raw.prepare('DELETE FROM vendas_eventos').run();
  db.raw.prepare('DELETE FROM vendas_config').run();
  db.raw.prepare('DELETE FROM vendas_pixels').run();
});

test('evento sem pixel fica guardado e não vai à Meta', async () => {
  const r = await trafego.registrarEvento(uid, { evento: 'cadastro', event_id: 'c1', origem: 'fuseaprova', email: 'A@x.com' });
  assert.equal(r.meta, 'sem pixel configurado (configurar_vendas)');
  assert.equal(chamadas.length, 0);
});

test('compra vai à Meta com dados criptografados, uma vez só, e herda a campanha do cadastro', async () => {
  trafego.configurar(uid, { pixel_id: '777' });
  await trafego.registrarEvento(uid, { evento: 'cadastro', event_id: 'c1', origem: 'fuseaprova', cliente_id: 'u1', email: ' Ana@X.com ', campanha: '500', fbc: 'fb.1.2.abc' });
  const r = await trafego.registrarEvento(uid, { evento: 'compra', event_id: 'p1', origem: 'fuseaprova', cliente_id: 'u1', email: 'ana@x.com', telefone: '(42) 99999-1111', valor: 197 });
  assert.equal(r.meta, 'enviado');
  const envio = chamadas.at(-1);
  assert.equal(envio.p, '/777/events');
  const [ev] = JSON.parse(envio.params.data);
  assert.equal(ev.event_name, 'Purchase');
  assert.equal(ev.event_id, 'p1');
  assert.deepEqual(ev.user_data.em, [sha('ana@x.com')]);
  assert.deepEqual(ev.user_data.ph, [sha('5542999991111')]);
  assert.deepEqual(ev.custom_data, { value: 197, currency: 'BRL' });
  assert.ok(!JSON.stringify(ev).includes('ana@x.com'));
  assert.deepEqual(await trafego.registrarEvento(uid, { evento: 'compra', event_id: 'p1', cliente_id: 'u1', valor: 197, origem: 'fuseaprova' }), { ok: true, repetido: true });
  const res = await trafego.resumo(uid, {});
  assert.equal(res.compras, 1);
  assert.equal(res.receita, 197);
  assert.equal(res.por_campanha[0].campanha, '500');
  assert.equal(res.por_campanha[0].custo_por_compra, 40);
});

test('cada produto usa o seu pixel, nos eventos e nas campanhas', async () => {
  trafego.configurar(uid, { pixel_id: '777' });
  assert.deepEqual(trafego.configurar(uid, { origem: 'apostilacerta', pixel_id: '888' }), { origem: 'apostilacerta', pixel_id: '888' });
  assert.equal(trafego.config(uid).pixel_id, '777');
  await trafego.registrarEvento(uid, { evento: 'cadastro', event_id: 'a1', origem: 'apostilacerta', cliente_id: 'u9' });
  assert.equal(chamadas.at(-1).p, '/888/events');
  await trafego.registrarEvento(uid, { evento: 'cadastro', event_id: 'f1', origem: 'fuseaprova', cliente_id: 'u9' });
  assert.equal(chamadas.at(-1).p, '/777/events');
  const pixelDaCampanha = async (link) => {
    chamadas = [];
    await trafego.criarCampanha(uid, { ...base, link, midia: null, post_instagram: '18000111' });
    return JSON.parse(chamadas.find((c) => c.p === '/act_9/adsets').params.promoted_object).pixel_id;
  };
  assert.equal(await pixelDaCampanha('https://apostilacerta.com/cadastro'), '888');
  assert.equal(await pixelDaCampanha('https://www.fuseaprova.com.br/'), '777');
  // Produto à espera do pixel: guarda o evento e nunca usa o pixel da outra marca.
  assert.deepEqual(trafego.configurar(uid, { origem: 'apostilacerta', pixel_id: 'nenhum' }), { origem: 'apostilacerta', pixel_id: null });
  chamadas = [];
  assert.match((await trafego.registrarEvento(uid, { evento: 'cadastro', event_id: 'a2', origem: 'apostilacerta' })).meta, /sem pixel/);
  await assert.rejects(pixelDaCampanha('https://apostilacerta.com/'), /Configure o pixel/);
  assert.equal(chamadas.length, 0);
  assert.throws(() => trafego.configurar(uid, { pixel_id: 'nenhum' }), /só números/);
  assert.throws(() => trafego.configurar(uid, { origem: 'apostilacerta' }), /pixel_id/);
  assert.throws(() => trafego.configurar(uid, { origem: 'apostilacerta', pixel_id: '888', teto_diario: 90 }), /teto/);
});

test('segundo pixel nasce no portfólio e é compartilhado com a conta; repetir não duplica', async () => {
  let existentes = [];
  resposta = (p, method) => {
    if (p === '/act_9/adspixels') return new Error('(#6200) A pixel already exists for this account');
    if (p === '/act_9') return { business: { id: '70' } };
    if (p === '/me') return { id: '80' };
    if (p === '/70/adspixels') return method === 'POST' ? { id: '888' } : { data: existentes };
    return { success: true };
  };
  assert.deepEqual(await trafego.criarPixel(uid, { nome: 'Apostila' }), { id: '888', nome: 'Apostila' });
  assert.deepEqual(chamadas.find((c) => c.p === '/888/shared_accounts').params, { account_id: '9', business: '70' });
  assert.equal(chamadas.find((c) => c.p === '/888/assigned_users').params.user, '80');
  existentes = [{ id: '888', name: 'Apostila' }];
  chamadas = [];
  assert.equal((await trafego.criarPixel(uid, { nome: 'Apostila' })).id, '888');
  assert.ok(!chamadas.some((c) => c.p === '/70/adspixels' && c.method === 'POST'));
  resposta = () => new Error('(#200) sem permissão');
  await assert.rejects(trafego.criarPixel(uid, { nome: 'X' }), /#200/);
});

test('evento inválido é recusado', async () => {
  await assert.rejects(trafego.registrarEvento(uid, { evento: 'visita', event_id: 'x' }), /cadastro ou compra/);
  await assert.rejects(trafego.registrarEvento(uid, { evento: 'compra', event_id: 'x' }), /valor/);
  await assert.rejects(trafego.registrarEvento(uid, { evento: 'cadastro' }), /event_id/);
});

const base = { nome: 'Natal v90', orcamento_diario: 30, midia: { id: 1, kind: 'video', name: 'v90.mp4' }, texto: 'Curso preparatório', link: 'https://www.fuseaprova.com.br/', cidades: [{ chave: '123', raio_km: 30 }] };

test('campanha acima do teto é recusada antes de chamar a Meta', async () => {
  trafego.configurar(uid, { pixel_id: '777' });
  await assert.rejects(trafego.criarCampanha(uid, { ...base, orcamento_diario: 51 }), /teto de 50/);
  assert.equal(chamadas.length, 0);
});

test('campanha nasce pausada, com o pixel e o vídeo, otimizando para cadastro', async () => {
  trafego.configurar(uid, { pixel_id: '777' });
  resposta = (p, method) => {
    if (p.endsWith('/thumbnails')) return { data: [{ uri: 'https://capa', is_preferred: true }] };
    if (method === 'GET') return { status: { video_status: 'ready' } };
    return { id: String(500 + chamadas.length) };
  };
  const r = await trafego.criarCampanha(uid, base);
  const posts = chamadas.filter((c) => c.method === 'POST');
  assert.deepEqual(posts.map((c) => c.p), ['/act_9/campaigns', '/act_9/adsets', '/act_9/advideos', '/act_9/adcreatives', '/act_9/ads']);
  for (const c of posts.filter((x) => x.params.status)) assert.equal(c.params.status, 'PAUSED');
  const conjunto = posts[1].params;
  assert.equal(conjunto.daily_budget, '3000');
  assert.deepEqual(JSON.parse(conjunto.promoted_object), { pixel_id: '777', custom_event_type: 'COMPLETE_REGISTRATION' });
  assert.equal(JSON.parse(conjunto.targeting).geo_locations.cities[0].radius, 30);
  assert.match(posts[3].params.url_tags, /utm_campaign=\{\{campaign.id\}\}/);
  assert.equal(JSON.parse(posts[3].params.object_story_spec).instagram_user_id, '222');
  assert.equal(r.campanha_id, '501');
  assert.match(r.situacao, /PAUSADA/);
});

test('com post_instagram anuncia o Reels já publicado, sem subir vídeo nem criar post', async () => {
  trafego.configurar(uid, { pixel_id: '777' });
  await trafego.criarCampanha(uid, { ...base, midia: null, post_instagram: '18000111' });
  const posts = chamadas.filter((c) => c.method === 'POST');
  assert.deepEqual(posts.map((c) => c.p), ['/act_9/campaigns', '/act_9/adsets', '/act_9/adcreatives', '/act_9/ads']);
  const cr = posts[2].params;
  assert.equal(cr.source_instagram_media_id, '18000111');
  assert.equal(cr.instagram_user_id, '222');
  assert.equal(cr.object_id, '111');
  assert.equal(cr.object_story_spec, undefined);
  assert.equal(JSON.parse(cr.call_to_action).value.link, base.link);
  await assert.rejects(trafego.criarCampanha(uid, { ...base, midia: null, post_instagram: 'abc' }), /id numérico/);
});

test('se uma etapa falha, a campanha criada é apagada', async () => {
  trafego.configurar(uid, { pixel_id: '777' });
  resposta = (p, method) => (p.endsWith('/adsets') ? new Error('público inválido') : { id: '900' });
  await assert.rejects(trafego.criarCampanha(uid, base), /nada ficou na conta\): público inválido/);
  assert.deepEqual(chamadas.at(-1), { p: '/900', method: 'DELETE', params: {} });
});

test('ativar respeita o teto e ativa de baixo para cima', async () => {
  trafego.configurar(uid, { teto_diario: 50 });
  resposta = (p, method) => {
    if (method === 'POST') return { success: true };
    if (p.endsWith('/adsets')) return { data: [{ id: '2', daily_budget: '3000' }] };
    if (p.endsWith('/ads')) return { data: [{ id: '3' }] };
    return { id: '1', name: 'Natal' };
  };
  const r = await trafego.statusCampanha(uid, { id: '1' });
  assert.equal(r.status, 'ACTIVE');
  assert.deepEqual(chamadas.filter((c) => c.method === 'POST').map((c) => c.p), ['/3', '/2', '/1']);
  trafego.configurar(uid, { teto_diario: 20 });
  await assert.rejects(trafego.statusCampanha(uid, { id: '1' }), /teto de 20/);
});

test('ativar com data de fim põe o fim nos conjuntos antes de ligar', async () => {
  resposta = (p, method) => (method === 'POST' ? { success: true } : p.endsWith('/adsets') ? { data: [{ id: '2' }] } : p.endsWith('/ads') ? { data: [{ id: '3' }] } : { id: '1', name: 'Natal' });
  await trafego.statusCampanha(uid, { id: '1', ate: '2099-12-26 12:00' });
  const posts = chamadas.filter((c) => c.method === 'POST');
  assert.deepEqual(posts.map((c) => c.p), ['/2', '/3', '/2', '/1']);
  assert.equal(Number(posts[0].params.end_time), Date.parse('2099-12-26T15:00:00Z') / 1000);
  chamadas = [];
  await assert.rejects(trafego.statusCampanha(uid, { id: '1', ate: '2020-01-01 12:00' }), /data futura/);
  assert.equal(chamadas.length, 0);
});

test('objetivo visita busca cliques no link e dispensa o pixel', async () => {
  resposta = (p, method) => (p.endsWith('/thumbnails') ? { data: [{ uri: 'https://capa' }] } : method === 'GET' ? { status: { video_status: 'ready' } } : { id: '9' });
  await trafego.criarCampanha(uid, { ...base, objetivo: 'visita', botao: 'saiba_mais', link: 'https://chat.whatsapp.com/x' });
  const [campanha, conjunto] = chamadas.filter((c) => c.method === 'POST').map((c) => c.params);
  assert.equal(campanha.objective, 'OUTCOME_TRAFFIC');
  assert.equal(conjunto.optimization_goal, 'LINK_CLICKS');
  assert.equal(conjunto.promoted_object, undefined);
});
