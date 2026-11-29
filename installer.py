"""
CLIP — Dark macOS-Tarzı 2 Sütunlu Kurulum & Kaldırma Sihirbazı (Windows & macOS)
GPU hızlandırmalı native WebView2 (Windows) / WebKit (macOS) arayüzü.
"""

import os
import sys
import time
import json
import shutil
import plistlib
import threading
import subprocess
import webbrowser
import urllib.request
import webview

APP_VERSION = "2.1.5"
IS_WINDOWS = sys.platform.startswith("win")
IS_MAC = sys.platform == "darwin"
IS_FROZEN = getattr(sys, "frozen", False)

BASE_DIR = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
PAYLOAD_DIR = os.path.join(BASE_DIR, "payload")
if not os.path.exists(PAYLOAD_DIR):
    PAYLOAD_DIR = BASE_DIR

RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
UNINSTALL_KEY = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\CLIP"
APP_REG_NAME = "CLIP_Companion"
LAUNCH_AGENT_LABEL = "com.clip.helper"
LAUNCH_AGENT_DIR = os.path.expanduser("~/Library/LaunchAgents")
LAUNCH_AGENT_PLIST = os.path.join(LAUNCH_AGENT_DIR, LAUNCH_AGENT_LABEL + ".plist")

CREATE_NO_WINDOW = 0x08000000 if IS_WINDOWS else 0
_SUBPROCESS_FLAGS = {"creationflags": CREATE_NO_WINDOW} if IS_WINDOWS else {}


def default_install_dir():
    if IS_WINDOWS:
        local_app = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~\\AppData\\Local")
        return os.path.join(local_app, "CLIP")
    return os.path.expanduser("~/Applications/CLIP")


def helper_binary_name():
    return "CLIPHelper.exe" if IS_WINDOWS else "CLIPHelper"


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


def open_chromium_extensions():
    if IS_WINDOWS:
        import winreg
        import shlex

        chromium_schemes = {
            "brave.exe": "brave://extensions",
            "msedge.exe": "edge://extensions",
            "chrome.exe": "chrome://extensions",
            "vivaldi.exe": "vivaldi://extensions",
            "opera.exe": "opera://extensions",
            "launcher.exe": "opera://extensions",
            "arc.exe": "chrome://extensions",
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

        # 1. Prefer actively running Chromium browser (Brave/Chrome/Vivaldi/Opera before Edge)
        pf = os.environ.get("PROGRAMFILES", r"C:\Program Files")
        pf86 = os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)")
        la = os.environ.get("LOCALAPPDATA", "")
        candidates = [
            ("brave.exe", os.path.join(pf, r"BraveSoftware\Brave-Browser\Application\brave.exe"), "brave://extensions"),
            ("brave.exe", os.path.join(la, r"BraveSoftware\Brave-Browser\Application\brave.exe"), "brave://extensions"),
            ("opera.exe", os.path.join(la, r"Programs\Opera GX\opera.exe"), "opera://extensions"),
            ("opera.exe", os.path.join(la, r"Programs\Opera GX\launcher.exe"), "opera://extensions"),
            ("opera.exe", os.path.join(pf, r"Opera GX\opera.exe"), "opera://extensions"),
            ("opera.exe", os.path.join(la, r"Programs\Opera\opera.exe"), "opera://extensions"),
            ("opera.exe", os.path.join(la, r"Programs\Opera\launcher.exe"), "opera://extensions"),
            ("opera.exe", os.path.join(pf, r"Opera\opera.exe"), "opera://extensions"),
            ("opera.exe", os.path.join(pf, r"Opera\launcher.exe"), "opera://extensions"),
            ("chrome.exe", os.path.join(pf, r"Google\Chrome\Application\chrome.exe"), "chrome://extensions"),
            ("chrome.exe", os.path.join(pf86, r"Google\Chrome\Application\chrome.exe"), "chrome://extensions"),
            ("chrome.exe", os.path.join(la, r"Google\Chrome\Application\chrome.exe"), "chrome://extensions"),
            ("vivaldi.exe", os.path.join(la, r"Vivaldi\Application\vivaldi.exe"), "vivaldi://extensions"),
            ("msedge.exe", os.path.join(pf86, r"Microsoft\Edge\Application\msedge.exe"), "edge://extensions"),
            ("msedge.exe", os.path.join(pf, r"Microsoft\Edge\Application\msedge.exe"), "edge://extensions"),
        ]
        try:
            tasks_out = subprocess.check_output(
                ["tasklist", "/FO", "CSV", "/NH"],
                text=True, stderr=subprocess.DEVNULL, **_SUBPROCESS_FLAGS
            ).lower()
            for proc_name, exe, ext_url in candidates:
                if proc_name != "msedge.exe" and f'"{proc_name}"' in tasks_out and exe and os.path.exists(exe):
                    subprocess.Popen([exe])
                    return ext_url
        except Exception:
            pass

        # 2. Try user's default HTTPS browser from registry
        try:
            with winreg.OpenKey(
                winreg.HKEY_CURRENT_USER,
                r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice",
            ) as k:
                prog_id, _ = winreg.QueryValueEx(k, "ProgId")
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
                            subprocess.Popen([exe])
                            return chromium_schemes[base]
                except OSError:
                    pass
        except Exception:
            pass

        # 3. Fallback: probe common installed Chromium browsers
        for _, exe, ext_url in candidates:
            if exe and os.path.exists(exe):
                try:
                    subprocess.Popen([exe])
                    return ext_url
                except Exception:
                    pass

    elif IS_MAC:
        mac_browsers = [
            ("/Applications/Brave Browser.app", "Brave Browser", "brave://extensions"),
            ("/Applications/Google Chrome.app", "Google Chrome", "chrome://extensions"),
            ("/Applications/Microsoft Edge.app", "Microsoft Edge", "edge://extensions"),
            ("/Applications/Arc.app", "Arc", "chrome://extensions"),
            ("/Applications/Vivaldi.app", "Vivaldi", "vivaldi://extensions"),
            ("/Applications/Opera.app", "Opera", "opera://extensions"),
        ]
        for app_path, app_name, ext_url in mac_browsers:
            if os.path.exists(app_path):
                try:
                    subprocess.Popen(["open", "-a", app_name])
                    return ext_url
                except Exception:
                    pass

    try:
        webbrowser.open("about:blank")
    except Exception:
        pass
    return "chrome://extensions"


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
            subprocess.run(["taskkill", "/F", "/IM", "CLIPHelper.exe"], capture_output=True, **_SUBPROCESS_FLAGS)
        except Exception:
            pass
        try:
            out = subprocess.check_output(["netstat", "-ano"], text=True, stderr=subprocess.DEVNULL, **_SUBPROCESS_FLAGS)
            cur_pid = os.getpid()
            for line in out.strip().splitlines():
                if ":48123" in line and "LISTENING" in line:
                    parts = line.split()
                    if parts and parts[-1].isdigit():
                        pid = int(parts[-1])
                        if pid != cur_pid:
                            subprocess.run(["taskkill", "/F", "/PID", str(pid)], capture_output=True, **_SUBPROCESS_FLAGS)
        except Exception:
            pass
    elif IS_MAC:
        try:
            domain = f"gui/{os.getuid()}"
            subprocess.run(["launchctl", "bootout", f"{domain}/{LAUNCH_AGENT_LABEL}"], capture_output=True)
        except Exception:
            pass
        try:
            subprocess.run(["pkill", "-f", "CLIPHelper"], capture_output=True)
            subprocess.run(["pkill", "-f", "clip_helper.py"], capture_output=True)
            out = subprocess.check_output(["lsof", "-ti", ":48123"], text=True, stderr=subprocess.DEVNULL)
            for pid in out.strip().splitlines():
                if pid.strip().isdigit():
                    subprocess.run(["kill", "-9", pid.strip()], capture_output=True)
        except Exception:
            pass


