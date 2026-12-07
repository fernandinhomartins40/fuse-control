const $ = (id) => document.getElementById(id);
let filter = 'pending';
let sending = false;
let waState = 'loading';
let nextContact = null;
let connAutoOpened = false;
let currentImage = null;
let previewText = '';
let auto = null;
let autoSentSeen = null;

const STATE_LABEL = {
  ready: 'WhatsApp conectado',
  qr: 'Conectar WhatsApp',
  loading: 'Carregando WhatsApp',
  starting: 'Abrindo WhatsApp',
  stopped: 'WhatsApp desconectado',
  waiting: 'Aguardando vaga',
  error: 'Erro na conexão',
};
const STATUS_LABEL = { pending: 'Na fila', sent: 'Enviado', failed: 'Falhou' };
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
  const m = p.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `+55 (${m[1]}) ${m[2]}-${m[3]}` : '+' + p;
}

// ---- Status / QR ----
async function refreshStatus() {
  try {
    const s = await api('/api/status');
    waState = s.state;
    const badge = $('badge');
    badge.textContent = STATE_LABEL[s.state] || s.state;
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
        s.state === 'ready' ? (s.me ? `Conectado no número ${formatPhone(s.me)}. Pode enviar.` : 'WhatsApp conectado. Pode enviar.') :
        s.state === 'error' ? (s.error || 'Erro ao abrir o WhatsApp') + '. Toque em Reconectar.' :
        s.state === 'waiting' ? s.error :
        STATE_LABEL[s.state] || s.state;
    }
    $('card-conn').dataset.state = s.state;
    // Abre sozinho quando precisa ler o QR; fecha sozinho quando conecta.
    const dlg = $('dlg-conn');
    if (s.state === 'qr' && !dlg.open && !connAutoOpened) { connAutoOpened = true; dlg.showModal(); }
    if (s.state === 'ready' && dlg.open && connAutoOpened) { connAutoOpened = false; dlg.close(); toast('WhatsApp conectado'); }
    renderCounts(s.counts);
    updateNextButton();
    renderAuto(s.auto);
  } catch {
    $('badge').textContent = 'Sem conexão com o servidor';
    $('badge').className = 'status-chip error';
  }
}

function renderCounts(c) {
  $('c-pending').textContent = c.pending;
  $('c-sent').textContent = c.sent;
  $('c-failed').textContent = c.failed;
  $('next-info').textContent = c.pending ? `${c.pending} na fila` : '';
  $('progress-bar').style.width = c.total ? `${Math.round((c.sent / c.total) * 100)}%` : '0';
}

function updateNextButton() {
  const btn = $('btn-next');
  btn.disabled = sending || waState !== 'ready';
  btn.disabled = btn.disabled || !nextContact;
  $('btn-skip-next').disabled = sending || !nextContact;
  const who = nextContact ? firstName(nextContact.name) || formatPhone(nextContact.phone) : '';
  btn.textContent = sending ? 'Enviando...' : waState !== 'ready' ? 'Conecte o WhatsApp para enviar' : who ? `Enviar para ${who}` : 'Fila vazia';
  document.querySelectorAll('.btn-send').forEach((b) => (b.disabled = sending || waState !== 'ready'));
}

// ---- Mensagem ----
async function loadMessage() {
  const m = await api('/api/message');
  $('text').value = m.text || '';
  $('order').value = m.order || 'text_first';
  $('auto-min').value = m.autoMin || 15;
  $('auto-max').value = m.autoMax || 60;
  showImage(m.image);
}

function showImage(url) {
  currentImage = url ? url + '?t=' + Date.now() : null;
  renderPhone();
  $('image-preview').hidden = !url;
  $('no-image').hidden = !!url;
  $('btn-remove-image').hidden = !url;
  if (url) $('image-preview').src = url + '?t=' + Date.now();
}

$('order').onchange = async () => {
  await api('/api/message', { method: 'PUT', body: JSON.stringify({ order: $('order').value }) });
  renderPhone();
  toast('Ordem de envio salva');
};

