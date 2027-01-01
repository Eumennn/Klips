"""
KLIPS — Local Media & Windows Clipboard Helper
Acts as a silent companion service for the KLIPS Chrome Extension.
Provides real yt-dlp downloading with FFmpeg HD merge and direct CF_HDROP clipboard injection.
Always produces H.264/AAC with +faststart for instant WhatsApp, Discord & Telegram pasting.
"""

import os
import struct
import sys
import json
import shutil
import hashlib
import contextlib
import importlib.abc
import importlib.machinery
import encodings.idna  # Required by http.server -> socket.getfqdn() in PyInstaller builds


# ── yt-dlp updates ──────────────────────────────────────────────────────────────────────────
# Sites (YouTube above all) break yt-dlp every few weeks, but the helper exe is rebuilt rarely
# (a new unsigned exe has to earn Smart App Control / SmartScreen reputation again). So the
# helper keeps yt-dlp's official pure-Python release (a zip) next to it and loads that instead
# of the bundled copy once it has passed a self-test. See check_ytdlp_update().
def _klips_data_dir():
    if sys.platform.startswith("win"):
        return os.path.join(os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"), "KLIPS")
    if sys.platform == "darwin":
        return os.path.expanduser("~/Library/Application Support/KLIPS")
    return os.path.join(os.environ.get("XDG_DATA_HOME") or os.path.expanduser("~/.local/share"), "KLIPS")


YTDLP_UPDATE_DIR = os.path.join(_klips_data_dir(), "yt-dlp-update")
YTDLP_UPDATE_ZIP = os.path.join(YTDLP_UPDATE_DIR, "yt-dlp.zip")
YTDLP_UPDATE_STATE = os.path.join(YTDLP_UPDATE_DIR, "state.json")
YTDLP_ACTIVE_ZIP = None


def _sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _ytdlp_update_state():
    try:
        with open(YTDLP_UPDATE_STATE, encoding="utf-8") as f:
            st = json.load(f)
        return st if isinstance(st, dict) else {}
    except Exception:
        return {}


# yt_dlp_ejs solves YouTube's JavaScript challenge; without it YouTube may slow the download down
_YTDLP_PACKAGES = ("yt_dlp", "yt_dlp_ejs")


class _YtDlpZipFinder(importlib.abc.MetaPathFinder):
    """Serve yt_dlp (and yt_dlp_ejs) from the updated zip, ahead of the frozen bundle
    (PyInstaller's own finder would otherwise win, whatever the order of sys.path)."""

    def __init__(self, zip_path):
        self.zip_path = zip_path

    def find_spec(self, fullname, path=None, target=None):
        top = fullname.partition(".")[0]
        if top not in _YTDLP_PACKAGES:
            return None
        if fullname == top:
            search = [self.zip_path]
        else:
            parent = sys.modules.get(fullname.rpartition(".")[0])
            search = [p for p in (getattr(parent, "__path__", None) or []) if str(p).startswith(self.zip_path)]
            if not search:
                return None
        return importlib.machinery.PathFinder.find_spec(fullname, search)


def _activate_ytdlp_zip(zip_path):
    """Switch the yt_dlp package to `zip_path` (None = the bundled copy). Callers make sure no
    download is running (see _YtDlpUse)."""
    global YTDLP_ACTIVE_ZIP
    sys.meta_path[:] = [f for f in sys.meta_path if not isinstance(f, _YtDlpZipFinder)]
    for name in [m for m in sys.modules if m.partition(".")[0] in _YTDLP_PACKAGES]:
        sys.modules.pop(name, None)
    if zip_path:
        sys.meta_path.insert(0, _YtDlpZipFinder(zip_path))
    YTDLP_ACTIVE_ZIP = zip_path


if os.environ.get("KLIPS_YTDLP_CANDIDATE"):
    _activate_ytdlp_zip(os.environ["KLIPS_YTDLP_CANDIDATE"])     # self-test of a new download
elif not os.environ.get("KLIPS_NO_YTDLP_UPDATE"):
    try:
        _st = _ytdlp_update_state()
        if _st.get("good") and os.path.isfile(YTDLP_UPDATE_ZIP) and _sha256_file(YTDLP_UPDATE_ZIP) == _st.get("sha256"):
            _activate_ytdlp_zip(YTDLP_UPDATE_ZIP)
    except Exception:
        pass

if len(sys.argv) >= 3 and sys.argv[1] == "--yt-dlp-selftest":
    # Import what a clip needs and write the result to a file (windowed builds have no stdout)
    try:
        import yt_dlp
        from yt_dlp.extractor import gen_extractor_classes
        import yt_dlp.postprocessor  # noqa: F401
        _n = len(list(gen_extractor_classes()))
        with yt_dlp.YoutubeDL({"quiet": True, "no_warnings": True}):
            pass
        _res = {"version": yt_dlp.version.__version__, "file": os.path.abspath(yt_dlp.__file__), "extractors": _n}
        _code = 0
    except BaseException as e:   # noqa: BLE001 — anything at all means "don't use this build"
        _res, _code = {"error": repr(e)[:500]}, 1
    try:
        with open(sys.argv[2], "w", encoding="utf-8") as f:
            json.dump(_res, f)
    except Exception:
        _code = 1
    sys.exit(_code)

if len(sys.argv) >= 2 and sys.argv[1] == "--yt-dlp":
    try:
        import yt_dlp
        yt_dlp.main(sys.argv[2:])
    except SystemExit as e:
        sys.exit(e.code if isinstance(e.code, int) else 0)
    sys.exit(0)

# Guarantee bytecode is never written and remove any rogue __pycache__ immediately
os.environ["PYTHONDONTWRITEBYTECODE"] = "1"
sys.dont_write_bytecode = True

IS_FROZEN = getattr(sys, "frozen", False)
current_dir = os.path.dirname(os.path.abspath(sys.executable)) if IS_FROZEN else os.path.dirname(os.path.abspath(__file__))
BUNDLE_DIR = getattr(sys, "_MEIPASS", current_dir)
if not IS_FROZEN:
    pycache_dir = os.path.join(current_dir, "__pycache__")
    if os.path.exists(pycache_dir):
        try:
            shutil.rmtree(pycache_dir, ignore_errors=True)
        except Exception:
            pass

import http.server
import json
import subprocess
import tempfile
import urllib.parse
import urllib.request
import urllib.error
import time
import re
import threading
import socket
import platform
import plistlib
import uuid

IS_WINDOWS = sys.platform.startswith("win")
IS_MAC = sys.platform == "darwin"
IS_LINUX = sys.platform.startswith("linux")

# A frozen Python on macOS has no usable system CA store, so every HTTPS request (yt-dlp,
# direct stream downloads) failed with CERTIFICATE_VERIFY_FAILED. Point OpenSSL at certifi.
if IS_FROZEN or IS_MAC:
    try:
        import certifi
        os.environ.setdefault("SSL_CERT_FILE", certifi.where())
        os.environ.setdefault("REQUESTS_CA_BUNDLE", certifi.where())
    except Exception:
        pass

# Suppress console window flashes for all subprocess calls on Windows
CREATE_NO_WINDOW = 0x08000000 if IS_WINDOWS else 0
_SUBPROCESS_FLAGS = {"creationflags": CREATE_NO_WINDOW} if IS_WINDOWS else {}

if IS_WINDOWS:
    try:
        import winreg
        import ctypes
        from ctypes import wintypes
    except ImportError:
        winreg = None
        ctypes = None
        wintypes = None
else:
    winreg = None
    ctypes = None
    wintypes = None

# Auto-install any missing core dependencies on first launch (Windows script mode only; frozen & macOS handled by installer)
def ensure_core_packages():
    if IS_FROZEN:
        return
    if IS_WINDOWS:
        missing = []
        try:
            import yt_dlp
        except ImportError:
            missing.append("yt-dlp")
        try:
            import imageio_ffmpeg
        except ImportError:
            missing.append("imageio-ffmpeg")
        try:
            import PIL
        except ImportError:
            missing.append("Pillow")
        try:
            import pystray
        except ImportError:
            missing.append("pystray")

        if missing:
            try:
                subprocess.run([sys.executable, "-m", "pip", "install", *missing, "--quiet", "--no-warn-script-location"], check=False, **_SUBPROCESS_FLAGS)
            except Exception:
                pass

ensure_core_packages()

# Force UTF-8 encoding for Windows console
if sys.stdout and hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if sys.stderr and hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")

PORT = 48123
KLIPS_DIR = os.path.join(tempfile.gettempdir(), "KLIPS")
os.makedirs(KLIPS_DIR, exist_ok=True)

def cleanup_temp_files(max_age_seconds=600, max_files=5, max_total_bytes=120 * 1024 * 1024):
    """
    Automatic Temp Cleaner:
    Guarantees zero PC disk buildup by automatically sweeping old temporary video files.
    - Preserves the active clip so user has ample time (10 min) to paste (Ctrl+V) into WhatsApp/Discord.
    - Limits total cached clips to max 5 files and 120 MB.
    - Automatically purges anything older than 10 minutes.
    """
    if not os.path.exists(KLIPS_DIR):
        return

    now = time.time()
    try:
        files = []
        for f in os.listdir(KLIPS_DIR):
            fpath = os.path.join(KLIPS_DIR, f)
            if os.path.isfile(fpath) and f.endswith((".mp4", ".mkv", ".webm", ".mp3", ".m4a", ".part", ".tmp")):
                try:
                    mtime = os.path.getmtime(fpath)
                    size = os.path.getsize(fpath)
                    files.append((fpath, mtime, size))
                except Exception:
                    pass

        # Sort newest first
        files.sort(key=lambda x: x[1], reverse=True)

        total_size = 0
        for i, (fpath, mtime, size) in enumerate(files):
            age = now - mtime
            should_delete = False

            if i >= max_files:
                should_delete = True
            elif age > max_age_seconds and i > 0:
                should_delete = True
            elif total_size + size > max_total_bytes and i > 0:
                should_delete = True

            if should_delete:
                try:
                    os.remove(fpath)
                    print(f"🧹 [KLIPS Auto-Clean] Removed expired temp file: {os.path.basename(fpath)}")
                except Exception:
                    pass
            else:
                total_size += size
        # Sweep orphaned post-card PNGs (e.g. from /clean or an earlier helper run)
        active_cards = set()
        if max_files == 0:
            POST_CARDS.clear()
        else:
            active_cards = {os.path.abspath(p) for _, p in POST_CARDS.values() if p}
        for f in os.listdir(KLIPS_DIR):
            if not (f.startswith("card_") and f.endswith(".png")):
                continue
            fpath = os.path.join(KLIPS_DIR, f)
            if not os.path.isfile(fpath) or os.path.abspath(fpath) in active_cards:
                continue
            try:
                if max_files == 0 or (now - os.path.getmtime(fpath)) > max_age_seconds:
                    os.remove(fpath)
                    print(f"🧹 [KLIPS Auto-Clean] Removed expired post card: {f}")
            except Exception:
                pass
    except Exception as e:
        print(f"⚠️ [KLIPS Auto-Clean] Error: {e}")

def periodic_cleanup_loop():
    """Silent daemon thread running every 30 seconds to keep Temp clean"""
    while True:
        time.sleep(30)
        cleanup_temp_files()

# Locate FFmpeg for WhatsApp/Discord compatible H.264/AAC faststart merging and MP3 conversion
FFMPEG_PATH = None
try:
    import imageio_ffmpeg
    FFMPEG_PATH = imageio_ffmpeg.get_ffmpeg_exe()
    print(f"🎬 [KLIPS] FFmpeg detected: {FFMPEG_PATH}")
except Exception:
    FFMPEG_PATH = None

if not FFMPEG_PATH:
    which_ffmpeg = shutil.which("ffmpeg")
    if which_ffmpeg:
        FFMPEG_PATH = which_ffmpeg
        print(f"🎬 [KLIPS] FFmpeg detected (PATH): {FFMPEG_PATH}")

if not FFMPEG_PATH:
    fallback_paths = [
        "/opt/homebrew/bin/ffmpeg",
        "/usr/local/bin/ffmpeg",
        "/usr/bin/ffmpeg",
        os.path.expanduser("~/homebrew/bin/ffmpeg"),
        os.path.expanduser("~/.local/bin/ffmpeg"),
        os.path.join(current_dir, "ffmpeg"),
        r"C:\Users\pc\AppData\Local\Programs\Python\Python312\Lib\site-packages\imageio_ffmpeg\binaries\ffmpeg-win-x86_64-v7.1.exe",
        r"C:\Users\pc\miniconda3\Lib\site-packages\imageio_ffmpeg\binaries\ffmpeg-win-x86_64-v7.1.exe",
    ]
    for p in fallback_paths:
        if os.path.exists(p):
            FFMPEG_PATH = p
            print(f"🎬 [KLIPS] FFmpeg detected (fallback): {FFMPEG_PATH}")
            break

if not FFMPEG_PATH:
    # Scan Python environment site-packages for bundled imageio-ffmpeg binaries
    try:
        import site
        sp_dirs = site.getsitepackages() if hasattr(site, "getsitepackages") else []
        if hasattr(site, "getusersitepackages"):
            sp_dirs.append(site.getusersitepackages())
        for sp in sp_dirs:
            bin_dir = os.path.join(sp, "imageio_ffmpeg", "binaries")
            if os.path.isdir(bin_dir):
                for f in os.listdir(bin_dir):
                    if f.startswith("ffmpeg"):
                        cand = os.path.join(bin_dir, f)
                        if os.path.isfile(cand) and (cand.endswith(".exe") or os.access(cand, os.X_OK)):
                            FFMPEG_PATH = cand
                            print(f"🎬 [KLIPS] FFmpeg detected (site-packages scan): {FFMPEG_PATH}")
                            break
            if FFMPEG_PATH:
                break
    except Exception:
        pass

if not FFMPEG_PATH:
    print("⚠️ [KLIPS] FFmpeg not found, falling back to progressive streams.")
elif not IS_WINDOWS and not os.access(FFMPEG_PATH, os.X_OK):
    # Bundled as a data file, the FFmpeg binary can be extracted without its exec bit on macOS
    try:
        os.chmod(FFMPEG_PATH, 0o755)
    except OSError:
        pass


def _prepare_ffmpeg_dir():
    """Directory that contains FFmpeg under the exact name yt-dlp looks for.

    imageio-ffmpeg ships the binary as e.g. "ffmpeg-win-x86_64-v9.0.2.exe". Given that file,
    yt-dlp searches its folder for "ffmpeg.exe", doesn't find it and reports "ffmpeg is not
    installed" — so YouTube range clips (--download-sections), MP3 extraction and format merging
    all failed. Expose it as ffmpeg(.exe) in a stable folder (hard link, or copy as fallback)."""
    if not FFMPEG_PATH:
        return None
    exe = "ffmpeg.exe" if IS_WINDOWS else "ffmpeg"
    if os.path.basename(FFMPEG_PATH).lower() == exe:
        return os.path.dirname(FFMPEG_PATH)
    target_dir = os.path.join(tempfile.gettempdir(), "KLIPS-ffmpeg")
    target = os.path.join(target_dir, exe)
    try:
        os.makedirs(target_dir, exist_ok=True)
        if not (os.path.exists(target) and os.path.getsize(target) == os.path.getsize(FFMPEG_PATH)):
            if os.path.exists(target):
                os.remove(target)
            try:
                os.link(FFMPEG_PATH, target)
            except OSError:
                shutil.copy2(FFMPEG_PATH, target)
            if not IS_WINDOWS:
                os.chmod(target, 0o755)
        return target_dir
    except OSError as e:
        print(f"⚠️ [KLIPS] Could not prepare ffmpeg for yt-dlp: {e}")
        return None


FFMPEG_DIR = _prepare_ffmpeg_dir()
if FFMPEG_DIR:
    # yt-dlp's partial-download check (FFmpegFD.available) ignores --ffmpeg-location and only
    # searches PATH ("Fixme" in yt_dlp/downloader/external.py), so YouTube range clips failed with
    # "ffmpeg is not installed". Put our ffmpeg first on PATH for this process.
    os.environ["PATH"] = FFMPEG_DIR + os.pathsep + os.environ.get("PATH", "")

# Win32 Clipboard Definitions
CF_HDROP = 15
GHND = 0x0042

TRAY_ICON = None
IS_ACTIVE = True
IMG_ACTIVE = None
IMG_INACTIVE = None

def get_tray_images():
    global IMG_ACTIVE, IMG_INACTIVE
    if IMG_ACTIVE is not None and IMG_INACTIVE is not None:
        return IMG_ACTIVE, IMG_INACTIVE
    try:
        from PIL import Image, ImageOps
        icon_path = os.path.join(BUNDLE_DIR, "icons", "icon48.png")
        if not os.path.exists(icon_path):
            icon_path = os.path.join(current_dir, "icons", "icon48.png")
        if not os.path.exists(icon_path):
            icon_path = os.path.join(BUNDLE_DIR, "icons", "icon128.png")
        if not os.path.exists(icon_path):
            icon_path = os.path.join(current_dir, "icons", "icon128.png")
        if os.path.exists(icon_path):
            IMG_ACTIVE = Image.open(icon_path).convert("RGBA")
            r, g, b, a = IMG_ACTIVE.split()
            gray = ImageOps.grayscale(IMG_ACTIVE.convert("RGB"))
            dim_a = a.point(lambda p: int(p * 0.75))
            IMG_INACTIVE = Image.merge("RGBA", (gray, gray, gray, dim_a))
    except Exception as e:
        print(f"Icon generation error: {e}")

    # Fallback to programmatic icon if file load fails
    if IMG_ACTIVE is None:
        try:
            from PIL import Image
            IMG_ACTIVE = Image.new("RGBA", (32, 32), (168, 85, 247, 255))
            IMG_INACTIVE = Image.new("RGBA", (32, 32), (100, 100, 100, 200))
        except Exception:
            pass

    return IMG_ACTIVE, IMG_INACTIVE

def toggle_active_state(icon=None, item=None, notify=True):
    """notify=False when the switch was flipped in the KLIPS window: the window already shows it."""
    global IS_ACTIVE, TRAY_ICON
    target = icon or TRAY_ICON
    IS_ACTIVE = not IS_ACTIVE
    act_img, inact_img = get_tray_images()
    if target:
        if IS_ACTIVE:
            if act_img:
                target.icon = act_img
            target.title = ui("tipOn")
            if notify:
                notify_user(ui("onTitle"), ui("onMsg"))
        else:
            if inact_img:
                target.icon = inact_img
            target.title = ui("tipOff")
            if notify:
                notify_user(ui("offTitle"), ui("offMsg"))
        try:
            target.update_menu()
        except Exception:
            pass

# ---------------------------------------------------------------------------
# Tray menu / notification language. Same choice as the extension: the installer writes
# extension/lang.json, and the extension reports later changes with /health?lang=xx.
# (Error messages sent to the extension stay Turkish: the extension translates those.)
# ---------------------------------------------------------------------------
UI_LANGS = ("en", "tr", "es", "it", "fr", "de")
UI_TEXT = {
    "tipOn":          ("KLIPS — On", "KLIPS — Aktif (Açık)", "KLIPS — Activado", "KLIPS — Attivo", "KLIPS — Activé", "KLIPS — An"),
    "tipOff":         ("KLIPS — Off (paused)", "KLIPS — Kapalı (Duraklatıldı)", "KLIPS — Desactivado (en pausa)", "KLIPS — Disattivato (in pausa)", "KLIPS — Désactivé (en pause)", "KLIPS — Aus (pausiert)"),
    "onTitle":        ("KLIPS is on", "KLIPS açık", "KLIPS está activado", "KLIPS è attivo", "KLIPS est activé", "KLIPS ist an"),
    "onMsg":          ("Videos copy with one click again.", "Videoları yine tek tıkla kopyalayabilirsin.", "Ya puedes volver a copiar vídeos con un clic.", "Puoi di nuovo copiare i video con un clic.", "Vous pouvez de nouveau copier des vidéos en un clic.", "Videos lassen sich wieder mit einem Klick kopieren."),
    "offTitle":       ("KLIPS is paused", "KLIPS duraklatıldı", "KLIPS está en pausa", "KLIPS è in pausa", "KLIPS est en pause", "KLIPS ist pausiert"),
    "offMsg":         ("Videos are not copied. To turn it back on, right-click the icon and choose Resume.", "Videolar kopyalanmaz. Tekrar açmak için simgeye sağ tıkla, Devam et'i seç.", "No se copian vídeos. Para reanudar, haz clic derecho en el icono y elige Reanudar.", "I video non vengono copiati. Per riprendere, clic destro sull'icona e scegli Riprendi.", "Aucune vidéo n'est copiée. Pour reprendre, clic droit sur l'icône puis Reprendre.", "Es werden keine Videos kopiert. Zum Fortsetzen Rechtsklick auf das Symbol und Fortsetzen wählen."),
    "statusOn":       ("⏸️ Pause KLIPS", "⏸️ KLIPS'i duraklat", "⏸️ Pausar KLIPS", "⏸️ Metti in pausa KLIPS", "⏸️ Mettre KLIPS en pause", "⏸️ KLIPS pausieren"),
    "statusOff":      ("▶️ Resume (paused now)", "▶️ Devam et (şu an duraklatıldı)", "▶️ Reanudar (ahora en pausa)", "▶️ Riprendi (ora in pausa)", "▶️ Reprendre (en pause)", "▶️ Fortsetzen (gerade pausiert)"),
    "menuOpen":       ("🪟 Open KLIPS", "🪟 KLIPS'i Aç", "🪟 Abrir KLIPS", "🪟 Apri KLIPS", "🪟 Ouvrir KLIPS", "🪟 KLIPS öffnen"),
    "menuSetup":      ("⚙️ Setup and settings", "⚙️ Kurulum ve ayarlar", "⚙️ Instalación y ajustes", "⚙️ Installazione e impostazioni", "⚙️ Installation et paramètres", "⚙️ Einrichtung und Einstellungen"),
    "menuFolder":     ("📁 Open the clips folder (temp)", "📁 Klipler Klasörünü Aç (Temp)", "📁 Abrir la carpeta de clips (temporal)", "📁 Apri la cartella delle clip (temporanea)", "📁 Ouvrir le dossier des clips (temporaire)", "📁 Clip-Ordner öffnen (temporär)"),
    "menuAutostart":  ("🚀 Start with the computer", "🚀 Bilgisayarla Birlikte Başlat", "🚀 Iniciar con el ordenador", "🚀 Avvia con il computer", "🚀 Lancer au démarrage", "🚀 Mit dem Computer starten"),
    "menuClean":      ("🧹 Delete temporary clips", "🧹 Geçici Hafızayı Temizle", "🧹 Borrar clips temporales", "🧹 Elimina le clip temporanee", "🧹 Supprimer les clips temporaires", "🧹 Temporäre Clips löschen"),
    "menuExit":       ("❌ Quit", "❌ Çıkış", "❌ Salir", "❌ Esci", "❌ Quitter", "❌ Beenden"),
    "cleaned":        ("Temporary video files deleted.", "Geçici video dosyaları temizlendi.", "Se han borrado los archivos de vídeo temporales.", "File video temporanei eliminati.", "Fichiers vidéo temporaires supprimés.", "Temporäre Videodateien gelöscht."),
    "autostartOn":    ("KLIPS will start when you sign in.", "Bilgisayar açıldığında otomatik başlama aktif edildi.", "KLIPS se iniciará al iniciar sesión.", "KLIPS si avvierà all'accesso.", "KLIPS démarrera à l'ouverture de session.", "KLIPS startet bei der Anmeldung."),
    "autostartOff":   ("Start with the computer turned off.", "Otomatik başlama kapatıldı.", "Inicio automático desactivado.", "Avvio automatico disattivato.", "Démarrage automatique désactivé.", "Autostart ausgeschaltet."),
    "updated":        ("KLIPS was updated to {v}.", "KLIPS {v} sürümüne güncellendi.", "KLIPS se ha actualizado a la versión {v}.", "KLIPS è stato aggiornato alla versione {v}.", "KLIPS a été mis à jour vers la version {v}.", "KLIPS wurde auf {v} aktualisiert."),
    "readyTitle":     ("KLIPS is ready ⚡", "KLIPS Hazır! ⚡", "KLIPS está listo ⚡", "KLIPS è pronto ⚡", "KLIPS est prêt ⚡", "KLIPS ist bereit ⚡"),
    "readyMsg":       ("Running in the system tray. Copy any video with one click.", "Sistem tepsisinde aktif. Videolar tek tıkla panoya kopyalanabilir.", "Funcionando en la bandeja del sistema. Copia cualquier vídeo con un clic.", "In esecuzione nell'area di notifica. Copia qualsiasi video con un clic.", "Actif dans la zone de notification. Copiez une vidéo en un clic.", "Läuft im Infobereich. Kopiere jedes Video mit einem Klick."),
}


def _initial_ui_lang():
    try:
        with open(os.path.join(current_dir, "extension", "lang.json"), encoding="utf-8") as f:
            lang = str(json.load(f).get("lang", "")).lower()
        if lang in UI_LANGS:
            return lang
    except Exception:
        pass
    return "en"


UI_LANG = _initial_ui_lang()


def ui(key):
    return UI_TEXT[key][UI_LANGS.index(UI_LANG)]


def set_ui_lang(lang):
    """Called when the extension reports its language; refreshes the tray menu and tooltip."""
    global UI_LANG
    lang = (lang or "").lower()[:2]
    if lang not in UI_LANGS or lang == UI_LANG:
        return
    UI_LANG = lang
    if TRAY_ICON:
        try:
            TRAY_ICON.title = ui("tipOn") if IS_ACTIVE else ui("tipOff")
            TRAY_ICON.update_menu()
        except Exception:
            pass


def notify_user(title, message):
    if IS_MAC:
        try:
            ct = title.replace('\\', '\\\\').replace('"', '\\"')
            cm = message.replace('\\', '\\\\').replace('"', '\\"')
            subprocess.run(["osascript", "-e", f'display notification "{cm}" with title "{ct}"'], capture_output=True, timeout=3)
            return
        except Exception:
            pass
    if TRAY_ICON and hasattr(TRAY_ICON, "notify"):
        try:
            TRAY_ICON.notify(title=title, message=message)
        except Exception:
            pass

RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
APP_NAME = "KLIPS_Companion"
LAUNCH_AGENT_LABEL = "com.klips.helper"
LAUNCH_AGENT_DIR = os.path.expanduser("~/Library/LaunchAgents")
LAUNCH_AGENT_PLIST = os.path.join(LAUNCH_AGENT_DIR, LAUNCH_AGENT_LABEL + ".plist")

def is_autostart_enabled():
    if IS_WINDOWS and winreg:
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_READ) as key:
                val, _ = winreg.QueryValueEx(key, APP_NAME)
                return bool(val)
        except Exception:
            return False
    elif IS_MAC:
        return os.path.exists(LAUNCH_AGENT_PLIST)
    return False

