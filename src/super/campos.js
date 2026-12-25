// Campos dos formulários: a mesma descrição desenha o campo e lê o que foi enviado, já no tipo que o app espera.
// Formato: [chave, rótulo, tipo, opções]. A chave com ponto (owner.name) vira objeto dentro do corpo.
// O tipo arquivo vai para o app como texto (data:image/png;base64,...).
// Vazio não é enviado; com { nulo: true } vai null (serve para limpar) e com { vazio: true } vai "".
const { esc, pick } = require('./ui');

const str = (v) => String(v ?? '').trim();
const put = (o, path, v) => { const ks = path.split('.'); const last = ks.pop(); let x = o; for (const k of ks) x = x[k] ??= {}; x[last] = v; };
const decimal = (s) => Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
const isoLocal = (v) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? '' : new Date(d.getTime() - 3 * 3600_000).toISOString(); };

const TYPES = {
  texto: {}, area: { wide: true }, email: { attrs: 'type="email"' }, senha: { attrs: 'type="password" autocomplete="new-password"', raw: true }, url: { attrs: 'type="url"' }, oculto: {},
  int: { attrs: 'inputmode="numeric"', parse: (s) => { const n = s.replace(/\.(?=\d{3}\b)/g, ''); if (!/^-?\d+$/.test(n)) throw new Error('precisa ser um número inteiro'); return Number(n); } },
  dec: { attrs: 'inputmode="decimal"', show: (v) => String(v).replace('.', ','), parse: (s) => { const n = decimal(s); if (!Number.isFinite(n)) throw new Error('precisa ser um número'); return n; } },
  centavos: { attrs: 'inputmode="decimal" placeholder="0,00"', show: (v) => (Number(v) / 100).toFixed(2).replace('.', ','), parse: (s) => { const n = decimal(s.replace(/\s|R\$/g, '')); if (!Number.isFinite(n) || n < 0) throw new Error('precisa ser um valor em reais'); return Math.round(n * 100); } },
  reais: { attrs: 'inputmode="decimal" placeholder="0,00"', show: (v) => Number(v).toFixed(2).replace('.', ','), parse: (s) => { const n = decimal(s.replace(/\s|R\$/g, '')); if (!Number.isFinite(n) || n < 0) throw new Error('precisa ser um valor em reais'); return Math.round(n * 100) / 100; } },
  data: { attrs: 'type="date"', show: (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : isoLocal(v).slice(0, 10)), parse: (s) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error('data inválida'); return s; } },
  // Dia do formulário vira o fim daquele dia em Brasília.
  fimdodia: { attrs: 'type="date"', show: (v) => isoLocal(v).slice(0, 10), parse: (s) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error('data inválida'); return new Date(`${s}T23:59:59-03:00`).toISOString(); } },
  hora: { attrs: 'type="datetime-local"', show: (v) => isoLocal(v).slice(0, 16), parse: (s) => { const d = new Date(`${s}:00-03:00`); if (Number.isNaN(d.getTime())) throw new Error('data inválida'); return d.toISOString(); } },
  // Só o horário (19:00), sem data. O tipo hora é data e hora.
  relogio: { attrs: 'type="time"', parse: (s) => { if (!/^\d{2}:\d{2}$/.test(s)) throw new Error('horário inválido'); return s; } },
  lista: { wide: true, show: (v) => (Array.isArray(v) ? v.join('\n') : v), parse: (s) => s.split(/\n|,|;/).map((x) => x.trim()).filter(Boolean) },
  linhas: { wide: true, show: (v) => (Array.isArray(v) ? v.join('\n') : v), parse: (s) => s.split('\n').map((x) => x.trim()).filter(Boolean) },
  json: { wide: true, show: (v) => (typeof v === 'string' ? v : JSON.stringify(v, null, 2)), parse: (s) => { try { return JSON.parse(s); } catch { throw new Error('o texto não está no formato certo (JSON)'); } } },
};

