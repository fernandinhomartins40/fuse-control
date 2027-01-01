const PRIVACIDADE = {
  PUBLIC_TO_EVERYONE: 'Todos', MUTUAL_FOLLOW_FRIENDS: 'Amigos (seguidores que você segue de volta)',
  FOLLOWER_OF_CREATOR: 'Seguidores', SELF_ONLY: 'Somente eu',
};
const ESTADO = { agendado: 'Agendado', enviando: 'Enviando', processando: 'O TikTok está processando', publicado: 'Publicado', rascunho: 'Rascunho no TikTok', falhou: 'Não publicado', cancelado: 'Cancelado' };
const novo = $('#novo');
const campo = novo.elements;
const botao = $('button[type=submit]', novo);
let eu, criador, ocupado = false;
// O que vai ser publicado: { tipo: 'video' | 'fotos', ids, segundos }. "envio" é o envio em andamento.
let conteudo, envio;

const criar = (tag, props = {}, ...filhos) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...filhos);
  return el;
};
const data = (t) => new Date(t).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const paraCampo = (t) => new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const numero = (n) => (n ?? 0).toLocaleString('pt-BR');
const tempo = (s) => (s >= 60 ? `${Math.floor(s / 60)} min${s % 60 ? ` ${Math.round(s % 60)} s` : ''}` : `${Math.round(s)} s`);

// ---- Contas ----
async function carregar() {
  eu = await api('/eu');
  $('#confirme').hidden = eu.emailConfirmado;
  $('#meu-email').textContent = eu.email;
  $('#conectar').hidden = !eu.tiktokLigado || !eu.emailConfirmado;
  $('#conectar').textContent = eu.contas.length ? 'Conectar outra conta' : 'Conectar conta do TikTok';
  $('#desligado').hidden = eu.tiktokLigado;
  $('#sem-contas').hidden = eu.contas.length > 0 || !eu.tiktokLigado;
  $('#max-video').textContent = `${Math.round(eu.maxVideo / 1048576)} MB`;
  $('#contas').replaceChildren(...eu.contas.map((c) => {
    const sair = criar('button', { type: 'button', className: 'leve', textContent: 'Desconectar' });
    sair.addEventListener('click', () => {
      if (!confirm(`Desconectar ${c.nome}? As publicações agendadas nesta conta serão canceladas.`)) return;
      comBotao(sair, async () => {
        await api(`/contas/${c.id}`, { metodo: 'DELETE' });
        avisar('Conta desconectada.');
        await carregar();
        await listar();
      });
    });
    const li = criar('li', {}, criar('div', {}, criar('strong', { textContent: c.nome })), sair);
    if (c.precisaReconectar) li.firstChild.append(criar('p', { className: 'motivo' }, 'A autorização venceu ou foi retirada. ', criar('a', { href: '/conectar/tiktok', textContent: 'Conectar de novo' })));
    return li;
  }));
  const ativas = eu.contas.filter((c) => !c.precisaReconectar);
  $('#publicar').hidden = !ativas.length || !eu.emailConfirmado;
  const antes = campo.conta.value;
  campo.conta.replaceChildren(...ativas.map((c) => criar('option', { value: c.id, textContent: c.nome })));
  if (ativas.some((c) => String(c.id) === antes)) campo.conta.value = antes;
  $('#rotulo-conta').hidden = ativas.length < 2;
  $('#apagar-chave').hidden = !eu.temChave;
  $('#criar-chave').textContent = eu.temChave ? 'Trocar chave' : 'Criar chave';
  const comResultados = ativas.filter((c) => c.resultados);
  $('#resultados').hidden = !comResultados.length;
  $('#conta-resultados').replaceChildren(...comResultados.map((c) => criar('option', { value: c.id, textContent: c.nome })));
  $('#rotulo-resultados').hidden = comResultados.length < 2;
  if (comResultados.length) mostrarResultados();
  if (ativas.length && eu.emailConfirmado) await Promise.all([carregarCriador(), listarPreparados()]);
}