def set_autostart(enable=True):
    if IS_WINDOWS and winreg:
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_SET_VALUE) as key:
                if enable:
                    # --background: start quietly at sign-in, without opening the app window
                    if IS_FROZEN:
                        cmd = f'"{sys.executable}" --background'
                    else:
                        pythonw = sys.executable
                        if pythonw.endswith("python.exe"):
                            pythonw = pythonw[:-10] + "pythonw.exe"
                        script_path = os.path.abspath(__file__)
                        cmd = f'"{pythonw}" -u -B "{script_path}" --background'
                    winreg.SetValueEx(key, APP_NAME, 0, winreg.REG_SZ, cmd)
                else:
                    try:
                        winreg.DeleteValue(key, APP_NAME)
                    except FileNotFoundError:
                        pass
            return True
        except Exception as e:
            print(f"Autostart error: {e}")
            return False
    elif IS_MAC:
        domain = f"gui/{os.getuid()}"
        job = f"{domain}/{LAUNCH_AGENT_LABEL}"
        try:
            if enable:
                os.makedirs(LAUNCH_AGENT_DIR, exist_ok=True)
                log_path = os.path.join(current_dir, "clip_helper.log")
                prog_args = ([sys.executable] if IS_FROZEN else [sys.executable, "-u", "-B", os.path.abspath(__file__)]) + ["--background"]
                config = {
                    "Label": LAUNCH_AGENT_LABEL,
                    "WorkingDirectory": current_dir,
                    "ProgramArguments": prog_args,
                    "RunAtLoad": True,
                    "KeepAlive": True,
                    "StandardOutPath": log_path,
                    "StandardErrorPath": log_path,
                    "EnvironmentVariables": {"PATH": os.environ["PATH"]},
                }
                with tempfile.NamedTemporaryFile(dir=LAUNCH_AGENT_DIR, delete=False) as plist_file:
                    plistlib.dump(config, plist_file)
                os.replace(plist_file.name, LAUNCH_AGENT_PLIST)

            if subprocess.run(["launchctl", "print", job], capture_output=True).returncode == 0:
                subprocess.run(["launchctl", "bootout", job], check=True)
            if enable:
                subprocess.run(["launchctl", "enable", job], check=True)
                subprocess.run(["launchctl", "bootstrap", domain, LAUNCH_AGENT_PLIST], check=True)
            elif os.path.exists(LAUNCH_AGENT_PLIST):
                os.remove(LAUNCH_AGENT_PLIST)
            return True
        except (OSError, subprocess.SubprocessError) as e:
            print(f"macOS autostart error: {e}", file=sys.stderr)
            return False
    return False

if IS_WINDOWS and ctypes:
    class DROPFILES(ctypes.Structure):
        _fields_ = [
            ("pFiles", wintypes.DWORD),
            ("pt", wintypes.POINT),
            ("fNC", wintypes.BOOL),
            ("fWide", wintypes.BOOL),
        ]
else:
    DROPFILES = None

def copy_file_to_windows_clipboard(file_path):
    """Copies the file to Windows Clipboard using CF_HDROP (native Ctrl+V file paste)"""
    if not (IS_WINDOWS and ctypes and DROPFILES):
        return False

    abs_path = os.path.abspath(file_path)
    if not os.path.exists(abs_path):
        print(f"⚠️ [KLIPS] Cannot copy to clipboard, file does not exist: {abs_path}")
        return False

    try:
        file_bytes = (abs_path + "\0\0").encode("utf-16le")
        dropfiles = DROPFILES()
        dropfiles.pFiles = ctypes.sizeof(DROPFILES)
        dropfiles.fWide = True

        total_size = ctypes.sizeof(DROPFILES) + len(file_bytes)

        user32 = ctypes.windll.user32
        kernel32 = ctypes.windll.kernel32

        kernel32.GlobalAlloc.restype = wintypes.HGLOBAL
        kernel32.GlobalAlloc.argtypes = [wintypes.UINT, ctypes.c_size_t]
        kernel32.GlobalLock.restype = ctypes.c_void_p
        kernel32.GlobalLock.argtypes = [wintypes.HGLOBAL]
        kernel32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]

        user32.OpenClipboard.argtypes = [wintypes.HWND]
        user32.SetClipboardData.argtypes = [wintypes.UINT, wintypes.HANDLE]
        user32.SetClipboardData.restype = wintypes.HANDLE

        h_global = kernel32.GlobalAlloc(GHND, total_size)
        p_global = kernel32.GlobalLock(h_global)

        ctypes.memmove(p_global, ctypes.byref(dropfiles), ctypes.sizeof(DROPFILES))
        ctypes.memmove(p_global + ctypes.sizeof(DROPFILES), file_bytes, len(file_bytes))

        kernel32.GlobalUnlock(h_global)

        def global_from_bytes(data):
            h = kernel32.GlobalAlloc(GHND, len(data))
            p = kernel32.GlobalLock(h)
            ctypes.memmove(p, data, len(data))
            kernel32.GlobalUnlock(h)
            return h

        # The other formats File Explorer puts on the clipboard for "Copy". Some apps (Electron
        # apps like Discord among them) look for these instead of the bare file list and otherwise
        # fall back to pasting only the file name.
        extra = []
        user32.RegisterClipboardFormatW.argtypes = [wintypes.LPCWSTR]
        user32.RegisterClipboardFormatW.restype = wintypes.UINT
        # "Preferred DropEffect" = DROPEFFECT_COPY
        extra.append((user32.RegisterClipboardFormatW("Preferred DropEffect"), (1).to_bytes(4, "little")))
        extra.append((user32.RegisterClipboardFormatW("FileNameW"), (abs_path + "\0").encode("utf-16le")))
        try:
            # "Shell IDList Array" (CIDA): parent = desktop (empty ID list), child = the file's absolute ID list
            shell32 = ctypes.windll.shell32
            shell32.ILCreateFromPathW.argtypes = [wintypes.LPCWSTR]
            shell32.ILCreateFromPathW.restype = ctypes.c_void_p
            shell32.ILGetSize.argtypes = [ctypes.c_void_p]
            shell32.ILGetSize.restype = wintypes.UINT
            shell32.ILFree.argtypes = [ctypes.c_void_p]
            pidl = shell32.ILCreateFromPathW(abs_path)
            if pidl:
                size = shell32.ILGetSize(pidl)
                pidl_bytes = ctypes.string_at(pidl, size)
                shell32.ILFree(pidl)
                header = (1).to_bytes(4, "little") + (12).to_bytes(4, "little") + (14).to_bytes(4, "little")
                extra.append((user32.RegisterClipboardFormatW("Shell IDList Array"), header + b"\0\0" + pidl_bytes))
        except Exception as e:
            print(f"⚠️ [KLIPS] Shell IDList Array skipped: {e}")

        # Only one program can have the clipboard open: another one may hold it for a moment
        for _ in range(20):
            if user32.OpenClipboard(None):
                break
            time.sleep(0.05)
        else:
            print("⚠️ [KLIPS] The clipboard is held by another program")
            return False
        try:
            if not user32.EmptyClipboard() or not user32.SetClipboardData(CF_HDROP, h_global):
                print("⚠️ [KLIPS] Windows did not take the file")
                return False
            for fmt, data in extra:
                if fmt:
                    user32.SetClipboardData(fmt, global_from_bytes(data))
        finally:
            user32.CloseClipboard()
        print(f"📋 [KLIPS] Copied to Windows Clipboard (CF_HDROP): {abs_path}")
        # No OS notification per copy — the in-page KLIPS capsule already confirms it.
        try:
            cleanup_temp_files()
        except Exception:
            pass
        return True
    except Exception as e:
        print(f"⚠️ [KLIPS] Windows clipboard copy failed: {e}")
        return False

def copy_file_to_macos_clipboard(file_path):
    """Write a Finder-compatible file reference and verify the pasteboard accepted it."""
    abs_path = os.path.abspath(file_path)
    if not os.path.isfile(abs_path):
        return False

    script = """
        ObjC.import("AppKit");
        function run(argv) {
            const pasteboard = $.NSPasteboard.generalPasteboard;
            const path = $(argv[0]);
            const url = $.NSURL.fileURLWithPath(path);
            pasteboard.clearContents;
            if (!pasteboard.writeObjects($.NSArray.arrayWithObject(url)) ||
                ObjC.unwrap(pasteboard.stringForType("public.file-url")) !==
                ObjC.unwrap(url.absoluteString)) {
                throw new Error("KLIPS could not write the file URL to the pasteboard");
            }
            pasteboard.setPropertyListForType(
                $.NSArray.arrayWithObject(path), "NSFilenamesPboardType"
            );
        }
    """
    try:
        subprocess.run(
            ["/usr/bin/osascript", "-l", "JavaScript", "-e", script, abs_path],
            check=True, capture_output=True, text=True, timeout=5,
        )
    except (OSError, subprocess.SubprocessError) as e:
        print(f"⚠️ [KLIPS] macOS clipboard copy failed: {getattr(e, 'stderr', None) or e}")
        return False

    # No OS notification per copy — the in-page KLIPS capsule already confirms it.
    return True

def copy_file_to_clipboard(file_path):
    if IS_WINDOWS:
        return copy_file_to_windows_clipboard(file_path)
    elif IS_MAC:
        return copy_file_to_macos_clipboard(file_path)
    else:
        return False

def open_folder_native(path):
    try:
        if IS_WINDOWS:
            os.startfile(path)
        elif IS_MAC:
            subprocess.Popen(["open", path])
        else:
            subprocess.Popen(["xdg-open", path])
        return True
    except Exception as e:
        print(f"Error opening folder: {e}")
        return False

def open_file_native(path):
    abs_path = os.path.abspath(path)
    try:
        if IS_WINDOWS:
            subprocess.Popen(f'explorer.exe /select,"{abs_path}"')
        elif IS_MAC:
            subprocess.Popen(["open", "-R", abs_path])
        else:
            subprocess.Popen(["xdg-open", os.path.dirname(abs_path)])
        return True
    except Exception as e:
        print(f"Error opening file: {e}")
        return False

def is_valid_progressive_video_url(url):
    """Checks whether a URL is a valid complete progressive video (not segmented, not audio)"""
    if not url or not url.startswith("http"):
        return False
    u = url.lower()
    parts = urllib.parse.urlsplit(u)
    if parts.hostname == "video.twimg.com" and re.search(
        r"/(?:aud|audio|mp4a)/|init|frag", parts.path
    ):
        return False
    # Reject segmented streams or playlists
    if any(ext in u for ext in [".m4s", ".m3u8", ".mpd", ".ts"]):
        return False
    # Reject audio-only streams
    if any(k in u for k in ["_audio", "audio_", "dash_ln_heaac", "dash_heaac", ".m4a"]):
        return False
    return True

def _probe_duration(probe):
    m = re.search(r"Duration: (\d+):(\d+):(\d+(?:\.\d+)?)", probe)
    return int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3)) if m else 0


def _x264_args(probe, long_side):
    """Convert to H.264 once, in a size a chat takes: at most `long_side` px and 30 fps, short clips
    under the chat limit right away (no second pass in fit_for_chat)."""
    duration = _probe_duration(probe)
    kbps = 8000 if long_side > 1280 else 4000
    if 0 < duration <= CHAT_FIT_MAX_SECONDS:
        kbps = int(max(300, min(kbps, CHAT_LIMIT_MB * 8192 / duration * 0.92 - 128)))
    fps = re.search(r"(\d+(?:\.\d+)?) fps", probe)
    vf = (f"scale='if(gt(iw,ih),min({long_side},iw),-2)':'if(gt(iw,ih),-2,min({long_side},ih))',pad=ceil(iw/2)*2:ceil(ih/2)*2"
          + (",fps=30" if fps and float(fps.group(1)) > 31 else ""))
    return ["-vf", vf, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast", "-crf", "22",
            "-maxrate", f"{kbps}k", "-bufsize", f"{kbps * 2}k"]


def ensure_whatsapp_compatible(file_path, skip_if_compliant=False, long_side=1280):
    """
    Ensures video is 100% compatible with WhatsApp Web / Desktop on Windows:
    - Codec: H.264 (avc1)
    - Audio: AAC (mp4a) — If video has no audio (e.g. muted Instagram Reel), adds a silent stereo track
    - Pixel format: yuv420p with even dimensions (width/height divisible by 2)
    - moov atom at start: +faststart (0.1s instant load in WhatsApp Ctrl+V)

    skip_if_compliant=True: returns file_path as-is when already fully H.264+AAC+yuv420p MP4
    (use when yt-dlp postprocessor already applied +faststart, skips the extra FFmpeg pass entirely)
    """
    if not file_path or not os.path.exists(file_path):
        return file_path

    # Only the sound is wanted (download_sound): no need to convert the picture first
    if getattr(_progress_local, "sound_only", False):
        return file_path
    # Audio files (MP3, M4A, etc.) are already audio-compliant, return as-is
    if file_path.lower().endswith((".mp3", ".m4a", ".wav", ".aac")):
        return file_path

    if not FFMPEG_PATH:
        return file_path

    try:
        probe = subprocess.run([FFMPEG_PATH, "-i", file_path], capture_output=True, text=True, errors="ignore", **_SUBPROCESS_FLAGS)
        stderr = probe.stderr or ""

        has_video = "Video:" in stderr
        if not has_video:
            print("⚠️ [KLIPS] File does not contain a video stream! Rejecting.")
            try:
                os.remove(file_path)
            except Exception:
                pass
            return None

        has_audio = "Audio:" in stderr
        is_h264 = ("Video: h264" in stderr or "avc1" in stderr)
        is_aac = ("Audio: aac" in stderr or "mp4a" in stderr)
        is_yuv420p = "yuv420p" in stderr and "yuv420p10" not in stderr
        is_mp4_container = file_path.lower().endswith(".mp4")

        base_dir, base_name = os.path.split(file_path)
        out_path = os.path.join(base_dir, f"wa_{base_name}")

        # If already fully compliant H.264 + AAC + yuv420p in MP4 container:
        if is_h264 and is_aac and is_yuv420p and is_mp4_container:
            if skip_if_compliant:
                # Caller guarantees faststart already applied (e.g. yt-dlp postprocessor)
                # Skip FFmpeg entirely — instant return
                return file_path
            # Stream-copy + faststart only (fast remux, no re-encode)
            cmd = [
                FFMPEG_PATH, "-y", "-i", file_path,
                "-c", "copy",
                "-movflags", "+faststart",
                out_path
            ]
        elif is_h264 and is_yuv420p and is_mp4_container and has_audio:
            # Video is already compliant H.264! Do NOT re-encode video! Just transcode audio to AAC (0.1s)!
            cmd = [
                FFMPEG_PATH, "-y", "-i", file_path,
                "-c:v", "copy",
                "-c:a", "aac", "-b:a", "192k",
                "-movflags", "+faststart",
                out_path
            ]
        elif has_audio:
            # Transcode video to H.264 yuv420p and audio to AAC
            cmd = [
                FFMPEG_PATH, "-y", "-i", file_path,
                *_x264_args(stderr, long_side),
                "-c:a", "aac", "-b:a", "192k",
                "-movflags", "+faststart",
                out_path
            ]
        else:
            # Video only (e.g. muted Instagram Reel)! Add silent AAC audio so WhatsApp doesn't reject it
            print("⚡ [KLIPS] Video has no audio track, generating silent stereo AAC for WhatsApp...")
            cmd = [
                FFMPEG_PATH, "-y", "-i", file_path,
                "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
                *(["-c:v", "copy"] if is_h264 and is_yuv420p else _x264_args(stderr, long_side)),
                "-c:a", "aac", "-b:a", "128k",
                "-shortest",
                "-movflags", "+faststart",
                out_path
            ]

        run_ffmpeg(cmd, timeout=900, duration=_probe_duration(stderr), span=(66, 80))
        if os.path.exists(out_path) and os.path.getsize(out_path) > 1000:
            try:
                os.remove(file_path)
            except Exception:
                pass
            return out_path
    except Exception as e:
        print(f"⚠️ [KLIPS] FFmpeg faststart/remux pass failed: {e}")
        return file_path

    return file_path

CHAT_LIMIT_MB = 9.5      # Discord's free upload limit is 10 MB; WhatsApp sends videos over ~16 MB as documents
CHAT_OK_MB = 9.9         # a finished file up to here is sent as it is (shrinking aims lower, at CHAT_LIMIT_MB)
CHAT_FIT_MAX_SECONDS = 120


def limit_resolution(file_path, max_height):
    """The quality the user picked (360p / 480p / 720p / 1080p) means the SHORT side, so a
    vertical 1080x1920 Reel at 720p becomes 720x1280. yt-dlp already picks a fitting stream for
    sites it downloads; streams taken straight from the page (Instagram, TikTok, X…) come in their
    own size and are scaled down here. Returns the path to use."""
    try:
        if not FFMPEG_PATH or not file_path.lower().endswith(".mp4") or not os.path.exists(file_path):
            return file_path
        probe = subprocess.run([FFMPEG_PATH, "-i", file_path], capture_output=True, text=True, errors="ignore", **_SUBPROCESS_FLAGS).stderr or ""
        m = re.search(r"Video:.*?\b(\d{2,5})x(\d{2,5})\b", probe)
        if not m:
            return file_path
        w, h = int(m.group(1)), int(m.group(2))
        if min(w, h) <= max_height + 8:   # small tolerance: 1080x1350 at 1080p stays as is
            return file_path
        vf = (f"scale={max_height}:-2" if w < h else f"scale=-2:{max_height}") + ",pad=ceil(iw/2)*2:ceil(ih/2)*2"
        out = os.path.join(os.path.dirname(file_path), f"q{max_height}_{os.path.basename(file_path)}")
        run_ffmpeg([
            FFMPEG_PATH, "-y", "-i", file_path, "-vf", vf,
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
            "-c:a", "copy", "-movflags", "+faststart", out,
        ], timeout=900, duration=_probe_duration(probe), span=(80, 92))
        if os.path.exists(out) and os.path.getsize(out) > 15000:
            print(f"⚡ [KLIPS] Scaled {w}x{h} to {max_height}p")
            try:
                os.remove(file_path)
            except OSError:
                pass
            return out
    except Exception as e:
        print(f"⚠️ [KLIPS] Could not scale the clip to {max_height}p: {e}")
    return file_path


def trim_clip(file_path, start_sec, end_sec):
    """Cuts [start, end] out of a downloaded clip (the Trim window on Shorts, Reels, TikTok…).
    Those videos are short, so the whole file is downloaded first (page stream, TikWM, yt-dlp —
    whichever works) and cut here, frame-accurately. Returns the path to use."""
    try:
        if not FFMPEG_PATH or not os.path.exists(file_path) or not file_path.lower().endswith(".mp4"):
            return file_path
        if start_sec is None or end_sec is None or end_sec <= start_sec:
            return file_path
        out = os.path.join(os.path.dirname(file_path), f"cut_{os.path.basename(file_path)}")
        run_ffmpeg([
            FFMPEG_PATH, "-y", "-ss", f"{start_sec:.3f}", "-i", file_path, "-t", f"{end_sec - start_sec:.3f}",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out,
        ], timeout=900, duration=end_sec - start_sec, span=(66, 80))
        if os.path.exists(out) and os.path.getsize(out) > 5000:
            print(f"⚡ [KLIPS] Cut {start_sec:.1f}s-{end_sec:.1f}s")
            try:
                os.remove(file_path)
            except OSError:
                pass
            return out
    except Exception as e:
        print(f"⚠️ [KLIPS] Could not cut the clip: {e}")
    return file_path


POST_CARDS = {}                     # card id -> (time, PNG path): the post header made by the extension
POST_CARD_WIDTH = 1080              # the extension draws the card this wide


def save_post_card(png):
    """Keeps a post card (PNG from the extension) for the next /clip; returns its id or None."""
    if not png.startswith(b"\x89PNG\r\n\x1a\n") or len(png) > 8 * 1024 * 1024:
        return None
    for k, (t, p) in list(POST_CARDS.items()):
        if time.time() - t > 600:
            POST_CARDS.pop(k, None)
            try:
                os.remove(p)
            except OSError:
                pass
    os.makedirs(KLIPS_DIR, exist_ok=True)
    card_id = uuid.uuid4().hex[:24]
    path = os.path.join(KLIPS_DIR, f"card_{card_id}.png")
    with open(path, "wb") as f:
        f.write(png)
    POST_CARDS[card_id] = (time.time(), path)
    return card_id


MEDIA_MAX = 500 * 1024 * 1024
MEDIA_EXTS = {"mp4", "webm", "mov", "m4v", "gif"}


def save_media(stream, size, ext, source=None):
    """A video file sent by the extension (POST /media): saved next to the clips, put on the
    clipboard and listed in the app. Returns {"success": ..., "file": name}."""
    ext = str(ext or "mp4").lower().lstrip(".")
    if ext not in MEDIA_EXTS:
        ext = "mp4"
    os.makedirs(KLIPS_DIR, exist_ok=True)
    path = os.path.join(KLIPS_DIR, f"KLIPS_media_{int(time.time() * 1000)}.{ext}")
    got = 0
    try:
        with open(path, "wb") as f:
            while got < size:
                chunk = stream.read(min(1 << 20, size - got))
                if not chunk:
                    break
                f.write(chunk)
                got += len(chunk)
    except OSError as e:
        print(f"⚠️ [KLIPS] Could not save the media file: {e}")
    if got != size or got < 1000:
        try:
            os.remove(path)
        except OSError:
            pass
        return {"success": False}
    if not copy_file_to_clipboard(path):
        return {"success": False}
    if source and re.match(r"https?://", source, re.I):
        # each file its own entry, even when many come from the same page (a WhatsApp chat)
        record_clip(source.split("#")[0] + "#klips-" + os.path.basename(path)[12:-len(ext) - 1], path, "mp4", "")
    print(f"⚡ [KLIPS] Media from a page copied ({got // 1024} KB)")
    return {"success": True, "file": os.path.basename(path)}


