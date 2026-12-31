const $ = (id) => document.getElementById(id);
let waState = 'loading';
let connAutoOpened = false;
let dash = null;
let campaigns = [];
let currentCampaign = null;
let itemFilter = 'pending';
let contacts = [];
let tags = [];
let currentSchedule = null;
let groupsCache = null;

const STATE_LABEL = {
  ready: 'WhatsApp conectado',
  qr: 'Conectar WhatsApp',
  loading: 'Carregando WhatsApp',
  starting: 'Abrindo WhatsApp',
  stopped: 'WhatsApp desconectado',
  error: 'Erro na conexão',
};
const ITEM_LABEL = { pending: 'Na fila', sent: 'Enviado', failed: 'Não enviado' };
const CAMP_LABEL = { active: 'Ativa', paused: 'Pausada', done: 'Concluída' };
const DAY_NAMES = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MODE_LABEL = { sequence: 'um diferente por dia', loop: 'um por dia, recomeça no fim', fixed: 'sempre a mesma mensagem' };
const firstName = (name) => String(name || '').trim().split(/\s+/)[0];

async function api(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    headers: opts.body && !(opts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : undefined,
  });
  if (res.status === 401) {
    location.href = 'login.html';
    throw new Error('Sessão expirada');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  return data;
}
const send = (url, method, body) => api(url, { method, body: body instanceof FormData ? body : JSON.stringify(body || {}) });

let toastTimer;
function toast(msg, isError = false) {
  const el = $('toast');
  el.textContent = msg;
  el.className = isError ? 'error' : '';
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), isError ? 6000 : 3500);
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function formatPhone(p) {
  const m = String(p || '').match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `+55 (${m[1]}) ${m[2]}-${m[3]}` : '+' + p;
}
const hhmm = (ms) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
function whenText(ms) {
  const d = new Date(ms);
  const today = new Date();
  const tomorrow = new Date(); tomorrow.setDate(today.getDate() + 1);
  if (d.toDateString() === today.toDateString()) return `hoje às ${hhmm(ms)}`;
  if (d.toDateString() === tomorrow.toDateString()) return `amanhã às ${hhmm(ms)}`;
  return `${d.toLocaleDateString('pt-BR', { weekday: 'long' })} às ${hhmm(ms)}`;
}
const shortDate = (s) => (s ? String(s).slice(8, 10) + '/' + String(s).slice(5, 7) + ' ' + String(s).slice(11, 16) : '');

// Pergunta simples num diálogo (substitui prompt/confirm). Devolve os valores do formulário ou null.
function ask(title, html, okText = 'OK') {
  return new Promise((resolve) => {
    const dlg = $('dlg-ask');
    $('h-ask').textContent = title;
    $('ask-body').innerHTML = html;
    $('ask-ok').textContent = okText;
    dlg.returnValue = '';
    dlg.onclose = () => {
      if (dlg.returnValue !== 'ok') return resolve(null);
      // Campos simples como texto; r.all(nome) devolve todos os marcados de um campo (caixas de seleção).
      const fd = new FormData($('form-ask'));
      resolve({ ...Object.fromEntries(fd), all: (name) => fd.getAll(name) });
    };
    dlg.showModal();
    dlg.querySelector('input, select, textarea')?.focus();
  });
}
const confirmBox = (title, text, okText = 'Confirmar') => ask(title, `<p>${esc(text)}</p>`, okText).then((r) => r !== null);

// ---- Navegação ----
const VIEWS = ['inicio', 'hoje', 'campanhas', 'agendamentos', 'instagram', 'facebook', 'metricas', 'midias', 'contatos', 'verificar', 'ajustes', 'estudio', 'atendimento', 'conversas'];
function route() {
  const [name, arg] = location.hash.slice(1).split('/');
  const view = VIEWS.includes(name) ? name : 'inicio';
  VIEWS.forEach((v) => ($('view-' + v).hidden = v !== view));
  document.querySelectorAll('.side-nav a').forEach((a) => a.setAttribute('aria-current', a.dataset.view === view ? 'page' : 'false'));
  document.body.classList.remove('menu-open');
  document.body.classList.toggle('studio-mode', view === 'estudio');
  $('btn-menu').setAttribute('aria-expanded', 'false');
  if (view === 'inicio') loadOverview();
  if (view === 'instagram' || view === 'facebook') loadNet(view === 'instagram' ? 'ig' : 'fb');
  if (view === 'hoje') loadDashboard();
  if (view === 'campanhas') { closeCampaign(); showChannel(['wa', 'ig', 'fb', 'email'].includes(arg) ? arg : 'wa'); }
  if (view === 'agendamentos') { postNet = ['wa', 'ig', 'fb'].includes(arg) ? arg : ''; closeSchedule(); loadSchedules(); loadPosts(); }
  if (view === 'midias') loadMediaPage(arg ? Number(arg) : null);
  if (view === 'contatos') loadContacts();
  if (view === 'verificar') loadVerify();
  if (view === 'atendimento') loadAtendimento();
  if (view === 'conversas') loadConversas(arg);
  if (view === 'ajustes') { showPane(arg); loadSettings(); loadRitmo(); loadKeys(); loadSocial(); loadEmailSettings(); }
  if (view === 'metricas') loadMetrics();
  if (view === 'estudio') loadStudio(arg);
  window.scrollTo(0, 0);
}
window.onhashchange = route;

// ---- Conexão ----
async function refreshStatus() {
  try {
    const s = await api('api/status');
    waState = s.state;
    const badge = $('badge');
    // Conectado: o chip mostra o número, para ver de relance qual WhatsApp está ligado.
    badge.textContent = s.state === 'ready' && s.me ? formatPhone(s.me) : STATE_LABEL[s.state] || s.state;
    renderProfile('send-profile', s);
    renderChecker(s.checker || { enabled: false });
    renderNumbers(s.numbers || []);
    renderVerify(s.verify);
    badge.className = 'status-chip ' + s.state;
    badge.title = s.me ? 'Conectado no número ' + formatPhone(s.me) : 'Conexão com o WhatsApp';
    const qr = $('qr');
    const msg = $('conn-msg');
    if (s.state === 'qr' && s.qr) {
      qr.src = s.qr;
      qr.hidden = false;
      msg.textContent = 'No celular, abra o WhatsApp, toque em Aparelhos conectados, depois em Conectar aparelho, e aponte para o código:';
    } else {
      qr.hidden = true;
      msg.textContent =
        s.state === 'ready' ? (s.me ? `Conectado no número ${formatPhone(s.me)}.` : 'WhatsApp conectado.') :
        s.state === 'error' ? (s.error || 'Erro ao abrir o WhatsApp') + '. Toque em Reconectar.' :
        STATE_LABEL[s.state] || s.state;
    }
    $('card-conn').dataset.state = s.state;
    const dlg = $('dlg-conn');
    if (s.state === 'qr' && !dlg.open && !connAutoOpened) { connAutoOpened = true; dlg.showModal(); }
    if (s.state === 'ready' && dlg.open && connAutoOpened) { connAutoOpened = false; dlg.close(); toast('WhatsApp conectado'); }
  } catch {
    $('badge').textContent = 'Sem conexão com o servidor';
    $('badge').className = 'status-chip error';
  }
}
function renderProfile(id, s) {
  const el = $(id);
  el.hidden = !(s.state === 'ready' && s.me);
  if (el.hidden) return;
  const name = s.profile?.name || 'WhatsApp conectado';
  const pic = s.profile?.picture;
  el.innerHTML = `${pic ? `<img src="${esc(pic)}" alt="" referrerpolicy="no-referrer">` : `<span class="avatar">${esc(name.charAt(0).toUpperCase())}</span>`}
    <span><b>${esc(name)}</b><span>${esc(formatPhone(s.me))}</span></span><span class="pill ok">Conectado</span>`;
}

// ---- WhatsApps de envio (2 a 10) ----
let numbersHtml = '';
const HEALTH = { green: '🟢 Saudável', yellow: '🟡 Atenção', red: '🔴 Descansando' };
const numberInfo = (n) => (n.protected && !n.protectedSends ? 'Protegido: fica só como administrador dos grupos e não envia mensagens.' : [n.state === 'ready' && n.sends ? `${HEALTH[n.color]}. ${n.sentToday} de ${n.limit ?? 0} mensagens de campanha hoje.` : '',
  n.color === 'yellow' ? n.why : '',
  n.restUntil ? `Descansando até ${new Date(n.restUntil).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}. Depois volta com metade do limite.` : '',
  n.repeated ? 'Este número já está conectado em outro lugar daqui. Use um celular diferente.' : ''].filter(Boolean).join(' '));
function renderNumbers(list) {
  const by = Object.fromEntries(list.map((n) => [n.slot, n]));
  $('send-info').textContent = by[1] ? numberInfo(by[1]) : '';
  if (by.v) {
    $('check-sends').checked = by.v.sends;
    $('check-sends').parentElement.hidden = !by.v.enabled;
  }
  // Os já ligados e mais um lugar livre para conectar o próximo celular.
  const extras = list.filter((n) => !['1', 'v'].includes(n.slot));
  const free = extras.find((n) => !n.enabled);
  const html = extras.filter((n) => n.enabled || n === free).map(({ slot: s }) => {
    const n = by[s];
    const msg = n.state === 'ready' ? `Conectado no número ${formatPhone(n.me || '')}. ${numberInfo(n)}`
      : n.state === 'qr' ? 'No celular, abra o WhatsApp, toque em Aparelhos conectados, depois em Conectar aparelho, e aponte para o código:'
      : n.state === 'error' ? (n.error || 'Erro ao abrir o WhatsApp') + '. Toque em Reconectar.' : STATE_LABEL[n.state] || n.state;
    return `<section class="conn-box"><h3>${esc(n.label)} <span class="opt">opcional</span></h3>
      <p class="note">${n.enabled ? esc(msg) : 'Conecte outro celular para dividir os envios. Dá para ter até 10 números.'}</p>
      ${n.enabled && n.state === 'qr' && n.qr ? `<img class="conn-qr" src="${esc(n.qr)}" alt="QR Code para conectar o ${esc(n.label)}">` : ''}
      <div class="dlg-actions">${n.enabled
        ? `<button class="soft" type="button" data-num="${s}" data-acao="reconectar">Reconectar</button><button class="soft danger" type="button" data-num="${s}" data-acao="trocar">Trocar número</button><button class="soft danger" type="button" data-num="${s}" data-acao="remover">Remover</button>`
        : `<button class="primary" type="button" data-num="${s}" data-acao="conectar">Conectar ${esc(n.label)}</button>`}</div></section>`;
  }).join('');
  // Só redesenha quando muda, para não perder o foco a cada atualização.
  if (html !== numbersHtml) $('conn-extras').innerHTML = numbersHtml = html;
}
async function numberAction(slot, acao) {
  try { renderNumbers((await send(`api/numeros/${slot}/${acao}`, 'POST')).numbers); } catch (err) { toast(err.message, true); }
  refreshStatus();
}
$('conn-extras').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-num]');
  if (!b) return;
  const { num, acao } = b.dataset;
  connAutoOpened = false; // foi aberta de propósito: não fecha sozinha
  if (acao === 'trocar' || acao === 'remover') {
    const ok = await confirmBox(acao === 'trocar' ? 'Trocar número' : 'Remover WhatsApp', acao === 'trocar' ? `Desconectar o WhatsApp ${num}? Você vai ler um QR Code novo com o outro celular.` : `Desconectar e remover o WhatsApp ${num}? As campanhas seguem pelos outros.`, 'Desconectar');
    if (!$('dlg-conn').open) $('dlg-conn').showModal();
    if (!ok) return;
  }
  numberAction(num, acao);
});
$('check-sends').onchange = (e) => numberAction('v', e.target.checked ? 'enviar' : 'nao_enviar');

// ---- WhatsApp verificador ----
function renderChecker(c) {
  checkerState = c;
  $('btn-check-connect').hidden = c.enabled;
  $('btn-check-restart').hidden = $('btn-check-disconnect').hidden = !c.enabled;
  renderProfile('check-profile', c);
  const qr = $('check-qr');
  qr.hidden = !(c.enabled && c.state === 'qr' && c.qr);
  if (!qr.hidden) qr.src = c.qr;
  $('check-msg').textContent = !c.enabled ? 'Não conectado.'
    : c.state === 'qr' ? 'Leia este QR Code com o celular do número verificador (não use um número de envio):'
    : c.state === 'ready' ? '' : c.state === 'error' ? (c.error || 'Erro ao abrir') + '. Toque em Reconectar.' : STATE_LABEL[c.state] || c.state;
}
$('btn-check-connect').onclick = async () => {
  try { await send('api/checker/connect', 'POST'); refreshStatus(); } catch (err) { toast(err.message, true); }
};
$('btn-check-restart').onclick = () => { api('api/checker/restart', { method: 'POST' }).catch((e) => toast(e.message, true)); setTimeout(refreshStatus, 500); };
$('btn-check-disconnect').onclick = async () => {
  if (!(await confirmBox('Desconectar verificador', 'Desconectar o WhatsApp verificador? Os números já conferidos continuam marcados.', 'Desconectar'))) return;
  $('dlg-conn').showModal();
  await send('api/checker/disconnect', 'POST');
  refreshStatus();
};

// ---- Verificar números (página própria) ----
let verifyJob = null;
let verifyItems = [];
let checkerState = { enabled: false };
function renderVerify(job) {
  const was = verifyJob?.state === 'running';
  verifyJob = job;
  if (!$('view-verificar').hidden) {
    renderVerifyRun();
    if (job?.state === 'running' || was) loadVerify(false);
  }
}
function renderVerifyRun() {
  const c = checkerState;
  const ready = c.enabled && c.state === 'ready';
  $('v-checker').innerHTML = ready
    ? `<span class="pill ok">Verificador conectado</span> <b>${esc(c.profile?.name || '')}</b> <span class="note">${esc(formatPhone(c.me || ''))}</span>`
    : `<span class="pill paused">Verificador ${c.enabled ? 'conectando' : 'não conectado'}</span> <span class="note">Use um número que você pode perder. </span>`;
  $('btn-v-conn').hidden = ready;
  const j = verifyJob;
  const pending = verifyItems.filter((i) => i.status === 'pending').length;
  const running = j?.state === 'running';
  $('btn-v-start').textContent = running ? 'Parar' : 'Começar a verificar';
  $('btn-v-start').className = running ? 'soft danger' : 'primary';
  $('btn-v-start').disabled = !running && (!ready || !pending);
  const total = running ? j.done + pending : 0;
  $('v-bar').style.width = total ? `${Math.round((j.done / total) * 100)}%` : '0';
  $('v-progress').textContent = running
    ? `Verificando: ${j.done} conferido(s) nesta rodada (${j.valid} com WhatsApp, ${j.invalid} sem). Faltam ${pending}, cerca de ${Math.max(1, Math.ceil((pending * 4.5) / 60))} min. Pode fechar a página.`
    : j && j.state !== 'running'
      ? `Última rodada ${j.state === 'done' ? 'concluída' : 'interrompida'}: ${j.done} conferido(s), ${j.valid} com WhatsApp, ${j.invalid} sem.${j.message ? ' ' + j.message : ''}`
      : pending ? `${pending} número(s) esperando. Leva uns 4 s por número.` : 'Ponha números na fila para começar.';
}
async function loadVerify(full = true) {
  const r = await api('api/verify');
  verifyItems = r.items;
  verifyJob = r.job;
  const by = { pending: [], valid: [], invalid: [] };
  for (const i of verifyItems) by[i.status]?.push(i);
  const nameOf = (i) => i.name || i.contact_name || i.wa_name;
  const line = (i, extra = '') => `<li data-vid="${i.id}">${extra}<span class="v-who"><b>${esc(nameOf(i) || 'Sem nome')}</b><span>${esc(formatPhone(i.phone))}</span></span>`;
  $('vc-pending').innerHTML = by.pending.map((i) => `${line(i)}<button class="quiet" data-v-del="${i.id}" aria-label="Tirar da fila">✕</button></li>`).join('') || '<li class="empty-line">Nada na fila.</li>';
  // Não redesenha enquanto você digita um nome; mantém os marcados.
  if (!$('vc-valid').contains(document.activeElement)) {
    const onlyNoName = $('vc-noname').checked;
    const checked = new Set([...document.querySelectorAll('#vc-valid .v-sel:checked')].map((b) => Number(b.value)));
    const last = Number(localStorage.getItem('zf-last-open') || 0);
    $('vc-valid').innerHTML = by.valid.filter((i) => !onlyNoName || !nameOf(i)).map((i) => `<li data-vid="${i.id}" class="${i.id === last ? 'last' : ''}">
      <input type="checkbox" class="v-sel" value="${i.id}" ${checked.has(i.id) ? 'checked' : ''} aria-label="Marcar ${esc(formatPhone(i.phone))}">
      <span class="v-who">
        <input class="v-name" data-v-edit="${i.id}" value="${esc(nameOf(i) || '')}" placeholder="Sem nome: escreva aqui" maxlength="80" aria-label="Nome de ${esc(formatPhone(i.phone))}">
        <span>${esc(formatPhone(i.phone))}${i.wa_name && !i.name ? ' · <span class="st checked">nome do WhatsApp</span>' : ''}${i.contact_id ? ' · <span class="st sent">contato</span>' : ''}</span>
      </span>
      <a class="wa-open" href="${esc(waLink(i.phone))}" target="zapfuse-wa" rel="noopener" data-v-open="${i.id}" aria-label="Abrir ${esc(formatPhone(i.phone))} no WhatsApp"><i class="fa-brands fa-whatsapp" aria-hidden="true"></i>WhatsApp</a>
    </li>`).join('') || '<li class="empty-line">Ninguém ainda.</li>';
  }
  $('vc-invalid').innerHTML = by.invalid.map((i) => `${line(i)}<button class="quiet" data-v-del="${i.id}" aria-label="Tirar da lista">✕</button></li>`).join('') || '<li class="empty-line">Ninguém.</li>';
  $('vc-pending-n').textContent = by.pending.length;
  $('vc-valid-n').textContent = by.valid.length;
  $('vc-invalid-n').textContent = by.invalid.length;
  $('vc-valid-all').checked = false;
  renderVerifyRun();
}
$('btn-v-conn').onclick = () => { connAutoOpened = false; $('dlg-conn').showModal(); };
$('btn-v-start').onclick = async () => {
  try {
    verifyJob = await send(verifyJob?.state === 'running' ? 'api/verify/stop' : 'api/verify/start', 'POST');
    loadVerify();
  } catch (err) { toast(err.message, true); }
};
$('btn-v-add').onclick = async () => {
  const text = $('v-text').value;
  if (!text.trim()) return;
  const r = await send('api/verify/add', 'POST', { text });
  $('v-add-result').textContent = `${r.added} na fila${r.existing ? `, ${r.existing} já estava(m) na lista` : ''}${r.invalid.length ? `, ${r.invalid.length} linha(s) sem número válido` : ''}.`;
  $('v-text').value = r.invalid.join('\n');
  loadVerify();
};
$('btn-v-contacts').onclick = async () => {
  const r = await send('api/verify/add', 'POST', { fromContacts: true });
  $('v-add-result').textContent = r.total ? `${r.added} contato(s) entraram na fila.` : 'Todos os seus contatos já foram verificados.';
  loadVerify();
};
$('vc-noname').onchange = () => loadVerify();

// Abre a conversa (não envia nada): no celular o app; no computador o WhatsApp Web, sempre na mesma aba.
const isMobile = () => matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
const waLink = (phone) => (isMobile() ? `https://wa.me/${phone}` : `https://web.whatsapp.com/send?phone=${phone}`);
$('vc-valid').addEventListener('click', (e) => {
  const a = e.target.closest('[data-v-open]');
  if (!a) return;
  localStorage.setItem('zf-last-open', a.dataset.vOpen);
  localStorage.setItem('zf-last-open-at', String(Date.now()));
  document.querySelectorAll('#vc-valid li.last').forEach((li) => li.classList.remove('last'));
  a.closest('li').classList.add('last');
});
// Nome digitado na lista: salva sozinho (Enter ou ao sair do campo).
$('vc-valid').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('.v-name')) { e.preventDefault(); e.target.blur(); }
});
$('vc-valid').addEventListener('change', async (e) => {
  const input = e.target.closest('[data-v-edit]');
  if (!input) return;
  const li = input.closest('li');
  try {
    await send('api/verify/' + input.dataset.vEdit, 'PUT', { name: input.value });
    const item = verifyItems.find((i) => i.id === Number(input.dataset.vEdit));
    if (item) item.name = input.value.trim() || null;
    li.classList.remove('saved');
    void li.offsetWidth;
    li.classList.add('saved');
  } catch (err) { toast(err.message, true); }
});
// Voltou do WhatsApp: mostra o último aberto e deixa o campo do nome pronto para digitar.
window.addEventListener('focus', () => {
  if ($('view-verificar').hidden || Date.now() - Number(localStorage.getItem('zf-last-open-at') || 0) > 15 * 60000) return;
  const li = document.querySelector('#vc-valid li.last');
  if (!li) return;
  li.scrollIntoView({ block: 'center', behavior: 'smooth' });
  const input = li.querySelector('.v-name');
  // Já com o texto selecionado: é só digitar o nome por cima.
  if (input) { input.focus({ preventScroll: true }); input.select(); }
});
$('vc-valid-all').onchange = (e) => document.querySelectorAll('#vc-valid .v-sel').forEach((b) => (b.checked = e.target.checked));
$('btn-v-save').onclick = async () => {
  const ids = [...document.querySelectorAll('#vc-valid .v-sel:checked')].map((b) => Number(b.value));
  const n = ids.length || verifyItems.filter((i) => i.status === 'valid').length;
  if (!n) return toast('Ninguém com WhatsApp para salvar', true);
  await loadTags();
  const r = await ask('Salvar como contatos', `<p>${ids.length ? `Salvar os ${ids.length} marcado(s)` : `Salvar todos os ${n}`} como contatos. Sem nome? Use o do WhatsApp quando houver; dá para pôr depois.</p>
    <label for="ask-vtags">Etiquetas <span class="opt">opcional</span></label><input id="ask-vtags" name="tags" type="text" list="tag-list" placeholder="verificados">`, 'Salvar');
  if (!r) return;
  const res = await send('api/verify/save', 'POST', { ids, tags: r.tags });
  toast(`${res.added} novo(s) contato(s)${res.existing ? `, ${res.existing} já existia(m)` : ''}`);
  loadVerify();
};
$('btn-v-names').onclick = async () => {
  const b = $('btn-v-names');
  b.disabled = true;
  try {
    const r = await send('api/verify/retry-names', 'POST');
    toast(!r.found && !r.requeued ? 'Todos já têm nome'
      : `${r.found} nome(s) encontrado(s) agora${r.requeued ? `; ${r.requeued} voltaram para a fila para tentar de novo` : ''}`);
  } catch (err) { toast(err.message, true); }
  b.disabled = false;
  loadVerify();
};
// Contatos sem nome: procura o nome que os seus WhatsApps já conhecem (marcados ou todos sem nome).
$('btn-find-names').onclick = async () => {
  const b = $('btn-find-names');
  const ids = selectedContacts();
  const n = ids.length ? contacts.filter((c) => ids.includes(c.id) && !c.name).length : contacts.filter((c) => !c.name).length;
  if (!n) return toast(ids.length ? 'Os marcados já têm nome' : 'Todos os contatos já têm nome');
  b.disabled = true;
  b.textContent = 'Buscando...';
  try {
    const r = await send('api/contacts/find-names', 'POST', { ids });
    const left = r.total - r.found;
    toast(`${r.found} de ${r.total} contato(s) sem nome ganharam nome.${left ? ` ${left} continuam sem: o WhatsApp só mostra o nome de quem já falou com você, está num grupo em comum ou é conta comercial.` : ''}`, false);
    loadContacts();
  } catch (err) { toast(err.message, true); }
  b.disabled = false;
  b.textContent = 'Buscar nomes';
};
$('btn-v-copy').onclick = () => {
  const list = verifyItems.filter((i) => i.status === 'invalid').map((i) => i.phone).join('\n');
  navigator.clipboard.writeText(list).then(() => toast('Números copiados'));
};
$('view-verificar').addEventListener('click', async (e) => {
  const clear = e.target.closest('[data-v-clear]');
  const del = e.target.closest('[data-v-del]');
  const name = e.target.closest('[data-v-name]');
  if (clear) {
    const label = { pending: 'a fila "A verificar"', valid: 'a coluna "Têm WhatsApp"', invalid: 'a coluna "Sem WhatsApp"' }[clear.dataset.vClear];
    if (!(await confirmBox('Limpar', `Limpar ${label}? Os contatos já salvos não mudam.`, 'Limpar'))) return;
    try { await send('api/verify/clear', 'POST', { status: clear.dataset.vClear }); } catch (err) { toast(err.message, true); }
    loadVerify();
  }
  if (del) { await send('api/verify/' + del.dataset.vDel, 'DELETE'); loadVerify(); }
  if (name) {
    const r = await ask('Pôr nome', '<label for="ask-vname">Nome</label><input id="ask-vname" name="name" type="text" maxlength="80" required>', 'Salvar');
    if (!r) return;
    await send('api/verify/' + name.dataset.vName, 'PUT', { name: r.name });
    loadVerify();
  }
});
$('btn-verify').onclick = async () => {
  const r = await send('api/verify/add', 'POST', { fromContacts: true });
  toast(r.total ? `${r.added} contato(s) na fila de verificação` : 'Todos os contatos já foram verificados');
  location.hash = '#verificar';
};

$('badge').onclick = () => { connAutoOpened = false; $('dlg-conn').showModal(); };
$('btn-restart').onclick = () => {
  toast('Reiniciando o WhatsApp...');
  api('api/whatsapp/restart', { method: 'POST' }).catch((e) => toast(e.message, true));
  setTimeout(refreshStatus, 500);
};
$('btn-logout').onclick = async () => {
  if (!(await confirmBox('Trocar número', 'Desconectar o WhatsApp atual? Você vai ler um QR Code novo com o outro celular.', 'Desconectar'))) return;
  $('dlg-conn').showModal();
  api('api/whatsapp/logout', { method: 'POST' }).catch((e) => toast(e.message, true));
  setTimeout(refreshStatus, 500);
};

// ---- Hoje ----
async function loadDashboard() {
  try {
    dash = await api('api/dashboard');
  } catch { return; }
  const d = dash;
  $('today-hero').dataset.health = d.health;
  $('health-text').textContent = d.healthText;
  $('today-sent').textContent = d.sentToday;
  $('today-limit').textContent = d.limit;
  const btn = $('btn-auto');
  btn.textContent = d.autoOn ? 'Desligar envio automático' : 'Ligar envio automático';
  btn.setAttribute('aria-pressed', String(d.autoOn));
  btn.classList.toggle('on', d.autoOn);
  $('btn-resume').hidden = !d.paused;
  tickNext();
  $('warmup-note').textContent = d.warmup && d.warmupLevel < d.dailyLimit
    ? `Hoje até ${d.warmupLevel} (cada WhatsApp sobe um pouco por dia até ${d.dailyLimit}).`
    : '';
  $('today-windows').innerHTML = d.windows.map((w) => {
    const pct = w.quota ? Math.min(100, Math.round((w.sent / w.quota) * 100)) : 0;
    return `<li><span class="w-time">${esc(w.start)}–${esc(w.end)}</span><span class="w-bar"><span style="width:${pct}%"></span></span><span class="w-n">${w.sent} de ${w.quota}</span></li>`;
  }).join('');
  const todayActions = (kind, id, done) => (done ? '' : `<span class="today-actions">
      <button class="soft" data-today-send="${kind}:${id}">Enviar agora</button>
      <button class="quiet danger" data-today-cancel="${kind}:${id}">${kind === 'rec' ? 'Pular hoje' : 'Cancelar'}</button></span>`);
  const todayItems = [
    ...d.schedulesToday.map((s) => ({ time: s.time, html: `<li><b class="time">${esc(s.time)}</b><span><b>${esc(s.name)}</b><small>Recorrente · ${esc(s.target)}${s.mode !== 'fixed' ? ` · ${s.unused} conteúdo(s) restante(s)` : ''}</small></span><span class="pill ${s.sent ? 'ok' : s.skipped ? 'paused' : ''}">${s.sent ? 'Enviado' : s.skipped ? 'Hoje não' : 'Aguardando'}</span>${todayActions('rec', s.id, s.sent || s.skipped)}</li>` })),
    ...(d.postsToday || []).map((p) => ({ time: p.time, html: `<li><b class="time">${esc(p.time)}</b><span><b>${esc(p.target)}</b><small>${esc(p.text || '')}${p.media ? ` · ${p.media} mídia(s)` : ''}</small></span><span class="pill ${p.status === 'sent' ? 'ok' : p.status === 'failed' ? 'paused' : ''}">${p.status === 'sent' ? 'Enviado' : p.status === 'failed' ? 'Não saiu' : 'Aguardando'}</span>${todayActions('post', p.id, p.status !== 'pending')}</li>` })),
  ].sort((a, b) => (a.time < b.time ? -1 : 1));
  $('today-schedules').innerHTML = todayItems.length ? todayItems.map((i) => i.html).join('') : '<li class="empty-line">Nada agendado para hoje.</li>';
  $('events').innerHTML = d.events.length
    ? d.events.map((e) => `<li class="ev ${esc(e.level)}"><time>${esc(shortDate(e.created_at))}</time><span>${esc(e.message)}</span></li>`).join('')
    : '<li class="empty-line">Nada por enquanto.</li>';
  try {
    const { campaigns: list } = await api('api/campaigns');
    const active = list.filter((c) => c.status === 'active');
    $('today-campaigns').innerHTML = active.length
      ? active.map((c) => `<li><span><b>${esc(c.name)}</b><small>${c.sent} de ${c.total} enviados · ${c.pending} na fila${c.replied ? ` · ${c.replied} resposta(s)` : ''}</small></span><a class="link" href="#campanhas" data-open-campaign="${c.id}">Abrir</a></li>`).join('')
      : '<li class="empty-line">Nenhuma campanha ativa. <a class="link" href="#campanhas">Ativar uma</a></li>';
  } catch {}
}
function tickNext() {
  const d = dash;
  if (!d) return;
  const el = $('today-next');
  if (!d.autoOn) el.textContent = 'Envio automático desligado. Os agendamentos continuam saindo normalmente.';
  else if (d.paused) el.textContent = `Pausado até ${whenText(d.pauseUntil)}.`;
  else if (!d.pending) el.textContent = 'Nenhuma campanha ativa com pessoas na fila.';
  else if (d.nextAt) {
    const secs = Math.max(0, Math.round((d.nextAt - Date.now()) / 1000));
    el.textContent = secs > 90 ? `Próxima mensagem ${whenText(d.nextAt)}.` : `Próxima mensagem em ${secs} s.`;
  } else if (d.nextOpen) el.textContent = `Fora do horário ou cota do período cumprida. Volta ${whenText(d.nextOpen)}.`;
  else if (d.canSend) el.textContent = 'Preparando a próxima mensagem...';
  else el.textContent = 'Sem horário de envio configurado nos próximos dias. Confira os Ajustes.';
}
setInterval(tickNext, 1000);
// Agendamentos de hoje: adiantar (enviar agora) ou cancelar/pular.
$('today-schedules').addEventListener('click', async (e) => {
  const sendBtn = e.target.closest('[data-today-send]');
  const cancelBtn = e.target.closest('[data-today-cancel]');
  const btn = sendBtn || cancelBtn;
  if (!btn) return;
  const [kind, id] = (btn.dataset.todaySend || btn.dataset.todayCancel).split(':');
  try {
    if (sendBtn) {
      if (!(await confirmBox('Enviar agora', kind === 'rec' ? 'Mandar agora o conteúdo de hoje? Ele não sai de novo no horário marcado.' : 'Mandar este envio agora, antes do horário?', 'Enviar agora'))) return;
      btn.disabled = true;
      btn.textContent = 'Enviando...';
      await send(kind === 'rec' ? `api/schedules/${id}/run` : `api/posts/${id}/send-now`, 'POST', kind === 'rec' ? { adiantar: true } : {});
      toast('✅ Enviado');
    } else {
      if (!(await confirmBox(kind === 'rec' ? 'Pular hoje' : 'Cancelar envio', kind === 'rec' ? 'Não mandar este recorrente hoje? Amanhã ele volta normalmente.' : 'Cancelar este envio programado?', kind === 'rec' ? 'Pular hoje' : 'Cancelar envio'))) return;
      await send(kind === 'rec' ? `api/schedules/${id}/skip-today` : 'api/posts/cancel', 'POST', kind === 'rec' ? {} : { ids: [Number(id)] });
      toast(kind === 'rec' ? 'Pulado hoje' : 'Envio cancelado');
    }
  } catch (err) { toast(err.message, true); }
  loadDashboard();
});

$('btn-auto').onclick = async () => {
  const on = !dash?.autoOn;
  if (on && waState !== 'ready') toast('Atenção: o WhatsApp não está conectado. Os envios começam quando conectar.', true);
  try {
    dash = await send('api/auto', 'POST', { on });
    loadDashboard();
    toast(on ? 'Envio automático ligado. Pode fechar a página: ele continua.' : 'Envio automático desligado.');
  } catch (err) { toast(err.message, true); }
};
$('btn-resume').onclick = async () => {
  if (!(await confirmBox('Retomar agora', 'O WhatsApp barrou ou houve falhas há pouco. Retomar antes da hora aumenta o risco de bloqueio. Retomar mesmo assim?', 'Retomar'))) return;
  await send('api/settings', 'PUT', { clearPause: true });
  loadDashboard();
};
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-open-campaign]');
  if (a) { e.preventDefault(); location.hash = '#campanhas'; setTimeout(() => openCampaign(Number(a.dataset.openCampaign)), 50); }
});

// ---- Campanhas ----
async function loadCampaigns() {
  ({ campaigns } = await api('api/campaigns'));
  loadRitmoLine();
  $('campaigns').innerHTML = campaigns.length ? campaigns.map((c) => {
    const pct = c.total ? Math.round((c.sent / c.total) * 100) : 0;
    return `<button class="camp-card" type="button" data-camp="${c.id}">
      <span class="camp-top"><b>${esc(c.name)}</b><span class="pill ${c.status}">${CAMP_LABEL[c.status]}</span></span>
      <span class="camp-text">${esc((c.text || 'Sem mensagem ainda').slice(0, 140))}</span>
      <span class="bar"><span style="width:${pct}%"></span></span>
      <span class="camp-nums">${c.sent} de ${c.total} enviados · ${c.pending} na fila${c.replied ? ` · ${c.replied} resposta(s)` : ''}${c.failed ? ` · ${c.failed} não enviado(s)` : ''}</span>
      ${c.last || c.next ? `<span class="camp-live">${c.last ? `<span><i class="fa-solid fa-check" aria-hidden="true"></i> Último: <b>${progWho(c.last)}</b> ${progAgo(c.last.quando)}</span>` : ''}${c.next && c.status === 'active' ? `<span><i class="fa-solid fa-paper-plane" aria-hidden="true"></i> Próximo: <b>${progWho(c.next)}</b></span>` : ''}</span>` : ''}
    </button>`;
  }).join('') : '<p class="empty">Nenhuma campanha. Crie a primeira.</p>';
  clearTimeout(listTimer);
  if (campaigns.some((c) => c.status === 'active')) listTimer = setTimeout(() => { if (!$('campaign-list-view').hidden && !$('view-campanhas').hidden) loadCampaigns(); }, 30000);
}
let listTimer = null;
$('campaigns').onclick = (e) => {
  const b = e.target.closest('[data-camp]');
  if (b) openCampaign(Number(b.dataset.camp));
};
$('btn-new-campaign').onclick = async () => {
  const r = await ask('Nova campanha', '<label for="ask-name">Nome</label><input id="ask-name" name="name" type="text" maxlength="80" required placeholder="Lançamento de dezembro">', 'Criar');
  if (!r) return;
  const c = await send('api/campaigns', 'POST', { name: r.name });
  openCampaign(c.id);
};

async function openCampaign(id) {
  currentCampaign = await api('api/campaigns/' + id);
  $('campaign-list-view').hidden = true;
  $('campaign-editor').hidden = false;
  const c = currentCampaign;
  $('camp-name').value = c.name;
  $('camp-text').value = c.text || '';
  $('camp-order').value = String(c.image_first);
  $('camp-saved').textContent = '';
  renderCampaignHead();
  showCampaignImage();
  itemFilter = 'pending';
  setItemTab();
  await loadItems();
  refreshCampDiag();
  refreshCampProgress();
  window.scrollTo(0, 0);
}
function closeCampaign() {
  currentCampaign = null;
  $('campaign-list-view').hidden = false;
  $('campaign-editor').hidden = true;
}
$('btn-camp-back').onclick = async () => { await saveCampaign(); closeCampaign(); loadCampaigns(); };

