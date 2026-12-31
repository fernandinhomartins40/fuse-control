// Arquivos da conversa, iguais nas três IAs: os que o celular manda, as imagens de dentro da mensagem e as que as ações devolvem.
// A tela recebe { nome, tam, ref }; `ref` só existe para arquivo que apareceu numa conversa, e só esses podem ser baixados por ela.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CASA = process.env.FUSE_PC_CASA || path.join(process.env.APPDATA || os.homedir(), 'FuseRemoto');
const RECEBIDOS = path.join(CASA, 'recebidos'); // ficam guardados: a conversa continua apontando para eles
const FOTOS = path.join(CASA, 'fotos'); // cópia das imagens que estão dentro das conversas; pode apagar, volta sozinha
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const MAX = 300 * 1024 * 1024;
const refs = new Map();
const resumir = (t) => crypto.createHash('sha1').update(t).digest('hex').slice(0, 20);

function publico(f) {
  const ref = resumir(f.toLowerCase());
  refs.set(ref, f);
  let tam = null; try { const st = fs.statSync(f); if (st.isFile()) tam = st.size; } catch { /* apagado ou movido */ }
  return { nome: path.basename(f), tam, ref };
}

// O nome sai de amostras do conteúdo: a mesma imagem é gravada uma vez só, sem reler tudo a cada atualização da tela.
const gravadas = new Set();
function imagem(tipo, dados) {
  if (!EXT[tipo] || typeof dados !== 'string' || !dados) return null;
  const meio = dados.length >> 1;
  const f = path.join(FOTOS, `imagem-${resumir(`${dados.length}:${dados.slice(0, 3000)}${dados.slice(meio, meio + 3000)}${dados.slice(-3000)}`)}.${EXT[tipo]}`);
  if (!gravadas.has(f)) {
    try { if (!fs.existsSync(f)) { fs.mkdirSync(FOTOS, { recursive: true }); fs.writeFileSync(f, Buffer.from(dados, 'base64')); } gravadas.add(f); } catch { return null; }
  }
  return publico(f);
}
const imagemUrl = (url) => { const m = /^data:(image\/[a-z]+);base64,/.exec(String(url || '').slice(0, 60)); return m && imagem(m[1], url.slice(m[0].length)); };

// ---- Arquivos que vêm do celular, em pedaços ----
const dentro = (f) => path.resolve(f).toLowerCase().startsWith(RECEBIDOS.toLowerCase() + path.sep);
const nomeLimpo = (n) => { const x = String(n || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(-120).replace(/^[. ]+|[. ]+$/g, '') || 'arquivo'; return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(x) ? `_${x}` : x; };
async function receber({ chave, nome, ini = 0, total, dados }) {
  if (!/^[0-9a-f]{24}$/.test(chave || '') || !Number.isSafeInteger(ini) || ini < 0 || !Number.isSafeInteger(total) || typeof dados !== 'string') throw new Error('Arquivo inválido.');
  if (total > MAX) throw new Error('Este arquivo passa de 300 MB.');
  const f = path.join(RECEBIDOS, chave, nomeLimpo(nome)), b = Buffer.from(dados, 'base64');
  if (ini + b.length > total) throw new Error('Arquivo inválido.');
  await fs.promises.mkdir(path.dirname(f), { recursive: true });
  const h = await fs.promises.open(f, ini ? 'r+' : 'w'); // o mesmo pedaço de novo cai no mesmo lugar
  try { if (ini > (await h.stat()).size) throw new Error('Faltou um pedaço do arquivo. Mande de novo.'); await h.write(b, 0, b.length, ini); } finally { await h.close(); }
  return ini + b.length === total ? { caminho: f, ...publico(f) } : { falta: total - ini - b.length };
}

// O caminho vai no fim da mensagem, e a IA abre o arquivo no próprio computador; a tela mostra o arquivo no lugar do caminho.
const ABRE = '<arquivos-do-celular>', FECHA = '</arquivos-do-celular>';
function juntar(texto, arquivos) {
  const l = (Array.isArray(arquivos) ? arquivos : []).slice(0, 20).map(String);
  if (!l.length) return texto;
  for (const f of l) if (!dentro(f) || !fs.existsSync(f)) throw new Error('Um dos arquivos não chegou ao computador. Anexe de novo.');
  return `${String(texto || '').trim()}\n\n${ABRE}\nArquivos que o dono anexou a esta mensagem pelo celular. Abra pelo caminho:\n${l.join('\n')}\n${FECHA}`.trim();
}
function separar(texto) {
  const t = String(texto || ''), i = t.lastIndexOf(ABRE);
  if (i < 0) return { texto: t, anexos: [] };
  const f = t.indexOf(FECHA, i), meio = t.slice(i + ABRE.length, f < 0 ? undefined : f);
  return { texto: (t.slice(0, i) + (f < 0 ? '' : t.slice(f + FECHA.length))).trim(), anexos: meio.split('\n').map((x) => x.trim()).filter((x) => path.isAbsolute(x) && dentro(x)).map(publico) };
}

// Até 1 MB de um arquivo. Não trava o programa enquanto lê: o arquivo pode estar num disco lento ou só na nuvem do OneDrive.
async function trecho(f, ini, tam) {
  let st; try { st = await fs.promises.stat(f); } catch { throw new Error('Este arquivo não está mais no computador.'); }
  if (!st.isFile()) throw new Error('Isso não é um arquivo.');
  const total = st.size, de = Math.min(Math.max(Number(ini) || 0, 0), total), b = Buffer.alloc(Math.min(Math.max(Number(tam) || 0, 0), 1024 * 1024, total - de));
  let fd; try { fd = await fs.promises.open(f, 'r'); } catch { throw new Error('O Windows não deixou ler este arquivo. Ele pode estar em uso por outro programa.'); }
  try { const { bytesRead } = await fd.read(b, 0, b.length, de); return { nome: path.basename(f), total, em: st.mtimeMs, dados: b.subarray(0, bytesRead).toString('base64') }; } finally { await fd.close(); }
}
async function pedaco({ ref, ini, tam }, reler) {
  if (!refs.has(ref)) await reler(); // o programa reiniciou depois que a tela abriu
  const f = refs.get(ref);
  if (!f) throw new Error('Não achei este arquivo na conversa.');
  return trecho(f, ini, tam);
}

function faxina() {
  try { for (const n of fs.readdirSync(FOTOS)) { const f = path.join(FOTOS, n); if (Date.now() - fs.statSync(f).mtimeMs > 30 * 86400_000) fs.unlinkSync(f); } } catch { /* ainda sem fotos */ }
}

module.exports = { publico, imagem, imagemUrl, receber, juntar, separar, trecho, pedaco, faxina, RECEBIDOS };
