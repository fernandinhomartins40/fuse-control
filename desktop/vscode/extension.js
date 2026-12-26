// Fuse Remoto no VS Code: cada janela conta ao painel quais abas e plugins tem, e troca entre eles quando o dono toca no celular.
// Conecta sempre para fora (HTTPS), com a mesma chave do Fuse Remoto. Só executa as ações da lista abaixo.
const vscode = require('vscode');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PAINEL = process.env.FUSE_REMOTO_URL || 'https://painel.fuseagencia.com.br';
const ID = crypto.randomUUID();
const GRUPOS = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth'];

// [chave, nome, grupo, comandos]. Só aparece no celular o que existe neste VS Code.
const FIXOS = [
  ['claude', 'Claude Code', 'plugin', ['claude-vscode.sidebar.open']],
  ['claude_sessoes', 'Conversas do Claude', 'plugin', ['workbench.view.extension.claude-sessions-sidebar']],
  ['codex', 'Codex', 'plugin', ['chatgpt.openSidebar']],
  ['arquivos', 'Arquivos', 'plugin', ['workbench.view.explorer']],
  ['buscar', 'Buscar', 'plugin', ['workbench.view.search']],
  ['git', 'Git', 'plugin', ['workbench.view.scm']],
  ['terminal', 'Terminal', 'plugin', ['workbench.action.terminal.focus']],
  ['plugins', 'Loja de plugins', 'plugin', ['workbench.view.extensions']],
  ['claude_nova', 'Nova conversa do Claude', 'acao', ['claude-vscode.editor.open']],
  ['claude_campo', 'Escrever para o Claude', 'acao', ['claude-vscode.focus']],
  ['codex_nova', 'Nova conversa do Codex', 'acao', ['chatgpt.newCodexPanel']],
  ['so_aba', 'Só a aba (esconder o resto)', 'acao', ['workbench.action.closeSidebar', 'workbench.action.closeAuxiliaryBar', 'workbench.action.closePanel']],
  ['letra_maior', 'Letra maior', 'acao', ['workbench.action.zoomIn']],
  ['letra_menor', 'Letra menor', 'acao', ['workbench.action.zoomOut']],
  ['letra_normal', 'Letra normal', 'acao', ['workbench.action.zoomReset']],
  ['abrir_arquivo', 'Procurar arquivo', 'acao', ['workbench.action.quickOpen']],
  ['paleta', 'Todos os comandos', 'acao', ['workbench.action.showCommands']],
  ['salvar', 'Salvar', 'acao', ['workbench.action.files.save']],
  ['reabrir', 'Reabrir aba fechada', 'acao', ['workbench.action.reopenClosedEditor']],
];

const run = (cmd, ...args) => vscode.commands.executeCommand(cmd, ...args);
let botoes = new Map();

async function acharBotoes() {
  const existe = new Set(await vscode.commands.getCommands(true));
  const novo = new Map();
  for (const [k, nome, grupo, cmds] of FIXOS) if (existe.has(cmds[0])) novo.set(k, { nome, grupo, cmds: cmds.filter((c) => existe.has(c)) });
  // Os outros plugins que têm um painel próprio.
  for (const ext of vscode.extensions.all) {
    if (/^(vscode\.|anthropic\.claude-code|openai\.chatgpt)/i.test(ext.id)) continue;
    for (const c of Object.values(ext.packageJSON?.contributes?.viewsContainers || {}).flat()) {
      const cmd = `workbench.view.extension.${c?.id}`;
      if (c?.when || !existe.has(cmd)) continue;
      const nome = String(c.title || '').startsWith('%') ? ext.packageJSON.displayName || ext.id : c.title || ext.id;
      novo.set(`view:${c.id}`, { nome: String(nome), grupo: 'plugin', cmds: [cmd] });
    }
  }
  botoes = novo;
}

