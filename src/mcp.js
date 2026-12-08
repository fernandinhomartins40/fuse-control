// Servidor MCP (Model Context Protocol) por HTTP: POST /mcp com "Authorization: Bearer zf_...".
// Sem estado (cada requisição traz a chave); respostas em JSON. Permite que uma IA consulte o painel,
// suba mídias e agende lotes de envios sem ninguém mexer na tela.
const wa = require('./whatsapp');
const posts = require('./posts');
const media = require('./media');
const engine = require('./engine');
const store = require('./store');
const { FORMAT_GUIDE } = require('./guide');

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const INSTRUCTIONS = `ZapFuse agenda mensagens de WhatsApp (texto, fotos, vídeos, áudios, documentos) para grupos e pessoas.
Fluxo recomendado: 1) listar_grupos para ver os nomes exatos; 2) subir mídias com subir_midia_por_link (ou subir_midia_base64 para arquivos pequenos) e use o nome devolvido;
3) agendar_lote com simular=true para validar; 4) agendar_lote de verdade; 5) listar_programados para conferir. Horários são de Brasília, formato "AAAA-MM-DD HH:MM".
Use guia_formato para ver o formato completo do lote. Não use para envio em massa a desconhecidos.`;

const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const TOOLS = [
  { name: 'painel', description: 'Resumo de hoje: conexão do WhatsApp, saúde do número, envios de campanha, agendamentos e programados do dia, últimos eventos.', inputSchema: obj({}) },
  { name: 'listar_grupos', description: 'Lista os grupos do WhatsApp conectado (id, nome, número de participantes). Use o nome exato no lote.', inputSchema: obj({}) },
  { name: 'listar_midias', description: 'Lista as mídias guardadas na biblioteca (id, nome, tipo, tamanho). No lote, refira-se a elas pelo nome ou por "#id".', inputSchema: obj({ busca: { type: 'string', description: 'Parte do nome' } }) },
  { name: 'subir_midia_por_link', description: 'Baixa um arquivo público (foto, vídeo, áudio ou documento, até 100 MB) para a biblioteca e devolve o nome a usar no lote.', inputSchema: obj({ url: { type: 'string' }, nome: { type: 'string', description: 'Nome com extensão (ex.: aula-03.mp4). Opcional.' } }, ['url']) },
  { name: 'subir_midia_base64', description: 'Guarda um arquivo pequeno (até 8 MB) enviado em base64 na biblioteca.', inputSchema: obj({ nome: { type: 'string', description: 'Nome com extensão' }, base64: { type: 'string' } }, ['nome', 'base64']) },
  {
    name: 'agendar_lote',
    description: 'Agenda vários envios de uma vez. Valida tudo antes; se houver erro nada é gravado e os erros voltam por envio. Use simular=true para só validar.',
    inputSchema: obj({
      lote: { type: 'string', description: 'Nome do lote (para achar e cancelar depois)' },
      padrao: obj({ grupo: { type: 'string' }, para: { type: 'string' }, midia_primeiro: { type: 'boolean' } }),
      envios: {
        type: 'array',
        items: obj({
          quando: { type: 'string', description: '"AAAA-MM-DD HH:MM" (Brasília)' },
          grupo: { type: 'string', description: 'Nome ou id do grupo' },
          para: { type: 'string', description: 'Telefone com DDD (para mandar a uma pessoa)' },
          texto: { type: 'string' },
          midias: { type: 'array', items: { type: 'string' }, description: 'Nomes da biblioteca, "#id" ou links http(s)' },
          midia_primeiro: { type: 'boolean' },
        }, ['quando']),
      },
      simular: { type: 'boolean' },
    }, ['envios']),
  },
  { name: 'listar_programados', description: 'Lista envios programados.', inputSchema: obj({ status: { type: 'string', enum: ['pending', 'sent', 'failed', 'canceled', 'all'] }, lote: { type: 'string' }, de: { type: 'string', description: 'AAAA-MM-DD' }, ate: { type: 'string', description: 'AAAA-MM-DD' } }) },
  { name: 'listar_lotes', description: 'Lotes com contagem de pendentes, enviados e falhas.', inputSchema: obj({}) },
  { name: 'cancelar_programados', description: 'Cancela envios ainda não enviados, por ids ou por lote inteiro.', inputSchema: obj({ ids: { type: 'array', items: { type: 'integer' } }, lote: { type: 'string' } }) },
  { name: 'guia_formato', description: 'Explica o formato completo do lote, com exemplo.', inputSchema: obj({}) },
];

