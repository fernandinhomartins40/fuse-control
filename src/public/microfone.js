// Ditado: fala vira texto pelo reconhecimento de voz do próprio celular; o texto entra no campo para conferir antes de enviar.
// window.fuseMicrofone(botao, campo, mudou) liga o botão e devolve calar(), para chamar ao enviar ou sair da tela.
window.fuseMicrofone = (botao, campo, mudou = () => {}) => {
  const Voz = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null, base = '', ouviu = 0;
  const marcar = (on) => { botao.setAttribute('aria-pressed', String(on)); botao.setAttribute('aria-label', on ? 'Parar de ouvir' : 'Falar'); };
  const parar = () => { const r = rec; rec = null; marcar(false); if (r) r.stop(); };
  const ERROS = { 'not-allowed': 'O microfone está bloqueado para este site. Libere nas permissões do site, no navegador, e toque de novo.', 'service-not-allowed': 'O ditado está desligado neste aparelho. Ligue nos ajustes do celular ou use o microfone do teclado.', 'audio-capture': 'Não achei o microfone deste aparelho.', network: 'O ditado precisa de internet. Tente de novo.', 'language-not-supported': 'Este navegador não entende português. Use o microfone do teclado.' };
  function ouvir() {
    const r = rec = new Voz();
    r.lang = 'pt-BR'; r.interimResults = true; r.continuous = false; // contínuo repete palavras no Android: religa a cada frase
    base = campo.value;
    let falha = '';
    r.onresult = (e) => {
      if (r.solto) return;
      ouviu = Date.now();
      const t = [...e.results].map((x) => x[0].transcript).join('').trim();
      campo.value = base + (base && !/\s$/.test(base) && t ? ' ' : '') + t; mudou();
    };
    r.onerror = (e) => { falha = e.error; };
    r.onend = () => {
      if (rec !== r) return;
      if (ERROS[falha]) { parar(); alert(ERROS[falha]); } else if (Date.now() - ouviu > 30000 || document.hidden) parar(); else ouvir();
    };
    try { r.start(); } catch { parar(); }
  }
  botao.addEventListener('click', () => {
    if (rec) return parar();
    if (!Voz) { campo.focus(); return alert('Este navegador não tem ditado. Use o microfone do teclado do celular.'); }
    ouviu = Date.now(); marcar(true); ouvir();
  });
  marcar(false);
  // Ao enviar ou sair da tela, o que ainda chegar não pode voltar para o campo.
  return () => { if (rec) { rec.solto = true; parar(); } };
};