// Os dados da conta vêm do TikTok a cada abertura da tela, como ele exige.
async function carregarCriador() {
  const id = campo.conta.value;
  const caixa = $('#criador');
  criador = null;
  $('#detalhes').disabled = true;
  caixa.replaceChildren('Consultando a conta no TikTok…');
  try {
    const dados = await api(`/contas/${id}/criador`);
    if (campo.conta.value !== id) return;
    criador = dados;
  } catch (e) {
    const denovo = criar('button', { type: 'button', className: 'leve', textContent: 'Tentar de novo' });
    denovo.addEventListener('click', carregarCriador);
    caixa.replaceChildren(criar('p', { className: 'motivo', textContent: e.message }), denovo);
    return;
  }
  const foto = criar('img', { src: criador.foto || '/balao.svg', alt: '', width: 48, height: 48, referrerPolicy: 'no-referrer' });
  foto.addEventListener('error', () => { foto.src = '/balao.svg'; }, { once: true });
  caixa.replaceChildren(foto, criar('div', {}, 'Publicar na conta', criar('strong', { textContent: criador.apelido }), criar('span', { textContent: criador.usuario ? `@${criador.usuario}` : '' })));
  campo.privacidade.replaceChildren(
    criar('option', { value: '', textContent: 'Escolha uma opção', disabled: true, selected: true }),
    ...criador.privacidades.map((p) => criar('option', { value: p, textContent: PRIVACIDADE[p] || p })),
  );
  for (const [nome, bloqueado] of [['comentarios', criador.semComentarios], ['dueto', criador.semDueto], ['stitch', criador.semStitch]]) {
    campo[nome].checked = false;
    campo[nome].disabled = bloqueado;
  }
  $('#detalhes').disabled = false;
  revisar();
}
campo.conta.addEventListener('change', carregarCriador);

// ---- Regras da tela ----
function revisar() {
  const fotos = conteudo?.tipo === 'fotos';
  const conta = eu.contas.find((c) => String(c.id) === campo.conta.value);
  $('#campo-modo').hidden = !conta?.rascunho;
  if (!conta?.rascunho) campo.modo.value = 'direto';
  const rascunho = campo.modo.value === 'rascunho';
  $('#so-direto').hidden = rascunho;
  $('#campo-titulo').hidden = $('#campo-musica').hidden = !fotos;
  $('#campo-legenda').hidden = rascunho && !fotos;
  $('#nota-rascunho').hidden = !(rascunho && !fotos);
  for (const el of document.querySelectorAll('.so-video')) el.hidden = fotos;
  $('#nota-interacao').hidden = !criador || !(criador.semComentarios || (!fotos && (criador.semDueto || criador.semStitch)));
  const maximo = fotos ? 4000 : 2200;
  campo.legenda.maxLength = maximo;
  $('#maximo').textContent = numero(maximo);
  $('#demora').textContent = rascunho ? 'O aviso do rascunho pode levar alguns minutos para aparecer no aplicativo do TikTok.'
    : 'Depois de publicado, o TikTok pode levar alguns minutos para processar e mostrar o conteúdo no perfil.';

  const divulga = campo.divulga.checked && !rascunho;
  const propria = divulga && campo.marcaPropria.checked;
  const terceiro = divulga && campo.marcaTerceiro.checked;
  $('#divulgacao').hidden = !divulga;
  $('#politica').hidden = !terceiro;

  // Parceria paga não pode ser "Somente eu": cada escolha trava a outra, com o motivo escrito.
  const soEu = [...campo.privacidade.options].find((o) => o.value === 'SELF_ONLY');
  if (soEu) soEu.disabled = terceiro;
  const privado = campo.privacidade.value === 'SELF_ONLY';
  campo.marcaTerceiro.disabled = privado;
  campo.marcaTerceiro.closest('label').title = privado ? 'Conteúdo de marca não pode ser publicado como "Somente eu".' : '';
  $('#nota-privacidade').hidden = !(terceiro || (privado && divulga));
  $('#nota-privacidade').textContent = 'Conteúdo de marca não pode ser publicado como "Somente eu".';

  $('#nota-divulgacao').textContent = terceiro ? 'Sua publicação terá o aviso "Parceria paga".'
    : propria ? 'Sua publicação terá o aviso "Conteúdo promocional".'
      : 'Indique se o conteúdo divulga você, outra empresa ou os dois.';
  $('#contador').textContent = campo.legenda.value.length;

  const agora = campo.hora.value === 'agora';
  $('#campo-quando').hidden = agora;
  botao.textContent = !agora ? 'Agendar' : rascunho ? 'Enviar rascunho' : 'Publicar agora';

  let falta = '';
  if (envio) falta = 'Espere o envio terminar.';
  else if (!conteudo) falta = 'Escolha um vídeo ou fotos.';
  else if (campo.legenda.value.length > maximo) falta = `A legenda passa de ${numero(maximo)} caracteres.`;
  else if (!rascunho && criador && conteudo.segundos > criador.maxSegundos) falta = `Este vídeo tem ${tempo(conteudo.segundos)}, e a conta aceita até ${tempo(criador.maxSegundos)}. Troque o vídeo.`;
  else if (!rascunho && !campo.privacidade.value) falta = 'Escolha quem pode ver a publicação.';
  else if (divulga && !propria && !terceiro) falta = 'Indique se o conteúdo divulga você, outra empresa ou os dois.';
  else if (!agora && !campo.quando.value) falta = 'Escolha o dia e a hora.';
  $('#impede').textContent = falta;
  botao.title = falta;
  botao.disabled = Boolean(falta) || ocupado || !criador;
}
novo.addEventListener('input', revisar);

