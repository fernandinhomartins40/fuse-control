"""Narra as cenas do roteiro com a voz do edge-tts (grátis, sem chave) e grava a duração de cada cena.

Uso: python3 scripts/narrar.py props.json [--voz pt-BR-ThalitaMultilingualNeural] [--velocidade +6%]
Vozes: pt-BR-ThalitaMultilingualNeural (feminina, padrão), pt-BR-AntonioNeural (masculina). Lista: edge-tts --list-voices
Cada cena com "narracao" ganha public/audio/fala-N.mp3, "fala" e "duracao" (fala + 0,6 s de respiro).
"""
import argparse
import asyncio
import json
import pathlib
import subprocess

import edge_tts

RAIZ = pathlib.Path(__file__).resolve().parent.parent


def duracao(arquivo: pathlib.Path) -> float:
    r = subprocess.run(['npx', 'remotion', 'ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(arquivo)],
                       cwd=RAIZ, capture_output=True, text=True, check=True, shell=(subprocess.os.name == 'nt'))
    return float(r.stdout.strip().splitlines()[-1])


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('roteiro')
    ap.add_argument('--voz', default='pt-BR-ThalitaMultilingualNeural')
    ap.add_argument('--velocidade', default='+6%')
    a = ap.parse_args()
    caminho = RAIZ / a.roteiro
    props = json.loads(caminho.read_text(encoding='utf-8'))
    pasta = RAIZ / 'public' / 'audio'
    pasta.mkdir(parents=True, exist_ok=True)
    for i, cena in enumerate(props['cenas'], 1):
        texto = (cena.get('narracao') or '').strip()
        if not texto:
            continue
        mp3 = pasta / f'fala-{i}.mp3'
        asyncio.run(edge_tts.Communicate(texto, a.voz, rate=a.velocidade).save(str(mp3)))
        cena['fala'] = f'audio/{mp3.name}'
        cena['duracao'] = round(max(cena.get('duracao') or 0, duracao(mp3) + 0.6), 2)
        print(f'cena {i}: {cena["duracao"]} s')
    caminho.write_text(json.dumps(props, ensure_ascii=False, indent=2), encoding='utf-8')


main()
