// Tela do Fuseco: conversa (escrita ou por voz), propostas para confirmar e o que ele observou.
const express = require('express');
const assistant = require('../assistant');
const pulse = require('../pulse');
const { rich, observations } = require('../dashboard');
const { buildTools } = require('./mcp');

// Só um "sim" sozinho confirma: "pode me dizer quanto vendi?" é pergunta.
const YES = /^\s*(pode( (sim|fazer|mandar|enviar|ir))?|sim|confirm[oa]|manda( ver)?|execut[ae]|fa[çc]a|faz|ok|isso)([,\s]+(sim|pode|isso|por favor|fuseco))*[.!\s]*$/i;
const plain = (t) => t.replace(/\*\*/g, '').replace(/^\s*[-*•]\s+/gm, '').trim();

const IDEAS = ['O que devo resolver primeiro hoje?', 'Quem está esperando resposta?', 'Como estão as campanhas?', 'Tem cadastro para aprovar?', 'Como foi a semana?'];

module.exports = (app, ctx) => {
  const { db, views, requireLogin, form, loadState, audit } = ctx;
  const { esc, icon, ago } = views;
  const tools = { ...buildTools({ ...ctx, actor: 'Fuseco (você confirmou)' }), ...require('../acoes')(ctx).todas };

  app.get('/assistente', requireLogin, (req, res) => {
    const state = loadState();
    const on = assistant.hasKey();
    const msgs = assistant.history(db);
    const waiting = assistant.isBusy('chat');
    const last = assistant.lastAnalysis(db);
    const seen = assistant.observe(state, pulse.read(db, state.apps, state.now));
    const prop = assistant.pending(db);
    const proposal = prop && !waiting ? `<div class="card proposal" role="status"><p><b>Posso fazer?</b> ${esc(assistant.describe(prop))}</p><div class="chips"><form method="post" action="/assistente/confirmar"><input type="hidden" name="id" value="${prop.id}"><button class="small">Pode fazer</button></form><form method="post" action="/assistente/cancelar"><button class="small ghost">Não</button></form></div></div>` : '';
    const ask = `<form class="ask-bar" method="post" action="/assistente"><label class="vh" for="q">Sua pergunta</label><input id="q" name="q" maxlength="1500" autocomplete="off" placeholder="Pergunte sobre suas startups" required${waiting ? ' disabled' : ' autofocus'}><button${waiting ? ' disabled' : ''}>${icon('arrow-up')}<span class="vh">Enviar</span></button></form>`;
    const talk = msgs.map((m) => (m.role === 'user' ? `<div class="msg me">${esc(m.text)}</div>` : m.role === 'erro' ? `<div class="msg err" role="alert">${esc(m.text)}</div>` : `<div class="msg ai">${rich(m.text)}</div>`)).join('');
    const body = !on ? `<div class="card empty"><span class="sign">${icon('sparkles')}</span><h3>Falta ligar a conversa</h3><p>Os avisos ao lado já funcionam sozinhos. Para conversar, o Fuseco usa a IA da sua própria Fusai (DeepSeek e outras, a mais barata que dá conta): basta colar uma chave.</p><a class="btn" href="/chaves#FUSAI_API_KEY">Ligar o Fuseco</a></div>`
      : `<div class="talk"><div>${talk || `<div class="talk-start"><span class="sign">${icon('sparkles')}</span><h2>O que você quer saber?</h2><div class="chips">${IDEAS.map((q) => `<form method="post" action="/assistente"><input type="hidden" name="q" value="${q}"><button class="ghost small">${q}</button></form>`).join('')}</div></div>`}${waiting ? `<div class="msg ai thinking" role="status">Olhando seus números<i></i><i></i><i></i></div>` : ''}</div></div>${proposal}${ask}`;
    res.send(views.page('Fuseco, Fuse Control', `${views.header('/assistente')}<main id="fim">
<div class="head"><div><h1>Fuseco</h1><p>Acompanha todas as suas startups e clientes, responde e, com o seu "pode", age. Diga <b>"Fuseco"</b> com a voz ligada.</p></div>${msgs.length ? `<form method="post" action="/assistente/limpar"><button class="ghost small">${icon('trash-2')}Apagar conversa</button></form>` : ''}</div>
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
      assistant.answer(db, loadState(), tools).catch((e) => console.error('assistente:', e.message));
    }
    res.redirect(303, '/assistente');
  });

  app.post('/assistente/confirmar', requireLogin, form, async (req, res) => {
    await assistant.confirm(db, tools, req.body.id);
    res.redirect(303, '/assistente');
  });
  app.post('/assistente/cancelar', requireLogin, (req, res) => {
    db.prepare("UPDATE assistant SET role = 'proposta_velha' WHERE role = 'proposta'").run();
    assistant.save(db, 'assistant', 'Tudo bem, não fiz.');
    res.redirect(303, '/assistente');
  });

  // Voz: a página manda o que ouviu e espera a resposta em texto, para falar.
  app.post('/assistente/voz', requireLogin, express.json({ limit: '8kb' }), async (req, res) => {
    const q = String(req.body?.q || '').trim().slice(0, 1500);
    if (!q) return res.json({ text: 'Não entendi. Pode repetir?' });
    if (!assistant.hasKey()) return res.json({ text: 'Falta a chave da Fusai na tela Chaves para eu conversar.' });
    if (assistant.pending(db) && YES.test(q)) return res.json({ text: await assistant.confirm(db, tools) });
    if (assistant.isBusy('chat')) return res.json({ text: 'Ainda estou pensando na pergunta anterior.' });
    assistant.save(db, 'user', q);
    const text = await assistant.answer(db, loadState(), tools);
    const p = assistant.pending(db);
    res.json({ text: plain(text || ''), pending: p ? assistant.describe(p) : null });
  });

  // O que o Fuseco diz ao ser ligado: as coisas mais importantes agora.
  app.get('/assistente/resumo', requireLogin, (req, res) => {
    const state = loadState();
    const h = Number(new Date(state.now).toLocaleString('en-US', { timeZone: 'America/Sao_Paulo', hour: 'numeric', hour12: false }));
    const hi = h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
    const a = assistant.analysisItems(db, state.now);
    const items = a ? a.items : assistant.observe(state, pulse.read(db, state.apps, state.now)).filter((o) => o.tone !== 'good').map((o) => o.text);
    res.json({ text: items.length ? `${hi}. ${items.length === 1 ? 'Uma coisa' : `${Math.min(3, items.length)} coisas`} pedem atenção. ${items.slice(0, 3).map(plain).join(' ')}` : `${hi}. Tudo tranquilo por aqui.` });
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