POST_MAX_HEIGHT = 1920            # card + video together at most this tall: chat apps and phones play it, and it encodes fast
POST_PRESET = "superfast"           # x264 speed for the card + video encode
POST_MIN_WIDTH = 540              # narrower and the card's text gets hard to read


def post_card_width(probe, card_path):
    """The output width (even): POST_CARD_WIDTH, less when card + video would be taller than
    POST_MAX_HEIGHT, and no wider than a small video already is (no blowing it up)."""
    w = POST_CARD_WIDTH
    try:
        with open(card_path, "rb") as f:
            head = f.read(24)
        cw, ch = int.from_bytes(head[16:20], "big"), int.from_bytes(head[20:24], "big")
        m = re.search(r"Video:.*?(\d{2,5})x(\d{2,5})", probe)
        if not m or not cw or not ch:
            return w
        vw, vh = int(m.group(1)), int(m.group(2))
        if re.search(r"rotation of -?90", probe):
            vw, vh = vh, vw
        tall = ch / cw + vh / vw                      # output height per pixel of width
        w = min(w, POST_MAX_HEIGHT / tall, max(POST_MIN_WIDTH, vw))
    except (OSError, ValueError, ZeroDivisionError):
        pass
    return max(2, int(w) // 2 * 2)


SPEEDS = (0.5, 0.75, 1.25, 1.5, 2.0)    # what the menu offers; atempo takes 0.5-2


def change_speed(file_path, speed):
    """Copy at another speed (SPEEDS): picture and sound faster or slower (sound keeps its pitch). Without FFmpeg or on
    any error the clip stays as it is. Returns the path to use."""
    try:
        if speed not in SPEEDS or not FFMPEG_PATH or not file_path.lower().endswith(".mp4") or not os.path.exists(file_path):
            return file_path
        probe = subprocess.run([FFMPEG_PATH, "-i", file_path], capture_output=True, text=True, errors="ignore", **_SUBPROCESS_FLAGS).stderr or ""
        out = os.path.join(os.path.dirname(file_path), f"x{speed:g}_{os.path.basename(file_path)}")
        fps_m = re.search(r"(\d+(?:\.\d+)?) fps", probe)
        # slower: the frames are repeated, not spread thin (0.5x of 30 fps stays 30 fps, not 15)
        fps = min(30.0, float(fps_m.group(1)) * max(1.0, speed)) if fps_m and float(fps_m.group(1)) > 0 else 30.0
        cmd = [FFMPEG_PATH, "-y", "-i", file_path, "-map", "0:v:0", "-vf", f"setpts=PTS/{speed:g},fps={fps:g}"]
        if " Audio:" in probe:
            cmd += ["-map", "0:a:0", "-af", f"atempo={speed:g}", "-c:a", "aac", "-b:a", "192k"]
        cmd += ["-c:v", "libx264", "-preset", POST_PRESET, "-crf", "21", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out]
        run_ffmpeg(cmd, timeout=900, duration=_probe_duration(probe) / speed, span=(80, 88))
        if os.path.exists(out) and os.path.getsize(out) > 15000:
            print(f"⚡ [KLIPS] Sped up {speed:g}x")
            try:
                os.remove(file_path)
            except OSError:
                pass
            return out
    except ClipCancelled:
        raise
    except Exception as e:
        print(f"⚠️ [KLIPS] Could not change the speed: {e}")
    return file_path

def add_post_card(file_path, card_id):
    """'Copy video with post': the post's card (name, text, date) above the video, one MP4 that is
    up to POST_CARD_WIDTH wide (see post_card_width). Without FFmpeg or on any error the plain clip is used. Returns the path."""
    kept = POST_CARDS.pop(card_id, None) if card_id else None
    if not kept:
        return file_path
    card = kept[1]
    try:
        if not FFMPEG_PATH or not file_path.lower().endswith(".mp4") or not os.path.exists(file_path) or not os.path.exists(card):
            return file_path
        probe = subprocess.run([FFMPEG_PATH, "-i", file_path], capture_output=True, text=True, errors="ignore", **_SUBPROCESS_FLAGS).stderr or ""
        has_audio = " Audio:" in probe
        duration = _probe_duration(probe)
        w = post_card_width(probe, card)
        fps_m = re.search(r"(\d+(?:\.\d+)?) fps", probe)
        fps = min(30.0, float(fps_m.group(1))) if fps_m and float(fps_m.group(1)) > 0 else 30.0
        out = os.path.join(os.path.dirname(file_path), f"post_{os.path.basename(file_path)}")
        # the video at the card's width, under the card; the card is a still picture looped for the
        # video's length (overlay follows the video's frames and ends with it)
        graph = (f"[1:v]scale={w}:-2:flags=lanczos,setsar=1,format=yuv420p,tpad=stop_mode=clone:stop=-1[c];"
                 f"[0:v]fps={fps:g},scale={w}:-2:flags=lanczos,setsar=1,format=yuv420p[v];"
                 f"[c][v]vstack=inputs=2:shortest=1,pad=ceil(iw/2)*2:ceil(ih/2)*2[o]")
        cmd = [FFMPEG_PATH, "-y", "-i", file_path, "-framerate", f"{fps:g}", "-i", card, "-filter_complex", graph, "-map", "[o]"]
        audio_kbps = 160
        if has_audio:
            cmd += ["-map", "0:a:0", "-c:a", "aac", "-b:a", f"{audio_kbps}k"]
        cmd += ["-c:v", "libx264", "-preset", POST_PRESET, "-pix_fmt", "yuv420p"]
        if 0 < duration <= CHAT_FIT_MAX_SECONDS:
            # one encode that already fits chat apps: fit_for_chat then leaves it as it is (a second,
            # fast pass made the card's text blocky and took as long again)
            total_kbps = (CHAT_LIMIT_MB * 8192) / duration * 0.92
            video_kbps = int(max(400, min(6000, total_kbps - (audio_kbps if has_audio else 0))))
            cmd += ["-crf", "21", "-maxrate", f"{video_kbps}k", "-bufsize", f"{video_kbps * 2}k"]
        else:
            cmd += ["-crf", "21"]
        cmd += ["-r", f"{fps:g}", "-shortest", "-movflags", "+faststart", out]
        run_ffmpeg(cmd, timeout=900, duration=duration, span=(80, 95))
        if os.path.exists(out) and os.path.getsize(out) > 15000:
            print("⚡ [KLIPS] Post card added above the video")
            try:
                os.remove(file_path)
            except OSError:
                pass
            return out
    except ClipCancelled:
        raise
    except Exception as e:
        print(f"⚠️ [KLIPS] Could not add the post card: {e}")
    finally:
        try:
            os.remove(card)
        except OSError:
            pass
    return file_path


def fit_for_chat(file_path):
    """Chat apps treat big videos as plain files (WhatsApp: 'preview not available', sent as a
    document) or refuse them (Discord over 10 MB). Short clips over the limit are re-encoded to fit:
    720p, bitrate from the duration. Long clips are left as they are. Returns the path to use."""
    try:
        if not FFMPEG_PATH or not file_path.lower().endswith(".mp4") or not os.path.exists(file_path):
            return file_path
        if os.path.getsize(file_path) <= CHAT_OK_MB * 1024 * 1024:
            return file_path
        probe = subprocess.run([FFMPEG_PATH, "-i", file_path], capture_output=True, text=True, errors="ignore", **_SUBPROCESS_FLAGS).stderr or ""
        duration = _probe_duration(probe)
        if duration <= 0 or duration > CHAT_FIT_MAX_SECONDS:
            return file_path
        audio_kbps = 128
        total_kbps = (CHAT_LIMIT_MB * 8192) / duration * 0.92   # 8% headroom for container overhead
        video_kbps = int(max(300, min(5000, total_kbps - audio_kbps)))
        out = os.path.join(os.path.dirname(file_path), f"chat_{os.path.basename(file_path)}")
        # 60 fps sources (game streams) → 30 fps: half the frames to encode, and plenty for a chat
        fps_m = re.search(r"(\d+(?:\.\d+)?) fps", probe)
        fps_filter = ",fps=30" if fps_m and float(fps_m.group(1)) > 31 else ""
        run_ffmpeg([
            FFMPEG_PATH, "-y", "-i", file_path,
            # long side at most 1280 px, even dimensions
            "-vf", "scale='if(gt(iw,ih),min(1280,iw),-2)':'if(gt(iw,ih),-2,min(1280,ih))',pad=ceil(iw/2)*2:ceil(ih/2)*2" + fps_filter,
            "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
            "-b:v", f"{video_kbps}k", "-maxrate", f"{int(video_kbps * 1.3)}k", "-bufsize", f"{video_kbps * 2}k",
            "-c:a", "aac", "-b:a", f"{audio_kbps}k",
            "-movflags", "+faststart", out,
        ], timeout=900, duration=duration, span=(80, 97))
        if os.path.exists(out) and 15000 < os.path.getsize(out) < os.path.getsize(file_path):
            print(f"⚡ [KLIPS] Shrunk for chat apps: {os.path.getsize(file_path) >> 20} MB -> {os.path.getsize(out) / 1048576:.1f} MB")
            try:
                os.remove(file_path)
            except OSError:
                pass
            return out
    except Exception as e:
        print(f"⚠️ [KLIPS] Could not shrink the clip for chat apps: {e}")
    return file_path


def is_instagram_cdn_url(url):
    try:
        host = (urllib.parse.urlsplit(url).hostname or "").lower()
    except ValueError:
        return False
    return url.startswith("https://") and (host.endswith(".cdninstagram.com") or host.endswith(".fbcdn.net"))


def merge_audio_track(video_file, audio_url, headers):
    """Instagram stories ship sound as its own stream. Download it and mux it into the video
    WITHOUT re-encoding the picture (fast). Returns the merged file, or None if that fails."""
    if not FFMPEG_PATH or not is_instagram_cdn_url(audio_url):
        return None
    audio_file = video_file + ".audio.m4a"
    merged = os.path.join(os.path.dirname(video_file), f"merged_{os.path.basename(video_file)}")
    try:
        clean = re.sub(r'[?&]bytestart=\d+', '', audio_url)
        clean = re.sub(r'[?&]byteend=\d+', '', clean)
        req = urllib.request.Request(clean, headers=headers)
        with urllib.request.urlopen(req, timeout=25) as resp, open(audio_file, "wb") as out:
            while chunk := resp.read(65536):
                out.write(chunk)
        if os.path.getsize(audio_file) < 2000:
            return None
        subprocess.run([
            FFMPEG_PATH, "-y", "-i", video_file, "-i", audio_file,
            "-map", "0:v:0", "-map", "1:a:0",
            "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
            "-shortest", "-movflags", "+faststart", merged,
        ], capture_output=True, check=True, **_SUBPROCESS_FLAGS)
        if os.path.exists(merged) and os.path.getsize(merged) > 15000:
            print("⚡ [KLIPS] Merged separate sound stream into the video")
            return merged
    except Exception as e:
        print(f"⚠️ [KLIPS] Could not merge the sound stream: {e}")
    finally:
        try:
            os.remove(audio_file)
        except OSError:
            pass
    return None


def download_direct_stream(video_url, filename_prefix="clip", audio_url=None, referer=None, for_post=False):
    """Downloads direct progressive stream URL (e.g. from Instagram CDN or TikTok CDN).
    audio_url: separate sound stream of the same clip (Instagram stories) to merge in.
    referer: the page the video plays on; some CDNs (LinkedIn's dms.licdn.com) refuse requests without it."""
    if not is_valid_progressive_video_url(video_url):
        return None
    try:
        # Strip bytestart and byteend so Facebook/Instagram CDN gives the FULL video from byte 0
        clean_url = video_url
        clean_url = re.sub(r'[?&]bytestart=\d+', '', clean_url)
        clean_url = re.sub(r'[?&]byteend=\d+', '', clean_url)

        is_instagram = any(k in clean_url.lower() for k in ["instagram", "fbcdn", "cdninstagram"])
        is_tiktok = any(k in clean_url.lower() for k in ["tiktok", "byteoversea"])

        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
            "Range": "bytes=0-"
        }
        if is_instagram:
            headers["Referer"] = "https://www.instagram.com/"
            headers["Origin"] = "https://www.instagram.com"
        elif is_tiktok:
            headers["Referer"] = "https://www.tiktok.com/"
        elif "licdn.com" in clean_url.lower():
            headers["Referer"] = "https://www.linkedin.com/"
            headers["Origin"] = "https://www.linkedin.com"
        elif referer and referer.startswith("https://"):
            parts = urllib.parse.urlsplit(referer)
            headers["Referer"] = f"{parts.scheme}://{parts.netloc}/"

        clean_name = f"{filename_prefix}_{uuid.uuid4().hex}.mp4"
        target_file = os.path.join(KLIPS_DIR, clean_name)

        req = urllib.request.Request(clean_url, headers=headers)
        with urllib.request.urlopen(req, timeout=25) as resp, open(target_file, "wb") as out:
            total = int(resp.headers.get("Content-Length") or 0)
            done = 0
            while chunk := resp.read(65536):
                out.write(chunk)
                done += len(chunk)
                if total:
                    set_progress(5 + 70 * done / total, "download")

        set_progress(78, "convert")
        if os.path.exists(target_file) and os.path.getsize(target_file) > 15000:
            if audio_url:
                merged = merge_audio_track(target_file, audio_url, headers)
                if merged:
                    try:
                        os.remove(target_file)
                    except OSError:
                        pass
                    target_file = merged
            # The card encoder already produces H.264/AAC with faststart.
            final_file = target_file if for_post else ensure_whatsapp_compatible(target_file)
            if final_file and os.path.exists(final_file) and os.path.getsize(final_file) > 15000:
                print(f"⚡ [KLIPS] Direct stream downloaded: {final_file} ({os.path.getsize(final_file)} bytes)")
                return {"path": final_file}
            else:
                print("⚠️ [KLIPS] Direct stream validation failed (corrupt or audio-only).")
    except Exception as e:
        print(f"⚠️ [KLIPS] Direct stream download failed: {e}")
    return None

def download_twitter_fallback(url):
    """
    Robust fallback for Twitter (X) videos.
    Extracts tweet ID and queries:
    1. Official Twitter Syndication API (cdn.syndication.twimg.com)
    2. FixTweet / FxTwitter API (api.fxtwitter.com)
    """
    try:
        match = re.search(r'status/(\d+)', url)
        if not match:
            return None
        tweet_id = match.group(1)

        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
            "Accept": "*/*"
        }

        def get_resolution(u):
            m = re.search(r'(\d+)x(\d+)', u)
            return int(m.group(1)) * int(m.group(2)) if m else 0

        # 1. Primary: Official Twitter Syndication API
        try:
            syn_url = f"https://cdn.syndication.twimg.com/tweet-result?id={tweet_id}&token=1"
            req = urllib.request.Request(syn_url, headers=headers)
            with urllib.request.urlopen(req, timeout=8) as resp:
                data = json.loads(resp.read().decode())
                variants = data.get("video", {}).get("variants", [])
                if not variants and data.get("mediaDetails"):
                    for m in data["mediaDetails"]:
                        if m.get("video_info", {}).get("variants"):
                            variants.extend(m["video_info"]["variants"])
                mp4s = []
                for v in variants:
                    v_url = v.get("src") or v.get("url")
                    if v_url and ".mp4" in v_url and not any(k in v_url for k in ["init", "frag", ".m4s"]):
                        mp4s.append(v_url)
                if mp4s:
                    best_url = max(mp4s, key=get_resolution)
                    print(f"⚡ [KLIPS] Twitter Syndication API resolved MP4: {best_url[:60]}...")
                    res = download_direct_stream(best_url, "twitter")
                    if res:
                        return res
        except Exception as e:
            print(f"⚠️ [KLIPS] Twitter Syndication attempt: {e}")

        # 2. Secondary: FxTwitter API
        try:
            fx_url = f"https://api.fxtwitter.com/x/status/{tweet_id}"
            req = urllib.request.Request(fx_url, headers=headers)
            with urllib.request.urlopen(req, timeout=8) as resp:
                data = json.loads(resp.read().decode())
                videos = data.get("tweet", {}).get("media", {}).get("videos", [])
                if not videos:
                    all_media = data.get("tweet", {}).get("media", {}).get("all", [])
                    videos = [m for m in all_media if m.get("type") == "video"]
                mp4s = []
                for v in videos:
                    variants = v.get("variants", []) or v.get("formats", [])
                    for var in variants:
                        var_url = var.get("url") or var.get("src")
                        if var_url and ".mp4" in var_url and not any(k in var_url for k in ["init", "frag", ".m4s"]):
                            mp4s.append(var_url)
                    if v.get("url") and ".mp4" in v["url"] and not any(k in v["url"] for k in ["init", "frag", ".m4s"]):
                        mp4s.append(v["url"])
                if mp4s:
                    best_url = max(mp4s, key=get_resolution)
                    print(f"⚡ [KLIPS] FxTwitter API resolved MP4: {best_url[:60]}...")
                    res = download_direct_stream(best_url, "twitter")
                    if res:
                        return res
        except Exception as e:
            print(f"⚠️ [KLIPS] FxTwitter attempt: {e}")

    except Exception as e:
        print(f"⚠️ [KLIPS] Twitter fallback error: {e}")
    return None

def download_tiktok_tikwm(url):
    """Downloads TikTok video watermark-free via TikWM API"""
    try:
        api_url = f"https://www.tikwm.com/api/?url={urllib.parse.quote(url)}"
        req = urllib.request.Request(api_url, headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
        })
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = json.loads(resp.read().decode())
            if data and data.get("code") == 0 and data.get("data") and data["data"].get("play"):
                play_url = data["data"]["play"]
                print(f"⚡ [KLIPS] TikWM API resolved MP4: {play_url[:60]}...")
                return download_direct_stream(play_url, "tiktok")
    except Exception as e:
        print(f"⚠️ [KLIPS] TikWM attempt: {e}")
    return None

def parse_time_sec(val):
    if val is None:
        return None
    val_str = str(val).strip()
    if not val_str:
        return None
    if ":" in val_str:
        parts = val_str.split(":")
        try:
            if len(parts) == 2:
                return float(parts[0]) * 60 + float(parts[1])
            elif len(parts) == 3:
                return float(parts[0]) * 3600 + float(parts[1]) * 60 + float(parts[2])
        except ValueError:
            return None
    try:
        return float(val_str)
    except ValueError:
        return None

def get_ytdlp_cmd():
    if IS_FROZEN:
        return [sys.executable, "--yt-dlp"]
    if IS_MAC:
        mac_binary = os.path.join(current_dir, ".clip-runtime", "yt-dlp_macos")
        if os.access(mac_binary, os.X_OK):
            return [mac_binary]
    # 1. Local standalone binary in script directory
    local_ytdlp = os.path.join(current_dir, "yt-dlp")
    if os.path.exists(local_ytdlp) and os.access(local_ytdlp, os.X_OK):
        return [local_ytdlp]

    # 2. Python module yt_dlp
    try:
        import yt_dlp
        return [sys.executable, "-m", "yt_dlp"]
    except ImportError:
        pass

    # 3. System yt-dlp binary in PATH
    which_ytdlp = shutil.which("yt-dlp")
    if which_ytdlp:
        return [which_ytdlp]

    # 4. Common macOS paths
    for p in [
        "/opt/homebrew/bin/yt-dlp",
        "/usr/local/bin/yt-dlp",
        os.path.expanduser("~/bin/yt-dlp"),
        os.path.expanduser("~/.local/bin/yt-dlp")
    ]:
        if os.path.exists(p) and os.access(p, os.X_OK):
            return [p]

    return [sys.executable, "-m", "yt_dlp"]

class _YtDlpUse:
    """`with _YTDLP_USE:` around a download, as many at once as there are clips.
    `with _YTDLP_USE.alone():` swaps yt-dlp: it waits until no download is running."""

    def __init__(self):
        self._cond = threading.Condition()
        self._running = 0

    def __enter__(self):
        with self._cond:
            self._running += 1

    def __exit__(self, *exc):
        with self._cond:
            self._running -= 1
            self._cond.notify_all()

    @contextlib.contextmanager
    def alone(self):
        with self._cond:
            self._cond.wait_for(lambda: not self._running)
            yield


_YTDLP_USE = _YtDlpUse()


def warm_up_ytdlp():
    """Loading yt-dlp takes seconds: do it at start, not when the first clip waits for it."""
    try:
        with _YTDLP_USE:
            yt_dlp = _import_ytdlp()
            for site in ("youtube", "instagram", "tiktok", "twitter", "reddit"):
                importlib.import_module("yt_dlp.extractor." + site)
            # the first one takes seconds (it sets up every site), the next ones a fraction
            yt_dlp.YoutubeDL({"quiet": True, "logger": _YtDlpLog()}).close()
    except Exception as e:
        print(f"⚠️ [KLIPS] yt-dlp warm-up: {e}")

YTDLP_RELEASE_URL = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/"
YTDLP_MAX_BYTES = 60 * 1024 * 1024
YTDLP_CHECK_EVERY = 12 * 3600


def _write_ytdlp_state(state):
    os.makedirs(YTDLP_UPDATE_DIR, exist_ok=True)
    tmp = YTDLP_UPDATE_STATE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(state, f)
    os.replace(tmp, YTDLP_UPDATE_STATE)


def _selftest_cmd(result_file):
    """This helper itself (exe or script), in self-test mode."""
    if IS_FROZEN:
        return [sys.executable, "--yt-dlp-selftest", result_file]
    return [sys.executable, os.path.abspath(__file__), "--yt-dlp-selftest", result_file]


def check_ytdlp_update():
    """Install yt-dlp's newest official release if there is one. Returns a short status string.

    1. Read SHA2-256SUMS of yt-dlp's latest GitHub release and take the hash of `yt-dlp`, its
       platform-independent zip (pure Python; the helper's own Python runs it — no new exe).
    2. Same hash as last time (installed, or rejected before) → nothing to do.
    3. Download it, check it matches the published hash.
    4. Self-test in a separate process: import yt-dlp from the zip, load every extractor and the
       post-processors. Only a pass replaces the active copy; a failure is remembered and the
       current copy stays.
    5. Switch over between downloads (_YTDLP_USE.alone), no restart needed."""
    if os.environ.get("KLIPS_NO_YTDLP_UPDATE"):
        return "disabled"
    headers = {"User-Agent": "KLIPS-Helper"}
    with urllib.request.urlopen(urllib.request.Request(YTDLP_RELEASE_URL + "SHA2-256SUMS", headers=headers), timeout=20) as r:
        sums = r.read(1 << 20).decode("utf-8", "replace")
    want = None
    for line in sums.splitlines():
        parts = line.split()
        if len(parts) == 2 and parts[1].lstrip("*") == "yt-dlp" and re.fullmatch(r"[0-9a-fA-F]{64}", parts[0]):
            want = parts[0].lower()
    if not want:
        return "no checksum"
    state = _ytdlp_update_state()
    if state.get("sha256") == want:
        return "current" if state.get("good") else "disabled after a runtime failure"
    if state.get("rejected") == want:
        return "rejected before"

    os.makedirs(YTDLP_UPDATE_DIR, exist_ok=True)
    part = YTDLP_UPDATE_ZIP + ".part"
    try:
        with urllib.request.urlopen(urllib.request.Request(YTDLP_RELEASE_URL + "yt-dlp", headers=headers), timeout=60) as r, open(part, "wb") as out:
            total = 0
            while chunk := r.read(1 << 16):
                total += len(chunk)
                if total > YTDLP_MAX_BYTES:
                    raise ValueError("yt-dlp download too large")
                out.write(chunk)
        if _sha256_file(part) != want:
            raise ValueError("checksum mismatch")

        result_file = os.path.join(YTDLP_UPDATE_DIR, "selftest.json")
        try:
            os.remove(result_file)
        except OSError:
            pass
        env = dict(os.environ, KLIPS_YTDLP_CANDIDATE=os.path.abspath(part))
        env.pop("KLIPS_NO_YTDLP_UPDATE", None)
        subprocess.run(_selftest_cmd(result_file), env=env, timeout=180, capture_output=True, **_SUBPROCESS_FLAGS)
        try:
            with open(result_file, encoding="utf-8") as f:
                res = json.load(f)
        except Exception:
            res = {"error": "self-test wrote no result"}
        loaded_from_zip = os.path.normcase(str(res.get("file", ""))).startswith(os.path.normcase(os.path.abspath(part)))
        if not res.get("version") or not loaded_from_zip or (res.get("extractors") or 0) < 100:
            # remember the rejected release separately: the installed good copy stays in use
            _write_ytdlp_state({**state, "rejected": want, "error": res.get("error") or "self-test failed", "t": time.time()})
            return "rejected: " + str(res.get("error") or "self-test failed")[:120]

        with _YTDLP_USE.alone():   # never swap in the middle of a download
            os.replace(part, YTDLP_UPDATE_ZIP)
            _write_ytdlp_state({"sha256": want, "good": True, "version": res["version"], "t": time.time()})
            _activate_ytdlp_zip(YTDLP_UPDATE_ZIP)
        return "updated to " + res["version"]
    finally:
        try:
            os.remove(part)
        except OSError:
            pass


