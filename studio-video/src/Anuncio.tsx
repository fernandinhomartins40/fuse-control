// Modelo de anúncio guiado por dados (props.json). Regras de motion do dono: mola (nunca linear), motion blur no que é rápido,
// pullback e parallax nas imagens, mask reveal + split text nos títulos, transições variadas, grão e glow no que importa.
import React, { useEffect, useState } from 'react';
import {
  AbsoluteFill, Audio, Img, Sequence, continueRender, delayRender, interpolate, spring, staticFile,
  useCurrentFrame, useVideoConfig,
} from 'remotion';
import { TransitionSeries, springTiming } from '@remotion/transitions';
import { fade } from '@remotion/transitions/fade';
import { slide } from '@remotion/transitions/slide';
import { wipe } from '@remotion/transitions/wipe';

export const FORMATOS: Record<string, [number, number]> = { story: [1080, 1920], feed: [1080, 1350], quadrado: [1080, 1080] };

export type Cena = {
  titulo?: string;       // *palavra* = destaque (cor de destaque + glow)
  subtitulo?: string;
  imagem?: string;       // caminho em public/ (ex.: cenas/1.png), sem texto: o texto entra pelo modelo
  botao?: string;        // chamada final (ex.: "Baixe grátis")
  narracao?: string;     // texto falado (scripts/narrar.py gera o áudio e a duração)
  fala?: string;         // áudio em public/ (preenchido pelo narrar.py)
  duracao?: number;      // segundos (preenchido pelo narrar.py; padrão 3)
  logoGrande?: boolean;  // cena de marca: logo grande no centro
};
export type PropsAnuncio = {
  formato: 'story' | 'feed' | 'quadrado';
  fonte?: string;        // fonte do Google Fonts (ex.: "Montserrat")
  cores: { fundo: string; fundo2?: string; texto: string; destaque: string };
  logo?: string;         // arquivo ORIGINAL do logo em public/ (nunca redesenhado)
  trilha?: string;       // música em public/ (opcional)
  volumeTrilha?: number; // 0 a 1 (padrão 0.16; abaixa sozinho sob a voz)
  cenas: Cena[];
};

const TRANS = 14; // quadros de transição entre cenas
const limita = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
const quadros = (c: Cena, fps: number) => Math.max(1, Math.round((c.duracao || 3) * fps));
export const duracaoTotal = (p: PropsAnuncio, fps: number) =>
  Math.max(fps, p.cenas.reduce((n, c) => n + quadros(c, fps), 0) - TRANS * Math.max(0, p.cenas.length - 1));
const src = (s: string) => (/^https?:/.test(s) ? s : staticFile(s));

// Fonte do Google Fonts carregada antes do primeiro quadro.
function useFonte(nome?: string) {
  const [h] = useState(() => (nome ? delayRender(`fonte ${nome}`) : null));
  useEffect(() => {
    if (!nome || h === null) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(nome)}:wght@400;600;800;900&display=block`;
    document.head.appendChild(link);
    const fim = () => continueRender(h);
    link.onload = () => Promise.all([400, 800, 900].map((w) => document.fonts.load(`${w} 40px "${nome}"`))).then(fim, fim);
    link.onerror = fim; // sem internet: segue com a fonte do sistema
  }, [nome, h]);
}

const useMola = (inicio: number, config = { damping: 14, stiffness: 120, mass: 0.9 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return spring({ frame: frame - inicio, fps, config });
};

// Grão de filme: tira a cara de digital.
const Grao: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ pointerEvents: 'none', mixBlendMode: 'overlay', opacity: 0.16 }}>
      <svg width="100%" height="100%">
        <filter id="grao"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed={Math.floor(frame / 2)} /></filter>
        <rect width="100%" height="100%" filter="url(#grao)" />
      </svg>
    </AbsoluteFill>
  );
};

// Fundo com duas luzes que andam em velocidades diferentes (parallax).
const Fundo: React.FC<{ cores: PropsAnuncio['cores'] }> = ({ cores }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const a = Math.sin(frame / 70) * width * 0.12;
  const b = Math.cos(frame / 110) * height * 0.08;
  return (
    <AbsoluteFill style={{ background: `linear-gradient(160deg, ${cores.fundo}, ${cores.fundo2 || cores.fundo})` }}>
      <div style={{ position: 'absolute', width: width * 1.1, height: width * 1.1, left: -width * 0.35 + a, top: -width * 0.3 + b, borderRadius: '50%', background: cores.destaque, opacity: 0.22, filter: 'blur(140px)' }} />
      <div style={{ position: 'absolute', width: width * 0.9, height: width * 0.9, right: -width * 0.3 - a * 0.5, bottom: -width * 0.2 - b * 1.6, borderRadius: '50%', background: cores.fundo2 || cores.destaque, opacity: 0.35, filter: 'blur(120px)' }} />
    </AbsoluteFill>
  );
};

// Pullback: a câmera começa colada e recua; blur que some com a velocidade.
const ImagemCena: React.FC<{ arquivo: string; dur: number }> = ({ arquivo, dur }) => {
  const frame = useCurrentFrame();
  const p = useMola(0, { damping: 30, stiffness: 40, mass: 1.4 });
  const escala = interpolate(p, [0, 1], [1.35, 1.04]) + interpolate(frame, [0, dur], [0, 0.04], limita);
  const blur = interpolate(p, [0, 0.5], [8, 0], limita);
  return (
    <AbsoluteFill>
      <Img src={src(arquivo)} style={{ width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${escala})`, filter: `blur(${blur}px)` }} />
      <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(0,0,0,.35) 0%, rgba(0,0,0,0) 30%, rgba(0,0,0,0) 45%, rgba(0,0,0,.7) 100%)' }} />
    </AbsoluteFill>
  );
};

