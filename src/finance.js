// Cálculos do financeiro, todos em centavos de BRL por mês. Funções puras (testadas em test/finance.test.js).

const monthly = (cents, period) => (period === 'anual' || period === 'year' ? Math.round(cents / 12) : cents);

// Receita de um app a partir de /billing/subscriptions do conector.
function revenueOf(subscriptions) {
  const r = { mrr_cents: 0, active: 0, past_due: 0, trialing: 0 };
  for (const s of subscriptions || []) {
    if (s.status === 'active') { r.active++; r.mrr_cents += monthly(Number(s.amount_cents) || 0, s.interval); }
    else if (s.status === 'past_due') r.past_due++;
    else if (s.status === 'trialing') r.trialing++;
  }
  return r;
}

// Venda avulsa: o que entrou em 30 dias num app sem mensalidade. Em app com mensalidade ativa o recebido já inclui as mensalidades,
// então somar os dois contaria o mesmo dinheiro duas vezes.
const oneTime = (rev30, mrr) => (mrr > 0 ? 0 : Number(rev30) || 0);

// Peso de cada app numa VPS = nº de contêineres dele no último relatório do agente.
// Sem relatório, divide igualmente entre os apps catalogados naquela VPS.
function vpsShares(apps, vps, report) {
  const onVps = apps.filter((a) => a.vps === vps);
  const counts = Object.fromEntries(onVps.map((a) => [a.id,
    (report?.containers || []).filter((c) => a.containers.some((p) => c.Names.startsWith(p))).length]));
  const total = Object.values(counts).reduce((s, n) => s + n, 0);
  return Object.fromEntries(onVps.map((a) => [a.id, total ? counts[a.id] / total : 1 / onVps.length]));
}

// Custo mensal por app. app_id: id do app (direto), "vps:A"/"vps:B" (rateado entre os apps da VPS) ou "geral" (só no total).
function allocateCosts(costs, apps, reports) {
  const perApp = Object.fromEntries(apps.map((a) => [a.id, 0]));
  let general = 0;
  for (const c of costs) {
    const m = monthly(c.amount_cents, c.period);
    if (perApp[c.app_id] !== undefined) perApp[c.app_id] += m;
    else if (/^vps:/.test(c.app_id)) {
      const shares = vpsShares(apps, c.app_id.slice(4), reports[c.app_id.slice(4)]?.data);
      for (const [id, f] of Object.entries(shares)) perApp[id] += m * f;
    } else general += m;
  }
  for (const id of Object.keys(perApp)) perApp[id] = Math.round(perApp[id]);
  return { perApp, general };
}

const brl = (cents) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

module.exports = { monthly, revenueOf, oneTime, vpsShares, allocateCosts, brl };
