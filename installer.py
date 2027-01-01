"""
KLIPS — Setup & Uninstall Wizard (Windows & macOS)
Native WebView2 (Windows) / WebKit (macOS) UI via pywebview.

Run without arguments → install / repair wizard.
Run with --uninstall   → uninstall confirmation.
"""

import os
import sys
import time
import json
import shutil
import hashlib
import zipfile
import tempfile
import plistlib
import threading
import subprocess
import webbrowser
import urllib.request
import webview

APP_VERSION = "2.1.98"
IS_WINDOWS = sys.platform.startswith("win")
IS_MAC = sys.platform == "darwin"
IS_FROZEN = getattr(sys, "frozen", False)

BASE_DIR = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
PAYLOAD_DIR = os.path.join(BASE_DIR, "payload")
if not os.path.exists(PAYLOAD_DIR):
    PAYLOAD_DIR = BASE_DIR

RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
UNINSTALL_KEY = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\KLIPS"
APP_REG_NAME = "KLIPS_Companion"
LAUNCH_AGENT_LABEL = "com.klips.helper"
LAUNCH_AGENT_DIR = os.path.expanduser("~/Library/LaunchAgents")
LAUNCH_AGENT_PLIST = os.path.join(LAUNCH_AGENT_DIR, LAUNCH_AGENT_LABEL + ".plist")
HELPER_PORT = 48123
FIREFOX_XPI_URL = "https://github.com/Eumennn/Klips/releases/latest/download/KLIPS-Firefox.xpi"
# The Chrome Web Store copy: one click to add, updates itself, no YouTube (the store doesn't allow it)
STORE_URL = "https://chromewebstore.google.com/detail/fdednbmgodbelkbeapeboibkodpmpmid"

CREATE_NO_WINDOW = 0x08000000 if IS_WINDOWS else 0
_SUBPROCESS_FLAGS = {"creationflags": CREATE_NO_WINDOW} if IS_WINDOWS else {}

APPROX_SIZE_MB = 75


# ---------------------------------------------------------------------------
# Paths & install-state bookkeeping
# ---------------------------------------------------------------------------

def default_install_dir():
    if IS_WINDOWS:
        local_app = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~\\AppData\\Local")
        return os.path.join(local_app, "KLIPS")
    return os.path.expanduser("~/Applications/KLIPS")


EXTENSION_LANGUAGES = ("en", "tr", "es", "it", "fr", "de")


def default_extension_language(installed_dir):
    """One of EXTENSION_LANGUAGES: the previous install's choice, else the system display language."""
    try:
        if installed_dir:
            with open(os.path.join(installed_dir, "extension", "lang.json"), encoding="utf-8") as f:
                prev = json.load(f).get("lang")
            if prev in EXTENSION_LANGUAGES:
                return prev
    except Exception:
        pass
    try:
        if IS_WINDOWS:
            import ctypes
            primary = ctypes.windll.kernel32.GetUserDefaultUILanguage() & 0x3FF  # Windows primary language id
            return {0x1F: "tr", 0x0A: "es", 0x10: "it", 0x0C: "fr", 0x07: "de"}.get(primary, "en")
        if IS_MAC:
            out = subprocess.run(["defaults", "read", "-g", "AppleLanguages"], capture_output=True, text=True, timeout=3).stdout
            first = next((l.strip(' ",') for l in out.splitlines()[1:] if l.strip(' ",()')), "")[:2].lower()
            return first if first in EXTENSION_LANGUAGES else "en"
    except Exception:
        pass
    return "en"


def helper_binary_name():
    return "KLIPSHelper.exe" if IS_WINDOWS else "KLIPSHelper"


def state_file_path():
    """Small JSON file remembering where KLIPS was installed (survives custom folders)."""
    if IS_WINDOWS:
        base = os.environ.get("APPDATA") or os.path.expanduser("~\\AppData\\Roaming")
        return os.path.join(base, "KLIPS", "install.json")
    return os.path.expanduser("~/Library/Application Support/KLIPS/install.json")


def save_install_state(install_dir):
    try:
        path = state_file_path()
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"installDir": install_dir, "version": APP_VERSION, "installedAt": int(time.time())}, f)
    except Exception:
        pass


def load_install_state():
    try:
        with open(state_file_path(), "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def remove_install_state():
    try:
        path = state_file_path()
        if os.path.exists(path):
            os.remove(path)
        parent = os.path.dirname(path)
        if os.path.isdir(parent) and not os.listdir(parent):
            os.rmdir(parent)
    except Exception:
        pass


def looks_like_clip_dir(path):
    """True only for folders that are clearly a KLIPS installation (guards every delete)."""
    if not path or not os.path.isdir(path):
        return False
    return (
        os.path.exists(os.path.join(path, helper_binary_name()))
        or os.path.exists(os.path.join(path, "extension", "manifest.json"))
    )


def find_installed_dir():
    """Locate an existing installation: running copy → saved state → registry → default."""
    candidates = []
    if IS_FROZEN:
        candidates.append(os.path.dirname(sys.executable))
    state = load_install_state()
    if state.get("installDir"):
        candidates.append(state["installDir"])
    if IS_WINDOWS:
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, UNINSTALL_KEY) as key:
                loc, _ = winreg.QueryValueEx(key, "InstallLocation")
                candidates.append(loc)
        except Exception:
            pass
    candidates.append(default_install_dir())
    for c in candidates:
        if looks_like_clip_dir(c):
            return c
    return None


def normalize_target_dir(path):
    """A custom folder always gets its own 'KLIPS' subfolder.

    Previously the chosen folder itself became the install dir, so picking e.g. 'Downloads' and
    later uninstalling deleted the ENTIRE Downloads folder."""
    path = os.path.abspath(os.path.expanduser((path or "").strip())) if path else default_install_dir()
    if os.path.basename(os.path.normpath(path)).lower() not in ("klips", "clip"):
        path = os.path.join(path, "KLIPS")
    return path


def free_space_mb(path):
    probe = path
    while probe and not os.path.exists(probe):
        parent = os.path.dirname(probe)
        if parent == probe:
            break
        probe = parent
    try:
        return int(shutil.disk_usage(probe).free / (1024 * 1024))
    except Exception:
        return None


# ---------------------------------------------------------------------------
# OS helpers
# ---------------------------------------------------------------------------

def open_path_native(path):
    try:
        if IS_WINDOWS:
            os.startfile(path)
        elif IS_MAC:
            subprocess.Popen(["open", path])
        else:
            subprocess.Popen(["xdg-open", path])
    except Exception:
        pass


# Same function as in docs/install.ps1 (see the explanation there): browsers ignore chrome://extensions
# when another program passes it, so the address is written into a new blank window's address bar.
OPEN_EXTENSIONS_PS = r'''
function Open-ExtensionsPage($exe, $url) {
  try {
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes -ErrorAction Stop
    # Keys are posted to the new window only. Where Windows blocks this small piece of compiled
    # code (strict app control), normal key presses are used while that window has the focus.
    $post = $true
    if (-not ("KlipsWin" -as [type])) {
      try { Add-Type -Namespace "" -Name KlipsWin -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr h, uint m, System.IntPtr w, System.IntPtr l);' -ErrorAction Stop }
      catch { $post = $false; Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop }
    }
    $procName = [IO.Path]::GetFileNameWithoutExtension($exe) -replace "^launcher$", "opera"     # older Opera starts through launcher.exe
    $root = [Windows.Automation.AutomationElement]::RootElement
    $isBrowser = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ClassNameProperty), "Chrome_WidgetWin_1"
    $isEdit = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ControlTypeProperty), ([Windows.Automation.ControlType]::Edit)
    $list = { @($root.FindAll("Children", $isBrowser) | Where-Object { try { (Get-Process -Id $_.Current.ProcessId).ProcessName -eq $procName } catch { $false } }) }
    if (-not (& $list)) {     # closed browser: let it start first, with its own tabs or welcome page
      Start-Process $exe
      $until = (Get-Date).AddSeconds(20)
      while (-not (& $list) -and (Get-Date) -lt $until) { Start-Sleep -Milliseconds 300 }
      Start-Sleep -Seconds 4
    }
    $known = @(& $list | ForEach-Object { $_.Current.NativeWindowHandle })
    Start-Process $exe -ArgumentList "--new-window", "about:blank"

    $win = $null; $bar = $null
    $until = (Get-Date).AddSeconds(25)
    while (-not $bar -and (Get-Date) -lt $until) {
      Start-Sleep -Milliseconds 300
      if (-not $win) { $win = & $list | Where-Object { $known -notcontains $_.Current.NativeWindowHandle -and $_.Current.Name -like "about:blank*" } | Select-Object -First 1 }
      # the field that shows about:blank: Opera's address bar is a field inside another, empty one
      if ($win) { $bar = $win.FindAll("Descendants", $isEdit) | Where-Object { try { $_.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).Current.Value -eq "about:blank" } catch { $false } } | Select-Object -First 1 }
    }
    if (-not $win) { $script:OpenError = "no new $procName window appeared"; return $false }
    if (-not $bar) { $script:OpenError = "the address bar was not found"; return $false }
    $title = $win.Current.Name
    $hwnd = [IntPtr]$win.Current.NativeWindowHandle
    $value = $bar.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern)
    $key = { param($vk, $scan)
      [KlipsWin]::PostMessage($hwnd, 0x100, [IntPtr]$vk, [IntPtr](1 + $scan * 65536)) | Out-Null
      [KlipsWin]::PostMessage($hwnd, 0x101, [IntPtr]$vk, [IntPtr](0xC0000001L + $scan * 65536)) | Out-Null
      Start-Sleep -Milliseconds 15
    }
    for ($try = 0; $try -lt 5; $try++) {
      $bar.SetFocus()
      try { $value.SetValue($url) } catch {
        if (-not $post) {
          Start-Sleep -Milliseconds 300
          if ($bar.Current.HasKeyboardFocus) { [Windows.Forms.SendKeys]::SendWait("^a"); [Windows.Forms.SendKeys]::SendWait("$url{DEL}") }
        } else {
          # Opera refuses this: clear the field and type the address, letter by letter, in this window only
          Start-Sleep -Milliseconds 300
          & $key 0x23 0x14F
          for ($i = $value.Current.Value.Length; $i -gt 0; $i--) { & $key 0x08 0x0E }
          foreach ($ch in $url.ToCharArray()) { [KlipsWin]::PostMessage($hwnd, 0x102, [IntPtr][int]$ch, [IntPtr]1) | Out-Null; Start-Sleep -Milliseconds 15 }
          & $key 0x2E 0x153     # Delete: drops what autocomplete added
        }
      }
      Start-Sleep -Milliseconds 250
      if ($value.Current.Value.TrimEnd("/") -ne $url) { continue }     # the user was typing: write it again
      if ($post) { & $key 0x0D 0x1C }     # Enter, to this window only
      elseif ($bar.Current.HasKeyboardFocus) { [Windows.Forms.SendKeys]::SendWait("{ENTER}") }
      for ($i = 0; $i -lt 10; $i++) {
        Start-Sleep -Milliseconds 300
        if ($win.Current.Name -ne $title) { return $true }     # about:blank became the page's title
      }
    }
    $script:OpenError = "the address was not accepted"
  } catch { $script:OpenError = $_.Exception.Message }
  return $false
}
'''


