// Conversas do Claude Code: lê as que já existem (as mesmas do VS Code) e continua ou começa conversas pelo celular.
// Usa o CLI do Claude (o instalado, ou o que vem com o plugin do VS Code), com a conta escolhida na tela Programar.
const { spawn, execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const contas = require('./contas');
const anexos = require('./anexos');
const perguntas = require('./perguntas');

const CASA = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const PROJETOS = path.join(CASA, 'projects');
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MODOS = ['default', 'acceptEdits', 'auto', 'plan'];
const MODELO = /^[a-z0-9.[\]-]{0,60}$/i;
const ESFORCOS = ['low', 'medium', 'high', 'xhigh', 'max'];
const OCIOSO = 15 * 60_000;
const OCIOSO_VAZIA = 5 * 60_000; // aberta só para ver os ajustes, sem nenhuma mensagem
const OCIOSO_REMOTO = 4 * 3600_000; // com o Remote Control ligado, a conversa some do app do Claude se o processo fechar
const vivos = new Map(); // id da conversa -> processo que este programa abriu

// O que o dono escolheu em cada conversa (esforço, estilo, Remote Control desligado) vale também quando ela reabre.
const ARQ_ESCOLHAS = path.join(process.env.FUSE_PC_CASA || path.join(process.env.APPDATA || os.homedir(), 'FuseRemoto'), 'conversas.json');
const escolhas = () => { try { return JSON.parse(fs.readFileSync(ARQ_ESCOLHAS, 'utf8')); } catch { return {}; } };
function escolher(id, mudou) {
  const t = escolhas();
  t[id] = { ...t[id], ...mudou, em: Date.now() };
  fs.writeFileSync(ARQ_ESCOLHAS, JSON.stringify(Object.fromEntries(Object.entries(t).sort((a, b) => b[1].em - a[1].em).slice(0, 300))));
}

function executavel() {
  const instalado = path.join(os.homedir(), '.local', 'bin', 'claude.exe'); // o CLI oficial se atualiza sozinho e não depende do VS Code
  if (fs.existsSync(instalado)) return instalado;
  const ext = path.join(os.homedir(), '.vscode', 'extensions');
  const v = (n) => n.match(/(\d+)\.(\d+)\.(\d+)/).slice(1).map(Number);
  const achadas = fs.readdirSync(ext).filter((n) => /^anthropic\.claude-code-\d+\.\d+\.\d+/.test(n) && fs.existsSync(path.join(ext, n, 'resources/native-binary/claude.exe')));
  achadas.sort((a, b) => { const [x, y] = [v(a), v(b)]; return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
  if (!achadas.length) throw new Error('Não achei o Claude Code no VS Code deste computador.');
  return path.join(ext, achadas.at(-1), 'resources/native-binary/claude.exe');
}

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
      if (!antes || antes.nossa || s.status !== 'idle') mapa.set(s.sessionId, { pid: s.pid, cwd: s.cwd, status: s.status, nome: s.name, desde: s.startedAt || 0, nossa });
    } catch { /* processo fechou ou arquivo sendo escrito */ }
  }
  return mapa;
}