def configure_autostart(helper_path, enable=True):
    if IS_WINDOWS:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_SET_VALUE) as key:
            if enable:
                winreg.SetValueEx(key, APP_REG_NAME, 0, winreg.REG_SZ, f'"{helper_path}"')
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
                "ProgramArguments": [helper_path],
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


def configure_desktop_shortcut(install_dir, helper_path, enable=True):
    if IS_WINDOWS:
        desktop = subprocess.check_output(
            ["powershell", "-NoProfile", "-Command", "[Environment]::GetFolderPath('Desktop')"],
            text=True, **_SUBPROCESS_FLAGS
        ).strip()
        lnk_path = os.path.join(desktop, "CLIP.lnk")
        if not enable:
            if os.path.exists(lnk_path):
                os.remove(lnk_path)
            return
        ico_path = os.path.join(install_dir, "extension", "icons", "icon.ico")
        ps_cmd = (
            f'$WshShell = New-Object -ComObject WScript.Shell; '
            f'$Shortcut = $WshShell.CreateShortcut("{lnk_path}"); '
            f'$Shortcut.TargetPath = "{helper_path}"; '
            f'$Shortcut.WorkingDirectory = "{install_dir}"; '
            f'$Shortcut.Description = "CLIP — Evrensel Video Panosu"; '
        )
        if os.path.exists(ico_path):
            ps_cmd += f'$Shortcut.IconLocation = "{ico_path}"; '
        ps_cmd += '$Shortcut.Save()'
        subprocess.run(["powershell", "-NoProfile", "-Command", ps_cmd], capture_output=True, **_SUBPROCESS_FLAGS)
    elif IS_MAC:
        desktop = os.path.expanduser("~/Desktop")
        link_path = os.path.join(desktop, "CLIP")
        if not enable:
            if os.path.islink(link_path) or os.path.exists(link_path):
                try:
                    os.remove(link_path)
                except Exception:
                    pass
            return
        if os.path.exists(helper_path) and not os.path.exists(link_path):
            try:
                os.symlink(helper_path, link_path)
            except Exception:
                pass


def register_uninstaller_windows(install_dir, uninstaller_exe):
    if not IS_WINDOWS:
        return
    import winreg
    ico_path = os.path.join(install_dir, "extension", "icons", "icon.ico")
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, UNINSTALL_KEY) as key:
        winreg.SetValueEx(key, "DisplayName", 0, winreg.REG_SZ, "CLIP — Copy videos, not links")
        winreg.SetValueEx(key, "DisplayVersion", 0, winreg.REG_SZ, APP_VERSION)
        winreg.SetValueEx(key, "Publisher", 0, winreg.REG_SZ, "CLIP")
        winreg.SetValueEx(key, "InstallLocation", 0, winreg.REG_SZ, install_dir)
        winreg.SetValueEx(key, "UninstallString", 0, winreg.REG_SZ, f'"{uninstaller_exe}" --uninstall')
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


