"""KLIPS on the iPhone: runs inside a-Shell mini, started by the KLIPS shortcut.

    python3 klips.py <link, or any text with a link in it>      (b64:... is read as base64)
    python3 klips.py --back KLIPS <link>     iOS 26 and older: a-Shell is on screen, go back when done
    python3 klips.py --lang tr <link>        messages in this language (tr es it fr de; else English)

The video ends up as klips.mp4 next to this file. The last line printed is what the shortcut reads:
KLIPS-OK, or one sentence that says what went wrong. Everything runs on the phone.
"""
import base64
import hashlib
import io
import os
import re
import shutil
import ssl
import sys
import time
import urllib.parse
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
CLIP = os.path.join(HERE, "klips.mp4")
RESULT = os.path.join(HERE, "klips-result.txt")
BOX = os.path.join(HERE, "klips-data")          # yt-dlp and the unfinished download
WORK = os.path.join(BOX, "work")
YTDLP = "https://github.com/yt-dlp/yt-dlp/releases"
DAY = 24 * 60 * 60
MAX_BYTES = 150 * 1024 * 1024                   # Shortcuts holds the clip in memory while it hands it on

TEXTS = [
    "Getting KLIPS ready",
    "Finding the video",
    "Downloading",
    "No video link found. Copy a video's link, then tap KLIPS. Or use Share and pick KLIPS.",
    "This video needs a login, so KLIPS can't get it.",
    "This video is private or was removed.",
    "There is no video in this post.",
    "This video is too big for KLIPS on the iPhone.",
    "Reddit doesn't work on the iPhone yet.",
    "No internet connection.",
    "Couldn't get this video. Try again in a moment.",
]
LANGS = {                                       # same order as TEXTS
    "tr": ["KLIPS hazırlanıyor", "Video bulunuyor", "İndiriliyor",
           "Video bağlantısı bulunamadı. Bir videonun bağlantısını kopyalayıp KLIPS'e dokun ya da Paylaş menüsünden KLIPS'i seç.",
           "Bu video giriş istiyor, KLIPS onu alamıyor.",
           "Bu video gizli ya da kaldırılmış.",
           "Bu gönderide video yok.",
           "Bu video iPhone'daki KLIPS için çok büyük.",
           "Reddit iPhone'da henüz çalışmıyor.",
           "İnternet bağlantısı yok.",
           "Bu video alınamadı. Biraz sonra tekrar dene."],
    "es": ["Preparando KLIPS", "Buscando el vídeo", "Descargando",
           "No se encontró ningún enlace de vídeo. Copia el enlace de un vídeo y toca KLIPS, o usa Compartir y elige KLIPS.",
           "Este vídeo pide iniciar sesión, así que KLIPS no puede obtenerlo.",
           "Este vídeo es privado o se ha eliminado.",
           "No hay ningún vídeo en esta publicación.",
           "Este vídeo es demasiado grande para KLIPS en el iPhone.",
           "Reddit aún no funciona en el iPhone.",
           "No hay conexión a internet.",
           "No se pudo obtener este vídeo. Inténtalo de nuevo en un momento."],
    "it": ["Preparazione di KLIPS", "Ricerca del video", "Download in corso",
           "Nessun link a un video trovato. Copia il link di un video e tocca KLIPS, oppure usa Condividi e scegli KLIPS.",
           "Questo video richiede l'accesso, quindi KLIPS non può scaricarlo.",
           "Questo video è privato o è stato rimosso.",
           "Non c'è nessun video in questo post.",
           "Questo video è troppo grande per KLIPS su iPhone.",
           "Reddit non funziona ancora su iPhone.",
           "Nessuna connessione a internet.",
           "Impossibile ottenere questo video. Riprova tra poco."],
    "fr": ["Préparation de KLIPS", "Recherche de la vidéo", "Téléchargement",
           "Aucun lien de vidéo trouvé. Copie le lien d'une vidéo puis touche KLIPS, ou utilise Partager et choisis KLIPS.",
           "Cette vidéo demande une connexion, KLIPS ne peut donc pas la récupérer.",
           "Cette vidéo est privée ou a été supprimée.",
           "Il n'y a aucune vidéo dans cette publication.",
           "Cette vidéo est trop lourde pour KLIPS sur iPhone.",
           "Reddit ne fonctionne pas encore sur iPhone.",
           "Pas de connexion Internet.",
           "Impossible de récupérer cette vidéo. Réessaie dans un instant."],
    "de": ["KLIPS wird vorbereitet", "Video wird gesucht", "Wird heruntergeladen",
           "Kein Videolink gefunden. Kopiere den Link eines Videos und tippe auf KLIPS, oder nutze Teilen und wähle KLIPS.",
           "Für dieses Video ist eine Anmeldung nötig, deshalb kann KLIPS es nicht laden.",
           "Dieses Video ist privat oder wurde entfernt.",
           "In diesem Beitrag ist kein Video.",
           "Dieses Video ist zu groß für KLIPS auf dem iPhone.",
           "Reddit funktioniert auf dem iPhone noch nicht.",
           "Keine Internetverbindung.",
           "Dieses Video konnte nicht geladen werden. Versuch es gleich noch einmal."],
}
LANG = [""]                                     # set by --lang, else read from the environment


