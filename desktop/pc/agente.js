// VS Code no celular: recebe os pedidos da tela /vscode do painel e faz tudo neste computador.
// Liga sempre para fora (HTTPS), com a mesma chave do Fuse Remoto. Só atende os métodos da lista abaixo.
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const CASA = process.env.FUSE_PC_CASA || path.join(process.env.APPDATA || os.homedir(), 'FuseRemoto');
const PAINEL = process.env.FUSE_REMOTO_URL || 'https://painel.fuseagencia.com.br';
const LOG = path.join(CASA, 'pc-log.txt');
function log(m) {
  try { fs.appendFileSync(LOG, `${new Date().toISOString()} ${m}\n`); if (fs.statSync(LOG).size > 1_000_000) fs.renameSync(LOG, `${LOG}.old`); } catch { /* sem disco */ }
}
process.on('uncaughtException', (e) => log(`erro: ${e.stack}`));
process.on('unhandledRejection', (e) => log(`erro: ${e?.stack || e}`));

const claude = require('./claude');
const codex = require('./codex');
const antigravity = require('./antigravity');
const pc = require('./pc');
const avisos = require('./avisos');
const IA = (n) => { const m = Object.hasOwn(IAS, n) && IAS[n]; if (!m) throw new Error('IA desconhecida.'); return m; };
const IAS = { claude, codex, antigravity };
const daConta = (metodo) => (a) => { const m = IA(a.ia || 'claude'); if (!m[metodo]) throw new Error('Isso ainda não existe para esta IA.'); return m[metodo](a); };
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

const METODOS = {
  projetos: () => pc.projetos(),
  pastas: pc.pastas, criarPasta: pc.criarPasta, repos: () => pc.repos(), clonar: pc.clonar, abrirVscode: pc.abrirVscode,
  arquivos: pc.arquivos, lerArquivo: pc.lerArquivo, salvarArquivo: pc.salvarArquivo, buscar: pc.buscar,
  disco: pc.disco, pedacoDisco: pc.pedacoDisco,
  gitEstado: pc.gitEstado, gitDiff: pc.gitDiff, gitCommit: pc.gitCommit, gitEnviar: pc.gitEnviar, gitReceber: pc.gitReceber,
  terminal: pc.terminal, lerTarefa: pc.lerTarefa, tarefas: pc.listarTarefas, pararTarefa: pc.pararTarefa,
  // Uma IA por vez: o Codex demora uns segundos para ligar e não segura a lista do Claude.
  conversas: ({ projeto, ia }) => IA(ia).listar(pc.pasta(projeto)),
  // Espera até 15 s por novidade: a resposta aparece no celular enquanto é escrita.
  async conversa({ ia, id, versao, limite }) {
    avisos.olhando(id);
    const m = IA(ia), ate = Date.now() + 15_000;
    while (versao && await m.versao(id) === versao) { if (Date.now() > ate) return { igual: true }; await dormir(300); }
    return m.ler(id, Math.min(Math.max(Number(limite) || 60, 20), 1000));
  },
  enviar: (a) => IA(a.ia).enviar({ ...a, caminho: a.id ? a.projeto : pc.pasta(a.projeto) }),
  responder: (a) => IA(a.ia).responder(a),
  pedaco: (a) => claude.pedaco(a),
  remoto: (a) => claude.remoto(a),
  ajustes: (a) => claude.ajustes({ ...a, caminho: a.id ? '' : pc.pasta(a.projeto) }),
  ajustar: (a) => claude.ajustar({ ...a, caminho: a.id ? '' : pc.pasta(a.projeto) }),
  contas: daConta('verContas'), trocarConta: daConta('trocarConta'), conferirConta: daConta('conferirConta'), entrarConta: daConta('entrarConta'), continuar: daConta('continuar'), paradas: daConta('paradas'), remotoGeral: daConta('remotoGeral'),
  parar: ({ ia, id }) => IA(ia).parar(id),
  pararTudo() { claude.pararTudo(); codex.pararTudo(); antigravity.pararTudo(); pc.pararTudo(); return { ok: true }; },
};

async function atender(p) {
  try {
    if (!Object.hasOwn(METODOS, p.metodo)) throw new Error('Pedido desconhecido. Atualize o programa do computador.');
    return { id: p.id, ok: true, dados: await METODOS[p.metodo](p.args || {}) };
  } catch (e) { return { id: p.id, ok: false, erro: String(e?.message || e).slice(0, 600) }; }
}

async function ligar() {
  const token = fs.readFileSync(path.join(CASA, 'token'), 'utf8').trim();
  const cab = { Authorization: `Bearer ${token}`, 'User-Agent': 'fuse-pc' };
  const responder = async (r) => {
    for (let i = 0; i < 3; i++) {
      try { const x = await fetch(`${PAINEL}/api/pc/resposta`, { method: 'POST', headers: { ...cab, 'Content-Type': 'application/json' }, body: JSON.stringify(r), signal: AbortSignal.timeout(30_000) }); if (x.ok || x.status < 500) return; } catch { /* tenta de novo */ }
      await dormir(500 * (i + 1));
    }
  };
  avisos.vigiar((a) => fetch(`${PAINEL}/api/pc/aviso`, { method: 'POST', headers: { ...cab, 'Content-Type': 'application/json' }, body: JSON.stringify(a), signal: AbortSignal.timeout(15_000) }),
    () => Object.entries({ codex, antigravity }).flatMap(([ia, m]) => [...m.conversas].map(([id, c]) => ({ ia, id, pasta: c.pasta || '', estado: c.pedidos.size ? 'esperando' : c.trabalhando ? 'trabalhando' : 'parada' }))));
  codex.iniciar();
  let falhas = 0;
  log('ligado');
  for (;;) {
    try {
      const r = await fetch(`${PAINEL}/api/pc/pedidos`, { headers: cab, signal: AbortSignal.timeout(35_000) });
      if (!r.ok) throw new Error(`painel respondeu ${r.status}`);
      for (const p of (await r.json()).pedidos || []) atender(p).then(responder);
      if (falhas) log('voltou');
      falhas = 0;
    } catch (e) {
      if (!falhas++) log(`sem painel: ${e.message}`);
      await dormir(Math.min(5000, 1000 * falhas));
    }
  }
}

module.exports = { METODOS, atender };
if (require.main === module) {
  // Só um por vez: o segundo sai sozinho.
  const trava = net.createServer(() => {});
  trava.on('error', () => process.exit(0));
  trava.listen(process.env.FUSE_PC_TRAVA || '\\\\.\\pipe\\fuse-pc', ligar);
}
