// Artes em camadas do Estúdio (formato "zapfuse-arte", ver docs/arte-em-camadas.md): guardar, abrir e desenhar.
// O desenho no servidor usa o MESMO conversor do editor (public/arte.js + Fabric) numa página headless do Playwright,
// então o PNG salvo é igual ao que a pessoa vê. A imagem final vai para Mídias, na pasta da marca.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const db = require('./db');
const media = require('./media');
const studio = require('./studio');

const sql = db.raw;
sql.exec(`
  CREATE TABLE IF NOT EXISTS studio_artes (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    brand_id   INTEGER NOT NULL REFERENCES studio_brands(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    doc        TEXT NOT NULL,           -- JSON "zapfuse-arte"
    media_id   INTEGER,                 -- PNG da arte em Mídias (também é a miniatura)
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE INDEX IF NOT EXISTS idx_artes_brand ON studio_artes(user_id, brand_id);
`);

const FABRIC_JS = require.resolve('fabric'); // dist/index.min.js (build de navegador, window.fabric)
const FABRIC_EXT_JS = path.join(path.dirname(FABRIC_JS), '..', 'dist-extensions', 'fabric-extensions.min.js'); // guias inteligentes
const ARTE_JS = path.join(__dirname, '..', 'public', 'arte.js');
const MAX_DOC = 1.5 * 1024 * 1024;
const MAX_IMG = 25 * 1024 * 1024;

// ---- Validação: a arte vem do navegador ou de um agente de IA; nada de caminho de disco nem link externo ----
function walk(list, fn, depth = 0) {
  if (depth > 6) throw new Error('Grupos dentro de grupos demais (máximo 6 níveis)');
  for (const l of list) {
    if (!l || typeof l !== 'object' || Array.isArray(l)) throw new Error('Cada camada precisa ser um objeto');
    fn(l);
    if (l.tipo === 'grupo') walk(Array.isArray(l.camadas) ? l.camadas : [], fn, depth + 1);
  }
}
// "midia:12", "#12", "12", "/api/media/12/file" ou o nome do arquivo em Mídias. Só imagens do próprio usuário.
function findImage(uid, src) {
  const s = String(src || '').trim();
  const url = s.match(/^\/api\/media\/(\d+)\/file$/) || s.match(/^midia:(\d+)$/);
  const m = media.findByRef(uid, url ? url[1] : s);
  if (!m || m.kind !== 'image') throw new Error(`Imagem não encontrada em Mídias: "${s.slice(0, 80)}"`);
  return m;
}
const isData = (s) => /^data:image\/(png|jpeg|webp|gif);base64,/.test(String(s));
// Páginas da arte: versão 1 = uma página; versão 2 (carrossel) = "paginas": [{ fundo, camadas }].
const pages = (doc) => (Array.isArray(doc.paginas) ? doc.paginas : [doc]);
// Visita toda imagem (fundo e camadas, de todas as páginas); fn devolve o novo src.
function eachImage(doc, fn) {
  for (const p of pages(doc)) {
    walk(p.camadas, (l) => { if (l.tipo === 'imagem') l.src = fn(l.src); });
    if (p.fundo && typeof p.fundo === 'object' && p.fundo.imagem) p.fundo.imagem = fn(p.fundo.imagem);
  }
}
function parse(doc) {
  if (typeof doc === 'string') {
    if (doc.length > MAX_DOC) throw new Error('Arte grande demais');
    try { doc = JSON.parse(doc); } catch { throw new Error('A arte não é um JSON válido'); }
  }
  if (!doc || typeof doc !== 'object' || doc.formato !== 'zapfuse-arte') throw new Error('Não é uma arte do ZapFuse (falta "formato": "zapfuse-arte")');
  if (![1, 2].includes(Number(doc.versao))) throw new Error('Versão da arte não suportada (use "versao": 1, ou 2 para carrossel)');
  const W = Number(doc.largura);
  const H = Number(doc.altura);
  if (!(W >= 16 && W <= 5000 && H >= 16 && H <= 5000)) throw new Error('"largura" e "altura" vão de 16 a 5000');
  if (doc.paginas !== undefined && !(Array.isArray(doc.paginas) && doc.paginas.length >= 1 && doc.paginas.length <= 20)) throw new Error('"paginas" precisa ser uma lista de 1 a 20 páginas');
  if (!pages(doc).every((p) => p && typeof p === 'object' && Array.isArray(p.camadas))) throw new Error('"camadas" precisa ser uma lista');
  return doc;
}
function prepare(uid, doc) {
  doc = parse(doc);
  let count = 0;
  for (const p of pages(doc)) {
    walk(p.camadas, (l) => {
      if (++count > 500) throw new Error('Camadas demais (máximo 500 somando as páginas)');
      if (typeof l.texto === 'string' && l.texto.length > 5000) throw new Error('Texto longo demais numa camada (máximo 5000 letras)');
    });
  }
  eachImage(doc, (src) => (isData(src) ? src : `midia:${findImage(uid, src).id}`));
  if (JSON.stringify(doc).length > MAX_DOC) throw new Error('Arte grande demais');
  return doc;
}

