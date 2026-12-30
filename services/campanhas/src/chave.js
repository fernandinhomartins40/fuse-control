// Chave da Fusai colada no painel (tela Chaves): o serviço busca pela rede interna e guarda só na memória.
const sso = require('./sso');

let chave = '';
async function buscar() {
  const url = process.env.PANEL_URL, segredo = process.env.CAMPANHAS_SSO_SECRET;
  if (!url || !segredo) return chave;
  const r = await fetch(`${url.replace(/\/$/, '')}/internal/ia`, { headers: { 'X-Fuse-Auth': sso.sign(segredo) }, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`painel respondeu ${r.status}`);
  chave = String((await r.json()).chave || '');
  return chave;
}
function iniciar() {
  const ir = () => buscar().catch((err) => console.error('[chave da IA]', err.message)); // painel reiniciando: fica com a anterior
  setTimeout(ir, 3000).unref();
  setInterval(ir, 60_000).unref();
}

module.exports = { atual: () => chave, buscar, iniciar };
