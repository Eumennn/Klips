"""
macOS only (CI): the start-at-login job must not loop while another KLIPS has the port.

  python tools/launchd_e2e.py <folder with KLIPSHelper + extension>

2.1.76 bug: the launchd job (KeepAlive, no --background in installs made by the installer) found
KLIPS already running, opened the app window and exited; launchd started it again every ~10 s,
so windows kept opening. Here a KLIPS started by hand holds the port, a launchd job written the old
way is loaded, and for 45 s it must neither be restarted nor open a window. When the first KLIPS
stops, the waiting job must take over the port.
"""

import json
import os
import plistlib
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import urllib.request

LABEL = "com.klips.helper"
EXE = "KLIPSHelper"


def health():
    try:
        with urllib.request.urlopen("http://127.0.0.1:48123/health", timeout=2) as r:
            return json.load(r).get("service") == "KLIPS Helper"
    except Exception:
        return False


def wait_for(what, check, seconds):
    end = time.time() + seconds
    while time.time() < end:
        if check():
            return
        time.sleep(0.5)
    raise SystemExit(f"timed out: {what}")


def job_info(job):
    out = subprocess.run(["launchctl", "print", job], capture_output=True, text=True).stdout
    runs = re.search(r"^\s*runs = (\d+)", out, re.M)
    pid = re.search(r"^\s*pid = (\d+)", out, re.M)
    return (int(runs.group(1)) if runs else 0), (int(pid.group(1)) if pid else None)


def main(payload):
    if sys.platform != "darwin":
        print("macOS only, skipped")
        return
    tmp = tempfile.mkdtemp(prefix="klips-launchd-")
    app = os.path.join(tmp, "app")
    os.makedirs(app)
    shutil.copy2(os.path.join(payload, EXE), os.path.join(app, EXE))
    shutil.copytree(os.path.join(payload, "extension"), os.path.join(app, "extension"),
                    ignore=shutil.ignore_patterns("klips-token.json"))
    helper = os.path.join(app, EXE)
    stamp = os.path.join(app, "app-data", "window-opened")
    agents = os.path.expanduser("~/Library/LaunchAgents")
    os.makedirs(agents, exist_ok=True)
    plist = os.path.join(agents, LABEL + ".plist")
    domain = f"gui/{os.getuid()}"
    job = f"{domain}/{LABEL}"

    # A KLIPS started the way the installer and the updater start it (not by launchd)
    first = subprocess.Popen([helper, "--background"], cwd=app)
    try:
        wait_for("first helper", health, 90)
        # The job exactly as installers up to 2.1.76 wrote it: no --background
        with open(plist, "wb") as f:
            plistlib.dump({"Label": LABEL, "WorkingDirectory": app, "ProgramArguments": [helper],
                           "RunAtLoad": True, "KeepAlive": True,
                           "StandardOutPath": os.path.join(app, "launchd.log"),
                           "StandardErrorPath": os.path.join(app, "launchd.log")}, f)
        subprocess.run(["launchctl", "bootout", job], capture_output=True)
        subprocess.run(["launchctl", "bootstrap", domain, plist], check=True)
        time.sleep(45)
        runs, pid = job_info(job)
        print(f"after 45 s: launchd runs={runs} pid={pid} window stamp={os.path.exists(stamp)}")
        assert runs == 1 and pid, f"the launchd job was started {runs} times (loop)"
        assert not os.path.exists(stamp), "the launchd job opened the app window"
        assert first.poll() is None and health(), "the first KLIPS stopped"
        launcher = os.path.join(app, "KLIPS.app")
        assert os.access(os.path.join(launcher, "Contents", "MacOS", "KLIPS"), os.X_OK), "no KLIPS.app made"
        subprocess.run(["plutil", "-lint", os.path.join(launcher, "Contents", "Info.plist")], check=True)
        print("KLIPS.app:", sorted(os.listdir(os.path.join(launcher, "Contents", "Resources"))))

        # The first one goes away: the waiting job takes the port
        first.send_signal(signal.SIGTERM)
        try:
            first.wait(15)
        except subprocess.TimeoutExpired:
            first.kill()
        wait_for("launchd job takes over the port", health, 60)
        runs, pid2 = job_info(job)
        print(f"took over: runs={runs} pid={pid2}")
        assert pid2 == pid, "the job was restarted instead of taking over"
        assert not os.path.exists(stamp), "a window was opened"
        print("OK: no loop, no window, take-over works")
    finally:
        subprocess.run(["launchctl", "bootout", job], capture_output=True)
        if first.poll() is None:
            first.kill()
        try:
            os.remove(plist)
        except OSError:
            pass
        log = os.path.join(app, "launchd.log")
        if os.path.exists(log):
            with open(log, encoding="utf-8", errors="replace") as f:
                print("--- launchd.log ---\n" + f.read()[-3000:])


if __name__ == "__main__":
    main(sys.argv[1])