const optionsOf = (o, data) => (typeof o.opcoes === 'function' ? o.opcoes(data) : Array.isArray(o.opcoes) ? o.opcoes : Object.entries(o.opcoes || {})).map((x) => { const [v, l] = Array.isArray(x) ? x : [x, x]; return [v, Array.isArray(l) ? l[0] : l]; });

function draw([key, label, type = 'texto', o = {}], values = {}, data = {}) {
  const from = pick(values, o.de || key);
  const value = from === undefined || from === null ? (typeof o.padrao === 'function' ? o.padrao(data) : o.padrao) : from;
  const name = `name="${esc(key)}"`;
  const req = o.req ? ' required' : '';
  const hint = o.dica ? `<small class="muted">${esc(o.dica)}</small>` : '';
  if (type === 'oculto') return `<input type="hidden" ${name} value="${esc(value ?? '')}">`;
  if (type === 'sim') return `<label class="check"><input type="checkbox" ${name} value="1"${value ? ' checked' : ''}> ${esc(label)}</label>${hint}`;
  if (type === 'arquivo') return `<label>${esc(label)}<input type="file" ${name} accept="${esc(o.aceita || '')}"${req}>${hint}</label>`;
  if (type === 'escolha') {
    const opts = optionsOf(o, data);
    if (value !== undefined && value !== null && value !== '' && !opts.some(([v]) => String(v) === String(value))) opts.unshift([value, String(value)]);
    if (!o.req && !opts.some(([v]) => v === '')) opts.unshift(['', o.nenhum || '—']);
    return `<label>${esc(label)}<select ${name}${req}>${opts.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(value ?? '') ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>${hint}</label>`;
  }
  if (type === 'varios') {
    const on = new Set((Array.isArray(value) ? value : []).map(String));
    return `<fieldset class="wide"><legend>${esc(label)}</legend><div class="checks many">${optionsOf(o, data).map(([v, l]) => `<label class="check"><input type="checkbox" ${name} value="${esc(v)}"${on.has(String(v)) ? ' checked' : ''}> ${esc(l)}</label>`).join('')}</div>${hint}</fieldset>`;
  }
  const t = TYPES[type];
  if (!t) throw new Error(`tipo de campo desconhecido: ${type}`);
  const shown = value === undefined || value === null || value === '' ? '' : t.show ? t.show(value) : value;
  const attrs = `${t.attrs || ''}${o.max ? ` maxlength="${o.max}"` : ''}${o.ex ? ` placeholder="${esc(o.ex)}"` : ''}${req}`;
  if (['area', 'lista', 'linhas', 'json'].includes(type)) return `<label class="wide">${esc(label)}<textarea ${name} rows="${o.linhas || (type === 'area' ? 3 : 5)}"${attrs ? ` ${attrs}` : ''}>${esc(shown)}</textarea>${hint}</label>`;
  return `<label${o.largo ? ' class="wide"' : ''}>${esc(label)}<input ${name} value="${esc(shown)}" ${attrs}>${hint}</label>`;
}

function read(fields, form) {
  const body = {};
  for (const [key, label, type = 'texto', o = {}] of fields) {
    const out = o.para || key;
    const given = form[key];
    if (type === 'sim') { put(body, out, given !== undefined); continue; }
    if (type === 'varios') { const list = given === undefined ? [] : [given].flat(); put(body, out, o.numeros ? list.map(Number) : list); continue; }
    const v = TYPES[type]?.raw ? String(given ?? '') : str(given);
    if (!v) {
      if (o.req) throw new Error(`Preencha o campo "${label}".`);
      if (o.nulo) put(body, out, null); else if (o.vazio) put(body, out, ['lista', 'linhas'].includes(type) ? [] : '');
      continue;
    }
    if (type === 'escolha') { put(body, out, o.numero ? Number(v) : v === 'true' ? true : v === 'false' ? false : v); continue; }
    try { put(body, out, TYPES[type]?.parse ? TYPES[type].parse(v) : v); } catch (e) { throw new Error(`Campo "${label}": ${e.message}.`); }
  }
  return body;
}

module.exports = { draw, read };
