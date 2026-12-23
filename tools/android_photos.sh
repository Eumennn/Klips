#!/usr/bin/env bash
# Runs on GitHub inside the emulator: photo posts of TikTok, Instagram and X, and the recent clips.
PKG=click.klips.app; BUDDY=click.klips.buddy
OUT=android-photos; mkdir -p "$OUT"; SUMMARY="$OUT/summary.md"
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
pick() { for _ in 1 2 3 4 5; do sleep 3; tap text "$1" && return 0; adb shell input swipe $((W / 2)) $((H * 3 / 4)) $((W / 2)) $((H / 2)) 1200; done; return 1; }
got() { local t; for _ in 1 2 3 4 5; do sleep 1; t=$(ui | grep -o 'text="\(Got\|Failed\)[^"]*"' | head -1); [ -n "$t" ] && break; done; t=${t#text=\"}; echo "${t%\"}"; }
open() { adb shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 2; }
share() { adb shell am force-stop $PKG; sleep 1; adb shell am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT "\"Look $1\"" -n $PKG/.MainActivity >/dev/null; }
done_yet() { local s; for _ in $(seq 1 40); do sleep 2; s=$(ui); echo "$s" | grep -q 'text="Ready"' && return 0; echo "$s" | grep -q "get this one" && return 1; done; return 1; }
newest() { adb shell run-as $PKG ls cache/clips 2>/dev/null | tr -d '\r' | sort -n | tail -1; }
files() { adb shell run-as $PKG ls "cache/clips/$(newest)" 2>/dev/null | tr -d '\r' | tr '\n' ' '; }
gallery() { adb shell "ls /sdcard/Pictures/KLIPS 2>/dev/null" | tr -d '\r' | grep -c .; }

adb install -r -g apks/klips.apk || exit 1
adb install -r -g apks/buddy.apk || exit 1
adb shell wm size 886x1920; adb shell wm density 345; sleep 5
read -r W H <<< "$(adb exec-out screencap -p | python3 -c 'import sys, struct; print(*struct.unpack(">II", sys.stdin.buffer.read()[16:24]))')"   # an old emulator may stay smaller
adb logcat -c
echo "| Android $(adb shell getprop ro.build.version.release | tr -d '\r') | |" > "$SUMMARY"; echo "|---|---|" >> "$SUMMARY"
open; sleep 25; shot 0-empty

while read -r name want url <&3; do
  share "$url"; began=$(date +%s)
  if done_yet; then
    list=$(files); n=$(echo "$list" | wc -w); shot "1-$name"
    [ "$n" = "$want" ] && ok "$name" "$n files, $(($(date +%s) - began)) s: $list" || no "$name" "$n files, wanted $want: $list"
  else shot "1-$name"; no "$name" "not ready"; fi
done 3<<'LINKS'
instagram-one 1 https://www.instagram.com/p/BqvsDleB3lV/
instagram-videos 2 https://www.instagram.com/p/BtOvDOfhvRr/
instagram 5 https://www.instagram.com/p/BoHk1haB5tM/
x 4 https://x.com/perrypumas/status/894001459754180609
tiktok 16 https://www.tiktok.com/@chillezy/photo/7240568259186019630
LINKS

# the TikTok post is open: next photo, send one, send all, copy, save
adb shell input swipe $((W * 4 / 5)) $((H * 2 / 5)) $((W / 5)) $((H * 2 / 5)) 200; sleep 2; shot 2-second-photo
ui | grep -q '2/16' && ok "swipe" "2/16" || no "swipe" "no 2/16"
button send_one; pick Buddy; g=$(got); [[ "$g" = "Got 1 item"*"image/jpeg"* ]] && ok "Send only this one" "$g" || no "Send only this one" "$g"
open; button send; sleep 3; shot 3-send-all; pick Buddy; g=$(got); [[ "$g" = "Got 16 item"*"image/jpeg"* ]] && ok "Send all" "$g" || no "Send all" "$g"
open; button copy; sleep 2; adb shell am force-stop $BUDDY; adb shell am start -W -n $BUDDY/.BuddyActivity --es do paste >/dev/null; sleep 2
g=$(got); [[ "$g" = "Got 1 item"*"image/jpeg"* ]] && ok "Copy: the other app pastes the photo" "$g" || no "Copy: the other app pastes the photo" "$g"
open; button save; sleep 5; [ "$(gallery)" = 16 ] && ok "Save" "16 photos in Pictures/KLIPS" || no "Save" "$(gallery) photos"

# recent clips: from the clip, opened at once, back again, got again once it is deleted, cleared
button recents; sleep 3; shot 4-recent
[ -n "$(find_at text 'Recent clips')" ] && ok "Recent clips" "shown" || no "Recent clips" "not shown"
before=$(newest); tap text TikTok; sleep 3
[[ -n "$(find_at text Ready)" && "$(newest)" = "$before" ]] && ok "recent clip opens" "no new download" || no "recent clip opens" "$before -> $(newest)"
adb shell input keyevent KEYCODE_BACK; sleep 2
[ -n "$(find_at text 'Recent clips')" ] && ok "Back" "start screen" || no "Back" "not the start screen"
adb shell run-as $PKG rm -rf cache/clips; tap text X; done_yet && ok "deleted clip is got again" "$(files)" || no "deleted clip is got again" "not ready"
button delete; sleep 3; [[ -n "$(find_at text 'Recent clips')" && -z "$(find_at text X)" ]] && ok "Delete" "gone from the list" || no "Delete" "still there"
at=$(find_at text TikTok); adb shell input swipe $at $at 900; sleep 2; shot 5-menu
[ -n "$(find_at text 'Remove from the list')" ] && ok "long press" "menu" || no "long press" "no menu"
adb shell input keyevent KEYCODE_BACK; sleep 1
adb shell cmd locale set-app-locales $PKG --locales tr >/dev/null 2>&1; adb shell am force-stop $PKG; sleep 1; open; shot 6-recent-tr
adb shell cmd locale set-app-locales $PKG --locales en >/dev/null 2>&1; adb shell am force-stop $PKG; sleep 1; open
button clear; sleep 2; shot 7-clear; tap resource-id android:id/button1; sleep 2; shot 8-cleared
[[ -n "$(find_at resource-id $PKG:id/idle)" && -z "$(adb shell run-as $PKG ls files/recent 2>/dev/null)" ]] && ok "Clear" "nothing left" || no "Clear" "$(adb shell run-as $PKG ls files/recent 2>/dev/null | tr '\r\n' '  ')"

adb logcat -d > "$OUT/logcat.txt"
grep -A2 "FATAL EXCEPTION" "$OUT/logcat.txt" | grep -q "Process: $PKG" && no "crash" "see logcat.txt"
cat "$SUMMARY"
exit $bad
