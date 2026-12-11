// Atualiza a tela sozinha a cada minuto, sem atrapalhar quem está digitando ou com um bloco aberto.
setInterval(() => {
  const busy = [...document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]), textarea')].some((i) => i === document.activeElement || i.value !== i.defaultValue)
    || document.querySelector('main details[open]') || document.documentElement.dataset.fuseco === 'ocupado'; // não corta o Fuseco falando
  if (!document.hidden && !busy) location.reload();
}, 60_000);
