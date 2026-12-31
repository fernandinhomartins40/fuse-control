// Ditado: o celular grava a fala inteira e manda para cá. Com a chave da Groq, o Whisper devolve o texto; sem ela (ou se ela falhar),
// quem escreve é o Codex do computador, com a conta do dono. O áudio não é guardado.
const express = require('express');
const computador = require('./vscode');

const URL_GROQ = 'https://api.groq.com/openai/v1/audio/transcriptions';
const MODELOS = ['whisper-large-v3', 'whisper-large-v3-turbo']; // o segundo só entra se o primeiro bater no limite ou falhar
const TIPOS = { 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/wav': 'wav' };
// Nomes que a transcrição erraria sem ajuda.
const NOMES = 'Fuse Control, Fuseco, Fusai, FuseAprova, VeloMail, Claude Code, Codex, GitHub, VS Code, WhatsApp, commit, push, deploy.';

// Em trecho sem fala o Whisper inventa frase: estes saem.
const semFala = (s) => s.no_speech_prob > 0.6 && s.avg_logprob < -1;
const textoDe = (r) => (Array.isArray(r.segments) ? r.segments.filter((s) => !semFala(s)).map((s) => s.text).join('') : String(r.text || '')).replace(/\s+/g, ' ').trim();

async function transcrever(audio, tipo) {
  let erro = 'Não consegui transcrever agora. Tente de novo.';
  for (const modelo of MODELOS) {
    const f = new FormData();
    f.append('file', new Blob([audio], { type: tipo }), `fala.${TIPOS[tipo]}`);
    for (const [k, v] of Object.entries({ model: modelo, language: 'pt', prompt: NOMES, response_format: 'verbose_json', temperature: '0' })) f.append(k, v);
    try {
      const r = await fetch(URL_GROQ, { method: 'POST', headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}` }, body: f, signal: AbortSignal.timeout(60_000) });
      if (r.ok) return { ok: true, texto: textoDe(await r.json()) };
      console.error(`ditado: ${modelo} respondeu ${r.status}`);
      if (r.status === 401 || r.status === 403) return { ok: false, erro: 'A chave do ditado não vale mais. Cole uma nova na tela Chaves.' };
      if (r.status === 429) erro = 'O limite do ditado foi atingido. Espere um pouco e tente de novo.';
      else if (r.status < 500) return { ok: false, erro: 'O serviço não aceitou esta gravação.' };
    } catch (e) { console.error(`ditado: ${modelo}: ${e.message}`); }
  }
  return { ok: false, erro };
}

// Pergunta ao computador no máximo a cada 5 minutos; "não" vale por 30 s, para o ditado aparecer assim que ele ligar.
let sabe = { pode: false, ate: 0 };
async function peloComputador() {
  if (!computador.online()) return false;
  if (Date.now() > sabe.ate) { const r = await computador.pedir('podeDitar', {}); const pode = Boolean(r.ok && r.dados?.pode); sabe = { pode, ate: Date.now() + (pode ? 300_000 : 30_000) }; }
  return sabe.pode;
}

module.exports = (app, { requireLogin }) => {
  app.get('/voz', requireLogin, async (req, res) => res.set('Cache-Control', 'no-store').json({ ligada: Boolean(process.env.GROQ_API_KEY) || await peloComputador() }));
  app.post('/voz', requireLogin, express.raw({ type: Object.keys(TIPOS), limit: '20mb' }), async (req, res) => {
    const tipo = String(req.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!Object.hasOwn(TIPOS, tipo) || !Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ ok: false, erro: 'Gravação inválida.' });
    const r = process.env.GROQ_API_KEY ? await transcrever(req.body, tipo) : { ok: false, erro: 'O computador está desligado ou sem internet, e é ele que transcreve.' };
    if (r.ok || !await peloComputador()) return res.json(r);
    const c = await computador.pedir('ditar', { tipo, dados: req.body.toString('base64') });
    res.json(c.ok ? { ok: true, texto: String(c.dados?.texto || '') } : { ok: false, erro: c.erro });
  });
};
