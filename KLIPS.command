#!/bin/bash
set -e

DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"
export PATH="/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:$HOME/.local/bin:$HOME/bin:$PATH"
export PYTHONDONTWRITEBYTECODE=1

fail() {
    echo "[KLIPS] $*" >&2
    exit 1
}

PYTHON_BIN=""
for candidate in "$DIR/.venv/bin/python" "$(command -v python3 || true)" \
                 /Library/Frameworks/Python.framework/Versions/Current/bin/python3 /usr/bin/python3; do
    if [ -x "$candidate" ] && "$candidate" -c 'import sys; sys.exit(sys.version_info < (3, 9))' 2>/dev/null; then
        PYTHON_BIN="$candidate"
        break
    fi
done
[ -n "$PYTHON_BIN" ] || fail "Python 3.9 veya üzeri bulunamadı."

if ! command -v ffmpeg >/dev/null && [ ! -x "$DIR/ffmpeg" ] && ! "$PYTHON_BIN" -c 'import imageio_ffmpeg' 2>/dev/null; then
    echo "[KLIPS] FFmpeg hazırlanıyor..."
    "$PYTHON_BIN" -m venv "$DIR/.venv" || fail "FFmpeg kurulamadı. Homebrew ile brew install ffmpeg çalıştırın."
    PYTHON_BIN="$DIR/.venv/bin/python"
    "$PYTHON_BIN" -m pip install imageio-ffmpeg || fail "FFmpeg kurulamadı. Homebrew ile brew install ffmpeg çalıştırın."
fi

# Prefer the smaller PyPI package when a supported Python is installed.
if ! yt-dlp --version >/dev/null 2>&1 &&
   ! "$DIR/.clip-runtime/yt-dlp_macos" --version >/dev/null 2>&1 &&
   ! "$PYTHON_BIN" -m yt_dlp --version >/dev/null 2>&1 &&
   "$PYTHON_BIN" -c 'import sys; sys.exit(sys.version_info < (3, 11))'; then
    echo "[KLIPS] yt-dlp Python ortamına kuruluyor..."
    if [ "$PYTHON_BIN" != "$DIR/.venv/bin/python" ] && "$PYTHON_BIN" -m venv "$DIR/.venv"; then
        PYTHON_BIN="$DIR/.venv/bin/python"
    fi
    if [ "$PYTHON_BIN" = "$DIR/.venv/bin/python" ]; then
        "$PYTHON_BIN" -m pip --disable-pip-version-check install "yt-dlp[default]" ||
            echo "[KLIPS] Python paketi kurulamadı. macOS paketi denenecek."
    fi
fi

RUNTIME="$DIR/.clip-runtime"
if ! "$RUNTIME/yt-dlp_macos" --version >/dev/null 2>&1 &&
   ! yt-dlp --version >/dev/null 2>&1 &&
   ! "$PYTHON_BIN" -m yt_dlp --version >/dev/null 2>&1; then
    echo "[KLIPS] macOS için yt-dlp hazırlanıyor..."
    mkdir -p "$RUNTIME"
    staging="$(mktemp -d "$RUNTIME/install.XXXXXX")"
    trap 'rm -f "$staging/yt-dlp_macos" "$staging/SHA2-256SUMS"; rmdir "$staging"' EXIT
    release="https://github.com/yt-dlp/yt-dlp/releases/latest/download"
    curl -fLsS --retry 2 --connect-timeout 10 --max-time 120 -o "$staging/yt-dlp_macos" "$release/yt-dlp_macos" ||
        fail "yt-dlp indirilemedi. İnternet bağlantınızı kontrol edin."
    curl -fLsS --retry 2 --connect-timeout 10 --max-time 30 -o "$staging/SHA2-256SUMS" "$release/SHA2-256SUMS" ||
        fail "yt-dlp doğrulama dosyası indirilemedi."
    awk '$2 == "yt-dlp_macos" { print }' "$staging/SHA2-256SUMS" |
        (cd "$staging" && shasum -a 256 -c --status) || fail "yt-dlp dosyasının SHA-256 doğrulaması başarısız oldu."
    chmod +x "$staging/yt-dlp_macos"
    "$staging/yt-dlp_macos" --version >/dev/null || fail "İndirilen yt-dlp çalıştırılamadı."
    mv -f "$staging/yt-dlp_macos" "$RUNTIME/yt-dlp_macos"
fi

echo "[KLIPS] Servis macOS kullanıcı oturumunda başlatılıyor..."
"$PYTHON_BIN" -u -B "$DIR/clip_helper.py" --install-agent || fail "Başlatma kaydı yüklenemedi. Ayrıntılar yukarıda."
for attempt in {1..20}; do
    if curl --noproxy '*' -fsS --max-time 1 http://127.0.0.1:48123/health 2>/dev/null |
        "$PYTHON_BIN" -c 'import json, sys; data = json.load(sys.stdin); sys.exit(data.get("status") != "ok" or data.get("service") != "KLIPS Helper")' 2>/dev/null; then
        echo "[KLIPS] Servis hazır. Eklentiyi açıp bir video bağlantısıyla klip alın."
        exit 0
    fi
    sleep 0.25
done
[ ! -f "$DIR/clip_helper.log" ] || tail -n 10 "$DIR/clip_helper.log" >&2
fail "Servis yanıt vermedi. Ayrıntılar için clip_helper.log dosyasına bakın."
