// STUB: substituído pelo branch feat/conector. Mesma interface da versão real.
async function call(app) {
  const e = new Error(`${app.id}: sem conector`);
  e.status = 501;
  throw e;
}
const appsWithConnector = () => [];
const capabilities = async () => ({ features: [] });

module.exports = { call, appsWithConnector, capabilities };
