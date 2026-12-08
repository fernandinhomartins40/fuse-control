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
  waiting: 'Aguardando vaga',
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
    location.href = '/login.html';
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
      resolve(Object.fromEntries(new FormData($('form-ask'))));
    };
    dlg.showModal();
    dlg.querySelector('input, select, textarea')?.focus();
  });
}
const confirmBox = (title, text, okText = 'Confirmar') => ask(title, `<p>${esc(text)}</p>`, okText).then((r) => r !== null);

// ---- Navegação ----
const VIEWS = ['hoje', 'campanhas', 'agendamentos', 'contatos', 'ajustes'];
function route() {
  const view = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'hoje';
  VIEWS.forEach((v) => ($('view-' + v).hidden = v !== view));
  document.querySelectorAll('.nav a').forEach((a) => a.setAttribute('aria-current', a.dataset.view === view ? 'page' : 'false'));
  if (view === 'hoje') loadDashboard();
  if (view === 'campanhas') { closeCampaign(); loadCampaigns(); }
  if (view === 'agendamentos') { closeSchedule(); loadSchedules(); }
  if (view === 'contatos') loadContacts();
  if (view === 'ajustes') loadSettings();
  window.scrollTo(0, 0);
}
window.onhashchange = route;

// ---- Conexão ----
async function refreshStatus() {
  try {
    const s = await api('/api/status');
    waState = s.state;
    const badge = $('badge');
    // Conectado: o chip mostra o número, para ver de relance qual WhatsApp está ligado.
    badge.textContent = s.state === 'ready' && s.me ? formatPhone(s.me) : STATE_LABEL[s.state] || s.state;
    renderProfile('send-profile', s);
    renderChecker(s.checker || { enabled: false });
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
        s.state === 'waiting' ? s.error :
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

// ---- WhatsApp verificador ----
function renderChecker(c) {
  $('btn-check-connect').hidden = c.enabled;
  $('btn-check-restart').hidden = $('btn-check-disconnect').hidden = !c.enabled;
  renderProfile('check-profile', c);
  const qr = $('check-qr');
  qr.hidden = !(c.enabled && c.state === 'qr' && c.qr);
  if (!qr.hidden) qr.src = c.qr;
  $('check-msg').textContent = !c.enabled ? 'Não conectado.'
    : c.state === 'qr' ? 'Leia este QR Code com o celular do número verificador (não use o número de envio):'
    : c.state === 'ready' ? '' : c.state === 'error' ? (c.error || 'Erro ao abrir') + '. Toque em Reconectar.' : STATE_LABEL[c.state] || c.state;
}
$('btn-check-connect').onclick = async () => {
  try { await send('/api/checker/connect', 'POST'); refreshStatus(); } catch (err) { toast(err.message, true); }
};
$('btn-check-restart').onclick = () => { api('/api/checker/restart', { method: 'POST' }).catch((e) => toast(e.message, true)); setTimeout(refreshStatus, 500); };
$('btn-check-disconnect').onclick = async () => {
  if (!(await confirmBox('Desconectar verificador', 'Desconectar o WhatsApp verificador? Os números já conferidos continuam marcados.', 'Desconectar'))) return;
  $('dlg-conn').showModal();
  await send('/api/checker/disconnect', 'POST');
  refreshStatus();
};

// ---- Verificação de números ----
let verifyWasRunning = false;
function renderVerify(job) {
  const box = $('verify-box');
  box.hidden = !job;
  if (!job) return;
  const mins = Math.ceil(((job.total - job.done) * 4.5) / 60);
  const counts = `${job.valid} com WhatsApp, ${job.invalid} sem WhatsApp`;
  $('verify-text').textContent = job.state === 'running'
    ? `Verificando números: ${job.done} de ${job.total} (${counts}). Falta cerca de ${mins} min. Pode fechar a página.`
    : `Verificação ${job.state === 'done' ? 'concluída' : 'interrompida'}: ${job.done} de ${job.total} conferidos, ${counts}.${job.message ? ' ' + job.message : ''}`;
  box.className = 'feedback ' + (job.state === 'running' ? 'busy' : job.state === 'done' ? 'success' : 'warning');
  $('btn-verify-stop').hidden = job.state !== 'running';
  if (verifyWasRunning && job.state !== 'running' && !$('view-contatos').hidden) loadContacts();
  verifyWasRunning = job.state === 'running';
}
async function startVerify(ids) {
  const n = ids?.length || contacts.filter((c) => !c.checked_at && !c.no_whatsapp && !c.opted_out).length;
  if (!n) return toast('Todos os contatos já foram verificados');
  if (!(await confirmBox('Verificar números', `Conferir ${n} número(s) pelo WhatsApp verificador? Vai devagar para proteger esse número (uns 4 s por número, cerca de ${Math.ceil((n * 4.5) / 60)} min). O número de envio não é usado.`, 'Verificar'))) return;
  try {
    renderVerify(await send('/api/contacts/verify', 'POST', { ids }));
  } catch (err) {
    toast(err.message, true);
    if (/verificador/.test(err.message)) { connAutoOpened = false; $('dlg-conn').showModal(); }
  }
}
$('btn-verify').onclick = () => startVerify(null);
$('btn-verify-stop').onclick = async () => renderVerify(await send('/api/contacts/verify/stop', 'POST'));

$('badge').onclick = () => { connAutoOpened = false; $('dlg-conn').showModal(); };
$('btn-restart').onclick = () => {
  toast('Reiniciando o WhatsApp...');
  api('/api/whatsapp/restart', { method: 'POST' }).catch((e) => toast(e.message, true));
  setTimeout(refreshStatus, 500);
};
$('btn-logout').onclick = async () => {
  if (!(await confirmBox('Trocar número', 'Desconectar o WhatsApp atual? Você vai ler um QR Code novo com o outro celular.', 'Desconectar'))) return;
  $('dlg-conn').showModal();
  api('/api/whatsapp/logout', { method: 'POST' }).catch((e) => toast(e.message, true));
  setTimeout(refreshStatus, 500);
};

// ---- Hoje ----
async function loadDashboard() {
  try {
    dash = await api('/api/dashboard');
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
    ? `Aquecimento: hoje até ${d.warmupLevel} (sobe um pouco por dia até ${d.dailyLimit}).`
    : '';
  $('today-windows').innerHTML = d.windows.map((w) => {
    const pct = w.quota ? Math.min(100, Math.round((w.sent / w.quota) * 100)) : 0;
    return `<li><span class="w-time">${esc(w.start)}–${esc(w.end)}</span><span class="w-bar"><span style="width:${pct}%"></span></span><span class="w-n">${w.sent} de ${w.quota}</span></li>`;
  }).join('');
  $('today-schedules').innerHTML = d.schedulesToday.length
    ? d.schedulesToday.map((s) => `<li><b class="time">${esc(s.time)}</b><span><b>${esc(s.name)}</b><small>${esc(s.target)}${s.mode !== 'fixed' ? ` · ${s.unused} conteúdo(s) restante(s)` : ''}</small></span><span class="pill ${s.sent ? 'ok' : s.skipped ? 'paused' : ''}">${s.sent ? 'Enviado' : s.skipped ? 'Hoje não' : 'Aguardando'}</span></li>`).join('')
    : '<li class="empty-line">Nada agendado para hoje.</li>';
  $('events').innerHTML = d.events.length
    ? d.events.map((e) => `<li class="ev ${esc(e.level)}"><time>${esc(shortDate(e.created_at))}</time><span>${esc(e.message)}</span></li>`).join('')
    : '<li class="empty-line">Nada por enquanto.</li>';
  try {
    const { campaigns: list } = await api('/api/campaigns');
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
$('btn-auto').onclick = async () => {
  const on = !dash?.autoOn;
  if (on && waState !== 'ready') toast('Atenção: o WhatsApp não está conectado. Os envios começam quando conectar.', true);
  try {
    dash = await send('/api/auto', 'POST', { on });
    loadDashboard();
    toast(on ? 'Envio automático ligado. Pode fechar a página: ele continua.' : 'Envio automático desligado.');
  } catch (err) { toast(err.message, true); }
};
$('btn-resume').onclick = async () => {
  if (!(await confirmBox('Retomar agora', 'O WhatsApp barrou ou houve falhas há pouco. Retomar antes da hora aumenta o risco de bloqueio. Retomar mesmo assim?', 'Retomar'))) return;
  await send('/api/settings', 'PUT', { clearPause: true });
  loadDashboard();
};
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-open-campaign]');
  if (a) { e.preventDefault(); location.hash = '#campanhas'; setTimeout(() => openCampaign(Number(a.dataset.openCampaign)), 50); }
});

// ---- Campanhas ----
async function loadCampaigns() {
  ({ campaigns } = await api('/api/campaigns'));
  $('campaigns').innerHTML = campaigns.length ? campaigns.map((c) => {
    const pct = c.total ? Math.round((c.sent / c.total) * 100) : 0;
    return `<button class="camp-card" type="button" data-camp="${c.id}">
      <span class="camp-top"><b>${esc(c.name)}</b><span class="pill ${c.status}">${CAMP_LABEL[c.status]}</span></span>
      <span class="camp-text">${esc((c.text || 'Sem mensagem ainda').slice(0, 140))}</span>
      <span class="bar"><span style="width:${pct}%"></span></span>
      <span class="camp-nums">${c.sent} de ${c.total} enviados · ${c.pending} na fila${c.replied ? ` · ${c.replied} resposta(s)` : ''}${c.failed ? ` · ${c.failed} não enviado(s)` : ''}</span>
    </button>`;
  }).join('') : '<p class="empty">Nenhuma campanha. Crie a primeira.</p>';
}
$('campaigns').onclick = (e) => {
  const b = e.target.closest('[data-camp]');
  if (b) openCampaign(Number(b.dataset.camp));
};
$('btn-new-campaign').onclick = async () => {
  const r = await ask('Nova campanha', '<label for="ask-name">Nome</label><input id="ask-name" name="name" type="text" maxlength="80" required placeholder="Lançamento de dezembro">', 'Criar');
  if (!r) return;
  const c = await send('/api/campaigns', 'POST', { name: r.name });
  openCampaign(c.id);
};

async function openCampaign(id) {
  currentCampaign = await api('/api/campaigns/' + id);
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
  window.scrollTo(0, 0);
}
function closeCampaign() {
  currentCampaign = null;
  $('campaign-list-view').hidden = false;
  $('campaign-editor').hidden = true;
}
$('btn-camp-back').onclick = async () => { await saveCampaign(); closeCampaign(); loadCampaigns(); };

function renderCampaignHead() {
  const c = currentCampaign;
  $('camp-status').textContent = CAMP_LABEL[c.status];
  $('camp-status').className = 'pill ' + c.status;
  $('btn-camp-toggle').textContent = c.status === 'active' ? 'Pausar' : 'Ativar';
  $('camp-counts').textContent = `${c.total} na campanha: ${c.pending} na fila, ${c.sent} enviados${c.replied ? `, ${c.replied} responderam` : ''}${c.failed ? `, ${c.failed} não enviados` : ''}.`;
}
function showCampaignImage() {
  const url = currentCampaign.imageUrl;
  $('camp-image').hidden = !url;
  $('camp-no-image').hidden = !!url;
  $('btn-camp-remove').hidden = !url;
  if (url) $('camp-image').src = url;
  renderPhone();
}

let campSaveTimer = null;
async function saveCampaign() {
  if (!campSaveTimer || !currentCampaign) return;
  clearTimeout(campSaveTimer);
  campSaveTimer = null;
  try {
    currentCampaign = await send('/api/campaigns/' + currentCampaign.id, 'PUT', { name: $('camp-name').value, text: $('camp-text').value });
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
  currentCampaign = await send('/api/campaigns/' + currentCampaign.id, 'PUT', { imageFirst: $('camp-order').value === '1' });
  renderPhone();
};
$('btn-camp-pick').onclick = () => $('camp-image-input').click();
$('camp-image-input').onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const fd = new FormData();
  fd.append('image', file);
  try {
    currentCampaign = await send(`/api/campaigns/${currentCampaign.id}/image`, 'POST', fd);
    showCampaignImage();
    toast('Imagem salva');
  } catch (err) { toast(err.message, true); }
  e.target.value = '';
};
$('btn-camp-remove').onclick = async () => {
  currentCampaign = await send(`/api/campaigns/${currentCampaign.id}/image`, 'DELETE');
  showCampaignImage();
};
$('btn-camp-toggle').onclick = async () => {
  await saveCampaign();
  const c = currentCampaign;
  const status = c.status === 'active' ? 'paused' : 'active';
  if (status === 'active' && !c.text.trim() && !c.image) return toast('Escreva a mensagem antes de ativar', true);
  if (status === 'active' && !c.pending) return toast('Coloque pessoas na fila antes de ativar', true);
  currentCampaign = await send('/api/campaigns/' + c.id, 'PUT', { status });
  renderCampaignHead();
  const d = await api('/api/dashboard');
  toast(status === 'active' ? (d.autoOn ? 'Campanha ativa. Ela entra no ritmo do envio automático.' : 'Campanha ativa. Ligue o envio automático na aba Hoje para começar.') : 'Campanha pausada.');
};
$('btn-camp-delete').onclick = async () => {
  if (!(await confirmBox('Apagar campanha', `Apagar "${currentCampaign.name}"? Os contatos continuam salvos; só a campanha some.`, 'Apagar'))) return;
  await send('/api/campaigns/' + currentCampaign.id, 'DELETE');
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
  const meta = `<span class="wa-meta">${time}<i class="wa-ticks" aria-hidden="true"></i></span>`;
  const text = renderTemplate($('camp-text').value, previewContact?.name);
  const parts = [];
  if (text.trim()) parts.push(`<div class="wa-msg"><span class="wa-text">${esc(text)}</span>${meta}</div>`);
  if (currentCampaign.imageUrl) parts.push(`<div class="wa-msg wa-img"><img src="${esc(currentCampaign.imageUrl)}" alt="">${meta}</div>`);
  if ($('camp-order').value === '1') parts.reverse();
  $('wa-chat').innerHTML = '<span class="wa-day">Hoje</span>' + (parts.join('') || '<p class="wa-hint">Escreva a mensagem ao lado para ver a prévia aqui.</p>');
}
// Mesmas regras do servidor (template.js), só para a prévia.
function renderTemplate(tpl, name) {
  const h = new Date().getHours();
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
  const [{ items }, fresh] = await Promise.all([api(`/api/campaigns/${c.id}/items?status=${itemFilter}`), api('/api/campaigns/' + c.id)]);
  currentCampaign = { ...fresh };
  renderCampaignHead();
  const pending = itemFilter === 'pending' ? items : (await api(`/api/campaigns/${c.id}/items?status=pending`)).items;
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
  const r = await send(`/api/campaigns/${currentCampaign.id}/items/reset`, 'POST', { ids: selectedItems() });
  toast(`${r.changed} voltaram para a fila`);
  loadItems();
};
$('btn-items-remove').onclick = async () => {
  const ids = selectedItems();
  if (!(await confirmBox('Tirar da campanha', `Tirar ${ids.length} pessoa(s) desta campanha? Elas continuam nos seus contatos.`, 'Tirar'))) return;
  const r = await send(`/api/campaigns/${currentCampaign.id}/items/remove`, 'POST', { ids });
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
    await send(`/api/campaign-items/${b.dataset.sendItem}/send`, 'POST');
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
  const dlg = $('dlg-ask');
  const r = await new Promise((resolve) => {
    ask('Adicionar por etiqueta', `<p class="note">Entram os contatos com qualquer uma das etiquetas marcadas. Sem nenhuma marcada, entram <b>todos</b> os contatos. Quem pediu para sair ou não tem WhatsApp fica de fora.</p>
      <div class="tag-pick">${tagOptions()}</div>
      <label class="check"><input type="checkbox" name="requeue" value="1"> Quem já recebeu esta campanha volta para a fila</label>`, 'Adicionar').then(resolve);
    // FormData com várias "tag": lê direto do formulário antes de fechar.
    dlg.addEventListener('close', () => { dlg._tags = [...dlg.querySelectorAll('input[name=tag]:checked')].map((i) => i.value); }, { once: true });
  });
  if (!r) return;
  const res = await send(`/api/campaigns/${currentCampaign.id}/audience`, 'POST', { tags: dlg._tags, requeue: r.requeue === '1' });
  toast(`${res.added} entraram${res.requeued ? `, ${res.requeued} voltaram para a fila` : ''}${res.skipped ? `, ${res.skipped} ficaram de fora (saíram da lista ou sem WhatsApp)` : ''}`);
  loadItems();
};
$('btn-aud-paste').onclick = async () => {
  const r = await ask('Colar números', '<label for="ask-text">Um por linha, nome e número em qualquer ordem. Eles também entram nos seus contatos.</label><textarea id="ask-text" name="text" rows="8" placeholder="Maria Silva 11999998888"></textarea><label class="check"><input type="checkbox" name="requeue" value="1" checked> Quem já recebeu esta campanha volta para a fila</label>', 'Adicionar');
  if (!r?.text?.trim()) return;
  const res = await send(`/api/campaigns/${currentCampaign.id}/audience`, 'POST', { text: r.text, requeue: r.requeue === '1' });
  toast(`${res.added} entraram${res.requeued ? `, ${res.requeued} voltaram para a fila` : ''}${res.invalid.length ? `, ${res.invalid.length} linha(s) sem número válido` : ''}`, res.invalid.length > 0);
  loadItems();
};

// ---- Agendamentos ----
async function loadSchedules() {
  const { schedules } = await api('/api/schedules');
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
  currentSchedule = id ? await api('/api/schedules/' + id) : null;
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
$('btn-sched-back').onclick = () => { closeSchedule(); loadSchedules(); };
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
    groupsCache = (await api('/api/whatsapp/groups')).groups;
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
    const saved = currentSchedule ? await send('/api/schedules/' + currentSchedule.id, 'PUT', body) : await send('/api/schedules', 'POST', body);
    currentSchedule = await api('/api/schedules/' + saved.id);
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
      <div class="c-body"><p>${esc(i.text || '(só imagem)')}</p>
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
      await send(`/api/schedules/${currentSchedule.id}/contents`, 'POST', fd);
    }
    $('form-content').reset();
    currentSchedule = await api('/api/schedules/' + currentSchedule.id);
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
    await send('/api/schedule-contents/' + del.dataset.delContent, 'DELETE');
    currentSchedule = await api('/api/schedules/' + currentSchedule.id);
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
    await send('/api/schedule-contents/' + editingContent.id, 'PUT', fd);
    $('dlg-content').close();
    currentSchedule = await api('/api/schedules/' + currentSchedule.id);
    renderContents();
  } catch (err) { toast(err.message, true); }
};
$('btn-sched-run').onclick = async () => {
  if (!(await confirmBox('Enviar agora', `Mandar agora o próximo conteúdo de "${currentSchedule.name}"? O envio do horário marcado continua normalmente.`, 'Enviar'))) return;
  const b = $('btn-sched-run');
  b.disabled = true;
  try {
    await send(`/api/schedules/${currentSchedule.id}/run`, 'POST');
    toast('✅ Enviado');
    currentSchedule = await api('/api/schedules/' + currentSchedule.id);
    renderContents();
  } catch (err) { toast(err.message, true); }
  b.disabled = false;
};
$('btn-sched-delete').onclick = async () => {
  if (!(await confirmBox('Apagar agendamento', `Apagar "${currentSchedule.name}" e todos os conteúdos dele?`, 'Apagar'))) return;
  await send('/api/schedules/' + currentSchedule.id, 'DELETE');
  closeSchedule();
  loadSchedules();
};

