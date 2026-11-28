"""
CLIP — Özel Arayüzlü Kurulum & Kaldırma Sihirbazı (Windows & macOS)
Standart işletim sistemi şablonları yerine CLIP'e özel karanlık/mor arayüz sunar.
"""

import os
import sys
import time
import json
import shutil
import socket
import plistlib
import threading
import subprocess
import webbrowser
import urllib.request
import tkinter as tk
from tkinter import filedialog, messagebox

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

# Color Palette (CLIP Brand)
BG_ROOT = "#0b0e17"
BG_CARD = "#111625"
BG_CARD_ALT = "#161d31"
BORDER_SUBTLE = "#242e47"
ACCENT = "#9333ea"
ACCENT_HOVER = "#7e22ce"
ACCENT_SOFT = "#c084fc"
TEXT_PRIMARY = "#f8fafc"
TEXT_SECONDARY = "#94a3b8"
TEXT_MUTED = "#64748b"
SUCCESS = "#10b981"
DANGER = "#ef4444"

FONT_FAMILY = "SF Pro Display" if IS_MAC else "Segoe UI"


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


def stop_running_helper():
    """Stop any running CLIPHelper process or process listening on port 48123."""
    if IS_WINDOWS:
        try:
            subprocess.run(
                ["taskkill", "/F", "/IM", "CLIPHelper.exe"],
                capture_output=True, **_SUBPROCESS_FLAGS
            )
        except Exception:
            pass
        try:
            out = subprocess.check_output(
                ["netstat", "-ano"], text=True, stderr=subprocess.DEVNULL, **_SUBPROCESS_FLAGS
            )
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
            job = f"{domain}/{LAUNCH_AGENT_LABEL}"
            subprocess.run(["launchctl", "bootout", job], capture_output=True)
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
        winreg.SetValueEx(key, "DisplayName", 0, winreg.REG_SZ, "CLIP — Evrensel Video Panosu")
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
    except FileNotFoundError:
        pass
    except Exception:
        pass


def check_health():
    try:
        req = urllib.request.urlopen("http://127.0.0.1:48123/health", timeout=1.0)
        data = json.loads(req.read().decode("utf-8"))
        return data.get("status") == "ok"
    except Exception:
        return False


