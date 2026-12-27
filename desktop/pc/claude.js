// Conversas do Claude Code: lê as que já existem (as mesmas do VS Code) e continua ou começa conversas pelo celular.
// Usa o claude.exe que vem com o plugin do VS Code, com o login atual do computador.
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CASA = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const PROJETOS = path.join(CASA, 'projects');
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MODOS = ['default', 'acceptEdits', 'auto', 'plan'];
const MODELOS = ['', 'opus', 'sonnet', 'haiku'];
const OCIOSO = 15 * 60_000;
const OCIOSO_REMOTO = 4 * 3600_000; // com o Remote Control ligado, a conversa some do app do Claude se o processo fechar
const vivos = new Map(); // id da conversa -> processo que este programa abriu

function executavel() {
  const ext = path.join(os.homedir(), '.vscode', 'extensions');
  const v = (n) => n.match(/(\d+)\.(\d+)\.(\d+)/).slice(1).map(Number);
  const achadas = fs.readdirSync(ext).filter((n) => /^anthropic\.claude-code-\d+\.\d+\.\d+/.test(n) && fs.existsSync(path.join(ext, n, 'resources/native-binary/claude.exe')));
  achadas.sort((a, b) => { const [x, y] = [v(a), v(b)]; return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
  if (!achadas.length) throw new Error('Não achei o Claude Code no VS Code deste computador.');
  return path.join(ext, achadas.at(-1), 'resources/native-binary/claude.exe');
}
const contaAtual = () => { try { return JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude.json'), 'utf8')).oauthAccount?.emailAddress || null; } catch { return null; } };

// ---- Quais conversas estão abertas agora (o próprio Claude anota em ~/.claude/sessions) ----
function abertas() {
  const pasta = path.join(CASA, 'sessions');
  const mapa = new Map();
  let nomes = [];
  try { nomes = fs.readdirSync(pasta); } catch { return mapa; }
  for (const n of nomes) {
    if (!/^\d+\.json$/.test(n)) continue;
    try {
      const s = JSON.parse(fs.readFileSync(path.join(pasta, n), 'utf8'));
      process.kill(s.pid, 0); // lança erro se o processo já saiu
      const nossa = [...vivos.values()].some((p) => p.proc.pid === s.pid);
      const antes = mapa.get(s.sessionId);
      if (!antes || antes.nossa || s.status !== 'idle') mapa.set(s.sessionId, { pid: s.pid, cwd: s.cwd, status: s.status, nome: s.name, nossa });
    } catch { /* processo fechou ou arquivo sendo escrito */ }
  }
  return mapa;
}

// ---- Leitura do histórico ----
const pastaDe = (caminho) => path.join(PROJETOS, path.resolve(caminho).replace(/[^a-zA-Z0-9]/g, '-'));
const onde = new Map();
function arquivoDe(id) {
  if (!UUID.test(id || '')) throw new Error('conversa inválida');
  const guardado = onde.get(id);
  if (guardado && fs.existsSync(guardado)) return guardado;
  for (const d of fs.existsSync(PROJETOS) ? fs.readdirSync(PROJETOS) : []) {
    const f = path.join(PROJETOS, d, `${id}.jsonl`);
    if (fs.existsSync(f)) { onde.set(id, f); return f; }
  }
  return null;
}
function trecho(arquivo, inicio, tamanho) {
  const fd = fs.openSync(arquivo, 'r');
  try {
    const b = Buffer.alloc(tamanho);
    return b.subarray(0, fs.readSync(fd, b, 0, tamanho, inicio)).toString('utf8');
  } finally { fs.closeSync(fd); }
}
const linhas = (t) => t.split('\n').flatMap((l) => { if (!l) return []; try { return [JSON.parse(l)]; } catch { return []; } });
// O VS Code e o próprio Claude colam avisos internos junto da mensagem: não são texto do dono.
const limpar = (t) => String(t)
  .replace(/<(system-reminder|ide_selection|ide_opened_file|local-command-caveat|command-message|command-args|task-notification)>[\s\S]*?<\/\1>/g, '')
  .replace(/<command-name>([\s\S]*?)<\/command-name>/g, '$1')
  .replace(/<\/?(local-command-stdout|local-command-stderr|pasted_content)[^>]*>/g, '').trim();
const textoDe = (c) => (typeof c === 'string' ? c : (Array.isArray(c) ? c : []).filter((b) => b?.type === 'text').map((b) => b.text).join('\n'));
const cortar = (t, n) => (t.length > n ? `${t.slice(0, n)}\n… (cortado)` : t);

function resumo(nome, e = {}) {
  const base = (p) => String(p || '').split(/[\\/]/).pop();
  const t = { Bash: e.description || e.command, PowerShell: e.description || e.command, Read: base(e.file_path), Edit: base(e.file_path), Write: base(e.file_path), NotebookEdit: base(e.notebook_path), Grep: e.pattern, Glob: e.pattern, WebSearch: e.query, WebFetch: e.url, Skill: e.skill, Task: e.description, Agent: e.description, ToolSearch: e.query }[nome];
  return String(t ?? Object.values(e).find((v) => typeof v === 'string') ?? '').replace(/\s+/g, ' ').slice(0, 160);
}
const VERBO = { Bash: 'Comando', PowerShell: 'Comando', Read: 'Leu', Edit: 'Editou', Write: 'Escreveu', NotebookEdit: 'Editou', Grep: 'Procurou', Glob: 'Procurou arquivos', WebSearch: 'Pesquisou na internet', WebFetch: 'Abriu página', TodoWrite: 'Lista de tarefas', Task: 'Ajudante', Agent: 'Ajudante', Skill: 'Habilidade', AskUserQuestion: 'Pergunta', ExitPlanMode: 'Plano' };
const FAZENDO = { Bash: 'Rodando comando', PowerShell: 'Rodando comando', Read: 'Lendo', Edit: 'Editando', Write: 'Escrevendo', NotebookEdit: 'Editando', Grep: 'Procurando', Glob: 'Procurando arquivos', WebSearch: 'Pesquisando na internet', WebFetch: 'Abrindo página', Task: 'Ajudante trabalhando', Agent: 'Ajudante trabalhando', AskUserQuestion: 'Preparando uma pergunta', ExitPlanMode: 'Terminando o plano' };
const nomeAcao = (n) => VERBO[n] || n.replace(/^mcp__/, '').replace(/__/g, ': ');
const fazendo = (n, e) => [FAZENDO[n] || nomeAcao(n), e && resumo(n, e)].filter(Boolean).join(': ');
function detalhe(nome, e = {}) {
  if (nome === 'Bash' || nome === 'PowerShell') return String(e.command || '');
  if (nome === 'Edit') return `${e.file_path}\n\n- ${String(e.old_string ?? '').split('\n').join('\n- ')}\n+ ${String(e.new_string ?? '').split('\n').join('\n+ ')}`;
  if (nome === 'Write') return `${e.file_path}\n\n${e.content ?? ''}`;
  if (nome === 'ExitPlanMode') return String(e.plan || '');
  return JSON.stringify(e, null, 1);
}

function mensagens(itens) {
  const out = [], acoes = new Map();
  for (const x of itens) {
    if (x.isSidechain) continue;
    const em = Date.parse(x.timestamp) || 0;
    if (x.type === 'system' && x.subtype === 'compact_boundary') { out.push({ id: x.uuid, de: 'aviso', texto: 'A conversa ficou longa e foi resumida aqui.', em }); continue; }
    if (x.type === 'attachment' && x.attachment?.type === 'queued_command' && x.attachment.commandMode !== 'task-notification') {
      const t = limpar(textoDe(x.attachment.prompt));
      if (t) out.push({ id: x.uuid, de: 'voce', texto: t, em });
      continue;
    }
    if (x.type === 'user') {
      if (x.isMeta || x.isCompactSummary) continue;
      const c = x.message?.content;
      let imagens = 0;
      for (const b of Array.isArray(c) ? c : []) {
        if (b?.type === 'image') imagens++;
        if (b?.type === 'tool_result' && acoes.has(b.tool_use_id)) {
          const a = acoes.get(b.tool_use_id);
          a.pronta = true; a.erro = Boolean(b.is_error); a.saida = cortar(textoDe(b.content), 3000);
        }
      }
      const t = limpar(textoDe(c));
      if (t.startsWith('[Request interrupted')) out.push({ id: x.uuid, de: 'aviso', texto: 'Você interrompeu.', em });
      else if (t || imagens) out.push({ id: x.uuid, de: 'voce', texto: cortar(t, 30000), imagens, em });
      continue;
    }
    if (x.type !== 'assistant') continue;
    for (const [i, b] of (Array.isArray(x.message?.content) ? x.message.content : []).entries()) {
      if (b.type === 'text' && b.text.trim()) out.push({ id: `${x.uuid}:${i}`, de: x.isApiErrorMessage ? 'aviso' : 'ia', texto: cortar(b.text, 60000), em });
      if (b.type === 'tool_use') {
        const a = { id: b.id, de: 'acao', nome: nomeAcao(b.name), fazendo: fazendo(b.name, b.input), texto: resumo(b.name, b.input), detalhe: cortar(detalhe(b.name, b.input), 3000), pronta: false, em };
        acoes.set(b.id, a); out.push(a);
      }
    }
  }
  return out;
}

const metas = new Map();
function meta(arquivo) {
  const st = fs.statSync(arquivo);
  const chave = `${st.size}:${st.mtimeMs}`;
  const g = metas.get(arquivo);
  if (g?.chave === chave) return g.meta;
  let titulo = '';
  for (const x of linhas(trecho(arquivo, Math.max(0, st.size - 65536), Math.min(st.size, 65536)))) if (x.type === 'custom-title' || x.type === 'ai-title') titulo = x.customTitle || x.aiTitle || titulo;
  const cabeca = linhas(trecho(arquivo, 0, Math.min(st.size, 131072)));
  if (!titulo) titulo = cabeca.find((x) => x.type === 'ai-title')?.aiTitle || mensagens(cabeca).find((m) => m.de === 'voce' && m.texto)?.texto || g?.meta?.titulo || '';
  const m = { titulo: titulo.replace(/\s+/g, ' ').slice(0, 120), em: st.mtimeMs };
  metas.set(arquivo, { chave, meta: m });
  return m;
}

function situacao(id, ab = abertas()) {
  const p = vivos.get(id);
  if (p) return p.pedidos.size ? 'esperando' : p.trabalhando ? 'trabalhando' : 'parada';
  const a = ab.get(id);
  if (!a) return 'fechada';
  return a.status === 'idle' ? 'no_pc' : a.status === 'waiting' ? 'esperando_pc' : 'trabalhando_pc';
}

function listar(caminho, limite = 40) {
  const d = pastaDe(caminho);
  let nomes = [];
  try { nomes = fs.readdirSync(d).filter((n) => n.endsWith('.jsonl') && UUID.test(n.slice(0, -6))); } catch { /* projeto sem conversas */ }
  const ab = abertas();
  const lista = nomes.map((n) => ({ f: path.join(d, n), id: n.slice(0, -6) })).map((x) => ({ ...x, t: fs.statSync(x.f).mtimeMs })).sort((a, b) => b.t - a.t).slice(0, limite)
    .map(({ f, id }) => { onde.set(id, f); const m = meta(f); return { ia: 'claude', id, titulo: ab.get(id)?.nome || m.titulo, em: m.em, situacao: situacao(id, ab) }; })
    .filter((c) => c.titulo);
  for (const [id, p] of vivos) if (!lista.some((c) => c.id === id) && pastaDe(p.caminho).toLowerCase() === d.toLowerCase()) lista.unshift({ ia: 'claude', id, titulo: 'Nova conversa', em: Date.now(), situacao: situacao(id, ab) });
  return lista;
}

function versao(id) {
  const f = arquivoDe(id);
  const st = f && fs.statSync(f);
  return `${st ? `${st.size}:${st.mtimeMs}` : 0}:${vivos.get(id)?.ver || 0}:${situacao(id)}`;
}
function ler(id, limite = 60) {
  const f = arquivoDe(id), p = vivos.get(id);
  if (!f && !p) throw new Error('Não achei esta conversa no computador.');
  const v = versao(id);
  let msgs = [], temMais = false;
  if (f) {
    const total = fs.statSync(f).size;
    // Arquivos chegam a centenas de MB: lê do fim para trás até ter mensagens suficientes.
    for (let t = 2 * 1024 * 1024; ; t *= 3) {
      const ini = Math.max(0, total - t);
      msgs = mensagens(linhas(trecho(f, ini, total - ini)));
      temMais = ini > 0;
      if (!ini || msgs.length >= limite || t > 60 * 1024 * 1024) break;
    }
    if (msgs.length > limite) { temMais = true; msgs = msgs.slice(-limite); }
  }
  const sit = situacao(id);
  let agora = null;
  if (p?.trabalhando && p.agora) agora = { texto: p.agora.texto, ms: Date.now() - p.agora.desde };
  else if (sit === 'trabalhando_pc') { // rodando no VS Code: o histórico diz qual ação ainda não terminou
    const u = msgs.findLast((m) => m.de === 'acao' && !m.pronta) || msgs.at(-1);
    agora = { texto: u?.de === 'acao' && !u.pronta ? u.fazendo : 'Pensando', ms: u?.em ? Math.max(0, Date.now() - u.em) : 0 };
  }
  return { versao: v, agora, remoto: p?.remoto || '', remotoErro: p?.remotoErro || '', titulo: (f && meta(f).titulo) || 'Nova conversa', situacao: sit, mensagens: msgs, temMais, parcial: p?.parcial || '', erro: p?.erro || '', modo: p?.modo || null, pedidos: p ? [...p.pedidos.values()].map((q) => q.publico) : [] };
}

// ---- Conversar ----
function ambiente() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_|ANTHROPIC_|ELECTRON_|VSCODE_)/i.test(k)) delete env[k];
  if (process.env.CLAUDE_CONFIG_DIR) env.CLAUDE_CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR;
  return env;
}
const escrever = (p, o) => { if (p.proc.stdin.writable) p.proc.stdin.write(`${JSON.stringify(o)}\n`); };
const controle = (p, request) => escrever(p, { type: 'control_request', request_id: crypto.randomUUID(), request });

function abrir({ id, caminho, modo, modelo, retomar, copiaDe, remoto }) {
  const args = ['--output-format', 'stream-json', '--input-format', 'stream-json', '--verbose', '--permission-prompt-tool=stdio', '--include-partial-messages', '--setting-sources=user,project,local', `--permission-mode=${modo}`];
  if (modelo) args.push('--model', modelo);
  if (copiaDe) args.push('--resume', copiaDe, '--fork-session', '--session-id', id);
  else if (retomar) args.push('--resume', id);
  else args.push('--session-id', id);
  const proc = spawn(executavel(), args, { cwd: caminho, env: ambiente(), windowsHide: true });
  const p = { id, proc, caminho, modo, modelo, conta: contaAtual(), trabalhando: false, parcial: '', erro: '', agora: null, remoto: '', remotoErro: '', pedidos: new Map(), ver: 1, ultimo: Date.now() };
  vivos.set(id, p);
  let resto = '', erros = '';
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (d) => {
    resto += d;
    const partes = resto.split('\n');
    resto = partes.pop();
    for (const l of partes) if (l.trim()) { try { receber(p, JSON.parse(l)); } catch { /* linha que não é do protocolo */ } }
  });
  proc.stderr.on('data', (d) => { erros = (erros + d).slice(-2000); });
  proc.stdin.on('error', () => {});
  const fim = (msg) => { if (vivos.get(id) === p && !p.saindo) { p.trabalhando = false; p.parcial = ''; p.pedidos.clear(); p.erro = msg; p.ver++; p.morto = true; } else if (vivos.get(id) === p) vivos.delete(id); };
  proc.on('error', (e) => fim(`Não consegui abrir o Claude: ${e.message}`));
  proc.on('close', () => fim(p.erro || erros.trim().split('\n').at(-1)?.slice(0, 300) || 'O Claude fechou. Mande a mensagem de novo.'));
  // O mesmo pedido que o plugin do VS Code faz: a conversa aparece no app do Claude.
  if (remoto) { p.pedidoRemoto = crypto.randomUUID(); escrever(p, { type: 'control_request', request_id: p.pedidoRemoto, request: { subtype: 'remote_control', enabled: true } }); }
  return p;
}
const agora = (p, texto) => { if (p.agora?.texto === texto) return false; p.agora = { texto, desde: Date.now() }; return true; };