def _import_ytdlp():
    """yt_dlp — the updated copy if it imports, else the bundled one."""
    try:
        import yt_dlp
        return yt_dlp
    except ImportError as e:
        if not YTDLP_ACTIVE_ZIP:
            raise
        disable_ytdlp_update(e)
        import yt_dlp
        return yt_dlp


def disable_ytdlp_update(reason):
    """The updated yt-dlp failed at runtime (e.g. it needs a module the bundle lacks): go back
    to the bundled copy and don't load this release again."""
    print(f"⚠️ [KLIPS] Updated yt-dlp disabled: {reason}")
    try:
        _write_ytdlp_state({**_ytdlp_update_state(), "good": False, "error": str(reason)[:300], "t": time.time()})
    except Exception:
        pass
    _activate_ytdlp_zip(None)


def ytdlp_update_loop():
    time.sleep(90)            # let startup and the first clips finish first
    while True:
        try:
            print(f"⚡ [KLIPS] yt-dlp update check: {check_ytdlp_update()}")
        except Exception as e:
            print(f"⚠️ [KLIPS] yt-dlp update check failed: {e}")
        time.sleep(YTDLP_CHECK_EVERY)


# ---------- One-click update (the Update button in the extension's popup) ----------
# The browser never updates an unpacked extension, so the helper does it: download the newest
# release package, check it, swap the files in place and, when the helper itself changed, restart
# into the new one. The extension then reloads itself (background.js, UPDATE_KLIPS).
# Nothing is touched before the new files are complete, verified and proven to start.
KLIPS_RELEASES = "https://github.com/Eumennn/Klips/releases"
UPDATE_MAX_BYTES = 400 * 1024 * 1024
UPDATE_STAGING = os.path.join(current_dir, "update-staging")
UPDATE_KEEP = ("lang.json", "klips-token.json")       # ours, not part of the package
UPDATE_STATUS = {"stage": "idle", "pct": 0, "error": None}
_UPDATE_LOCK = threading.Lock()
_CLIPS_LOCK = threading.Lock()
ACTIVE_CLIPS = 0                                      # /clip requests being served right now
HTTP_SERVER = None
RESTARTING = threading.Event()


class UpdateError(Exception):
    """code: unsupported | notready | blocked | failed (the popup has a text for each)"""

    def __init__(self, code, detail=""):
        super().__init__(detail or code)
        self.code = code


def _version_tuple(v):
    return tuple(int(p) for p in v.split(".")) if re.fullmatch(r"\d+\.\d+\.\d+", v or "") else None


def _manifest_version(ext_dir):
    try:
        with open(os.path.join(ext_dir, "manifest.json"), encoding="utf-8") as f:
            return str(json.load(f).get("version") or "")
    except Exception:
        return ""


def _helper_path():
    return os.path.join(current_dir, "KLIPSHelper.exe" if IS_WINDOWS else "KLIPSHelper")


def can_self_update():
    """Only an installed or portable copy: KLIPSHelper with the extension folder next to it."""
    return bool(IS_FROZEN and (IS_WINDOWS or IS_MAC)
                and os.path.isfile(os.path.join(current_dir, "extension", "manifest.json")))


def _installed_version():
    """{"version": ...} of the installed package. The release reuses an older KLIPSHelper.exe when its
    code did not change (tools/helper_hash.py), so the number built into it can be behind, and the
    store extension would offer the same update again and again."""
    version = _manifest_version(os.path.join(current_dir, "extension")) if can_self_update() else ""
    return {"version": version} if _version_tuple(version) else {}


LATEST_RELEASE = {"version": "", "at": 0.0}
_LATEST_LOCK = threading.Lock()


def _check_latest_release():
    """Ask GitHub which release is newest (its /latest page redirects to …/tag/vX.Y.Z)."""
    local = os.environ.get("KLIPS_UPDATE_SOURCE")     # CI: a folder with version.txt + the package
    try:
        if local:
            with open(os.path.join(local, "version.txt"), encoding="utf-8") as f:
                version = f.read().strip()
        else:
            with _open_release(KLIPS_RELEASES + "/latest", timeout=10) as r:
                m = re.search(r"/releases/tag/v(\d+\.\d+\.\d+)$", r.geturl())
            version = m.group(1) if m else ""
        if _version_tuple(version):
            LATEST_RELEASE["version"] = version
    except Exception as e:
        print(f"⚠️ [KLIPS] Could not check for a new version: {e}")
    finally:
        _LATEST_LOCK.release()


def update_available(max_age=6 * 3600):
    """The newer release this copy can update to, or "". Never waits for the network: the check
    runs in the background (at most every few hours) and the next call has its answer."""
    if not can_self_update():
        return ""
    if time.time() - LATEST_RELEASE["at"] > max_age and _LATEST_LOCK.acquire(blocking=False):
        LATEST_RELEASE["at"] = time.time()
        threading.Thread(target=_check_latest_release, daemon=True).start()
    latest = _version_tuple(LATEST_RELEASE["version"])
    installed = _version_tuple(_installed_version().get("version", ""))
    return LATEST_RELEASE["version"] if latest and installed and latest > installed else ""


def _update_package_name():
    if IS_WINDOWS:
        return "KLIPS-Windows-x64.zip"
    return f"KLIPS-macOS-{platform.machine()}.tar.gz"


def _open_release(url, timeout=30):
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "KLIPS-Helper"}), timeout=timeout)


def _fetch_update_package(dest):
    """Download the newest release's package to `dest`. Returns its version. The version comes
    first and the files from that exact release, so a release published meanwhile can't mix."""
    name = _update_package_name()
    local = os.environ.get("KLIPS_UPDATE_SOURCE")     # CI: a folder with version.txt + the package
    if local:
        with open(os.path.join(local, "version.txt"), encoding="utf-8") as f:
            version = f.read().strip()
        shutil.copyfile(os.path.join(local, name), dest)
        with open(os.path.join(local, name + ".sha256"), encoding="utf-8") as f:
            want = f.read()
    else:
        with _open_release(KLIPS_RELEASES + "/latest") as r:      # redirects to …/tag/vX.Y.Z
            m = re.search(r"/releases/tag/v(\d+\.\d+\.\d+)$", r.geturl())
        if not m:
            raise UpdateError("failed", "could not read the latest version")
        version = m.group(1)
        base = f"{KLIPS_RELEASES}/download/v{version}/{name}"
        try:
            with _open_release(base + ".sha256") as r:
                want = r.read(4096).decode("ascii", "replace")
            with _open_release(base, timeout=60) as r, open(dest, "wb") as out:
                size = int(r.headers.get("Content-Length") or 0)
                total = 0
                while chunk := r.read(1 << 17):
                    total += len(chunk)
                    if total > UPDATE_MAX_BYTES:
                        raise UpdateError("failed", "package too large")
                    out.write(chunk)
                    if size:
                        UPDATE_STATUS["pct"] = min(80, int(total * 80 / size))
        except urllib.error.HTTPError as e:
            # this computer's package isn't in the release (its build failed or is still running)
            raise UpdateError("notready" if e.code == 404 else "failed", f"HTTP {e.code}")
    want = (want.split() or [""])[0].lower()
    if not re.fullmatch(r"[0-9a-f]{64}", want) or _sha256_file(dest) != want:
        raise UpdateError("failed", "checksum mismatch")
    return version


def _unpack_update(package, dest):
    """Unpack into `dest` and return the KLIPS folder inside it."""
    if package.endswith(".zip"):
        import zipfile
        with zipfile.ZipFile(package) as z:
            root = os.path.realpath(dest)
            for n in z.namelist():
                if not os.path.realpath(os.path.join(dest, n)).startswith(root + os.sep):
                    raise UpdateError("failed", "bad path in package")
            z.extractall(dest)
    else:
        import tarfile
        with tarfile.open(package) as t:
            t.extractall(dest, filter="data")
    folder = os.path.join(dest, "KLIPS")
    if not os.path.isfile(os.path.join(folder, os.path.basename(_helper_path()))):
        raise UpdateError("failed", "package is incomplete")
    return folder


def _child_env(**extra):
    """Environment for starting another KLIPSHelper: it must unpack itself and use its own
    certificate file, not this process's temporary copies (deleted when this one exits)."""
    env = dict(os.environ, PYINSTALLER_RESET_ENVIRONMENT="1", **extra)
    for k in ("SSL_CERT_FILE", "REQUESTS_CA_BUNDLE"):
        if env.get(k, "").startswith(BUNDLE_DIR):
            env.pop(k)
    return env


def _test_new_helper(exe):
    """Run the downloaded helper once, before anything is replaced."""
    result_file = os.path.join(UPDATE_STAGING, "selftest.json")
    try:
        subprocess.run([exe, "--yt-dlp-selftest", result_file], env=_child_env(KLIPS_NO_YTDLP_UPDATE="1"),
                       timeout=240, capture_output=True, **_SUBPROCESS_FLAGS)
    except OSError as e:
        # 4551 = Smart App Control, 1260 = blocked by policy: the installed helper stays in use
        raise UpdateError("blocked" if getattr(e, "winerror", None) in (4551, 1260) else "failed", str(e))
    try:
        with open(result_file, encoding="utf-8") as f:
            res = json.load(f)
    except Exception:
        res = {}
    if not res.get("version"):
        raise UpdateError("failed", "the new helper does not start: " + str(res.get("error"))[:200])


def _retry_io(fn, *args):
    """Antivirus or the browser can hold a file for a moment right after it was written."""
    for attempt in range(8):
        try:
            return fn(*args)
        except PermissionError:
            if attempt == 7:
                raise
            time.sleep(0.4)


def _sync_tree(src, dst, keep=()):
    """Make `dst` equal to `src`, file by file. The folder itself stays (the browser loaded the
    extension from it); top-level names in `keep` are left alone."""
    wanted = set()
    for base, _dirs, files in os.walk(src):
        rel = os.path.relpath(base, src)
        os.makedirs(os.path.normpath(os.path.join(dst, rel)), exist_ok=True)
        for name in files:
            r = os.path.normpath(os.path.join(rel, name))
            wanted.add(r)
            if r in keep:
                continue
            target = os.path.join(dst, r)
            shutil.copyfile(os.path.join(base, name), target + ".new")
            _retry_io(os.replace, target + ".new", target)
    for base, _dirs, files in os.walk(dst, topdown=False):
        for name in files:
            r = os.path.normpath(os.path.relpath(os.path.join(base, name), dst))
            if r not in wanted and r not in keep:
                _retry_io(os.remove, os.path.join(base, name))
        if base != dst and not os.listdir(base):
            os.rmdir(base)


def _record_installed_version(version):
    """Settings > Apps shows this number (only if that entry is for this copy)."""
    if not winreg:
        return
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Uninstall\KLIPS",
                            0, winreg.KEY_READ | winreg.KEY_SET_VALUE) as key:
            where = winreg.QueryValueEx(key, "InstallLocation")[0]
            if os.path.normcase(os.path.normpath(where)) == os.path.normcase(os.path.normpath(current_dir)):
                winreg.SetValueEx(key, "DisplayVersion", 0, winreg.REG_SZ, version)
    except OSError:
        pass


def _new_helper_answers(proc, seconds=90):
    end = time.time() + seconds
    while time.time() < end and proc.poll() is None:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/health", timeout=2) as r:
                if json.load(r).get("service") == "KLIPS Helper":
                    return True
        except Exception:
            pass
        time.sleep(0.5)
    return False


def _spawn_helper(**env):
    kw = {"creationflags": CREATE_NO_WINDOW | 0x00000200} if IS_WINDOWS else {"start_new_session": True}
    return subprocess.Popen([_helper_path()], cwd=current_dir, env=_child_env(**env),
                            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **kw)


def _restart_into_new_helper(version, rollback):
    """Hand the port to the new helper and leave. If it doesn't answer, put the old files back
    and start the old helper again."""
    RESTARTING.set()                          # main() must not end the process under us
    if started_by_service_manager():
        os._exit(0)                           # launchd (KeepAlive) starts the new binary
    HTTP_SERVER.shutdown()
    HTTP_SERVER.server_close()
    if TRAY_ICON:
        try:
            TRAY_ICON.visible = False
        except Exception:
            pass
    # The window runs from this exe: close it, or the old file stays locked; the new helper reopens it
    reopen = {"KLIPS_REOPEN_WINDOW": "1"} if close_app_window() else {}
    proc = None
    try:
        proc = _spawn_helper(KLIPS_UPDATED=version, **reopen)
        ok = _new_helper_answers(proc)
    except OSError as e:
        print(f"⚠️ [KLIPS] New helper did not start: {e}")
        ok = False
    if not ok:
        print("⚠️ [KLIPS] Update rolled back: the new helper did not answer")
        if proc and proc.poll() is None:
            if IS_WINDOWS:
                subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], capture_output=True, **_SUBPROCESS_FLAGS)
            else:
                proc.kill()
            time.sleep(1)
        try:
            rollback()
        finally:
            _spawn_helper()
    os._exit(0)


def install_update():
    """Returns the installed version. Raises UpdateError with the old version still in place."""
    if not can_self_update():
        raise UpdateError("unsupported")
    ext_dir = os.path.join(current_dir, "extension")
    shutil.rmtree(UPDATE_STAGING, ignore_errors=True)
    os.makedirs(UPDATE_STAGING, exist_ok=True)
    UPDATE_STATUS.update(stage="downloading", pct=0)
    package = os.path.join(UPDATE_STAGING, _update_package_name())
    version = _fetch_update_package(package)
    installed = _manifest_version(ext_dir)
    if not _version_tuple(version) or (_version_tuple(installed) or (0,)) >= _version_tuple(version):
        return installed                      # already on disk: the browser only has to reload it

    UPDATE_STATUS.update(stage="checking", pct=82)
    new = _unpack_update(package, os.path.join(UPDATE_STAGING, "new"))
    new_ext = os.path.join(new, "extension")
    if _manifest_version(new_ext) != version:
        raise UpdateError("failed", "package version does not match the release")
    helper = _helper_path()
    new_helper = os.path.join(new, os.path.basename(helper))
    if IS_MAC:
        os.chmod(new_helper, 0o755)
    # Releases reuse the same exe when the helper's code didn't change: then nothing restarts
    swap_helper = _sha256_file(new_helper) != _sha256_file(helper)
    if swap_helper:
        _test_new_helper(new_helper)

    end = time.time() + 180                   # let a clip that is being made finish first
    while swap_helper and ACTIVE_CLIPS and time.time() < end:
        time.sleep(0.5)

    UPDATE_STATUS.update(stage="installing", pct=92)
    old_ext = os.path.join(UPDATE_STAGING, "old-extension")
    old_helper = os.path.join(UPDATE_STAGING, "old-" + os.path.basename(helper))
    shutil.copytree(ext_dir, old_ext)
    moved = []                                # old_helper may exist from an earlier update: don't trust the file

    def rollback():
        if moved:
            _retry_io(os.replace, old_helper, helper)
        _sync_tree(old_ext, ext_dir, keep=UPDATE_KEEP)
        _record_installed_version(installed)

    try:
        if swap_helper:
            _retry_io(os.replace, helper, old_helper)     # a running exe can be moved, not overwritten
            moved.append(True)
            _retry_io(os.replace, new_helper, helper)
        _sync_tree(new_ext, ext_dir, keep=UPDATE_KEEP)
        _record_installed_version(version)
    except Exception as e:
        rollback()
        raise UpdateError("failed", str(e))
    if swap_helper:
        print(f"⚡ [KLIPS] Updated to {version}, restarting")
        UPDATE_STATUS.update(stage="restarting", pct=96)
        time.sleep(1.5)                       # one more status poll gets its answer
        _restart_into_new_helper(version, rollback)
    return version


def _update_thread():
    try:
        before = _manifest_version(os.path.join(current_dir, "extension"))
        version = install_update()
        UPDATE_STATUS.update(stage="done", pct=100, error=None)
        print(f"⚡ [KLIPS] Extension files are at {version}")
        if version != before:
            notify_user("KLIPS", ui("updated").replace("{v}", version))
    except Exception as e:
        print(f"⚠️ [KLIPS] Update failed: {e}")
        UPDATE_STATUS.update(stage="error", error=getattr(e, "code", None) if isinstance(e, UpdateError) else "failed")
    finally:
        shutil.rmtree(UPDATE_STAGING, ignore_errors=True)


def start_update():
    """False if this copy can't update itself. A second call while one is running changes nothing."""
    if not can_self_update():
        return False
    with _UPDATE_LOCK:
        if UPDATE_STATUS["stage"] in ("idle", "done", "error"):
            UPDATE_STATUS.update(stage="downloading", pct=0, error=None)
            # not a daemon: the process must not go away between the two file moves
            threading.Thread(target=_update_thread, daemon=False).start()
    return True


def clean_update_leftovers():
    """The previous helper's exe can only be deleted once that process is gone."""
    # The old process can take a while to let go of its files (its launcher cleans up after it):
    # try again for a few minutes instead of once.
    for wait in (30, 15, 15, 30, 60, 120):
        time.sleep(wait)
        if UPDATE_STATUS["stage"] != "idle":
            return
        shutil.rmtree(UPDATE_STAGING, ignore_errors=True)
        if not os.path.exists(UPDATE_STAGING):
            return


# ---------- Progress of the clip being made (the extension's button ring shows it) ----------
PROGRESS = {}                       # job id -> {"pct": 0-100, "stage": str, "t": time}
_progress_local = threading.local()  # the job of the request this thread is serving


class ClipCancelled(BaseException):
    """The user pressed the button again while the clip was being made. A BaseException so the
    many `except Exception` fallbacks (TikWM, direct stream…) don't swallow it and try again."""


CANCELLED = {}                      # job id -> time the extension asked to stop it
_JOB_PROCS = {}                     # job id -> FFmpeg process running for it (killed on cancel)


def cancel_job(job):
    CANCELLED[job] = time.time()
    for k in [k for k, t in CANCELLED.items() if time.time() - t > 600]:
        CANCELLED.pop(k, None)
    proc = _JOB_PROCS.get(job)
    if proc and proc.poll() is None:
        try:
            proc.kill()
        except Exception:
            pass


def check_cancelled():
    job = getattr(_progress_local, "job", None)
    if job and job in CANCELLED:
        raise ClipCancelled()


def run_ffmpeg(cmd, timeout, duration=0, span=None):
    """subprocess.run(cmd, capture_output=True, check=True) that a cancel stops at once.
    With `duration` (seconds of video) and `span` (from %, to %) the button follows the encoder."""
    check_cancelled()
    job = getattr(_progress_local, "job", None)
    follow = bool(job and duration and span)
    if follow:
        cmd = [cmd[0], "-loglevel", "error", "-progress", "pipe:1", *cmd[1:]]
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **_SUBPROCESS_FLAGS)
    if job:
        _JOB_PROCS[job] = proc
    late = threading.Timer(timeout, proc.kill)
    try:
        if follow:
            late.start()
            for line in proc.stdout:
                m = re.match(rb"out_time_us=(\d+)", line)
                if m:
                    set_progress(span[0] + (span[1] - span[0]) * min(1.0, int(m.group(1)) / 1e6 / duration), "convert")
        out, err = proc.communicate(timeout=timeout)
    except BaseException:
        proc.kill()
        proc.communicate()
        raise
    finally:
        late.cancel()
        if job:
            _JOB_PROCS.pop(job, None)
    check_cancelled()
    if proc.returncode:
        raise subprocess.CalledProcessError(proc.returncode, cmd, out, err)
    return proc


RESULTS = {}                        # job id -> (time, answer of /clip)


def keep_result(answer):
    """The browser may stop the extension's worker while a clip is being made; the page then gets
    the answer from /result."""
    job = getattr(_progress_local, "job", None)
    if job:
        RESULTS[job] = (time.time(), answer)
        for k in [k for k, (t, _) in RESULTS.items() if time.time() - t > 600]:
            RESULTS.pop(k, None)
    return json.dumps(answer).encode()


def set_progress(pct, stage=None):
    check_cancelled()                # every progress step is also a place to stop
    job = getattr(_progress_local, "job", None)
    if not job:
        return
    cur = PROGRESS.get(job) or {"pct": 0, "stage": "start"}
    pct = max(cur["pct"], min(99, int(pct)))      # never goes backwards; 100 = done
    PROGRESS[job] = {"pct": pct, "stage": stage or cur["stage"], "t": time.time()}
    # forget finished/abandoned jobs after 10 minutes
    for k in [k for k, v in PROGRESS.items() if time.time() - v["t"] > 600]:
        PROGRESS.pop(k, None)


def _ytdlp_progress_hook(d):
    if d.get("status") != "downloading":
        return
    total = d.get("total_bytes") or d.get("total_bytes_estimate")
    done = d.get("downloaded_bytes") or 0
    if total:
        set_progress(15 + 50 * min(1.0, done / total), "download")
    else:
        frag = d.get("fragment_index"), d.get("fragment_count")
        if frag[0] and frag[1]:
            set_progress(15 + 50 * min(1.0, frag[0] / frag[1]), "download")


TWITCH_AD_MESSAGE = "Twitch şu an reklam gösteriyor — reklam bitince tekrar dene"


def _parse_media_playlist(text):
    """Segments of an HLS media playlist as (sequence, duration, title, uri), plus the init
    segment URI (#EXT-X-MAP) if any."""
    m = re.search(r"#EXT-X-MEDIA-SEQUENCE:(\d+)", text)
    seq = int(m.group(1)) if m else 0
    m = re.search(r'#EXT-X-MAP:.*?URI="([^"]+)"', text)
    init = m.group(1) if m else None
    segs, pending = [], None
    for line in text.splitlines():
        line = line.strip()
        if line.startswith("#EXTINF:"):
            dur, _, title = line[8:].partition(",")
            try:
                pending = (float(dur), title.strip())
            except ValueError:
                pending = (0.0, title.strip())
        elif line and not line.startswith("#") and pending:
            segs.append((seq, pending[0], pending[1], line))
            seq += 1
            pending = None
    return segs, init


def _twitch_ad_filter(text, segs):
    """Which segments are ads. Twitch stitches ads (and the "Commercial break in progress"
    slate) into the same playlist; the stream's own segments are titled `live`. If no segment
    says `live` the playlist is either all ads (ad markers present) or a format we don't know
    (then nothing is treated as an ad, so a Twitch change can't break live clips)."""
    if any(t == "live" for _, _, t, _ in segs):
        return lambda title: title != "live"
    low = text.lower()
    all_ads = "stitched-ad" in low or "twitch-ad" in low or "x-tv-twitch-ad" in low
    return lambda title: all_ads


