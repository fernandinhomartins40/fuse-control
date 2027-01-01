// Conversas do Antigravity (Gemini): fala com o `agy acp`, a ligação oficial do CLI para outros programas (Agent Client Protocol).
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const anexos = require('./anexos');
const perguntas = require('./perguntas');

const EXE = process.env.FUSE_AGY || path.join(process.env.LOCALAPPDATA || os.homedir(), 'agy', 'bin', 'agy.exe');
const GRAVADAS = path.join(os.homedir(), '.gemini', 'antigravity-cli', 'conversations');
const MODO = { default: 'default', acceptEdits: 'accept-edits', auto: 'auto', plan: 'plan' };
const OCIOSO = 15 * 60_000;
let srv = null, ultimo = Date.now();
const conversas = new Map(); // id -> estado
const vivo = (id) => { if (!conversas.has(id)) conversas.set(id, { itens: [], pasta: '', titulo: '', trabalhando: false, carregada: false, lendo: null, lidaEm: 0, agora: null, erro: '', modo: null, pedidos: new Map(), ver: 1 }); return conversas.get(id); };
const cortar = (t, n) => (t && t.length > n ? `${t.slice(0, n)}\n… (cortado)` : t || '');
const erroDe = (e) => (/auth|login|sign.?in|credential/i.test(e?.message || '') ? 'O Antigravity precisa que você entre na conta de novo, pelo computador.' : String(e?.message || 'erro do Antigravity').slice(0, 400));

function servidor() {
  ultimo = Date.now();
  if (srv) return srv.pronto;
  if (!fs.existsSync(EXE)) throw new Error('Não achei o CLI do Antigravity neste computador.');
  const proc = spawn(EXE, ['acp'], { cwd: os.homedir(), windowsHide: true });
  const s = { proc, seq: 0, espera: new Map() };
  s.escrever = (m) => proc.stdin.writable && proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
  // prazo 0: a resposta do pedido só vem quando a IA termina o trabalho.
  s.pedir = (method, params, prazo = 40_000) => new Promise((ok, falha) => {
    const id = ++s.seq;
    const t = prazo && setTimeout(() => { s.espera.delete(id); falha(new Error('O Antigravity não respondeu.')); }, prazo);
    s.espera.set(id, { ok: (v) => { clearTimeout(t); ok(v); }, falha: (e) => { clearTimeout(t); falha(e); } });
    s.escrever({ id, method, params });
  });
  let resto = '';
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (d) => {
    const partes = (resto + d).split('\n');
    resto = partes.pop();
    for (const l of partes) { let m; try { m = JSON.parse(l); } catch { continue; } receber(s, m); }
  });
  proc.stderr.on('data', () => {}); proc.stdin.on('error', () => {});
  const caiu = () => {
    if (srv !== s) return;
    srv = null;
    for (const e of s.espera.values()) e.falha(new Error('O Antigravity fechou.'));
    for (const c of conversas.values()) { Object.assign(c, { trabalhando: false, carregada: false, ver: c.ver + 1 }); c.pedidos.clear(); }
  };
  proc.on('error', caiu); proc.on('close', caiu);
  srv = s;
  s.pronto = s.pedir('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, elicitation: { form: {} } }, clientInfo: { name: 'fuse-control', title: 'Fuse Control', version: '1.0.0' } }).then(() => s);
  s.pronto.catch(() => proc.kill());
  return s.pronto;
}

