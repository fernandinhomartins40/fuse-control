// Tela do computador remoto, no jeito do RustDesk (modo mouse):
// um dedo arrastando move o mouse; toque = clique; dois toques e segure = arrastar;
// dois dedos: toque = botão direito, arrastar = rolar, pinça = zoom. Teclado do celular digita direto no PC.
(() => {
  const $ = (id) => document.getElementById(id);
  const img = $('rm-screen'), view = $('rm-view'), stage = $('rm-stage'), cursor = $('rm-cursor'), status = $('rm-status'), kbd = $('rm-kbd');
  let ver = 0, lastUrl = null;

  const post = (events) => fetch('/remoto/comando', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ events }) })
    .then((r) => r.json()).then((j) => { if (j && j.online === false) show('off', 'Computador desligado ou sem internet'); }).catch(() => {});
  // O aviso some sozinho quando está tudo bem (não cobre a tela); problema fica à mostra.
  let hideTimer = null;
  const show = (cls, text) => {
    if (status.textContent === text && cls === 'ok') return;
    status.className = `pill rm-status ${cls}`;
    status.textContent = text;
    status.hidden = false;
    clearTimeout(hideTimer);
    if (cls === 'ok') hideTimer = setTimeout(() => { status.hidden = true; }, 3000);
  };

  // ---- Tela: cada pedido espera a próxima imagem do PC ----
  async function loop() {
    for (;;) {
      try {
        const r = await fetch(`/remoto/tela?v=${ver}`, { cache: 'no-store' });
        if (r.status === 401 || r.redirected) { location.href = '/login'; return; }
        if (r.status === 204) { show('', 'Esperando o computador'); await new Promise((s) => setTimeout(s, 2000)); continue; }
        if (!r.ok) throw new Error();
        ver = Number(r.headers.get('x-ver')) || ver;
        const age = Number(r.headers.get('x-age')) || 0;
        const url = URL.createObjectURL(await r.blob());
        // Só troca depois que a imagem nova estiver pronta (sem piscar nem ícone quebrado).
        const next = new Image();
        next.src = url;
        await next.decode().catch(() => {});
        img.src = url;
        if (lastUrl) URL.revokeObjectURL(lastUrl);
        lastUrl = url;
        if (age > 20000) show('warning', 'Tela parada: o computador pode ter desligado');
        else show('ok', 'Conectado');
      } catch {
        show('critical', 'Sem conexão; tentando de novo');
        await new Promise((s) => setTimeout(s, 2000));
      }
    }
  }

  // ---- Mouse (posição de 0 a 1 na tela do PC) e zoom da visualização ----
  const pos = { x: 0.5, y: 0.5 };
  const zoom = { s: 1, tx: 0, ty: 0 };
  const SPEED = 1.5; // quanto o mouse anda para cada pixel que o dedo anda
  const applyView = () => { view.style.transform = `translate(${zoom.tx}px, ${zoom.ty}px) scale(${zoom.s})`; };
  const drawCursor = () => { cursor.style.left = `${pos.x * 100}%`; cursor.style.top = `${pos.y * 100}%`; };
  // Com zoom, a visualização acompanha o mouse para ele nunca sair da tela.
  function follow() {
    if (zoom.s <= 1) { zoom.tx = zoom.ty = 0; return applyView(); }
    const w = view.offsetWidth, h = view.offsetHeight, sw = stage.clientWidth, sh = stage.clientHeight;
    const cx = view.offsetLeft + zoom.tx + pos.x * w * zoom.s, cy = view.offsetTop + zoom.ty + pos.y * h * zoom.s;
    const m = 50;
    if (cx < m) zoom.tx += m - cx; else if (cx > sw - m) zoom.tx -= cx - (sw - m);
    if (cy < m) zoom.ty += m - cy; else if (cy > sh - m) zoom.ty -= cy - (sh - m);
    applyView();
  }
  let moveTimer = null;
  const sendMove = () => { if (moveTimer) return; moveTimer = setTimeout(() => { moveTimer = null; post([{ t: 'move', ...pos }]); }, 35); };
  const at = () => ({ x: pos.x, y: pos.y });

  // ---- Gestos de toque ----
  let one = null, two = null, lastTapEnd = 0, dragging = false;
  const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  const mid = (a, b) => ({ x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 });

  stage.addEventListener('touchstart', (e) => {
    if (e.target.closest('.rm-dock, .rm-keys')) return;
    e.preventDefault();
    if (e.touches.length === 1) {
      const t = e.touches[0];
      // Segundo toque logo depois de um toque: segura e arrasta (selecionar, mover janela).
      one = { x: t.clientX, y: t.clientY, t0: Date.now(), moved: 0, armDrag: Date.now() - lastTapEnd < 300 };
      two = null;
    } else if (e.touches.length === 2) {
      const [a, b] = e.touches;
      two = { d0: dist(a, b), s0: zoom.s, m: mid(a, b), t0: Date.now(), moved: 0, scrollAcc: 0, pinch: false };
      one = null;
    }
  }, { passive: false });

  stage.addEventListener('touchmove', (e) => {
    if (e.target.closest('.rm-dock, .rm-keys')) return;
    e.preventDefault();
    const w = view.offsetWidth * zoom.s;
    if (one && e.touches.length === 1) {
      const t = e.touches[0];
      const dx = t.clientX - one.x, dy = t.clientY - one.y;
      one.x = t.clientX; one.y = t.clientY; one.moved += Math.abs(dx) + Math.abs(dy);
      if (one.armDrag && !dragging && one.moved > 6) { dragging = true; post([{ t: 'down', ...at() }]); }
      pos.x = Math.min(1, Math.max(0, pos.x + (dx * SPEED) / w));
      pos.y = Math.min(1, Math.max(0, pos.y + (dy * SPEED) / (view.offsetHeight * zoom.s)));
      drawCursor(); follow(); sendMove();
    } else if (two && e.touches.length === 2) {
      const [a, b] = e.touches;
      const d = dist(a, b), m = mid(a, b);
      const dy = m.y - two.m.y;
      two.moved += Math.abs(m.x - two.m.x) + Math.abs(dy);
      if (two.pinch || Math.abs(d - two.d0) > 30) {
        // Pinça: zoom em volta do mouse.
        two.pinch = true;
        zoom.s = Math.min(4, Math.max(1, two.s0 * (d / two.d0)));
        applyView(); follow();
      } else {
        // Dois dedos subindo/descendo: rola (como no celular).
        two.scrollAcc += dy;
        const steps = Math.trunc(two.scrollAcc / 25);
        if (steps) { two.scrollAcc -= steps * 25; post([{ t: 'scroll', dy: -steps * 2, ...at() }]); }
      }
      two.m = m;
    }
  }, { passive: false });

  stage.addEventListener('touchend', (e) => {
    if (e.target.closest('.rm-dock, .rm-keys')) return;
    e.preventDefault();
    if (one && e.touches.length === 0) {
      const quick = Date.now() - one.t0 < 280 && one.moved < 10;
      if (dragging) { dragging = false; post([{ t: 'up', ...at() }]); }
      else if (quick) { post([{ t: one.armDrag ? 'dblclick' : 'click', ...at() }]); lastTapEnd = one.armDrag ? 0 : Date.now(); }
      one = null;
    } else if (two && e.touches.length < 2) {
      if (!two.pinch && Date.now() - two.t0 < 300 && two.moved < 15) post([{ t: 'right', ...at() }]);
      two = null;
    }
  }, { passive: false });

  // Computador (mouse de verdade): clica onde apontar e rola com a roda.
  const absolute = (e) => { const r = img.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
  img.addEventListener('mousedown', (e) => { if (e.button !== 0) return; e.preventDefault(); Object.assign(pos, absolute(e)); drawCursor(); post([{ t: 'down', ...at() }]); });
  img.addEventListener('mouseup', (e) => { if (e.button !== 0) return; Object.assign(pos, absolute(e)); drawCursor(); post([{ t: 'up', ...at() }]); });
  img.addEventListener('dblclick', (e) => { Object.assign(pos, absolute(e)); post([{ t: 'dblclick', ...at() }]); });
  img.addEventListener('contextmenu', (e) => { e.preventDefault(); Object.assign(pos, absolute(e)); post([{ t: 'right', ...at() }]); });
  stage.addEventListener('wheel', (e) => { e.preventDefault(); post([{ t: 'scroll', dy: Math.sign(e.deltaY) * 3, ...absolute(e) }]); }, { passive: false });

  // ---- Teclado do celular: cada letra vai direto para o PC ----
  $('rm-kbd-btn').addEventListener('click', () => { kbd.value = ''; kbd.focus(); });
  kbd.addEventListener('beforeinput', (e) => {
    e.preventDefault();
    if (e.inputType === 'insertText' || e.inputType === 'insertReplacementText' || e.inputType === 'insertFromPaste') {
      const s = e.data ?? e.dataTransfer?.getData('text/plain') ?? '';
      if (s) post([{ t: 'text', s }]);
    } else if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') post([{ t: 'key', k: 'enter' }]);
    else if (e.inputType.startsWith('deleteContentBackward') || e.inputType === 'deleteWordBackward') post([{ t: 'key', k: 'backspace' }]);
    else if (e.inputType.startsWith('deleteContentForward')) post([{ t: 'key', k: 'delete' }]);
  });
  const KEYMAP = { Enter: 'enter', Backspace: 'backspace', Tab: 'tab', Escape: 'esc', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Delete: 'delete', Home: 'home', End: 'end', PageUp: 'page_up', PageDown: 'page_down' };
  kbd.addEventListener('keydown', (e) => {
    if (e.ctrlKey && ['c', 'v', 'a', 'z', 's'].includes(e.key.toLowerCase())) { e.preventDefault(); return void post([{ t: 'combo', k: `ctrl+${e.key.toLowerCase()}` }]); }
    const k = KEYMAP[e.key];
    if (k && k !== 'enter' && k !== 'backspace') { e.preventDefault(); post([{ t: 'key', k }]); }
  });

  // ---- Atalhos, tela cheia ----
  const keys = $('rm-keys');
  $('rm-more-btn').addEventListener('click', (e) => { keys.hidden = !keys.hidden; e.currentTarget.setAttribute('aria-expanded', String(!keys.hidden)); });
  keys.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.key) post([{ t: 'key', k: b.dataset.key }]);
    else if (b.dataset.combo) post([{ t: 'combo', k: b.dataset.combo }]);
    else if (b.hasAttribute('data-right')) post([{ t: 'right', ...at() }]);
    else if (b.hasAttribute('data-zoom-reset')) { zoom.s = 1; follow(); }
  });
  $('rm-full-btn').addEventListener('click', () => {
    const on = document.body.classList.toggle('rm-full');
    // Onde o navegador deixa (Android, computador), usa a tela cheia de verdade; no iPhone, a página ocupa tudo.
    if (on) stage.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    zoom.s = 1; follow();
  });
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && document.body.classList.contains('rm-full') && !stage.requestFullscreen) document.body.classList.remove('rm-full'); });

  // ---- Contas do Claude Code salvas no PC: um toque troca (o VS Code recarrega com a conta escolhida) ----
  const accBox = $('rm-accounts');
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  async function loadAccounts() {
    try {
      const a = await (await fetch('/remoto/contas', { cache: 'no-store' })).json();
      accBox.hidden = !a.contas?.length && !a.perfis?.length;
      const saved = new Set((a.contas || []).map((c) => c.email));
      const others = (a.perfis || []).filter((p) => !saved.has(p.email));
      const login = a.login?.estado ? `<p class="remote-login ${a.login.estado}">${a.login.estado === 'aguardando' ? '⏳ ' : a.login.estado === 'ok' ? '✅ ' : '⚠️ '}${esc(a.login.msg)}</p>` : '';
      accBox.innerHTML = `<span>Claude Code:</span>${(a.contas || []).map((c) => `<button type="button" class="small ${c.email === a.atual ? '' : 'ghost'}" data-account="${esc(c.email)}"${c.email === a.atual ? ' aria-current="true" disabled' : ''}>${esc(c.name || c.email.split('@')[0])}${c.name && c.name !== c.email ? `<small>${esc(c.email)}</small>` : ''}</button>`).join('')}
        ${others.length ? `<label class="remote-add">Entrar com outra conta<select id="rm-profile"><option value="">Escolha a conta Google</option>${others.map((p) => `<option value="${esc(p.perfil)}">${esc(p.email)} (${esc(p.nome || p.perfil)})</option>`).join('')}</select></label>` : ''}${login}`;
      if (a.login?.estado === 'aguardando') setTimeout(loadAccounts, 4000);
    } catch { /* tenta de novo no próximo ciclo */ }
  }
  accBox.addEventListener('change', (e) => {
    if (e.target.id !== 'rm-profile' || !e.target.value) return;
    const label = e.target.selectedOptions[0].textContent;
    if (!confirm(`Entrar no Claude Code com ${label}? O Chrome dessa conta vai abrir no computador: toque em Autorizar na tela.`)) { e.target.value = ''; return; }
    post([{ t: 'conta_login', perfil: e.target.value }]);
    setTimeout(loadAccounts, 2500);
  });
  accBox.addEventListener('click', (e) => {
    const b = e.target.closest('[data-account]');
    if (!b || !confirm(`Trocar o Claude Code para ${b.dataset.account}? O VS Code vai recarregar.`)) return;
    post([{ t: 'conta', email: b.dataset.account }]);
    show('warning', 'Trocando a conta...');
    setTimeout(loadAccounts, 8000);
  });
  loadAccounts();
  setInterval(loadAccounts, 30000);
  // Esta tela se atualiza sozinha: o recarregamento automático do painel fica desligado aqui.
  document.documentElement.dataset.fuseco = 'ocupado';
  drawCursor();
  loop();
})();