// ---- Vídeo ou fotos ----
const previa = $('#previa');
const barra = $('#progresso');
function semConteudo() {
  for (const el of [previa, ...document.querySelectorAll('#fotos img')]) if (el.src.startsWith('blob:')) URL.revokeObjectURL(el.src);
  previa.removeAttribute('src');
  $('#fotos').replaceChildren();
  previa.hidden = $('#fotos').hidden = $('#trocar').hidden = barra.hidden = true;
  $('#soltar').hidden = false;
  campo.arquivo.value = '';
  conteudo = envio = null;
  revisar();
}
const descartar = (ids) => ids.forEach((id) => api(`/arquivos/${id}`, { metodo: 'DELETE' }).catch(() => {}));

// XMLHttpRequest porque o fetch não informa o andamento do envio.
function enviarArquivo(blob, nome, controle, andamento) {
  return new Promise((ok, erro) => {
    const x = controle.pedido = new XMLHttpRequest();
    x.open('POST', `/api/arquivos?nome=${encodeURIComponent(nome)}`);
    x.setRequestHeader('x-fuzitalk', '1');
    x.setRequestHeader('content-type', blob.type);
    x.upload.onprogress = (e) => andamento(e.loaded / e.total);
    x.onload = () => {
      let r = {};
      try { r = JSON.parse(x.responseText); } catch { /* resposta sem texto legível */ }
      if (x.status === 201) ok(r); else erro(new Error(r.erro || 'O arquivo não foi enviado. Tente de novo.'));
    };
    x.onerror = () => erro(new Error('O envio foi interrompido. Confira a internet e tente de novo.'));
    x.onabort = () => erro(new Error('cancelado'));
    x.send(blob);
  });
}
// O TikTok aceita fotos JPEG de até 1080p: qualquer imagem é ajustada aqui antes de enviar.
async function prepararFoto(arquivo) {
  let img;
  try { img = await createImageBitmap(arquivo); } catch { throw new Error(`Não conseguimos abrir a foto ${arquivo.name}.`); }
  const escala = Math.min(1, 1080 / Math.min(img.width, img.height), 1920 / Math.max(img.width, img.height));
  const [largura, altura] = [Math.round(img.width * escala), Math.round(img.height * escala)];
  // Fora da página a conversão não espera a tela ficar ociosa; navegador antigo usa o canvas comum.
  const solta = 'OffscreenCanvas' in window;
  const tela = solta ? new OffscreenCanvas(largura, altura) : criar('canvas', { width: largura, height: altura });
  const c = tela.getContext('2d');
  c.fillStyle = '#fff';
  c.fillRect(0, 0, tela.width, tela.height);
  c.drawImage(img, 0, 0, tela.width, tela.height);
  img.close();
  return solta ? tela.convertToBlob({ type: 'image/jpeg', quality: 0.92 }) : new Promise((ok) => tela.toBlob(ok, 'image/jpeg', 0.92));
}
campo.arquivo.addEventListener('change', async () => {
  const escolhidos = [...campo.arquivo.files];
  if (!escolhidos.length) return;
  const fotos = escolhidos.every((a) => a.type.startsWith('image/'));
  const recusar = (m) => { semConteudo(); avisar(m, 'erro'); };
  if (!fotos && escolhidos.length > 1) return recusar('Escolha um vídeo só, ou apenas fotos.');
  if (!fotos && !['video/mp4', 'video/quicktime'].includes(escolhidos[0].type)) return recusar('Escolha um vídeo MP4 ou MOV.');
  if (!fotos && escolhidos[0].size > eu.maxVideo) return recusar(`O vídeo passa do limite de ${Math.round(eu.maxVideo / 1048576)} MB.`);
  if (escolhidos.length > 35) return recusar('O TikTok aceita até 35 fotos por publicação.');

  const controle = envio = { ids: [] };
  $('#soltar').hidden = true;
  $('#trocar').hidden = false;
  barra.value = 0;
  barra.hidden = false;
  revisar();
  try {
    let segundos = null;
    for (const [i, arquivo] of escolhidos.entries()) {
      const blob = fotos ? await prepararFoto(arquivo) : arquivo;
      if (envio !== controle) throw new Error('cancelado');
      const url = URL.createObjectURL(blob);
      if (fotos) {
        $('#fotos').append(criar('li', {}, criar('img', { src: url, alt: `Foto ${i + 1}` })));
        $('#fotos').hidden = false;
      } else {
        previa.src = url;
        previa.hidden = false;
      }
      const r = await enviarArquivo(blob, arquivo.name, controle, (parte) => { if (envio === controle) barra.value = ((i + parte) / escolhidos.length) * 100; });
      controle.ids.push(r.id);
      segundos = r.segundos;
    }
    if (envio !== controle) throw new Error('cancelado');
    conteudo = { tipo: fotos ? 'fotos' : 'video', ids: controle.ids, segundos };
    envio = null;
    barra.hidden = true;
    revisar();
  } catch (e) {
    descartar(controle.ids);
    if (envio === controle) recusar(e.message);
  }
});
$('#trocar').addEventListener('click', () => {
  const [andando, pronto] = [envio, conteudo];
  semConteudo();
  andando?.pedido?.abort();
  // O que veio de outro programa continua na lista de confirmação.
  if (pronto && !pronto.preparado) descartar(pronto.ids);
});

