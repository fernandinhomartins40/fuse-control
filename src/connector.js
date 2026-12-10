// STUB: substituído pelo branch feat/conector (cliente assinado do contrato Fuse Admin v1).
// Interface usada pelas áreas do painel:
//   appsWithConnector(apps) -> apps que têm conector configurado
//   call(app, method, path, body?) -> JSON da resposta; lança Error com .status em falha
function appsWithConnector() {
  return [];
}

async function call(app) {
  const err = new Error(`App ${app?.id} sem conector`);
  err.status = 501;
  throw err;
}

module.exports = { appsWithConnector, call };
