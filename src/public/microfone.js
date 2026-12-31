// Ditado. Com o computador ligado (Codex) ou a chave do ditado (tela Chaves), grava a fala inteira e só para quando a pessoa toca: pausa não corta nada.
// Sem nenhum dos dois, usa o reconhecimento do navegador, que para a cada pausa e pode perder palavras.
// window.fuseMicrofone(botao, campo, mudou) liga o botão e devolve calar(), para chamar ao sair da tela (descarta).
// calar.terminar() espera o texto entrar no campo, para chamar antes de enviar; devolve false se não deu para transcrever.
(() => {
  const LIMITE = 10 * 60; // segundos: microfone esquecido ligado para e transcreve
  let servico = null;
  const temServico = () => (servico ||= fetch('/voz').then((r) => r.json()).then((r) => r.ligada === true).catch(() => false).then((v) => { if (!v) servico = null; return v; }));
  const BLOQUEADO = 'O microfone está bloqueado para este site. Libere nas permissões do site, no navegador, e toque de novo.';
  const no = (tag, classe) => { const e = document.createElement(tag); e.className = classe; return e; };

  window.fuseMicrofone = (botao, campo, mudou = () => {}) => {
    let atual = null; // o que está ouvindo: { terminar(), soltar() }
    let espera = null; // transcrição em andamento
    let guardado = null; // gravação que não deu para transcrever: tocar de novo tenta outra vez
    let geracao = 0; // muda ao descartar: o que chegar depois não entra no campo

    const faixa = no('div', 'mic-faixa'), rotulo = no('span', ''), nivel = no('i', '');
    faixa.setAttribute('role', 'status'); faixa.append(rotulo, nivel);
    const dizer = (t, som = null) => {
      if (!t) return faixa.remove();
      if (!faixa.isConnected) campo.before(faixa);
      if (rotulo.textContent !== t) rotulo.textContent = t;
      nivel.hidden = som === null; nivel.style.setProperty('--som', String(som || 0));
    };
    const marcar = (on) => { botao.setAttribute('aria-pressed', String(on)); botao.setAttribute('aria-label', on ? 'Parar de ouvir' : 'Falar'); };
    const escrever = (t) => { if (!t) return; campo.value += (campo.value && !/\s$/.test(campo.value) ? ' ' : '') + t; mudou(); };

    function transcrever(audio) {
      const g = geracao;
      guardado = null; dizer('Transcrevendo…');
      return espera = (async () => {
        let r;
        try {
          const x = await fetch('/voz', { method: 'POST', headers: { 'Content-Type': audio.type }, body: audio, signal: AbortSignal.timeout(130_000) });
          r = x.redirected ? { erro: 'Entre de novo no painel.' } : await x.json();
        } catch { r = { erro: 'A internet falhou.' }; }
        if (g !== geracao) return false;
        espera = null;
        if (!r.ok) { guardado = audio; dizer(`${r.erro || 'Não consegui transcrever.'} Sua fala está guardada: toque no microfone para tentar de novo.`); return false; }
        dizer(r.texto ? '' : 'Não ouvi nenhuma fala.'); escrever(r.texto);
        return true;
      })();
    }

    async function gravar() {
      const g = geracao;
      let fluxo = null, cancelado = false, pedidoFim = false;
      let pronto; const fim = new Promise((ok) => { pronto = ok; });
      const eu = atual = { terminar: () => { pedidoFim = true; return fim; }, soltar: () => { cancelado = true; pronto(false); } };
      marcar(true); dizer('Ligando o microfone…');
      const desistir = (t) => { if (atual === eu) atual = null; if (g === geracao) { marcar(false); dizer(t); } pronto(!t && !cancelado); };
      try { fluxo = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch (e) {
        return desistir(e.name === 'NotAllowedError' ? BLOQUEADO : e.name === 'NotFoundError' ? 'Não achei o microfone deste aparelho.' : 'Outro aplicativo está usando o microfone. Feche e toque de novo.');
      }
      const largar = () => fluxo.getTracks().forEach((t) => t.stop());
      if (cancelado || pedidoFim) { largar(); return desistir(''); }
      let rec; const partes = [];
      const tipo = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t));
      try { rec = new MediaRecorder(fluxo, { ...(tipo && { mimeType: tipo }), audioBitsPerSecond: 32000 }); rec.start(1000); } catch { largar(); return desistir('Não consegui gravar neste aparelho.'); }

      let medidor = null, dados = null;
      try { medidor = new AudioContext(); const a = medidor.createAnalyser(); a.fftSize = 1024; medidor.createMediaStreamSource(fluxo).connect(a); dados = { a, b: new Float32Array(a.fftSize) }; medidor.resume().catch(() => {}); } catch { /* sem medidor, grava igual */ }
      let trava = null; navigator.wakeLock?.request('screen').then((w) => { trava = w; if (rec.state === 'inactive') w.release(); }).catch(() => {});
      const inicio = Date.now(); let somEm = inicio;
      const relogio = setInterval(() => {
        const s = Math.floor((Date.now() - inicio) / 1000);
        let som = null;
        if (dados && medidor.state === 'running') {
          dados.a.getFloatTimeDomainData(dados.b);
          som = Math.min(1, Math.sqrt(dados.b.reduce((t, v) => t + v * v, 0) / dados.b.length) * 8);
          if (som > 0.03) somEm = Date.now();
        } else somEm = Date.now();
        dizer(`${Date.now() - somEm > 6000 ? 'Gravando, mas sem som' : 'Ouvindo'} ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, som);
        if (s >= LIMITE) parar();
      }, 120);
      const parar = () => { if (rec.state !== 'inactive') rec.stop(); };
      eu.terminar = () => { parar(); return fim; };
      eu.soltar = () => { cancelado = true; parar(); pronto(false); };
      // Ligação ou outro aplicativo tomou o microfone: aproveita o que já foi dito, em vez de fingir que ouve.
      const faixaSom = fluxo.getAudioTracks()[0];
      faixaSom.onended = parar;
      faixaSom.onmute = () => setTimeout(() => { if (faixaSom.muted) parar(); }, 1500);
      rec.ondataavailable = (e) => { if (e.data.size) partes.push(e.data); };
      rec.onstop = () => {
        clearInterval(relogio); largar(); medidor?.close().catch(() => {}); trava?.release().catch(() => {});
        if (atual === eu) atual = null;
        if (cancelado) return;
        marcar(false);
        const audio = new Blob(partes, { type: (rec.mimeType || tipo || 'audio/webm').split(';')[0] });
        if (!audio.size) { dizer('Não ouvi nenhuma fala.'); return pronto(true); }
        transcrever(audio).then(pronto);
      };
    }

    // ---- Reserva: reconhecimento do navegador ----
    const Voz = window.SpeechRecognition || window.webkitSpeechRecognition;
    const ERROS = { 'not-allowed': BLOQUEADO, 'service-not-allowed': 'O ditado está desligado neste aparelho. Ligue nos ajustes do celular ou use o microfone do teclado.', 'audio-capture': 'Não achei o microfone deste aparelho.', network: 'O ditado precisa de internet. Tente de novo.', 'language-not-supported': 'Este navegador não entende português. Use o microfone do teclado.' };
    function navegador() {
      if (!Voz) { campo.focus(); return alert('Este navegador não tem ditado. Use o microfone do teclado do celular.'); }
      let r = null, acabou = false, solto = false, ouviu = Date.now();
      let pronto; const fim = new Promise((ok) => { pronto = ok; });
      const encerrar = () => { if (atual === eu) atual = null; if (!solto) marcar(false); pronto(!solto); };
      const eu = atual = {
        terminar: () => { acabou = true; marcar(false); try { r.stop(); } catch { /* já parou */ } setTimeout(encerrar, 2000); return fim; },
        soltar: () => { acabou = solto = true; try { r.abort(); } catch { /* já parou */ } encerrar(); },
      };
      const ouvir = () => {
        r = new Voz(); r.lang = 'pt-BR'; r.interimResults = true; r.continuous = false; // contínuo repete palavras no Android: religa a cada frase
        const base = campo.value; let falha = '';
        r.onresult = (e) => {
          if (solto) return;
          ouviu = Date.now();
          const t = [...e.results].map((x) => x[0].transcript).join('').trim();
          campo.value = base + (base && !/\s$/.test(base) && t ? ' ' : '') + t; mudou();
        };
        r.onerror = (e) => { falha = e.error; };
        r.onend = () => {
          if (acabou) return encerrar();
          if (ERROS[falha]) { encerrar(); alert(ERROS[falha]); } else if (Date.now() - ouviu > 120_000 || document.hidden) encerrar(); else ouvir();
        };
        try { r.start(); } catch { encerrar(); }
      };
      marcar(true); ouvir();
    }

    let abrindo = false;
    botao.addEventListener('click', async () => {
      if (atual) return void atual.terminar();
      if (espera || abrindo) return;
      if (guardado) return void transcrever(guardado);
      const g = geracao;
      abrindo = true;
      const da = window.MediaRecorder && navigator.mediaDevices && await temServico();
      abrindo = false;
      if (g !== geracao) return;
      if (da) gravar(); else navegador();
    });
    marcar(false); temServico();

    const calar = () => { geracao++; const a = atual; atual = null; espera = guardado = null; a?.soltar(); marcar(false); dizer(''); };
    calar.terminar = async () => {
      if (await (atual ? atual.terminar() : espera || (guardado ? transcrever(guardado) : true))) return true;
      // Serviço fora do ar não pode prender o que foi digitado.
      if (!guardado || !campo.value.trim() || !confirm('Não consegui transcrever o que você falou.\n\nQuer enviar só o que está escrito? A gravação será descartada.')) return false;
      guardado = null; dizer('');
      return true;
    };
    return calar;
  };
})();
