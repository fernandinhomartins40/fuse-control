"""Fuse Remoto: liga este computador ao painel Fuse Control (tela "Computador").

Manda a tela para o painel enquanto alguém está olhando e executa os cliques e teclas que vêm de lá.
Conecta sempre para fora (HTTPS), com a chave fixa guardada em %APPDATA%\\FuseRemoto\\token.
Roda escondido (pythonw) e começa sozinho com o Windows.
"""
import hashlib
import io
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.request

import mss
from PIL import Image
from pynput.keyboard import Controller as Keyboard, Key
from pynput.mouse import Button, Controller as Mouse

PANEL = os.environ.get("FUSE_REMOTO_URL", "https://painel.fuseagencia.com.br")
HOME = os.path.join(os.environ.get("APPDATA", "."), "FuseRemoto")
LOG = os.path.join(HOME, "log.txt")
TOKEN = open(os.path.join(HOME, "token"), encoding="utf-8").read().strip()
MAX_W = 1600  # largura máxima da imagem enviada

mouse, keyboard = Mouse(), Keyboard()
watching = threading.Event()
screen = {"left": 0, "top": 0, "width": 1920, "height": 1080}


def log(msg):
    try:
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + msg + "\n")
        if os.path.getsize(LOG) > 1_000_000:
            os.replace(LOG, LOG + ".old")
    except OSError:
        pass


def request(method, path, body=None, headers=None, timeout=30):
    req = urllib.request.Request(PANEL + path, data=body, method=method, headers={"Authorization": "Bearer " + TOKEN, "User-Agent": "fuse-remoto", **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read() or b"{}")


def screen_loop():
    """Manda a tela quando muda (mais rápido com alguém olhando; sem ninguém, só um sinal de vida)."""
    last = None
    with mss.mss() as sct:
        while True:
            try:
                mon = sct.monitors[1]
                screen.update(left=mon["left"], top=mon["top"], width=mon["width"], height=mon["height"])
                if not watching.is_set():
                    r = request("POST", "/api/remoto/tela", b"", {"Content-Type": "image/jpeg"})
                    if r.get("watching"):
                        watching.set()
                        last = None
                    else:
                        time.sleep(3)
                    continue
                shot = sct.grab(mon)
                digest = hashlib.md5(shot.rgb).hexdigest()
                if digest == last:
                    time.sleep(0.12)
                    continue
                last = digest
                img = Image.frombytes("RGB", shot.size, shot.rgb)
                if img.width > MAX_W:
                    img = img.resize((MAX_W, round(img.height * MAX_W / img.width)), Image.BILINEAR)
                buf = io.BytesIO()
                img.save(buf, "JPEG", quality=60, optimize=False)
                r = request("POST", "/api/remoto/tela", buf.getvalue(), {"Content-Type": "image/jpeg", "X-Width": str(mon["width"]), "X-Height": str(mon["height"])})
                if not r.get("watching"):
                    watching.clear()
            except urllib.error.HTTPError as e:
                log(f"tela: HTTP {e.code}")
                time.sleep(10 if e.code == 401 else 3)
            except Exception as e:  # rede caiu, tela bloqueada etc.: tenta de novo
                log(f"tela: {e!r}")
                time.sleep(3)


def point(e):
    return (screen["left"] + round(e["x"] * (screen["width"] - 1)), screen["top"] + round(e["y"] * (screen["height"] - 1)))


KEYS = {"enter": Key.enter, "esc": Key.esc, "tab": Key.tab, "backspace": Key.backspace, "delete": Key.delete, "up": Key.up, "down": Key.down,
        "left": Key.left, "right": Key.right, "home": Key.home, "end": Key.end, "page_up": Key.page_up, "page_down": Key.page_down,
        "space": Key.space, "win": Key.cmd, "f5": Key.f5, "ctrl": Key.ctrl, "alt": Key.alt, "shift": Key.shift, "f4": Key.f4, "`": "`"}


def press(name):
    k = KEYS.get(name, name)
    keyboard.press(k)
    keyboard.release(k)


def do(e):
    t = e["t"]
    if t in ("click", "dblclick", "right", "move", "down", "up"):
        mouse.position = point(e)
        if t == "click":
            mouse.click(Button.left)
        elif t == "dblclick":
            mouse.click(Button.left, 2)
        elif t == "right":
            mouse.click(Button.right)
        elif t == "down":
            mouse.press(Button.left)
        elif t == "up":
            mouse.release(Button.left)
    elif t == "scroll":
        if "x" in e:
            mouse.position = point(e)
        mouse.scroll(0, -int(e["dy"]))
    elif t == "text":
        keyboard.type(e["s"])
    elif t == "key":
        press(e["k"])
    elif t == "combo":
        parts = e["k"].split("+")
        mods = [KEYS[p] for p in parts[:-1]]
        for m in mods:
            keyboard.press(m)
        press(parts[-1])
        for m in reversed(mods):
            keyboard.release(m)
    watching.set()


def command_loop():
    while True:
        try:
            r = request("GET", "/api/remoto/comandos", timeout=40)
            if r.get("watching"):
                watching.set()
            for e in r.get("events", []):
                try:
                    do(e)
                except Exception as err:
                    log(f"comando {e.get('t')}: {err!r}")
        except urllib.error.HTTPError as e:
            log(f"comandos: HTTP {e.code}")
            time.sleep(10 if e.code == 401 else 3)
        except Exception as e:
            log(f"comandos: {e!r}")
            time.sleep(3)


if __name__ == "__main__":
    os.makedirs(HOME, exist_ok=True)
    log(f"iniciado ({sys.executable})")
    threading.Thread(target=screen_loop, daemon=True).start()
    command_loop()
