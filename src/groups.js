// Os dois painéis (Startups e Clientes) usam as mesmas telas; o grupo vem do endereço: /clientes/... ou sem prefixo.
const { registrable } = require('./monitor');

const GROUPS = ['startups', 'clientes'];
const groupOf = (x) => (x?.tipo === 'cliente' ? 'clientes' : 'startups');
const inGroup = (list, group) => list.filter((x) => groupOf(x) === group);
const prefix = (group) => (group === 'clientes' ? '/clientes' : '');
const both = (path) => [path, path === '/' ? '/clientes' : `/clientes${path}`];
const groupOfReq = (req) => (/^\/clientes(\/|$)/i.test(req.path) ? 'clientes' : 'startups');

// O alerta pertence a este app? As chaves são montadas em monitor.computeProblems.
function ownsAlert(app, key) {
  const [kind, ...rest] = key.split(':');
  const value = rest.join(':');
  if (kind === 'ctr') return rest[0] === app.vps && app.containers.some((p) => rest[1].startsWith(p));
  if (kind === 'site' || kind === 'ssl') return app.domains.includes(value);
  if (kind === 'reg') return app.domains.some((d) => registrable(d) === value);
  if (kind === 'deploy') return app.repo === value;
  if (kind === 'ai') return app.id === 'fusai';
  return false;
}

// Alerta sem dono (VPS, contêiner fora do catálogo) aparece nos dois painéis; domínio sem app, só em Startups.
function alertsFor(alerts, apps, group) {
  return alerts.filter((al) => {
    const owners = apps.filter((a) => ownsAlert(a, al.key));
    if (!owners.length) return group === 'startups' || !al.key.startsWith('reg:');
    return owners.some((a) => groupOf(a) === group);
  });
}

const stateFor = (state, group) => ({
  ...state, group, apps: inGroup(state.apps, group),
  openAlerts: alertsFor(state.openAlerts, state.apps, group),
  snoozedAlerts: alertsFor(state.snoozedAlerts || [], state.apps, group),
  closedAlerts: alertsFor(state.closedAlerts, state.apps, group).slice(0, 20),
});

module.exports = { GROUPS, groupOf, inGroup, prefix, both, groupOfReq, ownsAlert, alertsFor, stateFor };
