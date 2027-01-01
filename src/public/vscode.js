// VS Code no celular: projetos, conversas do Claude e do Codex, arquivos, Git e terminal do computador.
(() => {
  const raiz = document.getElementById('vs');
  if (!raiz) return;

  // ---- Base ----
  const h = (tag, props = {}, ...filhos) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'class') e.className = v;
      else if (k in e && k !== 'list' && typeof v !== 'string') e[k] = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    e.append(...filhos.flat(9).filter((f) => f != null && f !== false && f !== ''));
    return e;
  };
  const ic = (n) => document.querySelector(`[data-i="${n}"] svg`).cloneNode(true);
  const btn = (rotulo, onclick, { icone, cls = '', ...p } = {}) => h('button', { type: 'button', class: `vs-btn ${cls}`, onclick, ...p }, icone && ic(icone), rotulo);
  const icBtn = (nome, rotulo, onclick, cls = '') => h('button', { type: 'button', class: `vs-ic ${cls}`, 'aria-label': rotulo, title: rotulo, onclick }, ic(nome));
  const ha = (ms) => { const s = (Date.now() - ms) / 1000; return s < 60 ? 'agora' : s < 3600 ? `há ${Math.round(s / 60)} min` : s < 86400 ? `há ${Math.round(s / 3600)} h` : s < 86400 * 30 ? `há ${Math.round(s / 86400)} d` : new Date(ms).toLocaleDateString('pt-BR'); };
  const tamanho = (b) => (b >= 1e9 ? `${(b / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB` : b >= 1e6 ? `${(b / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB` : `${b ? Math.max(1, Math.round(b / 1000)) : 0} KB`);
  // Imagem, vídeo ou áudio direto do computador; outro tipo não tem prévia.
  function previa(url, nome) {
    const ext = nome.split('.').pop().toLowerCase();
    const falhou = (e) => e.target.replaceWith(h('p', { class: 'vs-trilha' }, 'Não consegui mostrar aqui. Baixe o arquivo para ver.'));
    return /^(mp4|m4v|mov|webm)$/.test(ext) ? h('video', { src: `${url}#t=0.1`, controls: true, playsinline: '', preload: 'metadata', 'aria-label': nome, onerror: falhou })
      : /^(mp3|m4a|wav|ogg)$/.test(ext) ? h('audio', { src: url, controls: true, preload: 'none', 'aria-label': nome, onerror: falhou })
        : /^(png|jpe?g|gif|webp)$/.test(ext) ? h('a', { href: url, target: '_blank', rel: 'noopener' }, h('img', { src: url, alt: nome, loading: 'lazy', onerror: falhou })) : null;
  }
  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
  const guardar = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch { /* modo privado */ } };
  const pegar = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };

  async function post(url, corpo) {
    let r;
    try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) }); } catch { throw new Error('Sem internet neste aparelho.'); }
    if (r.redirected) { location.reload(); return new Promise(() => {}); } // o login venceu
    if (r.status === 413) throw new Error('Ficou grande demais para enviar. Tire uma foto.');
    if (!(r.headers.get('content-type') || '').includes('json')) throw new Error('O painel não respondeu direito. Tente de novo.');
    return r.json();
  }
  async function api(metodo, args = {}) {
    let r = await post('/vscode/api', { metodo, args });
    // Ligação que piscou: o pedido nem saiu do painel, então pode repetir sem risco.
    for (let i = 0; r.desligado && i < 4; i++) { await dormir(3000); r = await post('/vscode/api', { metodo, args }); }
    if (!r.ok) throw Object.assign(new Error(r.erro || 'Não deu certo.'), { desligado: r.desligado });
    return r.dados;
  }

  const ir = (tela, q = {}) => { location.hash = `#/${tela}?${new URLSearchParams(q)}`; };
  const nomeDe = (p) => String(p).split(/[\\/]/).filter(Boolean).pop() || p;
  let vez = 0; // cada troca de tela invalida o que a anterior ainda esperava
  let voltarPara = null;
  const voltar = () => { if (voltarPara) voltarPara(); else ir(''); };

  function tela({ titulo, sub, acoes = [], corpo, pe, volta }) {
    voltarPara = volta || null;
    raiz.replaceChildren(
      h('header', { class: 'vs-topo' }, volta ? icBtn('arrow-left', 'Voltar', voltar) : h('a', { class: 'vs-ic', href: '/', 'aria-label': 'Voltar ao painel', style: 'display:grid;place-items:center;width:46px;height:46px' }, h('img', { src: '/static/emblema.webp', alt: '', width: '24', height: '30' })), h('div', {}, h('h1', {}, titulo), sub && h('small', {}, sub)), acoes),
      corpo, ...(pe ? [pe] : []));
  }
  const rola = (...f) => h('main', { class: 'vs-rola' }, ...f);
  const carregando = (t = 'Carregando…') => h('p', { class: 'vs-vazio', role: 'status' }, t);
  const aviso = (t, erro = true) => h('p', { class: `vs-aviso${erro ? ' erro' : ''}`, role: 'alert' }, t);
  // Preenche `onde` com o resultado; se falhar, mostra o motivo e um botão de tentar de novo.
  async function carregar(onde, fn) {
    const eu = vez;
    onde.replaceChildren(carregando());
    try { const f = await fn(); if (eu === vez) onde.replaceChildren(...[f].flat(9).filter(Boolean)); } catch (e) { if (eu === vez) onde.replaceChildren(aviso(e.message), btn('Tentar de novo', () => carregar(onde, fn))); }
  }
  async function fazer(botao, fn) {
    botao.disabled = true;
    try { return await fn(); } catch (e) { alert(e.message); } finally { botao.disabled = false; }
  }

  const copiar = (rotulo, texto) => { const b = h('button', { type: 'button', class: 'vs-copia', onclick: async () => { try { await navigator.clipboard.writeText(texto()); b.lastChild.textContent = 'Copiado'; } catch { b.lastChild.textContent = 'Não copiou'; } setTimeout(() => { b.lastChild.textContent = rotulo; }, 1600); } }, ic('copy'), h('span', {}, rotulo)); return b; };
  function verFoto(url, nome) {
    const cx = h('dialog', { class: 'vs-foto', 'aria-label': nome, onclose: () => cx.remove(), onclick: (e) => { if (!e.target.closest('a')) cx.close(); } }, h('img', { src: url, alt: nome }), h('div', {}, !url.startsWith('data:') && h('a', { href: `${url}&baixar=1`, download: nome, class: 'vs-ic', 'aria-label': 'Baixar' }, ic('download')), icBtn('x', 'Fechar', () => cx.close())));
    raiz.append(cx); cx.showModal();
  }

  // ---- Código colorido ----
  const PALAVRAS = /^(?:abstract|and|as|async|await|break|case|catch|class|const|continue|def|default|del|delete|do|echo|elif|else|enum|except|export|extends|false|False|finally|fn|for|foreach|from|func|function|if|implements|import|in|interface|is|lambda|let|match|new|nil|None|not|null|of|or|param|pass|private|protected|public|raise|return|select|SELECT|FROM|WHERE|INSERT|UPDATE|DELETE|JOIN|ORDER|BY|LIMIT|self|static|struct|super|switch|then|this|throw|true|True|try|type|typeof|undefined|use|var|void|while|with|yield|fi|done|esac)$/;
  const linhasDiff = (t) => t.split('\n').map((l) => h('span', { class: /^\+(?!\+\+ )/.test(l) ? 'mais' : /^-(?!-- )/.test(l) ? 'menos' : l.startsWith('@@') ? 'onde' : '' }, l));
  function realce(t, lingua = '') {
    if (t.length > 30000 || /^(text|txt|markdown|md)$/i.test(lingua)) return [t];
    const cerquilha = /^(py|python|sh|bash|zsh|shell|ps1|powershell|yaml|yml|toml|rb|ruby|dockerfile)$/i.test(lingua);
    const re = new RegExp(`(${cerquilha ? '#[^\\n]*' : '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/|<!--[\\s\\S]*?-->'})|("(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*'|\`(?:\\\\.|[^\`\\\\])*\`)|\\b(\\d[\\w.]*)\\b|([A-Za-z_$][\\w$]*)`, 'g');
    const out = []; let i = 0, m;
    while ((m = re.exec(t))) {
      const c = m[1] ? 'co' : m[2] ? 'tx' : m[3] ? 'nu' : PALAVRAS.test(m[4]) ? 'pa' : t[re.lastIndex] === '(' ? 'fu' : '';
      if (c) { out.push(t.slice(i, m.index), h('span', { class: `c-${c}` }, m[0])); i = re.lastIndex; }
    }
    out.push(t.slice(i));
    return out;
  }
  const codigo = (t, lingua) => h('div', { class: 'vs-cod' }, h('div', {}, h('span', {}, lingua || 'código'), copiar('Copiar', () => t)), h('pre', {}, h('code', { class: lingua === 'diff' ? 'vs-diff' : '' }, lingua === 'diff' ? linhasDiff(t) : realce(t, lingua))));

  // ---- Texto da IA (markdown) sem nunca usar HTML vindo de fora ----
  let pastaMd = ''; // projeto da conversa aberta: link para arquivo dele abre aqui mesmo
  function linkMd(rotulo, url) {
    if (/^https?:\/\//.test(url)) return h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, rotulo);
    let rel = url.replace(/[#?].*$/, '').replace(/:\d+(-\d+)?$/, ''); try { rel = decodeURIComponent(rel); } catch { /* fica como veio */ }
    rel = rel.replace(/\\/g, '/').replace(/^\.\//, '');
    const base = `${pastaMd.replace(/\\/g, '/')}/`;
    if (rel.toLowerCase().startsWith(base.toLowerCase())) rel = rel.slice(base.length);
    if (!pastaMd || !rel || rel.endsWith('/') || /^([a-z]:|\/|\.\.|[a-z]+:)/i.test(rel)) return h('b', {}, rotulo);
    return h('a', { href: `#/arquivo?${new URLSearchParams({ d: pastaMd, rel })}`, class: 'vs-arq' }, rotulo);
  }
  function linhaMd(t) {
    const out = [];
    const re = /`([^`]+)`|\*\*([^*]+(?:\*(?!\*)[^*]*)*)\*\*|\[([^\]]+)\]\(<?([^)\s>]+)>?\)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?])|~~([^~]+)~~|\*([^\s*](?:[^*\n]*[^\s*])?)\*/g;
    let i = 0, m;
    while ((m = re.exec(t))) {
      out.push(t.slice(i, m.index)); i = re.lastIndex;
      if (m[1]) out.push(h('code', {}, m[1]));
      else if (m[2]) out.push(h('b', {}, linhaMd(m[2])));
      else if (m[6]) out.push(h('s', {}, m[6]));
      else if (m[7]) out.push(h('em', {}, m[7]));
      else out.push(linkMd(m[3] || m[5], m[4] || m[5]));
    }
    out.push(t.slice(i));
    return out;
  }
  const LI = /^(\s*)(?:([-*+])|(\d+)[.)])\s+(.*)/;
  function listaMd(itens) {
    const n = itens[0].nivel, l = [];
    for (const x of itens) if (x.nivel > n && l.length) l.at(-1).dentro.push(x); else l.push({ ...x, dentro: [] });
    return h(itens[0].num ? 'ol' : 'ul', itens[0].num ? { start: itens[0].num } : {}, l.map((x) => {
      const c = x.texto.match(/^\[([ xX])\]\s+(.*)/);
      return h('li', { class: c ? `vs-marca${c[1] === ' ' ? '' : ' feita'}` : '' }, linhaMd(c ? c[2] : x.texto), x.dentro.length ? listaMd(x.dentro) : '');
    }));
  }
  function md(texto) {
    const out = [], ls = texto.split('\n');
    const cel = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    for (let i = 0; i < ls.length; i++) {
      const l = ls[i];
      if (!l.trim()) continue;
      const cerca = l.match(/^(\s*)(`{3,}|~{3,})\s*([\w+#.-]*)/);
      if (cerca) { const c = []; while (++i < ls.length && !ls[i].trim().startsWith(cerca[2])) c.push(ls[i].startsWith(cerca[1]) ? ls[i].slice(cerca[1].length) : ls[i]); out.push(codigo(c.join('\n'), cerca[3])); continue; }
      const t = l.match(/^(#{1,6})\s+(.*)/);
      if (t) { out.push(h(t[1].length < 3 ? 'h3' : 'h4', {}, linhaMd(t[2]))); continue; }
      if (/^\s*([-*_])\1{2,}\s*$/.test(l)) { out.push(h('hr')); continue; }
      if (/^\s*>/.test(l)) { const c = [l]; while (/^\s*>/.test(ls[i + 1] || '')) c.push(ls[++i]); out.push(h('blockquote', {}, md(c.map((x) => x.replace(/^\s*>\s?/, '')).join('\n')))); continue; }
      if (l.includes('|') && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(ls[i + 1] || '')) {
        const linhas = []; const cab = cel(l); i++;
        while (ls[i + 1]?.includes('|')) linhas.push(cel(ls[++i]));
        out.push(h('div', { class: 'vs-tab' }, h('table', {}, h('tr', {}, cab.map((c) => h('th', {}, linhaMd(c)))), linhas.map((r) => h('tr', {}, r.map((c) => h('td', {}, linhaMd(c)))))))); continue;
      }
      if (LI.test(l)) {
        const itens = [];
        for (; i < ls.length; i++) { const m = ls[i].match(LI); if (m) itens.push({ nivel: m[1].length, num: m[3], texto: m[4] }); else if (ls[i].trim() && /^\s{2,}/.test(ls[i]) && !/^\s*(```|~~~)/.test(ls[i])) itens.at(-1).texto += ` ${ls[i].trim()}`; else if (!ls[i].trim() && LI.test(ls[i + 1] || '')) continue; else break; }
        i--;
        out.push(listaMd(itens)); continue;
      }
      const p = [l];
      while (ls[i + 1]?.trim() && !/^\s*(```|~~~|#{1,6}\s|>|[-*+]\s|\d+[.)]\s)/.test(ls[i + 1]) && !ls[i + 1].includes('|')) p.push(ls[++i]);
      out.push(h('p', {}, p.flatMap((x, k) => (k ? [h('br'), ...linhaMd(x)] : linhaMd(x)))));
    }
    return out;
  }

  // ---- Conta em uso: à vista na lista, no projeto e na conversa; um toque leva à troca ----
  const IAS = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity' };
  let contas = null; // última leitura, para a faixa abrir já preenchida
  async function lerContas() { contas = await api('contas'); return contas; }
  const irContas = (ia) => ir('contas', { ia: IAS[ia] ? ia : 'claude', de: location.hash });
  function faixaConta() {
    const nome = h('b'), email = h('small');
    const b = h('button', { type: 'button', class: 'vs-item', onclick: () => irContas('claude') }, ic('users'), h('span', {}, nome, email), h('em', {}, 'Trocar'));
    const pintar = () => { const a = contas?.contas.find((x) => x.email === contas.atual); nome.textContent = a?.nome || contas?.atual || 'Conta do Claude'; email.textContent = a?.nome ? a.email : 'conta em uso'; };
    pintar(); lerContas().then(pintar, () => {});
    return h('div', { class: 'vs-lista vs-conta' }, b);
  }

  // ---- Projetos ----
  const SIT = { trabalhando: ['trabalhando', 'trabalhando'], esperando: ['esperando', 'precisa de você'], trabalhando_pc: ['trabalhando', 'trabalhando no computador'], esperando_pc: ['esperando', 'esperando você no computador'], no_pc: ['aberta', 'aberta no VS Code'], parada: ['aberta', 'aberta aqui'], fechada: ['', ''] };
  function telaProjetos() {
    const onde = h('div', { class: 'vs-cont' });
    let todos = [];
    const lista = h('div', { class: 'vs-lista' });
    const pintar = () => {
      const q = busca.value.trim().toLowerCase();
      const v = todos.filter((p) => p.nome.toLowerCase().includes(q));
      lista.replaceChildren(...(v.length ? v.map((p) => h('button', { type: 'button', class: 'vs-item', onclick: () => ir('p', { d: p.caminho }) },
        h('i', { class: `vs-ponto ${p.esperando ? 'esperando' : p.trabalhando ? 'trabalhando' : p.abertas ? 'aberta' : ''}` }),
        h('span', {}, h('b', {}, p.nome), h('small', {}, [p.esperando ? 'precisa de você' : p.trabalhando ? `${p.trabalhando} trabalhando agora` : p.abertas ? 'aberto no computador' : ha(p.em), p.ramo].filter(Boolean).join(' · '))), ic('chevron-right'))) : [h('p', { class: 'vs-vazio' }, 'Nenhum projeto com esse nome.')]));
    };
    const busca = h('input', { class: 'vs-campo', type: 'search', placeholder: 'Procurar projeto', 'aria-label': 'Procurar projeto', oninput: pintar });
    tela({ titulo: 'Programar', sub: 'Seus projetos no computador', acoes: [icBtn('monitor', 'Usar o computador', () => ir('pc')), icBtn('hard-drive', 'Arquivos do computador', () => ir('disco')), icBtn('ellipsis', 'Mais opções', () => ir('mais'))], corpo: rola(faixaConta(), btn('Novo projeto', () => ir('novo'), { icone: 'plus', cls: 'forte' }), busca, onde) });
    carregar(onde, async () => { todos = (await api('projetos')).projetos; pintar(); return lista; });
  }

  const abaPe = (d, atual) => h('nav', { class: 'vs-abas', 'aria-label': 'Partes do projeto' }, [['', 'messages', 'Conversas'], ['arquivos', 'folder', 'Arquivos'], ['mudancas', 'git-branch', 'Mudanças'], ['terminal', 'terminal', 'Terminal']].map(([a, i, n]) => h('button', { type: 'button', 'aria-current': a === atual ? 'page' : null, onclick: () => location.replace(`#/p?${new URLSearchParams({ d, a })}`) }, ic(i), n)));
  function telaProjeto(q) {
    const d = q.get('d'), a = q.get('a') || '';
    const corpo = rola();
    const noPc = icBtn('monitor', 'Abrir no VS Code do computador', () => fazer(noPc, async () => { await api('abrirVscode', { caminho: d }); alert('Abri este projeto no VS Code do computador.'); }));
    tela({ titulo: nomeDe(d), sub: d, acoes: [noPc], corpo, pe: abaPe(d, a), volta: () => ir('') });
    ({ '': conversas, arquivos, mudancas, terminal }[a] || conversas)(corpo, d, q);
  }

  function conversas(corpo, d) {
    const onde = h('div');
    const nova = (ia) => ir('c', { ia, p: d });
    corpo.append(faixaConta(), h('div', { class: 'vs-tripla' }, btn('Claude', () => nova('claude'), { icone: 'plus', cls: 'forte', 'aria-label': 'Nova conversa com o Claude' }), btn('Codex', () => nova('codex'), { icone: 'plus', 'aria-label': 'Nova conversa com o Codex' }), btn('Antigravity', () => nova('antigravity'), { icone: 'plus', 'aria-label': 'Nova conversa com o Antigravity' })), onde);
    const pintar = (conversas, resto) => [resto, conversas.length ? h('div', { class: 'vs-lista' }, conversas.map((c) => h('button', { type: 'button', class: 'vs-item', onclick: () => ir('c', { ia: c.ia, id: c.id, p: d }) },
        h('i', { class: `vs-ponto ${SIT[c.situacao]?.[0] || ''}` }), h('span', {}, h('b', {}, c.titulo), h('small', {}, [IAS[c.ia], SIT[c.situacao]?.[1], ha(c.em)].filter(Boolean).join(' · '))), ic('chevron-right')))) : !resto && h('p', { class: 'vs-vazio' }, 'Nenhuma conversa neste projeto ainda. Comece uma acima.')];
    const eu = vez;
    carregar(onde, async () => {
      const doClaude = await api('conversas', { projeto: d, ia: 'claude' });
      const todas = [...doClaude], falhas = [], faltam = new Set(['codex', 'antigravity']);
      const juntar = () => pintar(todas.sort((a, b) => b.em - a.em), faltam.size || falhas.length ? h('div', {}, falhas.map((x) => aviso(x)), faltam.size ? h('p', { class: 'vs-nota', style: 'margin-bottom:10px' }, `Procurando as conversas do ${[...faltam].map((x) => IAS[x]).join(' e do ')}…`) : '') : '');
      for (const ia of [...faltam]) api('conversas', { projeto: d, ia }).then((x) => todas.push(...x), (e) => falhas.push(`${IAS[ia]}: ${e.message}`)).then(() => { faltam.delete(ia); if (eu === vez) onde.replaceChildren(...juntar().filter(Boolean)); });
      return juntar();
    });
  }

  // ---- Conversa ----
  const MODOS = [['auto', 'Automático'], ['acceptEdits', 'Edita sozinho'], ['default', 'Pergunta antes'], ['plan', 'Só planeja']];
  const ESFORCO = { low: 'Baixo', medium: 'Médio', high: 'Alto', xhigh: 'Muito alto', max: 'Máximo', ultra: 'Ultra', persistent: 'Tarefa longa' };
  const ESTILO = { default: 'Normal', Proactive: 'Proativo', Concise: 'Direto', Explanatory: 'Explica o que faz', Learning: 'Ensina enquanto faz' };
  const MCP = { connected: 'ligado', pending: 'ligando', failed: 'falhou', disabled: 'desligado', 'needs-auth': 'precisa entrar na conta, pelo computador' };
  const mil = (n) => (n >= 1e6 ? `${(n / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi` : n >= 1000 ? `${Math.round(n / 1000).toLocaleString('pt-BR')} mil` : String(n || 0));
  let calar = () => {};
  function microfone(campo, mudou) {
    const botao = icBtn('mic', 'Falar', null, 'vs-mic');
    calar = window.fuseMicrofone(botao, campo, mudou); // public/microfone.js
    return botao;
  }
  async function reduzir(arquivo) {
    const url = URL.createObjectURL(arquivo);
    try {
      const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Não consegui abrir esta foto.')); i.src = url; });
      const k = Math.min(1, 1568 / Math.max(img.width, img.height));
      const c = h('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
      const dados = c.toDataURL('image/jpeg', 0.85);
      return { tipo: 'image/jpeg', dados: dados.slice(dados.indexOf(',') + 1), url: dados };
    } finally { URL.revokeObjectURL(url); }
  }
  // Arquivo de qualquer tipo sobe em pedaços direto para o computador; pedaço que falhou vai de novo.
  const sorteio = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  const base64 = (b) => new Promise((ok, no) => { const l = new FileReader(); l.onload = () => ok(l.result.slice(l.result.indexOf(',') + 1)); l.onerror = () => no(new Error('Não consegui ler este arquivo.')); l.readAsDataURL(b); });
  async function subir(x, arquivo, mudou) {
    const chave = sorteio(), P = 1_500_000;
    for (let ini = 0; ;) {
      const parte = arquivo.slice(ini, ini + P), dados = parte.size ? await base64(parte) : '';
      let r;
      for (let i = 0; !r; i++) { if (x.fora) return; try { r = await api('receberArquivo', { chave, nome: arquivo.name, ini, total: arquivo.size, dados }); } catch (e) { if (i > 2 || /inválido|300 MB|desconhecido/.test(e.message)) throw e; await dormir(1500 * (i + 1)); } }
      ini += parte.size; x.pct = arquivo.size ? ini / arquivo.size : 1; mudou();
      if (r.caminho) { x.caminho = r.caminho; return; }
    }
  }
  const ICONE = { comando: 'terminal', editar: 'pencil', ler: 'file', procurar: 'search', internet: 'globe', ajudante: 'bot', pensar: 'lightbulb', pergunta: 'messages', outro: 'plug' };
  const tipoDe = (a) => (Object.hasOwn(ICONE, a.tipo) ? a.tipo : 'outro');
  const hora = (ms) => (ms ? new Date(ms).toLocaleString('pt-BR', Date.now() - ms < 64800_000 ? { hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
  const eFoto = (n) => /\.(png|jpe?g|gif|webp)$/i.test(n);

  function telaConversa(q) {
    const eu = vez, ia = Object.hasOwn(IAS, q.get('ia')) ? q.get('ia') : 'claude', d = q.get('p');
    let id = q.get('id'), versao = null, limite = 60, situacao = 'fechada', anexados = [], indo = null, mexeuModo = false;
    const rascunho = `vs-rascunho:${id || d + ia}`;
    const nomeIa = IAS[ia];
    pastaMd = d || '';
    const msgs = h('div', { class: 'vs-msgs' }), topo = h('div'), fim = h('div', { class: 'vs-msgs' });
    const corpo = rola(topo, msgs, fim);
    const nos = new Map(); // só troca na tela a mensagem que mudou
    const noFim = () => corpo.scrollHeight - corpo.scrollTop - corpo.clientHeight < 140;
    const descer = () => { corpo.scrollTop = corpo.scrollHeight; };

    const trabalhando = () => ['trabalhando', 'trabalhando_pc'].includes(situacao);
    const urlDe = (a, m, n) => `/vscode/arquivo?${new URLSearchParams(a.ref ? { ia, id, ref: a.ref } : { id, envio: m?.id, n })}`;
    const fotosDe = (l, m) => h('div', { class: `vs-galeria${l.length === 1 ? ' uma' : ''}` }, l.map((a, n) => { const url = a.url || urlDe(a, m, n); return h('button', { type: 'button', 'aria-label': 'Ver imagem', onclick: () => verFoto(url, a.nome || 'Imagem') }, h('img', { src: url, alt: '', loading: 'lazy', onerror: (e) => e.target.parentNode.replaceWith(h('span', { class: 'vs-sumiu' }, 'Imagem indisponível')) })); }));
    // O que há dentro de uma ação: comando com a saída, mudança colorida, raciocínio ou os dados.
    function dentro(a, inteira, semFotos) {
      const cortou = !inteira && [a.detalhe, a.saida].some((t) => t?.endsWith('… (cortado)'));
      const tudo = cortou && btn('Ver tudo', () => fazer(tudo, async () => {
        const x = await api('acaoInteira', { ia, id, acao: a.id });
        const cx = h('dialog', { class: 'vs-folha', 'aria-label': a.nome, onclose: () => cx.remove() }, h('header', { class: 'vs-topo' }, h('div', {}, h('h1', {}, a.nome), a.texto && h('small', {}, a.texto)), icBtn('x', 'Fechar', () => cx.close())), h('div', { class: 'vs-rola vs-inteira' }, dentro(x, true)));
        raiz.append(cx); cx.showModal();
      }), { cls: 'vs-tudo' });
      const t = tipoDe(a);
      return [t === 'pensar' ? h('div', { class: 'vs-ia vs-pensou' }, md(a.detalhe || ''))
        : t === 'comando' ? h('pre', { class: 'vs-pre vs-term' }, h('b', {}, '$ '), a.detalhe, a.saida && h('span', { class: a.erro ? 'ruim' : '' }, `\n${a.saida}`))
          : [a.detalhe && h('pre', { class: 'vs-pre' }, h('code', { class: t === 'editar' ? 'vs-diff' : '' }, t === 'editar' ? linhasDiff(a.detalhe) : a.detalhe)), a.saida && t !== 'editar' && h('pre', { class: 'vs-pre' }, a.saida), a.saida && t === 'editar' && a.erro && h('pre', { class: 'vs-pre' }, a.saida)],
      !semFotos && a.imagens?.length && fotosDe(a.imagens), tudo];
    }
    const conta = (a) => (a.mais || a.menos) && h('small', { class: 'vs-conta-linhas' }, a.mais ? h('i', { class: 'mais' }, `+${a.mais}`) : '', a.menos ? h('i', { class: 'menos' }, `−${a.menos}`) : '');
    // As imagens que a IA leu ficam à vista, fora do passo fechado.
    const vistas = (l) => l.length > 0 && h('div', { class: 'vs-vistas' }, fotosDe(l.slice(-6)), l.length > 6 && h('small', {}, `Mais ${l.length - 6} dentro dos passos`));
    const acao = (a, solta) => h('details', { class: `vs-acao t-${tipoDe(a)}${a.erro ? ' ruim' : ''}`, 'data-id': a.id }, h('summary', {}, h('i', { class: 'vs-tipo' }, ic(ICONE[tipoDe(a)])), h('span', {}, h('b', {}, a.pronta || !trabalhando() ? a.nome : a.fazendo.split(':')[0]), a.texto && ` ${a.texto}`), conta(a), a.imagens?.length && !solta && ic('image'), a.erro ? ic('triangle-alert') : !a.pronta && trabalhando() && h('i', { class: 'vs-ponto trabalhando' })), dentro(a, false, solta));
    const passo = (a) => [acao(a, true), vistas(a.imagens || [])].filter(Boolean);
    function grupo(m) {
      // Enquanto trabalha, os últimos passos ficam à vista; depois que termina, viram um cartão só.
      if (m.vivo) { const antes = m.grupo.slice(0, -4); return h('div', { class: 'vs-passos' }, antes.length ? h('details', { class: 'vs-mais', 'data-id': 'antes' }, h('summary', {}, ic('chevron-right'), antes.length === 1 ? 'Mais 1 passo antes' : `Mais ${antes.length} passos antes`), antes.map((a) => acao(a))) : '', m.grupo.slice(-4).map(passo)); }
      if (m.grupo.length === 1) return h('div', { class: 'vs-passos' }, passo(m.grupo[0]));
      const tipos = new Map(); for (const a of m.grupo) tipos.set(tipoDe(a), (tipos.get(tipoDe(a)) || 0) + 1);
      const erros = m.grupo.filter((a) => a.erro).length;
      const fotos = m.grupo.flatMap((a) => a.imagens || []);
      const cartao = h('details', { class: 'vs-grupo', 'data-id': m.id }, h('summary', {}, h('span', {}, `${m.grupo.length} passos`, erros ? h('small', {}, erros === 1 ? '1 erro' : `${erros} erros`) : ''), [...tipos].map(([t, n]) => h('i', { class: `vs-tipo t-${t}` }, ic(ICONE[t]), n > 1 && h('small', {}, String(n)))), ic('chevron-right')), m.grupo.map((a) => acao(a)));
      return fotos.length ? h('div', {}, cartao, vistas(fotos)) : cartao;
    }
    function anexo(m, a, n) {
      if (a.tam === null) return h('p', { class: 'vs-trilha' }, `${a.nome}: não está mais no computador.`);
      const url = urlDe(a, m, n), ext = a.nome.split('.').pop().toLowerCase();
      return h('div', { class: 'vs-anexo' }, eFoto(a.nome) ? h('button', { type: 'button', 'aria-label': `Ver ${a.nome}`, onclick: () => verFoto(url, a.nome) }, h('img', { src: url, alt: a.nome, loading: 'lazy' })) : previa(url, a.nome), h('div', {}, h('i', { class: 'vs-tipo t-ler' }, ic('file')), h('span', {}, h('b', {}, a.nome), h('small', {}, tamanho(a.tam))), ext === 'pdf' && h('a', { href: url, target: '_blank', rel: 'noopener' }, 'Abrir'), h('a', { href: `${url}&baixar=1`, download: a.nome, 'aria-label': `Baixar ${a.nome}` }, ic('download'))));
    }
    // Mensagem do dono: fotos e arquivos aparecem junto do texto.
    function minha(m) {
      const l = m.anexos || [], fotos = l.filter((a) => (a.url || eFoto(a.nome)) && a.tam !== null), outros = l.filter((a) => !fotos.includes(a));
      return [fotos.length ? fotosDe(fotos, m) : '', outros.map((a) => (a.ref ? anexo(m, a) : h('div', { class: 'vs-anexo' }, h('div', {}, h('i', { class: 'vs-tipo t-ler' }, ic('file')), h('span', {}, h('b', {}, a.nome), h('small', {}, tamanho(a.tam))))))),
        m.texto && h('div', { class: 'vs-balao' }, linhasTexto(m.texto)), !l.length && m.imagens ? h('small', {}, m.imagens === 1 ? '1 imagem' : `${m.imagens} imagens`) : ''];
    }
    const linhasTexto = (t) => t.split(/(https?:\/\/[^\s<>()]+)/).map((x, i) => (i % 2 ? h('a', { href: x, target: '_blank', rel: 'noopener noreferrer' }, x) : x));
    const autor = (em) => h('div', { class: `vs-autor ia-${ia}` }, h('img', { src: '/static/emblema.webp', alt: '', width: '18', height: '22' }), h('b', {}, nomeIa), h('small', {}, hora(em)));
    function tarefas(m) {
      const n = m.itens.filter((t) => t.estado === 'feita').length;
      return h('section', { class: 'vs-tarefas' }, h('div', {}, ic('list-checks'), h('b', {}, 'Tarefas'), h('small', {}, `${n} de ${m.itens.length}`)), h('progress', { max: String(m.itens.length || 1), value: String(n), 'aria-label': 'Tarefas feitas' }), h('ul', {}, m.itens.map((t) => h('li', { class: t.estado }, t.estado === 'feita' ? ic('circle-check') : h('i', { class: `vs-ponto${t.estado === 'fazendo' ? ' trabalhando' : ''}` }), h('span', {}, t.texto)))));
    }
    function miolo(m) {
      if (m.de === 'arquivo') return h('div', { class: 'vs-ia' }, m.texto && md(m.texto), m.arquivos.map((a, n) => anexo(m, a, n)));
      if (m.grupo) return grupo(m);
      if (m.de === 'tarefas') return tarefas(m);
      if (m.de === 'pergunta') return respondida(m);
      if (m.de === 'voce') return h('div', { class: 'vs-voce' }, minha(m), h('time', {}, hora(m.em)));
      if (m.de === 'aviso') return h('p', { class: 'vs-nota' }, m.texto);
      return h('div', { class: 'vs-ia' }, md(m.texto), m.copia && h('div', { class: 'vs-pos' }, copiar('Copiar resposta', () => m.texto)));
    }
    const bloco = (m) => (m.autor ? h('div', { class: 'vs-turno' }, autor(m.autor), miolo(m)) : miolo(m));
    const abertos = (e) => [e, ...e.querySelectorAll('details')].filter((x) => x.matches('details'));
    function pintar(r) {
      const colado = !versao || noFim();
      const itens = [];
      for (const m of r.mensagens) { const u = itens.at(-1); if (m.de === 'acao') { if (u?.grupo) u.grupo.push(m); else itens.push({ id: `g${m.id}`, grupo: [m] }); } else itens.push(m); }
      const usados = new Set(), ultima = itens.findLastIndex((m) => m.de === 'voce');
      if (['trabalhando', 'trabalhando_pc', 'esperando', 'esperando_pc'].includes(r.situacao)) itens.forEach((m, i) => { if (m.grupo && i > ultima) m.vivo = true; });
      const parado = !['trabalhando', 'trabalhando_pc'].includes(r.situacao);
      itens.forEach((m, i) => {
        const minhaVez = (x) => !x || x.de === 'voce';
        if (m.de !== 'voce' && m.de !== 'aviso' && minhaVez(itens[i - 1])) m.autor = m.em || m.grupo?.[0].em || 1;
        if (m.de === 'ia' && (i > ultima ? parado : true) && !itens.slice(i + 1, itens.findIndex((x, k) => k > i && x.de === 'voce') + 1 || undefined).some((x) => x.de === 'ia')) m.copia = true;
      });
      semAutor = !itens.length || itens.at(-1).de === 'voce';
      itens.forEach((m, i) => {
        const marca = JSON.stringify(m) + (m.grupo ? situacao : '');
        let n = nos.get(m.id);
        if (n?.marca !== marca) { const no = bloco(m); if (n) { const ab = new Set(abertos(n.no).filter((e) => e.open).map((e) => e.dataset.id)); abertos(no).forEach((e) => { if (ab.has(e.dataset.id)) e.open = true; }); } n?.no.remove(); n = { no, marca }; nos.set(m.id, n); }
        usados.add(m.id);
        if (msgs.children[i] !== n.no) msgs.insertBefore(n.no, msgs.children[i] || null);
      });
      for (const [k, n] of nos) if (!usados.has(k)) { n.no.remove(); nos.delete(k); }
      if (indo && r.mensagens.some((m) => m.de === 'voce' && m.em >= indo.em - 120000 && m.texto.trim() === indo.texto.trim())) indo = null;
      if (versao === null || r.temMais !== undefined) topo.replaceChildren(...(r.temMais ? [btn('Ver mensagens anteriores', () => { limite += 150; versao = null; ajustar = corpo.scrollHeight; girar(); })] : []));
      pintarFim(r);
      raiz.querySelector('.vs-topo h1').textContent = r.titulo;
      raiz.querySelector('.vs-topo small').textContent = [nomeIa, SIT[r.situacao]?.[1]].filter(Boolean).join(' · ');
      if (r.modo && !mexeuModo) modo.value = r.modo;
      if (ajustar) { corpo.scrollTop = corpo.scrollHeight - ajustar; ajustar = 0; } else if (colado) descer();
    }
    let ajustar = 0, marcaPedidos = '', semAutor = true;
    const parcial = h('div', { class: 'vs-ia' }), avisos = h('div'), pedidos = h('div', { class: 'vs-msgs' }), remoto = h('div', { class: 'vs-nota' });
    const agoraTexto = h('span'), agoraTempo = h('small'), pensando = h('div', { class: 'vs-agora', role: 'status' }, h('i', { class: 'vs-ponto trabalhando' }), agoraTexto, agoraTempo);
    let desde = 0;
    const relogio = () => { const s = Math.floor((Date.now() - desde) / 1000); agoraTempo.textContent = s < 3 ? '' : s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };
    const tique = setInterval(() => (eu === vez ? relogio() : clearInterval(tique)), 1000);
    const enviada = h('div', { class: 'vs-voce indo' });
    fim.append(enviada, parcial, avisos, pedidos, remoto);
    function pintarFim(r) {
      enviada.hidden = !indo; if (indo) enviada.replaceChildren(...minha(indo).flat(9).filter(Boolean), h('time', {}, 'enviando'));
      parcial.hidden = !r.parcial; if (r.parcial) parcial.replaceChildren(...(semAutor ? [autor(Date.now())] : []), ...md(r.parcial));
      const trab = ['trabalhando', 'trabalhando_pc'].includes(situacao);
      pensando.hidden = !trab;
      if (trab) { const a = r.agora || { texto: 'Pensando', ms: 0 }; agoraTexto.textContent = a.texto; desde = Date.now() - a.ms; relogio(); }
      const pode = ia === 'claude' && id && !r.remoto && r.agora !== undefined && !['trabalhando_pc', 'esperando_pc'].includes(situacao);
      const liga = pode && btn(r.remotoErro ? 'Tentar ligar de novo' : 'Ligar Remote Control', () => fazer(liga, () => api('remoto', { id, modo: modo.value })), { icone: 'plug' });
      remoto.hidden = !r.remoto && !r.remotoErro && !pode;
      remoto.replaceChildren(...(r.remoto ? [h('a', { href: r.remoto, target: '_blank', rel: 'noopener noreferrer' }, 'Remote Control ligado: abrir no Claude')] : r.remotoErro ? [h('span', {}, `O Remote Control não ficou ligado: ${r.remotoErro}`)] : []), ...(liga ? [liga] : []));
      avisos.replaceChildren(...(r.erro ? [aviso(r.erro)] : []), ...(r.limite && situacao === 'parada' ? [btn('Trocar de conta e continuar', () => irContas(ia), { icone: 'users', cls: 'forte' })] : []), ...(situacao === 'esperando_pc' ? [aviso('Esta conversa espera uma resposta sua no VS Code do computador. Responda por lá, ou pelo remoto do Claude.', false)] : []));
      avisos.hidden = !avisos.children.length;
      const mp = JSON.stringify(r.pedidos);
      const soltos = r.pedidos.filter((p) => !p.perguntas), comPergunta = r.pedidos.find((p) => p.perguntas);
      if (mp !== marcaPedidos) { marcaPedidos = mp; pedidos.replaceChildren(...soltos.map(pedido)); gaveta.replaceChildren(...(comPergunta ? [abrirGaveta(comPergunta)] : [])); }
      pedidos.hidden = !soltos.length;
      para.hidden = situacao !== 'trabalhando' && situacao !== 'esperando';
    }
    // ---- Perguntas da IA: gaveta que sobe de cima da caixa de mensagem, uma pergunta por aba ----
    const gaveta = h('div', { class: 'vs-gaveta-area' });
    let fechada = false; // o dono recolheu para ler a conversa
    function abrirGaveta(p) {
      const n = p.perguntas.length, esc = p.perguntas.map(() => new Set()), livres = p.perguntas.map(() => ''), outro = p.perguntas.map((g) => !g.options?.length);
      let i = 0;
      const valor = (k) => { const l = [...esc[k]], t = outro[k] ? livres[k].trim() : ''; return t ? [...l, t] : l; };
      const pronta = (k) => valor(k).length > 0, falta = () => p.perguntas.findIndex((g, k) => !pronta(k) && !g.opcional);
      const abas = h('div', { class: 'vs-g-abas', role: 'tablist', 'aria-label': 'Perguntas' }), corpoG = h('div', { class: 'vs-g-corpo' }), pe = h('div', { class: 'vs-dupla' }), erro = h('p', { class: 'vs-aviso erro', role: 'alert', hidden: true });
      const mudar = (k) => { i = k; pintarG(); corpoG.scrollTop = 0; };
      async function responder(x) {
        cx.querySelectorAll('button, textarea').forEach((b) => { b.disabled = true; });
        try { await api('responder', { ia, id, pedido: p.id, ...x }); cx.remove(); } catch (e) { cx.querySelectorAll('button, textarea').forEach((b) => { b.disabled = false; }); erro.hidden = false; erro.textContent = e.message; pintarPe(); }
      }
      function enviarTudo() {
        const respostas = {}, escolhas = p.perguntas.map((g, k) => { const l = valor(k); respostas[g.question] = l.join(', '); return l; });
        responder({ permitir: true, respostas, escolhas });
      }
      function pintarAbas() {
        abas.hidden = n < 2;
        abas.replaceChildren(...p.perguntas.map((g, k) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(k === i), class: pronta(k) ? 'feita' : '', onclick: () => mudar(k) }, pronta(k) ? ic('circle-check') : h('i', {}, String(k + 1)), h('span', {}, g.header || `Pergunta ${k + 1}`))));
        abas.children[i]?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
      }
      function pintarPe() {
        const ultima = falta() < 0 || i === n - 1, k = falta();
        const segue = ultima ? btn(n > 1 ? 'Enviar respostas' : 'Enviar resposta', () => (k >= 0 ? mudar(k) : enviarTudo()), { cls: 'forte', icone: 'arrow-up' }) : btn('Próxima', () => mudar(i + 1), { cls: 'forte' });
        segue.disabled = ultima ? k >= 0 && k === i : !pronta(i) && !p.perguntas[i].opcional;
        pe.replaceChildren(i ? btn('Voltar', () => mudar(i - 1)) : btn('Não responder', () => responder({ permitir: false, motivo: 'O dono preferiu não responder.' })), segue);
      }
      function pintarG() {
        const g = p.perguntas[i], varias = Boolean(g.multiSelect);
        const campoOutro = h('textarea', { class: 'vs-campo', rows: '2', placeholder: 'Escreva a sua resposta', 'aria-label': 'Sua resposta', oninput(e) { livres[i] = e.target.value; pintarAbas(); pintarPe(); } });
        campoOutro.value = livres[i];
        const linha = (marcada, rotulo, sobre, tocar, cls = '') => h('button', { type: 'button', class: `vs-g-op ${cls}`, role: varias ? 'checkbox' : 'radio', 'aria-checked': String(marcada), onclick: tocar }, h('i', { class: varias ? 'quadro' : '' }), h('span', {}, h('b', {}, rotulo), sobre));
        const ops = (g.options || []).map((o) => linha(esc[i].has(o.label), o.label, [o.description && h('small', {}, o.description), o.preview && h('pre', { class: 'vs-pre' }, o.preview)], () => {
          const k = i, tinha = esc[k].has(o.label);
          if (!varias) { esc[k].clear(); outro[k] = false; }
          tinha && varias ? esc[k].delete(o.label) : esc[k].add(o.label);
          pintarG();
          // Uma escolha só: passa sozinho para a próxima que falta.
          if (!varias && k < n - 1) setTimeout(() => { if (i === k && cx.isConnected) mudar(k + 1); }, 320);
        }));
        const livre = ops.length ? linha(outro[i], 'Outro', h('small', {}, 'Escrever com as minhas palavras'), () => { outro[i] = !outro[i] || !varias; if (!varias) esc[i].clear(); pintarG(); if (outro[i]) corpoG.querySelector('textarea').focus(); }, 'outro') : '';
        corpoG.replaceChildren(...[p.texto && h('p', { class: 'vs-g-nota' }, p.texto), h('h3', {}, g.question), (varias || g.opcional) && h('small', {}, [varias && 'Pode marcar mais de uma.', g.opcional && 'Esta é opcional.'].filter(Boolean).join(' ')), h('div', { role: varias ? 'group' : 'radiogroup', 'aria-label': g.question }, ops, livre), outro[i] && campoOutro].filter(Boolean));
        pintarAbas(); pintarPe();
      }
      const recolher = h('button', { type: 'button', class: 'vs-g-topo', onclick: () => { fechada = !fechada; cx.classList.toggle('fechada', fechada); recolher.setAttribute('aria-expanded', String(!fechada)); } }, h('img', { src: '/static/emblema.webp', alt: '', width: '18', height: '22' }), h('b', {}, n > 1 ? `${nomeIa} tem ${n} perguntas` : `${nomeIa} tem uma pergunta`), ic('chevron-right'));
      recolher.setAttribute('aria-expanded', String(!fechada));
      const cx = h('section', { class: `vs-gaveta${fechada ? ' fechada' : ''}`, 'aria-label': `Perguntas do ${nomeIa}` }, recolher, h('div', { class: 'vs-g-dentro' }, abas, corpoG, erro, pe));
      pintarG();
      return cx;
    }
    // Depois de respondida: a pergunta apagada em cima e a resposta em destaque embaixo.
    const respondida = (m) => h('section', { class: `vs-resp${m.recusada ? ' recusada' : ''}` }, h('header', {}, ic(m.recusada ? 'x' : 'circle-check'), h('b', {}, m.recusada ? 'Você preferiu não responder' : m.itens.length > 1 ? 'Suas respostas' : 'Sua resposta'), h('time', {}, hora(m.em))),
      m.itens.map((x) => h('div', { class: 'vs-r-item' }, x.tema && h('small', { class: 'vs-r-tema' }, x.tema), h('p', {}, x.pergunta),
        !m.recusada && [x.escolhidas.map((t) => h('div', { class: 'vs-r-sua' }, ic('circle-check'), h('span', {}, h('small', {}, 'Você escolheu'), h('b', {}, t)))),
          x.livre && h('div', { class: 'vs-r-sua livre' }, ic('pencil'), h('span', {}, h('small', {}, 'Você escreveu'), h('b', {}, x.livre))),
          !x.escolhidas.length && !x.livre && h('div', { class: 'vs-r-sua vazia' }, 'Sem resposta')],
        x.outras.length > 0 && h('details', { 'data-id': `${m.id}:${x.pergunta.slice(0, 20)}` }, h('summary', {}, x.outras.length === 1 ? 'Ver a outra opção' : `Ver as outras ${x.outras.length} opções`), h('ul', {}, x.outras.map((t) => h('li', {}, t)))))));
    function pedido(p) {
      const cx = h('section', { class: 'vs-pedido' });
      const responder = async (x) => { cx.querySelectorAll('button').forEach((b) => { b.disabled = true; }); try { await api('responder', { ia, id, pedido: p.id, ...x }); cx.remove(); } catch (e) { alert(e.message); cx.querySelectorAll('button').forEach((b) => { b.disabled = false; }); } };
      cx.append(h('h2', {}, p.plano ? 'O plano ficou pronto' : `Pode fazer? ${p.nome}`), p.texto && !p.plano ? h('p', {}, p.texto) : '', /^https:\/\//.test(p.link || '') && h('a', { class: 'vs-btn', href: p.link, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir a página'), p.plano ? h('div', { class: 'vs-ia' }, md(p.detalhe)) : p.detalhe && h('pre', { class: 'vs-pre' }, h('code', { class: 'vs-diff' }, /^[+-] /m.test(p.detalhe) ? linhasDiff(p.detalhe) : p.detalhe)),
        h('div', { class: 'vs-dupla' }, btn('Não', () => responder({ permitir: false })), btn(p.plano ? 'Pode fazer' : 'Permitir', () => responder({ permitir: true }), { cls: 'forte' })), p.sempre && !p.plano && btn('Permitir e não perguntar mais nesta conversa', () => responder({ permitir: true, sempre: true })));
      return cx;
    }

    // Um pedido por vez ao computador; ele segura a resposta até ter novidade.
    let girando = 0;
    async function girar() {
      const g = ++girando;
      let falhas = 0;
      while (eu === vez && g === girando && id) {
        if (document.hidden) { await dormir(700); continue; }
        try {
          const r = await api('conversa', { ia, id, versao, limite });
          if (eu !== vez || g !== girando) return;
          if (falhas) { falhas = 0; avisos.replaceChildren(); }
          if (r.seguiu && r.seguiu !== id) { seguir(r.seguiu); return; } // continuou numa cópia, na conta nova
          if (!r.igual) { situacao = r.situacao; pintar(r); versao = r.versao; }
          await dormir(150);
        } catch (e) {
          if (eu !== vez || g !== girando) return;
          if (++falhas > 1 || !versao) { avisos.hidden = false; avisos.replaceChildren(aviso(e.message)); if (!versao) msgs.querySelector('.vs-vazio')?.remove(); versao = null; }
          await dormir(Math.min(15000, 1500 * falhas));
        }
      }
    }

    const campo = h('textarea', { rows: '1', placeholder: `Escreva para o ${nomeIa}`, 'aria-label': 'Mensagem', oninput() { crescer(); guardar(rascunho, campo.value); } });
    const crescer = () => { campo.style.height = 'auto'; campo.style.height = `${campo.scrollHeight + 2}px`; };
    const modo = h('select', { 'aria-label': 'Quanta liberdade', onchange() { mexeuModo = true; guardar('vs-modo', modo.value); } }, MODOS.map(([v, n]) => h('option', { value: v }, n)));
    modo.value = pegar('vs-modo') || 'auto'; if (!modo.value) modo.value = 'auto';
    const kModelo = ia === 'claude' ? 'vs-modelo' : `vs-modelo-${ia}`, kEsforco = `vs-esforco-${ia}`;
    let modelo = pegar(kModelo), esforco = ia === 'codex' ? pegar(kEsforco) : '';
    const mic = microfone(campo, () => { crescer(); guardar(rascunho, campo.value); campo.scrollTop = campo.scrollHeight; });
    const cxFotos = h('div', { class: 'vs-fotos' });
    const pintarFotos = () => cxFotos.replaceChildren(...anexados.map((x) => h('button', { type: 'button', class: `${x.url ? '' : 'arq'}${x.erro ? ' ruim' : ''}`, 'aria-label': `Tirar ${x.nome}`, onclick: () => { x.fora = true; anexados = anexados.filter((y) => y !== x); pintarFotos(); } }, x.url ? h('img', { src: x.url, alt: '' }) : [ic('file'), h('span', {}, h('b', {}, x.nome), h('small', {}, x.erro ? 'Não subiu' : x.caminho || x.dados ? tamanho(x.tam) : `${Math.round(x.pct * 100)}%`)), h('i', { class: 'vs-sobe', style: `width:${x.caminho ? 0 : x.pct * 100}%` })], ic('x'))));
    // Foto vai dentro da mensagem, já reduzida; o resto (e foto que o aparelho não abre) sobe como arquivo.
    function anexar(lista) {
      for (const f of [...lista]) {
        if (anexados.length >= 20) { alert('Cabem 20 arquivos por mensagem.'); break; }
        const x = { nome: f.name || 'arquivo', tam: f.size, pct: 0 };
        const foto = /^image\//.test(f.type) && !/svg|gif/.test(f.type) && anexados.filter((y) => y.foto).length < 6;
        x.foto = foto; anexados.push(x);
        x.pronto = (async () => {
          if (foto) { try { Object.assign(x, await reduzir(f)); return; } catch { x.foto = false; } }
          if (f.size > 300 * 1024 * 1024) throw new Error(`${x.nome} passa de 300 MB.`);
          await subir(x, f, pintarFotos);
        })().catch((e) => { x.erro = e.message; }).finally(pintarFotos);
      }
      pintarFotos();
    }
    campo.addEventListener('paste', (e) => { if (e.clipboardData?.files.length) { e.preventDefault(); anexar(e.clipboardData.files); } });
    const arquivo = h('input', { type: 'file', multiple: true, hidden: true, onchange() { anexar(arquivo.files); arquivo.value = ''; } });
    const para = icBtn('square', 'Parar', () => fazer(para, () => api('parar', { ia, id })), 'vs-para vs-manda');
    para.hidden = true;
    const manda = icBtn('arrow-up', 'Enviar', () => fazer(manda, () => enviar()), 'vs-manda');
    function seguir(novo) {
      if (novo === id) return;
      history.replaceState(null, '', `#/c?${new URLSearchParams({ ia, id: novo, p: d })}`);
      if (id) { nos.clear(); msgs.replaceChildren(); }
      id = novo; versao = null; msgs.querySelector('.vs-vazio')?.remove(); girar();
    }
    let tentativa = null; // a mesma mensagem mandada de novo leva a mesma chave, e o computador não faz duas vezes
    async function enviar(extra = {}) {
      if (!extra.texto && !await calar.terminar()) return; // a fala ainda gravando entra na mensagem
      const vao = extra.texto ? [] : anexados;
      await Promise.all(vao.map((x) => x.pronto)); // espera terminar de subir
      const ruim = vao.find((x) => x.erro);
      if (ruim) throw new Error(`${ruim.nome} não subiu: ${ruim.erro}\n\nToque nele para tirar e anexe de novo.`);
      const texto = extra.texto ?? campo.value, imagens = vao.filter((x) => x.dados).map(({ tipo, dados }) => ({ tipo, dados })), arquivos = vao.filter((x) => x.caminho).map((x) => x.caminho);
      if (!texto.trim() && !vao.length) return campo.focus();
      const marca = `${id}|${texto}|${imagens.length}|${arquivos.join('|')}`;
      if (tentativa?.marca !== marca) tentativa = { marca, chave: sorteio() };
      const r = await api('enviar', { ia, id: id || undefined, projeto: d, texto, imagens, arquivos, modo: modo.value, modelo, ...(esforco && { esforco }), chave: tentativa.chave, ...extra });
      if (r.precisa === 'parar') { if (confirm('Esta conversa está trabalhando agora no VS Code do computador.\n\nQuer parar o que ela faz lá e continuar por aqui? O comando que estiver rodando é interrompido.\n\nPara deixar terminar, toque em Cancelar e mande depois.')) await enviar({ ...extra, pararLa: true }); return; }
      if (r.precisa === 'assumir') { if (confirm('Esta conversa também está aberta no VS Code do computador.\n\nAo continuar por aqui, ela fecha lá, para não ficar em dois lugares. No computador, abra de novo pelo histórico.')) await enviar({ ...extra, assumir: true }); return; }
      tentativa = null;
      if (!extra.texto) { campo.value = ''; crescer(); guardar(rascunho, ''); anexados = []; pintarFotos(); }
      indo = { texto, em: Date.now(), anexos: vao.map((x) => ({ nome: x.nome, tam: x.tam, url: x.url })) };
      seguir(r.id);
      situacao = 'trabalhando'; pintarFim({ pedidos: [], parcial: '', erro: '' }); marcaPedidos = ''; fechada = false;
      descer();
    }

    // ---- Ajustes do Codex e do Antigravity: modelo, comandos, habilidades e conectores que o CLI oferece ----
    function abrirFerramentas() {
      calar.terminar();
      const corpoA = h('div', { class: 'vs-rola' }), nome = h('h1'), volta = icBtn('arrow-left', 'Voltar', () => inicio());
      const cx = h('dialog', { class: 'vs-folha', 'aria-label': `Ajustes do ${nomeIa}`, onclose: () => cx.remove(), onclick: (e) => { if (e.target === cx) cx.close(); } }, h('header', { class: 'vs-topo' }, volta, h('div', {}, nome), icBtn('x', 'Fechar', () => cx.close())), corpoA);
      raiz.append(cx); cx.showModal();
      const linha = (t, sub, fn, icone = 'chevron-right') => h('button', { type: 'button', class: 'vs-item', onclick: fn }, h('span', {}, h('b', {}, t), sub && h('small', { class: 'solto' }, sub)), icone && ic(icone));
      const pagina = (t, ...f) => { nome.textContent = t; volta.hidden = false; corpoA.replaceChildren(...f); corpoA.scrollTop = 0; };
      const escolher = (t, ops, atual, fn) => pagina(t, h('div', { class: 'vs-lista' }, ops.map(([v, n]) => linha(n, '', () => { fn(v); inicio(); }, v === atual ? 'circle-check' : ''))));
      const comandos = (l) => {
        const onde = h('div'), busca = h('input', { class: 'vs-campo', type: 'search', placeholder: 'Procurar', 'aria-label': 'Procurar comando ou habilidade', oninput: () => pinta() });
        const pinta = () => { const q = busca.value.trim().toLowerCase(), a = l.filter((c) => `${c.nome} ${c.sobre}`.toLowerCase().includes(q)); onde.replaceChildren(a.length ? h('div', { class: 'vs-lista' }, a.map((c) => linha(c.nome, c.sobre, () => { campo.value = `${c.usar} ${campo.value}`; guardar(rascunho, campo.value); cx.close(); crescer(); campo.focus(); }))) : h('p', { class: 'vs-vazio' }, 'Nada com esse nome.')); };
        pinta();
        pagina('Comandos e habilidades', h('p', { class: 'vs-trilha' }, 'Toque para pôr no campo de mensagem. Só vai quando você enviar.'), busca, onde);
      };
      let dados = null;
      function inicio() {
        nome.textContent = `Ajustes do ${nomeIa}`; volta.hidden = true;
        const onde = h('div', { class: 'vs-cont' });
        corpoA.replaceChildren(onde, h('div', { class: 'vs-lista' },
          ia === 'codex' && id && linha('Resumir para liberar espaço', 'Encurta a conversa longa sem perder o assunto', (e) => fazer(e.currentTarget, async () => { await api('compactar', { id }); cx.close(); })),
          linha('Trocar de conta', '', () => irContas(ia)), linha('Começar conversa nova', 'Neste mesmo projeto', () => ir('c', { ia, p: d }))));
        carregar(onde, async () => {
          dados ||= await api('ferramentas', { ia, projeto: d });
          const m = dados.modelos.find((x) => x.valor === modelo), base = m || dados.modelos.find((x) => x.padrao);
          return h('div', { class: 'vs-lista' },
            linha('Modelo', m?.nome || `Padrão${base ? `: ${base.nome}` : ''}`, () => escolher('Modelo', [['', 'Padrão'], ...dados.modelos.map((x) => [x.valor, x.nome])], modelo, (v) => { modelo = v; guardar(kModelo, v); esforco = ''; guardar(kEsforco, ''); })),
            base?.esforcos.length > 0 && linha('Esforço', ESFORCO[esforco] || 'Padrão do modelo', () => escolher('Esforço', [['', 'Padrão do modelo'], ...base.esforcos.map((x) => [x, ESFORCO[x] || x])], esforco, (v) => { esforco = v; guardar(kEsforco, v); })),
            linha('Comandos e habilidades', `${dados.comandos.length} disponíveis`, () => comandos(dados.comandos)),
            dados.conectores && linha('Conectores (MCP)', `${dados.conectores.filter((x) => x.sobre === 'Ligado').length} ligados`, () => pagina('Conectores (MCP)', dados.conectores.length ? h('div', { class: 'vs-lista' }, dados.conectores.map((x) => h('div', { class: 'vs-item' }, h('span', {}, h('b', {}, x.nome), h('small', { class: 'solto' }, x.sobre))))) : h('p', { class: 'vs-vazio' }, 'Nenhum conector.'))));
        });
      }
      inicio();
    }

    // ---- Ajustes: o menu "/" do VS Code em botões ----
    function abrirAjustes() {
      calar.terminar();
      const corpoA = h('div', { class: 'vs-rola' }), nome = h('h1'), volta = icBtn('arrow-left', 'Voltar', () => inicio());
      const cx = h('dialog', { class: 'vs-folha', 'aria-label': 'Ajustes do Claude', onclose: () => cx.remove(), onclick: (e) => { if (e.target === cx) cx.close(); } }, h('header', { class: 'vs-topo' }, volta, h('div', {}, nome), icBtn('x', 'Fechar', () => cx.close())), corpoA);
      raiz.append(cx); cx.showModal();
      const base = () => ({ id: id || undefined, projeto: d, modo: modo.value, modelo });
      const ler = async (parte) => { const r = await api('ajustes', { ...base(), parte }); if (eu === vez) seguir(r.id); return r.dados; };
      const mudar = (o, valor) => api('ajustar', { ...base(), o, valor });
      const linha = (t, sub, fn, { icone = 'chevron-right', ...p } = {}) => h('button', { type: 'button', class: 'vs-item', onclick: fn, ...p }, h('span', {}, h('b', {}, t), sub && h('small', { class: 'solto' }, sub)), icone && ic(icone));
      const pagina = (t, fn) => { nome.textContent = t; volta.hidden = false; const onde = h('div', { class: 'vs-cont' }); corpoA.replaceChildren(onde); corpoA.scrollTop = 0; carregar(onde, fn); };
      const lista = (itens, vazio) => (itens.length ? h('div', { class: 'vs-lista' }, itens) : h('p', { class: 'vs-vazio' }, vazio));
      const escolha = (titulo, ops, atual, fn) => pagina(titulo, async () => lista(ops.map(([v, n, s]) => linha(n, s, (e) => fazer(e.currentTarget, async () => { await fn(v); geral = null; inicio(); }), { icone: v === atual ? 'circle-check' : '', 'aria-pressed': String(v === atual) })), 'Nada para escolher.'));
      const texto = (x) => h('div', { class: 'vs-item' }, h('span', {}, h('b', {}, x.nome), x.sobre && h('small', { class: 'solto' }, x.sobre)));
      const mandar = (t) => { cx.close(); enviar({ texto: t }).catch((e) => alert(e.message)); };
      const barra = (n, p, sub) => h('div', { class: 'vs-medida' }, h('b', {}, n), h('span', {}, `${Math.round(p)}%`), h('progress', { max: '100', value: String(p), 'aria-label': n }), sub && h('small', {}, sub));
      const LIM = { session: 'Uso das últimas 5 horas', weekly_all: 'Uso da semana' };

      const paginas = {
        comandos: () => pagina('Comandos', async () => {
          const l = await ler('comandos'), onde = h('div');
          const pinta = () => onde.replaceChildren(lista(l.filter((c) => `${c.nome} ${c.sobre}`.toLowerCase().includes(b.value.trim().toLowerCase())).map((c) => linha(`/${c.nome}`, c.sobre, () => { campo.value = `/${c.nome} `; cx.close(); crescer(); campo.focus(); })), 'Nenhum comando com esse nome.'));
          const b = h('input', { class: 'vs-campo', type: 'search', placeholder: 'Procurar comando', 'aria-label': 'Procurar comando', oninput: pinta });
          pinta();
          return [h('p', { class: 'vs-trilha' }, 'Toque para pôr no campo de mensagem. Só vai quando você enviar.'), b, onde];
        }),
        mcp: () => pagina('Conectores (MCP)', async () => lista((await ler('mcp')).map((m) => h('div', { class: 'vs-item' }, h('span', {}, h('b', {}, m.nome), h('small', { class: 'solto' }, [MCP[m.estado] || m.estado, m.ferramentas && `${m.ferramentas} ferramentas`, m.erro].filter(Boolean).join(' · '))),
          m.estado === 'failed' && btnMini('Religar', () => mudar('mcpReligar', m.nome), paginas.mcp), btnMini(m.estado === 'disabled' ? 'Ligar' : 'Desligar', () => mudar('mcp', { nome: m.nome, ligar: m.estado === 'disabled' }), paginas.mcp))), 'Nenhum conector.')),
        memoria: () => pagina('Memória e instruções', async () => lista((await ler('memoria')).map((m) => linha(m.nome, m.sobre, () => ir('arquivo', { d: m.pasta, rel: m.nome }))), 'Nenhum arquivo de instruções ainda. O comando /init cria um para este projeto.')),
        habilidades: () => pagina('Habilidades', async () => lista((await ler('habilidades')).map((x) => texto({ nome: x.nome, sobre: `${x.ligada ? '' : 'Desligada. '}${x.sobre}` })), 'Nenhuma habilidade.')),
        ajudantes: () => pagina('Ajudantes', async () => lista((await ler('ajudantes')).map(texto), 'Nenhum ajudante.')),
        ganchos: () => pagina('Ganchos (hooks)', async () => lista((await ler('ganchos')).map(texto), 'Nenhum gancho.')),
        regras: () => pagina('Regras de permissão', async () => lista((await ler('regras')).map((r) => texto({ nome: r.nome, sobre: { allow: 'Permitido', deny: 'Proibido', ask: 'Pergunta antes' }[r.sobre] || r.sobre })), 'Nenhuma regra guardada. Valem os modos do botão ao lado do campo de mensagem.')),
        voltar: () => pagina('Voltar os arquivos', async () => {
          const l = (await api('conversa', { ia, id, limite: 200 })).mensagens.filter((m) => m.de === 'voce' && m.texto).reverse().slice(0, 30);
          return [h('p', { class: 'vs-trilha' }, 'Escolha a mensagem. Os arquivos que o Claude mudou voltam a ser como eram antes dela. A conversa continua igual. O que ele mudou por comando de terminal não volta por aqui: veja em Mudanças.'), lista(l.map((m) => linha(m.texto.slice(0, 140), ha(m.em), (e) => fazer(e.currentTarget, async () => {
            const { arquivos: a } = await mudar('voltarArquivos', { mensagem: m.id });
            if (!a.length) return alert('Não há arquivo para voltar desde essa mensagem. Se o Claude mudou algo por comando de terminal, veja em Mudanças.');
            if (!confirm(`Voltar ${a.length === 1 ? '1 arquivo' : `${a.length} arquivos`} para antes dessa mensagem?\n\n${a.slice(0, 12).map(nomeDe).join('\n')}${a.length > 12 ? '\n…' : ''}\n\nO que foi mudado depois se perde.`)) return;
            await mudar('voltarArquivos', { mensagem: m.id, certo: true }); cx.close(); alert('Pronto, os arquivos voltaram.');
          }))), 'Nenhuma mensagem ainda.')];
        }),
      };
      const btnMini = (t, fn, depois) => h('button', { type: 'button', class: 'vs-mini', onclick: (e) => fazer(e.currentTarget, async () => { await fn(); depois(); }) }, t);

      let geral = null, uso = null;
      function inicio() {
        nome.textContent = 'Ajustes do Claude'; volta.hidden = true;
        const dados = h('div', { class: 'vs-cont' });
        const tem = Boolean(id);
        corpoA.replaceChildren(dados,
          h('h2', {}, 'Conversa'),
          h('div', { class: 'vs-lista' },
            tem && linha('Resumir para liberar espaço', 'Comando /compact', () => mandar('/compact')),
            tem && linha('Mudar o nome', '', (e) => { const t = prompt('Novo nome da conversa', raiz.querySelector('.vs-topo h1').textContent); if (t) fazer(e.currentTarget, async () => { await mudar('titulo', t); cx.close(); }); }),
            tem && linha('Voltar os arquivos', 'Desfaz o que o Claude mudou', paginas.voltar),
            linha('Começar conversa nova', 'Neste mesmo projeto', () => ir('c', { ia, p: d })),
            linha('Comandos', 'Tudo que começa com /', paginas.comandos)),
          h('h2', {}, 'Claude Code'),
          h('div', { class: 'vs-lista' },
            linha('Trocar de conta', geral?.conta || '', () => irContas('claude')),
            linha('Conectores (MCP)', 'Ver, ligar e desligar', paginas.mcp),
            linha('Memória e instruções', 'Ler e editar o CLAUDE.md', paginas.memoria),
            linha('Habilidades', '', paginas.habilidades), linha('Ajudantes', '', paginas.ajudantes), linha('Ganchos (hooks)', '', paginas.ganchos), linha('Regras de permissão', '', paginas.regras)));
        carregar(dados, async () => {
          if (!geral) { dados.firstChild.textContent = 'Perguntando ao Claude…'; await ler('abrir'); geral = await ler('geral'); }
          const g = geral, m = g.modelos.find((x) => x.valor === modelo);
          const medeEspaco = h('div', {}, h('p', { class: 'vs-medida' }, 'Vendo o espaço da conversa…'));
          ler('contexto').then((c) => medeEspaco.replaceChildren(barra('Espaço da conversa', c.porcento, `${mil(c.usado)} de ${mil(c.total)} tokens`)), () => medeEspaco.remove());
          const medeUso = h('div');
          const pintaUso = () => medeUso.replaceChildren(...uso.limites.map((l) => barra(LIM[l.tipo] || `Uso da semana${l.de ? `, ${l.de}` : ''}`, l.porcento, l.volta && `Zera ${new Date(l.volta).toLocaleString('pt-BR', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`)));
          if (uso) pintaUso(); else { medeUso.append(h('p', { class: 'vs-medida' }, 'Vendo o uso da conta…')); ler('uso').then((u) => { uso = u; pintaUso(); }, () => medeUso.replaceChildren(h('p', { class: 'vs-medida' }, 'Não consegui ver o uso da conta agora.'))); }
          const rc = h('button', { type: 'button', class: 'vs-item vs-chave', role: 'switch', 'aria-checked': String(Boolean(g.remoto)), onclick: () => fazer(rc, async () => {
            await api('remoto', { ...base(), ligar: !g.remoto });
            for (let i = 0; i < 20; i++) { await dormir(500); g.remoto = ''; const r = await ler('geral'); Object.assign(g, r); if (rc.getAttribute('aria-checked') === 'true' || g.remoto || g.remotoErro) break; }
            inicio();
          }) }, h('span', {}, h('b', {}, 'Remote Control'), h('small', { class: 'solto' }, g.remoto ? 'Ligado: a conversa aparece no app do Claude' : g.remotoErro ? `Não ligou: ${g.remotoErro}` : 'Desligado')), h('i'));
          return [h('div', { class: 'vs-lista' }, rc,
            linha('Modelo', m?.nome || modelo || 'Padrão', () => escolha('Modelo', g.modelos.map((x) => [x.valor, x.nome, x.sobre]), modelo, async (v) => { await mudar('modelo', v); modelo = v; guardar('vs-modelo', v); })),
            linha('Esforço', ESFORCO[g.esforco] || 'Padrão do modelo', () => escolha('Esforço', (m?.esforcos.length ? m.esforcos : Object.keys(ESFORCO)).map((x) => [x, ESFORCO[x] || x, { low: 'Mais rápido, gasta menos', max: 'Pensa mais, gasta mais' }[x]]), g.esforco, (v) => mudar('esforco', v))),
            linha('Jeito de responder', ESTILO[g.estilo] || g.estilo, () => escolha('Jeito de responder', g.estilos.map((x) => [x, ESTILO[x] || x]), g.estilo, (v) => mudar('estilo', v)))),
          h('div', { class: 'vs-lista' }, medeEspaco, medeUso)];
        });
      }
      inicio();
    }
    const pe = h('div', { class: 'vs-escreve vs-chat' }, gaveta, pensando, h('div', { class: 'vs-caixa' }, cxFotos, campo, h('div', { class: 'vs-barra' }, icBtn('paperclip', 'Anexar fotos e arquivos', () => arquivo.click()), icBtn('sliders', `Ajustes do ${nomeIa}`, ia === 'claude' ? abrirAjustes : abrirFerramentas), modo, h('span', { class: 'espaco' }), mic, para, manda)), arquivo);
    tela({ titulo: id ? 'Conversa' : `Nova conversa`, sub: nomeIa, acoes: [icBtn('users', `Contas do ${nomeIa}`, () => irContas(ia))], corpo, pe, volta: () => ir('p', { d }) });
    campo.value = pegar(rascunho); crescer();
    pintarFim({ pedidos: [], parcial: '', erro: '' });
    if (id) { msgs.append(carregando()); const v = msgs.firstChild; girar(); const t = setInterval(() => { if (versao || eu !== vez) { v.remove(); clearInterval(t); } }, 100); } else msgs.append(h('div', { class: 'vs-vazio vs-oi' }, h('img', { src: '/static/mascote.webp', alt: '', height: '120' }), h('b', {}, 'O que vamos fazer?'), h('p', {}, `O ${nomeIa} vai trabalhar na pasta ${nomeDe(d)} do seu computador.`)));
  }

  // ---- Arquivos ----
  function arquivos(corpo, d, q) {
    const rel = q.get('rel') || '', onde = h('div'), achados = h('div');
    const abrir = (r, pasta) => (pasta ? ir('p', { d, a: 'arquivos', rel: r }) : ir('arquivo', { d, rel: r }));
    const item = (icone, nome, sub, fn) => h('button', { type: 'button', class: 'vs-item', onclick: fn }, ic(icone), h('span', {}, h('b', {}, nome), sub && h('small', {}, sub)));
    const campo = h('input', { class: 'vs-campo', type: 'search', enterkeyhint: 'search', placeholder: 'Procurar no projeto', 'aria-label': 'Procurar no projeto' });
    const f = h('form', { onsubmit(e) { e.preventDefault(); campo.blur(); onde.hidden = true; carregar(achados, async () => {
      const r = await api('buscar', { projeto: d, texto: campo.value });
      return [btn('Limpar busca', () => { achados.replaceChildren(); campo.value = ''; onde.hidden = false; }), r.nomes.length + r.linhas.length ? '' : h('p', { class: 'vs-vazio' }, 'Não achei nada.'), r.nomes.length && h('h2', {}, 'Arquivos'), r.nomes.length && h('div', { class: 'vs-lista' }, r.nomes.map((n) => item('file', nomeDe(n), n, () => abrir(n)))), r.linhas.length && h('h2', {}, 'Dentro dos arquivos'), r.linhas.length && h('div', { class: 'vs-lista' }, r.linhas.map((l) => item('search', l.texto, `${l.rel}, linha ${l.linha}`, () => abrir(l.rel))))];
    }); } }, campo);
    corpo.append(f, achados, onde);
    carregar(onde, async () => {
      const l = await api('arquivos', { projeto: d, rel });
      const acima = rel.split('/').slice(0, -1).join('/');
      return [rel && h('p', { class: 'vs-trilha', style: 'margin-bottom:10px' }, rel), h('div', { class: 'vs-lista' }, rel && item('arrow-left', 'Pasta de cima', '', () => abrir(acima, true)), l.map((x) => item(x.pasta ? 'folder' : 'file', x.nome, '', () => abrir(rel ? `${rel}/${x.nome}` : x.nome, x.pasta))))];
    });
  }
  function telaArquivo(q) {
    const d = q.get('d'), rel = q.get('rel'), corpo = rola();
    let mudou = false;
    const volta = () => { if (!mudou || confirm('Sair sem salvar o que você mudou?')) { mudou = false; history.length > 1 ? history.back() : ir('p', { d, a: 'arquivos' }); } };
    const noPc = icBtn('monitor', 'Abrir no VS Code do computador', () => fazer(noPc, async () => { await api('abrirVscode', { caminho: d, arquivo: rel }); alert('Abri este arquivo no VS Code do computador.'); }));
    tela({ titulo: nomeDe(rel), sub: rel, acoes: [icBtn('download', 'Baixar ou enviar', () => ir('levar', { c: `${d}\\${rel.replace(/\//g, '\\')}`, de: location.hash })), noPc], corpo, volta });
    carregar(corpo, async () => {
      const r = await api('lerArquivo', { projeto: d, rel });
      if (r.imagem) return h('img', { class: 'vs-img', src: r.imagem, alt: nomeDe(rel) });
      if (r.binario) return h('p', { class: 'vs-vazio' }, 'Este arquivo não é de texto. Toque na seta lá em cima para baixar ou enviar.');
      const ed = h('textarea', { class: 'vs-editor', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', 'aria-label': `Conteúdo de ${nomeDe(rel)}`, oninput() { mudou = true; salvar.disabled = false; } });
      ed.value = r.texto;
      let marca = r.marca;
      const salvar = btn('Salvar no computador', () => fazer(salvar, async () => { marca = (await api('salvarArquivo', { projeto: d, rel, texto: ed.value, marca })).marca; mudou = false; }).then(() => { salvar.disabled = !mudou; }), { cls: 'forte', disabled: true });
      return [ed, salvar];
    });
  }

  // ---- Arquivos do computador: qualquer disco ou pasta, para baixar no celular ou mandar pelo WhatsApp ----
  function telaDisco(q) {
    const c = q.get('c') || '', onde = h('div', { class: 'vs-cont' }), corpo = rola(onde);
    let acima = '';
    tela({ titulo: c ? nomeDe(c) : 'Arquivos do computador', sub: c || 'Escolha onde procurar', acoes: [c && icBtn('hard-drive', 'Discos do computador', () => ir('disco'))], corpo, volta: () => (c ? ir('disco', acima ? { c: acima } : {}) : ir('')) });
    const item = (icone, x, sub, fn) => h('button', { type: 'button', class: 'vs-item', onclick: fn }, ic(icone), h('span', {}, h('b', {}, x.nome), sub && h('small', {}, sub)), ic('chevron-right'));
    const abrir = (x) => ir('disco', { c: x.caminho });
    carregar(onde, async () => {
      const r = await api('disco', { caminho: c });
      if (!r.caminho) return [r.atalhos.length && h('h2', {}, 'Mais usadas'), r.atalhos.length && h('div', { class: 'vs-lista' }, r.atalhos.map((x) => item('folder', x, '', () => abrir(x)))), h('h2', {}, 'Discos'), h('div', { class: 'vs-lista' }, r.discos.map((x) => item('hard-drive', x, '', () => abrir(x))))];
      acima = r.acima;
      const lista = h('div', { class: 'vs-lista' }), resto = h('div');
      let novos = pegar('vs-ordem') === 'novos', max = 200;
      const pintar = () => {
        const t = busca.value.trim().toLowerCase();
        const v = r.itens.filter((x) => x.nome.toLowerCase().includes(t));
        if (novos) v.sort((a, b) => b.em - a.em);
        lista.replaceChildren(...v.slice(0, max).map((x) => (x.pasta ? item('folder', x, '', () => abrir(x)) : item(/\.(png|jpe?g|gif|webp|heic|bmp|svg)$/i.test(x.nome) ? 'image' : 'file', x, `${tamanho(x.tam)} · ${ha(x.em)}`, () => ir('levar', { c: x.caminho })))));
        if (!v.length) lista.append(h('p', { class: 'vs-vazio' }, t ? 'Nada com esse nome nesta pasta.' : 'Esta pasta está vazia.'));
        resto.replaceChildren(...(v.length > max ? [btn(`Mostrar mais (${v.length - max})`, () => { max += 400; pintar(); })] : []));
        ordem.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(novos === Boolean(i))));
      };
      const busca = h('input', { class: 'vs-campo', type: 'search', placeholder: 'Procurar nesta pasta', 'aria-label': 'Procurar nesta pasta', oninput() { max = 200; pintar(); } });
      const trocar = (n) => () => { novos = n; guardar('vs-ordem', n ? 'novos' : ''); pintar(); };
      const ordem = h('div', { class: 'vs-escolhe' }, h('button', { type: 'button', onclick: trocar(false) }, 'Por nome'), h('button', { type: 'button', onclick: trocar(true) }, 'Mais novos'));
      pintar();
      return [busca, ordem, r.total > r.itens.length && aviso(`Esta pasta tem ${r.total.toLocaleString('pt-BR')} itens. Mostro só os primeiros ${r.itens.length.toLocaleString('pt-BR')}.`, false), lista, resto];
    });
  }
  // O celular só repassa um arquivo a outro aplicativo sabendo o tipo dele.
  const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', zip: 'application/zip', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
  const MAX_ENVIO = 200e6; // para enviar, o arquivo inteiro passa pela memória do celular
  function telaLevar(q) {
    const eu = vez, c = q.get('c') || '', de = q.get('de') || '', corpo = rola(), pai = c.replace(/[\\/][^\\/]*$/, '');
    tela({ titulo: nomeDe(c), sub: pai, corpo, volta: () => { if (/^#\/arquivo\?/.test(de)) location.hash = de; else ir('disco', { c: /^[a-z]:$/i.test(pai) ? `${pai}\\` : pai }); } });
    carregar(corpo, async () => {
      const { nome, total, em } = await api('pedacoDisco', { caminho: c, ini: 0, tam: 0 });
      const url = `/vscode/arquivo?${new URLSearchParams({ caminho: c })}`, ext = nome.split('.').pop().toLowerCase(), type = MIME[ext] || 'application/octet-stream';
      const baixar = h('a', { class: 'vs-btn forte', href: `${url}&baixar=1`, download: nome }, ic('download'), 'Baixar no celular');
      const recado = h('p', { class: 'vs-trilha', role: 'status' });
      let pronto = null;
      const rotulo = (t) => { enviar.lastChild.textContent = t; };
      const enviar = btn('Enviar pelo WhatsApp', () => fazer(enviar, async () => {
        if (!pronto) {
          try {
            const r = await fetch(`${url}&baixar=1`);
            if (r.redirected) { location.reload(); return; }
            if (!r.ok) throw new Error(await r.text());
            const partes = [], leitor = r.body.getReader();
            let lido = 0;
            for (;;) {
              const { done, value } = await leitor.read();
              if (eu !== vez) { leitor.cancel(); return; }
              if (done) break;
              partes.push(value); lido += value.length; rotulo(`Trazendo do computador… ${total ? Math.floor(lido / total * 100) : 100}%`);
            }
            if (lido !== total) throw new Error('O arquivo não chegou inteiro. Tente de novo.');
            pronto = new File(partes, nome, { type });
          } catch (e) { rotulo('Enviar pelo WhatsApp'); throw e instanceof TypeError ? new Error('A internet caiu no meio. Tente de novo.') : e; }
        }
        rotulo('Escolher o WhatsApp');
        try { await navigator.share({ files: [pronto] }); recado.textContent = ''; } catch (e) {
          if (e.name === 'AbortError') return;
          // O navegador só abre a lista de aplicativos logo depois de um toque; se a transferência demorou, pede outro.
          if (e.name === 'NotAllowedError') { recado.textContent = 'O arquivo já chegou. Toque em "Escolher o WhatsApp".'; return; }
          throw new Error('O celular não conseguiu enviar este arquivo. Baixe e anexe pelo WhatsApp.');
        }
      }), { icone: 'share-2' });
      const cabe = total <= MAX_ENVIO, pode = total > 0 && cabe && Boolean(navigator.canShare?.({ files: [new File(['x'], nome, { type })] }));
      return [h('div', { class: 'vs-anexo' }, previa(url, nome), h('div', {}, ic('file'), h('span', {}, h('b', {}, nome), h('small', {}, `${tamanho(total)} · ${ha(em)}`)), ext === 'pdf' && h('a', { href: url, target: '_blank', rel: 'noopener' }, 'Abrir'))),
        baixar, pode ? enviar : h('p', { class: 'vs-trilha' }, `${cabe ? 'Este navegador não manda este tipo de arquivo direto para o WhatsApp.' : 'Este arquivo é grande demais para mandar direto.'} Baixe no celular e, na conversa do WhatsApp, toque em anexar e escolha Documento.`), recado];
    });
  }

  // ---- Mudanças (Git) ----
  const TIPO = { M: 'mudou', A: 'novo', '??': 'novo', D: 'apagado', R: 'mudou de nome', UU: 'conflito', AM: 'novo', MM: 'mudou' };
  function mudancas(corpo, d) {
    const onde = h('div', { class: 'vs-cont' });
    corpo.append(onde);
    const recarregar = () => carregar(onde, async () => {
      const g = await api('gitEstado', { projeto: d });
      const msg = h('input', { class: 'vs-campo', placeholder: 'O que mudou?', 'aria-label': 'O que mudou' });
      const salvar = btn('Salvar no Git', () => fazer(salvar, async () => { if (!msg.value.trim()) throw new Error('Escreva em poucas palavras o que mudou.'); if (!confirm(`Salvar ${g.total === 1 ? '1 arquivo' : `${g.total} arquivos`} no Git? Ainda não vai para o GitHub.`)) return; await api('gitCommit', { projeto: d, mensagem: msg.value }); recarregar(); }), { cls: 'forte' });
      const tar = (metodo, pergunta) => async (e) => { const b = e.currentTarget; if (pergunta && !confirm(pergunta)) return; await fazer(b, async () => { const r = await api(metodo, { projeto: d }); ir('t', { d, id: r.tarefa, a: 'mudancas' }); }); };
      const sinc = h('div', { class: 'vs-dupla', style: 'margin-top:12px' }, btn(g.atras ? `Receber (${g.atras})` : 'Receber', tar('gitReceber')), btn(g.frente ? `Enviar (${g.frente})` : 'Enviar', tar('gitEnviar', `Enviar "${g.ramo}" ao GitHub?\n\nEm projetos com publicação automática, isso pode colocar a mudança no ar.`)));
      return [h('p', { class: 'vs-trilha' }, `Ramo ${g.ramo}`), sinc,
        g.total ? [h('h2', {}, g.total === 1 ? '1 arquivo mudou' : `${g.total} arquivos mudaram`), h('div', { class: 'vs-lista', style: 'margin:8px 0 12px' }, g.arquivos.map((x) => h('button', { type: 'button', class: 'vs-item', onclick: () => ir('diff', { d, rel: x.rel }) }, h('span', {}, h('b', {}, nomeDe(x.rel)), h('small', {}, `${TIPO[x.tipo] || x.tipo} · ${x.rel}`)), ic('chevron-right')))), msg, h('div', { style: 'height:10px' }), salvar] : h('p', { class: 'vs-vazio' }, 'Nada mudou desde o último salvamento.'),
        g.log.length && h('h2', {}, 'Últimos salvamentos'), g.log.length && h('div', { class: 'vs-lista', style: 'margin-top:8px' }, g.log.map((l) => h('div', { class: 'vs-item' }, h('span', {}, h('b', {}, l.texto), h('small', {}, `${l.id} · ${ha(l.em)}`)))))];
    });
    recarregar();
  }
  function telaDiff(q) {
    const d = q.get('d'), rel = q.get('rel'), corpo = rola();
    tela({ titulo: nomeDe(rel), sub: rel, acoes: [icBtn('pencil', 'Abrir o arquivo', () => ir('arquivo', { d, rel }))], corpo, volta: () => ir('p', { d, a: 'mudancas' }) });
    carregar(corpo, async () => { const { diff } = await api('gitDiff', { projeto: d, rel }); return h('pre', { class: 'vs-pre', style: 'max-height:none' }, h('code', { class: 'vs-diff' }, diff.split('\n').filter((l) => !/^(diff --git|index |--- |\+\+\+ )/.test(l)).map((l) => h('span', { class: l[0] === '+' ? 'mais' : l[0] === '-' ? 'menos' : l[0] === '@' ? 'onde' : '' }, l)))); });
  }

  // ---- Terminal e comandos demorados ----
  function terminal(corpo, d) {
    const onde = h('div'), chave = `vs-cmd:${d}`;
    const campo = h('textarea', { class: 'vs-campo', rows: '2', autocapitalize: 'off', autocorrect: 'off', autocomplete: 'off', spellcheck: 'false', placeholder: 'npm test', 'aria-label': 'Comando' });
    campo.value = pegar(chave);
    const roda = btn('Rodar', () => fazer(roda, async () => { guardar(chave, campo.value); const r = await api('terminal', { projeto: d, comando: campo.value }); ir('t', { d, id: r.tarefa, a: 'terminal' }); }), { icone: 'terminal', cls: 'forte' });
    corpo.append(h('div', {}, h('label', {}, `Comando na pasta ${nomeDe(d)}`), campo), roda, onde);
    carregar(onde, async () => { const l = await api('tarefas', { projeto: d }); return l.length ? [h('h2', {}, 'Comandos recentes'), h('div', { class: 'vs-lista', style: 'margin-top:8px' }, l.map((t) => h('button', { type: 'button', class: 'vs-item', onclick: () => ir('t', { d, id: t.id, a: 'terminal' }) }, h('i', { class: `vs-ponto ${t.rodando ? 'trabalhando' : ''}` }), h('span', {}, h('b', {}, t.nome), h('small', {}, `${t.rodando ? 'rodando' : t.ok ? 'terminou' : 'terminou com erro'} · ${ha(t.inicio)}`)), ic('chevron-right'))))] : ''; });
  }
  function telaTarefa(q) {
    const eu = vez, d = q.get('d'), id = q.get('id'), a = q.get('a') || '', aberto = q.get('novo');
    const est = h('p', { class: 'vs-trilha', role: 'status' }, 'Rodando…'), saida = h('pre', { class: 'vs-pre vs-saida' }), depois = h('div', { class: 'vs-cont' });
    const para = btn('Parar', () => fazer(para, () => api('pararTarefa', { id })), { icone: 'square', cls: 'perigo' });
    const corpo = rola(est, saida, para, depois);
    tela({ titulo: 'Comando', sub: nomeDe(d), corpo, volta: () => (aberto ? ir('') : ir('p', { d, a })) });
    (async () => {
      let ver = -1;
      while (eu === vez) {
        try {
          const t = await api('lerTarefa', { id, ver });
          if (eu !== vez) return;
          const colado = corpo.scrollHeight - corpo.scrollTop - corpo.clientHeight < 120;
          raiz.querySelector('.vs-topo h1').textContent = t.nome; ver = t.ver;
          // "\r" sozinho reescreve a linha (barra de progresso): fica só a última versão dela.
          saida.textContent = t.saida.replace(/\r\n/g, '\n').split('\n').map((l) => l.split('\r').filter(Boolean).pop() || '').join('\n').trim() || (t.rodando ? '' : '(sem saída)');
          saida.hidden = !saida.textContent;
          if (colado) corpo.scrollTop = corpo.scrollHeight;
          if (!t.rodando) { est.textContent = t.ok ? 'Terminou.' : 'Terminou com erro.'; est.className = t.ok ? 'vs-trilha' : 'vs-aviso erro'; para.remove(); if (aberto && t.ok) depois.replaceChildren(h('div', { style: 'height:12px' }), btn('Abrir o projeto aqui', () => ir('p', { d }), { cls: 'forte' }), h('div', { style: 'height:10px' }), pcBtn(d)); return; }
          await dormir(250);
        } catch (e) { if (eu !== vez) return; est.textContent = e.message; if (!/internet|tempo|desligado/.test(e.message)) return para.remove(); await dormir(3000); }
      }
    })();
  }
  const pcBtn = (d) => { const b = btn('Abrir no VS Code do computador', () => fazer(b, async () => { await api('abrirVscode', { caminho: d }); alert('Abri no VS Code do computador.'); }), { icone: 'monitor' }); return b; };

  // ---- Novo projeto ----
  function telaNovo(q) {
    const tipo = q.get('tipo') || 'github', corpo = rola();
    tela({ titulo: 'Novo projeto', corpo, volta: () => ir('') });
    const troca = (t, n) => h('button', { type: 'button', 'aria-pressed': String(t === tipo), onclick: () => location.replace(`#/novo?tipo=${t}`) }, n);
    corpo.append(h('div', { class: 'vs-escolhe' }, troca('github', 'Trazer do GitHub'), troca('pasta', 'Pasta do computador')));
    if (tipo === 'pasta') return corpo.append(seletor(pegar('vs-onde') || 'C:\\FuseDev', (p, fechar) => [btn('Abrir esta pasta', () => { ir('p', { d: p }); }, { cls: 'forte' }), pcBtn(p)], true));
    const onde = h('div'), lista = h('div', { class: 'vs-lista' });
    let todos = [];
    const escolher = (repo) => ir('clonar', { repo });
    const pintar = () => {
      const t = busca.value.trim(), url = t.match(/^(?:https:\/\/github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/);
      const v = todos.filter((r) => r.nome.toLowerCase().includes(t.toLowerCase())).slice(0, 80);
      lista.replaceChildren(...(url && !v.length ? [h('button', { type: 'button', class: 'vs-item', onclick: () => escolher(url[1]) }, ic('folder-git-2'), h('span', {}, h('b', {}, url[1]), h('small', {}, 'usar este endereço')))] : []), ...v.map((r) => h('button', { type: 'button', class: 'vs-item', onclick: () => escolher(r.nome) }, ic('folder-git-2'), h('span', {}, h('b', {}, r.nome.split('/')[1]), h('small', {}, [r.privado ? 'privado' : 'público', ha(r.em), r.sobre].filter(Boolean).join(' · '))), ic('chevron-right'))));
      if (!lista.children.length) lista.append(h('p', { class: 'vs-vazio' }, 'Nenhum repositório com esse nome. Você também pode colar o endereço do GitHub.'));
    };
    const busca = h('input', { class: 'vs-campo', type: 'search', placeholder: 'Procurar ou colar o endereço', 'aria-label': 'Procurar repositório', oninput: pintar });
    corpo.append(busca, onde);
    carregar(onde, async () => { todos = await api('repos'); pintar(); return lista; });
  }
  // Navega pelas pastas do computador; `acoes(pasta)` devolve os botões do que fazer com a pasta aberta.
  function seletor(inicio, acoes) {
    const cx = h('div', { class: 'vs-cont' });
    const abrir = (p) => carregar(cx, async () => {
      let r;
      try { r = await api('pastas', { caminho: p }); } catch (e) { if (!p) throw e; r = await api('pastas', { caminho: '' }); }
      if (r.caminho) guardar('vs-onde', r.caminho);
      const nova = btn('Criar pasta aqui', () => { const nome = prompt('Nome da pasta nova'); if (nome) fazer(nova, async () => abrir((await api('criarPasta', { caminho: r.caminho, nome })).caminho)); }, { icone: 'plus' });
      return [h('p', { class: 'vs-trilha', style: 'margin:14px 0 10px' }, r.caminho || 'Discos do computador'), r.caminho && h('div', { style: 'display:grid;gap:10px;margin-bottom:14px' }, acoes(r.caminho), nova),
        h('div', { class: 'vs-lista' }, r.acima !== null && h('button', { type: 'button', class: 'vs-item', onclick: () => abrir(r.acima) }, ic('arrow-left'), h('span', {}, h('b', {}, 'Pasta de cima'))), r.pastas.map((x) => h('button', { type: 'button', class: 'vs-item', onclick: () => abrir(x.caminho) }, ic('folder'), h('span', {}, h('b', {}, x.nome)), ic('chevron-right'))))];
    });
    abrir(inicio);
    return cx;
  }
  function telaClonar(q) {
    const repo = q.get('repo'), corpo = rola();
    tela({ titulo: repo.split('/')[1], sub: 'Onde guardar no computador?', corpo, volta: () => ir('novo') });
    const nome = h('input', { class: 'vs-campo', autocapitalize: 'off', spellcheck: 'false' }); nome.value = repo.split('/')[1];
    corpo.append(h('div', {}, h('label', {}, 'Nome da pasta'), nome), seletor(pegar('vs-onde') || 'C:\\FuseDev', (p) => { const b = btn('Clonar aqui', () => fazer(b, async () => { const r = await api('clonar', { repo, caminho: p, nome: nome.value }); ir('t', { d: r.caminho, id: r.tarefa, novo: '1' }); }), { cls: 'forte' }); return b; }));
  }

  // ---- Contas: a escolhida abre a próxima conversa daqui; o VS Code do computador fica como está ----
  const LIMITE = { session: 'nas 5 horas', weekly_all: 'na semana' };
  function telaContas(q) {
    const eu = vez, corpo = rola(), de = q.get('de') || '', ia = Object.hasOwn(IAS, q.get('ia')) ? q.get('ia') : 'claude', nomeIa = IAS[ia];
    tela({ titulo: `Contas do ${nomeIa}`, corpo, volta: () => { if (/^#\/(p|c)?\?/.test(de)) location.hash = de; else ir(''); } });
    const abas = h('div', { class: 'vs-tripla' }, Object.entries(IAS).map(([k, n]) => btn(n, () => ir('contas', { ia: k, de }), { cls: k === ia ? 'forte' : '', 'aria-pressed': String(k === ia) })));
    const onde = h('div', { class: 'vs-contas' });
    let paradas = [], c = null, recado = null, trocando = false, antigo = null; // antigo: o Fuse Remoto, que sabe entrar numa conta nova do Claude
    const buscar = async () => { c = await api('contas', { ia }); if (ia === 'claude') contas = c; };
    const agir = async (indo, fn) => { trocando = true; recado = aviso(indo, false); pintar(); try { recado = await fn() || null; } catch (e) { recado = aviso(e.message); } trocando = false; pintar(); };
    function remoto() {
      const r = c.remoto; if (!r) return '';
      const mudar = (ligar) => agir(ligar ? 'Ligando o Remote Control…' : 'Desligando o Remote Control…', async () => { c = await api('remotoGeral', { ia, ligar }); });
      const texto = r.erro ? `Não ligou: ${r.erro}` : !r.ligado ? 'Desligado.' : r.estado === 'connecting' ? 'Ligando…' : ia === 'codex' ? (r.estado === 'connected' ? 'Ligado: este computador aparece no app do ChatGPT.' : 'Ainda não ligou.') : 'Ligado: este computador aparece no site do Antigravity.';
      return h('div', {}, h('h2', {}, 'Remote Control'), h('p', { class: 'vs-trilha' }, texto), r.codigo && h('p', {}, 'Código para ligar o celular: ', h('b', {}, r.codigo)),
        h('div', { class: 'vs-dupla' }, btn(r.erro ? 'Tentar de novo' : r.ligado ? 'Desligar' : 'Ligar', () => mudar(Boolean(r.erro) || !r.ligado), { icone: 'plug', disabled: trocando }),
          ia === 'codex' && r.estado === 'connected' && btn('Ver código', () => agir('Pedindo o código…', async () => { c = await api('remotoGeral', { ia, codigo: true }); }), { disabled: trocando }),
          ia === 'antigravity' && r.ligado && h('a', { class: 'vs-btn', href: r.onde, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir')));
    }
    function entrar() {
      if (ia === 'codex') {
        const l = c.login;
        return h('div', {}, l?.msg && aviso(l.msg, l.estado === 'erro'),
          l?.codigo ? h('div', { class: 'vs-pedido' }, h('h2', {}, 'Entrar em outra conta'), h('p', {}, 'Abra o endereço, entre na conta do ChatGPT e digite este código. Só digite se foi você que pediu agora.'), h('p', {}, h('b', {}, l.codigo)), h('div', { class: 'vs-dupla' }, btn('Copiar código', () => navigator.clipboard.writeText(l.codigo).catch(() => {}), { icone: 'copy' }), h('a', { class: 'vs-btn forte', href: l.url, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir')))
            : btn('Entrar em outra conta', () => agir('Pedindo o código…', async () => { c = await api('entrarConta', { ia }); }), { icone: 'plus', disabled: trocando }));
      }
      const novos = ia === 'claude' ? (antigo?.perfis || []).filter((p) => !c.contas.some((x) => x.email === p.email)) : [];
      return novos.length ? h('details', { class: 'vs-acoes' }, h('summary', {}, ic('chevron-right'), h('span', {}, 'Entrar em outra conta')), novos.map((p) => h('button', { type: 'button', class: 'vs-item', onclick: async () => {
        await post('/remoto/comando', { events: [{ t: 'conta_login', perfil: p.perfil }] });
        if (confirm('A autorização abre no Chrome do computador e você precisa tocar em Autorizar lá.\n\nVer a tela do computador agora?')) location.href = '/remoto';
      } }, h('span', {}, h('b', {}, p.nome || p.email), h('small', {}, p.email))))) : '';
    }
    const pintar = () => {
      if (eu !== vez || !c) return;
      onde.replaceChildren(...[recado, antigo?.login?.estado && aviso(antigo.login.msg, antigo.login.estado === 'erro'),
        c.contas.length ? h('div', { class: 'vs-lista' }, c.contas.map((x) => h('button', { type: 'button', class: 'vs-item', disabled: trocando, 'aria-current': x.email === c.atual && 'true', onclick: () => (x.email === c.atual ? conferir() : trocar(x.email)) },
          h('i', { class: `vs-ponto ${x.email === c.atual ? 'aberta' : ''}` }), h('span', {}, h('b', {}, x.nome || x.email), h('small', {}, [x.nome && x.email, x.email === c.atual && 'em uso aqui, toque para ver os limites', x.email === c.vscode && 'no VS Code'].filter(Boolean).join(' · ')))))) : aviso(`Nenhuma conta do ${nomeIa} neste computador.`),
        h('p', { class: 'vs-trilha' }, ia === 'antigravity' ? 'O Antigravity guarda uma conta só. Para usar outra, é preciso sair e entrar pelo computador.' : 'Um toque troca. Vale para as conversas daqui, a partir da próxima mensagem. Quem parou no limite continua sozinha na conta nova, com o histórico dela. O VS Code do computador não muda.'),
        paradas.length && h('div', {}, h('h2', {}, 'Pararam no limite'), h('div', { class: 'vs-lista' }, paradas.map((x) => h('button', { type: 'button', class: 'vs-item', disabled: trocando, onclick: () => seguirParada(x) }, h('span', {}, h('b', {}, x.titulo), h('small', {}, [nomeDe(x.projeto), x.situacao === 'no_pc' && 'aberta no VS Code', ha(x.em)].filter(Boolean).join(' · '))), h('em', {}, 'Continuar'))))),
        entrar(), remoto()].filter(Boolean));
    };
    const limites = (r) => (r.limites || []).filter((l) => LIMITE[l.tipo]).map((l) => `${ia === 'antigravity' && l.de ? `${l.de}: ` : ''}${Math.round(l.porcento)}% usado ${LIMITE[l.tipo]}`).join(', ');
    let continuando = '';
    async function conferir() {
      const email = c.atual;
      recado = aviso(`Em uso: ${email}. Conferindo os limites…`, false); pintar();
      const r = await api('conferirConta', { ia }).catch(() => null);
      if (c.atual !== email) return; // já trocou de novo
      recado = r?.ok ? aviso(`${continuando}Em uso: ${email}. Funcionando: ${limites(r)}.`, false) : aviso(`${email} está em uso, mas o ${nomeIa} não confirmou os limites dela. Se a próxima mensagem falhar, a conta pode estar sem plano ou precisar entrar de novo.`);
      pintar();
    }
    const verParadas = () => (ia === 'claude' ? api('paradas', { ia }).then((x) => { paradas = x; pintar(); }, () => {}) : null);
    function seguirParada(x) {
      if (x.situacao === 'no_pc' && !confirm('Esta conversa também está aberta no VS Code do computador.\n\nAo continuar por aqui, ela fecha lá, para não ficar em dois lugares. No computador, abra de novo pelo histórico.')) return;
      agir('Continuando…', async () => { const r = await api('continuar', { ia, id: x.id }); ir('c', { ia, id: r.id, p: x.projeto }); });
    }
    async function trocar(email) {
      let n = 0;
      await agir('Trocando…', async () => { c = await api('trocarConta', { ia, email }); n = c.continuando || 0; if (ia === 'claude') contas = c; });
      if (c.atual !== email) return;
      if (n) continuando = `${n === 1 ? '1 conversa que parou no limite está continuando' : `${n} conversas que pararam no limite estão continuando`} nesta conta. `;
      await conferir(); continuando = ''; verParadas();
    }
    const antigas = () => (ia === 'claude' ? fetch('/remoto/contas', { cache: 'no-store' }).then((r) => r.json()).then((r) => { antigo = r; }, () => {}) : null);
    corpo.append(abas, onde);
    carregar(onde, async () => { await buscar(); pintar(); verParadas(); return [...onde.childNodes]; });
    (async () => { while (eu === vez) { if (c && !document.hidden && !trocando && !onde.querySelector('details[open]')) { await antigas(); await api('contas', { ia }).then((x) => { if (!trocando) { c = x; pintar(); } }, () => {}); } await dormir(c?.login?.codigo ? 2500 : 5000); } })();
  }
  function telaMais() {
    const corpo = rola();
    tela({ titulo: 'Mais opções', corpo, volta: () => ir('') });
    const link = (href, icone, t, s) => h('a', { class: 'vs-item', href, style: 'display:flex;align-items:center;gap:12px;padding:10px 14px;min-height:62px;text-decoration:none' }, ic(icone), h('span', {}, h('b', {}, t), h('small', {}, s)));
    const des = btn('Desligar o acesso agora', () => { if (confirm('Sair do painel em todos os aparelhos, inclusive neste?\n\nO que foi começado pelo celular para. O VS Code do computador continua normal.\n\nPara entrar de novo você vai precisar da senha e do código do autenticador. Não faça isso se estiver sem ele.')) fazer(des, async () => { await post('/vscode/desligar', {}); location.href = '/'; }); }, { icone: 'log-out', cls: 'perigo' });
    corpo.append(h('div', { class: 'vs-lista' }, link('#/pc', 'monitor', 'Usar o computador', 'Abrir programas e usar as janelas, sem mouse'), link('#/disco', 'hard-drive', 'Arquivos do computador', 'Baixar no celular ou enviar pelo WhatsApp'), link('/projetos', 'folder', 'Painel de projetos', 'As telas do Fuseco no computador'), link('/remoto', 'monitor', 'Tela inteira do computador', 'Com mouse, como antes'), link('/', 'arrow-left', 'Voltar ao painel', 'Fuse Control')), des);
  }

  // ---- Usar o computador como se fosse um celular: cartões das janelas abertas e a janela na tela toda, por gestos ----
  function telaPc() {
    const eu = vez, onde = h('div'), cartoes = h('div', { class: 'vs-jcartoes' }), achados = h('div', { class: 'vs-lista' });
    let progs = null;
    const abrir = (b, p) => fazer(b, async () => { const s = b.querySelector('small'); s.textContent = 'Abrindo…'; try { const r = await api('abrirPrograma', { id: p.id }); if (eu !== vez) return; if (r.janela) ir('janela', { id: r.janela }); else { busca.value = ''; procurar(); ler(); } } finally { s.textContent = ''; } });
    async function procurar() {
      const q = busca.value.trim().toLowerCase();
      if (!q) return onde.replaceChildren(cartoes);
      if (!progs) { onde.replaceChildren(carregando('Procurando…')); try { progs = (await api('programas')).programas; } catch (e) { return onde.replaceChildren(aviso(e.message)); } if (busca.value.trim().toLowerCase() !== q) return procurar(); }
      const v = progs.filter((p) => p.nome.toLowerCase().includes(q)).sort((a, b) => b.nome.toLowerCase().startsWith(q) - a.nome.toLowerCase().startsWith(q)).slice(0, 30);
      achados.replaceChildren(...v.map((p) => h('button', { type: 'button', class: 'vs-item', onclick: (e) => abrir(e.currentTarget, p) }, h('span', {}, h('b', {}, p.nome), h('small')))));
      onde.replaceChildren(v.length ? achados : h('p', { class: 'vs-vazio' }, 'Nenhum programa com esse nome.'));
    }
    const busca = h('input', { class: 'vs-campo', type: 'search', placeholder: 'Abrir um programa', 'aria-label': 'Abrir um programa', oninput: procurar });
    async function ler() {
      if (!cartoes.children.length) cartoes.replaceChildren(carregando());
      let l; try { l = (await api('janelas')).janelas; } catch (e) { if (eu === vez) cartoes.replaceChildren(aviso(e.message), btn('Tentar de novo', ler)); return; }
      if (eu !== vez) return;
      const fotos = l.map((j) => ({ j, foto: h('span', { class: 'vs-jfoto' }, j.icone ? h('img', { class: 'vs-jicone', src: `data:image/png;base64,${j.icone}`, alt: '' }) : ic('monitor')) }));
      cartoes.replaceChildren(...(l.length ? fotos.map(({ j, foto }) => h('button', { type: 'button', class: 'vs-jcartao', onclick: () => ir('janela', { id: j.id }) }, foto, h('b', {}, j.titulo))) : [h('p', { class: 'vs-vazio' }, 'Nenhuma janela aberta.')]));
      for (const { j, foto } of fotos) if (!j.minimizada && eu === vez) try { const r = await api('verJanela', { id: j.id, larg: 420 }); foto.replaceChildren(h('img', { src: `data:image/jpeg;base64,${r.imagem}`, alt: '' })); } catch { /* fica o ícone */ }
    }
    onde.append(cartoes);
    tela({ titulo: 'Computador', corpo: rola(busca, onde), volta: () => ir('') });
    ler();
  }

  function telaJanela(q) {
    const eu = vez, id = q.get('id');
    let marca = '', acabou = false, acorda = null, rapido = 0, z = 1, tx = 0, ty = 0, ajuste = pegar('vs-jajuste') !== 'nao';
    const img = h('img', { alt: 'Janela do computador', draggable: 'false' }), est = h('p', { class: 'vs-jest', role: 'status' }, 'Abrindo…'), recado = h('p', { class: 'vs-jrec', role: 'status' });
    const palco = h('main', { class: 'vs-jpalco' }, img, est, recado);
    img.hidden = true;
    let some = null;
    const dizer = (t) => { recado.textContent = t; clearTimeout(some); some = setTimeout(() => { recado.textContent = ''; }, 3500); };
    async function agir(metodo, args) {
      rapido = Date.now() + 4000;
      try { const r = await api(metodo, { id, ...args }); acorda?.(); return r; } catch (e) { if (eu === vez && !acabou) dizer(e.message); return null; }
    }
    const medida = () => ({ w: palco.clientWidth, h: palco.clientHeight });
    const caber = () => (ajuste ? agir('janela', { acao: 'caber', ...medida() }) : null);

    // A imagem se refaz sozinha: depressa logo depois de um toque, devagar quando nada acontece.
    (async () => {
      await dormir(0); // a tela precisa estar montada para dizer o tamanho dela
      if (!ajuste || !await caber()) await agir('janela', { acao: 'focar' });
      let falhas = 0;
      while (eu === vez && !acabou) {
        if (!document.hidden) try {
          const r = await api('verJanela', { id, marca, larg: Math.min(2000, Math.round(palco.clientWidth * Math.min(3, devicePixelRatio || 1) * (z > 1.3 ? 1.6 : 1))) });
          if (eu !== vez) return;
          falhas = 0;
          if (!r.igual) { marca = r.marca; img.src = `data:image/jpeg;base64,${r.imagem}`; img.hidden = false; est.hidden = true; raiz.querySelector('.vs-topo h1').textContent = r.titulo || 'Janela'; }
        } catch (e) {
          if (eu !== vez) return;
          if (/já fechou/.test(e.message)) { acabou = true; return ir('pc'); }
          if (++falhas > 1) dizer(e.message);
        }
        await new Promise((r) => { const t = setTimeout(r, falhas ? 3000 : Date.now() < rapido ? 250 : 1200); acorda = () => { clearTimeout(t); r(); }; });
      }
    })();

    // ---- Gestos: toque, toque duplo, segurar (botão direito), arrastar (rolar) e pinça (aumentar) ----
    const aplicar = () => {
      const lim = (v, tam, max) => (tam * z <= max ? 0 : Math.min(0, Math.max(max - tam * z, v)));
      tx = lim(tx, img.offsetWidth, palco.clientWidth); ty = lim(ty, img.offsetHeight, palco.clientHeight);
      img.style.transform = `translate(${tx}px,${ty}px) scale(${z})`;
    };
    const ponto = (x, y) => { const c = img.getBoundingClientRect(); return { x: (x - c.left) / c.width, y: (y - c.top) / c.height }; };
    const dentro = (p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
    async function tocar(x, y, como = '') {
      const p = ponto(x, y); if (img.hidden || !dentro(p)) return;
      const c = palco.getBoundingClientRect(), m = h('i', { class: 'vs-jtoque', style: `left:${x - c.left}px;top:${y - c.top}px` });
      palco.append(m); setTimeout(() => m.remove(), 450);
      const r = await agir('tocarJanela', { ...p, como });
      if (r?.campo && eu === vez) teclado(true); // tocou num campo de texto: o teclado vem sozinho
    }
    let rolando = 0, mandando = false;
    async function rolar(dy, x, y) { // um pedido por vez; o que o dedo andou enquanto isso vai junto no próximo
      rolando += dy; const p = ponto(x, y);
      if (mandando || !dentro(p)) return;
      mandando = true;
      while (Math.abs(rolando) >= 1 && eu === vez) { const n = Math.trunc(rolando); rolando -= n; await agir('rolarJanela', { dy: n, ...p }); }
      mandando = false;
    }
    let g = null, ultimo = 0;
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY), meio = (t) => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2];
    palco.addEventListener('touchstart', (e) => {
      e.preventDefault(); clearTimeout(g?.segura);
      if (e.touches.length > 1) { g = { pinca: dist(e.touches), z0: z, m: meio(e.touches) }; return; }
      const t = e.touches[0]; g = { x: t.clientX, y: t.clientY, x0: t.clientX, y0: t.clientY };
      g.segura = setTimeout(() => { if (g && !g.andou) { g.feito = true; navigator.vibrate?.(20); tocar(g.x0, g.y0, 'direito'); } }, 550);
    }, { passive: false });
    palco.addEventListener('touchmove', (e) => {
      e.preventDefault(); if (!g) return;
      if (g.pinca && e.touches.length > 1) {
        const [mx, my] = meio(e.touches), c = palco.getBoundingClientRect(), novo = Math.min(5, Math.max(1, g.z0 * dist(e.touches) / g.pinca)), k = novo / z, bx = img.offsetLeft, by = img.offsetTop;
        tx = (mx - c.left - bx) - (g.m[0] - c.left - bx - tx) * k; ty = (my - c.top - by) - (g.m[1] - c.top - by - ty) * k; z = novo; g.m = [mx, my]; return aplicar();
      }
      if (g.pinca) return;
      const t = e.touches[0], dx = t.clientX - g.x, dy = t.clientY - g.y;
      if (!g.andou && Math.hypot(t.clientX - g.x0, t.clientY - g.y0) < 10) return;
      g.andou = true; clearTimeout(g.segura); g.x = t.clientX; g.y = t.clientY;
      if (z > 1.02) { tx += dx; ty += dy; aplicar(); } else rolar(dy / 32, g.x0, g.y0);
    }, { passive: false });
    palco.addEventListener('touchend', (e) => {
      e.preventDefault(); clearTimeout(g?.segura);
      if (g && !g.pinca && !g.andou && !g.feito && e.touches.length === 0) { const duplo = Date.now() - ultimo < 320; ultimo = duplo ? 0 : Date.now(); tocar(g.x0, g.y0, duplo ? 'duplo' : ''); }
      if (!e.touches.length) g = null;
    }, { passive: false });
    palco.addEventListener('click', (e) => tocar(e.clientX, e.clientY)); // no computador, com mouse
    palco.addEventListener('contextmenu', (e) => { e.preventDefault(); tocar(e.clientX, e.clientY, 'direito'); });
    palco.addEventListener('wheel', (e) => { e.preventDefault(); rolar(-e.deltaY / 100, e.clientX, e.clientY); }, { passive: false });

    // ---- Teclado: aparece quando precisa ----
    const campo = h('textarea', { rows: '1', placeholder: 'Escreva aqui', 'aria-label': 'Texto para a janela', enterkeyhint: 'send', onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); mandar(true); } } });
    const envia = icBtn('arrow-up', 'Escrever na janela', () => mandar(false), 'vs-manda');
    const mandar = (enter) => fazer(envia, async () => { const texto = campo.value; if (texto && !await agir('escreverJanela', { texto })) return; campo.value = ''; if (enter) await agir('escreverJanela', { tecla: 'enter' }); });
    const tecla = (k, n) => h('button', { type: 'button', onpointerdown: (e) => e.preventDefault(), onclick: () => agir('escreverJanela', { tecla: k }) }, n);
    const escreve = h('div', { class: 'vs-jescreve' }, h('div', { class: 'vs-jteclas' }, [['enter', 'Enter'], ['backspace', 'Apagar'], ['ctrl+a', 'Tudo'], ['ctrl+c', 'Copiar'], ['ctrl+v', 'Colar'], ['ctrl+z', 'Desfazer'], ['esc', 'Esc'], ['tab', 'Tab'], ['up', '↑'], ['down', '↓'], ['left', '←'], ['right', '→']].map(([k, n]) => tecla(k, n))), h('div', { class: 'vs-jlinha' }, campo, envia));
    escreve.hidden = true;
    function teclado(on) { escreve.hidden = !on; bt.setAttribute('aria-pressed', String(on)); if (on) campo.focus({ preventScroll: true }); else campo.blur(); }

    // ---- Folhas: os botões da janela por nome, e o resto ----
    function folha(titulo, ...f) {
      const cx = h('dialog', { class: 'vs-folha', 'aria-label': titulo, onclose: () => cx.remove(), onclick: (e) => { if (e.target === cx) cx.close(); } }, h('header', { class: 'vs-topo' }, h('div', {}, h('h1', {}, titulo)), icBtn('x', 'Fechar', () => cx.close())), h('div', { class: 'vs-rola' }, ...f));
      raiz.append(cx); cx.showModal(); return cx;
    }
    function botoes() {
      const lista = h('div', { class: 'vs-lista' }, carregando());
      let itens = [];
      const pintar = () => { const t = filtro.value.trim().toLowerCase(), v = itens.filter((x) => x.nome.toLowerCase().includes(t)); lista.replaceChildren(...(v.length ? v.map((x) => h('button', { type: 'button', class: 'vs-item', onclick: async () => { cx.close(); const r = await agir('usarControle', { i: x.i, nome: x.nome, como: x.tipo === 'item' ? 'duplo' : '' }); if (r && x.tipo === 'campo') teclado(true); } }, h('span', {}, h('b', {}, x.nome)))) : [h('p', { class: 'vs-vazio' }, itens.length ? 'Nada com esse nome.' : 'Este programa não informa os botões dele. Toque direto na imagem.')])); };
      const filtro = h('input', { class: 'vs-campo', type: 'search', placeholder: 'Procurar', 'aria-label': 'Procurar botão', oninput: pintar }), cx = folha('Botões desta janela', filtro, lista);
      api('controlesJanela', { id }).then((r) => { itens = r.itens; pintar(); }, (e) => lista.replaceChildren(h('p', { class: 'vs-vazio' }, e.message)));
    }
    function mais() {
      const op = (n, icone, fn, cls = '') => h('button', { type: 'button', class: `vs-item ${cls}`, onclick: () => { cx.close(); fn(); } }, ic(icone), h('span', {}, h('b', {}, n)));
      const cx = folha('Esta janela', h('div', { class: 'vs-lista' },
        op(ajuste ? 'Usar no tamanho do computador' : 'Ajustar ao celular', 'maximize', async () => { ajuste = !ajuste; guardar('vs-jajuste', ajuste ? '' : 'nao'); z = 1; tx = ty = 0; aplicar(); if (ajuste) await caber(); else await agir('janela', { acao: 'soltar' }); }),
        op('Salvar', 'circle-check', () => agir('escreverJanela', { tecla: 'ctrl+s' })), op('Procurar na janela', 'search', async () => { await agir('escreverJanela', { tecla: 'ctrl+f' }); teclado(true); }),
        op('Tela inteira do computador', 'monitor', () => { location.href = '/remoto'; }), op('Fechar programa', 'x', fechar, 'vs-jfecha')));
    }
    async function fechar() {
      const r = await agir('janela', { acao: 'fechar' });
      if (r?.fechou) { acabou = true; return ir('pc'); }
      if (r && confirm('O programa não fechou. Ele pode estar perguntando se quer salvar: veja na tela.\n\nFechar à força? O que não foi salvo se perde.') && await agir('janela', { acao: 'forcar' })) { acabou = true; ir('pc'); }
    }
    const pe = (icone, nome, fn) => h('button', { type: 'button', onclick: fn }, ic(icone), nome), bt = pe('keyboard', 'Teclado', () => teclado(escreve.hidden));
    tela({ titulo: 'Abrindo…', corpo: palco, pe: h('div', { class: 'vs-jpe' }, escreve, h('nav', { class: 'vs-jbarra', 'aria-label': 'Comandos da janela' }, bt, pe('sliders', 'Botões', botoes), pe('ellipsis', 'Mais', mais))), volta: () => ir('pc') });
    aoSair = () => { if (!acabou) api('janela', { id, acao: 'soltar' }).catch(() => {}); }; // volta ao tamanho de antes
  }

  const TELAS = { '': telaProjetos, p: telaProjeto, c: telaConversa, arquivo: telaArquivo, diff: telaDiff, t: telaTarefa, novo: telaNovo, clonar: telaClonar, contas: telaContas, mais: telaMais, disco: telaDisco, levar: telaLevar, pc: telaPc, janela: telaJanela };
  let aoSair = null; // o que a tela aberta precisa desfazer
  function rota() {
    vez++; calar(); aoSair?.(); aoSair = null;
    const [, nome = '', q = ''] = location.hash.match(/^#\/?([a-z]*)\??(.*)$/) || [];
    (TELAS[nome] || telaProjetos)(new URLSearchParams(q));
  }
  addEventListener('hashchange', rota);
  rota();
})();
