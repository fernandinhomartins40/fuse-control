const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');
const { chromium } = require('playwright');
const { DATA_DIR } = require('./db');
const { renderText } = require('./template');

const WAJS_PATH = require.resolve('@wppconnect/wa-js');

const SESSIONS_DIR = path.join(DATA_DIR, 'wa-sessions');
const HEADLESS = process.env.HEADLESS !== 'false';
// Máximo de navegadores abertos ao mesmo tempo (cada WhatsApp Web usa ~300-400 MB de RAM).
const MAX_BROWSERS = Number(process.env.MAX_BROWSERS) || 4;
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
  }

  getStatus() {
    return { state: this.state, qr: this.state === 'qr' ? this.qrDataUrl : null, error: this.lastError, busy: this.busy };
  }

  get running() {
    return !!this.context || this.state === 'starting';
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
      this.context.on('close', () => {
        this.context = null;
        this.page = null;
        if (this.state !== 'error') this.state = 'stopped';
        clearInterval(this.pollTimer);
      });
      this.page = this.context.pages()[0] || (await this.context.newPage());
      await this.page.goto('https://web.whatsapp.com/', { waitUntil: 'domcontentloaded', timeout: 60000 });
      this.state = 'loading';
      this.pollTimer = setInterval(() => this.poll().catch(() => {}), 2000);
      this.poll().catch(() => {});
    } catch (err) {
      this.lastError = cleanError(err);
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

  async restart() {
    await this.stop();
    this.state = 'stopped';
    await this.start();
  }

  async logout() {
    await this.stop();
    fs.rmSync(this.sessionDir, { recursive: true, force: true });
    this.qrDataUrl = null;
    this.lastQrRef = null;
    this.state = 'stopped';
    await this.start();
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
      return {
        logged,
        ref: refEl ? refEl.getAttribute('data-ref') : null,
        hasCanvas: !!document.querySelector('canvas'),
      };
    }, LOGGED_SEL);

    if (info.logged) {
      this.state = 'ready';
      this.qrDataUrl = null;
      this.lastError = null;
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
      return result.wid._serialized || result.wid.toString?.() || null;
    }, phone);
  }

  async sendTextWithWpp(chatId, text) {
    await this.page.evaluate(async ({ chatId, text }) => {
      await WPP.chat.sendTextMessage(chatId, text, { createChat: true, waitForAck: true });
    }, { chatId, text });
  }

  async sendImageWithWpp(chatId, imagePath) {
    const ext = path.extname(imagePath).toLowerCase();
    const payload = {
      chatId,
      dataUrl: `data:${MIME[ext] || 'image/jpeg'};base64,${fs.readFileSync(imagePath).toString('base64')}`,
      filename: path.basename(imagePath),
      mimetype: MIME[ext] || 'image/jpeg',
    };
    await this.page.evaluate(async ({ chatId, dataUrl, filename, mimetype }) => {
      await WPP.chat.sendFileMessage(chatId, dataUrl, {
        type: 'image',
        createChat: true,
        filename,
        mimetype,
        waitForAck: true,
      });
    }, payload);
  }

  async ensureWppInjected() {
    const ready = await this.page.evaluate(() => !!window.WPP?.isReady).catch(() => false);
    if (!ready) {
      await this.page.addScriptTag({ path: WAJS_PATH });
      await this.page.waitForFunction(() => !!window.WPP?.isReady, null, { timeout: 45000 });
    }
  }

  async listGroupsWithWpp() {
    await this.ensureWppInjected();
    return this.page.evaluate(async () => {
      const groups = await WPP.group.getAllGroups();
      const value = (wid) => wid?._serialized || wid?.id?._serialized || (typeof wid === 'string' ? wid : null);
      return (groups || []).filter(Boolean).map((group) => ({
        id: value(group.id),
        name: group.formattedTitle || group.name || group.contact?.name || group.contact?.pushname || 'Grupo sem nome',
      })).filter((group) => group.id?.endsWith('@g.us'));
    });
  }

  async extractWithWpp(source, groupIds) {
    await this.ensureWppInjected();
    return this.page.evaluate(async ({ source, groupIds }) => {
      const widValue = (value) => value?._serialized || value?.id?._serialized || (typeof value === 'string' ? value : null);
      const digitsFromWid = (value) => {
        const wid = widValue(value) || '';
        const match = wid.match(/^(\d{7,15})(?::\d+)?@(?:c\.us|s\.whatsapp\.net)$/);
        return match ? match[1] : null;
      };
      const cleanName = (...values) => {
        for (const value of values) {
          const name = String(value || '').replace(/\s+/g, ' ').trim();
          if (name && name.length <= 120 && !/^\+?[\d\s().-]+$/.test(name)) {
            return name.split(' ')[0].replace(/^[^\p{L}]+|[^\p{L}'’-]+$/gu, '') || null;
          }
        }
        return null;
      };
      const isUserWid = (model) => {
        const id = widValue(model?.id || model) || '';
        return /@(?:c\.us|s\.whatsapp\.net|lid)$/.test(id) && !id.endsWith('@g.us');
      };
      const resolveContact = async (model, sourceName) => {
        const id = widValue(model?.id || model);
        let entry = null;
        if (id) entry = await WPP.contact.getPnLidEntry(id).catch(() => null);
        const phone = digitsFromWid(entry?.phoneNumber) || digitsFromWid(model?.phoneNumber) || digitsFromWid(id);
        const info = entry?.contact || {};
        return {
          phone,
          name: cleanName(model?.name, model?.formattedName, model?.pushname, model?.shortName,
            info.name, info.verifiedName, info.pushname, info.shortName),
          source: sourceName,
          unresolved: !phone,
        };
      };

      const resolved = [];
      if (source === 'contacts') {
        const contacts = await WPP.contact.list({ onlyMyContacts: true });
        for (const contact of (contacts || []).filter(isUserWid)) {
          resolved.push(await resolveContact(contact, 'contato salvo'));
        }
      } else if (source === 'chats') {
        const chats = await WPP.chat.list({ onlyUsers: true });
        for (const chat of (chats || []).filter((item) => isUserWid(item.contact || item))) {
          resolved.push(await resolveContact(chat.contact || chat, 'conversa'));
        }
      } else {
        const groups = await WPP.group.getAllGroups();
        const groupsById = new Map((groups || []).filter(Boolean).map((group) => [widValue(group.id), group]));
        for (const groupId of groupIds) {
          const group = groupsById.get(groupId);
          const groupName = group?.formattedTitle || group?.name || 'grupo selecionado';
          const participants = await WPP.group.getParticipants(groupId);
          for (const participant of participants || []) {
            resolved.push(await resolveContact(participant.contact || participant, groupName));
          }
        }
      }

      const contacts = resolved.filter((item) => item.phone).map(({ unresolved, ...item }) => item);
      return { contacts, unresolved: resolved.filter((item) => item.unresolved).length, examined: resolved.length };
    }, { source, groupIds });
  }

  // Texto e imagem vão em duas mensagens separadas, na ordem escolhida (padrão: texto primeiro).
  async sendMessage({ phone, template, listName, imagePath, imageFirst = false }) {
    if (this.state !== 'ready' || !this.page) throw precheckError('WhatsApp não está conectado');
    if (this.busy) throw precheckError('Já existe um envio em andamento, aguarde');
    if (!String(template || '').trim() && !imagePath) throw precheckError('Configure a mensagem e/ou a imagem antes de enviar');
    this.busy = true;
    this.lastSeen = Date.now();
    try {
      const chatId = await this.resolveWhatsAppNumber(phone);
      if (!chatId) throw new Error('Número inválido ou sem WhatsApp');
      const text = renderText(template, listName);
      const steps = [];
      if (text) steps.push(() => this.sendTextWithWpp(chatId, text));
      if (imagePath) steps.push(() => this.sendImageWithWpp(chatId, imagePath));
      if (imageFirst) steps.reverse();
      for (const step of steps) {
        // Sem confirmação do servidor em 90s, desiste em vez de travar a fila em "envio em andamento".
        let timer;
        await Promise.race([step(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Tempo esgotado aguardando o WhatsApp confirmar o envio')), 90000); })])
          .finally(() => clearTimeout(timer));
        await sleep(800);
      }
      return { text };
    } catch (err) {
      throw new Error(cleanError(err));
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