// ---- Uma conversa, um processo ----
const processos = () => new Promise((ok, no) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress'], { windowsHide: true, timeout: 20_000, maxBuffer: 64e6 }, (e, out) => { try { if (e) throw e; ok(JSON.parse(out)); } catch (x) { no(x); } }));
// Comando que a conversa deixou rodando (um render, um servidor). Os programas de MCP não contam.
const temComando = (pid, lista) => lista.some((p) => p.ParentProcessId === pid && (/^bash\.exe$/i.test(p.Name) || /chcp\.com/i.test(p.CommandLine || '')));
const comandoRodando = async (pid) => { try { return temComando(pid, await processos()); } catch { return true; } }; // na dúvida, não fecha
// Fecha o processo de fora com tudo o que ele abriu, e só volta quando ele saiu mesmo.
async function fecharDeFora(id, pid) {
  const p = (await processos()).find((x) => x.ProcessId === pid);
  if (p && !/^claude\.exe$/i.test(p.Name)) throw new Error('Não consegui identificar a sessão aberta no computador.');
  if (p) await new Promise((ok) => execFile('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 15_000 }, () => ok()));
  for (let i = 0; i < 20; i++) { const a = abertas().get(id); if (!a || a.nossa || a.pid !== pid) return; await new Promise((r) => setTimeout(r, 250)); }
  throw new Error('A sessão do VS Code não fechou. Feche a aba dela no computador e tente de novo.');
}
const deFora = (id) => { const a = abertas().get(id); return a && !a.nossa ? a : null; };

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

const TIPO = { Bash: 'comando', PowerShell: 'comando', Read: 'ler', Edit: 'editar', Write: 'editar', NotebookEdit: 'editar', Grep: 'procurar', Glob: 'procurar', ToolSearch: 'procurar', WebSearch: 'internet', WebFetch: 'internet', Task: 'ajudante', Agent: 'ajudante', SendMessage: 'ajudante', AskUserQuestion: 'pergunta', ExitPlanMode: 'pergunta' };
// Quantas linhas entraram e saíram, para a tela mostrar +3 −1.
const conta = (t) => (t ? String(t).split('\n').length : 0);
const mudou = (n, e = {}) => (n === 'Edit' ? { mais: conta(e.new_string), menos: conta(e.old_string) } : n === 'Write' ? { mais: conta(e.content), menos: 0 } : {});
const fotosDe = (c) => (Array.isArray(c) ? c : []).filter((b) => b?.type === 'image').map((b) => anexos.imagem(b.source?.media_type, b.source?.data)).filter(Boolean);

function mensagens(itens, max = 3000) {
  const out = [], acoes = new Map();
  for (const x of itens) {
    if (x.isSidechain) continue;
    const em = Date.parse(x.timestamp) || 0;
    if (x.type === 'system' && x.subtype === 'compact_boundary') { out.push({ id: x.uuid, de: 'aviso', texto: 'A conversa ficou longa e foi resumida aqui.', em }); continue; }
    if (x.type === 'system' && x.subtype === 'local_command') { // resposta de um comando "/"; sai com cores de terminal
      const t = limpar(String(x.content || '')).replace(/\x1b\[[0-9;]*m/g, '').trim();
      if (t && !String(x.content).includes('<command-name>')) out.push({ id: x.uuid, de: 'ia', texto: cortar(t, 30000), em });
      continue;
    }
    if (x.type === 'attachment' && x.attachment?.type === 'queued_command' && x.attachment.commandMode !== 'task-notification') {
      const s = anexos.separar(limpar(textoDe(x.attachment.prompt))), l = [...fotosDe(x.attachment.prompt), ...s.anexos];
      if (s.texto || l.length) out.push({ id: x.uuid, de: 'voce', texto: s.texto, anexos: l, em });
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
          a.pronta = true; a.erro = Boolean(b.is_error); a.saida = cortar(textoDe(b.content), max);
          const f = fotosDe(b.content); if (f.length) a.imagens = f;
          if (a.perguntas) {
            const r = x.toolUseResult?.answers, l = a.perguntas; delete a.perguntas;
            if (r || b.is_error) Object.assign(a, { de: 'pergunta', texto: '', detalhe: '', saida: '', itens: l.map((p) => perguntas.respondida(p, r?.[p.question])), recusada: !r });
          }
        }
      }
      const s = anexos.separar(limpar(textoDe(c))), t = s.texto;
      if (t.startsWith('[Request interrupted')) out.push({ id: x.uuid, de: 'aviso', texto: 'Você interrompeu.', em });
      else if (t || imagens || s.anexos.length) out.push({ id: x.uuid, de: 'voce', texto: cortar(t, 30000), imagens, anexos: [...fotosDe(c), ...s.anexos], em });
      continue;
    }
    if (x.type !== 'assistant') continue;
    for (const [i, b] of (Array.isArray(x.message?.content) ? x.message.content : []).entries()) {
      if (b.type === 'text' && b.text.trim()) out.push({ id: `${x.uuid}:${i}`, de: x.isApiErrorMessage ? 'aviso' : 'ia', texto: cortar(b.text, 60000), em });
      if (b.type === 'thinking' && b.thinking?.trim()) out.push({ id: `${x.uuid}:${i}`, de: 'acao', tipo: 'pensar', nome: 'Pensou', fazendo: 'Pensando', texto: b.thinking.replace(/[*#`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 160), detalhe: cortar(b.thinking.trim(), max), pronta: true, erro: false, em });
      if (b.type === 'tool_use' && b.name === 'TodoWrite' && Array.isArray(b.input?.todos)) { // só a lista mais nova de cada pedido fica na tela
        const k = out.findLastIndex((m) => m.de === 'tarefas'); if (k > out.findLastIndex((m) => m.de === 'voce')) out.splice(k, 1);
        out.push({ id: b.id, de: 'tarefas', itens: b.input.todos.map((t) => ({ texto: String(t.content || ''), estado: { completed: 'feita', in_progress: 'fazendo' }[t.status] || '' })), em });
      } else if (b.type === 'tool_use' && b.name === 'SendUserFile') out.push({ id: b.id, de: 'arquivo', texto: String(b.input?.caption || ''), arquivos: (Array.isArray(b.input?.files) ? b.input.files : []).filter((f) => typeof f === 'string').map((f) => anexos.publico(path.resolve(x.cwd || '.', f))), em });
      else if (b.type === 'tool_use') {
        const a = { id: b.id, de: 'acao', tipo: TIPO[b.name] || 'outro', ...mudou(b.name, b.input), nome: nomeAcao(b.name), fazendo: fazendo(b.name, b.input), texto: resumo(b.name, b.input), detalhe: cortar(detalhe(b.name, b.input), max), pronta: false, em, ...(b.name === 'AskUserQuestion' && Array.isArray(b.input?.questions) && { perguntas: b.input.questions }) };
        acoes.set(b.id, a); out.push(a);
      }
    }
  }
  for (const a of acoes.values()) delete a.perguntas;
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
  const ab = abertas(), esc = escolhas();
  const lista = nomes.map((n) => ({ f: path.join(d, n), id: n.slice(0, -6) })).filter((x) => ab.has(x.id) || vivos.has(x.id) || !destino(x.id, esc)).map((x) => ({ ...x, t: fs.statSync(x.f).mtimeMs })).sort((a, b) => b.t - a.t).slice(0, limite)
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
  const foi = !p && destino(id);
  if (!f && foi) return { ...ler(foi, limite), seguiu: foi };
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
  return { versao: v, seguiu: foi || '', limite: Boolean(p?.limite), agora, remoto: p?.remoto || '', remotoErro: p?.remotoErro || '', titulo: (f && meta(f).titulo) || 'Nova conversa', situacao: sit, mensagens: msgs, temMais, parcial: p?.parcial || '', erro: p?.erro || '', modo: p?.modo || null, pedidos: p ? [...p.pedidos.values()].map((q) => q.publico) : [] };
}

// ---- Conversar ----
function ambiente() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_|ANTHROPIC_|ELECTRON_|VSCODE_)/i.test(k)) delete env[k];
  env.CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING = '1'; // guarda os arquivos antes de cada mensagem, para poder voltar
  const dir = contas.preparar() || process.env.CLAUDE_CONFIG_DIR;
  if (dir) env.CLAUDE_CONFIG_DIR = dir;
  return env;
}
const escrever = (p, o) => { if (p.proc.stdin.writable) p.proc.stdin.write(`${JSON.stringify(o)}\n`); };
const controle = (p, request) => escrever(p, { type: 'control_request', request_id: crypto.randomUUID(), request });
// O mesmo, esperando a resposta.
const pedir = (p, request, prazo = 50_000) => new Promise((ok, no) => {
  const id = crypto.randomUUID();
  const t = setTimeout(() => { p.respostas.delete(id); no(new Error('O Claude não respondeu a tempo. Tente de novo.')); }, prazo);
  p.respostas.set(id, (r) => { clearTimeout(t); p.respostas.delete(id); if (r?.subtype === 'success') ok(r.response || {}); else no(new Error(String(r?.error || 'O Claude fechou.').slice(0, 300))); });
  escrever(p, { type: 'control_request', request_id: id, request });
});

function abrir({ id, caminho, modo, modelo, retomar, copiaDe }) {
  const args = ['--output-format', 'stream-json', '--input-format', 'stream-json', '--verbose', '--permission-prompt-tool=stdio', '--include-partial-messages', '--setting-sources=user,project,local', `--permission-mode=${modo}`];
  if (modelo) args.push('--model', modelo);
  if (fs.existsSync(anexos.RECEBIDOS)) args.push('--add-dir', anexos.RECEBIDOS); // lê o que veio do celular sem pedir licença
  if (copiaDe) args.push('--resume', copiaDe, '--fork-session', '--session-id', id);
  else if (retomar) args.push('--resume', id);
  else args.push('--session-id', id);
  const proc = spawn(executavel(), args, { cwd: caminho, env: ambiente(), windowsHide: true });
  const p = { id, proc, caminho, modo, modelo, conta: contas.marca(), trabalhando: false, parcial: '', erro: '', agora: null, remoto: '', remotoErro: '', pedidos: new Map(), respostas: new Map(), ver: 1, desde: Date.now(), ultimo: Date.now() };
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
  const fim = (msg) => { for (const r of [...p.respostas.values()]) r(null); if (vivos.get(id) === p && !p.saindo) { p.trabalhando = false; p.parcial = ''; p.pedidos.clear(); p.erro = msg; p.ver++; p.morto = true; } else if (vivos.get(id) === p) vivos.delete(id); };
  proc.on('error', (e) => fim(`Não consegui abrir o Claude: ${e.message}`));
  proc.on('close', () => fim(p.erro || erros.trim().split('\n').at(-1)?.slice(0, 300) || 'O Claude fechou. Mande a mensagem de novo.'));
  p.inicio = pedir(p, { subtype: 'initialize' });
  p.inicio.catch(() => {});
  const e = { ...(copiaDe && escolhas()[copiaDe]), ...escolhas()[id] };
  if (e.esforco || e.estilo) controle(p, { subtype: 'apply_flag_settings', settings: { ...(e.esforco && { effortLevel: e.esforco }), ...(e.estilo && { outputStyle: e.estilo }) } });
  if (!e.semRemoto && (retomar || copiaDe)) ligarRemoto(p); // conversa vazia só aparece no app do Claude depois da primeira mensagem
  return p;
}
// O mesmo pedido que o plugin do VS Code faz: a conversa aparece no app do Claude.
function ligarRemoto(p) {
  p.remotoErro = '';
  p.pedidoRemoto = crypto.randomUUID();
  escrever(p, { type: 'control_request', request_id: p.pedidoRemoto, request: { subtype: 'remote_control', enabled: true } });
}
// Quem está no meio de um trabalho, ou esperando resposta do dono, termina na conta em que começou.
const outraConta = (p) => !p.trabalhando && !p.pedidos.size && p.conta !== contas.marca();
// A pasta onde a conversa nasceu manda: o Claude procura o histórico por ela.
const pastaDaConversa = (f) => linhas(trecho(f, 0, Math.min(fs.statSync(f).size, 262144))).find((x) => x.cwd)?.cwd;
// Devolve a conversa ligada; se estava fechada, abre sem mandar mensagem. Sem `id`, começa uma vazia na pasta.
function garantir({ id, caminho, modo = 'auto', modelo = '' }) {
  if (id && !vivos.has(id)) id = destino(id) || id;
  const p = vivos.get(id);
  if (p && !p.morto && !outraConta(p)) return p;
  if (p && !arquivoDe(id)) { encerrar(p); return abrir({ id, caminho: p.caminho, modo: p.modo, modelo: p.modelo }); } // ainda sem mensagem
  if (p) encerrar(p);
  if (!MODOS.includes(modo) || !MODELO.test(modelo)) throw new Error('modo inválido');
  if (!id) return [...vivos.values()].find((v) => !v.morto && !v.mandou && !outraConta(v) && !arquivoDe(v.id) && path.resolve(v.caminho) === path.resolve(caminho)) || abrir({ id: crypto.randomUUID(), caminho, modo, modelo });
  const f = arquivoDe(id);
  if (!f) throw new Error('Não achei esta conversa no computador.');
  if (deFora(id)) throw new Error('Esta conversa está aberta no VS Code do computador. Para usar isto por aqui, mande uma mensagem nela: ela passa para o celular.');
  return abrir({ id, caminho: pastaDaConversa(f), modo, modelo, retomar: true });
}
function remoto({ ligar = true, ...a }) {
  const antes = vivos.get(a.id), p = garantir(a);
  escolher(p.id, { semRemoto: !ligar });
  if (ligar) { if (p === antes) ligarRemoto(p); } else { controle(p, { subtype: 'remote_control', enabled: false }); p.pedidoRemoto = null; p.remoto = ''; p.remotoErro = ''; }
  p.ver++;
  return { ok: true };
}

const limitesDe = (u) => (u.rate_limits?.limits || []).map((l) => ({ tipo: l.kind, porcento: l.percent, volta: Date.parse(l.resets_at) || null, de: l.scope?.model?.display_name || '' }));
// ---- Ajustes: o que o menu "/" do VS Code mostra ----
const LER = {
  abrir: () => null, // só deixa a conversa ligada
  async geral(p) {
    const [i, conf] = await Promise.all([p.inicio, pedir(p, { subtype: 'get_settings' })]);
    for (let i = 0; i < 20 && p.pedidoRemoto && !p.remoto && !p.remotoErro; i++) await new Promise((r) => setTimeout(r, 250)); // ainda ligando
    return {
      modelos: (i.models || []).map((m) => ({ valor: m.value === 'default' ? '' : m.value, nome: m.value === 'default' ? 'Padrão' : m.displayName, sobre: m.description, antigo: Boolean(m.overflow), esforcos: m.supportedEffortLevels || [] })),
      modelo: p.modelo, esforco: conf.effective?.effortLevel || '', estilo: conf.effective?.outputStyle || 'default', estilos: i.available_output_styles || [],
      conta: i.account?.email || '', plano: i.account?.subscriptionType || '', versao: i.claude_code_version || '', remoto: p.remoto, remotoErro: p.remotoErro,
    };
  },
  async contexto(p) { const c = await pedir(p, { subtype: 'get_context_usage' }); return { usado: c.totalTokens, total: c.maxTokens, porcento: c.percentage }; },
  // skip_behaviors: sem isso ele varre todas as conversas do computador e passa de 45 s.
  async uso(p) { return { limites: limitesDe(await pedir(p, { subtype: 'get_usage', skip_behaviors: true })) }; },
  async comandos(p) { return ((await p.inicio).commands || []).filter((c) => !/^(__|workflow-launch|heapdump$|clear$|color$|focus$)/.test(c.name)).map((c) => ({ nome: c.name, sobre: String(c.description || '').slice(0, 200), pede: String(c.argumentHint || '') })); },
  async ajudantes(p) { return ((await p.inicio).agents || []).map((a) => ({ nome: a.name, sobre: String(a.description || '').slice(0, 300) })); },
  async mcp(p) { return ((await pedir(p, { subtype: 'mcp_status' })).mcpServers || []).map((m) => ({ nome: m.name, estado: m.status, erro: String(m.error || '').slice(0, 200), ferramentas: m.tools?.length || 0 })); },
  async memoria(p) { return ((await pedir(p, { subtype: 'get_memory_dialog' })).files || []).filter((f) => f.exists).map((f) => ({ pasta: path.dirname(f.path), nome: path.basename(f.path), sobre: f.description })); },
  async ganchos(p) { return ((await pedir(p, { subtype: 'get_hooks_listing' })).hooks || []).map((g) => ({ nome: [g.event, g.matcher].filter(Boolean).join(': '), sobre: String(g.displayText || '').slice(0, 300) })); },
  async habilidades(p) { return ((await pedir(p, { subtype: 'get_skills_dialog' })).skills || []).map((x) => ({ nome: x.display_name || x.name, sobre: String(x.description || '').slice(0, 200), ligada: x.state === 'on' })); },
  async regras(p) { return ((await pedir(p, { subtype: 'list_permission_rules' })).state?.rules || []).map((r) => ({ nome: typeof r === 'string' ? r : String(r.rule || r.ruleString || r.display || JSON.stringify(r)).slice(0, 200), sobre: String(r.behavior || '') })); },
};
async function ajustes({ parte, ...a }) {
  if (!Object.hasOwn(LER, parte)) throw new Error('Ajuste desconhecido.');
  const p = garantir(a);
  return { id: p.id, dados: await LER[parte](p) };
}
const MUDAR = {
  async modelo(p, v) { if (!MODELO.test(v)) throw new Error('Modelo inválido.'); await pedir(p, { subtype: 'set_model', model: v || 'default' }); p.modelo = v; },
  async esforco(p, v) { if (!ESFORCOS.includes(v)) throw new Error('Esforço inválido.'); await pedir(p, { subtype: 'apply_flag_settings', settings: { effortLevel: v } }); escolher(p.id, { esforco: v }); },
  async estilo(p, v) { if (!((await p.inicio).available_output_styles || []).includes(v)) throw new Error('Estilo inválido.'); await pedir(p, { subtype: 'apply_flag_settings', settings: { outputStyle: v } }); escolher(p.id, { estilo: v }); },
  async titulo(p, v) { const t = String(v || '').replace(/\s+/g, ' ').trim().slice(0, 100); if (!t) throw new Error('Escreva um nome.'); await pedir(p, { subtype: 'rename_session', title: t }); },
  async mcp(p, v) { await pedir(p, { subtype: 'mcp_toggle', serverName: String(v?.nome), enabled: Boolean(v?.ligar) }); },
  async mcpReligar(p, v) { await pedir(p, { subtype: 'mcp_reconnect', serverName: String(v) }); },
  // Sem `certo`, só conta o que mudaria.
  async voltarArquivos(p, v) {
    if (!UUID.test(v?.mensagem || '')) throw new Error('Mensagem inválida.');
    if (p.trabalhando) throw new Error('Espere o Claude terminar.');
    const r = await pedir(p, { subtype: 'rewind_files', user_message_id: v.mensagem, dry_run: !v.certo });
    if (r.canRewind === false) throw new Error('O Claude não guardou os arquivos desse ponto.');
    return { arquivos: r.filesChanged || [] };
  },
};
async function ajustar({ o, valor, ...a }) {
  if (!Object.hasOwn(MUDAR, o)) throw new Error('Ajuste desconhecido.');
  const p = garantir(a);
  const r = await MUDAR[o](p, valor);
  p.ver++;
  return { id: p.id, ...r };
}
const agora = (p, texto) => { if (p.agora?.texto === texto) return false; p.agora = { texto, desde: Date.now() }; return true; };

// ---- Parou no limite de uso: a troca de conta faz continuar ----
const CONTINUE = 'O limite de uso acabou e a conta foi trocada. Continue de onde parou.';
const eLimite = (erro, t) => (!erro || erro === 'rate_limit') && /^You.ve hit your .{0,40}limit/i.test(String(t || '').trim());
// Conversa -> a cópia que continuou no lugar dela. Fica gravado: quem escreve na antiga cai na que continuou, em vez de abrir as duas.
// Se a antiga andou depois disso (pelo VS Code), ela volta a valer.
function destino(id, esc = escolhas()) {
  let foi = '';
  for (let i = 0, s; i < 10 && (s = esc[foi || id]?.seguiu); i++) {
    let mexeu = 0; try { mexeu = fs.statSync(arquivoDe(foi || id)).mtimeMs; } catch { /* apagada */ }
    if (mexeu > s.em + 60_000 || !(vivos.has(s.id) || arquivoDe(s.id))) break;
    foi = s.id;
  }
  return foi;
}
async function continuar({ id }) {
  const p = vivos.get(id);
  if (p?.trabalhando) return { id };
  const r = await enviar({ id, texto: CONTINUE, modo: p?.modo || 'auto', modelo: p?.modelo || '', assumir: true });
  if (r.precisa) throw new Error('Esta conversa está com um trabalho rodando no VS Code do computador. Espere ele terminar.');
  return r;
}
const tentar = (id) => continuar({ id }).catch((e) => { const p = vivos.get(id); if (p) { p.erro = e.message; p.ver++; } });
// O Claude prende a conversa à conta em que ela nasceu. Quando recusa, ele mesmo manda seguir numa cópia, e às vezes repetir a mensagem.
function recusou(p) {
  const r = p.recusa; p.recusa = '';
  if (!r || !p.mandou || p.refez >= 2) return false;
  const refez = (p.refez || 0) + 1;
  if (r === 'repetir') { p.refez = refez; mandar(p, p.mandou); return true; }
  const n = abrir({ id: crypto.randomUUID(), caminho: p.caminho, modo: p.modo, modelo: p.modelo, retomar: true, copiaDe: p.id });
  n.refez = refez; escolher(p.id, { seguiu: { id: n.id, em: Date.now() } }); p.erro = '';
  mandar(n, p.mandou); encerrar(p);
  return true;
}
// Conversas de qualquer projeto que terminaram no aviso de limite nos últimos dias, inclusive as do VS Code.
function paradas() {
  const out = [], desde = Date.now() - 3 * 86400_000, ab = abertas(), esc = escolhas();
  for (const d of fs.existsSync(PROJETOS) ? fs.readdirSync(PROJETOS) : []) {
    let nomes = []; try { nomes = fs.readdirSync(path.join(PROJETOS, d)); } catch { continue; }
    for (const n of nomes) {
      const id = n.slice(0, -6), f = path.join(PROJETOS, d, n);
      if (!n.endsWith('.jsonl') || !UUID.test(id) || destino(id, esc)) continue;
      try {
        const st = fs.statSync(f); if (st.mtimeMs < desde) continue;
        const l = linhas(trecho(f, Math.max(0, st.size - 131072), Math.min(st.size, 131072)));
        const u = l.findLast((x) => (x.type === 'assistant' || (x.type === 'user' && !x.isMeta)) && !x.isSidechain);
        const sit = situacao(id, ab);
        if (!u?.isApiErrorMessage || !eLimite(u.error, textoDe(u.message?.content)) || !['fechada', 'parada', 'no_pc'].includes(sit)) continue;
        out.push({ id, projeto: u.cwd, titulo: meta(f).titulo || 'Conversa', em: Date.parse(u.timestamp) || st.mtimeMs, situacao: sit });
      } catch { /* arquivo sendo gravado */ }
    }
  }
  return out.sort((a, b) => b.em - a.em).slice(0, 20);
}

function receber(p, m) {
  p.ultimo = Date.now();
  if (m.type === 'control_response' && p.respostas.has(m.response?.request_id)) return p.respostas.get(m.response.request_id)(m.response);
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
      const t = textoDe(m.message?.content);
      if (eLimite(m.error, t)) p.limite = true;
      if (/^Nothing was sent\b/.test(t)) p.recusa = /send your message again/i.test(t) ? 'repetir' : /current sign-in/i.test(t) ? 'copia' : '';
      p.parcial = '';
      const u = (m.message?.content || []).findLast?.((b) => b.type === 'tool_use');
      if (u) agora(p, fazendo(u.name, u.input));
    }
  } else if (m.type === 'system' && m.subtype === 'status' && m.status === 'requesting') { p.trabalhando = true; agora(p, 'Pensando'); } // também quando a mensagem veio do app do Claude
  else if (m.type === 'system' && m.subtype === 'task_progress') { if (!agora(p, `Ajudante: ${String(m.description || '').slice(0, 160)}`)) return; }
  else if (m.type === 'control_response' && m.response?.request_id === p.pedidoRemoto) {
    const url = m.response.response?.session_url;
    if (/^https:\/\/claude\.ai\//.test(url || '')) p.remoto = url; else p.remotoErro = String(m.response.error || 'o Claude não deu o endereço').slice(0, 300);
  } else if (m.type === 'system' && m.subtype === 'bridge_state' && m.state === 'failed') { p.remoto = ''; p.remotoErro = /4090|took over/.test(m.detail || '') ? 'esta conversa foi aberta em outro lugar, que ficou com ele.' : String(m.detail || 'a ligação caiu').slice(0, 300); }
  else if (m.type === 'control_request' && m.request?.subtype === 'can_use_tool') {
    const { tool_name: nome, input = {}, permission_suggestions: sugestoes = [] } = m.request;
    p.pedidos.set(m.request_id, { entrada: input, sugestoes, publico: { id: m.request_id, nome: nomeAcao(nome), texto: resumo(nome, input), detalhe: cortar(detalhe(nome, input), 6000), plano: nome === 'ExitPlanMode', sempre: sugestoes.length > 0, perguntas: nome === 'AskUserQuestion' ? input.questions : null } });
  } else if (m.type === 'control_request') return escrever(p, { type: 'control_response', response: { subtype: 'error', request_id: m.request_id, error: 'não suportado' } });
  else if (m.type === 'control_cancel_request') p.pedidos.delete(m.request_id);
  else if (m.type === 'result') { p.trabalhando = false; p.parcial = ''; p.agora = null; p.erro = m.is_error ? String(m.result || m.errors?.join('\n') || 'O Claude parou com um erro.').slice(0, 500) : '';
    if (m.is_error && eLimite('', m.result)) p.limite = true;
    if (recusou(p)) return;
    if (p.limite && outraConta(p)) setImmediate(tentar, p.id); // a conta já tinha sido trocada enquanto ela trabalhava
  }
  else return;
  p.ver++;
}

// `assumir`: traz para cá a conversa que está parada no VS Code. `pararLa`: traz mesmo trabalhando, e o que rodava lá para.
async function enviar({ id, caminho, texto, imagens = [], modo = 'auto', modelo = '', assumir = false, pararLa = false }) {
  if (!MODOS.includes(modo) || !MODELO.test(modelo)) throw new Error('modo inválido');
  const content = imagens.slice(0, 6).filter((i) => /^image\/(jpeg|png|webp|gif)$/.test(i?.tipo) && typeof i.dados === 'string').map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.tipo, data: i.dados } }));
  if (String(texto || '').trim()) content.push({ type: 'text', text: String(texto) });
  if (!content.length) throw new Error('Escreva a mensagem.');
  if (id && !vivos.has(id)) id = destino(id) || id;
  const fora = id && deFora(id);
  if (fora) {
    if (!pararLa && (fora.status !== 'idle' || await comandoRodando(fora.pid))) return { precisa: 'parar' };
    if (!pararLa && !assumir) return { precisa: 'assumir' };
    await fecharDeFora(id, fora.pid);
  }
  let p = id ? vivos.get(id) : null, vazia = false; // vazia: aberta pelos ajustes, ainda sem mensagem
  if (p && (p.morto || outraConta(p))) { vazia = !arquivoDe(id); encerrar(p); p = null; }
  if (!p) {
    const existe = id && arquivoDe(id);
    if (id && !existe && !vazia) throw new Error('Não achei esta conversa no computador.');
    const novo = id || crypto.randomUUID();
    const cwd = (existe && pastaDaConversa(existe)) || caminho;
    if (!fs.statSync(cwd).isDirectory()) throw new Error('A pasta não existe.');
    p = abrir({ id: novo, caminho: cwd, modo, modelo, retomar: Boolean(existe) });
  }
  if (p.modelo !== modelo) { controle(p, { subtype: 'set_model', model: modelo || 'default' }); p.modelo = modelo; }
  if (p.modo !== modo) { controle(p, { subtype: 'set_permission_mode', mode: modo }); p.modo = modo; }
  p.refez = 0;
  mandar(p, content);
  return { id: p.id };
}
function mandar(p, content) {
  if (!p.mandou && !p.pedidoRemoto && !escolhas()[p.id]?.semRemoto) ligarRemoto(p);
  p.mandou = content;
  escrever(p, { type: 'user', message: { role: 'user', content }, parent_tool_use_id: null });
  Object.assign(p, { trabalhando: true, limite: false, recusa: '', erro: '', ultimo: Date.now(), ver: p.ver + 1 });
  if (!p.agora) agora(p, 'Pensando');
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
// ---- Conta em uso ----
const verContas = () => ({ atual: contas.atual(), vscode: contas.doVscode(), contas: contas.lista(), ocupadas: [...vivos.values()].filter((p) => p.trabalhando || p.pedidos.size).length });
function trocarConta({ email }) {
  contas.escolher(String(email || ''));
  let continuando = 0;
  for (const p of [...vivos.values()]) if (outraConta(p)) { if (p.limite) { continuando++; tentar(p.id); } else encerrar(p); } // as outras reabrem na conta nova na próxima mensagem
  return { ...verContas(), continuando };
}
// Abre o Claude sem mandar mensagem, para renovar o login e ver se a conta responde. Não gasta uso.
async function conferirConta() {
  const proc = spawn(executavel(), ['--output-format', 'stream-json', '--input-format', 'stream-json', '--verbose', '--strict-mcp-config', '--setting-sources='], { cwd: os.homedir(), env: ambiente(), windowsHide: true });
  const p = { proc, respostas: new Map() }, email = contas.atual();
  let resto = '';
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (d) => {
    const partes = (resto + d).split('\n');
    resto = partes.pop();
    for (const l of partes) { let m; try { m = JSON.parse(l); } catch { continue; } if (m.type === 'control_response') p.respostas.get(m.response?.request_id)?.(m.response); }
  });
  proc.stderr.on('data', () => {}); proc.stdin.on('error', () => {});
  const caiu = () => { for (const r of [...p.respostas.values()]) r(null); };
  proc.on('error', caiu); proc.on('close', caiu);
  try {
    await pedir(p, { subtype: 'initialize' }, 30_000);
    let limites = [];
    for (let i = 0; i < 4 && !limites.length; i++) { // com o login vencido, a primeira resposta vem antes de ele renovar
      if (i) await new Promise((r) => setTimeout(r, 1500));
      limites = limitesDe(await pedir(p, { subtype: 'get_usage', skip_behaviors: true }, 15_000));
    }
    return { email, ok: limites.length > 0, limites };
  } finally {
    contas.sincronizarTudo();
    proc.stdin.end(); setTimeout(() => { if (proc.exitCode === null) proc.kill(); }, 8000).unref();
  }
}
setInterval(contas.sincronizarTudo, 60_000).unref();
function encerrar(p) { p.saindo = true; vivos.delete(p.id); p.proc.stdin.end(); setTimeout(() => { if (p.proc.exitCode === null) p.proc.kill(); }, 8000).unref(); }
// Uma ação sem cortes, quando o dono toca em "Ver tudo".
function acaoInteira({ id, acao }) {
  const f = arquivoDe(id);
  if (!f) throw new Error('Não achei esta conversa no computador.');
  const total = fs.statSync(f).size;
  for (let t = 4 * 1024 * 1024; ; t *= 4) {
    const ini = Math.max(0, total - t), a = mensagens(linhas(trecho(f, ini, total - ini)), 400_000).find((m) => m.id === acao);
    if (a) return a;
    if (!ini || t > 60 * 1024 * 1024) throw new Error('Esta ação já ficou muito para trás na conversa.');
  }
}
function pararTudo() { for (const p of [...vivos.values()]) { controle(p, { subtype: 'interrupt' }); encerrar(p); } }
// Fecha quem ficou parado, e quem foi reaberto depois no VS Code (vale o último lugar). Nunca com trabalho ou comando rodando.
const prazo = (p) => (!p.mandou && !arquivoDe(p.id) ? OCIOSO_VAZIA : p.remoto ? OCIOSO_REMOTO : OCIOSO);
async function faxina() {
  const parado = (p) => vivos.get(p.id) === p && !p.trabalhando && !p.pedidos.size && !p.respostas.size;
  const sobra = (p) => parado(p) && (Date.now() - p.ultimo > prazo(p) || deFora(p.id)?.desde > p.desde);
  const cand = [...vivos.values()].filter(sobra);
  if (!cand.length) return;
  let lista; try { lista = await processos(); } catch { return; }
  for (const p of cand) if (sobra(p) && !temComando(p.proc.pid, lista)) encerrar(p);
}
let limpando = false;
setInterval(() => { if (limpando) return; limpando = true; faxina().finally(() => { limpando = false; }); }, 20_000).unref();

module.exports = { acaoInteira, listar, ler, versao, enviar, remoto, ajustes, ajustar, responder, parar, pararTudo, abertas, mensagens, pastaDe, vivos, verContas, trocarConta, conferirConta, continuar, paradas, eLimite, destino, escolher, temComando, faxina };
