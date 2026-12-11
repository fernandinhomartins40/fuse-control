// Semente da esteira: inventário levantado em 09/12/2026 (GitHub x VPS).
const STAGES = ['ideia', 'desenvolvimento', 'beta', 'produção', 'pausado', 'arquivado'];

// Repositórios com código em 2026 que não rodam nas VPS.
const DEV = ['fusecanva', 'anychat', 'fusemovie', 'fuseopenphoto', 'PIE-ProjectIntelligenceEngine', 'Flowcraft', 'culturaviva',
  'gymflow', 'cidadi', 'tagarelinha', 'yuke', 'fusemecanico', 'moria-6df9f9ce', 'pdv', 'my-progress-tracker',
  'alessandrocentroautomotivo', 'panic-som-auto-center', 'fanfarra-sync', 'dynamic-led-display', 'fuse-menu',
  'ChronosNews', 'fuseofertas', 'cursos', 'voxcelular'];
const DEV_CLIENTS = new Set(['alessandrocentroautomotivo', 'panic-som-auto-center', 'voxcelular']);
// Repositórios vazios (só o nome criado).
const EMPTY = ['codefuse', 'orbemaps', 'Yuke2026', 'urbanews', 'VPSLM', 'livros', 'aflora', 'ArtForge', 'serfit', 'fusecode',
  'Gymflow-', 'infobitplay2026', 'cidadon', 'camaracidada', 'stacki2', 'bunofertas'];

function seedRows(apps) {
  return [
    ...apps.map((a) => ({ repo: a.repo, nome: a.name, tipo: a.tipo, etapa: 'produção' })),
    ...DEV.map((r) => ({ repo: r, nome: r, tipo: DEV_CLIENTS.has(r) ? 'cliente' : 'startup', etapa: 'desenvolvimento' })),
    ...EMPTY.map((r) => ({ repo: r, nome: r, tipo: 'startup', etapa: 'ideia' })),
  ];
}

module.exports = { STAGES, seedRows, DEV, EMPTY };
