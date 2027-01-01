// WhatsApp sem navegador: cada número é um processo do motor (pasta motor/, mesmo protocolo do ZapFast),
// conversando por linhas JSON. Nomes, agenda e conversas ficam na tabela wa_book.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFile } = require('child_process');
const QRCode = require('qrcode');
const db = require('./db');
const { renderText } = require('./template');

const SESSIONS_DIR = path.join(db.DATA_DIR, 'wa-motor');
const EXE = process.platform === 'win32' ? '.exe' : '';
const MOTOR = process.env.MOTOR_PATH || path.join(__dirname, '..', 'motor', 'target', 'release', 'zapfuse-motor' + EXE);
// Fecha o motor de quem ficou sem abrir a página por este tempo (a sessão fica salva em disco).
const IDLE_MS = (Number(process.env.IDLE_MINUTES) || 15) * 60 * 1000;

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };

db.raw.exec(`
  CREATE TABLE IF NOT EXISTS wa_book (
    client TEXT NOT NULL,
    phone  TEXT NOT NULL,
    name   TEXT,
    saved  INTEGER NOT NULL DEFAULT 0, -- está na agenda do celular
    chat   INTEGER NOT NULL DEFAULT 0, -- tem conversa
    PRIMARY KEY (client, phone)
  );
`);
const putRow = db.raw.prepare(`INSERT INTO wa_book (client, phone, name, saved, chat) VALUES (?, ?, ?, ?, ?)
  ON CONFLICT (client, phone) DO UPDATE SET
    name = CASE WHEN excluded.saved >= saved THEN COALESCE(excluded.name, name) ELSE COALESCE(name, excluded.name) END,
    saved = MAX(saved, excluded.saved), chat = MAX(chat, excluded.chat)`);
const getRow = db.raw.prepare('SELECT * FROM wa_book WHERE client = ? AND phone = ?');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Erro de verificação antes de tentar enviar (nada foi tentado): não marca o contato como falho.
const precheckError = (msg) => Object.assign(new Error(msg), { precheck: true });
// Número protegido não envia nada; com "só grupos" ligado, ninguém envia para pessoas (ver numeros.js).
function guard(client, opts) {
  const reason = require('./numeros').blockedReason(client, opts);
  if (reason) throw Object.assign(precheckError(reason), { code: 'barrado' });
}
// Ações que contam como mensagem ou que o WhatsApp costuma punir.
const SPEAKS = (op, args) => ['group_create', 'react', 'edit'].includes(op) || (op === 'group_members' && args?.action === 'add');
// Celular brasileiro antigo sem o 9 (55 + DDD + 8 dígitos começando em 6-9): põe o 9, igual à lista de contatos.
const norm9 = (p) => (/^55\d{2}[6-9]\d{7}$/.test(p) ? p.slice(0, 4) + '9' + p.slice(4) : p);
const cleanName = (v) => {
  const t = String(v || '').replace(/[‎‏‪-‮]/g, '').replace(/\s+/g, ' ').trim();
  return t && t.length <= 80 && /\p{L}/u.test(t) ? t : null;
};
// Guardar a conversa nunca derruba um envio.
const safe = (fn) => { try { fn(); } catch (err) { console.error('[conversas]', err.message); } };
const hideNumbers = (t) => String(t).replace(/\d{6,}/g, '<num>');

// Primeira imagem e duração do vídeo (a prévia que aparece na conversa). Sem ffmpeg, o vídeo vai sem prévia.
const ffmpegDir = (() => {
  const base = path.join(__dirname, '..', 'studio-video', 'node_modules', '@remotion');
  try { return fs.readdirSync(base).map((d) => path.join(base, d)).find((d) => fs.existsSync(path.join(d, 'ffmpeg' + EXE))) || null; } catch { return null; }
})();
function videoPreview(file) {
  if (!ffmpegDir) return Promise.resolve({});
  const thumb = path.join(os.tmpdir(), `zf-${process.pid}-${Date.now()}.jpg`);
  return new Promise((resolve) => {
    execFile(path.join(ffmpegDir, 'ffmpeg' + EXE), ['-y', '-i', file, '-frames:v', '1', '-q:v', '4', thumb],
      { timeout: 30000, env: { ...process.env, LD_LIBRARY_PATH: ffmpegDir } }, (err, _out, stderr) => {
        const d = String(stderr).match(/Duration: (\d+):(\d+):(\d+)/);
        resolve({ thumb: fs.existsSync(thumb) ? thumb : undefined, seconds: d ? d[1] * 3600 + d[2] * 60 + Number(d[3]) : undefined });
      });
  });
}