// O texto é salvo sozinho; saveText() também é chamado antes de cada envio para nunca mandar texto antigo.
let saveTimer = null;
async function saveText() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    await api('/api/message', { method: 'PUT', body: JSON.stringify({ text: $('text').value }) });
    $('text-saved').textContent = 'Salvo ✓';
    loadPreview();
  } catch (err) {
    $('text-saved').textContent = 'Não salvou';
    toast(err.message, true);
  }
}
$('text').oninput = () => {
  if (!nextContact) { previewText = $('text').value; renderPhone(); }
  $('text-saved').textContent = 'Salvando...';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveText, 700);
};
$('var-chips').onclick = (e) => {
  const chip = e.target.closest('[data-var]');
  if (!chip) return;
  const t = $('text');
  t.setRangeText(chip.dataset.var, t.selectionStart, t.selectionEnd, 'end');
  t.focus();
  t.oninput();
};

$('btn-pick-image').onclick = () => $('image-input').click();
$('image-input').onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const fd = new FormData();
  fd.append('image', file);
  try {
    const r = await api('/api/message/image', { method: 'POST', body: fd });
    showImage(r.image);
    toast('Imagem salva');
  } catch (err) {
    toast(err.message, true);
  }
  e.target.value = '';
};
$('btn-remove-image').onclick = async () => {
  await api('/api/message/image', { method: 'DELETE' });
  showImage(null);
};

// ---- Contatos ----
$('btn-add').onclick = async () => {
  const text = $('numbers').value;
  if (!text.trim()) return;
  try {
    const r = await api('/api/contacts', { method: 'POST', body: JSON.stringify({ text, requeue: $('requeue').checked }) });
    let msg = `${r.added} novo(s)`;
    if (r.requeued) msg += `, ${r.requeued} já recebera(m) e voltou(aram) para a fila`;
    const kept = r.existing - (r.requeued || 0);
    if (kept) msg += `, ${kept} já estava(m) na fila`;
    if (r.invalid.length) msg += `, ${r.invalid.length} inválido(s): ${r.invalid.join(' | ')}`;
    $('add-result').textContent = msg;
    $('numbers').value = r.invalid.join('\n');
    setFilter('pending');
  } catch (err) {
    toast(err.message, true);
  }
};