def _record_live_without_ads(stream, headers, seconds, out):
    """Record the newest `seconds` of a Twitch live stream, skipping stitched-in ad segments.
    Keeps polling the playlist (the live window is only ~15-30 s) until enough real stream has
    arrived. Raises TWITCH_AD_MESSAGE if an ad break leaves too little of the stream."""
    tmpdir = tempfile.mkdtemp(prefix="klips_live_", dir=KLIPS_DIR)
    seen, live, init_bytes, ads = set(), [], None, 0
    deadline = time.time() + seconds + 75     # room for a pre-roll / short ad break

    def fetch(url, timeout=10):
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.read()

    try:
        while True:
            text = fetch(stream).decode("utf-8", "replace")
            segs, init = _parse_media_playlist(text)
            is_ad = _twitch_ad_filter(text, segs)
            m = re.search(r"#EXT-X-TARGETDURATION:(\d+(?:\.\d+)?)", text)
            target = max(1.0, float(m.group(1))) if m else 2.0
            if init and init_bytes is None:
                init_bytes = fetch(urllib.parse.urljoin(stream, init))
            for n, dur, title, uri in segs:
                check_cancelled()
                if n in seen:
                    continue
                seen.add(n)
                if is_ad(title):
                    ads += 1
                    continue
                path = os.path.join(tmpdir, f"{n:012d}.ts")
                with open(path, "wb") as f:
                    if init_bytes:
                        f.write(init_bytes)
                    f.write(fetch(urllib.parse.urljoin(stream, uri)))
                live.append((dur, path))
            got = sum(d for d, _ in live)
            if got >= seconds or "#EXT-X-ENDLIST" in text or time.time() > deadline:
                break
            set_progress(15 + 60 * min(1.0, got / max(1, seconds)), "live")
            time.sleep(max(1.0, target / 2))

        # Newest `seconds` only (the first poll may return a longer window than asked for)
        while len(live) > 1 and sum(d for d, _ in live[1:]) >= seconds:
            live.pop(0)
        got = sum(d for d, _ in live)
        if ads:
            print(f"⚡ [KLIPS] Twitch: skipped {ads} ad segment(s), kept {got:.0f}s of stream")
        if got < min(5.0, seconds * 0.5):
            raise RuntimeError(TWITCH_AD_MESSAGE if ads else "Canlı yayından klip alınamadı")
        # Concat demuxer: each segment starts where the previous one ended, so a skipped ad
        # break doesn't leave a frozen gap in the clip.
        listfile = os.path.join(tmpdir, "list.txt")
        with open(listfile, "w", encoding="utf-8") as f:
            for _, p in live:
                f.write("file '" + p.replace("\\", "/").replace("'", "'\\''") + "'\n")
        cmd = [FFMPEG_PATH, "-y", "-f", "concat", "-safe", "0", "-i", listfile,
               "-t", str(seconds), "-c", "copy", "-bsf:a", "aac_adtstoasc", "-movflags", "+faststart", out]
        run_ffmpeg(cmd, timeout=120)
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)


