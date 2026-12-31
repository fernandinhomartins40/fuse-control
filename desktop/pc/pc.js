// Projetos, pastas, GitHub, arquivos, Git, terminal e janelas do VS Code deste computador.
const { spawn, execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const anexos = require('./anexos');
const claude = require('./claude');

const CASA = process.env.FUSE_PC_CASA || path.join(process.env.APPDATA || os.homedir(), 'FuseRemoto');
const CONFIG = path.join(CASA, 'pc.json');
const config = () => { try { return { raiz: 'C:\\FuseDev', extras: [], ...JSON.parse(fs.readFileSync(CONFIG, 'utf8')) }; } catch { return { raiz: 'C:\\FuseDev', extras: [] }; } };
const igual = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

function pasta(p) {
  if (typeof p !== 'string' || !path.isAbsolute(p)) throw new Error('Pasta inválida.');
  const r = path.resolve(p);
  let st; try { st = fs.statSync(r); } catch { throw new Error('Não achei esta pasta no computador.'); }
  if (!st.isDirectory()) throw new Error('Isso não é uma pasta.');
  return r;
}
function dentro(base, rel) {
  const r = path.resolve(pasta(base), String(rel || ''));
  if (r !== path.resolve(base) && !r.startsWith(path.resolve(base) + path.sep)) throw new Error('Fora da pasta do projeto.');
  return r;
}
function rodar(exe, args, { cwd, prazo = 25_000, max = 20 * 1024 * 1024, ok = [0] } = {}) {
  return new Promise((res, rej) => execFile(exe, args, { cwd, timeout: prazo, maxBuffer: max, windowsHide: true, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' } }, (e, out, err) => {
    if (e && !ok.includes(e.code)) return rej(new Error(String(err || e.message).trim().split('\n').slice(-3).join('\n').slice(0, 500)));
    res(out);
  }));
}
const git = (base, ...args) => rodar('git', ['-C', pasta(base), '-c', 'core.quotepath=off', ...args]);

// ---- Projetos e pastas ----
function ramo(p) {
  try {
    let g = path.join(p, '.git');
    if (fs.statSync(g).isFile()) g = path.resolve(p, fs.readFileSync(g, 'utf8').replace(/^gitdir:\s*/, '').trim());
    const h = fs.readFileSync(path.join(g, 'HEAD'), 'utf8').trim();
    return h.startsWith('ref: refs/heads/') ? h.slice(16) : h.slice(0, 7);
  } catch { return null; }
}
function projetos() {
  const c = config();
  const ab = [...claude.abertas().values()];
  let nomes = [];
  try { nomes = fs.readdirSync(c.raiz, { withFileTypes: true }).filter((d) => d.isDirectory() && !/^[._$]/.test(d.name)).map((d) => path.join(c.raiz, d.name)); } catch { /* pasta raiz não existe */ }
  for (const e of [...c.extras, ...ab.map((a) => a.cwd)]) if (e && fs.existsSync(e) && !/[\\/]Temp[\\/]/i.test(e) && !nomes.some((n) => igual(n, e))) nomes.push(path.resolve(e));
  return { raiz: c.raiz, projetos: nomes.map((p) => {
    const minhas = ab.filter((a) => a.cwd && igual(a.cwd, p));
    let em = 0;
    try { em = fs.statSync(claude.pastaDe(p)).mtimeMs; } catch { /* nunca teve conversa */ }
    try { if (!em) em = fs.statSync(p).mtimeMs; } catch { /* sumiu */ }
    return { nome: path.basename(p), caminho: p, ramo: ramo(p), em, abertas: minhas.length, trabalhando: minhas.filter((a) => a.status !== 'idle' && a.status !== 'waiting').length, esperando: minhas.filter((a) => a.status === 'waiting').length };
  }).sort((a, b) => (b.trabalhando + b.esperando > 0) - (a.trabalhando + a.esperando > 0) || (b.abertas > 0) - (a.abertas > 0) || b.em - a.em) };
}
function pastas({ caminho }) {
  if (!caminho) return { caminho: '', acima: null, pastas: 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => `${l}:\\`).filter((d) => fs.existsSync(d)).map((d) => ({ nome: d, caminho: d })) };
  const p = pasta(caminho);
  const acima = path.dirname(p) === p ? '' : path.dirname(p);
  return { caminho: p, acima, pastas: fs.readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory() && !/^[.$]/.test(d.name)).map((d) => ({ nome: d.name, caminho: path.join(p, d.name) })).sort((a, b) => a.nome.localeCompare(b.nome)).slice(0, 500) };
}
const nomeOk = (n) => { const s = String(n || '').trim(); if (!/^[^<>:"/\\|?*\x00-\x1f]{1,80}$/.test(s) || /^\.+$/.test(s) || /[. ]$/.test(s)) throw new Error('Nome de pasta inválido.'); return s; };
function criarPasta({ caminho, nome }) {
  const p = path.join(pasta(caminho), nomeOk(nome));
  if (fs.existsSync(p)) throw new Error('Já existe uma pasta com esse nome.');
  fs.mkdirSync(p);
  lembrar(p);
  return { caminho: p };
}
function lembrar(p) {
  const c = config();
  if (igual(path.dirname(p), c.raiz) || c.extras.some((e) => igual(e, p))) return;
  fs.mkdirSync(CASA, { recursive: true });
  fs.writeFileSync(CONFIG, JSON.stringify({ ...c, extras: [p, ...c.extras].slice(0, 40) }, null, 2));
}

// ---- GitHub ----
const gh = () => [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'GitHub CLI', 'gh.exe')].find((f) => fs.existsSync(f)) || 'gh';
async function repos() {
  const lista = JSON.parse(await rodar(gh(), ['repo', 'list', '--limit', '300', '--json', 'nameWithOwner,isPrivate,description,pushedAt'], { prazo: 50_000 }));
  return lista.map((r) => ({ nome: r.nameWithOwner, privado: r.isPrivate, sobre: String(r.description || '').slice(0, 140), em: Date.parse(r.pushedAt) || 0 })).sort((a, b) => b.em - a.em);
}
function clonar({ repo, caminho, nome }) {
  const m = String(repo || '').trim().match(/^(?:https:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
  if (!m || m[1].startsWith('-')) throw new Error('Escolha um repositório ou cole o endereço do GitHub.');
  const destino = path.join(pasta(caminho), nomeOk(nome || m[2]));
  if (fs.existsSync(destino)) throw new Error('Já existe uma pasta com esse nome aí.');
  return { ...tarefa(`Clonar ${m[1]}/${m[2]}`, gh(), ['repo', 'clone', `${m[1]}/${m[2]}`, destino, '--', '--progress'], path.dirname(destino), (ok) => ok && lembrar(destino)), caminho: destino };
}

// ---- VS Code ----
function abrirVscode({ caminho, arquivo }) {
  const p = pasta(caminho);
  const exe = [path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code', 'Code.exe'), path.join(process.env.ProgramFiles || '', 'Microsoft VS Code', 'Code.exe')].find((f) => fs.existsSync(f));
  if (!exe) throw new Error('Não achei o VS Code neste computador.');
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(ELECTRON_|VSCODE_|CLAUDE)/i.test(k)) delete env[k];
  spawn(exe, arquivo ? [p, dentro(p, arquivo)] : [p], { detached: true, stdio: 'ignore', env }).on('error', () => {}).unref();
  lembrar(p);
  return { ok: true };
}

// ---- Arquivos ----
const LIMITE = 400 * 1024;
function arquivos({ projeto, rel }) {
  const d = dentro(projeto, rel);
  return fs.readdirSync(d, { withFileTypes: true }).filter((x) => x.name !== '.git').map((x) => ({ nome: x.name, pasta: x.isDirectory() })).sort((a, b) => b.pasta - a.pasta || a.nome.localeCompare(b.nome)).slice(0, 1000);
}
const marca = (st) => `${st.size}:${st.mtimeMs}`;
function lerArquivo({ projeto, rel }) {
  const f = dentro(projeto, rel), st = fs.statSync(f);
  if (!st.isFile()) throw new Error('Isso não é um arquivo.');
  const ext = path.extname(f).slice(1).toLowerCase();
  const tipo = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }[ext];
  if (tipo) { if (st.size > 5 * 1024 * 1024) throw new Error('Imagem grande demais para abrir aqui.'); return { imagem: `data:${tipo};base64,${fs.readFileSync(f).toString('base64')}` }; }
  if (st.size > LIMITE) throw new Error('Arquivo grande demais para abrir aqui.');
  const b = fs.readFileSync(f);
  if (b.includes(0) || !Buffer.from(b.toString('utf8')).equals(b)) return { binario: true };
  return { texto: b.toString('utf8'), marca: marca(st) };
}
function salvarArquivo({ projeto, rel, texto, marca: antes }) {
  const f = dentro(projeto, rel);
  if (typeof texto !== 'string' || texto.length > LIMITE * 2) throw new Error('Texto inválido.');
  if (marca(fs.statSync(f)) !== antes) throw new Error('O arquivo mudou no computador depois que você abriu. Abra de novo para não perder nada.');
  // O campo de texto do navegador troca as quebras de linha do Windows: volta como era.
  const crlf = /\r\n/.test(fs.readFileSync(f, 'utf8'));
  fs.writeFileSync(f, crlf ? texto.replace(/\r?\n/g, '\r\n') : texto);
  return { marca: marca(fs.statSync(f)) };
}
async function buscar({ projeto, texto }) {
  const q = String(texto || '').trim();
  if (q.length < 2) throw new Error('Escreva pelo menos 2 letras.');
  const nomes = (await git(projeto, 'ls-files', '--cached', '--others', '--exclude-standard')).split('\n').filter((n) => n.toLowerCase().includes(q.toLowerCase())).slice(0, 60);
  const dentroDe = (await rodar('git', ['-C', pasta(projeto), '-c', 'core.quotepath=off', 'grep', '-n', '-I', '-i', '-F', '--untracked', '--max-count=5', '-e', q], { ok: [0, 1] })).split(/\r?\n/).filter(Boolean).slice(0, 120)
    .flatMap((l) => { const m = l.match(/^(.+?):(\d+):(.*)$/); return m ? [{ rel: m[1], linha: Number(m[2]), texto: m[3].trim().slice(0, 200) }] : []; });
  return { nomes, linhas: dentroDe };
}

// ---- Discos do computador: navegar por tudo e levar um arquivo para o celular ----
const OCULTOS = /^(\$.*|system volume information|desktop\.ini|thumbs\.db|ntuser\..*)$/i;
function atalhos() {
  const casa = os.homedir(), nuvem = process.env.OneDrive;
  return [['Downloads', 'Downloads'], ['Área de trabalho', 'Desktop', 'Área de Trabalho'], ['Documentos', 'Documents', 'Documentos'], ['Imagens', 'Pictures', 'Imagens'], ['Vídeos', 'Videos', 'Vídeos']].flatMap(([nome, ...dirs]) => {
    // Com o OneDrive ligado, a pasta que a pessoa usa é a de lá.
    const p = [nuvem, casa].filter(Boolean).flatMap((b) => dirs.map((d) => path.join(b, d))).find((x) => fs.existsSync(x));
    return p ? [{ nome, caminho: p }] : [];
  });
}
async function disco({ caminho }) {
  if (!caminho) return { caminho: '', acima: null, atalhos: atalhos(), discos: pastas({}).pastas };
  const p = pasta(caminho);
  let nomes; try { nomes = await fs.promises.readdir(p); } catch { throw new Error('O Windows não deixa abrir esta pasta.'); }
  const itens = [];
  nomes = nomes.filter((n) => !OCULTOS.test(n));
  for (let i = 0; i < nomes.length; i += 200) {
    itens.push(...(await Promise.all(nomes.slice(i, i + 200).map(async (nome) => {
      try { const st = await fs.promises.stat(path.join(p, nome)); return { nome, caminho: path.join(p, nome), pasta: st.isDirectory(), tam: st.size, em: st.mtimeMs }; } catch { return null; } // sem permissão ou atalho quebrado
    }))).filter(Boolean));
  }
  itens.sort((a, b) => b.pasta - a.pasta || a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
  return { caminho: p, acima: path.dirname(p) === p ? '' : path.dirname(p), itens: itens.slice(0, 5000), total: itens.length };
}
function pedacoDisco({ caminho, ini, tam }) {
  if (typeof caminho !== 'string' || !path.isAbsolute(caminho)) throw new Error('Arquivo inválido.');
  return anexos.trecho(path.resolve(caminho), ini, tam);
}

// ---- Git ----
async function gitEstado({ projeto }) {
  const partes = (await git(projeto, 'status', '--porcelain=v1', '-z', '-b', '--untracked-files=all')).split('\0').filter(Boolean);
  const cab = partes.shift() || '';
  const lista = [];
  for (let i = 0; i < partes.length; i++) { const t = partes[i].slice(0, 2); lista.push({ tipo: t.trim(), rel: partes[i].slice(3) }); if (/[RC]/.test(t)) i++; }
  const log = (await rodar('git', ['-C', pasta(projeto), 'log', '-12', '--format=%h%x1f%s%x1f%ct'], { ok: [0, 128] })).split('\n').filter(Boolean).map((l) => { const [id, texto, em] = l.split('\x1f'); return { id, texto, em: em * 1000 }; });
  return { ramo: cab.replace(/^## /, '').replace(/^No commits yet on /, '').split('...')[0].split(' ')[0], remoto: cab.includes('...'), frente: Number(cab.match(/ahead (\d+)/)?.[1] || 0), atras: Number(cab.match(/behind (\d+)/)?.[1] || 0), arquivos: lista.slice(0, 500), total: lista.length, log };
}
async function gitDiff({ projeto, rel }) {
  const f = dentro(projeto, rel);
  let d = await rodar('git', ['-C', pasta(projeto), 'diff', 'HEAD', '--no-color', '--', f], { ok: [0, 128] });
  if (!d && fs.existsSync(f)) { const l = lerArquivo({ projeto, rel }); d = l.texto === undefined ? 'Arquivo novo (não é texto).' : l.texto.split('\n').map((x) => `+${x}`).join('\n'); }
  return { diff: d.length > 200_000 ? `${d.slice(0, 200_000)}\n… (cortado)` : d };
}
async function gitCommit({ projeto, mensagem }) {
  const m = String(mensagem || '').trim();
  if (!m) throw new Error('Escreva o que mudou.');
  await git(projeto, 'add', '-A');
  await rodar('git', ['-C', pasta(projeto), 'commit', '-m', m], { prazo: 50_000 }).catch((e) => { throw new Error(`O Git não salvou: ${e.message}`); });
  return { ok: true };
}
async function gitEnviar({ projeto }) {
  const e = await gitEstado({ projeto });
  return tarefa('Enviar ao GitHub', 'git', ['-C', pasta(projeto), 'push', ...(e.remoto ? [] : ['-u', 'origin', 'HEAD'])], pasta(projeto));
}
const gitReceber = ({ projeto }) => tarefa('Receber do GitHub', 'git', ['-C', pasta(projeto), 'pull', '--ff-only'], pasta(projeto));

// ---- Tarefas demoradas (clonar, enviar, terminal): a tela acompanha a saída ----
const tarefas = new Map();
function tarefa(nome, exe, args, cwd, aoFim) {
  for (const [id, t] of tarefas) if (t.fim && Date.now() - t.fim > 3600_000) tarefas.delete(id);
  if ([...tarefas.values()].filter((t) => !t.fim).length >= 12) throw new Error('Há comandos demais rodando. Pare algum antes.');
  const id = crypto.randomUUID();
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  for (const k of Object.keys(env)) if (/^(ELECTRON_|VSCODE_|CLAUDE)/i.test(k)) delete env[k];
  const proc = spawn(exe, args, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const t = { id, nome, cwd, proc, saida: '', ver: 1, inicio: Date.now(), fim: 0, ok: null };
  tarefas.set(id, t);
  const por = (d) => { t.saida = (t.saida + d.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')).slice(-120_000); t.ver++; };
  proc.stdout.setEncoding('utf8').on('data', por);
  proc.stderr.setEncoding('utf8').on('data', por);
  const acabou = (ok) => { if (t.fim) return; t.fim = Date.now(); t.ok = ok; t.ver++; aoFim?.(ok); };
  proc.on('error', (e) => { por(e.message); acabou(false); });
  proc.on('close', (c) => acabou(c === 0));
  return { tarefa: id };
}
function terminal({ projeto, comando }) {
  const c = String(comando || '').trim();
  if (!c || c.length > 8000) throw new Error('Escreva o comando.');
  const script = `[Console]::OutputEncoding=[Text.UTF8Encoding]::new();$OutputEncoding=[Console]::OutputEncoding;$ProgressPreference='SilentlyContinue'\n${c}\nif($LASTEXITCODE){exit $LASTEXITCODE}`;
  return tarefa(c, 'powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], pasta(projeto));
}
const verTarefa = (t) => ({ id: t.id, nome: t.nome, saida: t.saida, ver: t.ver, rodando: !t.fim, ok: t.ok, inicio: t.inicio });
async function lerTarefa({ id, ver }) {
  const t = tarefas.get(id);
  if (!t) throw new Error('Este comando já saiu da lista.');
  const ate = Date.now() + 15_000;
  while (t.ver === ver && !t.fim && Date.now() < ate) await new Promise((r) => setTimeout(r, 250));
  return verTarefa(t);
}
const listarTarefas = ({ projeto }) => [...tarefas.values()].filter((t) => !projeto || igual(t.cwd, projeto)).map((t) => ({ ...verTarefa(t), saida: '' })).reverse();
function pararTarefa({ id }) {
  const t = tarefas.get(id);
  if (t && !t.fim) spawn('taskkill', ['/PID', String(t.proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
  return { ok: true };
}
const pararTudo = () => { for (const t of tarefas.values()) pararTarefa(t); };

module.exports = { pasta, projetos, pastas, criarPasta, repos, clonar, abrirVscode, arquivos, lerArquivo, salvarArquivo, buscar, disco, pedacoDisco, gitEstado, gitDiff, gitCommit, gitEnviar, gitReceber, terminal, lerTarefa, listarTarefas, pararTarefa, pararTudo };