def check_health():
    try:
        req = urllib.request.urlopen("http://127.0.0.1:48123/health", timeout=1.0)
        data = json.loads(req.read().decode("utf-8"))
        return data.get("status") == "ok"
    except Exception:
        return False


class InstallerAPI:
    def __init__(self, window_ref, uninstall_mode=False):
        self._win = window_ref
        self.uninstall_mode = uninstall_mode

    def set_window(self, win):
        self._win = win

    def get_init_state(self):
        d_dir = default_install_dir()
        already = os.path.exists(os.path.join(d_dir, helper_binary_name()))
        return {
            "version": APP_VERSION,
            "isWindows": IS_WINDOWS,
            "isMac": IS_MAC,
            "defaultDir": d_dir,
            "alreadyInstalled": already,
            "uninstallMode": self.uninstall_mode,
        }

    def close_app(self):
        if self._win:
            self._win.destroy()

    def minimize_app(self):
        if self._win:
            self._win.minimize()

    def browse_folder(self, current_dir):
        if not self._win:
            return None
        res = self._win.create_file_dialog(webview.FOLDER_DIALOG, directory=current_dir or default_install_dir())
        if res and len(res) > 0:
            return res[0]
        return None

    def open_folder(self, path):
        open_path_native(path)

    def copy_path(self, path):
        copy_to_clipboard(path)
        return True

    def open_extensions(self, path):
        ext_url = open_chromium_extensions()
        copy_to_clipboard(ext_url)
        return ext_url

    def start_install(self, opts):
        threading.Thread(target=self._install_worker, args=(opts,), daemon=True).start()

    def _emit(self, js_code):
        if self._win:
            try:
                self._win.evaluate_js(js_code)
            except Exception:
                pass

    def _install_worker(self, opts):
        target_dir = (opts.get("installDir") or "").strip() or default_install_dir()
        autostart = bool(opts.get("autostart", True))
        shortcut = bool(opts.get("shortcut", True))
        reg_uninst = bool(opts.get("registerUninstall", True))

        ext_dir = os.path.join(target_dir, "extension")
        helper_name = helper_binary_name()
        target_helper = os.path.join(target_dir, helper_name)

        try:
            self._emit('window.onInstallProgress(15, "Stopping existing service...", "Cleaning up port 48123 and active processes...")')
            stop_running_helper()
            time.sleep(0.35)

            self._emit(f'window.onInstallProgress(35, "Preparing install folder...", {json.dumps("Destination: " + target_dir)})')
            os.makedirs(target_dir, exist_ok=True)
            if os.path.exists(ext_dir):
                shutil.rmtree(ext_dir, ignore_errors=True)

            self._emit('window.onInstallProgress(55, "Copying extension files...", "Writing manifest, background, content, popup, and icons...")')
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

            self._emit(f'window.onInstallProgress(72, "Installing desktop service...", {json.dumps("Placing " + helper_name + "...")})')
            src_helper = os.path.join(PAYLOAD_DIR, helper_name)
            if os.path.exists(src_helper):
                shutil.copy2(src_helper, target_helper)
                if IS_MAC:
                    os.chmod(target_helper, 0o755)

            if IS_FROZEN:
                if IS_WINDOWS:
                    uninst_exe = os.path.join(target_dir, "CLIP-Uninstaller.exe")
                    shutil.copy2(sys.executable, uninst_exe)
                    if reg_uninst:
                        register_uninstaller_windows(target_dir, uninst_exe)
                elif IS_MAC:
                    uninst_cmd = os.path.join(target_dir, "Uninstall CLIP.command")
                    with open(uninst_cmd, "w", encoding="utf-8") as f:
                        f.write(f'#!/bin/bash\n"{sys.executable}" --uninstall\n')
                    os.chmod(uninst_cmd, 0o755)

            self._emit('window.onInstallProgress(86, "Configuring permissions...", "Setting up startup launch and desktop shortcut...")')
            configure_autostart(target_helper, enable=autostart)
            configure_desktop_shortcut(target_dir, target_helper, enable=shortcut)

            self._emit('window.onInstallProgress(95, "Starting CLIP service...", "Launching background service (127.0.0.1:48123)...")')
            if os.path.exists(target_helper):
                if IS_WINDOWS:
                    subprocess.Popen([target_helper], cwd=target_dir, **_SUBPROCESS_FLAGS)
                elif IS_MAC and not autostart:
                    subprocess.Popen([target_helper], cwd=target_dir, start_new_session=True)

            healthy = False
            for _ in range(16):
                if check_health():
                    healthy = True
                    break
                time.sleep(0.3)

            copy_to_clipboard(ext_dir)
            self._emit('window.onInstallProgress(100, "Installation complete!", "CLIP service is ready.")')
            time.sleep(0.35)
            self._emit(f'window.onInstallDone({json.dumps(ext_dir)}, {"true" if healthy else "false"})')

        except Exception as e:
            self._emit(f'window.onInstallError({json.dumps(str(e))})')

    def perform_uninstall(self):
        target_dir = default_install_dir()
        if IS_FROZEN and os.path.exists(os.path.join(os.path.dirname(sys.executable), helper_binary_name())):
            target_dir = os.path.dirname(sys.executable)

        stop_running_helper()
        try:
            configure_autostart("", enable=False)
        except Exception:
            pass
        try:
            configure_desktop_shortcut(target_dir, "", enable=False)
        except Exception:
            pass
        remove_uninstaller_windows()

        if os.path.exists(target_dir):
            if IS_WINDOWS:
                subprocess.Popen(
                    ["cmd", "/c", f'ping 127.0.0.1 -n 2 >nul & rmdir /s /q "{target_dir}"'],
                    **_SUBPROCESS_FLAGS
                )
            else:
                shutil.rmtree(target_dir, ignore_errors=True)

        try:
            webbrowser.open(f"https://eumennn.github.io/Klips/?uninstalled=1&v={APP_VERSION}")
        except Exception:
            pass

        return True


