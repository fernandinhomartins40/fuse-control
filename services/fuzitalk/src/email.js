const C = require('./config');

const limpo = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function enviar({ para, assunto, nome, texto, botao, link }) {
  if (!C.VELOMAIL_API_KEY) {
    console.warn('E-mail não enviado: falta VELOMAIL_API_KEY.');
    return false;
  }
  const html = `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#160828;max-width:520px">
<p style="font-size:22px;font-weight:bold">Fuzitalk</p><p>Olá, ${limpo(nome)}.</p><p>${limpo(texto)}</p>
<p><a href="${link}" style="display:inline-block;background:#160828;color:#fff;padding:14px 22px;border-radius:12px;text-decoration:none;font-weight:bold">${limpo(botao)}</a></p>
<p style="font-size:14px">Se o botão não abrir, copie este endereço:<br>${link}</p></div>`;
  try {
    const r = await fetch(`${C.VELOMAIL_URL}/emails/send`, {
      method: 'POST',
      headers: { 'x-api-key': C.VELOMAIL_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ from: C.EMAIL_DE, from_name: 'Fuzitalk', to: para, subject: assunto, html, text: `Olá, ${nome}.\n\n${texto}\n\n${link}`, tracking_enabled: false }),
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) console.warn(`E-mail recusado pelo Velomail: ${r.status}`);
    return r.ok;
  } catch (e) {
    console.warn('O Velomail não respondeu:', e.message);
    return false;
  }
}

const confirmacao = (u, token) => enviar({
  para: u.email, nome: u.nome, assunto: 'Confirme seu e-mail no Fuzitalk',
  texto: 'Confirme seu e-mail para conectar sua conta do TikTok. O link vale por 24 horas. Se você não criou esta conta, ignore a mensagem.',
  botao: 'Confirmar e-mail', link: `${C.APP_URL}/confirmar?t=${token}`,
});
const novaSenha = (u, token) => enviar({
  para: u.email, nome: u.nome, assunto: 'Crie uma nova senha no Fuzitalk',
  texto: 'Recebemos um pedido para trocar sua senha. O link vale por 1 hora. Se não foi você, ignore a mensagem.',
  botao: 'Criar nova senha', link: `${C.APP_URL}/nova-senha?t=${token}`,
});

module.exports = { confirmacao, novaSenha };
