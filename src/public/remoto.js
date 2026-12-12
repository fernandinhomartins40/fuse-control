// Tela do computador remoto: busca a tela mais nova e manda cliques, rolagem e teclas para o agente do PC.
(() => {
  const img = document.getElementById('rm-screen');
  const wrap = document.getElementById('rm-wrap');
  const status = document.getElementById('rm-status');
  let ver = 0, mode = 'click', dragging = false, lastUrl = null;

  const post = (events) => fetch('/remoto/comando', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ events }) })
    .then((r) => r.json()).then((j) => { if (j && j.online === false) show('off', 'Computador desligado ou sem internet'); }).catch(() => {});
  const show = (cls, text) => { status.className = `pill ${cls}`; status.textContent = text; };

  // Laço da tela: cada pedido espera a próxima imagem do PC.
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

  // Posição do toque na tela do PC, de 0 a 1.
  const at = (e) => {
    const r = img.getBoundingClientRect();
    const p = e.touches?.[0] || e.changedTouches?.[0] || e;
    return { x: Math.min(1, Math.max(0, (p.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (p.clientY - r.top) / r.height)) };
  };
  let lastTap = 0;
  img.addEventListener('pointerdown', (e) => {
    if (mode !== 'drag') return;
    e.preventDefault();
    dragging = true;
    img.setPointerCapture(e.pointerId);
    post([{ t: 'down', ...at(e) }]);
  });
  img.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    clearTimeout(img._mv);
    img._mv = setTimeout(() => post([{ t: 'move', ...at(e) }]), 40);
  });
  img.addEventListener('pointerup', (e) => {
    if (dragging) { dragging = false; return void post([{ t: 'up', ...at(e) }]); }
    const p = at(e);
    if (mode === 'right') return void post([{ t: 'right', ...p }]);
    const now = Date.now();
    post([{ t: now - lastTap < 350 ? 'dblclick' : 'click', ...p }]);
    lastTap = now;
  });
  img.addEventListener('contextmenu', (e) => { e.preventDefault(); post([{ t: 'right', ...at(e) }]); });
  wrap.addEventListener('wheel', (e) => { if (wrap.classList.contains('zoom')) return; e.preventDefault(); post([{ t: 'scroll', dy: Math.sign(e.deltaY) * 3, ...at(e) }]); }, { passive: false });

  document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
    mode = b.dataset.mode;
    document.querySelectorAll('[data-mode]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  }));
  document.getElementById('rm-zoom').addEventListener('click', (e) => {
    const on = wrap.classList.toggle('zoom');
    e.currentTarget.setAttribute('aria-pressed', String(on));
  });
  document.querySelectorAll('[data-scroll]').forEach((b) => b.addEventListener('click', () => post([{ t: 'scroll', dy: Number(b.dataset.scroll) }])));
  document.querySelectorAll('[data-key]').forEach((b) => b.addEventListener('click', () => post([{ t: 'key', k: b.dataset.key }])));
  document.querySelectorAll('[data-combo]').forEach((b) => b.addEventListener('click', () => post([{ t: 'combo', k: b.dataset.combo }])));
  document.getElementById('rm-type').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('rm-text');
    if (!input.value) return void post([{ t: 'key', k: 'enter' }]);
    post([{ t: 'text', s: input.value }]);
    input.value = '';
  });
  // Contas do Claude Code salvas no PC: um toque troca (o VS Code recarrega com a conta escolhida).
  const accBox = document.getElementById('rm-accounts');
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  async function loadAccounts() {
    try {
      const a = await (await fetch('/remoto/contas', { cache: 'no-store' })).json();
      accBox.hidden = !a.contas?.length && !a.perfis?.length;
      const saved = new Set((a.contas || []).map((c) => c.email));
      const others = (a.perfis || []).filter((p) => !saved.has(p.email));
      const login = a.login?.estado ? `<p class="remote-login ${a.login.estado}">${a.login.estado === 'aguardando' ? '⏳ ' : a.login.estado === 'ok' ? '✅ ' : '⚠️ '}${esc(a.login.msg)}</p>` : '';
      accBox.innerHTML = `<span>Claude Code:</span>${(a.contas || []).map((c) => `<button type="button" class="small ${c.email === a.atual ? '' : 'ghost'}" data-account="${esc(c.email)}"${c.email === a.atual ? ' aria-current="true" disabled' : ''}>${esc(c.name || c.email.split('@')[0])}<small>${esc(c.email)}</small></button>`).join('')}
        ${others.length ? `<label class="remote-add">Entrar com outra conta<select id="rm-profile"><option value="">Escolha a conta Google</option>${others.map((p) => `<option value="${esc(p.perfil)}">${esc(p.email)} (${esc(p.nome || p.perfil)})</option>`).join('')}</select></label>` : ''}${login}`;
      if (a.login?.estado === 'aguardando') setTimeout(loadAccounts, 4000);
    } catch { /* tenta de novo no próximo ciclo */ }
  }
  accBox.addEventListener('change', (e) => {
    if (e.target.id !== 'rm-profile' || !e.target.value) return;
    const label = e.target.selectedOptions[0].textContent;
    if (!confirm(`Entrar no Claude Code com ${label}? O Chrome dessa conta vai abrir no computador: toque em Autorizar na tela abaixo.`)) { e.target.value = ''; return; }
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
  loop();
})();
