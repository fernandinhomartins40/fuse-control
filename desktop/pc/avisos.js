// Avisa o celular quando uma conversa do Claude ou do Codex termina ou para esperando permissão.
// Olha só a situação de cada conversa (a mesma lista que o Claude Code mantém); nenhum texto dela sai do computador.
const fs = require('fs');
const os = require('os');
const path = require('path');

const MINIMO = 30_000; // resposta rápida não precisa de aviso
const vistas = new Map(); // id -> quando a tela do celular olhou por último
const olhando = (id) => vistas.set(id, Date.now());

function doClaude(pasta = process.env.FUSE_PC_SESSOES || path.join(os.homedir(), '.claude', 'sessions')) {
  const out = [];
  let nomes = [];
  try { nomes = fs.readdirSync(pasta).filter((n) => n.endsWith('.json')); } catch { return out; }
  for (const n of nomes) {
    try {
      const s = JSON.parse(fs.readFileSync(path.join(pasta, n), 'utf8'));
      if (!s.sessionId || !s.cwd || !s.status || s.cwd.toLowerCase().startsWith(os.tmpdir().toLowerCase())) continue;
      process.kill(s.pid, 0); // programa já fechado: ignora
      out.push({ ia: 'claude', id: s.sessionId, pasta: s.cwd, estado: s.status === 'busy' ? 'trabalhando' : s.status === 'idle' ? 'parada' : 'esperando' });
    } catch { /* arquivo sendo gravado ou programa fechado */ }
  }
  return out;
}

// Compara com a volta anterior e devolve o que merece aviso.
function comparar(antes, agora, t = Date.now()) {
  const avisos = [];
  for (const c of agora) {
    const a = antes.get(c.id);
    const desde = a?.estado === 'trabalhando' || a?.estado === 'esperando' ? a.desde : t;
    if (a && a.estado !== c.estado && !(t - (vistas.get(c.id) || 0) < 20_000)) {
      const nome = c.ia === 'codex' ? 'Codex' : 'Claude';
      const projeto = path.win32.basename(c.pasta || '') || 'computador';
      const url = '/vscode';
      if (c.estado === 'esperando') avisos.push({ titulo: `${nome} espera você`, texto: `Projeto ${projeto}: precisa da sua permissão ou resposta.`, url, chave: `ia:${c.id}:espera`, janela: 120_000 });
      else if (c.estado === 'parada' && t - desde >= MINIMO) avisos.push({ titulo: `${nome} terminou`, texto: `Projeto ${projeto}, depois de ${Math.max(1, Math.round((t - desde) / 60_000))} min.`, url, chave: `ia:${c.id}:fim`, janela: 60_000 });
    }
    antes.set(c.id, { estado: c.estado, desde });
  }
  for (const id of antes.keys()) if (!agora.some((c) => c.id === id)) antes.delete(id);
  return avisos;
}

function vigiar(mandar, codex) {
  const antes = new Map();
  setInterval(() => {
    const lista = [...doClaude(), ...codex().map((c) => ({ ia: 'codex', ...c }))];
    for (const a of comparar(antes, lista)) mandar(a).catch(() => {});
  }, 4000).unref();
}

module.exports = { vigiar, comparar, doClaude, olhando };