def lang():
    """Two-letter language: --lang from the shortcut first, then what a-Shell's environment says."""
    for value in [LANG[0]] + [os.environ.get(k, "") for k in ("LC_ALL", "LC_MESSAGES", "LANGUAGE", "LANG")]:
        code = re.split(r"[-_.:@]", value.strip().lower())[0]
        if code in LANGS:
            return code
        if code and code not in ("c", "posix"):
            return "en"
    return "en"


def say(text):
    words = LANGS.get(lang())
    return words[TEXTS.index(text)] if words and text in TEXTS else text


class Failed(Exception):
    """Its text is shown to the user."""


# ---------- progress: a-Shell shows it in the Dynamic Island ----------
_last = [None, 0.0]


def progress(part, label):
    """part: 0-1000, or None while it can't be measured. Also keeps iOS from stopping the shortcut."""
    if sys.platform != "ios" and "SHORTCUTS" not in os.environ:
        return
    now = time.time()
    if label == _last[0] and now - _last[1] < 1:
        return
    _last[:] = [label, now]
    how = "--indeterminate" if part is None else "%d/1000" % part
    os.system('progress %s "%s" > /dev/null 2>&1' % (how, say(label)))


# ---------- yt-dlp: its own copy, checked for a new version once a day ----------
def tls():
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return ssl.create_default_context()