async function importSent(body, button) {
  button.disabled = true;
  try {
    const r = await api('/api/contacts/import-sent', { method: 'POST', body: JSON.stringify(body) });
    $('import-result').textContent = `${r.total} já tinham recebido: ${r.added} novo(s) na lista, ${r.requeued} voltaram para a fila.`;
    await setFilter('pending');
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

function setFilter(status) {
  filter = status;
  document.querySelectorAll('#tabs button[data-status]').forEach((button) =>
    button.classList.toggle('active', button.dataset.status === status));
  return loadContacts();
}

async function extractContacts(source, groupIds = []) {
  const buttons = [$('btn-extract-chats'), $('btn-extract-contacts'), $('btn-load-groups'), $('btn-extract-groups')];
  buttons.forEach((button) => (button.disabled = true));
  showExtractFeedback('busy', 'Lendo os contatos do seu WhatsApp...');
  try {
    let job = await api('/api/contacts/extract', { method: 'POST', body: JSON.stringify({ source, groupIds }) });
    while (job?.state === 'running') {
      await new Promise((r) => setTimeout(r, 1000));
      job = await api('/api/contacts/extract');
      if (job?.total) showExtractFeedback('busy', `Lendo os contatos do seu WhatsApp: ${job.done} de ${job.total}...`);
    }
    if (!job || job.state === 'error') throw new Error(job?.error || 'A leitura foi interrompida');
    const r = job.result;
    await (r.added ? setFilter('pending') : loadContacts());
    const parts = [`${r.total} contato(s) com número`, `${r.added} novo(s) na fila`];
    if (r.existing) parts.push(`${r.existing} já estava(m) na lista`);
    if (r.unresolved) parts.push(`${r.unresolved} sem número visível (privacidade do WhatsApp)`);
    if (r.total) {
      showExtractFeedback('success', `Pronto: ${parts.join(', ')}.`);
      toast(`${r.added} novo(s) contato(s) na fila`);
    } else {
      showExtractFeedback('warning', `Li ${r.examined || 0} contato(s), mas nenhum mostrou o número.`);
      toast('Nenhum número encontrado', true);
    }
  } catch (err) {
    showExtractFeedback('error', `Não deu para ler os contatos: ${err.message}`);
    toast(err.message, true);
  } finally {
    buttons.forEach((button) => (button.disabled = false));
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
    $('group-options').innerHTML = groups.map((group) => `
      <label><input type="checkbox" value="${esc(group.id)}"> <span>${esc(group.name)}</span>${group.size ? `<small>${group.size} pessoas</small>` : ''}</label>
    `).join('');
    $('group-picker').hidden = false;
    showExtractFeedback(groups.length ? 'success' : 'warning', groups.length
      ? `${groups.length} grupo(s). Marque os que quiser e toque em Buscar.`
      : 'Nenhum grupo encontrado neste WhatsApp.');
    $('groups-all').checked = false;
  } catch (err) {
    showExtractFeedback('error', `Não deu para listar os grupos: ${err.message}`);
    toast(err.message, true);
  } finally {
    $('btn-load-groups').disabled = false;
  }
};
$('groups-all').onchange = (e) => {
  document.querySelectorAll('#group-options input').forEach((input) => (input.checked = e.target.checked));
};
$('btn-extract-groups').onclick = () => {
  const ids = [...document.querySelectorAll('#group-options input:checked')].map((input) => input.value);
  if (!ids.length) return toast('Selecione pelo menos um grupo', true);
  extractContacts('groups', ids);
};

// Celular de prévia: a conversa como vai ficar, na ordem escolhida (texto/imagem).
function renderPhone() {
  const name = nextContact ? nextContact.name || formatPhone(nextContact.phone) : 'Próximo contato';
  $('wa-name').textContent = name;
  $('wa-avatar').textContent = (nextContact?.name || '?').trim().charAt(0).toUpperCase() || '?';
  const now = new Date();
  const time = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  $('wa-clock').textContent = time;
  const meta = `<span class="wa-meta">${time}<i class="wa-ticks" aria-hidden="true"></i></span>`;
  const parts = [];
  if (previewText.trim()) parts.push(`<div class="wa-msg"><span class="wa-text">${esc(previewText)}</span>${meta}</div>`);
  if (currentImage) parts.push(`<div class="wa-msg wa-img"><img src="${esc(currentImage)}" alt="">${meta}</div>`);
  if ($('order').value === 'image_first') parts.reverse();
  $('wa-chat').innerHTML = '<span class="wa-day">Hoje</span>' + (parts.join('') || '<p class="wa-hint">Escreva a mensagem ao lado para ver a prévia aqui.</p>');
}

async function loadPreview() {
  try {
    const p = await api('/api/preview');
    const changed = p.contact?.id !== nextContact?.id;
    nextContact = p.contact;
    $('preview').hidden = !p.contact;
    $('stage-empty').hidden = !!p.contact;
    updateNextButton();
    if (!p.contact) { previewText = $('text').value; renderPhone(); return; }
    const name = $('stage-name');
    name.textContent = p.contact.name || formatPhone(p.contact.phone);
    if (changed) { name.classList.remove('enter'); void name.offsetWidth; name.classList.add('enter'); }
    $('preview-to').textContent = p.contact.name ? formatPhone(p.contact.phone) : 'Sem nome na lista';
    previewText = p.text || '';
    renderPhone();
    $('preview-warn').hidden = !!p.contact.name || !/[{\[]\s*(primeiro|nome)/i.test($('text').value);
  } catch {}
}

async function loadContacts() {
  const { contacts, counts } = await api('/api/contacts?status=' + filter);
  renderCounts(counts);
  $('empty').hidden = contacts.length > 0;
  $('rows').innerHTML = contacts
    .map((c) => {
      const actions = [];
      if (c.status === 'pending') {
        actions.push(`<button class="soft btn-send" data-send="${c.id}">Enviar agora</button>`);
        actions.push(`<button class="quiet" data-fail="${c.id}">Pular</button>`);
      } else {
        actions.push(`<button class="soft btn-send" data-resend="${c.id}">Reenviar</button>`);
        actions.push(`<button class="quiet" data-reset="${c.id}">Voltar para a fila</button>`);
      }
      actions.push(`<button class="quiet danger" data-del="${c.id}" aria-label="Apagar ${esc(c.name || formatPhone(c.phone))}">Apagar</button>`);
      return `<tr id="row-${c.id}">
        <td class="select-col">${c.status !== 'pending' ? `<input type="checkbox" class="sent-select" value="${c.id}" aria-label="Selecionar ${esc(c.name || formatPhone(c.phone))}">` : ''}</td>
        <td class="contact"><b>${esc(c.name || 'Sem nome')}</b><span>${esc(formatPhone(c.phone))}</span></td>
        <td><span class="st ${c.status}">${STATUS_LABEL[c.status]}</span>${c.error ? `<span class="err">${esc(c.error)}</span>` : ''}</td>
        <td class="when">${esc(c.sent_at || '')}</td>
        <td class="actions">${actions.join('')}</td>
      </tr>`;
    })
    .join('');
  $('sent-batch').hidden = counts.sent + counts.failed === 0 || filter === 'pending';
  filterRows();
  $('sent-select-all').checked = false;
  $('sent-select-all').indeterminate = false;
  updateSentSelection();
  updateNextButton();
  loadPreview();
}

// ---- Envio automático (roda no servidor) ----
function renderAuto(a) {
  auto = a;
  const running = !!a?.running;
  const btn = $('btn-auto');
  btn.textContent = running ? 'Parar envio automático' : 'Enviar toda a fila sozinho';
  btn.setAttribute('aria-pressed', String(running));
  btn.classList.toggle('on', running);
  btn.disabled = !running && (waState !== 'ready' || !nextContact);
  $('auto-min').disabled = $('auto-max').disabled = running;
  $('btn-next').hidden = $('btn-skip-next').hidden = running;
  if (a && autoSentSeen !== null && a.sent + a.failed !== autoSentSeen) loadContacts();
  autoSentSeen = a ? a.sent + a.failed : null;
  tickAuto();
}
function tickAuto() {
  const a = auto;
  const info = $('auto-info');
  if (a?.running) {
    const secs = a.nextAt ? Math.max(0, Math.ceil((a.nextAt - Date.now()) / 1000)) : 0;
    const done = `${a.sent} enviado(s)${a.failed ? `, ${a.failed} falha(s)` : ''} nesta rodada.`;
    info.textContent = a.nextAt ? `Próximo envio em ${secs} s. ${done}` : `Enviando agora... ${done}`;
  } else if (a?.stopReason) {
    info.textContent = `Automático parado: ${a.stopReason} (${a.sent} enviado(s) nesta rodada)`;
  } else {
    info.textContent = 'Cada espera é sorteada nesse intervalo, com uma pausa maior de vez em quando.';
  }
}
setInterval(tickAuto, 1000);
$('btn-auto').onclick = async () => {
  const btn = $('btn-auto');
  btn.disabled = true;
  try {
    if (auto?.running) {
      renderAuto(await api('/api/auto/stop', { method: 'POST' }));
    } else {
      await saveText();
      const min = Number($('auto-min').value);
      const max = Number($('auto-max').value);
      if (!(min >= 5) || !(max >= min)) throw new Error('Use uma espera mínima de pelo menos 5 s e uma máxima maior ou igual à mínima');
      renderAuto(await api('/api/auto/start', { method: 'POST', body: JSON.stringify({ min, max }) }));
      toast('Envio automático ligado. Pode fechar a página: ele continua.');
    }
  } catch (err) {
    toast(err.message, true);
  } finally {
    btn.disabled = false;
  }
};

// Busca só esconde linhas já carregadas (a lista inteira vem do servidor).
function filterRows() {
  const q = $('search').value.trim().toLowerCase();
  const digits = q.replace(/\D/g, '');
  let shown = 0;
  for (const tr of $('rows').rows) {
    const text = tr.cells[1].textContent.toLowerCase();
    const hit = !q || text.includes(q) || (digits && text.replace(/\D/g, '').includes(digits));
    tr.hidden = !hit;
    if (hit) shown++;
  }
  $('empty').hidden = shown > 0;
  $('empty').textContent = q ? 'Nenhum contato com essa busca.' : 'Ninguém aqui.';
}
$('search').oninput = filterRows;

$('badge').onclick = () => { connAutoOpened = false; $('dlg-conn').showModal(); };
$('btn-open-add').onclick = () => { $('dlg-add').showModal(); $('numbers').focus(); };
document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => b.closest('dialog').close()));
$('btn-skip-next').onclick = async () => {
  if (!nextContact) return;
  await api(`/api/contacts/${nextContact.id}/fail`, { method: 'POST' });
  toast('Pulado. Ele está em Falhas, se quiser voltar com ele.');
  loadContacts();
};

function updateSentSelection() {
  const boxes = [...document.querySelectorAll('.sent-select')];
  const selected = boxes.filter((box) => box.checked);
  $('sent-selected-count').textContent = selected.length;
  $('btn-reset-selected').disabled = selected.length === 0;
  $('sent-select-all').disabled = boxes.length === 0;
  $('sent-select-all').checked = boxes.length > 0 && selected.length === boxes.length;
  $('sent-select-all').indeterminate = selected.length > 0 && selected.length < boxes.length;
}

$('sent-select-all').onchange = (e) => {
  document.querySelectorAll('.sent-select').forEach((box) => (box.checked = e.target.checked));
  updateSentSelection();
};

$('rows').onchange = (e) => {
  if (e.target.matches('.sent-select')) updateSentSelection();
};

async function resetSent(ids, all = false) {
  const amount = all ? 'todos os contatos já enviados e com falha' : `${ids.length} contato(s) selecionado(s)`;
  if (!confirm(`Colocar ${amount} novamente como pendente(s) para reenvio?`)) return;
  try {
    const r = await api('/api/contacts/reset-sent', {
      method: 'POST',
      body: JSON.stringify({ ids, all }),
    });
    toast(`${r.changed} contato(s) movido(s) para pendentes`);
    await setFilter('pending');
  } catch (err) {
    toast(err.message, true);
  }
}

$('btn-reset-selected').onclick = () => {
  const ids = [...document.querySelectorAll('.sent-select:checked')].map((box) => Number(box.value));
  resetSent(ids);
};
$('btn-reset-all-sent').onclick = () => resetSent([], true);

async function doSend(url, rowId, body = {}) {
  if (sending) return;
  sending = true;
  updateNextButton();
  if (rowId) $('row-' + rowId)?.classList.add('sending');
  try {
    await saveText();
    const r = await api(url, { method: 'POST', body: JSON.stringify(body) });
    toast(`✅ Enviado para ${formatPhone(r.contact.phone)}${r.contact.name ? ' (' + r.contact.name + ')' : ''}`);
  } catch (err) {
    toast(err.message, true);
  } finally {
    sending = false;
    await loadContacts();
    refreshStatus();
  }
}

$('btn-next').onclick = () => doSend('/api/send-next');

$('rows').onclick = async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.send) return doSend(`/api/contacts/${b.dataset.send}/send`, b.dataset.send);
  if (b.dataset.resend) {
    if (!confirm('Enviar a mensagem atual de novo para este contato agora?')) return;
    return doSend(`/api/contacts/${b.dataset.resend}/send`, b.dataset.resend, { resend: true });
  }
  if (b.dataset.fail) {
    await api(`/api/contacts/${b.dataset.fail}/fail`, { method: 'POST' });
    toast('Marcado como falha');
    return loadContacts();
  }
  if (b.dataset.reset) {
    await api(`/api/contacts/${b.dataset.reset}/reset`, { method: 'POST' });
    return loadContacts();
  }
  if (b.dataset.del && confirm('Remover este número da lista?')) {
    await api(`/api/contacts/${b.dataset.del}`, { method: 'DELETE' });
    loadContacts();
  }
};