// Um WhatsApp (motor + sessão em disco) por chave: "<id>", "<id>-2", "<id>-3" ou "check-<id>".
class WhatsAppClient {
  constructor(key) {
    this.key = String(key);
    this.sessionDir = path.join(SESSIONS_DIR, this.key);
    this.pairedFile = path.join(this.sessionDir, 'conectado');
    this.proc = null;
    this.state = 'stopped'; // stopped | starting | loading | qr | ready | error
    this.qrDataUrl = null;
    this.lastError = null;
    this.busy = false;
    this.lastSeen = Date.now();
    this.me = null;
    this.profile = null;
    this.pending = new Map();
    this.seq = 0;
  }

  getStatus() {
    const ready = this.state === 'ready';
    return { state: this.state, qr: this.state === 'qr' ? this.qrDataUrl : null, error: this.lastError, busy: this.busy,
      me: ready ? this.me : null, profile: ready ? this.profile : null };
  }

  // Já leu o QR Code (a sessão reconecta sozinha).
  get paired() {
    return fs.existsSync(this.pairedFile);
  }

  // resetting: durante Reconectar/Trocar número ninguém pode abrir o motor no meio da troca.
  get running() {
    return !!this.proc || this.state === 'starting' || !!this.resetting;
  }

  async start() {
    if (this.running) return;
    this.state = 'starting';
    this.lastError = null;
    try {
      fs.mkdirSync(this.sessionDir, { recursive: true });
      const proc = spawn(MOTOR, [path.join(this.sessionDir, 'motor.db')], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
      const startedAt = Date.now();
      this.lastQr = startedAt;
      this.proc = proc;
      this.state = 'loading';
      proc.stdin.on('error', () => {});
      proc.on('error', (err) => this.closed(proc, `não consegui abrir o motor (${err.code || err.message})`));
      proc.on('close', (code) => this.closed(proc, code && Date.now() - startedAt < 60000 ? 'o motor fechou sozinho' : null));
      let rest = '';
      proc.stdout.setEncoding('utf8').on('data', (chunk) => {
        const lines = (rest + chunk).split('\n');
        rest = lines.pop();
        for (const line of lines) {
          try { if (this.proc === proc) this.message(JSON.parse(line)); } catch (err) { console.error(`[wa ${this.key}]`, hideNumbers(err.message)); }
        }
      });
    } catch (err) {
      this.state = 'error';
      this.lastError = 'Não consegui abrir a sessão do WhatsApp: ' + err.message;
    }
  }

  closed(proc, problem) {
    if (this.proc !== proc) return; // um motor antigo, já substituído
    this.proc = null;
    for (const p of this.pending.values()) p.reject(new Error('A conexão com o WhatsApp fechou no meio da operação'));
    this.pending.clear();
    if (problem) this.lastError = this.lastError || 'Falha no WhatsApp: ' + problem;
    this.state = this.lastError ? 'error' : 'stopped';
    if (this.lastError) console.error(`[wa ${this.key}]`, hideNumbers(this.lastError));
  }

  message(m) {
    // Resposta de um pedido nosso. Evento ("ev") também pode ter id: é o da mensagem do WhatsApp.
    if (m.id && !m.ev) {
      const p = this.pending.get(m.id);
      this.pending.delete(m.id);
      return 'err' in m ? p?.reject(new Error(m.err)) : p?.resolve(m.ok);
    }
    switch (m.ev) {
      case 'qr':
        this.lastQr = Date.now();
        if (this.paired) return; // sessão já lida: não volta para o QR sem sair de verdade
        return void QRCode.toDataURL(m.code, { width: 300, margin: 2 }).then((url) => {
          if (!this.proc || this.paired) return;
          this.qrDataUrl = url;
          this.state = 'qr';
        });
      case 'lido':
        this.state = 'loading';
        return fs.writeFileSync(this.pairedFile, '');
      case 'pronto':
        fs.writeFileSync(this.pairedFile, '');
        this.me = m.me;
        this.profile = { name: m.name || null, picture: m.picture || null };
        this.qrDataUrl = null;
        this.lastError = null;
        this.state = 'ready';
        return;
      case 'caiu':
        if (this.state === 'ready') this.state = 'loading';
        return;
      case 'saiu': // desconectado pelo celular: apaga a sessão e espera um novo QR Code
        if (!this.resetting) safe(() => require('./avisos').doWhatsapp(this.key, 'O celular desconectou este aparelho. Abra e leia o QR Code de novo.'));
        if (!this.resetting) this.disconnect({ unlink: false }).catch((err) => console.error(`[wa ${this.key}]`, err.message));
        return;
      case 'qr_fim':
        return void this.stop();
      case 'ban':
        this.lastError = 'O WhatsApp suspendeu este número por um tempo';
        safe(() => require('./avisos').doWhatsapp(this.key, this.lastError));
        module.exports.onBan?.(this.key);
        return void this.stop();
      case 'erro':
        this.lastError = m.msg;
        safe(() => require('./avisos').doWhatsapp(this.key, `A conexão caiu: ${hideNumbers(m.msg)}`));
        return void this.stop();
      case 'book':
        return db.raw.transaction(() => {
          for (const r of m.rows) {
            const phone = norm9(String(r.phone || ''));
            if (/^\d{7,15}$/.test(phone)) putRow.run(this.key, phone, cleanName(r.name), r.saved ? 1 : 0, r.chat ? 1 : 0);
          }
        })();
      case 'msg':
        return void safe(() => require('./conversas').onMessage(this.key, m));
      case 'msgs':
        return void safe(() => require('./conversas').onHistory(this.key, m));
      case 'historico': // o celular respondeu a um pedido de mensagens antigas
        for (const f of this.esperaHistorico?.splice(0) || []) f(m);
        return;
      case 'recibo':
        return void safe(() => require('./conversas').onReceipt(this.key, m));
      case 'reacao':
        return void safe(() => require('./conversas').onReaction(this.key, m));
      case 'editada':
        return void safe(() => require('./conversas').onEdit(this.key, m));
      case 'apagada':
        return void safe(() => require('./conversas').onRevoke(this.key, m));
      case 'eu':
        return void module.exports.onOutgoing?.(this.key, m);
      case 'voto':
        return void module.exports.onVote?.(this, m);
      case 'in':
        // O verificador só escuta respostas se também envia.
        if (this.key.startsWith('check-') && db.getSetting(Number(this.key.slice(6)), 'checker_send') !== '1') return;
        return module.exports.onIncoming?.(this.key, m);
    }
  }

  request(op, args = {}, timeoutMs = 60000) {
    if (!this.proc) return Promise.reject(precheckError('WhatsApp não está conectado'));
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('Tempo esgotado aguardando o WhatsApp responder')); }, timeoutMs);
      const end = (fn) => (v) => { clearTimeout(timer); fn(v); };
      this.pending.set(id, { resolve: end(resolve), reject: end(reject) });
      // "pedido" é só do motor: "id" pode vir em args (é o da mensagem) e não pode trocar o número do pedido.
      this.proc.stdin.write(JSON.stringify({ ...args, op, pedido: id }) + '\n');
    });
  }

  async stop() {
    const proc = this.proc;
    if (proc) {
      const done = new Promise((r) => proc.once('close', r));
      proc.stdin.end(); // o motor salva e fecha
      const timer = setTimeout(() => proc.kill(), 10000);
      await done;
      clearTimeout(timer);
    }
    if (this.state !== 'error') this.state = 'stopped';
  }

  // Fecha e apaga a sessão. unlink: tira o aparelho da lista do celular também.
  async wipe(unlink) {
    if (unlink && this.state === 'ready') await this.request('logout', {}, 10000).catch(() => {});
    await this.stop();
    // Retentativas: o sistema pode levar um instante para soltar os arquivos.
    fs.rmSync(this.sessionDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    db.raw.prepare('DELETE FROM wa_book WHERE client = ?').run(this.key);
    this.qrDataUrl = null;
    this.me = null;
    this.profile = null;
    this.lastError = null;
  }

  async disconnect({ unlink = true } = {}) {
    this.resetting = true;
    try {
      await this.wipe(unlink);
      this.state = 'stopped';
    } finally {
      this.resetting = false;
    }
  }

  // Fecha e abre de novo; com wipe apaga a sessão (novo QR Code para outro número).
  async reset({ wipe = false } = {}) {
    if (this.resetting) return;
    this.resetting = true;
    try {
      if (wipe) await this.wipe(true);
      else await this.stop();
      this.state = 'stopped';
    } catch (err) {
      this.lastError = 'Não consegui apagar a sessão antiga: ' + err.message;
      console.error(`[wa ${this.key}]`, this.lastError);
      this.state = 'error';
      return;
    } finally {
      this.resetting = false;
    }
    this.lastSeen = Date.now();
    this.start(); // em segundo plano; a página acompanha pelo status
  }

  restart() {
    return this.reset();
  }

  logout() {
    return this.reset({ wipe: true });
  }

  // Confere se um número existe no WhatsApp (consulta o servidor do WhatsApp; usado pelo verificador).
  async checkNumber(phone) {
    if (this.state !== 'ready') throw precheckError('WhatsApp verificador não está conectado');
    this.lastSeen = Date.now();
    const r = await this.request('check', { phone });
    // Nome comercial vale para qualquer um; senão, o nome que este WhatsApp já conhece.
    return r.exists ? { exists: true, name: cleanName(r.name) || getRow.get(this.key, norm9(phone))?.name || null } : { exists: false };
  }

  // Nomes que este WhatsApp já conhece. Só dados locais: não consulta o WhatsApp, então não traz risco ao número.
  async knownNames(phones) {
    const out = {};
    for (const p of phones) {
      const name = getRow.get(this.key, norm9(p))?.name;
      if (name) out[p] = name;
    }
    return out;
  }

  // Quais destes telefones já têm conversa neste WhatsApp (contatos "quentes"). Só dados locais.
  async chatsWith(phones) {
    return phones.filter((p) => getRow.get(this.key, norm9(p))?.chat);
  }

  async listGroups() {
    if (this.state !== 'ready') throw precheckError('WhatsApp não está conectado');
    const list = await this.request('groups');
    return list.map((g) => ({ id: g.id, name: g.name || 'Grupo sem nome', size: g.size || 0 })).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }

  getExtraction() {
    return this.extraction || null;
  }

  // Roda em segundo plano (a página acompanha por getExtraction).
  startExtraction({ source = 'chats', groupIds = [] } = {}, onDone) {
    if (this.state !== 'ready') throw precheckError('WhatsApp não está conectado');
    if (this.extraction?.state === 'running') throw precheckError('Já existe uma operação em andamento, aguarde');
    if (!['chats', 'contacts', 'groups'].includes(source)) throw precheckError('Fonte de extração inválida');
    groupIds = Array.isArray(groupIds) ? [...new Set(groupIds.map(String))] : [];
    if (source === 'groups' && !groupIds.length) throw precheckError('Selecione pelo menos um grupo');
    if (source === 'groups' && groupIds.length > 50) throw precheckError('Selecione no máximo 50 grupos por vez');
    const job = { state: 'running', source, done: 0, total: 0, startedAt: Date.now() };
    this.extraction = job;
    (async () => {
      try {
        const result = await this.extract(source, groupIds, job);
        job.result = { ...result, ...(await onDone(result.contacts)) };
        job.state = 'done';
      } catch (err) {
        job.state = 'error';
        job.error = `Falha ao ler os contatos do WhatsApp: ${err.message}`;
        console.error('[extração]', hideNumbers(job.error));
      } finally {
        this.lastSeen = Date.now();
      }
    })();
    return job;
  }

  async extract(source, groupIds, job) {
    const byPhone = new Map();
    let unresolved = 0;
    if (source !== 'groups') {
      const rows = db.raw.prepare(`SELECT phone, name FROM wa_book WHERE client = ? AND ${source === 'contacts' ? 'saved' : 'chat'} = 1`).all(this.key);
      for (const r of rows) byPhone.set(r.phone, { ...r, source: source === 'contacts' ? 'agenda' : 'conversa' });
      job.done = job.total = rows.length;
    }
    for (const id of groupIds) {
      const g = await this.request('members', { group: id }).catch((err) => { if (groupIds.length === 1) throw err; return { phones: [] }; });
      job.total += g.phones.length;
      for (const raw of g.phones) {
        job.done++;
        if (!raw) { unresolved++; continue; }
        const phone = norm9(raw);
        byPhone.set(phone, { phone, name: getRow.get(this.key, phone)?.name || null, source: g.name || 'grupo' });
      }
    }
    byPhone.delete(norm9(this.me || ''));
    const contacts = [...byPhone.values()].sort((a, b) => (a.name || '~').localeCompare(b.name || '~', 'pt-BR'));
    return { contacts, examined: job.total, unresolved };
  }

  // Manda um passo (texto ou arquivo) e espera o servidor do WhatsApp confirmar.
  async sendStep(to, step) {
    let result;
    // Sem confirmação no prazo, desiste em vez de travar a fila. Arquivo grande ganha mais tempo.
    const limit = Math.min(600000, 90000 + Math.round((step.path ? fs.statSync(step.path).size : 0) / 1048576) * 4000);
    const kind = step.kind || 'texto';
    try {
      result = await this.request('send', { to, ...step }, limit);
      console.log(`[envio ${this.key}] ${kind} confirmado`);
      if (result?.id) safe(() => require('./conversas').onSent(this.key, to, step, result.id));
    } catch (err) {
      console.log(`[envio ${this.key}] ${kind} falhou: ${hideNumbers(err.message)}`);
      const code = err.message.match(/^nack:(.*)/)?.[1];
      // 463: o WhatsApp bloqueou o número de iniciar conversas novas. O contato continua na fila e o envio automático para.
      if (code === '463') throw Object.assign(precheckError('O WhatsApp está impedindo este número de iniciar conversas novas (restrição temporária, código 463)'), { code: 'restricted' });
      if (code) throw new Error(`O WhatsApp recusou a mensagem (código ${code}). Se continuar com outros contatos, o número pode estar restrito pelo WhatsApp`);
      if (err.message === 'sem_confirmacao') throw new Error('A mensagem não foi confirmada pelo WhatsApp');
      throw err;
    }
    return result;
  }

  // Texto e imagem vão em duas mensagens separadas, na ordem escolhida (padrão: texto primeiro).
  // chatId: envio direto para um grupo (…@g.us) ou canal (…@newsletter); senão resolve o telefone.
  // files: [{ path, kind: image|video|audio|document, mime, name }] — mídias extras, na ordem dada.
  // poll: enquete { name, options, selectable, correct } (ver poll.js), enviada depois das mídias.
  // extras: opções nativas (ver nativo.js): menções, fixar, voz, figurinha, visualização única, prévia de link,
  //   localização, contato e evento. Devolve { text, ids: [{ kind, id }], poll: { id, secret, creator } }.
  async sendMessage({ phone, chatId, template, listName, vars = null, imagePath, imageFirst = false, files = [], poll = null, extras = null }) {
    if (this.state !== 'ready') throw precheckError('WhatsApp não está conectado');
    guard(this, { person: !/@(g\.us|newsletter)$/.test(String(chatId || '')) });
    if (this.busy) throw precheckError('Já existe um envio em andamento, aguarde');
    const x = extras || {};
    if (imagePath) {
      const ext = path.extname(imagePath).toLowerCase();
      files = [{ path: imagePath, kind: 'image', mime: MIME[ext] || 'image/jpeg', name: path.basename(imagePath) }, ...files];
    }
    if (!String(template || '').trim() && !files.length && !poll && !x.location && !x.contact && !x.event) throw precheckError('Configure a mensagem e/ou a mídia antes de enviar');
    this.busy = true;
    this.lastSeen = Date.now();
    const temps = [];
    try {
      let to = chatId;
      if (!to) {
        const r = await this.request('check', { phone });
        if (!r.exists) throw Object.assign(new Error('Número inválido ou sem WhatsApp'), { code: 'no_whatsapp' });
        to = r.phone || phone; // já com o número corrigido pelo WhatsApp (ex.: 9º dígito)
      }
      const isGroup = String(to).endsWith('@g.us');
      const text = x.literal ? String(template || '').trim() : renderText(template, listName, new Date(), vars);
      // Menções: todos do grupo (avisa até quem silenciou) e/ou telefones escolhidos.
      let mentions = (x.mentions || []).map((p) => `${p}@s.whatsapp.net`);
      if (x.mentionAll && isGroup) {
        const g = await this.request('members', { group: to });
        mentions = [...new Set([...mentions, ...g.phones.filter(Boolean).map((p) => `${p}@s.whatsapp.net`)])];
      }
      const fileSteps = [];
      for (const f of files) {
        let step = { path: path.resolve(f.path), kind: f.kind, mime: f.mime, name: f.name };
        if (f.kind === 'video') {
          const preview = await videoPreview(f.path);
          if (preview.thumb) temps.push(preview.thumb);
          step = { ...step, ...preview };
        }
        if (f.kind === 'audio' && x.voice) {
          const v = await toVoice(f.path);
          if (v) { temps.push(v.path); step = { ...step, path: v.path, mime: 'audio/ogg', seconds: v.seconds, ptt: true }; }
        }
        if (f.kind === 'image' && x.sticker) step.kind = 'sticker';
        if (x.viewOnce && (f.kind === 'image' || f.kind === 'video')) step.view_once = true;
        fileSteps.push(step);
      }
      const textStep = [];
      if (text) {
        const preview = x.preview === false || String(to).endsWith('@newsletter') ? null : await nativo().linkPreview(text);
        if (preview?.image) temps.push(preview.image);
        textStep.push({ text, ...(preview && { preview }), ...(mentions.length && { mentions }) });
      } else if (mentions.length && fileSteps[0] && fileSteps[0].kind !== 'sticker') fileSteps[0].mentions = mentions;
      const tail = [
        ...(x.location ? [{ kind: 'localização', location: x.location }] : []),
        ...(x.contact ? [{ kind: 'contato', contact: x.contact }] : []),
        ...(poll ? [{ kind: 'enquete', poll }] : []),
      ];
      const steps = [...(imageFirst ? [...fileSteps, ...textStep] : [...textStep, ...fileSteps]), ...tail];
      const ids = [];
      let pollSent = null;
      for (const [i, step] of steps.entries()) {
        // "Digitando..." antes da primeira mensagem, como uma pessoa (não em canal).
        if (i === 0 && x.quote) step.quote = x.quote;
        if (i === 0 && !String(to).endsWith('@newsletter')) step.typing = 1200 + Math.floor(Math.random() * 1800);
        const r = await this.sendStep(to, step);
        if (r?.id) ids.push({ kind: step.poll ? 'enquete' : step.text ? 'texto' : step.kind, id: r.id });
        if (step.poll && r?.secret) pollSent = r;
        await sleep(800);
      }
      if (x.event) {
        const r = await this.request('event', { chat: to, ...x.event }, 90000);
        ids.push({ kind: 'evento', id: r.id });
      }
      // Fixa a primeira mensagem (no grupo, precisa ser admin; se não der, o envio continua valendo).
      if (x.pin && ids[0]) await this.request('pin', { chat: to, id: ids[0].id, days: x.pin }).catch((err) => console.log(`[envio ${this.key}] não fixou: ${err.message}`));
      return { text, to, ids, poll: pollSent };
    } finally {
      for (const t of temps) fs.rmSync(t, { force: true });
      this.busy = false;
      this.lastSeen = Date.now();
    }
  }

  // Ações em mensagens já enviadas e no grupo (ver motor/src/extra.rs).
  action(op, args, timeoutMs = 60000) {
    if (this.state !== 'ready') return Promise.reject(precheckError('WhatsApp não está conectado'));
    if (SPEAKS(op, args)) try { guard(this); } catch (err) { return Promise.reject(err); }
    this.lastSeen = Date.now();
    return this.request(op, args, timeoutMs);
  }

  // Status do WhatsApp: vê quem está na agenda do celular (contatos salvos). Texto sozinho ou uma mídia por vez.
  async postStatus({ text = '', files = [] }) {
    if (this.state !== 'ready') throw precheckError('WhatsApp não está conectado');
    guard(this, { person: true, status: true });
    const recipients = db.raw.prepare('SELECT phone FROM wa_book WHERE client = ? AND saved = 1').all(this.key).map((r) => `${r.phone}@s.whatsapp.net`);
    if (!recipients.length) throw precheckError('Ainda não sei quem são os contatos salvos deste WhatsApp (abra a agenda no celular ou espere sincronizar)');
    if (this.me) recipients.push(`${this.me}@s.whatsapp.net`);
    const ids = [];
    const items = files.length ? files : [null];
    for (const [i, f] of items.entries()) {
      const step = f ? { path: path.resolve(f.path), kind: f.kind, mime: f.mime, name: f.name } : {};
      if (f?.kind === 'video') Object.assign(step, await videoPreview(f.path));
      const r = await this.request('status', { ...step, ...(i === 0 && text ? { text } : {}), recipients }, 180000);
      if (step.thumb) fs.rmSync(step.thumb, { force: true });
      ids.push({ kind: f ? f.kind : 'texto', id: r.id });
      await sleep(1500);
    }
    return { text, ids };
  }
}