// Caixa "por que não está enviando" (WhatsApp e canais). started: resposta do botão Iniciar envios.
function renderSendDiag(el, d, started = false) {
  el.hidden = false;
  const ok = d.pode_enviar;
  const quando = d.proximo_envio ? ` Próximo envio por volta de ${esc(d.proximo_envio)}.` : '';
  el.className = 'send-diag ' + (ok ? 'ok' : 'warn');
  el.innerHTML = ok
    ? `<p><i class="fa-solid fa-circle-check" aria-hidden="true"></i> <b>${started ? 'Envios iniciados.' : 'Enviando.'}</b>${d.enviados_hoje != null ? ` ${esc(d.enviados_hoje)} de ${esc(d.limite_hoje)} hoje.` : ''}${quando}</p>`
    : `<p><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> <b>${started ? 'Pedi para começar, mas ainda falta:' : 'Os envios não estão saindo porque:'}</b></p><ul>${d.bloqueios.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>`;
}
// Andamento: barra, último enviado, próximo, últimos envios e a seguir. Atualiza sozinho com a campanha ativa.
const progHm = (t) => (t ? String(t).slice(11, 16) : '');
const progDay = (t) => { if (!t) return ''; const d = String(t).slice(0, 10); const hoje = new Date().toLocaleDateString('sv-SE'); return d === hoje ? 'hoje' : `${d.slice(8, 10)}/${d.slice(5, 7)}`; };
const progAgo = (t) => { if (!t) return ''; const min = Math.round((Date.now() - new Date(String(t).replace(' ', 'T')).getTime()) / 60000); return min < 1 ? 'agora' : min < 60 ? `há ${min} min` : min < 1440 ? `há ${Math.floor(min / 60)} h` : `há ${Math.floor(min / 1440)} d`; };
const progWho = (x) => esc(x.nome || (x.telefone ? formatPhone(x.telefone) : 'Sem nome'));
function renderProgress(el, p) {
  el.hidden = false;
  const pct = (n) => (p.total ? Math.round((n / p.total) * 1000) / 10 : 0);
  const done = p.enviados + p.falhas + (p.pulados || 0);
  const last = p.recentes.find((r) => r.status === 'sent');
  const next = p.a_seguir[0];
  const nextNote = (x) => (x.livre_em ? `em descanso até ${progDay(x.livre_em)} ${progHm(x.livre_em)}` : x.nova_tentativa_ms ? `nova tentativa às ${new Date(x.nova_tentativa_ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : x.fora_da_janela_24h ? 'fora da janela de 24h (será pulado)' : '');
  const parado = /^parado|pausada/.test(p.proximo_envio);
  el.innerHTML = `
    <div class="prog-head"><h2 id="h-prog">Andamento</h2><p><b>${num(p.enviados)}</b> de ${num(p.total)} enviados (${Math.round(pct(p.enviados))}%)${p.limite_hoje ? ` · ${num(p.enviados_hoje)} de ${num(p.limite_hoje)} hoje` : ''}</p></div>
    <div class="prog-bar" role="img" aria-label="${num(p.enviados)} enviados, ${num(p.falhas)} falhas, ${num(p.na_fila)} na fila"><i class="sent" style="width:${pct(p.enviados)}%"></i><i class="fail" style="width:${pct(p.falhas + (p.pulados || 0))}%"></i></div>
    <p class="prog-legend"><span class="k sent"></span>${num(p.enviados)} ${p.enviados === 1 ? 'enviado' : 'enviados'} <span class="k fail"></span>${num(p.falhas)} ${p.falhas === 1 ? 'falha' : 'falhas'}${p.pulados ? ` <span class="k fail"></span>${num(p.pulados)} ${p.pulados === 1 ? 'pulado' : 'pulados'}` : ''} <span class="k pend"></span>${num(p.na_fila)} na fila${p.responderam ? ` · ${num(p.responderam)} ${p.responderam === 1 ? 'respondeu' : 'responderam'}` : ''}</p>
    <div class="prog-now">
      <div class="prog-tile"><small>Último enviado</small>${last ? `<b><i class="fa-solid fa-check" aria-hidden="true"></i> ${progWho(last)}</b><span>${progAgo(last.quando)} · ${progDay(last.quando)} ${progHm(last.quando)}</span>` : '<b class="muted">Nenhum ainda</b>'}</div>
      <div class="prog-tile next${parado ? ' stopped' : ''}"><small>Próximo</small>${next ? `<b><i class="fa-solid ${parado ? 'fa-pause' : 'fa-paper-plane'}" aria-hidden="true"></i> ${progWho(next)}</b><span>${esc(nextNote(next) || p.proximo_envio)}</span>` : `<b class="muted">${done && !p.na_fila ? 'Campanha concluída' : 'Fila vazia'}</b>`}</div>
    </div>
    <div class="prog-cols">
      <div><h3>Últimos envios</h3><ol class="prog-feed">${p.recentes.map((r) => `<li class="${r.status}"><time>${progDay(r.quando) === 'hoje' ? progHm(r.quando) : `${progDay(r.quando)} ${progHm(r.quando)}`}</time><i class="fa-solid ${r.status === 'sent' ? 'fa-check' : r.status === 'skipped' ? 'fa-forward' : 'fa-xmark'}" aria-hidden="true"></i><span>${progWho(r)}${r.status !== 'sent' && r.erro ? `<small>${esc(r.erro)}</small>` : ''}</span><span class="sr-only">${r.status === 'sent' ? 'enviado' : r.status === 'skipped' ? 'pulado' : 'falhou'}</span></li>`).join('') || '<li class="empty-line">Nada enviado ainda.</li>'}</ol></div>
      <div><h3>A seguir</h3><ol class="prog-next">${p.a_seguir.map((x) => `<li><span>${progWho(x)}${nextNote(x) ? `<small>${esc(nextNote(x))}</small>` : ''}</span></li>`).join('') || '<li class="empty-line">Ninguém na fila.</li>'}</ol>${p.na_fila > p.a_seguir.length ? `<p class="note">e mais ${num(p.na_fila - p.a_seguir.length)} na fila</p>` : ''}</div>
    </div>`;
}
let progTimer = null;
async function refreshCampProgress() {
  clearTimeout(progTimer);
  const c = currentCampaign;
  if (!c || $('campaign-editor').hidden) return;
  try { renderProgress($('camp-progress'), await api(`api/campaigns/${c.id}/progress`)); } catch { return; }
  if (c.status === 'active') progTimer = setTimeout(refreshCampProgress, 15000);
}
async function refreshCampDiag() {
  const c = currentCampaign;
  if (!c || c.status !== 'active') { $('camp-diag').hidden = true; return; }
  try { renderSendDiag($('camp-diag'), await api('api/send-diagnosis')); } catch { /* só informativo */ }
}
$('btn-camp-start').onclick = async () => {
  const b = $('btn-camp-start');
  b.disabled = true;
  try {
    await saveCampaign();
    const d = await send(`api/campaigns/${currentCampaign.id}/start`, 'POST');
    currentCampaign = await api('api/campaigns/' + currentCampaign.id);
    renderCampaignHead();
    renderSendDiag($('camp-diag'), d, true);
    refreshCampProgress();
  } catch (err) { toast(err.message, true); } finally { b.disabled = false; }
};
function renderCampaignHead() {
  const c = currentCampaign;
  $('camp-status').textContent = CAMP_LABEL[c.status];
  $('camp-status').className = 'pill ' + c.status;
  $('btn-camp-toggle').textContent = c.status === 'active' ? 'Pausar' : 'Ativar';
  $('btn-camp-start').hidden = !c.pending;
  $('camp-counts').textContent = `${c.total} na campanha: ${c.pending} na fila, ${c.sent} enviados${c.replied ? `, ${c.replied} responderam` : ''}${c.failed ? `, ${c.failed} não enviados` : ''}.`;
}
// Mídias da campanha: as da biblioteca (na ordem) e, em campanhas antigas, a imagem de antes.
function campaignMediaList() {
  const c = currentCampaign;
  const list = (c.media || []).map((m) => ({ ...m, lib: true }));
  if (c.imageUrl) list.unshift({ id: 'old', kind: 'image', name: 'Imagem (versão anterior)', url: c.imageUrl, size: 0 });
  return list;
}
function showCampaignImage() {
  const list = campaignMediaList();
  $('camp-media').innerHTML = list.length ? list.map((m, i) => `<li>
      <span class="cm-thumb ${m.kind}">${mediaThumb(m)}</span>
      <span class="cm-name"><b>${esc(m.name)}</b><small>${KIND_LABEL[m.kind] || 'Arquivo'}${m.size ? ' · ' + fmtSize(m.size) : ''}</small></span>
      ${m.lib && i > (c0(list)) ? `<button class="quiet" type="button" data-cm-up="${m.id}" aria-label="Subir"><i class="fa-solid fa-arrow-up" aria-hidden="true"></i></button>` : ''}
      <button class="quiet danger" type="button" data-cm-remove="${m.id}">Tirar</button>
    </li>`).join('') : '<li class="empty-line">Sem mídia: vai só o texto.</li>';
  renderPhone();
}
const c0 = (list) => (list[0]?.id === 'old' ? 1 : 0);
const campMediaIds = () => (currentCampaign.media || []).map((m) => m.id);
async function setCampaignMedia(ids) {
  currentCampaign = await send('api/campaigns/' + currentCampaign.id, 'PUT', { mediaIds: ids });
  showCampaignImage();
}
$('camp-media').onclick = async (e) => {
  const rm = e.target.closest('[data-cm-remove]');
  const up = e.target.closest('[data-cm-up]');
  if (rm) {
    if (rm.dataset.cmRemove === 'old') { currentCampaign = await send(`api/campaigns/${currentCampaign.id}/image`, 'DELETE'); showCampaignImage(); return; }
    await setCampaignMedia(campMediaIds().filter((id) => id !== Number(rm.dataset.cmRemove)));
  }
  if (up) {
    const ids = campMediaIds();
    const i = ids.indexOf(Number(up.dataset.cmUp));
    if (i > 0) { [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; await setCampaignMedia(ids); }
  }
};
$('btn-camp-pick').onclick = () => $('camp-image-input').click();
// Arquivo novo: vai para a biblioteca e entra na campanha.
$('camp-image-input').onchange = async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length) return;
  toast(`Enviando ${files.length} arquivo(s)...`);
  const ids = campMediaIds();
  for (const f of files) {
    const fd = new FormData();
    fd.append('files', f);
    try {
      const r = await fetch('api/media', { method: 'POST', body: fd }).then((x) => x.json());
      if (r.media?.[0]) ids.push(r.media[0].id);
      else toast(r.errors?.[0] || r.error || 'Não deu para enviar ' + f.name, true);
    } catch (err) { toast(err.message, true); }
  }
  await setCampaignMedia(ids);
  toast('Mídia adicionada à campanha');
};
// Escolher da biblioteca: marcar várias e incluir no fim da lista.
$('btn-camp-library').onclick = async () => {
  const { media: all } = await api('api/media');
  const have = new Set(campMediaIds());
  const options = all.filter((m) => !have.has(m.id));
  if (!options.length) return toast(all.length ? 'Todas as mídias da biblioteca já estão nesta campanha' : 'A biblioteca está vazia: use "Enviar arquivo"', true);
  const pending = ask('Escolher da biblioteca', `<input type="search" id="pick-search" placeholder="Buscar pelo nome" autocomplete="off">
      <div class="pick-grid">${options.map((m) => `<label class="pick" data-name="${esc(m.name.toLowerCase())}"><input type="checkbox" name="media" value="${m.id}"><span class="cm-thumb ${m.kind}">${mediaThumb(m)}</span><small>${esc(m.name)}</small></label>`).join('')}</div>`, 'Incluir');
  $('pick-search').oninput = (ev) => {
    const q = ev.target.value.trim().toLowerCase();
    document.querySelectorAll('#ask-body .pick').forEach((el) => (el.hidden = q && !el.dataset.name.includes(q)));
  };
  const r = await pending;
  const picked = r ? r.all('media').map(Number) : [];
  if (!picked.length) return;
  await setCampaignMedia([...campMediaIds(), ...picked]);
};

let campSaveTimer = null;
async function saveCampaign() {
  if (!campSaveTimer || !currentCampaign) return;
  clearTimeout(campSaveTimer);
  campSaveTimer = null;
  try {
    currentCampaign = await send('api/campaigns/' + currentCampaign.id, 'PUT', { name: $('camp-name').value, text: $('camp-text').value });
    $('camp-saved').textContent = 'Salvo ✓';
    renderPhone();
  } catch (err) {
    $('camp-saved').textContent = 'Não salvou';
    toast(err.message, true);
  }
}
const queueSave = () => {
  $('camp-saved').textContent = 'Salvando...';
  clearTimeout(campSaveTimer);
  campSaveTimer = setTimeout(saveCampaign, 700);
  renderPhone();
};
$('camp-text').oninput = queueSave;
$('camp-name').oninput = queueSave;
$('var-chips').onclick = (e) => {
  const chip = e.target.closest('[data-var]');
  if (!chip) return;
  const t = $('camp-text');
  t.setRangeText(chip.dataset.var, t.selectionStart, t.selectionEnd, 'end');
  t.focus();
  queueSave();
};
$('camp-order').onchange = async () => {
  currentCampaign = await send('api/campaigns/' + currentCampaign.id, 'PUT', { imageFirst: $('camp-order').value === '1' });
  renderPhone();
};
$('btn-camp-toggle').onclick = async () => {
  await saveCampaign();
  const c = currentCampaign;
  const status = c.status === 'active' ? 'paused' : 'active';
  if (status === 'active' && !c.text.trim() && !c.image && !c.media_ids) return toast('Escreva a mensagem ou ponha uma mídia antes de ativar', true);
  if (status === 'active' && !c.pending) return toast('Coloque pessoas na fila antes de ativar', true);
  currentCampaign = await send('api/campaigns/' + c.id, 'PUT', { status });
  renderCampaignHead();
  refreshCampDiag();
  refreshCampProgress();
  const d = await api('api/dashboard');
  toast(status === 'active' ? (d.autoOn ? 'Campanha ativa. Ela entra no ritmo do envio automático.' : 'Campanha ativa. Ligue o envio automático na aba Hoje para começar.') : 'Campanha pausada.');
};
$('btn-camp-delete').onclick = async () => {
  if (!(await confirmBox('Apagar campanha', `Apagar "${currentCampaign.name}"? Os contatos continuam salvos; só a campanha some.`, 'Apagar'))) return;
  await send('api/campaigns/' + currentCampaign.id, 'DELETE');
  closeCampaign();
  loadCampaigns();
};

// Celular de prévia: a conversa como vai ficar para o primeiro da fila.
let previewContact = null;
function renderPhone() {
  if (!currentCampaign) return;
  const name = previewContact ? previewContact.name || formatPhone(previewContact.phone) : 'Contato';
  $('wa-name').textContent = name;
  $('wa-avatar').textContent = (previewContact?.name || '?').trim().charAt(0).toUpperCase() || '?';
  const time = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  $('wa-clock').textContent = time;
  const meta = `<span class="wa-meta">${time}<i class="fa-solid fa-check-double wa-ticks" aria-hidden="true"></i></span>`;
  const text = renderTemplate($('camp-text').value, previewContact?.name);
  const parts = [];
  if (text.trim()) parts.push(`<div class="wa-msg"><span class="wa-text">${esc(text)}</span>${meta}</div>`);
  for (const m of campaignMediaList()) parts.push(mediaBubble(m, meta));
  if ($('camp-order').value === '1' && text.trim()) parts.push(parts.shift()); // mídias antes do texto
  $('wa-chat').innerHTML = '<span class="wa-day">Hoje</span>' + (parts.join('') || '<p class="wa-hint">Escreva a mensagem ao lado para ver a prévia aqui.</p>');
}
// Mesmas regras do servidor (template.js), só para a prévia.
function renderTemplate(tpl, name, h = new Date().getHours()) {
  const period = h >= 5 && h < 12 ? 'Bom dia' : h >= 12 && h < 18 ? 'Boa tarde' : 'Boa noite';
  const tidy = (w) => (w && (w === w.toUpperCase() || w === w.toLowerCase()) ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : w || '');
  const full = String(name || '').trim().replace(/\s+/g, ' ');
  const first = tidy(full.split(' ')[0] || '');
  const fullTidy = full.split(' ').map((w) => (w.length > 2 ? tidy(w) : w.toLowerCase())).join(' ');
  let t = String(tpl || '')
    .replace(/\{\{?\s*(?:per[ií]odo|sauda[cç][aã]o)\s*\}?\}|\[\s*(?:per[ií]odo|sauda[cç][aã]o)\s*\]/gi, period)
    .replace(/\{\{?\s*nome[\s_-]*completo\s*\}?\}|\[\s*nome[\s_-]*completo\s*\]/gi, fullTidy ? fullTidy.replace(/^\S+/, first) : '')
    .replace(/\{\{?\s*(?:primeiro[\s_-]*)?nome\s*\}?\}|\[\s*(?:primeiro[\s_-]*)?nome\s*\]/gi, first);
  if (!full) t = t.replace(/[ \t]+([,.!?])/g, '$1').replace(/[ \t]{2,}/g, ' ');
  return t.trim();
}

function setItemTab() {
  document.querySelectorAll('#item-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.status === itemFilter));
}
$('item-tabs').onclick = (e) => {
  const b = e.target.closest('button[data-status]');
  if (!b) return;
  itemFilter = b.dataset.status;
  setItemTab();
  loadItems();
};
async function loadItems() {
  const c = currentCampaign;
  const [{ items }, fresh] = await Promise.all([api(`api/campaigns/${c.id}/items?status=${itemFilter}`), api('api/campaigns/' + c.id)]);
  currentCampaign = { ...fresh };
  renderCampaignHead();
  const pending = itemFilter === 'pending' ? items : (await api(`api/campaigns/${c.id}/items?status=pending`)).items;
  previewContact = pending[0] || null;
  renderPhone();
  $('item-rows').innerHTML = items.map((i) => {
    let status = `<span class="st ${i.status}">${ITEM_LABEL[i.status]}</span>`;
    if (i.replied_at) status += '<span class="st replied">Respondeu</span>';
    if (i.error) status += `<span class="err">${esc(i.error)}</span>`;
    if (i.status === 'pending' && i.error) status += '<span class="note">tenta de novo mais tarde</span>';
    const actions = i.status === 'pending'
      ? `<button class="soft" data-send-item="${i.id}">Enviar agora</button>`
      : '';
    return `<tr>
      <td class="select-col"><input type="checkbox" class="item-select" value="${i.id}" aria-label="Marcar ${esc(i.name || formatPhone(i.phone))}"></td>
      <td class="contact"><b>${esc(i.name || 'Sem nome')}</b><span>${esc(formatPhone(i.phone))}</span></td>
      <td>${status}</td>
      <td class="when">${esc(shortDate(i.sent_at))}</td>
      <td class="actions">${actions}</td>
    </tr>`;
  }).join('');
  filterTable('item-rows', 'item-search', 'items-empty');
  $('items-all').checked = false;
  updateItemSelection();
}
function updateItemSelection() {
  const n = document.querySelectorAll('#item-rows tr:not([hidden]) .item-select:checked').length;
  $('items-selected').textContent = n;
  $('btn-items-reset').disabled = $('btn-items-remove').disabled = n === 0;
}
$('item-rows').onchange = updateItemSelection;
$('items-all').onchange = (e) => {
  document.querySelectorAll('#item-rows tr:not([hidden]) .item-select').forEach((b) => (b.checked = e.target.checked));
  updateItemSelection();
};
$('item-search').oninput = () => filterTable('item-rows', 'item-search', 'items-empty');
const selectedItems = () => [...document.querySelectorAll('#item-rows tr:not([hidden]) .item-select:checked')].map((b) => Number(b.value));
$('btn-items-reset').onclick = async () => {
  const r = await send(`api/campaigns/${currentCampaign.id}/items/reset`, 'POST', { ids: selectedItems() });
  toast(`${r.changed} voltaram para a fila`);
  loadItems();
};
$('btn-items-remove').onclick = async () => {
  const ids = selectedItems();
  if (!(await confirmBox('Tirar da campanha', `Tirar ${ids.length} pessoa(s) desta campanha? Elas continuam nos seus contatos.`, 'Tirar'))) return;
  const r = await send(`api/campaigns/${currentCampaign.id}/items/remove`, 'POST', { ids });
  toast(`${r.removed} tirado(s) da campanha`);
  loadItems();
};
$('item-rows').onclick = async (e) => {
  const b = e.target.closest('[data-send-item]');
  if (!b) return;
  if (!(await confirmBox('Enviar agora', 'Mandar agora para esta pessoa, fora do ritmo automático? Conta no limite do dia.', 'Enviar'))) return;
  b.disabled = true;
  b.textContent = 'Enviando...';
  try {
    await saveCampaign();
    await send(`api/campaign-items/${b.dataset.sendItem}/send`, 'POST');
    toast('✅ Enviado');
  } catch (err) { toast(err.message, true); }
  loadItems();
};

function tagOptions(selected = []) {
  return tags.length
    ? tags.map((t) => `<label class="check"><input type="checkbox" name="tag" value="${esc(t.tag)}" ${selected.includes(t.tag) ? 'checked' : ''}> ${esc(t.tag)} <small class="note">(${t.n})</small></label>`).join('')
    : '<p class="note">Você ainda não tem etiquetas. Crie na aba Contatos.</p>';
}
$('btn-aud-tags').onclick = async () => {
  await loadTags();
  const r = await ask('Adicionar por etiqueta', `<p class="note">Entram os contatos com qualquer uma das etiquetas marcadas. Sem nenhuma marcada, entram <b>todos</b> os contatos. Quem pediu para sair ou não tem WhatsApp fica de fora.</p>
      <div class="tag-pick">${tagOptions()}</div>
      <label class="check"><input type="checkbox" name="requeue" value="1"> Quem já recebeu esta campanha volta para a fila</label>`, 'Adicionar');
  if (!r) return;
  const res = await send(`api/campaigns/${currentCampaign.id}/audience`, 'POST', { tags: r.all('tag'), requeue: r.requeue === '1' });
  toast(`${res.added} entraram${res.requeued ? `, ${res.requeued} voltaram para a fila` : ''}${res.skipped ? `, ${res.skipped} ficaram de fora (saíram da lista ou sem WhatsApp)` : ''}`);
  loadItems();
};
// Dentro do Fuse Control: usuários ativos de um app integrado (o painel busca pelo conector).
fetch('api/config').then((r) => r.json()).then((cfg) => { $('btn-aud-app').hidden = !cfg.fuseApps; }).catch(() => {});
$('btn-aud-app').onclick = async () => {
  const { apps } = await api('api/fuse/apps');
  if (!apps.length) return toast('Nenhum app com conector Fuse Admin ainda.', true);
  const r = await ask('Usuários de um app', `<label for="ask-app">App</label><select id="ask-app" name="appId">${apps.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select>
      <p class="note">Entram os usuários ativos com telefone. Eles também entram nos seus contatos. Quem pediu para sair ou não tem WhatsApp fica de fora.</p>
      <label class="check"><input type="checkbox" name="requeue" value="1"> Quem já recebeu esta campanha volta para a fila</label>`, 'Adicionar');
  if (!r) return;
  const res = await send(`api/campaigns/${currentCampaign.id}/audience`, 'POST', { appId: r.appId, requeue: r.requeue === '1' });
  toast(`${res.added} entraram${res.requeued ? `, ${res.requeued} voltaram para a fila` : ''}${res.skipped ? `, ${res.skipped} ficaram de fora (saíram da lista ou sem WhatsApp)` : ''}${res.invalid.length ? `, ${res.invalid.length} sem telefone válido` : ''}`);
  loadItems();
};
$('btn-aud-paste').onclick = async () => {
  const r = await ask('Colar números', '<label for="ask-text">Um por linha, nome e número em qualquer ordem. Eles também entram nos seus contatos.</label><textarea id="ask-text" name="text" rows="8" placeholder="Maria Silva 11999998888"></textarea><label class="check"><input type="checkbox" name="requeue" value="1" checked> Quem já recebeu esta campanha volta para a fila</label>', 'Adicionar');
  if (!r?.text?.trim()) return;
  const res = await send(`api/campaigns/${currentCampaign.id}/audience`, 'POST', { text: r.text, requeue: r.requeue === '1' });
  toast(`${res.added} entraram${res.requeued ? `, ${res.requeued} voltaram para a fila` : ''}${res.invalid.length ? `, ${res.invalid.length} linha(s) sem número válido` : ''}`, res.invalid.length > 0);
  loadItems();
};

// ---- Agendamentos ----
async function loadSchedules() {
  const { schedules } = await api('api/schedules');
  $('schedules').innerHTML = schedules.length ? schedules.map((s) => {
    const days = s.days.length === 7 ? 'Todos os dias' : s.days.split('').map((d) => DAY_NAMES[d]).join(', ');
    const low = s.mode === 'sequence' && s.unused <= 2;
    return `<button class="camp-card sched-card" type="button" data-sched="${s.id}">
      <span class="camp-top"><b class="big-time">${esc(s.time)}</b><span class="pill ${s.active ? 'active' : 'paused'}">${s.active ? 'Ativo' : 'Desligado'}</span></span>
      <b>${esc(s.name)}</b>
      <span class="camp-nums">${esc(s.target_name || formatPhone(s.target))} · ${esc(days)}</span>
      <span class="camp-nums ${low ? 'warn-text' : ''}">${s.items} conteúdo(s) · ${MODE_LABEL[s.mode]}${s.mode !== 'fixed' ? ` · ${s.unused} restante(s)` : ''}</span>
    </button>`;
  }).join('') : '<p class="empty">Nenhum agendamento. Crie o primeiro.</p>';
}
$('schedules').onclick = (e) => {
  const b = e.target.closest('[data-sched]');
  if (b) openSchedule(Number(b.dataset.sched));
};
$('btn-new-schedule').onclick = () => openSchedule(null);

function renderDays(containerId, value) {
  const box = $(containerId);
  box.querySelectorAll('label').forEach((l) => l.remove());
  box.insertAdjacentHTML('beforeend', DAY_NAMES.map((n, i) => `<label class="day"><input type="checkbox" value="${i}" ${String(value).includes(String(i)) ? 'checked' : ''}><span>${n}</span></label>`).join(''));
}
const readDays = (containerId) => [...$(containerId).querySelectorAll('input:checked')].map((i) => i.value).join('');

async function openSchedule(id) {
  currentSchedule = id ? await api('api/schedules/' + id) : null;
  const s = currentSchedule;
  $('schedule-list-view').hidden = true;
  $('schedule-editor').hidden = false;
  $('s-name').value = s?.name || '';
  $('s-time').value = s?.time || '08:00';
  $('s-mode').value = s?.mode || 'sequence';
  $('s-active').checked = s ? !!s.active : true;
  renderDays('s-days', s?.days ?? '0123456');
  const isGroup = !s || s.target.endsWith('@g.us');
  document.querySelector(`input[name=kind][value=${isGroup ? 'group' : 'person'}]`).checked = true;
  setKind();
  $('s-group').innerHTML = s && isGroup ? `<option value="${esc(s.target)}">${esc(s.target_name || s.target)}</option>` : '<option value="">Toque em Carregar grupos</option>';
  $('s-phone').value = s && !isGroup ? s.target : '';
  $('s-saved').textContent = '';
  $('btn-sched-run').hidden = $('btn-sched-delete').hidden = !s;
  renderContents();
  if (!s && waState === 'ready') loadGroups();
  window.scrollTo(0, 0);
}
function closeSchedule() {
  currentSchedule = null;
  $('schedule-list-view').hidden = false;
  $('schedule-editor').hidden = true;
}
$('btn-sched-back').onclick = () => { closeSchedule(); loadSchedules(); loadPosts(); };
function setKind() {
  const group = document.querySelector('input[name=kind]:checked').value === 'group';
  $('s-group-box').hidden = !group;
  $('s-person-box').hidden = group;
}
document.querySelectorAll('input[name=kind]').forEach((r) => (r.onchange = setKind));
async function loadGroups() {
  const btn = $('btn-s-groups');
  btn.disabled = true;
  btn.textContent = 'Carregando...';
  try {
    groupsCache = (await api('api/whatsapp/groups')).groups;
    const cur = $('s-group').value;
    $('s-group').innerHTML = '<option value="">Escolha o grupo</option>' + groupsCache.map((g) => `<option value="${esc(g.id)}" ${g.id === cur ? 'selected' : ''}>${esc(g.name)}${g.size ? ` (${g.size})` : ''}</option>`).join('');
    if (cur && !groupsCache.some((g) => g.id === cur)) $('s-group').insertAdjacentHTML('beforeend', `<option value="${esc(cur)}" selected>${esc(currentSchedule?.target_name || cur)}</option>`);
  } catch (err) {
    toast(err.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Carregar grupos';
  }
}
$('btn-s-groups').onclick = loadGroups;

$('form-schedule').onsubmit = async (e) => {
  e.preventDefault();
  const group = document.querySelector('input[name=kind]:checked').value === 'group';
  const sel = $('s-group');
  let target = group ? sel.value : $('s-phone').value.replace(/\D/g, '');
  if (!group && (target.length === 10 || target.length === 11)) target = '55' + target;
  const body = {
    name: $('s-name').value,
    target,
    targetName: group ? sel.selectedOptions[0]?.textContent.replace(/ \(\d+\)$/, '') : null,
    time: $('s-time').value,
    days: readDays('s-days'),
    mode: $('s-mode').value,
    active: $('s-active').checked,
  };
  try {
    const saved = currentSchedule ? await send('api/schedules/' + currentSchedule.id, 'PUT', body) : await send('api/schedules', 'POST', body);
    currentSchedule = await api('api/schedules/' + saved.id);
    $('btn-sched-run').hidden = $('btn-sched-delete').hidden = false;
    $('s-saved').textContent = 'Salvo ✓';
    renderContents();
  } catch (err) { toast(err.message, true); }
};

function renderContents() {
  const s = currentSchedule;
  $('form-content').hidden = !s;
  $('s-contents-hint').hidden = !!s;
  $('s-contents').innerHTML = '';
  $('s-content-count').textContent = '';
  if (!s) return;
  const list = s.contents || [];
  const unused = list.filter((i) => !i.used_at).length;
  $('s-content-count').textContent = s.mode === 'fixed' ? 'Sempre vai o primeiro' : `${unused} de ${list.length} ainda não enviado(s)`;
  let nextMarked = false;
  $('s-contents').innerHTML = list.length ? list.map((i, idx) => {
    const isNext = s.mode === 'fixed' ? idx === 0 : !i.used_at && !nextMarked && (nextMarked = true);
    return `<li class="${i.used_at && s.mode !== 'fixed' ? 'used' : ''}">
      ${i.imageUrl ? `<img class="thumb" src="${esc(i.imageUrl)}" alt="">` : ''}
      <div class="c-body"><p>${esc(i.text || (i.poll ? '' : '(só imagem)'))}</p>${i.poll ? pollBubble(i.poll) : ''}${extrasChips(i.extras)}
        <small>${isNext ? '<b class="next-tag">Próximo</b>' : ''}${i.used_at && s.mode !== 'fixed' ? 'Já enviado' : ''}</small></div>
      <div class="c-actions"><button class="quiet" data-edit-content="${i.id}">Editar</button><button class="quiet danger" data-del-content="${i.id}">Apagar</button></div>
    </li>`;
  }).join('') : '<li class="empty-line">Nenhum conteúdo ainda.</li>';
}
$('form-content').onsubmit = async (e) => {
  e.preventDefault();
  const text = $('c-text').value;
  const file = $('c-image').files[0];
  // Vários conteúdos de uma vez: separados por uma linha com ---
  const parts = file ? [text] : text.split(/\n\s*-{3,}\s*\n/).map((t) => t.trim()).filter(Boolean);
  if (!parts.length && !file) return toast('Escreva o texto ou escolha uma imagem', true);
  try {
    for (const part of parts.length ? parts : ['']) {
      const fd = new FormData();
      fd.append('text', part);
      if (file) fd.append('image', file);
      await send(`api/schedules/${currentSchedule.id}/contents`, 'POST', fd);
    }
    $('form-content').reset();
    currentSchedule = await api('api/schedules/' + currentSchedule.id);
    renderContents();
    toast(parts.length > 1 ? `${parts.length} conteúdos adicionados` : 'Conteúdo adicionado');
  } catch (err) { toast(err.message, true); }
};
let editingContent = null;
$('s-contents').onclick = async (e) => {
  const del = e.target.closest('[data-del-content]');
  const edit = e.target.closest('[data-edit-content]');
  if (del) {
    if (!(await confirmBox('Apagar conteúdo', 'Apagar este conteúdo?', 'Apagar'))) return;
    await send('api/schedule-contents/' + del.dataset.delContent, 'DELETE');
    currentSchedule = await api('api/schedules/' + currentSchedule.id);
    renderContents();
  }
  if (edit) {
    editingContent = currentSchedule.contents.find((i) => i.id === Number(edit.dataset.editContent));
    $('ec-text').value = editingContent.text;
    $('ec-image').value = '';
    $('ec-remove-image').checked = false;
    $('ec-used').checked = !!editingContent.used_at;
    $('ec-image-preview').hidden = !editingContent.imageUrl;
    if (editingContent.imageUrl) $('ec-image-preview').src = editingContent.imageUrl;
    $('dlg-content').showModal();
  }
};
$('form-edit-content').onsubmit = async (e) => {
  e.preventDefault();
  const fd = new FormData();
  fd.append('text', $('ec-text').value);
  fd.append('used', $('ec-used').checked ? '1' : '0');
  if ($('ec-image').files[0]) fd.append('image', $('ec-image').files[0]);
  if ($('ec-remove-image').checked) fd.append('removeImage', '1');
  try {
    await send('api/schedule-contents/' + editingContent.id, 'PUT', fd);
    $('dlg-content').close();
    currentSchedule = await api('api/schedules/' + currentSchedule.id);
    renderContents();
  } catch (err) { toast(err.message, true); }
};
$('btn-sched-run').onclick = async () => {
  if (!(await confirmBox('Enviar agora', `Mandar agora o próximo conteúdo de "${currentSchedule.name}"? O envio do horário marcado continua normalmente.`, 'Enviar'))) return;
  const b = $('btn-sched-run');
  b.disabled = true;
  try {
    await send(`api/schedules/${currentSchedule.id}/run`, 'POST');
    toast('✅ Enviado');
    currentSchedule = await api('api/schedules/' + currentSchedule.id);
    renderContents();
  } catch (err) { toast(err.message, true); }
  b.disabled = false;
};
$('btn-sched-delete').onclick = async () => {
  if (!(await confirmBox('Apagar agendamento', `Apagar "${currentSchedule.name}" e todos os conteúdos dele?`, 'Apagar'))) return;
  await send('api/schedules/' + currentSchedule.id, 'DELETE');
  closeSchedule();
  loadSchedules();
};


// ---- Programados por data: cada envio mostrado como vai chegar no WhatsApp ----
let postFilter = 'pending';
let postNet = '';
// Tipo do post de rede (para o filtro): story, reels (vídeo) ou feed (foto, carrossel, texto). WhatsApp não tem tipo.
const postKindOf = (p) => (!String(p.target || '').match(/^(ig|fb):/) ? '' : p.format === 'story' ? 'story' : p.media[0]?.kind === 'video' ? 'reels' : 'feed');
const KIND_LABEL = { image: 'Foto', video: 'Vídeo', audio: 'Áudio', document: 'Documento' };
const POST_LABEL = { pending: 'Programado', sent: 'Enviado', failed: 'Não saiu', canceled: 'Cancelado' };
const fmtSize = (b) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
function dayTitle(day) {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((date - today) / 86400000);
  const label = date.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' });
  return diff === 0 ? `Hoje, ${label}` : diff === 1 ? `Amanhã, ${label}` : diff === -1 ? `Ontem, ${label}` : label.charAt(0).toUpperCase() + label.slice(1);
}
// Balão de mídia no estilo do WhatsApp (miniatura real da foto e o primeiro quadro do vídeo).
function mediaBubble(m, meta) {
  if (m.kind === 'image') return `<div class="wa-msg wa-img"><img src="${esc(m.url)}" alt="${esc(m.name)}" loading="lazy">${meta}</div>`;
  if (m.kind === 'video') return `<div class="wa-msg wa-img wa-video"><video src="${esc(m.url)}#t=0.5" preload="metadata" muted playsinline></video><span class="play" aria-hidden="true"><i class="fa-solid fa-play"></i></span>${meta}</div>`;
  if (m.kind === 'audio') return `<div class="wa-msg wa-audio"><span class="play-sm" aria-hidden="true"><i class="fa-solid fa-play"></i></span><span class="wave" aria-hidden="true"><i class="fa-solid fa-wave-square"></i><i class="fa-solid fa-wave-square"></i><i class="fa-solid fa-wave-square"></i></span><small>${esc(m.name)}</small>${meta}</div>`;
  return `<div class="wa-msg wa-doc"><span class="doc-ico" aria-hidden="true">${esc((m.name.split('.').pop() || 'doc').toUpperCase())}</span><span><b>${esc(m.name)}</b><small>${fmtSize(m.size)}</small></span>${meta}</div>`;
}
const NET = { ig: 'Instagram', fb: 'Facebook' };
// Enquete do WhatsApp como aparece na conversa: pergunta, alternativas e, no quiz, a certa marcada.
// Opções nativas do envio, em etiquetas curtas.
function extrasChips(x) {
  if (typeof x === 'string') { try { x = JSON.parse(x); } catch { return ''; } }
  if (!x) return '';
  const pin = { 1: '24 h', 7: '7 dias', 30: '30 dias' }[x.pin];
  const g = x.group || {};
  const chips = [
    pin && ['fa-thumbtack', `Fixa por ${pin}`], x.mentionAll && ['fa-at', 'Marca todos'], x.mentions && ['fa-at', `Marca ${x.mentions.length}`],
    x.voice && ['fa-microphone', 'Áudio como voz'], x.sticker && ['fa-note-sticky', 'Figurinha'], x.viewOnce && ['fa-eye-slash', 'Visualização única'],
    x.preview === false && ['fa-link-slash', 'Sem prévia do link'], x.location && ['fa-location-dot', x.location.name || 'Localização'],
    x.contact && ['fa-address-card', `Contato: ${x.contact.name}`], x.event && ['fa-calendar-check', `Evento: ${x.event.name}`],
    g.closed !== undefined && ['fa-lock', g.closed ? 'Fecha o grupo' : 'Abre o grupo'], g.locked !== undefined && ['fa-user-lock', g.locked ? 'Trava os dados' : 'Destrava os dados'],
    g.name && ['fa-pen', `Nome: ${g.name}`], g.description !== undefined && ['fa-align-left', 'Muda a descrição'], g.ephemeral !== undefined && ['fa-clock', g.ephemeral ? 'Mensagens temporárias' : 'Sem mensagens temporárias'],
  ].filter(Boolean);
  return chips.length ? `<div class="native-chips">${chips.map(([i, t]) => `<span class="pill"><i class="fa-solid ${i}" aria-hidden="true"></i> ${esc(t)}</span>`).join('')}</div>` : '';
}
function pollBubble(poll, meta = '', result = null) {
  if (typeof poll === 'string') { try { poll = JSON.parse(poll); } catch { return ''; } }
  if (!poll) return '';
  const quiz = poll.correct !== null && poll.correct !== undefined;
  const hint = quiz ? 'Quiz: uma resposta' : poll.selectable === 1 ? 'Escolha uma opção' : 'Escolha uma ou mais opções';
  return `<div class="wa-msg wa-poll"><b class="wa-poll-q">${esc(poll.name)}</b><small class="wa-poll-hint"><i class="fa-solid ${quiz ? 'fa-circle-question' : 'fa-square-poll-horizontal'}" aria-hidden="true"></i> ${hint}</small>
    <ul>${poll.options.map((o, i) => `<li class="${quiz && i === poll.correct ? 'right' : ''}"><span class="dot" aria-hidden="true"></span>${esc(o)}${quiz && i === poll.correct ? ' <i class="fa-solid fa-check" aria-label="resposta certa"></i>' : ''}${result ? `<b class="votes">${result.alternativas[i] || 0}</b>` : ''}</li>`).join('')}</ul>
    ${result ? `<small class="wa-poll-hint">${result.votos} ${result.votos === 1 ? 'voto' : 'votos'}${quiz && result.votos ? ` · ${result.acertos}% acertaram` : ''}</small>` : ''}${meta}</div>`;
}
function postCard(p) {
  const net = NET[String(p.target || '').split(':')[0]];
  if (net) return socialCard(p, net);
  const isGroup = !p.target || p.target.endsWith('@g.us');
  const who = p.target_name || (p.target ? formatPhone(p.target) : '');
  const hour = Number(p.send_at.slice(11, 13));
  const time = p.send_at.slice(11);
  const ticks = p.status === 'sent' ? '<i class="fa-solid fa-check-double wa-ticks" aria-hidden="true"></i>' : '';
  const meta = `<span class="wa-meta">${time}${ticks}</span>`;
  const text = renderTemplate(p.text, isGroup ? null : p.target_name, hour);
  const bubbles = [];
  if (text.trim()) bubbles.push(`<div class="wa-msg"><span class="wa-text">${esc(text)}</span>${meta}</div>`);
  const media = p.media.map((m) => mediaBubble(m, meta));
  const chat = [...(p.media_first ? [...media, ...bubbles] : [...bubbles, ...media]), ...(p.poll ? [pollBubble(p.poll, meta, p.poll_result)] : [])];
  return `<article class="post-card ${p.status}">
    <header>
      <b class="post-time">${esc(time)}</b>
      <span class="post-avatar ${isGroup ? 'group' : ''}" aria-hidden="true">${isGroup ? '<i class="fa-solid fa-users"></i>' : esc((p.target_name || '?').charAt(0).toUpperCase())}</span>
      <span class="post-who"><b>${esc(who)}</b><small>${isGroup ? 'Grupo' : 'Pessoa'}${p.batch ? ` · ${esc(p.batch)}` : ''}</small></span>
      <span class="pill ${p.status === 'sent' ? 'ok' : p.status === 'pending' ? 'active' : 'paused'}">${POST_LABEL[p.status]}</span>
    </header>
    <div class="post-chat">${chat.join('')}</div>
    ${extrasChips(p.extras)}
    ${p.error ? `<p class="err post-err">${esc(p.error)}</p>` : ''}
    <footer>
      ${p.media.map((m) => `<a class="media-chip" href="#midias/${m.id}" title="Ver na biblioteca">${esc(KIND_LABEL[m.kind] || 'Arquivo')}: ${esc(m.name)}</a>`).join('')}
      <span class="spacer"></span>
      ${postActions(p)}
    </footer>
  </article>`;
}
function postActions(p) {
  return `${p.status === 'pending' ? `<button class="soft" data-edit-post="${p.id}"><i class="fa-solid fa-pen" aria-hidden="true"></i> Editar</button><button class="soft" data-send-post="${p.id}">${p.target?.includes(':') ? 'Publicar agora' : 'Enviar agora'}</button><button class="quiet danger" data-cancel-post="${p.id}">Cancelar</button>` : ''}
      ${p.status === 'failed' || p.status === 'canceled' ? `<button class="quiet" data-retry-post="${p.id}">Programar de novo</button>` : ''}`;
}
// Post de rede social: como vai aparecer no feed (mídia em cima, legenda embaixo).
function socialCard(p, net) {
  const time = p.send_at.slice(11);
  const first = p.media[0];
  const kind = p.format === 'story' ? 'Story' : /^teste/.test(p.format || '') ? 'Reels de teste' : first?.kind === 'video' ? (net === 'Instagram' ? 'Reels' : 'Vídeo') : p.media.length > 1 ? (net === 'Instagram' ? 'Carrossel' : `${p.media.length} fotos`) : first ? 'Foto' : 'Texto';
  const shot = first ? (first.kind === 'video' ? `<video src="${esc(first.url)}#t=0.5" preload="metadata" muted playsinline></video><span class="play" aria-hidden="true"><i class="fa-solid fa-play"></i></span>` : `<img src="${esc(first.url)}" alt="${esc(first.name)}" loading="lazy">`) : '';
  return `<article class="post-card social ${net === 'Instagram' ? 'ig' : 'fb'} ${p.status}">
    <header>
      <b class="post-time">${esc(time)}</b>
      <span class="post-avatar net" aria-hidden="true"><i class="fa-brands ${net === 'Instagram' ? 'fa-instagram' : 'fa-facebook-f'}"></i></span>
      <span class="post-who"><b>${esc(String(p.target_name || net).replace(/ \((Instagram|Facebook)\)$/, ''))}</b><small>${esc(net)} · ${esc(kind)}${p.batch ? ` · ${esc(p.batch)}` : ''}</small></span>
      <span class="pill ${p.status === 'sent' ? 'ok' : p.status === 'pending' ? 'active' : 'paused'}">${p.status === 'sent' ? 'Publicado' : POST_LABEL[p.status]}</span>
    </header>
    ${shot ? `<div class="social-shot ${p.format === 'story' ? 'story' : ''}">${shot}${p.media.length > 1 ? `<span class="count">1/${p.media.length}</span>` : ''}</div>` : ''}
    ${p.text.trim() ? `<p class="social-caption">${esc(renderTemplate(p.text, null, Number(p.send_at.slice(11, 13))))}</p>` : ''}
    ${p.error ? `<p class="err post-err">${esc(p.error)}</p>` : ''}
    <footer>
      ${p.link ? `<a class="link" href="${esc(p.link)}" target="_blank" rel="noopener">Ver no ${esc(net)}</a>` : ''}
      ${p.media.map((m) => `<a class="media-chip" href="#midias/${m.id}" title="Ver na biblioteca">${esc(KIND_LABEL[m.kind] || 'Arquivo')}: ${esc(m.name)}</a>`).join('')}
      <span class="spacer"></span>
      ${postActions(p)}
    </footer>
  </article>`;
}
async function loadPosts() {
  const batch = $('post-batch').value;
  let [{ posts }, { batches }] = await Promise.all([
    api(`api/posts?status=${postFilter}${postNet ? '&rede=' + postNet : ''}${batch ? '&lote=' + encodeURIComponent(batch) : ''}`),
    api('api/posts/batches'),
  ]);
  $('post-batch').innerHTML = '<option value="">Todos os lotes</option>' + batches.map((b) => `<option value="${esc(b.batch)}">${esc(b.batch)} (${b.pending} próximos, ${b.sent} enviados${b.failed ? `, ${b.failed} falhas` : ''})</option>`).join('');
  $('post-batch').value = batches.some((b) => b.batch === batch) ? batch : '';
  $('batch-actions').hidden = !($('post-batch').value && postFilter === 'pending' && posts.length);
  document.querySelectorAll('#post-nets button').forEach((x) => x.classList.toggle('active', x.dataset.net === postNet));
  $('post-kind').hidden = postNet === 'wa';
  $('recurrent-block').hidden = postNet === 'ig' || postNet === 'fb';
  const kind = postNet === 'wa' ? '' : $('post-kind').value;
  if (kind) posts = posts.filter((p) => postKindOf(p) === kind);
  if (!posts.length) {
    $('posts').innerHTML = `<p class="empty">${postFilter === 'pending' ? 'Nada programado aqui. Programe pelas páginas Instagram e Facebook, por "Importar lote" ou peça para a IA.' : 'Nada aqui.'}</p>`;
    return;
  }
  const byDay = new Map();
  for (const p of posts) {
    const day = p.send_at.slice(0, 10);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(p);
  }
  $('posts').innerHTML = [...byDay].map(([day, list]) => `<section class="post-day"><h3>${esc(dayTitle(day))} <span class="note">${list.length} envio(s)</span></h3><div class="post-grid">${list.map(postCard).join('')}</div></section>`).join('');
}
$('post-tabs').onclick = (e) => {
  const b = e.target.closest('button[data-status]');
  if (!b) return;
  postFilter = b.dataset.status;
  document.querySelectorAll('#post-tabs button').forEach((x) => x.classList.toggle('active', x === b));
  loadPosts();
};
$('post-batch').onchange = loadPosts;
$('post-kind').onchange = loadPosts;
$('post-nets').onclick = (e) => {
  const b = e.target.closest('button[data-net]');
  if (!b) return;
  postNet = b.dataset.net;
  history.replaceState(null, '', '#agendamentos' + (postNet ? '/' + postNet : ''));
  loadPosts();
};
$('posts').onclick = (e) => onPostClick(e, loadPosts);
// Botões dos cartões de programados (WhatsApp e redes): publicar/enviar agora, cancelar, programar de novo.
async function onPostClick(e, reload) {
  const ed = e.target.closest('[data-edit-post]');
  if (ed) return editPost(Number(ed.dataset.editPost), reload);
  const sendNow = e.target.closest('[data-send-post]');
  if (sendNow) {
    const label = sendNow.textContent;
    if (!(await confirmBox(label, 'Fazer agora, antes do horário? Vídeo nas redes pode levar alguns minutos.', label))) return;
    sendNow.disabled = true;
    sendNow.textContent = 'Enviando...';
    try { await send(`api/posts/${sendNow.dataset.sendPost}/send-now`, 'POST'); toast(label === 'Publicar agora' ? '✅ Publicado' : '✅ Enviado'); } catch (err) { toast(err.message, true); }
    return reload();
  }
  const c = e.target.closest('[data-cancel-post]');
  const r = e.target.closest('[data-retry-post]');
  if (c) {
    if (!(await confirmBox('Cancelar envio', 'Cancelar este envio programado?', 'Cancelar envio'))) return;
    await send('api/posts/cancel', 'POST', { ids: [Number(c.dataset.cancelPost)] });
    reload();
  }
  if (r) {
    const now = new Date(Date.now() + 5 * 60000);
    const def = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const a = await ask('Programar de novo', `<label for="ask-when">Quando</label><input id="ask-when" name="when" type="datetime-local" value="${def}" required>`, 'Programar');
    if (!a) return;
    await send(`api/posts/${r.dataset.retryPost}/retry`, 'POST', { quando: a.when.replace('T', ' ') });
    toast('Programado de novo');
    reload();
  }
}
// Escolher da biblioteca (busca por nome ou pasta). Devolve as mídias marcadas.
async function pickLibrary(keep = () => true, skip = []) {
  const { media: all } = await api('api/media');
  const opts = all.filter((m) => keep(m) && !skip.includes(m.id));
  if (!opts.length) { toast(all.length ? 'Não há outras mídias que sirvam aqui na biblioteca' : 'A biblioteca está vazia', true); return []; }
  const pending = ask('Escolher da biblioteca', `<input type="search" id="pick-search" placeholder="Buscar pelo nome ou pasta" autocomplete="off">
    <div class="pick-grid">${opts.map((m) => `<label class="pick" data-name="${esc((m.name + ' ' + (m.folder || '')).toLowerCase())}"><input type="checkbox" name="media" value="${m.id}"><span class="cm-thumb ${m.kind}">${mediaThumb(m)}</span><small>${esc(m.name)}${m.folder ? `<br><i class="fa-solid fa-folder" aria-hidden="true"></i> ${esc(m.folder)}` : ''}</small></label>`).join('')}</div>`, 'Incluir');
  $('pick-search').oninput = (ev) => {
    const q = ev.target.value.trim().toLowerCase();
    document.querySelectorAll('#ask-body .pick').forEach((el) => (el.hidden = q && !el.dataset.name.includes(q)));
  };
  const r = await pending;
  return r ? r.all('media').map((id) => opts.find((m) => m.id === Number(id))) : [];
}

// Editar um programado (qualquer canal): dia e hora, mídias e texto. O servidor confere as regras da rede.
const editState = { post: null, media: [], reload: null };
async function editPost(id, reload) {
  const { posts: all } = await api('api/posts?status=pending');
  const p = all.find((x) => x.id === id);
  if (!p) { toast('Este programado já saiu ou foi cancelado', true); return reload(); }
  const net = (String(p.target).match(/^(ig|fb):/) || [])[1];
  Object.assign(editState, { post: p, media: [...p.media], reload, net });
  const kind = { story: 'Story', reels: net === 'ig' ? 'Reels' : 'Vídeo', feed: 'Post' }[postKindOf(p)];
  $('ep-where').innerHTML = `${net ? `<i class="fa-brands ${net === 'ig' ? 'fa-instagram brand ig' : 'fa-facebook brand fb'}" aria-hidden="true"></i> ${esc(NET[net])} · ${esc(kind)}` : '<i class="fa-brands fa-whatsapp brand wa" aria-hidden="true"></i> WhatsApp'} · <b>${esc(String(p.target_name || p.target).replace(/ \((Instagram|Facebook)\)$/, ''))}</b>`;
  $('ep-when').value = p.send_at.replace(' ', 'T');
  $('ep-text').value = p.text;
  $('ep-text').maxLength = net === 'ig' ? 2200 : 4000;
  renderEditMedia();
  $('dlg-edit-post').showModal();
}
function renderEditMedia() {
  const list = editState.media;
  $('ep-media').innerHTML = list.length ? list.map((m, i) => `<li><span class="cm-thumb ${m.kind}">${mediaThumb(m)}</span><span class="cm-name"><b>${esc(m.name)}</b><small>${esc(KIND_LABEL[m.kind])} · ${fmtSize(m.size)}</small></span>
    ${i ? `<button type="button" class="quiet" data-mv="up" data-i="${i}" aria-label="Subir ${esc(m.name)}"><i class="fa-solid fa-arrow-up" aria-hidden="true"></i></button>` : ''}<button type="button" class="quiet danger" data-mv="x" data-i="${i}" aria-label="Tirar ${esc(m.name)}">Tirar</button></li>`).join('')
    : '<li class="empty-line">Sem mídia.</li>';
  $('ep-count').textContent = `${$('ep-text').value.length} / ${$('ep-text').maxLength}`;
}
$('ep-text').oninput = () => ($('ep-count').textContent = `${$('ep-text').value.length} / ${$('ep-text').maxLength}`);
$('ep-media').onclick = (e) => {
  const b = e.target.closest('[data-mv]');
  if (!b) return;
  const i = Number(b.dataset.i);
  const list = editState.media;
  if (b.dataset.mv === 'x') list.splice(i, 1);
  else [list[i - 1], list[i]] = [list[i], list[i - 1]];
  renderEditMedia();
};
$('ep-lib').onclick = async () => {
  const social = !!editState.net;
  const picked = await pickLibrary((m) => !social || m.kind === 'image' || m.kind === 'video', editState.media.map((m) => m.id));
  editState.media.push(...picked);
  renderEditMedia();
};
$('form-edit-post').onsubmit = async (e) => {
  e.preventDefault();
  const { post, net } = editState;
  const text = $('ep-text').value;
  const why = net && netWhy(net, editState.media, post.format, text);
  if (why) return toast(why, true);
  try {
    await send('api/posts/' + post.id, 'PATCH', { texto: text, quando: $('ep-when').value.replace('T', ' '), midias: editState.media.map((m) => '#' + m.id) });
    $('dlg-edit-post').close();
    toast('Alterações salvas');
    editState.reload();
  } catch (err) { toast(err.message, true); }
};

$('btn-cancel-batch').onclick = async () => {
  const batch = $('post-batch').value;
  if (!(await confirmBox('Cancelar lote', `Cancelar todos os próximos envios do lote "${batch}"? Os já enviados ficam no histórico.`, 'Cancelar lote'))) return;
  const r = await send('api/posts/cancel', 'POST', { lote: batch });
  toast(`${r.canceled} envio(s) cancelado(s)`);
  loadPosts();
};

// ---- Importar lote ----
$('btn-import').onclick = () => { $('form-import').reset(); $('imp-result').hidden = true; $('dlg-import').showModal(); };
$('form-import').onsubmit = async (e) => {
  e.preventDefault();
  const dryRun = e.submitter?.value === 'simular';
  const fd = new FormData();
  fd.append('lote', $('imp-json').files[0]);
  for (const f of $('imp-files').files) fd.append('files', f);
  if (dryRun) fd.append('simular', '1');
  const box = $('imp-result');
  box.hidden = false;
  box.className = 'feedback busy';
  box.textContent = $('imp-files').files.length ? 'Enviando os arquivos e conferindo o lote...' : 'Conferindo o lote...';
  e.submitter && (e.submitter.disabled = true);
  try {
    const res = await fetch('api/posts/import', { method: 'POST', body: fd });
    const r = await res.json();
    const warn = r.warnings?.length ? `<p>Avisos:</p><ul>${r.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : '';
    if (r.ok) {
      box.className = 'feedback success';
      box.innerHTML = dryRun
        ? `<b>Tudo certo:</b> ${r.created} envio(s) prontos para agendar no lote "${esc(r.batch)}". Toque em "Importar e agendar".${warn}`
        : `<b>Pronto:</b> ${r.created} envio(s) agendado(s) no lote "${esc(r.batch)}"${r.uploaded ? `, ${r.uploaded} arquivo(s) na biblioteca` : ''}.${warn}`;
      if (!dryRun) { postFilter = 'pending'; loadPosts(); }
    } else {
      box.className = 'feedback error';
      box.innerHTML = `<b>Nada foi agendado.</b> Corrija e tente de novo:<ul>${(r.errors?.length ? r.errors : [r.error]).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>${r.uploaded ? `<p>Os ${r.uploaded} arquivo(s) já ficaram na biblioteca: na próxima vez basta mandar só o .json.</p>` : ''}${warn}`;
    }
  } catch (err) {
    box.className = 'feedback error';
    box.textContent = err.message;
  } finally {
    if (e.submitter) e.submitter.disabled = false;
  }
};

// ---- Mídias (página própria) ----
let mediaAll = [];
let mediaKind = '';
let mediaSel = null;
const mediaChecked = new Set();
// Pasta aberta: null = todas, '' = sem pasta. Pasta nova fica só aqui até receber um arquivo.
let mediaFolder = null;
let mediaFolders = [];
const newFolders = new Set();
const shortWhen = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)} ${s.slice(11, 16)}` : '');
function mediaThumb(m, big = false) {
  if (m.kind === 'image') return `<img src="${esc(m.url)}" alt="" loading="lazy">`;
  if (m.kind === 'video') return big
    ? `<video src="${esc(m.url)}" controls preload="metadata" playsinline></video>`
    : `<video src="${esc(m.url)}#t=0.5" preload="metadata" muted playsinline></video><span class="play" aria-hidden="true"><i class="fa-solid fa-play"></i></span>`;
  if (m.kind === 'audio') return big
    ? `<div class="thumb-ico audio" aria-hidden="true"><i class="fa-solid fa-music"></i></div><audio src="${esc(m.url)}" controls preload="metadata"></audio>`
    : '<div class="thumb-ico audio" aria-hidden="true"><i class="fa-solid fa-music"></i></div>';
  return `<div class="thumb-ico doc" aria-hidden="true"><span><i class="fa-solid fa-file-lines"></i>${esc((m.name.split('.').pop() || 'doc').toUpperCase())}</span></div>`;
}
function useBadge(m) {
  if (m.pending) return `<span class="use pending">${m.pending} programado(s) · ${esc(shortWhen(m.next))}</span>`;
  if (m.sent) return `<span class="use sent">Enviada ${m.sent}x</span>`;
  if (m.failed) return `<span class="use failed">${m.failed} falha(s)</span>`;
  return '<span class="use none">Sem uso</span>';
}
async function loadMediaPage(selectId) {
  const r = await api('api/media');
  mediaAll = r.media;
  mediaFolders = r.folders;
  for (const f of mediaFolders) newFolders.delete(f.name);
  if (mediaFolder && !mediaFolders.some((f) => f.name === mediaFolder) && !newFolders.has(mediaFolder)) mediaFolder = null;
  $('media-input').accept = r.accept;
  const counts = { image: 0, video: 0, audio: 0, document: 0 };
  mediaAll.forEach((m) => counts[m.kind]++);
  $('media-stats').textContent = mediaAll.length
    ? `${mediaAll.length} arquivo(s) · ${fmtSize(r.totalSize)} · ${counts.image} foto(s), ${counts.video} vídeo(s), ${counts.audio} áudio(s), ${counts.document} documento(s)`
    : 'Nenhum arquivo ainda.';
  const batches = [...new Set(mediaAll.flatMap((m) => m.batches))].sort();
  const cur = $('media-batch').value;
  $('media-batch').innerHTML = '<option value="">Todos os lotes</option>' + batches.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join('');
  $('media-batch').value = batches.includes(cur) ? cur : '';
  if (selectId !== undefined) mediaSel = selectId;
  renderFolders();
  renderMediaGrid();
  renderMediaDetail();
}
function filteredMedia() {
  const q = $('media-search').value.trim().toLowerCase();
  const use = $('media-use').value;
  const batch = $('media-batch').value;
  const list = mediaAll.filter((m) => (mediaFolder === null || m.folder === mediaFolder) && (!mediaKind || m.kind === mediaKind)
    && (!q || m.name.toLowerCase().includes(q) || `#${m.id}` === q)
    && (!use || (use === 'unused' ? !m.posts.length : use === 'pending' ? m.pending : m.sent))
    && (!batch || m.batches.includes(batch)));
  const sort = $('media-sort').value;
  const by = {
    recent: (a, b) => b.id - a.id,
    name: (a, b) => a.name.localeCompare(b.name, 'pt-BR'),
    size: (a, b) => b.size - a.size,
    next: (a, b) => (a.next || '9999').localeCompare(b.next || '9999') || b.id - a.id,
  }[sort];
  return list.sort(by);
}
function renderMediaGrid() {
  const list = filteredMedia();
  $('media-grid').innerHTML = list.length ? list.map((m) => `<article class="m-card ${m.id === mediaSel ? 'selected' : ''}" data-media="${m.id}" draggable="true">
      <label class="m-check"><input type="checkbox" value="${m.id}" ${mediaChecked.has(m.id) ? 'checked' : ''} aria-label="Marcar ${esc(m.name)}"></label>
      <button class="m-thumb ${m.kind}" type="button" data-open-media="${m.id}" aria-label="Ver ${esc(m.name)}">${mediaThumb(m)}<span class="m-kind">${KIND_LABEL[m.kind]}</span></button>
      <div class="m-info"><b title="${esc(m.name)}">${esc(m.name)}</b><small>#${m.id} · ${fmtSize(m.size)}</small>${m.folder && mediaFolder === null ? `<small class="m-folder"><i class="fa-solid fa-folder" aria-hidden="true"></i> ${esc(m.folder)}</small>` : ''}${useBadge(m)}</div>
    </article>`).join('')
    : `<p class="empty">${mediaFolder && !mediaAll.some((m) => m.folder === mediaFolder) ? 'Pasta vazia. Envie arquivos com ela aberta, ou marque mídias em outra pasta e use "Mover para pasta" (ou arraste para cá).' : mediaAll.length ? 'Nenhuma mídia com esses filtros.' : 'Arraste arquivos para cá ou toque em "Enviar arquivos".'}</p>`;
  $('media-bulk').hidden = mediaChecked.size === 0;
  $('media-selected').textContent = mediaChecked.size;
}
function renderMediaDetail() {
  const m = mediaAll.find((x) => x.id === mediaSel);
  const box = $('media-detail');
  box.hidden = !m;
  document.querySelector('.media-layout').classList.toggle('has-detail', !!m);
  if (!m) return;
  const uses = m.posts.length
    ? `<ol class="m-uses">${m.posts.map((p) => `<li><span class="when">${esc(shortWhen(p.send_at))}</span><span class="what"><b>${esc(p.target || '')}</b>${p.text ? `<small>${esc(p.text)}</small>` : ''}${p.batch ? `<small>Lote: ${esc(p.batch)}</small>` : ''}</span><span class="pill ${p.status === 'sent' ? 'ok' : p.status === 'pending' ? 'active' : 'paused'}">${POST_LABEL[p.status]}</span></li>`).join('')}</ol>`
    : '<p class="note">Ainda não está em nenhum envio programado.</p>';
  box.innerHTML = `
    <div class="md-head"><h2>Detalhes</h2><button type="button" class="close" data-media-close aria-label="Fechar detalhes">✕</button></div>
    <div class="md-preview ${m.kind}">${mediaThumb(m, true)}</div>
    <label for="md-name">Nome (é por ele que o lote e a IA acham o arquivo)</label>
    <input id="md-name" type="text" value="${esc(m.name)}" maxlength="120">
    <label for="md-folder">Pasta</label>
    <input id="md-folder" type="text" list="folder-list" value="${esc(m.folder)}" maxlength="80" placeholder="Sem pasta">
    <datalist id="folder-list">${mediaFolders.filter((f) => f.name).map((f) => `<option value="${esc(f.name)}">`).join('')}</datalist>
    <div class="md-refs">
      <button class="ref" type="button" data-copy="${esc(m.name)}" title="Copiar">${esc(m.name)} <span>copiar</span></button>
      <button class="ref" type="button" data-copy="#${m.id}" title="Copiar">#${m.id} <span>copiar</span></button>
    </div>
    <dl class="md-info"><dt>Tipo</dt><dd>${KIND_LABEL[m.kind]} (${esc(m.mime || '')})</dd><dt>Tamanho</dt><dd>${fmtSize(m.size)}</dd><dt>Enviada para a biblioteca</dt><dd>${esc(shortDate(m.created_at))}</dd></dl>
    <h3 class="sub">Onde é usada <span class="opt">${m.posts.length} envio(s)</span></h3>
    ${uses}
    ${m.batches.length ? `<p><a class="link" href="#agendamentos" data-goto-batch="${esc(m.batches[0])}">Ver o lote "${esc(m.batches[0])}" em Agendamentos</a></p>` : ''}
    <div class="dlg-actions">
      <a class="btn soft" href="${esc(m.url)}" download="${esc(m.name)}">Baixar</a>
      <button class="soft danger" type="button" data-del-media="${m.id}" ${m.pending ? 'disabled' : ''}>Apagar</button>
    </div>
    ${m.pending ? '<p class="note">Para apagar, cancele antes os envios programados que usam este arquivo.</p>' : ''}`;
}
$('media-kinds').onclick = (e) => {
  const b = e.target.closest('button[data-kind]');
  if (!b) return;
  mediaKind = b.dataset.kind;
  document.querySelectorAll('#media-kinds button').forEach((x) => x.classList.toggle('active', x === b));
  renderMediaGrid();
};
['media-search', 'media-use', 'media-batch', 'media-sort'].forEach((id) => ($(id)[id === 'media-search' ? 'oninput' : 'onchange'] = renderMediaGrid));
$('media-grid').addEventListener('click', (e) => {
  const open = e.target.closest('[data-open-media]');
  if (!open) return;
  mediaSel = Number(open.dataset.openMedia);
  history.replaceState(null, '', '#midias/' + mediaSel);
  renderMediaGrid();
  renderMediaDetail();
  if (matchMedia('(max-width: 900px)').matches) $('media-detail').scrollIntoView({ behavior: 'smooth' });
});
$('media-grid').addEventListener('change', (e) => {
  const cb = e.target.closest('.m-check input');
  if (!cb) return;
  cb.checked ? mediaChecked.add(Number(cb.value)) : mediaChecked.delete(Number(cb.value));
  $('media-bulk').hidden = mediaChecked.size === 0;
  $('media-selected').textContent = mediaChecked.size;
});
$('btn-media-clear-sel').onclick = () => { mediaChecked.clear(); renderMediaGrid(); };
$('btn-media-del-sel').onclick = async () => {
  const ids = [...mediaChecked];
  const busy = ids.filter((id) => mediaAll.find((m) => m.id === id)?.pending);
  if (!(await confirmBox('Apagar mídias', `Apagar ${ids.length - busy.length} arquivo(s)?${busy.length ? ` ${busy.length} ficam, porque estão em envios programados.` : ''}`, 'Apagar'))) return;
  for (const id of ids.filter((x) => !busy.includes(x))) await send('api/media/' + id, 'DELETE').catch(() => {});
  mediaChecked.clear();
  if (!mediaAll.some((m) => m.id === mediaSel && !busy.includes(m.id))) mediaSel = busy.includes(mediaSel) ? mediaSel : null;
  loadMediaPage();
};
$('media-detail').addEventListener('click', async (e) => {
  if (e.target.closest('[data-media-close]')) { mediaSel = null; history.replaceState(null, '', '#midias'); renderMediaGrid(); renderMediaDetail(); return; }
  const copy = e.target.closest('[data-copy]');
  if (copy) { await navigator.clipboard.writeText(copy.dataset.copy).catch(() => {}); toast('Copiado: ' + copy.dataset.copy); return; }
  const go = e.target.closest('[data-goto-batch]');
  if (go) { e.preventDefault(); location.hash = '#agendamentos'; setTimeout(() => { $('post-batch').value = go.dataset.gotoBatch; postFilter = 'pending'; loadPosts(); }, 300); return; }
  const del = e.target.closest('[data-del-media]');
  if (del) {
    if (!(await confirmBox('Apagar mídia', 'Apagar este arquivo da biblioteca?', 'Apagar'))) return;
    try { await send('api/media/' + del.dataset.delMedia, 'DELETE'); mediaSel = null; history.replaceState(null, '', '#midias'); loadMediaPage(); } catch (err) { toast(err.message, true); }
  }
});
$('media-detail').addEventListener('change', async (e) => {
  if (e.target.id === 'md-folder') {
    try {
      const m = await send('api/media/' + mediaSel, 'PATCH', { folder: e.target.value });
      toast(m.folder ? `Movida para "${m.folder}"` : 'Tirada da pasta');
      loadMediaPage();
    } catch (err) { toast(err.message, true); }
    return;
  }
  if (e.target.id !== 'md-name') return;
  try {
    const m = await send('api/media/' + mediaSel, 'PATCH', { name: e.target.value });
    toast('Nome salvo: ' + m.name);
    loadMediaPage();
  } catch (err) { toast(err.message, true); }
});

