// O que o Fuseco sabe fazer além de ler o painel: responder cliente, pausar campanha, aprovar cadastro e mandar tarefa ao Claude.
// Ficam fora do MCP de propósito: só existem na conversa do painel, onde nada acontece sem o "pode" do dono.
// Cada ação tem preparar(): confere tudo e monta, com os dados reais (não com o que a IA disse), a frase que o dono vai ler.
const sso = require('./sso');
const connector = require('./connector');
const { brl } = require('./finance');
const { PERIODS, CATEGORIES } = require('./routes/financeiro');

const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const texto = { type: 'string' };
const CANAL = { wa: 'WhatsApp', ig: 'Instagram', fb: 'Messenger' };

module.exports = function acoes(ctx, { env = process.env, pc = require('./routes/vscode') } = {}) {
  const { db, apps, audit } = ctx;
  const actor = 'Fuseco (você confirmou)';

  async function campanhas(caminho, corpo, metodo) {
    if (!env.CAMPANHAS_URL || !env.CAMPANHAS_SSO_SECRET) throw new Error('o serviço de campanhas não está ligado ao painel');
    const forma = corpo instanceof FormData;
    const r = await fetch(new URL(`/api/${caminho}`, env.CAMPANHAS_URL), {
      method: metodo || (corpo ? 'POST' : 'GET'), headers: { 'X-Fuse-Auth': sso.sign(env.CAMPANHAS_SSO_SECRET), ...(corpo && !forma ? { 'Content-Type': 'application/json' } : {}) },
      body: corpo ? (forma ? corpo : JSON.stringify(corpo)) : undefined, signal: AbortSignal.timeout(45_000),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `o serviço de campanhas respondeu ${r.status}`);
    return d;
  }
  async function computador(metodo, args = {}) {
    if (!pc.online()) throw new Error('o computador está desligado ou sem internet');
    const r = await pc.pedir(metodo, args);
    if (!r.ok) throw new Error(r.erro);
    return r.dados;
  }
  const quem = (c) => c.nome || (c.telefone ? `+${c.telefone}` : 'pessoa sem nome');
  async function campanha(id) {
    const [canal, num] = String(id).split(':');
    const lista = canal === 'wa' ? (await campanhas('campaigns')).campaigns : canal === 'outra' ? await campanhas('outreach/campaigns') : [];
    const c = lista.find((x) => String(x.id) === num);
    if (!c) throw new Error('campanha não encontrada; use campanhas');
    return { canal, id: c.id, nome: c.name || c.nome, status: c.status };
  }
  const pendentes = (a) => connector.call(a, 'GET', '/users/pending').then((r) => r.users);
  const appDe = (id) => { const a = connector.appsWithConnector(apps).find((x) => x.id === id); if (!a) throw new Error('app não encontrado'); return a; };
  async function projeto(nome) {
    const n = String(nome || '').trim().toLowerCase();
    const { projetos } = await computador('projetos');
    const p = projetos.find((x) => x.nome.toLowerCase() === n) || projetos.filter((x) => x.nome.toLowerCase().includes(n));
    if (Array.isArray(p) ? p.length !== 1 || !n : !p) throw new Error(`projeto "${nome}" não achado no computador; use projetos_computador`);
    return Array.isArray(p) ? p[0] : p;
  }

  const ordem = (c) => ({ alta: 0, media: 1, baixa: 2 })[c.triagem?.nivel] ?? 1;
  const ler = {
    mensagens_esperando: {
      description: 'Pessoas esperando resposta no WhatsApp, Instagram e Messenger, da mais prioritária para a menos: id da conversa, nome, última mensagem, prioridade e o que a pessoa quer.',
      inputSchema: obj({}),
      run: async () => (await campanhas('caixa')).conversas.filter((c) => c.espera).sort((a, b) => ordem(a) - ordem(b)).slice(0, 20).map((c) => ({ id: c.id, nome: c.nome || 'sem nome', canal: CANAL[c.canal], ultima: c.texto.slice(0, 300), quando: new Date(c.ts * 1000).toISOString(), motivo: c.motivo || undefined, prioridade: c.triagem?.nivel, quer: c.triagem?.resumo || undefined })),
    },
    ver_mensagens: {
      description: 'Últimas mensagens de uma conversa (id de mensagens_esperando).',
      inputSchema: obj({ id: texto }, ['id']),
      run: async ({ id }) => (await campanhas(`caixa/conversa?id=${encodeURIComponent(id)}`)).mensagens.slice(-15).map((m) => ({ de: m.meu ? 'nós' : 'cliente', texto: m.texto || `[${m.tipo}]` })),
    },
    campanhas: {
      description: 'Campanhas de WhatsApp (id wa:N) e de e-mail, Instagram e Messenger (id outra:N), com a situação de cada uma.',
      inputSchema: obj({}),
      run: async () => {
        const [w, o] = await Promise.all([campanhas('campaigns'), campanhas('outreach/campaigns')]);
        return [...w.campaigns.map((c) => ({ id: `wa:${c.id}`, nome: c.name, situacao: c.status })), ...o.map((c) => ({ id: `outra:${c.id}`, nome: c.name || c.nome, situacao: c.status }))];
      },
    },
    cadastros_pendentes: {
      description: 'Cadastros esperando aprovação em cada app: app_id, user_id e nome.',
      inputSchema: obj({}),
      run: async () => (await Promise.all(connector.appsWithConnector(apps).map(async (a) => {
        try { return (await pendentes(a)).slice(0, 30).map((u) => ({ app_id: a.id, app: a.name, user_id: String(u.id), nome: u.name || 'sem nome' })); } catch { return []; }
      }))).flat(),
    },
    projetos_computador: {
      description: 'Projetos abertos no computador do dono, onde o Claude pode trabalhar.',
      inputSchema: obj({}),
      run: async () => (await computador('projetos')).projetos.slice(0, 60).map((p) => ({ nome: p.nome, trabalhando: Boolean(p.trabalhando), esperando: Boolean(p.esperando) })),
    },
  };

  const pedir = {
    responder_cliente: {
      description: 'Prepara uma resposta para um cliente (id de mensagens_esperando). Escreva o texto completo, pronto para enviar. Só sai depois do "pode".',
      inputSchema: obj({ id: texto, texto }, ['id', 'texto']),
      preparar: async ({ id, texto: t }) => {
        const msg = String(t || '').trim();
        if (!msg || msg.length > 1000) throw new Error('escreva um texto de até 1.000 letras');
        const d = await campanhas(`caixa/conversa?id=${encodeURIComponent(id)}`);
        if (!d.item) throw new Error('conversa não encontrada');
        if (d.item.grupo) throw new Error('só respondo pessoas, não grupos');
        if (!d.podeEnviar) throw new Error(d.porque || 'não dá para responder esta conversa por aqui');
        return { args: { id: d.item.id, texto: msg, nome: quem(d.item) }, resumo: `Responder ${quem(d.item)} no ${CANAL[d.item.canal]}: “${msg}”` };
      },
      run: async ({ id, texto: t, nome }) => {
        const [canal, conta, ...resto] = id.split('~');
        if (canal === 'wa') {
          const f = new FormData();
          f.append('chat', resto.join('~')); f.append('text', t);
          await campanhas(`conversas/${conta}/enviar`, f);
        } else await campanhas('caixa/responder', { id, texto: t });
        audit({ actor, action: 'mensagem.responder', target: id });
        return { feito: `Resposta enviada para ${nome}.` };
      },
    },
    mudar_campanha: {
      description: 'Pausa ou retoma uma campanha (id de campanhas).',
      inputSchema: obj({ id: texto, para: { type: 'string', enum: ['pausar', 'retomar'] } }, ['id', 'para']),
      preparar: async ({ id, para }) => {
        if (!['pausar', 'retomar'].includes(para)) throw new Error('para: pausar ou retomar');
        const c = await campanha(id);
        if (c.status === 'done') throw new Error('essa campanha já terminou');
        return { args: { id, para }, resumo: `${para === 'pausar' ? 'Pausar' : 'Retomar'} a campanha "${c.nome}"` };
      },
      run: async ({ id, para }) => {
        const c = await campanha(id), status = para === 'pausar' ? 'paused' : 'active';
        if (c.canal === 'wa') await campanhas(`campaigns/${c.id}`, { status }, 'PUT'); else await campanhas(`outreach/campaigns/${c.id}/status`, { status });
        audit({ actor, action: `campanha.${para}`, target: c.nome });
        return { feito: `Campanha "${c.nome}" ${para === 'pausar' ? 'pausada' : 'retomada'}.` };
      },
    },
    cadastrar_custo: {
      description: 'Lança um custo no financeiro. de: "geral", "vps:A", "vps:B" ou o id do app.',
      inputSchema: obj({ de: texto, descricao: texto, valor_reais: { type: 'number' }, cobranca: { type: 'string', enum: PERIODS }, categoria: { type: 'string', enum: CATEGORIES } }, ['de', 'descricao', 'valor_reais', 'cobranca']),
      preparar: async ({ de, descricao, valor_reais, cobranca, categoria = 'outro' }) => {
        const nome = { geral: 'geral', 'vps:A': 'servidor A', 'vps:B': 'servidor B' }[de] || apps.find((a) => a.id === de)?.name;
        if (!nome) throw new Error('app não encontrado');
        const cents = Math.round(Number(valor_reais) * 100), desc = String(descricao || '').trim().slice(0, 200);
        if (!(cents > 0 && cents < 1e10)) throw new Error('valor inválido');
        if (!desc || !PERIODS.includes(cobranca) || !CATEGORIES.includes(categoria)) throw new Error('faltou a descrição, a cobrança ou a categoria');
        return { args: { app_id: de, description: desc, amount_cents: cents, period: cobranca, category: categoria }, resumo: `Lançar o custo "${desc}" (${nome}) de ${brl(cents)} ${cobranca === 'anual' ? 'por ano' : 'por mês'}` };
      },
      run: async (c) => {
        const id = db.prepare('INSERT INTO costs (app_id, description, amount_cents, period, category) VALUES (@app_id, @description, @amount_cents, @period, @category)').run(c).lastInsertRowid;
        audit({ actor, action: 'custo.criar', appId: c.app_id, target: String(id), detail: c });
        return { feito: `Custo "${c.description}" lançado.` };
      },
    },
    anotar_proxima_acao: {
      description: 'Anota a próxima ação de um projeto da esteira (nome como aparece na esteira).',
      inputSchema: obj({ projeto: texto, acao: texto }, ['projeto', 'acao']),
      preparar: async ({ projeto, acao }) => {
        const alvo = String(projeto || '').trim().toLowerCase(), nota = String(acao || '').trim().slice(0, 200);
        const r = db.prepare('SELECT id, nome, repo FROM pipeline').all().find((x) => [x.nome, x.repo].some((n) => n.toLowerCase() === alvo));
        if (!r) throw new Error('projeto não encontrado na esteira');
        if (!nota) throw new Error('faltou dizer a próxima ação');
        return { args: { id: r.id, acao: nota }, resumo: `Anotar em ${r.nome} a próxima ação: "${nota}"` };
      },
      run: async ({ id, acao }) => {
        const antes = db.prepare('SELECT * FROM pipeline WHERE id = ?').get(id);
        if (!antes) throw new Error('projeto não encontrado');
        db.prepare('UPDATE pipeline SET proxima_acao = ?, atualizado_em = ? WHERE id = ?').run(acao, Date.now(), id);
        audit({ actor, action: 'esteira.atualizar', target: antes.repo, detail: { antes: antes.proxima_acao, depois: acao } });
        return { feito: `Anotado em ${antes.nome}.` };
      },
    },
    aprovar_cadastro: {
      description: 'Aprova um cadastro que está esperando (app_id e user_id de cadastros_pendentes).',
      inputSchema: obj({ app_id: texto, user_id: texto }, ['app_id', 'user_id']),
      preparar: async ({ app_id, user_id }) => {
        const a = appDe(app_id), u = (await pendentes(a)).find((x) => String(x.id) === String(user_id));
        if (!u) throw new Error('esse cadastro não está esperando aprovação');
        return { args: { app_id, user_id: String(user_id), nome: u.name || u.email || 'sem nome' }, resumo: `Aprovar o cadastro de ${u.name || 'pessoa sem nome'}${u.email ? ` (${u.email})` : ''} no ${a.name}` };
      },
      run: async ({ app_id, user_id, nome }) => {
        const a = appDe(app_id);
        await connector.call(a, 'POST', `/users/${encodeURIComponent(user_id)}/actions`, { action: 'approve', reason: 'Aprovado pelo dono no Fuseco', actor });
        audit({ actor, action: 'usuario.approve', appId: a.id, target: user_id, reason: 'Aprovado pelo dono no Fuseco' });
        return { feito: `${nome} já pode entrar no ${a.name}.` };
      },
    },
    tarefa_claude: {
      description: 'Abre uma conversa nova do Claude num projeto do computador, com a tarefa escrita. Descreva a tarefa por completo, como o dono pediu.',
      inputSchema: obj({ projeto: texto, tarefa: texto }, ['projeto', 'tarefa']),
      preparar: async ({ projeto: nome, tarefa }) => {
        const t = String(tarefa || '').trim();
        if (t.length < 5 || t.length > 6000) throw new Error('descreva a tarefa');
        const p = await projeto(nome);
        return { args: { caminho: p.caminho, nome: p.nome, tarefa: t }, resumo: `Mandar para o Claude, no projeto ${p.nome}: “${t}”` };
      },
      run: async ({ caminho, nome, tarefa }) => {
        await computador('enviar', { ia: 'claude', projeto: caminho, texto: tarefa, modo: 'auto' });
        audit({ actor, action: 'vscode.enviar', target: nome });
        return { feito: `O Claude começou no projeto ${nome}. Você recebe um aviso quando ele terminar ou precisar de você; acompanhe em Programar.` };
      },
    },
  };
  return { ler, pedir, todas: { ...ler, ...pedir } };
};