// Áudio -> mensagem de voz (OGG/Opus mono), com a duração. Sem ffmpeg, vai como áudio comum.
function toVoice(file) {
  if (!ffmpegDir) return Promise.resolve(null);
  const out = path.join(os.tmpdir(), `zf-voz-${process.pid}-${Date.now()}.ogg`);
  return new Promise((resolve) => {
    execFile(path.join(ffmpegDir, 'ffmpeg' + EXE), ['-y', '-i', file, '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '32k', out],
      { timeout: 60000, env: { ...process.env, LD_LIBRARY_PATH: ffmpegDir } }, (err, _out, stderr) => {
        const d = String(stderr).match(/Duration: (\d+):(\d+):(\d+)/);
        resolve(!err && fs.existsSync(out) ? { path: out, seconds: d ? d[1] * 3600 + d[2] * 60 + Number(d[3]) : undefined } : null);
      });
  });
}
// Carregado na hora: nativo.js usa o banco, que já foi aberto antes do primeiro envio.
const nativo = () => require('./nativo');

// ---- Gerenciador: um cliente por chave ----
const clients = new Map();

function get(key) {
  const k = String(key);
  if (!clients.has(k)) clients.set(k, new WhatsAppClient(k));
  return clients.get(k);
}

// Garante o motor aberto. Em estado de erro só reabre com force (botão "Reconectar"), para não ficar em loop.
async function ensureStarted(key, { force = false } = {}) {
  const c = get(key);
  c.lastSeen = Date.now();
  if (c.running || (c.state === 'error' && !force)) return c;
  c.start(); // em segundo plano; o status é acompanhado pela página
  return c;
}

// Fecha o motor de quem não abre a página há IDLE_MS (a sessão do WhatsApp continua salva).
setInterval(() => {
  for (const c of clients.values()) {
    if (!c.proc || c.busy) continue;
    if (Date.now() - c.lastSeen > IDLE_MS) c.stop();
    else if (!c.paired && !c.resetting && Date.now() - c.lastQr > 90000) {
      c.lastError = 'O WhatsApp não mandou o QR Code agora. Espere alguns minutos e clique em Reconectar';
      c.stop();
    }
  }
}, 60 * 1000).unref();

async function stopAll() {
  await Promise.all([...clients.values()].map((c) => c.stop()));
}

const stats = () => ({ running: [...clients.values()].filter((c) => c.proc).length });

module.exports = { WhatsAppClient, get, ensureStarted, stopAll, stats };
