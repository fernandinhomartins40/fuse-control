// Fuseco por voz: com a voz ligada, ouve "Fuseco", manda o pedido ao painel e fala a resposta.
// Reconhecimento e voz são do próprio navegador (Chrome/Edge). Sem suporte, o botão nem aparece.
(() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR || !window.speechSynthesis) return;
  const KEY = 'fuseco-voz';
  // O reconhecimento escreve o nome de vários jeitos.
  const WAKE = /\b(fuseco|fuse co|fusecu|fuzeco|fusico|fúsico|fuseko|fusco)\b[,.!?\s]*/i;
  const root = document.documentElement;
  let rec = null;
  let on = localStorage.getItem(KEY) === '1';
  let awakeUntil = 0;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = location.pathname === '/assistente' ? 'fuseco aqui' : 'fuseco';
  btn.innerHTML = '<i aria-hidden="true"></i><span></span>';
  const bubble = document.createElement('p');
  bubble.className = 'fuseco-fala';
  bubble.setAttribute('role', 'status');
  bubble.hidden = true;
  document.body.append(bubble, btn);

  const show = (s, label) => {
    btn.dataset.s = s;
    btn.setAttribute('aria-label', `Fuseco: ${label}`);
    btn.querySelector('span').textContent = label;
  };
  let hideTimer;
  const write = (text) => {
    bubble.textContent = text;
    bubble.hidden = false;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { bubble.hidden = true; }, Math.max(8000, text.length * 70));
  };
  const voice = () => {
    const pt = speechSynthesis.getVoices().filter((v) => /^pt(-|_)BR/i.test(v.lang));
    return pt.find((v) => /google|francisca|antonio|thalita/i.test(v.name)) || pt[0] || null;
  };

  function stop() {
    if (!rec) return;
    rec.onend = null;
    try { rec.abort(); } catch { /* já parado */ }
    rec = null;
  }
  // Fala sem ouvir a si mesmo; sem permissão de som, a resposta fica escrita no balão.
  const say = (text) => new Promise((done) => {
    stop();
    write(text);
    const u = new SpeechSynthesisUtterance(text.slice(0, 1500));
    u.lang = 'pt-BR';
    u.voice = voice();
    u.rate = 1.05;
    u.onend = done;
    u.onerror = done;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  });

  async function ask(q) {
    root.dataset.fuseco = 'ocupado';
    show('pensando', 'Pensando');
    write(`Você: ${q}`);
    try {
      const r = await fetch('/assistente/voz', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q }) });
      if (!r.ok || !r.headers.get('content-type')?.includes('json')) throw new Error();
      const j = await r.json();
      await say(j.pending ? `${j.text} Posso fazer? Diga "pode".` : j.text);
      if (j.pending) awakeUntil = Date.now() + 20_000;
    } catch {
      await say('Perdi a conexão com o painel. Tente de novo.');
    }
    delete root.dataset.fuseco;
    if (location.pathname === '/assistente') return location.reload();
    listen();
  }

  function heard(text) {
    const m = text.match(WAKE);
    if (m) {
      const rest = text.slice(m.index + m[0].length).trim();
      if (rest.length > 2) return ask(rest);
      awakeUntil = Date.now() + 8000;
      show('atento', 'Pode falar');
      return;
    }
    if (Date.now() < awakeUntil) {
      awakeUntil = 0;
      ask(text);
    }
  }

  function listen() {
    if (!on || rec) return;
    rec = new SR();
    rec.lang = 'pt-BR';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (e) => {
      const r = e.results[e.results.length - 1];
      if (r.isFinal) heard(r[0].transcript.trim());
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        on = false;
        localStorage.removeItem(KEY);
        show('off', 'Microfone bloqueado');
      }
    };
    // O navegador encerra a escuta de tempos em tempos: recomeça sozinho.
    rec.onend = () => {
      rec = null;
      if (on && root.dataset.fuseco !== 'ocupado') setTimeout(listen, 300);
    };
    try {
      rec.start();
      show('ouvindo', 'Ouvindo "Fuseco"');
    } catch { rec = null; }
  }

  btn.addEventListener('click', async () => {
    on = !on;
    if (!on) {
      localStorage.removeItem(KEY);
      stop();
      speechSynthesis.cancel();
      bubble.hidden = true;
      return show('off', 'Ligar a voz');
    }
    localStorage.setItem(KEY, '1');
    show('pensando', 'Ligando');
    let text = 'Às suas ordens.';
    try { text = `${(await (await fetch('/assistente/resumo')).json()).text} Quando precisar, diga Fuseco.`; } catch { /* fala só o básico */ }
    await say(text);
    listen();
  });

  show('off', 'Ligar a voz');
  speechSynthesis.getVoices(); // carrega a lista de vozes
  listen();
})();
