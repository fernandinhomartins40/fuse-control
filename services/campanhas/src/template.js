// Variáveis aceitas no texto (maiúsculas/minúsculas e espaços tanto faz):
// {nome} {primeiro_nome} {primeiro nome} {{nome}} [nome]  ->  primeiro nome da lista ("Maria")
// {nome_completo} {nome completo}                          ->  nome completo da lista ("Maria Silva")
// {periodo} {período} {saudacao}                           ->  "Bom dia" / "Boa tarde" / "Boa noite" (horário de Brasília)
const FULL_RE = /\{\{?\s*nome[\s_-]*completo\s*\}?\}|\[\s*nome[\s_-]*completo\s*\]/gi;
const FIRST_RE = /\{\{?\s*(?:primeiro[\s_-]*)?nome\s*\}?\}|\[\s*(?:primeiro[\s_-]*)?nome\s*\]/gi;

const PERIOD_RE = /\{\{?\s*(?:per[ií]odo|sauda[cç][aã]o)\s*\}?\}|\[\s*(?:per[ií]odo|sauda[cç][aã]o)\s*\]/gi;
const TZ = process.env.TZ || 'America/Sao_Paulo';

// 5h–11h59 Bom dia · 12h–17h59 Boa tarde · 18h–4h59 Boa noite
function greeting(date = new Date()) {
  const hour = Number(new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hourCycle: 'h23', timeZone: TZ }).format(date));
  if (hour >= 5 && hour < 12) return 'Bom dia';
  if (hour >= 12 && hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

// "MARIA" / "maria" -> "Maria"; mantém nomes já escritos com maiúsculas e minúsculas.
function tidy(word) {
  if (!word) return '';
  if (word === word.toUpperCase() || word === word.toLowerCase()) {
    return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
  }
  return word;
}

// vars: variáveis da pessoa na campanha ({ link: 'https://...', prazo: '30/12' } -> {link} {prazo}).
const varRe = (k) => new RegExp(`\\{\\{?\\s*${k}\\s*\\}?\\}`, 'gi');
const VAR_NAME = /^[a-z][a-z0-9_]{0,29}$/;
function fillVars(text, vars) {
  for (const [k, v] of Object.entries(vars || {})) if (VAR_NAME.test(k)) text = text.replace(varRe(k), () => String(v));
  return text;
}
// Sobrou alguma {variável} sem valor? (não pode chegar assim a ninguém)
const missingVar = (text) => /\{\{?\s*([a-z][a-z0-9_]*)\s*\}?\}/i.exec(text)?.[1] || null;

function renderText(template, name, date = new Date(), vars = null) {
  const full = String(name || '').trim().replace(/\s+/g, ' ');
  const first = tidy(full.split(' ')[0] || '');
  const fullTidy = full.split(' ').map((w) => (w.length > 2 ? tidy(w) : w.toLowerCase())).join(' ');
  let text = String(template || '')
    .replace(PERIOD_RE, greeting(date))
    .replace(FULL_RE, fullTidy ? first && fullTidy.replace(/^\S+/, first) : '')
    .replace(FIRST_RE, first);
  if (!full) {
    // Sem nome: evita "Olá , tudo bem?" e espaços duplos.
    text = text.replace(/[ \t]+([,.!?])/g, '$1').replace(/[ \t]{2,}/g, ' ');
  }
  return fillVars(text, vars).trim();
}

module.exports = { renderText, greeting, fillVars, missingVar, VAR_NAME };
