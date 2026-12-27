// Conversas do Codex: fala com o `codex app-server`, a ligação oficial que o plugin do VS Code também usa.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const POLITICA = { // os mesmos nomes de modo do Claude, para a tela ser uma só
  default: { approvalPolicy: 'untrusted', sandbox: 'workspace-write' },
  acceptEdits: { approvalPolicy: 'on-request', sandbox: 'workspace-write' },
  auto: { approvalPolicy: 'on-request', sandbox: 'workspace-write' },
  plan: { approvalPolicy: 'on-request', sandbox: 'read-only' },
};
let srv = null;
const conversas = new Map(); // threadId -> estado ao vivo

function executavel() {
  const ext = path.join(os.homedir(), '.vscode', 'extensions');
  const achadas = fs.readdirSync(ext).filter((n) => /^openai\.chatgpt-/.test(n)).map((n) => path.join(ext, n, 'bin/windows-x86_64/codex.exe')).filter((f) => fs.existsSync(f)).sort((a, b) => fs.statSync(a).mtimeMs - fs.statSync(b).mtimeMs);
  if (!achadas.length) throw new Error('Não achei o Codex no VS Code deste computador.');
  return achadas.at(-1);
}
const vivo = (id) => { if (!conversas.has(id)) conversas.set(id, { trabalhando: false, turno: null, parcial: '', erro: '', itens: new Map(), pedidos: new Map(), ver: 1, carregada: false }); return conversas.get(id); };

function servidor() {
  if (srv) return srv.pronto;
  const env = { ...process.env };
  for (const k of ['OPENAI_API_KEY', 'CODEX_API_KEY', 'OPENAI_BASE_URL', 'ELECTRON_RUN_AS_NODE']) delete env[k];
  const proc = spawn(executavel(), ['app-server'], { env, windowsHide: true, cwd: os.homedir() });
  const s = { proc, seq: 0, espera: new Map() };
  s.escrever = (m) => proc.stdin.writable && proc.stdin.write(`${JSON.stringify(m)}\n`);
  s.pedir = (method, params, prazo = 40_000) => new Promise((ok, falha) => {
    const id = ++s.seq;
    const t = setTimeout(() => { s.espera.delete(id); falha(new Error('O Codex não respondeu.')); }, prazo);
    s.espera.set(id, { ok: (v) => { clearTimeout(t); ok(v); }, falha: (e) => { clearTimeout(t); falha(e); } });
    s.escrever({ id, method, params });
  });
  let resto = '';
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (d) => {
    resto += d;
    const partes = resto.split('\n');
    resto = partes.pop();
    for (const l of partes) { let m; try { m = JSON.parse(l); } catch { continue; } receber(s, m); }
  });
  proc.stderr.on('data', () => {});
  proc.stdin.on('error', () => {});
  const caiu = () => {
    if (srv !== s) return;
    srv = null;
    for (const e of s.espera.values()) e.falha(new Error('O Codex fechou.'));
    for (const c of conversas.values()) { if (c.trabalhando) c.erro = 'O Codex fechou no meio da resposta.'; Object.assign(c, { trabalhando: false, carregada: false, parcial: '', ver: c.ver + 1 }); c.pedidos.clear(); }
  };
  proc.on('error', caiu); proc.on('close', caiu);
  srv = s;
  s.pronto = s.pedir('initialize', { clientInfo: { name: 'fuse-control', title: 'Fuse Control', version: '1.0.0' }, capabilities: null }).then(() => { s.escrever({ method: 'initialized' }); return s; });
  s.pronto.catch(() => proc.kill());
  return s.pronto;
}

const cortar = (t, n) => (t && t.length > n ? `${t.slice(0, n)}\n… (cortado)` : t || '');
function mensagem(it, em) {
  const acao = (nome, texto, detalhe, saida) => ({ id: it.id, de: 'acao', nome, fazendo: `${{ Comando: 'Rodando comando', Editou: 'Editando', 'Pesquisou na internet': 'Pesquisando na internet' }[nome] || nome}${texto ? `: ${String(texto).replace(/\s+/g, ' ').slice(0, 160)}` : ''}`, texto: String(texto || '').replace(/\s+/g, ' ').slice(0, 160), detalhe: cortar(detalhe, 3000), saida: cortar(saida, 3000), pronta: it.status !== 'inProgress', erro: ['failed', 'declined'].includes(it.status), em });
  if (it.type === 'userMessage') {
    const texto = it.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n').replace(/^# Context from my IDE setup:[\s\S]*?## My request for Codex:\s*/, '').trim();
    return { id: it.id, de: 'voce', texto: cortar(texto, 30000), imagens: it.content.filter((c) => /image/i.test(c.type)).length, em };
  }
  if (it.type === 'agentMessage' || it.type === 'plan') return it.text?.trim() ? { id: it.id, de: 'ia', texto: cortar(it.text, 60000), em } : null;
  if (it.type === 'commandExecution') return acao('Comando', it.command, it.command, it.aggregatedOutput);
  if (it.type === 'fileChange') return acao('Editou', it.changes.map((c) => c.path.split(/[\\/]/).pop()).join(', '), it.changes.map((c) => `${c.path}\n${c.diff}`).join('\n\n'));
  if (it.type === 'mcpToolCall') return acao(`${it.server}: ${it.tool}`, '', JSON.stringify(it.arguments, null, 1), it.error?.message);
  if (it.type === 'webSearch') return acao('Pesquisou na internet', it.query, it.query);
  if (it.type === 'contextCompaction') return { id: it.id, de: 'aviso', texto: 'A conversa ficou longa e foi resumida aqui.', em };
  return null;
}