def open_chromium_extensions():
    """Open the user's Chromium browser on its extensions page. Returns (url, browser_name)."""
    if IS_WINDOWS:
        import winreg
        import shlex

        chromium_schemes = {
            "brave.exe": ("brave://extensions", "Brave"),
            "msedge.exe": ("edge://extensions", "Edge"),
            "chrome.exe": ("chrome://extensions", "Chrome"),
            "vivaldi.exe": ("vivaldi://extensions", "Vivaldi"),
            "opera.exe": ("opera://extensions", "Opera"),
            "launcher.exe": ("opera://extensions", "Opera"),
            "arc.exe": ("chrome://extensions", "Arc"),
        }

        def _extract_exe(cmd_str):
            if not cmd_str:
                return None
            try:
                parts = shlex.split(cmd_str, posix=False)
                if parts:
                    return parts[0].strip('"')
            except Exception:
                pass
            if cmd_str.startswith('"') and '"' in cmd_str[1:]:
                return cmd_str[1:cmd_str.index('"', 1)]
            return cmd_str.split()[0]

        def _launch(exe, url):
            call = "\nOpen-ExtensionsPage '%s' '%s' | Out-Null" % (exe.replace("'", "''"), url)
            subprocess.Popen(["powershell", "-NoProfile", "-Command", OPEN_EXTENSIONS_PS + call], **_SUBPROCESS_FLAGS)

        pf = os.environ.get("PROGRAMFILES", r"C:\Program Files")
        pf86 = os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)")
        la = os.environ.get("LOCALAPPDATA", "")
        candidates = [
            ("brave.exe", os.path.join(pf, r"BraveSoftware\Brave-Browser\Application\brave.exe")),
            ("brave.exe", os.path.join(la, r"BraveSoftware\Brave-Browser\Application\brave.exe")),
            ("opera.exe", os.path.join(la, r"Programs\Opera GX\opera.exe")),
            ("opera.exe", os.path.join(pf, r"Opera GX\opera.exe")),
            ("opera.exe", os.path.join(la, r"Programs\Opera\opera.exe")),
            ("opera.exe", os.path.join(pf, r"Opera\opera.exe")),
            ("chrome.exe", os.path.join(pf, r"Google\Chrome\Application\chrome.exe")),
            ("chrome.exe", os.path.join(pf86, r"Google\Chrome\Application\chrome.exe")),
            ("chrome.exe", os.path.join(la, r"Google\Chrome\Application\chrome.exe")),
            ("vivaldi.exe", os.path.join(la, r"Vivaldi\Application\vivaldi.exe")),
            ("msedge.exe", os.path.join(pf86, r"Microsoft\Edge\Application\msedge.exe")),
            ("msedge.exe", os.path.join(pf, r"Microsoft\Edge\Application\msedge.exe")),
        ]

        # 1. A Chromium browser that is already running (Edge last: it often runs in background)
        try:
            tasks_out = subprocess.check_output(
                ["tasklist", "/FO", "CSV", "/NH"],
                text=True, stderr=subprocess.DEVNULL, **_SUBPROCESS_FLAGS
            ).lower()
            for proc_name, exe in candidates:
                if proc_name != "msedge.exe" and f'"{proc_name}"' in tasks_out and exe and os.path.exists(exe):
                    url, name = chromium_schemes[proc_name]
                    _launch(exe, url)
                    return url, name
        except Exception:
            pass

        # 2. The user's default HTTPS browser
        try:
            # Newer Windows 11 builds keep the real choice in UserChoiceLatest\ProgId;
            # the old UserChoice key can still say Edge.
            prog_id = None
            assoc = r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https"
            for sub in (assoc + r"\UserChoiceLatest\ProgId", assoc + r"\UserChoiceLatest", assoc + r"\UserChoice"):
                try:
                    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, sub) as k:
                        prog_id, _ = winreg.QueryValueEx(k, "ProgId")
                    if prog_id:
                        break
                except OSError:
                    continue
            if not prog_id:
                raise OSError("no default browser")
            for root, sub in (
                (winreg.HKEY_CURRENT_USER, rf"Software\Classes\{prog_id}\shell\open\command"),
                (winreg.HKEY_CLASSES_ROOT, rf"{prog_id}\shell\open\command"),
            ):
                try:
                    with winreg.OpenKey(root, sub) as ck:
                        cmd_val, _ = winreg.QueryValueEx(ck, "")
                    exe = _extract_exe(cmd_val)
                    if exe and os.path.exists(exe):
                        base = os.path.basename(exe).lower()
                        if base in chromium_schemes:
                            url, name = chromium_schemes[base]
                            _launch(exe, url)
                            return url, name
                except OSError:
                    pass
        except Exception:
            pass

        # 3. Any installed Chromium browser
        for proc_name, exe in candidates:
            if exe and os.path.exists(exe):
                try:
                    url, name = chromium_schemes[proc_name]
                    _launch(exe, url)
                    return url, name
                except Exception:
                    pass

    elif IS_MAC:
        mac_browsers = [
            ("/Applications/Brave Browser.app", "Brave Browser", "brave://extensions", "Brave"),
            ("/Applications/Google Chrome.app", "Google Chrome", "chrome://extensions", "Chrome"),
            ("/Applications/Microsoft Edge.app", "Microsoft Edge", "edge://extensions", "Edge"),
            ("/Applications/Arc.app", "Arc", "chrome://extensions", "Arc"),
            ("/Applications/Vivaldi.app", "Vivaldi", "vivaldi://extensions", "Vivaldi"),
            ("/Applications/Opera.app", "Opera", "opera://extensions", "Opera"),
        ]
        for app_path, app_name, ext_url, short in mac_browsers:
            if os.path.exists(app_path):
                try:
                    subprocess.Popen(["open", "-a", app_name, ext_url])
                    return ext_url, short
                except Exception:
                    pass

    return "chrome://extensions", None


def copy_to_clipboard(text):
    try:
        if IS_WINDOWS:
            subprocess.run(
                ["powershell", "-NoProfile", "-Command", "$input | Set-Clipboard"],
                input=text, text=True, capture_output=True, **_SUBPROCESS_FLAGS
            )
        elif IS_MAC:
            subprocess.run(["pbcopy"], input=text.encode("utf-8"), check=False)
    except Exception:
        pass


def stop_running_helper():
    if IS_WINDOWS:
        try:
            subprocess.run(["taskkill", "/F", "/IM", "KLIPSHelper.exe"], capture_output=True, **_SUBPROCESS_FLAGS)
        except Exception:
            pass
        try:
            out = subprocess.check_output(["netstat", "-ano"], text=True, stderr=subprocess.DEVNULL, **_SUBPROCESS_FLAGS)
            cur_pid = os.getpid()
            for line in out.strip().splitlines():
                parts = line.split()
                if len(parts) >= 5 and parts[1].endswith(f":{HELPER_PORT}") and "LISTENING" in parts:
                    if parts[-1].isdigit() and int(parts[-1]) != cur_pid:
                        subprocess.run(["taskkill", "/F", "/PID", parts[-1]], capture_output=True, **_SUBPROCESS_FLAGS)
        except Exception:
            pass
    elif IS_MAC:
        try:
            subprocess.run(["launchctl", "bootout", f"gui/{os.getuid()}/{LAUNCH_AGENT_LABEL}"], capture_output=True)
        except Exception:
            pass
        try:
            subprocess.run(["pkill", "-f", "KLIPSHelper"], capture_output=True)
            subprocess.run(["pkill", "-f", "clip_helper.py"], capture_output=True)
            out = subprocess.check_output(["lsof", "-ti", f":{HELPER_PORT}"], text=True, stderr=subprocess.DEVNULL)
            for pid in out.strip().splitlines():
                if pid.strip().isdigit():
                    subprocess.run(["kill", "-9", pid.strip()], capture_output=True)
        except Exception:
            pass


def configure_autostart(helper_path, enable=True):
    if IS_WINDOWS:
        import winreg
        with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_SET_VALUE) as key:  # Run key can be missing on fresh profiles
            if enable:
                winreg.SetValueEx(key, APP_REG_NAME, 0, winreg.REG_SZ, f'"{helper_path}" --background')
            else:
                try:
                    winreg.DeleteValue(key, APP_REG_NAME)
                except FileNotFoundError:
                    pass
    elif IS_MAC:
        domain = f"gui/{os.getuid()}"
        job = f"{domain}/{LAUNCH_AGENT_LABEL}"
        if subprocess.run(["launchctl", "print", job], capture_output=True).returncode == 0:
            subprocess.run(["launchctl", "bootout", job], capture_output=True)
        if enable:
            os.makedirs(LAUNCH_AGENT_DIR, exist_ok=True)
            install_dir = os.path.dirname(helper_path)
            log_path = os.path.join(install_dir, "clip_helper.log")
            config = {
                "Label": LAUNCH_AGENT_LABEL,
                "WorkingDirectory": install_dir,
                "ProgramArguments": [helper_path, "--background"],
                "RunAtLoad": True,
                "KeepAlive": True,
                "StandardOutPath": log_path,
                "StandardErrorPath": log_path,
                "EnvironmentVariables": {"PATH": os.environ.get("PATH", "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin")},
            }
            with open(LAUNCH_AGENT_PLIST, "wb") as f:
                plistlib.dump(config, f)
            subprocess.run(["launchctl", "enable", job], capture_output=True)
            subprocess.run(["launchctl", "bootstrap", domain, LAUNCH_AGENT_PLIST], capture_output=True)
        elif os.path.exists(LAUNCH_AGENT_PLIST):
            os.remove(LAUNCH_AGENT_PLIST)


def desktop_dir():
    if IS_WINDOWS:
        try:
            return subprocess.check_output(
                ["powershell", "-NoProfile", "-Command", "[Environment]::GetFolderPath('Desktop')"],
                text=True, **_SUBPROCESS_FLAGS
            ).strip() or os.path.expanduser("~\\Desktop")
        except Exception:
            return os.path.expanduser("~\\Desktop")
    return os.path.expanduser("~/Desktop")


def ps_quote(value):
    """Single-quoted PowerShell literal (paths may contain spaces, $ or quotes)."""
    return "'" + str(value).replace("'", "''") + "'"


