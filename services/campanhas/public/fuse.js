// Barra de seções. Tela larga: grupos com submenu, que fecham ao escolher ou clicar fora.
// Abaixo de 1240px: todas as seções soltas numa faixa que rola, com a aberta sempre à vista.
const narrow = matchMedia('(max-width: 1239px)');
const groups = () => document.querySelectorAll('.side-nav details');
function layout() {
  document.body.classList.toggle('secoes-soltas', narrow.matches);
  for (const d of groups()) {
    if (narrow.matches) { d.removeAttribute('name'); d.open = true; } else { d.open = false; d.setAttribute('name', 'secoes'); }
  }
  showCurrent();
}
function showCurrent() {
  if (!narrow.matches) return;
  requestAnimationFrame(() => {
    const nav = document.getElementById('side-nav');
    const a = nav?.querySelector('a[aria-current="page"]');
    if (a) nav.scrollTo({ left: a.getBoundingClientRect().left - nav.getBoundingClientRect().left + nav.scrollLeft - (nav.clientWidth - a.offsetWidth) / 2, behavior: 'smooth' });
  });
}
narrow.addEventListener('change', layout);
// O app.js marca a seção aberta (aria-current); a faixa acompanha.
new MutationObserver(showCurrent).observe(document.getElementById('side-nav'), { subtree: true, attributeFilter: ['aria-current'] });
layout();

document.addEventListener('click', (e) => {
  if (narrow.matches) return;
  for (const d of document.querySelectorAll('.side-nav details[open]')) {
    if (!d.contains(e.target) || e.target.closest('a')) d.open = false;
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !narrow.matches) for (const d of document.querySelectorAll('.side-nav details[open]')) { d.open = false; d.querySelector('summary').focus(); }
});
