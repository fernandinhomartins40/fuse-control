const saida = document.querySelector('#escolha');
const botoes = [...document.querySelectorAll('.dias button')];
for (const botao of botoes) {
  botao.addEventListener('click', () => {
    for (const outro of botoes) outro.setAttribute('aria-pressed', String(outro === botao));
    saida.textContent = botao.dataset.fala;
  });
}
