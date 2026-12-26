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
  const show = (cls, text) => { status.className = `rm-dot ${cls}`; status.textContent = text; };
  void hideTimer;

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
        window.rmSyncCursor?.(r.headers.get('x-cursor'));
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
  // Modo "toque": tocar clica onde o dedo tocou. Modo "mouse" (RustDesk): arrastar move a seta e tocar clica nela.
  let mode = localStorage.getItem('rm-mode') || 'toque';
  let one = null, two = null, lastTapEnd = 0, dragging = false, touching = false, lastLocalMove = 0;
  const TAP_MS = 600, TAP_MOVE = 16, DEAD = 7;
  const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  const mid = (a, b) => ({ x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 });
  const touchPoint = (t) => { const r = img.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (t.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (t.clientY - r.top) / r.height)) }; };
  const setPos = (p) => { pos.x = p.x; pos.y = p.y; drawCursor(); lastLocalMove = Date.now(); };

  stage.addEventListener('touchstart', (e) => {
    if (e.target.closest('.rm-dock, .rm-keys')) return;
    e.preventDefault();
    touching = true;
    if (e.touches.length === 1) {
      const t = e.touches[0];
      one = { x: t.clientX, y: t.clientY, sx: t.clientX, sy: t.clientY, t0: Date.now(), moved: 0, live: false, start: { ...pos }, armDrag: Date.now() - lastTapEnd < 350 };
      // Modo toque: segurar parado meio segundo = botão direito.
      if (mode === 'toque') one.hold = setTimeout(() => { if (one && !one.live) { one.held = true; post([{ t: 'right', ...touchPoint(t) }]); navigator.vibrate?.(20); } }, 650);
      two = null;
    } else if (e.touches.length === 2) {
      clearTimeout(one?.hold);
      const [a, b] = e.touches;
      two = { d0: dist(a, b), s0: zoom.s, m: mid(a, b), t0: Date.now(), moved: 0, scrollAcc: 0, pinch: false };
      one = null;
    }
  }, { passive: false });

  stage.addEventListener('touchmove', (e) => {
    if (e.target.closest('.rm-dock, .rm-keys')) return;
    e.preventDefault();
    if (one && e.touches.length === 1) {
      const t = e.touches[0];
      const dx = t.clientX - one.x, dy = t.clientY - one.y;
      one.x = t.clientX; one.y = t.clientY;
      one.moved = Math.hypot(t.clientX - one.sx, t.clientY - one.sy);
      // Zona morta: a tremida natural do dedo não mexe o mouse nem cancela o clique.
      if (!one.live && one.moved < DEAD) return;
      if (!one.live) { one.live = true; clearTimeout(one.hold); }
      if (mode === 'toque') {
        // Arrastar o dedo = arrastar com o botão apertado (selecionar, mover janela).
        const p = touchPoint(t);
        if (!dragging) { dragging = true; post([{ t: 'down', ...touchPoint({ clientX: one.sx, clientY: one.sy }) }]); }
        setPos(p); follow(); sendMove();
        return;
      }
      if (one.armDrag && !dragging) { dragging = true; post([{ t: 'down', ...at() }]); }
      // Aceleração: devagar = preciso; rápido = anda longe.
      const speed = 0.9 + Math.min(2.2, Math.hypot(dx, dy) / 7);
      const w = view.offsetWidth * zoom.s, h = view.offsetHeight * zoom.s;
      setPos({ x: Math.min(1, Math.max(0, pos.x + (dx * speed) / w)), y: Math.min(1, Math.max(0, pos.y + (dy * speed) / h)) });
      follow(); sendMove();
    } else if (two && e.touches.length === 2) {
      const [a, b] = e.touches;
      const d = dist(a, b), m = mid(a, b);
      const dy = m.y - two.m.y;
      two.moved += Math.abs(m.x - two.m.x) + Math.abs(dy);
      if (two.pinch || Math.abs(d - two.d0) > 30) {
        two.pinch = true;
        zoom.s = Math.min(4, Math.max(1, two.s0 * (d / two.d0)));
        applyView(); follow();
      } else {
        two.scrollAcc += dy;
        const steps = Math.trunc(two.scrollAcc / 22);
        if (steps) { two.scrollAcc -= steps * 22; post([{ t: 'scroll', dy: -steps * 2, ...at() }]); }
      }
      two.m = m;
    }
  }, { passive: false });

  stage.addEventListener('touchend', (e) => {
    if (e.target.closest('.rm-dock, .rm-keys')) return;
    e.preventDefault();
    if (one && e.touches.length === 0) {
      clearTimeout(one.hold);
      const tap = !one.live && !one.held && Date.now() - one.t0 < TAP_MS && one.moved < TAP_MOVE;
      if (dragging) { dragging = false; post([{ t: 'up', ...at() }]); }
      else if (tap) {
        // Clica onde a seta estava ao tocar (modo mouse) ou onde o dedo tocou (modo toque).
        const p = mode === 'toque' ? touchPoint({ clientX: one.sx, clientY: one.sy }) : one.start;
        setPos(p);
        post([{ t: one.armDrag ? 'dblclick' : 'click', ...p }]);
        lastTapEnd = one.armDrag ? 0 : Date.now();
      }
      one = null;
    } else if (two && e.touches.length < 2) {
      if (!two.pinch && Date.now() - two.t0 < 350 && two.moved < 18) post([{ t: 'right', ...at() }]);
      two = null;
    }
    if (e.touches.length === 0) touching = false;
  }, { passive: false });

  // A seta segue o mouse real do PC quando ninguém está mexendo pelo celular.
  window.rmSyncCursor = (hdr) => {
    const m = /^([\d.]+),([\d.]+)$/.exec(hdr || '');
    if (!m || touching || dragging || Date.now() - lastLocalMove < 1500) return;
    pos.x = Number(m[1]); pos.y = Number(m[2]); drawCursor();
  };
  window.rmSetMode = (m) => { mode = m; localStorage.setItem('rm-mode', m); };
  window.rmMode = () => mode;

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
    else if (b.dataset.mode) { window.rmSetMode(b.dataset.mode); paintMode(); }
  });
  const paintMode = () => keys.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === window.rmMode())));
  paintMode();
  $('rm-full-top').addEventListener('click', () => $('rm-full-btn').click());
  $('rm-full-btn').addEventListener('click', () => {
    const on = document.body.classList.toggle('rm-full');
    // Onde o navegador deixa (Android, computador), usa a tela cheia de verdade; no iPhone, a página ocupa tudo.
    if (on) $('rm-wrap').requestFullscreen?.().catch(() => {});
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
      const contas = a.contas || [];
      accBox.hidden = !contas.length && !a.perfis?.length;
      const label = (c) => c.name || c.email;
      const cur = contas.find((c) => c.email === a.atual);
      const others = contas.filter((c) => c !== cur);
      const saved = new Set(contas.map((c) => c.email));
      const perfis = (a.perfis || []).filter((p) => !saved.has(p.email));
      const login = a.login?.estado ? `<p class="remote-login ${a.login.estado}">${a.login.estado === 'aguardando' ? '⏳ ' : a.login.estado === 'ok' ? '✅ ' : '⚠️ '}${esc(a.login.msg)}</p>` : '';
      accBox.innerHTML = `<h2>Conta do Claude Code</h2>
        <p class="rm-acc-cur">${cur ? `<span class="rm-acc-dot"></span><b>${esc(label(cur))}</b>` : 'Nenhuma conta guardada em uso'}</p>
        ${others.length ? `<div class="rm-acc-row"><label class="vh" for="rm-switch">Trocar para</label><select id="rm-switch"><option value="">Trocar para…</option>${others.map((c) => `<option value="${esc(c.email)}">${esc(label(c))}</option>`).join('')}</select><button type="button" id="rm-switch-go" class="small">Trocar</button></div>` : ''}
        ${perfis.length ? `<details class="rm-acc-add"><summary>Adicionar outra conta</summary><div class="rm-acc-row"><label class="vh" for="rm-profile">Conta Google</label><select id="rm-profile"><option value="">Escolha a conta Google…</option>${perfis.map((p) => `<option value="${esc(p.perfil)}">${esc(p.email)}</option>`).join('')}</select><button type="button" id="rm-profile-go" class="small ghost">Entrar</button></div><p class="muted">O Chrome dessa conta abre no computador: toque em Autorizar na tela acima (uma vez só).</p></details>` : ''}${login}`;
      if (a.login?.estado === 'aguardando') setTimeout(loadAccounts, 4000);
    } catch { /* tenta de novo no próximo ciclo */ }
  }
  accBox.addEventListener('click', (e) => {
    if (e.target.id === 'rm-switch-go') {
      const email = $('rm-switch').value;
      if (!email || !confirm(`Trocar o Claude Code para ${$('rm-switch').selectedOptions[0].textContent}? O VS Code vai recarregar.`)) return;
      post([{ t: 'conta', email }]);
      show('warning', 'Trocando a conta…');
      setTimeout(loadAccounts, 8000);
    }
    if (e.target.id === 'rm-profile-go') {
      const perfil = $('rm-profile').value;
      if (!perfil) return;
      post([{ t: 'conta_login', perfil }]);
      setTimeout(loadAccounts, 2500);
    }
  });
  loadAccounts();
  setInterval(loadAccounts, 30000);
  // Esta tela se atualiza sozinha: o recarregamento automático do painel fica desligado aqui.
  document.documentElement.dataset.fuseco = 'ocupado';
  drawCursor();
  loop();
})();
