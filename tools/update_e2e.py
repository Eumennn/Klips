"""
One-click update with the real packaged helper (CI only: it takes port 48123).

  python tools/update_e2e.py <folder with KLIPSHelper + extension>

1. A package with a helper that can't run is refused; the installed helper keeps answering.
2. A good package is installed: the running helper replaces itself, restarts, the new one answers
   with a new token and can still download over HTTPS and make a clip.
"""

import hashlib
import json
import os
import platform
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.parse
import urllib.request
import zipfile

WIN = sys.platform.startswith("win")
EXE = "KLIPSHelper.exe" if WIN else "KLIPSHelper"
PACKAGE = "KLIPS-Windows-x64.zip" if WIN else f"KLIPS-macOS-{platform.machine()}.tar.gz"
BASE = "http://127.0.0.1:48123"


def sha(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()


def get(path, token=None, timeout=5):
    headers = {"X-KLIPS-Client": "1", "X-KLIPS-Token": token} if token else {}
    with urllib.request.urlopen(urllib.request.Request(BASE + path, headers=headers), timeout=timeout) as r:
        return json.load(r)


def wait_for(what, check, seconds):
    end = time.time() + seconds
    while time.time() < end:
        try:
            v = check()
            if v:
                return v
        except Exception:
            pass
        time.sleep(0.5)
    raise SystemExit(f"timed out: {what}")


def set_version(ext, version):
    path = os.path.join(ext, "manifest.json")
    with open(path, encoding="utf-8") as f:
        m = json.load(f)
    m["version"] = version
    with open(path, "w", encoding="utf-8") as f:
        json.dump(m, f)


def make_package(folder, source, version):
    """Pack `folder` (a KLIPS folder) the way a release does."""
    os.makedirs(source, exist_ok=True)
    path = os.path.join(source, PACKAGE)
    if WIN:
        with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
            for base, _d, files in os.walk(folder):
                for n in files:
                    p = os.path.join(base, n)
                    z.write(p, "KLIPS/" + os.path.relpath(p, folder).replace(os.sep, "/"))
    else:
        with tarfile.open(path, "w:gz") as t:
            t.add(folder, arcname="KLIPS")
    with open(path + ".sha256", "w") as f:
        f.write(f"{sha(path)}  {PACKAGE}\n")
    with open(os.path.join(source, "version.txt"), "w") as f:
        f.write(version)


def main(payload):
    tmp = tempfile.mkdtemp(prefix="klips-e2e-")
    app, new, source = (os.path.join(tmp, n) for n in ("app", "new", "source"))
    ext = os.path.join(app, "extension")
    for d in (app, new):
        os.makedirs(d)
        shutil.copy2(os.path.join(payload, EXE), os.path.join(d, EXE))
        shutil.copytree(os.path.join(payload, "extension"), os.path.join(d, "extension"),
                        ignore=shutil.ignore_patterns("klips-token.json"))
    set_version(ext, "0.0.1")
    set_version(os.path.join(new, "extension"), "0.0.2")
    installed = os.path.join(app, EXE)

    def token():
        with open(os.path.join(ext, "klips-token.json"), encoding="utf-8") as f:
            return json.load(f)["token"]

    env = dict(os.environ, KLIPS_UPDATE_SOURCE=source)
    subprocess.Popen([installed], cwd=app, env=env)
    try:
        wait_for("helper start", lambda: get("/health")["service"] == "KLIPS Helper", 90)
        first = wait_for("token", token, 10)

        # 1. broken helper
        broken = os.path.join(tmp, "broken")
        shutil.copytree(new, broken)
        with open(os.path.join(broken, EXE), "wb") as f:
            f.write(b"this is not a program")
        make_package(broken, source, "0.0.2")
        before = sha(installed)
        assert get("/update", first)["success"]
        s = wait_for("refusal", lambda: (lambda x: x["stage"] == "error" and x)(get("/update_status")), 120)
        assert s["installed"] == "0.0.1" and sha(installed) == before, s
        print("broken package refused, old version intact:", s)

        # 2. good helper, made different from the installed one
        exe = os.path.join(new, EXE)
        if WIN:
            with open(exe, "ab") as f:
                f.write(b"\0" * 16)
        else:
            subprocess.run(["codesign", "--force", "--sign", "-", "--identifier", "klips.e2e", exe], check=True)
        want = sha(exe)
        assert want != before
        make_package(new, source, "0.0.2")
        assert get("/update", first)["success"]
        s = wait_for("new version", lambda: (lambda x: x["stage"] == "idle" and x["installed"] == "0.0.2" and x)(get("/update_status")), 300)
        second = wait_for("new token", lambda: token() != first and token(), 10)
        assert sha(installed) == want, "the helper was not replaced"
        print("updated and restarted:", s)

        src = urllib.parse.quote("https://www.w3schools.com/html/mov_bbb.mp4", safe="")
        r = get(f"/clip?url={src}&dom_src={src}&format=mp4", second, timeout=120)
        assert r.get("success"), r
        print("clip after the update:", r.get("filename"))
        # the new helper deletes the old exe once its process let go of it (first try after 30 s)
        staging = os.path.join(app, "update-staging")
        end = time.time() + 150
        while os.path.exists(staging) and time.time() < end:
            time.sleep(5)
        if os.path.exists(staging):
            for base, _d, files in os.walk(staging):
                print("left:", [os.path.join(base, n) for n in files][:10])
            if WIN:
                print(subprocess.run(["tasklist", "/FI", f"IMAGENAME eq {EXE}", "/V"], capture_output=True, text=True).stdout)
        assert not os.path.exists(staging), "old files were left behind"
        assert get("/health")["service"] == "KLIPS Helper"
        print("old files cleaned up\nOK")
    finally:
        log = os.path.join(app, "klips_helper.log")
        if os.path.exists(log):
            with open(log, encoding="utf-8", errors="replace") as f:
                print("--- klips_helper.log ---\n" + f.read()[-6000:])
        if WIN:
            subprocess.run(["taskkill", "/F", "/IM", EXE], capture_output=True)
        else:
            subprocess.run(["pkill", "-f", installed])


if __name__ == "__main__":
    if not os.environ.get("CI"):
        raise SystemExit("CI only: this would stop the KLIPS installed on this computer")
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    main(os.path.abspath(sys.argv[1]))