def _youtube_live_back(parts, headers, seconds, out):
    """The last `seconds` of a YouTube stream at once. Its playlist lists only the last 30 s, but
    the pieces before them are still there under the numbers before (…/sq/<n>/…)."""
    from concurrent.futures import ThreadPoolExecutor

    def get(url):
        for attempt in (1, 2, 3):
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=10) as r:
                    return r.read()
            except Exception:
                if attempt == 3:
                    raise

    lists = []
    for p in parts:
        text = get(p["url"]).decode("utf-8", "replace")
        url = [line for line in text.splitlines() if line.startswith("http")][-1]
        length = float(re.findall(r"#EXTINF:([\d.]+)", text)[-1])
        lists.append((url, int(re.search(r"/sq/(\d+)/", url).group(1)), length))
    last, length = min(n for _, n, _ in lists), lists[0][2]
    numbers = range(max(0, last - -int(-seconds // length) + 1), last + 1)
    print(f"⚡ [KLIPS] Live clip (YouTube): last {seconds}s ({len(numbers)} pieces of {length:.0f}s)")
    files, done = [], 0
    try:
        for i, (url, n, _) in enumerate(lists):
            files.append(f"{out}.{i}.ts")
            with ThreadPoolExecutor(4) as pool, open(files[-1], "wb") as f:
                jobs = [pool.submit(get, url.replace(f"/sq/{n}/", f"/sq/{k}/")) for k in numbers]
                try:
                    for job in jobs:
                        f.write(job.result())
                        done += 1
                        set_progress(15 + 50 * done / (len(numbers) * len(lists)), "download")
                except BaseException:
                    for job in jobs:
                        job.cancel()
                    raise
        cmd = [FFMPEG_PATH, "-y"]
        for f in files:
            cmd += ["-i", f]
        if len(files) > 1:
            cmd += ["-map", "0:v:0", "-map", "1:a:0"]
        run_ffmpeg(cmd + ["-c", "copy", "-bsf:a", "aac_adtstoasc", "-movflags", "+faststart", out], timeout=120)
    finally:
        for f in files:
            try:
                os.remove(f)
            except OSError:
                pass


def clip_live(page_url, seconds, cookies_text=None, max_height=720):
    """The last `seconds` of a LIVE stream (YouTube live, Twitch, Kick…). yt-dlp would try to
    record the whole broadcast, so instead: get the stream's HLS playlist from yt-dlp, then let
    FFmpeg start a few segments before the live edge and copy `seconds` of it (no re-encode)."""
    import math
    yt_dlp = _import_ytdlp()
    set_progress(5, "live")
    # YouTube live serves picture and sound as separate HLS streams; Twitch/Kick as one
    opts = {"quiet": True, "skip_download": True, "noplaylist": True,
            # 720p: a chat clip doesn't need 1080p60, and the smaller file usually skips the
            # slow "shrink for chat" re-encode entirely
            "format": f"bestvideo[protocol^=m3u8][height<={max_height}]+bestaudio[protocol^=m3u8]"
                      f"/best[protocol^=m3u8][height<={max_height}]/best[protocol^=m3u8]/best"}
    cookies_path = None
    try:
        if cookies_text:
            fd, cookies_path = tempfile.mkstemp(prefix="klips_cookies_", suffix=".txt")
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(cookies_text)
            opts["cookiefile"] = cookies_path
        with _YTDLP_USE:
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(page_url, download=False)
    finally:
        if cookies_path:
            try:
                os.remove(cookies_path)
            except OSError:
                pass
    if info.get("_type") == "playlist" and info.get("entries"):
        info = info["entries"][0]
    parts = info.get("requested_formats") or [info]
    streams = [p.get("url") for p in parts if p.get("url")]
    headers = parts[0].get("http_headers") or info.get("http_headers") or {}
    if not streams or not all("m3u8" in str(p.get("protocol", "")) or ".m3u8" in str(p.get("url", "")) for p in parts):
        raise RuntimeError("Canlı yayın akışı bulunamadı")
    stream = streams[0]
    set_progress(15, "live")

    out = os.path.join(KLIPS_DIR, f"live_{uuid.uuid4().hex}.mp4")
    if len(streams) == 1 and ("twitch.tv" in page_url.lower() or "ttvnw.net" in stream.lower()):
        # Twitch stitches ads into the stream itself: record segment by segment and drop them
        print(f"⚡ [KLIPS] Live clip (Twitch, ads skipped): last {seconds}s")
        _record_live_without_ads(stream, headers, seconds, out)
        set_progress(80, "convert")
        if not os.path.exists(out) or os.path.getsize(out) < 15000:
            raise RuntimeError("Canlı yayından klip alınamadı")
        final = ensure_whatsapp_compatible(out)
        return {"path": final} if final else None

    if re.search(r"youtube\.com/|youtu\.be/", page_url):
        try:
            _youtube_live_back(parts, headers, seconds, out)
            final = ensure_whatsapp_compatible(out, skip_if_compliant=True)
            if final and os.path.getsize(final) > 15000:
                return {"path": final}
        except Exception as e:
            print(f"⚡ [KLIPS] Live clip goes through FFmpeg: {str(e)[:200]}")

    # Segment length of the stream → how many segments back to start for `seconds`
    target = 6.0
    try:
        req = urllib.request.Request(stream, headers=headers)
        with urllib.request.urlopen(req, timeout=10) as resp:
            text = resp.read(200000).decode("utf-8", "replace")
        m = re.search(r"#EXT-X-TARGETDURATION:(\d+(?:\.\d+)?)", text)
        if m:
            target = max(1.0, float(m.group(1)))
        window = sum(float(x) for x in re.findall(r"#EXTINF:([\d.]+)", text))
        if window and seconds > window:
            # Kick/Twitch keep only ~30 s: the rest is recorded as the stream goes on
            print(f"⚡ [KLIPS] Live window is {window:.0f}s; recording {seconds - window:.0f}s more")
    except Exception:
        pass
    back = int(math.ceil(seconds / target)) + 1

    header_blob = "".join(f"{k}: {v}\r\n" for k, v in headers.items() if k.lower() in ("user-agent", "referer", "origin", "cookie"))
    cmd = [FFMPEG_PATH, "-y"]
    if header_blob:
        cmd += ["-headers", header_blob]
    for s in streams:   # picture (+ separate sound), each starting the same number of segments back
        cmd += ["-live_start_index", str(-back), "-i", s]
    if len(streams) > 1:
        cmd += ["-map", "0:v:0", "-map", "1:a:0"]
    cmd += ["-t", str(seconds), "-c", "copy", "-bsf:a", "aac_adtstoasc", "-movflags", "+faststart", out]
    print(f"⚡ [KLIPS] Live clip: last {seconds}s ({back} segments of ~{target:.0f}s)")
    run_ffmpeg(cmd, timeout=seconds + 120)
    set_progress(80, "convert")
    if not os.path.exists(out) or os.path.getsize(out) < 15000:
        raise RuntimeError("Canlı yayından klip alınamadı")
    final = ensure_whatsapp_compatible(out)
    return {"path": final} if final else None


class _YtDlpLog:
    """yt-dlp's messages: each step before the download moves the button on a little, warnings
    and errors go to the log."""

    def __init__(self):
        self.steps = 0

    def debug(self, msg):
        if self.steps < 10 and re.match(r"\[(?!download|debug)", str(msg)):
            self.steps += 1
            set_progress(4 + self.steps, "prepare")

    info = debug

    def warning(self, msg):
        print(f"WARNING: {msg}")

    def error(self, msg):
        print(msg)


def _pick_album_video(ydl, url):
    """An Instagram post with several pictures and videos: the one the page shows (?img_index=),
    else the first video. yt-dlp alone stops at the first picture, or downloads every video."""
    info = ydl.extract_info(url, download=False, process=False)
    entries = list(info.get("entries") or [])
    if entries:
        m = re.search(r"[?&]img_index=(\d+)", url)
        shown = entries[int(m.group(1)) - 1:][:1] if m and int(m.group(1)) else []
        video = next((e for e in shown + entries if e.get("formats") or e.get("url")), None)
        if not video:
            raise RuntimeError("no video in this post")
        info = {**video, **{k: info[k] for k in ("extractor", "extractor_key", "webpage_url", "original_url") if info.get(k)}}
    ydl.process_ie_result(info, download=True)


def _mp4_segments(head):
    """(bytes before the index, [(start second, first byte, last byte), ...]) from the first bytes
    of a YouTube MP4 stream. ValueError if there is no such index in them."""
    pos = 0
    while pos + 8 <= len(head):
        size, kind = struct.unpack(">I4s", head[pos:pos + 8])
        if kind == b"sidx":
            break
        if size < 8 or kind in (b"moof", b"mdat"):
            raise ValueError("no index")
        pos += size
    else:
        raise ValueError("no index")
    if pos + size > len(head):
        raise ValueError("index too long")
    init, box = head[:pos], head[pos:pos + size]
    scale, = struct.unpack(">I", box[16:20])
    if box[8]:
        (first, offset), at = struct.unpack(">QQ", box[20:36]), 36
    else:
        (first, offset), at = struct.unpack(">II", box[20:28]), 28
    count, = struct.unpack(">H", box[at + 2:at + 4])
    when, byte, segments = first, pos + size + offset, []
    for i in range(count):
        ref, length, _ = struct.unpack(">III", box[at + 4 + i * 12:at + 16 + i * 12])
        if ref >> 31:
            raise ValueError("nested index")
        segments.append((when / scale, byte, byte + ref - 1))
        when += length
        byte += ref
    return init, segments


def run_ytdlp_range(args):
    """A range of a YouTube video: only the bytes of these seconds, in requests YouTube answers at
    full speed. FFmpeg's one long request is slowed down to about the speed of the video (20 s
    for a 30 s clip). Anything unexpected about the streams: yt-dlp and FFmpeg do it."""
    yt_dlp = _import_ytdlp()
    start, end = map(int, args[args.index("--download-sections") + 1].lstrip("*").split("-"))
    parsed = yt_dlp.parse_options(list(args))
    opts = dict(parsed.ydl_opts, quiet=True, noprogress=True, logger=_YtDlpLog(), ignoreerrors=False, forceprint={})
    began, parts = time.time(), []
    with _YTDLP_USE, yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(parsed.urls[0], download=False)
        try:
            streams = info["requested_formats"]
            if [f.get("container") for f in streams] != ["mp4_dash", "m4a_dash"]:
                raise ValueError("other streams")
            name = os.path.join(KLIPS_DIR, f"{info['id']}_{uuid.uuid4().hex}")

            def fetch(f, first, last):
                req = yt_dlp.networking.Request(f["url"], headers={**(f.get("http_headers") or {}), "Range": f"bytes={first}-{last}"})
                for attempt in (1, 2, 3):
                    check_cancelled()
                    try:
                        with ydl.urlopen(req) as r:
                            data = r.read()
                        if r.status == 206 and data:
                            return data
                        raise ValueError(f"HTTP {r.status}")
                    except Exception:
                        if attempt == 3:
                            raise

            plan = []
            for f in streams:
                init, segments = _mp4_segments(fetch(f, 0, 262143))
                first = max([i for i, s in enumerate(segments) if s[0] <= start] or [0])
                wanted = [s for s in segments[first:] if s[0] < end]
                if not wanted or segments[first][0] > start + 1:
                    raise ValueError("range outside the video")
                plan.append((f, init, wanted[0][0], wanted[0][1], wanted[-1][2]))
            total, done = sum(p[4] - p[3] + 1 for p in plan), 0
            print(f"⚡ [KLIPS] {time.strftime('%H:%M:%S')} Download starts after {time.time() - began:.1f} s ({total / 1048576:.1f} MB)")
            inputs = []
            for i, (f, init, at, byte, last) in enumerate(plan):
                parts.append(f"{name}.{i}.part.mp4")
                with open(parts[-1], "wb") as out:
                    out.write(init)
                    while byte <= last:
                        data = fetch(f, byte, min(last, byte + 4 * 1024 * 1024 - 1))
                        out.write(data)
                        byte += len(data)
                        done += len(data)
                        set_progress(15 + 50 * min(1.0, done / total), "download")
                inputs += ["-ss", f"{max(0, start - at):.3f}", "-t", str(end - start), "-i", parts[-1]]
            run_ffmpeg([FFMPEG_PATH, "-y", *inputs, "-map", "0:v:0", "-map", "1:a:0", "-c", "copy", "-movflags", "+faststart", name + ".mp4"], timeout=300)
            return name + ".mp4"
        except Exception as e:
            print(f"⚡ [KLIPS] {time.strftime('%H:%M:%S')} Range goes through FFmpeg: {str(e)[:200]}")
        finally:
            for p in parts:
                try:
                    os.remove(p)
                except OSError:
                    pass
    return run_ytdlp(args)


def run_ytdlp(args):
    """Run yt-dlp and return the final file path (or None).

    In-process via the yt_dlp API whenever it is importable. The packaged helper used to start
    itself again (`KLIPSHelper --yt-dlp …`) for every clip; as a one-file build that meant
    unpacking the whole ~70 MB bundle (and antivirus-scanning it) before each download — the
    main reason copying felt slow. Falls back to a subprocess only if yt_dlp can't be imported.
    """
    try:
        yt_dlp = _import_ytdlp()
    except ImportError:
        yt_dlp = None

    if yt_dlp is not None:
        parsed = yt_dlp.parse_options(list(args))
        opts = dict(parsed.ydl_opts)
        captured = []
        opts["post_hooks"] = list(opts.get("post_hooks") or []) + [captured.append]
        began, started = time.time(), []

        def log_start(d):
            if not started:
                started.append(1)
                print(f"⚡ [KLIPS] {time.strftime('%H:%M:%S')} Download starts after {time.time() - began:.1f} s")

        opts["progress_hooks"] = list(opts.get("progress_hooks") or []) + [log_start, _ytdlp_progress_hook]
        opts["postprocessor_hooks"] = list(opts.get("postprocessor_hooks") or []) + [lambda d: set_progress(66, "convert")]
        opts["forceprint"] = {}          # no stdout needed (it is None in windowed builds)
        opts["quiet"] = True
        opts["noprogress"] = True
        opts["logger"] = _YtDlpLog()
        # The CLI default ("only_download") swallows errors; raise instead so the caller's
        # TikWM / X / direct-stream fallbacks run, exactly as with the old subprocess path.
        opts["ignoreerrors"] = False
        with _YTDLP_USE:
            try:
                with yt_dlp.YoutubeDL(opts) as ydl:
                    if re.search(r"instagram\.com/(?:reels?|p|tv)/", parsed.urls[0]):
                        _pick_album_video(ydl, parsed.urls[0])
                    else:
                        ydl.download(parsed.urls)
            except ImportError as e:
                # an updated yt-dlp that needs something the bundle lacks: bundled copy, once
                if not YTDLP_ACTIVE_ZIP:
                    raise
                disable_ytdlp_update(e)
                import yt_dlp as bundled
                with bundled.YoutubeDL(dict(opts)) as ydl:
                    ydl.download(parsed.urls)
        for cand in reversed(captured):
            if cand and os.path.exists(cand):
                return cand
        raise RuntimeError("yt-dlp finished without producing a file")

    result = subprocess.run(get_ytdlp_cmd() + list(args), capture_output=True, text=True, check=True, **_SUBPROCESS_FLAGS)
    for line in reversed((result.stdout or "").splitlines()):
        cand = line.strip()
        if cand and os.path.exists(cand):
            return cand
    return None


def run_ytdlp_youtube(args):
    """YouTube: ask the one client that needs no JavaScript puzzle first (1-2 s instead of 4-14 s
    until the download starts, same files). Whatever it can't get goes the usual way."""
    quick = list(args)
    if "-f" in quick:
        # only the separate streams: the usual way decides about anything less
        at = quick.index("-f") + 1
        quick[at] = quick[at].split("/best[ext=mp4][height")[0]
    run = run_ytdlp_range if "--download-sections" in quick and "-f" in quick and FFMPEG_PATH else run_ytdlp
    try:
        return run(["--extractor-args", "youtube:player_client=visionos;skip=hls"] + quick)
    except Exception as e:
        print(f"⚡ [KLIPS] {time.strftime('%H:%M:%S')} Quick way failed, trying the usual one: {str(e)[:200]}")
        return run(args)


def download_video_ytdlp(url, is_pro=True, dom_src=None, start_time=None, end_time=None, media_format="mp4", cookies_text=None, audio_src=None, max_height=1080, short_side=False, pick_1080=False, for_post=False):
    clean_url = (url or "").strip()
    max_height = max_height if max_height in (240, 360, 480, 720, 1080) else 1080
    is_mp3 = (str(media_format).lower() == "mp3")
    if is_mp3:
        dom_src = None  # Strictly ignore DOM video streams when MP3 audio is requested
    print(f"⚡ [KLIPS] {time.strftime('%H:%M:%S')} Processing video: {clean_url} (format: {media_format}, dom_src: {bool(dom_src)}, range: {start_time}-{end_time})")

    start_sec = parse_time_sec(start_time)
    end_sec = parse_time_sec(end_time)
    has_time_range = start_sec is not None and end_sec is not None and end_sec > start_sec

    is_twitter = ("twitter.com" in clean_url or "x.com" in clean_url)
    is_instagram = "instagram.com" in clean_url

    # Only the selected X player's progressive MP4, never a sniffed fragment.
    if is_twitter and not has_time_range and dom_src and re.fullmatch(
            r"https://video\.twimg\.com/[^?#]+\.mp4(?:\?[^#]*)?", dom_src, re.I
    ) and is_valid_progressive_video_url(dom_src):
        res = download_direct_stream(dom_src, "direct_video", referer=clean_url, for_post=for_post)
        if res:
            return res

    if not is_mp3 and not is_twitter and not is_instagram and dom_src and is_valid_progressive_video_url(dom_src) and not has_time_range:
        print("⚡ [KLIPS] Direct progressive HTTP stream provided, downloading directly...")
        res = download_direct_stream(dom_src, "direct_video", referer=clean_url)
        if res:
            return res

    # 1b. Instagram DM direct stream support:
    # In Instagram DM (/direct/) or when clean_url is a direct video/CDN stream
    has_ig_shortcode = bool(re.search(r'instagram\.com/(?:reel|reels|p|tv)/([A-Za-z0-9_-]{9,15})', clean_url))
    # Stories: the stream the page plays is video-only (Instagram sends sound separately), so the
    # story URL goes through yt-dlp with the user's session cookies, which merges picture + sound.
    # The page stream stays as the fallback below.
    has_ig_story = bool(re.search(r'instagram\.com/stories/', clean_url))
    # Fastest and most reliable: the page's own picture + sound streams of this clip, merged
    # without re-encoding (the page found both; see findInstagramCdnStreams in content.js)
    if (not is_mp3 and is_instagram and not has_time_range and audio_src and dom_src
            and is_instagram_cdn_url(dom_src) and is_valid_progressive_video_url(dom_src)):
        print("⚡ [KLIPS] Instagram picture + sound streams provided, merging...")
        res = download_direct_stream(dom_src, "instagram", audio_url=audio_src)
        if res:
            return res
    # No sound stream found: a story URL goes to yt-dlp with the session cookies (picture + sound);
    # the silent page stream stays as the last fallback below.
    if has_ig_story and cookies_text and re.search(r'instagram\.com/stories/[^/?#]+/\d+', clean_url):
        has_ig_shortcode = True
    if not is_mp3 and any(k in clean_url.lower() for k in ["cdninstagram.com", "fbcdn.net"]) and is_valid_progressive_video_url(clean_url):
        print("⚡ [KLIPS] Instagram direct CDN URL detected, downloading directly...")
        res = download_direct_stream(clean_url, "instagram_dm")
        if res:
            return res

    if not is_mp3 and is_instagram and not has_ig_shortcode and not has_time_range and dom_src and is_valid_progressive_video_url(dom_src):
        print("⚡ [KLIPS] Instagram DM/direct progressive CDN stream detected, downloading directly...")
        res = download_direct_stream(dom_src, "instagram")
        if res:
            return res

    # 2. TikTok specific optimizations: try TikWM first for watermark-free MP4
    if not is_mp3 and "tiktok.com" in clean_url and not has_time_range:
        if "/video/" in clean_url:
            tikwm_res = download_tiktok_tikwm(clean_url)
            if tikwm_res:
                return tikwm_res

    # 3. If it's a generic feed URL without ID and no direct stream
    has_ig_shortcode = has_ig_shortcode or bool(re.search(r'instagram\.com/(?:reel|reels|p|tv)/([A-Za-z0-9_-]{9,15})', clean_url))
    has_yt_id =bool(re.search(r'(?:shorts/|v=|youtu\.be/)([a-zA-Z0-9_-]{11})', clean_url))
    has_tw_id = bool(re.search(r'status/(\d+)', clean_url))
    is_generic_feed = (
        (is_twitter and not has_tw_id) or
        ("tiktok.com" in clean_url and not "/video/" in clean_url and not "/messages" in clean_url and (not dom_src or not is_valid_progressive_video_url(dom_src))) or
        ("instagram.com" in clean_url and not has_ig_shortcode and not "/direct/" in clean_url and (not dom_src or not is_valid_progressive_video_url(dom_src))) or
        (("youtube.com" in clean_url or "youtu.be" in clean_url) and not has_yt_id) or
        ((clean_url.rstrip("/").endswith("tiktok.com") or clean_url.rstrip("/").endswith("instagram.com") or clean_url.rstrip("/").endswith("youtube.com")) and (not dom_src or not is_valid_progressive_video_url(dom_src)))
    )
    if is_generic_feed and (not dom_src or dom_src.startswith("blob:")):
        return {"error": "feed_url", "message": "Tweet veya video bağlantısı tespit edilemedi. Lütfen tweet'i açıp tekrar deneyin."}

    out_template = os.path.join(KLIPS_DIR, f"%(id)s_{uuid.uuid4().hex}.%(ext)s")

    if is_mp3:
        cmd = [
            "--paths", KLIPS_DIR,
            "--paths", f"temp:{KLIPS_DIR}",
            "--no-playlist",
            "--force-overwrites",
            "-x",
            "--audio-format", "mp3",
            "--audio-quality", "0",
            "-o", out_template,
            "--print", "after_move:filepath",
        ]
    else:
        # Format: prefer AVC H.264 + AAC up to the chosen height (panel: 360p / 480p / 720p)
        h = max_height
        video_format = (f"bestvideo[vcodec^=avc][height<={h}]+bestaudio[acodec^=mp4a]/bestvideo[height<={h}]+bestaudio[ext=m4a]"
                        f"/bestvideo[height<={h}]+bestaudio/best[ext=mp4][height<={h}]/best[height<={h}]/best")
        if short_side:
            # A quality the user picked means the short side: a vertical Short at 720p is
            # 720x1280, not 404x720. Vertical streams are matched on width first.
            video_format = (f"bestvideo[vcodec^=avc][aspect_ratio<1][width<={h}]+bestaudio[acodec^=mp4a]"
                            f"/bestvideo[aspect_ratio<1][width<={h}]+bestaudio/") + video_format
        # Files that need no converting come first. Unless 1080p was picked by hand:
        #  - Instagram has the Reel ready as H.264 with sound (720p); its other streams are VP9,
        #    which took minutes to convert on a slow computer
        #  - a Short too big for a chat at 720p comes at 480p: sharper than shrinking the 720p one
        #    here, and that takes 15 s and more on a slow computer
        if not pick_1080:
            if is_instagram:
                video_format = "best*[ext=mp4][format_id!*=dash]/best[ext=mp4]/" + video_format   # best*: also a clip without sound
            elif "/shorts/" in clean_url and h >= 720:
                short = "bestvideo[vcodec^=avc][aspect_ratio<=1]"
                sound = "+bestaudio[acodec^=mp4a]/"
                video_format = ((f"{short}[width>=1000][width<=1080][filesize<7M]{sound}" if h >= 1080 else "")
                                + (f"{short}[width>=700][width<=720][filesize<9M]{sound}{short}[width>=470][width<=480]{sound}" if h >= 1080 else "")
                                + f"{short}[width>=700][width<=720]{sound}" + video_format)
        # No forced player_client: since late 2026 "android,web" only gets format 18 (360p) or
        # storyboard images from YouTube; yt-dlp's default clients get every resolution.
        cmd = [
            "--paths", KLIPS_DIR,
            "--paths", f"temp:{KLIPS_DIR}",
            "--no-playlist",
            "--force-overwrites",
            "--concurrent-fragments", "5",
            "-f", video_format,
            "--merge-output-format", "mp4",
            "-o", out_template,
            "--print", "after_move:filepath",
        ]

    # A request YouTube never answers is tried again after 10 s (yt-dlp's default: 20 s)
    cmd.extend(["--socket-timeout", "10"])

    # Enable Node.js runtime for solving YouTube JS challenges if installed
    if shutil.which("node"):
        cmd.extend(["--js-runtimes", "node"])

    # Enforce section limits if user specifically trimmed (fast stream cut without forced re-encode)
    if has_time_range:
        section_str = f"*{int(start_sec)}-{int(end_sec)}"
        cmd.extend(["--download-sections", section_str])

    if FFMPEG_PATH:
        cmd.extend(["--ffmpeg-location", FFMPEG_DIR or FFMPEG_PATH])
        if not is_mp3:
            cmd.extend(["--postprocessor-args", "ffmpeg:-movflags +faststart"])

    if "licdn.com" in clean_url.lower():
        # LinkedIn's video CDN (HLS playlists / MP4) wants to see linkedin.com as the referrer
        cmd.extend(["--referer", "https://www.linkedin.com/"])

    cookies_path = None
    if cookies_text:
        # Session cookies for sites that only serve video to logged-in users (sent by the
        # extension for that one site). Private temp file, deleted right after the download.
        try:
            fd, cookies_path = tempfile.mkstemp(prefix="klips_cookies_", suffix=".txt")
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(cookies_text)
            cmd.extend(["--cookies", cookies_path])
        except OSError:
            cookies_path = None

    # Only web links, and "--" so a "URL" starting with "-" can never be read as a yt-dlp option
    if not re.match(r'^https?://', str(clean_url or ''), re.I):
        return {"success": False, "error": "Invalid URL"}
    cmd.extend(["--", clean_url])

    try:
        try:
            out_path = run_ytdlp_youtube(cmd) if has_yt_id and re.search(r'youtube\.com/|youtu\.be/', clean_url) else run_ytdlp(cmd)
        finally:
            if cookies_path:
                try:
                    os.remove(cookies_path)
                except OSError:
                    pass
        if out_path and os.path.exists(out_path):
            if is_mp3:
                return {"path": out_path} if out_path.lower().endswith(".mp3") else None
            final_file = ensure_whatsapp_compatible(out_path, skip_if_compliant=True, long_side=1920 if pick_1080 else 1280)
            if final_file and os.path.exists(final_file):
                return {"path": final_file}
    except Exception as e:
        err_msg = getattr(e, "stderr", "") or str(e)
        print(f"⚠️ [KLIPS] Error during yt-dlp execution:\n{err_msg}")

        # Fallback for Twitter (X): Syndication & FxTwitter APIs
        if is_twitter and not is_mp3:
            tw_res = download_twitter_fallback(clean_url)
            if tw_res:
                return tw_res

        # Fallback for Vimeo: yt-dlp's web client requires login on vimeo.com, while player.vimeo.com works publicly
        if "vimeo.com" in clean_url.lower() and "player.vimeo.com" not in clean_url.lower():
            vm = re.search(r"vimeo\.com/(?:(?:channels|groups|album)/[^/]+/|video/|manage/videos/)?(\d{5,})(?:/([a-f0-9]{6,}))?", clean_url, re.I)
            if vm:
                player_url = f"https://player.vimeo.com/video/{vm.group(1)}" + (f"?h={vm.group(2)}" if vm.group(2) else "")
                vcmd = []
                skip_next = False
                for a in cmd[:-2]:
                    if skip_next:
                        skip_next = False
                        continue
                    if a == "--cookies":
                        skip_next = True
                        continue
                    vcmd.append(a)
                if "--referer" not in vcmd:
                    vcmd.extend(["--referer", "https://vimeo.com/"])
                if "--check-formats" not in vcmd:
                    vcmd.append("--check-formats")
                vcmd.extend(["--", player_url])
                try:
                    print(f"⚡ [KLIPS] Vimeo web client failed, trying player embed: {player_url}")
                    out_path = run_ytdlp(vcmd)
                    if out_path and os.path.exists(out_path):
                        if is_mp3:
                            return {"path": out_path} if out_path.lower().endswith(".mp3") else None
                        final_file = ensure_whatsapp_compatible(out_path, skip_if_compliant=True, long_side=1920 if pick_1080 else 1280)
                        if final_file and os.path.exists(final_file):
                            return {"path": final_file}
                except Exception as ve:
                    print(f"⚠️ [KLIPS] Vimeo player fallback failed: {ve}")

        # Fallback for TikTok: TikWM API
        if not is_mp3 and "tiktok.com" in clean_url and "/video/" in clean_url:
            tikwm_res = download_tiktok_tikwm(clean_url)
            if tikwm_res:
                return tikwm_res

        # Fallback for Instagram (e.g. DM / private reel): try direct stream if available
        if not is_mp3 and is_instagram and dom_src and is_valid_progressive_video_url(dom_src):
            print("⚡ [KLIPS] yt-dlp failed on Instagram, attempting direct stream fallback...")
            direct_res = download_direct_stream(dom_src, "instagram_dm")
            if direct_res:
                return direct_res

        # Fallback for TikTok DM direct stream if yt-dlp and TikWM fail
        if not is_mp3 and "tiktok.com" in clean_url and dom_src and is_valid_progressive_video_url(dom_src):
            print("⚡ [KLIPS] TikTok direct stream fallback...")
            direct_res = download_direct_stream(dom_src, "tiktok_dm")
            if direct_res:
                return direct_res

    # Final attempt for Twitter if yt-dlp didn't throw but created nothing
    if is_twitter and not is_mp3:
        tw_res = download_twitter_fallback(clean_url)
        if tw_res:
            return tw_res

    return None

def extract_mp3(path):
    """The sound of a video as an MP3 next to it (the video is removed). None: it has no sound."""
    probe = subprocess.run([FFMPEG_PATH, "-i", path], capture_output=True, text=True, errors="ignore", **_SUBPROCESS_FLAGS).stderr or ""
    if " Audio:" not in probe:
        return None
    out = os.path.splitext(path)[0] + ".mp3"
    run_ffmpeg([FFMPEG_PATH, "-y", "-i", path, "-vn", "-map", "0:a:0", "-c:a", "libmp3lame", "-q:a", "0", out],
               timeout=300, duration=_probe_duration(probe), span=(80, 95))
    try:
        os.remove(path)
    except OSError:
        pass
    return out


def download_sound(url, dom_src=None, cookies_text=None, audio_src=None, start_time=None, end_time=None):
    """MP3 of a clip. YouTube, a range and a bare link: yt-dlp gets the sound alone. When the page
    says which video was pressed (or yt-dlp can't), the video comes the way a copy does and its
    sound is taken out, so it is always the sound of that video."""
    is_yt = bool(re.search(r"(youtube\.com|youtu\.be)/", url or "", re.I))
    res = None
    if is_yt or start_time or not (dom_src or audio_src) or not FFMPEG_PATH:
        res = download_video_ytdlp(url, start_time=start_time, end_time=end_time, media_format="mp3", cookies_text=cookies_text)
        if is_yt or start_time or not FFMPEG_PATH or (res and res.get("path")):
            return res
    _progress_local.sound_only = True
    try:
        res = download_video_ytdlp(url, dom_src=dom_src, cookies_text=cookies_text, audio_src=audio_src, max_height=480, short_side=True)
    finally:
        _progress_local.sound_only = False
    if not res or not res.get("path") or res["path"].lower().endswith(".mp3"):
        return res
    path = extract_mp3(res["path"])
    return {"path": path} if path else {"error": "feed_url", "message": "Bu videoda ses yok."}


def launch_setup_wizard():
    """Open the setup wizard (repair / options / uninstall).

    Installed builds ship a copy of the setup app next to KLIPSHelper (KLIPS-Uninstaller.exe on
    Windows); started WITHOUT --uninstall it shows the normal wizard. Previously this menu item
    only opened the extension folder."""
    if IS_FROZEN:
        candidates = [os.path.join(current_dir, "KLIPS-Uninstaller.exe")] if IS_WINDOWS else []
        for exe in candidates:
            if os.path.exists(exe):
                subprocess.Popen([exe], cwd=current_dir, **_SUBPROCESS_FLAGS)
                return
        ext_dir = os.path.join(current_dir, "extension")
        open_folder_native(ext_dir if os.path.exists(ext_dir) else current_dir)
    else:
        script = os.path.join(current_dir, "installer.py")
        if not os.path.exists(script):
            script = os.path.join(current_dir, "setup_wizard.py")
        if os.path.exists(script):
            subprocess.Popen([sys.executable, script])


def resolve_clip_path(path):
    """Return the real path if it is a file inside KLIPS_DIR, else None.

    /copy, /open_file and /video used to accept ANY path. Because the server sends
    Access-Control-Allow-Origin: *, any website could read arbitrary local files
    (/video/../../secret) or launch programs (/open_file?path=...exe)."""
    if not path:
        return None
    try:
        base = os.path.realpath(KLIPS_DIR)
        real = os.path.realpath(path)
        if os.path.commonpath([base, real]) != base or not os.path.isfile(real):
            return None
        return real
    except (ValueError, OSError):
        return None


# Endpoints that change state or touch the desktop may only be called by the extension itself
# (Origin chrome-extension://…) or by local tools that send no Origin (installer health check).
EXTENSION_LAST_SEEN = None
EXTENSION_VERSION = None

# Prepared clips use the normal temporary directory and its size/age limits.
# Only a matching explicit /clip request can commit one to history and clipboard.
_PREPARED = {}
_PREPARED_LOCK = threading.Lock()
_PREPARE_SLOT = threading.BoundedSemaphore(1)


def remember_prepared(job, url, height, path):
    with _PREPARED_LOCK:
        now = time.monotonic()
        for key, item in list(_PREPARED.items()):
            if now - item[0] > 300 or not os.path.isfile(item[3]):
                _PREPARED.pop(key, None)
        _PREPARED[job] = (now, url, height, path)


def take_prepared(job, url, height):
    if not job:
        return None
    with _PREPARED_LOCK:
        item = _PREPARED.get(job)
        if not item or item[1:3] != (url, height):
            return None
        _PREPARED.pop(job)
    if time.monotonic() - item[0] > 300 or not os.path.isfile(item[3]):
        return None
    return item[3]


PRIVILEGED_PATHS = {"/prepare", "/clip", "/cancel", "/copy", "/open_file", "/open_folder", "/open_wizard", "/clean", "/update", "/result"}


def is_trusted_origin(origin):
    if not origin:
        return True
    return origin.startswith(("chrome-extension://", "moz-extension://", "extension://"))


# Per-start secret that proves a request comes from THE KLIPS extension, not just from any
# installed extension. It is written into KLIPS's own extension folder (klips-token.json), which
# the extension reads with chrome.runtime.getURL. Web pages and other extensions can't read that
# file (it isn't web-accessible). Firefox loads KLIPS from a signed .xpi, not from this folder,
# so requests from Firefox (see from_firefox) keep the previous check. If the folder can't be found or written,
# the token is off and the previous checks apply.
HELPER_TOKEN = None
TOKEN_FILE_NAME = "klips-token.json"
# The Chrome Web Store copy has no file from this folder either. It asks for the token with
# POST /token; the browser writes its id into Origin, and only the ids listed here get an answer.
STORE_EXTENSION_IDS = frozenset({"fdednbmgodbelkbeapeboibkodpmpmid"})


def _extension_dir():
    for d in (os.path.join(current_dir, "extension"), current_dir):
        if os.path.isfile(os.path.join(d, "manifest.json")):
            return d
    return None


def init_helper_token():
    global HELPER_TOKEN
    d = _extension_dir()
    if not d:
        return
    import secrets
    token = HELPER_TOKEN or secrets.token_hex(24)
    path = os.path.join(d, TOKEN_FILE_NAME)
    try:
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump({"token": token}, f)
        os.replace(tmp, path)
        HELPER_TOKEN = token
    except OSError as e:
        print(f"⚠️ [KLIPS] Could not write {TOKEN_FILE_NAME}: {e}")


def ensure_helper_token_file():
    """An update replaces the extension folder while the helper keeps running: put it back."""
    if HELPER_TOKEN:
        d = _extension_dir()
        if d and not os.path.isfile(os.path.join(d, TOKEN_FILE_NAME)):
            init_helper_token()


def from_firefox(headers):
    """Is this request (already known to carry X-KLIPS-Client) from a Firefox add-on?

    Firefox leaves Origin out when the add-on has permission for 127.0.0.1, which is the normal
    case, and marks the request "same-origin". A Chromium extension's request says "none" there,
    and no extension can set a Sec- header itself with fetch."""
    origin = headers.get("Origin") or ""
    if origin:
        return origin.startswith("moz-extension://")
    return "Firefox/" in (headers.get("User-Agent") or "") and headers.get("Sec-Fetch-Site") in ("same-origin", "cross-site")


def privileged_request_ok(headers):
    origin = headers.get("Origin") or ""
    if headers.get("X-KLIPS-Client") != "1" or not is_trusted_origin(origin):
        return False
    if HELPER_TOKEN and not from_firefox(headers):
        import hmac
        return hmac.compare_digest(headers.get("X-KLIPS-Token") or "", HELPER_TOKEN)
    return True


# ---------------------------------------------------------------------------
# The app window: a page at /app (app_ui.py) and the /ui/* calls it makes. The helper opens the
# page in a browser "app" window. It lists the clips made here (the list stays on this computer,
# in app-data next to the helper) and has the helper's own settings.
# ---------------------------------------------------------------------------
import app_ui

APP_DATA_DIR = os.path.join(current_dir, "app-data")
HISTORY_MAX = 200
_HISTORY_LOCK = threading.Lock()
SPEED_PARAMS = tuple(f"{rate:g}" for rate in SPEEDS)
SITE_NAMES = (
    (r"(^|\.)tiktok\.com$", "TikTok"), (r"(^|\.)instagram\.com$", "Instagram"),
    (r"(^|\.)(x|twitter)\.com$", "X"), (r"(^|\.)(youtube\.com|youtu\.be)$", "YouTube"),
    (r"(^|\.)(reddit\.com|redd\.it)$", "Reddit"), (r"(^|\.)linkedin\.com$", "LinkedIn"),
    (r"(^|\.)(facebook\.com|fb\.watch)$", "Facebook"), (r"(^|\.)twitch\.tv$", "Twitch"),
    (r"(^|\.)kick\.com$", "Kick"), (r"(^|\.)pinterest\.[a-z.]+$", "Pinterest"),
)


def ui_request_ok(headers):
    """A call from the app page itself. The browser writes Sec-Fetch-Site and Origin; a web page
    can't claim to be same-origin here, and can't add X-KLIPS-UI without a CORS preflight, which
    this server never approves for it."""
    if headers.get("X-KLIPS-UI") != "1" or headers.get("Sec-Fetch-Site") != "same-origin":
        return False
    return (headers.get("Origin") or "") in ("", f"http://127.0.0.1:{PORT}", f"http://localhost:{PORT}")


def _app_file(*parts):
    return os.path.join(APP_DATA_DIR, *parts)


def _read_json(name, default):
    try:
        with open(_app_file(name), encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, type(default)) else default
    except (OSError, ValueError):
        return default


def _write_json(name, data):
    os.makedirs(APP_DATA_DIR, exist_ok=True)
    tmp = _app_file(name + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
    _retry_io(os.replace, tmp, _app_file(name))


def history_enabled():
    return _read_json("settings.json", {}).get("history", True) is not False


def set_history_enabled(on):
    settings = _read_json("settings.json", {})
    settings["history"] = bool(on)
    _write_json("settings.json", settings)


def load_history():
    return [e for e in _read_json("history.json", [])
            if isinstance(e, dict) and re.fullmatch(r"[a-f0-9]{12}", str(e.get("id", "")))]


def site_name(url):
    host = (urllib.parse.urlsplit(url).hostname or "").lower()
    for pattern, name in SITE_NAMES:
        if re.search(pattern, host):
            return name
    return (host[4:] if host.startswith("www.") else host) or "Web"


def clip_label(url):
    """A short name for the list: the account, subreddit or kind of video, when the link says it."""
    path = urllib.parse.urlsplit(url).path
    site = site_name(url)
    m = re.search(r"/@([\w.\-]{1,40})", path)
    if m:
        return "@" + m.group(1)
    if site == "X":
        m = re.match(r"/([A-Za-z0-9_]{1,15})/status/", path)
        return "@" + m.group(1) if m else ""
    if site == "Instagram":
        m = re.match(r"/([\w.]{1,30})/(reel|p)/", path)
        return "@" + m.group(1) if m else ("Reel" if "/reel" in path else "")
    if site == "Reddit":
        m = re.search(r"/r/(\w{1,30})", path)
        return "r/" + m.group(1) if m else ""
    if site == "YouTube" and "/shorts/" in path:
        return "Shorts"
    return ""


def _thumb_path(entry_id):
    return _app_file("thumbs", entry_id + ".jpg")


def _remove_thumb(entry_id):
    try:
        os.remove(_thumb_path(entry_id))
    except OSError:
        pass


def record_clip(page_url, saved_path, media_format, speed):
    """Put a finished clip at the top of the app's list (the same link again moves up)."""
    try:
        if not page_url or not re.match(r"https?://", page_url, re.I) or not history_enabled():
            return
        page_url = page_url[:2000]
        fmt = "mp3" if media_format == "mp3" else "mp4"
        speed = speed if speed in SPEED_PARAMS and fmt != "mp3" else ""
        entry_id = hashlib.sha1(f"{page_url}|{fmt}|{speed}".encode()).hexdigest()[:12]
        entry = {"id": entry_id, "url": page_url, "site": site_name(page_url), "label": clip_label(page_url),
                 "file": os.path.basename(saved_path), "size": os.path.getsize(saved_path),
                 "fmt": fmt, "speed": speed, "t": time.time(), "dur": 0, "thumb": False}
        with _HISTORY_LOCK:
            items = load_history()
            old = next((e for e in items if e["id"] == entry_id), None)
            if old:
                entry["dur"], entry["thumb"] = old.get("dur", 0), bool(old.get("thumb"))
            items = [entry] + [e for e in items if e["id"] != entry_id]
            for e in items[HISTORY_MAX:]:
                _remove_thumb(e["id"])
            _write_json("history.json", items[:HISTORY_MAX])
        threading.Thread(target=_make_thumb, args=(entry_id, saved_path, fmt), daemon=True).start()
    except Exception as e:
        print(f"⚠️ [KLIPS] Clip list: {e}")


def _make_thumb(entry_id, path, fmt):
    """A small picture and the length of the clip, for its card in the app."""
    if not FFMPEG_PATH:
        return
    out = _thumb_path(entry_id)
    try:
        os.makedirs(os.path.dirname(out), exist_ok=True)
        cmd = [FFMPEG_PATH, "-hide_banner", "-nostdin", "-y", "-i", path]
        if fmt != "mp3":
            cmd += ["-ss", "0.5", "-frames:v", "1", "-vf", "scale=360:-2", "-q:v", "5", out]
        p = subprocess.run(cmd, capture_output=True, text=True, errors="replace", timeout=30, **_SUBPROCESS_FLAGS)
        dur = round(_probe_duration(p.stderr or ""), 1)
        thumb = fmt != "mp3" and os.path.isfile(out)
        with _HISTORY_LOCK:
            items = load_history()
            for e in items:
                if e["id"] == entry_id:
                    e["dur"], e["thumb"] = dur, thumb
            _write_json("history.json", items)
    except Exception as e:
        print(f"⚠️ [KLIPS] Clip picture: {e}")


def _clip_file(entry):
    """The clip's file in the temp folder, while it is still there (it is deleted after 10 minutes)."""
    path = resolve_clip_path(os.path.join(KLIPS_DIR, os.path.basename(str(entry.get("file") or ""))))
    try:
        return path if path and os.path.getsize(path) == entry.get("size") else None
    except OSError:
        return None


def history_for_ui():
    return [{**e, "exists": bool(_clip_file(e))} for e in load_history()]


def remove_history_entry(entry_id):
    with _HISTORY_LOCK:
        _write_json("history.json", [e for e in load_history() if e["id"] != entry_id])
    _remove_thumb(entry_id)


def clear_history():
    with _HISTORY_LOCK:
        _write_json("history.json", [])
    shutil.rmtree(_app_file("thumbs"), ignore_errors=True)


def copy_from_history(entry_id):
    """Copy a listed clip again. If its file is gone, the page makes the clip again from the link."""
    entry = next((e for e in load_history() if e["id"] == entry_id), None)
    if not entry:
        return {"ok": False}
    path = _clip_file(entry)
    if not path:
        return {"ok": False, "reclip": True}
    try:
        os.utime(path)          # another 10 minutes before the temp cleaner takes it
    except OSError:
        pass
    return {"ok": copy_file_to_clipboard(path)}


def _downloads_dir():
    """The user's Downloads folder (Windows asks the shell, as it may have been moved)."""
    if IS_WINDOWS:
        try:
            import ctypes
            from ctypes import wintypes

            class _GUID(ctypes.Structure):
                _fields_ = [("a", wintypes.DWORD), ("b", wintypes.WORD), ("c", wintypes.WORD), ("d", ctypes.c_ubyte * 8)]
            # FOLDERID_Downloads {374DE290-123F-4565-9164-39C4925E467B}
            fid = _GUID(0x374DE290, 0x123F, 0x4565, (ctypes.c_ubyte * 8)(0x91, 0x64, 0x39, 0xC4, 0x92, 0x5E, 0x46, 0x7B))
            out = ctypes.c_wchar_p()
            if ctypes.windll.shell32.SHGetKnownFolderPath(ctypes.byref(fid), 0, None, ctypes.byref(out)) == 0:
                path = out.value
                ctypes.windll.ole32.CoTaskMemFree(out)
                if path and os.path.isdir(path):
                    return path
        except Exception:
            pass
    path = os.path.join(os.path.expanduser("~"), "Downloads")
    return path if os.path.isdir(path) else os.path.expanduser("~")


def save_from_history(entry_id, folder=None, reveal=True):
    """Keep a listed clip: a copy goes to Downloads (the temp file is deleted after 10 minutes)
    and the folder opens with it selected. If the file is gone, the page makes it again first."""
    entry = next((e for e in load_history() if e["id"] == entry_id), None)
    if not entry:
        return {"ok": False}
    path = _clip_file(entry)
    if not path:
        return {"ok": False, "reclip": True}
    folder = folder or _downloads_dir()
    label = re.sub(r"[^\w\-@. ]+", "", str(entry.get("label") or entry.get("site") or "clip"), flags=re.UNICODE)[:40].strip(" .")
    ext = os.path.splitext(path)[1] or ".mp4"
    base = "KLIPS " + (label or "clip")
    dest = os.path.join(folder, base + ext)
    n = 2
    while os.path.exists(dest):
        dest = os.path.join(folder, f"{base} ({n}){ext}")
        n += 1
    try:
        shutil.copyfile(path, dest)
    except OSError as e:
        print(f"⚠️ [KLIPS] Could not save the clip: {e}")
        return {"ok": False}
    if reveal:
        open_file_native(dest)
    return {"ok": True, "name": os.path.basename(dest)}


def helper_version():
    """The release version, from the manifest of the extension next to the helper."""
    for d in (os.path.join(current_dir, "extension"), current_dir):
        v = _manifest_version(d)
        if v:
            return v
    return ""


def _app_browser_windows():
    """A Chromium browser that can open a page as an app window (Edge is always there)."""
    for exe in ("chrome.exe", "msedge.exe", "brave.exe"):
        for root in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
            try:
                with winreg.OpenKey(root, r"Software\Microsoft\Windows\CurrentVersion\App Paths" + "\\" + exe) as key:
                    path = str(winreg.QueryValue(key, None) or "").strip('"')
                if path and os.path.isfile(path):
                    return path
            except OSError:
                pass
    for base in (os.environ.get("ProgramFiles(x86)"), os.environ.get("ProgramFiles")):
        path = os.path.join(base or "", "Microsoft", "Edge", "Application", "msedge.exe")
        if base and os.path.isfile(path):
            return path
    return None


WINDOW_PROC = None          # the KLIPS window (its own process, see run_app_window)


def _frameless_window_possible():
    """Our own window without the system title bar: pywebview with WebView2 (Windows) or
    WebKit (macOS). Elsewhere, or without pywebview, the page opens as a browser app window."""
    if not (IS_WINDOWS or IS_MAC):
        return False
    try:
        import importlib.util
        return importlib.util.find_spec("webview") is not None
    except Exception:
        return False


def _window_command():
    if IS_FROZEN:
        return [sys.executable, "--window"]
    exe = sys.executable
    if IS_WINDOWS and exe.lower().endswith("python.exe"):
        exe = exe[:-10] + "pythonw.exe"
    return [exe, "-B", os.path.abspath(__file__), "--window"]


def open_app_window():
    """Show the KLIPS window: bring the open one to the front, or open it."""
    global WINDOW_PROC
    if _frameless_window_possible():
        if WINDOW_PROC is not None and WINDOW_PROC.poll() is None:
            try:
                os.makedirs(APP_DATA_DIR, exist_ok=True)
                with open(_app_file("focus-request"), "w", encoding="utf-8") as f:
                    f.write(str(time.time()))
                return True
            except OSError:
                pass
        try:
            # _child_env: the window unpacks its own copy, not this process's temporary one
            # (sharing it made the launcher show "Warning: failed to remove temporary directory")
            WINDOW_PROC = subprocess.Popen(_window_command(), cwd=current_dir, env=_child_env(), stdin=subprocess.DEVNULL,
                                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **_SUBPROCESS_FLAGS)
            return True
        except Exception as e:
            print(f"⚠️ [KLIPS] Could not start the window: {e}")
    return open_app_window_in_browser()


def close_app_window():
    """Close the KLIPS window if it is open. True if it was."""
    global WINDOW_PROC
    proc, WINDOW_PROC = WINDOW_PROC, None
    if proc is None or proc.poll() is not None:
        return False
    try:
        if IS_WINDOWS:      # the packaged window is a launcher plus the real process: end both
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(proc.pid)], capture_output=True, **_SUBPROCESS_FLAGS)
        else:
            proc.terminate()
        proc.wait(10)
    except Exception:
        pass
    return True


def _mac_icon_path():
    for base in (BUNDLE_DIR, current_dir):
        for name in ("icon256.png", "icon128.png"):
            path = os.path.join(base, "icons", name)
            if os.path.exists(path):
                return path
    return None


def _icon_sha(path):
    try:
        with open(path, "rb") as f:
            return hashlib.sha256(f.read()).hexdigest()
    except OSError:
        return ""


def make_mac_launcher(app_path, helper_path):
    """A small KLIPS.app that starts the helper, which shows the window (a running KLIPS opens
    its own). Double-clicking the bare binary opened Terminal. No Dock icon of its own."""
    try:
        contents = os.path.join(app_path, "Contents")
        macos = os.path.join(contents, "MacOS")
        resources = os.path.join(contents, "Resources")
        os.makedirs(macos, exist_ok=True)
        os.makedirs(resources, exist_ok=True)
        with open(os.path.join(contents, "Info.plist"), "wb") as f:
            plistlib.dump({"CFBundleName": "KLIPS", "CFBundleDisplayName": "KLIPS",
                           "CFBundleIdentifier": "com.klips.open", "CFBundleExecutable": "KLIPS",
                           "CFBundlePackageType": "APPL", "CFBundleIconFile": "KLIPS",
                           "CFBundleShortVersionString": "1.0", "LSUIElement": True}, f)
        script = os.path.join(macos, "KLIPS")
        quoted = helper_path.replace("\\", "\\\\").replace('"', '\\"').replace("$", "\\$").replace("`", "\\`")
        with open(script, "w", encoding="utf-8") as f:
            f.write(f'#!/bin/sh\nexec "{quoted}"\n')
        os.chmod(script, 0o755)
        icon = _mac_icon_path()
        icns = os.path.join(resources, "KLIPS.icns")
        stamp = os.path.join(resources, ".icon-sha")
        want_sha = _icon_sha(icon) if icon else ""
        have_sha = ""
        if os.path.exists(stamp):
            try:
                with open(stamp, encoding="utf-8") as f:
                    have_sha = f.read().strip()
            except OSError:
                pass
        if icon and (not os.path.exists(icns) or (want_sha and have_sha != want_sha)) and shutil.which("sips"):
            res = subprocess.run(["sips", "-s", "format", "icns", icon, "--out", icns], capture_output=True, timeout=20)
            if res.returncode == 0 and os.path.exists(icns):
                if want_sha:
                    with open(stamp, "w", encoding="utf-8") as f:
                        f.write(want_sha)
                try:
                    os.utime(app_path, None)  # nudge Finder/LaunchServices to refresh the bundle icon
                except OSError:
                    pass
        return True
    except Exception as e:
        print(f"⚠️ [KLIPS] Could not make KLIPS.app: {e}")
        return False


def _mac_launcher_needs_refresh(app_path, want_sha):
    if not os.path.exists(os.path.join(app_path, "Contents", "MacOS", "KLIPS")):
        return True
    if not want_sha:
        return False
    icns = os.path.join(app_path, "Contents", "Resources", "KLIPS.icns")
    stamp = os.path.join(app_path, "Contents", "Resources", ".icon-sha")
    have_sha = ""
    if os.path.exists(stamp):
        try:
            with open(stamp, encoding="utf-8") as f:
                have_sha = f.read().strip()
        except OSError:
            pass
    return not os.path.exists(icns) or have_sha != want_sha


def _ensure_mac_launcher():
    """KLIPS.app in the install folder (~/Applications/KLIPS, found by Spotlight and Launchpad)."""
    if IS_MAC and IS_FROZEN:
        icon = _mac_icon_path()
        want_sha = _icon_sha(icon) if icon else ""
        app = os.path.join(current_dir, "KLIPS.app")
        if _mac_launcher_needs_refresh(app, want_sha):
            make_mac_launcher(app, sys.executable)
        desktop_app = os.path.join(os.path.expanduser("~/Desktop"), "KLIPS.app")
        plist = os.path.join(desktop_app, "Contents", "Info.plist")
        if os.path.isfile(plist):
            try:
                with open(plist, "rb") as f:
                    info = plistlib.load(f)
                if info.get("CFBundleIdentifier") == "com.klips.open" and _mac_launcher_needs_refresh(desktop_app, want_sha):
                    make_mac_launcher(desktop_app, sys.executable)
            except Exception:
                pass


def _mac_app_icon():
    """The window process is a plain binary, not an .app: name it KLIPS in the menu bar and give
    its Dock icon the KLIPS logo. Called before and again after pywebview set up the app."""
    try:
        from Foundation import NSBundle
        info = NSBundle.mainBundle().infoDictionary()
        if info is not None:
            info["CFBundleName"] = "KLIPS"
    except Exception:
        pass
    try:
        from AppKit import NSApplication, NSImage
        from PyObjCTools import AppHelper
        icon = _mac_icon_path()
        if icon and os.path.exists(icon):
            image = NSImage.alloc().initWithContentsOfFile_(icon)
            NSApplication.sharedApplication().setApplicationIconImage_(image)
            AppHelper.callAfter(lambda: NSApplication.sharedApplication().setApplicationIconImage_(image))
    except Exception:
        pass


def _mac_bring_to_front():
    try:
        from AppKit import NSApplication
        from PyObjCTools import AppHelper
        AppHelper.callAfter(lambda: NSApplication.sharedApplication().activateIgnoringOtherApps_(True))
    except Exception:
        pass


def run_app_window():
    """`KLIPSHelper --window`: the window itself, frameless, with the page's own title bar buttons.
    If WebView2 or pywebview is missing, the page opens as a browser app window instead."""
    url = f"http://127.0.0.1:{PORT}/app" + ("?window=mac" if IS_MAC else "")
    try:
        import webview
        webview.settings["DRAG_REGION_DIRECT_TARGET_ONLY"] = True   # inputs inside the bar stay usable
        state = {"max": False}

        class Api:
            def minimize(self):
                win.minimize()

            def toggle_max(self):
                if state["max"]:
                    win.restore()
                else:
                    win.maximize()
                state["max"] = not state["max"]
                return state["max"]

            def close(self):
                win.destroy()

        win = webview.create_window("KLIPS", url, js_api=Api(), width=1180, height=800, min_size=(900, 600),
                                    frameless=True, easy_drag=False, background_color="#141318")
        stamp = _app_file("focus-request")

        def follow_focus_requests():
            selftest = os.environ.get("KLIPS_WINDOW_SELFTEST")      # CI: the packaged window opens
            if selftest:
                if IS_MAC:
                    _mac_app_icon()
                time.sleep(float(os.environ.get("KLIPS_WINDOW_SELFTEST_WAIT") or 3))
                try:
                    page = win.evaluate_js("document.body.className")
                except Exception as e:
                    page = f"? ({e})"
                with open(selftest, "w", encoding="utf-8") as f:
                    f.write(f"frameless window ok; page: {page}")
                win.destroy()
                return
            if IS_MAC:
                _mac_app_icon()
            try:
                seen = os.path.getmtime(stamp)
            except OSError:
                seen = 0
            while True:
                time.sleep(0.4)
                try:
                    t = os.path.getmtime(stamp)
                except OSError:
                    continue
                if t != seen:
                    seen = t
                    try:
                        win.restore()
                        state["max"] = False
                        win.on_top = True
                        win.on_top = False
                        if IS_MAC:
                            _mac_bring_to_front()
                    except Exception:
                        pass

        os.makedirs(APP_DATA_DIR, exist_ok=True)
        if IS_MAC:
            _mac_app_icon()
        webview.start(follow_focus_requests, gui="cocoa" if IS_MAC else "edgechromium", private_mode=False,
                      storage_path=os.path.join(APP_DATA_DIR, "webview"))
        os._exit(0)        # window closed: the focus watcher thread must not keep this process alive
    except Exception as e:
        print(f"⚠️ [KLIPS] Frameless window failed ({e}), using the browser")
        open_app_window_in_browser()


def open_app_window_in_browser():
    url = f"http://127.0.0.1:{PORT}/app"
    size = "--window-size=1180,800"
    try:
        if IS_WINDOWS:
            exe = _app_browser_windows() if winreg else None
            if exe:
                subprocess.Popen([exe, f"--app={url}", size, "--no-first-run", "--no-default-browser-check"], **_SUBPROCESS_FLAGS)
            else:
                os.startfile(url)
        elif IS_MAC:
            app = next((a for a in ("Google Chrome", "Microsoft Edge", "Brave Browser")
                        if os.path.isdir(f"/Applications/{a}.app")), None)
            subprocess.Popen(["open", "-na", app, "--args", f"--app={url}", size] if app else ["open", url])
        else:
            subprocess.Popen(["xdg-open", url])
        return True
    except Exception as e:
        print(f"⚠️ [KLIPS] Could not open the app window: {e}")
        return False


def _running_helper_ok():
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{PORT}/health", timeout=1.5) as r:
            return json.loads(r.read().decode("utf-8")).get("service") == "KLIPS Helper"
    except Exception:
        return False


def _uptime_seconds():
    if IS_WINDOWS and ctypes:
        try:
            ctypes.windll.kernel32.GetTickCount64.restype = ctypes.c_ulonglong
            return ctypes.windll.kernel32.GetTickCount64() / 1000
        except Exception:
            pass
    return 1e9


APP_CSP = ("default-src 'self'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; "
           "script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")


class ClipHTTPHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass  # Suppress console logging for pythonw / system tray silent mode

    def handle(self):
        try:
            super().handle()
        except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError):
            pass

    def send_cors_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def do_OPTIONS(self):
        self.send_response(200)
        origin = self.headers.get("Origin") or ""
        if origin.startswith(("chrome-extension://", "moz-extension://", "extension://")):
            # Only the extension may send X-KLIPS-Client; a web page's preflight is not approved
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-KLIPS-Client, X-KLIPS-Token")
        else:
            self.send_cors_headers()
        self.end_headers()

    def _drain_post_body(self, size):
        """Read a modest unread POST body before replying with 403.
        On macOS (BSD sockets), closing a socket while unread request bytes remain in the kernel
        buffer emits TCP RST, causing clients to see ConnectionResetError instead of the 403 JSON."""
        if 0 < size <= 256 * 1024:
            try:
                self.rfile.read(size)
            except Exception:
                pass

    def _send_post_json(self, code, payload, cors=True, extra_headers=None):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        if cors:
            self.send_cors_headers()
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        try:
            size = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            size = 0
        if urllib.parse.urlparse(self.path).path == "/media":
            # "Copy this video" from the right-click menu on any page (WhatsApp Web, a forum…):
            # the extension sends the file the page plays; it goes on the clipboard like a clip.
            result = {"success": False}
            if self.host_ok() and privileged_request_ok(self.headers) and 0 < size <= MEDIA_MAX:
                q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
                result = save_media(self.rfile, size, q.get("ext", [""])[0], q.get("source", [""])[0])
            else:
                self._drain_post_body(size)
            self._send_post_json(200 if result.get("success") else 403, result)
            return
        if urllib.parse.urlparse(self.path).path == "/post_card":
            # The card for "Copy video with post": a PNG too big for a /clip address
            card_id = None
            if self.host_ok() and privileged_request_ok(self.headers) and 0 < size <= 8 * 1024 * 1024:
                card_id = save_post_card(self.rfile.read(size))
            else:
                self._drain_post_body(size)
            self._send_post_json(200 if card_id else 403, {"success": True, "card": card_id} if card_id else {"success": False})
            return
        self._drain_post_body(size)
        origin = self.headers.get("Origin") or ""
        ok = (self.path == "/token" and self.host_ok() and HELPER_TOKEN and self.headers.get("X-KLIPS-Client") == "1"
              and origin.startswith("chrome-extension://") and origin[len("chrome-extension://"):] in STORE_EXTENSION_IDS)
        self._send_post_json(
            200 if ok else 403,
            {"token": HELPER_TOKEN} if ok else {"error": "forbidden"},
            cors=False,
            extra_headers={"Access-Control-Allow-Origin": origin} if ok else None,
        )

    def host_ok(self):
        """DNS-rebinding guard: a page on evil.example re-pointed to 127.0.0.1 still sends
        Host: evil.example. Only our own address is served."""
        host = (self.headers.get("Host") or "").strip().lower()
        return host in (f"127.0.0.1:{PORT}", f"localhost:{PORT}", "127.0.0.1", "localhost")

    def send_json(self, data, code=200):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def send_file(self, path, content_type):
        try:
            with open(path, "rb") as f:
                data = f.read()
        except OSError:
            self.send_response(404)
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "private, max-age=3600")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def serve_ui(self, parsed):
        """Calls from the app page (/app). No CORS headers: only that page may read the answers."""
        path = parsed.path
        # Pictures load with <img>, which can't send X-KLIPS-UI; the browser still says where from.
        m = re.fullmatch(r"/ui/thumb/([a-f0-9]{12})\.jpg", path)
        if m or path == "/ui/icon.png":
            if self.headers.get("Sec-Fetch-Site") not in ("same-origin", "none"):
                self.send_response(403)
                self.end_headers()
                return
            if m:
                return self.send_file(_thumb_path(m.group(1)), "image/jpeg")
            icon = os.path.join(BUNDLE_DIR, "icons", "icon128.png")
            return self.send_file(icon if os.path.exists(icon) else os.path.join(current_dir, "icons", "icon128.png"), "image/png")
        if not ui_request_ok(self.headers):
            return self.send_json({"error": "forbidden"}, 403)
        query = urllib.parse.parse_qs(parsed.query)
        arg = lambda k: query.get(k, [""])[0]
        if path == "/ui/state":
            return self.send_json({
                "active": IS_ACTIVE, "autostart": is_autostart_enabled(), "can_autostart": bool(IS_WINDOWS or IS_MAC),
                "history": history_enabled(), "version": helper_version(), "lang": UI_LANG,
                "platform": "darwin" if IS_MAC else ("windows" if IS_WINDOWS else "linux"),
                "extension_connected": EXTENSION_LAST_SEEN is not None, "has_ffmpeg": bool(FFMPEG_PATH),
                "update": update_available(),
            })
        if path == "/ui/update":                   # the page's Update button: same as the extension's
            return self.send_json({"ok": bool(update_available()) and start_update()})
        if path == "/ui/update_status":
            return self.send_json({k: UPDATE_STATUS[k] for k in ("stage", "pct", "error")})
        if path == "/ui/clips":
            return self.send_json({"clips": history_for_ui()})
        if path == "/ui/open":                     # a second start (desktop shortcut): show the window
            return self.send_json({"ok": bool(open_app_window())})
        if path == "/ui/copy":
            return self.send_json(copy_from_history(arg("id")))
        if path == "/ui/save":
            return self.send_json(save_from_history(arg("id")))
        if path == "/ui/remove":
            remove_history_entry(arg("id"))
            return self.send_json({"ok": True})
        if path == "/ui/clear":
            clear_history()
            return self.send_json({"ok": True})
        if path == "/ui/set":
            key, on = arg("k"), arg("v") == "1"
            if key == "active":
                if on != IS_ACTIVE:
                    toggle_active_state(notify=False)
            elif key == "autostart":
                set_autostart(on)
                if TRAY_ICON:
                    try:
                        TRAY_ICON.update_menu()
                    except Exception:
                        pass
            elif key == "history":
                set_history_enabled(on)
            else:
                return self.send_json({"ok": False}, 400)
            return self.send_json({"ok": True})
        return self.send_json({"error": "not found"}, 404)

    def do_GET(self):
        global ACTIVE_CLIPS
        preparing = urllib.parse.urlparse(self.path).path == "/prepare"
        if not preparing and not self.path.startswith("/clip"):
            return self.serve_get()
        with _CLIPS_LOCK:
            if preparing and (ACTIVE_CLIPS or not _PREPARE_SLOT.acquire(blocking=False)):
                self.send_response(409)
                self.end_headers()
                return
            ACTIVE_CLIPS += 1                 # an update waits for running clips before it restarts
        try:
            self.serve_get()
        finally:
            with _CLIPS_LOCK:
                ACTIVE_CLIPS -= 1
                if preparing:
                    _PREPARE_SLOT.release()

    def serve_get(self):
        parsed = urllib.parse.urlparse(self.path)

        if not self.host_ok():
            self.send_response(403)
            self.end_headers()
            return

        # Privileged calls also need the X-KLIPS-Client header. A web page can make a GET without
        # an Origin header (<img src=…>, no-cors fetch) but can't add a custom header without a
        # CORS preflight, which this server never approves for it. The extension (host
        # permission, no CORS) and local tools (curl) can send it. Chromium callers also need the
        # per-start token from klips-token.json (see init_helper_token).
        # The app window (ui_request_ok) may make the same calls as the extension.
        if parsed.path in PRIVILEGED_PATHS and not (privileged_request_ok(self.headers) or ui_request_ok(self.headers)):
            self.send_response(403)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"success": false, "error": "forbidden"}')
            return

        if parsed.path == "/app":
            body = app_ui.PAGE.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            # The macOS window (WebKit) hands its title bar calls to the page through eval:
            # only the page it loads (/app?window=mac) allows that
            mac_window = urllib.parse.parse_qs(parsed.query).get("window") == ["mac"]
            self.send_header("Content-Security-Policy",
                             APP_CSP.replace("script-src 'unsafe-inline'", "script-src 'unsafe-inline' 'unsafe-eval'")
                             if mac_window else APP_CSP)
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            self.end_headers()
            self.wfile.write(body)
            return

        if parsed.path.startswith("/ui/"):
            self.serve_ui(parsed)
            return

        if parsed.path == "/health":
            global EXTENSION_LAST_SEEN, EXTENSION_VERSION
            # The KLIPS extension pings with ?ext=<version>; the setup wizard uses this to show
            # "Extension connected" live instead of leaving the user guessing.
            ext_ver = urllib.parse.parse_qs(parsed.query).get("ext", [None])[0]
            origin = self.headers.get("Origin") or ""
            # Chrome/Brave often send NO Origin header for GETs from an extension service worker
            # that has host permission; websites always send theirs. So: no Origin or an
            # extension Origin counts, any web Origin does not.
            if ext_ver and (not origin or origin.startswith(("chrome-extension://", "moz-extension://", "extension://"))):
                EXTENSION_LAST_SEEN = time.time()
                EXTENSION_VERSION = ext_ver[:20]
                set_ui_lang(urllib.parse.parse_qs(parsed.query).get("lang", [""])[0])
                ensure_helper_token_file()
            self.send_response(200)
            self.send_cors_headers()
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({
                "status": "ok" if IS_ACTIVE else "paused",
                "active": IS_ACTIVE,
                "service": "KLIPS Helper",
                "version": "2.1.100",
                "platform": "darwin" if IS_MAC else ("windows" if IS_WINDOWS else "linux"),
                "has_ffmpeg": bool(FFMPEG_PATH),
                "prepare_video": True,
                "post_card": bool(FFMPEG_PATH),    # POST /post_card + /clip?card= (video with the post above it)
                "media": True,                     # POST /media: a video file from any page, to the clipboard
                "speed": bool(FFMPEG_PATH),        # /clip?speed=0.5|0.75|1.25|1.5|2 (faster or slower picture and sound)
                # which yt-dlp clips use: an installed update's version, or "bundled"
                "yt_dlp": (_ytdlp_update_state().get("version") if YTDLP_ACTIVE_ZIP else None) or "bundled",
                # (no clip folder path here: /health is readable by any web page, and the path
                #  contains the Windows/macOS user name)
                "extension_connected": EXTENSION_LAST_SEEN is not None,
                "extension_version": EXTENSION_VERSION,
                **_installed_version(),
            }).encode())
            return

        if parsed.path == "/result":
            job = urllib.parse.parse_qs(parsed.query).get("job", [""])[0]
            kept = RESULTS.get(job)
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"known": bool(kept) or job in PROGRESS, "result": kept[1] if kept else None}).encode())
            return

        if parsed.path == "/progress":
            # How far the clip with this job id is (0-100). Not privileged: it only says a number.
            job = urllib.parse.parse_qs(parsed.query).get("job", [""])[0]
            info = PROGRESS.get(job) or {"pct": 0, "stage": "waiting"}
            self.send_response(200)
            self.send_cors_headers()
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"pct": info["pct"], "stage": info["stage"]}).encode())
            return

        if parsed.path == "/update":
            # Stricter than the other calls: only the extension in this very folder (it has the
            # token) may replace the files. The Firefox add-on updates through Mozilla's way.
            import hmac
            ok = bool(HELPER_TOKEN) and hmac.compare_digest(self.headers.get("X-KLIPS-Token") or "", HELPER_TOKEN)
            ok = ok and start_update()
            self.send_response(200)
            self.send_cors_headers()
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"success": ok, **({} if ok else {"error": "unsupported"})}).encode())
            return

        if parsed.path == "/update_status":
            # Not privileged, like /progress. "installed" is the extension version on disk: after a
            # restart the new helper is "idle" and this tells whether the update went in.
            self.send_response(200)
            self.send_cors_headers()
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({**UPDATE_STATUS, "installed": _manifest_version(os.path.join(current_dir, "extension"))}).encode())
            return

        if parsed.path == "/cancel":
            # Second press on a busy button: stop that clip (download, recording or FFmpeg)
            job = urllib.parse.parse_qs(parsed.query).get("job", [""])[0]
            ok = bool(re.fullmatch(r"[a-z0-9]{6,32}", job))
            if ok:
                cancel_job(job)
            self.send_response(200 if ok else 400)
            self.send_cors_headers()
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"success": ok}).encode())
            return

        if parsed.path == "/open_folder":
            ok = open_folder_native(KLIPS_DIR)
            self.send_response(200 if ok else 500)
            self.send_cors_headers()
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"success": ok}).encode())
            return

        if parsed.path == "/open_wizard":
            try:
                launch_setup_wizard()
                self.send_response(200)
                self.send_cors_headers()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(b'{"success": true}')
            except Exception as e:
                self.send_response(500)
                self.send_cors_headers()
                self.end_headers()
                self.wfile.write(json.dumps({"success": False, "error": str(e)}).encode())
            return

        if parsed.path == "/open_file":
            query = urllib.parse.parse_qs(parsed.query)
            path = resolve_clip_path(query.get("path", [None])[0])
            if path:
                ok = open_file_native(path)
                self.send_response(200 if ok else 500)
                self.send_cors_headers()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"success": ok}).encode())
            else:
                self.send_response(404)
                self.send_cors_headers()
                self.end_headers()
            return

        if parsed.path == "/copy":
            query = urllib.parse.parse_qs(parsed.query)
            path = resolve_clip_path(query.get("path", [None])[0])
            if path:
                try:
                    os.utime(path)          # another 10 minutes before the temp cleaner takes it
                except OSError:
                    pass
                ok = copy_file_to_clipboard(path)
                self.send_response(200 if ok else 500)
                self.send_cors_headers()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"success": ok}).encode())
            else:
                self.send_response(404)
                self.send_cors_headers()
                self.end_headers()
            return

        if parsed.path in ("/clip", "/prepare"):
            preparing = parsed.path == "/prepare"
            if not IS_ACTIVE:
                self.send_response(200)
                self.send_cors_headers()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({
                    "success": False,
                    "error": "KLIPS şu anda Sistem Tepsisinden kapatıldı (duraklatıldı). Açmak için sağ alttaki simgeye bir kez tıklayın."
                }).encode())
                return

            query = urllib.parse.parse_qs(parsed.query)
            url = query.get("url", [None])[0]
            dom_src = query.get("dom_src", [None])[0]
            is_pro = query.get("is_pro", ["0"])[0] in ["1", "true", "True"]
            start_time = query.get("start_time", [None])[0]
            end_time = query.get("end_time", [None])[0]
            media_format = query.get("format", ["mp4"])[0].lower()
            audio_src = query.get("audio_src", [None])[0]
            job = query.get("job", [None])[0]
            _progress_local.job = job if job and re.fullmatch(r"[a-z0-9]{6,32}", job) else None
            try:
                set_progress(3, "start")
            except ClipCancelled:
                pass            # cancelled before it started: caught again at the first real step
            cookies_text = None
            cookies_b64 = query.get("cookies", [None])[0]
            if cookies_b64:
                try:
                    import base64
                    cookies_text = base64.b64decode(cookies_b64).decode("utf-8", "replace")
                except Exception:
                    cookies_text = None

            if not url and not dom_src:
                self.send_response(400)
                self.send_cors_headers()
                self.end_headers()
                self.wfile.write(b'{"error": "No URL or stream provided"}')
                return

            # quality picked in the Klip Al panel (360p / 480p / 720p); default as before
            mh = query.get("max_height", [""])[0]
            max_height = int(mh) if mh.isdigit() and int(mh) in (240, 360, 480, 720, 1080) else None

            live_seconds = query.get("live_seconds", [None])[0]
            if preparing and (not _progress_local.job or not url or media_format != "mp4" or
                              live_seconds or start_time or end_time or "speed" in query or "card" in query):
                self.send_response(400)
                self.end_headers()
                return
            cached = None
            if not preparing and not live_seconds and media_format == "mp4":
                cached = take_prepared(query.get("prepared", [""])[0], url, max_height)
            began = time.time()
            try:
                if live_seconds and live_seconds.isdigit() and 5 <= int(live_seconds) <= 300 and url:
                    try:
                        res = clip_live(url, int(live_seconds), cookies_text, max_height=max_height or 720)
                    except Exception as e:
                        print(f"⚠️ [KLIPS] Live clip failed: {e}")
                        msg = TWITCH_AD_MESSAGE if str(e) == TWITCH_AD_MESSAGE else "Canlı yayından klip alınamadı. Yayın açık mı? Biraz sonra tekrar deneyin."
                        res = {"error": "feed_url", "message": msg}
                elif media_format == "mp3":
                    res = download_sound(url or dom_src, dom_src=dom_src, cookies_text=cookies_text, audio_src=audio_src, start_time=start_time, end_time=end_time)
                else:
                    # A range on a short-form video (the Trim window): download the whole clip
                    # by the usual route, then cut it here. YouTube watch videos can be hours
                    # long, so they keep yt-dlp's --download-sections.
                    cut_range = None
                    s_sec, e_sec = parse_time_sec(start_time), parse_time_sec(end_time)
                    is_yt_watch = bool(re.search(r'(youtube\.com/(watch|live/)|youtu\.be/)', url or "", re.I))
                    if (not is_yt_watch and s_sec is not None
                            and e_sec is not None and e_sec > s_sec):
                        cut_range = (s_sec, e_sec)
                        start_time = end_time = None
                    res = {"path": cached} if cached else download_video_ytdlp(url or dom_src, is_pro=True, dom_src=dom_src, start_time=start_time, end_time=end_time, media_format=media_format, cookies_text=cookies_text, audio_src=audio_src, max_height=max_height or 1080, short_side=True, pick_1080=max_height == 1080, for_post=query.get("card", [""])[0] in POST_CARDS)
                    if cut_range and isinstance(res, dict) and res.get("path") and os.path.exists(res["path"]):
                        res["path"] = trim_clip(res["path"], *cut_range)
                saved_path = None
                if res and isinstance(res, dict) and res.get("path") and os.path.exists(res["path"]):
                    set_progress(80, "finish")
                    saved_path = res["path"]
                    if max_height and not live_seconds and not cached:
                        saved_path = limit_resolution(saved_path, max_height)
                    speed = query.get("speed", [""])[0]
                    if speed in SPEED_PARAMS and media_format != "mp3":
                        saved_path = change_speed(saved_path, float(speed))
                    card_id = query.get("card", [""])[0]
                    if re.fullmatch(r"[a-f0-9]{24}", card_id) and media_format != "mp3":
                        composite = add_post_card(saved_path, card_id)
                        if composite == saved_path:
                            self.send_response(200)
                            self.send_cors_headers()
                            self.send_header("Content-Type", "application/json")
                            self.end_headers()
                            self.wfile.write(keep_result({"success": False, "error": "post_card_failed"}))
                            return
                        saved_path = composite
                    if not cached or cut_range or speed or card_id:
                        saved_path = fit_for_chat(saved_path)
                    set_progress(97, "finish" if preparing else "clipboard")   # last stop: a cancelled clip never reaches the clipboard
            except ClipCancelled:
                print(f"⏹️ [KLIPS] {time.strftime('%H:%M:%S')} Clip cancelled by the user")
                self.send_response(200)
                self.send_cors_headers()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(keep_result({"success": False, "cancelled": True, "error": "İptal edildi"}))
                return

            if isinstance(res, dict) and res.get("error") == "feed_url":
                self.send_response(200)
                self.send_cors_headers()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(keep_result({"success": False, "error": res["message"]}))
                return

            if saved_path:
                if _progress_local.job:
                    PROGRESS[_progress_local.job] = {"pct": 100, "stage": "done", "t": time.time()}
                filename = os.path.basename(saved_path)
                if preparing:
                    remember_prepared(job, url, max_height, saved_path)
                    self.send_response(200)
                    self.send_cors_headers()
                    self.send_header("Content-Type", "application/json")
                    self.end_headers()
                    self.wfile.write(b'{"success":true,"prepared":true}')
                    return
                clipboard_copied = copy_file_to_clipboard(saved_path)
                record_clip(url, saved_path, media_format, query.get("speed", [""])[0])
                print(f"⚡ [KLIPS] {time.strftime('%H:%M:%S')} Ready after {time.time() - began:.1f} s ({os.path.getsize(saved_path) / 1048576:.1f} MB)")
                resp = {
                    "success": True,
                    "filename": filename,
                    "filePath": saved_path,
                    "clipboardCopied": clipboard_copied,
                    "videoUrl": f"http://127.0.0.1:{PORT}/video/{urllib.parse.quote(filename)}"
                }
                answer = keep_result(resp)      # before anything is sent: the caller may be gone
                self.send_response(200)
                self.send_cors_headers()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(answer)
            else:
                self.send_response(500)
                self.send_cors_headers()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(keep_result({"success": False, "error": "Video veya ses indirilemedi."}))
            return

        if parsed.path.startswith("/video/"):
            fname = os.path.basename(urllib.parse.unquote(parsed.path[7:]))
            fpath = resolve_clip_path(os.path.join(KLIPS_DIR, fname))
            if fpath:
                size = os.path.getsize(fpath)
                start, end = 0, size - 1
                # One byte range: lets the player jump around when the clip is open in a tab
                rng = re.fullmatch(r"bytes=(\d*)-(\d*)", (self.headers.get("Range") or "").strip())
                if rng and (rng.group(1) or rng.group(2)) and size:
                    if rng.group(1):
                        start = int(rng.group(1))
                        end = min(int(rng.group(2)), size - 1) if rng.group(2) else size - 1
                    else:
                        start = max(0, size - int(rng.group(2)))
                    if start > end:
                        self.send_response(416)
                        self.send_header("Content-Range", f"bytes */{size}")
                        self.send_header("Content-Length", "0")
                        self.end_headers()
                        return
                    self.send_response(206)
                    self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
                else:
                    self.send_response(200)
                # No CORS header: web pages must not be able to read the user's clips. The extension
                # reads them with its host permission, which needs no CORS.
                content_type ="audio/mpeg" if fname.lower().endswith(".mp3") else "video/mp4"
                self.send_header("Content-Type", content_type)
                left = end - start + 1
                self.send_header("Content-Length", str(left))
                self.send_header("Accept-Ranges", "bytes")
                self.end_headers()
                with open(fpath, "rb") as f:
                    f.seek(start)
                    while left > 0 and (chunk := f.read(min(65536, left))):
                        self.wfile.write(chunk)
                        left -= len(chunk)
                return
            else:
                self.send_response(404)
                self.end_headers()
                return

        if parsed.path == "/clean":
            cleanup_temp_files(max_age_seconds=0, max_files=0, max_total_bytes=0)
            self.send_response(200)
            self.send_cors_headers()
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"success": true, "cleaned": true}')
            return

        self.send_response(404)
        self.end_headers()

