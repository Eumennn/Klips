#!/usr/bin/env bash
# Runs on GitHub inside the emulator: KLIPS used by hand, with Buddy as TikTok and WhatsApp.
# Share menu -> KLIPS -> Send -> the other app reads the video; Copy; a pasted link; coming back.
PKG=click.klips.app; BUDDY=click.klips.buddy
OUT=android-flow; mkdir -p "$OUT"; SUMMARY="$OUT/summary.md"
TIKTOK="https://www.tiktok.com/@scout2015/video/6718335390845095173"
X="https://x.com/captainamerica/status/719944021058060289"
bad=0

shot() { adb exec-out screencap -p > "$OUT/$1.png" 2>/dev/null || true; }
ui() { adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && adb shell cat /sdcard/ui.xml 2>/dev/null; }
row() { echo "| $1 | $2 |" >> "$SUMMARY"; echo "$1: $2"; }
ok() { row "$1" "✅ $2"; }
no() { row "$1" "❌ $2"; bad=1; }
find_at() {   # middle of the first view whose attribute $1 is exactly $2
  ui | python3 -c '
import sys, re, xml.etree.ElementTree as E
try: root = E.fromstring(sys.stdin.read())
except Exception: sys.exit()
for n in root.iter("node"):
    if n.get(sys.argv[1]) == sys.argv[2]:
        a, b, c, d = map(int, re.findall(r"\d+", n.get("bounds")))
        if c > a and d > b: print((a + c) // 2, (b + d) // 2); break
' "$1" "$2"; }
tap() { local at; for _ in 1 2 3; do at=$(find_at "$1" "$2"); [ -n "$at" ] && { adb shell input tap $at; return 0; }; sleep 1; done; return 1; }
button() { tap resource-id "$PKG:id/$1"; }
pick() {   # an app in the share menu, which may have to be pulled up
  local n; for n in 1 2 3 4 5; do
    sleep 4; [ $n = 1 ] && shot "$2"   # the row moves while the menu is still loading
    tap text "$1" && return 0
    adb shell input swipe $((W / 2)) $((H * 3 / 4)) $((W / 2)) $((H / 2)) 1200   # slowly: a fling goes past it
  done; return 1; }
ready() { for _ in $(seq 1 25); do sleep 3; [ -n "$(find_at text Ready)" ] && return 0; done; return 1; }
got() { local t; for _ in 1 2 3 4 5; do sleep 1; t=$(ui | grep -o 'text="\(Got\|Failed\)[^"]*"' | head -1); [ -n "$t" ] && break; done; t=${t#text=\"}; echo "${t%\"}"; }
size() { adb shell "run-as $PKG sh -c 'ls -l cache/clips/*/*.mp4'" 2>/dev/null | tr -d '\r' | awk 'NF>5 {print $5; exit}'; }
folder() { adb shell run-as $PKG ls cache/clips 2>/dev/null | tr -d '\r'; }
buddy() { adb shell am force-stop $BUDDY; sleep 1; adb shell am start -W -n $BUDDY/.BuddyActivity --es do "$1" --es link "\"$2\"" >/dev/null; sleep 2; }
recents() { adb shell input keyevent KEYCODE_HOME; sleep 2; adb shell input keyevent KEYCODE_APP_SWITCH; sleep 3; shot "$1"; adb shell input tap $((W / 2)) $((H / 2)); sleep 5; }

adb install -r -g apks/klips.apk || exit 1
adb install -r -g apks/buddy.apk || exit 1
adb shell wm size 886x1920; adb shell wm density 345; sleep 5
read -r W H <<< "$(adb exec-out screencap -p | python3 -c 'import sys, struct; print(*struct.unpack(">II", sys.stdin.buffer.read()[16:24]))')"   # an old emulator may stay smaller
echo "screen $W x $H"
# what klips.click/android.json will say: there is a version 2 (this one is 1)
mkdir -p site; news() { echo "{\"versionCode\": $1, \"apk\": {\"x86_64\": \"https://github.com/Eumennn/Klips/releases/latest\"}}" > site/android.json; }
news 2; python3 -m http.server 8123 --directory site >/dev/null 2>&1 & server=$!
sleep 1
adb logcat -c
echo "| Android $(adb shell getprop ro.build.version.release | tr -d '\r') | |" > "$SUMMARY"; echo "|---|---|" >> "$SUMMARY"
adb shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 30; shot 1-start   # first start unpacks Python

# yt-dlp keeps itself new: the sites change all the time
adb exec-out run-as $PKG cat no_backup/youtubedl-android/yt-dlp/yt-dlp > "$RUNNER_TEMP/yt-dlp.zip"
has=$(python3 -c 'import sys, zipfile, re; print(re.search(r"__version__ = .([0-9.]+)", zipfile.ZipFile(sys.argv[1]).read("yt_dlp/version.py").decode())[1])' "$RUNNER_TEMP/yt-dlp.zip")
newest=$(curl -sI https://github.com/yt-dlp/yt-dlp/releases/latest | tr -d '\r' | sed -n 's|^location:.*/tag/||Ip')
[[ -n "$newest" && "$has" = "$newest" ]] && ok "yt-dlp updates itself" "$has" || no "yt-dlp updates itself" "has '$has', newest '$newest'"

# KLIPS in the top row of the share sheet (Direct Share): the shortcut the app publishes on start
adb shell dumpsys shortcut "$PKG" | tr -d '\r' | grep -q "id=klips_share" && ok "KLIPS in the share sheet's top row" "shortcut published" || no "KLIPS in the share sheet's top row" "no shortcut"

buddy share "$TIKTOK"
pick KLIPS 2-share-menu && ok "KLIPS in the share menu" "picked" || no "KLIPS in the share menu" "not found"
ready && ok "shared link" "video ready" || no "shared link" "not ready"
shot 3-ready
bytes=$(size)

button send
if pick Buddy 4-send-menu; then g=$(got); shot 5-received
  [[ -n "$bytes" && "$g" = "Got $bytes bytes"*"video/mp4" ]] && ok "Send: the other app reads the video" "$g" || no "Send: the other app reads the video" "clip $bytes bytes, $g"
else no "Send" "Buddy not in the share menu"; fi

adb shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 2
button copy; sleep 2; shot 6-copied
buddy paste; g=$(got)
[[ -n "$bytes" && "$g" = "Got $bytes bytes"* ]] && ok "Copy: the other app pastes the video" "$g" || no "Copy: the other app pastes the video" "$g"

# the phone closes KLIPS in the background, then it is opened from the recent apps
adb shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 2
old=$(folder); adb shell input keyevent KEYCODE_HOME; sleep 3; adb shell am kill $PKG; sleep 2
[ -z "$(adb shell pidof $PKG | tr -d '\r')" ] || echo "note: KLIPS was not killed"
recents 7-recents; shot 8-came-back
[[ -n "$(find_at text Ready)" && -n "$old" && "$(folder)" = "$old" ]] && ok "closed by the phone, opened again" "same video, no new download" || no "closed by the phone, opened again" "clips '$old' -> '$(folder)'"

button delete; sleep 2; recents 9-recents; shot 10-after-delete
[[ -n "$(find_at resource-id $PKG:id/paste)" && -z "$(folder)" ]] && ok "opened again after Delete" "start screen" || no "opened again after Delete" "clips '$(folder)'"

buddy copy "$X"
adb shell am force-stop $PKG; sleep 1; adb shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 2
button paste; ready && ok "Paste a link" "video ready" || no "Paste a link" "not ready"
shot 11-pasted

# the new-version button: opens the APK's address in the browser; gone when this is the newest
adb shell am force-stop $PKG; sleep 1; adb shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 2
if button update; then sleep 6; shot 12-update-opens
  adb logcat -d | grep "START u0" | grep "android.intent.action.VIEW" | grep -q "github.com" && ok "New version: button" "opens the download" || no "New version: button" "nothing opened"
else no "New version: button" "not there"; fi
adb shell cmd locale set-app-locales $PKG --locales tr >/dev/null 2>&1
adb shell am force-stop $PKG; sleep 1; adb shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 2; shot 13-update-tr
news 1; adb shell pm clear $PKG >/dev/null; adb shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 8; shot 14-newest
[[ -n "$(find_at resource-id $PKG:id/paste)" && -z "$(find_at resource-id $PKG:id/update)" ]] && ok "newest version: no button" "start screen only" || no "newest version: no button" "see 14-newest"
kill $server

adb shell input keyevent KEYCODE_HOME
adb logcat -d > "$OUT/logcat.txt"
grep -q "FATAL EXCEPTION" "$OUT/logcat.txt" && grep -A2 "FATAL EXCEPTION" "$OUT/logcat.txt" | grep -q "Process: $PKG" && no "crash" "see logcat.txt"
cat "$SUMMARY"
exit $bad