async function groupsOf(userId) {
  const c = wa.get(userId);
  return c.state === 'ready' ? c.listGroups() : null;
}

async function callTool(user, name, args = {}) {
  const uid = user.id;
  switch (name) {
    case 'painel': {
      const d = engine.dashboard(uid);
      const c = wa.get(uid).getStatus();
      return { whatsapp: { estado: c.state, numero: c.me }, ...d, events: d.events.slice(0, 15) };
    }
    case 'listar_grupos': {
      const g = await groupsOf(uid);
      if (!g) throw new Error('O WhatsApp de envio não está conectado');
      return g;
    }
    case 'listar_midias': {
      const q = String(args.busca || '').toLowerCase();
      return media.list(uid).filter((m) => !q || m.name.toLowerCase().includes(q)).slice(0, 300).map(media.out);
    }
    case 'subir_midia_por_link': return media.out(await media.addFromUrl(uid, args.url, args.nome));
    case 'subir_midia_base64': {
      const buf = Buffer.from(String(args.base64 || '').replace(/^data:[^,]*,/, ''), 'base64');
      if (buf.length > 8 * 1024 * 1024) throw new Error('Arquivo maior que 8 MB: use subir_midia_por_link');
      return media.out(media.addBuffer(uid, args.nome, buf));
    }
    case 'agendar_lote': {
      const { simular, ...data } = args;
      return posts.importBatch(uid, data, { groups: await groupsOf(uid).catch(() => null), dryRun: !!simular });
    }
    case 'listar_programados':
      return posts.list(uid, { status: args.status || 'pending', batch: args.lote, from: args.de, to: args.ate, limit: 300 })
        .map((p) => ({ id: p.id, lote: p.batch, quando: p.send_at, destino: p.target_name || p.target, texto: p.text, midias: p.media.map((m) => m.name), status: p.status, erro: p.error }));
    case 'listar_lotes': return posts.batches(uid);
    case 'cancelar_programados': {
      const n = posts.cancel(uid, { ids: (args.ids || []).map(Number), batch: args.lote });
      if (n) store.event(uid, 'info', `${n} envio(s) programado(s) cancelado(s) pela API.`);
      return { cancelados: n };
    }
    case 'guia_formato': return FORMAT_GUIDE;
    default: throw Object.assign(new Error(`Ferramenta desconhecida: ${name}`), { rpc: -32602 });
  }
}

async function handleMessage(user, msg) {
  const { id, method, params } = msg || {};
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
  if (!msg || msg.jsonrpc !== '2.0' || typeof method !== 'string') return fail(-32600, 'Requisição inválida');
  if (id === undefined) return null; // notificação (ex.: notifications/initialized)
  switch (method) {
    case 'initialize':
      return reply({
        protocolVersion: VERSIONS.includes(params?.protocolVersion) ? params.protocolVersion : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'zapfuse', version: '1.0.0' },
        instructions: INSTRUCTIONS,
      });
    case 'ping': return reply({});
    case 'tools/list': return reply({ tools: TOOLS });
    case 'tools/call': {
      try {
        const out = await callTool(user, params?.name, params?.arguments || {});
        return reply({ content: [{ type: 'text', text: typeof out === 'string' ? out : JSON.stringify(out, null, 2) }] });
      } catch (err) {
        if (err.rpc) return fail(err.rpc, err.message);
        return reply({ content: [{ type: 'text', text: 'Erro: ' + err.message }], isError: true });
      }
    }
    default: return fail(-32601, `Método não suportado: ${method}`);
  }
}

async function handle(req, res) {
  const body = req.body;
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handleMessage(req.user, m)))).filter(Boolean);
    return out.length ? res.json(out) : res.status(202).end();
  }
  const out = await handleMessage(req.user, body);
  return out ? res.json(out) : res.status(202).end();
}

module.exports = { handle, TOOLS, callTool };
