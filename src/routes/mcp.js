// MCP do painel: o Claude opera todos os apps por uma conexão só.
// Transporte Streamable HTTP mínimo (POST JSON-RPC, resposta JSON, sem SSE), protegido por Bearer MCP_TOKEN.
// Toda ação que altera algo é auditada com actor "claude (MCP)".
const express = require('express');
const connector = require('../connector');
const finance = require('../finance');
const { STAGES } = require('../pipeline-seed');
const { GROUPS, inGroup } = require('../groups');

const ACTOR = 'claude (MCP)';
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

const GRUPO = { type: 'string', enum: GROUPS, description: 'só os apps deste grupo; sem ele, todos' };
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });

function buildTools(ctx) {
  const { db, apps, audit, loadState } = ctx;
  const actor = ctx.actor || ACTOR; // quem aparece na auditoria
  const findApp = (id) => {
    const a = apps.find((x) => x.id === id);
    if (!a) throw new Error(`app "${id}" não existe; use listar_apps`);
    return a;
  };
  const pick = (grupo) => {
    if (grupo === undefined) return apps;
    if (!GROUPS.includes(grupo)) throw new Error(`grupo inválido; use ${GROUPS.join(' ou ')}`);
    return inGroup(apps, grupo);
  };
  const connected = (grupo) => connector.appsWithConnector(pick(grupo));
  const settle = async (list, fn) => Promise.all(list.map(async (a) => {
    try { return { app: a.id, ...(await fn(a)) }; } catch (e) { return { app: a.id, erro: e.message }; }
  }));

  return {
    listar_apps: {
      description: 'Lista as aplicações do catálogo com VPS, domínios, tipo, se têm conector e os alertas abertos de cada uma.',
      inputSchema: obj({ grupo: GRUPO }),
      run: ({ grupo }) => {
        const s = loadState();
        return pick(grupo).map((a) => ({
          id: a.id, nome: a.name, tipo: a.tipo, vps: a.vps, dominios: a.domains, conector: Boolean(a.connector),
          alertas: s.openAlerts.filter((al) => al.msg.startsWith(`${a.name}:`) || a.containers.some((p) => al.msg.includes(` ${p}`))).map((al) => al.msg),
        }));
      },
    },
    alertas_abertos: {
      description: 'Problemas abertos agora (contêiner em loop, site fora, SSL ou domínio vencendo, disco cheio, agente calado).',
      inputSchema: obj({}),
      run: () => loadState().openAlerts.map((a) => ({ nivel: a.level, mensagem: a.msg, desde: new Date(a.opened_at).toISOString() })),
    },
    saude_vps: {
      description: 'Disco, RAM, carga e contêineres de cada VPS, do último envio do agente.',
      inputSchema: obj({}),
      run: () => {
        const s = loadState();
        return s.vpsList.map((v) => {
          const r = s.reports[v];
          if (!r) return { vps: v, ip: s.vpsInfo[v], erro: 'sem dados do agente' };
          const d = r.data;
          return {
            vps: v, ip: s.vpsInfo[v], ultimo_envio_seg: Math.round((s.now - r.at) / 1000),
            disco_pct: Math.round((d.disk[1] / d.disk[0]) * 100), ram_disponivel_gb: +(d.mem[1] / 1024 ** 3).toFixed(1),
            carga_1min: d.load1, vcpus: d.cpus, conteineres: d.containers.length,
            com_problema: d.containers.filter((c) => c.State !== 'running' || /unhealthy/.test(c.Status)).map((c) => `${c.Names}: ${c.Status}`),
          };
        });
      },
    },
    buscar_usuarios: {
      description: 'Busca usuários por nome, e-mail ou telefone em todos os apps com conector (ou só em um, com app_id).',
      inputSchema: obj({ q: { type: 'string', description: 'texto da busca' }, app_id: { type: 'string' } }, ['q']),
      run: async ({ q, app_id }) => {
        const list = app_id ? [findApp(app_id)] : connected();
        if (!list.length) return { aviso: 'nenhum app com conector configurado ainda' };
        return settle(list, async (a) => ({ usuarios: (await connector.call(a, 'GET', `/users?q=${encodeURIComponent(q)}&per_page=20`)).users }));
      },
    },
    acao_usuario: {
      description: 'Executa uma ação num usuário de um app (approve, block, unblock, set_plan, reset_access). Motivo obrigatório; fica na auditoria. Confirme com a pessoa antes de chamar.',
      inputSchema: obj({
        app_id: { type: 'string' }, user_id: { type: 'string' },
        action: { type: 'string', enum: ['approve', 'block', 'unblock', 'set_plan', 'reset_access'] },
        reason: { type: 'string', minLength: 3 }, plan: { type: 'string' },
      }, ['app_id', 'user_id', 'action', 'reason']),
      run: async ({ app_id, user_id, action, reason, plan }) => {
        const a = findApp(app_id);
        if (!reason || reason.trim().length < 3) throw new Error('motivo obrigatório');
        const body = { action, reason, actor, ...(plan ? { plan } : {}) };
        try {
          const out = await connector.call(a, 'POST', `/users/${encodeURIComponent(user_id)}/actions`, body);
          audit({ actor, action: `usuario.${action}`, appId: a.id, target: user_id, reason, detail: { plan, ok: true } });
          return out;
        } catch (e) {
          audit({ actor, action: `usuario.${action}`, appId: a.id, target: user_id, reason, detail: { plan, erro: e.message } });
          throw e;
        }
      },
    },
    metricas: {
      description: 'Cadastros, ativos, pagantes e receita de cada app com conector nos últimos N dias (padrão 7).',
      inputSchema: obj({ dias: { type: 'integer', minimum: 1, maximum: 365 }, grupo: GRUPO }),
      run: async ({ dias = 7, grupo }) => {
        const to = new Date(), from = new Date(Date.now() - dias * 86_400_000);
        const list = connected(grupo);
        if (!list.length) return { aviso: 'nenhum app com conector configurado ainda' };
        return settle(list, async (a) => connector.call(a, 'GET', `/metrics/summary?${new URLSearchParams({ from: from.toISOString(), to: to.toISOString() })}`));
      },
    },
    financeiro: {
      description: 'Mensalidades, vendas avulsas dos últimos 30 dias, custo mensal (com rateio das VPS) e margem por app, em reais.',
      inputSchema: obj({ grupo: GRUPO }),
      run: async ({ grupo }) => {
        const list = pick(grupo);
        const s = loadState();
        const { perApp, general } = finance.allocateCosts(db.prepare('SELECT * FROM costs').all(), apps, s.reports);
        const revenue = Object.fromEntries((await settle(connected(grupo), async (a) =>
          finance.revenueOf((await connector.call(a, 'GET', '/billing/subscriptions')).subscriptions))).map((r) => [r.app, r]));
        const numeros = require('../pulse').read(db, list).byApp;
        const rows = list.map((a) => {
          const r = revenue[a.id];
          const mrr = r && !r.erro ? r.mrr_cents : null;
          const avulso = finance.oneTime(numeros[a.id]?.rev30, mrr);
          const entra = mrr === null && !avulso ? null : (mrr || 0) + avulso;
          return { app: a.id, receita_mensal: mrr === null ? null : mrr / 100, vendas_avulsas_30_dias: avulso / 100, custo_mensal: perApp[a.id] / 100,
            margem: entra === null ? null : (entra - perApp[a.id]) / 100, ...(r?.erro ? { erro_receita: r.erro } : {}) };
        });
        return { moeda: 'BRL', custo_geral_mensal: grupo === 'clientes' ? 0 : general / 100, apps: rows };
      },
    },
    esteira: {
      description: 'Lista as startups da esteira (ideia, desenvolvimento, beta, produção, pausado, arquivado), opcionalmente filtrando por etapa.',
      inputSchema: obj({ etapa: { type: 'string', enum: STAGES } }),
      run: ({ etapa }) => (etapa
        ? db.prepare('SELECT repo, nome, tipo, etapa, proxima_acao, notas FROM pipeline WHERE etapa = ? ORDER BY nome').all(etapa)
        : db.prepare('SELECT repo, nome, tipo, etapa, proxima_acao, notas FROM pipeline ORDER BY etapa, nome').all()),
    },
    mover_esteira: {
      description: 'Muda a etapa e, se quiser, a próxima ação de uma startup na esteira. Fica na auditoria.',
      inputSchema: obj({ repo: { type: 'string' }, etapa: { type: 'string', enum: STAGES }, proxima_acao: { type: 'string' } }, ['repo', 'etapa']),
      run: ({ repo, etapa, proxima_acao }) => {
        if (!STAGES.includes(etapa)) throw new Error(`etapa inválida; use uma de: ${STAGES.join(', ')}`);
        const row = db.prepare('SELECT * FROM pipeline WHERE repo = ?').get(repo);
        if (!row) throw new Error(`"${repo}" não está na esteira`);
        db.prepare('UPDATE pipeline SET etapa = ?, proxima_acao = COALESCE(?, proxima_acao), atualizado_em = ? WHERE repo = ?')
          .run(etapa, proxima_acao ?? null, Date.now(), repo);
        audit({ actor, action: 'esteira.mover', target: repo, detail: { de: row.etapa, para: etapa, proxima_acao } });
        return { ok: true, repo, de: row.etapa, para: etapa };
      },
    },
  };
}