// Envio de arquivos com progresso (um por vez), por botão ou arrastando para a página.
function uploadOne(file, li) {
  return new Promise((resolve) => {
    const fd = new FormData();
    if (mediaFolder) fd.append('folder', mediaFolder);
    fd.append('files', file);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', 'api/media');
    xhr.upload.onprogress = (ev) => { if (ev.lengthComputable) li.querySelector('.bar span').style.width = `${Math.round((ev.loaded / ev.total) * 100)}%`; };
    xhr.onload = () => {
      let r = {};
      try { r = JSON.parse(xhr.responseText); } catch {}
      const ok = xhr.status === 200 && r.media?.length;
      li.className = ok ? 'done' : 'fail';
      li.querySelector('small').textContent = ok ? 'Guardado' : r.errors?.[0] || r.error || (xhr.status === 413 ? 'Arquivo grande demais (máximo 100 MB)' : `Erro ${xhr.status}`);
      resolve(ok ? r.media[0].id : null);
    };
    xhr.onerror = () => { li.className = 'fail'; li.querySelector('small').textContent = 'Falhou a conexão'; resolve(null); };
    xhr.send(fd);
  });
}
async function uploadFiles(files) {
  if (!files.length) return;
  const queue = $('upload-queue');
  const items = [...files].map((f) => {
    const li = document.createElement('li');
    li.innerHTML = `<span><b>${esc(f.name)}</b><small>${fmtSize(f.size)} · na fila</small></span><span class="bar"><span></span></span>`;
    queue.prepend(li);
    return [f, li];
  });
  let last = null;
  for (const [f, li] of items) {
    li.querySelector('small').textContent = `${fmtSize(f.size)} · enviando...`;
    last = (await uploadOne(f, li)) || last;
  }
  await loadMediaPage(last ?? mediaSel);
  setTimeout(() => queue.querySelectorAll('li.done').forEach((li) => li.remove()), 6000);
}
$('btn-media-pick').onclick = () => $('media-input').click();
$('media-input').onchange = (e) => { uploadFiles(e.target.files); e.target.value = ''; };
const viewMedia = $('view-midias');
const isFileDrag = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
viewMedia.addEventListener('dragover', (e) => { if (!isFileDrag(e)) return; e.preventDefault(); $('media-drop').classList.add('over'); });
viewMedia.addEventListener('dragleave', (e) => { if (!viewMedia.contains(e.relatedTarget)) $('media-drop').classList.remove('over'); });
viewMedia.addEventListener('drop', (e) => { if (!isFileDrag(e)) return; e.preventDefault(); $('media-drop').classList.remove('over'); uploadFiles(e.dataTransfer.files); });

// ---- Pastas da biblioteca ----
const folderLabel = (f) => (f === null ? 'Todas' : f === '' ? 'Sem pasta' : f);
function renderFolders() {
  const counts = new Map(mediaFolders.map((f) => [f.name, f.count]));
  const names = [...new Set([...mediaFolders.map((f) => f.name).filter(Boolean), ...newFolders])].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const item = (f, ico, n) => `<li><button type="button" class="folder ${mediaFolder === f ? 'active' : ''}" data-folder="${f === null ? '*' : esc(f)}" ${mediaFolder === f ? 'aria-current="true"' : ''}><i class="fa-solid ${ico}" aria-hidden="true"></i><span>${esc(folderLabel(f))}</span><small>${n}</small></button></li>`;
  $('media-folders').innerHTML = item(null, 'fa-layer-group', mediaAll.length)
    + (counts.get('') ? item('', 'fa-inbox', counts.get('')) : '')
    + names.map((f) => item(f, mediaFolder === f ? 'fa-folder-open' : 'fa-folder', counts.get(f) || 0)).join('')
    + '<li><button type="button" class="folder add" id="btn-folder-new"><i class="fa-solid fa-folder-plus" aria-hidden="true"></i><span>Nova pasta</span></button></li>';
  $('folder-actions').hidden = !mediaFolder;
}
async function askFolder(title, okText, value = '') {
  const r = await ask(title, `<label for="ask-folder">Nome da pasta</label><input id="ask-folder" name="folder" type="text" maxlength="80" required value="${esc(value)}" placeholder="Instagram - Reels" list="folder-list-ask"><datalist id="folder-list-ask">${mediaFolders.filter((f) => f.name).map((f) => `<option value="${esc(f.name)}">`).join('')}</datalist>`, okText);
  return r && r.folder.replace(/\s+/g, ' ').trim();
}
async function moveMedia(ids, folder) {
  const r = await send('api/media/move', 'POST', { ids, folder });
  toast(`${r.movidas} mídia(s) ${r.pasta ? `em "${r.pasta}"` : 'sem pasta'}`);
  mediaChecked.clear();
  loadMediaPage();
}
$('media-folders').onclick = async (e) => {
  const b = e.target.closest('button.folder');
  if (!b) return;
  if (b.id === 'btn-folder-new') {
    const name = await askFolder('Nova pasta', 'Criar');
    if (!name) return;
    if (mediaChecked.size && (await confirmBox('Nova pasta', `Mover as ${mediaChecked.size} mídia(s) marcadas para "${name}"?`, 'Mover'))) { mediaFolder = name; return moveMedia([...mediaChecked], name); }
    newFolders.add(name);
    mediaFolder = name;
  } else mediaFolder = b.dataset.folder === '*' ? null : b.dataset.folder;
  renderFolders();
  renderMediaGrid();
};
// Arrastar cartões (o arrastado, ou todos os marcados se ele estiver marcado) para uma pasta.
$('media-grid').addEventListener('dragstart', (e) => {
  const card = e.target.closest('.m-card');
  if (!card) return;
  const id = Number(card.dataset.media);
  const ids = mediaChecked.has(id) ? [...mediaChecked] : [id];
  e.dataTransfer.setData('application/x-media-ids', ids.join(','));
  e.dataTransfer.effectAllowed = 'move';
});
const folderDrop = (e) => e.target.closest('button.folder:not(.add)');
$('media-folders').addEventListener('dragover', (e) => {
  const b = folderDrop(e);
  if (!b || !e.dataTransfer.types.includes('application/x-media-ids') || b.dataset.folder === '*') return;
  e.preventDefault();
  document.querySelectorAll('button.folder.drop').forEach((x) => x !== b && x.classList.remove('drop'));
  b.classList.add('drop');
});
$('media-folders').addEventListener('dragleave', (e) => folderDrop(e)?.classList.remove('drop'));
$('media-folders').addEventListener('drop', (e) => {
  const b = folderDrop(e);
  const ids = e.dataTransfer.getData('application/x-media-ids');
  if (!b || !ids || b.dataset.folder === '*') return;
  e.preventDefault();
  b.classList.remove('drop');
  moveMedia(ids.split(',').map(Number), b.dataset.folder).catch((err) => toast(err.message, true));
});
$('btn-media-move').onclick = async () => {
  const opts = mediaFolders.filter((f) => f.name).map((f) => f.name).concat([...newFolders]).filter((f, i, a) => a.indexOf(f) === i);
  const r = await ask('Mover para pasta', `<p>${mediaChecked.size} mídia(s) marcada(s).</p>
    <label for="ask-move">Pasta</label><select id="ask-move" name="pick">${opts.map((f) => `<option value="${esc(f)}">${esc(f)}</option>`).join('')}<option value="__new" ${opts.length ? '' : 'selected'}>Nova pasta...</option><option value="__none">Sem pasta (tirar da pasta)</option></select>
    <label for="ask-move-new">Nome da nova pasta <span class="opt">só se escolher "Nova pasta"</span></label><input id="ask-move-new" name="folder" type="text" maxlength="80" placeholder="Instagram - Reels">`, 'Mover');
  if (!r) return;
  const folder = r.pick === '__none' ? '' : r.pick === '__new' ? r.folder.trim() : r.pick;
  if (r.pick === '__new' && !folder) return toast('Escreva o nome da nova pasta', true);
  moveMedia([...mediaChecked], folder).catch((err) => toast(err.message, true));
};
$('btn-media-all').onclick = () => { filteredMedia().forEach((m) => mediaChecked.add(m.id)); renderMediaGrid(); };
$('btn-folder-rename').onclick = async () => {
  const from = mediaFolder;
  const to = await askFolder(`Renomear "${from}"`, 'Renomear', from);
  if (!to || to === from) return;
  if (newFolders.delete(from)) { newFolders.add(to); mediaFolder = to; return renderFolders(); }
  try { await send('api/media/folders/rename', 'POST', { from, to }); mediaFolder = to; toast('Pasta renomeada'); loadMediaPage(); } catch (err) { toast(err.message, true); }
};
$('btn-folder-undo').onclick = async () => {
  const from = mediaFolder;
  if (newFolders.delete(from)) { mediaFolder = null; return loadMediaPage(); }
  if (!(await confirmBox('Desfazer pasta', `Desfazer a pasta "${from}"? Os arquivos dela não são apagados: ficam em "Sem pasta".`, 'Desfazer pasta'))) return;
  try { await send('api/media/folders/rename', 'POST', { from, to: '' }); mediaFolder = ''; loadMediaPage(); } catch (err) { toast(err.message, true); }
};

// ---- Instagram e Facebook ----
let socialAccounts = [];
async function loadSocial() {
  const r = await api('api/social');
  socialAccounts = r.accounts;
  $('social-redirect').textContent = r.redirectUri;
  $('social-domain').textContent = new URL(r.siteUrl).hostname;
  $('soc-app-id').value = r.appId;
  $('soc-secret').value = '';
  $('soc-secret').placeholder = r.hasSecret ? 'Guardada (deixe vazio para manter)' : '32 letras e números';
  $('soc-config').value = r.configId;
  $('btn-social-connect').hidden = !(r.appId && r.hasSecret);
  $('social-setup').open = !r.accounts.length;
  $('social-ads').innerHTML = r.adsUntil
    ? `<i class="fa-solid fa-bullhorn" aria-hidden="true"></i> Acesso aos anúncios ${r.adsUntil === 'sem prazo' ? 'sem prazo' : `até <b>${esc(r.adsUntil.split('-').reverse().join('/'))}</b>. Depois disso, gere um token novo e cole abaixo`}.`
    : r.accounts.length ? '<i class="fa-solid fa-bullhorn" aria-hidden="true"></i> Para ver os anúncios, cole um token novo (em "Configurar o app da Meta") marcando as contas de anúncio.' : '';
  $('social-companies').innerHTML = r.companies.map((c) => `<li><span><b>${esc(c.name)}</b><small>${c.pages} Página(s) · ${c.instagram} Instagram · não vence</small></span><button class="quiet danger" type="button" data-company="${c.id}" aria-label="Remover ${esc(c.name)}">Remover</button></li>`).join('') || '<li class="empty-line">Nenhuma empresa ainda.</li>';
  $('social-accounts').innerHTML = r.accounts.length ? r.accounts.map((a) => `<li><span class="post-avatar net ${a.network === 'instagram' ? 'ig' : 'fb'}" aria-hidden="true">${a.picture ? `<img src="${esc(a.picture)}" alt="">` : `<i class="fa-brands ${a.network === 'instagram' ? 'fa-instagram' : 'fa-facebook-f'}"></i>`}</span><span><b>${esc(a.username ? '@' + a.username : a.name)}</b><small>${a.network === 'instagram' ? `Instagram · ligado à Página ${esc(socialAccounts.find((x) => x.network === 'facebook' && x.ext_id === a.page_id)?.name || '')}` : 'Página do Facebook'}${a.company ? ` · ${esc(a.company)}, não vence` : ''}</small></span><button class="quiet danger" type="button" data-unlink="${a.id}">Desconectar</button></li>`).join('')
    : '<li class="empty-line">Nenhuma conta conectada.</li>';
}
$('form-social').onsubmit = async (e) => {
  e.preventDefault();
  try {
    await send('api/social/app', 'PUT', { appId: $('soc-app-id').value, appSecret: $('soc-secret').value, configId: $('soc-config').value });
    toast('App da Meta salvo. Agora toque em "Conectar com Facebook".');
    loadSocial();
  } catch (err) { toast(err.message, true); }
};
$('form-social-company').onsubmit = async (e) => {
  e.preventDefault();
  const b = e.submitter;
  if (b) b.disabled = true;
  try {
    const name = $('soc-company').value.trim();
    const r = await send('api/social/token', 'POST', { token: $('soc-company-token').value, company: name });
    e.target.reset();
    $('social-company-add').open = false;
    toast(`${name}: ${r.pages} Página(s) e ${r.instagram} Instagram sem vencimento`);
    loadSocial();
  } catch (err) { toast(err.message, true); } finally { if (b) b.disabled = false; }
};
$('social-companies').onclick = async (e) => {
  const b = e.target.closest('[data-company]');
  if (!b || !(await confirmBox('Remover empresa', 'As Páginas e os Instagrams dela saem do ZapFuse, e os posts programados neles não vão sair.', 'Remover'))) return;
  try { await send(`api/social/companies/${b.dataset.company}`, 'DELETE'); loadSocial(); } catch (err) { toast(err.message, true); }
};
$('form-social-token').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const r = await send('api/social/token', 'POST', { token: $('soc-token').value });
    $('soc-token').value = '';
    toast(`${r.pages} Página(s) e ${r.instagram} Instagram conectados`);
    loadSocial();
  } catch (err) { toast(err.message, true); }
};
async function refreshSocial(btn) {
  btn.disabled = true;
  const old = btn.textContent;
  btn.textContent = 'Buscando na Meta...';
  try {
    const r = await send('api/social/refresh', 'POST');
    toast(`${r.pages} Página(s) e ${r.instagram} Instagram${r.failed ? ` · ${r.failed} Página(s) sem resposta` : ''}`);
  } catch (err) { toast(err.message, true); }
  btn.disabled = false;
  btn.textContent = old;
}
$('btn-social-refresh').onclick = async (e) => { await refreshSocial(e.currentTarget); loadSocial(); };
$('btn-copy-redirect').onclick = () => navigator.clipboard.writeText($('social-redirect').textContent).then(() => toast('Endereço copiado'));
$('social-accounts').onclick = async (e) => {
  const b = e.target.closest('[data-unlink]');
  if (!b) return;
  if (!(await confirmBox('Desconectar conta', 'Desconectar esta conta? Os posts programados para ela vão falhar até você conectar de novo.', 'Desconectar'))) return;
  await send('api/social/accounts/' + b.dataset.unlink, 'DELETE');
  loadSocial();
};
// Volta do login do Facebook: /?social_ok=... ou /?social_erro=...
{
  const q = new URLSearchParams(location.search);
  if (q.has('social_ok') || q.has('social_erro')) {
    setTimeout(() => toast(q.get('social_ok') || 'Não conectou: ' + q.get('social_erro'), !q.has('social_ok')), 300);
    history.replaceState(null, '', location.pathname + location.hash);
  }
}
// ---- Menu lateral (no celular vira gaveta) ----
$('btn-menu').onclick = () => {
  const open = document.body.classList.toggle('menu-open');
  $('btn-menu').setAttribute('aria-expanded', String(open));
};

