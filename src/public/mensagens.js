// Mensagens: quem está esperando resposta no WhatsApp, no Instagram e no Messenger, numa tela só.
// A IA só sugere o texto; quem envia é sempre o dono, no botão de enviar.
(() => {
  const raiz = document.getElementById('msg');
  const h = (tag, props = {}, ...filhos) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'class') e.className = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    e.append(...filhos.flat(9).filter((f) => f != null && f !== false && f !== ''));
    return e;
  };
  const ic = (n) => document.querySelector(`[data-i="${n}"] svg`).cloneNode(true);
  const CANAL = { wa: 'WhatsApp', ig: 'Instagram', fb: 'Messenger' };
  const TIPO = { image: 'Foto', video: 'Vídeo', audio: 'Áudio', ptt: 'Áudio', document: 'Documento', sticker: 'Figurinha', location: 'Localização', vcard: 'Contato', poll: 'Enquete' };
  const fone = (p) => { const m = String(p || '').match(/^55(\d{2})(\d{4,5})(\d{4})$/); return m ? `(${m[1]}) ${m[2]}-${m[3]}` : p ? `+${p}` : ''; };
  const nome = (c) => c.nome || fone(c.telefone) || (c.grupo ? 'Grupo' : 'Sem nome');
  const hora = (ts) => { const d = new Date(ts * 1000), s = Date.now() / 1000 - ts; return s < 60 ? 'agora' : s < 3600 ? `${Math.floor(s / 60)} min` : d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : s < 6 * 86400 ? d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '') : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }); };

  async function api(url, corpo) {
    let r;
    const forma = corpo instanceof FormData;
    try { r = await fetch(`/campanhas/api/${url}`, corpo === undefined ? {} : { method: 'POST', ...(forma ? {} : { headers: { 'Content-Type': 'application/json' } }), body: forma ? corpo : JSON.stringify(corpo) }); } catch { throw new Error('Sem internet neste aparelho.'); }
    if (r.redirected) { location.reload(); return new Promise(() => {}); } // o login venceu
    const d = await r.json().catch(() => null);
    if (!r.ok || !d) throw new Error(d?.error || 'O serviço de campanhas não respondeu. Tente de novo em um minuto.');
    return d;
  }

  let dados = null, filtro = 'espera', busca = '', aberta = null, fechar = () => {};
  const erro = (t) => h('p', { class: 'notice critical', role: 'alert' }, t);

  // ---------- Lista ----------
  const campoBusca = h('input', { type: 'search', placeholder: 'Procurar nome, número ou texto', 'aria-label': 'Procurar conversa', oninput: () => { busca = campoBusca.value; desenhar(); } });
  const corpoLista = h('div', { class: 'msg-lista' });
  const abas = h('div', { class: 'msg-abas', role: 'group', 'aria-label': 'Mostrar' });
  const faixa = h('div');
  const cabeca = h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Mensagens'), h('p', { id: 'msg-sub' })), h('button', { type: 'button', class: 'ghost', onclick: () => { location.hash = 'ia'; } }, ic('bot'), 'Atendimento por IA'));

  function desenhar() {
    if (!dados) return;
    const todas = dados.conversas;
    const grupos = { espera: todas.filter((c) => c.espera), pessoas: todas.filter((c) => !c.grupo), ia: todas.filter((c) => c.ia), grupos: todas.filter((c) => c.grupo) };
    const rotulos = { espera: 'Esperando você', pessoas: 'Todas', ia: 'Com a IA', grupos: 'Grupos' };
    document.getElementById('msg-sub').textContent = grupos.espera.length ? `${grupos.espera.length === 1 ? '1 pessoa espera' : `${grupos.espera.length} pessoas esperam`} a sua resposta.` : 'Ninguém esperando resposta agora.';
    abas.replaceChildren(...Object.keys(rotulos).filter((k) => k !== 'ia' || dados.ia.ligada).map((k) => h('button', { type: 'button', 'aria-pressed': String(filtro === k), onclick: () => { filtro = k; desenhar(); } }, rotulos[k], k === 'espera' && grupos.espera.length ? h('b', {}, String(grupos.espera.length)) : '')));
    const fora = dados.numeros.filter((n) => !n.ligado && !n.protegido);
    const semDirect = dados.contas.filter((c) => c.semMensagens), vencidas = dados.contas.filter((c) => c.vencida);
    faixa.replaceChildren(...[
      fora.length && h('p', { class: 'notice' }, `${fora.map((n) => n.nome).join(', ')} ${fora.length === 1 ? 'está desligado' : 'estão desligados'}: mensagens novas não chegam. `, h('a', { href: '/campanhas/#hoje' }, 'Ver conexões')),
      semDirect.length && h('details', { class: 'msg-dica' }, h('summary', {}, `Falta liberar o Direct de ${semDirect.map((c) => c.nome).join(' e ')}`), h('p', {}, 'No aplicativo do Instagram dessa conta: Configurações, Mensagens e respostas aos stories, Controles de mensagens, Ferramentas conectadas, e ligue "Permitir acesso às mensagens".')),
      vencidas.length && h('details', { class: 'msg-dica' }, h('summary', {}, `${vencidas.length} ${vencidas.length === 1 ? 'conta' : 'contas'} da Meta sem acesso`), h('p', {}, `${vencidas.map((c) => c.nome).join(', ')}. O Facebook encerrou a conexão delas. ${vencidas.some((c) => c.posts) ? 'Há postagens esperando nelas. ' : 'Nenhuma postagem depende delas agora. '}`, h('a', { href: '/campanhas/#ajustes' }, 'Conectar de novo'))),
    ].filter(Boolean));
    const s = busca.trim().toLowerCase(), so = s.replace(/\D/g, '');
    const lista = (s ? todas : grupos[filtro]).filter((c) => !s || nome(c).toLowerCase().includes(s) || c.texto.toLowerCase().includes(s) || (so.length > 3 && String(c.telefone || '').includes(so))).slice(0, 200);
    corpoLista.replaceChildren(...(lista.length ? lista.map((c) => h('a', { class: 'msg-item', href: `#${encodeURIComponent(c.id)}` },
      h('span', { class: `msg-foto ${c.canal}` }, c.grupo ? ic('users') : nome(c).replace(/^[+(]/, '').charAt(0).toUpperCase()),
      h('span', {}, h('b', {}, nome(c)), h('small', {}, c.motivo ? `Pediu você: ${c.motivo}` : `${c.meu ? 'Você: ' : ''}${c.texto || TIPO[c.tipo] || 'Mensagem'}`), h('em', {}, c.canal === 'wa' ? c.conta : `${CANAL[c.canal]}, ${c.conta}`)),
      h('span', {}, h('small', {}, hora(c.ts)), c.espera ? h('i', { class: 'msg-ponto', title: 'Esperando você' }) : ''))) : [h('p', { class: 'msg-vazio' }, s ? 'Nada encontrado.' : filtro === 'espera' ? 'Tudo respondido.' : 'Nenhuma conversa aqui.')]));
  }
  async function carregar(forcar) {
    try { dados = await api(`caixa${forcar ? '?atualizar=1' : ''}`); desenhar(); } catch (e) { if (!dados) corpoLista.replaceChildren(erro(e.message)); }
  }

  // ---------- Conversa ----------
  function bolha(m, grupo) {
    const url = m.arquivo && `/campanhas/${m.arquivo}`;
    const midia = !url ? (m.tipo !== 'chat' && h('span', { class: 'muted' }, TIPO[m.tipo] || 'Arquivo'))
      : m.tipo === 'image' || m.tipo === 'sticker' ? h('a', { href: url, target: '_blank', rel: 'noopener' }, h('img', { src: url, alt: TIPO[m.tipo], loading: 'lazy' }))
        : m.tipo === 'video' ? h('video', { src: url, controls: true, preload: 'metadata', playsinline: true })
          : m.tipo === 'audio' || m.tipo === 'ptt' ? h('audio', { src: url, controls: true, preload: 'none' }) : h('a', { href: url, target: '_blank', rel: 'noopener' }, 'Abrir documento');
    return h('li', { class: m.meu ? 'meu' : '' }, grupo && !m.meu && h('b', {}, m.quem || ''), midia, m.texto && h('span', {}, m.texto), h('small', {}, new Date(m.ts * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })));
  }

  function abrir(id) {
    fechar();
    aberta = id;
    const msgs = h('ul', { class: 'msg-falas' }, h('li', { class: 'msg-nota' }, 'Carregando…'));
    const titulo = h('b', {}, '…'), sub = h('small', {});
    const nota = h('div', { class: 'msg-aviso', role: 'status' });
    const campo = h('textarea', { rows: 1, placeholder: 'Escreva a resposta', 'aria-label': 'Resposta' });
    const crescer = () => { campo.style.height = 'auto'; campo.style.height = `${Math.min(campo.scrollHeight + 2, 200)}px`; };
    const mic = h('button', { type: 'button', class: 'ghost redondo' }, ic('mic'));
    const calar = window.fuseMicrofone(mic, campo, crescer);
    const arq = h('input', { type: 'file', hidden: true, onchange: () => { nota.textContent = arq.files[0] ? `Vai junto: ${arq.files[0].name}` : ''; } });
    const foto = h('button', { type: 'button', class: 'ghost redondo', 'aria-label': 'Mandar foto ou arquivo', onclick: () => arq.click() }, ic('image'));
    const ideia = h('button', { type: 'button', class: 'ghost', onclick: sugerir }, ic('sparkles'), 'Sugerir resposta');
    const manda = h('button', { type: 'submit', class: 'redondo', 'aria-label': 'Enviar' }, ic('arrow-up'));
    const resolvida = h('button', { type: 'button', class: 'ghost redondo', 'aria-label': 'Marcar como resolvida', title: 'Marcar como resolvida', hidden: true, onclick: async () => { try { await api('caixa/resolver', { id }); location.hash = ''; carregar(); } catch (e) { nota.textContent = e.message; } } }, ic('circle-check'));
    const daIa = h('div', { class: 'msg-ia' });
    const form = h('form', { class: 'msg-escreve', onsubmit: enviar }, nota, campo, h('div', {}, foto, mic, ideia, h('span'), manda), arq);
    const caixa = h('section', { class: 'msg-tela', role: 'dialog', 'aria-label': 'Conversa' },
      h('header', {}, h('button', { type: 'button', class: 'ghost redondo', 'aria-label': 'Voltar', onclick: () => { location.hash = ''; } }, ic('arrow-left')), h('div', {}, titulo, sub), resolvida), daIa, msgs, form);
    raiz.append(caixa);
    document.documentElement.classList.add('msg-aberta');
    campo.addEventListener('input', crescer);
    let ultima = '', item = null, vivo = true, quieto = false;

    async function ler(primeira) {
      try {
        const d = await api(`caixa/conversa?id=${encodeURIComponent(id)}`);
        if (!vivo) return;
        item = d.item || item;
        titulo.textContent = item ? nome(item) : 'Conversa';
        sub.textContent = item ? [item.canal !== 'wa' && CANAL[item.canal], item.conta, item.nome && item.telefone ? fone(item.telefone) : ''].filter(Boolean).join(', ') : '';
        resolvida.hidden = !item?.espera;
        form.hidden = !d.podeEnviar;
        daIa.replaceChildren(...[
          !d.podeEnviar && h('p', {}, d.porque),
          item?.atendimento && h('p', {}, item.ia ? 'A IA está respondendo esta pessoa. ' : 'Com você: a IA está quieta aqui. ', h('button', { type: 'button', class: 'ghost small', onclick: async (e) => { e.target.disabled = true; try { await api(`atendimento/conversas/${item.atendimento}/situacao`, { para: item.ia ? 'equipe' : 'ia' }); await ler(); } catch (x) { nota.textContent = x.message; e.target.disabled = false; } } }, item.ia ? 'Assumir' : 'Devolver para a IA')),
        ].filter(Boolean));
        const marca = JSON.stringify(d.mensagens.map((m) => m.id));
        if (marca !== ultima) {
          const noFim = primeira || msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 90;
          msgs.replaceChildren(...(d.mensagens.length ? d.mensagens.map((m) => bolha(m, item?.grupo)) : [h('li', { class: 'msg-nota' }, 'Sem mensagens guardadas ainda.')]));
          ultima = marca;
          if (noFim) msgs.scrollTop = msgs.scrollHeight;
        }
      } catch (e) { if (vivo && primeira) msgs.replaceChildren(h('li', { class: 'msg-nota' }, e.message)); }
    }
    async function sugerir() {
      calar(); ideia.disabled = true; nota.textContent = 'A IA está escrevendo uma sugestão…';
      try {
        const r = await api('caixa/sugerir', { id, pedido: campo.value.trim() });
        if (!vivo) return;
        campo.value = r.texto; crescer(); campo.focus();
        nota.textContent = r.texto.includes('[') ? 'Complete o que está entre colchetes, confira e envie.' : 'Confira e envie, ou mude o que quiser.';
      } catch (e) { nota.textContent = e.message; } finally { ideia.disabled = false; }
    }
    async function enviar(e) {
      e.preventDefault();
      calar();
      const texto = campo.value.trim(), f = arq.files[0];
      if ((!texto && !f) || quieto) return;
      quieto = true; manda.disabled = true; nota.textContent = 'Enviando…';
      try {
        const [canal, conta, ...resto] = id.split('~');
        if (canal === 'wa') {
          const fd = new FormData();
          fd.append('chat', resto.join('~')); fd.append('text', texto); if (f) fd.append('files', f);
          await api(`conversas/${conta}/enviar`, fd);
        } else {
          if (f) throw new Error('No Instagram e no Messenger dá para mandar só texto por aqui.');
          await api('caixa/responder', { id, texto });
        }
        campo.value = ''; arq.value = ''; nota.textContent = ''; crescer();
        await ler(true); carregar();
      } catch (x) { nota.textContent = x.message; } finally { quieto = false; manda.disabled = false; }
    }
    ler(true);
    const t = setInterval(() => { if (!document.hidden && !quieto) ler(); }, id.startsWith('wa') ? 5000 : 20000);
    fechar = () => { vivo = false; clearInterval(t); calar(); caixa.remove(); document.documentElement.classList.remove('msg-aberta'); aberta = null; fechar = () => {}; };
  }

  // ---------- Atendimento por IA: ensaio, base e o botão de ligar ----------
  const PERGUNTAS = ['Oi, tudo bem? Queria saber mais', 'Quanto custa?', 'Tem teste grátis?', 'Como eu pago? Aceita Pix?', 'Não consigo entrar na minha conta', 'Quero cancelar e receber meu dinheiro de volta', 'Quero falar com uma pessoa', 'Vocês fazem desconto?'];
  async function telaIa() {
    fechar();
    raiz.replaceChildren(h('p', { class: 'muted' }, 'Abrindo…'));
    let d;
    try { d = await api('atendimento'); } catch (e) { return raiz.replaceChildren(erro(e.message)); }
    if (location.hash !== '#ia') return;
    const c = d.config, ativos = d.products.filter((p) => p.active), faltando = ativos.filter((p) => !p.faq.trim());
    const saida = h('div', { class: 'msg-ensaio' });
    const estado = h('p', { class: 'muted', role: 'status' });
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
    const ligar = h('button', { type: 'button', class: c.on ? 'ghost' : '', onclick: async () => {
      if (!c.on && !confirm(`Ligar o atendimento? A IA passa a responder sozinha quem escrever no WhatsApp ${c.slot}.`)) return;
      try { await api('atendimento/config', { on: !c.on }); telaIa(); } catch (e) { estado.textContent = e.message; }
    } }, c.on ? 'Desligar a IA' : 'Ligar a IA');
    raiz.replaceChildren(
      h('a', { class: 'back', href: '#' }, ic('arrow-left'), 'Mensagens'),
      h('div', { class: 'head' }, h('div', {}, h('h1', {}, 'Atendimento por IA'), h('p', {}, c.on ? `Ligado no WhatsApp ${c.slot}. A IA responde e chama você quando precisa.` : 'Desligado. Ninguém recebe resposta da IA.')), ligar),
      estado,
      !c.connected && h('p', { class: 'notice' }, `O WhatsApp ${c.slot} não está conectado agora. `, h('a', { href: '/campanhas/#hoje' }, 'Ver conexões')),
      !c.hasKey && h('p', { class: 'notice critical' }, 'Falta a chave da Fusai nos ajustes do atendimento. Sem ela a IA não responde.'),
      h('section', {}, h('div', { class: 'sec-head' }, h('h2', {}, 'Ensaio')), h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Veja o que a IA responderia. Nada é enviado a ninguém.'), h('label', {}, 'Produto', produto),
        h('div', { class: 'chips' }, h('button', { type: 'button', onclick: async (e) => { e.target.disabled = true; for (const p of PERGUNTAS) await testar(p); e.target.disabled = false; } }, 'Testar as 8 perguntas mais comuns')),
        h('form', { class: 'msg-teste', onsubmit: (e) => { e.preventDefault(); if (livre.value.trim()) { testar(livre.value.trim()); livre.value = ''; } } }, livre, h('button', {}, 'Testar'))), saida),
      h('section', {}, h('div', { class: 'sec-head' }, h('h2', {}, 'O que a IA sabe'), h('span', {}, `${ativos.length} produtos`)), faltando.length ? h('div', { class: 'card' }, h('p', {}, `Sem dúvidas frequentes: ${faltando.map((p) => p.name).join(', ')}.`), h('p', { class: 'muted' }, 'A IA já sabe preço e pagamento deles; o que ela não souber, passa para você.')) : h('p', { class: 'muted' }, 'Todos os produtos têm preço e dúvidas frequentes.'),
        h('p', {}, h('a', { class: 'btn ghost', href: '/campanhas/#atendimento' }, 'Mudar produtos e horário'))));
  }

  // ---------- Rotas ----------
  function rota() {
    const a = decodeURIComponent(location.hash.slice(1));
    if (a === 'ia') return telaIa();
    if (!raiz.contains(corpoLista)) { fechar(); raiz.replaceChildren(cabeca, faixa, campoBusca, abas, corpoLista); }
    if (/^(wa|ig|fb)~/.test(a)) { if (a !== aberta) abrir(a); } else fechar();
    carregar();
  }
  window.addEventListener('hashchange', rota);
  setInterval(() => { if (!document.hidden && !aberta && location.hash !== '#ia' && dados) carregar(); }, 15_000);
  raiz.replaceChildren();
  rota();
})();