// ---- Vídeos vindos de outro programa ----
async function listarPreparados() {
  const lista = await api('/preparados');
  $('#confirmar').hidden = !lista.length;
  $('#preparados').replaceChildren(...lista.map((v) => {
    const revisarEste = criar('button', { type: 'button', className: 'leve', textContent: 'Revisar' });
    const descarta = criar('button', { type: 'button', className: 'leve', textContent: 'Descartar' });
    revisarEste.addEventListener('click', () => {
      if (envio) return avisar('Espere o envio terminar.', 'erro');
      if (conteudo && !conteudo.preparado) descartar(conteudo.ids);
      semConteudo();
      conteudo = { tipo: 'video', ids: [v.id], segundos: v.segundos, preparado: true };
      previa.src = `/api/arquivos/${v.id}`;
      previa.hidden = $('#trocar').hidden = false;
      $('#soltar').hidden = true;
      campo.legenda.value = v.legenda;
      if (v.quando > Date.now()) { campo.hora.value = 'agendar'; campo.quando.value = paraCampo(v.quando); }
      revisar();
      $('#publicar').scrollIntoView();
    });
    descarta.addEventListener('click', () => {
      if (!confirm('Descartar este vídeo?')) return;
      comBotao(descarta, async () => {
        await api(`/arquivos/${v.id}`, { metodo: 'DELETE' });
        if (conteudo?.ids[0] === v.id) semConteudo();
        await listarPreparados();
      });
    });
    return criar('li', { className: 'post' },
      criar('video', { src: `/api/arquivos/${v.id}#t=0.5`, preload: 'metadata', muted: true, playsInline: true }),
      criar('div', {}, criar('strong', { textContent: v.quando ? data(v.quando) : 'Sem horário sugerido' }), criar('p', { textContent: v.legenda || v.nome })),
      criar('div', { className: 'acoes' }, revisarEste, descarta));
  }));
}

// ---- Publicar ----
novo.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  if (botao.disabled) return;
  ocupado = true;
  revisar();
  try {
    const agora = campo.hora.value === 'agora';
    const rascunho = campo.modo.value === 'rascunho';
    await api('/posts', { metodo: 'POST', dados: {
      contaId: Number(campo.conta.value), arquivos: conteudo.ids, modo: campo.modo.value, titulo: campo.titulo.value, legenda: campo.legenda.value, musica: campo.musica.checked, privacidade: campo.privacidade.value,
      comentarios: campo.comentarios.checked, dueto: campo.dueto.checked, stitch: campo.stitch.checked,
      divulga: campo.divulga.checked, marcaPropria: campo.marcaPropria.checked, marcaTerceiro: campo.marcaTerceiro.checked,
      feitoComIa: campo.feitoComIa.checked, aceite: true, quando: agora ? 'agora' : new Date(campo.quando.value).toISOString(),
    } });
    const conta = campo.conta.value;
    novo.reset();
    campo.conta.value = conta;
    semConteudo();
    avisar(agora ? (rascunho ? 'Enviando ao TikTok. O aviso do rascunho chega no aplicativo em alguns minutos.' : 'Enviando ao TikTok. Pode levar alguns minutos para aparecer no perfil.') : 'Agendado. Você pode mudar o horário ou cancelar na lista abaixo.');
    await listar();
    await Promise.all([carregarCriador(), listarPreparados()]);
  } catch (e) {
    avisar(e.message, 'erro');
  } finally {
    ocupado = false;
    revisar();
  }
});