function receber(s, m) {
  if (m.id != null && !m.method) {
    const e = s.espera.get(m.id);
    s.espera.delete(m.id);
    return m.error ? e?.falha(new Error(m.error.message || 'erro do Codex')) : e?.ok(m.result);
  }
  const q = m.params || {};
  const c = q.threadId && vivo(q.threadId);
  if (m.id != null) {
    const item = c?.itens.get(q.itemId);
    const pub = { id: String(m.id), sempre: true, perguntas: null };
    if (m.method === 'item/commandExecution/requestApproval') Object.assign(pub, { nome: 'Comando', texto: q.reason || '', detalhe: q.command || item?.command || '' });
    else if (m.method === 'item/fileChange/requestApproval') Object.assign(pub, { nome: 'Alterar arquivos', texto: q.reason || '', detalhe: q.grantRoot ? `Escrever em ${q.grantRoot}` : (item?.changes || []).map((x) => `${x.path}\n${x.diff}`).join('\n\n') });
    else return s.escrever({ id: m.id, error: { code: -32601, message: 'não suportado no celular' } });
    pub.detalhe = cortar(pub.detalhe, 6000);
    c.pedidos.set(pub.id, { rpc: m.id, publico: pub }); c.ver++;
    return;
  }
  if (!c) return;
  if (m.method === 'turn/started') { c.trabalhando = true; c.turno = q.turn?.id; c.itens.clear(); }
  else if (m.method === 'item/started' || m.method === 'item/completed') { c.itens.set(q.item.id, q.item); if (m.method === 'item/completed' && q.item.type === 'agentMessage') c.parcial = ''; }
  else if (m.method === 'item/agentMessage/delta') { if (c.parcialDe !== q.itemId) { c.parcialDe = q.itemId; c.parcial = ''; } c.parcial += q.delta || ''; }
  else if (m.method === 'serverRequest/resolved') c.pedidos.delete(String(q.requestId));
  else if (m.method === 'error') { if (!q.willRetry) c.erro = q.error?.message || 'erro do Codex'; }
  else if (m.method === 'turn/completed') { c.trabalhando = false; c.turno = null; c.parcial = ''; c.pedidos.clear(); if (q.turn?.status === 'failed') c.erro = q.turn.error?.message || c.erro || 'O Codex parou com um erro.'; }
  else return;
  c.ver++;
}

const recente = (f) => { try { return Date.now() - fs.statSync(f).mtimeMs < 15_000; } catch { return false; } };
const situacao = (id, arquivo) => { const c = conversas.get(id); if (c?.pedidos.size) return 'esperando'; if (c?.trabalhando) return 'trabalhando'; if (!c?.carregada && arquivo && recente(arquivo)) return 'trabalhando_pc'; return c?.carregada ? 'parada' : 'fechada'; };
const arquivos = new Map();

