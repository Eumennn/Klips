#!/bin/bash
# KLIPS — one-line installer for macOS
#   curl -fsSL https://eumennn.github.io/Klips/install.sh | bash
#
# Downloads the KLIPS desktop service + browser extension for this Mac's CPU,
# installs them into ~/Applications/KLIPS, starts the service at login and opens
# your browser's extensions page. Nothing to unzip, no Gatekeeper prompts
# (files fetched with curl are not quarantined). Uninstall:
#   curl -fsSL https://eumennn.github.io/Klips/install.sh | bash -s -- --uninstall
# Chrome, Edge, Brave, Vivaldi and Arc get the Chrome Web Store copy (no YouTube); with YouTube:
#   curl -fsSL https://eumennn.github.io/Klips/install.sh | KLIPS_FULL=1 bash
set -euo pipefail

REPO="Eumennn/Klips"
APP_DIR="$HOME/Applications/KLIPS"
LABEL="com.klips.helper"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
PORT=48123
UID_NUM="$(id -u)"

bold=$'\033[1m'; dim=$'\033[2m'; green=$'\033[32m'; red=$'\033[31m'; pink=$'\033[35m'; reset=$'\033[0m'
step() { printf "%s›%s %s\n" "$pink" "$reset" "$1"; }
ok()   { printf "%s✓%s %s\n" "$green" "$reset" "$1"; }
die()  { printf "%s✗ %s%s\n" "$red" "$1" "$reset" >&2; exit 1; }

[ "$(uname -s)" = "Darwin" ] || die "This installer is for macOS. On Windows, download the .exe from https://eumennn.github.io/Klips/"

stop_service() {
  launchctl bootout "gui/$UID_NUM/$LABEL" 2>/dev/null || true
  launchctl bootout "gui/$UID_NUM/com.clip.helper" 2>/dev/null || true   # pre-rename installs
  pkill -f KLIPSHelper 2>/dev/null || true
  pkill -f CLIPHelper 2>/dev/null || true
  local pids; pids="$(lsof -ti tcp:$PORT 2>/dev/null || true)"
  [ -n "$pids" ] && kill $pids 2>/dev/null || true
}

remove_legacy() {
  rm -f "$HOME/Library/LaunchAgents/com.clip.helper.plist"
  [ -L "$HOME/Desktop/CLIP" ] && rm -f "$HOME/Desktop/CLIP"
  if [ -x "$HOME/Applications/CLIP/CLIPHelper" ]; then rm -rf "$HOME/Applications/CLIP"; fi
  rm -rf "$HOME/Library/Application Support/CLIP"
}

if [ "${1:-}" = "--uninstall" ]; then
  printf "\n%sUninstalling KLIPS…%s\n" "$bold" "$reset"
  stop_service; remove_legacy
  rm -f "$PLIST"
  [ -L "$HOME/Desktop/KLIPS" ] && rm -f "$HOME/Desktop/KLIPS"
  rm -rf "$APP_DIR" "$HOME/Library/Application Support/KLIPS"
  ok "KLIPS removed. Also click Remove on the KLIPS card in your browser's extensions page."
  [ -z "${CI:-}" ] && (open "https://eumennn.github.io/Klips/?uninstalled=1" >/dev/null 2>&1 &) || true
  exit 0
fi

case "$(uname -m)" in
  arm64)  ARCH="arm64";  ARCH_NAME="Apple silicon" ;;
  x86_64) ARCH="x86_64"; ARCH_NAME="Intel" ;;
  *) die "Unsupported CPU: $(uname -m)" ;;
esac
# Intel shell running under Rosetta on an Apple silicon Mac → still install the native build
if [ "$ARCH" = "x86_64" ] && [ "$(sysctl -in sysctl.proc_translated 2>/dev/null || echo 0)" = "1" ]; then
  ARCH="arm64"; ARCH_NAME="Apple silicon"
fi

printf "\n%sKLIPS for macOS%s %s(%s)%s\n\n" "$bold" "$reset" "$dim" "$ARCH_NAME" "$reset"

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
URL="https://github.com/$REPO/releases/latest/download/KLIPS-macOS-$ARCH.tar.gz"

if [ -n "${KLIPS_TARBALL:-}" ]; then
  step "Using local package $KLIPS_TARBALL"
  cp "$KLIPS_TARBALL" "$TMP/klips.tar.gz"