def fetch(url, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": "KLIPS"})
    with urllib.request.urlopen(req, timeout=timeout, context=tls()) as r:
        return r.read(), r.geturl()


def installed():
    """Versions on the phone, newest first."""
    if not os.path.isdir(BOX):
        return []
    found = [d for d in os.listdir(BOX) if re.fullmatch(r"yt-dlp-\d{4}\.\d\d\.\d\d(\.\d+)?", d)]
    return sorted(found, key=lambda d: [int(n) for n in d[7:].split(".")], reverse=True)


def install():
    """Gets the newest yt-dlp unless it is here already. Returns True when there is a new one."""
    _, where = fetch(YTDLP + "/latest")
    tag = where.rstrip("/").rsplit("/", 1)[-1]
    name = "yt-dlp-" + tag
    if not re.fullmatch(r"\d{4}\.\d\d\.\d\d(\.\d+)?", tag):
        raise OSError("unexpected yt-dlp version: " + tag)
    new = name not in installed()
    if new:
        sums = fetch("%s/download/%s/SHA2-256SUMS" % (YTDLP, tag))[0].decode()
        want = next((l.split()[0] for l in sums.splitlines() if l.split()[1:] == ["yt-dlp"]), None)
        data = fetch("%s/download/%s/yt-dlp" % (YTDLP, tag), 120)[0]
        if not want or hashlib.sha256(data).hexdigest() != want:
            raise OSError("yt-dlp did not match its checksum")
        half = os.path.join(BOX, "half")
        shutil.rmtree(half, ignore_errors=True)
        zipfile.ZipFile(io.BytesIO(data)).extractall(half)
        os.rename(half, os.path.join(BOX, name))
        for old in installed():
            if old != name:
                shutil.rmtree(os.path.join(BOX, old), ignore_errors=True)
    with open(os.path.join(BOX, "checked"), "w") as f:
        f.write(str(int(time.time())))
    return new


def checked():
    try:
        with open(os.path.join(BOX, "checked")) as f:
            return float(f.read())
    except (OSError, ValueError):
        return 0.0


def ytdlp():
    os.makedirs(BOX, exist_ok=True)
    if not installed():
        progress(None, "Getting KLIPS ready")
        install()
    elif not 0 <= time.time() - checked() < DAY:
        try:
            install()
        except Exception:
            pass                                # the one on the phone still works
    return load()


def load():
    for m in [m for m in sys.modules if m.split(".")[0] == "yt_dlp"]:
        del sys.modules[m]
    sys.path[:] = [p for p in sys.path if not os.path.basename(p).startswith("yt-dlp-")]
    sys.path.insert(0, os.path.join(BOX, installed()[0]))
    import yt_dlp
    return yt_dlp


# ---------- the video ----------
def find_link(words):
    text = " ".join(words).strip()
    if text.startswith("b64:"):
        text = base64.b64decode(re.sub(r"\s", "", text[4:]) + "===").decode("utf-8", "replace")
    m = re.search(r"https?://[^\s\"'<>]+", text)
    for word in ([] if m else text.split()):     # base64 that lost its b64: in the shortcut
        if re.fullmatch(r"[A-Za-z0-9+/_-]{12,}={0,2}", word):
            try:
                m = re.search(r"https?://[^\s\"'<>]+", base64.b64decode(word + "===", altchars=b"-_" if re.search(r"[-_]", word) else None).decode("utf-8", "replace"))
            except ValueError:
                m = None
            if m:
                break
    if not m:
        raise Failed("No video link found. Copy a video's link, then tap KLIPS. Or use Share and pick KLIPS.")
    link = m.group(0)
    host = (urllib.parse.urlsplit(link).hostname or "").lower()
    if re.search(r"(^|\.)(reddit\.com|redd\.it)$", host):
        raise Failed("Reddit doesn't work on the iPhone yet.")
    return link


class Quiet:
    def __init__(self):
        self.lines = []

    def debug(self, _):
        pass

    info = debug

    def warning(self, text):
        self.lines.append(text)

    error = warning


# One finished H.264 file first: every chat app plays it and nothing has to be joined on the phone.
# Streams in pieces (HLS) come last, they need FFmpeg. Instagram's silent videos count as bv*, not b.
FILE = "[ext=mp4][protocol~='^https?$']"
H264 = "[vcodec~='^(avc|h264)']"
FORMAT = "/".join(("b" + FILE + H264, "b" + FILE, "bv*" + FILE + H264 + "+ba[ext=m4a]", "bv*" + FILE,
                   "b[ext=mp4]", "bv*[ext=mp4]+ba[ext=m4a]", "b"))


def download(yt_dlp, link):
    shutil.rmtree(WORK, ignore_errors=True)
    os.makedirs(WORK)

    def hook(d):
        total = d.get("total_bytes") or d.get("total_bytes_estimate")
        if (d.get("downloaded_bytes") or 0) > MAX_BYTES:
            raise Failed("This video is too big for KLIPS on the iPhone.")
        progress(int(min(1.0, d.get("downloaded_bytes", 0) / total) * 1000) if total else None, "Downloading")

    log = Quiet()
    options = {
        "outtmpl": os.path.join(WORK, "clip.%(ext)s"),
        "format": FORMAT,
        "merge_output_format": "mp4",
        "noplaylist": True,
        "playlist_items": "1",
        "cachedir": False,
        "noprogress": True,
        "quiet": True,
        "logger": log,
        "progress_hooks": [hook],
        "retries": 3,
        "socket_timeout": 20,
    }
    with yt_dlp.YoutubeDL(options) as ydl:
        ydl.download([link])
    made = [os.path.join(WORK, f) for f in os.listdir(WORK) if not f.endswith((".part", ".ytdl"))]
    made = [f for f in made if os.path.getsize(f) > 0]
    if not made:
        raise Failed("There is no video in this post.")
    clip = max(made, key=os.path.getsize)
    with open(clip, "rb") as f:
        head = f.read(12)
    if head[4:8] != b"ftyp":                    # a sound or a picture, not a video file
        raise Failed("There is no video in this post.")
    if os.path.getsize(clip) > MAX_BYTES:
        raise Failed("This video is too big for KLIPS on the iPhone.")
    os.replace(clip, CLIP)


def reason(error):
    """yt-dlp's error as a sentence for the user; None when a newer yt-dlp may help."""
    if isinstance(error, Failed):
        return str(error)
    inner = getattr(error, "exc_info", None)
    if inner and isinstance(inner[1], Failed):
        return str(inner[1])
    text = str(error).lower()
    if re.search(r"log ?in|logged|cookies|comfortable for some|age.?restrict|nsfw|sign in|authenticat", text):
        return "This video needs a login, so KLIPS can't get it."
    if re.search(r"no video could be found|no video formats|there is no video|no media", text):
        return "There is no video in this post."
    if re.search(r"private|removed|deleted|ip address is blocked from accessing this post|not available|unavailable|404|does not exist", text):
        return "This video is private or was removed."
    if re.search(r"getaddrinfo|nodename|name or service|network is unreachable|not connected|offline", text):
        return "No internet connection."
    return None


def run(words):
    if os.path.exists(CLIP):
        os.remove(CLIP)                         # never hand on the video from last time
    link = find_link(words)
    try:
        progress(None, "Finding the video")
        tool = ytdlp()
        try:
            download(tool, link)
        except Exception as e:
            if reason(e):
                raise
            try:
                install()                       # sites change: try once more, with a newer yt-dlp if there is one
            except Exception:
                raise e                         # what went wrong first says more
            download(load(), link)
        progress(1000, "Downloading")
    finally:
        shutil.rmtree(WORK, ignore_errors=True)


def options(args):
    """--lang xx and --back NAME from the front, also when the shortcut lost the spaces around them."""
    line = " ".join(args)
    back = None
    while True:
        m = re.match(r"\s*--lang\s*([A-Za-z]{2}(?:[-_][A-Za-z]{2})?)(?![A-Za-z])", line)
        if m:
            LANG[0] = m.group(1)
        else:
            m = re.match(r"\s*--back\s*([^\s-][^\s]*)", line)
            if not m:
                break
            back = m.group(1)
        line = line[m.end():]
    return back, line.split()


def main(args):
    back, args = options(args)
    try:
        run(args)
        result = "KLIPS-OK"
    except Exception as e:
        result = say(reason(e) or "Couldn't get this video. Try again in a moment.")
        try:
            with open(os.path.join(BOX, "last-error.txt"), "w") as f:
                f.write("%s: %s" % (type(e).__name__, e))
        except OSError:
            pass
    with open(RESULT, "w", encoding="utf-8-sig") as f:    # without the BOM Shortcuts can't read ş ı ğ and shows the file name
        f.write(result)
    print(result)
    if back:
        os.system('open "shortcuts://run-shortcut?name=%s&input=text&text=klips-done"' % urllib.parse.quote(back))


if __name__ == "__main__":
    main(sys.argv[1:])