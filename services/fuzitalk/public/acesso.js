const form = $('form');
form.addEventListener('submit', (ev) => {
  ev.preventDefault();
  if (!form.reportValidity()) return;
  const dados = Object.fromEntries(new FormData(form));
  const acao = form.dataset.acao;
  if (acao === 'cadastro') dados.termos = form.termos.checked;
  if (acao === 'nova-senha') dados.token = new URLSearchParams(location.search).get('t');
  comBotao($('button', form), async () => {
    await api(`/${acao}`, { metodo: 'POST', dados });
    if (acao === 'esqueci') avisar('Se houver uma conta com este e-mail, o link chega em alguns minutos. Olhe também o spam.');
    else location.href = '/painel';
  });
});
