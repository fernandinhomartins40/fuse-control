// Página Avisos: liga e desliga o aviso neste aparelho e escolhe o que toca.
(() => {
  const $ = (id) => document.getElementById(id);
  const estado = $('estado');
  const post = (url, corpo) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo || {}) }).then(async (r) => {
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.erro || 'Não deu certo. Recarregue a página e tente de novo.');
    return d;
  });
  const iphone = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const nome = () => (iphone ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Celular Android' : 'Computador');
  const bytes = (b64) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

  async function ver() {
    const pode = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    if (!pode) {
      estado.textContent = iphone ? 'No iPhone: toque em Compartilhar, depois em "Adicionar à Tela de Início". Abra o Fuse Control pelo ícone novo e volte aqui.' : 'Este navegador não recebe avisos. Abra o painel no Chrome.';
      return;
    }
    const reg = await navigator.serviceWorker.register('/sw.js');
    const sub = await reg.pushManager.getSubscription();
    if (sub && Notification.permission === 'granted') await post('/avisos/aparelho', { inscricao: sub.toJSON(), nome: nome() });
    const on = Boolean(sub) && Notification.permission === 'granted';
    estado.textContent = on ? 'Ligado. Este aparelho toca quando algo precisa de você.' : Notification.permission === 'denied' ? 'O navegador está bloqueando. Libere as notificações deste site nos ajustes do navegador e recarregue.' : 'Desligado neste aparelho.';
    $('ligar-btn').hidden = on || Notification.permission === 'denied';
    $('testar').hidden = $('desligar').hidden = !on;
  }
  const falha = (e) => { estado.textContent = e.message; };

  $('ligar-btn').onclick = async () => {
    const demora = setTimeout(() => { estado.textContent = 'Ainda ligando. Se não terminar em um minuto, feche e abra o painel e tente de novo.'; }, 15000);
    try {
      estado.textContent = 'Ligando…';
      if (await Notification.requestPermission() !== 'granted') return ver();
      const { chave } = await fetch('/avisos/chave').then((r) => r.json());
      const reg = await navigator.serviceWorker.ready;
      await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(chave) });
      await ver();
      estado.textContent = 'Ligado. Enviando um aviso de teste…';
      const d = await post('/avisos/testar');
      estado.textContent = d.ok ? 'Ligado. Um aviso de teste deve aparecer agora.' : 'Ligado, mas o teste não chegou. Toque em "Enviar um teste".';
    } catch (e) { falha(e); } finally { clearTimeout(demora); }
  };
  $('testar').onclick = () => post('/avisos/testar').then((d) => { estado.textContent = d.ok ? 'Teste enviado. Deve aparecer em alguns segundos.' : 'O teste não saiu. Desligue e ligue de novo.'; }).catch(falha);
  $('desligar').onclick = async () => {
    try {
      const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (sub) { await post('/avisos/aparelho/tirar', { endpoint: sub.endpoint }); await sub.unsubscribe(); }
      await ver();
    } catch (e) { falha(e); }
  };
  $('tipos').onchange = () => post('/avisos/tipos', { desligados: [...$('tipos').querySelectorAll('input:not(:checked)')].map((i) => i.value) }).catch(falha);
  ver().catch(falha);
})();