// Split text + mask reveal: cada palavra sobe de trás de uma linha, no ritmo da fala.
const Titulo: React.FC<{ texto: string; cores: PropsAnuncio['cores']; fonte: string; tamanho: number; ritmo: number }> = ({ texto, cores, fonte, tamanho, ritmo }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const palavras = texto.split(/\s+/).filter(Boolean);
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', columnGap: tamanho * 0.28, rowGap: 0, maxWidth: '100%' }}>
      {palavras.map((w, i) => {
        const destaque = /^\*.+\*[.,!?:]*$/.test(w);
        const limpo = w.replace(/\*/g, '');
        const p = spring({ frame: frame - 6 - i * ritmo, fps, config: { damping: 15, stiffness: 140, mass: 0.8 } });
        const vel = Math.abs(spring({ frame: frame - 5 - i * ritmo, fps, config: { damping: 15, stiffness: 140, mass: 0.8 } }) - p);
        return (
          <span key={i} style={{ display: 'inline-block', overflow: 'hidden', paddingBottom: tamanho * 0.12, lineHeight: 1.05 }}>
            <span
              style={{
                display: 'inline-block', fontFamily: fonte, fontWeight: 900, fontSize: tamanho, letterSpacing: '-0.02em',
                color: destaque ? cores.destaque : cores.texto, transform: `translateY(${(1 - p) * 110}%)`,
                filter: `blur(${Math.min(6, vel * 60)}px)`,
                textShadow: destaque ? `0 0 ${tamanho * 0.45}px ${cores.destaque}88` : '0 4px 24px rgba(0,0,0,.25)',
              }}
            >
              {limpo}
            </span>
          </span>
        );
      })}
    </div>
  );
};

const Botao: React.FC<{ texto: string; cores: PropsAnuncio['cores']; fonte: string; em: number }> = ({ texto, cores, fonte, em }) => {
  const frame = useCurrentFrame();
  const p = useMola(em, { damping: 9, stiffness: 180, mass: 0.7 });
  const pulso = 0.5 + 0.5 * Math.sin((frame - em) / 6);
  return (
    <div
      style={{
        marginTop: 48, transform: `scale(${interpolate(p, [0, 1], [0.4, 1])})`, opacity: Math.min(1, p * 2),
        background: cores.destaque, color: cores.fundo, fontFamily: fonte, fontWeight: 900, fontSize: 54,
        padding: '28px 64px', borderRadius: 999, boxShadow: `0 0 ${30 + pulso * 40}px ${cores.destaque}aa, 0 18px 40px rgba(0,0,0,.3)`,
      }}
    >
      {texto}
    </div>
  );
};