// ---- Agenda ----
let desenho = '';
async function listar() {
  const posts = await api('/posts');
  const igual = JSON.stringify(posts);
  if (igual === desenho) return posts;
  desenho = igual;
  $('#sem-posts').hidden = posts.length > 0;
  $('#posts').replaceChildren(...posts.map((p) => {
    const li = criar('li', { className: 'post' });
    if (p.arquivoId) {
      li.append(p.tipo === 'fotos' ? criar('img', { src: `/api/arquivos/${p.arquivoId}`, alt: '', loading: 'lazy' })
        : criar('video', { src: `/api/arquivos/${p.arquivoId}#t=0.5`, preload: 'metadata', muted: true, playsInline: true }));
    }
    const info = criar('div', {},
      criar('span', { className: `estado ${p.estado}`, textContent: ESTADO[p.estado] }),
      criar('strong', { textContent: data(p.quando) }),
      criar('p', { textContent: p.legenda || p.nome }),
      criar('small', { textContent: [p.conta, p.tipo === 'fotos' ? (p.quantos > 1 ? `${p.quantos} fotos` : '1 foto') : 'vídeo',
        p.modo === 'rascunho' ? 'rascunho' : `visível para: ${PRIVACIDADE[p.privacidade].split(' (')[0].toLowerCase()}`].join(', ') }));
    if (p.estado === 'rascunho') info.append(criar('p', { textContent: 'Abra o aviso no aplicativo do TikTok para terminar a publicação.' }));
    if (p.motivo) info.append(criar('p', { className: 'motivo', textContent: p.motivo }));
    li.append(info);
    if (p.estado === 'agendado') li.append(acoes(p, info));
    return li;
  }));
  return posts;
}
function acoes(p, info) {
  const mudar = criar('button', { type: 'button', className: 'leve', textContent: 'Mudar horário' });
  const cancelar = criar('button', { type: 'button', className: 'leve', textContent: 'Cancelar' });
  mudar.addEventListener('click', () => {
    mudar.disabled = true;
    const quando = criar('input', { type: 'datetime-local', value: paraCampo(p.quando) });
    quando.setAttribute('aria-label', 'Novo dia e hora');
    const salvar = criar('button', { type: 'button', className: 'leve', textContent: 'Salvar horário' });
    salvar.addEventListener('click', () => comBotao(salvar, async () => {
      if (!quando.value) throw new Error('Escolha o dia e a hora.');
      await api(`/posts/${p.id}`, { metodo: 'PATCH', dados: { quando: new Date(quando.value).toISOString() } });
      avisar('Horário salvo.');
      desenho = '';
      await listar();
    }));
    info.append(criar('div', { className: 'mudar' }, quando, salvar));
    quando.focus();
  });
  cancelar.addEventListener('click', () => {
    if (!confirm('Cancelar esta publicação?')) return;
    comBotao(cancelar, async () => {
      await api(`/posts/${p.id}`, { metodo: 'DELETE' });
      avisar('Publicação cancelada.');
      await listar();
    });
  });
  return criar('div', { className: 'acoes' }, mudar, cancelar);
}
// Atualiza sozinha, sem apagar um horário que a pessoa esteja mudando.
setInterval(() => { if (!document.hidden && !$('.mudar')) listar().catch(() => {}); }, 10000);

