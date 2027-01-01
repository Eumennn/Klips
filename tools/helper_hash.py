"""
Fingerprint of everything that goes into KLIPSHelper.exe, ignoring the version string.

Windows Smart App Control (and SmartScreen) judge an unsigned exe by its reputation, and every
rebuild is a brand-new file with none. The release workflow therefore reuses the previous
release's KLIPSHelper.exe whenever this fingerprint is unchanged, so the exe users already ran
keeps its reputation.

  python tools/helper_hash.py   -> prints the fingerprint
"""

import hashlib
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INPUTS = ["clip_helper.py", "app_ui.py", "requirements.txt", "build_installer.py", "icons/icon.ico", "icons/icon128.png", "icons/icon256.png"]


def fingerprint():
    h = hashlib.sha256()
    h.update(f"python {sys.version_info.major}.{sys.version_info.minor}\n".encode())
    for rel in INPUTS:
        path = os.path.join(ROOT, rel)
        if not os.path.exists(path):
            h.update(f"{rel}: missing\n".encode())
            continue
        with open(path, "rb") as f:
            data = f.read()
        if rel == "clip_helper.py":
            # the release version string changes every release without changing the helper
            data = re.sub(rb'"version":\s*"[^"]*"', b'"version": ""', data)
        h.update(rel.encode() + b"\n" + hashlib.sha256(data).hexdigest().encode() + b"\n")
    return h.hexdigest()


if __name__ == "__main__":
    print(fingerprint())
