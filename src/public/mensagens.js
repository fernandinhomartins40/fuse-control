// Mensagens: quem está esperando resposta no WhatsApp, no Instagram e no Messenger, numa tela só.
// A IA lê quem espera, separa por prioridade e sugere o texto. Responder sozinha, só nos números que o dono ligar.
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

  const TIPOS = { parceria: 'Parceria', venda: 'Quer comprar', cliente: 'Cliente', problema: 'Problema', pagamento: 'Pagamento', fornecedor: 'Fornecedor', imprensa: 'Imprensa', pessoal: 'Pessoal', propaganda: 'Propaganda', automatica: 'Automática' };
  let dados = null, filtro = 'espera', canal = '', verBaixas = false, busca = '', aberta = null, fechar = () => {};
  const erro = (t) => h('p', { class: 'notice critical', role: 'alert' }, t);

  // ---------- Lista ----------
  const campoBusca = h('input', { type: 'search', placeholder: 'Procurar nome, número ou texto', 'aria-label': 'Procurar conversa', oninput: () => { busca = campoBusca.value; desenhar(); } });
  const corpoLista = h('div', { class: 'msg-corpo' });
  const abas = h('div', { class: 'msg-abas', role: 'group', 'aria-label': 'Mostrar' });
  const faixa = h('div');
  const cabeca = h('div', { class: 'head msg-topo' }, h('div', {}, h('h1', {}, 'Mensagens'), h('p', { id: 'msg-sub' })), h('button', { type: 'button', class: 'ghost', 'aria-label': 'Ajustes da IA', onclick: () => { location.hash = 'ia'; } }, ic('sliders'), h('span', {}, 'Ajustes da IA')));
  const canais = h('div', { class: 'msg-canais', role: 'group', 'aria-label': 'De qual conta' });
  const canalDe = (c) => (c.canal === 'wa' ? `wa~${c.id.split('~')[1]}` : c.canal);

  // Uma linha da lista. Com a leitura da IA, mostra o que a pessoa quer e o próximo passo.
  function linha(c) {
    const t = c.espera && c.triagem;
    const texto = c.motivo ? `Pediu você: ${c.motivo}` : `${c.meu ? 'Você: ' : ''}${c.texto || TIPO[c.tipo] || 'Mensagem'}`;
    return h('a', { class: 'msg-item', href: `#${encodeURIComponent(c.id)}`, 'aria-current': aberta === c.id ? 'true' : null },
      h('span', { class: `msg-foto ${c.canal}` }, c.grupo ? ic('users') : nome(c).replace(/^[+(]/, '').charAt(0).toUpperCase()),
      h('span', {}, h('b', {}, nome(c)), h('small', { class: t?.resumo ? 'msg-quer' : '' }, t?.resumo || texto), t?.fazer && t.nivel !== 'baixa' && h('small', { class: 'msg-fazer' }, t.fazer),
        h('em', {}, TIPOS[t?.tipo] && h('i', { class: `msg-tipo ${t.nivel}` }, TIPOS[t.tipo]), c.canal === 'wa' ? c.conta : `${CANAL[c.canal]}, ${c.conta}`)),
      h('span', {}, h('small', {}, hora(c.ts)), c.espera ? h('i', { class: `msg-ponto ${t?.nivel || ''}`, title: 'Esperando você' }) : ''));
  }
  const secao = (titulo, itens, extra) => itens.length ? [h('div', { class: 'msg-secao' }, h('h2', {}, titulo), h('span', {}, String(itens.length)), extra), h('div', { class: 'msg-lista' }, itens.map(linha))] : [];
  function porPrioridade(l) {
    const n = (x) => l.filter((c) => (c.triagem?.nivel || 'media') === x), baixas = n('baixa');
    const limpar = h('button', { type: 'button', class: 'ghost small', onclick: async (e) => {
      if (!confirm(`Marcar ${baixas.length === 1 ? 'esta conversa' : `estas ${baixas.length} conversas`} como resolvida${baixas.length === 1 ? '' : 's'}? Se a pessoa escrever de novo, ela volta.`)) return;
      e.target.disabled = true;
      try { for (const c of baixas) await api('caixa/resolver', { id: c.id }); } catch (x) { alert(x.message); }
      carregar();
    } }, 'Resolver todas');
    return [
      ...secao('Atenda primeiro', n('alta')), ...secao(dados.triagem.ligada ? 'Precisam de resposta' : 'Esperando você', n('media')),
      ...(baixas.length ? [h('details', { class: 'msg-baixas', open: verBaixas, ontoggle: (e) => { verBaixas = e.target.open; } }, h('summary', {}, `Podem esperar (${baixas.length})`), h('div', { class: 'msg-limpar' }, h('span', { class: 'muted' }, 'Propaganda, mensagens automáticas e conversas encerradas.'), limpar), h('div', { class: 'msg-lista' }, baixas.map(linha)))] : []),
    ];
  }
  // O que a IA está fazendo agora, em uma frase.
  function situacaoIa() {
    const t = dados.triagem, lendo = dados.conversas.filter((c) => c.espera && (!c.triagem || c.triagem.antiga)).length;
    const lidos = dados.numeros.filter((n) => n.ligado && !n.protegido).length, resp = dados.numeros.filter((n) => n.ia).map((n) => n.nome);
    const [classe, texto] = !dados.ia.temChave ? ['critical', 'A IA está parada: falta a chave da Fusai.']
      : !t.ligada ? ['', 'A separação por prioridade está desligada.']
        : t.erro ? ['critical', `A IA parou de ler: ${t.erro}.`]
          : t.limite ? ['', 'A IA chegou ao limite de leituras de hoje. Amanhã ela continua.']
            : ['', lendo ? `A IA está lendo ${lendo === 1 ? '1 conversa' : `${lendo} conversas`}…` : `A IA acompanha ${lidos === 1 ? '1 WhatsApp' : `${lidos} WhatsApps`} e separa o que é prioridade.`];
    return h('p', { class: `msg-estado ${classe}` }, ic('sparkles'), h('span', {}, texto, ' ', !dados.ia.temChave ? h('a', { href: '/chaves#FUSAI_API_KEY' }, 'Colocar a chave') : resp.length ? `Responde sozinha no ${resp.join(', ')}.` : 'Ela não responde ninguém sozinha.'));
  }

  function desenhar() {
    if (!dados) return;
    const doCanal = (c) => !canal || canalDe(c) === canal;
    const todas = dados.conversas.filter(doCanal);
    const grupos = { espera: todas.filter((c) => c.espera), parceria: todas.filter((c) => c.espera && c.triagem?.tipo === 'parceria'), pessoas: todas.filter((c) => !c.grupo), ia: todas.filter((c) => c.ia), grupos: todas.filter((c) => c.grupo) };
    const rotulos = { espera: 'Para você', parceria: 'Parcerias', pessoas: 'Todas', ia: 'Com a IA', grupos: 'Grupos' };
    const altas = grupos.espera.filter((c) => c.triagem?.nivel === 'alta').length;
    document.getElementById('msg-sub').textContent = altas ? `${altas === 1 ? '1 conversa é prioridade' : `${altas} conversas são prioridade`}, de ${grupos.espera.length} esperando você.` : grupos.espera.length ? `${grupos.espera.length === 1 ? '1 pessoa espera' : `${grupos.espera.length} pessoas esperam`} a sua resposta.` : 'Ninguém esperando resposta agora.';
    abas.replaceChildren(...Object.keys(rotulos).filter((k) => (k !== 'ia' || dados.ia.ligada || grupos.ia.length) && (k !== 'parceria' || grupos.parceria.length || filtro === k)).map((k) => h('button', { type: 'button', 'aria-pressed': String(filtro === k), onclick: () => { filtro = k; desenhar(); } }, rotulos[k], ['espera', 'parceria'].includes(k) && grupos[k].length ? h('b', {}, String(grupos[k].length)) : '')));
    // Cada conta com quantas pessoas esperam nela.
    const contas = [...dados.numeros.filter((n) => !n.protegido || n.ligado).map((n) => [`wa~${n.slot}`, n.nome, n.telefone ? fone(n.telefone) : '']), ...['ig', 'fb'].filter((k) => dados.conversas.some((c) => c.canal === k)).map((k) => [k, CANAL[k], ''])];
    canais.hidden = contas.length < 2;
    canais.replaceChildren(...[['', 'Todas as contas', ''], ...contas].map(([k, rotulo, tel]) => { const n = dados.conversas.filter((c) => c.espera && (!k || canalDe(c) === k)).length; return h('button', { type: 'button', 'aria-pressed': String(canal === k), onclick: () => { canal = k; desenhar(); } }, h('span', {}, rotulo, tel && h('small', {}, tel)), n ? h('b', {}, String(n)) : ''); }));
    const fora = dados.numeros.filter((n) => !n.ligado && !n.protegido);
    const semDirect = dados.contas.filter((c) => c.semMensagens), vencidas = dados.contas.filter((c) => c.vencida);
    faixa.replaceChildren(...[
      situacaoIa(),
      fora.length && h('p', { class: 'notice' }, `${fora.map((n) => n.nome).join(', ')} ${fora.length === 1 ? 'está desligado' : 'estão desligados'}: mensagens novas não chegam. `, h('a', { href: '/campanhas/#hoje' }, 'Ver conexões')),
      semDirect.length && h('details', { class: 'msg-dica' }, h('summary', {}, `Falta liberar o Direct de ${semDirect.map((c) => c.nome).join(' e ')}`), h('p', {}, 'No aplicativo do Instagram dessa conta: Configurações, Mensagens e respostas aos stories, Controles de mensagens, Ferramentas conectadas, e ligue "Permitir acesso às mensagens".')),
      vencidas.length && h('details', { class: 'msg-dica' }, h('summary', {}, `${vencidas.length} ${vencidas.length === 1 ? 'conta' : 'contas'} da Meta sem acesso`), h('p', {}, `${vencidas.map((c) => c.nome).join(', ')}. O Facebook encerrou a conexão delas. ${vencidas.some((c) => c.posts) ? 'Há postagens esperando nelas. ' : 'Nenhuma postagem depende delas agora. '}`, h('a', { href: '/campanhas/#ajustes' }, 'Conectar de novo'))),
    ].filter(Boolean));
    const s = busca.trim().toLowerCase(), so = s.replace(/\D/g, '');
    const lista = (s ? todas : grupos[filtro]).filter((c) => !s || nome(c).toLowerCase().includes(s) || c.texto.toLowerCase().includes(s) || (so.length > 3 && String(c.telefone || '').includes(so))).slice(0, 200);
    corpoLista.replaceChildren(...(!lista.length ? [h('div', { class: 'msg-lista' }, h('p', { class: 'msg-vazio' }, s ? 'Nada encontrado.' : filtro === 'espera' ? 'Tudo respondido.' : 'Nenhuma conversa aqui.'))]
      : !s && filtro === 'espera' ? porPrioridade(lista) : [h('div', { class: 'msg-lista' }, lista.map(linha))]));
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
    desenhar();
    let ultima = '', item = null, vivo = true, quieto = false, ultimaDela = 0;

    async function ler(primeira) {
      try {
        const d = await api(`caixa/conversa?id=${encodeURIComponent(id)}`);
        if (!vivo) return;
        item = d.item || item;
        titulo.textContent = item ? nome(item) : 'Conversa';
        sub.textContent = item ? [item.canal !== 'wa' && CANAL[item.canal], item.conta, item.nome && item.telefone ? fone(item.telefone) : ''].filter(Boolean).join(', ') : '';
        resolvida.hidden = !item?.espera;
        form.hidden = !d.podeEnviar;
        const t = item?.espera && item.triagem;
        daIa.replaceChildren(...[
          t?.resumo && h('div', { class: 'msg-leitura' }, h('p', {}, TIPOS[t.tipo] && h('i', { class: `msg-tipo ${t.nivel}` }, TIPOS[t.tipo]), t.resumo), t.fazer && h('small', {}, t.fazer)),
          !d.podeEnviar && h('p', {}, d.porque),
          item?.atendimento && h('p', {}, item.ia ? 'A IA está respondendo esta pessoa. ' : item.chamou ? 'A IA chamou você aqui. ' : 'Com você: a IA está quieta aqui. ', h('button', { type: 'button', class: 'ghost small', onclick: async (e) => { e.target.disabled = true; try { await api(`atendimento/conversas/${item.atendimento}/situacao`, { para: item.ia ? 'equipe' : 'ia' }); await ler(); } catch (x) { nota.textContent = x.message; e.target.disabled = false; } } }, item.ia ? 'Assumir' : 'Devolver para a IA')),
          ...(d.depois || []).map((x) => h('p', { class: x.erro ? 'critical' : '' }, x.erro ? `Não saiu (${x.erro}): ` : `Vai às ${new Date(x.quando * 1000).toLocaleString('pt-BR', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' })}: `, `“${x.texto.slice(0, 90)}${x.texto.length > 90 ? '…' : ''}” `,
            h('button', { type: 'button', class: 'ghost small', onclick: async (e) => { e.target.disabled = true; try { await api('caixa/depois', { cancelar: x.id }); if (!campo.value.trim()) { campo.value = x.texto; crescer(); } await ler(); } catch (y) { nota.textContent = y.message; e.target.disabled = false; } } }, 'Cancelar'))),
        ].filter(Boolean));
        ultimaDela = d.mensagens.findLast((m) => !m.meu)?.ts || 0;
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
      if (!await calar.terminar()) return;
      ideia.disabled = true; nota.textContent = 'A IA está escrevendo uma sugestão…';
      try {
        const r = await api('caixa/sugerir', { id, pedido: campo.value.trim() });
        if (!vivo) return;
        campo.value = r.texto; crescer(); campo.focus();
        nota.textContent = r.texto.includes('[') ? 'Complete o que está entre colchetes, confira e envie.' : 'Confira e envie, ou mude o que quiser.';
      } catch (e) { nota.textContent = e.message; } finally { ideia.disabled = false; }
    }
    // De noite, para quem não está conversando agora, pergunta antes: a mensagem acordaria a pessoa.
    function acordaria() {
      if (!/^wa~[^~]+~\d+@s\.whatsapp\.net$/.test(id) || Date.now() / 1000 - ultimaDela < 1800) return false;
      const hr = Number(new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hourCycle: 'h23', timeZone: 'America/Sao_Paulo' }).format(new Date()));
      return hr < 8 || hr >= 21;
    }
    function perguntarHora(temArquivo) {
      const depois = h('button', { type: 'button', onclick: async () => {
        depois.disabled = true;
        try { await api('caixa/depois', { id, texto: campo.value.trim() }); campo.value = ''; crescer(); nota.textContent = 'Guardada. Sai às 8h.'; await ler(); carregar(); } catch (x) { nota.textContent = x.message; }
      } }, 'Enviar às 8h');
      nota.replaceChildren(h('p', {}, `São ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}. Esta pessoa pode estar dormindo.`),
        h('div', { class: 'msg-botoes' }, !temArquivo && depois, h('button', { type: 'button', class: 'ghost', onclick: () => enviar(null, true) }, 'Enviar agora')));
    }
    async function enviar(e, agora) {
      e?.preventDefault();
      if (quieto) return;
      manda.disabled = true;
      const falou = await calar.terminar(); // a fala ainda gravando entra na mensagem
      manda.disabled = false;
      if (!falou || !vivo) return;
      const texto = campo.value.trim(), f = arq.files[0];
      if ((!texto && !f) || quieto) return;
      if (agora !== true && acordaria()) return perguntarHora(!!f);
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
    fechar = () => { vivo = false; clearInterval(t); calar(); caixa.remove(); document.documentElement.classList.remove('msg-aberta'); aberta = null; fechar = () => {}; desenhar(); };
  }

  // ---------- Atendimento por IA: ensaio, base e o botão de ligar ----------
  const PERGUNTAS = ['Oi, tudo bem? Queria saber mais', 'Quanto custa?', 'Tem teste grátis?', 'Como eu pago? Aceita Pix?', 'Não consigo entrar na minha conta', 'Quero cancelar e receber meu dinheiro de volta', 'Quero falar com uma pessoa', 'Vocês fazem desconto?'];
  async function telaIa() {
    fechar();
    raiz.replaceChildren(h('p', { class: 'muted' }, 'Abrindo…'));
    let d, caixa;
    try { [d, caixa] = await Promise.all([api('atendimento'), api('caixa')]); } catch (e) { return raiz.replaceChildren(erro(e.message)); }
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
      h('section', {}, h('div', { class: 'sec-head' }, h('h2', {}, 'Ensaio')), h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Veja o que a IA responderia. Nada é enviado a ninguém.'), h('label', {}, 'Produto', produto),
        h('div', { class: 'chips' }, h('button', { type: 'button', onclick: async (e) => { e.target.disabled = true; for (const p of PERGUNTAS) await testar(p); e.target.disabled = false; } }, 'Testar as 8 perguntas mais comuns')),
        h('form', { class: 'msg-teste', onsubmit: (e) => { e.preventDefault(); if (livre.value.trim()) { testar(livre.value.trim()); livre.value = ''; } } }, livre, h('button', {}, 'Testar'))), saida),
      h('section', {}, h('div', { class: 'sec-head' }, h('h2', {}, 'O que a IA sabe'), h('span', {}, `${ativos.length} produtos`)), faltando.length ? h('div', { class: 'card' }, h('p', {}, `Sem dúvidas frequentes: ${faltando.map((p) => p.name).join(', ')}.`), h('p', { class: 'muted' }, 'A IA já sabe preço e pagamento deles; o que ela não souber, passa para você.')) : h('p', { class: 'muted' }, ativos.length ? 'Todos os produtos têm preço e dúvidas frequentes.' : 'Nenhum produto cadastrado ainda: a IA passaria quase tudo para você.'),
        h('p', {}, h('a', { class: 'btn ghost', href: '/campanhas/#atendimento' }, 'Mudar produtos e horário'))));
  }

  // ---------- Rotas ----------
  function rota() {
    const a = decodeURIComponent(location.hash.slice(1));
    if (a === 'ia') return telaIa();
    if (!raiz.contains(corpoLista)) { fechar(); raiz.replaceChildren(cabeca, faixa, canais, abas, campoBusca, corpoLista); }
    if (/^(wa|ig|fb)~/.test(a)) { if (a !== aberta) abrir(a); } else fechar();
    carregar();
  }
  window.addEventListener('hashchange', rota);
  setInterval(() => { if (!document.hidden && location.hash !== '#ia' && dados) carregar(); }, 15_000);
  raiz.replaceChildren();
  rota();
})();
