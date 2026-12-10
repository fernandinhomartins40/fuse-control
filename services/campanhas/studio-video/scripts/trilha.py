"""Trilha autoral sintetizada (sem samples, sem direito autoral): pad de acordes, baixo, bumbo e chimbal.

Uso: python3 scripts/trilha.py 20 [--bpm 118] [--tom 0] [--clima alegre|calmo|tenso]
Grava public/audio/trilha.wav com a duração pedida (segundos). Depois ponha "trilha": "audio/trilha.wav" no props.json.
"""
import argparse
import pathlib
import wave

import numpy as np

RAIZ = pathlib.Path(__file__).resolve().parent.parent
TAXA = 44100
CLIMAS = {  # graus (semitons a partir do tom) de 4 acordes
    'alegre': [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]],
    'calmo': [[0, 4, 7, 11], [5, 9, 12, 16], [9, 12, 16, 19], [7, 11, 14, 17]],
    'tenso': [[0, 3, 7], [8, 12, 15], [5, 8, 12], [7, 10, 14]],
}


def hz(midi: float) -> float:
    return 440.0 * 2 ** ((midi - 69) / 12)


def env(n: int, ataque: float, queda: float) -> np.ndarray:
    t = np.arange(n) / TAXA
    return np.minimum(1, t / max(ataque, 1e-4)) * np.exp(-t / queda)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('segundos', type=float)
    ap.add_argument('--bpm', type=float, default=118)
    ap.add_argument('--tom', type=int, default=0)
    ap.add_argument('--clima', default='alegre', choices=CLIMAS)
    a = ap.parse_args()
    n = int(a.segundos * TAXA)
    mix = np.zeros(n)
    batida = 60 / a.bpm
    compasso = batida * 4
    rng = np.random.default_rng(3)
    base = 57 + a.tom
    for k in range(int(a.segundos / compasso) + 1):
        ini = int(k * compasso * TAXA)
        acorde = CLIMAS[a.clima][k % 4]
        dur = int(compasso * TAXA)
        t = np.arange(dur) / TAXA
        pad = sum(np.sin(2 * np.pi * hz(base + g) * t) + 0.3 * np.sin(2 * np.pi * hz(base + g + 12) * t * 1.003) for g in acorde)
        pad *= np.minimum(1, t / 0.4) * np.minimum(1, (compasso - t) / 0.3) * 0.05
        baixo = np.sign(np.sin(2 * np.pi * hz(base - 24 + acorde[0]) * t)) * 0.06 * env(dur, 0.01, 0.5)
        fim = min(n, ini + dur)
        mix[ini:fim] += (pad + baixo)[: fim - ini]
        for b in range(4):
            i = ini + int(b * batida * TAXA)
            if i >= n:
                break
            kd = int(0.35 * TAXA)
            tk = np.arange(kd) / TAXA
            bumbo = np.sin(2 * np.pi * (50 + 90 * np.exp(-tk * 30)) * tk) * env(kd, 0.002, 0.12) * 0.5
            mix[i:i + kd] += bumbo[: max(0, min(kd, n - i))]
            j = i + int(batida / 2 * TAXA)
            hd = int(0.06 * TAXA)
            if j + hd < n:
                mix[j:j + hd] += rng.standard_normal(hd) * env(hd, 0.001, 0.015) * 0.08
    mix *= np.minimum(1, np.arange(n) / (0.5 * TAXA)) * np.minimum(1, (n - np.arange(n)) / (1.5 * TAXA))
    mix = np.tanh(mix * 1.4) / np.tanh(1.4)
    pasta = RAIZ / 'public' / 'audio'
    pasta.mkdir(parents=True, exist_ok=True)
    with wave.open(str(pasta / 'trilha.wav'), 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(TAXA)
        w.writeframes((mix / max(1e-9, np.abs(mix).max()) * 0.8 * 32767).astype(np.int16).tobytes())
    print('public/audio/trilha.wav')


main()