def is_port_in_use(port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        return s.connect_ex(('127.0.0.1', port)) == 0

def setup_tray(server):
    global TRAY_ICON
    # On macOS, pystray initializes an AppKit NSApplication run loop that aborts (SIGABRT)
    # when executed from a detached background daemon (nohup). macOS uses a silent background service.
    if not IS_WINDOWS:
        return None

    try:
        import pystray
        act_img, inact_img = get_tray_images()
        if not act_img:
            return None

        current_img = act_img if IS_ACTIVE else inact_img

        def on_open_folder(icon, item):
            open_folder_native(KLIPS_DIR)

        def on_clean(icon, item):
            cleanup_temp_files(max_age_seconds=0, max_files=0, max_total_bytes=0)
            notify_user("KLIPS", ui("cleaned"))

        def on_toggle_autostart(icon, item):
            currently_enabled = is_autostart_enabled()
            set_autostart(not currently_enabled)
            try:
                icon.update_menu()
            except Exception:
                pass
            if not currently_enabled:
                notify_user("KLIPS", ui("autostartOn"))
            else:
                notify_user("KLIPS", ui("autostartOff"))

        def on_open_setup(icon, item):
            try:
                launch_setup_wizard()
            except Exception:
                pass

        def on_exit(icon, item):
            icon.stop()
            try:
                server.shutdown()
            except Exception:
                pass
            os._exit(0)

        def get_status_title(item):
            return ui("statusOn") if IS_ACTIVE else ui("statusOff")

        # Texts are functions so the menu follows a language change (set_ui_lang → update_menu)
        menu = pystray.Menu(
            # A click on the icon (default item) opens the window; pausing is a menu item
            pystray.MenuItem(lambda item: ui("menuOpen"), lambda icon, item: open_app_window(), default=True),
            # pystray refuses an action with more than two parameters, so not toggle_active_state itself
            pystray.MenuItem(get_status_title, lambda icon, item: toggle_active_state(icon, item)),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem(lambda item: ui("menuSetup"), on_open_setup),
            pystray.MenuItem(lambda item: ui("menuFolder"), on_open_folder),
            pystray.MenuItem(lambda item: ui("menuAutostart"), on_toggle_autostart, checked=lambda item: is_autostart_enabled()),
            pystray.MenuItem(lambda item: ui("menuClean"), on_clean),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem(lambda item: ui("menuExit"), on_exit)
        )

        TRAY_ICON = pystray.Icon("KLIPS", current_img, ui("tipOn") if IS_ACTIVE else ui("tipOff"), menu)
        return TRAY_ICON
    except Exception as e:
        print(f"Tray setup notice: {e}")
        return None

def free_port_if_needed(port):
    if not is_port_in_use(port):
        return
    cur_pid = os.getpid()
    if IS_WINDOWS:
        try:
            # Use netstat directly without shell=True to avoid cmd.exe flash
            out = subprocess.check_output(
                ["netstat", "-ano"],
                text=True, stderr=subprocess.DEVNULL,
                **_SUBPROCESS_FLAGS
            )
            for line in out.strip().splitlines():
                parts = line.strip().split()
                if len(parts) >= 5 and "LISTENING" in parts and f":{port}" in parts[1]:
                    pid = int(parts[-1])
                    if pid != cur_pid:
                        try:
                            subprocess.run(
                                ["taskkill", "/F", "/PID", str(pid)],
                                capture_output=True, **_SUBPROCESS_FLAGS
                            )
                            time.sleep(0.4)
                        except Exception:
                            pass
        except Exception:
            pass


def setup_log_file():
    """The packaged Windows helper has no console, so its messages were lost. Keep them in
    klips_helper.log next to the exe (stays on this computer, never sent anywhere; capped at 1 MB)
    so a failed copy can be diagnosed."""
    if not IS_FROZEN or (sys.stdout is not None and getattr(sys.stdout, "isatty", lambda: False)()):
        return
    try:
        log_path = os.path.join(current_dir, "klips_helper.log")
        if os.path.exists(log_path) and os.path.getsize(log_path) > 1024 * 1024:
            os.replace(log_path, log_path + ".old")
        stream = open(log_path, "a", encoding="utf-8", buffering=1, errors="replace")
        stream.write(f"\n===== KLIPS helper start {time.strftime('%Y-%m-%d %H:%M:%S')} =====\n")
        sys.stdout = stream
        sys.stderr = stream
    except OSError:
        pass


def _migrate_autostart_entry():
    """Start-at-sign-in entries written before the app window existed have no --background: add it."""
    if not (IS_WINDOWS and winreg):
        return
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_READ) as key:
            val, _ = winreg.QueryValueEx(key, APP_NAME)
        if val and "--background" not in val:
            set_autostart(True)
    except OSError:
        pass