def configure_desktop_shortcut(install_dir, helper_path, enable=True):
    if IS_WINDOWS:
        lnk_path = os.path.join(desktop_dir(), "KLIPS.lnk")
        if not enable:
            if os.path.exists(lnk_path):
                os.remove(lnk_path)
            return
        ico_path = os.path.join(install_dir, "extension", "icons", "icon.ico")
        ps_cmd = (
            "$WshShell = New-Object -ComObject WScript.Shell; "
            f"$Shortcut = $WshShell.CreateShortcut({ps_quote(lnk_path)}); "
            f"$Shortcut.TargetPath = {ps_quote(helper_path)}; "
            f"$Shortcut.WorkingDirectory = {ps_quote(install_dir)}; "
            "$Shortcut.Description = 'KLIPS - Copy videos, not links'; "
        )
        if os.path.exists(ico_path):
            ps_cmd += f"$Shortcut.IconLocation = {ps_quote(ico_path)}; "
        ps_cmd += "$Shortcut.Save()"
        subprocess.run(["powershell", "-NoProfile", "-Command", ps_cmd], capture_output=True, **_SUBPROCESS_FLAGS)
    elif IS_MAC:
        # Older installs: a link to the binary itself (double-click opened Terminal): now a KLIPS.app
        link_path = os.path.join(desktop_dir(), "KLIPS")
        app_path = os.path.join(desktop_dir(), "KLIPS.app")
        if os.path.islink(link_path):
            try:
                os.remove(link_path)
            except Exception:
                pass
        if not enable:
            if os.path.isfile(os.path.join(app_path, "Contents", "Info.plist")):
                shutil.rmtree(app_path, ignore_errors=True)
            return
        if os.path.exists(helper_path):
            make_mac_launcher(app_path, helper_path)
            make_mac_launcher(os.path.join(install_dir, "KLIPS.app"), helper_path)


def make_mac_launcher(app_path, helper_path):
    """Same as clip_helper.make_mac_launcher: a KLIPS.app that starts the helper (no Dock icon)."""
    try:
        contents = os.path.join(app_path, "Contents")
        macos = os.path.join(contents, "MacOS")
        resources = os.path.join(contents, "Resources")
        os.makedirs(macos, exist_ok=True)
        os.makedirs(resources, exist_ok=True)
        with open(os.path.join(contents, "Info.plist"), "wb") as f:
            plistlib.dump({"CFBundleName": "KLIPS", "CFBundleDisplayName": "KLIPS",
                           "CFBundleIdentifier": "com.klips.open", "CFBundleExecutable": "KLIPS",
                           "CFBundlePackageType": "APPL", "CFBundleIconFile": "KLIPS",
                           "CFBundleShortVersionString": "1.0", "LSUIElement": True}, f)
        script = os.path.join(macos, "KLIPS")
        quoted = helper_path.replace("\\", "\\\\").replace('"', '\\"').replace("$", "\\$").replace("`", "\\`")
        with open(script, "w", encoding="utf-8") as f:
            f.write(f'#!/bin/sh\nexec "{quoted}"\n')
        os.chmod(script, 0o755)
        icons_dir = os.path.join(os.path.dirname(helper_path), "extension", "icons")
        icon = next((p for p in (os.path.join(icons_dir, "icon256.png"), os.path.join(icons_dir, "icon128.png")) if os.path.exists(p)), "")
        icns = os.path.join(resources, "KLIPS.icns")
        stamp = os.path.join(resources, ".icon-sha")
        want_sha = ""
        if icon:
            try:
                with open(icon, "rb") as f:
                    want_sha = hashlib.sha256(f.read()).hexdigest()
            except OSError:
                want_sha = ""
        have_sha = ""
        if os.path.exists(stamp):
            try:
                with open(stamp, encoding="utf-8") as f:
                    have_sha = f.read().strip()
            except OSError:
                pass
        if icon and (not os.path.exists(icns) or (want_sha and have_sha != want_sha)) and shutil.which("sips"):
            res = subprocess.run(["sips", "-s", "format", "icns", icon, "--out", icns], capture_output=True, timeout=20)
            if res.returncode == 0 and os.path.exists(icns):
                if want_sha:
                    with open(stamp, "w", encoding="utf-8") as f:
                        f.write(want_sha)
                try:
                    os.utime(app_path, None)
                except OSError:
                    pass
    except Exception as e:
        print(f"KLIPS.app: {e}")


def register_uninstaller_windows(install_dir, uninstaller_exe):
    if not IS_WINDOWS:
        return
    import winreg
    ico_path = os.path.join(install_dir, "extension", "icons", "icon.ico")
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, UNINSTALL_KEY) as key:
        winreg.SetValueEx(key, "DisplayName", 0, winreg.REG_SZ, "KLIPS — Copy videos, not links")
        winreg.SetValueEx(key, "DisplayVersion", 0, winreg.REG_SZ, APP_VERSION)
        winreg.SetValueEx(key, "Publisher", 0, winreg.REG_SZ, "KLIPS")
        winreg.SetValueEx(key, "InstallLocation", 0, winreg.REG_SZ, install_dir)
        winreg.SetValueEx(key, "UninstallString", 0, winreg.REG_SZ, f'"{uninstaller_exe}" --uninstall')
        winreg.SetValueEx(key, "EstimatedSize", 0, winreg.REG_DWORD, APPROX_SIZE_MB * 1024)
        winreg.SetValueEx(key, "NoModify", 0, winreg.REG_DWORD, 1)
        winreg.SetValueEx(key, "NoRepair", 0, winreg.REG_DWORD, 1)
        if os.path.exists(ico_path):
            winreg.SetValueEx(key, "DisplayIcon", 0, winreg.REG_SZ, ico_path)


def remove_uninstaller_windows():
    if not IS_WINDOWS:
        return
    import winreg
    try:
        winreg.DeleteKey(winreg.HKEY_CURRENT_USER, UNINSTALL_KEY)
    except Exception:
        pass


def write_mac_uninstaller(target_dir):
    """Self-contained bash uninstaller (does not depend on the setup app still existing —
    the old one pointed at the .app inside the mounted DMG, which is gone after ejecting)."""
    script = f"""#!/bin/bash
# KLIPS uninstaller
launchctl bootout "gui/$(id -u)/{LAUNCH_AGENT_LABEL}" 2>/dev/null
rm -f "{LAUNCH_AGENT_PLIST}"
pkill -f KLIPSHelper 2>/dev/null
[ -L "$HOME/Desktop/KLIPS" ] && rm -f "$HOME/Desktop/KLIPS"
grep -q com.klips.open "$HOME/Desktop/KLIPS.app/Contents/Info.plist" 2>/dev/null && rm -rf "$HOME/Desktop/KLIPS.app"
rm -f "{state_file_path()}"
rm -rf "$HOME/Library/Application Support/KLIPS/yt-dlp-update"
rm -rf "{target_dir}"
open "https://klips.click/?uninstalled=1&v={APP_VERSION}"
echo "KLIPS has been removed."
"""
    path = os.path.join(target_dir, "Uninstall KLIPS.command")
    with open(path, "w", encoding="utf-8") as f:
        f.write(script)
    os.chmod(path, 0o755)


def legacy_install_dir():
    """Default folder used before the CLIP → KLIPS rename (≤ v2.1.6), if it still exists."""
    if IS_WINDOWS:
        base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~\\AppData\\Local")
        path = os.path.join(base, "CLIP")
        marker = os.path.join(path, "CLIPHelper.exe")
    else:
        path = os.path.expanduser("~/Applications/CLIP")
        marker = os.path.join(path, "CLIPHelper")
    return path if os.path.exists(marker) else None


