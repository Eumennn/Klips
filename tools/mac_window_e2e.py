"""
macOS only (CI): use the packaged KLIPS window the way a person does, with real mouse events.

  python tools/mac_window_e2e.py <folder with KLIPSHelper + extension> <folder for screenshots>

Checks: the window opens from KLIPS.app when KLIPS is not running; it can be dragged by its top
bar; the yellow button hides it and opening KLIPS again brings it back; a second open does not
make a second window; the red button closes it. A screenshot is kept after every step.
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request

import Quartz as Q

EXE = "KLIPSHelper"
SHOTS = None
STEP = [0]


def health():
    try:
        with urllib.request.urlopen("http://127.0.0.1:48123/health", timeout=2) as r:
            return json.load(r).get("service") == "KLIPS Helper"
    except Exception:
        return False


def wait_for(what, check, seconds):
    end = time.time() + seconds
    while time.time() < end:
        v = check()
        if v:
            return v
        time.sleep(0.5)
    shot("FAILED-" + what.replace(" ", "-"))
    raise AssertionError(f"timed out: {what}")


def shot(name):
    STEP[0] += 1
    subprocess.run(["screencapture", "-x", os.path.join(SHOTS, f"{STEP[0]:02d}-{name}.png")])


def klips_windows():
    """The KLIPS window(s) on screen: normal layer, big enough to be the app, not a menu."""
    found = []
    for w in Q.CGWindowListCopyWindowInfo(Q.kCGWindowListOptionOnScreenOnly, Q.kCGNullWindowID) or []:
        if w.get("kCGWindowOwnerName") in ("KLIPS", EXE) and w.get("kCGWindowLayer") == 0:
            b = w.get("kCGWindowBounds") or {}
            if b.get("Height", 0) > 300:
                found.append({k: int(b[k]) for k in ("X", "Y", "Width", "Height")})
    return found


def one_window():
    wins = klips_windows()
    return wins[0] if len(wins) == 1 else None


def mouse(kind, x, y, clicks=1):
    e = Q.CGEventCreateMouseEvent(None, kind, (x, y), Q.kCGMouseButtonLeft)
    Q.CGEventSetIntegerValueField(e, Q.kCGMouseEventClickState, clicks)
    Q.CGEventPost(Q.kCGHIDEventTap, e)
    time.sleep(0.05)


def click(x, y, clicks=1):
    mouse(Q.kCGEventMouseMoved, x, y)
    time.sleep(0.2)
    for n in range(1, clicks + 1):
        mouse(Q.kCGEventLeftMouseDown, x, y, n)
        mouse(Q.kCGEventLeftMouseUp, x, y, n)
    time.sleep(0.8)


def drag(x, y, dx, dy):
    mouse(Q.kCGEventMouseMoved, x, y)
    time.sleep(0.2)
    mouse(Q.kCGEventLeftMouseDown, x, y)
    for i in range(1, 21):
        mouse(Q.kCGEventLeftMouseDragged, x + dx * i / 20, y + dy * i / 20)
    mouse(Q.kCGEventLeftMouseUp, x + dx, y + dy)
    time.sleep(1)


def main(payload, shots):
    global SHOTS
    SHOTS = shots
    os.makedirs(shots, exist_ok=True)
    shot("before-klips")             # anything already on screen (e.g. a dialog of the CI runner)
    assert not health(), "port 48123 is already in use"
    app = os.path.join(tempfile.mkdtemp(prefix="klips-mac-window-"), "KLIPS")
    os.makedirs(app)
    shutil.copy2(os.path.join(payload, EXE), app)
    shutil.copytree(os.path.join(payload, "extension"), os.path.join(app, "extension"))
    helper = os.path.join(app, EXE)
    os.chmod(helper, 0o755)
    try:
        # The helper makes KLIPS.app next to itself; start it quietly once so it does
        first = subprocess.Popen([helper, "--background"], cwd=app)
        wait_for("helper answers", health, 60)
        launcher = os.path.join(app, "KLIPS.app")
        wait_for("KLIPS.app made", lambda: os.path.exists(os.path.join(launcher, "Contents", "MacOS", "KLIPS")), 30)
        time.sleep(3)
        assert not klips_windows(), "a quiet start opened a window"
        first.terminate()
        first.wait(20)
        wait_for("helper stopped", lambda: not health(), 20)

        # 1. KLIPS is not running: double-clicking KLIPS.app starts it and shows the window
        subprocess.run(["open", launcher], check=True)
        wait_for("helper started from KLIPS.app", health, 60)
        win = wait_for("window from KLIPS.app", one_window, 60)
        time.sleep(4)                                   # page drawn, Mac buttons added
        # The window may still take its final size after it appears (a small screen): measure now
        win = wait_for("window settled", lambda: (w := one_window()) and (time.sleep(1) or w == one_window()) and w, 20)
        shot("opened-from-KLIPS-app")
        print("window:", win)

        # 2. theme button (moon) works: the page takes clicks
        click(win["X"] + win["Width"] - 40, win["Y"] + 25)
        time.sleep(1)
        shot("dark-theme")

        # 3. drag it by the empty part of the top bar
        x, y = win["X"] + win["Width"] - 260, win["Y"] + 22
        drag(x, y, 60, 80)          # right and down: the Mac buttons on the left stay on screen
        moved = wait_for("window moved", lambda: (w := one_window()) and (w["X"], w["Y"]) != (win["X"], win["Y"]) and w, 10)
        shot("dragged")
        print("after drag:", moved)
        assert abs((moved["Y"] - win["Y"]) - 80) <= 30, f"moved the wrong way: {win} -> {moved}"
        win = moved


        # 4. yellow: hidden from the screen; opening KLIPS again brings the same window back
        click(win["X"] + 45, win["Y"] + 22)
        wait_for("window minimized", lambda: not klips_windows(), 10)
        shot("minimized")
        subprocess.run(["open", launcher], check=True)
        back = wait_for("window back after opening KLIPS again", one_window, 20)
        time.sleep(2)
        shot("brought-back")
        print("brought back:", back)

        # 5. opening KLIPS once more does not make a second window
        time.sleep(5)                                    # past the 4 s guard
        subprocess.run(["open", launcher], check=True)
        time.sleep(6)
        assert len(klips_windows()) == 1, f"a second window opened: {klips_windows()}"

        # 6. red: the window closes, KLIPS keeps running
        win = one_window()
        click(win["X"] + 25, win["Y"] + 22)
        wait_for("window closed", lambda: not klips_windows(), 15)
        shot("closed")
        assert health(), "closing the window stopped KLIPS"
        print("OK: opens from KLIPS.app, drags, minimizes and comes back, one window, closes")
    finally:
        subprocess.run(["pkill", "-f", helper])


if __name__ == "__main__":
    if not os.environ.get("CI"):
        raise SystemExit("CI only: this would stop the KLIPS installed on this computer")
    main(os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2]))
