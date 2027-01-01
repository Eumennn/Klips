"""
KLIPS Installer Builder (Windows & macOS)
1. Compiles clip_helper.py into a standalone KLIPSHelper binary (yt-dlp + FFmpeg bundled)
2. Stages extension files + KLIPSHelper into build_stage/payload/
3. Windows: KLIPS-Setup-Windows-v<ver>.exe
   macOS:   KLIPS-macOS-<arch>.tar.gz   (used by the one-line Terminal installer, docs/install.sh)
            KLIPS-Setup-macOS-<Arch>-v<ver>.dmg   (graphical setup app)
"""

import os
import sys
import json
import time
import shutil
import tarfile
import platform
import subprocess

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
IS_WINDOWS = sys.platform.startswith("win")
IS_MAC = sys.platform == "darwin"

with open(os.path.join(ROOT_DIR, "manifest.json"), "r", encoding="utf-8") as f:
    VERSION = json.load(f).get("version", "0.0.0")

BUILD_STAGE = os.path.join(ROOT_DIR, "build_stage")
DIST_DIR = os.path.join(ROOT_DIR, "dist_release")
PAYLOAD_DIR = os.path.join(BUILD_STAGE, "payload")
SEP = ";" if IS_WINDOWS else ":"

# arm64 → Apple silicon, x86_64 → Intel
MAC_ARCH = platform.machine() if IS_MAC else ""
MAC_ARCH_LABEL = {"arm64": "AppleSilicon", "x86_64": "Intel"}.get(MAC_ARCH, MAC_ARCH)


def run(cmd):
    print(">>", " ".join(cmd), flush=True)
    subprocess.run(cmd, check=True, cwd=ROOT_DIR)


def clean_dirs():
    for d in [BUILD_STAGE, DIST_DIR, os.path.join(ROOT_DIR, "build"), os.path.join(ROOT_DIR, "dist")]:
        if os.path.exists(d):
            shutil.rmtree(d, ignore_errors=True)
    os.makedirs(PAYLOAD_DIR, exist_ok=True)
    os.makedirs(DIST_DIR, exist_ok=True)


def build_helper():
    icon_flag = []
    if IS_WINDOWS and os.path.exists(os.path.join(ROOT_DIR, "icons", "icon.ico")):
        icon_flag = ["--icon", os.path.join(ROOT_DIR, "icons", "icon.ico")]

    cmd = [
        sys.executable, "-m", "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onefile",
        "--name", "KLIPSHelper",
        "--distpath", PAYLOAD_DIR,
        "--workpath", os.path.join(BUILD_STAGE, "work_helper"),
        "--specpath", BUILD_STAGE,
        "--add-data", f"{os.path.join(ROOT_DIR, 'icons')}{SEP}icons",
        "--collect-all", "imageio_ffmpeg",
        "--collect-all", "yt_dlp",
        "--collect-all", "yt_dlp_ejs",
        "--collect-data", "certifi",
        "--hidden-import", "encodings.idna",
        "--hidden-import", "certifi",
    ]
    if IS_WINDOWS:
        # Tray icon + hidden console only on Windows. On macOS the helper is a plain background
        # binary started by launchd (onefile + --windowed is deprecated there and created a
        # stray .app next to it).
        cmd += ["--windowed", "--hidden-import", "PIL._tkinter_finder",
                "--hidden-import", "pystray", "--hidden-import", "pystray._win32",
                # the KLIPS window without the system title bar (KLIPSHelper --window)
                "--collect-all", "webview"]
    if IS_MAC:
        cmd += ["--collect-all", "webview"]        # the KLIPS window (KLIPSHelper --window, WebKit)
    cmd += [*icon_flag, os.path.join(ROOT_DIR, "clip_helper.py")]
    run(cmd)

    if IS_MAC:
        helper = os.path.join(PAYLOAD_DIR, "KLIPSHelper")
        os.chmod(helper, 0o755)
        # Ad-hoc signature: required for arm64 binaries to run at all
        run(["codesign", "--force", "--sign", "-", helper])
        stray_app = os.path.join(PAYLOAD_DIR, "KLIPSHelper.app")
        if os.path.exists(stray_app):
            shutil.rmtree(stray_app, ignore_errors=True)


def stage_extension():
    ext_dst = os.path.join(PAYLOAD_DIR, "extension")
    os.makedirs(ext_dst, exist_ok=True)
    for item in ["manifest.json", "background", "content", "popup", "icons"]:
        src = os.path.join(ROOT_DIR, item)
        dst = os.path.join(ext_dst, item)
        if os.path.isdir(src):
            shutil.copytree(src, dst)
        elif os.path.isfile(src):
            shutil.copy2(src, dst)


def build_mac_tarball():
    """KLIPS-macOS-<arch>.tar.gz → KLIPS/KLIPSHelper + KLIPS/extension (modes preserved)."""
    out = os.path.join(DIST_DIR, f"KLIPS-macOS-{MAC_ARCH}.tar.gz")

    def norm(ti):
        ti.uid = ti.gid = 0
        ti.uname = ti.gname = ""
        return ti

    with tarfile.open(out, "w:gz") as tar:
        tar.add(os.path.join(PAYLOAD_DIR, "KLIPSHelper"), arcname="KLIPS/KLIPSHelper", filter=norm)
        tar.add(os.path.join(PAYLOAD_DIR, "extension"), arcname="KLIPS/extension", filter=norm)
    print(f"Built macOS package: {out}")


