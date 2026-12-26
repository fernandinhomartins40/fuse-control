// VS Code pelo celular: janela, abas e plugins em botões, em vez de mirar o dedo na tela do computador.
(() => {
  const $ = (id) => document.getElementById(id);
  const box = $('rm-vsc'), win = $('rv-win'), tabs = $('rv-tabs'), panel = $('rv-panel');
  let janelas = [], atual = null, focada = null, aberto = null, desenho = '', timer = null, aviso = '';
  const el = (tag, props = {}, ...filhos) => { const e = Object.assign(document.createElement(tag), props); e.append(...filhos); return e; };
  const janela = () => janelas.find((j) => j.id === atual);

  function desenhar() {
    // Só mexe na página quando algo mudou, para não perder a rolagem nem o toque.
    const novo = JSON.stringify([janelas, atual, aberto, aviso]);
    if (novo === desenho) return;
    desenho = novo;
    const j = janela();
    box.hidden = !j;
    if (!j) return medir();
    win.replaceChildren(...janelas.map((x) => el('option', { value: x.id, textContent: x.nome, selected: x.id === atual })));
    const rolagem = tabs.scrollLeft;
    tabs.replaceChildren(...j.abas.map((a) => {
      const abrir = el('button', { type: 'button', title: a.nome }, el('span', { textContent: (a.alterada ? '● ' : '') + a.nome }));
      const fechar = el('button', { type: 'button', textContent: '×', ariaLabel: `Fechar ${a.nome}` });
      abrir.onclick = () => enviar({ acao: 'aba', g: a.g, i: a.i, nome: a.nome });
      fechar.onclick = () => { if (confirm(`Fechar a aba "${a.nome}"?`)) enviar({ acao: 'fechar', g: a.g, i: a.i, nome: a.nome }); };
      const t = el('div', { className: 'rv-tab' }, abrir, fechar);
      if (a.ativa) { t.dataset.on = ''; abrir.setAttribute('aria-current', 'true'); }
      return t;
    }));
    if (!j.abas.length) tabs.append(el('p', { className: 'rv-msg', textContent: 'Nenhuma aba aberta nesta janela.' }));
    tabs.scrollLeft = rolagem;
    const on = tabs.querySelector('[data-on]'), chave = on && atual + on.textContent;
    if (chave && chave !== tabs.dataset.vista) { tabs.dataset.vista = chave; tabs.scrollLeft = on.offsetLeft - tabs.offsetLeft - 40; }
    box.querySelectorAll('[data-rv]').forEach((b) => b.setAttribute('aria-expanded', String(b.dataset.rv === aberto)));
    panel.hidden = !aberto && !aviso;
    panel.replaceChildren(...(aviso ? [el('p', { className: 'rv-msg', role: 'status', textContent: aviso })] : []), ...j.botoes.filter((b) => b.grupo === aberto).map((b) => {
      const x = el('button', { type: 'button', textContent: b.nome });
      // As letras maior e menor costumam ser tocadas várias vezes: a lista fica aberta.
      x.onclick = () => { if (!b.k.startsWith('letra_')) aberto = null; enviar({ acao: 'botao', k: b.k }); };
      return x;
    }));
    medir();
  }
  const medir = () => $('rm-wrap').style.setProperty('--rv-h', `${box.offsetHeight}px`);
  addEventListener('resize', medir);

  async function enviar(acao) {
    aviso = '';
    desenhar();
    try {
      const r = await fetch('/remoto/vscode', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: atual, ...acao }) });
      if (!r.ok) aviso = (await r.json()).error || 'Não deu certo. Tente de novo.';
    } catch { aviso = 'Sem conexão. Tente de novo.'; }
    desenhar();
    agendar(500);
  }
  async function carregar() {
    try {
      if (!document.hidden) {
        const r = await fetch('/remoto/vscode', { cache: 'no-store' });
        if (r.ok && !r.redirected) {
          ({ janelas } = await r.json());
          janelas.sort((a, b) => a.nome.localeCompare(b.nome));
          // Acompanha a janela que está na frente no computador; a escolha feita aqui vale até isso mudar.
          const f = janelas.find((j) => j.foco)?.id;
          if (f && f !== focada) { focada = f; atual = f; }
          if (!janela()) atual = f || janelas[0]?.id || null;
          desenhar();
        }
      }
    } catch { /* tenta no próximo ciclo */ }
    agendar(2000);
  }
  const agendar = (ms) => { clearTimeout(timer); timer = setTimeout(carregar, ms); };
  win.addEventListener('change', () => { atual = win.value; enviar({ acao: 'janela' }); });
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-rv]'); if (b) { aviso = ''; aberto = aberto === b.dataset.rv ? null : b.dataset.rv; desenhar(); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) agendar(0); });
  carregar();
})();
