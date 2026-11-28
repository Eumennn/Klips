"""
CLIP — Özel Tasarım Kurulum & Kaldırma Sihirbazı (Windows & macOS)
CLIP web sitesiyle birebir uyumlu (#08070c / #9c3f82 / #36d399) modern arayüz.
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
import tkinter as tk
from tkinter import filedialog, messagebox

APP_VERSION = "2.1.5"
IS_WINDOWS = sys.platform.startswith("win")
IS_MAC = sys.platform == "darwin"
IS_FROZEN = getattr(sys, "frozen", False)

# Enable crisp High-DPI rendering on Windows
if IS_WINDOWS:
    try:
        import ctypes
        ctypes.windll.shcore.SetProcessDpiAwareness(1)
    except Exception:
        try:
            ctypes.windll.user32.SetProcessDPIAware()
        except Exception:
            pass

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

# CLIP Website Palette
BG_GROUND = "#08070c"
BG_CARD = "#121018"
BG_CARD_2 = "#17141e"
BORDER = "#272233"
BORDER_ACCENT = "#58244b"
PLUM_DARK = "#3b1046"
PLUM = "#9c3f82"
PLUM_HOVER = "#b04b94"
ROSE_SOFT = "#e8b8d8"
TEXT_MAIN = "#f3f1f6"
TEXT_SOFT = "#a39dac"
TEXT_DIM = "#716b7a"
MINT = "#36d399"
MINT_BG = "#112822"
MINT_TEXT = "#aef5d4"
DANGER = "#ef4444"
DANGER_BG = "#2a1218"

FONT = "SF Pro Display" if IS_MAC else "Segoe UI"
MONO = "Menlo" if IS_MAC else "Consolas"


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


# ----------------------------------------------------------------------
# CUSTOM CANVAS UI PRIMITIVES (Rounded Pills, Toggle Switches, Cards)
# ----------------------------------------------------------------------
def draw_rounded_rect(canvas, x1, y1, x2, y2, r, **kwargs):
    pts = [
        x1 + r, y1, x2 - r, y1, x2, y1, x2, y1 + r,
        x2, y2 - r, x2, y2, x2 - r, y2, x1 + r, y2,
        x1, y2, x1, y2 - r, x1, y1 + r, x1, y1
    ]
    return canvas.create_polygon(pts, smooth=True, **kwargs)


class PillButton(tk.Canvas):
    def __init__(self, parent, text, command=None, bg_color=PLUM, hover_color=PLUM_HOVER,
                 fg_color="#ffffff", border_color="", width=180, height=40, font_size=10,
                 bold=True, parent_bg=BG_GROUND):
        super().__init__(parent, width=width, height=height, bg=parent_bg, highlightthickness=0, cursor="hand2")
        self.command = command
        self.bg_color = bg_color
        self.hover_color = hover_color
        self.fg_color = fg_color
        self.border_color = border_color
        self.w = width
        self.h = height
        self.text = text
        self.font = (FONT, font_size, "bold" if bold else "normal")
        self._draw(bg_color)
        self.bind("<Enter>", lambda e: self._draw(self.hover_color))
        self.bind("<Leave>", lambda e: self._draw(self.bg_color))
        self.bind("<Button-1>", lambda e: self.command() if self.command else None)

    def _draw(self, fill):
        self.delete("all")
        r = min(self.h // 2, 18)
        outline = self.border_color if self.border_color else fill
        draw_rounded_rect(self, 1, 1, self.w - 1, self.h - 1, r, fill=fill, outline=outline, width=1)
        self.create_text(self.w // 2, self.h // 2, text=self.text, fill=self.fg_color, font=self.font)


class ToggleSwitch(tk.Canvas):
    def __init__(self, parent, variable, bg=BG_CARD):
        super().__init__(parent, width=44, height=24, bg=bg, highlightthickness=0, cursor="hand2")
        self.var = variable
        self._draw()
        self.bind("<Button-1>", self._toggle)

    def _toggle(self, event=None):
        self.var.set(not self.var.get())
        self._draw()

    def _draw(self):
        self.delete("all")
        on = self.var.get()
        track = PLUM if on else "#2a2438"
        draw_rounded_rect(self, 1, 2, 43, 22, 10, fill=track, outline=BORDER if not on else PLUM)
        kx = 24 if on else 4
        self.create_oval(kx, 4, kx + 16, 20, fill="#ffffff", outline="")


def draw_clip_logo(canvas, size=32):
    draw_rounded_rect(canvas, 0, 0, size, size, 9, fill=PLUM, outline="")
    # Minimalist scissor mark
    s = size / 24.0
    canvas.create_oval(4 * s, 4 * s, 9 * s, 9 * s, outline="#ffffff", width=2)
    canvas.create_oval(4 * s, 15 * s, 9 * s, 20 * s, outline="#ffffff", width=2)
    canvas.create_line(19 * s, 5 * s, 8.5 * s, 15.5 * s, fill="#ffffff", width=2, capstyle="round")
    canvas.create_line(14 * s, 14 * s, 19 * s, 19 * s, fill="#ffffff", width=2, capstyle="round")
    canvas.create_line(8.5 * s, 8.5 * s, 12 * s, 12 * s, fill="#ffffff", width=2, capstyle="round")


# ----------------------------------------------------------------------
# MAIN INSTALLER APPLICATION
# ----------------------------------------------------------------------
class CustomInstallerApp(tk.Tk):
    def __init__(self, uninstall_mode=False):
        super().__init__()
        self.uninstall_mode = uninstall_mode
        self.install_dir = tk.StringVar(value=default_install_dir())
        self.var_autostart = tk.BooleanVar(value=True)
        self.var_shortcut = tk.BooleanVar(value=True)
        self.var_uninstall_reg = tk.BooleanVar(value=True)
        self._drag_x = 0
        self._drag_y = 0

        self.title(f"CLIP v{APP_VERSION}")
        self.configure(bg=BORDER)

        w, h = (520, 320) if uninstall_mode else (680, 580)
        x = (self.winfo_screenwidth() // 2) - (w // 2)
        y = (self.winfo_screenheight() // 2) - (h // 2)
        self.geometry(f"{w}x{h}+{x}+{y}")
        self.resizable(False, False)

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

        self.shell = tk.Frame(self, bg=BG_GROUND)
        self.shell.pack(fill="both", expand=True, padx=1, pady=1)

        self._build_topbar()
        if self.uninstall_mode:
            self._build_uninstall_view()
        else:
            self._build_stepper()
            self.body = tk.Frame(self.shell, bg=BG_GROUND)
            self.body.pack(fill="both", expand=True, padx=28, pady=(8, 24))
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
        self.geometry(f"+{self.winfo_x() + (event.x - self._drag_x)}+{self.winfo_y() + (event.y - self._drag_y)}")

    def _build_topbar(self):
        bar = tk.Frame(self.shell, bg=BG_GROUND, height=56)
        bar.pack(fill="x", padx=24, pady=(8, 0))
        bar.pack_propagate(False)
        bar.bind("<Button-1>", self._start_drag)
        bar.bind("<B1-Motion>", self._on_drag)

        left = tk.Frame(bar, bg=BG_GROUND)
        left.pack(side="left", pady=10)
        left.bind("<Button-1>", self._start_drag)
        left.bind("<B1-Motion>", self._on_drag)

        logo = tk.Canvas(left, width=30, height=30, bg=BG_GROUND, highlightthickness=0)
        logo.pack(side="left", padx=(0, 10))
        draw_clip_logo(logo, 30)

        lbl = tk.Label(left, text="CLIP", font=(FONT, 13, "bold"), fg=TEXT_MAIN, bg=BG_GROUND)
        lbl.pack(side="left")
        lbl.bind("<Button-1>", self._start_drag)
        lbl.bind("<B1-Motion>", self._on_drag)

        ver = tk.Label(left, text=f"v{APP_VERSION}", font=(FONT, 8, "bold"), fg=ROSE_SOFT, bg=BG_CARD_2, padx=8, pady=2)
        ver.pack(side="left", padx=(8, 0))

        # Subtle window controls
        right = tk.Frame(bar, bg=BG_GROUND)
        right.pack(side="right", pady=10)

        if IS_WINDOWS:
            b_min = tk.Label(right, text="—", font=(FONT, 10), fg=TEXT_DIM, bg=BG_GROUND, padx=10, pady=4, cursor="hand2")
            b_min.pack(side="left")
            b_min.bind("<Enter>", lambda e: b_min.config(fg=TEXT_MAIN, bg=BG_CARD_2))
            b_min.bind("<Leave>", lambda e: b_min.config(fg=TEXT_DIM, bg=BG_GROUND))
            b_min.bind("<Button-1>", lambda e: self._minimize_window())

        b_close = tk.Label(right, text="✕", font=(FONT, 10), fg=TEXT_DIM, bg=BG_GROUND, padx=10, pady=4, cursor="hand2")
        b_close.pack(side="left")
        b_close.bind("<Enter>", lambda e: b_close.config(fg="#ffffff", bg=DANGER))
        b_close.bind("<Leave>", lambda e: b_close.config(fg=TEXT_DIM, bg=BG_GROUND))
        b_close.bind("<Button-1>", lambda e: self.destroy())

        # Hairline divider
        tk.Frame(self.shell, bg=BORDER, height=1).pack(fill="x")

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

    def _build_stepper(self):
        self.stepper = tk.Frame(self.shell, bg=BG_GROUND)
        self.stepper.pack(fill="x", padx=28, pady=(16, 4))
        self.step_pills = []
        for idx, title in enumerate(["01  İzinler", "02  Kurulum", "03  Eklenti"], start=1):
            pill = tk.Label(
                self.stepper, text=title, font=(FONT, 9, "bold"),
                fg=TEXT_DIM, bg=BG_CARD, padx=14, pady=7
            )
            pill.pack(side="left", expand=True, fill="x", padx=(0 if idx == 1 else 8, 0))
            self.step_pills.append(pill)

    def _set_step(self, step):
        for idx, pill in enumerate(self.step_pills, start=1):
            if idx == step:
                pill.config(bg=PLUM, fg="#ffffff")
            elif idx < step:
                pill.config(bg=MINT_BG, fg=MINT)
            else:
                pill.config(bg=BG_CARD, fg=TEXT_DIM)

    def _clear_body(self):
        for w in self.body.winfo_children():
            w.destroy()

    # ------------------------------------------------------------------
    # STEP 1: PERMISSIONS & FOLDER
    # ------------------------------------------------------------------
    def show_step_1(self):
        self._set_step(1)
        self._clear_body()

        tk.Label(
            self.body, text="Copy videos. Not links.",
            font=(FONT, 17, "bold"), fg=TEXT_MAIN, bg=BG_GROUND
        ).pack(anchor="w", pady=(4, 2))

        tk.Label(
            self.body,
            text="Masaüstü servisini kurun, başlangıç izinlerini onaylayın ve eklentiyi tarayıcınıza ekleyin.",
            font=(FONT, 10), fg=TEXT_SOFT, bg=BG_GROUND
        ).pack(anchor="w", pady=(0, 14))

        # Install Folder Card
        path_card = tk.Frame(self.body, bg=BG_CARD, highlightbackground=BORDER, highlightthickness=1, padx=16, pady=12)
        path_card.pack(fill="x", pady=(0, 12))

        tk.Label(path_card, text="KURULUM KONUMU", font=(FONT, 8, "bold"), fg=ROSE_SOFT, bg=BG_CARD).pack(anchor="w", pady=(0, 6))

        prow = tk.Frame(path_card, bg=BG_CARD)
        prow.pack(fill="x")

        self.lbl_path = tk.Label(
            prow, textvariable=self.install_dir, font=(MONO, 9),
            fg=TEXT_MAIN, bg=BG_CARD_2, anchor="w", padx=12, pady=8
        )
        self.lbl_path.pack(side="left", fill="x", expand=True, padx=(0, 10))

        PillButton(
            prow, "Değiştir", command=self._browse_dir,
            bg_color=BG_CARD_2, hover_color="#251f33", fg_color=TEXT_MAIN,
            border_color=BORDER, width=96, height=34, font_size=9, bold=False, parent_bg=BG_CARD
        ).pack(side="right")

        # Permissions Card
        perm_card = tk.Frame(self.body, bg=BG_CARD, highlightbackground=BORDER, highlightthickness=1, padx=16, pady=10)
        perm_card.pack(fill="x", pady=(0, 14))

        tk.Label(perm_card, text="İZİNLER & OTOMATİK ÇALIŞMA", font=(FONT, 8, "bold"), fg=ROSE_SOFT, bg=BG_CARD).pack(anchor="w", pady=(0, 6))

        self._perm_switch_row(
            perm_card, self.var_autostart,
            "Bilgisayar Açıldığında Otomatik Başlat",
            "Kaldırmadığınız sürece her açılışta arka planda hazır bekler."
        )
        tk.Frame(perm_card, bg=BORDER, height=1).pack(fill="x", pady=6)
        self._perm_switch_row(
            perm_card, self.var_shortcut,
            "Masaüstü Kısayolu Oluştur",
            "Servisi tek tıkla açıp kapatmak için masaüstüne CLIP ekler."
        )
        if IS_WINDOWS:
            tk.Frame(perm_card, bg=BORDER, height=1).pack(fill="x", pady=6)
            self._perm_switch_row(
                perm_card, self.var_uninstall_reg,
                "Windows Uygulamalar Listesine Kaydet",
                "İstediğinizde Ayarlar > Uygulamalar üzerinden temizce kaldırın."
            )

        # Bottom CTA Row
        bottom = tk.Frame(self.body, bg=BG_GROUND)
        bottom.pack(side="bottom", fill="x")

        if os.path.exists(os.path.join(self.install_dir.get(), helper_binary_name())):
            PillButton(
                bottom, "Mevcut Kurulumu Kaldır", command=self._switch_to_uninstall,
                bg_color=DANGER_BG, hover_color="#3f1720", fg_color="#fca5a5",
                border_color="#5c212c", width=185, height=40, font_size=9, bold=True, parent_bg=BG_GROUND
            ).pack(side="left")

        PillButton(
            bottom, "İzinleri Onayla ve Kur  →", command=self.start_install,
            bg_color=PLUM, hover_color=PLUM_HOVER, fg_color="#ffffff",
            width=225, height=42, font_size=10, bold=True, parent_bg=BG_GROUND
        ).pack(side="right")

    def _perm_switch_row(self, parent, var, title, desc):
        row = tk.Frame(parent, bg=BG_CARD)
        row.pack(fill="x", pady=2)

        txt = tk.Frame(row, bg=BG_CARD)
        txt.pack(side="left", fill="x", expand=True)
        tk.Label(txt, text=title, font=(FONT, 10, "bold"), fg=TEXT_MAIN, bg=BG_CARD).pack(anchor="w")
        tk.Label(txt, text=desc, font=(FONT, 9), fg=TEXT_SOFT, bg=BG_CARD).pack(anchor="w")

        sw = ToggleSwitch(row, var, bg=BG_CARD)
        sw.pack(side="right", padx=(12, 0))

    def _browse_dir(self):
        chosen = filedialog.askdirectory(initialdir=self.install_dir.get())
        if chosen:
            self.install_dir.set(chosen)

    def _switch_to_uninstall(self):
        self.uninstall_mode = True
        self.stepper.pack_forget()
        self.body.pack_forget()
        self._build_uninstall_view()

    # ------------------------------------------------------------------
    # STEP 2: INSTALLING
    # ------------------------------------------------------------------
    def start_install(self):
        self._set_step(2)
        self._clear_body()

        tk.Label(
            self.body, text="CLIP Kuruluyor...",
            font=(FONT, 17, "bold"), fg=TEXT_MAIN, bg=BG_GROUND
        ).pack(anchor="w", pady=(8, 4))

        self.lbl_status = tk.Label(
            self.body, text="Hazırlanıyor...", font=(FONT, 10),
            fg=ROSE_SOFT, bg=BG_GROUND
        )
        self.lbl_status.pack(anchor="w", pady=(0, 16))

        self.prog = tk.Canvas(self.body, height=10, bg=BG_CARD, highlightthickness=0)
        self.prog.pack(fill="x", pady=(0, 18))
        draw_rounded_rect(self.prog, 0, 0, 624, 10, 5, fill=BG_CARD_2, outline=BORDER)
        self.prog_bar = self.prog.create_rectangle(0, 0, 0, 10, fill=PLUM, width=0)

        card = tk.Frame(self.body, bg=BG_CARD, highlightbackground=BORDER, highlightthickness=1, padx=14, pady=12)
        card.pack(fill="both", expand=True)

        self.log_box = tk.Text(
            card, bg=BG_CARD, fg=TEXT_SOFT, font=(MONO, 9),
            relief="flat", bd=0, state="disabled", wrap="word"
        )
        self.log_box.pack(fill="both", expand=True)

        threading.Thread(target=self._run_install_worker, daemon=True).start()

    def _set_progress(self, pct, status_text, log_line=None):
        def _ui():
            self.lbl_status.config(text=status_text)
            w = self.prog.winfo_width() or 620
            self.prog.coords(self.prog_bar, 0, 0, int(w * (pct / 100.0)), 10)
            if log_line:
                self.log_box.config(state="normal")
                self.log_box.insert("end", f"› {log_line}\n")
                self.log_box.see("end")
                self.log_box.config(state="disabled")
        self.after(0, _ui)

    def _run_install_worker(self):
        target_dir = self.install_dir.get().strip() or default_install_dir()
        ext_dir = os.path.join(target_dir, "extension")
        helper_name = helper_binary_name()
        target_helper = os.path.join(target_dir, helper_name)

        try:
            self._set_progress(15, "Eski servis durduruluyor...", "Port 48123 ve aktif süreçler temizleniyor...")
            stop_running_helper()
            time.sleep(0.4)

            self._set_progress(35, "Kurulum klasörü hazırlanıyor...", f"Hedef: {target_dir}")
            os.makedirs(target_dir, exist_ok=True)
            if os.path.exists(ext_dir):
                shutil.rmtree(ext_dir, ignore_errors=True)

            self._set_progress(55, "Tarayıcı eklentisi kopyalanıyor...", "manifest, content, background, popup ve ikonlar yerleştiriliyor...")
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

            self._set_progress(72, "Masaüstü servisi kuruluyor...", f"{helper_name} kopyalanıyor...")
            src_helper = os.path.join(PAYLOAD_DIR, helper_name)
            if os.path.exists(src_helper):
                shutil.copy2(src_helper, target_helper)
                if IS_MAC:
                    os.chmod(target_helper, 0o755)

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

            self._set_progress(86, "İzinler uygulanıyor...", "Otomatik başlatma ve kısayol yapılandırılıyor...")
            configure_autostart(target_helper, enable=self.var_autostart.get())
            configure_desktop_shortcut(target_dir, target_helper, enable=self.var_shortcut.get())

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

            self._set_progress(100, "Kurulum tamamlandı!", "CLIP servisi aktif ve hazır." if healthy else "Kurulum tamamlandı.")
            time.sleep(0.4)
            self.after(0, lambda: self.show_step_3(ext_dir, healthy))

        except Exception as e:
            self.after(0, lambda: messagebox.showerror("Kurulum Hatası", f"Kurulum sırasında bir hata oluştu:\n{e}"))
            self.after(0, self.show_step_1)

    # ------------------------------------------------------------------
    # STEP 3: FINISH & EXTENSION GUIDE
    # ------------------------------------------------------------------
    def show_step_3(self, ext_dir, healthy):
        self._set_step(3)
        self._clear_body()

        try:
            self.clipboard_clear()
            self.clipboard_append(ext_dir)
        except Exception:
            pass

        top = tk.Frame(self.body, bg=BG_GROUND)
        top.pack(fill="x", pady=(4, 12))

        tk.Label(top, text="Kurulum Tamamlandı!", font=(FONT, 17, "bold"), fg=TEXT_MAIN, bg=BG_GROUND).pack(side="left")

        badge_bg = MINT_BG if healthy else "#2b1d14"
        badge_fg = MINT if healthy else "#fbbf24"
        badge_txt = "● Servis Aktif" if healthy else "● Hazırlanıyor"
        tk.Label(top, text=badge_txt, font=(FONT, 9, "bold"), fg=badge_fg, bg=badge_bg, padx=12, pady=5).pack(side="right")

        # Guide Card
        card = tk.Frame(self.body, bg=BG_CARD, highlightbackground=BORDER_ACCENT, highlightthickness=1, padx=18, pady=16)
        card.pack(fill="x", pady=(0, 12))

        tk.Label(card, text="TARAYICI EKLENTİSİNİ EKLEYİN (3 ADIM)", font=(FONT, 8, "bold"), fg=ROSE_SOFT, bg=BG_CARD).pack(anchor="w", pady=(0, 10))

        self._guide_step(card, "1", "Tarayıcıda chrome://extensions (veya brave://extensions) sayfasını açın.")
        self._guide_step(card, "2", "Sağ üstten Geliştirici Modu (Developer Mode) anahtarını açın.")
        self._guide_step(card, "3", "Paketlenmemiş Öğe Yükle'ye basıp aşağıdaki klasörü seçin (kopyalandı!):")

        path_lbl = tk.Label(
            card, text=ext_dir, font=(MONO, 9), fg=ROSE_SOFT,
            bg=BG_GROUND, anchor="w", padx=12, pady=8
        )
        path_lbl.pack(fill="x", pady=(8, 12))

        actions = tk.Frame(card, bg=BG_CARD)
        actions.pack(fill="x")

        PillButton(
            actions, "Eklentileri Aç", command=lambda: self._open_extensions_page(ext_dir),
            bg_color=PLUM, hover_color=PLUM_HOVER, fg_color="#ffffff",
            width=148, height=36, font_size=9, bold=True, parent_bg=BG_CARD
        ).pack(side="left", padx=(0, 8))

        PillButton(
            actions, "Yolu Kopyala", command=lambda: self._copy_ext_path(ext_dir),
            bg_color=BG_CARD_2, hover_color="#251f33", fg_color=TEXT_MAIN,
            border_color=BORDER, width=120, height=36, font_size=9, bold=False, parent_bg=BG_CARD
        ).pack(side="left", padx=(0, 8))

        PillButton(
            actions, "Klasörü Aç", command=lambda: open_path_native(ext_dir),
            bg_color=BG_CARD_2, hover_color="#251f33", fg_color=TEXT_MAIN,
            border_color=BORDER, width=116, height=36, font_size=9, bold=False, parent_bg=BG_CARD
        ).pack(side="left")

        tray_where = "üst menü çubuğunda" if IS_MAC else "sağ alt sistem tepsisinde (Yukarı Ok ^)"
        tk.Label(
            self.body,
            text=f"CLIP artık bilgisayarınız her açıldığında otomatik çalışacaktır. İstediğiniz zaman {tray_where} tek tıkla kontrol edebilirsiniz.",
            font=(FONT, 9), fg=TEXT_SOFT, bg=BG_GROUND, wraplength=610, justify="left"
        ).pack(anchor="w", pady=(2, 0))

        bottom = tk.Frame(self.body, bg=BG_GROUND)
        bottom.pack(side="bottom", fill="x")

        PillButton(
            bottom, "✓  Tamamlandı, Kapat", command=self.destroy,
            bg_color=MINT, hover_color="#2bb885", fg_color="#052e16",
            width=190, height=40, font_size=10, bold=True, parent_bg=BG_GROUND
        ).pack(side="right")

    def _guide_step(self, parent, num, text):
        row = tk.Frame(parent, bg=BG_CARD)
        row.pack(fill="x", pady=3)
        tk.Label(row, text=num, font=(FONT, 8, "bold"), fg=ROSE_SOFT, bg=PLUM_DARK, width=3, pady=2).pack(side="left", padx=(0, 10))
        tk.Label(row, text=text, font=(FONT, 9), fg=TEXT_MAIN, bg=BG_CARD, anchor="w").pack(side="left", fill="x")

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
        frame = tk.Frame(self.shell, bg=BG_GROUND)
        frame.pack(fill="both", expand=True, padx=26, pady=22)

        tk.Label(frame, text="CLIP'i Kaldır", font=(FONT, 16, "bold"), fg=TEXT_MAIN, bg=BG_GROUND).pack(anchor="w", pady=(0, 8))
        tk.Label(
            frame,
            text="Arka plan servisi durdurulacak, otomatik başlatma izni silinecek ve kurulum klasörü bilgisayarınızdan tamamen kaldırılacaktır.",
            font=(FONT, 10), fg=TEXT_SOFT, bg=BG_GROUND, wraplength=450, justify="left"
        ).pack(anchor="w", pady=(0, 18))

        self.lbl_uninst_status = tk.Label(frame, text="", font=(FONT, 9), fg=ROSE_SOFT, bg=BG_GROUND)
        self.lbl_uninst_status.pack(anchor="w")

        btn_row = tk.Frame(frame, bg=BG_GROUND)
        btn_row.pack(side="bottom", fill="x")

        PillButton(
            btn_row, "İptal", command=self.destroy,
            bg_color=BG_CARD, hover_color=BG_CARD_2, fg_color=TEXT_MAIN,
            border_color=BORDER, width=100, height=38, font_size=9, bold=False, parent_bg=BG_GROUND
        ).pack(side="left")

        PillButton(
            btn_row, "Evet, CLIP'i Kaldır", command=self._perform_uninstall,
            bg_color=DANGER, hover_color="#dc2626", fg_color="#ffffff",
            width=165, height=38, font_size=9, bold=True, parent_bg=BG_GROUND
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