// ---- Fontes enviadas pelo usuário (TTF, OTF, WOFF, WOFF2), em uploads/<usuário>/fontes ----
const FONT_EXT = { '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2' };
const fontDir = (uid) => { const d = path.join(media.userDir(uid), 'fontes'); fs.mkdirSync(d, { recursive: true }); return d; };
const familyOf = (file) => path.basename(file, path.extname(file)).replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
const fonts = (uid) => fs.readdirSync(fontDir(uid)).filter((f) => FONT_EXT[path.extname(f).toLowerCase()])
  .map((f) => ({ family: familyOf(f), file: f, url: `/api/studio/fonts/${encodeURIComponent(f)}` }));
function fontFile(uid, file) {
  const f = path.basename(String(file || ''));
  const full = path.join(fontDir(uid), f);
  return FONT_EXT[path.extname(f).toLowerCase()] && fs.existsSync(full) ? full : null;
}
function addFont(uid, file) {
  if (!file?.buffer) throw new Error('Envie o arquivo da fonte');
  const name = media.cleanName(Buffer.from(file.originalname || '', 'latin1').toString('utf8'));
  const ext = path.extname(name).toLowerCase();
  const magic = file.buffer.subarray(0, 4).toString('latin1');
  const ok = { '.ttf': ['\0\x01\0\0', 'true'], '.otf': ['OTTO', '\0\x01\0\0'], '.woff': ['wOFF'], '.woff2': ['wOF2'] }[ext];
  if (!ok || !ok.includes(magic)) throw new Error('Envie uma fonte TTF, OTF, WOFF ou WOFF2');
  if (fonts(uid).length >= 60) throw new Error('Limite de 60 fontes. Apague alguma antes.');
  const family = familyOf(name).slice(0, 60);
  if (!family) throw new Error('Dê um nome ao arquivo da fonte');
  fs.writeFileSync(path.join(fontDir(uid), family + ext), file.buffer);
  return fonts(uid).find((f) => f.family === family);
}
function removeFont(uid, file) {
  const full = fontFile(uid, file);
  if (!full) throw new Error('Fonte não encontrada');
  fs.rmSync(full, { force: true });
  return { ok: true };
}