else
  step "Downloading KLIPS…"
  if ! curl -fL --progress-bar "$URL" -o "$TMP/klips.tar.gz"; then
    # The newest release can be missing this Mac's package for a while (its build runs separately,
    # and the Apple-silicon build machine is sometimes unavailable). Use the newest release that has it.
    PREV_URL="$(curl -fsSL "https://api.github.com/repos/$REPO/releases?per_page=15" 2>/dev/null \
      | grep -o "https://github.com/$REPO/releases/download/[^\"]*/KLIPS-macOS-$ARCH.tar.gz" | head -n 1 || true)"
    if [ -n "$PREV_URL" ] && curl -fL --progress-bar "$PREV_URL" -o "$TMP/klips.tar.gz"; then
      URL="$PREV_URL"
      step "Using the previous version for $ARCH_NAME — the newest one is still being built. Run this again later to update."
    elif [ "$ARCH" = "arm64" ] && arch -x86_64 /usr/bin/true 2>/dev/null; then
      # No Apple-silicon build in this release yet → the Intel build runs fine under Rosetta 2
      step "Apple silicon build not available yet — using the Intel build (Rosetta)…"
      URL="https://github.com/$REPO/releases/latest/download/KLIPS-macOS-x86_64.tar.gz"
      curl -fL --progress-bar "$URL" -o "$TMP/klips.tar.gz" || die "Download failed ($URL). Check your connection and try again."
    elif [ "$ARCH" = "arm64" ]; then
      die "Apple silicon build not available yet. Install Rosetta (softwareupdate --install-rosetta --agree-to-license) and run this again, or try again later."
    else
      die "Download failed ($URL). Check your connection and try again."
    fi
  fi
  # Integrity: each release publishes <package>.sha256 next to the package
  WANT="$(curl -fsSL "$URL.sha256" 2>/dev/null | awk '{print tolower($1)}' || true)"
  if printf '%s' "$WANT" | grep -Eq '^[0-9a-f]{64}$'; then
    GOT="$(shasum -a 256 "$TMP/klips.tar.gz" | awk '{print tolower($1)}')"
    [ "$GOT" = "$WANT" ] || die "The download does not match its published checksum. Please try again."
    step "Checksum verified"
  else
    printf "  %s(no published checksum for this release, skipping the check)%s\n" "$dim" "$reset"
  fi
fi
tar -xzf "$TMP/klips.tar.gz" -C "$TMP" || die "The download looks damaged. Please try again."
[ -x "$TMP/KLIPS/KLIPSHelper" ] && [ -f "$TMP/KLIPS/extension/manifest.json" ] || die "The download is incomplete. Please try again."

# Extension language: English, or what an earlier install / KLIPS_LANG says.
# It is changed in the extension (right-click a Klip button, or the popup).
PREV_LANG="$(grep -Eo '"(en|tr|es|it|fr|de)"' "$APP_DIR/extension/lang.json" 2>/dev/null | tr -d '"' | head -n 1 || true)"
LANG_CHOICE="$(printf '%s' "${KLIPS_LANG:-}" | tr '[:upper:]' '[:lower:]')"
case "$LANG_CHOICE" in
  en|tr|es|it|fr|de) ;;
  *) LANG_CHOICE="${PREV_LANG:-en}" ;;
esac

# Already installed, and how the browser got the extension then: "store" or "folder" (Developer mode)
WAS_INSTALLED=""; [ -f "$APP_DIR/extension/manifest.json" ] && WAS_INSTALLED=1
PREV_EXT="$(grep -Eo '"extension": *"[a-z]+"' "$HOME/Library/Application Support/KLIPS/install.json" 2>/dev/null | grep -Eo '(store|folder)' || true)"

step "Stopping any running KLIPS / CLIP service…"
stop_service; remove_legacy

step "Installing to $APP_DIR"
mkdir -p "$APP_DIR"
rm -rf "$APP_DIR/extension" "$APP_DIR/KLIPSHelper"
cp -R "$TMP/KLIPS/extension" "$APP_DIR/extension"
printf '{"lang":"%s"}\n' "$LANG_CHOICE" > "$APP_DIR/extension/lang.json"
cp "$TMP/KLIPS/KLIPSHelper" "$APP_DIR/KLIPSHelper"
chmod +x "$APP_DIR/KLIPSHelper"
xattr -dr com.apple.quarantine "$APP_DIR" 2>/dev/null || true
codesign --force --sign - "$APP_DIR/KLIPSHelper" >/dev/null 2>&1 || true

cat > "$APP_DIR/Uninstall KLIPS.command" <<'UNINSTALL'
#!/bin/bash
curl -fsSL https://eumennn.github.io/Klips/install.sh | bash -s -- --uninstall
UNINSTALL
chmod +x "$APP_DIR/Uninstall KLIPS.command"

step "Starting KLIPS at login…"
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$APP_DIR/KLIPSHelper</string></array>
  <key>WorkingDirectory</key><string>$APP_DIR</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>$APP_DIR/klips_helper.log</string>
  <key>StandardErrorPath</key><string>$APP_DIR/klips_helper.log</string>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>
</dict>
</plist>
PLIST
launchctl bootstrap "gui/$UID_NUM" "$PLIST" 2>/dev/null || launchctl load -w "$PLIST" 2>/dev/null || true
launchctl enable "gui/$UID_NUM/$LABEL" 2>/dev/null || true

