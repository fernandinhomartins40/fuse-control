// Formulário que uma IA ou um conector manda (JSON Schema simples) vira as perguntas da tela, e as escolhas do dono voltam no formato dele.
const opcoesDe = (v) => {
  const f = v.items || v, l = f.oneOf || f.anyOf || f.enum?.map((c, i) => ({ const: c, title: f.enumNames?.[i] })) || (v.type === 'boolean' ? [{ const: true, title: 'Sim' }, { const: false, title: 'Não' }] : []);
  return l.map((o) => ({ valor: o.const, label: String(o.title ?? o.const), description: o.description || '' }));
};
// "x_other" é a resposta livre de "x": a tela já tem esse campo em toda pergunta.
const campos = (schema) => { const p = schema?.properties || {}; return Object.entries(p).filter(([k]) => !(k.endsWith('_other') && p[k.slice(0, -6)])); };
const deFormulario = (schema) => campos(schema).map(([k, v]) => ({ question: [v.title || k, v.title && v.description].filter(Boolean).join('. '), multiSelect: v.type === 'array', opcional: Array.isArray(schema.required) && !schema.required.includes(k), options: opcoesDe(v).map(({ label, description }) => ({ label, description })) }));
function conteudo(schema, escolhas) {
  const out = {};
  campos(schema).forEach(([k, v], i) => {
    const l = (Array.isArray(escolhas?.[i]) ? escolhas[i] : []).map(String).filter(Boolean), ops = opcoesDe(v);
    const certas = ops.filter((o) => l.includes(o.label)).map((o) => o.valor), livres = l.filter((x) => !ops.some((o) => o.label === x));
    if (certas.length) out[k] = v.type === 'array' ? certas : certas[0];
    if (!livres.length) return;
    if (schema.properties[`${k}_other`]) out[`${k}_other`] = livres.join(', ');
    else if (!ops.length) out[k] = ['number', 'integer'].includes(v.type) ? Number(livres[0].replace(',', '.')) : v.type === 'array' ? livres : livres.join(', ');
  });
  return out;
}
// Como a tela mostra depois de respondida: o que foi escolhido, o que ficou de fora e o que o dono escreveu.
function respondida(pergunta, resposta) {
  const ops = (pergunta.options || []).map((o) => String(o.label ?? o));
  let resto = `, ${Array.isArray(resposta) ? resposta.join(', ') : resposta || ''}, `;
  const escolhidas = [];
  for (const o of [...ops].sort((a, b) => b.length - a.length)) if (resto.includes(`, ${o}, `)) { escolhidas.push(o); resto = resto.replace(`, ${o}, `, ', '); }
  return { tema: String(pergunta.header || ''), pergunta: String(pergunta.question || pergunta.title || ''), escolhidas: ops.filter((o) => escolhidas.includes(o)), outras: ops.filter((o) => !escolhidas.includes(o)), livre: resto.replace(/^(, ?)+|(, ?)+$/g, '').trim() };
}
// Codex: uma pergunta volta só com a resposta; várias, uma por linha ("pergunta: resposta"). Outro texto é conversa normal.
function daMensagem(lista, texto) {
  const t = String(texto || '').trim();
  if (!t) return null;
  if (lista.length === 1) return [respondida(lista[0], t)];
  const pos = lista.map((p) => t.indexOf(`${p.question}: `));
  if (pos.some((p, i) => p < 0 || (i && p <= pos[i - 1]))) return null;
  return lista.map((p, i) => respondida(p, t.slice(pos[i] + p.question.length + 2, pos[i + 1]).trim()));
}
module.exports = { deFormulario, conteudo, respondida, daMensagem };
