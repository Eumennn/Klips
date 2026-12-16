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
  at="$(( (x1 + x2) / 2 )) $(( (y1 + y2) / 2 ))"   # remembered: finding a view takes seconds
  adb shell input tap $at
}
saved() { adb shell "ls -l /sdcard/Movies/KLIPS/*.mp4" 2>/dev/null | tr -d '\r' | awk 'NF>5 {print $5; exit}'; }
clips() { adb shell run-as $PKG find cache/clips -type f 2>/dev/null | tr -d '\r'; }

echo "Installing $(du -h "$APK" | cut -f1) APK"
adb install -r -g "$APK" || { echo "install failed"; exit 1; }
adb logcat -c
adb shell wm size 886x1920; adb shell wm density 345   # 411 x 890 dp, like most phones (the emulator stops at 1920)

# first start: Python + yt-dlp unpack in the background
adb shell am start -n $PKG/.MainActivity >/dev/null
sleep 30
shot 0-start

echo "| Site | Result | Time | File |" > "$SUMMARY"
echo "|---|---|---|---|" >> "$SUMMARY"
pass=0
bad=0

in_front() { adb shell dumpsys activity activities | grep -i 'ResumedActivity' | head -1 | grep -q "$PKG"; }
# Cancel: once the download runs, then (the place of the button is known now) right at the start
for when in running start; do
  adb shell am force-stop $PKG
  sleep 1
  adb shell am start -W -a android.intent.action.SEND -t text/plain \
    --es android.intent.extra.TEXT "\"https://x.com/captainamerica/status/719944021058060289\"" -n $PKG/.MainActivity >/dev/null
  began=$(date +%s%N)
  if [ $when = running ]; then shot cancel-before; for _ in 1 2 3; do tap_id cancel && break; done
  else for _ in 1 2 3; do adb shell input tap $at; sleep 0.4; in_front || break; done; fi   # a tap before the window is up is lost
  took=$(( ($(date +%s%N) - began) / 100000000 )); took="${took%?}.${took: -1}"
  sleep 2; shot "cancel-$when-after"
  in_front && front=yes || front=no
  sleep 20   # longer than this video takes
  left="$(clips)$(adb shell ps -A | grep -i libpython)"
  if [ $front = no ] && [ -z "$left" ]; then echo "| cancel ($when, ${took} s) | ✅ stopped, nothing left, KLIPS closed | | |" >> "$SUMMARY"
  else bad=1; echo "| cancel ($when, ${took} s) | ❌ KLIPS in front: $front, left: $left | | |" >> "$SUMMARY"; fi
done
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
      if tap_id sound; then sleep 1; shot "$name-sound"; fi
      # Save: the same video in Movies/KLIPS
      size=$(adb shell "run-as $PKG sh -c 'ls -l cache/clips/*/*.mp4'" 2>/dev/null | tr -d '\r' | awk 'NF>5 {print $5; exit}')
      if tap_id save; then sleep 1; shot "$name-save"; sleep 3; fi
      if [ -n "$size" ] && [ "$(saved)" = "$size" ]; then echo "| save | ✅ in Movies/KLIPS, $size bytes | | |" >> "$SUMMARY"; else bad=1; echo "| save | ❌ clip $size bytes, saved '$(saved)' | | |" >> "$SUMMARY"; fi
      # Copy (last: Android's own "copied" bubble lies over the Save tile for a while)
      if tap_id copy; then sleep 2; shot "$name-copy"; fi
      sleep 8
      # Delete: the file is gone, the saved one is not
      if tap_id delete; then
        sleep 3
        if [ -z "$(clips)" ] && [ -n "$(saved)" ]; then echo "| delete | ✅ file removed, saved copy stays | | |" >> "$SUMMARY"; else bad=1; echo "| delete | ❌ left: $(clips), saved: $(saved) | | |" >> "$SUMMARY"; fi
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

# Paste on the start screen, in Turkish; then the same on a small phone
share() { adb shell am force-stop $PKG; sleep 1; adb shell am start -W -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT "\"$1\"" -n $PKG/.MainActivity >/dev/null; }
wait_for() { for _ in $(seq 1 12); do sleep 3; ui | grep -q "text=\"$1\"" && return 0; done; return 1; }
adb shell cmd locale set-app-locales $PKG --locales tr
share "https://www.tiktok.com/@scout2015/video/6718335390845095173"
sleep 3; shot tr-loading
wait_for "Hazır" && shot tr-ready
adb shell wm size 720x1280; adb shell wm density 360   # 320 x 569 dp
share "https://www.tiktok.com/@scout2015/video/6718335390845095173"
wait_for "Hazır"; shot small-ready
adb shell am force-stop $PKG; sleep 1; adb shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 2; shot small-start
adb shell wm size 886x1920; adb shell wm density 345
adb shell am force-stop $PKG; sleep 1; adb shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 2; shot tr-start
if tap_id paste; then sleep 2; shot tr-paste; ui | grep -q "$PKG" && echo "| paste without a link | ✅ stays open | | |" >> "$SUMMARY"; else bad=1; echo "| paste | ❌ no button | | |" >> "$SUMMARY"; fi

# The signed app: version 2 installs over version 1 (nothing is removed first), then gets a video
installed() { adb shell dumpsys package $PKG | tr -d '\r' | grep -o "$1=[^ ]*\( [0-9:]*\)\?" | head -1; }
adb uninstall $PKG >/dev/null
adb install "$RUNNER_TEMP/klips-1.apk"
first="$(installed firstInstallTime)"; before="$(installed versionCode)"
adb shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 5
said=$(adb install -r "$RUNNER_TEMP/klips-2.apk" 2>&1 | tail -1)
after="$(installed versionCode)"
if [[ "$before" = versionCode=1* && "$after" = versionCode=2* && -n "$first" && "$first" = "$(installed firstInstallTime)" ]]; then
  echo "| update over the old one | ✅ $before → $after, same install | | |" >> "$SUMMARY"
else bad=1; echo "| update over the old one | ❌ $before → $after, $said | | |" >> "$SUMMARY"; fi
share "https://www.tiktok.com/@scout2015/video/6718335390845095173"
if wait_for "Ready"; then echo "| signed app, tiktok | ✅ ready | | |" >> "$SUMMARY"; else bad=1; echo "| signed app, tiktok | ❌ not ready | | |" >> "$SUMMARY"; fi
shot signed-ready

adb logcat -d > "$OUT/logcat.txt"
if grep -q "FATAL EXCEPTION" "$OUT/logcat.txt"; then
  echo "| crash | ❌ the app crashed, see logcat.txt | | |" >> "$SUMMARY"
  cat "$SUMMARY"; exit 1
fi
cat "$SUMMARY"
[ $pass -gt 0 ] && [ $bad = 0 ] || exit 1
