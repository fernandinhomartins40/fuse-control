// Esteira: arrastar um projeto para outra etapa. Mouse: segurar e arrastar. Toque: segurar ~0,3s e arrastar.
// Ao soltar, usa o próprio formulário do projeto (mesma rota de salvar), então nada muda no servidor.
(() => {
  const board = document.querySelector('.board');
  if (!board) return;
  let drag = null; // { card, ghost, from, dx, dy, x, y }
  let press = null; // { card, x, y, timer, touch }
  let justDragged = false;

  // Vale a coluna inteira, mesmo abaixo do último projeto (etapas vazias são curtas).
  const laneAt = (x, y) => {
    const b = board.getBoundingClientRect();
    if (y < b.top - 20) return null;
    return [...board.querySelectorAll('.lane')].find((l) => { const r = l.getBoundingClientRect(); return x >= r.left && x <= r.right; });
  };
  const mark = (lane) => board.querySelectorAll('.lane').forEach((l) => l.classList.toggle('alvo', l === lane && l !== drag.from));

  function start(card, x, y) {
    const r = card.getBoundingClientRect();
    const ghost = card.cloneNode(true);
    ghost.removeAttribute('open');
    ghost.classList.add('arrastando');
    ghost.style.width = `${r.width}px`;
    document.body.append(ghost);
    card.classList.add('origem');
    board.style.scrollSnapType = 'none';
    drag = { card, ghost, from: card.closest('.lane'), dx: x - r.left, dy: y - r.top, x, y };
    move(x, y);
    navigator.vibrate?.(15);
    requestAnimationFrame(edge);
  }
  function move(x, y) {
    drag.x = x; drag.y = y;
    drag.ghost.style.transform = `translate(${x - drag.dx}px, ${y - drag.dy}px) rotate(2deg)`;
    mark(laneAt(x, y));
  }
  // Perto da borda, a esteira rola sozinha para mostrar as outras etapas.
  function edge() {
    if (!drag) return;
    const r = board.getBoundingClientRect();
    if (drag.x < r.left + 48) board.scrollLeft -= 8;
    else if (drag.x > r.right - 48) board.scrollLeft += 8;
    if (drag.y < 60) scrollBy(0, -12); else if (drag.y > innerHeight - 110) scrollBy(0, 12);
    mark(laneAt(drag.x, drag.y));
    requestAnimationFrame(edge);
  }
  function end(drop) {
    const { card, ghost, from, x, y } = drag;
    drag = null;
    ghost.remove();
    card.classList.remove('origem');
    board.style.scrollSnapType = '';
    board.querySelectorAll('.alvo').forEach((l) => l.classList.remove('alvo'));
    const lane = drop && laneAt(x, y);
    if (!lane || lane === from) return;
    const select = card.querySelector('select[name=etapa]');
    select.value = lane.dataset.etapa;
    lane.querySelector('p.muted')?.remove();
    lane.querySelector('h2').after(card); // aparece na hora; a página recarrega com a ordem certa
    card.classList.add('salvando');
    select.form.submit();
  }

  board.addEventListener('pointerdown', (e) => {
    justDragged = false;
    const card = e.target.closest('.ticket');
    if (!card || !e.target.closest('summary') || e.button > 0) return;
    const touch = e.pointerType !== 'mouse';
    press = { card, x: e.clientX, y: e.clientY, touch };
    if (touch) press.timer = setTimeout(() => { if (press) { start(press.card, press.x, press.y); press = null; } }, 320);
  });
  addEventListener('pointermove', (e) => {
    if (drag) return move(e.clientX, e.clientY);
    if (!press) return;
    const far = Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8;
    if (!far) return;
    clearTimeout(press.timer);
    if (!press.touch) start(press.card, e.clientX, e.clientY); // mouse: arrastou, começou
    press = null; // toque: mexeu antes de segurar, é rolagem normal
  });
  const stop = (drop) => () => {
    if (press) { clearTimeout(press.timer); press = null; }
    if (drag) { end(drop); justDragged = true; }
  };
  addEventListener('pointerup', stop(true));
  addEventListener('pointercancel', stop(false));
  // Enquanto arrasta com o dedo, a tela não rola nem abre o menu do navegador.
  addEventListener('touchmove', (e) => { if (drag) e.preventDefault(); }, { passive: false });
  board.addEventListener('contextmenu', (e) => { if (drag || press) e.preventDefault(); });
  // Soltar não deve abrir o projeto.
  board.addEventListener('click', (e) => { if (justDragged) e.preventDefault(); }, true);
})();