// ---- Início: os três canais e a agenda de hoje ----
const CH = { wa: { name: 'WhatsApp', cls: 'wa', fa: 'fa-whatsapp', href: '#hoje' }, ig: { name: 'Instagram', cls: 'ig', fa: 'fa-instagram', href: '#instagram' }, fb: { name: 'Facebook', cls: 'fb', fa: 'fa-facebook', href: '#facebook' } };
const nowStamp = (min = 0) => {
  const d = new Date(Date.now() + min * 60000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
function netSummary(n, o) {
  if (!o.accounts) return '<p class="ch-sub">Nenhuma conta conectada. <span class="link">Conectar</span></p>';
  const next = o.next ? `Próximo: ${esc(shortDate(o.next.send_at))} em ${esc(String(o.next.target_name || '').replace(/ \((Instagram|Facebook)\)$/, ''))}` : 'Nada programado.';
  return `<p class="ch-big"><b>${o.sent}</b> publicado(s) hoje</p>
    <p class="ch-sub">${o.pending} para hoje · ${o.week} nos próximos 7 dias${o.failed ? ` · <b class="bad">${o.failed} falha(s)</b>` : ''}</p>
    <p class="ch-sub">${next}</p>`;
}
async function loadOverview() {
  let o;
  try { o = await api('api/overview'); } catch { return; }
  $('home-date').textContent = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  const w = o.whatsapp;
  const waState = w.state === 'ready' ? (w.health === 'red' ? 'Pausado' : 'Conectado') : w.state === 'qr' ? 'Desconectado' : 'Abrindo';
  $('ov-channels').innerHTML = `
    <a class="channel wa" href="#hoje">
      <span class="ch-head"><i class="fa-brands fa-whatsapp brand wa big" aria-hidden="true"></i><b>WhatsApp</b><span class="pill ${w.state === 'ready' && w.health !== 'red' ? 'ok' : 'paused'}">${waState}</span></span>
      <p class="ch-big"><b>${w.sentToday}</b> de ${w.limit} mensagens de campanha</p>
      <p class="ch-sub">${esc(w.healthText || '')} Envio automático ${w.autoOn ? 'ligado' : 'desligado'}.</p>
    </a>
    <a class="channel ig" href="#instagram">
      <span class="ch-head"><i class="fa-brands fa-instagram brand ig big" aria-hidden="true"></i><b>Instagram</b><span class="pill ${o.instagram.accounts ? 'ok' : 'paused'}">${o.instagram.accounts} conta(s)</span></span>
      ${netSummary('ig', o.instagram)}
    </a>
    <a class="channel fb" href="#facebook">
      <span class="ch-head"><i class="fa-brands fa-facebook brand fb big" aria-hidden="true"></i><b>Facebook</b><span class="pill ${o.facebook.accounts ? 'ok' : 'paused'}">${o.facebook.accounts} Página(s)</span></span>
      ${netSummary('fb', o.facebook)}
    </a>`;
  const label = { sent: 'Feito', pending: 'Aguardando', failed: 'Não saiu', canceled: 'Hoje não' };
  $('ov-agenda').innerHTML = o.agenda.length ? o.agenda.map((a) => `<li class="ag ${a.status}">
      <b class="time">${esc(a.time)}</b>
      <i class="fa-brands ${CH[a.channel].fa} brand ${CH[a.channel].cls}" title="${CH[a.channel].name}" aria-label="${CH[a.channel].name}"></i>
      ${a.media ? `<span class="ag-thumb">${mediaThumb(a.media)}</span>` : ''}
      <span class="ag-txt"><b>${esc(String(a.title).replace(/ \((Instagram|Facebook)\)$/, ''))}</b><small>${esc(a.sub || '')}</small></span>
      <span class="pill ${a.status === 'sent' ? 'ok' : a.status === 'pending' ? 'active' : 'paused'}">${label[a.status]}</span>
      ${a.link ? `<a class="link" href="${esc(a.link)}" target="_blank" rel="noopener">Ver</a>` : `<a class="link" href="${CH[a.channel].href}">Abrir</a>`}
    </li>`).join('') : '<li class="empty-line">Nada para hoje em nenhum canal.</li>';
  $('ov-events').innerHTML = o.events.length
    ? o.events.map((e) => `<li class="ev ${esc(e.level)}"><time>${esc(shortDate(e.created_at))}</time><span>${esc(e.message)}</span></li>`).join('')
    : '<li class="empty-line">Nada por enquanto.</li>';
}

// ---- Páginas do Instagram e do Facebook ----
const NETS = {
  ig: { key: 'ig', network: 'instagram', name: 'Instagram', max: 2200 },
  fb: { key: 'fb', network: 'facebook', name: 'Facebook', max: 5000 },
};
const netState = { ig: { media: [], format: '', tab: 'pending' }, fb: { media: [], format: '', tab: 'pending' } };
function buildNet(n) {
  const N = NETS[n];
  const v = $(n === 'ig' ? 'view-instagram' : 'view-facebook');
  v.innerHTML = `
    <div class="view-head"><h1 id="h-net-${n}"><i class="fa-brands ${n === 'ig' ? 'fa-instagram' : 'fa-facebook'} brand ${n} big" aria-hidden="true"></i>${N.name}</h1><div class="net-accounts"><span data-accounts class="net-accounts"></span><button class="quiet" type="button" data-refresh>Atualizar contas</button></div></div>
    <section class="card net-empty" data-empty hidden>
      <h2>Nenhuma conta do ${N.name} conectada</h2>
      <p class="note">Conecte em Ajustes, no cartão "Instagram e Facebook". Depois disso, você publica e programa por aqui.</p>
      <p class="note">Já ligou o Instagram à Página? Toque em "Atualizar contas", no alto.</p>
      <a class="btn primary" href="#ajustes">Ir para Ajustes</a>
    </section>
    <div data-body>
      <div class="net-stats" data-stats></div>
      <div class="compose-grid">
        <form class="card net-composer" data-form novalidate>
          <h2>Novo post</h2>
          <fieldset class="pick-accounts" data-accs><legend class="sub">Publicar em</legend></fieldset>
          ${n === 'ig' ? `<div class="seg-toggle" data-format role="group" aria-label="Formato">
            <button type="button" data-f="" aria-pressed="true">Post, Reels ou carrossel</button>
            <button type="button" data-f="story" aria-pressed="false">Story</button></div>` : ''}
          <h3 class="sub">Fotos e vídeos ${n === 'fb' ? '<span class="opt">opcional</span>' : ''}</h3>
          <ul class="compose-media" data-media></ul>
          <div class="image-actions left">
            <button class="soft" type="button" data-lib>Escolher da biblioteca</button>
            <button class="soft" type="button" data-upload>Enviar arquivo</button>
            <input type="file" multiple hidden data-file accept="${n === 'ig' ? 'image/jpeg,video/mp4,video/quicktime' : 'image/*,video/mp4,video/quicktime'}">
          </div>
          <p class="note" data-hint></p>
          <div class="section-head spaced"><label class="sub flat" for="net-text-${n}">${n === 'ig' ? 'Legenda' : 'Texto do post'}</label><span class="note" data-count></span></div>
          <textarea id="net-text-${n}" rows="5" maxlength="${N.max}" data-text placeholder="${n === 'ig' ? 'Escreva a legenda. Hashtags no fim.' : 'Escreva o post da Página.'}"></textarea>
          <fieldset class="when-row">
            <legend class="sub">Quando</legend>
            <label class="check"><input type="radio" name="when-${n}" value="now" checked> Agora</label>
            <label class="check"><input type="radio" name="when-${n}" value="later"> Programar</label>
            <input type="datetime-local" data-when aria-label="Dia e hora" hidden>
          </fieldset>
          <div class="dlg-actions"><button class="primary" type="submit" data-submit>Publicar agora</button><span class="note" data-busy aria-live="polite"></span></div>
        </form>
        <div class="net-preview" data-preview aria-label="Prévia do post"></div>
      </div>
      ${n === 'fb' ? `<section class="card page-look" aria-labelledby="h-look">
        <div class="section-head"><h2 id="h-look">Aparência da Página</h2><select data-page aria-label="Página"></select></div>
        <div class="look" data-look></div>
        <div class="image-actions left"><button class="soft" type="button" data-set="perfil">Trocar foto de perfil</button><button class="soft" type="button" data-set="capa">Trocar capa</button></div>
        <p class="note">Escolha uma foto da biblioteca. Capa: 1640×624. Foto de perfil: quadrada, a partir de 320×320.</p>
      </section>` : ''}
      <section class="card" aria-labelledby="h-net-posts-${n}">
        <div class="section-head"><h2 id="h-net-posts-${n}">Posts</h2><a class="link" href="#agendamentos/${n}">Abrir em Agendamentos</a>
          <div class="tabs" data-tabs role="tablist" aria-label="Filtrar posts">
            <button data-status="pending" class="active" role="tab">Próximos</button><button data-status="sent" role="tab">Publicados</button><button data-status="failed" role="tab">Falhas</button><button data-status="canceled" role="tab">Cancelados</button>
          </div></div>
        <div class="posts" data-posts></div>
      </section>
    </div>`;
  const q = (sel) => v.querySelector(sel);
  const st = netState[n];
  const form = q('[data-form]');
  form.addEventListener('input', () => renderNetPreview(n));
  form.addEventListener('change', (e) => {
    if (e.target.name === `when-${n}`) {
      const later = e.target.value === 'later';
      q('[data-when]').hidden = !later;
      if (later && !q('[data-when]').value) q('[data-when]').value = nowStamp(60).replace(' ', 'T');
      q('[data-submit]').textContent = later ? 'Programar' : 'Publicar agora';
    }
    renderNetPreview(n);
  });
  q('[data-format]')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-f]');
    if (!b) return;
    st.format = b.dataset.f;
    v.querySelectorAll('[data-f]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    renderNetPreview(n);
  });
  q('[data-lib]').onclick = async () => {
    st.media.push(...(await pickLibrary((m) => m.kind === 'image' || m.kind === 'video', st.media.map((m) => m.id))));
    renderNetMedia(n);
  };
  q('[data-upload]').onclick = () => q('[data-file]').click();
  q('[data-file]').onchange = async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    for (const f of files) {
      q('[data-busy]').textContent = `Enviando ${f.name}...`;
      const li = document.createElement('li');
      li.innerHTML = '<small></small><span class="bar"><span></span></span>';
      const id = await uploadOne(f, li);
      if (!id) { toast(`${f.name}: ${li.querySelector('small').textContent}`, true); continue; }
      const { media: all } = await api('api/media');
      const m = all.find((x) => x.id === id);
      if (m) st.media.push(m);
    }
    q('[data-busy]').textContent = '';
    renderNetMedia(n);
  };
  q('[data-media]').onclick = (e) => {
    const b = e.target.closest('[data-mv]');
    if (!b) return;
    const i = Number(b.dataset.i);
    if (b.dataset.mv === 'x') st.media.splice(i, 1);
    else if (i > 0) [st.media[i - 1], st.media[i]] = [st.media[i], st.media[i - 1]];
    renderNetMedia(n);
  };
  form.onsubmit = (e) => { e.preventDefault(); submitNet(n); };
  q('[data-tabs]').onclick = (e) => {
    const b = e.target.closest('button[data-status]');
    if (!b) return;
    st.tab = b.dataset.status;
    v.querySelectorAll('[data-tabs] button').forEach((x) => x.classList.toggle('active', x === b));
    loadNetPosts(n);
  };
  q('[data-posts]').onclick = (e) => onPostClick(e, () => loadNet(n));
  q('[data-refresh]').onclick = async (e) => { await refreshSocial(e.currentTarget); loadNet(n); };
  if (n === 'fb') {
    q('[data-page]').onchange = () => loadPageLook();
    v.querySelectorAll('[data-set]').forEach((b) => (b.onclick = () => setPageImage(b.dataset.set)));
  }
}
const netView = (n) => $(n === 'ig' ? 'view-instagram' : 'view-facebook');
function renderNetMedia(n) {
  const st = netState[n];
  netView(n).querySelector('[data-media]').innerHTML = st.media.map((m, i) => `<li><span class="cm-thumb ${m.kind}">${mediaThumb(m)}</span><span class="cm-name"><b>${esc(m.name)}</b><small>${esc(KIND_LABEL[m.kind])} · ${fmtSize(m.size)}</small></span>
    ${i ? `<button type="button" class="quiet" data-mv="up" data-i="${i}" aria-label="Subir ${esc(m.name)}"><i class="fa-solid fa-arrow-up" aria-hidden="true"></i></button>` : ''}<button type="button" class="quiet danger" data-mv="x" data-i="${i}" aria-label="Tirar ${esc(m.name)}">Tirar</button></li>`).join('');
  renderNetPreview(n);
}
// Regras de cada rede, para avisar antes de publicar (o servidor confere de novo).
function netWhy(n, media, format, text) {
  if (media.some((m) => m.kind !== 'image' && m.kind !== 'video')) return 'Só fotos e vídeos.';
  if (n === 'ig') {
    if (!media.length) return 'O Instagram precisa de pelo menos uma foto ou um vídeo.';
    if (media.some((m) => m.kind === 'image' && m.mime !== 'image/jpeg')) return 'O Instagram só aceita fotos em JPG.';
    if (media.some((m) => m.kind === 'video' && !['video/mp4', 'video/quicktime'].includes(m.mime))) return 'O Instagram só aceita vídeos MP4 ou MOV.';
    if (media.length > 10) return 'No máximo 10 mídias (carrossel).';
    if (format === 'story' && media.length > 1) return 'Um story leva uma mídia só.';
  } else {
    if (media.some((m) => m.kind === 'video') && media.length > 1) return 'No Facebook, vídeo vai sozinho.';
    if (media.length > 10) return 'No máximo 10 fotos.';
    if (!media.length && !text.trim()) return 'Escreva o texto ou escolha uma foto.';
  }
  return '';
}
function renderNetPreview(n) {
  const v = netView(n);
  const st = netState[n];
  const text = v.querySelector('[data-text]').value;
  const accs = socialAccounts.filter((a) => a.network === NETS[n].network && v.querySelector(`[data-acc="${a.id}"]`)?.checked);
  const acc = accs[0] || socialAccounts.find((a) => a.network === NETS[n].network);
  const later = v.querySelector(`[name="when-${n}"]:checked`)?.value === 'later';
  const when = later && v.querySelector('[data-when]').value ? shortDate(v.querySelector('[data-when]').value.replace('T', ' ')) : 'Agora';
  const shown = renderTemplate(text, null, new Date().getHours());
  v.querySelector('[data-count]').textContent = `${text.length}/${NETS[n].max}`;
  const why = netWhy(n, st.media, st.format, text);
  v.querySelector('[data-hint]').textContent = why || (n === 'ig' ? (st.format === 'story' ? 'Vai como story (some em 24 h).' : st.media.length > 1 ? `Vai como carrossel de ${st.media.length}.` : st.media[0]?.kind === 'video' ? 'Vai como Reels.' : '') : '');
  v.querySelector('[data-hint]').classList.toggle('err', !!why);
  const first = st.media[0];
  const shot = first ? (first.kind === 'video' ? `<video src="${esc(first.url)}#t=0.5" preload="metadata" muted playsinline></video><span class="play" aria-hidden="true"><i class="fa-solid fa-play"></i></span>` : `<img src="${esc(first.url)}" alt="">`) : '';
  const avatar = acc?.picture ? `<img src="${esc(acc.picture)}" alt="">` : '';
  const who = acc ? (acc.username || acc.name) : NETS[n].name;
  v.querySelector('[data-preview]').innerHTML = n === 'ig'
    ? (st.format === 'story'
      ? `<div class="ig-story">${shot || '<span class="ph">Escolha uma foto ou vídeo</span>'}<span class="ig-story-head"><span class="av">${avatar}</span><b>${esc(who)}</b><small>${esc(when)}</small></span></div>`
      : `<div class="ig-post"><div class="ig-head"><span class="av">${avatar}</span><b>${esc(who)}</b><small>${esc(when)}</small></div>
          <div class="ig-media">${shot || '<span class="ph">Escolha uma foto ou vídeo</span>'}${st.media.length > 1 ? `<span class="count">1/${st.media.length}</span>` : ''}</div>
          ${st.media.length > 1 ? `<div class="dots">${st.media.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div>` : ''}
          <div class="ig-icons" aria-hidden="true"><i class="fa-regular fa-heart"></i><i class="fa-regular fa-comment"></i><i class="fa-regular fa-paper-plane"></i><i class="fa-regular fa-bookmark save"></i></div>
          <p class="ig-cap"><b>${esc(who)}</b> ${esc(shown)}</p></div>`)
    : `<div class="fb-post"><div class="fb-head"><span class="av">${avatar}</span><span><b>${esc(acc?.name || 'Sua Página')}</b><small>${esc(when)} · <i class="fa-solid fa-earth-americas" aria-hidden="true"></i></small></span></div>
        ${shown.trim() ? `<p class="fb-text">${esc(shown)}</p>` : ''}
        ${st.media.length ? `<div class="fb-media n${Math.min(st.media.length, 4)}">${st.media.slice(0, 4).map((m, i) => `<span>${m.kind === 'video' ? `<video src="${esc(m.url)}#t=0.5" preload="metadata" muted playsinline></video><span class="play" aria-hidden="true"><i class="fa-solid fa-play"></i></span>` : `<img src="${esc(m.url)}" alt="">`}${i === 3 && st.media.length > 4 ? `<b class="more">+${st.media.length - 4}</b>` : ''}</span>`).join('')}</div>` : ''}
        <div class="fb-bar" aria-hidden="true"><span><i class="fa-regular fa-thumbs-up"></i>Curtir</span><span><i class="fa-regular fa-comment"></i>Comentar</span><span><i class="fa-solid fa-share"></i>Compartilhar</span></div></div>`;
}
async function loadNet(n) {
  const v = netView(n);
  if (!v.childElementCount) buildNet(n);
  const r = await api('api/social');
  socialAccounts = r.accounts;
  const N = NETS[n];
  const accs = r.accounts.filter((a) => a.network === N.network);
  v.querySelector('[data-empty]').hidden = !!accs.length;
  v.querySelector('[data-body]').hidden = !accs.length;
  v.querySelector('[data-accounts]').innerHTML = accs.slice(0, 6).map((a) => `<span class="acc-chip">${a.picture ? `<img src="${esc(a.picture)}" alt="">` : ''}${esc(a.username ? '@' + a.username : a.name)}</span>`).join('') + (accs.length > 6 ? `<span class="acc-chip">+${accs.length - 6}</span>` : '');
  if (!accs.length) return;
  const box = v.querySelector('[data-accs]');
  const checked = new Set([...box.querySelectorAll('input:checked')].map((i) => i.value));
  box.innerHTML = '<legend class="sub">Publicar em</legend>' + accs.map((a, i) => `<label class="check acc-opt"><input type="checkbox" value="${a.id}" data-acc="${a.id}" ${checked.size ? (checked.has(String(a.id)) ? 'checked' : '') : (i === 0 ? 'checked' : '')}>${a.picture ? `<img src="${esc(a.picture)}" alt="">` : ''}${esc(a.username ? '@' + a.username : a.name)}</label>`).join('');
  if (n === 'fb') {
    const sel = v.querySelector('[data-page]');
    const cur = sel.value;
    sel.innerHTML = accs.map((a) => `<option value="${esc(a.ext_id)}">${esc(a.name)}</option>`).join('');
    if (cur) sel.value = cur;
    loadPageLook();
  }
  renderNetPreview(n);
  loadNetPosts(n);
}
async function loadNetPosts(n) {
  const v = netView(n);
  const st = netState[n];
  const [{ posts: list }, { posts: all }] = await Promise.all([
    api(`api/posts?rede=${n}&status=${st.tab}`),
    api(`api/posts?rede=${n}&status=all&de=${nowStamp().slice(0, 10)}`),
  ]);
  const today = nowStamp().slice(0, 10);
  const t = all.filter((p) => p.send_at.startsWith(today));
  v.querySelector('[data-stats]').innerHTML = `
    <span><b>${t.filter((p) => p.status === 'sent').length}</b> publicado(s) hoje</span>
    <span><b>${t.filter((p) => p.status === 'pending').length}</b> ainda hoje</span>
    <span><b>${all.filter((p) => p.status === 'pending').length}</b> programado(s) no total</span>
    ${t.some((p) => p.status === 'failed') ? `<span class="bad"><b>${t.filter((p) => p.status === 'failed').length}</b> falha(s) hoje</span>` : ''}`;
  const box = v.querySelector('[data-posts]');
  if (!list.length) { box.innerHTML = `<p class="empty">${st.tab === 'pending' ? 'Nada programado. Crie um post acima ou peça para a IA.' : 'Nada aqui.'}</p>`; return; }
  const byDay = new Map();
  for (const p of list) (byDay.get(p.send_at.slice(0, 10)) || byDay.set(p.send_at.slice(0, 10), []).get(p.send_at.slice(0, 10))).push(p);
  box.innerHTML = [...byDay].map(([day, items]) => `<section class="post-day"><h3>${esc(dayTitle(day))} <span class="note">${items.length} post(s)</span></h3><div class="post-grid">${items.map(postCard).join('')}</div></section>`).join('');
}
async function submitNet(n) {
  const v = netView(n);
  const st = netState[n];
  const N = NETS[n];
  const text = v.querySelector('[data-text]').value;
  const accs = socialAccounts.filter((a) => a.network === N.network && v.querySelector(`[data-acc="${a.id}"]`)?.checked);
  if (!accs.length) return toast('Marque pelo menos uma conta', true);
  const why = netWhy(n, st.media, st.format, text);
  if (why) return toast(why, true);
  const later = v.querySelector(`[name="when-${n}"]:checked`).value === 'later';
  const when = later ? v.querySelector('[data-when]').value.replace('T', ' ') : nowStamp(2); // 2 min: o motor não pega antes do "Publicar agora"
  if (later && !when) return toast('Escolha o dia e a hora', true);
  const btn = v.querySelector('[data-submit]');
  const busy = v.querySelector('[data-busy]');
  btn.disabled = true;
  try {
    const r = await send('api/posts/batch', 'POST', { lote: N.name, envios: accs.map((a) => ({ quando: when, rede: N.network, conta: a.ext_id, texto: text, midias: st.media.map((m) => '#' + m.id), formato: st.format || undefined })) });
    if (later) toast(`${r.created} post(s) programado(s)`);
    else {
      let ok = 0;
      for (const id of r.ids) {
        busy.textContent = `Publicando ${ok + 1} de ${r.ids.length}...${st.media.some((m) => m.kind === 'video') ? ' Vídeo pode levar alguns minutos.' : ''}`;
        try { await send(`api/posts/${id}/send-now`, 'POST'); ok++; } catch (err) {
          await send('api/posts/cancel', 'POST', { ids: [id] }).catch(() => {});
          toast(`Não publicou: ${err.message}`, true);
        }
      }
      if (ok) toast(`✅ Publicado em ${ok} conta(s)`);
    }
    st.media = [];
    v.querySelector('[data-text]').value = '';
    renderNetMedia(n);
  } catch (err) { toast(err.message, true); }
  btn.disabled = false;
  busy.textContent = '';
  loadNetPosts(n);
}
async function loadPageLook() {
  const v = netView('fb');
  const id = v.querySelector('[data-page]').value;
  const look = v.querySelector('[data-look]');
  if (!id) return;
  look.innerHTML = '<p class="note">Carregando...</p>';
  try {
    const p = await api('api/social/page/' + encodeURIComponent(id));
    look.innerHTML = `<div class="look-cover">${p.capa ? `<img src="${esc(p.capa)}" alt="Capa atual">` : '<span>Sem capa</span>'}</div>
      <div class="look-row"><span class="look-pic">${p.foto ? `<img src="${esc(p.foto)}" alt="Foto atual">` : ''}</span>
      <span><b>${esc(p.nome)}</b><small>${p.seguidores ?? p.curtidas ?? 0} seguidores${p.categoria ? ' · ' + esc(p.categoria) : ''}</small>${p.link ? `<a class="link" href="${esc(p.link)}" target="_blank" rel="noopener">Abrir no Facebook</a>` : ''}</span></div>`;
  } catch (err) { look.innerHTML = `<p class="err">${esc(err.message)}</p>`; }
}
async function setPageImage(kind) {
  const v = netView('fb');
  const page = v.querySelector('[data-page]').value;
  const { media: all } = await api('api/media');
  const imgs = all.filter((m) => m.kind === 'image');
  if (!imgs.length) return toast('Suba a imagem em Mídias primeiro', true);
  const r = await ask(kind === 'capa' ? 'Escolher a capa' : 'Escolher a foto de perfil', `<div class="pick-grid">${imgs.map((m, i) => `<label class="pick"><input type="radio" name="media" value="${m.id}" ${i ? '' : 'checked'}><span class="cm-thumb image">${mediaThumb(m)}</span><small>${esc(m.name)}</small></label>`).join('')}</div>`, kind === 'capa' ? 'Usar como capa' : 'Usar como foto');
  if (!r) return;
  try {
    toast('Enviando para o Facebook...');
    await send('api/social/page-image', 'POST', { page, mediaId: Number(r.media), kind });
    toast(kind === 'capa' ? '✅ Capa trocada' : '✅ Foto de perfil trocada');
    setTimeout(loadPageLook, 1500);
  } catch (err) { toast(err.message, true); }
}

// ---- Chaves de API ----
async function loadKeys() {
  const { keys } = await api('api/keys');
  $('keys').innerHTML = keys.length ? keys.map((k) => `<li><span><b>${esc(k.name)}</b><small>${esc(k.prefix)}… · criada ${esc(shortDate(k.created_at))}${k.last_used_at ? ` · usada ${esc(shortDate(k.last_used_at))}` : ' · nunca usada'}</small></span><button class="quiet danger" data-revoke="${k.id}">Revogar</button></li>`).join('')
    : '<li class="empty-line">Nenhuma chave.</li>';
}
$('btn-new-key').onclick = async () => {
  const r = await ask('Gerar chave de API', '<label for="ask-kname">Nome (para saber onde ela é usada)</label><input id="ask-kname" name="name" type="text" maxlength="60" placeholder="Claude no meu computador" required>', 'Gerar');
  if (!r) return;
  const k = await send('api/keys', 'POST', { name: r.name });
  const url = new URL('mcp', location.href).href;
  $('key-value').textContent = k.key;
  $('key-url').textContent = url;
  $('key-mcp').textContent = `claude mcp add --transport http zapfuse ${url} --header "Authorization: Bearer ${k.key}"`;
  $('dlg-key').showModal();
  loadKeys();
};
$('btn-copy-key').onclick = () => navigator.clipboard.writeText($('key-value').textContent).then(() => toast('Chave copiada'));
$('btn-copy-mcp').onclick = () => navigator.clipboard.writeText($('key-mcp').textContent).then(() => toast('Comando copiado'));
$('keys').onclick = async (e) => {
  const b = e.target.closest('[data-revoke]');
  if (!b) return;
  if (!(await confirmBox('Revogar chave', 'Revogar esta chave? O que usa ela para de funcionar na hora.', 'Revogar'))) return;
  await send('api/keys/' + b.dataset.revoke, 'DELETE');
  loadKeys();
};

// ---- Contatos ----
async function loadTags() {
  const r = await api('api/contacts');
  contacts = r.contacts;
  tags = r.tags;
  $('tag-list').innerHTML = tags.map((t) => `<option value="${esc(t.tag)}">`).join('');
  return r;
}
// Filtro por campanha: ids dos contatos da campanha escolhida (com a situação de cada um).
let campFilterItems = null;
async function loadCampFilter() {
  const { campaigns: list } = await api('api/campaigns');
  const cur = $('camp-filter').value;
  $('camp-filter').innerHTML = '<option value="">Todas as campanhas</option>' + list.map((c) => `<option value="${c.id}">Campanha: ${esc(c.name)}</option>`).join('');
  $('camp-filter').value = list.some((c) => String(c.id) === cur) ? cur : '';
  await refreshCampFilter();
}
async function refreshCampFilter() {
  const id = $('camp-filter').value;
  $('camp-status-filter').hidden = !id;
  campFilterItems = id ? (await api(`api/campaigns/${id}/items`)).items : null;
}
async function loadContacts() {
  await Promise.all([loadTags(), loadCampFilter()]);
  const cur = $('tag-filter').value;
  $('tag-filter').innerHTML = '<option value="">Todas as etiquetas</option><option value="__none">Sem etiqueta</option>' +
    tags.map((t) => `<option value="${esc(t.tag)}">${esc(t.tag)} (${t.n})</option>`).join('');
  $('tag-filter').value = [...$('tag-filter').options].some((o) => o.value === cur) ? cur : '';
  renderContacts();
}
function contactFlags(c) {
  const out = [];
  if (c.opted_out) out.push('<span class="st failed">Pediu para sair</span>');
  if (c.no_whatsapp) out.push('<span class="st failed">Sem WhatsApp</span>');
  if (c.replied_at) out.push(`<span class="st replied">Respondeu ${esc(shortDate(c.replied_at).slice(0, 5))}</span>`);
  else if (c.warm) out.push('<span class="st sent">Já conversou</span>');
  if (c.checked_at && !c.no_whatsapp) out.push('<span class="st checked">Tem WhatsApp ✓</span>');
  return out.join('');
}
function renderContacts() {
  const tag = $('tag-filter').value;
  const flag = $('flag-filter').value;
  const cst = $('camp-status-filter').value;
  const inCamp = campFilterItems && new Map(campFilterItems.map((i) => [i.contact_id, i]));
  const campOk = (c) => {
    if (!inCamp) return true;
    const it = inCamp.get(c.id);
    if (cst === 'out') return !it;
    if (!it) return false;
    return !cst || (cst === 'replied' ? !!it.replied_at : it.status === cst);
  };
  const list = contacts.filter((c) => campOk(c) &&
    (!tag || (tag === '__none' ? !c.tags.length : c.tags.includes(tag))) &&
    (!flag || (flag === 'replied' ? !!c.replied_at : flag === 'checked' ? !!c.checked_at && !c.no_whatsapp : flag === 'noname' ? !c.name : flag === 'unchecked' ? !c.checked_at && !c.no_whatsapp : !!c[flag])));
  $('contact-rows').innerHTML = list.map((c) => `<tr>
    <td class="select-col"><input type="checkbox" class="contact-select" value="${c.id}" aria-label="Marcar ${esc(c.name || formatPhone(c.phone))}"></td>
    <td class="contact"><b>${esc(c.name || 'Sem nome')}</b><span>${esc(formatPhone(c.phone))}</span></td>
    <td>${c.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</td>
    <td>${contactFlags(c)}</td>
    <td class="when">${esc(shortDate(c.last_sent_at))}</td>
    <td class="actions"><button class="quiet" data-edit-contact="${c.id}">Editar</button></td>
  </tr>`).join('');
  filterTable('contact-rows', 'contact-search', 'contacts-empty');
  $('contacts-all').checked = false;
  updateContactSelection();
}
$('tag-filter').onchange = renderContacts;
$('camp-filter').onchange = async () => { await refreshCampFilter(); renderContacts(); };
$('camp-status-filter').onchange = renderContacts;
$('btn-open-extract').onclick = async () => { await loadTags(); $('dlg-add').showModal(); $('extract-more').open = true; $('add-tags').focus(); };
// Etiquetas: ver quantas pessoas têm cada uma, renomear (ou juntar) e apagar.
async function openTags() {
  await loadTags();
  const body = tags.length ? `<p class="note">Renomear para um nome que já existe junta as duas etiquetas. Apagar tira a etiqueta dos contatos; os contatos ficam.</p>
    <ul class="plain-list tag-admin">${tags.map((t) => `<li><span><span class="tag">${esc(t.tag)}</span> <small>${t.n} contato(s)</small></span><span><button type="button" class="quiet" data-tag-show="${esc(t.tag)}">Ver</button><button type="button" class="quiet" data-tag-rename="${esc(t.tag)}">Renomear</button><button type="button" class="quiet danger" data-tag-del="${esc(t.tag)}">Apagar</button></span></li>`).join('')}</ul>`
    : '<p class="empty">Nenhuma etiqueta ainda. Marque contatos e use "Pôr etiqueta", ou ponha etiquetas ao adicionar e extrair.</p>';
  ask('Etiquetas', body, 'Fechar');
}
$('btn-tags').onclick = openTags;
document.addEventListener('click', async (e) => {
  const show = e.target.closest('[data-tag-show]');
  const ren = e.target.closest('[data-tag-rename]');
  const del = e.target.closest('[data-tag-del]');
  if (!show && !ren && !del) return;
  await new Promise((r) => { $('dlg-ask').addEventListener('close', () => setTimeout(r), { once: true }); $('dlg-ask').close(); });
  if (show) { $('tag-filter').value = show.dataset.tagShow; return renderContacts(); }
  if (ren) {
    const r = await ask('Renomear etiqueta', `<label for="ask-tagname">Novo nome para "${esc(ren.dataset.tagRename)}"</label><input id="ask-tagname" name="name" type="text" list="tag-list" required value="${esc(ren.dataset.tagRename)}">`, 'Renomear');
    if (r) { const x = await send('api/tags/rename', 'POST', { from: ren.dataset.tagRename, to: r.name }); toast(`${x.changed} contato(s) atualizados`); await loadContacts(); }
    return openTags();
  }
  if (await confirmBox('Apagar etiqueta', `Tirar a etiqueta "${del.dataset.tagDel}" de todos os contatos? Os contatos ficam.`, 'Apagar etiqueta')) {
    const x = await send('api/tags/rename', 'POST', { from: del.dataset.tagDel, to: '' });
    toast(`Etiqueta tirada de ${x.changed} contato(s)`);
    await loadContacts();
  }
  openTags();
});
$('flag-filter').onchange = renderContacts;
$('contact-search').oninput = () => { filterTable('contact-rows', 'contact-search', 'contacts-empty'); updateContactSelection(); };
const selectedContacts = () => [...document.querySelectorAll('#contact-rows tr:not([hidden]) .contact-select:checked')].map((b) => Number(b.value));
function updateContactSelection() {
  const n = selectedContacts().length;
  $('contacts-selected').textContent = n;
  ['btn-c-tag', 'btn-c-untag', 'btn-c-campaign', 'btn-c-verify', 'btn-c-delete'].forEach((id) => ($(id).disabled = n === 0));
  const visible = [...$('contact-rows').rows].filter((r) => !r.hidden).length;
  $('contacts-count').textContent = `${visible} de ${contacts.length} contato(s)`;
}
$('contact-rows').onchange = updateContactSelection;
$('contacts-all').onchange = (e) => {
  document.querySelectorAll('#contact-rows tr:not([hidden]) .contact-select').forEach((b) => (b.checked = e.target.checked));
  updateContactSelection();
};
$('btn-c-tag').onclick = async () => {
  const ids = selectedContacts();
  const r = await ask('Pôr etiqueta', `<label for="ask-tag">Etiqueta(s) para ${ids.length} contato(s), separadas por vírgula</label><input id="ask-tag" name="tag" type="text" list="tag-list" required>`, 'Pôr');
  if (!r) return;
  const res = await send('api/contacts/bulk', 'POST', { ids, action: 'tag', add: r.tag });
  toast(`Etiqueta posta em ${res.changed} contato(s)`);
  loadContacts();
};
$('btn-c-untag').onclick = async () => {
  const ids = selectedContacts();
  const r = await ask('Tirar etiqueta', `<label for="ask-tag">Etiqueta a tirar de ${ids.length} contato(s)</label><input id="ask-tag" name="tag" type="text" list="tag-list" required>`, 'Tirar');
  if (!r) return;
  await send('api/contacts/bulk', 'POST', { ids, action: 'tag', remove: r.tag });
  loadContacts();
};
$('btn-c-campaign').onclick = async () => {
  const ids = selectedContacts();
  const { campaigns: list } = await api('api/campaigns');
  if (!list.length) return toast('Crie uma campanha primeiro', true);
  const r = await ask('Colocar numa campanha', `<label for="ask-camp">Campanha para ${ids.length} contato(s)</label>
    <select id="ask-camp" name="campaignId">${list.map((c) => `<option value="${c.id}">${esc(c.name)} (${CAMP_LABEL[c.status]})</option>`).join('')}</select>
    <label class="check"><input type="checkbox" name="requeue" value="1"> Quem já recebeu esta campanha volta para a fila</label>`, 'Colocar');
  if (!r) return;
  const res = await send('api/contacts/bulk', 'POST', { ids, action: 'campaign', campaignId: Number(r.campaignId), requeue: r.requeue === '1' });
  toast(`${res.added} entraram na campanha${res.requeued ? `, ${res.requeued} voltaram para a fila` : ''}${res.skipped ? `, ${res.skipped} ficaram de fora` : ''}`);
};
$('btn-c-verify').onclick = async () => {
  const r = await send('api/verify/add', 'POST', { fromContacts: true, ids: selectedContacts() });
  toast(`${r.total} contato(s) na fila de verificação`);
  location.hash = '#verificar';
};
$('btn-c-delete').onclick = async () => {
  const ids = selectedContacts();
  if (!(await confirmBox('Apagar contatos', `Apagar ${ids.length} contato(s)? Eles saem também das campanhas. O histórico de envios fica.`, 'Apagar'))) return;
  const res = await send('api/contacts/bulk', 'POST', { ids, action: 'delete' });
  toast(`${res.removed} apagado(s)`);
  loadContacts();
};
let editingContact = null;
$('contact-rows').onclick = (e) => {
  const b = e.target.closest('[data-edit-contact]');
  if (!b) return;
  editingContact = contacts.find((c) => c.id === Number(b.dataset.editContact));
  $('ct-phone').textContent = formatPhone(editingContact.phone);
  $('ct-name').value = editingContact.name || '';
  $('ct-tags').value = editingContact.tags.join(', ');
  $('ct-optout').checked = !!editingContact.opted_out;
  $('dlg-contact').showModal();
};
$('form-contact').onsubmit = async (e) => {
  e.preventDefault();
  try {
    await send('api/contacts/' + editingContact.id, 'PUT', { name: $('ct-name').value, tags: $('ct-tags').value, optedOut: $('ct-optout').checked });
    $('dlg-contact').close();
    loadContacts();
  } catch (err) { toast(err.message, true); }
};

// Busca esconde linhas já carregadas.
function filterTable(rowsId, searchId, emptyId) {
  const q = $(searchId).value.trim().toLowerCase();
  const digits = q.replace(/\D/g, '');
  let shown = 0;
  for (const tr of $(rowsId).rows) {
    const text = tr.cells[1].textContent.toLowerCase();
    const hit = !q || text.includes(q) || (digits && text.replace(/\D/g, '').includes(digits));
    tr.hidden = !hit;
    if (hit) shown++;
  }
  $(emptyId).hidden = shown > 0;
}

// ---- Adicionar contatos ----
$('btn-open-add').onclick = async () => { await loadTags(); $('dlg-add').showModal(); $('numbers').focus(); };
$('btn-add').onclick = async () => {
  const text = $('numbers').value;
  if (!text.trim()) return;
  try {
    const r = await send('api/contacts', 'POST', { text, tags: $('add-tags').value });
    let msg = `${r.added} novo(s)`;
    if (r.existing) msg += `, ${r.existing} já existia(m)`;
    if (r.invalid.length) msg += `, ${r.invalid.length} linha(s) sem número válido: ${r.invalid.join(' | ')}`;
    $('add-result').textContent = msg;
    $('numbers').value = r.invalid.join('\n');
    loadContacts();
  } catch (err) { toast(err.message, true); }
};
async function importSent(body, button) {
  button.disabled = true;
  try {
    const r = await send('api/contacts/import-sent', 'POST', { ...body, tags: $('add-tags').value });
    $('import-result').textContent = `${r.total} já tinham recebido: ${r.added} novo(s) nos contatos.`;
    loadContacts();
    return true;
  } catch (err) {
    $('import-result').textContent = err.message;
    toast(err.message, true);
  } finally {
    button.disabled = false;
  }
}
$('btn-import-mine').onclick = (e) => importSent({}, e.target);
$('form-import-other').onsubmit = async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  if (await importSent({ email: f.get('email'), password: f.get('password') }, e.target.querySelector('button'))) e.target.reset();
};
async function extractContacts(source, groupIds = []) {
  const buttons = [$('btn-extract-chats'), $('btn-extract-contacts'), $('btn-load-groups'), $('btn-extract-groups')];
  buttons.forEach((b) => (b.disabled = true));
  showExtractFeedback('busy', 'Lendo os contatos do seu WhatsApp...');
  try {
    let job = await send('api/contacts/extract', 'POST', { source, groupIds, tags: $('add-tags').value });
    while (job?.state === 'running') {
      await new Promise((r) => setTimeout(r, 1000));
      job = await api('api/contacts/extract');
      if (job?.total) showExtractFeedback('busy', `Lendo os contatos do seu WhatsApp: ${job.done} de ${job.total}...`);
    }
    if (!job || job.state === 'error') throw new Error(job?.error || 'A leitura foi interrompida');
    const r = job.result;
    loadContacts();
    const parts = [`${r.total} contato(s) com número`, `${r.added} novo(s)`];
    if (r.existing) parts.push(`${r.existing} já existia(m)`);
    if (r.unresolved) parts.push(`${r.unresolved} sem número visível (privacidade do WhatsApp)`);
    showExtractFeedback(r.total ? 'success' : 'warning', r.total ? `Pronto: ${parts.join(', ')}.` : `Li ${r.examined || 0} contato(s), mas nenhum mostrou o número.`);
  } catch (err) {
    showExtractFeedback('error', `Não deu para ler os contatos: ${err.message}`);
  } finally {
    buttons.forEach((b) => (b.disabled = false));
  }
}
function showExtractFeedback(type, message) {
  const result = $('extract-result');
  result.hidden = false;
  result.className = `extract-feedback ${type}`;
  result.textContent = message;
}
$('btn-extract-chats').onclick = () => extractContacts('chats');
$('btn-extract-contacts').onclick = () => extractContacts('contacts');
$('btn-load-groups').onclick = async () => {
  $('btn-load-groups').disabled = true;
  showExtractFeedback('busy', 'Procurando seus grupos...');
  try {
    const { groups } = await api('api/whatsapp/groups');
    $('group-options').innerHTML = groups.map((g) => `<label><input type="checkbox" value="${esc(g.id)}"> <span>${esc(g.name)}</span>${g.size ? `<small>${g.size} pessoas</small>` : ''}</label>`).join('');
    $('group-picker').hidden = false;
    showExtractFeedback(groups.length ? 'success' : 'warning', groups.length ? `${groups.length} grupo(s). Marque os que quiser e toque em Buscar.` : 'Nenhum grupo encontrado neste WhatsApp.');
    $('groups-all').checked = false;
  } catch (err) {
    showExtractFeedback('error', `Não deu para listar os grupos: ${err.message}`);
  } finally {
    $('btn-load-groups').disabled = false;
  }
};
$('groups-all').onchange = (e) => document.querySelectorAll('#group-options input').forEach((i) => (i.checked = e.target.checked));
$('btn-extract-groups').onclick = () => {
  const ids = [...document.querySelectorAll('#group-options input:checked')].map((i) => i.value);
  if (!ids.length) return toast('Marque pelo menos um grupo', true);
  extractContacts('groups', ids);
};

