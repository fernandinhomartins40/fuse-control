// Enquete do WhatsApp (comum ou quiz) que acompanha um envio: sai logo depois do texto e das mídias.
// Entrada (MCP, lote JSON): { pergunta, opcoes: [...], varias_respostas?, resposta_certa? }
//   resposta_certa = número da alternativa (1 = primeira) ou o texto dela; com ela, vira quiz.
// Guardada no envio como JSON: { name, options, selectable, correct } (correct = índice a partir de 0, ou null).
const MAX_OPTIONS = 12; // limite do WhatsApp

function parsePoll(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { throw new Error('enquete: formato inválido'); }
  }
  if (typeof v !== 'object' || Array.isArray(v)) throw new Error('enquete: informe { pergunta, opcoes }');
  // Aceita tanto o formato de entrada quanto o guardado.
  const name = String(v.pergunta ?? v.name ?? '').trim();
  const options = [].concat(v.opcoes ?? v.options ?? []).map((o) => String(o ?? '').trim()).filter(Boolean);
  if (!name) throw new Error('enquete: falta a "pergunta"');
  if (name.length > 255) throw new Error('enquete: a pergunta passa de 255 caracteres');
  if (options.length < 2) throw new Error('enquete: precisa de pelo menos 2 alternativas em "opcoes"');
  if (options.length > MAX_OPTIONS) throw new Error(`enquete: no máximo ${MAX_OPTIONS} alternativas`);
  if (options.some((o) => o.length > 100)) throw new Error('enquete: cada alternativa pode ter até 100 caracteres');
  const seen = new Set(options.map((o) => o.toLowerCase()));
  if (seen.size !== options.length) throw new Error('enquete: há alternativas repetidas');

  let correct = v.correct ?? null;
  const answer = v.resposta_certa;
  if (answer !== undefined && answer !== null && answer !== '') {
    const n = Number(answer);
    correct = Number.isInteger(n) && String(answer).trim() === String(n)
      ? n - 1
      : options.findIndex((o) => o.toLowerCase() === String(answer).trim().toLowerCase());
    if (!(correct >= 0 && correct < options.length)) throw new Error('enquete: "resposta_certa" deve ser o número (1 = primeira) ou o texto de uma alternativa');
  }
  const multiple = v.varias_respostas ?? (v.selectable !== undefined ? v.selectable !== 1 : false);
  if (correct !== null && multiple) throw new Error('enquete: quiz (com resposta_certa) aceita só uma resposta');
  // Várias respostas = pode marcar todas as alternativas (o WhatsApp pede um número entre 1 e o total).
  return { name, options, selectable: multiple ? options.length : 1, correct: correct === null ? null : Number(correct) };
}

const toJson = (p) => (p ? JSON.stringify(p) : null);
const fromJson = (s) => (s ? JSON.parse(s) : null);
// Para listas e respostas do MCP.
const view = (p) => (p ? { pergunta: p.name, opcoes: p.options, varias_respostas: p.selectable !== 1, ...(p.correct !== null ? { resposta_certa: p.correct + 1, quiz: true } : {}) } : undefined);

module.exports = { parsePoll, toJson, fromJson, view, MAX_OPTIONS };