def migrate_legacy_install():
    """Remove everything an old 'CLIP'-branded install registered, so it never runs next to KLIPS."""
    if IS_WINDOWS:
        subprocess.run(["taskkill", "/F", "/IM", "CLIPHelper.exe"], capture_output=True, **_SUBPROCESS_FLAGS)
        try:
            import winreg
            try:
                with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_SET_VALUE) as key:  # Run key can be missing on fresh profiles
                    winreg.DeleteValue(key, "CLIP_Companion")
            except OSError:
                pass
            try:
                winreg.DeleteKey(winreg.HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Uninstall\CLIP")
            except OSError:
                pass
        except Exception:
            pass
        old_lnk = os.path.join(desktop_dir(), "CLIP.lnk")
        try:
            if os.path.exists(old_lnk):
                os.remove(old_lnk)
        except Exception:
            pass
        appdata = os.environ.get("APPDATA") or os.path.expanduser("~\\AppData\\Roaming")
        old_state_dir = os.path.join(appdata, "CLIP")
    elif IS_MAC:
        old_label = "com.clip.helper"
        subprocess.run(["launchctl", "bootout", f"gui/{os.getuid()}/{old_label}"], capture_output=True)
        try:
            os.remove(os.path.join(LAUNCH_AGENT_DIR, old_label + ".plist"))
        except Exception:
            pass
        subprocess.run(["pkill", "-f", "CLIPHelper"], capture_output=True)
        old_link = os.path.join(desktop_dir(), "CLIP")
        try:
            if os.path.islink(old_link):
                os.remove(old_link)
        except Exception:
            pass
        old_state_dir = os.path.expanduser("~/Library/Application Support/CLIP")
    else:
        return
    try:
        old_state = os.path.join(old_state_dir, "install.json")
        if os.path.exists(old_state):
            os.remove(old_state)
        if os.path.isdir(old_state_dir) and not os.listdir(old_state_dir):
            os.rmdir(old_state_dir)
    except Exception:
        pass
    old_dir = legacy_install_dir()
    if old_dir and os.path.basename(old_dir) == "CLIP":
        time.sleep(0.3)
        shutil.rmtree(old_dir, ignore_errors=True)


def check_health():
    try:
        req = urllib.request.urlopen(f"http://127.0.0.1:{HELPER_PORT}/health", timeout=1.0)
        data = json.loads(req.read().decode("utf-8"))
        return data.get("service") in ("KLIPS Helper", "CLIP Helper")
    except Exception:
        return False


# ---------------------------------------------------------------------------
# JS API
# ---------------------------------------------------------------------------

class InstallerAPI:
    def __init__(self, window_ref, uninstall_mode=False):
        self._win = window_ref
        self.uninstall_mode = uninstall_mode
        self._installing = False

    def set_window(self, win):
        self._win = win

    def get_init_state(self):
        d_dir = default_install_dir()
        installed_dir = find_installed_dir()
        state = load_install_state()
        return {
            "version": APP_VERSION,
            "isWindows": IS_WINDOWS,
            "isMac": IS_MAC,
            "defaultDir": d_dir,
            "installedDir": installed_dir,
            "installedVersion": state.get("version") if installed_dir else None,
            "alreadyInstalled": bool(installed_dir),
            "legacyInstall": bool(legacy_install_dir()),
            "uninstallMode": self.uninstall_mode,
            "sizeMB": APPROX_SIZE_MB,
            "freeMB": free_space_mb(installed_dir or d_dir),
            "lang": default_extension_language(installed_dir),
        }

    def close_app(self):
        if self._installing:
            return False
        if self._win:
            self._win.destroy()
        return True

    def minimize_app(self):
        if self._win:
            self._win.minimize()

    def browse_folder(self, current_dir):
        if not self._win:
            return None
        start = current_dir if current_dir and os.path.isdir(current_dir) else os.path.expanduser("~")
        res = self._win.create_file_dialog(webview.FOLDER_DIALOG, directory=start)
        if res and len(res) > 0:
            picked = res[0]
            target = normalize_target_dir(picked)
            return {"picked": picked, "target": target, "freeMB": free_space_mb(target)}
        return None

    def open_folder(self, path):
        if path and os.path.exists(path):
            open_path_native(path)
            return True
        return False

    def copy_text(self, text):
        copy_to_clipboard(text or "")
        return True

    def open_store(self):
        try:
            webbrowser.open(STORE_URL)
        except Exception:
            pass
        copy_to_clipboard(STORE_URL)
        return {"url": STORE_URL}

    def open_extensions(self):
        url, name = open_chromium_extensions()
        copy_to_clipboard(url)
        return {"url": url, "browser": name}

    def open_firefox_addon(self):
        """Open the signed KLIPS add-on in Firefox (or a fork): Firefox then asks to install it."""
        def local_xpi():
            """Hand Firefox a local file: opening the GitHub URL directly can fail as "corrupt"
            (cross-site redirect); a local .xpi always gets the normal Add prompt."""
            try:
                local = os.path.join(tempfile.gettempdir(), "KLIPS-Firefox.xpi")
                with urllib.request.urlopen(FIREFOX_XPI_URL, timeout=20) as r, open(local, "wb") as f:
                    shutil.copyfileobj(r, f)
                if zipfile.is_zipfile(local):
                    return local
            except Exception:
                pass
            return FIREFOX_XPI_URL

        exe = None
        if IS_WINDOWS:
            pf = os.environ.get("PROGRAMFILES", r"C:\Program Files")
            pf86 = os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)")
            la = os.environ.get("LOCALAPPDATA", "")
            for p in (os.path.join(pf, r"Mozilla Firefox\firefox.exe"), os.path.join(pf86, r"Mozilla Firefox\firefox.exe"),
                      os.path.join(la, r"Mozilla Firefox\firefox.exe"), os.path.join(pf, r"Zen Browser\zen.exe"),
                      os.path.join(pf, r"LibreWolf\librewolf.exe"), os.path.join(pf, r"Waterfox\waterfox.exe"),
                      os.path.join(pf, r"Floorp\floorp.exe")):
                if os.path.exists(p):
                    exe = p
                    break
            try:
                if exe:
                    subprocess.Popen([exe, local_xpi()])
                    return {"ok": True, "browser": os.path.splitext(os.path.basename(exe))[0].capitalize()}
            except OSError:
                pass
        elif IS_MAC:
            for app in ("Firefox", "Zen", "Zen Browser", "LibreWolf", "Waterfox", "Floorp"):
                if os.path.exists(f"/Applications/{app}.app"):
                    subprocess.Popen(["open", "-a", app, local_xpi()])
                    return {"ok": True, "browser": app}
        # no Firefox-family browser found: the link (not a temp path) is what the user can paste
        copy_to_clipboard(FIREFOX_XPI_URL)
        return {"ok": False, "url": FIREFOX_XPI_URL}

    def recheck_health(self):
        return check_health()

    def reveal_path(self, path):
        """Show `path` SELECTED in Explorer/Finder, so the extension folder can be dragged
        straight onto the browser's extensions page."""
        if not path or not os.path.exists(path):
            return False
        try:
            if IS_WINDOWS:
                subprocess.Popen(f'explorer.exe /select,"{os.path.normpath(path)}"')
            elif IS_MAC:
                subprocess.Popen(["open", "-R", path])
            else:
                open_path_native(os.path.dirname(path))
            return True
        except Exception:
            return False

    def open_try_video(self):
        try:
            webbrowser.open("https://www.tiktok.com/")   # works with the store copy too, unlike YouTube
        except Exception:
            pass
        return True

    def extension_status(self):
        """{'service': bool, 'connected': bool} — 'connected' turns true once the KLIPS extension
        has pinged the local service (see /health?ext=)."""
        try:
            req = urllib.request.urlopen(f"http://127.0.0.1:{HELPER_PORT}/health", timeout=1.0)
            data = json.loads(req.read().decode("utf-8"))
            return {"service": True, "connected": bool(data.get("extension_connected"))}
        except Exception:
            return {"service": False, "connected": False}

    def start_install(self, opts):
        if self._installing:
            return False
        self._installing = True
        threading.Thread(target=self._install_worker, args=(opts,), daemon=True).start()
        return True

    def _emit(self, fn, *args):
        if self._win:
            try:
                self._win.evaluate_js(f"window.{fn}({', '.join(json.dumps(a) for a in args)})")
            except Exception:
                pass

    def _install_worker(self, opts):
        raw_dir = (opts.get("installDir") or "").strip()
        target_dir = normalize_target_dir(raw_dir) if raw_dir and raw_dir != default_install_dir() else default_install_dir()
        autostart = bool(opts.get("autostart", True))
        shortcut = bool(opts.get("shortcut", True))
        reg_uninst = bool(opts.get("registerUninstall", True))
        launch_now = bool(opts.get("launchNow", True))

        ext_dir = os.path.join(target_dir, "extension")
        helper_name = helper_binary_name()
        target_helper = os.path.join(target_dir, helper_name)

        try:
            self._emit("onInstallProgress", 8, "Stopping running KLIPS service…", "Freeing port 48123")
            stop_running_helper()
            if legacy_install_dir():
                self._emit("onInstallProgress", 14, "Replacing previous CLIP install…", "Removing old CLIP service, startup entry and shortcut")
            migrate_legacy_install()
            time.sleep(0.4)

            self._emit("onInstallProgress", 22, "Preparing install folder…", "Destination: " + target_dir)
            os.makedirs(target_dir, exist_ok=True)
            probe = os.path.join(target_dir, ".clip_write_test")
            with open(probe, "w") as f:
                f.write("ok")
            os.remove(probe)

            free = free_space_mb(target_dir)
            if free is not None and free < APPROX_SIZE_MB + 20:
                raise RuntimeError(f"Not enough disk space ({free} MB free, ~{APPROX_SIZE_MB} MB needed).")

            self._emit("onInstallProgress", 40, "Copying browser extension…", "manifest, background, content, popup, icons")
            if os.path.exists(ext_dir):
                shutil.rmtree(ext_dir, ignore_errors=True)
            src_ext = os.path.join(PAYLOAD_DIR, "extension")
            if os.path.exists(src_ext):
                shutil.copytree(src_ext, ext_dir)
            else:
                os.makedirs(ext_dir, exist_ok=True)
                for item in ["manifest.json", "background", "content", "popup", "icons"]:
                    s = os.path.join(BASE_DIR, item)
                    d = os.path.join(ext_dir, item)
                    if os.path.isdir(s):
                        shutil.copytree(s, d)
                    elif os.path.isfile(s):
                        shutil.copy2(s, d)
            if not os.path.exists(os.path.join(ext_dir, "manifest.json")):
                raise RuntimeError("Extension files are missing from this installer package.")
            lang = opts.get("lang") if opts.get("lang") in EXTENSION_LANGUAGES else default_extension_language(None)
            with open(os.path.join(ext_dir, "lang.json"), "w", encoding="utf-8") as f:
                json.dump({"lang": lang}, f)

            self._emit("onInstallProgress", 60, "Installing desktop service…", "Placing " + helper_name)
            src_helper = os.path.join(PAYLOAD_DIR, helper_name)
            if os.path.exists(src_helper):
                last_err = None
                for _ in range(10):  # the old helper can keep the file locked for a moment
                    try:
                        shutil.copy2(src_helper, target_helper)
                        last_err = None
                        break
                    except PermissionError as e:
                        last_err = e
                        stop_running_helper()
                        time.sleep(0.5)
                if last_err:
                    raise RuntimeError("KLIPSHelper is still running and could not be replaced. Quit it from the tray and retry.")
                if IS_MAC:
                    os.chmod(target_helper, 0o755)
                    # Files copied out of a downloaded (quarantined) app can inherit the quarantine
                    # flag; launchd then refuses to start the unsigned helper. Clear it and re-apply
                    # an ad-hoc signature so the binary runs on Apple silicon.
                    subprocess.run(["xattr", "-dr", "com.apple.quarantine", target_dir], capture_output=True)
                    subprocess.run(["codesign", "--force", "--sign", "-", target_helper], capture_output=True)
            elif IS_FROZEN:
                raise RuntimeError("KLIPSHelper is missing from this installer package.")
            else:
                self._emit("onInstallProgress", 62, "Installing desktop service…", "Dev mode: no KLIPSHelper binary in payload (skipped)")

            if IS_FROZEN:
                if IS_WINDOWS:
                    uninst_exe = os.path.join(target_dir, "KLIPS-Uninstaller.exe")
                    same = os.path.exists(uninst_exe) and os.path.samefile(sys.executable, uninst_exe)
                    if not same:
                        shutil.copy2(sys.executable, uninst_exe)
                    if reg_uninst:
                        register_uninstaller_windows(target_dir, uninst_exe)
                    else:
                        remove_uninstaller_windows()
                elif IS_MAC:
                    write_mac_uninstaller(target_dir)

            self._emit("onInstallProgress", 78, "Applying your options…",
                       ("Start with your computer: on" if autostart else "Start with your computer: off") +
                       (" · Desktop shortcut: on" if shortcut else " · Desktop shortcut: off"))
            configure_autostart(target_helper, enable=autostart)
            configure_desktop_shortcut(target_dir, target_helper, enable=shortcut)
            save_install_state(target_dir)

            healthy = False
            if launch_now and os.path.exists(target_helper):
                self._emit("onInstallProgress", 90, "Starting KLIPS service…", f"127.0.0.1:{HELPER_PORT}")
                if IS_WINDOWS:
                    try:
                        subprocess.Popen([target_helper, "--background"], cwd=target_dir, **_SUBPROCESS_FLAGS)
                    except OSError as e:
                        # 4551 = Smart App Control / App Control policy, 1260 = blocked by policy
                        if getattr(e, "winerror", None) in (4551, 1260):
                            raise RuntimeError(
                                "Windows Smart App Control blocked KLIPSHelper.exe because KLIPS isn't code-signed yet. "
                                "Your files are installed. To run it: Windows Security → App & browser control → "
                                "Smart App Control settings → Off, then click Try again."
                            ) from e
                        raise
                elif IS_MAC and not autostart:
                    subprocess.Popen([target_helper, "--background"], cwd=target_dir, start_new_session=True)
                for _ in range(25):
                    if check_health():
                        healthy = True
                        break
                    time.sleep(0.3)

            copy_to_clipboard(ext_dir)
            self._emit("onInstallProgress", 100, "Installation complete", "Extension folder path copied to clipboard")
            time.sleep(0.3)
            self._emit("onInstallDone", ext_dir, healthy, launch_now)
        except Exception as e:
            msg = str(e) or e.__class__.__name__
            if isinstance(e, PermissionError):
                msg = "Permission denied — choose a folder you can write to (e.g. inside your user folder)."
            self._emit("onInstallError", msg)
        finally:
            self._installing = False

    def perform_uninstall(self):
        target_dir = find_installed_dir()
        stop_running_helper()
        try:
            configure_autostart("", enable=False)
        except Exception:
            pass
        try:
            configure_desktop_shortcut(target_dir or "", "", enable=False)
        except Exception:
            pass
        remove_uninstaller_windows()
        remove_install_state()
        migrate_legacy_install()
        # yt-dlp updates the helper downloaded (kept outside custom install folders)
        if IS_WINDOWS:
            upd = os.path.join(os.environ.get("LOCALAPPDATA") or os.path.expanduser("~\\AppData\\Local"), "KLIPS", "yt-dlp-update")
        else:
            upd = os.path.expanduser("~/Library/Application Support/KLIPS/yt-dlp-update")
        shutil.rmtree(upd, ignore_errors=True)

        if target_dir and looks_like_clip_dir(target_dir) and os.path.basename(os.path.normpath(target_dir)).lower() not in ("klips", "clip"):
            # Legacy installs (≤2.1.5) could live directly in a user folder such as Downloads.
            # Never wipe such a folder — remove only the files KLIPS put there.
            for name in [helper_binary_name(), "extension", "KLIPS-Uninstaller.exe", "clip_helper.log", "Uninstall KLIPS.command"]:
                p = os.path.join(target_dir, name)
                try:
                    if os.path.isdir(p):
                        shutil.rmtree(p, ignore_errors=True)
                    elif os.path.exists(p):
                        os.remove(p)
                except Exception:
                    pass
            target_dir = None

        if target_dir and looks_like_clip_dir(target_dir):
            if IS_WINDOWS:
                # The uninstaller may itself live in target_dir and stays locked until this process
                # exits, so delete from a detached cmd after a short delay (with retries).
                cmd = (
                    f'ping 127.0.0.1 -n 4 >nul & rmdir /s /q "{target_dir}" & '
                    f'if exist "{target_dir}" (ping 127.0.0.1 -n 4 >nul & rmdir /s /q "{target_dir}")'
                )
                subprocess.Popen(["cmd", "/c", cmd], **_SUBPROCESS_FLAGS)
            else:
                shutil.rmtree(target_dir, ignore_errors=True)

        try:
            webbrowser.open(f"https://klips.click/?uninstalled=1&v={APP_VERSION}")
        except Exception:
            pass
        return True