step "Waiting for the KLIPS service…"
healthy=0
for _ in $(seq 1 40); do
  if curl -fs "http://127.0.0.1:$PORT/health" 2>/dev/null | grep -q "KLIPS Helper"; then healthy=1; break; fi
  sleep 0.5
done
if [ "$healthy" = "1" ]; then ok "KLIPS service is running"; else
  printf "%s!%s The service hasn't answered yet (first start can take ~20s). Log: %s\n" "$red" "$reset" "$APP_DIR/klips_helper.log"
fi

mkdir -p "$HOME/Library/Application Support/KLIPS"
printf '{"installDir": "%s", "version": "latest", "via": "install.sh"}\n' "$APP_DIR" > "$HOME/Library/Application Support/KLIPS/install.json"

# Open the extensions page in the first Chromium browser we find
EXT_DIR="$APP_DIR/extension"
printf "%s" "$EXT_DIR" | pbcopy 2>/dev/null || true
BROWSER=""; EXT_URL="chrome://extensions"
for pair in "Google Chrome:chrome://extensions" "Brave Browser:brave://extensions" "Microsoft Edge:edge://extensions" "Arc:chrome://extensions" "Vivaldi:vivaldi://extensions" "Opera:opera://extensions"; do
  app="${pair%%:*}"; url="${pair#*:}"
  if [ -d "/Applications/$app.app" ] || [ -d "$HOME/Applications/$app.app" ]; then BROWSER="$app"; EXT_URL="$url"; break; fi
done

# Firefox-based browsers (Zen, Firefox, LibreWolf, Waterfox, Floorp) can't load an unpacked folder —
# they install the Mozilla-signed add-on in one click instead. Used when the default browser is one
# of them, or when no Chromium browser is installed.
XPI_URL="https://github.com/Eumennn/Klips/releases/latest/download/KLIPS-Firefox.xpi"
GECKO=""
for app in "Zen" "Zen Browser" "Firefox" "Firefox Developer Edition" "Firefox Nightly" "LibreWolf" "Waterfox" "Floorp"; do
  if [ -d "/Applications/$app.app" ] || [ -d "$HOME/Applications/$app.app" ]; then GECKO="$app"; break; fi
done
DEFAULT_ID=$(defaults read com.apple.LaunchServices/com.apple.launchservices.secure LSHandlers 2>/dev/null \
  | awk '/LSHandlerRoleAll/ {r=$3} /LSHandlerURLScheme = https;/ {print r}' | head -n 1 | tr -d '";' | tr 'A-Z' 'a-z' || true)
USE_GECKO=""
if [ -n "$GECKO" ]; then
  case "$DEFAULT_ID" in *zen*|*mozilla*|*firefox*|*librewolf*|*waterfox*|*floorp*) USE_GECKO=1 ;; esac
  if [ -z "$BROWSER" ]; then USE_GECKO=1; fi
fi

if [ -n "$USE_GECKO" ]; then
  # Opening the release URL directly makes Firefox/Zen fetch it through GitHub's cross-site redirect,
  # which some versions reject as "corrupt". A local .xpi file always gets the normal Add prompt.
  XPI_FILE="$APP_DIR/KLIPS-Firefox.xpi"
  if curl -fsSL "$XPI_URL" -o "$XPI_FILE.part" && unzip -tq "$XPI_FILE.part" >/dev/null 2>&1; then
    mv -f "$XPI_FILE.part" "$XPI_FILE"
  else
    rm -f "$XPI_FILE.part"; XPI_FILE=""
  fi
  if [ -z "${CI:-}" ]; then
    if [ -n "$XPI_FILE" ]; then (open -a "$GECKO" "$XPI_FILE" >/dev/null 2>&1 &)
    else (open -a "$GECKO" "$XPI_URL" >/dev/null 2>&1 &); fi
  fi
  printf "\n%s✓ KLIPS is installed.%s Last step — add the extension:\n\n" "$green$bold" "$reset"
  printf "  %s just opened the KLIPS add-on — click %sAdd%s when it asks.\n" "$GECKO" "$bold" "$reset"
  if [ -n "$XPI_FILE" ]; then
    printf "  Nothing happened? Drag this file onto a %s window:\n     %s%s%s\n\n" "$GECKO" "$pink" "$XPI_FILE" "$reset"
    [ -z "${CI:-}" ] && (open -R "$XPI_FILE" >/dev/null 2>&1 &) || true
  else
    printf "  Nothing happened? Download this file, then drag it onto a %s window:\n     %s%s%s\n\n" "$GECKO" "$pink" "$XPI_URL" "$reset"
  fi
  if [ -n "$BROWSER" ]; then printf "%sIn %s instead: extensions page → Developer mode → Load unpacked → %s%s\n" "$dim" "$BROWSER" "$EXT_DIR" "$reset"; fi
  printf "%sUninstall any time:%s open \"%s/Uninstall KLIPS.command\"\n\n" "$dim" "$reset" "$APP_DIR"
  exit 0