async function handle(msg, tools) {
  const { id, method, params = {} } = msg;
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const error = (code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
  if (msg.jsonrpc !== '2.0' || typeof method !== 'string') return error(-32600, 'requisição inválida');
  if (id === undefined) return null; // notificação (ex.: notifications/initialized)
  switch (method) {
    case 'initialize':
      return reply({
        protocolVersion: PROTOCOLS.includes(params.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'fuse-control', version: '0.2.0' },
        instructions: 'Painel Fuse Control: catálogo, saúde, alertas, usuários, métricas, financeiro e esteira de todas as aplicações Fuse. Antes de acao_usuario ou mover_esteira, confirme com a pessoa.',
      });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: Object.entries(tools).map(([name, t]) => ({ name, description: t.description, inputSchema: t.inputSchema })) });
    case 'tools/call': {
      const t = tools[params.name];
      if (!t) return error(-32602, `ferramenta desconhecida: ${params.name}`);
      try {
        const data = await t.run(params.arguments || {});
        return reply({ content: [{ type: 'text', text: JSON.stringify(data, null, 1) }] });
      } catch (e) {
        return reply({ content: [{ type: 'text', text: `Erro: ${e.message}` }], isError: true });
      }
    }
    default:
      return error(-32601, `método não suportado: ${method}`);
  }
}

module.exports = (app, ctx) => {
  const token = process.env.MCP_TOKEN || '';
  const tools = buildTools(ctx);
  const authorized = (req) => token.length >= 32 && ctx.auth.safeEqual((req.get('authorization') || '').replace(/^Bearer /, ''), token);

  app.post('/mcp', express.json({ limit: '1mb' }), async (req, res) => {
    if (!token) return res.status(404).end();
    if (!authorized(req)) return res.status(401).json({ error: 'token inválido' });
    const batch = Array.isArray(req.body);
    const out = (await Promise.all((batch ? req.body : [req.body]).map((m) => handle(m || {}, tools)))).filter(Boolean);
    if (!out.length) return res.status(202).end();
    res.json(batch ? out : out[0]);
  });
  // Sem SSE: o cliente cai no modo só-POST.
  app.get('/mcp', (req, res) => res.status(405).set('Allow', 'POST').end());
};

module.exports.handle = handle;
module.exports.buildTools = buildTools;