// ---- Desenho no servidor (Playwright + Fabric + public/arte.js) ----
let browserP = null;
let idle = null;
let queue = Promise.resolve();
async function browser() {
  clearTimeout(idle);
  idle = setTimeout(() => { const b = browserP; browserP = null; b?.then((x) => x.close()).catch(() => {}); }, 120000);
  if (!browserP) {
    const { chromium } = require('playwright');
    browserP = chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
      .catch(() => chromium.launch({ headless: true, channel: 'msedge' })) // máquina Windows sem o Chromium do Playwright
      .catch((err) => { browserP = null; throw err; });
  }
  return browserP;
}
const dataUrl = (file, mime) => `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;

// Devolve o arquivo da arte: png (padrão) ou jpg de uma página (o.pagina, a partir de 0; o.escala para prévia),
// ou pdf com todas as páginas.
async function render(uid, doc, format = 'png', o = {}) {
  doc = prepare(uid, doc);
  const srcs = {};
  const used = new Set();
  eachImage(doc, (src) => {
    if (src && !srcs[src] && !isData(src)) {
      const m = findImage(uid, src);
      if (m.size > MAX_IMG) throw new Error(`"${m.name}" é grande demais para a arte (máximo 25 MB)`);
      srcs[src] = dataUrl(media.fullPath(uid, m), m.mime || 'image/png');
    }
    return src;
  });
  for (const p of pages(doc)) walk(p.camadas, (l) => { if (l.tipo === 'texto' && l.fonte) used.add(String(l.fonte)); });
  const own = Object.fromEntries(fonts(uid).filter((f) => used.has(f.family)).map((f) => [f.family, dataUrl(path.join(fontDir(uid), f.file), FONT_EXT[path.extname(f.file).toLowerCase()])]));
  const kind = format === 'png' ? 'png' : 'jpeg';
  const which = format === 'pdf' ? pages(doc).map((_, i) => i) : [Math.min(pages(doc).length - 1, Math.max(0, Math.floor(Number(o.pagina) || 0)))];
  const job = queue.then(async () => {
    const page = await (await browser()).newPage();
    try {
      // Só as fontes do Google saem para a internet; imagens já vão dentro da página.
      await page.route('**/*', (r) => (/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(r.request().url()) ? r.continue() : r.abort()));
      await page.setContent('<!DOCTYPE html><html><head><meta charset="utf-8"></head><body></body></html>');
      await page.addScriptTag({ path: FABRIC_JS });
      await page.addScriptTag({ path: ARTE_JS });
      const out = [];
      for (const i of which) {
        const url = await Promise.race([
          page.evaluate(([d, s, f, k, opt]) => window.Arte.render(d, { src: (x) => s[x] || x, fonts: f, ...opt }, k), [doc, srcs, own, kind, { pagina: i, escala: o.escala || 1 }]),
          new Promise((_, no) => setTimeout(() => no(new Error('A arte demorou demais para desenhar')), 60000)),
        ]);
        out.push(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
      }
      return out;
    } finally { await page.close().catch(() => {}); }
  });
  queue = job.catch(() => {});
  const bufs = await job;
  return format === 'pdf' ? pdfFromJpeg(bufs, doc.largura, doc.altura) : bufs[0];
}

// PDF com uma página por imagem (JPEG embutido), sem biblioteca: 1 px = 0,75 pt (96 dpi).
function pdfFromJpeg(jpgs, w, h) {
  jpgs = [].concat(jpgs);
  const W = (w * 0.75).toFixed(2);
  const H = (h * 0.75).toFixed(2);
  const draw = `q ${W} 0 0 ${H} 0 0 cm /I0 Do Q`;
  const parts = [];
  const offs = [];
  let len = 0;
  const put = (x) => { const b = Buffer.isBuffer(x) ? x : Buffer.from(x, 'latin1'); parts.push(b); len += b.length; };
  const obj = (i, body) => { offs[i] = len; put(`${i} 0 obj\n`); body(); put('\nendobj\n'); };
  const n = 2 + jpgs.length * 3; // catálogo, páginas e, por página: página, imagem e desenho
  const at = (k) => 3 + k * 3;
  put('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => put(`<< /Type /Pages /Kids [${jpgs.map((_, k) => `${at(k)} 0 R`).join(' ')}] /Count ${jpgs.length} >>`));
  jpgs.forEach((jpg, k) => {
    const p = at(k);
    obj(p, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /I0 ${p + 1} 0 R >> >> /Contents ${p + 2} 0 R >>`));
    obj(p + 1, () => { put(`<< /Type /XObject /Subtype /Image /Width ${Math.round(w)} /Height ${Math.round(h)} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`); put(jpg); put('\nendstream'); });
    obj(p + 2, () => put(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
  });
  const xref = len;
  put(`xref\n0 ${n + 1}\n0000000000 65535 f \n${offs.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${n + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(parts);
}

// ---- Guardar e abrir ----
const row = (uid, id) => sql.prepare('SELECT * FROM studio_artes WHERE id = ? AND user_id = ?').get(Number(id), uid);
const out = (a, withDoc = false) => {
  const m = a.media_id ? media.get(a.user_id, a.media_id) : null;
  return { id: a.id, marca: a.brand_id, nome: a.name, midia: m ? { ...media.out(m), url: `/api/media/${m.id}/file?v=${encodeURIComponent(a.updated_at)}` } : null, atualizada: a.updated_at, ...(withDoc ? { arte: JSON.parse(a.doc) } : {}) };
};
const list = (uid, brandId) => sql.prepare('SELECT * FROM studio_artes WHERE user_id = ? AND (? IS NULL OR brand_id = ?) ORDER BY updated_at DESC, id DESC LIMIT 200')
  .all(uid, brandId ? Number(brandId) : null, brandId ? Number(brandId) : null).map((a) => out(a));
function get(uid, id) {
  const a = row(uid, id);
  if (!a) throw new Error('Arte não encontrada');
  return out(a, true);
}
const cleanTitle = (s, fb) => String(s || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 80) || fb;

// Desenha, grava o PNG em Mídias (mesma mídia ao atualizar) e guarda o JSON.
async function save(uid, { id, brand, nome, arte: doc }) {
  const old = id ? row(uid, id) : null;
  if (id && !old) throw new Error('Arte não encontrada');
  const b = studio.brand(uid, old ? old.brand_id : brand);
  doc = prepare(uid, doc);
  const png = await render(uid, doc, 'png');
  const name = cleanTitle(nome, old?.name || `Arte ${new Date().toLocaleString('pt-BR').replace(/[/:]/g, '-').replace(',', '')}`);
  let m = old?.media_id ? media.get(uid, old.media_id) : null;
  if (m) {
    fs.writeFileSync(media.fullPath(uid, m), png);
    sql.prepare('UPDATE media SET size = ? WHERE id = ?').run(png.length, m.id);
  } else {
    m = media.addBuffer(uid, `${name}.png`, png);
    media.move(uid, [m.id], studio.brandOut(uid, b).folder);
  }
  const json = JSON.stringify(doc);
  if (old) sql.prepare("UPDATE studio_artes SET name = ?, doc = ?, media_id = ?, updated_at = datetime('now', 'localtime') WHERE id = ?").run(name, json, m.id, old.id);
  else id = sql.prepare('INSERT INTO studio_artes (user_id, brand_id, name, doc, media_id) VALUES (?, ?, ?, ?, ?)').run(uid, b.id, name, json, m.id).lastInsertRowid;
  return get(uid, old ? old.id : id);
}
function remove(uid, id) {
  if (!row(uid, id)) throw new Error('Arte não encontrada');
  sql.prepare('DELETE FROM studio_artes WHERE id = ? AND user_id = ?').run(Number(id), uid);
  return { ok: true }; // o PNG continua em Mídias
}
// Exporta a arte salva para Mídias (pasta da marca): png/jpg = um arquivo por página (nome-01.png...), pdf = um arquivo.
async function exportMedia(uid, id, formato = 'png') {
  const a = get(uid, id);
  const f = ['png', 'jpg', 'pdf'].includes(formato) ? formato : 'png';
  const folder = studio.brandOut(uid, studio.brand(uid, a.marca)).folder;
  const n = pages(a.arte).length;
  const out = [];
  for (const i of f === 'pdf' ? [0] : [...Array(n).keys()]) {
    const buf = await render(uid, a.arte, f, { pagina: i });
    const m = media.addBuffer(uid, `${a.nome}${f !== 'pdf' && n > 1 ? `-${String(i + 1).padStart(2, '0')}` : ''}.${f}`, buf);
    media.move(uid, [m.id], folder);
    out.push(media.out(media.get(uid, m.id)));
  }
  return out;
}

// ---- Modelos prontos (public/modelos/*.json): "$primaria", "$fonte_titulo", "$logo"... viram as cores, fontes e logo da marca ----
const MODELOS_DIR = path.join(__dirname, '..', 'public', 'modelos');
const GOOGLE_FONTS = path.join(__dirname, '..', 'public', 'fonts-google.json');
let modelCache = null;
function modelFiles() {
  modelCache ||= fs.readdirSync(MODELOS_DIR).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(fs.readFileSync(path.join(MODELOS_DIR, f), 'utf8')));
  return modelCache;
}
const lum = (hex) => { const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
const full = (h) => (h.length === 4 ? '#' + [...h.slice(1)].map((c) => c + c).join('') : h).toUpperCase();
// Cores e fontes da marca, lidas do guia (o mesmo que o kit da marca no editor faz).
function brandKit(uid, b) {
  const txt = `${b.colors} ${b.about}`;
  const colors = [...new Set((txt.match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi) || []).map(full))];
  let google = [];
  try { google = JSON.parse(fs.readFileSync(GOOGLE_FONTS, 'utf8')).map((f) => f[0]); } catch { /* sem catálogo */ }
  const fontsIn = google.filter((f) => new RegExp(`(^|[^\\p{L}])${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\p{L}]|$)`, 'iu').test(txt));
  const sorted = [...colors].sort((x, y) => lum(x) - lum(y));
  const primaria = colors[0] || '#4B44B8';
  const secundaria = colors[1] || '#FFC93C';
  const dark = (h, k) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(h.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('').toUpperCase();
  // Escuro: a cor mais escura do guia; se for a própria primária, uma versão mais funda dela (o brilho da primária aparece).
  const escuro = sorted[0] && lum(sorted[0]) < 0.06 && sorted[0] !== primaria ? sorted[0] : lum(primaria) < 0.2 ? dark(primaria, 0.42) : '#15172E';
  const claro = sorted.at(-1) && lum(sorted.at(-1)) > 0.85 ? sorted.at(-1) : '#FFFFFF';
  const sobre = (c) => (lum(c) > 0.4 ? escuro : '#FFFFFF');
  const destaque = colors[2] || secundaria;
  const logo = studio.brandOut(uid, b).assets.find((m) => m.role === 'logo');
  return {
    cores: { primaria, secundaria, destaque, escuro, claro, sobre_primaria: sobre(primaria), sobre_secundaria: sobre(secundaria), sobre_destaque: sobre(destaque) },
    fontes: { fonte_titulo: fontsIn[0] || 'Bricolage Grotesque', fonte_texto: fontsIn[1] || fontsIn[0] || 'Inter' },
    logo: logo ? `midia:${logo.id}` : null,
  };
}
// Troca "$nome" (ou "$nome@40" = cor com 40% de opacidade) pelos valores da marca; sem logo, a camada do logo sai.
function applyBrand(doc, kit) {
  const json = JSON.stringify(doc).replace(/"\$(\w+)(?:@(\d{1,3}))?"/g, (all, k, a) => {
    if (kit.cores[k]) return JSON.stringify(a ? kit.cores[k] + Math.round((Math.min(100, Number(a)) / 100) * 255).toString(16).padStart(2, '0').toUpperCase() : kit.cores[k]);
    if (kit.fontes[k]) return JSON.stringify(kit.fontes[k]);
    if (k === 'logo') return kit.logo ? JSON.stringify(kit.logo) : '"$logo"';
    return all;
  });
  const out = JSON.parse(json);
  delete out.modelo;
  const drop = (list) => list.filter((l) => !(l.tipo === 'imagem' && l.src === '$logo')).map((l) => (l.tipo === 'grupo' ? { ...l, camadas: drop(l.camadas || []) } : l));
  for (const p of pages(out)) p.camadas = drop(p.camadas);
  return out;
}
const flat = (list) => list.flatMap((l) => (l.tipo === 'grupo' ? [l, ...flat(l.camadas || [])] : [l]));
const modelOut = (m) => ({
  id: m.modelo.id, nome: m.modelo.nome, tipo: m.modelo.tipo, descricao: m.modelo.descricao, largura: m.largura, altura: m.altura, paginas: pages(m).length,
  camadas: pages(m).flatMap((p, i) => flat(p.camadas).filter((l) => l.nome).map((l) => ({ pagina: i + 1, nome: l.nome, tipo: l.tipo, ...(l.texto ? { texto: l.texto } : {}) }))),
});
// Lista dos modelos; com marca, cada um já vem com as cores, fontes e logo dela (pronto para abrir).
function modelos(uid, brandId) {
  const kit = brandId ? brandKit(uid, studio.brand(uid, brandId)) : null;
  return modelFiles().map((m) => ({ ...modelOut(m), ...(kit ? { arte: applyBrand(m, kit) } : {}) }));
}
function modelo(uid, brandId, ref) {
  const s = String(ref || '').trim().toLowerCase();
  const m = modelFiles().find((x) => x.modelo.id === s) || modelFiles().find((x) => x.modelo.nome.toLowerCase() === s) || modelFiles().find((x) => x.modelo.tipo === s);
  if (!m) throw new Error(`Modelo "${String(ref).slice(0, 40)}" não existe. Modelos: ${modelFiles().map((x) => x.modelo.id).join(', ')}`);
  return applyBrand(m, brandKit(uid, studio.brand(uid, brandId)));
}

// ---- Remover fundo de uma imagem (rembg, modelo u2net; roda em Python fora do Node) ----
const PYTHON = () => process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const REMBG_SCRIPT = () => process.env.REMBG_SCRIPT || path.join(__dirname, '..', 'scripts', 'sem-fundo.py');
const NOT_INSTALLED = 'Remover fundo ainda não está instalado neste servidor (falta o rembg). Chega na próxima atualização.';
async function removeBg(uid, mediaId) {
  const m = media.get(uid, Number(mediaId));
  if (!m || m.kind !== 'image') throw new Error('Imagem não encontrada em Mídias');
  if (m.size > MAX_IMG) throw new Error('Imagem grande demais (máximo 25 MB)');
  const dst = path.join(os.tmpdir(), `zf-semfundo-${crypto.randomBytes(6).toString('hex')}.png`);
  try {
    await new Promise((ok, no) => {
      let err = '';
      const ch = spawn(PYTHON(), [REMBG_SCRIPT(), media.fullPath(uid, m), dst], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
      const t = setTimeout(() => { ch.kill(); no(new Error('Remover fundo demorou demais. Tente uma imagem menor.')); }, 180000);
      ch.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
      ch.on('error', () => { clearTimeout(t); no(new Error(NOT_INSTALLED)); });
      ch.on('close', (code) => {
        clearTimeout(t);
        if (code === 0 && fs.existsSync(dst)) return ok();
        no(new Error(/No module named|ModuleNotFoundError|ImportError|not found|não encontrado/i.test(err) || code === 9009 ? NOT_INSTALLED : 'Não consegui remover o fundo desta imagem.'));
      });
    });
    const png = fs.readFileSync(dst);
    if (png.subarray(1, 4).toString('latin1') !== 'PNG') throw new Error('Não consegui remover o fundo desta imagem.');
    const r = media.addBuffer(uid, `${path.basename(m.name, path.extname(m.name))}-sem-fundo.png`, png);
    if (m.folder) media.move(uid, [r.id], m.folder);
    return media.out(media.get(uid, r.id));
  } finally { fs.rmSync(dst, { force: true }); }
}

module.exports = { prepare, parse, render, pdfFromJpeg, pages, eachImage, list, get, save, remove, exportMedia, modelos, modelo, fonts, fontFile, addFont, removeFont, removeBg, FABRIC_JS, FABRIC_EXT_JS, FONT_EXT };
