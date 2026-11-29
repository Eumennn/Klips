"""
KLIPS Installer Builder (Windows & macOS)
1. Compiles clip_helper.py into standalone KLIPSHelper binary (with yt-dlp + FFmpeg + Pillow + pystray)
2. Stages extension files + KLIPSHelper into build_stage/payload/
3. Compiles installer.py into standalone KLIPS-Setup-Windows-<ver>.exe or KLIPS-Setup-macOS-<ver>.app/.dmg
"""

import os
import sys
import json
import shutil
import subprocess

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
IS_WINDOWS = sys.platform.startswith("win")
IS_MAC = sys.platform == "darwin"

with open(os.path.join(ROOT_DIR, "manifest.json"), "r", encoding="utf-8") as f:
    VERSION = json.load(f).get("version", "2.1.5")

BUILD_STAGE = os.path.join(ROOT_DIR, "build_stage")
DIST_DIR = os.path.join(ROOT_DIR, "dist_release")
PAYLOAD_DIR = os.path.join(BUILD_STAGE, "payload")
SEP = ";" if IS_WINDOWS else ":"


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
    elif IS_MAC and os.path.exists(os.path.join(ROOT_DIR, "icons", "icon128.png")):
        icon_flag = ["--icon", os.path.join(ROOT_DIR, "icons", "icon128.png")]

    cmd = [
        sys.executable, "-m", "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onefile",
        "--windowed",
        "--name", "KLIPSHelper",
        "--distpath", PAYLOAD_DIR,
        "--workpath", os.path.join(BUILD_STAGE, "work_helper"),
        "--specpath", BUILD_STAGE,
        "--add-data", f"{os.path.join(ROOT_DIR, 'icons')}{SEP}icons",
        "--collect-all", "imageio_ffmpeg",
        "--collect-all", "yt_dlp",
        "--hidden-import", "PIL._tkinter_finder",
        "--hidden-import", "pystray",
        "--hidden-import", "pystray._win32",
        "--hidden-import", "encodings.idna",
        *icon_flag,
        os.path.join(ROOT_DIR, "clip_helper.py"),
    ]
    run(cmd)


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
        app_name = "KLIPS Kurulum"
        icon_flag = ["--icon", os.path.join(ROOT_DIR, "icons", "icon128.png")] if os.path.exists(os.path.join(ROOT_DIR, "icons", "icon128.png")) else []
        cmd = [
            sys.executable, "-m", "PyInstaller",
            "--noconfirm",
            "--clean",
            "--onedir",
            "--windowed",
            "--name", app_name,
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
        dmg_path = os.path.join(DIST_DIR, f"KLIPS-Setup-macOS-v{VERSION}.dmg")
        zip_base = os.path.join(DIST_DIR, f"KLIPS-Setup-macOS-v{VERSION}")
        if os.path.exists(app_bundle):
            # Ad-hoc sign the app bundle
            subprocess.run(["codesign", "--force", "--deep", "--sign", "-", app_bundle], check=False)
            # Create DMG
            dmg_stage = os.path.join(BUILD_STAGE, "dmg_stage")
            os.makedirs(dmg_stage, exist_ok=True)
            shutil.copytree(app_bundle, os.path.join(dmg_stage, f"{app_name}.app"), symlinks=True)
            run([
                "hdiutil", "create",
                "-volname", f"KLIPS v{VERSION}",
                "-srcfolder", dmg_stage,
                "-ov", "-format", "UDZO",
                dmg_path
            ])
            print(f"Built macOS DMG: {dmg_path}")
            # Also create zip for fallback
            shutil.make_archive(zip_base, "zip", DIST_DIR, f"{app_name}.app")


if __name__ == "__main__":
    clean_dirs()
    build_helper()
    stage_extension()
    build_setup()
