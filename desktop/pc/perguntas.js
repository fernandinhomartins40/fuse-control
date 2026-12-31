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
module.exports = { deFormulario, conteudo };
