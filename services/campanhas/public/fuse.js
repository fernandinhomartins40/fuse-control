// Barra de seções: fecha o grupo aberto ao escolher uma seção ou clicar fora.
document.addEventListener('click', (e) => {
  for (const d of document.querySelectorAll('.side-nav details[open]')) {
    if (!d.contains(e.target) || e.target.closest('a')) d.open = false;
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') for (const d of document.querySelectorAll('.side-nav details[open]')) { d.open = false; d.querySelector('summary').focus(); }
});
