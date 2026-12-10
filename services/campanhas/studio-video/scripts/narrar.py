"""Narra as cenas do roteiro, grava a duração de cada cena e o tempo de cada palavra (para as legendas).

Uso: python3 scripts/narrar.py props.json [--motor edge|elevenlabs] [--voz ...] [--velocidade +6%]
Motores:
  edge        grátis, sem chave (padrão). Vozes: pt-BR-ThalitaMultilingualNeural (feminina, padrão),
              pt-BR-AntonioNeural (masculina). Lista: edge-tts --list-voices
  elevenlabs  voz mais natural; só com a chave cadastrada em Estúdio > Contas (chega aqui em ELEVENLABS_API_KEY).
              Voz padrão: Matheus (ou a escolhida no Estúdio, em ELEVENLABS_VOICE_ID). Gasta créditos da conta.
O motor padrão é o escolhido no Estúdio (ESTUDIO_VOZ); sem escolha, edge.
Números e R$ viram extenso (fala.py) e "pronuncia" no props.json troca palavras só na fala (ex.: {"Fuse": "Fiúze"}).
Cada cena com "narracao" ganha public/audio/fala-N.mp3, "fala", "duracao" (fala + 0,6 s de respiro) e "palavras".
"""
import argparse
import asyncio
import base64
import json
import os
import pathlib
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request

from fala import preparar

RAIZ = pathlib.Path(__file__).resolve().parent.parent
ELEVEN = 'https://api.elevenlabs.io/v1'
MATHEUS = 'NQmLEqxcRTkWYIYZSYod'  # voz das videoaulas do Fuse Aprova (semente 29)
AJUSTES = {'stability': 0.4, 'similarity_boost': 0.75, 'style': 0.6, 'use_speaker_boost': True, 'speed': 1.06}


def duracao(arquivo: pathlib.Path) -> float:
    r = subprocess.run(['npx', 'remotion', 'ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', str(arquivo)],
                       cwd=RAIZ, capture_output=True, text=True, check=True, shell=(os.name == 'nt'))
    return float(r.stdout.strip().splitlines()[-1])


async def falar_edge(texto: str, voz: str, velocidade: str, mp3: pathlib.Path) -> list:
    import edge_tts
    marcas = []
    with mp3.open('wb') as f:
        async for ch in edge_tts.Communicate(texto, voz, rate=velocidade, boundary='WordBoundary').stream():
            if ch['type'] == 'audio':
                f.write(ch['data'])
            elif ch['type'] == 'WordBoundary':
                marcas.append((ch['text'], ch['offset'] / 1e7, (ch['offset'] + ch['duration']) / 1e7))
    return marcas


def eleven(caminho: str, corpo: dict | None = None) -> dict:
    req = urllib.request.Request(ELEVEN + caminho, method='POST' if corpo is not None else 'GET',
                                 data=json.dumps(corpo).encode() if corpo is not None else None,
                                 headers={'xi-api-key': os.environ['ELEVENLABS_API_KEY'], 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        raise RuntimeError(f'ElevenLabs {e.code}: {e.read().decode(errors="replace")[:300]}') from None


def falar_eleven(texto: str, voz: str, mp3: pathlib.Path, antes: str, depois: str) -> list:
    corpo = {'text': texto, 'model_id': 'eleven_multilingual_v2', 'voice_settings': AJUSTES, 'seed': 29,
             'previous_text': antes, 'next_text': depois}  # o texto vizinho mantém a entonação entre as cenas
    caminho = f'/text-to-speech/{voz}/with-timestamps?output_format=mp3_44100_128'
    try:
        r = eleven(caminho, corpo)
    except RuntimeError as e:
        if 'voice_not_found' not in str(e):
            raise
        # Voz da Voice Library ainda fora da conta: adiciona e tenta de novo.
        achadas = [v for v in eleven('/shared-voices?' + urllib.parse.urlencode({'search': voz, 'page_size': 5}))['voices'] if v['voice_id'] == voz]
        if not achadas:
            raise RuntimeError(f'Voz {voz} não encontrada na ElevenLabs') from None
        eleven(f'/voices/add/{achadas[0]["public_owner_id"]}/{voz}', {'new_name': achadas[0]['name']})
        r = eleven(caminho, corpo)
    mp3.write_bytes(base64.b64decode(r['audio_base64']))
    al = r['alignment']
    palavras, atual = [], None
    for c, i, f in zip(al['characters'], al['character_start_times_seconds'], al['character_end_times_seconds']):
        if c.isspace():
            atual = None
        elif atual is None:
            atual = [c, i, f]
            palavras.append(atual)
        else:
            atual[0] += c
            atual[2] = f
    return [tuple(p) for p in palavras]


def legendas(escrito: str, marcas: list, pron: dict) -> list:
    """Tempo de cada palavra ESCRITA (como aparece na tela: "R$ 397", não "trezentos e noventa e sete reais")."""
    marcas = [m for m in marcas if re.search(r'\w', m[0])]
    tokens = re.findall(r'R\$\s*[\d.,]+|\S*\w\S*', escrito)
    n = [len(preparar(t, pron).split()) for t in tokens]
    if sum(n) != len(marcas):  # a voz juntou ou separou palavras: legenda com o texto falado
        return [{'t': t, 'i': round(i, 2), 'f': round(f, 2)} for t, i, f in marcas]
    out, k = [], 0
    for t, q in zip(tokens, n):
        if q:
            out.append({'t': t, 'i': round(marcas[k][1], 2), 'f': round(marcas[k + q - 1][2], 2)})
        k += q
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('roteiro')
    ap.add_argument('--motor', default=os.environ.get('ESTUDIO_VOZ') or 'edge', choices=['edge', 'elevenlabs'])
    ap.add_argument('--voz')
    ap.add_argument('--velocidade', default='+6%', help='só no edge')
    a = ap.parse_args()
    el = a.motor == 'elevenlabs'
    if el and not os.environ.get('ELEVENLABS_API_KEY'):
        sys.exit('Sem chave da ElevenLabs: o usuário cadastra em Estúdio > Contas. Enquanto isso, use --motor edge (grátis).')
    voz = a.voz or ((os.environ.get('ELEVENLABS_VOICE_ID') or MATHEUS) if el else 'pt-BR-ThalitaMultilingualNeural')
    caminho = RAIZ / a.roteiro
    props = json.loads(caminho.read_text(encoding='utf-8'))
    pron = props.get('pronuncia') or {}
    pasta = RAIZ / 'public' / 'audio'
    pasta.mkdir(parents=True, exist_ok=True)
    falas = [(i, c, preparar(c['narracao'].strip(), pron)) for i, c in enumerate(props['cenas'], 1) if (c.get('narracao') or '').strip()]
    for k, (i, cena, falado) in enumerate(falas):
        mp3 = pasta / f'fala-{i}.mp3'
        if el:
            marcas = falar_eleven(falado, voz, mp3, falas[k - 1][2] if k else '', falas[k + 1][2] if k + 1 < len(falas) else '')
        else:
            marcas = asyncio.run(falar_edge(falado, voz, a.velocidade, mp3))
        cena['fala'] = f'audio/{mp3.name}'
        cena['palavras'] = legendas(cena['narracao'].strip(), marcas, pron)
        cena['duracao'] = round(max(cena.get('duracao') or 0, duracao(mp3) + 0.6), 2)
        print(f'cena {i}: {cena["duracao"]} s, {len(cena["palavras"])} palavras ({a.motor})')
    caminho.write_text(json.dumps(props, ensure_ascii=False, indent=2), encoding='utf-8')


main()