// ---- Ajustes ----
let windowsDraft = [];
async function loadSettings() {
  const c = await api('api/settings');
  $('cfg-limit').value = c.dailyLimit;
  $('cfg-gap').value = c.minGap;
  $('cfg-cooldown').value = c.cooldownDays;
  $('cfg-warmup').checked = c.warmup;
  $('cfg-warmup-level').value = c.warmupLevel;
  $('cfg-warmup-step').value = c.warmupStep;
  $('cfg-optout').value = c.optoutWords;
  renderDays('cfg-days', c.days);
  windowsDraft = c.windows.map((w) => ({ ...w }));
  renderWindows();
  $('cfg-saved').textContent = '';
}
function renderWindows() {
  $('cfg-windows').innerHTML = windowsDraft.map((w, i) => `<li>
    <label class="sr-only" for="w-start-${i}">Início</label><input id="w-start-${i}" type="time" value="${esc(w.start)}" data-w="${i}" data-k="start">
    <span>até</span>
    <label class="sr-only" for="w-end-${i}">Fim</label><input id="w-end-${i}" type="time" value="${esc(w.end)}" data-w="${i}" data-k="end">
    <label class="share" for="w-share-${i}">parte</label><input id="w-share-${i}" type="number" min="0" max="100" value="${w.share}" data-w="${i}" data-k="share"><span>%</span>
    <button type="button" class="quiet danger" data-del-window="${i}" aria-label="Tirar período">Tirar</button>
  </li>`).join('');
}
$('cfg-windows').oninput = (e) => {
  const el = e.target.closest('[data-w]');
  if (el) windowsDraft[el.dataset.w][el.dataset.k] = el.dataset.k === 'share' ? Number(el.value) : el.value;
};
$('cfg-windows').onclick = (e) => {
  const b = e.target.closest('[data-del-window]');
  if (!b) return;
  windowsDraft.splice(Number(b.dataset.delWindow), 1);
  renderWindows();
};
$('btn-add-window').onclick = () => { windowsDraft.push({ start: '18:00', end: '19:00', share: 10 }); renderWindows(); };
$('form-settings').onsubmit = async (e) => {
  e.preventDefault();
  try {
    await send('api/settings', 'PUT', {
      dailyLimit: Number($('cfg-limit').value),
      minGap: Number($('cfg-gap').value),
      cooldownDays: Number($('cfg-cooldown').value),
      warmup: $('cfg-warmup').checked,
      warmupLevel: Number($('cfg-warmup-level').value),
      warmupStep: Number($('cfg-warmup-step').value),
      optoutWords: $('cfg-optout').value,
      days: readDays('cfg-days'),
      windows: windowsDraft,
    });
    $('cfg-saved').textContent = 'Salvo ✓';
    toast('Ajustes salvos');
    loadSettings();
    loadRitmo();
  } catch (err) { toast(err.message, true); }
};

// ---- Ritmo Inteligente ----
let ritmoData = null;
async function loadRitmo() {
  try { ritmoData = await api('api/ritmo'); } catch { return; }
  const r = ritmoData;
  $('ritmo-days').innerHTML = [{ dia: 'Hoje', limite: r.hoje.limite, origem: r.hoje.origem, extra: `${r.hoje.enviados} ${r.hoje.enviados === 1 ? 'enviado' : 'enviados'}` }, ...r.proximos_dias]
    .map((d) => `<div class="ritmo-day${d.extra ? ' today' : ''}"><small>${esc(d.dia)}</small><b>${num(d.limite)}</b><span>${esc(d.extra || d.origem)}</span></div>`).join('');
  $('ritmo-warn').hidden = !r.avisos.length;
  $('ritmo-warn').textContent = r.avisos.join(' ');
  if (!document.activeElement?.matches('#ritmo-form input:not([type=checkbox])')) {
    $('ritmo-limits').value = r.plano.map((p) => p.limite).join(', ');
    $('ritmo-start').value = r.plano[0]?.data || r.hoje.data;
    $('ritmo-after').value = typeof r.depois_do_plano === 'number' ? r.depois_do_plano : '';
  }
  $('ritmo-dist').value = r.distribuicao;
  const pesos = [[0.5, 'Baixo (½)'], [1, 'Normal'], [2, 'Alto (2×)'], [3, 'Máximo (3×)']];
  $('ritmo-camps').innerHTML = r.campanhas.map((k) => `<tr>
    <td><b>${esc(k.nome)}</b><small class="ritmo-sit">${k.situacao}</small></td>
    <td><label class="sr-only" for="rw-${k.id}">Peso de ${esc(k.nome)}</label><select id="rw-${k.id}" data-rw="${k.id}">${(pesos.some(([v]) => v === k.peso) ? pesos : [...pesos, [k.peso, String(k.peso)]]).map(([v, t]) => `<option value="${v}"${v === k.peso ? ' selected' : ''}>${t}</option>`).join('')}</select></td>
    <td><label class="sr-only" for="rm-${k.id}">Máximo por dia de ${esc(k.nome)}</label><input id="rm-${k.id}" data-rm="${k.id}" type="number" min="1" max="200" placeholder="—" value="${k.maximo_por_dia || ''}"></td>
    <td>${num(k.na_fila)}</td><td>${k.situacao === 'ativa' ? `${num(k.enviados_hoje)} de ${num(k.previsto_hoje)}` : '—'}</td><td>${esc(k.termina || '—')}</td></tr>`).join('') || '<tr><td colspan="6" class="empty-line">Nenhuma campanha ativa ou pausada.</td></tr>';
}
async function saveRitmo(body, ok) {
  try {
    const r = await send('api/ritmo', 'PUT', body);
    toast(r.ajustes_de_seguranca ? `Plano aplicado com ajustes de segurança: ${r.ajustes_de_seguranca.join('; ')}` : ok);
    loadRitmo();
  } catch (err) { toast(err.message, true); }
}
$('ritmo-form').onsubmit = (e) => {
  e.preventDefault();
  const limites = $('ritmo-limits').value.split(/[^0-9]+/).filter(Boolean).map(Number);
  if (!limites.length) return toast('Escreva os limites, ex.: 30, 15, 20, 20', true);
  const after = $('ritmo-after').value;
  saveRitmo({ limpar_plano: true, limites, comecar_em: $('ritmo-start').value || undefined, depois: after ? Number(after) : 0, forcar: $('ritmo-force').checked }, 'Plano aplicado');
};
$('ritmo-clear').onclick = () => saveRitmo({ limpar_plano: true, depois: 0 }, 'Plano apagado: vale o limite diário/aquecimento');
$('ritmo-dist').onchange = () => saveRitmo({ distribuicao: $('ritmo-dist').value }, 'Divisão entre campanhas alterada');
$('ritmo-camps').onchange = (e) => {
  const w = e.target.closest('[data-rw]');
  const m = e.target.closest('[data-rm]');
  if (w) saveRitmo({ prioridades: [{ campanha: Number(w.dataset.rw), peso: Number(w.value) }] }, 'Peso alterado');
  if (m) saveRitmo({ prioridades: [{ campanha: Number(m.dataset.rm), maximo_por_dia: m.value ? Number(m.value) : null }] }, 'Máximo por dia alterado');
};
// Linha do ritmo na lista de campanhas
async function loadRitmoLine() {
  try {
    const r = await api('api/ritmo');
    $('ritmo-line').hidden = false;
    $('ritmo-line').innerHTML = `<i class="fa-solid fa-gauge-high" aria-hidden="true"></i> Ritmo de hoje: <b>${num(r.hoje.enviados)} de ${num(r.hoje.limite)}</b> (${esc(r.hoje.origem)}) · próximos dias: ${r.proximos_dias.slice(0, 4).map((d) => num(d.limite)).join(', ')} · <a class="link" href="#ajustes/whatsapp">ajustar o ritmo</a>`;
  } catch { /* só informativo */ }
}

// ---- Conta ----
$('btn-logout-app').onclick = async () => {
  await fetch('auth/logout', { method: 'POST' });
  location.href = 'login.html';
};
$('btn-password').onclick = () => {
  $('form-password').reset();
  $('pw-error').textContent = '';
  $('dlg-password').showModal();
};
$('pw-cancel').onclick = () => $('dlg-password').close();
$('form-password').onsubmit = async (e) => {
  e.preventDefault();
  const f = new FormData($('form-password'));
  if (f.get('password') !== f.get('password2')) return ($('pw-error').textContent = 'As senhas não conferem.');
  try {
    await send('api/password', 'POST', { current: f.get('current'), password: f.get('password') });
    $('dlg-password').close();
    toast('Senha alterada');
  } catch (err) {
    $('pw-error').textContent = err.message;
  }
};
document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => b.closest('dialog').close()));

(async () => {
  const me = await api('api/me');
  $('pw-current').hidden = !me.hasPassword;
  $('user-name').textContent = me.name || me.email;
  $('user').title = me.email;
  if (me.picture) {
    $('user-pic').src = me.picture;
    $('user-pic').hidden = false;
  }
  route();
  refreshStatus();
  setInterval(refreshStatus, 3000);
  setInterval(() => { if (!$('view-hoje').hidden) loadDashboard(); if (!$('view-inicio').hidden) loadOverview(); }, 10000);
})();


// ---- Ajustes: uma seção por vez ----
const PANES = ['whatsapp', 'redes', 'email', 'ia'];
function showPane(name) {
  const pane = PANES.includes(name) ? name : 'whatsapp';
  document.querySelectorAll('.settings-panes .pane').forEach((p) => (p.hidden = p.dataset.pane !== pane));
  document.querySelectorAll('.settings-nav a').forEach((a) => a.setAttribute('aria-current', a.dataset.pane === pane ? 'page' : 'false'));
}
$('btn-open-conn').onclick = () => $('badge').click();

// ---- Métricas e anúncios ----
const mt = { src: 'ig', seq: 0 };
const num = (v, d = 0) => (v == null || v === '' ? '–' : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: d }));
const money = (v, cur = 'BRL') => (v == null ? '–' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: cur || 'BRL' }));
const tile = (label, value, hint = '') => `<div class="kpi"><span>${esc(label)}</span><b>${value}</b>${hint ? `<small>${hint}</small>` : ''}</div>`;
// Barras de uma série (sem legenda); o valor aparece ao passar o mouse ou focar.
function bars(rows, key, labelOf, fmt = (v) => num(v)) {
  const max = Math.max(1, ...rows.map((r) => r[key] || 0));
  return `<div class="bars" role="list">${rows.map((r) => `<div class="bar" role="listitem" tabindex="0" style="--h:${Math.round(((r[key] || 0) / max) * 100)}%"><span class="tip">${esc(labelOf(r))}: <b>${fmt(r[key])}</b></span></div>`).join('')}</div>
    <div class="bars-axis"><span>${esc(labelOf(rows[0] || {}))}</span><span>${esc(labelOf(rows.at(-1) || {}))}</span></div>`;
}
function hbars(rows, label, key, fmt) {
  const max = Math.max(1, ...rows.map((r) => r[key] || 0));
  return `<ul class="hbars">${rows.map((r) => `<li><span class="hb-label">${esc(r[label])}</span><span class="hb-track"><span style="width:${Math.round(((r[key] || 0) / max) * 100)}%"></span></span><span class="hb-val">${fmt(r[key])}${r.posts ? ` <small>${r.posts} post(s)</small>` : ''}</span></li>`).join('')}</ul>`;
}
function setMetricControls() {
  document.querySelectorAll('#mt-source button').forEach((b) => b.classList.toggle('active', b.dataset.src === mt.src));
  const periods = mt.src === 'ads'
    ? [['last_7d', 'Últimos 7 dias'], ['last_14d', 'Últimos 14 dias'], ['last_30d', 'Últimos 30 dias'], ['this_month', 'Este mês'], ['last_month', 'Mês passado'], ['last_90d', 'Últimos 90 dias'], ['maximum', 'Desde o início']]
    : [['7', 'Últimos 7 dias'], ['14', 'Últimos 14 dias'], ['28', 'Últimos 28 dias'], ...(mt.src === 'fb' ? [['90', 'Últimos 90 dias']] : [])];
  const cur = $('mt-period').value;
  $('mt-period').innerHTML = periods.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  $('mt-period').value = periods.some(([v]) => v === cur) ? cur : mt.src === 'ads' ? 'last_30d' : '28';
  $('mt-level').hidden = mt.src !== 'ads';
}
async function loadMetrics() {
  const seq = ++mt.seq;
  setMetricControls();
  const body = $('mt-body');
  const sel = $('mt-account');
  try {
    if (mt.src === 'ads') {
      if (!mt.adAccounts) mt.adAccounts = await api('api/ads/accounts');
      const cur = sel.value;
      sel.innerHTML = mt.adAccounts.map((a) => `<option value="${esc(a.id)}">${esc(a.nome)}${a.situacao !== 'ativa' ? ` (${esc(a.situacao)})` : ''}</option>`).join('');
      if (mt.adAccounts.some((a) => a.id === cur)) sel.value = cur;
      sel.hidden = !mt.adAccounts.length;
      if (!mt.adAccounts.length) { body.innerHTML = '<p class="empty">Nenhuma conta de anúncio liberada. Gere um token novo marcando as contas de anúncio e cole em Ajustes.</p>'; return; }
      body.innerHTML = '<p class="note">Buscando os anúncios na Meta...</p>';
      const q = new URLSearchParams({ conta_anuncio: sel.value, periodo: $('mt-period').value, nivel: $('mt-level').value });
      const dias = { last_7d: 7, last_14d: 14, last_30d: 30, last_90d: 90 }[$('mt-period').value] || 30;
      const conta = new URLSearchParams({ conta_anuncio: sel.value });
      const [r, camp, saldo, vendas] = await Promise.all([
        api('api/ads/insights?' + q),
        api('api/ads/campaigns?' + conta).catch(() => []),
        api('api/ads/saldo?' + conta).catch(() => null),
        api(`api/vendas?dias=${dias}&${conta}`).catch(() => null),
      ]);
      if (seq !== mt.seq) return;
      return renderAds(r, { camp, saldo, vendas });
    }
    if (!socialAccounts.length) socialAccounts = (await api('api/social')).accounts;
    const net = mt.src === 'ig' ? 'instagram' : 'facebook';
    const accs = socialAccounts.filter((a) => a.network === net);
    sel.hidden = !accs.length;
    if (!accs.length) { body.innerHTML = `<p class="empty">Nenhuma conta do ${net === 'instagram' ? 'Instagram' : 'Facebook'} conectada. <a class="link" href="#ajustes/redes">Conectar em Ajustes</a></p>`; return; }
    const cur = sel.value;
    sel.innerHTML = accs.map((a) => `<option value="${esc(a.ext_id)}">${esc(a.username ? '@' + a.username : a.name)}</option>`).join('');
    if (accs.some((a) => a.ext_id === cur)) sel.value = cur;
    body.innerHTML = '<p class="note">Buscando as métricas na Meta... a primeira vez pode levar alguns segundos.</p>';
    const q = new URLSearchParams({ rede: net, conta: sel.value });
    const [acc, best] = await Promise.all([
      api(`api/insights/account?${q}&dias=${$('mt-period').value}`),
      api(`api/insights/best?${q}&limite=50`),
    ]);
    if (seq !== mt.seq) return;
    renderSocialMetrics(net, acc, best);
  } catch (err) {
    if (seq === mt.seq) body.innerHTML = `<p class="err">${esc(err.message)}</p>`;
  }
}
function postTile(p, rank) {
  return `<a class="top-post" href="${esc(p.link || '#')}" target="_blank" rel="noopener">
    <span class="tp-img">${p.imagem ? `<img src="${esc(p.imagem)}" alt="" loading="lazy">` : '<i class="fa-solid fa-align-left" aria-hidden="true"></i>'}<span class="tp-rank">${rank}</span><span class="tp-kind">${esc(p.tipo)}</span></span>
    <span class="tp-text">${esc(p.legenda || '(sem legenda)')}</span>
    <span class="tp-nums"><span title="Engajamento sobre o alcance"><i class="fa-solid fa-bolt" aria-hidden="true"></i> ${p.engajamento_pct != null ? num(p.engajamento_pct, 1) + '%' : '–'}</span><span title="Alcance"><i class="fa-solid fa-eye" aria-hidden="true"></i> ${num(p.alcance)}</span><span title="Salvamentos"><i class="fa-solid fa-bookmark" aria-hidden="true"></i> ${num(p.salvamentos)}</span><span title="Compartilhamentos"><i class="fa-solid fa-share" aria-hidden="true"></i> ${num(p.compartilhamentos)}</span></span>
    <small>${esc(p.data.split(' ')[0].split('-').reverse().join('/'))}${p.tempo_medio_assistido_s ? ` · assistido ${num(p.tempo_medio_assistido_s, 1)}s em média` : ''}</small>
  </a>`;
}
function renderSocialMetrics(net, a, b) {
  const ig = net === 'instagram';
  const tiles = ig
    ? [tile('Seguidores', num(a.seguidores)), tile('Alcance', num(a.alcance), 'contas diferentes'), tile('Visualizações', num(a.visualizacoes)), tile('Interações', num(a.interacoes)), tile('Salvamentos', num(a.salvamentos)), tile('Compartilhamentos', num(a.compartilhamentos)), tile('Visitas ao perfil', num(a.visitas_perfil)), tile('Cliques no link', num(a.cliques_link))]
    : [tile('Seguidores', num(a.seguidores)), tile('Alcance', num(a.alcance), 'contas diferentes'), tile('Visualizações', num(a.visualizacoes)), tile('Interações', num(a.interacoes)), tile('Novos seguidores', num(a.novos_seguidores)), tile('Deixaram de seguir', num(a.deixaram_de_seguir)), tile('Visitas à Página', num(a.visitas_pagina)), tile('Visualizações de vídeo', num(a.visualizacoes_video))];
  const days = (a.por_dia || []).filter((d) => d.alcance != null).map((d) => ({ ...d, label: d.dia.slice(8, 10) + '/' + d.dia.slice(5, 7) }));
  const pct = (v) => (v == null ? '–' : num(v, 1) + '%');
  const demo = a.publico || {};
  $('mt-body').innerHTML = `
    <div class="kpis">${tiles.join('')}</div>
    <div class="metric-grid">
      <section class="card"><h2>Alcance por dia</h2>${days.length ? bars(days, 'alcance', (d) => d.label) : '<p class="note">Sem dados no período.</p>'}</section>
      <section class="card"><h2>O que engaja mais</h2><p class="note">Média de engajamento (interações sobre o alcance) nos últimos ${b.analisados} posts.</p>
        <h3 class="sub">Por formato</h3>${hbars(b.por_formato, 'tipo', 'engajamento_medio_pct', pct)}
        <h3 class="sub">Por dia da semana</h3>${hbars(b.por_dia_da_semana, 'dia_semana', 'engajamento_medio_pct', pct)}
      </section>
    </div>
    <section class="card"><div class="section-head"><h2>Melhores posts</h2><span class="note">média geral: ${pct(b.media_geral.engajamento_pct)} de engajamento, ${num(b.media_geral.alcance)} de alcance</span></div>
      <div class="top-posts">${b.melhores.map((p, i) => postTile(p, i + 1)).join('') || '<p class="note">Sem posts ainda.</p>'}</div></section>
    ${b.piores.length ? `<section class="card"><h2>Os que menos engajaram</h2><div class="top-posts">${b.piores.map((p, i) => postTile(p, b.analisados - i)).join('')}</div></section>` : ''}
    <div class="metric-grid">
      <section class="card"><h2>Melhores horários</h2>${hbars([...b.por_hora].sort((x, y) => x.hora - y.hora).map((h) => ({ ...h, hora: h.hora + 'h' })), 'hora', 'engajamento_medio_pct', pct)}</section>
      ${ig && (demo.idade?.length || demo.cidades?.length) ? `<section class="card"><h2>Quem segue</h2>
        ${demo.idade?.length ? `<h3 class="sub">Idade</h3>${hbars([...demo.idade].sort((x, y) => String(x.faixa).localeCompare(y.faixa)), 'faixa', 'seguidores', (v) => num(v))}` : ''}
        ${demo.cidades?.length ? `<h3 class="sub">Cidades</h3>${hbars(demo.cidades, 'cidade', 'seguidores', (v) => num(v))}` : ''}
      </section>` : ''}
    </div>
    <p class="note">Peça para a IA: "use melhores_conteudos do ${ig ? 'Instagram' : 'Facebook'} e crie 5 ideias de post no estilo dos que mais engajaram".</p>`;
}
// Campanhas com ligar/pausar e os cadastros e compras da central de vendas (utm_campaign = id da campanha).
function adsCampaignsCard(r, { camp = [], vendas } = {}) {
  const gastoLinha = Object.fromEntries(r.nivel === 'campaign' ? r.linhas.map((l) => [l.campanha_id, l.gasto]) : []);
  const vivas = camp.filter((c) => c.status === 'ACTIVE' || gastoLinha[c.id] != null);
  if (!vivas.length) return '';
  const vend = Object.fromEntries((vendas?.por_campanha || []).map((v) => [v.campanha, v]));
  const sit = { ACTIVE: 'Ativa', PAUSED: 'Pausada', CAMPAIGN_PAUSED: 'Pausada', IN_PROCESS: 'Em análise', PENDING_REVIEW: 'Em análise', WITH_ISSUES: 'Com problema', DISAPPROVED: 'Reprovada' };
  return `<section class="card"><h2>Campanhas</h2><div class="table-wrap"><table class="data">
    <thead><tr><th scope="col">Campanha</th><th scope="col">Situação</th><th scope="col">Orçamento/dia</th><th scope="col">Gasto</th><th scope="col">Cadastros</th><th scope="col">Custo por cadastro</th><th scope="col">Compras</th><th scope="col">Custo por compra</th><th scope="col"><span class="sr-only">Ação</span></th></tr></thead>
    <tbody>${vivas.map((c) => {
      const v = vend[c.id] || {};
      const g = gastoLinha[c.id] ?? v.gasto;
      const ativa = c.status === 'ACTIVE';
      return `<tr><th scope="row">${esc(c.nome)}</th><td>${esc(sit[c.situacao] || c.situacao || '–')}</td><td>${c.orcamento_diario != null ? money(c.orcamento_diario, r.moeda) : '–'}</td>
      <td>${g != null ? money(g, r.moeda) : '–'}</td><td>${num(v.cadastros || 0)}</td><td>${g && v.cadastros ? money(g / v.cadastros, r.moeda) : '–'}</td><td>${num(v.compras || 0)}</td><td>${g && v.compras ? money(g / v.compras, r.moeda) : '–'}</td>
      <td><button type="button" class="btn small${ativa ? '' : ' primary'}" data-camp="${esc(c.id)}" data-status="${ativa ? 'PAUSED' : 'ACTIVE'}" data-nome="${esc(c.nome)}">${ativa ? 'Pausar' : 'Ativar'}</button></td></tr>`;
    }).join('')}</tbody>
  </table></div></section>`;
}
function renderAds(r, extra = {}) {
  const res = (o) => Object.entries(o || {}).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${num(v)}`).join(' · ') || '–';
  const cpr = (o) => Object.entries(o || {}).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${money(v, r.moeda)}`).join(' · ') || '–';
  const nameOf = (x) => (r.nivel === 'ad' ? x.anuncio : r.nivel === 'adset' ? x.conjunto : x.campanha);
  const t = r.total;
  const s = extra.saldo, vd = extra.vendas;
  $('mt-body').innerHTML = `
    ${s ? `<div class="kpis">${[tile('Saldo da conta', esc(s.saldo || '–'), s.pre_paga ? 'pré-paga' : ''), tile('Até o limite de gastos', s.limite_restante != null ? money(s.limite_restante, s.moeda) : 'sem limite'), ...(vd ? [tile('Cadastros', num(vd.cadastros || 0), 'no período'), tile('Compras', num(vd.compras || 0), money(vd.receita || 0, r.moeda))] : [])].join('')}</div>` : ''}
    <div class="kpis">${[tile('Gasto', money(t.gasto, r.moeda)), tile('Alcance', num(t.alcance)), tile('Impressões', num(t.impressoes)), tile('Cliques no link', num(t.cliques_no_link)), tile('Custo por clique', t.cliques_no_link ? money(t.gasto / t.cliques_no_link, r.moeda) : '–'), tile('CTR', t.impressoes ? num((t.cliques_no_link / t.impressoes) * 100, 2) + '%' : '–')].join('')}</div>
    ${adsCampaignsCard(r, extra)}
    ${r.linhas.length ? `<section class="card"><h2>Gasto por ${r.nivel === 'ad' ? 'anúncio' : r.nivel === 'adset' ? 'conjunto' : 'campanha'}</h2>${hbars(r.linhas.slice(0, 12).map((x) => ({ ...x, nome: nameOf(x) })), 'nome', 'gasto', (v) => money(v, r.moeda))}</section>
    <section class="card"><h2>Detalhes</h2><div class="table-wrap"><table class="data">
      <thead><tr><th scope="col">${r.nivel === 'ad' ? 'Anúncio' : r.nivel === 'adset' ? 'Conjunto' : 'Campanha'}</th><th scope="col">Gasto</th><th scope="col">Alcance</th><th scope="col">Freq.</th><th scope="col">Cliques no link</th><th scope="col">CTR</th><th scope="col">CPC</th><th scope="col">CPM</th><th scope="col">Resultados</th><th scope="col">Custo por resultado</th></tr></thead>
      <tbody>${r.linhas.map((x) => `<tr><th scope="row">${esc(nameOf(x) || '–')}</th><td>${money(x.gasto, r.moeda)}</td><td>${num(x.alcance)}</td><td>${num(x.frequencia, 2)}</td><td>${num(x.cliques_no_link)}</td><td>${num(x.ctr_pct, 2)}%</td><td>${x.cpc != null ? money(x.cpc, r.moeda) : '–'}</td><td>${x.cpm != null ? money(x.cpm, r.moeda) : '–'}</td><td>${esc(res(x.resultados))}</td><td>${esc(cpr(x.custo_por_resultado))}</td></tr>`).join('')}</tbody>
    </table></div></section>` : '<p class="empty">Nenhum anúncio com gasto neste período.</p>'}
    <p class="note">Peça para a IA: "analise metricas_anuncios por anúncio dos últimos 30 dias e diga onde cortar e onde aumentar o orçamento".</p>`;
}
$('mt-source').onclick = (e) => { const b = e.target.closest('button[data-src]'); if (!b) return; mt.src = b.dataset.src; $('mt-account').innerHTML = ''; loadMetrics(); };
['mt-account', 'mt-period', 'mt-level'].forEach((id) => ($(id).onchange = loadMetrics));
$('mt-body').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-camp]');
  if (!b) return;
  const ativar = b.dataset.status === 'ACTIVE';
  if (!(await confirmBox(`${ativar ? 'Ativar' : 'Pausar'} campanha`, `${ativar ? 'Ativar' : 'Pausar'} "${b.dataset.nome}"?${ativar ? ' Ela volta a gastar o orçamento diário.' : ''}`, ativar ? 'Ativar' : 'Pausar'))) return;
  b.disabled = true;
  try { await api('api/ads/campanha-status', { method: 'POST', body: JSON.stringify({ id: b.dataset.camp, status: b.dataset.status }) }); toast(ativar ? 'Campanha ativada' : 'Campanha pausada'); loadMetrics(); }
  catch (err) { b.disabled = false; toast(err.message, true); }
});
$('mt-reload').onclick = () => { mt.adAccounts = null; loadMetrics(); };


// ---- Ajustes: e-mail (Velomail) ----
async function loadEmailSettings() {
  const e = await api('api/email/settings');
  $('em-key').value = '';
  $('em-key').placeholder = e.hasKey ? `Guardada (termina em ${e.keyEnd}); deixe vazio para manter` : 're_...';
  $('em-from').value = e.fromEmail;
  $('em-from-name').value = e.fromName;
  $('em-reply').value = e.replyTo;
  $('em-footer').value = e.footer;
  $('em-per-minute').value = e.perMinute;
  $('em-hook-url').textContent = e.webhookUrl;
  $('em-hook-secret').textContent = e.webhookSecret;
}
$('form-email').onsubmit = async (e) => {
  e.preventDefault();
  try {
    await send('api/email/settings', 'PUT', { apiKey: $('em-key').value || undefined, fromEmail: $('em-from').value, fromName: $('em-from-name').value, replyTo: $('em-reply').value, footer: $('em-footer').value, perMinute: $('em-per-minute').value });
    toast('Ajustes de e-mail salvos');
    loadEmailSettings();
  } catch (err) { toast(err.message, true); }
};
$('form-email-test').onsubmit = async (e) => {
  e.preventDefault();
  const b = e.submitter;
  b.disabled = true;
  try { await send('api/email/test', 'POST', { to: $('em-test-to').value }); toast('Teste enviado. Confira a caixa de entrada (e o spam).'); } catch (err) { toast(err.message, true); }
  b.disabled = false;
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-copy-el]');
  if (b) navigator.clipboard.writeText($(b.dataset.copyEl).textContent).then(() => toast('Copiado'));
});

