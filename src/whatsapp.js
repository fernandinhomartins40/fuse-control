const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const QRCode = require('qrcode');
const { chromium } = require('playwright');
const { DATA_DIR, getSetting } = require('./db');
const { renderText } = require('./template');

const WAJS_PATH = require.resolve('@wppconnect/wa-js');

const SESSIONS_DIR = path.join(DATA_DIR, 'wa-sessions');
const HEADLESS = process.env.HEADLESS !== 'false';
// Máximo de navegadores abertos ao mesmo tempo (cada WhatsApp Web usa ~300-400 MB de RAM).
const MAX_BROWSERS = Number(process.env.MAX_BROWSERS) || 5;
// Fecha o navegador de quem ficou sem abrir a página por este tempo (a sessão fica salva em disco).
const IDLE_MS = (Number(process.env.IDLE_MINUTES) || 15) * 60 * 1000;
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const LOGGED_SEL = '#side, #pane-side';

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Erro de verificação antes de tentar enviar (nada foi tentado): não marca o contato como falho.
const precheckError = (msg) => Object.assign(new Error(msg), { precheck: true });
// Remove cores ANSI e o "call log" do Playwright das mensagens de erro.
const cleanError = (err) => String(err.message || err).replace(/\u001b\[\d+m/g, '').split('\n')[0];

// Um WhatsApp Web (navegador + sessão em disco) por usuário.
class WhatsAppClient {
  constructor(userId) {
    this.userId = userId;
    this.sessionDir = path.join(SESSIONS_DIR, String(userId));
    this.context = null;
    this.page = null;
    this.state = 'stopped'; // stopped | waiting | starting | loading | qr | ready | error
    this.qrDataUrl = null;
    this.lastError = null;
    this.busy = false;
    this.pollTimer = null;
    this.lastQrRef = null;
    this.lastSeen = Date.now();
    // "check-<id>": WhatsApp verificador do usuário — só confere números; envia e escuta respostas apenas se o usuário ligar (checker_send).
    this.role = String(userId).startsWith('check-') ? 'checker' : 'sender';
    this.profile = null;
  }

  getStatus() {
    const ready = this.state === 'ready';
    return { state: this.state, qr: this.state === 'qr' ? this.qrDataUrl : null, error: this.lastError, busy: this.busy,
      me: ready ? this.me || null : null, profile: ready ? this.profile : null };
  }

  // Nome e foto do WhatsApp conectado (para a tela mostrar qual número está ligado).
  async loadProfile() {
    this.profileRetryAt = Date.now() + 60000;
    try {
      await this.ensureWppInjected();
      this.profile = await this.page.evaluate(async () => {
        const me = WPP.conn.getMyUserId?.();
        const id = me?._serialized || String(me || '');
        let name = null;
        let picture = null;
        try { name = (await WPP.profile.getMyProfileName?.()) || null; } catch {}
        try { picture = (await WPP.contact.getProfilePictureUrl(id)) || null; } catch {}
        return { name, picture };
      });
    } catch {}
  }

  // Confere se um número existe no WhatsApp (consulta o servidor do WhatsApp; usado pelo verificador).
  async checkNumber(phone) {
    if (this.state !== 'ready' || !this.page) throw precheckError('WhatsApp verificador não está conectado');
    await this.ensureWppInjected();
    this.lastSeen = Date.now();
    await this.installNameHelper();
    return this.page.evaluate(async (phone) => {
      const r = await WPP.contact.queryExists(phone + '@c.us');
      const id = r?.wid?._serialized || r?.wid?.toString?.() || null;
      if (!id) return { exists: false };
      // Nome comercial (contas business) vale para qualquer um; senão, o nome que este WhatsApp já conhece.
      const biz = window.__zfCleanName(r?.bizInfo?.verifiedName?.name);
      return { exists: true, name: biz || (await window.__zfKnownName(phone, [id])) };
    }, phone);
  }

  // Instala na página uma função que acha o nome que este WhatsApp já conhece para um telefone
  // (agenda, conversa ou grupo em comum), olhando o id pelo telefone, pelo LID e o número com/sem o 9.
  async installNameHelper() {
    await this.ensureWppInjected();
    await this.page.evaluate(() => {
      if (window.__zfKnownName) return;
      window.__zfCleanName = (v) => {
        const t = String(v || '').replace(/\s+/g, ' ').trim();
        return t && /\p{L}/u.test(t) && t.length <= 80 ? t : null;
      };
      window.__zfKnownName = async (phone, extraIds = []) => {
        const variants = [phone];
        if (/^55\d{2}9\d{8}$/.test(phone)) variants.push(phone.slice(0, 4) + phone.slice(5));
        else if (/^55\d{2}[6-9]\d{7}$/.test(phone)) variants.push(phone.slice(0, 4) + '9' + phone.slice(4));
        const ids = [...extraIds];
        const models = [];
        for (const p of variants) {
          ids.push(p + '@c.us');
          const e = await WPP.contact.getPnLidEntry(p + '@c.us').catch(() => null);
          if (e?.contact) models.push(e.contact);
          if (e?.lid?._serialized) ids.push(e.lid._serialized);
        }
        for (const id of ids) {
          try { const c = WPP.contact.get(id); if (c) models.push(c); } catch {}
        }
        const clean = window.__zfCleanName;
        for (const c of models) {
          const n = clean(c?.name) || clean(c?.pushname) || clean(c?.verifiedName) || clean(c?.notifyName);
          if (n) return n;
        }
        return null;
      };
    });
  }

  // Nomes que este WhatsApp já conhece, para vários telefones de uma vez.
  // Só lê dados locais do WhatsApp Web: não consulta o servidor do WhatsApp, então não traz risco ao número.
  async knownNames(phones) {
    if (this.state !== 'ready' || !this.page || !phones.length) return {};
    try {
      await this.installNameHelper();
      return await this.page.evaluate(async (phones) => {
        const out = {};
        for (const p of phones) {
          const n = await window.__zfKnownName(p).catch(() => null);
          if (n) out[p] = n;
        }
        return out;
      }, phones);
    } catch {
      return {};
    }
  }

  // Desliga e apaga a sessão sem abrir de novo (usado para desconectar o verificador).
  async disconnect() {
    this.resetting = true;
    try {
      await this.stop();
      fs.rmSync(this.sessionDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    } finally {
      this.resetting = false;
      this.state = 'stopped';
      this.qrDataUrl = null;
      this.lastQrRef = null;
      this.me = null;
      this.profile = null;
    }
  }

  // resetting: durante Reconectar/Trocar número ninguém pode reabrir o navegador no meio da troca.
  get running() {
    return !!this.context || this.state === 'starting' || this.resetting;
  }

  async start() {
    if (this.running) return;
    this.state = 'starting';
    this.lastError = null;
    try {
      fs.mkdirSync(this.sessionDir, { recursive: true });
      // Travas deixadas por um container anterior (outro hostname) impediriam abrir o perfil.
      // Seguro remover: este processo é o único que usa a pasta deste usuário.
      for (const f of ['SingletonLock', 'SingletonCookie', 'SingletonSocket']) {
        fs.rmSync(path.join(this.sessionDir, f), { force: true });
      }
      this.context = await chromium.launchPersistentContext(this.sessionDir, {
        headless: HEADLESS,
        // Necessário para injetar o WA-JS no WhatsApp Web. Sem isso, a CSP da
        // página bloqueia page.addScriptTag({ path }) como script inline.
        bypassCSP: true,
        executablePath: process.env.CHROMIUM_PATH || undefined,
        userAgent: USER_AGENT,
        locale: 'pt-BR',
        viewport: { width: 1280, height: 900 },
        args: ['--disable-blink-features=AutomationControlled'],
      });
      const ctx = this.context;
      ctx.on('close', () => {
        if (this.context !== ctx) return; // fechamento de um navegador antigo, já substituído
        this.context = null;
        this.page = null;
        if (this.state !== 'error') this.state = 'stopped';
        clearInterval(this.pollTimer);
      });
      this.page = this.context.pages()[0] || (await this.context.newPage());
      // Guarda os últimos erros do console do WhatsApp Web para explicar envios recusados (sem números).
      this.consoleErrors = [];
      const keep = (t) => this.consoleErrors.push(String(t).replace(/\d{6,}/g, '<num>').slice(0, 400)) > 15 && this.consoleErrors.shift();
      this.page.on('console', (m) => m.type() === 'error' && keep(m.text()));
      this.page.on('pageerror', (e) => keep('pageerror: ' + (e.stack || e.message)));
      // Mensagens recebidas (respostas e pedidos de saída) chegam aqui; vale para todas as recargas da página.
      this.listening = false;
      await this.page.exposeFunction('__zfIncoming', (m) => module.exports.onIncoming?.(this.userId, m));
      this.page.on('framenavigated', (fr) => { if (fr === this.page?.mainFrame()) this.listening = false; });
      await this.page.goto('https://web.whatsapp.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });
      this.state = 'loading';
      this.pollTimer = setInterval(() => this.poll().catch(() => {}), 2000);
      this.poll().catch(() => {});
    } catch (err) {
      this.lastError = cleanError(err);
      console.error(`[wa ${this.userId}] falha ao abrir:`, this.lastError);
      await this.stop();
      this.state = 'error';
    }
  }

  async stop() {
    clearInterval(this.pollTimer);
    const ctx = this.context;
    this.context = null;
    this.page = null;
    if (ctx) await ctx.close().catch(() => {});
    if (this.state !== 'error') this.state = 'stopped';
  }

  // Fecha o navegador e abre de novo; com wipe apaga a sessão (novo QR Code para outro número).
  async reset({ wipe = false } = {}) {
    if (this.resetting) return;
    this.resetting = true;
    try {
      this.lastError = null;
      await this.stop();
      this.state = 'starting';
      this.profile = null;
      this.me = null;
      if (wipe) {
        // Retentativas: o Chromium pode levar um instante para soltar os arquivos do perfil.
        fs.rmSync(this.sessionDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
        this.qrDataUrl = null;
        this.lastQrRef = null;
      }
      this.state = 'stopped';
    } catch (err) {
      this.lastError = 'Não consegui apagar a sessão antiga: ' + cleanError(err);
      console.error(`[wa ${this.userId}]`, this.lastError);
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

  // Verifica periodicamente se está logado ou se há QR Code para exibir.
  async poll() {
    const page = this.page;
    if (!page || page.isClosed() || this.busy) return;
    const info = await page.evaluate((loggedSel) => {
      const logged = !!document.querySelector(loggedSel);
      const refEl = document.querySelector('div[data-ref]');
      // Clica em "recarregar QR code" quando ele expira.
      const refresh = document.querySelector('[data-icon*="refresh"]');
      if (!logged && refresh) (refresh.closest('button') || refresh).click();
      // O WhatsApp Web guarda o número conectado no localStorage (ex.: "5511999998888:12@c.us").
      const wid = String(localStorage.getItem('last-wid-md') || localStorage.getItem('last-wid') || '').replace(/"/g, '');
      return {
        logged,
        me: wid.match(/^(\d{7,15})/)?.[1] || null,
        ref: refEl ? refEl.getAttribute('data-ref') : null,
        hasCanvas: !!document.querySelector('canvas'),
      };
    }, LOGGED_SEL);

    if (info.logged) {
      this.me = info.me;
      this.state = 'ready';
      this.qrDataUrl = null;
      this.lastError = null;
      if (!this.listening && (this.role === 'sender' || getSetting(Number(this.userId.slice(6)), 'checker_send') === '1')) this.listen().catch(() => {});
      if (!this.profile && Date.now() > (this.profileRetryAt || 0)) this.loadProfile();
      return;
    }
    if (info.ref) {
      if (info.ref !== this.lastQrRef) {
        this.lastQrRef = info.ref;
        this.qrDataUrl = await QRCode.toDataURL(info.ref, { width: 300, margin: 2 });
      }
      this.state = 'qr';
      return;
    }
    if (info.hasCanvas) {
      const buf = await page.locator('canvas').first().screenshot({ timeout: 5000 });
      this.qrDataUrl = 'data:image/png;base64,' + buf.toString('base64');
      this.state = 'qr';
      return;
    }
    if (this.state !== 'ready') this.state = 'loading';
  }

  async resolveWhatsAppNumber(phone) {
    await this.ensureWppInjected();
    return this.page.evaluate(async (phone) => {
      const result = await WPP.contact.queryExists(`${phone}@c.us`);
      if (!result?.wid) return null;
      const id = result.wid._serialized || result.wid.toString?.() || null;
      // Envio para endereço @lid falhou com ERROR_UNKNOWN; prefere o endereço pelo telefone (@c.us),
      // com o número já corrigido pelo WhatsApp (ex.: 9º dígito) tirado do mapa LID↔telefone.
      if (!id?.endsWith('@lid')) return id;
      const entry = await WPP.contact.getPnLidEntry(id).catch(() => null);
      const pn = entry?.phoneNumber?._serialized || entry?.phoneNumber?.toString?.();
      return pn && pn.endsWith('@c.us') ? pn : `${phone}@c.us`;
    }, phone);
  }

  // O WPP resolve mesmo quando a mensagem fica no reloginho ou é recusada: confere o retorno.
  checkSent(r, kind) {
    const result = r?.result || 'sem resposta';
    console.log(`[envio ${this.userId}] ${kind} ack=${r?.ack} resultado=${result} destino=${r?.server}`);
    if (r?.result !== 'OK') {
      console.log(`[envio ${this.userId}] detalhes:`, String(r?.detail || '').replace(/\d{6,}/g, '<num>'));
      console.log(`[envio ${this.userId}] console do WhatsApp Web:\n  ` + (this.consoleErrors || []).join('\n  '));
    }
    // 463: o WhatsApp bloqueou o número de iniciar conversas novas (restrição temporária da conta).
    // Erro de pré-checagem: o contato continua na fila e o envio automático para.
    if (r?.code === 463) {
      throw Object.assign(precheckError('O WhatsApp está impedindo este número de iniciar conversas novas (restrição temporária, código 463)'), { code: 'restricted' });
    }
    if (r?.result && r.result !== 'OK') {
      throw new Error(`O WhatsApp recusou a mensagem (${result}). Se continuar com outros contatos, o número pode estar restrito pelo WhatsApp`);
    }
    if (r?.result !== 'OK' && !(r?.ack >= 1)) throw new Error(`A mensagem não saiu do celular (ficou no reloginho, ack=${r?.ack})`);
  }

  async sendTextWithWpp(chatId, text) {
    const r = await this.page.evaluate(async ({ chatId, text }) => {
      const s = await WPP.chat.sendTextMessage(chatId, text, { createChat: true, waitForAck: true });
      const res = s?.sendMsgResult;
      return { ack: s?.ack, result: res?.messageSendResult ?? (typeof res === 'string' ? res : null), server: chatId.split('@')[1], code: res?.ackErrorCode,
        detail: (() => { try { return JSON.stringify(res); } catch { return String(res); } })()?.slice(0, 600) };
    }, { chatId, text });
    this.checkSent(r, 'texto');
  }

  // Envia foto, vídeo, áudio ou documento. O arquivo vai do disco para a página por uma URL interceptada
  // pelo Playwright (sem converter vídeos grandes em base64 dentro do navegador).
  async sendFileWithWpp(chatId, file) {
    const url = `https://zapfuse-media.invalid/${crypto.randomBytes(12).toString('hex')}`;
    await this.page.route(url, (route) => route.fulfill({ path: file.path, contentType: file.mime, headers: { 'Access-Control-Allow-Origin': '*' } }));
    try {
      const r = await this.page.evaluate(async ({ chatId, url, kind, name, mime }) => {
        const blob = await (await fetch(url)).blob();
        const content = new File([blob], name, { type: mime });
        const s = await WPP.chat.sendFileMessage(chatId, content, { type: kind, createChat: true, filename: name, mimetype: mime, waitForAck: true });
        const res = s?.sendMsgResult;
        return { ack: s?.ack, result: res?.messageSendResult ?? (typeof res === 'string' ? res : null), server: chatId.split('@')[1], code: res?.ackErrorCode,
          detail: (() => { try { return JSON.stringify(res); } catch { return String(res); } })()?.slice(0, 600) };
      }, { chatId, url, kind: file.kind, name: file.name, mime: file.mime });
      this.checkSent(r, file.kind);
    } finally {
      await this.page.unroute(url).catch(() => {});
    }
  }

  // Escuta mensagens recebidas em conversas individuais e avisa o servidor (telefone + texto curto).
  async listen() {
    if (this.listening || this.busy || Date.now() < (this.listenRetryAt || 0)) return;
    this.listening = true;
    try {
      await this.ensureWppInjected();
      await this.page.evaluate(() => {
        if (window.__zfListening) return;
        window.__zfListening = true;
        WPP.on('chat.new_message', async (msg) => {
          try {
            if (msg?.id?.fromMe || msg?.isGroupMsg || msg?.isStatusV3 || msg?.isNewsletterMsg) return;
            const from = msg.from?._serialized || String(msg.from || '');
            if (!/@(c\.us|lid)$/.test(from)) return;
            let pn = from.endsWith('@c.us') ? from : null;
            if (!pn) {
              const e = await WPP.contact.getPnLidEntry(from).catch(() => null);
              pn = e?.phoneNumber?._serialized || null;
            }
            const phone = pn?.match(/^(\d{7,15})/)?.[1];
            if (phone) window.__zfIncoming({ phone, type: msg.type, body: String(msg.body && msg.type === 'chat' ? msg.body : msg.caption || '').slice(0, 300) });
          } catch {}
        });
      });
    } catch {
      this.listening = false;
      this.listenRetryAt = Date.now() + 60000; // WhatsApp ainda sincronizando: tenta de novo em 1 min
    }
  }

  // Quais destes telefones já têm conversa aberta no WhatsApp (contatos "quentes"). Só dados locais.
  async chatsWith(phones) {
    if (this.state !== 'ready' || !this.page || this.busy || !phones.length) return [];
    await this.ensureWppInjected();
    return this.page.evaluate(async (phones) => {
      const out = [];
      for (const p of phones) {
        const e = await WPP.contact.getPnLidEntry(p + '@c.us').catch(() => null);
        const ids = [p + '@c.us', e?.lid?._serialized].filter(Boolean);
        if (ids.some((id) => { try { return !!WPP.chat.get(id); } catch { return false; } })) out.push(p);
      }
      return out;
    }, phones).catch(() => []);
  }

  async ensureWppInjected() {
    const ready = await this.page.evaluate(() => !!window.WPP?.isReady).catch(() => false);
    if (!ready) {
      await this.page.addScriptTag({ path: WAJS_PATH });
      await this.page.waitForFunction(() => !!window.WPP?.isReady, null, { timeout: 45000 });
    }
  }

  async listGroups() {
    if (this.state !== 'ready' || !this.page) throw precheckError('WhatsApp não está conectado');
    if (this.busy) throw precheckError('O WhatsApp está ocupado com um envio. Tente em alguns segundos');
    await this.ensureWppInjected();
    const r = await this.page.evaluate(async () => {
      const value = (wid) => wid?._serialized || wid?.id?._serialized || (typeof wid === 'string' ? wid : null);
      const size = (g) => {
        const p = g.groupMetadata?.participants;
        return (p?.getModelsArray?.() || p?._models || p || []).length || 0;
      };
      const errors = [];
      // Dois caminhos: a lista de grupos do WPP e, se falhar ou vier vazia, as conversas de grupo.
      let groups = [];
      try { groups = ((await WPP.group.getAllGroups()) || []).filter(Boolean); } catch (e) { errors.push('getAllGroups: ' + e.message); }
      if (!groups.length) {
        try { groups = ((await WPP.chat.list({ onlyGroups: true })) || []).filter(Boolean); } catch (e) { errors.push('chat.list: ' + e.message); }
      }
      const list = groups.map((g) => ({
        id: value(g.id),
        name: g.formattedTitle || g.name || g.contact?.name || g.groupMetadata?.subject || 'Grupo sem nome',
        size: size(g),
      })).filter((g) => g.id?.endsWith('@g.us')).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
      return { list, errors };
    });
    if (r.errors.length) console.error(`[grupos ${this.userId}]`, r.errors.join(' | ').replace(/d{6,}/g, '<num>'));
    if (!r.list.length && r.errors.length) throw new Error('Não consegui ler os grupos do WhatsApp: ' + r.errors[0]);
    return r.list;
  }

  getExtraction() {
    return this.extraction || null;
  }

  // Roda em segundo plano (a página acompanha por getExtraction): com milhares de contatos a extração
  // passaria do tempo limite do proxy se fosse feita dentro de uma única requisição.
  startExtraction({ source = 'chats', groupIds = [] } = {}, onDone) {
    if (this.state !== 'ready' || !this.page) throw precheckError('WhatsApp não está conectado');
    if (this.busy) throw precheckError('Já existe uma operação em andamento, aguarde');
    if (!['chats', 'contacts', 'groups'].includes(source)) throw precheckError('Fonte de extração inválida');
    groupIds = Array.isArray(groupIds) ? [...new Set(groupIds.map(String))] : [];
    if (source === 'groups' && !groupIds.length) throw precheckError('Selecione pelo menos um grupo');
    if (source === 'groups' && groupIds.length > 50) throw precheckError('Selecione no máximo 50 grupos por vez');
    this.busy = true;
    const job = { state: 'running', source, done: 0, total: 0, startedAt: Date.now() };
    this.extraction = job;
    const progress = setInterval(async () => {
      const p = await this.page?.evaluate(() => window.__zfProgress).catch(() => null);
      if (p) Object.assign(job, p);
    }, 1000);
    (async () => {
      try {
        const result = await this.extractWithWpp(source, groupIds);
        job.result = { ...result, ...(await onDone(result.contacts)) };
        job.state = 'done';
      } catch (err) {
        job.state = 'error';
        job.error = `Falha ao ler os contatos do WhatsApp: ${cleanError(err)}`;
        console.error('[extração]', job.error);
      } finally {
        clearInterval(progress);
        this.busy = false;
        this.lastSeen = Date.now();
      }
    })();
    return job;
  }

  async extractWithWpp(source, groupIds) {
    await this.ensureWppInjected();
    return this.page.evaluate(async ({ source, groupIds }) => {
      const widValue = (v) => v?._serialized || v?.id?._serialized || (typeof v === 'string' ? v : null);
      const digitsFromWid = (v) => (widValue(v) || '').match(/^(\d{7,15})(?::\d+)?@(?:c\.us|s\.whatsapp\.net)$/)?.[1] || null;
      // Celular brasileiro antigo sem o 9 (55 + DDD + 8 dígitos começando em 6-9): põe o 9, igual à lista.
      const normalize = (phone) => (/^55\d{2}[6-9]\d{7}$/.test(phone) ? phone.slice(0, 4) + '9' + phone.slice(4) : phone);
      const cleanName = (...values) => {
        for (const v of values) {
          const name = String(v || '').replace(/[‎‏‪-‮]/g, '').replace(/\s+/g, ' ').trim();
          if (name && name.length <= 80 && /\p{L}/u.test(name) && !/^[~+]?[\d\s().-]+$/.test(name)) return name;
        }
        return null;
      };
      const me = digitsFromWid(WPP.conn.getMyUserId?.());
      window.__zfProgress = { done: 0, total: 0 };

      // Junta os modelos a examinar: [modelo, origem]
      const items = [];
      if (source === 'contacts') {
        for (const c of (await WPP.contact.list({ onlyMyContacts: true })) || []) items.push([c, 'agenda']);
      } else if (source === 'chats') {
        for (const chat of (await WPP.chat.list({ onlyUsers: true })) || []) items.push([chat.contact || chat, 'conversa']);
      } else {
        const groups = new Map(((await WPP.group.getAllGroups()) || []).filter(Boolean).map((g) => [widValue(g.id), g]));
        for (const id of groupIds) {
          const g = groups.get(id);
          const participants = await WPP.group.getParticipants(id).catch(() => []);
          for (const p of participants || []) items.push([p.contact || p, g?.formattedTitle || g?.name || 'grupo']);
        }
      }
      window.__zfProgress.total = items.length;

      const resolveOne = async ([model, origin]) => {
        const id = widValue(model?.id || model);
        if (!id || /@(g\.us|broadcast|newsletter)$/.test(id)) return null;
        // Caminho rápido: o id já é o telefone. Só consulta o mapa LID↔telefone (dados locais) quando precisa.
        let phone = digitsFromWid(id) || digitsFromWid(model?.phoneNumber);
        let info = {};
        if (!phone || !model?.name) {
          const entry = await WPP.contact.getPnLidEntry(id).catch(() => null);
          phone = phone || digitsFromWid(entry?.phoneNumber);
          info = entry?.contact || {};
        }
        if (!phone) return { unresolved: true };
        return {
          phone: normalize(phone),
          // Nome salvo na agenda primeiro; depois o nome que a pessoa usa no WhatsApp.
          name: cleanName(model?.name, info.name, model?.shortName, info.shortName, model?.pushname, info.pushname, model?.verifiedName, info.verifiedName),
          source: origin,
        };
      };

      const out = [];
      for (let i = 0; i < items.length; i += 40) {
        out.push(...await Promise.all(items.slice(i, i + 40).map((it) => resolveOne(it).catch(() => ({ unresolved: true })))));
        window.__zfProgress.done = Math.min(i + 40, items.length);
      }

      const byPhone = new Map();
      for (const c of out) {
        if (!c || c.unresolved || c.phone === normalize(me || '')) continue;
        const cur = byPhone.get(c.phone);
        if (!cur || (!cur.name && c.name)) byPhone.set(c.phone, c);
      }
      const contacts = [...byPhone.values()].sort((a, b) => (a.name || '~').localeCompare(b.name || '~', 'pt-BR'));
      return { contacts, examined: items.length, unresolved: out.filter((c) => c?.unresolved).length };
    }, { source, groupIds });
  }

  // Texto e imagem vão em duas mensagens separadas, na ordem escolhida (padrão: texto primeiro).
  // chatId: envio direto para um grupo (…@g.us); senão resolve o telefone.
  // files: [{ path, kind: image|video|audio|document, mime, name }] — mídias extras, na ordem dada.
  async sendMessage({ phone, chatId: directChatId, template, listName, imagePath, imageFirst = false, files = [] }) {
    if (this.state !== 'ready' || !this.page) throw precheckError('WhatsApp não está conectado');
    if (this.busy) throw precheckError('Já existe um envio em andamento, aguarde');
    if (imagePath) {
      const ext = path.extname(imagePath).toLowerCase();
      files = [{ path: imagePath, kind: 'image', mime: MIME[ext] || 'image/jpeg', name: path.basename(imagePath) }, ...files];
    }
    if (!String(template || '').trim() && !files.length) throw precheckError('Configure a mensagem e/ou a mídia antes de enviar');
    this.busy = true;
    this.lastSeen = Date.now();
    try {
      const chatId = directChatId || (await this.resolveWhatsAppNumber(phone));
      if (!chatId) throw Object.assign(new Error('Número inválido ou sem WhatsApp'), { code: 'no_whatsapp' });
      const text = renderText(template, listName);
      const fileSteps = files.map((f) => ({ run: () => this.sendFileWithWpp(chatId, f), size: fs.statSync(f.path).size }));
      const textStep = text ? [{ run: () => this.sendTextWithWpp(chatId, text), size: 0 }] : [];
      const steps = imageFirst ? [...fileSteps, ...textStep] : [...textStep, ...fileSteps];
      for (const step of steps) {
        // Sem confirmação do servidor no prazo, desiste em vez de travar a fila. Vídeo grande ganha mais tempo.
        const limit = Math.min(600000, 90000 + Math.round(step.size / 1048576) * 4000);
        let timer;
        await Promise.race([step.run(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Tempo esgotado aguardando o WhatsApp confirmar o envio')), limit); })])
          .finally(() => clearTimeout(timer));
        await sleep(800);
      }
      return { text };
    } catch (err) {
      throw err.precheck ? err : Object.assign(new Error(cleanError(err)), { code: err.code });
    } finally {
      this.busy = false;
      this.lastSeen = Date.now();
    }
  }
}

// ---- Gerenciador: um cliente por usuário, com limite de navegadores abertos ----
const clients = new Map();

function get(userId) {
  let c = clients.get(userId);
  if (!c) {
    c = new WhatsAppClient(userId);
    clients.set(userId, c);
  }
  return c;
}

// Garante o navegador do usuário aberto. No limite, fecha o de quem está ocioso há mais tempo;
// se todos estiverem em uso, o usuário fica em espera ('waiting') e entra quando abrir vaga.
// Em estado de erro só reabre com force (botão "Reconectar"), para não ficar em loop.
const EVICT_AFTER_MS = 2 * 60 * 1000;

async function ensureStarted(userId, { force = false } = {}) {
  const c = get(userId);
  c.lastSeen = Date.now();
  if (c.running) return c;
  if (c.state === 'error' && !force) return c;
  const running = [...clients.values()].filter((x) => x.running);
  if (running.length >= MAX_BROWSERS) {
    const now = Date.now();
    const victim = running
      .filter((x) => !x.busy && now - x.lastSeen > EVICT_AFTER_MS)
      .sort((a, b) => a.lastSeen - b.lastSeen)[0];
    if (!victim) {
      c.state = 'waiting';
      c.lastError = 'Servidor no limite de conexões simultâneas. Você entra automaticamente quando abrir uma vaga.';
      return c;
    }
    await victim.stop();
  }
  c.lastError = null;
  c.start(); // em segundo plano; o status é acompanhado pela página
  return c;
}

// Fecha navegadores de quem não abre a página há IDLE_MS (a sessão do WhatsApp continua salva).
setInterval(() => {
  const now = Date.now();
  for (const c of clients.values()) {
    if (c.running && !c.busy && now - c.lastSeen > IDLE_MS) c.stop();
  }
}, 60 * 1000).unref();

async function stopAll() {
  await Promise.all([...clients.values()].map((c) => c.stop()));
}

function stats() {
  const all = [...clients.values()];
  return { running: all.filter((c) => c.running).length, max: MAX_BROWSERS };
}

module.exports = { get, ensureStarted, stopAll, stats };