function receber(p, m) {
  p.ultimo = Date.now();
  if (m.type === 'stream_event') {
    if (m.parent_tool_use_id) return;
    if (m.event?.type === 'content_block_start') {
      p.parcial = '';
      const b = m.event.content_block || {};
      agora(p, b.type === 'text' ? 'Escrevendo a resposta' : b.type === 'tool_use' ? fazendo(b.name) : 'Pensando');
    }
    else if (m.event?.delta?.type === 'text_delta') p.parcial += m.event.delta.text;
    else return;
  } else if (m.type === 'assistant') {
    p.trabalhando = true;
    if (!m.parent_tool_use_id) {
      p.parcial = '';
      const u = (m.message?.content || []).findLast?.((b) => b.type === 'tool_use');
      if (u) agora(p, fazendo(u.name, u.input));
    }
  } else if (m.type === 'system' && m.subtype === 'status' && m.status === 'requesting') { p.trabalhando = true; agora(p, 'Pensando'); } // também quando a mensagem veio do app do Claude
  else if (m.type === 'system' && m.subtype === 'task_progress') { if (!agora(p, `Ajudante: ${String(m.description || '').slice(0, 160)}`)) return; }
  else if (m.type === 'control_response' && m.response?.request_id === p.pedidoRemoto) {
    const url = m.response.response?.session_url;
    if (/^https:\/\/claude\.ai\//.test(url || '')) p.remoto = url; else p.remotoErro = String(m.response.error || 'o Claude não deu o endereço').slice(0, 300);
  } else if (m.type === 'system' && m.subtype === 'bridge_state' && m.state === 'failed') { p.remoto = ''; p.remotoErro = String(m.detail || 'a ligação caiu').slice(0, 300); }
  else if (m.type === 'control_request' && m.request?.subtype === 'can_use_tool') {
    const { tool_name: nome, input = {}, permission_suggestions: sugestoes = [] } = m.request;
    p.pedidos.set(m.request_id, { entrada: input, sugestoes, publico: { id: m.request_id, nome: nomeAcao(nome), texto: resumo(nome, input), detalhe: cortar(detalhe(nome, input), 6000), plano: nome === 'ExitPlanMode', sempre: sugestoes.length > 0, perguntas: nome === 'AskUserQuestion' ? input.questions : null } });
  } else if (m.type === 'control_request') return escrever(p, { type: 'control_response', response: { subtype: 'error', request_id: m.request_id, error: 'não suportado' } });
  else if (m.type === 'control_cancel_request') p.pedidos.delete(m.request_id);
  else if (m.type === 'result') { p.trabalhando = false; p.parcial = ''; p.agora = null; p.erro = m.is_error ? String(m.result || m.errors?.join('\n') || 'O Claude parou com um erro.').slice(0, 500) : ''; }
  else return;
  p.ver++;
}

function enviar({ id, caminho, texto, imagens = [], modo = 'auto', modelo = '', assumir = false, copia = false }) {
  if (!MODOS.includes(modo) || !MODELOS.includes(modelo)) throw new Error('modo inválido');
  const content = imagens.slice(0, 6).filter((i) => /^image\/(jpeg|png|webp|gif)$/.test(i?.tipo) && typeof i.dados === 'string').map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.tipo, data: i.dados } }));
  if (String(texto || '').trim()) content.push({ type: 'text', text: String(texto) });
  if (!content.length) throw new Error('Escreva a mensagem.');
  let p = id && !copia ? vivos.get(id) : null;
  if (p && (p.morto || (!p.trabalhando && (p.conta !== contaAtual() || p.modelo !== modelo)))) { encerrar(p); p = null; }
  if (!p) {
    let noVscode = false;
    const existe = id && arquivoDe(id);
    if (id && !existe) throw new Error('Não achei esta conversa no computador.');
    if (existe && !copia) {
      const a = abertas().get(id);
      if (a && !a.nossa && a.status !== 'idle') return { precisa: 'copia' };
      if (a && !a.nossa && !assumir) return { precisa: 'assumir' };
      noVscode = Boolean(a && !a.nossa); // o VS Code já cuida do Remote Control dela
    }
    const novo = !id || copia ? crypto.randomUUID() : id;
    // A pasta onde a conversa nasceu manda: o Claude procura o histórico por ela.
    const cwd = (existe && linhas(trecho(existe, 0, Math.min(fs.statSync(existe).size, 262144))).find((x) => x.cwd)?.cwd) || caminho;
    if (!fs.statSync(cwd).isDirectory()) throw new Error('A pasta não existe.');
    p = abrir({ id: novo, caminho: cwd, modo, modelo, retomar: Boolean(existe), copiaDe: copia ? id : null, remoto: !noVscode });
  }
  if (p.modo !== modo) { controle(p, { subtype: 'set_permission_mode', mode: modo }); p.modo = modo; }
  escrever(p, { type: 'user', message: { role: 'user', content }, parent_tool_use_id: null });
  Object.assign(p, { trabalhando: true, erro: '', ultimo: Date.now(), ver: p.ver + 1 });
  if (!p.agora) agora(p, 'Pensando');
  return { id: p.id };
}

