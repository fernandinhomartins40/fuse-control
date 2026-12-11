// Fusai: o site é a vitrine; a administração (IAs, chaves, créditos, modelos, clientes, pagamentos e preços) fica aqui.
const connector = require('../connector');
const ai = require('../ai');

const TABS = [['', 'IAs e créditos'], ['/modelos', 'Modelos e preços'], ['/clientes', 'Clientes'], ['/pagamentos', 'Pagamentos'], ['/uso', 'Uso'], ['/ajustes', 'Pacotes e ajustes']];
const LEVEL = { ok: ['ok', 'Tranquilo'], warning: ['warning', 'Comprar logo'], critical: ['critical', 'Precisa de você'], unknown: ['', 'Informe o saldo'] };
const PAY = { PENDING: ['warning', 'Esperando'], CONFIRMED: ['ok', 'Pago'], RECEIVED: ['ok', 'Pago'], EXPIRED: ['', 'Venceu'], REFUNDED: ['', 'Devolvido'], FAILED: ['critical', 'Falhou'], CANCELED: ['', 'Cancelado'] };
const USAGE = { SUCCESS: ['ok', 'Certo'], UPSTREAM_ERROR: ['critical', 'Erro da IA'], CLIENT_ERROR: ['warning', 'Erro do cliente'], INSUFFICIENT_FUNDS: ['warning', 'Sem saldo'], RATE_LIMITED: ['warning', 'Limite atingido'] };
const LEDGER = { PURCHASE: 'Compra', USAGE: 'Uso', REFUND: 'Devolução', ADJUSTMENT: 'Ajuste', BONUS: 'Bônus', EXPIRATION: 'Vencimento', TRANSFER_OUT: 'Transferência enviada', TRANSFER_IN: 'Transferência recebida' };

const money = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const micros = (v) => money(Number(v || 0) / 1e6);
const cents = (v) => money(Number(v || 0) / 100);
const num = (v) => Number(v || 0).toLocaleString('pt-BR');
const id = encodeURIComponent;

// "1.234,56", "12,5" ou "12.5" -> número; null se vazio ou inválido. Aceita sinal de menos.
function parseNum(v) {
  const s = String(v ?? '').trim().replace(/\s|R\$|US\$/g, '');
  if (!/^-?[\d.,]+$/.test(s)) return null;
  const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
  return Number.isFinite(n) ? n : null;
}
const need = (v, label) => {
  const n = parseNum(v);
  if (n === null) throw new Error(`Confira o campo "${label}".`);
  return n;
};
// Reais digitados -> micro-reais (texto inteiro), como a Fusai guarda.
const toMicros = (v, label) => String(Math.round(need(v, label) * 100) * 10_000);
const real = (v, div) => (Number(v || 0) / div).toFixed(2).replace('.', ',');
const dec = (v) => (String(v ?? '').trim() ? String(v).trim().replace(',', '.') : null);
const readKey = (v) => {
  const key = String(v || '').trim();
  if (!/^[\x21-\x7e]{8,512}$/.test(key)) throw new Error('Isso não parece uma chave. Copie o código inteiro e cole de novo.');
  return key;
};

// Pergunta à própria IA se a chave vale. A lista de modelos da OpenRouter é pública, por isso lá o teste é outro.
async function testKey(name, baseUrl, key) {
  const path = new URL(baseUrl).hostname === 'openrouter.ai' ? '/key' : '/models';
  const r = await fetch(baseUrl.replace(/\/+$/, '') + path, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!r || r.status >= 500) throw new Error(`A ${name} não respondeu ao teste. Nada mudou; tente de novo em instantes.`);
  if ([400, 401, 403].includes(r.status)) throw new Error(`A ${name} recusou essa chave. Confira se copiou inteira.`);
}

