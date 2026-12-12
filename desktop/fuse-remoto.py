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
                    r = request("POST", "/api/remoto/tela", b"", {"Content-Type": "image/jpeg", "X-Cursor": cursor_header()})
                    if r.get("watching"):
                        watching.set()
                        last = None
                    else:
                        time.sleep(3)
                    continue
                shot = sct.grab(mon)
                digest = hashlib.md5(shot.rgb).hexdigest() + cursor_header()
                if digest == last:
                    time.sleep(0.12)
                    continue
                last = digest
                img = Image.frombytes("RGB", shot.size, shot.rgb)
                if img.width > MAX_W:
                    img = img.resize((MAX_W, round(img.height * MAX_W / img.width)), Image.BILINEAR)
                buf = io.BytesIO()
                img.save(buf, "JPEG", quality=60, optimize=False)
                r = request("POST", "/api/remoto/tela", buf.getvalue(), {"Content-Type": "image/jpeg", "X-Width": str(mon["width"]), "X-Height": str(mon["height"]), "X-Cursor": cursor_header()})
                if not r.get("watching"):
                    watching.clear()
            except urllib.error.HTTPError as e:
                log(f"tela: HTTP {e.code}")
                time.sleep(10 if e.code == 401 else 3)
            except Exception as e:  # rede caiu, tela bloqueada etc.: tenta de novo
                log(f"tela: {e!r}")
                time.sleep(3)


def cursor_header():
    """Posição real do mouse (0 a 1), para a seta do celular ficar onde o mouse está."""
    try:
        x, y = mouse.position
        return f"{(x - screen['left']) / max(1, screen['width'] - 1):.4f},{(y - screen['top']) / max(1, screen['height'] - 1):.4f}"
    except Exception:
        return ""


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
        if t != "move":
            time.sleep(0.06)  # o Windows (barra de tarefas, menus) precisa "ver" o mouse parado antes do clique
        if t in ("click", "dblclick", "right"):
            btn = Button.right if t == "right" else Button.left
            for i in range(2 if t == "dblclick" else 1):
                mouse.press(btn)
                time.sleep(0.04)
                mouse.release(btn)
                if i == 0 and t == "dblclick":
                    time.sleep(0.07)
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
    elif t == "conta":
        use_account(e["email"])
    elif t == "conta_login":
        threading.Thread(target=login_with_profile, args=(e["perfil"],), daemon=True).start()
    elif t == "combo":
        parts = e["k"].split("+")
        mods = [KEYS[p] for p in parts[:-1]]
        for m in mods:
            keyboard.press(m)
        press(parts[-1])
        for m in reversed(mods):
            keyboard.release(m)
    watching.set()


# ---- Contas do Claude Code: troca com um toque no painel (o dono escolhe a conta) ----
CLAUDE_CRED = os.path.join(os.path.expanduser("~"), ".claude", ".credentials.json")
CLAUDE_CFG = os.path.join(os.path.expanduser("~"), ".claude.json")
ACCOUNTS = os.path.join(HOME, "contas")


def write_atomic(path, text):
    tmp = path + ".fuse-tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(tmp, path)


def current_account():
    try:
        with open(CLAUDE_CFG, encoding="utf-8") as f:
            return json.load(f).get("oauthAccount") or None
    except (OSError, ValueError):
        return None


def account_file(email):
    return os.path.join(ACCOUNTS, hashlib.sha256(email.lower().encode()).hexdigest()[:24] + ".json")


def snapshot():
    """Guarda o login atual (credenciais + dados da conta). Chamado sempre: tokens renovados ficam salvos."""
    acc = current_account()
    if not acc or not acc.get("emailAddress") or not os.path.exists(CLAUDE_CRED):
        return
    with open(CLAUDE_CRED, encoding="utf-8") as f:
        cred = f.read()
    os.makedirs(ACCOUNTS, exist_ok=True)
    path = account_file(acc["emailAddress"])
    google = None
    try:
        with open(path, encoding="utf-8") as f:
            google = json.load(f).get("google")
    except (OSError, ValueError):
        pass
    data = json.dumps({"email": acc["emailAddress"], "name": acc.get("displayName"), "google": google, "credentials": cred, "oauthAccount": acc})
    try:
        with open(path, encoding="utf-8") as f:
            if f.read() == data:
                return
    except OSError:
        pass
    write_atomic(path, data)


def accounts():
    out = []
    for name in sorted(os.listdir(ACCOUNTS)) if os.path.isdir(ACCOUNTS) else []:
        try:
            with open(os.path.join(ACCOUNTS, name), encoding="utf-8") as f:
                d = json.load(f)
            out.append({"email": d["email"], "name": d.get("google") or d.get("name")})
        except (OSError, ValueError, KeyError):
            pass
    return out


# ---- Entrar numa conta: o login abre no perfil do Chrome daquela conta Google (nunca no último Chrome aberto) ----
INSTANCES = os.path.join(os.path.expanduser("~"), ".claude-contas")
login_state = {"perfil": None, "estado": None, "msg": None}


def claude_exe():
    import glob
    found = sorted(glob.glob(os.path.join(os.path.expanduser("~"), ".vscode", "extensions", "anthropic.claude-code-*", "resources", "native-binary", "claude.exe")))
    return found[-1] if found else None


def chrome_exe():
    for base in (os.environ.get("PROGRAMFILES"), os.environ.get("PROGRAMFILES(X86)"), os.environ.get("LOCALAPPDATA")):
        p = base and os.path.join(base, "Google", "Chrome", "Application", "chrome.exe")
        if p and os.path.exists(p):
            return p
    return None