fi

# The Chrome Web Store copy: one click to add and it updates itself, but it has no YouTube (the
# store doesn't allow that). The folder with YouTube stays for whoever already uses it, for
# KLIPS_FULL=1, and for Opera, which can't add store extensions without an extra add-on.
STORE_ID="fdednbmgodbelkbeapeboibkodpmpmid"
STORE_URL="https://chromewebstore.google.com/detail/$STORE_ID"
SUPPORT="$HOME/Library/Application Support"
STORE_HAS=""
for d in "Google/Chrome" "Microsoft Edge" "BraveSoftware/Brave-Browser" "Vivaldi" "Arc/User Data"; do
  if compgen -G "$SUPPORT/$d/*/Extensions/$STORE_ID" >/dev/null; then STORE_HAS=1; fi
done
USE_STORE=""
if [ -z "${KLIPS_FULL:-}" ]; then
  if [ -n "$STORE_HAS" ]; then USE_STORE=1
  else
    case "$BROWSER" in
      "Google Chrome"|"Brave Browser"|"Microsoft Edge"|"Arc"|"Vivaldi")
        if [ -z "$WAS_INSTALLED" ] || [ "$PREV_EXT" = "store" ]; then USE_STORE=1; fi ;;
    esac
  fi
fi
printf '{"installDir": "%s", "version": "latest", "via": "install.sh", "extension": "%s"}\n' "$APP_DIR" "$([ -n "$USE_STORE" ] && echo store || echo folder)" > "$SUPPORT/KLIPS/install.json"

if [ -n "$USE_STORE" ] && [ -n "$STORE_HAS" ]; then
  printf "\n%s✓ KLIPS is %s.%s Your KLIPS extension from the Chrome Web Store updates itself.\n" "$green$bold" "$([ -n "$WAS_INSTALLED" ] && echo updated || echo installed)" "$reset"
  printf "  %sRefresh the tabs you use KLIPS on (⌘R).%s\n" "$dim" "$reset"
  printf "%sUninstall any time:%s open \"%s/Uninstall KLIPS.command\"\n\n" "$dim" "$reset" "$APP_DIR"
  exit 0
fi
if [ -n "$USE_STORE" ]; then
  [ -z "${CI:-}" ] && (open -a "$BROWSER" "$STORE_URL" >/dev/null 2>&1 &) || true   # never wait for the browser
  printf "\n%s✓ KLIPS is installed.%s Last step — add the extension:\n\n" "$green$bold" "$reset"
  printf "  %s just opened KLIPS in the Chrome Web Store — click %sAdd to Chrome%s" "$BROWSER" "$bold" "$reset"
  if [ "$BROWSER" = "Microsoft Edge" ]; then printf " (Edge: first %sAllow extensions from other stores%s, then %sGet%s)" "$bold" "$reset" "$bold" "$reset"; fi
  printf ".\n  %sNothing opened? %s%s\n" "$dim" "$STORE_URL" "$reset"
  printf "  %sThis version doesn't work on YouTube. With YouTube: https://eumennn.github.io/Klips/#faq-youtube%s\n\n" "$dim" "$reset"
  printf "%sUninstall any time:%s open \"%s/Uninstall KLIPS.command\"\n\n" "$dim" "$reset" "$APP_DIR"
  exit 0
fi

[ -n "$BROWSER" ] && [ -z "${CI:-}" ] && (open -a "$BROWSER" "$EXT_URL" >/dev/null 2>&1 &) || true

printf "\n%s✓ KLIPS is installed.%s Last step — add the extension:\n\n" "$green$bold" "$reset"
printf "  1. In %s, open %s%s%s\n" "${BROWSER:-Chrome, Brave or Edge}" "$bold" "$EXT_URL" "$reset"
printf "  2. Turn on %sDeveloper mode%s (top right)\n" "$bold" "$reset"
printf "  3. Click %sLoad unpacked%s, press %s⌘⇧G%s, paste with %s⌘V%s and press Return:\n" "$bold" "$reset" "$bold" "$reset" "$bold" "$reset"
printf "     %s%s%s   %s(already copied)%s\n\n" "$pink" "$EXT_DIR" "$reset" "$dim" "$reset"
if [ -n "$GECKO" ]; then printf "%sUsing %s? Download %s and drag it onto a %s window.%s\n" "$dim" "$GECKO" "$XPI_URL" "$GECKO" "$reset"; fi
printf "%sUninstall any time:%s open \"%s/Uninstall KLIPS.command\"\n\n" "$dim" "$reset" "$APP_DIR"