INSTALLER_HTML = r"""<!DOCTYPE html>
<html lang="tr">
<head>
<meta charset="UTF-8">
<style>
  :root {
    --bg: #0c0b10;
    --bar: #13111a;
    --panel: #121018;
    --panel2: #17141f;
    --border: #262232;
    --accent: #9c3f82;
    --accent-hover: #b04b94;
    --accent-dark: #3b1046;
    --rose: #e8b8d8;
    --text: #f3f1f6;
    --soft: #a39dac;
    --dim: #6d677a;
    --mint: #36d399;
    --mint-bg: rgba(54, 211, 153, 0.12);
    --danger: #ef4444;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; }
  html, body {
    width: 100%; height: 100%;
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", sans-serif;
    overflow: hidden;
    -webkit-font-smoothing: antialiased;
  }
  .window {
    display: flex;
    flex-direction: column;
    width: 100%; height: 100%;
    border: 1px solid rgba(156, 63, 130, 0.28);
    background:
      radial-gradient(circle at 88% 10%, rgba(156, 63, 130, 0.13), transparent 46%),
      radial-gradient(circle at 10% 90%, rgba(59, 16, 70, 0.18), transparent 44%),
      var(--bg);
  }
  /* Titlebar */
  .titlebar {
    height: 46px;
    background: rgba(19, 17, 26, 0.88);
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 18px;
    flex-shrink: 0;
  }
  .traffic { display: flex; align-items: center; gap: 8px; z-index: 3; padding: 6px 4px; }
  .dot {
    width: 12px; height: 12px; border-radius: 50%;
    cursor: pointer;
    display: flex; align-items: center; justify-content: center;
  }
  .dot svg { opacity: 0; transition: opacity .12s ease; pointer-events: none; }
  .traffic:hover .dot svg, .dot:hover svg { opacity: 1; }
  .dot.red { background: #ff5f57; }
  .dot.yellow { background: #febc2e; }
  .dot.green { background: #28c840; cursor: default; }
  .title-center {
    flex: 1; height: 100%;
    display: flex; align-items: center; justify-content: center; gap: 9px;
    font-size: 13px; font-weight: 600; color: var(--text);
  }
  .logo-badge {
    width: 22px; height: 22px; border-radius: 7px;
    background: linear-gradient(135deg, var(--accent-dark), var(--accent));
    box-shadow: 0 2px 8px rgba(156, 63, 130, 0.35);
    display: flex; align-items: center; justify-content: center;
  }
  .ver-badge {
    font-size: 10.5px; color: var(--rose); font-weight: 600;
    background: rgba(156, 63, 130, 0.14);
    border: 1px solid rgba(156, 63, 130, 0.28);
    padding: 2px 9px; border-radius: 999px;
  }

  /* Main 2-Col Wizard */
  .main {
    flex: 1;
    display: flex;
    padding: 28px 34px 26px;
    gap: 28px;
    overflow: hidden;
  }
  .sidebar {
    width: 174px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding-top: 6px;
  }
  .step-list { display: flex; flex-direction: column; gap: 16px; }
  .step-item {
    display: flex; align-items: center; gap: 11px;
    font-size: 13px; color: var(--dim); font-weight: 500;
    transition: color .15s;
  }
  .step-bullet {
    width: 9px; height: 9px; border-radius: 50%;
    background: #2c273b; flex-shrink: 0; transition: background .15s, box-shadow .15s;
  }
  .step-item.active { color: var(--text); font-weight: 600; }
  .step-item.active .step-bullet { background: var(--accent); box-shadow: 0 0 10px rgba(156, 63, 130, 0.7); }
  .step-item.done { color: var(--soft); }
  .step-item.done .step-bullet { background: var(--mint); }

  .uninstall-link {
    font-size: 11.5px; color: #f87171; cursor: pointer;
    opacity: 0.85; padding: 4px 0;
  }
  .uninstall-link:hover { opacity: 1; text-decoration: underline; }

  /* Right Column */
  .right {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .step-heading {
    font-size: 16.5px; font-weight: 700; color: var(--text);
    margin-bottom: 14px; letter-spacing: -0.01em;
  }
  .box {
    flex: 1;
    background: rgba(18, 16, 24, 0.92);
    border: 1px solid rgba(156, 63, 130, 0.24);
    border-radius: 12px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .box-pad { padding: 20px 24px; flex: 1; display: flex; flex-direction: column; }

  .lead { font-size: 15.5px; font-weight: 700; margin-bottom: 9px; }
  .desc { font-size: 13px; line-height: 1.6; color: var(--soft); margin-bottom: 18px; }
  .info-card {
    background: var(--panel2);
    border: 1px solid rgba(156, 63, 130, 0.22);
    border-radius: 10px;
    padding: 16px 18px;
    display: flex; flex-direction: column; gap: 8px;
    font-size: 12.5px; color: var(--text);
  }
  .footnote { margin-top: auto; font-size: 11.5px; color: var(--dim); padding-top: 10px; }

  /* Destination Select Rows (macOS style) */
  .dest-header { padding: 16px 24px; font-size: 13px; color: var(--soft); border-bottom: 1px solid var(--border); }
  .dest-row {
    padding: 15px 24px;
    border-bottom: 1px solid var(--border);
    cursor: pointer;
    display: flex; align-items: center; gap: 14px;
    transition: background .14s;
  }
  .dest-row:hover { background: var(--panel2); }
  .dest-row.selected { background: linear-gradient(135deg, rgba(59, 16, 70, 0.92), rgba(156, 63, 130, 0.88)); }
  .dest-row.selected .dest-sub { color: var(--rose); }
  .dest-icon { font-size: 19px; width: 26px; text-align: center; }
  .dest-title { font-size: 13.5px; font-weight: 600; color: #fff; }
  .dest-sub { font-size: 11.5px; color: var(--dim); font-family: ui-monospace, Consolas, monospace; margin-top: 3px; word-break: break-all; }
  .dest-footer { padding: 18px 24px; font-size: 12.5px; color: var(--soft); line-height: 1.55; margin-top: auto; }

  /* Permission Toggle Rows */
  .perm-row {
    display: flex; align-items: center; justify-content: space-between;
    padding: 13px 0;
    border-bottom: 1px solid var(--border);
  }
  .perm-row:last-child { border-bottom: none; }
  .perm-title { font-size: 13.5px; font-weight: 600; color: var(--text); }
  .perm-desc { font-size: 12px; color: var(--soft); margin-top: 3px; }
  .switch {
    position: relative; width: 42px; height: 24px;
    background: #262132; border-radius: 999px;
    border: 1px solid var(--border); cursor: pointer;
    flex-shrink: 0; margin-left: 16px; transition: background .18s;
  }
  .switch.on { background: var(--accent); border-color: var(--accent); box-shadow: 0 0 10px rgba(156, 63, 130, 0.4); }
  .switch::after {
    content: ""; position: absolute; top: 3px; left: 3px;
    width: 16px; height: 16px; border-radius: 50%;
    background: #fff; transition: transform .18s;
  }
  .switch.on::after { transform: translateX(18px); }

  /* Progress */
  .prog-status { font-size: 14px; font-weight: 600; margin-bottom: 14px; }
  .prog-track {
    width: 100%; height: 9px; border-radius: 999px;
    background: var(--panel2); border: 1px solid var(--border);
    overflow: hidden; margin-bottom: 16px;
  }
  .prog-fill {
    height: 100%; width: 0%;
    background: linear-gradient(90deg, var(--accent-dark), var(--accent));
    transition: width .25s ease;
  }
  .log-box {
    flex: 1; background: var(--bg); border: 1px solid var(--border);
    border-radius: 9px; padding: 14px 16px;
    font-family: ui-monospace, Consolas, monospace;
    font-size: 11.5px; color: var(--soft); line-height: 1.6;
    overflow-y: auto;
  }

  /* Summary */
  .summary-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; }
  .ok-title { font-size: 14px; font-weight: 700; color: var(--mint); }
  .health-pill {
    font-size: 11px; font-weight: 600; padding: 4px 11px; border-radius: 999px;
    background: var(--mint-bg); color: var(--mint);
  }
  .health-pill.warn { background: rgba(251,191,36,0.12); color: #fbbf24; }
  .guide-card {
    background: var(--panel2); border: 1px solid rgba(156, 63, 130, 0.28);
    border-radius: 10px; padding: 16px 18px;
  }
  .guide-label { font-size: 10.5px; font-weight: 700; letter-spacing: 0.06em; color: var(--rose); margin-bottom: 9px; }
  .guide-step { font-size: 12.5px; color: var(--text); line-height: 1.55; margin-bottom: 3px; }
  .path-pill {
    margin: 10px 0 12px; padding: 8px 12px;
    background: var(--bg); border: 1px solid var(--border);
    border-radius: 7px; font-family: ui-monospace, Consolas, monospace;
    font-size: 11.5px; color: var(--rose); word-break: break-all; user-select: text;
  }
  .guide-btns { display: flex; gap: 10px; flex-wrap: nowrap; }
  .btn.sm { height: 32px; padding: 0 14px; font-size: 12px; border-radius: 8px; white-space: nowrap; }

  /* Buttons */
  .nav {
    display: flex; justify-content: flex-end; gap: 12px;
    margin-top: 18px; flex-shrink: 0;
  }
  .btn {
    height: 35px; padding: 0 20px; border-radius: 9px;
    font-size: 12.5px; font-weight: 600; cursor: pointer;
    border: 1px solid var(--border); background: var(--panel2); color: var(--text);
    transition: background .15s, border-color .15s, box-shadow .15s;
  }
  .btn:hover:not(:disabled) { background: #231f30; border-color: #3a334d; }
  .btn:disabled { opacity: 0.4; cursor: default; }
  .btn.primary {
    background: linear-gradient(135deg, #5b186a, var(--accent));
    border-color: rgba(232, 184, 216, 0.25); color: #fff;
    box-shadow: 0 4px 14px rgba(156, 63, 130, 0.35);
  }
  .btn.primary:hover:not(:disabled) {
    background: linear-gradient(135deg, #6d1f7e, var(--accent-hover));
    box-shadow: 0 6px 18px rgba(156, 63, 130, 0.45);
  }
  .btn.danger { background: var(--danger); border-color: var(--danger); color: #fff; }
  .btn.sm { height: 30px; padding: 0 14px; font-size: 11.5px; border-radius: 8px; }
  .hidden { display: none !important; }
</style>
</head>
<body>
<div class="window">
  <!-- Titlebar -->
  <div class="titlebar">
    <div class="traffic">
      <div class="dot red" title="Close" onclick="pywebview.api.close_app()">
        <svg width="8" height="8" viewBox="0 0 12 12" fill="none" stroke="#4d0000" stroke-width="2.1" stroke-linecap="round">
          <line x1="3" y1="3" x2="9" y2="9"></line>
          <line x1="9" y1="3" x2="3" y2="9"></line>
        </svg>
      </div>
      <div class="dot yellow" title="Minimize" onclick="pywebview.api.minimize_app()">
        <svg width="8" height="8" viewBox="0 0 12 12" fill="none" stroke="#784100" stroke-width="2.1" stroke-linecap="round">
          <line x1="2.5" y1="6" x2="9.5" y2="6"></line>
        </svg>
      </div>
      <div class="dot green">
        <svg width="8" height="8" viewBox="0 0 12 12" fill="#004d00">
          <polygon points="2.2,2.2 7.2,2.2 2.2,7.2"></polygon>
          <polygon points="9.8,9.8 4.8,9.8 9.8,4.8"></polygon>
        </svg>
      </div>
    </div>
    <div class="title-center pywebview-drag-region">
      <div class="logo-badge">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="6" cy="6" r="3"></circle><circle cx="6" cy="18" r="3"></circle>
          <line x1="20" y1="4" x2="8.12" y2="15.88"></line>
          <line x1="14.47" y1="14.48" x2="20" y2="20"></line>
          <line x1="8.12" y1="8.12" x2="12" y2="12"></line>
        </svg>
      </div>
      <span id="win-title">CLIP Setup</span>
    </div>
    <span class="ver-badge" id="ver-badge">v2.1.5</span>
  </div>

  <!-- Installer Body -->
  <div class="main" id="installer-view">
    <aside class="sidebar">
      <div class="step-list">
        <div class="step-item active" data-step="1"><span class="step-bullet"></span><span>Introduction</span></div>
        <div class="step-item" data-step="2"><span class="step-bullet"></span><span>Destination</span></div>
        <div class="step-item" data-step="3"><span class="step-bullet"></span><span>Permissions</span></div>
        <div class="step-item" data-step="4"><span class="step-bullet"></span><span>Installation</span></div>
        <div class="step-item" data-step="5"><span class="step-bullet"></span><span>Summary</span></div>
      </div>
      <div class="uninstall-link hidden" id="uninstall-link" onclick="showUninstall()">Uninstall CLIP...</div>
    </aside>

    <section class="right">
      <div class="step-heading" id="step-heading">Welcome to the CLIP Setup Wizard</div>

      <div class="box">
        <!-- Step 1 -->
        <div class="box-pad" id="step-1">
          <div class="lead">Copy videos, not links.</div>
          <div class="desc">This wizard installs the CLIP desktop service and browser extension so you can copy YouTube Shorts, TikTok, Instagram Reels, and X videos straight to your clipboard as ready-to-paste files.</div>
          <div class="info-card">
            <div>• Installs the background media service (CLIPHelper)</div>
            <div>• Configures automatic startup on login</div>
            <div>• Guides you through loading the browser extension</div>
          </div>
          <div class="footnote">Required space: ~75 MB · No Python or extra packages needed.</div>
        </div>

        <!-- Step 2 -->
        <div id="step-2" class="hidden" style="display:flex; flex-direction:column; flex:1;">
          <div class="dest-header">Where would you like to install CLIP?</div>
          <div class="dest-row selected" id="dest-default" onclick="selectDest('default')">
            <div class="dest-icon">💻</div>
            <div>
              <div class="dest-title">Install for this user (Recommended)</div>
              <div class="dest-sub" id="dest-default-path"></div>
            </div>
          </div>
          <div class="dest-row" id="dest-custom" onclick="selectDest('custom')">
            <div class="dest-icon">📁</div>
            <div>
              <div class="dest-title">Choose a custom folder...</div>
              <div class="dest-sub" id="dest-custom-path">Pick a different location</div>
            </div>
          </div>
          <div class="dest-footer" id="dest-summary"></div>
        </div>

        <!-- Step 3 -->
        <div class="box-pad hidden" id="step-3">
          <div class="desc" style="margin-bottom:8px;">Configure permissions and installation options:</div>
          <div class="perm-row">
            <div>
              <div class="perm-title">Launch Automatically on Startup</div>
              <div class="perm-desc">Keeps CLIP active in the background at login until uninstalled.</div>
            </div>
            <div class="switch on" id="sw-autostart" onclick="toggleSwitch(this)"></div>
          </div>
          <div class="perm-row">
            <div>
              <div class="perm-title">Create Desktop Shortcut</div>
              <div class="perm-desc">Adds a CLIP shortcut to your Desktop for quick access.</div>
            </div>
            <div class="switch on" id="sw-shortcut" onclick="toggleSwitch(this)"></div>
          </div>
          <div class="perm-row" id="row-reg-uninstall">
            <div>
              <div class="perm-title">Register in Windows Apps &amp; Features</div>
              <div class="perm-desc">Enables one-click uninstall from Windows Settings &gt; Apps.</div>
            </div>
            <div class="switch on" id="sw-reg" onclick="toggleSwitch(this)"></div>
          </div>
        </div>

        <!-- Step 4 -->
        <div class="box-pad hidden" id="step-4">
          <div class="prog-status" id="prog-status">Preparing files...</div>
          <div class="prog-track"><div class="prog-fill" id="prog-fill"></div></div>
          <div class="log-box" id="log-box"></div>
        </div>

        <!-- Step 5 -->
        <div class="box-pad hidden" id="step-5">
          <div class="summary-top">
            <div class="ok-title">✓ Installation completed successfully</div>
            <div class="health-pill" id="health-pill">● Service Active</div>
          </div>
          <div class="guide-card">
            <div class="guide-label">FINAL STEP: LOAD THE BROWSER EXTENSION</div>
            <div class="guide-step">1. Open <b>chrome://extensions</b> (or <b>brave://extensions</b>) in your browser.</div>
            <div class="guide-step">2. Enable <b>Developer Mode</b> in the top-right corner.</div>
            <div class="guide-step">3. Click <b>Load unpacked</b> and select the folder below:</div>
            <div class="path-pill" id="ext-path-box"></div>
            <div class="guide-btns">
              <button class="btn primary sm" id="open-ext-btn" onclick="openExt()">Open Browser</button>
              <button class="btn sm" id="copy-btn" onclick="copyPath()">Copy Path</button>
              <button class="btn sm" onclick="openFolder()">Open Folder</button>
            </div>
            <div id="ext-hint" style="margin-top:10px; font-size:11.5px; color:var(--rose); min-height:16px;"></div>
          </div>
          <div class="footnote" id="tray-note"></div>
        </div>
      </div>

      <div class="nav">
        <button class="btn" id="btn-back" disabled onclick="goBack()">Back</button>
        <button class="btn primary" id="btn-next" onclick="goNext()">Continue</button>
      </div>
    </section>
  </div>

  <!-- Uninstall View -->
  <div class="main hidden" id="uninstall-view" style="flex-direction:column; justify-content:space-between; padding:26px 30px 24px;">
    <div>
      <div class="step-heading" style="margin-bottom:10px;">Uninstall CLIP</div>
      <div class="desc" style="margin-bottom:12px;">The background service will be stopped, startup permissions removed, and the installation folder completely deleted from your computer.</div>
      <div class="desc" id="uninst-status" style="color:var(--rose); min-height:20px; margin-bottom:0;"></div>
    </div>
    <div class="nav" style="margin-top:auto;">
      <button class="btn" id="uninst-cancel" onclick="pywebview.api.close_app()">Cancel</button>
      <button class="btn danger" id="uninst-confirm" onclick="runUninstall()">Yes, Uninstall</button>
    </div>
  </div>
</div>

<script>
  let state = {
    step: 1,
    defaultDir: "",
    installDir: "",
    destChoice: "default",
    extDir: "",
    isMac: false,
  };

  window.addEventListener("pywebviewready", async () => {
    const info = await pywebview.api.get_init_state();
    state.defaultDir = info.defaultDir;
    state.installDir = info.defaultDir;
    state.isMac = info.isMac;
    document.getElementById("ver-badge").textContent = "v" + info.version;
    document.getElementById("dest-default-path").textContent = info.defaultDir;
    document.getElementById("tray-note").textContent = info.isMac
      ? "CLIP will start automatically at login. Manage it anytime from the menu bar."
      : "CLIP will start automatically at login. Manage it anytime from the system tray.";
    if (!info.isWindows) {
      document.getElementById("row-reg-uninstall").classList.add("hidden");
    }
    if (info.alreadyInstalled) {
      document.getElementById("uninstall-link").classList.remove("hidden");
    }
    if (info.uninstallMode) {
      showUninstall();
    } else {
      updateDestSummary();
    }
  });

  function toggleSwitch(el) { el.classList.toggle("on"); }

  async function selectDest(choice) {
    if (choice === "custom") {
      const picked = await pywebview.api.browse_folder(state.installDir);
      if (!picked) return;
      state.installDir = picked;
      state.destChoice = "custom";
      document.getElementById("dest-custom-path").textContent = picked;
    } else {
      state.installDir = state.defaultDir;
      state.destChoice = "default";
    }
    document.getElementById("dest-default").classList.toggle("selected", state.destChoice === "default");
    document.getElementById("dest-custom").classList.toggle("selected", state.destChoice === "custom");
    updateDestSummary();
  }

  function updateDestSummary() {
    document.getElementById("dest-summary").innerHTML =
      "This software requires ~75 MB of disk space.<br><br>Selected destination: <b>" + state.installDir + "</b>";
  }

  const headings = {
    1: "Welcome to the CLIP Setup Wizard",
    2: "Select Destination",
    3: "Permissions & Options",
    4: "Installing CLIP",
    5: "Summary — Installation Complete",
  };

  function setStep(n) {
    state.step = n;
    document.getElementById("step-heading").textContent = headings[n];
    document.querySelectorAll(".step-item").forEach(el => {
      const s = Number(el.dataset.step);
      el.classList.toggle("active", s === n);
      el.classList.toggle("done", s < n);
    });
    for (let i = 1; i <= 5; i++) {
      document.getElementById("step-" + i).classList.toggle("hidden", i !== n);
    }
    const back = document.getElementById("btn-back");
    const next = document.getElementById("btn-next");
    back.disabled = (n === 1 || n === 4 || n === 5);
    next.disabled = (n === 4);
    if (n === 3) next.textContent = "Install";
    else if (n === 5) next.textContent = "Close";
    else next.textContent = "Continue";
  }

  function goBack() {
    if (state.step > 1 && state.step < 4) setStep(state.step - 1);
  }

  function goNext() {
    if (state.step < 3) setStep(state.step + 1);
    else if (state.step === 3) {
      setStep(4);
      document.getElementById("log-box").innerHTML = "";
      pywebview.api.start_install({
        installDir: state.installDir,
        autostart: document.getElementById("sw-autostart").classList.contains("on"),
        shortcut: document.getElementById("sw-shortcut").classList.contains("on"),
        registerUninstall: document.getElementById("sw-reg").classList.contains("on"),
      });
    } else if (state.step === 5) {
      pywebview.api.close_app();
    }
  }

  window.onInstallProgress = function(pct, title, line) {
    document.getElementById("prog-status").textContent = title;
    document.getElementById("prog-fill").style.width = pct + "%";
    if (line) {
      const box = document.getElementById("log-box");
      const div = document.createElement("div");
      div.textContent = "• " + line;
      box.appendChild(div);
      box.scrollTop = box.scrollHeight;
    }
  };

  window.onInstallDone = function(extDir, healthy) {
    state.extDir = extDir;
    document.getElementById("ext-path-box").textContent = extDir;
    const pill = document.getElementById("health-pill");
    if (healthy) {
      pill.textContent = "● Service Active";
      pill.classList.remove("warn");
    } else {
      pill.textContent = "● Starting Up";
      pill.classList.add("warn");
    }
    setStep(5);
  };

  window.onInstallError = function(msg) {
    alert("Installation Error: " + msg);
    setStep(3);
  };

  async function openExt() {
    const extUrl = await pywebview.api.open_extensions(state.extDir);
    const hint = document.getElementById("ext-hint");
    if (hint && extUrl) {
      hint.textContent = "Copied " + extUrl + " — paste into the address bar (Ctrl+V + Enter).";
      hint.style.display = "block";
    }
  }
  function openFolder() { pywebview.api.open_folder(state.extDir); }
  async function copyPath() {
    await pywebview.api.copy_path(state.extDir);
    const b = document.getElementById("copy-btn");
    b.textContent = "Copied ✓";
    setTimeout(() => { b.textContent = "Copy Path"; }, 1800);
  }

  function showUninstall() {
    document.getElementById("win-title").textContent = "Uninstall CLIP";
    document.getElementById("installer-view").classList.add("hidden");
    document.getElementById("uninstall-view").classList.remove("hidden");
  }

  async function runUninstall() {
    document.getElementById("uninst-cancel").disabled = true;
    document.getElementById("uninst-confirm").disabled = true;
    document.getElementById("uninst-status").textContent = "Stopping service and cleaning up files...";
    await pywebview.api.perform_uninstall();
    pywebview.api.close_app();
  }
</script>
</body>
</html>
"""


if __name__ == "__main__":
    uninstall = "--uninstall" in sys.argv
    api = InstallerAPI(None, uninstall_mode=uninstall)
    w, h = (520, 330) if uninstall else (780, 580)
    win_x, win_y = None, None
    try:
        if webview.screens:
            scr = webview.screens[0]
            win_x = max(0, int((scr.width - w) / 2))
            win_y = max(0, int((scr.height - h) / 2))
    except Exception:
        pass
    win = webview.create_window(
        "Uninstall CLIP" if uninstall else "CLIP Setup",
        html=INSTALLER_HTML,
        js_api=api,
        width=w,
        height=h,
        x=win_x,
        y=win_y,
        resizable=False,
        frameless=True,
        background_color="#0c0b10",
    )
    api.set_window(win)
    webview.start()