def build_setup():
    if IS_WINDOWS:
        name = f"KLIPS-Setup-Windows-v{VERSION}"
        icon_flag = ["--icon", os.path.join(ROOT_DIR, "icons", "icon.ico")] if os.path.exists(os.path.join(ROOT_DIR, "icons", "icon.ico")) else []
        cmd = [
            sys.executable, "-m", "PyInstaller",
            "--noconfirm",
            "--clean",
            "--onefile",
            "--windowed",
            "--name", name,
            "--distpath", DIST_DIR,
            "--workpath", os.path.join(BUILD_STAGE, "work_setup"),
            "--specpath", BUILD_STAGE,
            "--add-data", f"{PAYLOAD_DIR}{SEP}payload",
            "--collect-all", "webview",
            *icon_flag,
            os.path.join(ROOT_DIR, "installer.py"),
        ]
        run(cmd)
        print(f"Built Windows Installer: {os.path.join(DIST_DIR, name + '.exe')}")

    elif IS_MAC:
        build_mac_tarball()

        app_name = "KLIPS Setup"
        mac_icon = next((p for p in (os.path.join(ROOT_DIR, "icons", "icon256.png"), os.path.join(ROOT_DIR, "icons", "icon128.png")) if os.path.exists(p)), "")
        icon_flag = ["--icon", mac_icon] if mac_icon else []
        cmd = [
            sys.executable, "-m", "PyInstaller",
            "--noconfirm",
            "--clean",
            "--onedir",
            "--windowed",
            "--name", app_name,
            "--osx-bundle-identifier", "com.klips.setup",
            "--distpath", DIST_DIR,
            "--workpath", os.path.join(BUILD_STAGE, "work_setup"),
            "--specpath", BUILD_STAGE,
            "--add-data", f"{PAYLOAD_DIR}{SEP}payload",
            "--collect-all", "webview",
            *icon_flag,
            os.path.join(ROOT_DIR, "installer.py"),
        ]
        run(cmd)

        app_bundle = os.path.join(DIST_DIR, f"{app_name}.app")
        dmg_path = os.path.join(DIST_DIR, f"KLIPS-Setup-macOS-{MAC_ARCH_LABEL}-v{VERSION}.dmg")
        if not os.path.exists(app_bundle):
            raise SystemExit("macOS setup app was not produced")
        run(["codesign", "--force", "--deep", "--sign", "-", app_bundle])
        run(["codesign", "--verify", "--deep", "--strict", app_bundle])

        dmg_stage = os.path.join(BUILD_STAGE, "dmg_stage")
        os.makedirs(dmg_stage, exist_ok=True)
        # ditto keeps symlinks, permissions and the code signature intact
        # (the old shutil zip fallback dropped them and produced a "damaged" app).
        run(["ditto", app_bundle, os.path.join(dmg_stage, f"{app_name}.app")])
        with open(os.path.join(dmg_stage, "Easier: install from Terminal.txt"), "w", encoding="utf-8") as f:
            f.write(
                "No security prompts — paste this into Terminal (Applications > Utilities > Terminal):\n\n"
                "curl -fsSL https://klips.click/install.sh | bash\n\n"
                "If you use KLIPS Setup instead and macOS blocks it: right-click KLIPS Setup > Open,\n"
                "or System Settings > Privacy & Security > Open Anyway.\n"
            )
        # GitHub's macOS runners intermittently fail with "hdiutil: create failed - Resource busy"
        # (Spotlight/XProtect still holding the fresh bundle): wait and retry a few times.
        hdiutil = ["hdiutil", "create", "-volname", "KLIPS", "-srcfolder", dmg_stage, "-ov", "-format", "UDZO", dmg_path]
        for attempt in range(1, 6):
            try:
                run(hdiutil)
                break
            except subprocess.CalledProcessError:
                if attempt == 5:
                    raise
                print(f"hdiutil failed (attempt {attempt}/5), retrying in {attempt * 5}s…", flush=True)
                time.sleep(attempt * 5)
        shutil.rmtree(app_bundle, ignore_errors=True)
        print(f"Built macOS DMG: {dmg_path}")


if __name__ == "__main__":
    # --stage helper : build KLIPSHelper + stage the extension (CI signs the helper after this)
    # --stage setup  : build the setup from the existing payload
    # no flag        : both
    # --stage extension : only stage the extension (CI reuses an unchanged KLIPSHelper from the last release)
    stage = sys.argv[sys.argv.index("--stage") + 1] if "--stage" in sys.argv else "all"
    if stage in ("all", "helper"):
        clean_dirs()
        build_helper()
        stage_extension()
    if stage == "extension":
        clean_dirs()
        stage_extension()
    if stage in ("all", "setup"):
        os.makedirs(DIST_DIR, exist_ok=True)
        build_setup()
