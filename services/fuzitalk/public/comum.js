const $ = (s, pai = document) => pai.querySelector(s);

async function api(caminho, { metodo = 'GET', dados } = {}) {
  let r;
  try {
    r = await fetch(`/api${caminho}`, {
      method: metodo,
      headers: { 'x-fuzitalk': '1', ...(dados && { 'content-type': 'application/json' }) },
      body: dados && JSON.stringify(dados),
    });
  } catch {
    throw new Error('Sem conexão. Confira a internet e tente de novo.');
  }
  const corpo = await r.json().catch(() => ({}));
  if (r.ok) return corpo;
  if (corpo.codigo === 'entrar') location.href = '/entrar';
  throw new Error(corpo.erro || 'Algo deu errado. Tente de novo.');
}

let sumir;
function avisar(texto, tipo = 'ok') {
  const p = $('.recado');
  p.textContent = texto;
  p.dataset.tipo = tipo;
  p.hidden = false;
  p.scrollIntoView({ block: 'nearest' });
  clearTimeout(sumir);
  if (tipo === 'ok') sumir = setTimeout(() => { p.hidden = true; }, 7000);
}

// Trava o botão durante a ação e mostra o erro na tela.
async function comBotao(botao, acao) {
  botao.disabled = true;
  try {
    await acao();
  } catch (e) {
    avisar(e.message, 'erro');
  } finally {
    botao.disabled = false;
  }
}

// Avisos que chegam pelo endereço depois de um redirecionamento.
const AVISOS = {
  'email-confirmado': ['E-mail confirmado.'],
  'link-vencido': ['Este link venceu ou já foi usado. Entre na sua conta para pedir outro.', 'erro'],
  'confirme-email': ['Confirme seu e-mail antes de conectar o TikTok.', 'erro'],
  'tiktok-desligado': ['A conexão com o TikTok ainda não está ligada no Fuzitalk.', 'erro'],
  conectada: ['Conta do TikTok conectada.'],
  'conexao-vencida': ['A conexão demorou demais. Comece de novo.', 'erro'],
  'conexao-cancelada': ['Você não autorizou a conexão. Nenhuma conta foi ligada.', 'erro'],
  'faltou-permissao': ['O Fuzitalk precisa de permissão para ver seu perfil básico e publicar. Conecte de novo e aceite as duas.', 'erro'],
  'conexao-falhou': ['O TikTok não concluiu a conexão. Tente de novo.', 'erro'],
};
const aviso = AVISOS[new URLSearchParams(location.search).get('aviso')];
if (aviso) {
  avisar(...aviso);
  history.replaceState(null, '', location.pathname);
}