class CustomInstallerApp(tk.Tk):
    def __init__(self, uninstall_mode=False):
        super().__init__()
        self.uninstall_mode = uninstall_mode
        self.install_dir = tk.StringVar(value=default_install_dir())
        self.var_autostart = tk.BooleanVar(value=True)
        self.var_shortcut = tk.BooleanVar(value=True)
        self.var_uninstall_reg = tk.BooleanVar(value=True)
        self.current_step = 1
        self._drag_x = 0
        self._drag_y = 0

        self.title(f"CLIP v{APP_VERSION} Kurulum")
        self.configure(bg=BORDER_SUBTLE)

        w, h = 640, 560
        if uninstall_mode:
            w, h = 500, 320
        x = (self.winfo_screenwidth() // 2) - (w // 2)
        y = (self.winfo_screenheight() // 2) - (h // 2)
        self.geometry(f"{w}x{h}+{x}+{y}")
        self.resizable(False, False)

        # Custom frameless skin on Windows (no default OS wizard chrome)
        if IS_WINDOWS:
            self.overrideredirect(True)
            self.after(10, self._apply_win32_taskbar_style)

        ico_cand = os.path.join(PAYLOAD_DIR, "extension", "icons", "icon.ico")
        if not os.path.exists(ico_cand):
            ico_cand = os.path.join(BASE_DIR, "icons", "icon.ico")
        if IS_WINDOWS and os.path.exists(ico_cand):
            try:
                self.iconbitmap(ico_cand)
            except Exception:
                pass

        # Outer 1px border frame
        self.shell = tk.Frame(self, bg=BG_ROOT)
        self.shell.pack(fill="both", expand=True, padx=1, pady=1)

        self._build_titlebar()
        if self.uninstall_mode:
            self._build_uninstall_view()
        else:
            self._build_step_indicator()
            self.content = tk.Frame(self.shell, bg=BG_ROOT)
            self.content.pack(fill="both", expand=True, padx=24, pady=(8, 20))
            self.show_step_1()

    def _apply_win32_taskbar_style(self):
        try:
            import ctypes
            GWL_EXSTYLE = -20
            WS_EX_APPWINDOW = 0x00040000
            WS_EX_TOOLWINDOW = 0x00000080
            hwnd = ctypes.windll.user32.GetParent(self.winfo_id())
            style = ctypes.windll.user32.GetWindowLongW(hwnd, GWL_EXSTYLE)
            style = (style & ~WS_EX_TOOLWINDOW) | WS_EX_APPWINDOW
            ctypes.windll.user32.SetWindowLongW(hwnd, GWL_EXSTYLE, style)
            self.withdraw()
            self.after(10, self.deiconify)
        except Exception:
            pass

    def _start_drag(self, event):
        self._drag_x = event.x
        self._drag_y = event.y

    def _on_drag(self, event):
        dx = event.x - self._drag_x
        dy = event.y - self._drag_y
        x = self.winfo_x() + dx
        y = self.winfo_y() + dy
        self.geometry(f"+{x}+{y}")

    def _build_titlebar(self):
        bar = tk.Frame(self.shell, bg="#080b12", height=42)
        bar.pack(fill="x")
        bar.pack_propagate(False)
        bar.bind("<Button-1>", self._start_drag)
        bar.bind("<B1-Motion>", self._on_drag)

        left = tk.Frame(bar, bg="#080b12")
        left.pack(side="left", padx=16)
        left.bind("<Button-1>", self._start_drag)
        left.bind("<B1-Motion>", self._on_drag)

        badge = tk.Label(
            left, text="⚡", font=(FONT_FAMILY, 11, "bold"),
            fg="#ffffff", bg=ACCENT, width=2, pady=1
        )
        badge.pack(side="left", padx=(0, 8))

        title_lbl = tk.Label(
            left, text=f"CLIP Kurulum Sihirbazı" if not self.uninstall_mode else "CLIP Kaldır",
            font=(FONT_FAMILY, 10, "bold"), fg=TEXT_PRIMARY, bg="#080b12"
        )
        title_lbl.pack(side="left")
        title_lbl.bind("<Button-1>", self._start_drag)
        title_lbl.bind("<B1-Motion>", self._on_drag)

        ver_lbl = tk.Label(
            left, text=f"v{APP_VERSION}", font=(FONT_FAMILY, 8, "bold"),
            fg=ACCENT_SOFT, bg="#1e1b4b", padx=6, pady=1
        )
        ver_lbl.pack(side="left", padx=(8, 0))

        # Window controls
        right = tk.Frame(bar, bg="#080b12")
        right.pack(side="right", padx=8)

        if IS_WINDOWS:
            btn_min = tk.Button(
                right, text="—", font=(FONT_FAMILY, 10), fg=TEXT_SECONDARY, bg="#080b12",
                activebackground=BG_CARD_ALT, activeforeground=TEXT_PRIMARY,
                bd=0, width=3, cursor="hand2", command=self._minimize_window
            )
            btn_min.pack(side="left")

        btn_close = tk.Button(
            right, text="✕", font=(FONT_FAMILY, 10), fg=TEXT_SECONDARY, bg="#080b12",
            activebackground=DANGER, activeforeground="#ffffff",
            bd=0, width=3, cursor="hand2", command=self.destroy
        )
        btn_close.pack(side="left")

    def _minimize_window(self):
        if IS_WINDOWS:
            self.overrideredirect(False)
            self.iconify()
            self.bind("<Map>", self._restore_frameless)
        else:
            self.iconify()

    def _restore_frameless(self, event=None):
        if self.state() == "normal":
            self.unbind("<Map>")
            self.overrideredirect(True)

    def _build_step_indicator(self):
        self.step_bar = tk.Frame(self.shell, bg=BG_ROOT)
        self.step_bar.pack(fill="x", padx=24, pady=(14, 6))
        self.step_labels = []
        steps = ["1. İzinler & Konum", "2. Kurulum", "3. Eklentiyi Ekle"]
        for idx, text in enumerate(steps, start=1):
            lbl = tk.Label(
                self.step_bar, text=text, font=(FONT_FAMILY, 9, "bold"),
                fg=TEXT_MUTED, bg=BG_CARD, padx=12, pady=6
            )
            lbl.pack(side="left", expand=True, fill="x", padx=(0 if idx == 1 else 6, 0))
            self.step_labels.append(lbl)

    def _update_step_indicator(self, step):
        self.current_step = step
        for idx, lbl in enumerate(self.step_labels, start=1):
            if idx == step:
                lbl.config(bg=ACCENT, fg="#ffffff")
            elif idx < step:
                lbl.config(bg="#132a24", fg=SUCCESS)
            else:
                lbl.config(bg=BG_CARD, fg=TEXT_MUTED)

    def _clear_content(self):
        for w in self.content.winfo_children():
            w.destroy()

    # ------------------------------------------------------------------
    # STEP 1: PERMISSIONS & INSTALL SETTINGS
    # ------------------------------------------------------------------
    def show_step_1(self):
        self._update_step_indicator(1)
        self._clear_content()

        tk.Label(
            self.content, text="CLIP'i Bilgisayarınıza Kurun",
            font=(FONT_FAMILY, 15, "bold"), fg=TEXT_PRIMARY, bg=BG_ROOT
        ).pack(anchor="w")

        tk.Label(
            self.content,
            text="Tek tıkla videoları panoya kopyalamak için arka plan servisini ve tarayıcı eklentisini hazırlayın.",
            font=(FONT_FAMILY, 9.5), fg=TEXT_SECONDARY, bg=BG_ROOT, wraplength=580, justify="left"
        ).pack(anchor="w", pady=(2, 14))

        # Install Path Card
        path_card = tk.Frame(self.content, bg=BG_CARD, highlightbackground=BORDER_SUBTLE, highlightthickness=1, padx=14, pady=12)
        path_card.pack(fill="x", pady=(0, 12))

        tk.Label(
            path_card, text="KURULUM KLASÖRÜ", font=(FONT_FAMILY, 8, "bold"),
            fg=ACCENT_SOFT, bg=BG_CARD
        ).pack(anchor="w", pady=(0, 6))

        path_row = tk.Frame(path_card, bg=BG_CARD)
        path_row.pack(fill="x")

        entry = tk.Entry(
            path_row, textvariable=self.install_dir, font=(FONT_FAMILY, 9.5),
            bg="#090d16", fg=TEXT_PRIMARY, insertbackground=TEXT_PRIMARY,
            relief="flat", highlightbackground=BORDER_SUBTLE, highlightthickness=1
        )
        entry.pack(side="left", fill="x", expand=True, ipady=6, padx=(0, 8))

        tk.Button(
            path_row, text="Değiştir...", font=(FONT_FAMILY, 9),
            bg=BG_CARD_ALT, fg=TEXT_PRIMARY, activebackground="#242e47",
            activeforeground=TEXT_PRIMARY, relief="flat", padx=12, pady=5,
            cursor="hand2", command=self._browse_dir
        ).pack(side="right")

        # Permissions Card
        perm_card = tk.Frame(self.content, bg=BG_CARD, highlightbackground=BORDER_SUBTLE, highlightthickness=1, padx=14, pady=12)
        perm_card.pack(fill="x", pady=(0, 16))

        tk.Label(
            perm_card, text="GEREKLİ İZİNLER VE SİSTEM ENTEGRASYONU",
            font=(FONT_FAMILY, 8, "bold"), fg=ACCENT_SOFT, bg=BG_CARD
        ).pack(anchor="w", pady=(0, 8))

        self._make_perm_row(
            perm_card, self.var_autostart,
            "Bilgisayar Açıldığında Otomatik Başlat",
            "Uygulamayı kaldırmadığınız sürece her açılışta arka planda sessizce hazır bekler."
        )
        self._make_perm_row(
            perm_card, self.var_shortcut,
            "Masaüstü Kısayolu Oluştur",
            "Servisi tek tıkla açıp kapatabilmeniz için masaüstüne CLIP kısayolu ekler."
        )
        if IS_WINDOWS:
            self._make_perm_row(
                perm_card, self.var_uninstall_reg,
                "Windows Uygulamalar Listesine Ekle",
                "İstediğiniz zaman Windows Ayarlar > Uygulamalar üzerinden tek tıkla kaldırabilirsiniz."
            )

        # Bottom Actions
        bottom = tk.Frame(self.content, bg=BG_ROOT)
        bottom.pack(side="bottom", fill="x", pady=(8, 0))

        # Check if already installed
        if os.path.exists(os.path.join(self.install_dir.get(), helper_binary_name())):
            tk.Button(
                bottom, text="🗑️ Mevcut Kurulumu Kaldır", font=(FONT_FAMILY, 9),
                bg=BG_CARD, fg="#f87171", activebackground="#2b141a", activeforeground="#fca5a5",
                relief="flat", padx=12, pady=10, cursor="hand2",
                command=self._switch_to_uninstall
            ).pack(side="left")

        tk.Button(
            bottom, text="⚡ İzinleri Onayla ve Kur →", font=(FONT_FAMILY, 10.5, "bold"),
            bg=ACCENT, fg="#ffffff", activebackground=ACCENT_HOVER, activeforeground="#ffffff",
            relief="flat", padx=22, pady=10, cursor="hand2",
            command=self.start_install
        ).pack(side="right")

    def _make_perm_row(self, parent, var, title, desc):
        row = tk.Frame(parent, bg=BG_CARD)
        row.pack(fill="x", pady=4)
        chk = tk.Checkbutton(
            row, text=title, variable=var, font=(FONT_FAMILY, 9.5, "bold"),
            fg=TEXT_PRIMARY, bg=BG_CARD, selectcolor="#1e1b4b",
            activebackground=BG_CARD, activeforeground=TEXT_PRIMARY, cursor="hand2"
        )
        chk.pack(anchor="w")
        tk.Label(
            row, text=desc, font=(FONT_FAMILY, 8.5), fg=TEXT_SECONDARY,
            bg=BG_CARD, padx=22
        ).pack(anchor="w")

    def _browse_dir(self):
        chosen = filedialog.askdirectory(initialdir=self.install_dir.get())
        if chosen:
            self.install_dir.set(chosen)

    def _switch_to_uninstall(self):
        self.uninstall_mode = True
        self.step_bar.pack_forget()
        self.content.pack_forget()
        self._build_uninstall_view()

    # ------------------------------------------------------------------
    # STEP 2: INSTALLING
    # ------------------------------------------------------------------
    def start_install(self):
        self._update_step_indicator(2)
        self._clear_content()

        tk.Label(
            self.content, text="CLIP Kuruluyor...",
            font=(FONT_FAMILY, 15, "bold"), fg=TEXT_PRIMARY, bg=BG_ROOT
        ).pack(anchor="w", pady=(10, 4))

        self.lbl_progress_status = tk.Label(
            self.content, text="Hazırlanıyor...", font=(FONT_FAMILY, 10),
            fg=ACCENT_SOFT, bg=BG_ROOT
        )
        self.lbl_progress_status.pack(anchor="w", pady=(0, 16))

        # Custom Progress Bar
        self.prog_canvas = tk.Canvas(self.content, height=12, bg=BG_CARD, highlightthickness=1, highlightbackground=BORDER_SUBTLE)
        self.prog_canvas.pack(fill="x", pady=(0, 18))
        self.prog_fill = self.prog_canvas.create_rectangle(0, 0, 0, 14, fill=ACCENT, width=0)

        # Log Box
        self.log_box = tk.Text(
            self.content, height=12, bg=BG_CARD, fg=TEXT_SECONDARY,
            font=("Consolas" if IS_WINDOWS else "Menlo", 9),
            relief="flat", highlightbackground=BORDER_SUBTLE, highlightthickness=1,
            padx=12, pady=10, state="disabled"
        )
        self.log_box.pack(fill="both", expand=True)

        threading.Thread(target=self._run_install_worker, daemon=True).start()

    def _set_progress(self, pct, status_text, log_line=None):
        def _ui():
            self.lbl_progress_status.config(text=status_text)
            w = self.prog_canvas.winfo_width() or 580
            self.prog_canvas.coords(self.prog_fill, 0, 0, int(w * (pct / 100.0)), 14)
            if log_line:
                self.log_box.config(state="normal")
                self.log_box.insert("end", f"• {log_line}\n")
                self.log_box.see("end")
                self.log_box.config(state="disabled")
        self.after(0, _ui)

    def _run_install_worker(self):
        target_dir = self.install_dir.get().strip() or default_install_dir()
        ext_dir = os.path.join(target_dir, "extension")
        helper_name = helper_binary_name()
        target_helper = os.path.join(target_dir, helper_name)

        try:
            self._set_progress(15, "Mevcut servis durduruluyor...", "Çalışan eski CLIP süreçleri kontrol ediliyor...")
            stop_running_helper()
            time.sleep(0.4)

            self._set_progress(35, "Klasörler hazırlanıyor...", f"Hedef klasör: {target_dir}")
            os.makedirs(target_dir, exist_ok=True)
            if os.path.exists(ext_dir):
                shutil.rmtree(ext_dir, ignore_errors=True)

            # Copy extension files
            self._set_progress(55, "Tarayıcı eklentisi yükleniyor...", "Eklenti dosyaları (manifest, background, content, popup) kopyalanıyor...")
            src_ext = os.path.join(PAYLOAD_DIR, "extension")
            if os.path.exists(src_ext):
                shutil.copytree(src_ext, ext_dir)
            else:
                # Fallback if running from repo directly
                os.makedirs(ext_dir, exist_ok=True)
                for item in ["manifest.json", "background", "content", "popup", "icons"]:
                    s = os.path.join(BASE_DIR, item)
                    d = os.path.join(ext_dir, item)
                    if os.path.isdir(s):
                        shutil.copytree(s, d)
                    elif os.path.isfile(s):
                        shutil.copy2(s, d)

            # Copy helper binary
            self._set_progress(70, "Masaüstü servisi kuruluyor...", f"{helper_name} yerleştiriliyor...")
            src_helper = os.path.join(PAYLOAD_DIR, helper_name)
            if os.path.exists(src_helper):
                shutil.copy2(src_helper, target_helper)
                if IS_MAC:
                    os.chmod(target_helper, 0o755)

            # Copy uninstaller / self
            if IS_FROZEN:
                if IS_WINDOWS:
                    uninst_exe = os.path.join(target_dir, "CLIP-Uninstaller.exe")
                    shutil.copy2(sys.executable, uninst_exe)
                    if self.var_uninstall_reg.get():
                        register_uninstaller_windows(target_dir, uninst_exe)
                elif IS_MAC:
                    uninst_cmd = os.path.join(target_dir, "CLIP Kaldır.command")
                    with open(uninst_cmd, "w", encoding="utf-8") as f:
                        f.write(f'#!/bin/bash\n"{sys.executable}" --uninstall\n')
                    os.chmod(uninst_cmd, 0o755)

            # Autostart & Shortcut
            self._set_progress(85, "İzinler ve otomatik başlatma ayarlanıyor...", "Sistem başlangıcına ekleniyor...")
            configure_autostart(target_helper, enable=self.var_autostart.get())
            configure_desktop_shortcut(target_dir, target_helper, enable=self.var_shortcut.get())

            # Launch Helper
            self._set_progress(95, "CLIP servisi başlatılıyor...", "Arka plan servisi başlatılıyor (127.0.0.1:48123)...")
            if os.path.exists(target_helper):
                if IS_WINDOWS:
                    subprocess.Popen([target_helper], cwd=target_dir, **_SUBPROCESS_FLAGS)
                elif IS_MAC and not self.var_autostart.get():
                    subprocess.Popen([target_helper], cwd=target_dir, start_new_session=True)

            healthy = False
            for _ in range(16):
                if check_health():
                    healthy = True
                    break
                time.sleep(0.3)

            self._set_progress(100, "Kurulum tamamlandı!", "Servis aktif ve hazır." if healthy else "Kurulum tamamlandı.")
            time.sleep(0.4)
            self.after(0, lambda: self.show_step_3(ext_dir, healthy))

        except Exception as e:
            self.after(0, lambda: messagebox.showerror("Kurulum Hatası", f"Kurulum sırasında bir hata oluştu:\n{e}"))
            self.after(0, self.show_step_1)

    # ------------------------------------------------------------------
    # STEP 3: POST-INSTALL GUIDE (EXTENSION SETUP)
    # ------------------------------------------------------------------
    def show_step_3(self, ext_dir, healthy):
        self._update_step_indicator(3)
        self._clear_content()

        # Copy extension path to clipboard automatically for convenience
        try:
            self.clipboard_clear()
            self.clipboard_append(ext_dir)
        except Exception:
            pass

        top_row = tk.Frame(self.content, bg=BG_ROOT)
        top_row.pack(fill="x", pady=(2, 10))

        tk.Label(
            top_row, text="Kurulum Tamamlandı! ⚡",
            font=(FONT_FAMILY, 15, "bold"), fg=TEXT_PRIMARY, bg=BG_ROOT
        ).pack(side="left")

        status_bg = "#132a24" if healthy else "#2b1d14"
        status_fg = SUCCESS if healthy else "#fbbf24"
        status_txt = "● Servis Aktif (Port 48123)" if healthy else "● Servis Hazırlanıyor"
        tk.Label(
            top_row, text=status_txt, font=(FONT_FAMILY, 8.5, "bold"),
            fg=status_fg, bg=status_bg, padx=10, pady=4
        ).pack(side="right")

        # Extension Guide Card
        guide_card = tk.Frame(self.content, bg=BG_CARD, highlightbackground=ACCENT, highlightthickness=1, padx=16, pady=14)
        guide_card.pack(fill="x", pady=(0, 12))

        tk.Label(
            guide_card, text="SON ADIM: TARAYICI EKLENTİSİNİ EKLEYİN",
            font=(FONT_FAMILY, 9, "bold"), fg=ACCENT_SOFT, bg=BG_CARD
        ).pack(anchor="w", pady=(0, 8))

        steps_text = (
            "1. Tarayıcınızda (Chrome, Brave veya Edge) Eklentiler sayfasını açın:\n"
            "    chrome://extensions  (veya  brave://extensions  /  edge://extensions)\n\n"
            "2. Sayfanın sağ üst köşesindeki 'Geliştirici Modu' (Developer Mode) anahtarını açın.\n\n"
            "3. Sol üstte beliren 'Paketlenmemiş Öğe Yükle' (Load Unpacked) butonuna tıklayın\n"
            "    ve aşağıdaki klasörü seçin (yol panonuza otomatik kopyalandı!):"
        )
        tk.Label(
            guide_card, text=steps_text, font=(FONT_FAMILY, 9.5),
            fg=TEXT_PRIMARY, bg=BG_CARD, justify="left"
        ).pack(anchor="w")

        path_pill = tk.Label(
            guide_card, text=ext_dir, font=("Consolas" if IS_WINDOWS else "Menlo", 8.5),
            fg=ACCENT_SOFT, bg="#090d16", padx=10, pady=6, anchor="w"
        )
        path_pill.pack(fill="x", pady=(10, 12))

        btn_row = tk.Frame(guide_card, bg=BG_CARD)
        btn_row.pack(fill="x")

        tk.Button(
            btn_row, text="🌐 Eklentiler Sayfasını Aç", font=(FONT_FAMILY, 9, "bold"),
            bg="#2563eb", fg="#ffffff", activebackground="#1d4ed8", activeforeground="#ffffff",
            relief="flat", padx=12, pady=7, cursor="hand2",
            command=lambda: self._open_extensions_page(ext_dir)
        ).pack(side="left", padx=(0, 8))

        tk.Button(
            btn_row, text="📋 Yolu Kopyala", font=(FONT_FAMILY, 9),
            bg=BG_CARD_ALT, fg=TEXT_PRIMARY, activebackground="#242e47", activeforeground=TEXT_PRIMARY,
            relief="flat", padx=12, pady=7, cursor="hand2",
            command=lambda: self._copy_ext_path(ext_dir)
        ).pack(side="left", padx=(0, 8))

        tk.Button(
            btn_row, text="📁 Klasörü Aç", font=(FONT_FAMILY, 9),
            bg=BG_CARD_ALT, fg=TEXT_PRIMARY, activebackground="#242e47", activeforeground=TEXT_PRIMARY,
            relief="flat", padx=12, pady=7, cursor="hand2",
            command=lambda: open_path_native(ext_dir)
        ).pack(side="left")

        # Persistence Info
        tray_where = "üst menü çubuğunda" if IS_MAC else "sağ alt sistem tepsisinde (Yukarı Ok ^)"
        tk.Label(
            self.content,
            text=f"CLIP artık bilgisayarınız her açıldığında arka planda otomatik çalışacaktır. "
                 f"İstediğiniz zaman {tray_where} tek tıkla açıp kapatabilirsiniz.",
            font=(FONT_FAMILY, 8.5), fg=TEXT_SECONDARY, bg=BG_ROOT, wraplength=580, justify="left"
        ).pack(anchor="w", pady=(2, 0))

        bottom = tk.Frame(self.content, bg=BG_ROOT)
        bottom.pack(side="bottom", fill="x")

        tk.Button(
            bottom, text="✓ Anladım, Kurulumu Bitir", font=(FONT_FAMILY, 10, "bold"),
            bg=SUCCESS, fg="#052e16", activebackground="#059669", activeforeground="#ffffff",
            relief="flat", padx=22, pady=10, cursor="hand2",
            command=self.destroy
        ).pack(side="right")

    def _copy_ext_path(self, ext_dir):
        self.clipboard_clear()
        self.clipboard_append(ext_dir)
        messagebox.showinfo("CLIP", f"Eklenti klasör yolu panoya kopyalandı:\n\n{ext_dir}")

    def _open_extensions_page(self, ext_dir):
        self.clipboard_clear()
        self.clipboard_append(ext_dir)
        try:
            webbrowser.open("chrome://extensions")
        except Exception:
            pass

    # ------------------------------------------------------------------
    # UNINSTALL VIEW
    # ------------------------------------------------------------------
    def _build_uninstall_view(self):
        frame = tk.Frame(self.shell, bg=BG_ROOT)
        frame.pack(fill="both", expand=True, padx=24, pady=20)

        tk.Label(
            frame, text="CLIP'i Kaldır", font=(FONT_FAMILY, 15, "bold"),
            fg=TEXT_PRIMARY, bg=BG_ROOT
        ).pack(anchor="w", pady=(0, 8))

        tk.Label(
            frame,
            text="Arka plan servisi durdurulacak, otomatik başlatma izni silinecek ve kurulum klasörü bilgisayarınızdan tamamen kaldırılacaktır.",
            font=(FONT_FAMILY, 9.5), fg=TEXT_SECONDARY, bg=BG_ROOT, wraplength=440, justify="left"
        ).pack(anchor="w", pady=(0, 18))

        self.lbl_uninst_status = tk.Label(frame, text="", font=(FONT_FAMILY, 9), fg=ACCENT_SOFT, bg=BG_ROOT)
        self.lbl_uninst_status.pack(anchor="w")

        btn_row = tk.Frame(frame, bg=BG_ROOT)
        btn_row.pack(side="bottom", fill="x")

        tk.Button(
            btn_row, text="İptal", font=(FONT_FAMILY, 9.5),
            bg=BG_CARD, fg=TEXT_PRIMARY, activebackground=BG_CARD_ALT, activeforeground=TEXT_PRIMARY,
            relief="flat", padx=16, pady=9, cursor="hand2", command=self.destroy
        ).pack(side="left")

        tk.Button(
            btn_row, text="🗑️ Evet, CLIP'i Kaldır", font=(FONT_FAMILY, 9.5, "bold"),
            bg=DANGER, fg="#ffffff", activebackground="#dc2626", activeforeground="#ffffff",
            relief="flat", padx=18, pady=9, cursor="hand2", command=self._perform_uninstall
        ).pack(side="right")

    def _perform_uninstall(self):
        target_dir = self.install_dir.get().strip() or default_install_dir()
        if IS_FROZEN and os.path.exists(os.path.join(os.path.dirname(sys.executable), helper_binary_name())):
            target_dir = os.path.dirname(sys.executable)

        self.lbl_uninst_status.config(text="Servis durduruluyor ve kayıtlar temizleniyor...")
        self.update()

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
                # Self-delete safe cleanup via cmd after process exits
                subprocess.Popen(
                    ["cmd", "/c", f'ping 127.0.0.1 -n 2 >nul & rmdir /s /q "{target_dir}"'],
                    **_SUBPROCESS_FLAGS
                )
            else:
                shutil.rmtree(target_dir, ignore_errors=True)

        messagebox.showinfo("CLIP", "CLIP bilgisayarınızdan başarıyla kaldırıldı.")
        self.destroy()


if __name__ == "__main__":
    uninstall = "--uninstall" in sys.argv
    app = CustomInstallerApp(uninstall_mode=uninstall)
    app.mainloop()