const pasta = () => vscode.workspace.workspaceFile || vscode.workspace.workspaceFolders?.[0]?.uri;
const estado = () => ({
  id: ID,
  nome: vscode.workspace.name || 'Sem pasta',
  foco: vscode.window.state.focused,
  abas: vscode.window.tabGroups.all.flatMap((g, gi) => g.tabs.map((t, i) => ({ g: gi, i, nome: t.label, ativa: t.isActive && g.isActive, visivel: t.isActive, alterada: t.isDirty }))).slice(0, 80),
  botoes: [...botoes].map(([k, b]) => ({ k, nome: b.nome, grupo: b.grupo })),
});

// A lista do celular pode estar um instante atrasada: a aba só vale se o nome bater.
function acharAba({ g, i, nome }) {
  const grupos = vscode.window.tabGroups.all;
  if (grupos[g]?.tabs[i]?.label === nome) return { g, i, aba: grupos[g].tabs[i] };
  for (const [gi, gr] of grupos.entries()) { const j = gr.tabs.findIndex((t) => t.label === nome); if (j >= 0) return { g: gi, i: j, aba: gr.tabs[j] }; }
  return null;
}

async function trazerParaFrente() {
  // Abrir a pasta que já está aberta só traz esta janela para a frente.
  if (!vscode.window.state.focused && pasta()) await run('vscode.openFolder', pasta(), { forceNewWindow: true });
}

async function fazer(e) {
  if (e.acao === 'fechar') { const a = acharAba(e); if (a) await vscode.window.tabGroups.close(a.aba); return; }
  await trazerParaFrente();
  if (e.acao === 'aba') {
    const a = acharAba(e);
    if (!a || a.g >= GRUPOS.length) return;
    await run(`workbench.action.focus${GRUPOS[a.g]}EditorGroup`);
    await run('workbench.action.openEditorAtIndex', a.i);
  } else if (e.acao === 'botao') {
    for (const c of botoes.get(e.k)?.cmds || []) await run(c);
  }
}

function activate(context) {
  let chave;
  try { chave = fs.readFileSync(path.join(process.env.APPDATA || '', 'FuseRemoto', 'token'), 'utf8').trim(); } catch { return; } // PC sem o Fuse Remoto
  const log = vscode.window.createOutputChannel('Fuse Remoto');
  const fim = new AbortController();
  const pedir = async (method, rota, body) => {
    const r = await fetch(PAINEL + rota, { method, headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.any([fim.signal, AbortSignal.timeout(40_000)]) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  };
  const avisar = () => pedir('POST', '/api/remoto/vscode', estado()).catch((e) => { if (!fim.signal.aborted) log.appendLine(`estado: ${e.message}`); });
  let timer;
  const mudou = () => { clearTimeout(timer); timer = setTimeout(avisar, 250); };
  const w = vscode.window;
  context.subscriptions.push(log, w.tabGroups.onDidChangeTabs(mudou), w.tabGroups.onDidChangeTabGroups(mudou), w.onDidChangeWindowState(mudou), vscode.workspace.onDidChangeWorkspaceFolders(mudou),
    vscode.extensions.onDidChange(async () => { await acharBotoes(); mudou(); }), { dispose: () => { clearTimeout(timer); fim.abort(); } });

  (async () => {
    await acharBotoes();
    await avisar();
    while (!fim.signal.aborted) {
      try {
        const r = await pedir('GET', `/api/remoto/vscode/comandos?id=${ID}`);
        if (r.conhecida === false) { await avisar(); await new Promise((s) => setTimeout(s, 1000)); }
        for (const e of r.acoes || []) { try { await fazer(e); } catch (err) { log.appendLine(`${e.acao}: ${err.message}`); } }
        if (r.acoes?.length) mudou();
      } catch (e) {
        if (fim.signal.aborted) return;
        log.appendLine(`comandos: ${e.message}`);
        await new Promise((s) => setTimeout(s, 5000));
      }
    }
  })();
}
module.exports = { activate };
