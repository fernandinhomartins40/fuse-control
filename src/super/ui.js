// Peças de tela dos super-admins. Tudo que vem de um app passa por esc(): só `html()` marca texto já seguro.
const views = require('../views');
const { esc, icon, plural } = views;

class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
const html = (s) => new Html(String(s ?? ''));
const safe = (v) => (v instanceof Html ? v.s : Array.isArray(v) ? v.map(safe).join('') : esc(v ?? ''));

const TZ = { timeZone: 'America/Sao_Paulo' };
const num = (v) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 }));
const money = (c) => (c === null || c === undefined || c === '' ? '—' : (Number(c) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const reais = (v) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const valid = (v) => v && !Number.isNaN(new Date(v).getTime());
// Data sem hora (aaaa-mm-dd) não pode passar pelo fuso, senão volta um dia.
const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v.split('-').reverse().join('/') : valid(v) ? new Date(v).toLocaleDateString('pt-BR', TZ) : '—');
const when = (v) => (valid(v) ? new Date(v).toLocaleString('pt-BR', { ...TZ, dateStyle: 'short', timeStyle: 'short' }) : '—');
const pct = (v) => (v === null || v === undefined ? '—' : `${num(v)}%`);
const bytes = (v) => { let n = Number(v || 0), i = 0; while (n >= 1024 && i < 4) { n /= 1024; i++; } return `${num(Math.round(n * 10) / 10)} ${['B', 'KB', 'MB', 'GB', 'TB'][i]}`; };
const yes = (v) => (v === null || v === undefined ? '—' : v ? 'Sim' : 'Não');

const pick = (o, path) => String(path).split('.').reduce((x, k) => (x === null || x === undefined ? undefined : x[k]), o);

const pill = (label, tone = '') => html(`<span class="pill ${esc(tone)}">${safe(label)}</span>`);
// Situação: {ACTIVE: ['Ativo', 'ok']}; valor que o painel não conhece aparece como veio.
const status = (map) => (v) => { if (v === null || v === undefined || v === '') return '—'; const [label, tone] = [map[v] ?? String(v)].flat(); return pill(label, tone); };
const label = (map) => (v) => map[v] ?? v ?? '—';
const muted = (v) => html(`<span class="muted">${safe(v)}</span>`);
const bold = (v) => html(`<b>${safe(v)}</b>`);
const lines = (...v) => html(v.filter((x) => x !== null && x !== undefined && x !== '' && x !== false).map(safe).join('<br>'));
const join = (...v) => html(v.filter(Boolean).map(safe).join(' '));
const text = (v, cls = 'muted') => html(`<p class="${cls}">${safe(v)}</p>`);
const notice = (v, tone = '') => html(`<p class="notice ${tone}">${safe(v)}</p>`);
const pre = (v) => html(`<pre class="json">${esc(typeof v === 'string' ? v : JSON.stringify(v, null, 2))}</pre>`);
// HTML vindo do app (modelo de e-mail): quadro isolado, sem script nem acesso ao painel.
const previa = (v) => html(`<iframe class="previa" sandbox="" title="Prévia" srcdoc="${esc(v ?? '')}"></iframe>`);
const ext = (href, l) => (/^https?:\/\//.test(href || '') ? html(`<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${safe(l)}</a>`) : '—');

const section = (title, ...body) => html(`<section><div class="sec-head"><h2>${safe(title)}</h2></div>${body.map(safe).join('')}</section>`);
const card = (...body) => html(`<div class="card">${body.map(safe).join('')}</div>`);
const fold = (title, ...body) => html(`<details class="fold"><summary>${safe(title)}</summary><div>${body.map(safe).join('')}</div></details>`);
const row = (...body) => html(`<div class="chips acts">${body.map(safe).join('')}</div>`);
const stats = (list) => html(`<div class="stats">${list.filter(Boolean).map(([l, v, tone = '', small = '']) => `<div class="card"><span>${safe(l)}</span><b class="${esc(tone)}">${safe(v ?? '—')}</b>${small ? `<small class="muted">${safe(small)}</small>` : ''}</div>`).join('')}</div>`);
const kv = (list) => html(`<div class="card"><div>${list.filter(Boolean).map(([l, v]) => `<p class="kv"><span>${safe(l)}</span><b>${safe(v === null || v === undefined || v === '' ? '—' : v)}</b></p>`).join('')}</div></div>`);

// Colunas: [título, chave ou função(linha), formato opcional]
const table = (rows, cols, { empty = 'Nada por aqui ainda.' } = {}) => {
  if (!rows?.length) return html(`<p class="muted">${safe(empty)}</p>`);
  const cell = (r, [head, get, fmt]) => { const v = typeof get === 'function' ? get(r) : pick(r, get); return `<td data-l="${esc(head)}">${safe(fmt ? fmt(v) : v === null || v === undefined || v === '' ? '—' : typeof v === 'boolean' ? yes(v) : v)}</td>`; };
  return html(`<div class="table"><table class="stack"><tr>${cols.map(([h]) => `<th>${esc(h)}</th>`).join('')}</tr>${rows.map((r) => `<tr>${cols.map((c) => cell(r, c)).join('')}</tr>`).join('')}</table></div>`);
};

// Mostra qualquer objeto do app (relatórios e diagnósticos sem formato fixo), sem esconder nada.
const NAMES = { id: 'Código', name: 'Nome', nome: 'Nome', email: 'E-mail', phone: 'Telefone', status: 'Situação', createdAt: 'Criado em', created_at: 'Criado em', updatedAt: 'Atualizado em', total: 'Total', count: 'Quantidade' };
const human = (k) => NAMES[k] || String(k).replace(/_/g, ' ').replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
function auto(v, depth = 0) {
  if (v === null || v === undefined || v === '') return html('—');
  if (typeof v === 'boolean') return html(yes(v));
  if (typeof v === 'number') return html(num(v));
  if (typeof v === 'string') return html(esc(/^\d{4}-\d{2}-\d{2}T/.test(v) ? when(v) : v));
  if (depth > 3) return pre(v);
  if (Array.isArray(v)) {
    if (!v.length) return html('<span class="muted">Nada.</span>');
    if (v.every((x) => x && typeof x === 'object' && !Array.isArray(x))) { const keys = [...new Set(v.flatMap(Object.keys))].slice(0, 12); return table(v, keys.map((k) => [human(k), (r) => auto(r[k], depth + 1)])); }
    return html(v.map((x) => safe(auto(x, depth + 1))).join(', '));
  }
  const entries = Object.entries(v);
  const flat = entries.filter(([, x]) => x === null || typeof x !== 'object');
  const deep = entries.filter(([, x]) => x !== null && typeof x === 'object');
  return html(`${flat.length ? kv(flat.map(([k, x]) => [human(k), auto(x, depth + 1)])) : ''}${deep.map(([k, x]) => `<details class="fold"${depth === 0 ? ' open' : ''}><summary>${esc(human(k))}</summary><div>${safe(auto(x, depth + 1))}</div></details>`).join('')}`);
}

module.exports = { Html, html, safe, esc, icon, plural, num, money, reais, day, when, pct, bytes, yes, pick, pill, status, label, muted, bold, lines, join, text, notice, pre, previa, ext, section, card, fold, row, stats, kv, table, auto, human };