// ---- Contatos ----
async function loadTags() {
  const r = await api('/api/contacts');
  contacts = r.contacts;
  tags = r.tags;
  $('tag-list').innerHTML = tags.map((t) => `<option value="${esc(t.tag)}">`).join('');
  return r;
}
async function loadContacts() {
  await loadTags();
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
  const list = contacts.filter((c) =>
    (!tag || (tag === '__none' ? !c.tags.length : c.tags.includes(tag))) &&
    (!flag || (flag === 'replied' ? !!c.replied_at : flag === 'checked' ? !!c.checked_at && !c.no_whatsapp : flag === 'unchecked' ? !c.checked_at && !c.no_whatsapp : !!c[flag])));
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
  const res = await send('/api/contacts/bulk', 'POST', { ids, action: 'tag', add: r.tag });
  toast(`Etiqueta posta em ${res.changed} contato(s)`);
  loadContacts();
};
$('btn-c-untag').onclick = async () => {
  const ids = selectedContacts();
  const r = await ask('Tirar etiqueta', `<label for="ask-tag">Etiqueta a tirar de ${ids.length} contato(s)</label><input id="ask-tag" name="tag" type="text" list="tag-list" required>`, 'Tirar');
  if (!r) return;
  await send('/api/contacts/bulk', 'POST', { ids, action: 'tag', remove: r.tag });
  loadContacts();
};
$('btn-c-campaign').onclick = async () => {
  const ids = selectedContacts();
  const { campaigns: list } = await api('/api/campaigns');
  if (!list.length) return toast('Crie uma campanha primeiro', true);
  const r = await ask('Colocar numa campanha', `<label for="ask-camp">Campanha para ${ids.length} contato(s)</label>
    <select id="ask-camp" name="campaignId">${list.map((c) => `<option value="${c.id}">${esc(c.name)} (${CAMP_LABEL[c.status]})</option>`).join('')}</select>
    <label class="check"><input type="checkbox" name="requeue" value="1"> Quem já recebeu esta campanha volta para a fila</label>`, 'Colocar');
  if (!r) return;
  const res = await send('/api/contacts/bulk', 'POST', { ids, action: 'campaign', campaignId: Number(r.campaignId), requeue: r.requeue === '1' });
  toast(`${res.added} entraram na campanha${res.requeued ? `, ${res.requeued} voltaram para a fila` : ''}${res.skipped ? `, ${res.skipped} ficaram de fora` : ''}`);
};
$('btn-c-verify').onclick = () => startVerify(selectedContacts());
$('btn-c-delete').onclick = async () => {
  const ids = selectedContacts();
  if (!(await confirmBox('Apagar contatos', `Apagar ${ids.length} contato(s)? Eles saem também das campanhas. O histórico de envios fica.`, 'Apagar'))) return;
  const res = await send('/api/contacts/bulk', 'POST', { ids, action: 'delete' });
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
    await send('/api/contacts/' + editingContact.id, 'PUT', { name: $('ct-name').value, tags: $('ct-tags').value, optedOut: $('ct-optout').checked });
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
    const r = await send('/api/contacts', 'POST', { text, tags: $('add-tags').value });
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
    const r = await send('/api/contacts/import-sent', 'POST', { ...body, tags: $('add-tags').value });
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
    let job = await send('/api/contacts/extract', 'POST', { source, groupIds, tags: $('add-tags').value });
    while (job?.state === 'running') {
      await new Promise((r) => setTimeout(r, 1000));
      job = await api('/api/contacts/extract');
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
    const { groups } = await api('/api/whatsapp/groups');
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
  const c = await api('/api/settings');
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
    await send('/api/settings', 'PUT', {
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
  } catch (err) { toast(err.message, true); }
};

// ---- Conta ----
$('btn-logout-app').onclick = async () => {
  await fetch('/auth/logout', { method: 'POST' });
  location.href = '/login.html';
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
    await send('/api/password', 'POST', { current: f.get('current'), password: f.get('password') });
    $('dlg-password').close();
    toast('Senha alterada');
  } catch (err) {
    $('pw-error').textContent = err.message;
  }
};
document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => b.closest('dialog').close()));

(async () => {
  const me = await api('/api/me');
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
  setInterval(() => { if (!$('view-hoje').hidden) loadDashboard(); }, 10000);
})();