WINDOW_STAMP_SECONDS = 4      # long enough to stop a restart loop, short enough for a second click


def _ask_running_helper_to_open():
    """The KLIPS that has the port shows (or brings forward) its own window; older ones have no
    /ui/open, then this copy opens one."""
    try:
        req = urllib.request.Request(f"http://127.0.0.1:{PORT}/ui/open",
                                     headers={"X-KLIPS-UI": "1", "Sec-Fetch-Site": "same-origin"})
        with urllib.request.urlopen(req, timeout=5) as r:
            if json.loads(r.read().decode("utf-8")).get("ok"):
                return True
    except Exception:
        pass
    return open_app_window()


def _open_window_not_too_often(opener=None):
    """Open the app window, but never twice within a few seconds: a loop that keeps starting the
    helper (a service manager, a broken shortcut) must not fill the screen with windows."""
    stamp = _app_file("window-opened")
    try:
        if time.time() - os.path.getmtime(stamp) < WINDOW_STAMP_SECONDS:
            return False
    except OSError:
        pass
    try:
        os.makedirs(APP_DATA_DIR, exist_ok=True)
        with open(stamp, "w", encoding="utf-8") as f:
            f.write(str(time.time()))
    except OSError:
        pass
    return (opener or open_app_window)()


def started_by_service_manager():
    """macOS launchd runs the start-at-login job and starts it again whenever it exits (KeepAlive).
    Installs up to 2.1.76 wrote that job without --background, so ask launchd which process the job
    is (recent macOS no longer sets XPC_SERVICE_NAME to the label). The packaged helper runs as a
    child of its own launcher, so the parent's pid counts too."""
    if not IS_MAC:
        return False
    if os.environ.get("XPC_SERVICE_NAME") == LAUNCH_AGENT_LABEL:
        return True
    try:
        out = subprocess.run(["launchctl", "print", f"gui/{os.getuid()}/{LAUNCH_AGENT_LABEL}"],
                             capture_output=True, text=True, timeout=5).stdout
        m = re.search(r"^\s*pid = (\d+)", out, re.M)
        return bool(m) and int(m.group(1)) in (os.getpid(), os.getppid())
    except Exception:
        return False


def main():
    if "--window" in sys.argv[1:]:
        return run_app_window()            # the window process, started by the running helper
    setup_log_file()
    # Started from the desktop shortcut or the menu: open the app window. At sign-in (--background,
    # the launchd job, or an old entry right after boot) and after an update the helper starts quietly.
    from_launchd = started_by_service_manager()
    quiet = "--background" in sys.argv[1:] or bool(os.environ.get("KLIPS_UPDATED")) or from_launchd
    if from_launchd:
        # Another KLIPS (started by an update or by hand) has the port. Exiting would only make
        # launchd start us again every few seconds: wait, and take over if that one stops.
        while is_port_in_use(PORT) and _running_helper_ok():
            time.sleep(15)
    if not quiet and is_port_in_use(PORT) and _running_helper_ok():
        _open_window_not_too_often(_ask_running_helper_to_open)   # KLIPS already runs: show its window
        return
    if IS_WINDOWS:
        free_port_if_needed(PORT)
    if is_port_in_use(PORT):
        print(f"⚡ [KLIPS] Port {PORT} kullanımda.")
        return

    cleanup_temp_files()
    cleaner_thread = threading.Thread(target=periodic_cleanup_loop, daemon=True)
    cleaner_thread.start()
    threading.Thread(target=ytdlp_update_loop, daemon=True).start()

    from http.server import ThreadingHTTPServer
    ThreadingHTTPServer.allow_reuse_address = True
    server = ThreadingHTTPServer(("127.0.0.1", PORT), ClipHTTPHandler)
    server.daemon_threads = True
    global HTTP_SERVER
    HTTP_SERVER = server
    threading.Thread(target=clean_update_leftovers, daemon=True).start()
    threading.Thread(target=warm_up_ytdlp, daemon=True).start()
    # Only after the port is ours: a second copy that failed to bind must not replace the token
    init_helper_token()

    # Arka planda HTTP sunucusunu çalıştır (ana servis)
    server_thread = threading.Thread(target=server.serve_forever, daemon=False)
    server_thread.start()
    _migrate_autostart_entry()
    threading.Thread(target=_ensure_mac_launcher, daemon=True).start()
    if os.environ.pop("KLIPS_REOPEN_WINDOW", ""):            # the window was open before an update
        threading.Timer(0.5, open_app_window).start()
    elif not quiet and ((IS_WINDOWS and _uptime_seconds() > 180) or IS_MAC):
        # macOS: opened from KLIPS.app while KLIPS was not running (sign-in starts it quietly)
        threading.Timer(0.5, _open_window_not_too_often).start()

    print("=" * 60)
    print("⚡ KLIPS Helper — HD Video & Panoya Kopyalama Servisi")
    print(f"💻 Sistem: {platform.system()} ({platform.release()})")
    print(f"🚀 Port: http://127.0.0.1:{PORT}")
    print(f"📂 Dizin: {KLIPS_DIR}")
    print(f"🎞️ FFmpeg: {'Aktif (H.264 / AAC + faststart)' if FFMPEG_PATH else 'Pasif'}")
    print("🧹 Otomatik Temizleme: Aktif (Maks 5 klip / 120MB / 10 dk ömür)")
    print("=" * 60)

    updated_to = os.environ.pop("KLIPS_UPDATED", "")     # set when an update restarted the helper

    def on_tray_ready(icon):
        icon.visible = True
        try:
            icon.notify(ui("updated").replace("{v}", updated_to) if updated_to else ui("readyMsg"), ui("readyTitle"))
        except Exception:
            pass

    tray_started = False
    if IS_WINDOWS:
        try:
            tray = setup_tray(server)
            if tray:
                tray_started = True
                tray.run(setup=on_tray_ready)
        except KeyboardInterrupt:
            try:
                server.shutdown()
            except Exception:
                pass
            return
        except Exception as e:
            print(f"Tray notice: {e}")

    # Tray aktif değilse veya macOS üzerindeyse HTTP sunucusunun yaşamaya devam etmesini sağla
    if not tray_started:
        try:
            server_thread.join()
        except KeyboardInterrupt:
            try:
                server.shutdown()
            except Exception:
                pass
    if RESTARTING.is_set():       # an update closed the server; its thread ends this process
        time.sleep(300)

if __name__ == "__main__":
    if len(sys.argv) >= 2 and sys.argv[1] == "--yt-dlp":
        try:
            import yt_dlp
            yt_dlp.main(sys.argv[2:])
        except SystemExit as e:
            sys.exit(e.code if isinstance(e.code, int) else 0)
        sys.exit(0)
    if IS_MAC and sys.argv[1:] == ["--install-agent"]:
        sys.exit(0 if set_autostart() else 1)
    try:
        main()
    except Exception as e:
        with open(os.path.join(current_dir, "error.log"), "w", encoding="utf-8") as f:
            import traceback
            traceback.print_exc(file=f)