async function listar(caminho, limite = 25) {
  const s = await servidor();
  const p = path.resolve(caminho);
  const cwd = [...new Set([p, p[0].toLowerCase() + p.slice(1), p[0].toUpperCase() + p.slice(1)])];
  const r = await s.pedir('thread/list', { cwd, limit: limite, sortKey: 'updated_at', sourceKinds: ['cli', 'vscode', 'exec', 'appServer'] });
  return r.data.map((t) => { arquivos.set(t.id, t.path); return { ia: 'codex', id: t.id, titulo: (t.name || t.preview || 'Conversa').replace(/\s+/g, ' ').slice(0, 120), em: (t.recencyAt || t.updatedAt) * 1000, situacao: situacao(t.id, t.path) }; });
}
async function versao(id) {
  let st = null;
  try { st = fs.statSync(arquivos.get(id)); } catch { /* ainda não gravada */ }
  return `${st ? `${st.size}:${st.mtimeMs}` : 0}:${conversas.get(id)?.ver || 0}:${situacao(id, arquivos.get(id))}`;
}
async function ler(id, limite = 60) {
  const s = await servidor();
  let t = null;
  try { t = (await s.pedir('thread/read', { threadId: id, includeTurns: true })).thread; } catch (e) { if (!conversas.get(id)?.carregada) throw e; } // conversa nova ainda sem nada gravado
  if (t?.path) arquivos.set(id, t.path);
  const v = await versao(id);
  const c = conversas.get(id);
  const msgs = [], vistos = new Set();
  const por = (it, em) => { if (vistos.has(it.id)) return; vistos.add(it.id); const m = mensagem(c?.itens.get(it.id) || it, em); if (m) msgs.push(m); };
  for (const turno of t?.turns || []) for (const it of turno.items) por(it, (turno.startedAt || 0) * 1000);
  if (c?.trabalhando) for (const it of c.itens.values()) por(it, Date.now());
  const sit = situacao(id, t?.path);
  const u = msgs.findLast((m) => m.de === 'acao' && !m.pronta);
  const texto = c?.parcial ? 'Escrevendo a resposta' : u ? u.fazendo : 'Pensando';
  if (c && c.agora?.texto !== texto) c.agora = { texto, desde: Date.now() };
  const agora = sit === 'trabalhando' || sit === 'trabalhando_pc' ? { texto, ms: c?.agora ? Date.now() - c.agora.desde : 0 } : null;
  return { versao: v, agora, remoto: '', remotoErro: '', titulo: (t?.name || t?.preview || 'Nova conversa').replace(/\s+/g, ' ').slice(0, 120), situacao: sit, mensagens: msgs.slice(-limite), temMais: msgs.length > limite, parcial: c?.parcial || '', erro: c?.erro || '', modo: c?.modo || null, pedidos: c ? [...c.pedidos.values()].map((x) => x.publico) : [] };
}

async function enviar({ id, caminho, texto, imagens = [], modo = 'auto', assumir = false }) {
  const pol = POLITICA[modo];
  if (!pol) throw new Error('modo inválido');
  const input = imagens.slice(0, 6).filter((i) => /^image\/(jpeg|png|webp)$/.test(i?.tipo)).map((i) => ({ type: 'image', url: `data:${i.tipo};base64,${i.dados}` }));
  if (String(texto || '').trim()) input.push({ type: 'text', text: String(texto), text_elements: [] });
  if (!input.length) throw new Error('Escreva a mensagem.');
  const s = await servidor();
  let c = id && conversas.get(id);
  if (c?.trabalhando && c.turno) { await s.pedir('turn/steer', { threadId: id, expectedTurnId: c.turno, input }); return { id }; }
  if (id && !c?.carregada) {
    if (situacao(id, arquivos.get(id)) === 'trabalhando_pc' && !assumir) return { precisa: 'assumir' };
    await s.pedir('thread/resume', { threadId: id, ...pol });
  }
  if (!id) id = (await s.pedir('thread/start', { cwd: caminho, ...pol })).thread.id;
  c = vivo(id);
  Object.assign(c, { carregada: true, pasta: caminho || c.pasta || '', modo, erro: '', trabalhando: true, ver: c.ver + 1 });
  try {
    const sandboxPolicy = pol.sandbox === 'read-only' ? { type: 'readOnly', networkAccess: false } : undefined;
    const r = await s.pedir('turn/start', { threadId: id, input, approvalPolicy: pol.approvalPolicy, ...(sandboxPolicy && { sandboxPolicy }) });
    c.turno = r.turn.id;
  } catch (e) { c.trabalhando = false; c.ver++; throw e; }
  return { id };
}
function responder({ id, pedido, permitir, sempre }) {
  const c = conversas.get(id), q = c?.pedidos.get(pedido);
  if (!q || !srv) throw new Error('Este pedido já foi respondido.');
  srv.escrever({ id: q.rpc, result: { decision: permitir ? (sempre ? 'acceptForSession' : 'accept') : 'decline' } });
  c.pedidos.delete(pedido); c.ver++;
  return { ok: true };
}
async function parar(id) {
  const c = conversas.get(id);
  if (!c?.turno || !srv) throw new Error('Esta conversa não está rodando por aqui.');
  await srv.pedir('turn/interrupt', { threadId: id, turnId: c.turno });
  return { ok: true };
}
function pararTudo() { srv?.proc.kill(); }

module.exports = { listar, ler, versao, enviar, responder, parar, pararTudo, conversas };
