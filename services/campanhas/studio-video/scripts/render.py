"""Renderiza o anúncio e entrega o MP4 pronto (áudio normalizado para redes, -14 LUFS) em ../saida/.

Uso: python3 scripts/render.py props.json nome-do-video
O bruto fica em out/; só o arquivo final vai para saida/ (o Estúdio importa para Mídias na hora).
"""
import pathlib
import subprocess
import sys

RAIZ = pathlib.Path(__file__).resolve().parent.parent
WIN = subprocess.os.name == 'nt'


def npx(*args: str) -> None:
    subprocess.run(['npx', 'remotion', *args], cwd=RAIZ, check=True, shell=WIN)


props, nome = sys.argv[1], sys.argv[2]
(RAIZ / 'out').mkdir(exist_ok=True)
bruto = RAIZ / 'out' / f'{nome}.mp4'
npx('render', 'src/index.ts', 'Anuncio', str(bruto), f'--props={props}', '--codec=h264', '--crf=20', '--log=error', '--concurrency=50%', '--enforce-audio-track')
saida = RAIZ.parent / 'saida'
saida.mkdir(exist_ok=True)
pronto = RAIZ / 'out' / f'{nome}-final.mp4'
npx('ffmpeg', '-loglevel', 'error', '-y', '-i', str(bruto), '-c:v', 'copy', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11', '-ar', '48000',
    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', str(pronto))
destino = saida / f'{nome}.mp4'
pronto.replace(destino)
print(destino)