function responder({ id, pedido, permitir, sempre, respostas, motivo }) {
  const p = vivos.get(id), q = p?.pedidos.get(pedido);
  if (!q) throw new Error('Este pedido já foi respondido.');
  const response = permitir
    ? { behavior: 'allow', updatedInput: q.publico.perguntas ? { ...q.entrada, answers: respostas || {} } : q.entrada, ...(sempre && q.sugestoes.length && { updatedPermissions: q.sugestoes }) }
    : { behavior: 'deny', message: String(motivo || '').slice(0, 2000) || 'O dono negou pelo celular.' };
  escrever(p, { type: 'control_response', response: { subtype: 'success', request_id: pedido, response } });
  p.pedidos.delete(pedido); p.ver++;
  return { ok: true };
}
function parar(id) {
  const p = vivos.get(id);
  if (!p) throw new Error('Esta conversa está rodando no VS Code do computador. Só dá para parar por lá.');
  controle(p, { subtype: 'interrupt' });
  return { ok: true };
}
function encerrar(p) { p.saindo = true; vivos.delete(p.id); p.proc.stdin.end(); setTimeout(() => { if (p.proc.exitCode === null) p.proc.kill(); }, 8000).unref(); }
function pararTudo() { for (const p of [...vivos.values()]) { controle(p, { subtype: 'interrupt' }); encerrar(p); } }
setInterval(() => { for (const p of [...vivos.values()]) if (!p.trabalhando && !p.pedidos.size && Date.now() - p.ultimo > (p.remoto ? OCIOSO_REMOTO : OCIOSO)) encerrar(p); }, 60_000).unref();

module.exports = { listar, ler, versao, enviar, responder, parar, pararTudo, abertas, mensagens, pastaDe, vivos, contaAtual };
