// Mensagens: WhatsApp, Instagram e Messenger num mensageiro só. À esquerda a lista, à direita a conversa (no celular, uma tela por vez).
// A IA lê quem espera, separa por prioridade e sugere o texto. Responde sozinha só nos números que o dono ligar.
(() => {
  const raiz = document.getElementById('msg');
  const h = (tag, props = {}, ...filhos) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'class') e.className = v;
      else if (k === 'style') e.style.cssText = v; // o atributo style é barrado pela política de segurança
      else e.setAttribute(k, v === true ? '' : v);
    }
    e.append(...filhos.flat(9).filter((f) => f != null && f !== false && f !== ''));
    return e;
  };
  const ic = (n) => document.querySelector(`[data-i="${n}"] svg`).cloneNode(true);
  const redondo = (icone, rotulo, onclick, classe = '') => h('button', { type: 'button', class: `m-red ${classe}`, 'aria-label': rotulo, title: rotulo, onclick }, ic(icone));
  const CANAL = { wa: 'WhatsApp', ig: 'Instagram', fb: 'Messenger' };
  const TIPO = { image: 'Foto', video: 'Vídeo', audio: 'Áudio', ptt: 'Mensagem de voz', document: 'Documento', sticker: 'Figurinha', location: 'Localização', vcard: 'Contato', poll: 'Enquete', event: 'Evento', product: 'Produto', order: 'Pedido', story: 'Story', post: 'Publicação', indisponivel: 'A rede não mostra esta mensagem fora do aplicativo', apagada: 'Mensagem apagada' };
  const ICONE = { image: 'image', video: 'image', audio: 'mic', ptt: 'mic', document: 'file', sticker: 'smile', location: 'map-pin', vcard: 'user-round', poll: 'vote', event: 'calendar', product: 'zap', order: 'zap', story: 'image', post: 'image', indisponivel: 'triangle-alert' };
  const marca = (canal, classe = '') => h('img', { class: `m-marca ${classe}`, src: `/static/marcas/${canal}.svg`, alt: CANAL[canal], title: CANAL[canal] });
  const TIPOS = { parceria: 'Parceria', venda: 'Quer comprar', cliente: 'Cliente', problema: 'Problema', pagamento: 'Pagamento', fornecedor: 'Fornecedor', imprensa: 'Imprensa', pessoal: 'Pessoal', propaganda: 'Propaganda', automatica: 'Automática' };
  const fone = (p) => { const m = String(p || '').match(/^55(\d{2})(\d{4,5})(\d{4})$/); return m ? `(${m[1]}) ${m[2]}-${m[3]}` : p ? `+${p}` : ''; };
  const nome = (c) => c.nome || fone(c.telefone) || (c.grupo ? 'Grupo' : 'Sem nome');
  const agora = () => Date.now() / 1000;
  const relogio = (ts) => new Date(ts * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const diaDe = (ts) => new Date(ts * 1000).toDateString();
  const ontem = () => { const d = new Date(); d.setDate(d.getDate() - 1); return d.toDateString(); };
  const hora = (ts) => { const d = new Date(ts * 1000), dia = d.toDateString(); return dia === new Date().toDateString() ? relogio(ts) : dia === ontem() ? 'Ontem' : agora() - ts < 6 * 86400 ? d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '') : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }); };
  const nomeDia = (ts) => { const d = new Date(ts * 1000), dia = d.toDateString(); return dia === new Date().toDateString() ? 'Hoje' : dia === ontem() ? 'Ontem' : d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }); };
  const largo = matchMedia('(min-width:1000px)'), toque = matchMedia('(pointer:coarse)');

  async function api(url, corpo) {
    let r;
    const forma = corpo instanceof FormData;
    try { r = await fetch(`/campanhas/api/${url}`, corpo === undefined ? {} : { method: 'POST', ...(forma ? {} : { headers: { 'Content-Type': 'application/json' } }), body: forma ? corpo : JSON.stringify(corpo) }); } catch { throw new Error('Sem internet neste aparelho.'); }
    if (r.redirected) { location.reload(); return new Promise(() => {}); } // o login venceu
    const d = await r.json().catch(() => null);
    if (!r.ok || !d) throw new Error(d?.error || 'O serviço de campanhas não respondeu. Tente de novo em um minuto.');
    return d;
  }

  let dados = null, filtro = 'espera', canal = '', verBaixas = false, busca = '', achados = null, aberta = null, pular = null, fechar = () => {};
  const filas = new Map(); // mensagens saindo ou que não saíram, por conversa: continuam mesmo trocando de conversa
  const rascunho = (id) => { try { return localStorage.getItem(`msg:${id}`) || ''; } catch { return ''; } };
  const guardar = (id, t) => { try { if (t.trim()) localStorage.setItem(`msg:${id}`, t); else localStorage.removeItem(`msg:${id}`); } catch { /* sem espaço: segue sem rascunho */ } };
  const erro = (t) => h('p', { class: 'notice critical', role: 'alert' }, t);

  // ---------- Peças ----------
  const CORES = ['#5a3df0', '#0b7fb8', '#0a8a62', '#b4560a', '#c02a72', '#7a3fc4', '#2f62d9', '#94600a'];
  const cor = (c) => CORES[[...String(c.telefone || c.id || '')].reduce((s, x) => (s * 31 + x.charCodeAt(0)) % 9973, 7) % CORES.length];
  const avatar = (c, classe = '') => {
    const letras = c.nome ? c.nome.replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/).filter(Boolean).filter((_, i, a) => i === 0 || i === a.length - 1).map((p) => [...p][0]).join('').toUpperCase() : '';
    return h('span', { class: `m-avatar ${classe}`, style: `background:${cor(c)}`, 'aria-hidden': 'true' }, c.grupo ? ic('users') : letras || ic('user-round'), c.canal && marca(c.canal));
  };
  const ticks = (estado) => h('i', { class: `m-ticks ${estado >= 2 ? 'lida' : ''}`, role: 'img', 'aria-label': estado >= 2 ? 'Lida' : estado === 1 ? 'Entregue' : 'Enviada' }, ic(estado >= 1 ? 'check-check' : 'check'));
  let sumir;
  const aviso = h('p', { class: 'm-torrada', role: 'status', hidden: true });
  const avisar = (t) => { (document.querySelector('dialog[open]') || document.body).append(aviso); aviso.textContent = t; aviso.hidden = false; clearTimeout(sumir); sumir = setTimeout(() => { aviso.hidden = true; }, 3800); };
  const copiar = async (t) => { try { await navigator.clipboard.writeText(t); avisar('Copiado.'); } catch { avisar('Este navegador não deixou copiar.'); } };

  // Janela: sobe de baixo no celular; no computador fica no meio, ao lado (classe "lado") ou junto do ponto clicado.
  function janela(classe, rotulo, ponto, ...filhos) {
    const d = h('dialog', { class: `m-janela ${classe}`, 'aria-label': rotulo }, h('div', { class: 'm-dentro' }, ...filhos));
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
    d.addEventListener('close', () => d.remove());
    document.body.append(d);
    d.showModal();
    if (ponto && largo.matches) {
      const r = d.getBoundingClientRect();
      d.style.left = `${Math.max(10, Math.min(ponto.x, innerWidth - r.width - 10))}px`; d.style.top = `${Math.max(10, Math.min(ponto.y, innerHeight - r.height - 10))}px`;
    }
    return d;
  }
  // Áudio com botão grande, barra para arrastar e velocidade. Um de cada vez.
  let tocando = null, ritmo = 1;
  const minutos = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  function tocador(url, falta) {
    const a = h('audio', { preload: falta ? 'none' : 'metadata' }), bt = h('button', { type: 'button', class: 'm-toca', 'aria-label': 'Tocar áudio' }, ic('play'));
    const barra = h('input', { type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'Posição do áudio' }), tempo = h('small', {}, falta ? 'Tocar para baixar' : '0:00'), vel = h('button', { type: 'button', class: 'm-vel', 'aria-label': 'Velocidade' }, '1x');
    const dur = () => (Number.isFinite(a.duration) ? a.duration : 0);
    const mostrar = () => { const p = dur() ? a.currentTime / dur() : 0; barra.value = p * 1000; barra.style.setProperty('--p', `${p * 100}%`); tempo.textContent = a.currentTime > 0 ? `${minutos(a.currentTime)} / ${minutos(dur())}` : minutos(dur()); };
    const estado = (toca) => { bt.replaceChildren(ic(toca ? 'pause' : 'play')); bt.setAttribute('aria-label', toca ? 'Pausar' : 'Tocar áudio'); };
    bt.addEventListener('click', async () => {
      if (!a.paused) return a.pause();
      if (tocando && tocando !== a) tocando.pause();
      tocando = a; a.playbackRate = ritmo; vel.textContent = `${String(ritmo).replace('.', ',')}x`;
      if (!a.duration) tempo.textContent = 'Carregando…';
      try { await a.play(); } catch (e) { if (e.name !== 'AbortError') tempo.textContent = 'Não consegui abrir este áudio'; }
    });
    vel.addEventListener('click', () => { ritmo = { 1: 1.5, 1.5: 2, 2: 1 }[ritmo]; a.playbackRate = ritmo; vel.textContent = `${String(ritmo).replace('.', ',')}x`; });
    barra.addEventListener('input', () => { if (dur()) { a.currentTime = barra.value / 1000 * dur(); mostrar(); } });
    a.addEventListener('play', () => estado(true)); a.addEventListener('pause', () => estado(false)); a.addEventListener('timeupdate', mostrar); a.addEventListener('loadedmetadata', mostrar);
    a.addEventListener('ended', () => { a.currentTime = 0; mostrar(); });
    a.src = url;
    return h('div', { class: 'm-audio' }, bt, h('div', {}, barra, tempo), vel, a);
  }
  const topoJanela = (titulo) => h('header', {}, h('h2', {}, titulo), redondo('x', 'Fechar', (e) => e.currentTarget.closest('dialog').close()));
  function verMidia(url, video) {
    janela('m-luz', video ? 'Vídeo' : 'Foto', null, h('header', {}, h('a', { class: 'm-red', href: url, download: '', 'aria-label': 'Baixar', title: 'Baixar' }, ic('download')), redondo('x', 'Fechar', (e) => e.currentTarget.closest('dialog').close())),
      video ? h('video', { src: url, controls: true, autoplay: true, playsinline: true }) : h('img', { src: url, alt: 'Foto em tamanho grande' }));
  }

  // Texto como no WhatsApp: links, *negrito*, _itálico_, ~riscado~ e ```código```.
  const MARCA = { '*': 'strong', _: 'em', '~': 's' };
  function formatar(t) {
    const out = [], re = /(https?:\/\/[^\s<>"]+)|```([\s\S]+?)```|(?<![\p{L}\p{N}])([*_~])(?=\S)([^\n]*?\S)\3(?![\p{L}\p{N}])/gu;
    let i = 0;
    for (const m of t.matchAll(re)) {
      if (m.index > i) out.push(t.slice(i, m.index));
      i = m.index + m[0].length;
      if (m[1]) { const url = m[1].replace(/[.,;:!?)\]]+$/, ''); out.push(h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, url), m[1].slice(url.length)); } else if (m[2]) out.push(h('code', {}, m[2])); else out.push(h(MARCA[m[3]], {}, formatar(m[4])));
    }
    out.push(t.slice(i));
    return out.filter(Boolean);
  }
  const soEmoji = (t) => t.length < 30 && /^(?:\p{RI}\p{RI}|\p{Extended_Pictographic}(?:\p{EMod}|\uFE0F)?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*\s*){1,3}$/u.test(t);

  // ---------- Lista ----------
  let demora;
  const limpa = redondo('x', 'Limpar a busca', () => { campoBusca.value = ''; buscar(); campoBusca.focus(); });
  const campoBusca = h('input', { type: 'text', inputmode: 'search', enterkeyhint: 'search', placeholder: 'Procurar pessoa ou mensagem', 'aria-label': 'Procurar pessoa ou mensagem', oninput: () => buscar() });
  const corpoLista = h('div', { class: 'm-corpo' }), abas = h('div', { class: 'm-abas', role: 'group', 'aria-label': 'Mostrar' }), faixa = h('div', { class: 'm-faixa' });
  const redes = h('div', { class: 'm-redes', role: 'group', 'aria-label': 'Rede' });
  const conta = h('select', { 'aria-label': 'De qual conta', onchange: () => { canal = conta.value; desenhar(); } });
  const sub = h('p', {});
  const painel = h('section', { class: 'm-lista', 'aria-label': 'Conversas' },
    h('header', {}, h('div', { class: 'm-titulo' }, h('div', {}, h('h1', {}, 'Mensagens'), sub), redondo('plus', 'Nova conversa', () => novaConversa()), redondo('sliders', 'Ajustes da IA', () => { location.hash = 'ia'; })),
      redes, h('div', { class: 'm-busca' }, ic('search'), campoBusca, limpa), h('div', { class: 'm-filtros' }, abas), faixa), corpoLista);
  const vazio = h('section', { class: 'm-vazio-lado' }, h('span', {}, ic('bot')), h('h2', {}, 'Escolha uma conversa'), h('p', {}, 'O que a IA responder sozinha aparece marcado em cada conversa.'));
  const tela = h('div', { class: 'm-app' }, painel, vazio);
  const contaDe = (c) => c.id.split('~').slice(0, 2).join('~');

  function buscar() {
    busca = campoBusca.value.trim(); limpa.hidden = !busca; achados = null;
    clearTimeout(demora);
    if (busca.length > 1) demora = setTimeout(async () => { const q = busca; try { const r = await api(`caixa/procurar?q=${encodeURIComponent(q)}`); if (q === busca) { achados = r; desenhar(); } } catch { /* a busca na lista continua valendo */ } }, 350);
    desenhar();
  }
  // Com a leitura da IA, a linha mostra o que a pessoa quer.
  function linha(c) {
    const t = c.espera && c.triagem, ras = aberta !== c.id && rascunho(c.id), resumo = !ras && !c.motivo && t?.resumo, tipoIa = TIPOS[t?.tipo], parada = (filas.get(c.id) || []).some((x) => x.erro);
    const previa = parada ? [h('b', { class: 'critical' }, 'Não saiu. '), 'Abra para tentar de novo'] : ras ? [h('b', { class: 'm-rascunho' }, 'Rascunho: '), ras] : c.motivo ? c.motivo : resumo || [c.meu && (c.canal === 'wa' ? ticks(c.estado || 0) : 'Você: '), c.tipo !== 'chat' && ICONE[c.tipo] && ic(ICONE[c.tipo]), c.texto || TIPO[c.tipo] || 'Mensagem'];
    return h('a', { class: `m-item${c.novas ? ' nova' : ''}`, href: `#${encodeURIComponent(c.id)}`, 'aria-current': aberta === c.id ? 'true' : null }, avatar(c),
      h('span', { class: 'm-meio' }, h('span', { class: 'm-l1' }, h('b', {}, nome(c)), h('time', {}, hora(c.ts))),
        h('span', { class: 'm-l2' }, h('span', { class: resumo || c.motivo ? 'duas' : '' }, previa), c.novas ? h('b', { class: 'm-novas', 'aria-label': `${c.novas} não lidas` }, c.novas > 99 ? '99+' : String(c.novas)) : c.espera && h('i', { class: `m-ponto ${t?.nivel || ''}`, title: 'Esperando você' })),
        h('span', { class: 'm-l3' }, c.chamou && h('i', { class: 'm-tag alta' }, 'A IA chamou você'), c.ia && h('i', { class: 'm-tag ia' }, ic('sparkles'), 'IA atendendo'), tipoIa && h('i', { class: `m-tag ${t.nivel}` }, tipoIa), h('small', {}, c.conta))));
  }
  const secao = (titulo, itens, extra) => (itens.length ? [h('h2', { class: 'm-secao' }, titulo, h('span', {}, String(itens.length)), extra), ...itens] : []);
  function porPrioridade(l) {
    const n = (x) => l.filter((c) => (c.triagem?.nivel || 'media') === x), baixas = n('baixa');
    const limpar = h('button', { type: 'button', class: 'ghost small', onclick: async (e) => {
      if (!confirm(`Marcar ${baixas.length === 1 ? 'esta conversa' : `estas ${baixas.length} conversas`} como resolvida${baixas.length === 1 ? '' : 's'}? Se a pessoa escrever de novo, ela volta.`)) return;
      e.target.disabled = true;
      try { for (const c of baixas) await api('caixa/resolver', { id: c.id }); } catch (x) { avisar(x.message); }
      carregar();
    } }, 'Resolver todas');
    return [...secao('Atenda primeiro', n('alta').map(linha)), ...secao(dados.triagem.ligada ? 'Precisam de resposta' : 'Esperando você', n('media').map(linha)),
      baixas.length && h('details', { class: 'm-baixas', open: verBaixas, ontoggle: (e) => { verBaixas = e.target.open; } }, h('summary', {}, `Podem esperar (${baixas.length})`, ic('chevron-down')), h('div', { class: 'm-limpar' }, h('span', {}, 'Propaganda, mensagens automáticas e conversas encerradas.'), limpar), baixas.map(linha))].filter(Boolean);
  }
  // O que a IA está fazendo agora, em uma frase.
  function situacaoIa() {
    const t = dados.triagem, lendo = dados.conversas.filter((c) => c.espera && (!c.triagem || c.triagem.antiga)).length;
    const resp = dados.numeros.filter((n) => n.ia).map((n) => n.nome.replace('WhatsApp ', ''));
    const [classe, texto] = !dados.ia.temChave ? ['critical', 'IA parada: falta a chave da Fusai'] : t.erro ? ['critical', `A IA parou de ler: ${t.erro}`]
      : resp.length ? ['on', `IA respondendo no WhatsApp ${resp.length > 1 ? `${resp.slice(0, -1).join(', ')} e ${resp.at(-1)}` : resp[0]}`] : ['', t.limite ? 'IA no limite de leituras de hoje' : lendo ? `IA lendo ${lendo === 1 ? '1 conversa' : `${lendo} conversas`}` : 'A IA não responde ninguém sozinha'];
    return h('a', { class: `m-ia ${classe}`, href: dados.ia.temChave ? '#ia' : '/chaves#FUSAI_API_KEY' }, ic('sparkles'), h('span', {}, texto), ic('chevron-right'));
  }

  function desenhar() {
    if (!dados) return;
    const todas = dados.conversas.filter((c) => !canal || c.canal === canal || contaDe(c) === canal), rede = canal.split('~')[0];
    redes.replaceChildren(...['', 'wa', 'ig', 'fb'].map((k) => { const n = dados.conversas.filter((c) => c.espera && (!k || c.canal === k)).length; return h('button', { type: 'button', 'aria-pressed': String(rede === k), 'aria-label': `${k ? CANAL[k] : 'Todas as redes'}${n ? `, ${n} esperando` : ''}`, onclick: () => { canal = k; if (!dados.conversas.some((c) => c.canal === k && c.espera) && k && filtro === 'espera') filtro = 'todas'; desenhar(); corpoLista.scrollTop = 0; } }, k ? marca(k) : h('span', {}, 'Tudo'), k && h('span', {}, CANAL[k]), n ? h('b', {}, n > 99 ? '99+' : String(n)) : ''); }));
    const grupos = { espera: todas.filter((c) => c.espera), todas: todas.filter((c) => !c.grupo), novas: todas.filter((c) => c.novas && !c.grupo), parceria: todas.filter((c) => c.espera && c.triagem?.tipo === 'parceria'), ia: todas.filter((c) => c.ia), grupos: todas.filter((c) => c.grupo) };
    const rotulos = { espera: 'Para você', todas: 'Todas', novas: 'Não lidas', parceria: 'Parcerias', ia: 'Com a IA', grupos: 'Grupos' };
    const altas = grupos.espera.filter((c) => c.triagem?.nivel === 'alta').length, n = grupos.espera.length;
    sub.textContent = altas ? `${altas === 1 ? '1 prioridade' : `${altas} prioridades`}, ${n} esperando você` : n ? `${n === 1 ? '1 pessoa espera' : `${n} pessoas esperam`} você` : 'Ninguém esperando você';
    document.title = `${n ? `(${n}) ` : ''}Mensagens · Fuse Control`;
    abas.replaceChildren(...Object.keys(rotulos).filter((k) => !['ia', 'parceria'].includes(k) || filtro === k || grupos[k].length).map((k) => h('button', { type: 'button', 'aria-pressed': String(filtro === k), onclick: () => { filtro = k; desenhar(); corpoLista.scrollTop = 0; } }, rotulos[k], ['espera', 'parceria', 'novas'].includes(k) && grupos[k].length ? h('b', {}, String(grupos[k].length)) : '')), conta);
    const contas = !rede ? [] : [[rede, 'Todas as contas'], ...(rede === 'wa' ? dados.numeros.filter((x) => !x.protegido || x.ligado).map((x) => [`wa~${x.slot}`, x.nome + (x.telefone ? `, final ${x.telefone.slice(-4)}` : '')]) : [...new Map(dados.conversas.filter((c) => c.canal === rede).map((c) => [contaDe(c), c.conta]))])];
    conta.hidden = contas.length < 3;
    if (document.activeElement !== conta) { conta.replaceChildren(...contas.map(([k, r]) => h('option', { value: k }, r))); conta.value = canal; conta.toggleAttribute('data-on', canal !== rede); }
    const fora = dados.numeros.filter((x) => !x.ligado && !x.protegido), semDirect = dados.contas.filter((c) => c.semMensagens), vencidas = dados.contas.filter((c) => c.vencida);
    const abertos = new Set([...faixa.querySelectorAll('details[open]')].map((x) => x.dataset.k));
    const dica = (k, titulo, ...corpo) => h('details', { class: 'm-dica', 'data-k': k, open: abertos.has(k) }, h('summary', {}, ic('triangle-alert'), h('span', {}, titulo), ic('chevron-down')), h('p', {}, ...corpo));
    faixa.replaceChildren(...[
      situacaoIa(),
      fora.length && h('a', { class: 'm-ia critical', href: '/campanhas/#hoje' }, ic('triangle-alert'), h('span', {}, `${fora.map((x) => x.nome).join(', ')} ${fora.length === 1 ? 'desligado' : 'desligados'}: não chega mensagem`), ic('chevron-right')),
      semDirect.length && dica('direct', `Falta liberar o Direct de ${semDirect.map((c) => c.nome).join(' e ')}`, 'No aplicativo do Instagram dessa conta: Configurações, Mensagens e respostas aos stories, Controles de mensagens, Ferramentas conectadas, e ligue "Permitir acesso às mensagens".'),
      vencidas.length && dica('meta', `${vencidas.length} ${vencidas.length === 1 ? 'conta' : 'contas'} da Meta sem acesso`, `${vencidas.map((c) => c.nome).join(', ')}. O Facebook encerrou a conexão delas. ${vencidas.some((c) => c.posts) ? 'Há postagens esperando nelas. ' : 'Nenhuma postagem depende delas agora. '}`, h('a', { href: '/campanhas/#ajustes' }, 'Conectar de novo')),
    ].filter(Boolean));
    faixa.hidden = !!busca;
    const s = busca.toLowerCase(), so = s.replace(/\D/g, '');
    const lista = (s ? todas : grupos[filtro]).filter((c) => !s || nome(c).toLowerCase().includes(s) || (so.length > 3 && String(c.telefone || '').includes(so))).slice(0, 200);
    const onde = corpoLista.scrollTop;
    if (s) {
      const msgs = (achados?.mensagens || []).map((m) => h('a', { class: 'm-item', href: `#${encodeURIComponent(m.id)}`, onclick: () => { pular = m.msg; if (aberta === m.id) irAberta(); } }, avatar({ ...m, canal: 'wa' }), h('span', { class: 'm-meio' }, h('span', { class: 'm-l1' }, h('b', {}, nome(m)), h('time', {}, hora(m.ts))), h('span', { class: 'm-l2' }, h('span', { class: 'duas' }, m.meu && 'Você: ', realce(m.texto))), h('span', { class: 'm-l3' }, h('small', {}, m.conta)))));
      const ja = new Set(lista.map((c) => String(c.telefone || '').slice(-8)));
      const pessoas = (achados?.contatos || []).filter((c) => !ja.has(String(c.telefone).slice(-8))).map((c) => h('button', { type: 'button', class: 'm-item', onclick: () => novaConversa(c) }, avatar(c), h('span', { class: 'm-meio' }, h('span', { class: 'm-l1' }, h('b', {}, nome(c))), h('span', { class: 'm-l2' }, fone(c.telefone)))));
      const tudo = [...secao('Conversas', lista.map(linha)), ...secao('Mensagens', msgs), ...secao('Contatos', pessoas)];
      corpoLista.replaceChildren(...(tudo.length ? tudo : [h('p', { class: 'm-nada' }, achados || busca.length < 2 ? 'Nada encontrado.' : 'Procurando…')]));
    } else corpoLista.replaceChildren(...(!lista.length ? [h('p', { class: 'm-nada' }, rede && !dados.conversas.some((c) => c.canal === rede) ? [marca(rede, 'grande'), dados.redes?.[rede] ? `Nenhuma conversa no ${CANAL[rede]}.` : `Nenhuma conta do ${CANAL[rede]} conectada agora.`, !dados.redes?.[rede] && h('a', { href: '/campanhas/#ajustes' }, 'Conectar')] : [ic('circle-check'), { espera: 'Tudo respondido.', novas: 'Tudo lido.' }[filtro] || 'Nenhuma conversa aqui.'])] : filtro === 'espera' ? porPrioridade(lista) : lista.map(linha)));
    corpoLista.scrollTop = onde;
  }
  function realce(t) {
    const i = t.toLowerCase().indexOf(busca.toLowerCase());
    if (i < 0) return t.slice(0, 120);
    const de = Math.max(0, i - 30);
    return [de ? '…' : '', t.slice(de, i), h('mark', {}, t.slice(i, i + busca.length)), t.slice(i + busca.length, i + 120)];
  }
  async function carregar(forcar) {
    try { dados = await api(`caixa${forcar ? '?atualizar=1' : ''}`); const c = aberta && !document.hidden && dados.conversas.find((x) => x.id === aberta); if (c) c.novas = 0; desenhar(); } catch (e) { if (!dados) corpoLista.replaceChildren(erro(e.message)); }
  }

  function novaConversa(quem) {
    const livres = (dados?.numeros || []).filter((n) => n.ligado && !n.protegido);
    if (!livres.length) return avisar('Nenhum WhatsApp conectado para começar uma conversa.');
    const tel = h('input', { type: 'tel', inputmode: 'tel', placeholder: '(43) 99999-0000', required: true, value: quem ? fone(quem.telefone) : null });
    const de = h('select', {}, livres.map((n) => h('option', { value: n.slot }, `${n.nome}${n.telefone ? `, ${fone(n.telefone)}` : ''}`)));
    const nota = h('p', { class: 'critical', role: 'alert' }), vai = h('button', {}, 'Abrir conversa');
    const j = janela('m-form', 'Nova conversa', null, topoJanela(quem?.nome || 'Nova conversa'), h('form', { onsubmit: async (e) => {
      e.preventDefault(); vai.disabled = true; nota.textContent = '';
      try { const r = await api('caixa/nova', { conta: de.value, telefone: tel.value }); j.close(); campoBusca.value = ''; buscar(); location.hash = encodeURIComponent(r.id); } catch (x) { nota.textContent = x.message; vai.disabled = false; }
    } }, h('label', {}, 'Telefone com DDD', tel), livres.length > 1 && h('label', {}, 'Mandar por', de), nota, vai));
    if (!quem) tel.focus();
  }

  // ---------- Conversa ----------
  const EMOJIS = '😀 😃 😄 😁 😅 😂 🤣 😊 🙂 😉 😍 🥰 😘 😋 😎 🤩 🥳 🤔 🤗 🤝 😮 😲 😢 😭 😤 😡 😴 😬 🙄 😇 👍 👎 👏 🙌 🙏 💪 👌 ✌️ 🤞 👋 👉 👇 ☝️ ❤️ 🧡 💛 💚 💙 💜 🖤 💯 🔥 ✨ ⭐ 🎉 🎁 🎯 🚀 💡 ⚡ ✅ ❌ ⚠️ ❓ ❗ ⏰ 📅 📌 📎 📷 🎥 🎤 📱 💻 📦 🛒 🛍️ 💰 💳 🧾 📈 📊 🏪 🏠 🚗 🚚 ☕ 🍕 🍔 🍰 🎂 🌞 🌙 🌈 🐶 🐱'.split(' ');
  const RAPIDAS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
  let irAberta = () => {};

  function abrir(id) {
    fechar();
    aberta = id;
    const [can, slot, ...resto] = id.split('~'), alvo = resto.join('~'), zap = can === 'wa', pessoa = zap && alvo.endsWith('@s.whatsapp.net');
    const num = dados?.numeros.find((n) => n.slot === slot);
    let item = dados?.conversas.find((c) => c.id === id) || { id, canal: can, conta: zap ? num?.nome || 'WhatsApp' : CANAL[can], nome: null, telefone: pessoa ? alvo.split('@')[0] : null, grupo: alvo.endsWith('@g.us') };
    const todas = new Map(), nos = new Map(), fila = filas.get(id) || []; filas.set(id, fila);
    let vivo = true, mais = false, lendoMais = false, depois = [], novaDesde = null, primeira = true, naoVi = 0, citando = null, editando = null, anexos = [], gravando = null, pode = false, inteira = false, buscando = false;

    const titulo = h('b', {}), subt = h('small', {}), cara = h('span', {});
    const resolvida = redondo('circle-check', 'Marcar como resolvida', async () => { try { await api('caixa/resolver', { id }); avisar('Resolvida. Se a pessoa escrever, ela volta.'); if (!largo.matches) location.hash = ''; item = { ...item, espera: false }; cabecalho(); carregar(); } catch (e) { avisar(e.message); } });
    const contexto = h('div', { class: 'm-contexto' });
    const msgs = h('ol', { class: 'm-falas', 'aria-label': 'Mensagens' }), rolo = h('div', { class: 'm-rolo' }, msgs);
    const contador = h('b', { hidden: true }), desce = h('button', { type: 'button', class: 'm-desce', hidden: true, 'aria-label': 'Ir para a última mensagem', onclick: () => rolo.scrollTo({ top: rolo.scrollHeight, behavior: 'smooth' }) }, contador, ic('chevron-down'));
    const nota = h('div', { class: 'm-nota', role: 'status' });
    const tira = h('div', { class: 'm-tira', hidden: true }), bandeja = h('div', { class: 'm-bandeja', hidden: true }), carinhas = h('div', { class: 'm-carinhas', hidden: true });
    const campo = h('textarea', { rows: 1, placeholder: 'Mensagem', 'aria-label': 'Mensagem', enterkeyhint: toque.matches ? 'enter' : 'send' });
    const arq = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => { anexar(arq.files); arq.value = ''; } });
    const ditar = h('button', { type: 'button' }, ic('mic'), h('span', {}, 'Ditar'));
    const ideia = h('button', { type: 'button', class: 'm-ideia', onclick: sugerir }, ic('sparkles'), 'Sugerir resposta');
    const manda = h('button', { type: 'submit', class: 'm-manda' });
    const caixaTexto = h('div', { class: 'm-campo' }, redondo('smile', 'Emojis', () => { carinhas.hidden = !carinhas.hidden; if (!carinhas.hidden && !carinhas.firstChild) carinhas.append(...EMOJIS.map((x) => h('button', { type: 'button', 'aria-label': x, onclick: () => inserir(x) }, x))); }), h('div', { class: 'm-escrita' }, campo), zap && redondo('paperclip', 'Mandar foto ou arquivo', () => arq.click()));
    const linhaEnvio = h('div', { class: 'm-linha' }, caixaTexto, manda);
    const grava = h('div', { class: 'm-grava', hidden: true });
    const form = h('form', { class: 'm-escreve', hidden: true, onsubmit: (e) => { e.preventDefault(); if (manda.dataset.modo === 'voz') gravar(); else enviar(); } }, nota, tira, bandeja,
      h('div', { class: 'm-atalhos' }, ideia, h('button', { type: 'button', onclick: abrirProntas }, ic('zap'), 'Prontas'), ditar), linhaEnvio, grava, carinhas, arq);
    const trava = h('p', { class: 'm-trava', hidden: true });
    let linkApp = null; // abre esta mesma conversa no Instagram
    const caixa = h('section', { class: 'm-conversa', 'aria-label': 'Conversa' },
      h('header', {}, redondo('arrow-left', 'Voltar', () => { location.hash = ''; }, 'm-volta'), h('button', { type: 'button', class: 'm-quem', 'aria-label': 'Ver a ficha', onclick: abrirFicha }, cara, h('span', {}, titulo, subt)), resolvida),
      contexto, h('div', { class: 'm-meio-tela' }, rolo, desce), trava, form);
    vazio.hidden = true; tela.append(caixa);
    document.documentElement.classList.add('m-aberta');

    const noFim = () => rolo.scrollHeight - rolo.scrollTop - rolo.clientHeight < 90;
    const irAoFim = () => { rolo.scrollTop = rolo.scrollHeight; };
    function mudou() {
      campo.style.height = 'auto'; campo.style.height = `${Math.min(campo.scrollHeight, 168)}px`;
      const modo = zap && !campo.value.trim() && !anexos.length && !editando && window.MediaRecorder ? 'voz' : 'texto';
      if (manda.dataset.modo !== modo) { manda.dataset.modo = modo; manda.replaceChildren(ic(modo === 'voz' ? 'mic' : 'arrow-up')); manda.setAttribute('aria-label', modo === 'voz' ? 'Gravar mensagem de voz' : 'Enviar'); }
      if (!editando) guardar(id, campo.value);
    }
    const calar = window.fuseMicrofone(ditar, campo, mudou);
    function inserir(t) {
      const [a, b] = [campo.selectionStart, campo.selectionEnd];
      campo.setRangeText(t, a, b, 'end'); mudou();
      if (!toque.matches) campo.focus();
    }
    campo.addEventListener('input', mudou);
    campo.addEventListener('focus', () => { if (toque.matches) carinhas.hidden = true; });
    campo.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !toque.matches) { e.preventDefault(); if (campo.value.trim() || anexos.length) enviar(); }
      if (e.key === 'Escape' && (citando || editando)) { e.stopPropagation(); soltarTira(); }
      if (e.key === 'ArrowUp' && !campo.value && zap) { const m = [...todas.values()].findLast((x) => x.meu && x.tipo === 'chat'); if (m && agora() - m.ts < 900) { e.preventDefault(); editar(m); } }
    });
    campo.addEventListener('paste', (e) => { if (zap && e.clipboardData.files.length) { e.preventDefault(); anexar(e.clipboardData.files); } });
    caixa.addEventListener('dragover', (e) => { if (zap && pode) e.preventDefault(); });
    caixa.addEventListener('drop', (e) => { if (zap && pode && e.dataTransfer.files.length) { e.preventDefault(); anexar(e.dataTransfer.files); } });

    // ----- Cabeçalho e situação -----
    function cabecalho() {
      titulo.textContent = nome(item);
      subt.textContent = [item.nome && item.telefone ? fone(item.telefone) : '', item.conta].filter(Boolean).join(' · ');
      cara.replaceChildren(avatar(item, 'medio'));
      resolvida.hidden = !item.espera;
      const t = item.espera && item.triagem;
      const mudar = (rotulo, para) => h('button', { type: 'button', class: 'small ghost', onclick: async (e) => { e.target.disabled = true; try { await api(`atendimento/conversas/${item.atendimento}/situacao`, { para }); await ler(); carregar(); } catch (x) { avisar(x.message); e.target.disabled = false; } } }, rotulo);
      contexto.replaceChildren(...[
        item.atendimento && h('div', { class: `m-vez ${item.ia ? 'ia' : item.chamou ? 'chamou' : ''}` }, ic(item.ia ? 'sparkles' : 'user-round'), h('span', {}, item.ia ? 'A IA está atendendo esta pessoa' : item.chamou ? `A IA chamou você${item.motivo ? `: ${item.motivo}` : ''}` : 'Você está atendendo: a IA fica quieta'), item.ia ? mudar('Assumir', 'equipe') : mudar('Devolver à IA', 'ia')),
        t?.resumo && h('div', { class: `m-leitura${inteira ? ' inteira' : ''}`, onclick: () => { inteira = !inteira; cabecalho(); } }, h('p', {}, TIPOS[t.tipo] && h('i', { class: `m-tag ${t.nivel}` }, TIPOS[t.tipo]), t.resumo), t.fazer && h('small', {}, t.fazer)),
      ].filter(Boolean));
    }

    // ----- Mensagens -----
    // Story e publicação podem ser vídeo; o que já saiu da Meta ou do celular vira um aviso com nova tentativa.
    function semFoto(img, m, url) {
      const botao = img.closest('button');
      if (['story', 'post'].includes(m.tipo) && !img.dataset.foi) { const v = h('video', { src: url, controls: true, preload: 'metadata', playsinline: true, onerror: () => v.replaceWith(h('span', { class: 'm-sem' }, ic('image'), `${TIPO[m.tipo]} não está mais disponível`)) }); return botao.replaceWith(v); }
      botao.replaceWith(h('button', { type: 'button', class: 'm-baixa', onclick: (e) => e.currentTarget.replaceWith(h('button', { type: 'button', class: `m-foto ${m.tipo}`, 'aria-label': 'Ver a foto', onclick: () => verMidia(url) }, h('img', { src: `${url}${url.includes('?') ? '&' : '?'}de=${Date.now()}`, alt: TIPO[m.tipo], onerror: (x) => semFoto(x.target, m, url) }))) }, h('span', {}, ic('download')), h('b', {}, `${TIPO[m.tipo]} não carregou`), h('small', {}, 'Tocar para tentar de novo')));
    }
    function contatoDe(m) {
      return m.texto.split('\n\n').map((c) => { const [n, ...tels] = c.split('\n'), tel = (tels[0] || '').replace(/\D/g, ''); return h('div', { class: 'm-contato' }, avatar({ nome: n, id: n }, 'medio'), h('span', {}, h('b', {}, n), h('small', {}, tels.map((t) => t).join(', '))), tel && h('button', { type: 'button', class: 'small ghost', onclick: () => novaConversa({ nome: n, telefone: tel.length <= 11 ? `55${tel}` : tel }) }, 'Conversar')); });
    }
    function corpoDe(m) {
      const url = m.local || (m.arquivo && `/campanhas/${m.arquivo}`);
      if (m.tipo === 'apagada') return [h('span', { class: 'm-apagada' }, ic('x'), m.meu ? 'Você apagou esta mensagem' : 'Mensagem apagada')];
      const figura = ['image', 'sticker', 'story', 'post'].includes(m.tipo), foto = (e) => verMidia(url, !e.currentTarget.querySelector('img'));
      const grande = m.tamanho > 1e6 ? `${(m.tamanho / 1048576).toFixed(m.tamanho > 1e7 ? 0 : 1).replace('.', ',')} MB` : '';
      const midia = !url ? !['chat', 'story'].includes(m.tipo) && h('span', { class: 'm-sem' }, ic(ICONE[m.tipo] || 'file'), TIPO[m.tipo] || 'Arquivo', ['image', 'video', 'audio', 'ptt', 'document', 'sticker'].includes(m.tipo) && h('small', {}, 'não está guardado aqui'))
        : m.falta && m.tipo === 'video' ? h('button', { type: 'button', class: 'm-baixa', onclick: (e) => e.currentTarget.replaceWith(h('video', { src: url, controls: true, autoplay: true, playsinline: true })) }, h('span', {}, ic('play')), h('b', {}, 'Ver vídeo'), grande && h('small', {}, grande))
        : figura ? h('button', { type: 'button', class: `m-foto ${m.tipo}`, 'aria-label': 'Ver a foto', onclick: foto }, h('img', { src: url, alt: TIPO[m.tipo], loading: 'lazy', onload: () => { if (colado) irAoFim(); }, onerror: (e) => semFoto(e.target, m, url) }))
          : m.tipo === 'video' ? h('video', { src: url, controls: true, preload: 'metadata', playsinline: true })
            : m.tipo === 'audio' || m.tipo === 'ptt' ? tocador(url, m.falta)
              : h('a', { class: 'm-doc', href: url, target: '_blank', rel: 'noopener' }, h('span', {}, ic('file')), h('b', {}, m.nomeArquivo || (!/\s/.test(m.texto) && /\.\w{2,5}$/.test(m.texto) ? m.texto : 'Documento'), grande && h('small', {}, grande)), ic('download'));
      const q = m.cita;
      return [item.grupo && !m.meu && h('b', { class: 'm-autor', style: `color:${cor({ id: m.quem })}` }, /^\d{10,}$/.test(m.quem) ? fone(m.quem) : m.quem || ''),
        q && h('button', { type: 'button', class: 'm-cita', onclick: () => q.id && irPara(q.id) }, h('b', {}, q.meu ? 'Você' : q.quem || nome(item)), h('span', {}, q.texto || TIPO[q.tipo] || 'Mensagem')),
        midia, m.tipo === 'story' && h('span', { class: 'm-sem' }, ic('image'), url ? m.texto : `${m.texto} (já saiu do ar)`), m.tipo === 'indisponivel' && item.canal !== 'wa' && h('a', { class: 'm-doc', href: item.canal === 'ig' ? linkApp || 'https://www.instagram.com/direct/inbox/' : 'https://business.facebook.com/latest/inbox', target: '_blank', rel: 'noopener noreferrer' }, h('span', {}, marca(item.canal)), h('b', {}, `Abrir no ${CANAL[item.canal]}`), ic('external-link')), m.link && h('a', { class: 'm-doc', href: m.link, target: '_blank', rel: 'noopener noreferrer' }, h('span', {}, ic('external-link')), h('b', {}, 'Ver a publicação')), m.tipo === 'vcard' && contatoDe(m),
        m.texto && !['story', 'vcard'].includes(m.tipo) && !(m.tipo === 'document' && /^\S+\.\w{2,5}$/.test(m.texto)) && h('span', { class: `m-texto${!midia && !q && soEmoji(m.texto) ? ' grande' : ''}` }, formatar(m.texto))];
    }
    function bolha(m, cola) {
      const opcoes = (ponto) => m.tipo !== 'apagada' && !m.tmp && menu(m, ponto);
      const li = h('li', { class: `m-b${m.meu ? ' meu' : ''}${m.ia ? ' ia' : ''}${cola ? ' cola' : ''}${m.erro ? ' falhou' : ''}${m.tipo === 'apagada' ? ' sumiu' : ''}${m.tipo === 'sticker' ? ' figurinha' : ''}` },
        h('div', { class: 'm-bolha' }, corpoDe(m),
          h('span', { class: 'm-rodape' }, m.ia && h('i', { class: 'm-feita' }, ic('sparkles'), 'IA'), m.editada && m.tipo !== 'apagada' && h('span', {}, 'editada'), m.hora ?? relogio(m.ts), m.tmp ? h('i', { class: 'm-ticks', role: 'img', 'aria-label': m.erro ? 'Não saiu' : 'Enviando' }, ic(m.erro ? 'triangle-alert' : 'clock')) : m.meu && zap && m.tipo !== 'apagada' && ticks(m.estado || 0)),
          m.tipo !== 'apagada' && !m.tmp && h('button', { type: 'button', class: 'm-seta', 'aria-label': 'Opções da mensagem', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); opcoes({ x: r.left - 120, y: r.bottom }); } }, ic('chevron-down'))),
        m.reacoes?.length > 0 && h('button', { type: 'button', class: 'm-reacoes', 'aria-label': `Reações: ${m.reacoes.map((r) => `${r.emoji} ${r.quem}`).join(', ')}`, onclick: () => avisar(m.reacoes.map((r) => `${r.emoji} ${r.quem}`).join(', ')) }, [...new Set(m.reacoes.map((r) => r.emoji))].join(''), m.reacoes.length > 1 && h('small', {}, String(m.reacoes.length))),
        m.erro && h('div', { class: 'm-falha' }, h('span', {}, m.erro), h('button', { type: 'button', class: 'small', onclick: () => { m.erro = null; pintar(); mandar(m); } }, 'Tentar de novo'), h('button', { type: 'button', class: 'small ghost', onclick: () => { fila.splice(fila.indexOf(m), 1); if (!campo.value) { campo.value = m.texto; mudou(); } pintar(); } }, 'Tirar')),
        m.agendada && h('div', { class: 'm-falha' }, h('span', {}, m.agendada.erro ? `Não saiu: ${m.agendada.erro}` : `Sai ${new Date(m.agendada.quando * 1000).toLocaleString('pt-BR', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}`), h('button', { type: 'button', class: 'small ghost', onclick: async (e) => { e.target.disabled = true; try { await api('caixa/depois', { cancelar: m.agendada.id }); if (!campo.value.trim()) { campo.value = m.texto; mudou(); } await ler(); } catch (x) { avisar(x.message); e.target.disabled = false; } } }, 'Cancelar')));
      if (m.tipo === 'apagada' || m.tmp) return li;
      li.addEventListener('contextmenu', (e) => { if (e.target.closest('a')) return; e.preventDefault(); if (!toque.matches) opcoes({ x: e.clientX, y: e.clientY }); });
      // Segurar abre as opções; arrastar para a direita responde.
      let x0 = 0, y0 = 0, dx = 0, seg = null, puxa = false;
      const larga = () => { clearTimeout(seg); li.style.transform = ''; li.classList.remove('puxa'); };
      li.addEventListener('touchstart', (e) => { if (e.target.closest('.m-audio,video')) { x0 = 0; return; } [x0, y0, dx, puxa] = [e.touches[0].clientX, e.touches[0].clientY, 0, false]; clearTimeout(seg); seg = setTimeout(() => { seg = null; navigator.vibrate?.(12); opcoes(); }, 480); }, { passive: true });
      li.addEventListener('touchmove', (e) => {
        const ax = e.touches[0].clientX - x0, ay = e.touches[0].clientY - y0;
        if (Math.abs(ax) > 9 || Math.abs(ay) > 9) clearTimeout(seg);
        if (!zap || !pode || x0 < 24) return;
        if (!puxa && ax > 12 && ax > Math.abs(ay) * 1.6) { puxa = true; li.classList.add('puxa'); }
        if (puxa) { dx = Math.max(0, Math.min(ax, 76)); li.style.transform = `translateX(${dx}px)`; }
      }, { passive: true });
      li.addEventListener('touchend', (e) => { if (puxa && dx > 54) responder(m); if (seg === null && e.cancelable && document.querySelector('.m-menu')) e.preventDefault(); larga(); });
      li.addEventListener('touchcancel', larga);
      return li;
    }
    // Só troca o que mudou: refazer tudo cortaria um áudio tocando.
    function pintar() {
      const quer = [], usados = new Set();
      const por = (chave, marca, criar) => { let n = nos.get(chave); if (!n || n.marca !== marca) { n = { marca, el: criar() }; nos.set(chave, n); } usados.add(chave); quer.push(n.el); };
      let dia = '', ant = null;
      const lista = [...todas.values()].sort((a, b) => a.ts - b.ts || (Number(a.id) - Number(b.id) || 0));
      const tudo = [...lista, ...fila, ...depois.map((d) => ({ id: `d${d.id}`, tmp: true, meu: true, tipo: 'chat', texto: d.texto, ts: agora(), hora: '', agendada: d }))];
      if (mais) por('mais', '', () => h('li', { class: 'm-dia' }, h('span', {}, 'Carregando anteriores…')));
      else if (zap && lista.length) por('antigas', buscando ? 'b' : '', () => h('li', { class: 'm-dia' }, h('button', { type: 'button', class: 'small ghost', disabled: buscando, onclick: maisAntigas }, buscando ? 'Pedindo ao celular…' : 'Buscar mais antigas no celular')));
      for (const m of tudo) {
        if (diaDe(m.ts) !== dia) { dia = diaDe(m.ts); ant = null; por(`dia${dia}`, nomeDia(m.ts), () => h('li', { class: 'm-dia' }, h('span', {}, nomeDia(m.ts)))); }
        if (novaDesde !== null && m.id === novaDesde) { ant = null; por('novas', '', () => h('li', { class: 'm-divisa' }, h('span', {}, 'Mensagens novas'))); }
        const cola = !!ant && ant.meu === m.meu && ant.quem === m.quem && !!ant.ia === !!m.ia && m.ts - ant.ts < 300;
        por(`m${m.id}`, JSON.stringify([m.tipo, m.texto, m.estado, m.editada, m.reacoes, m.ia, m.arquivo, m.erro, m.cita, m.falta && m.tipo !== 'video', m.link, cola, m.agendada, item.grupo]), () => { const li = bolha(m, cola); li.dataset.id = m.id; return li; });
        ant = m;
      }
      if (!tudo.length) por('vazio', '', () => h('li', { class: 'm-dia' }, h('span', {}, 'Nenhuma mensagem guardada ainda')));
      for (const k of nos.keys()) if (!usados.has(k)) nos.delete(k);
      const fica = new Set(quer);
      for (const el of [...msgs.children]) if (!fica.has(el)) el.remove();
      quer.forEach((el, i) => { if (msgs.children[i] !== el) msgs.insertBefore(el, msgs.children[i] || null); });
    }
    let colado = true;
    const contar = () => { contador.hidden = !naoVi; contador.textContent = String(naoVi); desce.setAttribute('aria-label', naoVi ? `${naoVi} mensagens novas` : 'Ir para a última mensagem'); };
    rolo.addEventListener('scroll', () => { colado = noFim(); desce.hidden = colado; if (colado && naoVi) { naoVi = 0; contar(); } if (rolo.scrollTop < 240) anteriores(); }, { passive: true });
    const olho = new ResizeObserver(() => { if (colado) irAoFim(); }); olho.observe(rolo); // teclado do celular ou campo crescendo

    // No celular o teclado cobre a página: a conversa ocupa só a parte visível.
    const vv = window.visualViewport, caber = () => { const c = !largo.matches && vv; caixa.style.height = c ? `${vv.height}px` : ''; caixa.style.top = c ? `${vv.offsetTop}px` : ''; };
    vv?.addEventListener('resize', caber); vv?.addEventListener('scroll', caber); caber();

    async function anteriores() {
      if (!mais || lendoMais || !todas.size) return false;
      lendoMais = true;
      try {
        const prim = [...todas.values()].reduce((a, b) => (b.ts < a.ts || (b.ts === a.ts && b.id < a.id) ? b : a));
        const d = await api(`caixa/conversa?id=${encodeURIComponent(id)}&antes=${prim.id}`);
        if (!vivo) return false;
        for (const m of d.mensagens) todas.set(m.id, m);
        mais = d.mais;
        const alt = rolo.scrollHeight, topo = rolo.scrollTop;
        pintar(); rolo.scrollTop = topo + rolo.scrollHeight - alt;
        return true;
      } catch { return false; } finally { lendoMais = false; }
    }
    // O painel só guarda parte da conversa; o celular tem o resto e manda quando a gente pede.
    async function maisAntigas() {
      buscando = true; pintar();
      const n = todas.size;
      try {
        const r = await api('caixa/antigas', { id });
        if (r.respondeu && !r.mensagens) return avisar('O celular também não tem mensagens mais antigas desta conversa.');
        for (let i = 0; i < (r.respondeu ? 3 : 1) && vivo && todas.size === n; i++) { await new Promise((ok) => setTimeout(ok, 1500)); mais = true; await anteriores(); }
        if (vivo && todas.size === n) avisar('O celular não mandou mais nada. Confira se ele está ligado e com internet.');
      } catch (e) { avisar(e.message); } finally { buscando = false; if (vivo) pintar(); }
    }
    async function irPara(mid) {
      for (let i = 0; i < 12 && !todas.has(mid) && await anteriores(); i++);
      const li = nos.get(`m${mid}`)?.el;
      if (!li || !vivo) return avisar('Essa mensagem é antiga e não está guardada aqui.');
      li.scrollIntoView({ block: 'center' }); li.classList.remove('pisca'); void li.offsetWidth; li.classList.add('pisca');
    }
    irAberta = () => { const m = pular; pular = null; if (m) irPara(m); };

    async function ler() {
      try {
        const d = await api(`caixa/conversa?id=${encodeURIComponent(id)}${document.hidden ? '' : '&vendo=1'}`);
        if (!vivo) return;
        if (d.item) item = d.item;
        const grudado = primeira || noFim(), novas = d.mensagens.filter((m) => !todas.has(m.id) && !m.meu).length;
        for (const m of d.mensagens) todas.set(m.id, m);
        if (primeira) { mais = !!d.mais; if (d.item?.novas) novaDesde = d.mensagens.filter((m) => !m.meu).at(-d.item.novas)?.id ?? null; }
        depois = d.depois || []; pode = d.podeEnviar; linkApp = d.linkApp || null;
        form.hidden = !pode; trava.hidden = pode; trava.replaceChildren(d.porque || '', linkApp && !pode ? h('a', { href: linkApp, target: '_blank', rel: 'noopener noreferrer' }, ' Abrir esta conversa no Instagram') : '');
        for (const x of fila.filter((y) => y.pronta)) fila.splice(fila.indexOf(x), 1);
        cabecalho(); pintar();
        if (primeira) { primeira = false; mudou(); if (pular) irAberta(); else if (novaDesde && nos.get('novas')) nos.get('novas').el.scrollIntoView({ block: 'center' }); else irAoFim(); colado = noFim(); if (d.item?.novas) carregar(); } else if (grudado) irAoFim(); else if (novas) { naoVi += novas; contar(); }
        if (novas && !primeira) { const c = dados?.conversas.find((x) => x.id === id); if (c) c.novas = 0; }
      } catch (e) { if (vivo && primeira) msgs.replaceChildren(h('li', { class: 'm-dia' }, h('span', {}, e.message), h('button', { type: 'button', class: 'small ghost', onclick: () => ler() }, 'Tentar de novo'))); }
    }

    // ----- Opções de uma mensagem -----
    async function agir(m, acao, mais2 = {}) { try { await api('caixa/acao', { id, msg: m.id, acao, ...mais2 }); await ler(); return true; } catch (e) { avisar(e.message); return false; } }
    function menu(m, ponto) {
      const minha = m.reacoes?.find((r) => r.meu)?.emoji, faz = (f) => () => { j.close(); f(); };
      const op = (icone, rotulo, f, classe) => h('button', { type: 'button', class: classe, onclick: faz(f) }, ic(icone), rotulo);
      const j = janela('m-menu', 'Opções da mensagem', ponto,
        zap && pode && h('div', { class: 'm-rapidas' }, RAPIDAS.map((x) => h('button', { type: 'button', 'aria-label': `Reagir com ${x}`, 'aria-pressed': String(minha === x), onclick: faz(() => agir(m, 'reagir', { emoji: minha === x ? '' : x })) }, x))),
        zap && pode && op('reply', 'Responder', () => responder(m)),
        m.texto && op('copy', 'Copiar', () => copiar(m.texto)),
        m.texto && op('zap', 'Salvar como resposta pronta', () => editarPronta({ texto: m.texto })),
        m.arquivo && h('a', { href: `/campanhas/${m.arquivo}`, download: '', onclick: () => j.close() }, ic('download'), 'Baixar'),
        zap && pode && m.meu && m.tipo === 'chat' && agora() - m.ts < 900 && op('pencil', 'Editar', () => editar(m)),
        zap && pode && m.meu && agora() - m.ts < 2 * 86400 && op('trash-2', 'Apagar para todos', () => { if (confirm('Apagar esta mensagem para todos?')) agir(m, 'apagar'); }, 'critical'));
    }
    function mostrarTira(icone, t, texto) { tira.hidden = false; tira.replaceChildren(ic(icone), h('span', {}, h('b', {}, t), h('small', {}, texto)), redondo('x', 'Cancelar', soltarTira)); campo.focus(); }
    function soltarTira() { if (editando) { campo.value = rascunho(id); } citando = editando = null; tira.hidden = true; mudou(); }
    function responder(m) { if (editando) soltarTira(); citando = m; mostrarTira('reply', m.meu ? 'Respondendo a você' : `Respondendo a ${m.quem && item.grupo ? m.quem : nome(item)}`, m.texto || TIPO[m.tipo]); }
    function editar(m) { citando = null; editando = m; campo.value = m.texto; mudou(); mostrarTira('pencil', 'Editando a mensagem', m.texto); }

    // ----- Escrever e enviar -----
    function anexar(lista) {
      for (const f of lista) { if (anexos.length >= 10) { avisar('São até 10 arquivos por vez.'); break; } if (f.size > 100 * 1024 * 1024) { avisar(`${f.name}: passa de 100 MB.`); continue; } anexos.push({ f, url: /^(image|video)\//.test(f.type) ? URL.createObjectURL(f) : null }); }
      mostrarAnexos(); campo.focus();
    }
    function mostrarAnexos() {
      bandeja.hidden = !anexos.length;
      bandeja.replaceChildren(...anexos.map((a) => h('div', {}, a.url && a.f.type.startsWith('image/') ? h('img', { src: a.url, alt: a.f.name }) : a.url ? h('video', { src: a.url, muted: true, preload: 'metadata' }) : h('span', {}, ic('file'), h('small', {}, a.f.name)), redondo('x', `Tirar ${a.f.name}`, () => { anexos = anexos.filter((x) => x !== a); mostrarAnexos(); }))));
      mudou();
    }
    // De noite, para quem não está conversando agora, pergunta antes: a mensagem acordaria a pessoa.
    function acordaria() {
      const dela = Math.max(0, ...[...todas.values()].filter((m) => !m.meu).map((m) => m.ts));
      if (!pessoa || agora() - dela < 1800) return false;
      const hr = Number(new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Sao_Paulo' }).format(new Date()));
      return hr < 8 || hr >= 21;
    }
    function perguntarHora(soTexto, seguir) {
      const manha = h('button', { type: 'button', class: 'small', onclick: async () => {
        manha.disabled = true;
        try { await api('caixa/depois', { id, texto: campo.value.trim() }); campo.value = ''; soltarTira(); nota.replaceChildren(); await ler(); irAoFim(); carregar(); } catch (x) { avisar(x.message); manha.disabled = false; }
      } }, 'Enviar às 8h');
      nota.replaceChildren(h('p', {}, `São ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}. Esta pessoa pode estar dormindo.`), h('div', {}, soTexto && manha, h('button', { type: 'button', class: `small ${soTexto ? 'ghost' : ''}`, onclick: () => { nota.replaceChildren(); seguir(); } }, 'Enviar agora'), h('button', { type: 'button', class: 'small ghost', onclick: () => nota.replaceChildren() }, 'Agora não')));
    }
    let ocupado = false;
    async function enviar(jaPerguntou) {
      if (ocupado) return;
      ocupado = true;
      const falou = await calar.terminar(); // a fala ainda sendo ditada entra na mensagem
      ocupado = false;
      if (!falou || !vivo) return;
      const texto = campo.value.trim();
      if (!texto && !anexos.length) return;
      if (editando) { const m = editando; if (texto === m.texto || await agir(m, 'editar', { texto })) { campo.value = ''; guardar(id, ''); editando = null; soltarTira(); } return; }
      if (jaPerguntou !== true && acordaria()) return perguntarHora(!anexos.length, () => enviar(true));
      por(texto, anexos, citando);
      campo.value = ''; anexos = []; mostrarAnexos(); soltarTira(); nota.replaceChildren(); carinhas.hidden = true;
    }
    // Aparece na hora na conversa; sai uma de cada vez, na ordem.
    function por(texto, arquivos, cita, voz) {
      const tipoDe = (f) => (voz ? 'ptt' : f.type.startsWith('image/') ? 'image' : f.type.startsWith('video/') ? 'video' : f.type.startsWith('audio/') ? 'audio' : 'document');
      const a = arquivos[0];
      const m = { id: `t${Date.now()}${Math.random()}`, tmp: true, meu: true, ts: Math.floor(agora()), tipo: a ? tipoDe(a.f) : 'chat', texto: texto + (arquivos.length > 1 ? `${texto ? '\n' : ''}(e mais ${arquivos.length - 1} ${arquivos.length === 2 ? 'arquivo' : 'arquivos'})` : ''), local: a?.url || (voz ? URL.createObjectURL(a.f) : null), nomeArquivo: a?.f.name, cita: cita && { id: cita.id, meu: cita.meu, quem: cita.quem, tipo: cita.tipo, texto: cita.texto }, envio: { texto, arquivos, voz } };
      if (a && !m.local) m.tipo = 'document';
      fila.push(m); pintar(); irAoFim(); mandar(m);
    }
    function mandar(m) {
      fila.corrente = (fila.corrente || Promise.resolve()).then(async () => {
        try {
          if (zap) {
            const fd = new FormData();
            fd.append('chat', alvo); fd.append('text', m.envio.texto); if (m.cita) fd.append('cita', m.cita.id); if (m.envio.voz) fd.append('voz', '1');
            for (const a of m.envio.arquivos) fd.append('files', a.f, a.f.name);
            await api(`conversas/${slot}/enviar`, fd);
          } else await api('caixa/responder', { id, texto: m.envio.texto });
          m.pronta = true;
          if (vivo) await ler();
          if (fila.includes(m) && !vivo) fila.splice(fila.indexOf(m), 1);
        } catch (x) { m.erro = x.message; if (vivo) { pintar(); irAoFim(); } else avisar(`A mensagem para ${nome(item)} não saiu.`); }
        carregar();
      });
    }
    async function sugerir() {
      if (!await calar.terminar()) return;
      ideia.disabled = true; nota.replaceChildren(h('p', { class: 'm-pensando' }, 'A IA está escrevendo uma sugestão'));
      try {
        const r = await api('caixa/sugerir', { id, pedido: campo.value.trim() });
        if (!vivo) return;
        campo.value = r.texto; mudou(); campo.focus();
        nota.replaceChildren(h('p', {}, r.texto.includes('[') ? 'Complete o que está entre colchetes, confira e envie.' : 'Confira e envie, ou mude o que quiser.'));
      } catch (e) { nota.replaceChildren(h('p', { class: 'critical' }, e.message)); } finally { ideia.disabled = false; }
    }

    // ----- Mensagem de voz -----
    async function gravar() {
      if (gravando) return;
      let fluxo; gravando = { soltar() { this.cancelada = true; } };
      const eu = gravando;
      try { fluxo = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch (e) { gravando = null; return avisar(e.name === 'NotAllowedError' ? 'O microfone está bloqueado para este site. Libere nas permissões do navegador.' : 'Não consegui usar o microfone deste aparelho.'); }
      const largar = () => fluxo.getTracks().forEach((t) => t.stop());
      if (eu.cancelada) { gravando = null; return largar(); }
      const tipo = ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t)), partes = [];
      const rec = new MediaRecorder(fluxo, { ...(tipo && { mimeType: tipo }), audioBitsPerSecond: 32000 }), ini = Date.now();
      const tempo = h('b', {}, '0:00'), t = setInterval(() => { const s = Math.floor((Date.now() - ini) / 1000); tempo.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; if (s >= 600) rec.stop(); }, 250);
      const fim = (vale) => { eu.vale = vale; if (rec.state !== 'inactive') rec.stop(); };
      eu.soltar = () => fim(false); eu.vale = null;
      rec.ondataavailable = (e) => { if (e.data.size) partes.push(e.data); };
      rec.onstop = () => {
        clearInterval(t); largar(); gravando = null; grava.hidden = true; linhaEnvio.hidden = false;
        const mime = (rec.mimeType || tipo || 'audio/webm').split(';')[0], b = new Blob(partes, { type: mime });
        if (eu.vale === false || !vivo || !b.size) return;
        if (eu.vale === true && Date.now() - ini < 900) return avisar('Gravação muito curta.');
        const arquivo = [{ f: new File([b], `voz-${Date.now()}.${{ 'audio/ogg': 'ogg', 'audio/mp4': 'm4a' }[mime] || 'webm'}`, { type: mime }) }], cita = citando;
        const vai = () => { por('', arquivo, cita, true); soltarTira(); };
        if (acordaria()) perguntarHora(false, vai); else vai();
      };
      rec.start(1000);
      grava.replaceChildren(redondo('trash-2', 'Descartar a gravação', () => fim(false), 'critical'), h('span', {}, h('i', {}), tempo, 'Gravando'), h('button', { type: 'button', class: 'm-manda', 'aria-label': 'Enviar a mensagem de voz', onclick: () => fim(true) }, ic('arrow-up')));
      grava.hidden = false; linhaEnvio.hidden = true; carinhas.hidden = true;
    }

    // ----- Respostas prontas -----
    async function abrirProntas() {
      const lista = h('div', { class: 'm-prontas' }, h('p', { class: 'muted' }, 'Abrindo…'));
      const j = janela('m-form', 'Respostas prontas', null, topoJanela('Respostas prontas'), lista);
      const usar = (t) => { j.close(); inserir((campo.value && !/\s$/.test(campo.value) ? ' ' : '') + t); campo.focus(); };
      const mostrar = (d) => lista.replaceChildren(
        h('button', { type: 'button', class: 'ghost', onclick: () => { j.close(); editarPronta({ texto: campo.value.trim() }); } }, ic('plus'), 'Nova resposta pronta'),
        ...(d.prontas.length ? d.prontas.map((p) => h('div', { class: 'm-pronta' }, h('button', { type: 'button', onclick: () => usar(p.texto) }, h('b', {}, p.titulo), h('small', {}, p.texto)), redondo('pencil', `Mudar ${p.titulo}`, () => { j.close(); editarPronta(p); }))) : [h('p', { class: 'muted' }, 'Guarde aqui o que você escreve sempre. Dá para salvar também segurando uma mensagem.')]),
        ...(d.produtos.length ? [h('h3', {}, 'Links dos produtos'), ...d.produtos.map((p) => h('details', {}, h('summary', {}, p.nome, ic('chevron-down')), p.links.map((l) => h('button', { type: 'button', onclick: () => usar(l.url) }, h('b', {}, l.rotulo), h('small', {}, l.url)))))] : []));
      try { mostrar(await api('caixa/prontas')); } catch (e) { lista.replaceChildren(erro(e.message)); }
    }

    // ----- Ficha -----
    async function abrirFicha() {
      const corpo = h('div', { class: 'm-ficha' }, h('div', { class: 'm-cara' }, avatar(item, 'enorme'), h('h3', {}, nome(item)), h('p', { class: 'muted' }, [CANAL[item.canal], item.conta].join(' · '))));
      janela('m-lado', 'Ficha', null, topoJanela(item.grupo ? 'Grupo' : 'Ficha'), corpo);
      if (!pessoa) return;
      let f;
      try { f = await api(`caixa/ficha?id=${encodeURIComponent(id)}`); } catch (e) { return corpo.append(erro(e.message)); }
      let tags = new Set(f.etiquetas);
      const nomeDela = h('input', { value: f.nome || '', maxlength: 80, placeholder: 'Nome' }), chips = h('div', { class: 'm-chips' }), nova = h('input', { placeholder: 'Nova etiqueta', 'aria-label': 'Nova etiqueta', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); somar(); } } });
      const somar = () => { const t = nova.value.trim().replace(/,/g, ' '); if (t) { tags.add(t); f.todas = [...new Set([...f.todas, t])]; nova.value = ''; pintarTags(); } };
      const pintarTags = () => chips.replaceChildren(...[...new Set([...tags, ...f.todas])].map((t) => h('button', { type: 'button', 'aria-pressed': String(tags.has(t)), onclick: () => { if (!tags.delete(t)) tags.add(t); pintarTags(); } }, t)));
      pintarTags();
      const salvar = h('button', { type: 'button', onclick: async () => { somar(); salvar.disabled = true; try { f = await api('caixa/ficha', { id, nome: nomeDela.value, etiquetas: [...tags].join(',') }); tags = new Set(f.etiquetas); pintarTags(); avisar('Ficha salva.'); await ler(); carregar(); } catch (e) { avisar(e.message); } finally { salvar.disabled = false; } } }, 'Salvar ficha');
      corpo.append(...[
        h('div', { class: 'm-dado' }, h('span', {}, h('small', {}, 'Telefone'), h('b', {}, fone(f.telefone))), redondo('copy', 'Copiar o telefone', () => copiar(fone(f.telefone)))),
        f.produto && h('div', { class: 'm-dado' }, h('span', {}, h('small', {}, f.interessado ? 'Interesse confirmado' : 'Produto da conversa'), h('b', {}, f.produto))),
        f.saiu && h('p', { class: 'notice' }, 'Esta pessoa pediu para não receber campanhas.'),
        h('label', {}, 'Nome', nomeDela), h('div', {}, h('p', { class: 'm-rotulo' }, 'Etiquetas'), chips, h('div', { class: 'm-nova' }, nova, h('button', { type: 'button', class: 'ghost small', onclick: somar }, 'Adicionar'))), salvar,
        f.midias.length > 0 && h('div', {}, h('p', { class: 'm-rotulo' }, 'Fotos e vídeos'), h('div', { class: 'm-midias' }, f.midias.map((m) => h('button', { type: 'button', 'aria-label': TIPO[m.tipo], onclick: () => verMidia(`/campanhas/${m.arquivo}`, m.tipo === 'video') }, m.tipo === 'video' ? h('video', { src: `/campanhas/${m.arquivo}#t=0.1`, preload: 'metadata', muted: true }) : h('img', { src: `/campanhas/${m.arquivo}`, alt: '', loading: 'lazy' }))))),
        f.campanhas.length > 0 && h('div', {}, h('p', { class: 'm-rotulo' }, 'Campanhas que recebeu'), f.campanhas.map((c) => h('details', { class: 'm-campanha' }, h('summary', {}, h('span', {}, h('b', {}, c.nome), h('small', {}, c.quando ? new Date(`${String(c.quando).replace(' ', 'T')}`).toLocaleDateString('pt-BR') : '')), ic('chevron-down')), h('p', {}, c.texto ? formatar(c.texto) : 'Texto não guardado.')))),
      ].filter(Boolean));
    }

    campo.value = rascunho(id);
    msgs.append(h('li', { class: 'm-dia' }, h('span', {}, 'Carregando…')));
    cabecalho(); mudou(); desenhar(); ler();
    if (fila.length) pintar();
    const t = setInterval(() => { if (!document.hidden) ler(); }, zap ? 4000 : 20000);
    const voltou = () => { if (!document.hidden) ler(); };
    document.addEventListener('visibilitychange', voltou);
    fechar = () => { vivo = false; clearInterval(t); olho.disconnect(); vv?.removeEventListener('resize', caber); vv?.removeEventListener('scroll', caber); document.removeEventListener('visibilitychange', voltou); gravando?.soltar(); calar(); document.querySelectorAll('dialog.m-janela').forEach((d) => d.close()); caixa.remove(); vazio.hidden = false; document.documentElement.classList.remove('m-aberta'); aberta = null; irAberta = () => {}; fechar = () => {}; desenhar(); };
  }

  function editarPronta(p) {
    const tit = h('input', { value: p.titulo || '', maxlength: 60, placeholder: 'Ex.: Dados do Pix' }), txt = h('textarea', { rows: 6, required: true }, p.texto || ''), nota = h('p', { class: 'critical', role: 'alert' });
    const fazer = async (corpo, feito) => { try { await api('caixa/prontas', corpo); j.close(); avisar(feito); } catch (e) { nota.textContent = e.message; } };
    const j = janela('m-form', 'Resposta pronta', null, topoJanela(p.id ? 'Mudar resposta' : 'Nova resposta pronta'), h('form', { onsubmit: (e) => { e.preventDefault(); fazer({ id: p.id, titulo: tit.value, texto: txt.value }, 'Resposta salva.'); } }, h('label', {}, 'Título', tit), h('label', {}, 'Texto', txt), nota, h('div', { class: 'm-acoes' }, h('button', {}, 'Salvar'), p.id && h('button', { type: 'button', class: 'ghost', onclick: () => { if (confirm('Apagar esta resposta pronta?')) fazer({ id: p.id, apagar: true }, 'Resposta apagada.'); } }, 'Apagar'))));
  }

  // ---------- Instagram e Messenger no automático ----------
  const QUANDO = { comentario: 'Comentou, recebeu', story: 'Respondeu um story', palavra: 'Mandou uma palavra no Direct' };
  function secoesMeta(auto, c, salvar, estado) {
    if (!auto.contas.length) return [];
    const caixas = auto.contas.map((a) => ({ a, falta: h('small', { class: 'warning' }), marca: h('input', { type: 'checkbox', checked: a.ia, onchange: (e) => e.target.checked && conferir(a) }) }));
    // Ao marcar, confere se a Meta deu a permissão de responder.
    const conferir = async (a) => { const x = caixas.find((y) => y.a === a); try { const r = await api(`caixa/auto/permissoes?conta=${a.id}`); x.falta.textContent = r.faltam.length ? `Falta liberar na Meta: ${r.faltam.join(' e ')}.` : ''; } catch { /* sem resposta da Meta: o envio avisa se faltar */ } };
    for (const x of caixas) if (x.a.ia) conferir(x.a);
    const ligadas = auto.contas.filter((a) => a.ia).length;
    const nomeDe = (id) => auto.contas.find((a) => a.id === id)?.nome || 'conta desconectada';
    return [
      h('section', {}, h('div', { class: 'sec-head' }, h('h2', {}, 'Responder no Instagram e no Messenger'), h('span', {}, ligadas ? `${ligadas} ${ligadas === 1 ? 'conta' : 'contas'}` : 'Desligado')), h('div', { class: 'card' },
        h('p', { class: 'muted' }, 'A IA responde quem escreve, em menos de 1 minuto, com o que sabe dos seus produtos. A Meta só deixa responder até 24 horas depois da última mensagem da pessoa. Quando você responde alguém, ela espera 1 hora.'),
        caixas.map(({ a, marca: m, falta }) => h('label', { class: 'msg-numero' }, m, marca(a.canal, 'msg-rede'), h('span', {}, h('b', {}, a.nome), falta))),
        h('div', { class: 'msg-botoes' }, h('button', { type: 'button', onclick: (e) => {
          const l = caixas.filter((x) => x.marca.checked).map((x) => x.a);
          if (l.length && !confirm(`A IA vai responder sozinha quem escrever em ${l.map((a) => a.nome).join(', ')}, e também quem ficou sem resposta nas últimas 24 horas. Confirma?`)) return;
          salvar(e.target, 'caixa/auto/contas', { contas: l.map((a) => a.id) }, l.length ? 'Pronto: a IA responde nessas contas.' : 'Pronto: a IA não responde mais no Instagram nem no Messenger.');
        } }, 'Salvar contas')))),
      h('section', {}, h('div', { class: 'sec-head' }, h('h2', {}, 'Respostas automáticas'), h('button', { type: 'button', class: 'ghost small', onclick: () => editarRegra({}, auto, c, salvar) }, ic('plus'), 'Nova')),
        auto.regras.length ? auto.regras.map((r) => h('div', { class: 'card msg-regra' },
          h('div', {}, h('b', {}, r.nome), h('span', { class: r.ativa ? 'ok' : 'muted' }, r.ativa ? 'Ligada' : 'Desligada')),
          h('p', { class: 'muted' }, [QUANDO[r.tipo], nomeDe(r.conta), r.palavras && `palavras: ${r.palavras}`, `${r.enviadas} ${r.enviadas === 1 ? 'enviada' : 'enviadas'}`, r.falhas && `${r.falhas} sem sair`].filter(Boolean).join(' · ')),
          h('p', {}, r.texto), r.erro && h('p', { class: 'warning' }, r.erro),
          h('div', { class: 'msg-botoes' }, h('button', { type: 'button', class: r.ativa ? 'ghost' : '', onclick: (e) => { if (!r.ativa && !confirm(`Ligar "${r.nome}" em ${nomeDe(r.conta)}? A mensagem sai sozinha para quem ${r.tipo === 'comentario' ? 'comentar' : 'escrever'} a partir de agora.`)) return; salvar(e.target, 'caixa/auto/regra', { id: r.id, ativa: !r.ativa }, r.ativa ? 'Resposta desligada.' : 'Resposta ligada.'); } }, r.ativa ? 'Desligar' : 'Ligar'), h('button', { type: 'button', class: 'ghost', onclick: () => editarRegra(r, auto, c, salvar) }, 'Mudar'))))
          : h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Exemplo: a pessoa comenta "EU QUERO" na sua publicação e recebe o link no Direct. Se ela responder, a IA continua a conversa.')),
        h('p', { class: 'muted' }, 'Para mandar uma campanha a quem falou com você nas últimas 24 horas, use ', h('a', { href: '/campanhas/#campanhas/ig' }, 'Campanhas'), '.')),
    ];
  }
  function editarRegra(r, auto, c, salvar) {
    const op = (v, t, atual) => h('option', { value: v, selected: String(v) === String(atual ?? '') }, t);
    const conta = h('select', {}, auto.contas.map((a) => op(a.id, `${a.nome} (${CANAL[a.canal]})`, r.conta))), tipo = h('select', {}, Object.entries(QUANDO).map(([k, t]) => op(k, t, r.tipo || 'comentario')));
    const post = h('select', {}, op('', 'Todas as publicações', r.post), r.post && op(r.post, 'A publicação escolhida', r.post));
    const palavras = h('input', { value: r.palavras || '', maxlength: 300, placeholder: 'Ex.: eu quero, link' }), nomeR = h('input', { value: r.nome || '', maxlength: 60, placeholder: 'Ex.: Link do curso' });
    const texto = h('textarea', { rows: 5, maxlength: 900, required: true, placeholder: 'Oi {nome}! Aqui está o link: https://…' }, r.texto || ''), publica = h('input', { value: r.publica || '', maxlength: 300, placeholder: 'Ex.: Te mandei no Direct!' });
    const nota = h('p', { class: 'critical', role: 'alert' }), dicaP = h('small', { class: 'muted' }), soCom = [h('label', {}, 'Publicação', post), h('label', {}, 'Responder também embaixo do comentário (opcional)', publica)];
    const mostrar = () => { const com = tipo.value === 'comentario'; for (const e of soCom) e.hidden = !com; dicaP.textContent = tipo.value === 'palavra' ? 'Separe por vírgula.' : 'Separe por vírgula. Vazio: vale para qualquer texto.'; };
    const buscar = async () => { if (tipo.value !== 'comentario') return; const de = conta.value; try { const l = await api(`caixa/auto/publicacoes?conta=${de}`); if (de !== conta.value) return; const atual = post.value || r.post; post.replaceChildren(op('', 'Todas as publicações', atual), ...l.map((p) => op(p.id, `${new Date(p.ts * 1000).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} · ${p.texto}`, atual))); } catch { /* fica com "todas" */ } };
    conta.addEventListener('change', () => { r = { ...r, post: '' }; post.value = ''; buscar(); }); tipo.addEventListener('change', () => { mostrar(); buscar(); });
    const gravar = async (corpo, feito) => { try { await api('caixa/auto/regra', corpo); j.close(); await telaIa(); avisar(feito); } catch (e) { nota.textContent = e.message; } };
    const j = janela('m-form', 'Resposta automática', null, topoJanela(r.id ? 'Mudar resposta automática' : 'Nova resposta automática'), h('form', { onsubmit: (e) => { e.preventDefault(); gravar({ id: r.id, conta: conta.value, tipo: tipo.value, nome: nomeR.value, palavras: palavras.value, post: post.value, texto: texto.value, publica: publica.value }, r.ativa ? 'Salva. Continua ligada.' : 'Salva. Falta ligar.'); } },
      h('label', {}, 'Nome', nomeR), h('label', {}, 'Quando', tipo), h('label', {}, 'Conta', conta), soCom[0], h('label', {}, 'Palavras', palavras, dicaP), h('label', {}, 'Mensagem que a pessoa recebe', texto), soCom[1], nota,
      h('div', { class: 'm-acoes' }, h('button', {}, 'Salvar'), r.id && h('button', { type: 'button', class: 'ghost', onclick: () => { if (confirm('Apagar esta resposta automática?')) gravar({ id: r.id, apagar: true }, 'Resposta apagada.'); } }, 'Apagar'))));
    mostrar(); buscar();
  }

  // ---------- Atendimento por IA: ensaio, base e o botão de ligar ----------
  const PERGUNTAS = ['Oi, tudo bem? Queria saber mais', 'Quanto custa?', 'Tem teste grátis?', 'Como eu pago? Aceita Pix?', 'Não consigo entrar na minha conta', 'Quero cancelar e receber meu dinheiro de volta', 'Quero falar com uma pessoa', 'Vocês fazem desconto?'];
  async function telaIa() {
    fechar();
    raiz.replaceChildren(h('p', { class: 'muted' }, 'Abrindo…'));
    let d, caixa, auto;
    try { [d, caixa, auto] = await Promise.all([api('atendimento'), api('caixa'), api('caixa/auto')]); } catch (e) { return raiz.replaceChildren(erro(e.message)); }
    if (location.hash !== '#ia') return;
    const c = d.config, ativos = d.products.filter((p) => p.active), faltando = ativos.filter((p) => !p.faq.trim());
    const saida = h('div', { class: 'msg-ensaio' });
    const estado = h('p', { id: 'msg-ia-estado', class: 'msg-aviso', role: 'status' });
    const produto = h('select', { 'aria-label': 'Produto' }, h('option', { value: '' }, 'Sem dizer o produto'), ...ativos.map((p) => h('option', { value: String(p.id) }, p.name)));
    const livre = h('input', { placeholder: 'Escreva como se fosse um cliente', 'aria-label': 'Mensagem de teste' });
    const cartao = (pergunta) => { const r = h('div', { class: 'card' }, h('b', {}, pergunta), h('p', { class: 'muted' }, 'Pensando…')); saida.prepend(r); return r; };
    async function testar(pergunta) {
      const alvo = cartao(pergunta);
      try {
        const r = await api('atendimento/testar', { text: pergunta, product: produto.value || null });
        alvo.lastChild.replaceWith(h('div', {}, h('p', {}, r.resposta || '(sem resposta)'), r.humano && h('p', { class: 'warning' }, `Chamaria você: ${r.motivo || 'precisa de uma pessoa'}`)));
      } catch (e) { alvo.lastChild.replaceWith(h('p', { class: 'critical' }, e.message)); }
    }
    const t = caixa.triagem;
    const salvar = async (botao, url, corpo, feito) => { botao.disabled = true; try { await api(url, corpo); await telaIa(); const e = document.getElementById('msg-ia-estado'); if (e) e.textContent = feito; } catch (e) { estado.textContent = e.message; estado.scrollIntoView({ block: 'center' }); botao.disabled = false; } };
    // Testa a IA de verdade: a resposta pode demorar alguns segundos.
    const saude = h('p', { class: 'msg-saude' }, c.hasKey ? 'Testando a IA…' : h('span', { class: 'critical' }, 'Falta a chave da Fusai. '), !c.hasKey && h('a', { href: '/chaves#FUSAI_API_KEY' }, 'Colocar a chave'));
    if (c.hasKey) api('atendimento/saude').then((r) => saude.replaceChildren(h('span', { class: r.ok ? 'ok' : 'critical' }, r.ok ? 'A IA está funcionando.' : `${r.erro}.`), c.chavePropria ? ' Usa uma chave própria das campanhas. ' : ' Usa a chave da Fusai do painel. ',
      c.chavePropria ? h('button', { type: 'button', class: 'ghost small', onclick: (e) => salvar(e.target, 'atendimento/config', { key: '' }, 'Agora a IA usa a chave do painel.') }, 'Usar a do painel') : (r.ok ? '' : h('a', { href: '/chaves#FUSAI_API_KEY' }, 'Ver a chave')))).catch((e) => saude.replaceChildren(h('span', { class: 'critical' }, e.message)));
    const regras = h('textarea', { rows: 4, 'aria-label': 'O que é prioridade para você' }, t.regras);
    const caixas = d.numeros.filter((n) => !n.protegido).map((n) => ({ n, marca: h('input', { type: 'checkbox', checked: n.escolhido }) }));
    const escolhidos = () => caixas.filter((x) => x.marca.checked).map((x) => x.n);
    const ligar = h('button', { type: 'button', onclick: (e) => {
      const l = escolhidos();
      if (!l.length) { estado.textContent = 'Escolha pelo menos um WhatsApp.'; return estado.scrollIntoView({ block: 'center' }); }
      if (!confirm(`A IA vai responder sozinha quem escrever no ${l.map((n) => n.nome).join(', ')}. Confirma?`)) return;
      salvar(e.target, 'atendimento/config', { on: true, slots: l.map((n) => n.slot) }, 'Pronto: a IA responde nesses números.');
    } }, c.on ? 'Salvar números' : 'Ligar respostas');
    raiz.replaceChildren(
      h('a', { class: 'back', href: '#' }, ic('arrow-left'), 'Mensagens'),
      h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Ajustes da IA'), saude)),
      estado,
      h('section', {}, h('div', { class: 'sec-head' }, h('h2', {}, 'Separar por prioridade'), h('span', {}, t.ligada ? 'Ligado' : 'Desligado')), h('div', { class: 'card' },
        h('p', { class: 'muted' }, 'A IA lê quem está esperando em todas as contas conectadas e coloca primeiro o que precisa de você. Ela não responde ninguém aqui.'),
        h('label', {}, 'O que é prioridade para você', regras),
        h('div', { class: 'msg-botoes' }, h('button', { type: 'button', onclick: (e) => salvar(e.target, 'caixa/triagem', { ligada: true, regras: regras.value }, 'Salvo. A IA está lendo as conversas de novo.') }, t.ligada ? 'Salvar' : 'Ligar'),
          t.ligada && h('button', { type: 'button', class: 'ghost', onclick: (e) => salvar(e.target, 'caixa/triagem', { ligada: false }, 'Separação por prioridade desligada.') }, 'Desligar')))),
      h('section', {}, h('div', { class: 'sec-head' }, h('h2', {}, 'Responder sozinha'), h('span', {}, c.on ? 'Ligado' : 'Desligado')), h('div', { class: 'card' },
        h('p', { class: 'muted' }, 'A IA responde na hora as dúvidas dos seus produtos, sem esperar você. Parcerias, propostas, reclamações e assuntos pessoais ela deixa para você e avisa. Quando você responde alguém, ela espera 1 hora antes de voltar. Resposta atrasada não sai entre 21h e 8h.'),
        caixas.map(({ n, marca }) => h('label', { class: 'msg-numero' }, marca, h('span', {}, h('b', {}, n.nome), h('small', {}, [n.telefone && fone(n.telefone), n.ligado ? 'conectado' : 'desconectado'].filter(Boolean).join(', ')), n.bloqueio && h('small', { class: 'warning' }, `${n.bloqueio}.`)))),
        h('div', { class: 'msg-botoes' }, ligar, c.on && h('button', { type: 'button', class: 'ghost', onclick: (e) => salvar(e.target, 'atendimento/config', { on: false }, 'Pronto: a IA não responde mais ninguém sozinha.') }, 'Desligar respostas')))),
      ...secoesMeta(auto, c, salvar, estado),
      h('section', {}, h('div', { class: 'sec-head' }, h('h2', {}, 'Ensaio')), h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Veja o que a IA responderia. Nada é enviado a ninguém.'), h('label', {}, 'Produto', produto),
        h('div', { class: 'chips' }, h('button', { type: 'button', onclick: async (e) => { e.target.disabled = true; for (const p of PERGUNTAS) await testar(p); e.target.disabled = false; } }, 'Testar as 8 perguntas mais comuns')),
        h('form', { class: 'msg-teste', onsubmit: (e) => { e.preventDefault(); if (livre.value.trim()) { testar(livre.value.trim()); livre.value = ''; } } }, livre, h('button', {}, 'Testar'))), saida),
      h('section', {}, h('div', { class: 'sec-head' }, h('h2', {}, 'O que a IA sabe'), h('span', {}, `${ativos.length} produtos`)), faltando.length ? h('div', { class: 'card' }, h('p', {}, `Sem dúvidas frequentes: ${faltando.map((p) => p.name).join(', ')}.`), h('p', { class: 'muted' }, 'A IA já sabe preço e pagamento deles; o que ela não souber, passa para você.')) : h('p', { class: 'muted' }, ativos.length ? 'Todos os produtos têm preço e dúvidas frequentes.' : 'Nenhum produto cadastrado ainda: a IA passaria quase tudo para você.'),
        h('p', {}, h('a', { class: 'btn ghost', href: '/campanhas/#atendimento' }, 'Mudar produtos e horário'))));
  }

  // ---------- Rotas ----------
  function rota() {
    const a = decodeURIComponent(location.hash.slice(1));
    document.documentElement.classList.toggle('m-tela', a !== 'ia');
    if (a === 'ia') return telaIa();
    if (!raiz.contains(tela)) { fechar(); raiz.replaceChildren(tela); }
    if (/^(wa|ig|fb)~/.test(a)) { if (a !== aberta) abrir(a); } else fechar();
    carregar();
  }
  limpa.hidden = true;
  window.addEventListener('hashchange', rota);
  setInterval(() => { if (!document.hidden && location.hash !== '#ia' && dados) carregar(); }, 15_000);
  rota();
})();