const CenaView: React.FC<{ cena: Cena; props: PropsAnuncio; dur: number }> = ({ cena, props, dur }) => {
  const { width, height } = useVideoConfig();
  const fonte = props.fonte ? `"${props.fonte}", sans-serif` : 'sans-serif';
  const story = height / width > 1.6;
  const seguroTopo = story ? 250 : 80;
  const seguroBase = story ? 340 : 90;
  const nPal = (cena.titulo || '').split(/\s+/).length || 1;
  const ritmo = Math.max(3, Math.min(9, Math.floor((dur * 0.45) / nPal)));
  const sub = useMola(10 + nPal * ritmo);
  const logo = useMola(4, { damping: 12, stiffness: 150, mass: 0.8 });
  const tamanho = Math.round(width * (cena.logoGrande ? 0.075 : (cena.titulo || '').length > 40 ? 0.08 : 0.1));
  return (
    <AbsoluteFill>
      {cena.imagem ? <ImagemCena arquivo={cena.imagem} dur={dur} /> : <Fundo cores={props.cores} />}
      <AbsoluteFill style={{ paddingTop: seguroTopo, paddingBottom: seguroBase, paddingLeft: 72, paddingRight: 72, alignItems: 'center', justifyContent: cena.imagem && !cena.logoGrande ? 'flex-end' : 'center', textAlign: 'center' }}>
        {cena.logoGrande && props.logo ? (
          <Img src={src(props.logo)} style={{ width: width * 0.5, maxHeight: height * 0.22, objectFit: 'contain', marginBottom: 56, transform: `scale(${interpolate(logo, [0, 1], [0.6, 1])})`, opacity: Math.min(1, logo * 2), filter: `drop-shadow(0 0 40px ${props.cores.destaque}55)` }} />
        ) : null}
        {cena.titulo ? <Titulo texto={cena.titulo} cores={props.cores} fonte={fonte} tamanho={tamanho} ritmo={ritmo} /> : null}
        {cena.subtitulo ? (
          <div style={{ marginTop: 28, fontFamily: fonte, fontWeight: 600, fontSize: Math.round(width * 0.042), color: props.cores.texto, opacity: sub * 0.92, transform: `translateY(${(1 - sub) * 40}px)`, lineHeight: 1.3 }}>
            {cena.subtitulo}
          </div>
        ) : null}
        {cena.botao ? <Botao texto={cena.botao} cores={props.cores} fonte={fonte} em={18 + nPal * ritmo} /> : null}
      </AbsoluteFill>
      {!cena.logoGrande && props.logo ? (
        <Img src={src(props.logo)} style={{ position: 'absolute', top: story ? 120 : 48, left: '50%', width: width * 0.2, maxHeight: 90, objectFit: 'contain', transform: `translateX(-50%) translateY(${(1 - logo) * -20}px)`, opacity: logo }} />
      ) : null}
      {cena.fala ? <Audio src={src(cena.fala)} /> : null}
    </AbsoluteFill>
  );
};

const TRANSICOES = [
  () => slide({ direction: 'from-right' }),
  () => wipe({ direction: 'from-bottom-left' }),
  () => fade(),
  () => slide({ direction: 'from-bottom' }),
];

export const Anuncio: React.FC<PropsAnuncio> = (props) => {
  useFonte(props.fonte);
  const { fps, durationInFrames } = useVideoConfig();
  const temVoz = props.cenas.some((c) => c.fala);
  const base = props.volumeTrilha ?? 0.16;
  return (
    <AbsoluteFill style={{ background: props.cores.fundo }}>
      <TransitionSeries>
        {props.cenas.flatMap((c, i) => {
          const dur = quadros(c, fps);
          const itens = [
            <TransitionSeries.Sequence key={`c${i}`} durationInFrames={dur}>
              <CenaView cena={c} props={props} dur={dur} />
            </TransitionSeries.Sequence>,
          ];
          if (i < props.cenas.length - 1) {
            itens.push(
              <TransitionSeries.Transition key={`t${i}`} presentation={TRANSICOES[i % TRANSICOES.length]()} timing={springTiming({ config: { damping: 200 }, durationInFrames: TRANS })} />,
            );
          }
          return itens;
        })}
      </TransitionSeries>
      <Grao />
      {props.trilha ? (
        <Sequence>
          <Audio
            src={src(props.trilha)}
            volume={(f) => (temVoz ? base : base * 2) * interpolate(f, [0, fps * 0.6, durationInFrames - fps * 1.2, durationInFrames], [0, 1, 1, 0], limita)}
          />
        </Sequence>
      ) : null}
    </AbsoluteFill>
  );
};
