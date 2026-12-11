// Tela do assistente: conversa e o que ele observou.
const assistant = require('../assistant');
const pulse = require('../pulse');
const { rich, observations } = require('../dashboard');

const IDEAS = ['O que devo resolver primeiro hoje?', 'Qual startup está crescendo mais?', 'Onde estou gastando mais do que ganho?', 'Como foi a semana?'];

module.exports = (app, ctx) => {
  const { db, views, requireLogin, form, loadState, audit } = ctx;
  const { esc, icon, ago } = views;

  app.get('/assistente', requireLogin, (req, res) => {
    const state = loadState();
    const on = assistant.hasKey();
    const msgs = assistant.history(db);
    const waiting = assistant.isBusy('chat');
    const last = assistant.lastAnalysis(db);
    const seen = assistant.observe(state, pulse.read(db, state.apps, state.now));
    const ask = `<form class="ask-bar" method="post" action="/assistente"><label class="vh" for="q">Sua pergunta</label><input id="q" name="q" maxlength="1500" autocomplete="off" placeholder="Pergunte sobre suas startups" required${waiting ? ' disabled' : ' autofocus'}><button${waiting ? ' disabled' : ''}>${icon('arrow-up')}<span class="vh">Enviar</span></button></form>`;
    const talk = msgs.map((m) => (m.role === 'user' ? `<div class="msg me">${esc(m.text)}</div>` : m.role === 'erro' ? `<div class="msg err" role="alert">${esc(m.text)}</div>` : `<div class="msg ai">${rich(m.text)}</div>`)).join('');
    const body = !on ? `<div class="card empty"><span class="sign">${icon('sparkles')}</span><h3>Falta ligar a conversa</h3><p>Os avisos ao lado já funcionam sozinhos. Para conversar, o assistente usa a IA da sua própria Fusai: basta colar uma chave.</p><a class="btn" href="/chaves#FUSAI_API_KEY">Ligar o assistente</a></div>`
      : `<div class="talk"><div>${talk || `<div class="talk-start"><span class="sign">${icon('sparkles')}</span><h2>O que você quer saber?</h2><div class="chips">${IDEAS.map((q) => `<form method="post" action="/assistente"><input type="hidden" name="q" value="${q}"><button class="ghost small">${q}</button></form>`).join('')}</div></div>`}${waiting ? `<div class="msg ai thinking" role="status">Olhando seus números<i></i><i></i><i></i></div>` : ''}</div></div>${ask}`;
    res.send(views.page('Assistente, Fuse Control', `${views.header('/assistente')}<main id="fim">
<div class="head"><div><h1>Assistente</h1><p>Acompanha todas as suas startups e clientes e responde sobre elas.</p></div>${msgs.length ? `<form method="post" action="/assistente/limpar"><button class="ghost small">${icon('trash-2')}Apagar conversa</button></form>` : ''}</div>
<div class="cols chat-cols"><section class="chat">${body}</section>
<aside><div class="card"><div class="row"><h2>O que observei</h2>${on ? `<form method="post" action="/assistente/analisar"><button class="ghost small"${assistant.isBusy('analise') ? ' disabled' : ''}>${assistant.isBusy('analise') ? 'Analisando' : 'Analisar agora'}</button></form>` : ''}</div>
${last ? `<div>${rich(last.text)}<p class="muted" style="margin-top:8px">Análise da IA feita há ${ago(Math.max(0, state.now - last.at))}.</p></div>` : ''}
<ul class="seen">${observations(seen) || '<li>Nada fora do normal.</li>'}</ul></div></aside></div></main>`, { poll: waiting || assistant.isBusy('analise') ? 3 : 0 }));
  });

  app.post('/assistente', requireLogin, form, (req, res) => {
    const q = String(req.body.q || '').trim().slice(0, 1500);
    if (!assistant.hasKey()) return res.redirect(303, '/chaves#FUSAI_API_KEY');
    if (q && !assistant.isBusy('chat')) {
      assistant.save(db, 'user', q);
      assistant.answer(db, loadState()).catch((e) => console.error('assistente:', e.message));
    }
    res.redirect(303, '/assistente');
  });

  app.post('/assistente/analisar', requireLogin, (req, res) => {
    if (assistant.hasKey()) assistant.analyze(db, loadState()).catch((e) => assistant.save(db, 'erro', e.message));
    res.redirect(303, '/assistente');
  });

  app.post('/assistente/limpar', requireLogin, (req, res) => {
    db.prepare("DELETE FROM assistant WHERE role != 'analise'").run();
    audit({ action: 'assistente.limpar' });
    res.redirect(303, '/assistente');
  });
};