const NOME = { edit: ['Editou', 'Editando'], delete: ['Apagou', 'Apagando'], move: ['Moveu', 'Movendo'], execute: ['Comando', 'Rodando comando'], read: ['Leu', 'Lendo'], search: ['Procurou', 'Procurando'], fetch: ['Pesquisou na internet', 'Pesquisando na internet'], think: ['Pensou', 'Pensando'] };
// O caminho pode vir como endereço: file:///C:/pasta%20x/a.png ou /C:/pasta/a.png.
const noDisco = (p) => { let f = String(p).replace(/^file:\/\//i, ''); try { f = decodeURIComponent(f); } catch { /* tem % no nome */ } return path.normalize(f.replace(/^\/(?=[a-z]:)/i, '')); };
const TIPO = { edit: 'editar', delete: 'editar', move: 'editar', execute: 'comando', read: 'ler', search: 'procurar', fetch: 'internet', think: 'pensar' };
function acao(antes, u, max = 3000) {
  const x = { ...antes?.cru, ...Object.fromEntries(Object.entries(u).filter(([, v]) => v != null)) };
  const [nome, fazendo] = NOME[x.kind] || [x.name || 'Ação', x.name || 'Trabalhando'];
  const arq = x.locations?.[0]?.path, r = x.rawInput || {};
  const texto = String(x.kind === 'execute' ? r.CommandLine || x.title : arq ? arq.split(/[\\/]/).pop() : x.title || '').replace(/\s+/g, ' ').slice(0, 160);
  const partes = Array.isArray(x.content) ? x.content : [];
  const mudou = partes.filter((c) => c.type === 'diff').map((c) => [c.path, c.oldText && `- ${c.oldText.split('\n').join('\n- ')}`, `+ ${String(c.newText || '').split('\n').join('\n+ ')}`].filter(Boolean).join('\n')).join('\n\n');
  const d = partes.filter((c) => c.type === 'diff'), conta = (t) => (t ? String(t).split('\n').length : 0);
  const imagens = partes.filter((c) => c.type === 'content' && c.content?.type === 'image').map((c) => anexos.imagem(c.content.mimeType, c.content.data)).filter(Boolean);
  if (!imagens.length && x.kind === 'read' && /\.(png|jpe?g|gif|webp)$/i.test(arq || '') ) { const f = noDisco(arq); if (path.isAbsolute(f)) imagens.push(anexos.publico(f)); } // ele só informa o caminho
  return { id: x.toolCallId, de: 'acao', tipo: TIPO[x.kind] || 'outro', ...(d.length && { mais: d.reduce((n, c) => n + conta(c.newText), 0), menos: d.reduce((n, c) => n + conta(c.oldText), 0) }), ...(imagens.length && { imagens }), nome, fazendo: `${fazendo}${texto ? `: ${texto}` : ''}`, texto, detalhe: cortar(mudou || r.CommandLine || JSON.stringify(r, null, 1), max), saida: cortar(partes.filter((c) => c.type === 'content').map((c) => c.content?.text || '').join('\n'), max), pronta: ['completed', 'failed'].includes(x.status), erro: x.status === 'failed', em: antes?.em ?? 0, cru: x };
}

function receber(s, m) {
  ultimo = Date.now();
  if (m.id != null && !m.method) { const e = s.espera.get(m.id); s.espera.delete(m.id); return m.error ? e?.falha(new Error(m.error.message || 'erro')) : e?.ok(m.result); }
  const q = m.params || {};
  if (m.id != null) {
    if (m.method === 'elicitation/create' && m.params.requestedSchema?.properties && conversas.has(q.sessionId)) { // pergunta com opções
      const c = vivo(q.sessionId);
      c.pedidos.set(String(m.id), { rpc: m.id, schema: q.requestedSchema, publico: { id: String(m.id), sempre: false, perguntas: perguntas.deFormulario(q.requestedSchema) } });
      c.ver++;
      return;
    }
    if (m.method !== 'session/request_permission' || !conversas.has(q.sessionId)) return s.escrever({ id: m.id, error: { code: -32601, message: 'não suportado no celular' } });
    const c = vivo(q.sessionId), a = acao(null, q.toolCall || {}), op = (k) => q.options?.find((o) => o.kind === k)?.optionId;
    const id = String(m.id);
    c.pedidos.set(id, { rpc: m.id, sim: op('allow_once') || op('allow_always'), sempre: op('allow_always'), nao: op('reject_once') || op('reject_always'), publico: { id, nome: a.nome, texto: a.texto, detalhe: a.detalhe, sempre: Boolean(op('allow_always')), perguntas: null } });
    c.ver++;
    return;
  }
  const u = q.update, c = u && conversas.get(q.sessionId);
  if (u?.sessionUpdate === 'available_commands_update') { s.comandos = u.availableCommands || []; return; }
  if (!c) return;
  const fim = c.itens.at(-1), em = c.lendo ? 0 : Date.now();
  if (u.sessionUpdate === 'agent_message_chunk') {
    const t = u.content?.text || '';
    if (fim?.de === 'ia' && fim.parte === u.messageId) fim.texto += t; else if (t) c.itens.push({ id: `m${c.itens.length}`, de: 'ia', texto: t, parte: u.messageId, em });
  } else if (u.sessionUpdate === 'user_message_chunk') {
    if (!c.lendo) return; // a mensagem mandada daqui já está na lista
    const f = u.content?.type === 'image' ? [anexos.imagem(u.content.mimeType, u.content.data)].filter(Boolean) : [], t = u.content?.text || '';
    if (fim?.de === 'voce') { fim.texto += t; fim.anexos.push(...f); } else c.itens.push({ id: `m${c.itens.length}`, de: 'voce', texto: t, anexos: f, em });
  } else if (u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') {
    const i = c.itens.findIndex((x) => x.id === u.toolCallId);
    if (i < 0) c.itens.push(acao({ em }, u)); else c.itens[i] = acao(c.itens[i], u);
  } else if (u.sessionUpdate === 'agent_thought_chunk') {
    const t = u.content?.text || '';
    if (fim?.tipo === 'pensar' && fim.solto) fim.detalhe += t; else if (t.trim()) c.itens.push({ id: `m${c.itens.length}`, de: 'acao', tipo: 'pensar', solto: true, nome: 'Pensou', fazendo: 'Pensando', texto: '', detalhe: t, pronta: true, erro: false, em });
  } else if (u.sessionUpdate === 'plan') {
    const itens = (u.entries || []).map((x) => ({ texto: x.content, estado: { completed: 'feita', in_progress: 'fazendo' }[x.status] || '' }));
    const a = c.itens.findLast((x) => x.de === 'tarefas' || x.de === 'voce'); // uma lista por pedido, sempre a mais nova
    if (a?.de === 'tarefas') a.itens = itens; else if (itens.length) c.itens.push({ id: `m${c.itens.length}`, de: 'tarefas', itens, em });
  } else if (u.sessionUpdate === 'session_info_update') { if (u.title) c.titulo = u.title; } else return;
  c.ver++;
}

const situacao = (id) => { const c = conversas.get(id); return c?.pedidos.size ? 'esperando' : c?.trabalhando ? 'trabalhando' : c?.carregada ? 'parada' : 'fechada'; };
const mesma = (a, b) => path.resolve(a || '.').toLowerCase() === path.resolve(b || '.').toLowerCase();
async function todas() {
  const s = await servidor(), out = [];
  let cursor;
  do { const r = await s.pedir('session/list', cursor ? { cursor } : {}); out.push(...(r.sessions || [])); cursor = r.nextCursor; } while (cursor && out.length < 500);
  return out;
}
async function listar(caminho, limite = 25) {
  const l = (await todas()).filter((x) => mesma(x.cwd, caminho)).map((x) => ({ ia: 'antigravity', id: x.sessionId, titulo: (anexos.separar(conversas.get(x.sessionId)?.titulo || x.title).texto || 'Conversa').replace(/\s+/g, ' ').slice(0, 120), em: Date.parse(x.updatedAt) || 0, situacao: situacao(x.sessionId) }));
  for (const [id, c] of conversas) if (c.itens.length && mesma(c.pasta, caminho) && !l.some((x) => x.id === id)) l.push({ ia: 'antigravity', id, titulo: c.titulo || 'Nova conversa', em: Date.now(), situacao: situacao(id) });
  return l.sort((a, b) => b.em - a.em).slice(0, limite);
}
const gravadaEm = (id) => Math.max(0, ...['.db', '.db-wal'].map((x) => { try { return fs.statSync(path.join(GRAVADAS, id + x)).mtimeMs; } catch { return 0; } }));
// Traz o histórico. Relê se a conversa andou fora daqui (no CLI do computador ou no Remote Control).
async function carregar(id) {
  const c = conversas.get(id);
  if (c?.lendo) return c.lendo;
  if (c?.trabalhando || (c?.carregada && gravadaEm(id) < c.lidaEm + 5000)) return null;
  const x = c?.pasta ? { cwd: c.pasta } : (await todas()).find((y) => y.sessionId === id);
  if (!x) throw new Error('Não achei esta conversa no computador.');
  const v = vivo(id);
  if (v.lendo) return v.lendo;
  Object.assign(v, { itens: [], pasta: x.cwd, titulo: v.titulo || x.title || '' });
  v.lendo = servidor().then((s) => s.pedir('session/load', { sessionId: id, cwd: x.cwd, mcpServers: [] }, 60_000)).then(() => { v.carregada = true; }).finally(() => { v.lendo = null; v.lidaEm = Date.now(); v.ver++; });
  return v.lendo;
}
const versao = (id) => `${conversas.get(id)?.ver || 0}:${situacao(id)}`;
async function ler(id, limite = 60) {
  try { await carregar(id); } catch (e) { throw new Error(erroDe(e)); }
  const c = vivo(id), sit = situacao(id), u = c.itens.at(-1);
  const texto = u?.de === 'acao' && !u.pronta ? u.fazendo : u?.de === 'ia' ? 'Escrevendo a resposta' : 'Pensando';
  if (c.agora?.texto !== texto) c.agora = { texto, desde: Date.now() };
  return { versao: versao(id), agora: sit === 'trabalhando' ? { texto, ms: Date.now() - c.agora.desde } : null, remoto: '', remotoErro: '', titulo: anexos.separar(c.titulo).texto.replace(/\s+/g, ' ').slice(0, 120) || 'Nova conversa', situacao: sit,
    mensagens: c.itens.slice(-limite).map(({ cru, parte, solto, ...m }) => {
      if (m.de === 'voce') { const s = anexos.separar(m.texto); return { ...m, texto: cortar(s.texto, 60000), anexos: [...m.anexos, ...s.anexos] }; }
      if (solto) return { ...m, texto: m.detalhe.replace(/[*#]/g, '').replace(/\s+/g, ' ').trim().slice(0, 160), detalhe: cortar(m.detalhe.trim(), 3000) };
      return ['tarefas', 'pergunta'].includes(m.de) ? m : { ...m, texto: cortar(m.texto, 60000) };
    }), temMais: c.itens.length > limite, parcial: '', erro: c.erro, modo: c.modo, pedidos: [...c.pedidos.values()].map((p) => p.publico) };
}

async function enviar({ id, caminho, texto, imagens = [], modo = 'auto', modelo = '' }) {
  if (!/^[\w.:-]{0,60}$/.test(modelo)) throw new Error('modelo inválido');
  if (!Object.hasOwn(MODO, modo)) throw new Error('modo inválido');
  const prompt = imagens.slice(0, 6).filter((i) => /^image\/(jpeg|png|webp)$/.test(i?.tipo) && typeof i.dados === 'string').map((i) => ({ type: 'image', mimeType: i.tipo, data: i.dados }));
  const fotos = prompt.map((i) => anexos.imagem(i.mimeType, i.data)).filter(Boolean), t = String(texto || '').trim();
  if (t) prompt.push({ type: 'text', text: t });
  if (!prompt.length) throw new Error('Escreva a mensagem.');
  try {
    const s = await servidor();
    if (id) await carregar(id);
    else { id = (await s.pedir('session/new', { cwd: caminho, mcpServers: [] })).sessionId; Object.assign(vivo(id), { pasta: caminho, carregada: true }); }
    const c = vivo(id);
    if (c.trabalhando) throw new Error('Espere o Antigravity terminar, ou toque em Parar.');
    Object.assign(c, { trabalhando: true, erro: '' });
    try { if (c.modo !== modo) { await s.pedir('session/set_mode', { sessionId: id, modeId: MODO[modo] }); c.modo = modo; } if (modelo && c.modelo !== modelo) { await s.pedir('session/set_model', { sessionId: id, modelId: modelo }); c.modelo = modelo; } } catch (e) { c.trabalhando = false; throw e; }
    c.itens.push({ id: `m${c.itens.length}`, de: 'voce', texto: t, anexos: fotos, em: Date.now() });
    c.ver++;
    s.pedir('session/prompt', { sessionId: id, prompt }, 0).then((r) => { if (r?.stopReason === 'cancelled') c.itens.push({ id: `m${c.itens.length}`, de: 'aviso', texto: 'Você interrompeu.', em: Date.now() }); else if (r?.stopReason && r.stopReason !== 'end_turn') c.erro = 'O Antigravity parou antes de terminar.'; }, (e) => { c.erro = erroDe(e); })
      .finally(() => { c.trabalhando = false; c.pedidos.clear(); c.lidaEm = Date.now(); c.ver++; });
    return { id };
  } catch (e) { throw new Error(erroDe(e)); }
}
function responder({ id, pedido, permitir, sempre, escolhas }) {
  const c = conversas.get(id), p = c?.pedidos.get(pedido);
  if (!p || !srv) throw new Error('Este pedido já foi respondido.');
  if (p.publico.perguntas) c.itens.push({ id: `m${c.itens.length}`, de: 'pergunta', itens: p.publico.perguntas.map((g, i) => perguntas.respondida(g, permitir ? escolhas?.[i] : '')), recusada: !permitir, em: Date.now() });
  if (p.schema) { srv.escrever({ id: p.rpc, result: permitir ? { action: 'accept', content: perguntas.conteudo(p.schema, escolhas) } : { action: 'decline' } }); c.pedidos.delete(pedido); c.ver++; return { ok: true }; }
  const optionId = permitir ? (sempre && p.sempre) || p.sim : p.nao;
  srv.escrever({ id: p.rpc, result: { outcome: optionId ? { outcome: 'selected', optionId } : { outcome: 'cancelled' } } });
  c.pedidos.delete(pedido); c.ver++;
  return { ok: true };
}
function parar(id) {
  const c = conversas.get(id);
  if (!c?.trabalhando || !srv) throw new Error('Esta conversa não está rodando por aqui.');
  srv.escrever({ method: 'session/cancel', params: { sessionId: id } });
  for (const p of c.pedidos.values()) srv.escrever({ id: p.rpc, result: p.schema ? { action: 'cancel' } : { outcome: { outcome: 'cancelled' } } });
  c.pedidos.clear(); c.ver++;
  return { ok: true };
}
// Modelos e comandos vêm junto com uma sessão; esta fica na pasta temporária e nunca recebe mensagem.
async function ferramentas() {
  const s = await servidor();
  if (!s.modelos) {
    const r = await s.pedir('session/new', { cwd: os.tmpdir(), mcpServers: [] });
    s.modelos = (r.models?.availableModels || []).map((m) => ({ valor: m.modelId, nome: m.name, padrao: m.modelId === r.models.currentModelId, esforcos: [] }));
    for (let i = 0; i < 15 && !s.comandos; i++) await new Promise((ok) => setTimeout(ok, 200));
  }
  return { modelos: s.modelos, comandos: (s.comandos || []).map((c) => ({ nome: c.name, usar: `/${c.name}`, sobre: c.description || '' })), conectores: null };
}
function acaoInteira({ id, acao: a }) {
  const i = conversas.get(id)?.itens.find((x) => x.id === a);
  if (!i) throw new Error('Não achei esta ação na conversa.');
  return i.cru ? acao(i, i.cru, 400_000) : i;
}
function pararTudo() { srv?.proc.kill(); }
setInterval(() => { if (srv && Date.now() - ultimo > OCIOSO && ![...conversas.values()].some((c) => c.trabalhando || c.pedidos.size)) srv.proc.kill(); }, 60_000).unref();

// ---- Conta, limites e Remote Control ----
const rodar = (exe, args, prazo = 30_000) => new Promise((ok) => execFile(exe, args, { timeout: prazo, windowsHide: true, encoding: 'utf8' }, (e, out, err) => ok({ ok: !e, texto: `${out || ''}\n${err || ''}` })));
const agy = (...a) => { if (!fs.existsSync(EXE)) throw new Error('Não achei o CLI do Antigravity neste computador.'); return rodar(EXE, a); };
// O próprio CLI anota aqui que o Remote Control liga com o Windows; ao desligar, ele tira.
const remotoLigado = async () => (await rodar('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', 'AntigravityCliDaemon'])).ok;
async function verContas() {
  const [l, ligado] = await Promise.all([agy('login', '--status'), remotoLigado()]);
  const email = l.ok ? l.texto.match(/[^\s@<(]+@[^\s@>)]+\.[a-z]+/i)?.[0] || null : null;
  return { atual: email, contas: email ? [{ email, nome: '' }] : [], remoto: { ligado, onde: 'https://antigravity.google.com' } };
}
function limitesDe(texto) {
  let g = [];
  try { g = JSON.parse(texto.slice(texto.indexOf('{'), texto.lastIndexOf('}') + 1)).response.split('\n'); } catch { return []; }
  return g.map((l) => l.split('\t')).filter((c) => /^\d+%$/.test(c[2] || '')).map((c) => ({ tipo: /week/i.test(c[1]) ? 'weekly_all' : 'session', porcento: 100 - parseInt(c[2], 10), volta: Date.parse(c[3]) || null, de: c[0] }));
}
async function conferirConta() { const limites = limitesDe((await agy('usage', '--json')).texto); return { ok: limites.length > 0, limites }; }
async function remotoGeral({ ligar }) {
  const r = await agy('remote-control', ...(ligar ? ['start', '--session'] : ['stop']));
  if (await remotoLigado() !== Boolean(ligar)) throw new Error(erroDe({ message: r.texto.trim().split('\n').at(-1) }));
  return verContas();
}

module.exports = { ferramentas, receber, vivo, acaoInteira, listar, ler, versao, enviar, responder, parar, pararTudo, conversas, verContas, conferirConta, remotoGeral, limitesDe };
