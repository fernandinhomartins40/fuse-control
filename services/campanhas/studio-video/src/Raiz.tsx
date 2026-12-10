import React from 'react';
import { Composition } from 'remotion';
import { Anuncio, FORMATOS, PropsAnuncio, duracaoTotal } from './Anuncio';
import exemplo from '../props.exemplo.json';

export const FPS = 30;

// Uma composição só: o roteiro (props.json) decide formato, cenas, falas e duração.
export const Raiz: React.FC = () => (
  <Composition
    id="Anuncio"
    component={Anuncio}
    fps={FPS}
    width={1080}
    height={1920}
    durationInFrames={FPS * 10}
    defaultProps={exemplo as PropsAnuncio}
    calculateMetadata={({ props }) => {
      const [width, height] = FORMATOS[props.formato] || FORMATOS.story;
      return { width, height, durationInFrames: duracaoTotal(props, FPS) };
    }}
  />
);
