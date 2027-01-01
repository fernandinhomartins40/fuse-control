// Avisos no celular do dono: manda para o painel (POST /internal/avisos), que guarda e faz o celular tocar.
// Sem painel (rodando sozinho ou nos testes), não faz nada. Um aviso que falha nunca atrapalha o resto.
const sso = require('./sso');

const MIN = 60_000;
let mandar = async (corpo) => {
  const url = process.env.PANEL_URL, segredo = process.env.CAMPANHAS_SSO_SECRET;
  if (!url || !segredo) return;
  const r = await fetch(`${url.replace(/\/$/, '')}/internal/avisos`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Fuse-Auth': sso.sign(segredo) }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`painel respondeu ${r.status}`);
};
const avisar = (a) => { Promise.resolve().then(() => mandar(a)).catch((err) => console.error('[avisos]', err.message)); };

// Acontecimentos do motor: só o que pede atenção (o resto fica na lista de eventos).
function doEvento(level, message) {
  const m = String(message);
  if (/^Atendimento: .*precisa de você/.test(m)) return avisar({ tipo: 'cliente', titulo: 'Cliente precisa de você', texto: m.replace(/^Atendimento: /, ''), url: '/mensagens', chave: `ev:${m}` });
  if (/^Atendimento: novo lead/.test(m)) return avisar({ tipo: 'cliente', titulo: 'Novo interessado', texto: m.replace(/^Atendimento: novo lead /, ''), url: '/mensagens', chave: `ev:${m}` });
  if (level === 'warn' ? /Tento de novo|pediu para sair/.test(m) : level !== 'error') return;
  avisar({ tipo: 'campanha', titulo: level === 'error' ? 'Algo não saiu' : 'Atenção nas campanhas', texto: m, url: '/campanhas/#inicio', chave: `ev:${level}:${m.replace(/"[^"]*"|\d+/g, '').slice(0, 40)}`, janela: 60 * MIN });
}

// Mensagem nova de uma pessoa (não de grupo): um aviso por conversa a cada 20 minutos.
const TIPO = { image: 'Foto', video: 'Vídeo', audio: 'Áudio', ptt: 'Áudio', document: 'Documento', sticker: 'Figurinha', location: 'Localização', vcard: 'Contato' };
function daMensagem(client, m) {
  if (m.from_me || !/@s\.whatsapp\.net$/.test(m.chat) || Date.now() / 1000 - Number(m.ts) > 300) return;
  const numeros = require('./numeros');
  const userId = numeros.ownerOf(client);
  const slot = numeros.SLOTS.find((s) => String(numeros.key(userId, s)) === String(client)) || '1';
  if (numeros.isProtected(userId, numeros.client(userId, slot))) return; // telefone pessoal, que só cuida dos grupos
  // Ali a IA responde e chama quando precisa. Quem pediu para sair das campanhas ela não responde.
  if (require('./atendimento').atende(userId, slot) && !require('./store').contactByPhone(userId, m.chat.split('@')[0])?.opted_out) return;
  avisar({ tipo: 'cliente', titulo: `${m.name || `+${m.chat.split('@')[0]}`} escreveu`, texto: String(m.body || TIPO[m.type] || 'Mensagem').slice(0, 180), url: `/mensagens#${encodeURIComponent(`wa~${slot}~${m.chat}`)}`, chave: `msg:${client}:${m.chat}`, janela: 20 * MIN });
}

function daVenda({ origem, valor }) {
  avisar({ tipo: 'venda', titulo: 'Venda nova', texto: `${origem}: ${Number(valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`, url: '/campanhas/#metricas' });
}

function doWhatsapp(client, texto) {
  const numeros = require('./numeros');
  const userId = numeros.ownerOf(client);
  const slot = numeros.SLOTS.find((s) => String(numeros.key(userId, s)) === String(client));
  avisar({ tipo: 'campanha', titulo: `${numeros.LABEL[slot] || 'WhatsApp'} parou`, texto, url: '/campanhas/#hoje', chave: `wa:${client}`, janela: 120 * MIN });
}

module.exports = { avisar, doEvento, daMensagem, daVenda, doWhatsapp, _trocar: (fn) => { mandar = fn; } };