module.exports = (app, ctx) => {
  const { db, apps, views, requireLogin, form, audit } = ctx;
  const { esc, icon, plural, fmtDate } = views;
  const fusai = apps.find((a) => a.id === 'fusai');
  const linked = () => Boolean(fusai) && connector.appsWithConnector([fusai]).length > 0;
  const api = (method, path, body, timeout) => connector.call(fusai, method, `/internal/admin${path}`, body, timeout);
  const log = (action, target, detail) => audit({ action, appId: 'fusai', target, detail });
  const refresh = () => ai.refresh(db, fusai);
  const refreshSoon = () => { refresh().catch((e) => console.error('créditos das IAs:', e.message)); };

  // Recado mostrado uma vez depois de salvar. shortcut: um só, em memória; basta para um único admin.
  let flash = null;
  const render = (res, tab, body, { title = 'Fusai', sub = 'O site é a vitrine. Aqui você administra as IAs, os preços e os clientes.', back = '' } = {}) => {
    const msg = flash ? `<p class="notice ${flash.bad ? 'critical' : 'ok'}" role="${flash.bad ? 'alert' : 'status'}">${esc(flash.text)}</p>` : '';
    flash = null;
    res.send(views.page('Fusai, Fuse Control', `${views.header('/fusai')}<main>${back}
<div class="head"><div><h1>${title}</h1><p>${sub}</p></div><a class="btn ghost" href="https://fusai.com.br" target="_blank" rel="noopener">${icon('external-link')}Abrir o site</a></div>
<nav class="chips tabs" aria-label="Fusai">${TABS.map(([p, l]) => `<a class="pill" href="/fusai${p}"${p === tab ? ' aria-current="true"' : ''}>${l}</a>`).join('')}</nav>${msg}${body}</main>`));
  };
  const problem = (ico, title, text) => `<div class="card calm"><span class="sign">${icon(ico)}</span><div><h3>${title}</h3><p class="muted">${text}</p></div></div>`;

  // Tela: busca os dados na Fusai e mostra o motivo se ela não responder.
  const get = (path, tab, fn) => app.get(`/fusai${path}`, requireLogin, async (req, res) => {
    if (!linked()) return render(res, tab, problem('plug', 'Fusai ainda não ligada ao painel', 'Falta publicar a ligação do lado da Fusai. Assim que ela sair, esta tela se preenche sozinha.'));
    try { await fn(req, res); } catch (e) {
      if (e.status === undefined) console.error('fusai:', e);
      render(res.status(e.status === 404 ? 404 : 502), tab, problem('triangle-alert', 'A Fusai não respondeu', `${esc(e.status === undefined ? 'Erro ao montar a tela' : e.message)}. Atualize a página em instantes.`));
    }
  });
  // Ação: executa, guarda o recado e volta para `to(req)`.
  const post = (path, to, fn) => app.post(`/fusai${path}`, requireLogin, form, async (req, res) => {
    let dest = to(req);
    try { const r = await fn(req); flash = { text: r?.text || 'Salvo.' }; dest = r?.to || dest; } catch (e) { flash = { bad: true, text: e.message }; }
    res.redirect(303, dest);
  });

  const back = (href, label) => `<a class="back" href="${href}">${icon('arrow-left')}${label}</a>`;
  const more = (path, q, cursor) => (cursor ? `<p style="margin-top:14px"><a class="btn ghost small" href="/fusai${path}?${esc(new URLSearchParams({ ...q, cursor }))}">Ver mais antigos</a></p>` : '');
  const field = (label, name, value = '', attrs = '') => `<label>${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;
  const check = (label, name, on) => `<label class="check"><input type="checkbox" name="${name}" value="1"${on ? ' checked' : ''}> ${label}</label>`;
  const stat = (label, value, cls = '') => `<div class="card"><span>${label}</span><b class="${cls}">${value}</b></div>`;
  const pill = ([cls, label] = ['', '?']) => `<span class="pill ${cls}">${label}</span>`;
  const section = (title, body, side = '') => `<section><div class="sec-head"><h2>${title}</h2>${side}</div>${body}</section>`;
  const table = (heads, rows) => `<div class="table"><table class="stack"><tr>${heads.map((h) => `<th>${h}</th>`).join('')}</tr>${rows.join('')}</table></div>`;
  const keyInput = (idAttr) => `<input id="${idAttr}" name="apiKey" type="password" autocomplete="off" spellcheck="false" maxlength="512" placeholder="Cole a chave aqui" required>`;

  // ---------- IAs e créditos ----------
  const creditCard = (p) => {
    const lasts = p.days === null ? (p.balanceUsd === null ? '—' : 'sem gasto recente') : p.days > 365 ? 'mais de 1 ano' : p.days < 1 ? 'menos de 1 dia' : plural(p.days, 'dia', 'dias');
    const url = `/fusai/ias/${esc(id(p.id))}`;
    return `<div class="card key"><div class="sec-head"><h2>${esc(p.name)}</h2>${pill(LEVEL[p.level])}</div>
${p.msg ? `<p class="${p.level}">${esc(p.msg[0].toUpperCase() + p.msg.slice(1))}.</p>` : ''}
<div><p class="kv"><span>Crédito na sua conta</span><b>${p.balanceUsd === null ? 'não sei' : `${ai.usd(p.balanceUsd)}${p.source === 'manual' ? ' (estimado)' : ''}`}</b></p>
<p class="kv"><span>Gasto por dia</span><b>${ai.usd(p.daily)}</b></p>
<p class="kv"><span>Ainda dura</span><b>${lasts}</b></p>
<p class="kv"><span>Gasto em 30 dias</span><b>${ai.usd(p.spentUsd.d30)}</b></p></div>
${p.balanceError ? `<p class="muted">O saldo não pôde ser lido agora: ${esc(p.balanceError)}.</p>` : ''}
<div class="chips">${p.topupUrl ? `<a class="btn small${p.msg ? '' : ' ghost'}" href="${esc(p.topupUrl)}" target="_blank" rel="noopener">Comprar crédito${icon('external-link')}</a>` : ''}<a class="btn ghost small" href="${url}">Chave e modelos</a></div>
<details${p.level === 'unknown' ? ' open' : ''}><summary>${p.source === 'api' ? 'Quando avisar' : 'Informar saldo'}</summary>
${p.source === 'api' ? '' : '<p class="muted" style="margin-top:8px">Esta IA não mostra o saldo para o painel. Digite quanto tem lá agora: o painel desconta o que a Fusai gastar. Repita quando comprar mais.</p>'}
<form class="fields" style="margin-top:10px" method="post" action="${url}/saldo">${p.source === 'api' ? '' : field('Saldo agora (US$)', 'amount', '', 'inputmode="decimal" placeholder="ex.: 20,00"')}${field('Avisar abaixo de (US$)', 'low', String(p.low).replace('.', ','), 'inputmode="decimal" required')}<button>Salvar</button></form></details></div>`;
  };

  get('', '', async (req, res) => {
    let note = '';
    try { await refresh(); } catch (e) { note = `<p class="notice" role="status">Não consegui atualizar agora (${esc(e.message)}). Abaixo estão os últimos números.</p>`; }
    const dash = await api('GET', '/dashboard?days=30');
    const list = ai.all(db);
    const rank = { critical: 0, warning: 1, unknown: 2, ok: 3 };
    const on = list.filter((p) => p.using).sort((a, b) => rank[a.level] - rank[b.level]);
    const off = list.filter((p) => !p.using);
    const owed = Number(dash.liability.organizationsMicros) + Number(dash.liability.endUsersMicros);
    const withKey = new Set(list.filter((p) => p.hasKey).map((p) => p.slug));
    render(res, '', `${note}
<div class="stats">${stat('Recebido em 30 dias', cents(dash.totals.receivedCents))}${stat('Custo das IAs em 30 dias', micros(dash.totals.costMicros))}${stat('Crédito que clientes ainda vão usar', micros(owed))}${stat('IAs que precisam de você', on.filter((p) => p.msg).length, on.some((p) => p.level === 'critical') ? 'critical' : '')}</div>
${section('Seu crédito em cada IA', on.length ? `<div class="grid keys">${on.map(creditCard).join('')}</div>` : '<p class="muted">Nenhuma IA ligada ainda. Adicione a primeira abaixo.</p>', '<span>conferido a cada 15 minutos</span>')}
${section('Adicionar uma IA', `<form class="card key" method="post" action="/fusai/ias"><p>Escolha a IA e cole a chave. O painel testa e liga na Fusai; depois é só escolher os modelos que quer vender.</p>
<div class="fields"><label>IA<select name="preset" required>${ai.PRESETS.map((p) => `<option value="${p.slug}">${esc(p.name)}${withKey.has(p.slug) ? ' (trocar chave)' : ''}</option>`).join('')}<option value="outra">Outra (preencha abaixo)</option></select></label><label class="wide" for="nk">Chave${keyInput('nk')}</label><button>Testar e ligar</button></div>
<details><summary>Onde pego a chave?</summary><div class="chips" style="margin-top:10px">${ai.PRESETS.map((p) => `<a class="pill" href="${esc(p.keyUrl)}" target="_blank" rel="noopener">${esc(p.name)}</a>`).join('')}</div></details>
<details><summary>A IA não está na lista</summary><p class="muted" style="margin-top:8px">Funciona com qualquer IA compatível com a OpenAI. O endereço está na documentação dela.</p><div class="fields" style="margin-top:8px">${field('Nome', 'name', '', 'maxlength="60"')}<label class="wide">Endereço da API<input name="baseUrl" type="url" placeholder="https://api.exemplo.com/v1"></label></div></details></form>`)}
${off.length ? `<section><details class="fold"><summary>${plural(off.length, 'IA desligada', 'IAs desligadas')}</summary><div class="chips">${off.map((p) => `<a class="pill" href="/fusai/ias/${esc(id(p.id))}">${esc(p.name)}${p.hasKey ? '' : ' (sem chave)'}</a>`).join('')}</div></details></section>` : ''}`);
  });

  const keyOn = (p) => {
    log('fusai.ia.chave', p.name);
    refreshSoon();
    return { text: `${p.name} ligada. Agora escolha os modelos que quer vender.`, to: `/fusai/ias/${id(p.id)}` };
  };
  post('/ias', () => '/fusai', async (req) => {
    const apiKey = readKey(req.body.apiKey);
    const preset = ai.PRESETS.find((p) => p.slug === req.body.preset);
    const name = preset?.name || String(req.body.name || '').trim();
    const baseUrl = preset?.baseUrl || String(req.body.baseUrl || '').trim();
    if (!URL.canParse(baseUrl) || !baseUrl.startsWith('https://') || name.length < 2) throw new Error('Para uma IA fora da lista, preencha o nome e o endereço da API (começa com https://).');
    const slug = preset?.slug || name.normalize('NFD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 31);
    const old = (await api('GET', '/providers')).providers.find((p) => p.slug === slug);
    if (old && !preset) throw new Error('Já existe uma IA com esse nome. Abra ela na lista para trocar a chave.');
    await testKey(name, old?.baseUrl || baseUrl, apiKey);
    return keyOn(old ? await api('PATCH', `/providers/${id(old.id)}`, { apiKey, status: 'ACTIVE' }) : await api('POST', '/providers', { slug, name, baseUrl, apiKey, status: 'ACTIVE' }));
  });

  post('/ias/:id/saldo', () => '/fusai', async (req) => {
    const low = need(req.body.low, 'Avisar abaixo de');
    const typed = String(req.body.amount ?? '').trim();
    const amount = typed ? need(typed, 'Saldo agora') : null;
    if (low < 0 || amount < 0) throw new Error('Use valores a partir de zero.');
    if (!db.prepare('SELECT 1 FROM ai_credits WHERE provider_id = ?').get(req.params.id)) throw new Error('IA não encontrada.');
    // Em branco, o saldo já informado (e a data dele) continua valendo.
    db.prepare(`INSERT INTO ai_manual (provider_id, amount, at, low) VALUES (@id, @amount, @at, @low) ON CONFLICT(provider_id)
      DO UPDATE SET low = @low${amount === null ? '' : ', amount = @amount, at = @at'}`).run({ id: req.params.id, amount, at: Date.now(), low });
    log('fusai.ia.saldo', req.params.id, { saldo: amount, avisar: low });
  });

  const iaPage = (req) => `/fusai/ias/${id(req.params.id)}`;
  get('/ias/:id', '', async (req, res) => {
    const [p, { models }] = await Promise.all([api('GET', `/providers/${id(req.params.id)}`), api('GET', '/models')]);
    const mine = models.filter((m) => m.provider.id === p.id);
    const test = p.hasKey && !p.keyError ? await api('POST', `/providers/${id(p.id)}/test`, undefined, 35_000).catch((e) => ({ ok: false, error: e.message, models: [] })) : null;
    const used = new Set(mine.map((m) => m.upstreamModel));
    const fresh = (test?.models || []).filter((m) => !used.has(m));
    const url = `/fusai/ias/${esc(id(p.id))}`;
    const active = p.status === 'ACTIVE';
    render(res, '', `<section class="grid keys"><div class="card key"><div class="sec-head"><h2>Chave</h2>${pill(!p.hasKey ? ['warning', 'Sem chave'] : test?.ok ? ['ok', 'Funcionando'] : ['critical', 'Com problema'])}</div>
${p.keyMask ? `<p class="kv"><span>Chave guardada</span><b>${esc(p.keyMask)}</b></p>` : ''}${test && !test.ok ? `<p class="critical">${esc(test.error)}</p>` : ''}
<form method="post" action="${url}/chave"><label for="k">${p.hasKey ? 'Trocar a chave' : 'Colar a chave'}</label><div class="search">${keyInput('k')}<button>Testar e ligar</button></div></form></div>
<div class="card key"><div class="sec-head"><h2>Uso na Fusai</h2>${pill(active ? ['ok', 'Ligada'] : ['', 'Desligada'])}</div>
<p class="muted">${active ? 'Os clientes podem usar os modelos desta IA. Se desligar, eles param na hora ou vão para o modelo reserva.' : 'Os clientes não usam esta IA agora.'}</p>
${p.hasKey ? `<form method="post" action="${url}/status"><input type="hidden" name="status" value="${active ? 'DISABLED' : 'ACTIVE'}"><button class="${active ? 'danger ' : ''}small">${active ? 'Desligar' : 'Ligar'} esta IA</button></form>` : ''}</div></section>
${section('Modelos cadastrados', mine.length ? modelTable(mine) : '<p class="muted">Nenhum modelo desta IA está cadastrado.</p>', `<a class="btn ghost small" href="/fusai/modelos/novo?ia=${esc(id(p.id))}">${icon('plus')}Adicionar pelo nome</a>`)}
${fresh.length ? section('Modelos que você pode começar a vender', `<div class="chips">${fresh.map((m) => `<a class="pill" href="/fusai/modelos/novo?${esc(new URLSearchParams({ ia: p.id, modelo: m }))}">${esc(m)}</a>`).join('')}</div>`, '<span>clique para cadastrar</span>') : ''}`, { title: esc(p.name), sub: 'Chave e modelos desta IA.', back: back('/fusai', 'IAs e créditos') });
  });
  post('/ias/:id/chave', iaPage, async (req) => {
    const apiKey = readKey(req.body.apiKey);
    const p = await api('GET', `/providers/${id(req.params.id)}`);
    await testKey(p.name, p.baseUrl, apiKey);
    return keyOn(await api('PATCH', `/providers/${id(p.id)}`, { apiKey, status: 'ACTIVE' }));
  });
  post('/ias/:id/status', iaPage, async (req) => {
    const on = req.body.status === 'ACTIVE';
    const p = await api('PATCH', `/providers/${id(req.params.id)}`, { status: on ? 'ACTIVE' : 'DISABLED' });
    log(on ? 'fusai.ia.ligar' : 'fusai.ia.desligar', p.name);
    refreshSoon();
    return { text: `${p.name} ${on ? 'ligada' : 'desligada'}.` };
  });

  // ---------- Modelos ----------
  const modelTable = (models) => table(['Modelo', 'Você vende (1 milhão de tokens)', 'Lucro', 'Situação', ''], models.map((m) => {
    const margin = Math.min(m.pricing.inputMarginBps, m.pricing.outputMarginBps) / 100;
    const state = m.active && m.provider.status === 'ACTIVE' ? ['ok', 'À venda'] : m.active ? ['warning', 'IA desligada'] : ['', 'Parado'];
    return `<tr><td><b>${esc(m.displayName)}</b><br><span class="muted">${esc(m.slug)}, ${esc(m.provider.name)}</span></td>
<td data-l="Você vende"><span>${micros(m.pricing.inputPerM)} entrada<br>${micros(m.pricing.outputPerM)} saída</span></td><td data-l="Lucro"><span class="${margin < 0 ? 'critical' : ''}">${margin < 0 ? 'prejuízo' : `${margin.toFixed(0)}%`}</span></td>
<td data-l="Situação">${pill(state)}</td><td><a class="btn ghost small" href="/fusai/modelos/${esc(id(m.id))}">Editar</a></td></tr>`;
  }));

  get('/modelos', '/modelos', async (req, res) => {
    const { models } = await api('GET', '/models');
    render(res, '/modelos', section('Modelos', models.length ? modelTable(models) : '<p class="muted">Nenhum modelo cadastrado.</p>', `<a class="btn small" href="/fusai/modelos/novo">${icon('plus')}Adicionar modelo</a>`));
  });

  const modelForm = (m, providers, models, hint = '') => `${hint}<form class="card" method="post" action="/fusai/modelos/${m.id ? esc(id(m.id)) : 'novo'}">
<div class="fields">${field('Nome que o cliente vê', 'displayName', m.displayName, 'required maxlength="80"')}${field('Código para usar na API', 'slug', m.slug, 'required maxlength="64"')}</div>
<div class="fields"><label>IA<select name="providerId" required>${providers.map((p) => `<option value="${esc(p.id)}"${p.id === m.providerId ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>${field('Nome do modelo na IA', 'upstreamModel', m.upstreamModel, 'required maxlength="120"')}</div>
${field('Descrição', 'description', m.description, 'maxlength="500"')}
<h3>Quanto você paga à IA (dólar por 1 milhão de tokens)</h3>
<div class="fields">${field('Entrada', 'inputCostUsdPerM', m.inputCostUsdPerM, 'required inputmode="decimal"')}${field('Entrada repetida (cache)', 'cachedInputCostUsdPerM', m.cachedInputCostUsdPerM ?? '', 'inputmode="decimal"')}${field('Saída', 'outputCostUsdPerM', m.outputCostUsdPerM, 'required inputmode="decimal"')}</div>
<h3>Quanto você cobra</h3>
<div class="fields"><label class="wide">Preço<select name="priceMode"><option value="AUTO"${m.priceMode === 'FIXED' ? '' : ' selected'}>Automático: custo vezes a multiplicação</option><option value="FIXED"${m.priceMode === 'FIXED' ? ' selected' : ''}>Fixo em reais</option></select></label>${field('Multiplicação (vazio = padrão)', 'markupMultiplier', m.markupMultiplier ?? '', 'inputmode="decimal"')}${field('Fixo: entrada (R$)', 'fixedIn', m.inputPriceMicrosPerM ? real(m.inputPriceMicrosPerM, 1e6) : '', 'inputmode="decimal"')}${field('Fixo: saída (R$)', 'fixedOut', m.outputPriceMicrosPerM ? real(m.outputPriceMicrosPerM, 1e6) : '', 'inputmode="decimal"')}</div>
<h3>Capacidade</h3>
<div class="fields">${field('Tamanho do contexto', 'contextWindow', m.contextWindow, 'required type="number" min="1"')}${field('Máximo de resposta', 'maxOutputTokens', m.maxOutputTokens, 'required type="number" min="1"')}<label>Reserva se este falhar<select name="fallback"><option value="">Nenhum</option>${models.filter((x) => x.id !== m.id).map((x) => `<option value="${esc(x.id)}"${m.fallbackModelIds?.[0] === x.id ? ' selected' : ''}>${esc(x.displayName)}</option>`).join('')}</select></label></div>
<div>${check('Usa ferramentas', 'supportsTools', m.supportsTools)}${check('Entende imagens', 'supportsVision', m.supportsVision)}${check('Raciocina antes de responder', 'supportsReasoning', m.supportsReasoning)}${check('À venda', 'active', m.active)}${check('Mostrar no site', 'public', m.public)}${check('Aceito vender abaixo do custo', 'allowNegativeMargin', false)}</div><button>Salvar modelo</button></form>
${m.id ? `<details class="fold"><summary>Excluir este modelo</summary><div><form method="post" action="/fusai/modelos/${esc(id(m.id))}/excluir"><p class="muted">Só dá para excluir um modelo que nunca foi usado. Se já foi, desmarque "À venda".</p><button class="danger small" style="margin-top:10px">Excluir modelo</button></form></div></details>` : ''}`;

  get('/modelos/novo', '/modelos', async (req, res) => {
    const upstreamModel = String(req.query.modelo || '').slice(0, 120);
    const [{ providers }, { models }, s] = await Promise.all([api('GET', '/providers'), api('GET', '/models'), upstreamModel ? ai.suggest(upstreamModel).catch(() => null) : null]);
    const hint = s ? '<p class="notice">Preenchi o custo e o contexto com a tabela pública da OpenRouter. Confira o custo no site da IA antes de salvar, porque é ele que define o seu lucro.</p>'
      : upstreamModel ? '<p class="notice">Não achei o preço deste modelo. Copie do site da IA, porque é ele que define o seu lucro.</p>' : '';
    render(res, '/modelos', modelForm({
      displayName: s?.name || upstreamModel, slug: `fuse/${upstreamModel.split('/').pop().toLowerCase().replace(/[^a-z0-9._-]+/g, '-')}`, providerId: String(req.query.ia || ''), upstreamModel,
      inputCostUsdPerM: s?.input, cachedInputCostUsdPerM: s?.cached, outputCostUsdPerM: s?.output, contextWindow: s?.context, maxOutputTokens: s?.maxOutput || 8192,
      supportsTools: s?.tools, supportsVision: s?.vision, supportsReasoning: s?.reasoning, active: true, public: true,
    }, providers, models, hint), { title: 'Novo modelo', sub: 'Assim que salvar, todos os apps que usam a Fusai já podem usar.', back: back('/fusai/modelos', 'Modelos') });
  });
  get('/modelos/:id', '/modelos', async (req, res) => {
    const [m, { providers }, { models }] = await Promise.all([api('GET', `/models/${id(req.params.id)}`), api('GET', '/providers'), api('GET', '/models')]);
    render(res, '/modelos', modelForm({ ...m, providerId: m.provider.id }, providers, models), { title: esc(m.displayName), sub: 'Preço e capacidade deste modelo.', back: back('/fusai/modelos', 'Modelos') });
  });
  const modelBody = (b, fallbacks = []) => {
    const fixed = b.priceMode === 'FIXED';
    const first = String(b.fallback || '');
    return {
      displayName: b.displayName, slug: b.slug, providerId: b.providerId, upstreamModel: b.upstreamModel, description: String(b.description || '').trim() || null,
      inputCostUsdPerM: dec(b.inputCostUsdPerM) || '', cachedInputCostUsdPerM: dec(b.cachedInputCostUsdPerM), outputCostUsdPerM: dec(b.outputCostUsdPerM) || '',
      priceMode: fixed ? 'FIXED' : 'AUTO', markupMultiplier: dec(b.markupMultiplier),
      ...(fixed ? { inputPriceMicrosPerM: toMicros(b.fixedIn, 'Fixo: entrada'), outputPriceMicrosPerM: toMicros(b.fixedOut, 'Fixo: saída') } : {}),
      contextWindow: Number(b.contextWindow), maxOutputTokens: Number(b.maxOutputTokens),
      // A tela edita só a primeira reserva; as outras, se houver, continuam.
      fallbackModelIds: first ? [first, ...fallbacks.slice(1).filter((x) => x !== first)] : [],
      ...Object.fromEntries(['supportsTools', 'supportsVision', 'supportsReasoning', 'active', 'public'].map((k) => [k, b[k] === '1'])),
      ...(b.allowNegativeMargin === '1' ? { allowNegativeMargin: true } : {}),
    };
  };
  post('/modelos/novo', (req) => `/fusai/modelos/novo?${new URLSearchParams({ ia: String(req.body.providerId || ''), modelo: String(req.body.upstreamModel || '') })}`, async (req) => {
    const m = await api('POST', '/models', modelBody(req.body));
    log('fusai.modelo.criar', m.slug);
    return { text: `${m.displayName} cadastrado.`, to: '/fusai/modelos' };
  });
  const modelPage = (req) => `/fusai/modelos/${id(req.params.id)}`;
  post('/modelos/:id', modelPage, async (req) => {
    const now = await api('GET', `/models/${id(req.params.id)}`);
    const m = await api('PATCH', `/models/${id(req.params.id)}`, modelBody(req.body, now.fallbackModelIds));
    log('fusai.modelo.editar', m.slug);
  });
  post('/modelos/:id/excluir', modelPage, async (req) => {
    await api('DELETE', `/models/${id(req.params.id)}`);
    log('fusai.modelo.excluir', req.params.id);
    return { text: 'Modelo excluído.', to: '/fusai/modelos' };
  });

  // ---------- Clientes ----------
  const since = (iso) => fmtDate(Date.parse(iso)).slice(0, 10).replace(/,$/, '');
  get('/clientes', '/clientes', async (req, res) => {
    const q = String(req.query.q || '').slice(0, 100), cursor = String(req.query.cursor || '');
    const { items, nextCursor } = await api('GET', `/organizations?${new URLSearchParams({ ...(q ? { q } : {}), ...(cursor ? { cursor } : {}) })}`);
    render(res, '/clientes', `<form class="search" method="get" action="/fusai/clientes"><input name="q" value="${esc(q)}" placeholder="Nome, e-mail ou CNPJ" aria-label="Buscar cliente"><button>Buscar</button></form>
${items.length ? `${table(['Cliente', 'Saldo', 'Projetos', 'Situação', ''], items.map((o) => `<tr><td><b>${esc(o.name)}</b><br><span class="muted">desde ${since(o.createdAt)}</span></td><td data-l="Saldo">${micros(o.balanceMicros)}</td><td data-l="Projetos">${o.projects}</td><td data-l="Situação">${pill(o.status === 'ACTIVE' ? ['ok', 'Ativo'] : ['critical', 'Suspenso'])}</td><td><a class="btn ghost small" href="/fusai/clientes/${esc(id(o.id))}">Abrir</a></td></tr>`))}${more('/clientes', q ? { q } : {}, nextCursor)}` : '<p class="muted">Nenhum cliente encontrado.</p>'}`);
  });
  get('/clientes/:id', '/clientes', async (req, res) => {
    const p = `/organizations/${id(req.params.id)}`;
    const [o, ledger, keys] = await Promise.all([api('GET', p), api('GET', `${p}/ledger?limit=30`), api('GET', `${p}/api-keys`)]);
    const url = `/fusai/clientes/${esc(id(o.id))}`;
    const susp = o.status === 'SUSPENDED';
    render(res, '/clientes', `<div class="stats">${stat('Saldo', micros(o.wallet.balanceMicros))}${stat('Gastou em 30 dias', micros(o.usage30d.chargedMicros))}${stat('Seu custo em 30 dias', micros(o.usage30d.costMicros))}${stat('Chamadas em 30 dias', num(o.usage30d.requests))}</div>
${o.wallet.consistent ? '' : '<p class="notice critical" role="alert">O saldo deste cliente não bate com o extrato.</p>'}
<section class="grid keys"><div class="card key"><h2>Dar ou tirar crédito</h2><form method="post" action="${url}/credito"><div class="fields">${field('Reais (use - para tirar)', 'amount', '', 'inputmode="decimal" required placeholder="ex.: 20,00"')}<label class="wide">Motivo<input name="reason" minlength="5" maxlength="300" required></label></div><button class="small" style="margin-top:12px">Lançar crédito</button></form></div>
<div class="card key"><div class="sec-head"><h2>Conta</h2>${pill(susp ? ['critical', 'Suspensa'] : ['ok', 'Ativa'])}</div><p class="muted">${o.members.map((m) => `${esc(m.name)} (${esc(m.email)})`).join(', ')}</p>
<form class="fields" method="post" action="${url}/preco">${field('Multiplicação especial (vazio = padrão)', 'markup', o.markupOverride || '', 'inputmode="decimal"')}<button class="ghost">Salvar preço</button></form>
<form method="post" action="${url}/status"><input type="hidden" name="status" value="${susp ? 'ACTIVE' : 'SUSPENDED'}">${susp ? '' : field('Para suspender, diga o motivo', 'reason', '', 'minlength="5" maxlength="300" required')}<button class="${susp ? '' : 'danger '}small" style="margin-top:10px">${susp ? 'Reativar conta' : 'Suspender conta'}</button></form></div></section>
${section('Chaves deste cliente', keys.items.length ? table(['Chave', 'Projeto', 'Último uso', ''], keys.items.map((k) => `<tr><td><b>${esc(k.name)}</b><br><span class="muted">${esc(k.prefix)}</span></td><td data-l="Projeto">${esc(k.project.name)}</td><td data-l="Último uso">${k.lastUsedAt ? fmtDate(Date.parse(k.lastUsedAt)) : 'nunca'}</td><td>${k.revokedAt ? pill(['', 'Cancelada']) : `<details><summary class="muted">Cancelar</summary><form method="post" action="${url}/chaves/${esc(id(k.id))}/cancelar"><p class="muted">O app que usa esta chave para na hora.</p><button class="danger small">Cancelar chave</button></form></details>`}</td></tr>`)) : '<p class="muted">Nenhuma chave criada.</p>')}
${section('Extrato', ledger.items.length ? table(['Quando', 'O quê', 'Valor', 'Saldo depois'], ledger.items.map((e) => `<tr><td class="muted">${fmtDate(Date.parse(e.createdAt))}</td><td data-l="O quê"><span>${LEDGER[e.type] || esc(e.type)}${e.description ? `<br><span class="muted">${esc(e.description)}</span>` : ''}</span></td><td data-l="Valor">${micros(e.amountMicros)}</td><td data-l="Saldo depois">${micros(e.balanceAfter)}</td></tr>`)) : '<p class="muted">Nenhum lançamento.</p>', '<span>últimos 30 lançamentos</span>')}`, { title: esc(o.name), sub: `Cliente desde ${since(o.createdAt)}.`, back: back('/fusai/clientes', 'Clientes') });
  });
  const orgPage = (req) => `/fusai/clientes/${id(req.params.id)}`;
  post('/clientes/:id/credito', orgPage, async (req) => {
    const amountMicros = toMicros(req.body.amount, 'Reais');
    const reason = String(req.body.reason || '').trim();
    await api('POST', `/organizations/${id(req.params.id)}/wallet/adjust`, { amountMicros, reason });
    audit({ action: 'fusai.cliente.credito', appId: 'fusai', target: req.params.id, reason, detail: { valor: micros(amountMicros) } });
    return { text: `Crédito lançado: ${micros(amountMicros)}.` };
  });
  post('/clientes/:id/status', orgPage, async (req) => {
    const status = req.body.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
    const reason = String(req.body.reason || '').trim() || null;
    await api('PATCH', `/organizations/${id(req.params.id)}`, { status, ...(reason ? { reason } : {}) });
    audit({ action: status === 'ACTIVE' ? 'fusai.cliente.reativar' : 'fusai.cliente.suspender', appId: 'fusai', target: req.params.id, reason });
    return { text: status === 'ACTIVE' ? 'Conta reativada.' : 'Conta suspensa.' };
  });
  post('/clientes/:id/preco', orgPage, async (req) => {
    const markupOverride = dec(req.body.markup);
    await api('PATCH', `/organizations/${id(req.params.id)}`, { markupOverride });
    log('fusai.cliente.preco', req.params.id, { multiplicacao: markupOverride });
  });
  post('/clientes/:id/chaves/:key/cancelar', orgPage, async (req) => {
    await api('POST', `/api-keys/${id(req.params.key)}/revoke`);
    log('fusai.cliente.cancelar_chave', req.params.key);
    return { text: 'Chave cancelada.' };
  });

  // ---------- Pagamentos ----------
  get('/pagamentos', '/pagamentos', async (req, res) => {
    const cursor = String(req.query.cursor || '');
    const { items, nextCursor } = await api('GET', `/payments${cursor ? `?${new URLSearchParams({ cursor })}` : ''}`);
    render(res, '/pagamentos', section('Pagamentos', items.length ? `${table(['Quando', 'Cliente', 'Valor', 'Situação', ''], items.map((p) => `<tr><td class="muted">${fmtDate(Date.parse(p.createdAt))}</td><td data-l="Cliente"><a href="/fusai/clientes/${esc(id(p.org.id))}">${esc(p.org.name)}</a></td><td data-l="Valor">${cents(p.amountCents)}</td><td data-l="Situação">${pill(PAY[p.status])}</td><td>${p.creditedAt && p.status !== 'REFUNDED' ? `<details><summary class="muted">Devolver</summary><form method="post" action="/fusai/pagamentos/${esc(id(p.id))}/devolver"><p class="muted">O Pix volta para o cliente e o crédito sai do saldo dele.</p><button class="danger small">Devolver ${cents(p.amountCents)}</button></form></details>` : ''}</td></tr>`))}${more('/pagamentos', {}, nextCursor)}` : '<p class="muted">Nenhum pagamento ainda.</p>'));
  });
  post('/pagamentos/:id/devolver', () => '/fusai/pagamentos', async (req) => {
    await api('POST', `/payments/${id(req.params.id)}/refund`);
    log('fusai.pagamento.devolver', req.params.id);
    return { text: 'Devolução pedida. O status muda quando o Asaas confirmar.' };
  });

  // ---------- Uso ----------
  get('/uso', '/uso', async (req, res) => {
    const status = Object.hasOwn(USAGE, String(req.query.status)) ? String(req.query.status) : '', cursor = String(req.query.cursor || '');
    const { items, nextCursor } = await api('GET', `/usage?${new URLSearchParams({ ...(status ? { status } : {}), ...(cursor ? { cursor } : {}) })}`);
    const small = (v) => `R$ ${(v / 1e6).toFixed(4).replace('.', ',')}`;
    render(res, '/uso', `<form class="search" method="get" action="/fusai/uso"><select name="status" aria-label="Situação"><option value="">Todas as chamadas</option>${Object.entries(USAGE).map(([k, v]) => `<option value="${k}"${k === status ? ' selected' : ''}>${v[1]}</option>`).join('')}</select><button>Filtrar</button></form>
${items.length ? `${table(['Quando', 'Cliente', 'Modelo', 'Cobrou', 'Custou', 'Situação'], items.map((u) => `<tr><td class="muted">${fmtDate(Date.parse(u.createdAt))}</td><td data-l="Cliente">${esc(u.org.name)}</td><td data-l="Modelo"><span>${esc(u.model)}<br><span class="muted">${num(u.promptTokens + u.completionTokens)} tokens</span></span></td><td data-l="Cobrou">${small(u.chargedMicros)}</td><td data-l="Custou">${small(u.costMicros)}</td><td data-l="Situação">${pill(USAGE[u.status])}</td></tr>`))}${more('/uso', status ? { status } : {}, nextCursor)}` : '<p class="muted">Nenhuma chamada.</p>'}`);
  });

  // ---------- Pacotes e ajustes ----------
  get('/ajustes', '/ajustes', async (req, res) => {
    const [s, { packages }] = await Promise.all([api('GET', '/settings'), api('GET', '/packages')]);
    const pkg = (p) => `<form class="card" method="post" action="/fusai/pacotes/${p.id ? esc(id(p.id)) : 'novo'}"><div class="fields">${field('Nome', 'name', p.name, 'required maxlength="60"')}${field('Preço (R$)', 'price', p.id ? real(p.priceCents, 100) : '', 'required inputmode="decimal"')}${field('Crédito (R$)', 'credit', p.id ? real(p.creditMicros, 1e6) : '', 'required inputmode="decimal"')}${field('Bônus (R$)', 'bonus', real(p.bonusMicros, 1e6), 'required inputmode="decimal"')}</div>
<div class="chips">${check('À venda', 'active', p.active)}${check('Destaque', 'highlight', p.highlight)}<input type="hidden" name="sortOrder" value="${Number(p.sortOrder) || 0}"><button class="small">${p.id ? 'Salvar' : 'Criar pacote'}</button>${p.id ? `<button class="danger small" formnovalidate formaction="/fusai/pacotes/${esc(id(p.id))}/excluir">Excluir</button>` : ''}</div></form>`;
    const opt = (v, label) => `<option value="${v}"${s.usd_brl_auto === v ? ' selected' : ''}>${label}</option>`;
    render(res, '/ajustes', `${section('Preços e regras', `<form class="card" method="post" action="/fusai/ajustes">
<div class="fields">${field('Multiplicação padrão (custo x)', 'default_markup', s.default_markup, 'required inputmode="decimal"')}${field('Dólar em reais', 'usd_brl_rate', s.usd_brl_rate, 'required inputmode="decimal"')}<label>Cotação do dólar<select name="usd_brl_auto">${opt('true', 'Atualizar todo dia')}${opt('false', 'Usar a que digitei')}</select></label>${field('Taxa na recarga (%)', 'topup_fee_pct', s.topup_fee_pct, 'required inputmode="decimal"')}</div>
<div class="fields">${field('Recarga mínima (R$)', 'min_topup', real(s.min_topup_cents, 100), 'required inputmode="decimal"')}${field('Avisar cliente abaixo de (R$)', 'low_balance', real(s.low_balance_threshold_micros, 1e6), 'required inputmode="decimal"')}${field('Bônus de boas-vindas (R$)', 'welcome', real(s.welcome_bonus_micros, 1e6), 'required inputmode="decimal"')}${field('Chave de teste: preço máximo (R$)', 'test_max', real(s.test_key_max_output_micros, 1e6), 'required inputmode="decimal"')}</div><button>Salvar ajustes</button></form>`)}
${section('Pacotes de crédito', `<div style="display:grid;gap:14px">${packages.map(pkg).join('')}</div><details class="fold" style="margin-top:14px"><summary>Novo pacote</summary><div>${pkg({ active: true })}</div></details>`)}`);
  });
  post('/ajustes', () => '/fusai/ajustes', async (req) => {
    const b = req.body;
    await api('PUT', '/settings', {
      default_markup: dec(b.default_markup) || '', usd_brl_rate: dec(b.usd_brl_rate) || '', usd_brl_auto: b.usd_brl_auto, topup_fee_pct: dec(b.topup_fee_pct) || '',
      min_topup_cents: Math.round(need(b.min_topup, 'Recarga mínima') * 100), low_balance_threshold_micros: toMicros(b.low_balance, 'Avisar cliente'),
      welcome_bonus_micros: toMicros(b.welcome, 'Bônus de boas-vindas'), test_key_max_output_micros: toMicros(b.test_max, 'Chave de teste'),
    });
    log('fusai.ajustes', 'preços e regras', b);
  });
  const toAjustes = () => '/fusai/ajustes';
  const pkgBody = (b) => ({ name: b.name, priceCents: Math.round(need(b.price, 'Preço') * 100), creditMicros: toMicros(b.credit, 'Crédito'), bonusMicros: toMicros(b.bonus, 'Bônus'), highlight: b.highlight === '1', active: b.active === '1', sortOrder: Number(b.sortOrder) || 0 });
  post('/pacotes/novo', toAjustes, async (req) => {
    await api('POST', '/packages', pkgBody(req.body));
    log('fusai.pacote.criar', req.body.name);
    return { text: 'Pacote criado.' };
  });
  post('/pacotes/:id', toAjustes, async (req) => {
    await api('PATCH', `/packages/${id(req.params.id)}`, pkgBody(req.body));
    log('fusai.pacote.editar', req.body.name);
  });
  post('/pacotes/:id/excluir', toAjustes, async (req) => {
    await api('DELETE', `/packages/${id(req.params.id)}`);
    log('fusai.pacote.excluir', req.params.id);
    return { text: 'Pacote excluído.' };
  });
};
