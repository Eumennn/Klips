#!/usr/bin/env bash
# Runs on GitHub inside the Android emulator: installs the APK, shares real links to KLIPS
# the way a phone's Share menu does, and records what happened (screenshots + a table).
APK=android/app/build/outputs/apk/debug/app-x86_64-debug.apk
PKG=click.klips.app
OUT=android-e2e
mkdir -p "$OUT"
SUMMARY="$OUT/summary.md"

shot() { adb exec-out screencap -p > "$OUT/$1.png" 2>/dev/null || true; }
ui() { adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && adb shell cat /sdcard/ui.xml 2>/dev/null; }
tap_id() {   # taps the view with this id, from the screen's layout dump
  local b; b=$(ui | grep -o "resource-id=\"$PKG:id/$1\"[^>]*bounds=\"\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]\"" | grep -o '\[[0-9]*,[0-9]*\]\[[0-9]*,[0-9]*\]' | head -1)
  [ -z "$b" ] && return 1
  local x1 y1 x2 y2
  read -r x1 y1 x2 y2 <<< "$(echo "$b" | sed 's/\]\[/ /; s/[][]//g; s/,/ /g')"
  [ -z "${y2:-}" ] && return 1
  adb shell input tap $(( (x1 + x2) / 2 )) $(( (y1 + y2) / 2 ))
}
clips() { adb shell run-as $PKG find cache/clips -type f 2>/dev/null | tr -d '\r'; }

echo "Installing $(du -h "$APK" | cut -f1) APK"
adb install -r -g "$APK" || { echo "install failed"; exit 1; }
adb logcat -c

# first start: Python + yt-dlp unpack in the background
adb shell am start -n $PKG/.MainActivity >/dev/null
sleep 30
shot 0-start

echo "| Site | Result | Time | File |" > "$SUMMARY"
echo "|---|---|---|---|" >> "$SUMMARY"
pass=0
tested_buttons=0

while read -r name url <&3; do
  [ -z "$name" ] && continue
  adb shell run-as $PKG rm -rf cache/clips
  adb shell am force-stop $PKG
  began=$(date +%s)
  # what TikTok & co. put in a share: some text and the link
  adb shell am start -a android.intent.action.SEND -t text/plain \
    --es android.intent.extra.TEXT "\"Check this out $url\"" -n $PKG/.MainActivity >/dev/null
  [ "$name" = tiktok ] && { sleep 4; shot loading; }
  result="timeout"
  for _ in $(seq 1 60); do
    sleep 5
    screen=$(ui)
    if echo "$screen" | grep -q 'text="Ready"'; then result="ok"; break; fi
    if echo "$screen" | grep -q "get this video"; then result="failed"; break; fi
  done
  took=$(( $(date +%s) - began ))
  shot "$name"
  file=$(adb shell "run-as $PKG sh -c 'ls -l cache/clips/*/*.mp4'" 2>/dev/null | tr -d '\r' | awk 'NF>5 {n=$NF; sub(".*/","",n); printf "%s (%.1f MB)", n, $5/1048576; exit}')
  echo "$name: $result after ${took}s $file"
  if [ "$result" = ok ]; then
    pass=$((pass + 1))
    echo "| $name | ✅ ready | ${took} s | $file |" >> "$SUMMARY"
    if [ $tested_buttons = 0 ]; then
      tested_buttons=1
      # Send: the share sheet opens with the video file
      if tap_id send; then sleep 4; shot "$name-send"; adb shell input keyevent KEYCODE_BACK; sleep 2; fi
      # Copy
      if tap_id copy; then sleep 2; shot "$name-copy"; fi
      # Delete: the file is gone
      if tap_id delete; then
        sleep 3
        if [ -z "$(clips)" ]; then echo "| delete | ✅ file removed | | |" >> "$SUMMARY"; else echo "| delete | ❌ file still there | | |" >> "$SUMMARY"; fi
      fi
    fi
    if [ "$name" = instagram ]; then
      # the 10-minute delete: make the clip look old, run the cleanup job now
      adb shell dumpsys jobscheduler $PKG | grep -q "$PKG/.CleanupJob" && job="scheduled" || job="NOT scheduled"
      adb shell "run-as $PKG sh -c 'touch -t 202601010000 cache/clips/*'"
      adb shell cmd jobscheduler run -f $PKG 1
      sleep 5
      if [ -z "$(clips)" ]; then echo "| auto-delete | ✅ old clip removed, job $job | | |" >> "$SUMMARY"; else echo "| auto-delete | ❌ clip still there, job $job | | |" >> "$SUMMARY"; fi
      tap_id send; sleep 2; shot expired
    fi
  else
    echo "| $name | ❌ $result | ${took} s | |" >> "$SUMMARY"
  fi
done 3< tools/android_e2e_links.txt

adb logcat -d > "$OUT/logcat.txt"
if grep -q "FATAL EXCEPTION" "$OUT/logcat.txt"; then
  echo "| crash | ❌ the app crashed, see logcat.txt | | |" >> "$SUMMARY"
  cat "$SUMMARY"; exit 1
fi
cat "$SUMMARY"
[ $pass -gt 0 ] || exit 1