// ---- Campanhas de Instagram Direct, Messenger e e-mail ----
const OUTCH = {
  ig: { name: 'Instagram Direct', net: 'instagram', icon: 'fa-brands fa-instagram brand ig', rule: 'A Meta só entrega Direct para quem <b>mandou mensagem para a conta nas últimas 24 horas</b>. Busque as conversas antes de ativar; quem estiver fora da janela é pulado.' },
  fb: { name: 'Messenger', net: 'facebook', icon: 'fa-brands fa-facebook-messenger brand fb', rule: 'A Meta só entrega Messenger para quem <b>mandou mensagem para a Página nas últimas 24 horas</b>. Busque as conversas antes de ativar; quem estiver fora da janela é pulado.' },
  email: { name: 'E-mail', icon: 'fa-solid fa-envelope', rule: 'Sai pelo Velomail, com o seu domínio. Mande só para quem <b>aceitou receber</b>; o link de descadastro vai no rodapé de todo e-mail.' },
};
const chState = { ch: 'wa', camp: null, media: null };
const OUT_LABEL = { active: 'Ativa', paused: 'Pausada', done: 'Concluída' };
function showChannel(ch) {
  chState.ch = ch;
  document.querySelectorAll('#camp-channels button').forEach((b) => b.classList.toggle('active', b.dataset.ch === ch));
  $('wa-camps').hidden = ch !== 'wa';
  $('btn-new-campaign').hidden = ch !== 'wa';
  $('ch-camps').hidden = ch === 'wa';
  $('ch-editor').hidden = true;
  $('campaign-list-view').hidden = false;
  if (ch === 'wa') loadCampaigns(); else loadChannel();
}
$('camp-channels').onclick = (e) => {
  const b = e.target.closest('button[data-ch]');
  if (!b) return;
  history.replaceState(null, '', '#campanhas' + (b.dataset.ch === 'wa' ? '' : '/' + b.dataset.ch));
  showChannel(b.dataset.ch);
};
async function loadChannel() {
  const ch = chState.ch;
  const C = OUTCH[ch];
  const box = $('ch-camps');
  if (!socialAccounts.length && ch !== 'email') socialAccounts = (await api('api/social')).accounts;
  const accs = ch === 'email' ? [] : socialAccounts.filter((a) => a.network === C.net);
  const [camps, ppl, em] = await Promise.all([
    api('api/outreach/campaigns?canal=' + ch),
    api('api/outreach/people?limite=60&canal=' + ch),
    ch === 'email' ? api('api/email/settings') : null,
  ]);
  if (chState.ch !== ch) return;
  const ready = ch === 'email' ? em.hasKey && em.fromEmail : accs.length;
  const canNow = ppl.pessoas.filter((p) => p.pode_receber).length;
  box.innerHTML = `
    <p class="channel-rule"><i class="${C.icon}" aria-hidden="true"></i><span>${C.rule}</span></p>
    ${!ready ? `<p class="checker-rule">${ch === 'email' ? 'Antes, cole a chave do Velomail e o remetente em <a class="link" href="#ajustes/email">Ajustes &gt; E-mail</a>.' : `Nenhuma conta do ${ch === 'ig' ? 'Instagram' : 'Facebook'} conectada. <a class="link" href="#ajustes/redes">Conectar em Ajustes</a>.`}</p>` : ''}
    <div class="ch-grid">
      <section class="card">
        <div class="section-head"><h2>Campanhas</h2><button class="primary" type="button" data-ch-new ${ready ? '' : 'disabled'}>Nova campanha</button></div>
        ${camps.length ? `<div class="cards">${camps.map((c) => `<button class="camp-card" type="button" data-ch-open="${c.id}">
          <span class="camp-top"><b>${esc(c.nome)}</b><span class="pill ${c.status}">${OUT_LABEL[c.status]}</span></span>
          <span class="camp-text">${esc(c.assunto || (c.texto || 'Sem mensagem ainda').replace(/<[^>]+>/g, ' ').slice(0, 140))}</span>
          <span class="camp-nums">${c.conta ? `${esc(c.conta)} · ` : ''}${c.enviados} enviados · ${c.na_fila} na fila${c.falhas ? ` · ${c.falhas} falhas` : ''}${c.pulados ? ` · ${c.pulados} pulados` : ''}${c.taxa_abertura_pct != null ? ` · ${c.taxa_abertura_pct}% abriram` : ''}</span>
        </button>`).join('')}</div>` : '<p class="empty">Nenhuma campanha ainda.</p>'}
      </section>
      <section class="card">
        <div class="section-head"><h2>Público</h2><span class="note">${ppl.total} pessoa(s)${ch !== 'email' ? ` · ${canNow} pode(m) receber agora` : ''}</span></div>
        ${ch === 'email' ? `<form data-add-emails>
            <label for="ch-emails">Cole um por linha: nome e e-mail</label>
            <textarea id="ch-emails" rows="4" placeholder="Maria Silva maria@email.com&#10;joao@email.com"></textarea>
            <label for="ch-tags">Etiquetas <span class="opt">opcional, separadas por vírgula</span></label>
            <input id="ch-tags" type="text" placeholder="alunos, clientes">
            <label class="check"><input type="checkbox" id="ch-consent" required> Estas pessoas aceitaram receber meus e-mails</label>
            <div class="dlg-actions"><button class="soft" type="submit">Adicionar</button></div>
          </form>`
        : `<div class="image-actions left"><button class="soft" type="button" data-sync ${accs.length ? '' : 'disabled'}><i class="fa-solid fa-rotate" aria-hidden="true"></i> Buscar conversas</button><span class="note" data-sync-msg></span></div>`}
        <ul class="plain-list people-list">${ppl.pessoas.map((p) => `<li><span><b>${esc(p.nome || p.endereco || 'Sem nome')}</b><small>${p.endereco && p.nome ? esc(p.endereco) + ' · ' : ''}${p.etiquetas.map(esc).join(', ')}${p.ultima_mensagem ? `última mensagem ${esc(p.ultima_mensagem.slice(8, 10) + '/' + p.ultima_mensagem.slice(5, 7) + ' ' + p.ultima_mensagem.slice(11, 16))}` : ''}</small></span>${p.saiu ? '<span class="pill paused">Saiu</span>' : ch !== 'email' ? `<span class="pill ${p.pode_receber ? 'ok' : 'paused'}">${p.pode_receber ? 'Na janela' : 'Fora da janela'}</span>` : ''}</li>`).join('') || '<li class="empty-line">Ninguém ainda.</li>'}</ul>
        ${ppl.total > ppl.pessoas.length ? `<p class="note">Mostrando ${ppl.pessoas.length} de ${ppl.total}.</p>` : ''}
      </section>
    </div>`;
}
$('ch-camps').addEventListener('click', async (e) => {
  if (e.target.closest('[data-ch-new]')) return openChannelCampaign(null);
  const open = e.target.closest('[data-ch-open]');
  if (open) return openChannelCampaign(Number(open.dataset.chOpen));
  const sync = e.target.closest('[data-sync]');
  if (sync) {
    sync.disabled = true;
    const msg = $('ch-camps').querySelector('[data-sync-msg]');
    msg.textContent = 'Buscando na Meta...';
    try {
      const r = await send('api/outreach/sync', 'POST', { canal: chState.ch });
      toast(`${r.pessoas} conversa(s) encontrada(s)`);
      await loadChannel();
      if (r.erros.length) $('ch-camps').querySelector('[data-sync-msg]').textContent = r.erros.join(' · ');
    } catch (err) { toast(err.message, true); msg.textContent = ''; sync.disabled = false; }
  }
});
$('ch-camps').addEventListener('submit', async (e) => {
  if (!e.target.matches('[data-add-emails]')) return;
  e.preventDefault();
  try {
    const r = await send('api/outreach/people', 'POST', { text: $('ch-emails').value, tags: $('ch-tags').value });
    toast(`${r.adicionados} adicionado(s)${r.atualizados ? `, ${r.atualizados} atualizado(s)` : ''}${r.invalidos ? `, ${r.invalidos} inválido(s)` : ''}`);
    loadChannel();
  } catch (err) { toast(err.message, true); }
});
async function openChannelCampaign(id) {
  const ch = chState.ch;
  const C = OUTCH[ch];
  const c = id ? await api('api/outreach/campaigns/' + id) : null;
  chState.camp = c;
  chState.media = c?.midia || null;
  const accs = ch === 'email' ? [] : socialAccounts.filter((a) => a.network === C.net);
  $('campaign-list-view').hidden = true;
  const ed = $('ch-editor');
  ed.hidden = false;
  ed.innerHTML = `
    <div class="view-head">
      <button class="quiet" type="button" data-ch-back>‹ Campanhas de ${esc(C.name)}</button>
      <div class="head-actions">${c ? `<span class="pill ${c.status}">${OUT_LABEL[c.status]}</span>
        ${c.na_fila ? '<button class="primary" type="button" data-ch-start><i class="fa-solid fa-play" aria-hidden="true"></i> Iniciar envios</button>' : ''}
        <button class="soft" type="button" data-ch-toggle>${c.status === 'active' ? 'Pausar' : 'Ativar'}</button>
        <button class="quiet danger" type="button" data-ch-del>Apagar</button>` : ''}</div>
    </div>
    <div class="send-diag" data-ch-diag hidden aria-live="polite"></div>
    <section class="card prog" data-ch-prog aria-labelledby="h-prog" hidden></section>
    <div class="editor-grid">
      <form class="card" data-ch-form>
        <h2><i class="${C.icon}" aria-hidden="true"></i> ${c ? 'Mensagem' : 'Nova campanha de ' + esc(C.name)}</h2>
        <label for="ce-name">Nome da campanha</label><input id="ce-name" type="text" maxlength="120" required value="${esc(c?.nome || '')}">
        ${ch !== 'email' ? `<label for="ce-acc">Conta</label><select id="ce-acc">${accs.map((a) => `<option value="${esc(a.ext_id)}" ${c?.conta_id === a.ext_id ? 'selected' : ''}>${esc(a.username ? '@' + a.username : a.name)}</option>`).join('')}</select>` : ''}
        ${ch === 'email' ? `<label for="ce-subject">Assunto</label><input id="ce-subject" type="text" maxlength="255" required value="${esc(c?.assunto || '')}" placeholder="{nome}, a aula de hoje já está no ar">` : ''}
        <label for="ce-body">${ch === 'email' ? 'Texto do e-mail <span class="opt">texto simples ou HTML; aceita {nome} e {periodo}</span>' : 'Mensagem <span class="opt">aceita {nome} e {periodo}</span>'}</label>
        <textarea id="ce-body" rows="${ch === 'email' ? 12 : 6}" ${ch !== 'email' ? 'maxlength="1000"' : ''}>${esc(c?.texto || '')}</textarea>
        ${ch !== 'email' ? `<h3 class="sub">Foto ou vídeo <span class="opt">opcional</span></h3><div class="ce-media" data-ce-media></div>` : ''}
        <label for="ce-perday">Máximo por dia</label><input id="ce-perday" type="number" min="1" max="10000" value="${c?.por_dia || 300}">
        <div class="dlg-actions"><button class="primary" type="submit">${c ? 'Salvar' : 'Criar campanha'}</button>${c && ch === 'email' ? '<button class="soft" type="button" data-ch-test>Enviar teste para mim</button>' : ''}</div>
      </form>
      ${c ? `<section class="card">
        <h2>Quem recebe</h2>
        <div class="kpis small">${tile('Na fila', num(c.na_fila))}${tile('Enviados', num(c.enviados))}${c.abertos != null ? tile('Abriram', num(c.abertos), c.taxa_abertura_pct != null ? c.taxa_abertura_pct + '%' : '') + tile('Clicaram', num(c.cliques)) : ''}${tile('Falhas', num(c.falhas))}${tile('Pulados', num(c.pulados))}</div>
        <form class="row" data-ch-aud>
          <div><label for="ce-aud-tags">Pôr na fila por etiquetas</label><input id="ce-aud-tags" type="text" placeholder="alunos, clientes"></div>
          <label class="check"><input type="checkbox" id="ce-aud-all"> Todo o público${ch !== 'email' ? ' desta conta' : ''}</label>
          <div class="dlg-actions"><button class="soft" type="submit">Adicionar à fila</button></div>
        </form>
        <ul class="plain-list people-list">${c.itens.map((x) => `<li><span><b>${esc(x.nome || x.endereco || 'Sem nome')}</b><small>${x.endereco && x.nome ? esc(x.endereco) + ' · ' : ''}${x.enviado ? 'enviado ' + esc(x.enviado.slice(8, 10) + '/' + x.enviado.slice(5, 7) + ' ' + x.enviado.slice(11, 16)) : ''}${x.abriu ? ' · abriu' : ''}${x.clicou ? ' · clicou' : ''}${x.erro ? ' · ' + esc(x.erro) : ''}</small></span><span class="pill ${x.status === 'sent' ? 'ok' : x.status === 'pending' ? 'active' : 'paused'}">${{ pending: 'Na fila', sent: 'Enviado', failed: 'Falhou', skipped: 'Pulado' }[x.status]}</span></li>`).join('') || '<li class="empty-line">Ninguém na fila ainda.</li>'}</ul>
      </section>` : ''}
    </div>`;
  renderChMedia();
  if (c) refreshChProgress(c.id);
  if (c?.status === 'active') api(`api/outreach/campaigns/${c.id}/diagnosis`).then((d) => { if (chState.camp?.id === c.id) renderSendDiag(ed.querySelector('[data-ch-diag]'), d); }).catch(() => {});
}
async function refreshChProgress(id) {
  clearTimeout(progTimer);
  const el = $('ch-editor').querySelector('[data-ch-prog]');
  if (!el || chState.camp?.id !== id || $('ch-editor').hidden) return;
  let p;
  try { p = await api(`api/outreach/campaigns/${id}/progress`); } catch { return; }
  if (chState.camp?.id !== id) return;
  renderProgress(el, p);
  if (p.status === 'active') progTimer = setTimeout(() => refreshChProgress(id), 15000);
}
function renderChMedia() {
  const box = $('ch-editor').querySelector('[data-ce-media]');
  if (!box) return;
  const m = chState.media;
  box.innerHTML = m ? `<div class="ce-media-item"><span class="cm-thumb ${m.kind}">${mediaThumb(m)}</span><span>${esc(m.name)}</span><button class="quiet danger" type="button" data-ce-media-x>Tirar</button></div>`
    : '<button class="soft" type="button" data-ce-media-pick>Escolher da biblioteca</button>';
}
$('ch-editor').addEventListener('click', async (e) => {
  const c = chState.camp;
  if (e.target.closest('[data-ch-back]')) { $('ch-editor').hidden = true; $('campaign-list-view').hidden = false; return loadChannel(); }
  if (e.target.closest('[data-ce-media-pick]')) { const [m] = await pickLibrary((x) => x.kind !== 'document'); if (m) { chState.media = m; renderChMedia(); } return; }
  if (e.target.closest('[data-ce-media-x]')) { chState.media = null; return renderChMedia(); }
  if (e.target.closest('[data-ch-start]')) {
    const b = e.target.closest('[data-ch-start]');
    b.disabled = true;
    try {
      const d = await send(`api/outreach/campaigns/${c.id}/start`, 'POST');
      await openChannelCampaign(c.id);
      renderSendDiag($('ch-editor').querySelector('[data-ch-diag]'), d, d.iniciada);
    } catch (err) { toast(err.message, true); b.disabled = false; }
    return;
  }
  if (e.target.closest('[data-ch-toggle]')) {
    try { await send(`api/outreach/campaigns/${c.id}/status`, 'POST', { status: c.status === 'active' ? 'paused' : 'active' }); openChannelCampaign(c.id); } catch (err) { toast(err.message, true); }
    return;
  }
  if (e.target.closest('[data-ch-del]')) {
    if (!(await confirmBox('Apagar campanha', `Apagar "${c.nome}"? O público continua.`, 'Apagar'))) return;
    await send('api/outreach/campaigns/' + c.id, 'DELETE');
    $('ch-editor').hidden = true; $('campaign-list-view').hidden = false; return loadChannel();
  }
  if (e.target.closest('[data-ch-test]')) {
    const r = await ask('Enviar teste', '<label for="ask-test-to">Para qual e-mail?</label><input id="ask-test-to" name="to" type="email" required>', 'Enviar');
    if (!r) return;
    try { await send('api/email/test', 'POST', { to: r.to, campaignId: c.id }); toast('Teste enviado'); } catch (err) { toast(err.message, true); }
  }
});
$('ch-editor').addEventListener('submit', async (e) => {
  e.preventDefault();
  const ch = chState.ch;
  const c = chState.camp;
  const ed = $('ch-editor');
  if (e.target.matches('[data-ch-aud]')) {
    try {
      const r = await send(`api/outreach/campaigns/${c.id}/audience`, 'POST', { tags: ed.querySelector('#ce-aud-tags').value, all: ed.querySelector('#ce-aud-all').checked });
      toast(`${r.adicionados} pessoa(s) na fila`);
      openChannelCampaign(c.id);
    } catch (err) { toast(err.message, true); }
    return;
  }
  const body = { name: ed.querySelector('#ce-name').value, body: ed.querySelector('#ce-body').value, perDay: ed.querySelector('#ce-perday').value, subject: ed.querySelector('#ce-subject')?.value, account: ed.querySelector('#ce-acc')?.value, mediaId: chState.media?.id || null };
  try {
    const r = c ? await send('api/outreach/campaigns/' + c.id, 'PUT', body) : await send('api/outreach/campaigns', 'POST', { ...body, channel: ch });
    toast(c ? 'Campanha salva' : 'Campanha criada. Agora ponha o público na fila e ative.');
    openChannelCampaign(r.id);
  } catch (err) { toast(err.message, true); }
});

// ---- Estúdio: uma tela só. Ferramentas (esquerda), palco com a arte (centro) e o agente (direita) ----
const st = {
  data: null, brandId: Number(localStorage.getItem('st-brand')) || null, engine: ['codex', 'antigravity'].includes(localStorage.getItem('st-engine')) ? localStorage.getItem('st-engine') : 'claude',
  chats: [], chatId: null, chat: null, msgs: [], lastId: 0, poll: null, att: [], models: null, settings: false, piece: null, artes: [],
};
const ENGINE_LABEL = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' };
const ENGINE_ICON = { claude: 'fa-solid fa-asterisk', codex: 'fa-solid fa-terminal', antigravity: 'fa-brands fa-google' };
const curBrand = () => st.data?.brands.find((b) => b.id === st.brandId) || null;
const mdLite = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`\n]+)`/g, '<code>$1</code>')
  .split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');

async function reloadStudio() {
  st.data = await api('api/studio');
  if (!curBrand()) st.brandId = st.data.brands[0]?.id || null;
  const none = !st.data.brands.length;
  $('st-brand').innerHTML = none ? '<option>Nenhuma marca</option>' : st.data.brands.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('');
  $('st-brand').disabled = none;
  $('st-edit-brand').disabled = none;
  if (st.brandId) $('st-brand').value = st.brandId;
  $('st-asset-role').innerHTML = Object.entries(st.data.roles).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('');
  $('st-empty').hidden = !none;
  edShow(!none && $('st-player').hidden);
  $('st-input').disabled = none;
  renderCreds();
  renderKit();
}
async function loadStudio(arg) {
  try { await reloadStudio(); } catch (err) { return toast(err.message, true); }
  if (!st.models) api('api/studio/models').then((m) => { st.models = m; renderModel(); }).catch(() => {});
  setEngine(st.engine, false);
  showSettings(arg === 'contas' || !st.data.creds.owner);
  if (st.brandId) await loadChats();
  else { st.chats = []; renderSessions(); openChat(null); }
  await loadFontLists();
  renderBrandKit();
  await loadArtes();
  edFit();
  edRefresh();
  const want = /^arte-(\d+)$/.exec(arg || '')?.[1]; // link do MCP: /#estudio/arte-12
  if (want) {
    const a = await api('api/studio/artes/' + want).catch((err) => toast(err.message, true));
    if (a && a.marca !== st.brandId) { $('st-brand').value = a.marca; $('st-brand').onchange(); }
    if (a) openArte(a.id);
  }
}
$('st-brand').onchange = () => {
  st.brandId = Number($('st-brand').value);
  localStorage.setItem('st-brand', st.brandId);
  st.chatId = null;
  Object.assign(ed, { arteId: null, nome: '' }); // salvar agora cria a arte na marca nova
  renderKit();
  loadArtes();
  loadChats();
};
async function newBrand() {
  const r = await ask('Nova marca', '<label for="ask-brand">Nome do app ou produto</label><input id="ask-brand" name="name" type="text" maxlength="80" required>', 'Criar');
  if (!r) return;
  try {
    const b = await send('api/studio/brands', 'POST', { name: r.name });
    st.brandId = b.id;
    localStorage.setItem('st-brand', b.id);
    await loadStudio();
    openBrand();
    toast('Marca criada. Agora ponha o logo e a identidade visual no acervo.');
  } catch (err) { toast(err.message, true); }
}
$('st-new-brand').onclick = newBrand;
$('st-empty-new').onclick = newBrand;

// Acervo à mão na esquerda: clicar põe no palco (o logo entra do arquivo original).
function renderKit() {
  renderBrandKit();
  const b = curBrand();
  $('st-kit').innerHTML = !b ? '' : b.assets.length
    ? b.assets.map((m) => `<button type="button" data-kit="${m.id}" title="Pôr na arte: ${esc(m.name)}"><img src="${esc(m.url)}" alt="${esc(m.name)}" loading="lazy"></button>`).join('')
    : '<p class="sx-kit-empty">Vazio. <button type="button" class="quiet" data-kit-edit>Pôr o logo e a identidade</button></p>';
}
$('st-kit').onclick = (e) => {
  if (e.target.closest('[data-kit-edit]')) return openBrand();
  const b = e.target.closest('[data-kit]');
  const m = b && curBrand()?.assets.find((x) => x.id === Number(b.dataset.kit));
  if (m) { closePlayer(); edAddImage(m, m.role === 'logo' ? 'logo' : 'img'); }
};

// Conversas: uma por vez no painel; as abertas ficam no botão de conversas.
async function loadChats(openId) {
  if (!st.brandId) return;
  const { chats } = await api('api/studio/chats?brand=' + st.brandId).catch((err) => (toast(err.message, true), { chats: [] }));
  st.chats = chats;
  const keep = openId || (chats.some((c) => c.id === st.chatId) ? st.chatId : chats.find((c) => c.engine === st.engine)?.id || null);
  await openChat(keep);
}
async function refreshChats() {
  const { chats } = await api('api/studio/chats?brand=' + st.brandId).catch(() => ({ chats: st.chats }));
  st.chats = chats;
  renderSessions();
}
function renderSessions() {
  $('st-sessions-count').textContent = st.chats.length || '';
  $('st-chat-list').innerHTML = st.chats.length
    ? st.chats.map((c) => `<li><button type="button" class="sx-session" data-chat="${c.id}" aria-current="${c.id === st.chatId}"><i class="${ENGINE_ICON[c.engine] || ENGINE_ICON.codex}" aria-hidden="true"></i><span><b>${esc(c.title || 'Conversa nova')}</b><small>${esc(c.engineLabel)}, ${esc(shortDate(c.updated_at))}${c.running ? ', trabalhando' : ''}</small></span></button><button type="button" class="sx-icon" data-del-chat="${c.id}" aria-label="Apagar a conversa ${esc(c.title || 'nova')}"><i class="fa-solid fa-trash-can" aria-hidden="true"></i></button></li>`).join('')
    : '<li class="empty-line">Nenhuma conversa nesta marca.</li>';
}
function toggleSessions(open = $('st-sessions').hidden) {
  $('st-sessions').hidden = !open;
  $('st-sessions-btn').setAttribute('aria-expanded', String(open));
  if (open) { renderSessions(); $('st-chat-list').querySelector('button')?.focus(); }
}
$('st-sessions-btn').onclick = (e) => { e.stopPropagation(); toggleSessions(); };
document.addEventListener('click', (e) => { if (!$('st-sessions').hidden && !e.target.closest('#st-sessions')) toggleSessions(false); });
$('st-sessions').onkeydown = (e) => { if (e.key === 'Escape') { toggleSessions(false); $('st-sessions-btn').focus(); } };
$('st-chat-list').onclick = async (e) => {
  const del = e.target.closest('[data-del-chat]');
  if (del) {
    e.stopPropagation();
    if (!(await confirmBox('Apagar conversa', 'A conversa some. As peças já salvas continuam em Mídias.', 'Apagar'))) return;
    try {
      await send('api/studio/chats/' + del.dataset.delChat, 'DELETE');
      if (Number(del.dataset.delChat) === st.chatId) st.chatId = null;
      loadChats();
    } catch (err) { toast(err.message, true); }
    return;
  }
  const b = e.target.closest('[data-chat]');
  if (b) { toggleSessions(false); showSettings(false); openChat(Number(b.dataset.chat)); }
};
$('st-new-chat').onclick = () => { showSettings(false); openChat(null); $('st-input').focus(); };

function setEngine(engine, open = true) {
  st.engine = engine;
  localStorage.setItem('st-engine', engine);
  document.querySelectorAll('.sx-engine [data-engine]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.engine === engine)));
  if (open) openChat(st.chats.find((c) => c.engine === engine)?.id || null);
  else renderModel();
}
document.querySelector('.sx-engine').onclick = (e) => {
  const b = e.target.closest('[data-engine]');
  if (b && b.dataset.engine !== st.engine) { showSettings(false); setEngine(b.dataset.engine); }
};

function renderModel() {
  const list = st.models?.[st.engine] || [{ id: '', label: 'Padrão' }];
  const cur = st.chat ? st.chat.model || '' : localStorage.getItem('st-model-' + st.engine) || '';
  $('st-model').innerHTML = list.map((m) => `<option value="${esc(m.id)}">${esc(m.label)}</option>`).join('')
    + (list.some((m) => m.id === cur) ? '' : `<option value="${esc(cur)}">${esc(cur)}</option>`);
  $('st-model').value = cur;
}
$('st-model').onchange = async () => {
  const model = $('st-model').value;
  localStorage.setItem('st-model-' + st.engine, model);
  if (!st.chatId) return;
  try { await send('api/studio/chats/' + st.chatId, 'PUT', { model }); st.chat.model = model; toast('Modelo trocado: vale a partir do próximo pedido'); } catch (err) { toast(err.message, true); }
};

async function openChat(id) {
  clearTimeout(st.poll);
  Object.assign(st, { chatId: id, chat: null, msgs: [], lastId: 0, piece: null });
  const c = st.chats.find((x) => x.id === id);
  if (c && c.engine !== st.engine) setEngine(c.engine, false);
  renderSessions();
  if (!id) { renderModel(); renderThread(); renderPieces(); return; }
  await pollChat(true);
}
async function pollChat(first = false) {
  const id = st.chatId;
  const r = await api(`api/studio/chats/${id}?after=${st.lastId}`).catch((err) => (toast(err.message, true), null));
  if (!r || id !== st.chatId) return;
  st.msgs.push(...r.messages);
  if (r.messages.length) st.lastId = r.messages[r.messages.length - 1].id;
  const finished = st.chat?.running && !r.chat.running;
  st.chat = r.chat;
  if (first) renderModel();
  renderThread(r.messages.length > 0);
  renderPieces();
  // Peça nova aparece no palco na hora. Ao abrir a conversa, só se o editor estiver vazio.
  const fresh = r.messages.filter((m) => m.role === 'assistant').flatMap((m) => m.media);
  if (fresh.length) await loadArtes(); // arte em camadas feita pelo agente: abre no editor, camada por camada
  if (fresh.length && (!first || (!cv.getObjects().length && !cv.zfFundo.imagem))) showPiece(fresh[fresh.length - 1]);
  if (r.chat.running && !$('view-estudio').hidden) st.poll = setTimeout(pollChat, 2000);
  if (finished || first) refreshChats();
}
function renderThread(scroll) {
  const c = st.chat;
  $('st-thread-head').innerHTML = c ? `<b>${esc(c.title || 'Conversa nova')}</b>` : `<b>Nova conversa com o ${ENGINE_LABEL[st.engine]}</b>`;
  const out = [];
  let steps = [];
  const flush = () => {
    if (steps.length) out.push(`<li><details class="st-steps"><summary>${steps.length} passo(s) do agente</summary><ul>${steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></details></li>`);
    steps = [];
  };
  for (const m of st.msgs) {
    if (m.role === 'tool') { steps.push(m.text); continue; }
    flush();
    const pics = m.media.length ? `<div class="st-media">${m.media.map((md) => `<button type="button" data-piece="${md.id}" title="Mostrar no palco">${md.kind === 'video' ? `<video src="${esc(md.url)}#t=0.5" muted preload="metadata"></video><i class="fa-solid fa-play" aria-hidden="true"></i>` : `<img src="${esc(md.url)}" alt="${esc(md.name)}" loading="lazy">`}</button>`).join('')}</div>` : '';
    out.push(`<li class="st-msg-${esc(m.role)}">${m.role === 'assistant' ? mdLite(m.text) : esc(m.text)}${pics}</li>`);
  }
  flush();
  if (c?.running) out.push('<li class="st-working"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Trabalhando… pode sair da página: a resposta fica salva aqui.</li>');
  else if (!st.msgs.length) {
    out.push(st.engine === 'claude'
      ? `<li class="sx-hello"><b>Claude Code</b> planeja a campanha, escreve os textos, faz vídeos e chama o Codex para gerar as imagens de <b>${esc(curBrand()?.name || 'sua marca')}</b>.<br>Ex.: “Faça um reels de 20 segundos com narração mostrando o app”.</li>`
      : st.engine === 'antigravity'
        ? `<li class="sx-hello"><b>Antigravity</b> gera as imagens com o Nano Banana do Google, usando o acervo de <b>${esc(curBrand()?.name || 'sua marca')}</b> como referência.<br>Ex.: “Crie 3 posts de feed para o Natal, com o logo no canto”.</li>`
        : `<li class="sx-hello"><b>Codex</b> gera as imagens com o acervo de <b>${esc(curBrand()?.name || 'sua marca')}</b> como referência.<br>Ex.: “Crie 3 posts de feed para o Natal, com o logo no canto”.</li>`);
  }
  $('st-log').innerHTML = out.join('');
  $('st-stop').hidden = !c?.running;
  $('st-send').disabled = !!c?.running;
  if (scroll) $('st-log').scrollTop = $('st-log').scrollHeight;
  renderLive();
}
// Faixa no palco: o que o agente está fazendo agora (e o brilho de "gerando imagem").
function renderLive() {
  const c = st.chat;
  const last = c?.running ? [...st.msgs].reverse().find((m) => m.role === 'tool') : null;
  const gen = !!last && /gerando imagem|imagegen/i.test(last.text);
  $('st-live').hidden = !c?.running;
  $('st-live').innerHTML = c?.running ? `<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i><b>${ENGINE_LABEL[c.engine]} ${gen ? 'gerando imagem' : 'trabalhando'}…</b><span>${esc(last?.text || '')}</span>` : '';
  document.querySelector('.sx-canvas').classList.toggle('generating', gen);
}
$('st-log').onclick = (e) => {
  const b = e.target.closest('[data-piece]');
  const m = b && st.msgs.flatMap((x) => x.media).find((x) => x.id === Number(b.dataset.piece));
  if (m) showPiece(m);
};

// Peças da conversa (fila embaixo do palco)
const pieces = () => {
  const seen = new Set();
  return st.msgs.filter((m) => m.role === 'assistant').flatMap((m) => m.media).filter((m) => !seen.has(m.id) && seen.add(m.id));
};
// Faixa: arte editável (lápis), imagem chapada (foto) e vídeo (play). Arte feita pelo agente aparece uma vez só, como editável.
const arteHtml = (a) => `<li><button type="button" data-arte="${a.id}" aria-current="${ed.arteId === a.id}" title="Arte editável: ${esc(a.nome)}" aria-label="Arte editável: ${esc(a.nome)}"><img src="${esc(a.midia.url)}" alt="" loading="lazy"><i class="fa-solid fa-pen sx-badge" aria-hidden="true"></i></button></li>`;
function renderPieces() {
  const isArte = (m) => st.artes.find((a) => a.midia?.id === m.id);
  const list = pieces();
  $('st-pieces').innerHTML = (list.length || st.artes.length)
    ? list.map((m) => (isArte(m) ? arteHtml(isArte(m)) : `<li><button type="button" data-piece="${m.id}" aria-current="${st.piece === m.id}" title="${m.kind === 'video' ? 'Vídeo' : 'Imagem'}: ${esc(m.name)}" aria-label="${m.kind === 'video' ? 'Vídeo' : 'Imagem (não editável em camadas)'}: ${esc(m.name)}">${m.kind === 'video' ? `<video src="${esc(m.url)}#t=0.5" muted preload="metadata"></video><i class="fa-solid fa-play" aria-hidden="true"></i>` : `<img src="${esc(m.url)}" alt="" loading="lazy"><i class="fa-regular fa-image sx-badge img" aria-hidden="true"></i>`}</button></li>`)).join('')
      + st.artes.filter((a) => a.midia && !list.some((m) => m.id === a.midia.id)).map(arteHtml).join('')
    : '<li class="sx-strip-empty">As artes e os vídeos que o agente criar aparecem aqui e no palco.</li>';
}
$('st-pieces').onclick = (e) => {
  const a = e.target.closest('[data-arte]');
  if (a) return openArte(Number(a.dataset.arte));
  const b = e.target.closest('[data-piece]');
  const m = b && pieces().find((x) => x.id === Number(b.dataset.piece));
  if (m) showPiece(m);
};
async function showPiece(m) {
  st.piece = m.id;
  renderPieces();
  if (m.kind === 'video') {
    $('st-video').src = m.url;
    $('st-player').hidden = false;
    edShow(false);
    return;
  }
  const saved = st.artes.find((a) => a.midia?.id === m.id);
  if (saved) return openArte(saved.id);
  closePlayer();
  Object.assign(ed, { arteId: null, nome: '' }); // a peça vira o fundo de uma arte nova
  try {
    const img = await loadImg(m.url);
    await edFitTo(img.width, img.height);
  } catch { /* edAddImage avisa */ }
  await edAddImage(m, 'bg');
}
function closePlayer() {
  $('st-video').pause();
  $('st-player').hidden = true;
  edShow(!!st.data?.brands.length);
}
$('st-player-close').onclick = closePlayer;

// Pedido (com anexo, ditado por voz e modelo)
function renderAtt() {
  $('st-att').innerHTML = st.att.map((m, i) => `<li><img src="${esc(m.url)}" alt="${esc(m.name)}"><button type="button" data-rm-att="${i}" aria-label="Tirar ${esc(m.name)}">×</button></li>`).join('');
}
$('st-att').onclick = (e) => { const b = e.target.closest('[data-rm-att]'); if (b) { st.att.splice(Number(b.dataset.rmAtt), 1); renderAtt(); } };
$('st-attach').onclick = async () => { st.att.push(...(await pickLibrary((m) => m.kind === 'image', st.att.map((m) => m.id)))); renderAtt(); };
$('st-input').onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('st-form').requestSubmit(); } };
$('st-form').onsubmit = async (e) => {
  e.preventDefault();
  const text = $('st-input').value.trim();
  if (!text || !st.brandId) return;
  if (!st.data.creds[st.engine].ok) {
    toast(`Entre na sua conta ${{ claude: 'Claude', codex: 'do ChatGPT', antigravity: 'Google' }[st.engine]} primeiro`, true);
    return showSettings(true);
  }
  stopDictation();
  $('st-send').disabled = true;
  try {
    if (!st.chatId) {
      const c = await send('api/studio/chats', 'POST', { brand: st.brandId, engine: st.engine, model: $('st-model').value });
      st.chats.unshift(c);
      Object.assign(st, { chatId: c.id, chat: c, msgs: [], lastId: 0 });
    }
    await send(`api/studio/chats/${st.chatId}/send`, 'POST', { text, media: st.att.map((m) => m.id) });
    $('st-input').value = '';
    st.att = [];
    renderAtt();
    clearTimeout(st.poll);
    await pollChat();
    refreshChats();
  } catch (err) { toast(err.message, true); $('st-send').disabled = false; }
};
$('st-stop').onclick = async () => { try { await send(`api/studio/chats/${st.chatId}/stop`, 'POST'); } catch (err) { toast(err.message, true); } };

// Ditado: o navegador transforma a fala em texto no campo (Chrome e Edge).
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
let dictation = null;
$('st-mic').hidden = !Speech;
function stopDictation() { dictation?.stop(); }
$('st-mic').onclick = () => {
  if (dictation) return stopDictation();
  const rec = new Speech();
  rec.lang = 'pt-BR';
  rec.continuous = true;
  rec.interimResults = true;
  const base = $('st-input').value.trim() ? $('st-input').value.trim() + ' ' : '';
  rec.onresult = (e) => { $('st-input').value = base + [...e.results].map((r) => r[0].transcript).join(''); };
  rec.onerror = (e) => {
    if (!['aborted', 'no-speech'].includes(e.error)) toast(e.error === 'not-allowed' ? 'Libere o microfone para este site no navegador' : `O ditado parou (${e.error})`, true);
  };
  rec.onend = () => { dictation = null; $('st-mic').setAttribute('aria-pressed', 'false'); $('st-mic').classList.remove('rec'); };
  dictation = rec;
  rec.start();
  $('st-mic').setAttribute('aria-pressed', 'true');
  $('st-mic').classList.add('rec');
  $('st-input').focus();
};