$('tabs').onclick = (e) => {
  const b = e.target.closest('button[data-status]');
  if (b) setFilter(b.dataset.status);
};

$('btn-clear').onclick = async () => {
  if (!confirm('Remover todos os números pendentes e com falha? (Os já enviados continuam no histórico)')) return;
  const r = await api('/api/contacts', { method: 'DELETE' });
  toast(`${r.removed} removido(s)`);
  loadContacts();
};

// ---- Conexão ----
$('btn-restart').onclick = async () => {
  toast('Reiniciando navegador...');
  api('/api/whatsapp/restart', { method: 'POST' }).catch((e) => toast(e.message, true));
  setTimeout(refreshStatus, 500);
};
$('btn-logout').onclick = async () => {
  if (!confirm('Desconectar o WhatsApp atual? Será necessário ler o QR Code de novo.')) return;
  api('/api/whatsapp/logout', { method: 'POST' }).catch((e) => toast(e.message, true));
  setTimeout(refreshStatus, 500);
};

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
    await api('/api/password', { method: 'POST', body: JSON.stringify({ current: f.get('current'), password: f.get('password') }) });
    $('dlg-password').close();
    toast('Senha alterada');
  } catch (err) {
    $('pw-error').textContent = err.message;
  }
};

(async () => {
  const me = await api('/api/me');
  // Conta criada só pelo Google ainda não tem senha: não pede a atual.
  $('pw-current').hidden = !me.hasPassword;
  $('user-name').textContent = me.name || me.email;
  $('user').title = me.email;
  if (me.picture) {
    $('user-pic').src = me.picture;
    $('user-pic').hidden = false;
  }
  loadMessage();
  loadContacts();
  refreshStatus();
  setInterval(refreshStatus, 2500);
})();