# ---------------------------------------------------------------------------
# UI
# ---------------------------------------------------------------------------

INSTALLER_HTML = r"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  :root {
    --bg: #0c0b10;
    --panel: #121018;
    --panel2: #17141f;
    --panel3: #1d1927;
    --border: #262232;
    --border-strong: #342d44;
    --accent: #9c3f82;
    --accent-hover: #b04b94;
    --accent-dark: #3b1046;
    --rose: #e8b8d8;
    --text: #f3f1f6;
    --soft: #a39dac;
    --dim: #6d677a;
    --mint: #36d399;
    --mint-bg: rgba(54, 211, 153, 0.12);
    --amber: #fbbf24;
    --danger: #ef4444;
    --focus: 0 0 0 3px rgba(232, 184, 216, 0.45);
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%; height: 100%;
    background: var(--bg); color: var(--text);
    font-family: "Segoe UI Variable Text", "Segoe UI", -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif;
    font-size: 13px;
    overflow: hidden;
    -webkit-font-smoothing: antialiased;
    user-select: none;
  }
  button { font: inherit; color: inherit; }
  button:focus-visible, [tabindex]:focus-visible { outline: none; box-shadow: var(--focus); }
  .mono { font-family: ui-monospace, "Cascadia Mono", Consolas, Menlo, monospace; }
  .hidden { display: none !important; }

  .window {
    display: flex; flex-direction: column;
    width: 100%; height: 100%;
    border: 1px solid rgba(156, 63, 130, 0.30);
    background:
      radial-gradient(900px 420px at 100% 0%, rgba(156, 63, 130, 0.13), transparent 60%),
      radial-gradient(700px 380px at 0% 100%, rgba(59, 16, 70, 0.22), transparent 60%),
      var(--bg);
  }

  /* ---------- Titlebar (native-feeling per OS) ---------- */
  .titlebar {
    height: 44px; flex-shrink: 0;
    display: flex; align-items: center;
    border-bottom: 1px solid var(--border);
    background: rgba(19, 17, 26, 0.85);
    position: relative;
  }
  .drag { position: absolute; inset: 0; }
  .title {
    position: relative; z-index: 1; pointer-events: none;
    display: flex; align-items: center; gap: 9px;
    font-size: 12.5px; font-weight: 600; color: var(--text);
  }
  .logo {
    width: 22px; height: 22px; border-radius: 7px;
    background: linear-gradient(135deg, var(--accent-dark), var(--accent));
    display: flex; align-items: center; justify-content: center;
    box-shadow: 0 2px 8px rgba(156, 63, 130, 0.35);
  }
  .ver { font-size: 10.5px; color: var(--rose); font-weight: 600; background: rgba(156,63,130,.14); border: 1px solid rgba(156,63,130,.28); padding: 1px 8px; border-radius: 999px; }

  /* Windows: title left, controls right */
  .os-win .titlebar { padding-left: 16px; }
  .os-win .wincontrols { margin-left: auto; display: flex; height: 100%; position: relative; z-index: 2; }
  .wbtn { width: 46px; height: 100%; border: none; background: transparent; display: flex; align-items: center; justify-content: center; cursor: pointer; color: var(--soft); }
  .wbtn:hover { background: rgba(255,255,255,.07); color: var(--text); }
  .wbtn.close:hover { background: #c42b1c; color: #fff; }
  .wbtn:disabled { opacity: .35; cursor: default; background: transparent; }
  /* macOS: traffic lights left, title centred */
  .os-mac .titlebar { justify-content: center; }
  .traffic { position: absolute; left: 14px; top: 0; bottom: 0; display: flex; align-items: center; gap: 8px; z-index: 2; }
  .dot { width: 12px; height: 12px; border-radius: 50%; border: none; cursor: pointer; display: flex; align-items: center; justify-content: center; padding: 0; }
  .dot svg { opacity: 0; transition: opacity .12s; }
  .traffic:hover .dot svg { opacity: 1; }
  .dot.red { background: #ff5f57; } .dot.yellow { background: #febc2e; } .dot.gray { background: #3a3446; cursor: default; }
  .os-win .traffic, .os-mac .wincontrols { display: none; }

  /* ---------- Layout ---------- */
  .main { flex: 1; min-height: 0; display: flex; }
  .sidebar {
    width: 196px; flex-shrink: 0;
    padding: 22px 18px 18px 22px;
    border-right: 1px solid var(--border);
    display: flex; flex-direction: column; gap: 6px;
    background: rgba(18, 16, 24, 0.55);
  }
  .steps { list-style: none; display: flex; flex-direction: column; gap: 4px; }
  .step {
    display: flex; align-items: center; gap: 10px;
    padding: 8px 10px; border-radius: 9px;
    color: var(--dim); font-weight: 500;
  }
  .num {
    width: 22px; height: 22px; border-radius: 50%;
    border: 1.5px solid #3a3446; color: var(--dim);
    display: flex; align-items: center; justify-content: center;
    font-size: 11px; font-weight: 700; flex-shrink: 0;
  }
  .step.active { background: rgba(156, 63, 130, 0.14); color: var(--text); font-weight: 600; }
  .step.active .num { border-color: var(--accent); background: var(--accent); color: #fff; box-shadow: 0 0 12px rgba(156,63,130,.55); }
  .step.done { color: var(--soft); }
  .step.done .num { border-color: var(--mint); background: var(--mint); color: #062b1d; }
  .sidebar-foot { margin-top: auto; display: flex; flex-direction: column; gap: 8px; font-size: 11.5px; color: var(--dim); }
  .link { background: none; border: none; cursor: pointer; text-align: left; padding: 2px 0; color: var(--soft); font-size: 11.5px; }
  .link:hover { color: var(--text); text-decoration: underline; }
  .link.danger { color: #f87171; }

  .content { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .page { flex: 1; min-height: 0; overflow-y: auto; padding: 24px 28px 8px; }
  .page::-webkit-scrollbar { width: 8px; } .page::-webkit-scrollbar-thumb { background: #2a2536; border-radius: 8px; }
  h1 { font-size: 19px; font-weight: 700; letter-spacing: -0.015em; margin-bottom: 6px; }
  .lead { color: var(--soft); line-height: 1.55; margin-bottom: 18px; max-width: 560px; }

  .card { background: var(--panel); border: 1px solid var(--border); border-radius: 12px; }
  .features { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 14px; }
  .feature { padding: 13px 14px; display: flex; gap: 11px; align-items: flex-start; }
  .ficon { width: 30px; height: 30px; border-radius: 9px; flex-shrink: 0; background: rgba(156,63,130,.16); color: var(--rose); display: flex; align-items: center; justify-content: center; }
  .ftitle { font-weight: 600; margin-bottom: 2px; }
  .fdesc { color: var(--soft); font-size: 12px; line-height: 1.45; }
  .notice { display: flex; gap: 10px; align-items: flex-start; padding: 11px 13px; border-radius: 10px; font-size: 12px; line-height: 1.5; background: rgba(156,63,130,.10); border: 1px solid rgba(156,63,130,.28); color: var(--rose); }
  .notice.warn { background: rgba(251,191,36,.09); border-color: rgba(251,191,36,.3); color: #fcd34d; }
  .notice.err { background: rgba(239,68,68,.10); border-color: rgba(239,68,68,.35); color: #fca5a5; user-select: text; }
  .meta { margin-top: 14px; color: var(--dim); font-size: 11.5px; }

  /* Destination */
  .choices { display: flex; flex-direction: column; gap: 10px; }
  .choice {
    display: flex; align-items: center; gap: 14px; width: 100%;
    padding: 14px 16px; text-align: left; cursor: pointer;
    background: var(--panel); border: 1px solid var(--border); border-radius: 12px;
    transition: border-color .15s, background .15s;
  }
  .choice:hover { border-color: var(--border-strong); background: var(--panel2); }
  .choice.selected { border-color: var(--accent); background: linear-gradient(135deg, rgba(59,16,70,.55), rgba(156,63,130,.25)); }
  .radio { width: 18px; height: 18px; border-radius: 50%; border: 2px solid #4a4258; flex-shrink: 0; position: relative; }
  .choice.selected .radio { border-color: var(--rose); }
  .choice.selected .radio::after { content: ""; position: absolute; inset: 3px; border-radius: 50%; background: var(--rose); }
  .ctitle { font-weight: 600; font-size: 13.5px; }
  .csub { color: var(--soft); font-size: 11.5px; margin-top: 3px; word-break: break-all; }
  .badge { margin-left: auto; font-size: 10.5px; font-weight: 700; color: var(--mint); background: var(--mint-bg); padding: 3px 8px; border-radius: 999px; flex-shrink: 0; }
  .summary { margin-top: 14px; padding: 12px 14px; display: grid; grid-template-columns: auto 1fr; gap: 6px 14px; font-size: 12px; }
  .summary dt { color: var(--dim); } .summary dd { color: var(--text); word-break: break-all; user-select: text; }

  /* Options */
  .opt { display: flex; align-items: center; gap: 14px; padding: 14px 16px; border-bottom: 1px solid var(--border); cursor: pointer; }
  .opt:last-child { border-bottom: none; }
  .opt-text { flex: 1; min-width: 0; }
  .otitle { font-weight: 600; font-size: 13.5px; }
  .odesc { color: var(--soft); font-size: 12px; margin-top: 3px; line-height: 1.45; }
  .switch { width: 40px; height: 22px; border-radius: 999px; border: 1px solid var(--border-strong); background: #262132; position: relative; flex-shrink: 0; cursor: pointer; transition: background .18s; }
  .switch::after { content: ""; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: #fff; transition: transform .18s; }
  .switch[aria-checked="true"] { background: var(--accent); border-color: var(--accent); }
  .switch[aria-checked="true"]::after { transform: translateX(18px); }

  /* Progress */
  .prog-head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 10px; }
  .prog-title { font-size: 14px; font-weight: 600; }
  .prog-pct { color: var(--rose); font-weight: 700; font-variant-numeric: tabular-nums; }
  .track { height: 8px; border-radius: 999px; background: var(--panel2); border: 1px solid var(--border); overflow: hidden; margin-bottom: 14px; }
  .fill { height: 100%; width: 0%; background: linear-gradient(90deg, var(--accent-dark), var(--accent), var(--rose)); transition: width .3s ease; }
  .log { height: 190px; overflow-y: auto; padding: 12px 14px; font-size: 11.5px; color: var(--soft); line-height: 1.7; background: var(--bg); user-select: text; }
  .log .ok { color: var(--mint); }

  /* Finish */
  .done-head { display: flex; align-items: center; gap: 12px; margin-bottom: 16px; }
  .done-icon { width: 38px; height: 38px; border-radius: 50%; background: var(--mint-bg); border: 1px solid rgba(54,211,153,.35); color: var(--mint); display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .pill { margin-left: auto; font-size: 11px; font-weight: 600; padding: 4px 10px; border-radius: 999px; background: var(--mint-bg); color: var(--mint); white-space: nowrap; display: inline-flex; align-items: center; gap: 6px; }
  .pill.warn { background: rgba(251,191,36,.12); color: var(--amber); }
  .pill .pdot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
  .guide { display: flex; flex-direction: column; gap: 10px; }
  .gstep { display: flex; gap: 12px; padding: 13px 14px; align-items: flex-start; }
  .gnum { width: 24px; height: 24px; border-radius: 50%; background: rgba(156,63,130,.2); color: var(--rose); font-weight: 700; font-size: 12px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .gbody { flex: 1; min-width: 0; }
  .gtitle { font-weight: 600; margin-bottom: 3px; }
  .gdesc { color: var(--soft); font-size: 12px; line-height: 1.5; }
  .gdesc b { color: var(--text); font-weight: 600; }
  .gactions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .path { margin-top: 8px; padding: 8px 10px; border-radius: 8px; background: var(--bg); border: 1px solid var(--border); color: var(--rose); font-size: 11.5px; word-break: break-all; user-select: text; }
  .hint { min-height: 16px; margin-top: 8px; font-size: 11.5px; color: var(--mint); }
  .hint:empty { display: none; }
  .live { display: flex; align-items: center; gap: 10px; padding: 10px 12px; margin-bottom: 12px; border-radius: 12px; background: rgba(156,63,130,.10); border: 1px solid rgba(156,63,130,.28); color: var(--rose); font-size: 12.5px; font-weight: 600; }
  .live #ext-live-text { flex: 1; }
  .live.ok { background: var(--mint-bg); border-color: rgba(54,211,153,.35); color: var(--mint); }
  .spin.dark { border-color: rgba(232,184,216,.25); border-top-color: var(--rose); flex-shrink: 0; }
  .gstep.done { opacity: .55; }
  .full-way { margin-top: 10px; }
  .full-way > summary { cursor: pointer; font-size: 12.5px; color: var(--dim); padding: 6px 2px; }
  .full-way[open] > summary { margin-bottom: 8px; }
  .gstep.done .gnum { background: var(--mint-bg); color: var(--mint); }
  .kbd { font: 600 11px ui-monospace, Consolas, monospace; padding: 1px 6px; border-radius: 5px; background: rgba(255,255,255,.08); border: 1px solid var(--border-strong); color: var(--text); }

  /* ---------- Footer (buttons in standard wizard positions) ---------- */
  .footer {
    flex-shrink: 0; display: flex; align-items: center; gap: 10px;
    padding: 14px 28px 16px; border-top: 1px solid var(--border);
    background: rgba(18, 16, 24, 0.6);
  }
  .footer .spacer { flex: 1; }
  .btn {
    height: 34px; min-width: 92px; padding: 0 18px; border-radius: 9px;
    font-size: 12.5px; font-weight: 600; cursor: pointer;
    border: 1px solid var(--border-strong); background: var(--panel2); color: var(--text);
    display: inline-flex; align-items: center; justify-content: center; gap: 7px;
    transition: background .15s, border-color .15s, box-shadow .15s;
  }
  .btn:hover:not(:disabled) { background: var(--panel3); border-color: #463d59; }
  .btn:disabled { opacity: .4; cursor: default; }
  .btn.primary { background: linear-gradient(135deg, #5b186a, var(--accent)); border-color: rgba(232,184,216,.25); color: #fff; box-shadow: 0 4px 14px rgba(156,63,130,.32); }
  .btn.primary:hover:not(:disabled) { background: linear-gradient(135deg, #6d1f7e, var(--accent-hover)); }
  .btn.ghost { background: transparent; border-color: transparent; color: var(--soft); min-width: 0; padding: 0 10px; }
  .btn.ghost:hover:not(:disabled) { background: rgba(255,255,255,.05); color: var(--text); border-color: transparent; }
  .btn.danger { background: #b91c1c; border-color: #dc2626; color: #fff; }
  .btn.danger:hover:not(:disabled) { background: #dc2626; }
  .btn.sm { height: 30px; min-width: 0; padding: 0 12px; font-size: 12px; border-radius: 8px; }
  .spin { width: 14px; height: 14px; border: 2px solid rgba(255,255,255,.25); border-top-color: #fff; border-radius: 50%; animation: spin .7s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }

  /* Uninstall view */
  .uview { flex: 1; display: flex; flex-direction: column; }
  .uview .page { padding-top: 26px; }
  .ulist { margin: 4px 0 0 18px; color: var(--soft); line-height: 1.8; font-size: 12.5px; }

  /* Small windows (e.g. 1366×768 at 150% scaling) */
  @media (max-width: 700px) {
    .sidebar { width: 64px; padding: 18px 10px; }
    .step span.label, .sidebar-foot { display: none; }
    .step { justify-content: center; padding: 8px 0; }
    .features { grid-template-columns: 1fr; }
    .page { padding: 18px 18px 8px; }
    .footer { padding: 12px 18px 14px; }
  }
  @media (max-height: 540px) {
    .log { height: 120px; }
    .features .feature:nth-child(n+3) { display: none; }
  }
</style>
</head>
<body>
<div class="window" id="win">
  <div class="titlebar">
    <div class="drag pywebview-drag-region"></div>
    <div class="traffic">
      <button class="dot red" id="mac-close" title="Close" aria-label="Close">
        <svg width="8" height="8" viewBox="0 0 12 12" fill="none" stroke="#4d0000" stroke-width="2.1" stroke-linecap="round"><line x1="3" y1="3" x2="9" y2="9"/><line x1="9" y1="3" x2="3" y2="9"/></svg>
      </button>
      <button class="dot yellow" id="mac-min" title="Minimize" aria-label="Minimize">
        <svg width="8" height="8" viewBox="0 0 12 12" fill="none" stroke="#784100" stroke-width="2.1" stroke-linecap="round"><line x1="2.5" y1="6" x2="9.5" y2="6"/></svg>
      </button>
      <span class="dot gray" aria-hidden="true"></span>
    </div>
    <div class="title">
      <div class="logo"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/></svg></div>
      <span id="win-title">KLIPS Setup</span>
      <span class="ver" id="ver-badge">v</span>
    </div>
    <div class="wincontrols">
      <button class="wbtn" id="win-min" title="Minimize" aria-label="Minimize"><svg width="10" height="10" viewBox="0 0 10 10"><line x1="0" y1="5" x2="10" y2="5" stroke="currentColor" stroke-width="1"/></svg></button>
      <button class="wbtn close" id="win-close" title="Close" aria-label="Close"><svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" stroke-width="1.1"><line x1="0" y1="0" x2="10" y2="10"/><line x1="10" y1="0" x2="0" y2="10"/></svg></button>
    </div>
  </div>

  <!-- ============ INSTALL WIZARD ============ -->
  <div class="main" id="installer-view">
    <aside class="sidebar">
      <ol class="steps" id="steps">
        <li class="step" data-step="1"><span class="num">1</span><span class="label">Welcome</span></li>
        <li class="step" data-step="2"><span class="num">2</span><span class="label">Location</span></li>
        <li class="step" data-step="3"><span class="num">3</span><span class="label">Options</span></li>
        <li class="step" data-step="4"><span class="num">4</span><span class="label">Install</span></li>
        <li class="step" data-step="5"><span class="num">5</span><span class="label">Browser setup</span></li>
      </ol>
      <div class="sidebar-foot">
        <span>Free &amp; open source</span>
        <button class="link danger hidden" id="uninstall-link">Uninstall KLIPS…</button>
      </div>
    </aside>

    <section class="content">
      <!-- Step 1 -->
      <div class="page" id="step-1">
        <h1 id="welcome-title">Welcome to KLIPS</h1>
        <p class="lead">KLIPS copies YouTube Shorts, TikTok, Instagram Reels and X videos straight to your clipboard as real files — paste them into Discord, WhatsApp or Telegram with <b id="paste-key">Ctrl+V</b>.</p>
        <div class="features">
          <div class="card feature"><div class="ficon"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8M12 18v3"/></svg></div><div><div class="ftitle">Desktop service</div><div class="fdesc">Downloads &amp; converts clips in the background.</div></div></div>
          <div class="card feature"><div class="ficon"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/></svg></div><div><div class="ftitle">Browser extension</div><div class="fdesc">Adds the KLIPS button next to every video.</div></div></div>
          <div class="card feature"><div class="ficon"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v6M12 22v-6M4.9 4.9l4.2 4.2M19.1 19.1l-4.2-4.2M2 12h6M22 12h-6"/></svg></div><div><div class="ftitle">Starts automatically</div><div class="fdesc">Ready whenever you log in. Optional.</div></div></div>
          <div class="card feature"><div class="ficon"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg></div><div><div class="ftitle">No extra installs</div><div class="fdesc">No Python, FFmpeg or admin rights needed.</div></div></div>
        </div>
        <div class="notice hidden" id="update-notice"></div>
        <div class="meta" id="space-meta"></div>
      </div>

      <!-- Step 2 -->
      <div class="page hidden" id="step-2">
        <h1>Where should KLIPS be installed?</h1>
        <p class="lead">The default location needs no administrator rights. A custom location always gets its own <b>KLIPS</b> folder.</p>
        <div class="choices" role="radiogroup" aria-label="Install location">
          <button class="choice selected" id="dest-default" role="radio" aria-checked="true">
            <span class="radio"></span>
            <span><div class="ctitle">Just for me</div><div class="csub mono" id="dest-default-path"></div></span>
            <span class="badge">Recommended</span>
          </button>
          <button class="choice" id="dest-custom" role="radio" aria-checked="false">
            <span class="radio"></span>
            <span><div class="ctitle">Choose a folder…</div><div class="csub" id="dest-custom-path">Pick another location</div></span>
          </button>
        </div>
        <dl class="card summary">
          <dt>Install to</dt><dd class="mono" id="sum-dir"></dd>
          <dt>Space</dt><dd id="sum-space"></dd>
        </dl>
      </div>

      <!-- Step 3 -->
      <div class="page hidden" id="step-3">
        <h1>Options</h1>
        <p class="lead">You can change these later from the KLIPS tray menu or by running setup again.</p>
        <div class="card">
          <div class="opt" data-switch="sw-autostart">
            <div class="opt-text"><div class="otitle">Start KLIPS when I sign in</div><div class="odesc">Keeps the clip service ready in the background. Recommended — otherwise you must open KLIPS before clipping.</div></div>
            <button class="switch" id="sw-autostart" role="switch" aria-checked="true" aria-label="Start KLIPS when I sign in"></button>
          </div>
          <div class="opt" data-switch="sw-shortcut">
            <div class="opt-text"><div class="otitle">Desktop shortcut</div><div class="odesc">Quickly restart the service if you closed it.</div></div>
            <button class="switch" id="sw-shortcut" role="switch" aria-checked="true" aria-label="Desktop shortcut"></button>
          </div>
          <div class="opt" data-switch="sw-reg" id="row-reg">
            <div class="opt-text"><div class="otitle">Show in Windows “Installed apps”</div><div class="odesc">Lets you uninstall KLIPS from Settings › Apps.</div></div>
            <button class="switch" id="sw-reg" role="switch" aria-checked="true" aria-label="Show in installed apps"></button>
          </div>
          <div class="opt" data-switch="sw-launch">
            <div class="opt-text"><div class="otitle">Start KLIPS now</div><div class="odesc">Launch the service as soon as installation finishes.</div></div>
            <button class="switch" id="sw-launch" role="switch" aria-checked="true" aria-label="Start KLIPS now"></button>
          </div>
          <div class="opt">
            <div class="opt-text"><div class="otitle">Extension language</div><div class="odesc">You can switch it later in the extension popup.</div></div>
            <select class="btn sm" id="lang-select" aria-label="Extension language" style="padding-right:12px;">
              <option value="en">English</option>
              <option value="tr">Türkçe</option>
              <option value="es">Español</option>
              <option value="it">Italiano</option>
              <option value="fr">Français</option>
              <option value="de">Deutsch</option>
            </select>
          </div>
        </div>
      </div>

      <!-- Step 4 -->
      <div class="page hidden" id="step-4">
        <h1 id="install-title">Installing KLIPS…</h1>
        <p class="lead">This usually takes a few seconds.</p>
        <div class="prog-head"><span class="prog-title" id="prog-status">Preparing…</span><span class="prog-pct" id="prog-pct">0%</span></div>
        <div class="track" role="progressbar" aria-valuemin="0" aria-valuemax="100" id="prog-bar"><div class="fill" id="prog-fill"></div></div>
        <div class="card log mono" id="log-box" aria-live="polite"></div>
        <div class="notice err hidden" id="install-error" style="margin-top:12px;"></div>
      </div>

      <!-- Step 5 -->
      <div class="page hidden" id="step-5">
        <div class="done-head">
          <div class="done-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg></div>
          <div><h1 style="margin:0;">KLIPS is installed</h1><div class="gdesc">Last step: add the browser extension — about 10 seconds.</div></div>
          <span class="pill" id="health-pill"><span class="pdot"></span><span id="health-text">Service running</span></span>
        </div>
        <div class="live" id="ext-live" role="status" aria-live="polite">
          <span class="spin dark" id="ext-live-spin"></span>
          <span id="ext-live-text">Waiting for the extension… this turns green as soon as it’s added.</span>
          <button class="btn primary sm hidden" id="try-btn">Try it on a video</button>
        </div>
        <div class="card gstep" id="store-step">
          <span class="gnum">1</span>
          <div class="gbody">
            <div class="gtitle">Add KLIPS from the Chrome Web Store</div>
            <div class="gdesc">Chrome, Edge, Brave, Vivaldi or Arc: click <b>Add to Chrome</b> there (in Edge, first <b>Allow extensions from other stores</b>). It updates itself. It doesn’t work on YouTube.</div>
            <div class="gactions"><button class="btn primary sm" id="store-btn">Open Chrome Web Store</button></div>
            <div class="hint" id="store-hint"></div>
          </div>
        </div>
        <details class="full-way" id="full-way">
        <summary>Want YouTube too, or using Opera? Add the full version in Developer mode</summary>
        <div class="guide" id="ext-guide">
          <div class="card gstep" data-gstep="1">
            <span class="gnum">1</span>
            <div class="gbody">
              <div class="gtitle">Open the extensions page</div>
              <div class="gdesc">Chrome, Brave, Edge, Opera, Vivaldi or Arc.</div>
              <div class="gactions"><button class="btn primary sm" id="open-ext-btn">Open extensions page</button></div>
              <div class="hint" id="ext-hint"></div>
            </div>
          </div>
          <div class="card gstep" data-gstep="2">
            <span class="gnum">2</span>
            <div class="gbody">
              <div class="gtitle">Turn on <b>Developer mode</b></div>
              <div class="gdesc">The switch in the top-right corner (in Edge: left sidebar).</div>
            </div>
          </div>
          <div class="card gstep" data-gstep="3">
            <span class="gnum">3</span>
            <div class="gbody">
              <div class="gtitle">Drag the <b>extension</b> folder onto that page</div>
              <div class="gdesc">“Show folder” opens it already selected — just drag it into the browser window and drop.
                <span id="reload-hint">Added KLIPS before? Press <b>Reload</b> (↻) on its card instead.</span></div>
              <div class="gactions">
                <button class="btn primary sm" id="open-folder-btn">Show folder</button>
                <button class="btn sm" id="copy-btn">Copy path</button>
              </div>
              <div class="gdesc" style="margin-top:8px;">Prefer the dialog? <b>Load unpacked</b> → paste the path (<span class="kbd" id="paste-path-key">Ctrl+V</span>):</div>
              <div class="path mono" id="ext-path-box"></div>
            </div>
          </div>
        </div>
        </details>
        <div class="card gstep" style="margin-top:10px;">
          <span class="gnum">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>
          </span>
          <div class="gbody">
            <div class="gtitle">Using Firefox?</div>
            <div class="gdesc">Skip the steps above — Firefox, Zen, LibreWolf and Waterfox install KLIPS in one click.</div>
            <div class="gactions"><button class="btn sm" id="ff-btn">Install for Firefox</button></div>
            <div class="hint" id="ff-hint"></div>
          </div>
        </div>
      </div>

      <div class="footer">
        <button class="btn ghost" id="btn-cancel">Cancel</button>
        <span class="spacer"></span>
        <button class="btn" id="btn-back">Back</button>
        <button class="btn primary" id="btn-next">Continue</button>
      </div>
    </section>
  </div>

  <!-- ============ UNINSTALL ============ -->
  <div class="main hidden" id="uninstall-view">
    <section class="content uview">
      <div class="page">
        <h1>Uninstall KLIPS?</h1>
        <p class="lead" style="margin-bottom:10px;">This will:</p>
        <ul class="ulist">
          <li>stop the KLIPS background service</li>
          <li>remove it from startup and delete the desktop shortcut</li>
          <li>delete the install folder <span class="mono" id="uninst-dir"></span></li>
        </ul>
        <div class="notice" style="margin-top:16px;">Also remove the extension from your browser’s extensions page (Remove on the KLIPS card).</div>
        <div class="notice err hidden" id="uninst-error" style="margin-top:10px;"></div>
      </div>
      <div class="footer">
        <span class="spacer"></span>
        <button class="btn" id="uninst-cancel">Cancel</button>
        <button class="btn danger" id="uninst-confirm">Uninstall</button>
      </div>
    </section>
  </div>
</div>

<script>
  const $ = (id) => document.getElementById(id);
  const state = {
    step: 1, defaultDir: "", installDir: "", destChoice: "default",
    extDir: "", isMac: false, isWindows: true, sizeMB: 75, freeMB: null,
    installing: false, failed: false,
  };
  const api = () => window.pywebview && window.pywebview.api;

  function fmtMB(mb) { return mb == null ? "unknown" : (mb >= 1024 ? (mb / 1024).toFixed(1) + " GB" : mb + " MB"); }

  window.addEventListener("pywebviewready", async () => {
    const info = await api().get_init_state();
    state.defaultDir = info.defaultDir;
    state.installDir = info.installedDir || info.defaultDir;
    state.isMac = info.isMac; state.isWindows = info.isWindows;
    state.sizeMB = info.sizeMB; state.freeMB = info.freeMB;
    document.body.classList.add(info.isMac ? "os-mac" : "os-win");
    $("ver-badge").textContent = "v" + info.version;
    $("paste-key").textContent = info.isMac ? "⌘V" : "Ctrl+V";
    $("dest-default-path").textContent = info.defaultDir;
    if (!info.isWindows) $("row-reg").classList.add("hidden");
    state.lang = info.lang || "en";
    $("lang-select").value = state.lang;
    $("lang-select").addEventListener("change", (e) => { state.lang = e.target.value; });
    if (info.installedDir && info.installedDir !== info.defaultDir) {
      state.destChoice = "custom";
      $("dest-custom-path").textContent = info.installedDir;
    }
    if (info.alreadyInstalled) {
      $("uninstall-link").classList.remove("hidden");
      $("welcome-title").textContent = "Update KLIPS";
      $("full-way").open = true;   // an earlier install most likely loaded the folder: it only needs Reload
      const n = $("update-notice");
      n.textContent = "KLIPS " + (info.installedVersion ? "v" + info.installedVersion + " " : "") +
        "is already installed in " + info.installedDir + ". Continuing will update it to v" + info.version + " and keep your settings.";
      n.classList.remove("hidden");
    } else if (info.legacyInstall) {
      $("full-way").open = true;
      $("reload-hint").innerHTML = "Had the old <b>CLIP</b> extension? Click <b>Remove</b> on its card first — its folder was replaced — then load this folder.";
      const n = $("update-notice");
      n.textContent = "An older version of this app (named CLIP) was found. Installing KLIPS v" + info.version + " replaces it automatically.";
      n.classList.remove("hidden");
    }
    $("space-meta").textContent = "Requires about " + info.sizeMB + " MB · " + fmtMB(info.freeMB) + " free";
    $("uninst-dir").textContent = info.installedDir || info.defaultDir;
    renderDest();
    if (info.uninstallMode) showUninstall(); else setStep(1);
  });

  /* ---------- window controls ---------- */
  function requestClose() {
    if (state.installing) return;
    api().close_app();
  }
  $("win-close").onclick = requestClose; $("mac-close").onclick = requestClose;
  $("win-min").onclick = () => api().minimize_app(); $("mac-min").onclick = () => api().minimize_app();

  /* ---------- step 2: destination ---------- */
  function renderDest() {
    const isDefault = state.destChoice === "default";
    $("dest-default").classList.toggle("selected", isDefault);
    $("dest-default").setAttribute("aria-checked", String(isDefault));
    $("dest-custom").classList.toggle("selected", !isDefault);
    $("dest-custom").setAttribute("aria-checked", String(!isDefault));
    $("sum-dir").textContent = state.installDir;
    const low = state.freeMB != null && state.freeMB < state.sizeMB + 20;
    $("sum-space").textContent = "~" + state.sizeMB + " MB needed · " + fmtMB(state.freeMB) + " free" + (low ? " — not enough space" : "");
    $("sum-space").style.color = low ? "#fca5a5" : "";
  }
  $("dest-default").onclick = () => {
    state.destChoice = "default"; state.installDir = state.defaultDir; renderDest();
  };
  $("dest-custom").onclick = async () => {
    const res = await api().browse_folder(state.destChoice === "custom" ? state.installDir : "");
    if (!res) return;
    state.destChoice = "custom"; state.installDir = res.target; state.freeMB = res.freeMB;
    $("dest-custom-path").textContent = res.target;
    renderDest();
  };

  /* ---------- step 3: switches ---------- */
  document.querySelectorAll(".opt").forEach((row) => {
    const sw = $(row.dataset.switch);
    if (!sw) return;   // the language row has a menu, not a switch (a throw here left Continue dead)
    const toggle = () => sw.setAttribute("aria-checked", String(sw.getAttribute("aria-checked") !== "true"));
    row.addEventListener("click", (e) => { if (e.target !== sw) toggle(); });
    sw.addEventListener("click", (e) => { e.stopPropagation(); toggle(); });
  });
  const isOn = (id) => $(id).getAttribute("aria-checked") === "true";

  /* ---------- navigation ---------- */
  function setStep(n) {
    state.step = n;
    document.querySelectorAll(".step").forEach((el) => {
      const s = Number(el.dataset.step);
      el.classList.toggle("active", s === n);
      el.classList.toggle("done", s < n);
      el.querySelector(".num").textContent = s < n ? "✓" : String(s);
    });
    for (let i = 1; i <= 5; i++) $("step-" + i).classList.toggle("hidden", i !== n);

    const back = $("btn-back"), next = $("btn-next"), cancel = $("btn-cancel");
    back.classList.toggle("hidden", n === 1 || n >= 4);
    cancel.classList.toggle("hidden", n === 5 || (n === 4 && !state.failed));
    cancel.textContent = (n === 4 && state.failed) ? "Back" : "Cancel";
    next.disabled = (n === 4 && !state.failed);
    next.innerHTML = { 1: "Continue", 2: "Continue", 3: "Install", 4: state.failed ? "Try again" : "Installing…", 5: "Finish" }[n];
    if (n === 4 && !state.failed) next.innerHTML = '<span class="spin"></span>Installing…';
    $("win-close").disabled = state.installing;
    if (n !== 4) setTimeout(() => next.focus(), 0);
  }

  function startInstall() {
    state.failed = false; state.installing = true;
    $("log-box").innerHTML = ""; $("install-error").classList.add("hidden");
    $("install-title").textContent = "Installing KLIPS…";
    setProgress(0, "Preparing…");
    setStep(4);
    api().start_install({
      installDir: state.installDir,
      autostart: isOn("sw-autostart"),
      shortcut: isOn("sw-shortcut"),
      registerUninstall: isOn("sw-reg"),
      launchNow: isOn("sw-launch"),
      lang: state.lang,
    });
  }

  $("btn-back").onclick = () => { if (state.step > 1 && state.step < 4) setStep(state.step - 1); };
  $("btn-next").onclick = () => {
    if (state.step < 3) setStep(state.step + 1);
    else if (state.step === 3 || (state.step === 4 && state.failed)) startInstall();
    else if (state.step === 5) api().close_app();
  };
  $("btn-cancel").onclick = () => {
    if (state.step === 4 && state.failed) { state.failed = false; setStep(3); return; }
    requestClose();
  };

  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !$("installer-view").classList.contains("hidden")) {
      const tag = (document.activeElement && document.activeElement.tagName) || "";
      if (tag === "BUTTON" && document.activeElement !== $("btn-next")) return; // let focused buttons act
      if (!$("btn-next").disabled) { e.preventDefault(); $("btn-next").click(); }
    } else if (e.key === "Escape" && state.step < 4 && !$("installer-view").classList.contains("hidden")) {
      if (state.step > 1) setStep(state.step - 1);
    }
  });

  /* ---------- install callbacks (called from Python) ---------- */
  function setProgress(pct, title) {
    $("prog-status").textContent = title;
    $("prog-pct").textContent = pct + "%";
    $("prog-fill").style.width = pct + "%";
    $("prog-bar").setAttribute("aria-valuenow", String(pct));
  }
  window.onInstallProgress = function (pct, title, line) {
    setProgress(pct, title);
    if (line) {
      const box = $("log-box"), row = document.createElement("div");
      row.textContent = "› " + line;
      if (pct >= 100) row.className = "ok";
      box.appendChild(row); box.scrollTop = box.scrollHeight;
    }
  };
  window.onInstallDone = function (extDir, healthy, launched) {
    state.installing = false;
    state.extDir = extDir;
    $("ext-path-box").textContent = extDir;
    setHealth(healthy, launched);
    $("uninstall-link").classList.remove("hidden");
    setStep(5);
    if (!healthy && launched) pollHealth(8);
    startExtensionWatch();
  };
  window.onInstallError = function (msg) {
    state.installing = false; state.failed = true;
    $("install-title").textContent = "Installation failed";
    const box = $("install-error");
    box.textContent = msg;
    box.classList.remove("hidden");
    setStep(4);
  };

  function setHealth(healthy, launched) {
    const pill = $("health-pill");
    pill.classList.toggle("warn", !healthy);
    $("health-text").textContent = healthy ? "Service running" : (launched ? "Service starting…" : "Service not started");
  }
  async function pollHealth(tries) {
    for (let i = 0; i < tries; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      if (await api().recheck_health()) { setHealth(true, true); return; }
    }
    $("health-text").textContent = "Service not responding";
  }

  /* ---------- finish page actions ---------- */
  $("ff-btn").onclick = async () => {
    const res = await api().open_firefox_addon();
    $("ff-hint").textContent = res.ok
      ? "Opened " + res.browser + " — click “Add” when it asks to install KLIPS."
      : "Firefox not found automatically — open Firefox and paste the link (copied): " + res.url;
  };
  $("store-btn").onclick = async () => {
    const res = await api().open_store();
    $("store-hint").textContent = "Didn’t open? Paste the link (copied) into your browser: " + res.url;
  };
  $("open-ext-btn").onclick = async () => {
    const res = await api().open_extensions();
    $("ext-hint").textContent = res.browser
      ? "Opened " + res.browser + ". If the page didn’t open, paste " + res.url + " (copied) into the address bar."
      : "No Chromium browser found automatically — open your browser and paste " + res.url + " (copied).";
  };
  $("copy-btn").onclick = async () => {
    await api().copy_text(state.extDir);
    const b = $("copy-btn"); b.textContent = "Copied ✓";
    setTimeout(() => { b.textContent = "Copy path"; }, 1800);
  };
  $("open-folder-btn").onclick = async () => {
    const ok = await api().reveal_path(state.extDir);
    if (!ok) api().open_folder(state.extDir);
  };

  /* Live "extension connected" check: the extension pings the local service when it loads */
  let extPoll = null;
  function startExtensionWatch() {
    if (extPoll) return;
    if (state.isMac) $("paste-path-key").textContent = "⌘⇧G, ⌘V";
    let ticks = 0;
    extPoll = setInterval(async () => {
      ticks++;
      const s = await api().extension_status();
      if (s.service) setHealth(true, true);
      if (s.connected) {
        clearInterval(extPoll); extPoll = null;
        $("ext-live").classList.add("ok");
        $("ext-live-spin").classList.add("hidden");
        $("ext-live-text").textContent = "✓ Extension connected — you’re all set! Click KLIPS next to any video.";
        $("try-btn").classList.remove("hidden");
        document.querySelectorAll("#ext-guide .gstep, #store-step").forEach((g) => g.classList.add("done"));
      } else if (ticks === 200) {
        $("ext-live-text").textContent = "Still waiting… after adding the extension, refresh any open video tab.";
      }
    }, 1500);
  }
  $("try-btn").onclick = () => api().open_try_video();

  /* ---------- uninstall ---------- */
  function showUninstall() {
    $("win-title").textContent = "Uninstall KLIPS";
    $("installer-view").classList.add("hidden");
    $("uninstall-view").classList.remove("hidden");
    setTimeout(() => $("uninst-cancel").focus(), 0);
  }
  $("uninstall-link").onclick = showUninstall;
  $("uninst-cancel").onclick = () => {
    // Opened via --uninstall → just close. Opened from the wizard → go back to it.
    if (document.body.dataset.uninstallOnly === "1") api().close_app();
    else { $("uninstall-view").classList.add("hidden"); $("installer-view").classList.remove("hidden"); $("win-title").textContent = "KLIPS Setup"; }
  };
  $("uninst-confirm").onclick = async () => {
    $("uninst-cancel").disabled = true;
    const btn = $("uninst-confirm");
    btn.disabled = true; btn.innerHTML = '<span class="spin"></span>Removing…';
    try {
      await api().perform_uninstall();
      api().close_app();
    } catch (err) {
      $("uninst-error").textContent = "Uninstall failed: " + err;
      $("uninst-error").classList.remove("hidden");
      $("uninst-cancel").disabled = false; btn.disabled = false; btn.textContent = "Uninstall";
    }
  };
</script>
</body>
</html>
"""


def main():
    uninstall = "--uninstall" in sys.argv
    api = InstallerAPI(None, uninstall_mode=uninstall)
    w, h = (560, 400) if uninstall else (820, 600)
    win_x, win_y = None, None
    try:
        if webview.screens:
            scr = webview.screens[0]
            # Fit small / heavily scaled screens (e.g. 1366×768 at 150% ≈ 910×512 logical px)
            w = min(w, max(480, scr.width - 40))
            h = min(h, max(380, scr.height - 80))
            win_x = max(0, int((scr.width - w) / 2))
            win_y = max(0, int((scr.height - h) / 2))
    except Exception:
        pass
    html = INSTALLER_HTML
    if uninstall:
        html = html.replace('<body>', '<body data-uninstall-only="1">', 1)
    win = webview.create_window(
        "Uninstall KLIPS" if uninstall else "KLIPS Setup",
        html=html,
        js_api=api,
        width=w,
        height=h,
        x=win_x,
        y=win_y,
        resizable=False,
        frameless=True,
        easy_drag=False,
        background_color="#0c0b10",
    )
    api.set_window(win)
    webview.start()


if __name__ == "__main__":
    main()