def chrome_profiles():
    try:
        with open(os.path.join(os.environ["LOCALAPPDATA"], "Google", "Chrome", "User Data", "Local State"), encoding="utf-8") as f:
            cache = json.load(f)["profile"]["info_cache"]
        return sorted(({"perfil": d, "nome": i.get("name"), "email": i.get("user_name")} for d, i in cache.items() if i.get("user_name")), key=lambda x: x["email"])
    except (OSError, ValueError, KeyError):
        return []


def import_instance(cfg_dir, google=None):
    """Depois do login numa pasta própria, guarda a conta junto das outras (para trocar no VS Code)."""
    with open(os.path.join(cfg_dir, ".credentials.json"), encoding="utf-8") as f:
        cred = f.read()
    with open(os.path.join(cfg_dir, ".claude.json"), encoding="utf-8") as f:
        acc = json.load(f)["oauthAccount"]
    os.makedirs(ACCOUNTS, exist_ok=True)
    write_atomic(account_file(acc["emailAddress"]), json.dumps({"email": acc["emailAddress"], "name": acc.get("displayName"), "google": google, "credentials": cred, "oauthAccount": acc}))
    return acc["emailAddress"]


def login_with_profile(perfil):
    """Roda "claude auth login" numa pasta só desta conta e abre a autorização no perfil certo do Chrome."""
    import subprocess
    exe, chrome = claude_exe(), chrome_exe()
    email_perfil = next((p["email"] for p in chrome_profiles() if p["perfil"] == perfil), None)
    login_state.update(perfil=perfil, estado="aguardando", msg=f"Toque em Autorizar no Chrome da conta {email_perfil}")
    report()
    try:
        if not exe or not chrome or not email_perfil:
            raise RuntimeError("não achei o Claude Code ou o Chrome deste perfil")
        cfg_dir = os.path.join(INSTANCES, "".join(c for c in perfil if c.isalnum()))
        os.makedirs(cfg_dir, exist_ok=True)
        opener = os.path.join(HOME, "abrir-login.cmd")
        with open(opener, "w", encoding="ascii") as f:
            f.write(f'@start "" "{chrome}" --profile-directory="{perfil}" %1\r\n')
        env = {**os.environ, "CLAUDE_CONFIG_DIR": cfg_dir, "BROWSER": opener}
        r = subprocess.run([exe, "auth", "login", "--email", email_perfil], env=env, capture_output=True, text=True, timeout=600, creationflags=0x08000000)
        if r.returncode != 0 or not os.path.exists(os.path.join(cfg_dir, ".credentials.json")):
            raise RuntimeError((r.stdout + r.stderr).strip().splitlines()[-1][:200] if (r.stdout + r.stderr).strip() else "login não concluído")
        email = import_instance(cfg_dir, email_perfil)
        login_state.update(estado="ok", msg=f"Conta {email} pronta para usar")
        log(f"login ok: {email} (perfil {perfil})")
    except Exception as e:
        login_state.update(estado="erro", msg=str(e)[:200])
        log(f"login {perfil}: {e!r}")
    report()


def report():
    acc = current_account() or {}
    try:
        request("POST", "/api/remoto/contas", json.dumps({"atual": acc.get("emailAddress"), "contas": accounts(), "perfis": chrome_profiles(), "login": login_state}).encode(), {"Content-Type": "application/json"})
    except Exception as e:
        log(f"contas: {e!r}")


def vscode_windows():
    """Janelas abertas do VS Code (todas as pastas)."""
    import ctypes
    from ctypes import wintypes
    u = ctypes.windll.user32
    found = []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def cb(h, _):
        if u.IsWindowVisible(h):
            n = u.GetWindowTextLengthW(h)
            b = ctypes.create_unicode_buffer(n + 1)
            u.GetWindowTextW(h, b, n + 1)
            if b.value.endswith("Visual Studio Code"):
                found.append(h)
        return True

    u.EnumWindows(cb, 0)
    return found


def reload_vscode():
    """Recarrega TODAS as janelas do VS Code: cada uma volta com o novo login (e o Remote Control, que liga sozinho)."""
    import ctypes
    u = ctypes.windll.user32
    for h in vscode_windows():
        u.ShowWindow(h, 9)
        u.keybd_event(0x12, 0, 0, 0)  # Alt: o Windows só deixa trazer janela para a frente assim
        u.SetForegroundWindow(h)
        u.keybd_event(0x12, 0, 2, 0)
        time.sleep(0.9)
        for k in (Key.ctrl, Key.shift):
            keyboard.press(k)
        press("p")
        for k in (Key.shift, Key.ctrl):
            keyboard.release(k)
        time.sleep(0.8)
        keyboard.type("Developer: Reload Window")
        time.sleep(0.6)
        press("enter")
        time.sleep(2.5)


def use_account(email):
    snapshot()  # o login atual (com o token mais novo) fica guardado antes de trocar
    with open(account_file(email), encoding="utf-8") as f:
        d = json.load(f)
    write_atomic(CLAUDE_CRED, d["credentials"])
    for _ in range(3):  # o Claude Code aberto pode regravar o arquivo: confere e escreve de novo
        with open(CLAUDE_CFG, encoding="utf-8") as f:
            cfg = json.load(f)
        cfg["oauthAccount"] = d["oauthAccount"]
        write_atomic(CLAUDE_CFG, json.dumps(cfg, indent=2, ensure_ascii=False))
        time.sleep(1.5)
        if (current_account() or {}).get("emailAddress", "").lower() == email.lower():
            break
    log(f"conta trocada para {email}")
    reload_vscode()
    report()


def accounts_loop():
    while True:
        try:
            snapshot()
            report()
        except Exception as e:
            log(f"contas: {e!r}")
        time.sleep(60)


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
    threading.Thread(target=accounts_loop, daemon=True).start()
    command_loop()