// Marca: acervo e guia (janela)
function openBrand() {
  if (!curBrand()) return;
  renderBrand();
  $('sb-saved').textContent = '';
  if (!$('dlg-brand').open) $('dlg-brand').showModal();
}
$('st-edit-brand').onclick = openBrand;
$('sb-close').onclick = () => $('dlg-brand').close();
function renderBrand() {
  const b = curBrand();
  if (!b) return;
  $('h-brand').textContent = b.name;
  $('sb-name').value = b.name;
  $('sb-about').value = b.about;
  $('sb-voice').value = b.voice;
  $('sb-colors').value = b.colors;
  $('sb-rules').value = b.rules;
  const roles = st.data.roles;
  $('st-assets').innerHTML = b.assets.length ? b.assets.map((m) => `<div class="st-asset"><img src="${esc(m.url)}" alt="${esc(m.name)}" loading="lazy"><small title="${esc(m.name)}">${esc(m.name)}</small>
    <label class="sr-only" for="sa-${m.id}">Papel de ${esc(m.name)}</label><select id="sa-${m.id}" data-asset-role="${m.id}">${Object.entries(roles).map(([k, v]) => `<option value="${k}"${k === m.role ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>
    <button type="button" class="quiet danger" data-rm-asset="${m.id}">Tirar do acervo</button></div>`).join('')
    : '<p class="empty-line">Acervo vazio. Comece pelo logo (de preferência PNG com fundo transparente) e pelas imagens da identidade visual.</p>';
}
async function afterBrandChange() {
  await reloadStudio();
  renderBrand();
}
async function addAssets(ids, role = $('st-asset-role').value) {
  if (!ids.length) return;
  try {
    await send(`api/studio/brands/${st.brandId}/assets`, 'POST', { ids, role });
    toast(`${ids.length} imagem(ns) no acervo`);
    await afterBrandChange();
  } catch (err) { toast(err.message, true); }
}
$('st-asset-lib').onclick = async () => addAssets((await pickLibrary((m) => m.kind === 'image', curBrand().assets.map((m) => m.id))).map((m) => m.id));
$('st-asset-up').onclick = () => $('st-asset-file').click();
$('st-asset-file').onchange = async (e) => {
  const fd = new FormData();
  [...e.target.files].forEach((f) => fd.append('files', f));
  fd.append('folder', `Acervo - ${curBrand().name}`);
  e.target.value = '';
  try {
    const r = await send('api/media', 'POST', fd);
    if (r.errors?.length) toast(r.errors[0], true);
    addAssets(r.media.map((m) => m.id));
  } catch (err) { toast(err.message, true); }
};
$('st-assets').onchange = (e) => { const s = e.target.closest('[data-asset-role]'); if (s) addAssets([Number(s.dataset.assetRole)], s.value); };
$('st-assets').onclick = async (e) => {
  const b = e.target.closest('[data-rm-asset]');
  if (!b) return;
  try { await send(`api/studio/brands/${st.brandId}/assets/${b.dataset.rmAsset}`, 'DELETE'); await afterBrandChange(); } catch (err) { toast(err.message, true); }
};
$('st-brand-form').onsubmit = async (e) => {
  e.preventDefault();
  try {
    await send('api/studio/brands', 'POST', { id: st.brandId, name: $('sb-name').value, about: $('sb-about').value, voice: $('sb-voice').value, colors: $('sb-colors').value, rules: $('sb-rules').value });
    await afterBrandChange();
    $('sb-saved').textContent = 'Guia salvo. Os agentes leem esta versão no próximo pedido.';
  } catch (err) { toast(err.message, true); }
};
$('sb-delete').onclick = async () => {
  if (!(await confirmBox('Apagar marca', `Apagar "${curBrand().name}" com as conversas? As imagens continuam em Mídias.`, 'Apagar'))) return;
  try { await send('api/studio/brands/' + st.brandId, 'DELETE'); $('dlg-brand').close(); st.brandId = null; st.chatId = null; loadStudio(); } catch (err) { toast(err.message, true); }
};

// Contas e limites (engrenagem do painel do agente)
function showSettings(on) {
  st.settings = on;
  $('st-settings').hidden = !on;
  $('st-chat-pane').hidden = on;
  $('st-settings-btn').setAttribute('aria-pressed', String(on));
  if (on) loadUsage();
}
$('st-settings-btn').onclick = () => showSettings(!st.settings);
$('st-usage-refresh').onclick = () => loadUsage(true);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
function untilText(iso) {
  const min = Math.round((new Date(iso) - Date.now()) / 60000);
  if (min <= 0) return 'Renovando agora';
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  const when = new Date(iso).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return `Renova em ${d ? `${plural(d, 'dia', 'dias')} e ${h} h` : h ? `${h} h ${m} min` : plural(m, 'minuto', 'minutos')} (${when})`;
}
function usageHtml(u) {
  if (!u) return '';
  const plan = u.plan ? `<span class="pill">Plano ${esc(u.plan.charAt(0).toUpperCase() + u.plan.slice(1))}</span>` : '';
  const who = u.email || plan ? `<p class="sx-who">${u.email ? `<i class="fa-solid fa-circle-user" aria-hidden="true"></i><span>${esc(u.email)}</span>` : ''}${plan}</p>` : '';
  const bars = (u.limits || []).map((l) => {
    const p = Math.max(0, Math.min(100, Math.round(l.percent)));
    const level = p >= 100 ? 'full' : p >= 80 ? 'high' : '';
    const word = level === 'full' ? ', limite atingido' : level === 'high' ? ', quase no limite' : '';
    return `<div class="sx-meter ${level}"><div class="sx-meter-head"><span>${esc(l.label)}</span><b>${p}% usado${word}</b></div><div class="sx-bar" aria-hidden="true"><i style="width:${p}%"></i></div>${l.resetsAt ? `<small>${esc(untilText(l.resetsAt))}</small>` : ''}</div>`;
  }).join('');
  const notes = (u.notes || []).map((n) => `<p class="note">${esc(n)}</p>`).join('');
  return who + bars + notes + (u.error ? `<p class="note sx-warn"><i class="fa-solid fa-circle-info" aria-hidden="true"></i> ${esc(u.error)}</p>` : '');
}
async function loadUsage(fresh = false) {
  if (!st.data?.creds.owner) return;
  $('st-usage-refresh').disabled = true;
  try {
    const u = await api('api/studio/usage' + (fresh ? '?fresh=1' : ''));
    $('st-claude-usage').innerHTML = usageHtml(u.claude);
    $('st-codex-usage').innerHTML = usageHtml(u.codex);
    $('st-agy-usage').innerHTML = usageHtml(u.antigravity);
  } catch (err) { toast(err.message, true); } finally { $('st-usage-refresh').disabled = false; }
}
function renderCreds() {
  const c = st.data.creds;
  $('st-not-owner').hidden = c.owner;
  const pill = (el, ok) => { $(el).textContent = ok ? 'Conectado' : 'Não conectado'; $(el).className = 'pill' + (ok ? ' ok' : ''); };
  pill('st-claude-state', c.claude.ok);
  pill('st-codex-state', c.codex.ok);
  pill('st-agy-state', c.antigravity.ok);
  $('st-agy-off').hidden = !c.antigravity.ok;
  $('st-agy-login').innerHTML = `<i class="fa-brands fa-google" aria-hidden="true"></i> ${c.antigravity.ok ? 'Entrar de novo' : 'Entrar com Google'}`;
  if (!c.antigravity.ok) $('st-agy-usage').innerHTML = '';
  $('st-claude-off').hidden = !c.claude.ok;
  $('st-codex-off').hidden = !c.codex.ok;
  $('st-claude-login').textContent = c.claude.ok ? 'Entrar de novo' : 'Entrar com Claude';
  $('st-codex-login').innerHTML = `<i class="fa-solid fa-right-to-bracket" aria-hidden="true"></i> ${c.codex.ok ? 'Entrar de novo' : 'Entrar com ChatGPT'}`;
  if (!c.claude.ok) $('st-claude-usage').innerHTML = '';
  if (!c.codex.ok) $('st-codex-usage').innerHTML = '';
  if (c.voz) {
    $('st-voice-state').textContent = c.voz.motor === 'elevenlabs' ? 'ElevenLabs' : 'Grátis';
    $('st-voice-state').className = 'pill ok';
    $('st-voice-motor').value = c.voz.motor;
    $('st-voice-key').value = '';
    $('st-voice-key').placeholder = c.voz.temChave ? `Guardada (termina em ${c.voz.chaveFim})` : 'sk_...';
    $('st-voice-id').value = c.voz.vozId;
    $('st-voice-forget').hidden = !c.voz.temChave;
  }
  const miss = ['claude', 'codex', 'antigravity'].filter((k) => !c.installed[k]);
  $('st-install').hidden = !miss.length;
  $('st-install').textContent = miss.length ? 'Os agentes ainda não estão instalados neste servidor; chegam na próxima atualização.' : '';
}
async function afterLogin() {
  await reloadStudio();
  loadUsage(true);
  api('api/studio/models').then((m) => { st.models = m; renderModel(); }).catch(() => {});
}
$('st-claude-login').onclick = async () => {
  const b = $('st-claude-login');
  b.disabled = true;
  try {
    const r = await send('api/studio/claude-login', 'POST');
    $('st-claude-url').href = r.url;
    $('st-claude-flow').hidden = false;
    $('st-claude-code').value = '';
    $('st-claude-code').focus();
  } catch (err) { toast(err.message, true); } finally { b.disabled = false; }
};
$('st-claude-code-form').onsubmit = async (e) => {
  e.preventDefault();
  const b = e.submitter;
  b.disabled = true;
  try {
    await send('api/studio/claude-login/code', 'POST', { code: $('st-claude-code').value });
    $('st-claude-flow').hidden = true;
    toast('Claude Code conectado');
    afterLogin();
  } catch (err) { toast(err.message, true); } finally { b.disabled = false; }
};
$('st-claude-off').onclick = async () => {
  if (!(await confirmBox('Sair da conta Claude', 'O Claude Code do Estúdio para de funcionar até você entrar de novo.', 'Sair'))) return;
  try { await send('api/studio/claude-logout', 'POST'); afterLogin(); } catch (err) { toast(err.message, true); }
};
$('st-codex-off').onclick = async () => {
  if (!(await confirmBox('Sair da conta ChatGPT', 'O Codex do Estúdio para de funcionar até você entrar de novo.', 'Sair'))) return;
  try { await send('api/studio/codex-logout', 'POST'); afterLogin(); } catch (err) { toast(err.message, true); }
};
async function saveVoice(body, msg) {
  try { st.data.creds.voz = await send('api/studio/voice', 'PUT', body); renderCreds(); toast(msg); } catch (err) { toast(err.message, true); }
}
$('st-voice-form').onsubmit = (e) => {
  e.preventDefault();
  saveVoice({ motor: $('st-voice-motor').value, chave: $('st-voice-key').value || undefined, voz: $('st-voice-id').value }, 'Voz dos vídeos salva');
};
$('st-voice-forget').onclick = async () => {
  if (!(await confirmBox('Apagar a chave da ElevenLabs', 'Os próximos vídeos voltam para a voz grátis.', 'Apagar'))) return;
  saveVoice({ motor: 'edge', apagarChave: true }, 'Chave apagada: vídeos com a voz grátis');
};
let codexPoll;
function renderDevice(r) {
  const box = $('st-codex-device');
  box.hidden = false;
  if (r.done) {
    clearTimeout(codexPoll);
    box.innerHTML = r.ok ? '<p><b>Pronto, Codex conectado.</b></p>' : `<p>Não deu certo${r.text ? `: ${esc(r.text)}` : ''}. Clique em Entrar com ChatGPT de novo.</p>`;
    return afterLogin();
  }
  box.innerHTML = `<ol class="steps"><li>Abra <a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.url)}</a> (pode ser no celular).</li><li>Entre na sua conta do ChatGPT.</li><li>Digite este código:<div class="st-code">${esc(r.code)}</div></li><li>Esta tela confirma sozinha quando terminar.</li></ol><p class="note">A página não pediu código? A sua conta precisa da <b>autorização por código de dispositivo</b> ligada (ChatGPT &gt; Configurações &gt; Segurança).</p>`;
  codexPoll = setTimeout(async () => renderDevice(await api('api/studio/codex-login').catch(() => ({ done: true, text: 'falha ao consultar' }))), 3000);
}
// Login do Antigravity, igual ao do Claude: o servidor abre o agy e devolve o link; você cola o código do Google.
$('st-agy-login').onclick = async () => {
  const b = $('st-agy-login');
  const label = b.innerHTML;
  b.disabled = true;
  b.textContent = 'Abrindo o login do Google…';
  try {
    const r = await send('api/studio/agy-login', 'POST');
    $('st-agy-url').href = r.url;
    $('st-agy-flow').hidden = false;
    $('st-agy-code').value = '';
    $('st-agy-code').focus();
  } catch (err) { toast(err.message, true); } finally { b.disabled = false; b.innerHTML = label; }
};
$('st-agy-code-form').onsubmit = async (e) => {
  e.preventDefault();
  const b = e.submitter;
  b.disabled = true;
  b.textContent = 'Conferindo…';
  try {
    await send('api/studio/agy-login/code', 'POST', { code: $('st-agy-code').value });
    $('st-agy-flow').hidden = true;
    toast('Antigravity conectado');
    afterLogin();
  } catch (err) { toast(err.message, true); } finally { b.disabled = false; b.textContent = 'Confirmar'; }
};
$('st-agy-off').onclick = async () => {
  if (!(await confirmBox('Sair da conta Google', 'O Antigravity do Estúdio para de funcionar até você entrar de novo.', 'Sair'))) return;
  try { await send('api/studio/agy-logout', 'POST'); afterLogin(); } catch (err) { toast(err.message, true); }
};
$('st-codex-login').onclick = async () => {
  clearTimeout(codexPoll);
  $('st-codex-login').disabled = true;
  try { renderDevice(await send('api/studio/codex-login', 'POST')); } catch (err) { toast(err.message, true); } finally { $('st-codex-login').disabled = false; }
};

// Editor de artes (Fabric.js). O formato das artes está em docs/arte-em-camadas.md e a conversão em public/arte.js,
// o mesmo código que o servidor usa para desenhar. O logo entra do arquivo original, nunca redesenhado.
const F = window.fabric;
const edCv = $('ed-canvas');
const cv = new F.Canvas(edCv, { preserveObjectStacking: true, uniformScaling: true, backgroundColor: '#ffffff' });
Object.assign(cv, { zfW: 1080, zfH: 1350, zfFundo: { cor: '#ffffff' } });
const ed = { arteId: null, nome: '', undo: [], redo: [], last: JSON.stringify(Arte.save(cv)), clip: null, fonts: [], google: null, pages: [{ fundo: { cor: '#ffffff' }, camadas: [] }], page: 0, thumbs: {} };
const edShow = (on) => { cv.wrapperEl.style.display = on ? '' : 'none'; };
const loadImg = (url) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Não consegui abrir a imagem')); i.src = url; });
const edOpts = () => ({ src: Arte.mediaUrl, fonts: Object.fromEntries(ed.fonts.map((f) => [f.family, f.url])) });
const isText = (o) => o?.type === 'textbox';
const isImg = (o) => o?.zf?.tipo === 'imagem';
const isSel = (o) => o instanceof F.ActiveSelection;

// Guias inteligentes: encostam no centro e nas bordas da arte (retângulo invisível) e dos outros objetos.
const edBoard = new F.Rect({ left: 540, top: 675, width: 1080, height: 1350 });
const edGuides = new fabricExtensions.AligningGuidelines(cv, {
  color: '#ff3d8b', margin: 8,
  getObjectsByTarget: (t) => { const mine = isSel(t) ? t.getObjects() : [t]; return new Set([...cv.getObjects().filter((o) => o.visible && !mine.includes(o)), edBoard]); },
});

// A arte sempre inteira no palco: o canvas tem o tamanho da tela e o zoom faz caber.
function edFit() {
  const box = document.querySelector('.sx-canvas');
  const cs = getComputedStyle(box);
  const aw = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const ah = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  if (aw <= 0 || ah <= 0) return;
  const z = Math.min(aw / cv.zfW, ah / cv.zfH);
  cv.setDimensions({ width: Math.floor(cv.zfW * z), height: Math.floor(cv.zfH * z) });
  cv.setZoom(z);
  edBoard.set({ left: cv.zfW / 2, top: cv.zfH / 2, width: cv.zfW, height: cv.zfH }).setCoords();
  edGuides.margin = 6 / z;
  cv.requestRenderAll();
}
new ResizeObserver(() => edFit()).observe(document.querySelector('.sx-canvas'));

// Desfazer/refazer: fotos do JSON da arte a cada mudança.
// Carrossel: cada página fica em ed.pages; a página aberta vive no canvas. edDoc() junta tudo (1 página = versão 1).
function edDoc() {
  ed.pages[ed.page] = { fundo: cv.zfFundo, camadas: Arte.save(cv).camadas };
  return Arte.join(cv.zfW, cv.zfH, ed.pages);
}
function edCommit() {
  if (cv.zfLoading) return;
  const s = JSON.stringify(edDoc());
  if (s === ed.last) return;
  if (ed.last) ed.undo.push(ed.last);
  if (ed.undo.length > 80) ed.undo.shift();
  ed.redo = [];
  ed.last = s;
  edBar();
}
let edTimer;
// Cada ação vira um passo (o que muda no mesmo instante, como agrupar, fica num passo só).
const edSoon = (ms = 0) => { clearTimeout(edTimer); edTimer = setTimeout(edCommit, ms); };
async function edHistory(from, to) {
  clearTimeout(edTimer);
  edCommit();
  if (!from.length) return;
  to.push(ed.last);
  ed.last = from.pop();
  await edLoad(JSON.parse(ed.last), true);
}
async function edLoad(doc, keepHistory = false, page = keepHistory ? ed.page : 0) {
  try {
    doc = Arte.check(JSON.parse(JSON.stringify(doc)));
    page = Math.min(Math.max(0, page), Arte.pages(doc).length - 1);
    await Arte.load(cv, doc, edOpts(), page);
  } catch (err) { toast(err.message, true); return false; }
  Object.assign(ed, { pages: Arte.pages(doc), page });
  edSizeSelect(cv.zfW, cv.zfH);
  edFit();
  if (!keepHistory) Object.assign(ed, { undo: [], redo: [], last: JSON.stringify(edDoc()) });
  edRefresh();
  return true;
}
// ---- Páginas (carrossel): ir, nova, duplicar, mover e apagar ----
function renderPages() {
  const n = ed.pages.length;
  $('ed-pages').innerHTML = ed.pages.map((_, i) => `<li><button type="button" data-go="${i}" aria-current="${i === ed.page}" aria-label="Página ${i + 1} de ${n}">${i + 1}</button></li>`).join('');
  document.querySelector('[data-pg=left]').disabled = ed.page === 0;
  document.querySelector('[data-pg=right]').disabled = ed.page === n - 1;
  document.querySelector('[data-pg=del]').disabled = n === 1;
  document.querySelector('[data-pg=add]').disabled = document.querySelector('[data-pg=dup]').disabled = n >= 20;
}
async function edPage(fn) {
  clearTimeout(edTimer);
  const doc = edDoc();
  const at = fn(doc.paginas ? doc.paginas : (doc.paginas = [{ fundo: doc.fundo, camadas: doc.camadas }]));
  await edLoad(Arte.join(doc.largura, doc.altura, doc.paginas), true, at);
  edCommit();
}
document.querySelector('.sx-pages').onclick = (e) => {
  const go = e.target.closest('[data-go]');
  const k = e.target.closest('[data-pg]')?.dataset.pg;
  const i = ed.page;
  if (go) return Number(go.dataset.go) !== i && edPage(() => Number(go.dataset.go));
  if (k === 'add') edPage((p) => (p.splice(i + 1, 0, { fundo: { ...p[i].fundo }, camadas: [] }), i + 1));
  if (k === 'dup') edPage((p) => (p.splice(i + 1, 0, JSON.parse(JSON.stringify(p[i]))), i + 1));
  if (k === 'left' || k === 'right') edPage((p) => { const j = k === 'left' ? i - 1 : i + 1; [p[i], p[j]] = [p[j], p[i]]; return j; });
  if (k === 'del') confirmBox('Apagar página', `A página ${i + 1} sai da arte. Dá para desfazer com Ctrl+Z.`, 'Apagar').then((ok) => ok && edPage((p) => (p.splice(i, 1), Math.min(i, p.length - 1))));
};
function edRefresh() { edLayers(); edPanel(); edBar(); renderPages(); }
function edBar() {
  const has = cv.getActiveObjects().length > 0;
  document.querySelectorAll('.sx-toolbar [data-sel]').forEach((b) => (b.disabled = !has));
  document.querySelector('[data-ed-act=undo]').disabled = !ed.undo.length;
  document.querySelector('[data-ed-act=redo]').disabled = !ed.redo.length;
}

cv.on('object:modified', (e) => { edBake(e.target); edLayers(); edSoon(); });
cv.on('object:added', () => { if (!cv.zfLoading) { edLayers(); edSoon(); } });
cv.on('object:removed', () => { if (!cv.zfLoading) { edLayers(); edSoon(); } });
['selection:created', 'selection:updated', 'selection:cleared'].forEach((ev) => cv.on(ev, () => { if (!cv.zfLoading) edRefresh(); }));
cv.on('text:changed', (e) => { if ($('ep-text') && document.activeElement !== $('ep-text')) $('ep-text').value = e.target.text; edLayers(); });
cv.on('text:editing:exited', edSoon);
// Ao soltar, o tamanho vira medida de verdade (cantos redondos não deformam; texto muda o tamanho da letra).
function edBake(o) {
  if (!o || isSel(o) || (o.scaleX === 1 && o.scaleY === 1)) return;
  const t = o.zf?.tipo;
  if (isText(o)) o.set({ fontSize: Math.round(o.fontSize * o.scaleY), width: o.width * o.scaleX, scaleX: 1, scaleY: 1 });
  else if (t === 'retangulo' || t === 'linha') o.set({ width: o.width * o.scaleX, height: o.height * o.scaleY, scaleX: 1, scaleY: 1 });
  else if (t === 'elipse') o.set({ rx: o.rx * o.scaleX, ry: o.ry * o.scaleY, scaleX: 1, scaleY: 1 });
  else if (isImg(o) && o.zf.mascara === 'cantos') Arte.applyMask(o);
  o.setCoords();
}

// ---- Camadas: ordem (arrastar), esconder, travar, renomear ----
const TIPO_NOME = { texto: 'Texto', imagem: 'Imagem', retangulo: 'Retângulo', elipse: 'Círculo', linha: 'Linha', seta: 'Seta', estrela: 'Estrela', poligono: 'Polígono', selo: 'Selo', grupo: 'Grupo' };
const TIPO_ICON = { texto: 'fa-font', imagem: 'fa-image', grupo: 'fa-object-group' };
const layerName = (o) => o.zf?.nome || (isText(o) ? `Texto: ${String(o.text).split('\n')[0].slice(0, 30)}` : TIPO_NOME[o.zf?.tipo] || 'Camada');
function edLayers() {
  const act = cv.getActiveObjects();
  const objs = cv.getObjects();
  const f = cv.zfFundo || {};
  $('ed-layers').innerHTML = objs.map((o, i) => [o, i]).reverse().map(([o, i]) => {
    const n = esc(layerName(o));
    const on = act.includes(o);
    return `<li draggable="true" data-i="${i}"${on ? ' class="on"' : ''}><button type="button" class="sx-icon" data-lay="eye" aria-pressed="${!o.visible}" aria-label="${o.visible ? 'Esconder' : 'Mostrar'} ${n}" title="${o.visible ? 'Esconder' : 'Mostrar'}"><i class="fa-regular ${o.visible ? 'fa-eye' : 'fa-eye-slash'}" aria-hidden="true"></i></button><button type="button" class="layer" data-lay="sel" aria-current="${on}" title="Clique para selecionar; F2 renomeia"><i class="fa-solid ${TIPO_ICON[o.zf?.tipo] || 'fa-shapes'}" aria-hidden="true"></i> ${n}</button><button type="button" class="sx-icon" data-lay="lock" aria-pressed="${!!o.zf?.travada}" aria-label="${o.zf?.travada ? 'Destravar' : 'Travar'} ${n}" title="${o.zf?.travada ? 'Destravar' : 'Travar'}"><i class="fa-solid ${o.zf?.travada ? 'fa-lock' : 'fa-lock-open'}" aria-hidden="true"></i></button></li>`;
  }).join('') + `<li class="ed-fundo"><button type="button" class="layer" data-lay="fundo" aria-current="${!act.length}"><i class="fa-solid fa-fill-drip" aria-hidden="true"></i> Fundo${f.imagem ? ': imagem' : f.degrade ? ': degradê' : ''}</button></li>`;
}
const layerAt = (el) => cv.getObjects()[Number(el.closest('[data-i]')?.dataset.i)];
$('ed-layers').onclick = (e) => {
  const b = e.target.closest('[data-lay]');
  if (!b) return;
  const o = layerAt(b);
  const k = b.dataset.lay;
  if (k === 'fundo') { cv.discardActiveObject(); cv.requestRenderAll(); return edRefresh(); }
  if (!o) return;
  if (k === 'sel') return edSelect([o]);
  if (k === 'eye') { o.visible = !o.visible; if (!o.visible) cv.discardActiveObject(); }
  if (k === 'lock') Arte.lock(o, !o.zf?.travada);
  cv.requestRenderAll();
  edRefresh();
  edSoon();
};
$('ed-layers').ondblclick = (e) => { const o = e.target.closest('[data-lay=sel]') && layerAt(e.target); if (o) edRename(o); };
$('ed-layers').onkeydown = (e) => { const o = e.key === 'F2' && e.target.closest('[data-lay=sel]') && layerAt(e.target); if (o) { e.preventDefault(); edRename(o); } };
$('ed-layers').ondragstart = (e) => { const li = e.target.closest('[data-i]'); if (li) e.dataTransfer.setData('text/plain', li.dataset.i); };
$('ed-layers').ondragover = (e) => { if (e.target.closest('[data-i]')) e.preventDefault(); };
$('ed-layers').ondrop = (e) => {
  const li = e.target.closest('[data-i]');
  const from = cv.getObjects()[Number(e.dataTransfer.getData('text/plain'))];
  if (!li || !from) return;
  e.preventDefault();
  cv.moveObjectTo(from, Number(li.dataset.i));
  cv.requestRenderAll();
  edLayers();
  edSoon();
};
async function edRename(o = cv.getActiveObject()) {
  if (!o || isSel(o)) return;
  const r = await ask('Renomear camada', `<label for="ask-layer">Nome</label><input id="ask-layer" name="name" type="text" maxlength="80" value="${esc(layerName(o))}">`, 'Renomear');
  if (!r) return;
  o.zf.nome = r.name.trim().slice(0, 80);
  edLayers();
  edSoon();
}
$('ed-rename').onclick = () => edRename();

// ---- Seleção e ações da barra ----
function edSelect(objs) {
  cv.discardActiveObject();
  if (objs.length) cv.setActiveObject(objs.length === 1 ? objs[0] : new F.ActiveSelection(objs, { canvas: cv }));
  cv.requestRenderAll();
  edRefresh();
}
async function edAdd(l) {
  closePlayer();
  try {
    const o = await Arte.make(l, edOpts());
    cv.add(o);
    edSelect([o]);
    return o;
  } catch (err) { toast(err.message, true); }
}
const shiftLayer = (l, d) => { if (l.tipo === 'grupo') l.camadas.forEach((c) => shiftLayer(c, d)); else { l.x += d; l.y += d; } };
async function edPaste(layers, d = 24) {
  const made = [];
  try {
    for (const l of layers) { const c = JSON.parse(JSON.stringify(l)); shiftLayer(c, d); made.push(await Arte.make(c, edOpts())); }
  } catch (err) { return toast(err.message, true); }
  cv.add(...made);
  edSelect(made);
}
const edCopy = () => cv.getActiveObjects().map(Arte.toLayer);
async function edReplace(o, l) {
  const n = await Arte.make(l, edOpts());
  const i = cv.getObjects().indexOf(o);
  cv.discardActiveObject();
  cv.remove(o);
  cv.insertAt(i, n);
  edSelect([n]);
}
function edGroup() {
  const objs = cv.getActiveObjects();
  if (objs.length < 2) return toast('Selecione 2 ou mais camadas (Shift + clique) para agrupar', true);
  const all = cv.getObjects();
  objs.sort((a, b) => all.indexOf(a) - all.indexOf(b));
  const at = all.indexOf(objs[0]);
  cv.discardActiveObject();
  cv.remove(...objs);
  const g = new F.Group(objs);
  g.zf = { tipo: 'grupo', nome: '' };
  cv.insertAt(at, g);
  edSelect([g]);
}
async function edUngroup() {
  const g = cv.getActiveObject();
  if (g?.type !== 'group' || isSel(g)) return toast('Selecione um grupo para desagrupar', true);
  const kids = [];
  for (const l of Arte.toLayer(g).camadas) kids.push(await Arte.make(l, edOpts()));
  const at = cv.getObjects().indexOf(g);
  cv.discardActiveObject();
  cv.remove(g);
  cv.insertAt(at, ...kids);
  edSelect(kids);
}
function edDelete() {
  const objs = cv.getActiveObjects();
  if (!objs.length) return;
  cv.discardActiveObject();
  cv.remove(...objs);
  edRefresh();
}
// Alinhar: uma camada alinha na arte; várias, entre si.
function edAlign(how) {
  const objs = cv.getActiveObjects();
  if (!objs.length) return;
  cv.discardActiveObject();
  const rs = objs.map((o) => o.getBoundingRect());
  const a = objs.length > 1
    ? (() => { const l = Math.min(...rs.map((r) => r.left)); const t = Math.min(...rs.map((r) => r.top)); return { left: l, top: t, width: Math.max(...rs.map((r) => r.left + r.width)) - l, height: Math.max(...rs.map((r) => r.top + r.height)) - t }; })()
    : { left: 0, top: 0, width: cv.zfW, height: cv.zfH };
  objs.forEach((o, i) => {
    const r = rs[i];
    const dx = { l: a.left - r.left, c: a.left + a.width / 2 - (r.left + r.width / 2), r: a.left + a.width - (r.left + r.width) }[how] || 0;
    const dy = { t: a.top - r.top, m: a.top + a.height / 2 - (r.top + r.height / 2), b: a.top + a.height - (r.top + r.height) }[how] || 0;
    o.set({ left: o.left + dx, top: o.top + dy }).setCoords();
  });
  edSelect(objs);
  edSoon();
}
function edDistribute(axis) {
  const objs = cv.getActiveObjects();
  if (objs.length < 3) return toast('Selecione 3 ou mais camadas para distribuir', true);
  cv.discardActiveObject();
  const [p, s] = axis === 'h' ? ['left', 'width'] : ['top', 'height'];
  const items = objs.map((o) => ({ o, r: o.getBoundingRect() })).sort((a, b) => a.r[p] - b.r[p]);
  const first = items[0].r;
  const last = items[items.length - 1].r;
  const gap = (last[p] + last[s] - first[p] - items.reduce((t, x) => t + x.r[s], 0)) / (items.length - 1);
  let at = first[p] + first[s] + gap;
  for (const x of items.slice(1, -1)) { x.o.set(p, x.o[p] + at - x.r[p]).setCoords(); at += x.r[s] + gap; }
  edSelect(objs);
  edSoon();
}
function toggleAlign(open = $('ed-align').hidden) {
  $('ed-align').hidden = !open;
  $('ed-align-btn').setAttribute('aria-expanded', String(open));
  if (open) $('ed-align').querySelector('button').focus();
}
$('ed-align-btn').onclick = (e) => { e.stopPropagation(); toggleAlign(); };
$('ed-align').onkeydown = (e) => { if (e.key === 'Escape') { toggleAlign(false); $('ed-align-btn').focus(); } };
document.addEventListener('click', (e) => { if (!$('ed-align').hidden && !e.target.closest('#ed-align')) toggleAlign(false); });
$('ed-align').onclick = document.querySelector('.sx-toolbar').onclick = (e) => {
  const a = e.target.closest('[data-ed-act]')?.dataset.edAct;
  if (!a) return;
  if (!$('ed-align').hidden) toggleAlign(false);
  const o = cv.getActiveObject();
  if (a === 'undo') return edHistory(ed.undo, ed.redo);
  if (a === 'redo') return edHistory(ed.redo, ed.undo);
  if (a === 'dup') return edPaste(edCopy());
  if (a === 'del') return edDelete();
  if (a === 'group') return edGroup();
  if (a === 'ungroup') return edUngroup();
  if (a.startsWith('al-')) return edAlign(a.slice(3));
  if (a.startsWith('di-')) return edDistribute(a.slice(3));
  if (!o) return;
  if (a === 'front') cv.bringObjectForward(o);
  if (a === 'back') cv.sendObjectBackwards(o);
  cv.requestRenderAll();
  edLayers();
  edSoon();
};
// Atalhos: só fora de campos de texto e fora da conversa com o agente.
document.addEventListener('keydown', (e) => {
  if ($('view-estudio').hidden || document.querySelector('dialog[open]') || e.target.closest('input, textarea, select, [contenteditable], .sx-agent')) return;
  const o = cv.getActiveObject();
  if (o?.isEditing) return;
  const k = e.key.toLowerCase();
  const mod = e.ctrlKey || e.metaKey;
  const run = (fn) => { e.preventDefault(); fn(); };
  if (mod && k === 'z') return run(() => (e.shiftKey ? edHistory(ed.redo, ed.undo) : edHistory(ed.undo, ed.redo)));
  if (mod && k === 'y') return run(() => edHistory(ed.redo, ed.undo));
  if (mod && k === 'v' && ed.clip) return run(() => edPaste(ed.clip));
  if (!o) return;
  if (mod && k === 'c') return run(() => { ed.clip = edCopy(); toast('Copiado. Ctrl+V cola.'); });
  if (mod && k === 'd') return run(() => edPaste(edCopy()));
  if (mod && k === 'g') return run(() => (e.shiftKey ? edUngroup() : edGroup()));
  if (k === 'delete' || k === 'backspace') return run(edDelete);
  const d = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
  if (d && !o.zf?.travada) {
    run(() => {
      const step = e.shiftKey ? 10 : 1;
      o.set({ left: o.left + d[0] * step, top: o.top + d[1] * step }).setCoords();
      cv.requestRenderAll();
      edSoon(500);
    });
  }
});

// ---- Painel de propriedades (muda conforme o que está selecionado) ----
const hex = (c) => { try { return '#' + new F.Color(c || '#000000').toHex().slice(0, 6).toLowerCase(); } catch { return '#000000'; } };
const opts = (list, cur) => list.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(t)}</option>`).join('');
const rng = (k, label, v, min, max, step = 1) => `<div class="ep-rng"><label for="ep-${k}">${label}</label><input id="ep-${k}" type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${v}"></div>`;
const clr = (k, label, v) => `<input id="ep-${k}" type="color" data-k="${k}" value="${hex(v)}" aria-label="${label}" title="${label}">`;
const chk = (k, label, on) => `<label class="check"><input type="checkbox" id="ep-${k}" data-k="${k}"${on ? ' checked' : ''}> ${label}</label>`;
const isGrad = (v) => v && typeof v === 'object';
// Cor sólida ou degradê (com 2 ou mais cores e ângulo). p = "f" (preenchimento) ou "b" (fundo).
function fillUi(p, v, label) {
  const g = isGrad(v) ? v : null;
  const kind = g ? (g.tipo === 'radial' ? 'radial' : 'linear') : 'solida';
  let h = `<label for="ep-${p}kind">${label}</label><div class="ep-line ep-tight"><select id="ep-${p}kind" data-k="${p}kind">${opts([['solida', 'Cor sólida'], ['linear', 'Degradê'], ['radial', 'Degradê redondo']], kind)}</select>${g ? '' : clr(p + 'c', label + ': cor', v)}</div>`;
  if (g) {
    if (kind === 'linear') h += rng(p + 'ang', 'Ângulo do degradê', g.angulo ?? 180, 0, 360);
    h += g.cores.map((c, i) => `<div class="ep-stop">${clr(`${p}stop${i}`, `Cor ${i + 1} do degradê`, c.cor)}<input type="range" id="ep-${p}pos${i}" data-k="${p}pos${i}" min="0" max="100" value="${Math.round(c.pos * 100)}" aria-label="Posição da cor ${i + 1}">${g.cores.length > 2 ? `<button type="button" class="sx-icon" data-act="${p}rm" data-i="${i}" aria-label="Tirar a cor ${i + 1}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>` : ''}</div>`).join('');
    h += `<button type="button" class="quiet ep-add" data-act="${p}add"><i class="fa-solid fa-plus" aria-hidden="true"></i> Cor no degradê</button>`;
  }
  return h;
}
function readFill(p, prev) {
  const q = (k) => $('ep-' + p + k);
  const kind = q('kind').value;
  if (kind === 'solida') return q('c')?.value || (isGrad(prev) ? prev.cores[0].cor : prev) || '#000000';
  const cores = isGrad(prev) && prev.cores.length ? prev.cores.map((c, i) => ({ pos: Number(q('pos' + i)?.value ?? c.pos * 100) / 100, cor: q('stop' + i)?.value || c.cor })) : [{ pos: 0, cor: hex(prev) }, { pos: 1, cor: hex(prev) === '#4b44b8' ? '#ffc93c' : '#4b44b8' }];
  return { tipo: kind, ...(kind === 'linear' ? { angulo: Number(q('ang')?.value ?? 180) } : {}), cores };
}
const fundoFill = () => cv.zfFundo.degrade || cv.zfFundo.cor || '#ffffff';
async function edSetFundo(f) {
  try { await Arte.setFundo(cv, f, edOpts()); } catch (err) { toast(err.message, true); }
  cv.requestRenderAll();
  edLayers();
  edSoon();
}
const shadowUi = (o) => {
  const s = o.shadow;
  return chk('sh', 'Sombra', !!s) + (s ? `<div class="ep-line">${clr('shc', 'Cor da sombra', s.color)}${rng('shb', 'Desfoque', s.blur, 0, 120)}</div><div class="ep-line">${rng('shx', 'Para o lado', s.offsetX, -80, 80)}${rng('shy', 'Para baixo', s.offsetY, -80, 80)}</div>` : '');
};
function edPanel() {
  const o = cv.getActiveObject();
  const box = $('ed-props');
  $('ed-rename').hidden = !o || isSel(o);
  if (!o) {
    const f = cv.zfFundo || {};
    $('ed-props-h').textContent = 'Fundo';
    box.innerHTML = fillUi('b', fundoFill(), 'Cor do fundo')
      + `<div class="ep-btns"><button type="button" class="soft" data-act="bgimg"><i class="fa-solid fa-image" aria-hidden="true"></i> ${f.imagem ? 'Trocar imagem' : 'Imagem de fundo'}</button>${f.imagem ? '<button type="button" class="quiet danger" data-act="bgoff">Tirar imagem</button>' : ''}</div>
      <p class="note">Clique numa camada da arte para editar. Arraste para mover; Shift + clique seleciona várias.</p>`;
    return;
  }
  if (isSel(o)) {
    $('ed-props-h').textContent = `${o.getObjects().length} camadas`;
    box.innerHTML = rng('op', 'Transparência', Math.round(o.opacity * 100), 0, 100) + '<p class="note">Use a barra em cima da arte para alinhar, distribuir ou agrupar.</p>';
    return;
  }
  const t = o.zf?.tipo;
  $('ed-props-h').textContent = TIPO_NOME[t] || 'Camada';
  let h = '';
  if (isText(o)) {
    const w = (ed.google?.find((f) => f[0] === o.fontFamily)?.[2] || '400,700').split(',').filter((x) => !x.endsWith('i'));
    h += `<label for="ep-text">Texto</label><textarea id="ep-text" data-k="text" rows="3">${esc(o.text)}</textarea>
      <button type="button" id="ep-font" class="ep-font" data-act="font" aria-label="Fonte: ${esc(o.fontFamily)}. Trocar"><span style="font-family:'${esc(o.fontFamily).replace(/'/g, '')}'">${esc(o.fontFamily)}</span><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></button>
      <div class="ep-line"><div><label for="ep-size">Tamanho</label><input id="ep-size" type="number" data-k="size" min="4" max="1000" value="${Math.round(o.fontSize)}"></div>
      <div><label for="ep-weight">Peso</label><select id="ep-weight" data-k="weight">${opts(w.map((x) => [x, { 100: 'Fininha', 200: 'Extra leve', 300: 'Leve', 400: 'Normal', 500: 'Média', 600: 'Seminegrito', 700: 'Negrito', 800: 'Extra negrito', 900: 'Preta' }[x] || x]), String(o.fontWeight))}</select></div></div>
      <div class="ep-line">${chk('italic', 'Itálico', o.fontStyle === 'italic')}${chk('under', 'Sublinhado', o.underline)}<button type="button" class="soft" data-act="upper" title="Alternar maiúsculas e minúsculas">Aa → AA</button></div>
      <label for="ep-align">Alinhar</label><div class="ep-line ep-tight"><select id="ep-align" data-k="align">${opts([['left', 'Esquerda'], ['center', 'Centro'], ['right', 'Direita'], ['justify', 'Justificado']], o.textAlign)}</select></div>
      ${fillUi('f', o.zf.cor ?? o.fill, 'Cor do texto')}
      ${chk('st', 'Contorno', !!(o.stroke && o.strokeWidth))}${o.stroke && o.strokeWidth ? `<div class="ep-line">${clr('stc', 'Cor do contorno', o.stroke)}${rng('stw', 'Espessura', o.strokeWidth, 1, 40)}</div>` : ''}
      ${chk('hl', 'Fundo atrás do texto', !!o.textBackgroundColor)}${o.textBackgroundColor ? `<div class="ep-line">${clr('hlc', 'Cor do fundo do texto', o.textBackgroundColor)}</div>` : ''}
      ${rng('cs', 'Espaço entre letras', o.charSpacing, -200, 800, 10)}${rng('lh', 'Espaço entre linhas', o.lineHeight, 0.6, 3, 0.02)}`;
  } else if (isImg(o)) {
    const z = o.zf;
    const f = z.filtros || {};
    const el = o.getOriginalSize();
    const pc = (v, of) => Math.round((v / of) * 100);
    h += `<div class="ep-sub">Recortar</div>
      <div class="ep-line">${rng('cl', 'Esquerda', pc(o.cropX, el.width), 0, 90)}${rng('cr', 'Direita', pc(el.width - o.cropX - o.width, el.width), 0, 90)}</div>
      <div class="ep-line">${rng('ct', 'Em cima', pc(o.cropY, el.height), 0, 90)}${rng('cb', 'Embaixo', pc(el.height - o.cropY - o.height, el.height), 0, 90)}</div>
      <label for="ep-mask">Formato da imagem</label><div class="ep-line ep-tight"><select id="ep-mask" data-k="mask">${opts([['', 'Normal'], ['circulo', 'Círculo'], ['cantos', 'Cantos redondos'], ['estrela', 'Estrela'], ['poligono', 'Hexágono'], ['selo', 'Selo']], z.mascara || '')}</select></div>
      ${z.mascara === 'cantos' ? rng('radius', 'Arredondar cantos', z.raio ?? 40, 0, 400) : ''}
      <div class="ep-sub">Ajustes</div>
      ${rng('fb', 'Brilho', Math.round((f.brilho || 0) * 100), -100, 100)}${rng('fc', 'Contraste', Math.round((f.contraste || 0) * 100), -100, 100)}
      ${rng('fs', 'Saturação', Math.round((f.saturacao || 0) * 100), -100, 100)}${rng('fd', 'Desfoque', Math.round((f.desfoque || 0) * 100), 0, 100)}
      <div class="ep-line">${chk('pb', 'Preto e branco', !!f.pb)}${chk('tint', 'Tingir', !!f.tinta)}${f.tinta ? clr('tintc', 'Cor da tinta', f.tinta.cor) : ''}</div>
      ${f.tinta ? rng('tinta', 'Força da tinta', Math.round((f.tinta.forca ?? 0.5) * 100), 5, 100) : ''}
      <div class="ep-btns"><button type="button" class="soft" data-act="flipx"><i class="fa-solid fa-left-right" aria-hidden="true"></i> Espelhar</button><button type="button" class="soft" data-act="flipy"><i class="fa-solid fa-up-down" aria-hidden="true"></i> Virar</button>
      <button type="button" class="soft" data-act="rmbg"><i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i> Remover fundo</button></div>`;
  } else if (t !== 'grupo') {
    h += fillUi('f', o.zf.cor ?? o.fill, 'Cor');
    h += chk('bd', 'Borda', !!(o.stroke && o.strokeWidth)) + (o.stroke && o.strokeWidth ? `<div class="ep-line">${clr('bdc', 'Cor da borda', o.stroke)}${rng('bdw', 'Espessura', o.strokeWidth, 1, 60)}</div>` : '');
    if (t === 'retangulo') h += rng('rx', 'Arredondar cantos', Math.round(o.rx || 0), 0, Math.round(Math.min(o.width, o.height) / 2));
    if (t === 'estrela' || t === 'selo') h += rng('pts', 'Pontas', o.zf.pontas ?? (t === 'selo' ? 20 : 5), 3, t === 'selo' ? 48 : 16) + rng('inner', 'Profundidade das pontas', Math.round((o.zf.interno ?? (t === 'selo' ? 0.84 : 0.45)) * 100), 10, 95);
    if (t === 'poligono') h += rng('sides', 'Lados', o.zf.lados ?? 6, 3, 16);
  }
  h += rng('op', 'Transparência', Math.round(o.opacity * 100), 0, 100) + shadowUi(o);
  box.innerHTML = h;
}

// Cada campo do painel muda o objeto na hora; "change" grava no desfazer.
async function edSet(k, el) {
  const o = cv.getActiveObject();
  const v = el.type === 'checkbox' ? el.checked : el.value;
  const num = Number(v);
  if (/^b(kind|c|ang|stop\d+|pos\d+)$/.test(k)) {
    const fill = readFill('b', fundoFill());
    return edSetFundo({ ...(isGrad(fill) ? { degrade: fill } : { cor: fill }), ...(cv.zfFundo.imagem ? { imagem: cv.zfFundo.imagem } : {}) });
  }
  if (!o) return;
  const z = o.zf || (o.zf = {});
  const f = (z.filtros ||= {});
  const sh = () => (o.shadow ? { color: $('ep-shc')?.value ?? o.shadow.color, blur: Number($('ep-shb')?.value ?? o.shadow.blur), offsetX: Number($('ep-shx')?.value ?? o.shadow.offsetX), offsetY: Number($('ep-shy')?.value ?? o.shadow.offsetY) } : null);
  if (/^f(kind|c|ang|stop\d+|pos\d+)$/.test(k)) Arte.setFill(o, readFill('f', z.cor ?? o.fill));
  else if (k === 'text') o.set('text', v);
  else if (k === 'size') o.set('fontSize', Math.max(4, num || 4));
  else if (k === 'weight' || k === 'italic') {
    const weight = k === 'weight' ? v : o.fontWeight;
    const italic = k === 'italic' ? v : o.fontStyle === 'italic';
    await Arte.loadFont(o.fontFamily, weight, italic, edOpts().fonts);
    o.set({ fontWeight: String(weight), fontStyle: italic ? 'italic' : 'normal' });
  } else if (k === 'under') o.set('underline', v);
  else if (k === 'align') o.set('textAlign', v);
  else if (k === 'cs') o.set('charSpacing', num);
  else if (k === 'lh') o.set('lineHeight', num);
  else if (k === 'st') o.set({ stroke: v ? '#ffffff' : null, strokeWidth: v ? 4 : 0, paintFirst: 'stroke' });
  else if (k === 'stc' || k === 'bdc') o.set('stroke', v);
  else if (k === 'stw' || k === 'bdw') o.set('strokeWidth', num);
  else if (k === 'bd') o.set({ stroke: v ? '#1c1f3d' : null, strokeWidth: v ? 6 : 0, strokeUniform: true });
  else if (k === 'hl') o.set('textBackgroundColor', v ? '#ffc93c' : '');
  else if (k === 'hlc') o.set('textBackgroundColor', v);
  else if (k === 'op') o.set('opacity', num / 100);
  else if (k === 'sh') o.set('shadow', v ? new F.Shadow({ color: 'rgba(0,0,0,0.45)', blur: 20, offsetX: 0, offsetY: 8 }) : null);
  else if (/^sh[cbxy]$/.test(k)) o.set('shadow', new F.Shadow(sh()));
  else if (k === 'rx') o.set({ rx: num, ry: num });
  else if (k === 'pts' || k === 'sides' || k === 'inner') {
    const L = Arte.toLayer(o);
    L[{ pts: 'pontas', sides: 'lados', inner: 'interno' }[k]] = k === 'inner' ? num / 100 : num;
    return edReplace(o, L);
  } else if (/^c[lrtb]$/.test(k)) {
    const el0 = o.getOriginalSize();
    const p = (id) => Number($('ep-' + id).value) / 100;
    const [l, r, t, b] = ['cl', 'cr', 'ct', 'cb'].map(p);
    if (l + r >= 0.95 || t + b >= 0.95) return;
    o.set({ cropX: el0.width * l, cropY: el0.height * t, width: el0.width * (1 - l - r), height: el0.height * (1 - t - b) });
    Arte.applyMask(o);
  } else if (k === 'mask') { z.mascara = v; Arte.applyMask(o); } else if (k === 'radius') { z.raio = num; Arte.applyMask(o); } else if (['fb', 'fc', 'fs', 'fd'].includes(k)) {
    f[{ fb: 'brilho', fc: 'contraste', fs: 'saturacao', fd: 'desfoque' }[k]] = num / 100;
    Arte.applyFilters(o);
  } else if (k === 'pb') { f.pb = v; Arte.applyFilters(o); } else if (k === 'tint' || k === 'tintc' || k === 'tinta') {
    f.tinta = k === 'tint' && !v ? undefined : { cor: $('ep-tintc')?.value || '#1e3a8a', forca: Number($('ep-tinta')?.value ?? 50) / 100 };
    Arte.applyFilters(o);
  }
  o.dirty = true;
  o.setCoords();
  cv.requestRenderAll();
  if (k === 'text') edLayers();
}
const STRUCT = /^(fkind|bkind|st|bd|hl|sh|mask|tint)$/;
$('ed-props').oninput = (e) => { const el = e.target.closest('[data-k]'); if (el && el.type !== 'checkbox' && el.tagName !== 'SELECT') edSet(el.dataset.k, el); };
$('ed-props').onchange = async (e) => {
  const el = e.target.closest('[data-k]');
  if (!el) return;
  await edSet(el.dataset.k, el);
  edSoon();
  if (STRUCT.test(el.dataset.k)) { const id = el.id; edPanel(); $(id)?.focus(); }
};
$('ed-props').onclick = async (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const o = cv.getActiveObject();
  const a = b.dataset.act;
  if (a === 'bgimg') { const [m] = await pickLibrary((x) => x.kind === 'image'); if (m) await edSetFundo({ ...cv.zfFundo, imagem: `midia:${m.id}` }); return edPanel(); }
  if (a === 'bgoff') { const { imagem, ...rest } = cv.zfFundo; await edSetFundo(rest); return edPanel(); }
  if (a === 'brm' || a === 'badd') {
    const g = readFill('b', fundoFill());
    if (a === 'brm') g.cores.splice(Number(b.dataset.i), 1); else g.cores.push({ pos: 1, cor: g.cores[g.cores.length - 1].cor });
    await edSetFundo({ ...cv.zfFundo, cor: undefined, degrade: g });
    return edPanel();
  }
  if (!o) return;
  if (a === 'frm' || a === 'fadd') {
    const g = readFill('f', o.zf.cor ?? o.fill);
    if (a === 'frm') g.cores.splice(Number(b.dataset.i), 1); else g.cores.push({ pos: 1, cor: g.cores[g.cores.length - 1].cor });
    Arte.setFill(o, g);
  }
  if (a === 'font') return openFonts();
  if (a === 'upper') o.set('text', o.text === o.text.toUpperCase() ? o.text.toLowerCase() : o.text.toUpperCase());
  if (a === 'flipx') o.set('flipX', !o.flipX);
  if (a === 'flipy') o.set('flipY', !o.flipY);
  if (a === 'rmbg') return edRemoveBg(o, b);
  cv.requestRenderAll();
  edSoon();
  edPanel();
};
async function edRemoveBg(o, b) {
  const id = String(o.zf.src).match(/^midia:(\d+)$/)?.[1];
  if (!id) return toast('Esta imagem não está em Mídias', true);
  b.disabled = true;
  b.innerHTML = '<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> Removendo o fundo…';
  try {
    const m = await send('api/studio/remove-bg', 'POST', { midia: Number(id) });
    await edReplace(o, { ...Arte.toLayer(o), src: `midia:${m.id}`, nome: m.name });
    toast('Fundo removido. A imagem sem fundo também ficou em Mídias.');
  } catch (err) { toast(err.message, true); edPanel(); }
}

// ---- Fontes: catálogo do Google (public/fonts-google.json), as da marca no topo e as enviadas pelo usuário ----
const GOOGLE_CSS = 'https://fonts.googleapis.com/css2?family=';
async function loadFontLists() {
  if (!ed.google) ed.google = await api('fonts-google.json').catch(() => []);
  ed.fonts = (await api('api/studio/fonts').catch(() => ({ fontes: [] }))).fontes;
}
function brandFonts() {
  const b = curBrand();
  const txt = b ? `${b.colors} ${b.about}` : '';
  return txt.trim() ? (ed.google || []).map((f) => f[0]).filter((f) => new RegExp(`(^|[^\\p{L}])${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^\\p{L}]|$)`, 'iu').test(txt)).slice(0, 8) : [];
}
const pvDone = new Set();
const pvObs = new IntersectionObserver((list) => list.forEach((en) => { if (en.isIntersecting) { pvObs.unobserve(en.target); pvLoad(en.target); } }), { root: $('font-list') });
// Prévia leve: só as letras do nome da fonte, com outro nome de família para não atrapalhar a fonte inteira.
async function pvLoad(el) {
  const f = el.dataset.pv;
  if (el.dataset.src === 'own') { await Arte.loadFont(f, 400, false, edOpts().fonts); el.style.fontFamily = `"${f}"`; return; }
  if (!pvDone.has(f)) {
    pvDone.add(f);
    const css = await fetch(`${GOOGLE_CSS}${encodeURIComponent(f).replace(/%20/g, '+')}&text=${encodeURIComponent(f)}`).then((r) => (r.ok ? r.text() : '')).catch(() => '');
    if (css) { const s = document.createElement('style'); s.textContent = css.replace(/font-family:\s*'[^']*'/g, `font-family: 'zfpv ${f}'`); document.head.append(s); }
  }
  el.style.fontFamily = `'zfpv ${f}', sans-serif`;
}
function renderFonts() {
  const q = $('font-q').value.trim().toLowerCase();
  const cat = $('font-cat').value;
  const cur = cv.getActiveObject()?.fontFamily;
  const item = (f, src) => `<li><button type="button" data-font="${esc(f)}" aria-current="${f === cur}"><span data-pv="${esc(f)}" data-src="${src}">${esc(f)}</span></button></li>`;
  const match = (f) => !q || f.toLowerCase().includes(q);
  const google = (ed.google || []).filter(([f, c]) => (!cat || c === cat) && match(f));
  const shown = google.slice(0, Number($('font-list').dataset.max || 150));
  const sec = (title, items) => (items ? `<h3>${title}</h3><ul>${items}</ul>` : '');
  $('font-list').innerHTML = sec('Da marca', brandFonts().filter(match).map((f) => item(f, 'g')).join(''))
    + `<h3>Suas fontes</h3><ul>${ed.fonts.filter((f) => match(f.family)).map((f) => item(f.family, 'own') + '').join('') || '<li class="empty-line">Nenhuma ainda. Use "Enviar fonte" (TTF, OTF, WOFF ou WOFF2).</li>'}</ul>`
    + sec(`Google Fonts (${google.length})`, shown.map(([f]) => item(f, 'g')).join(''))
    + (google.length > shown.length ? '<button type="button" class="soft" id="font-more">Mostrar mais fontes</button>' : '');
  $('font-list').querySelectorAll('[data-pv]').forEach((el) => pvObs.observe(el));
}
async function openFonts() {
  await loadFontLists();
  $('font-q').value = '';
  $('font-list').dataset.max = 150;
  renderFonts();
  $('dlg-font').showModal();
  $('font-q').focus();
}
$('font-q').oninput = () => { $('font-list').dataset.max = 150; renderFonts(); };
$('font-cat').onchange = $('font-q').oninput;
$('font-close').onclick = () => $('dlg-font').close();
$('font-list').onclick = (e) => {
  if (e.target.closest('#font-more')) { $('font-list').dataset.max = Number($('font-list').dataset.max) + 300; return renderFonts(); }
  const b = e.target.closest('[data-font]');
  if (b) { $('dlg-font').close(); edSetFont(b.dataset.font); }
};
$('font-up').onclick = () => $('font-file').click();
$('font-file').onchange = async (e) => {
  const fd = new FormData();
  fd.append('file', e.target.files[0]);
  e.target.value = '';
  try { const f = await send('api/studio/fonts', 'POST', fd); await loadFontLists(); renderFonts(); toast(`Fonte "${f.family}" enviada`); } catch (err) { toast(err.message, true); }
};
async function edSetFont(f) {
  const objs = cv.getActiveObjects().filter(isText);
  if (!objs.length) return toast('Selecione um texto primeiro', true);
  for (const o of objs) {
    await Arte.loadFont(f, o.fontWeight, o.fontStyle === 'italic', edOpts().fonts);
    o.set('fontFamily', f);
    o.initDimensions();
    o.setCoords();
  }
  cv.requestRenderAll();
  edPanel();
  edSoon();
}

// ---- Kit da marca: cores e fontes do guia como atalhos ----
function renderBrandKit() {
  const b = curBrand();
  const colors = b ? [...new Set(`${b.colors} ${b.about}`.match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/gi) || [])].slice(0, 12) : [];
  const fonts = brandFonts();
  $('st-brandkit').innerHTML = !b ? '' : (colors.length || fonts.length)
    ? `${colors.length ? `<div class="sx-swatches">${colors.map((c) => `<button type="button" data-kcolor="${esc(c)}" style="background:${esc(c)}" title="Usar ${esc(c)}" aria-label="Usar a cor ${esc(c)}"></button>`).join('')}</div>` : ''}${fonts.map((f) => `<button type="button" class="sx-kfont" data-kfont="${esc(f)}" title="Usar a fonte ${esc(f)} no texto selecionado">${esc(f)}</button>`).join('')}`
    : '<p class="sx-kit-empty">Escreva as cores (#hex) e as fontes em <button type="button" class="quiet" data-kit-edit>Cores e fontes</button> do guia da marca.</p>';
}
$('st-brandkit').onclick = (e) => {
  if (e.target.closest('[data-kit-edit]')) return openBrand();
  const c = e.target.closest('[data-kcolor]')?.dataset.kcolor;
  const f = e.target.closest('[data-kfont]')?.dataset.kfont;
  if (f) return Arte.loadFont(f).then(() => edSetFont(f));
  if (!c) return;
  const objs = cv.getActiveObjects().filter((o) => !isImg(o) && o.type !== 'group');
  if (!objs.length) return edSetFundo({ ...cv.zfFundo, degrade: undefined, cor: c }).then(edPanel);
  objs.forEach((o) => Arte.setFill(o, c));
  cv.requestRenderAll();
  edPanel();
  edSoon();
};

// ---- Adicionar ----
async function edAddImage(m, kind) {
  closePlayer();
  if (kind === 'bg') return edSetFundo({ ...cv.zfFundo, imagem: `midia:${m.id}` }).then(edPanel);
  let w = cv.zfW * 0.5;
  let h = w;
  try { const img = await loadImg(m.url); w = Math.min(img.width, cv.zfW * (kind === 'logo' ? 0.3 : 0.6)); h = (w * img.height) / img.width; } catch { /* make avisa */ }
  return edAdd({ tipo: 'imagem', nome: m.name, src: `midia:${m.id}`, x: (cv.zfW - w) / 2, y: kind === 'logo' ? cv.zfH * 0.1 - h / 2 : (cv.zfH - h) / 2, largura: w });
}
$('ed-add-img').onclick = async () => { for (const m of await pickLibrary((x) => x.kind === 'image')) await edAddImage(m, 'img'); };
$('ed-add-up').onclick = () => $('ed-file').click();
$('ed-file').onchange = async (e) => {
  const fd = new FormData();
  [...e.target.files].forEach((f) => fd.append('files', f));
  fd.append('folder', curBrand()?.folder || 'Estúdio');
  e.target.value = '';
  try {
    const r = await send('api/media', 'POST', fd);
    if (r.errors?.length) toast(r.errors[0], true);
    for (const m of r.media) await edAddImage(m, 'img');
  } catch (err) { toast(err.message, true); }
};
$('ed-add-logo').onclick = async () => {
  const ids = (curBrand()?.assets || []).map((m) => m.id);
  if (!ids.length) return toast('O acervo desta marca está vazio. Ponha o logo em Acervo da marca.', true);
  for (const m of await pickLibrary((x) => ids.includes(x.id))) await edAddImage(m, 'logo');
};
$('ed-add-text').onclick = async () => {
  await edAdd({ tipo: 'texto', texto: 'Seu texto aqui', x: cv.zfW * 0.1, y: cv.zfH * 0.42, largura: cv.zfW * 0.8, fonte: 'Bricolage Grotesque', tamanho: Math.round(cv.zfW / 11), peso: 800, alinhamento: 'centro', cor: '#1c1f3d' });
  $('ep-text')?.select();
};
document.querySelector('.sx-shapes').onclick = (e) => {
  const t = e.target.closest('[data-shape]')?.dataset.shape;
  if (!t) return;
  const s = Math.round(Math.min(cv.zfW, cv.zfH) * 0.35);
  const h = t === 'linha' ? 12 : t === 'seta' ? Math.round(s * 0.5) : s;
  edAdd({ tipo: t, x: (cv.zfW - s) / 2, y: (cv.zfH - h) / 2, largura: s, altura: h, cor: t === 'linha' ? '#1c1f3d' : '#4b44b8', ...(t === 'retangulo' ? { cantos: 24 } : {}) });
};

// ---- Modelos prontos (public/modelos), já com as cores, fontes e logo da marca; miniaturas desenhadas aqui ----
async function openModels() {
  if (!st.brandId) return toast('Crie uma marca primeiro', true);
  $('models-list').innerHTML = '<li class="empty-line">Carregando…</li>';
  $('dlg-models').showModal();
  let list;
  try { list = (await api('api/studio/modelos?marca=' + st.brandId)).modelos; } catch (err) { $('dlg-models').close(); return toast(err.message, true); }
  st.modelos = list;
  $('models-list').innerHTML = list.map((m, i) => `<li><button type="button" data-model="${i}"><span class="thumb" data-thumb="${i}"><i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i></span><b>${esc(m.nome)}</b><small>${esc(m.descricao)}${m.paginas > 1 ? ` (${m.paginas} páginas)` : ''}</small></button></li>`).join('');
  $('models-list').querySelector('button')?.focus();
  for (const [i, m] of list.entries()) {
    const k = `${st.brandId}:${m.id}:${JSON.stringify(m.arte).length}`;
    try { ed.thumbs[k] ||= await Arte.render(m.arte, { ...edOpts(), escala: 0.3 }, 'jpeg', 0.85); } catch { continue; }
    const el = $('models-list').querySelector(`[data-thumb="${i}"]`);
    if (!el || st.modelos !== list) return;
    el.innerHTML = `<img src="${ed.thumbs[k]}" alt="">`;
  }
}
$('ed-models').onclick = openModels;
$('models-close').onclick = () => $('dlg-models').close();
$('models-list').onclick = async (e) => {
  const m = st.modelos?.[Number(e.target.closest('[data-model]')?.dataset.model)];
  if (!m) return;
  $('dlg-models').close();
  if ((cv.getObjects().length || cv.zfFundo.imagem || ed.pages.length > 1) && !(await confirmBox('Usar modelo', 'A arte aberta sai do editor. O que já foi salvo continua em Mídias.', 'Usar modelo'))) return;
  closePlayer();
  Object.assign(ed, { arteId: null, nome: m.nome });
  if (await edLoad(m.arte)) { st.piece = null; renderPieces(); toast(`Modelo "${m.nome}" aberto: troque os textos e salve.`); }
};

// ---- Formato: trocar adapta a arte (posições proporcionais, tamanhos pela menor escala) ----
function edSizeSelect(w, h) {
  const v = `${w}x${h}`;
  if (![...$('ed-size').options].some((o) => o.value === v)) $('ed-size').add(new Option(`Da peça (${w}×${h})`, v));
  $('ed-size').value = v;
}
async function edResize(w, h) {
  const doc = edDoc();
  const sx = w / doc.largura;
  const sy = h / doc.altura;
  const s = Math.min(sx, sy);
  const fit = (l) => {
    if (l.tipo === 'grupo') return l.camadas.forEach(fit);
    const cx = l.x + l.largura / 2;
    const cy = l.y + (l.altura || 0) / 2;
    l.largura *= s;
    if (l.altura) l.altura *= s;
    if (l.tamanho) l.tamanho *= s;
    if (l.cantos) l.cantos *= s;
    l.x = cx * sx - l.largura / 2;
    l.y = l.altura ? cy * sy - l.altura / 2 : l.y * sy;
  };
  Arte.pages(doc).forEach((p) => p.camadas.forEach(fit));
  Object.assign(doc, { largura: w, altura: h });
  await edLoad(doc, true);
  edSoon();
}
$('ed-size').onchange = (e) => edResize(...e.target.value.split('x').map(Number));
// Peça gerada abre no tamanho dela (sem cortar); o formato aparece no seletor.
function edFitTo(w, h) {
  if (!(w >= 16 && h >= 16 && w <= 5000 && h <= 5000)) return;
  edSizeSelect(w, h);
  return edResize(w, h);
}

// ---- Salvar (projeto editável + PNG em Mídias), baixar e começar de novo ----
const fileName = () => (ed.nome || `arte-${curBrand()?.name || 'estudio'}`).toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'arte';
$('ed-save').onclick = async () => {
  if (!st.brandId) return toast('Crie uma marca primeiro', true);
  if (!cv.getObjects().length && !cv.zfFundo.imagem) return toast('A arte está vazia', true);
  let nome = ed.nome;
  if (!ed.arteId) {
    const first = cv.getObjects().find(isText)?.text.split('\n')[0].slice(0, 60) || '';
    const r = await ask('Salvar arte', `<label for="ask-arte">Nome da arte</label><input id="ask-arte" name="name" type="text" maxlength="80" value="${esc(first)}" placeholder="Ex.: Post de Natal">`, 'Salvar');
    if (!r) return;
    nome = r.name;
  }
  const b = $('ed-save');
  b.disabled = true;
  try {
    clearTimeout(edTimer);
    edCommit();
    const body = { nome, arte: edDoc() };
    const a = ed.arteId ? await send('api/studio/artes/' + ed.arteId, 'PUT', body) : await send('api/studio/artes', 'POST', { ...body, marca: st.brandId });
    Object.assign(ed, { arteId: a.id, nome: a.nome });
    toast(`Arte salva em Mídias, pasta "${curBrand().folder}". Para editar de novo, clique nela na faixa embaixo da arte.`);
    loadArtes();
  } catch (err) { toast(err.message, true); } finally { b.disabled = false; }
};
async function edDownload(fmt, btn) {
  btn.disabled = true;
  try {
    const doc = edDoc();
    const get = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
    if (fmt === 'pdf') { // o PDF leva todas as páginas
      const r = await fetch('api/studio/render', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ arte: doc, formato: 'pdf' }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Não consegui gerar o PDF');
      return get(await r.blob(), `${fileName()}.pdf`);
    }
    const n = Arte.pages(doc).length; // carrossel: um arquivo por página, numerados
    for (let i = 0; i < n; i++) {
      get(await (await fetch(await Arte.render(doc, { ...edOpts(), pagina: i }, fmt === 'jpg' ? 'jpeg' : 'png'))).blob(), `${fileName()}${n > 1 ? `-${String(i + 1).padStart(2, '0')}` : ''}.${fmt}`);
      if (n > 1) await new Promise((r) => setTimeout(r, 300));
    }
  } catch (err) { toast(err.message, true); } finally { btn.disabled = false; }
}
document.querySelector('.sx-foot').addEventListener('click', (e) => { const b = e.target.closest('[data-dl]'); if (b) edDownload(b.dataset.dl, b); });
$('ed-clear').onclick = async () => {
  if (!(await confirmBox('Nova arte', 'Tira todas as camadas do editor. O que já foi salvo continua em Mídias.', 'Começar nova'))) return;
  Object.assign(ed, { arteId: null, nome: '' });
  await edLoad({ formato: 'zapfuse-arte', versao: 1, largura: cv.zfW, altura: cv.zfH, fundo: { cor: '#ffffff' }, camadas: [] });
};

// ---- Artes salvas da marca (na faixa de peças) ----
async function loadArtes() {
  st.artes = st.brandId ? (await api('api/studio/artes?marca=' + st.brandId).catch(() => ({ artes: [] }))).artes : [];
  renderPieces();
}
async function openArte(id) {
  closePlayer();
  try {
    const a = await api('api/studio/artes/' + id);
    if (await edLoad(a.arte)) { Object.assign(ed, { arteId: a.id, nome: a.nome }); st.piece = null; renderPieces(); toast(`Editando "${a.nome}"`); }
  } catch (err) { toast(err.message, true); }
}

// ---- Atendimento (IA no WhatsApp de atendimento) ----
let atData = null, atConv = null, atFilter = '';
const AT_ROLE = { cliente: 'Cliente', ia: 'IA', humano: 'Equipe', nota: '' };
async function loadAtendimento() {
  try { atData = await api('api/atendimento'); } catch (err) { return toast(err.message, true); }
  const c = atData.config, s = atData.stats;
  $('at-state').textContent = !c.on ? 'Desligado' : c.connected ? `Ligado · WhatsApp ${c.slot}` : `Ligado · conecte o WhatsApp ${c.slot}`;
  $('at-state').className = `pill ${c.on ? (c.connected ? 'ok' : 'paused') : ''}`;
  $('at-stats').innerHTML = [['Conversas (30 dias)', s.conversas], ['Respostas da IA', s.respostas_ia], ['Com a equipe agora', atData.convs.filter((x) => x.human).length], ['Leads', s.leads]]
    .map(([l, v]) => `<div class="card at-stat"><span>${l}</span><b>${v}</b></div>`).join('');
  $('at-on').checked = c.on; $('at-slot').value = c.slot; $('at-owner').value = c.owner || ''; $('at-hours').value = c.hours || '';
  $('at-key').value = ''; $('at-key').placeholder = c.hasKey ? 'Configurada (deixe vazio para manter)' : 'fai_live_...';
  $('at-company').innerHTML = `<option value="">Escolha</option>${atData.brands.map((b) => `<option value="${b.id}"${b.id === c.company ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}`;
  renderAtConvs();
  renderAtProducts();
  if (atConv) openAtConv(atConv, false);
}
function renderAtConvs() {
  const list = atData.convs.filter((c) => !atFilter || (atFilter === 'humano' ? c.human : !c.human));
  document.querySelectorAll('[data-at-filter]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.atFilter === atFilter)));
  $('at-convs').innerHTML = list.length ? list.map((c) => `<li><button type="button" class="at-conv${c.id === atConv ? ' current' : ''}" data-at-conv="${c.id}">
    <b>${esc(c.name || formatPhone(c.phone))}</b><span class="pill ${c.human ? 'paused' : 'ok'}">${c.human ? 'Equipe' : 'IA'}</span>
    <small>${c.product ? esc(c.product) + ' · ' : ''}${esc((c.last_text || '').slice(0, 90))}</small></button></li>`).join('') : '<li class="empty-line">Nenhuma conversa ainda.</li>';
}
async function openAtConv(id, scroll = true) {
  atConv = id;
  renderAtConvs();
  let c;
  try { c = await api(`api/atendimento/conversas/${id}`); } catch (err) { return toast(err.message, true); }
  const human = c.status === 'humano' && (!c.human_until || c.human_until > Date.now());
  $('h-at-thread').textContent = c.name || formatPhone(c.phone);
  $('at-thread-actions').innerHTML = `<a class="btn quiet small" href="#conversas/${atData.config.slot}~${encodeURIComponent(c.phone + '@s.whatsapp.net')}">Abrir em Conversas</a>` + (human ? '<button class="soft small" data-at-status="ia" type="button">Devolver para a IA</button>' : '<button class="soft small" data-at-status="equipe" type="button">Assumir a conversa</button>');
  $('at-thread').innerHTML = c.messages.map((m) => m.role === 'nota'
    ? `<li class="at-note">${esc(m.text)} · ${esc(m.at.slice(11, 16))}</li>`
    : `<li class="at-msg ${m.role}"><small>${AT_ROLE[m.role]} · ${esc(m.at.slice(8, 10))}/${esc(m.at.slice(5, 7))} ${esc(m.at.slice(11, 16))}</small>${esc(m.text)}</li>`).join('');
  $('at-reply').hidden = false;
  if (scroll) $('at-thread').lastElementChild?.scrollIntoView({ block: 'nearest' });
}
const atField = (name, label, value, rows = 3, hint = '') => `<label for="atf-${name}">${label}${hint ? ` <small>${hint}</small>` : ''}</label><textarea id="atf-${name}" name="${name}" rows="${rows}">${esc(value || '')}</textarea>`;
async function editAtProduct(p = {}) {
  const r = await ask(p.id ? `Produto: ${p.name}` : 'Novo produto', `
    <label for="atf-marca">Empresa</label><select id="atf-marca" name="marca"><option value="">Sem empresa</option>${atData.brands.map((b) => `<option value="${b.id}"${b.id === p.brand_id ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}</select>
    <label for="atf-nome">Nome</label><input id="atf-nome" name="nome" required maxlength="80" value="${esc(p.name || '')}">
    ${atField('resumo', 'O que é e para quem', p.summary)}${atField('planos', 'Planos e preços', p.plans, 3, 'um por linha')}${atField('pagamento', 'Como pagar', p.payment, 2)}
    ${atField('links', 'Links', p.links, 3, '"Rótulo: https://..." um por linha')}${atField('duvidas', 'Dúvidas frequentes', p.faq, 5, 'P: ... / R: ...')}
    ${atField('nunca_dizer', 'A IA nunca deve dizer', p.never, 2)}${atField('quando_chamar_humano', 'Quando chamar a equipe', p.handoff, 2)}
    <label class="check"><input type="checkbox" name="ativo" value="1"${p.active === 0 ? '' : ' checked'}> Ativo (a IA usa)</label>`, 'Salvar');
  if (!r) return;
  try {
    await send('api/atendimento/produtos', 'POST', { id: p.id, marca: r.marca || null, nome: r.nome, resumo: r.resumo, planos: r.planos, pagamento: r.pagamento, links: r.links, duvidas: r.duvidas, nunca_dizer: r.nunca_dizer, quando_chamar_humano: r.quando_chamar_humano, ativo: r.ativo === '1' });
    toast('Produto salvo.');
    loadAtendimento();
  } catch (err) { toast(err.message, true); }
}
function renderAtProducts() {
  const groups = {};
  for (const p of atData.products) (groups[p.brand || 'Sem empresa'] ||= []).push(p);
  $('at-products').innerHTML = atData.products.length ? Object.entries(groups).map(([b, list]) => `<h3>${esc(b)}</h3><ul class="at-plist">${list.map((p) => `<li class="${p.active ? '' : 'off'}">
    <div><b>${esc(p.name)}</b>${p.active ? '' : ' <span class="pill">Desativado</span>'}<small>${esc((p.summary || '').slice(0, 160))}</small></div>
    <div class="chips"><button class="quiet small" data-at-edit="${p.id}" type="button">Editar</button><button class="quiet small danger" data-at-del="${p.id}" type="button">Apagar</button></div></li>`).join('')}</ul>`).join('')
    : '<p class="empty-line">Nenhum produto. A IA vai dizer que chama a equipe para tudo.</p>';
}
$('view-atendimento').addEventListener('click', async (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.atFilter !== undefined) { atFilter = t.dataset.atFilter; renderAtConvs(); }
  if (t.dataset.atConv) openAtConv(Number(t.dataset.atConv));
  if (t.dataset.atStatus) { try { await send(`api/atendimento/conversas/${atConv}/situacao`, 'POST', { para: t.dataset.atStatus }); loadAtendimento(); } catch (err) { toast(err.message, true); } }
  if (t.dataset.atEdit) editAtProduct(atData.products.find((p) => p.id === Number(t.dataset.atEdit)));
  if (t.dataset.atDel && await confirmBox('Apagar produto', 'A IA deixa de saber sobre ele.', 'Apagar')) { await send(`api/atendimento/produtos/${t.dataset.atDel}`, 'DELETE'); loadAtendimento(); }
  if (t.id === 'btn-at-new') editAtProduct();
});
$('at-reply').onsubmit = async (e) => {
  e.preventDefault();
  const text = $('at-reply-text').value.trim();
  if (!text || !atConv) return;
  try { await send(`api/atendimento/conversas/${atConv}/responder`, 'POST', { text }); $('at-reply-text').value = ''; toast('Enviado. A IA fica quieta nesta conversa por 12 h.'); loadAtendimento(); } catch (err) { toast(err.message, true); }
};
$('at-test').onsubmit = async (e) => {
  e.preventDefault();
  const text = $('at-test-text').value.trim();
  if (!text) return;
  $('at-test-out').textContent = 'Pensando...';
  try {
    const r = await send('api/atendimento/testar', 'POST', { text });
    $('at-test-out').innerHTML = `<p class="at-msg ia">${esc(r.resposta || '')}</p>${r.humano ? `<p>Chamaria a equipe: ${esc(r.motivo || '')}</p>` : ''}${r.produto ? `<p>Produto identificado: ${esc(atData.products.find((p) => p.id === Number(r.produto))?.name || r.produto)}</p>` : ''}`;
  } catch (err) { $('at-test-out').textContent = err.message; }
};
$('at-cfg').onsubmit = async (e) => {
  e.preventDefault();
  try {
    await send('api/atendimento/config', 'POST', { on: $('at-on').checked, slot: $('at-slot').value, owner: $('at-owner').value, hours: $('at-hours').value, company: $('at-company').value, ...($('at-key').value.trim() ? { key: $('at-key').value.trim() } : {}) });
    toast('Ajustes do atendimento salvos.');
    loadAtendimento();
  } catch (err) { toast(err.message, true); }
};

// ---- Conversas (estilo WhatsApp) ----
let inbox = { slot: '1', chat: null, chats: [], lastId: 0 };
const INBOX_KIND = { image: '📷 Foto', video: '🎥 Vídeo', audio: '🎤 Áudio', ptt: '🎤 Áudio', document: '📄 Documento', sticker: '💟 Figurinha', location: '📍 Localização', vcard: '👤 Contato', poll: '📊 Enquete' };
const inboxTime = (ts) => { const d = new Date(ts * 1000); const today = new Date().toDateString() === d.toDateString(); return today ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }); };
const inboxName = (c) => c.name || (c.phone ? formatPhone(c.phone) : 'Grupo');
async function loadConversas(arg) {
  const [slot, chat] = String(arg || '').split('~');
  try {
    const { numbers } = await api('api/conversas');
    if (slot && numbers.some((n) => n.slot === slot)) inbox.slot = slot;
    $('inbox-slot').innerHTML = numbers.map((n) => `<option value="${n.slot}"${n.slot === inbox.slot ? ' selected' : ''}>${esc(n.label)}${n.me ? ` · ${esc(formatPhone(n.me))}` : ''}${n.attendance ? ' (atendimento)' : ''}${n.state === 'ready' ? '' : ' · desconectado'}</option>`).join('');
  } catch (err) { return toast(err.message, true); }
  if (chat) inbox.chat = decodeURIComponent(chat);
  await refreshInboxChats();
  if (inbox.chat) openInboxChat(inbox.chat);
  else $('inbox').classList.remove('open');
}
async function refreshInboxChats() {
  try { inbox.chats = (await api(`api/conversas/${inbox.slot}/chats?q=${encodeURIComponent($('inbox-q').value)}`)).chats; } catch (err) { return toast(err.message, true); }
  $('inbox-chats').innerHTML = inbox.chats.length ? inbox.chats.map((c) => `<li><button type="button" class="inbox-chat${c.chat === inbox.chat ? ' current' : ''}" data-inbox-chat="${esc(c.chat)}">
    <span class="post-avatar ${c.group ? 'group' : ''}" aria-hidden="true">${c.group ? '<i class="fa-solid fa-users"></i>' : esc(inboxName(c).replace(/^\+/, '').charAt(0).toUpperCase())}</span>
    <span class="ic-main"><b>${esc(inboxName(c))}</b><small>${c.last_me ? '✓ ' : ''}${esc(c.last_body || INBOX_KIND[c.last_type] || '')}</small></span>
    <span class="ic-side"><small>${inboxTime(c.ts)}</small>${c.unread ? `<span class="ic-unread">${c.unread}</span>` : ''}</span></button></li>`).join('')
    : '<li class="empty-line">Nenhuma conversa ainda. As mensagens aparecem aqui a partir de agora (e o histórico recente quando o WhatsApp for conectado de novo).</li>';
}
function inboxBubble(m, group) {
  const file = m.file ? `api/conversas/arquivo/${m.id}` : null;
  const media = !file ? (m.type !== 'chat' ? `<span class="ib-kind">${INBOX_KIND[m.type] || m.type}</span>` : '')
    : m.type === 'image' || m.type === 'sticker' ? `<a href="${file}" target="_blank" rel="noopener"><img class="ib-img${m.type === 'sticker' ? ' sticker' : ''}" src="${file}" alt="${m.type === 'sticker' ? 'Figurinha' : 'Foto'}" loading="lazy"></a>`
    : m.type === 'video' ? `<video class="ib-img" src="${file}" controls preload="metadata"></video>`
    : m.type === 'audio' || m.type === 'ptt' ? `<audio src="${file}" controls preload="none"></audio>`
    : `<a class="ib-doc" href="${file}" target="_blank" rel="noopener"><i class="fa-solid fa-file" aria-hidden="true"></i> Abrir documento</a>`;
  const who = group && !m.from_me ? `<b class="ib-who">${esc(m.name || (m.sender ? formatPhone(m.sender) : ''))}</b>` : '';
  return `<li class="ib ${m.from_me ? 'me' : 'them'}" data-id="${m.id}">${who}${media}${m.body ? `<span class="ib-text">${esc(m.body)}</span>` : ''}<small class="ib-time">${new Date(m.ts * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}${m.from_me ? ' ✓' : ''}</small></li>`;
}
async function openInboxChat(chat, { keepScroll = false } = {}) {
  inbox.chat = chat;
  let d;
  try { d = await api(`api/conversas/${inbox.slot}/chats/${encodeURIComponent(chat)}`); } catch (err) { return toast(err.message, true); }
  if (inbox.chat !== chat) return;
  $('inbox').classList.add('open');
  $('inbox-title').textContent = d.name || (d.phone ? formatPhone(d.phone) : 'Grupo');
  $('inbox-sub').textContent = d.group ? 'Grupo' : d.name && d.phone ? formatPhone(d.phone) : '';
  $('inbox-avatar').className = `post-avatar ${d.group ? 'group' : ''}`;
  $('inbox-avatar').innerHTML = d.group ? '<i class="fa-solid fa-users"></i>' : esc(($('inbox-title').textContent.replace(/^\+/, '') || '?').charAt(0).toUpperCase());
  const list = $('inbox-msgs');
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  const last = d.messages.at(-1)?.id || 0;
  if (!keepScroll || last !== inbox.lastId) {
    list.innerHTML = d.messages.length ? d.messages.map((m) => inboxBubble(m, d.group)).join('') : '<li class="at-note">Sem mensagens guardadas ainda.</li>';
    if (!keepScroll || atBottom) list.scrollTop = list.scrollHeight;
  }
  inbox.lastId = last;
  $('inbox-form').hidden = false;
  document.querySelectorAll('.inbox-chat').forEach((b) => b.classList.toggle('current', b.dataset.inboxChat === chat));
  send(`api/conversas/${inbox.slot}/chats/${encodeURIComponent(chat)}/lido`, 'POST').catch(() => {});
}
$('inbox-chats').addEventListener('click', (e) => {
  const b = e.target.closest('[data-inbox-chat]');
  if (b) location.hash = `conversas/${inbox.slot}~${encodeURIComponent(b.dataset.inboxChat)}`;
});
$('inbox-slot').onchange = () => { inbox.slot = $('inbox-slot').value; inbox.chat = null; location.hash = `conversas/${inbox.slot}`; };
$('inbox-q').oninput = () => { clearTimeout(inbox.qt); inbox.qt = setTimeout(refreshInboxChats, 300); };
$('inbox-back').onclick = () => { inbox.chat = null; location.hash = `conversas/${inbox.slot}`; };
$('inbox-file').onchange = () => { const f = $('inbox-file').files[0]; $('inbox-file-name').hidden = !f; $('inbox-file-name').textContent = f ? f.name : ''; };
$('inbox-text').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('inbox-form').requestSubmit(); } });
$('inbox-form').onsubmit = async (e) => {
  e.preventDefault();
  const text = $('inbox-text').value, f = $('inbox-file').files[0];
  if (!text.trim() && !f) return;
  const fd = new FormData();
  fd.append('chat', inbox.chat);
  fd.append('text', text);
  if (f) fd.append('files', f);
  const btn = e.submitter || $('inbox-form').querySelector('button');
  btn.disabled = true;
  try {
    await send(`api/conversas/${inbox.slot}/enviar`, 'POST', fd);
    $('inbox-text').value = ''; $('inbox-file').value = ''; $('inbox-file-name').hidden = true;
    await openInboxChat(inbox.chat);
    refreshInboxChats();
  } catch (err) { toast(err.message, true); } finally { btn.disabled = false; }
};
// Atualiza sozinho a cada 4 s com a tela aberta.
setInterval(() => {
  if (document.hidden || !location.hash.startsWith('#conversas')) return;
  refreshInboxChats();
  if (inbox.chat && !$('inbox-text').value) openInboxChat(inbox.chat, { keepScroll: true });
}, 4000);
