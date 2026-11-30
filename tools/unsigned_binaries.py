"""
Collect / restore the unsigned Windows binaries that end up inside KLIPS's executables.

Windows Smart App Control checks every DLL/.pyd a process loads and every exe it starts, not just
the outer .exe. Python's own files are signed by the PSF, but some third-party ones are not
(Pillow, the FFmpeg binary from imageio-ffmpeg, pythonnet/clr_loader used by pywebview). The
release workflow sends these to SignPath before PyInstaller bundles them.

  python tools/unsigned_binaries.py collect <out_dir>   copy unsigned PE files (paths kept relative to site-packages)
  python tools/unsigned_binaries.py restore <signed_dir> copy signed files back into site-packages
"""

import os
import sys
import shutil
import struct
import sysconfig

PACKAGES = ["PIL", "imageio_ffmpeg", "webview", "pythonnet", "clr_loader", "yt_dlp", "pystray", "certifi"]
EXTS = (".exe", ".dll", ".pyd")


def site_packages():
    return sysconfig.get_paths()["purelib"]


def is_signed(path):
    """True if the PE file has an Authenticode certificate table (data directory 4)."""
    with open(path, "rb") as f:
        head = f.read(4096)
    if head[:2] != b"MZ":
        return True  # not a PE file — nothing to sign
    pe = struct.unpack_from("<I", head, 0x3C)[0]
    if head[pe:pe + 4] != b"PE\0\0":
        return True
    opt = pe + 24
    magic = struct.unpack_from("<H", head, opt)[0]
    dirs = opt + (96 if magic == 0x10B else 112)  # PE32 / PE32+
    _, size = struct.unpack_from("<II", head, dirs + 4 * 8)
    return size > 0


def unsigned_files():
    root = site_packages()
    for pkg in PACKAGES:
        base = os.path.join(root, pkg)
        if not os.path.isdir(base):
            continue
        for dirpath, _, files in os.walk(base):
            for name in files:
                if name.lower().endswith(EXTS):
                    full = os.path.join(dirpath, name)
                    if not is_signed(full):
                        yield os.path.relpath(full, root)


def collect(out_dir):
    root = site_packages()
    count = 0
    for rel in unsigned_files():
        dst = os.path.join(out_dir, rel)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy2(os.path.join(root, rel), dst)
        print("unsigned:", rel)
        count += 1
    print(f"{count} unsigned binaries collected into {out_dir}")


def restore(signed_dir):
    root = site_packages()
    count = 0
    for dirpath, _, files in os.walk(signed_dir):
        for name in files:
            src = os.path.join(dirpath, name)
            rel = os.path.relpath(src, signed_dir)
            if not is_signed(src):
                raise SystemExit(f"still unsigned after signing: {rel}")
            shutil.copy2(src, os.path.join(root, rel))
            count += 1
    left = list(unsigned_files())
    if left:
        raise SystemExit("unsigned binaries remain: " + ", ".join(left))
    print(f"{count} signed binaries restored into {root}")


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] not in ("collect", "restore"):
        raise SystemExit(__doc__)
    (collect if sys.argv[1] == "collect" else restore)(sys.argv[2])