// ---- Resultados ----
let proximo = null;
async function mostrarResultados(continuar = false) {
  const conta = $('#conta-resultados').value;
  const mais = $('#mais');
  mais.hidden = true;
  if (!continuar) { $('#numeros').replaceChildren(); $('#perfil').replaceChildren('Consultando o TikTok…'); }
  let r;
  try {
    r = await api(`/contas/${conta}/resultados${continuar ? `?cursor=${proximo}` : ''}`);
  } catch (e) {
    if (continuar) avisar(e.message, 'erro'); else $('#perfil').replaceChildren(criar('p', { className: 'motivo', textContent: e.message }));
    return;
  }
  if ($('#conta-resultados').value !== conta) return;
  const p = r.perfil;
  if (p) {
    const nome = criar('strong', { textContent: `${p.nome}${p.verificado ? ' (conta verificada)' : ''}` });
    const quem = criar('div', { className: 'criador' }, criar('img', { src: p.foto || '/balao.svg', alt: '', width: 48, height: 48, referrerPolicy: 'no-referrer' }), criar('div', {}, nome));
    if (p.usuario) quem.lastChild.append(p.link ? criar('a', { href: p.link, target: '_blank', rel: 'noopener', textContent: `@${p.usuario}` }) : `@${p.usuario}`);
    $('#perfil').replaceChildren(quem, criar('dl', { className: 'totais' }, ...[['Seguidores', p.seguidores], ['Seguindo', p.seguindo], ['Curtidas', p.curtidas], ['Vídeos', p.videos]]
      .map(([t, v]) => criar('div', {}, criar('dt', { textContent: t }), criar('dd', { textContent: numero(v) })))));
    if (!r.videos.length) $('#numeros').replaceChildren(criar('li', { textContent: 'Nenhum vídeo público nesta conta ainda.' }));
  }
  $('#numeros').append(...r.videos.map((v) => criar('li', { className: 'post' },
    criar('img', { src: v.capa || '/balao.svg', alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' }),
    criar('div', {}, criar('strong', { textContent: data(v.em) }), criar('p', { textContent: v.titulo || 'Sem legenda' }),
      criar('small', { textContent: `${numero(v.visualizacoes)} visualizações, ${numero(v.curtidas)} curtidas, ${numero(v.comentarios)} comentários, ${numero(v.compartilhamentos)} compartilhamentos` })),
    criar('a', { href: v.link, target: '_blank', rel: 'noopener', textContent: 'Ver no TikTok' }))));
  proximo = r.cursor;
  mais.hidden = !proximo;
}
$('#conta-resultados').addEventListener('change', () => mostrarResultados());
$('#mais').addEventListener('click', (ev) => comBotao(ev.target, () => mostrarResultados(true)));

// ---- Conta no Fuzitalk ----
$('#criar-chave').addEventListener('click', (ev) => {
  if (eu.temChave && !confirm('Trocar a chave? A anterior deixa de funcionar.')) return;
  comBotao(ev.target, async () => {
    const { chave } = await api('/chave', { metodo: 'POST' });
    $('#chave').textContent = chave;
    eu.temChave = true;
    $('#apagar-chave').hidden = false;
    ev.target.textContent = 'Trocar chave';
    avisar('Chave criada. Copie agora: ela não aparece de novo.');
  });
});
$('#apagar-chave').addEventListener('click', (ev) => comBotao(ev.target, async () => {
  await api('/chave', { metodo: 'DELETE' });
  $('#chave').textContent = '';
  eu.temChave = false;
  $('#criar-chave').textContent = 'Criar chave';
  avisar('Chave apagada.');
  ev.target.hidden = true;
}));
$('#sair').addEventListener('click', (ev) => comBotao(ev.target, async () => { await api('/sair', { metodo: 'POST' }); location.href = '/'; }));
$('#reenviar').addEventListener('click', (ev) => comBotao(ev.target, async () => { await api('/reenviar', { metodo: 'POST' }); avisar('E-mail enviado. Olhe também o spam.'); }));
$('#senha').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const f = ev.target;
  if (!f.reportValidity()) return;
  comBotao($('button', f), async () => { await api('/senha', { metodo: 'POST', dados: Object.fromEntries(new FormData(f)) }); f.reset(); avisar('Senha trocada.'); });
});
$('#excluir').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const f = ev.target;
  if (!f.reportValidity() || !confirm('Excluir sua conta do Fuzitalk? Não dá para desfazer.')) return;
  comBotao($('button', f), async () => { await api('/conta', { metodo: 'DELETE', dados: { senha: f.elements.senha.value } }); location.href = '/'; });
});

$('#fuso').textContent = Intl.DateTimeFormat().resolvedOptions().timeZone.split('/').pop().replace(/_/g, ' ');
Promise.all([carregar(), listar()]).catch((e) => avisar(e.message, 'erro'));
