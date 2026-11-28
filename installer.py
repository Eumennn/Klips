"""
CLIP — Dark macOS-Tarzı 2 Sütunlu Kurulum & Kaldırma Sihirbazı (Windows & macOS)
Sol tarafta dikey adım listesi, sağ tarafta içerik kutusu ve altta Geri / Devam Et butonları.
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

# Dark macOS Installer + CLIP Palette
BG_WINDOW = "#0c0b10"
BG_TITLEBAR = "#13111a"
BG_PANEL = "#121018"
BG_ROW_ALT = "#16141e"
BORDER = "#262232"
ACCENT = "#9c3f82"
ACCENT_DARK = "#3b1046"
ACCENT_HOVER = "#b04b94"
ROSE_SOFT = "#e8b8d8"
TEXT_MAIN = "#f3f1f6"
TEXT_SOFT = "#a39dac"
TEXT_DIM = "#645e70"
MINT = "#36d399"
MINT_BG = "#112822"
DANGER = "#ef4444"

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


def draw_rounded_rect(canvas, x1, y1, x2, y2, r, **kwargs):
    pts = [
        x1 + r, y1, x2 - r, y1, x2, y1, x2, y1 + r,
        x2, y2 - r, x2, y2, x2 - r, y2, x1 + r, y2,
        x1, y2, x1, y2 - r, x1, y1 + r, x1, y1
    ]
    return canvas.create_polygon(pts, smooth=True, **kwargs)


class WizardButton(tk.Canvas):
    def __init__(self, parent, text, command=None, primary=False, disabled=False,
                 width=96, height=30, parent_bg=BG_WINDOW):
        super().__init__(parent, width=width, height=height, bg=parent_bg, highlightthickness=0,
                         cursor="arrow" if disabled else "hand2")
        self.text = text
        self.command = command
        self.primary = primary
        self.disabled = disabled
        self.w = width
        self.h = height
        self._draw(hover=False)
        if not disabled:
            self.bind("<Enter>", lambda e: self._draw(hover=True))
            self.bind("<Leave>", lambda e: self._draw(hover=False))
            self.bind("<Button-1>", lambda e: self.command() if (self.command and not self.disabled) else None)

    def _draw(self, hover=False):
        self.delete("all")
        if self.disabled:
            fill = BG_ROW_ALT
            outline = BORDER
            fg = TEXT_DIM
        elif self.primary:
            fill = ACCENT_HOVER if hover else ACCENT
            outline = fill
            fg = "#ffffff"
        else:
            fill = "#221e2e" if hover else BG_ROW_ALT
            outline = "#3a334a" if hover else BORDER
            fg = TEXT_MAIN
        draw_rounded_rect(self, 1, 1, self.w - 1, self.h - 1, 7, fill=fill, outline=outline, width=1)
        self.create_text(self.w // 2, self.h // 2, text=self.text, fill=fg,
                         font=(FONT, 9, "bold" if self.primary else "normal"))


class ToggleSwitch(tk.Canvas):
    def __init__(self, parent, variable, bg=BG_PANEL):
        super().__init__(parent, width=40, height=22, bg=bg, highlightthickness=0, cursor="hand2")
        self.var = variable
        self._draw()
        self.bind("<Button-1>", self._toggle)

    def _toggle(self, event=None):
        self.var.set(not self.var.get())
        self._draw()

    def _draw(self):
        self.delete("all")
        on = self.var.get()
        track = ACCENT if on else "#262132"
        draw_rounded_rect(self, 1, 1, 39, 21, 10, fill=track, outline=ACCENT if on else BORDER)
        kx = 21 if on else 3
        self.create_oval(kx, 3, kx + 16, 19, fill="#ffffff", outline="")


def draw_clip_icon(canvas, size=18):
    draw_rounded_rect(canvas, 0, 0, size, size, 5, fill=ACCENT, outline="")
    s = size / 24.0
    canvas.create_oval(4 * s, 4 * s, 9 * s, 9 * s, outline="#ffffff", width=1.6)
    canvas.create_oval(4 * s, 15 * s, 9 * s, 20 * s, outline="#ffffff", width=1.6)
    canvas.create_line(19 * s, 5 * s, 8.5 * s, 15.5 * s, fill="#ffffff", width=1.6, capstyle="round")
    canvas.create_line(14 * s, 14 * s, 19 * s, 19 * s, fill="#ffffff", width=1.6, capstyle="round")
    canvas.create_line(8.5 * s, 8.5 * s, 12 * s, 12 * s, fill="#ffffff", width=1.6, capstyle="round")


class CustomInstallerApp(tk.Tk):
    STEPS = [
        "Giriş",
        "Konum Seçimi",
        "İzinler",
        "Kurulum",
        "Özet",
    ]

    def __init__(self, uninstall_mode=False):
        super().__init__()
        self.uninstall_mode = uninstall_mode
        self.install_dir = tk.StringVar(value=default_install_dir())
        self.dest_choice = tk.StringVar(value="default")  # "default" | "custom"
        self.var_autostart = tk.BooleanVar(value=True)
        self.var_shortcut = tk.BooleanVar(value=True)
        self.var_uninstall_reg = tk.BooleanVar(value=True)
        self.current_step = 1
        self.ext_dir_result = ""
        self.healthy_result = False
        self._drag_x = 0
        self._drag_y = 0

        self.title(f"CLIP Kurulumu")
        self.configure(bg=BORDER)

        w, h = (500, 300) if uninstall_mode else (680, 460)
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

        self.shell = tk.Frame(self, bg=BG_WINDOW)
        self.shell.pack(fill="both", expand=True, padx=1, pady=1)

        self._build_titlebar()
        if self.uninstall_mode:
            self._build_uninstall_view()
        else:
            self._build_two_column_layout()
            self.go_step(1)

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

    def _build_titlebar(self):
        bar = tk.Frame(self.shell, bg=BG_TITLEBAR, height=38)
        bar.pack(fill="x")
        bar.pack_propagate(False)
        bar.bind("<Button-1>", self._start_drag)
        bar.bind("<B1-Motion>", self._on_drag)

        # Left: macOS Traffic Lights
        dots = tk.Canvas(bar, width=68, height=38, bg=BG_TITLEBAR, highlightthickness=0)
        dots.pack(side="left", padx=(12, 0))
        # Red (close)
        r_dot = dots.create_oval(6, 13, 18, 25, fill="#ff5f57", outline="")
        # Yellow (minimize)
        y_dot = dots.create_oval(26, 13, 38, 25, fill="#febc2e", outline="")
        # Green (decorative)
        dots.create_oval(46, 13, 58, 25, fill="#28c840", outline="")
        dots.tag_bind(r_dot, "<Button-1>", lambda e: self.destroy())
        dots.tag_bind(y_dot, "<Button-1>", lambda e: self._minimize_window())

        # Center: Icon + Title
        center = tk.Frame(bar, bg=BG_TITLEBAR)
        center.place(relx=0.5, rely=0.5, anchor="center")
        center.bind("<Button-1>", self._start_drag)
        center.bind("<B1-Motion>", self._on_drag)

        c_icon = tk.Canvas(center, width=18, height=18, bg=BG_TITLEBAR, highlightthickness=0)
        c_icon.pack(side="left", padx=(0, 7))
        draw_clip_icon(c_icon, 18)

        t_txt = "CLIP Kaldır" if self.uninstall_mode else "CLIP Kurulumu"
        c_lbl = tk.Label(center, text=t_txt, font=(FONT, 9, "bold"), fg=TEXT_MAIN, bg=BG_TITLEBAR)
        c_lbl.pack(side="left")
        c_lbl.bind("<Button-1>", self._start_drag)
        c_lbl.bind("<B1-Motion>", self._on_drag)

        # Right: Version pill
        tk.Label(bar, text=f"v{APP_VERSION}", font=(FONT, 8), fg=TEXT_DIM, bg=BG_TITLEBAR, padx=14).pack(side="right")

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

    # ------------------------------------------------------------------
    # TWO-COLUMN MACOS WIZARD LAYOUT
    # ------------------------------------------------------------------
    def _build_two_column_layout(self):
        self.main_wrap = tk.Frame(self.shell, bg=BG_WINDOW)
        self.main_wrap.pack(fill="both", expand=True, padx=22, pady=(18, 18))

        # Left Sidebar (Step List)
        self.sidebar = tk.Frame(self.main_wrap, bg=BG_WINDOW, width=165)
        self.sidebar.pack(side="left", fill="y", padx=(0, 16))
        self.sidebar.pack_propagate(False)

        self.step_rows = []
        for idx, name in enumerate(self.STEPS, start=1):
            row = tk.Frame(self.sidebar, bg=BG_WINDOW)
            row.pack(fill="x", pady=6)
            dot = tk.Canvas(row, width=14, height=14, bg=BG_WINDOW, highlightthickness=0)
            dot.pack(side="left", padx=(0, 8))
            lbl = tk.Label(row, text=name, font=(FONT, 9), fg=TEXT_DIM, bg=BG_WINDOW, anchor="w")
            lbl.pack(side="left", fill="x")
            self.step_rows.append((dot, lbl))

        # Subtle uninstall link at bottom-left if already installed
        if os.path.exists(os.path.join(self.install_dir.get(), helper_binary_name())):
            u_lbl = tk.Label(self.sidebar, text="CLIP'i Kaldır...", font=(FONT, 8), fg="#f87171",
                             bg=BG_WINDOW, cursor="hand2", anchor="w")
            u_lbl.pack(side="bottom", anchor="w", pady=(0, 6))
            u_lbl.bind("<Button-1>", lambda e: self._switch_to_uninstall())

        # Right Column (Title + Bordered Box + Bottom Nav)
        self.right_col = tk.Frame(self.main_wrap, bg=BG_WINDOW)
        self.right_col.pack(side="left", fill="both", expand=True)

        self.lbl_step_title = tk.Label(
            self.right_col, text="", font=(FONT, 12, "bold"),
            fg=TEXT_MAIN, bg=BG_WINDOW, anchor="w"
        )
        self.lbl_step_title.pack(fill="x", pady=(0, 10))

        self.content_box = tk.Frame(
            self.right_col, bg=BG_PANEL,
            highlightbackground=BORDER, highlightthickness=1
        )
        self.content_box.pack(fill="both", expand=True)

        self.nav_bar = tk.Frame(self.right_col, bg=BG_WINDOW)
        self.nav_bar.pack(fill="x", pady=(14, 0))

    def _update_sidebar(self, active_step):
        for idx, (dot, lbl) in enumerate(self.step_rows, start=1):
            dot.delete("all")
            if idx < active_step:
                dot.create_oval(2, 2, 12, 12, fill=MINT, outline="")
                lbl.config(fg=TEXT_SOFT, font=(FONT, 9))
            elif idx == active_step:
                dot.create_oval(2, 2, 12, 12, fill=ACCENT, outline="")
                lbl.config(fg=TEXT_MAIN, font=(FONT, 9, "bold"))
            else:
                dot.create_oval(3, 3, 11, 11, fill="#2e293d", outline="")
                lbl.config(fg=TEXT_DIM, font=(FONT, 9))

    def _clear_box(self):
        for w in self.content_box.winfo_children():
            w.destroy()
        for w in self.nav_bar.winfo_children():
            w.destroy()

    def go_step(self, step):
        self.current_step = step
        self._update_sidebar(step)
        self._clear_box()
        if step == 1:
            self._render_step_1()
        elif step == 2:
            self._render_step_2()
        elif step == 3:
            self._render_step_3()
        elif step == 4:
            self._render_step_4()
        elif step == 5:
            self._render_step_5()

    # ------------------------------------------------------------------
    # STEP 1: INTRODUCTION
    # ------------------------------------------------------------------
    def _render_step_1(self):
        self.lbl_step_title.config(text="CLIP Kurulum Sihirbazına Hoş Geldiniz")

        inner = tk.Frame(self.content_box, bg=BG_PANEL, padx=20, pady=18)
        inner.pack(fill="both", expand=True)

        tk.Label(
            inner, text="Link değil, doğrudan video kopyalayın.",
            font=(FONT, 12, "bold"), fg=TEXT_MAIN, bg=BG_PANEL, anchor="w"
        ).pack(fill="x", pady=(0, 8))

        tk.Label(
            inner,
            text="Bu sihirbaz, YouTube Shorts, TikTok, Instagram Reels ve X videolarını tek tıkla "
                 "panonuza dosya olarak kopyalayan CLIP masaüstü servisini ve tarayıcı eklentisini kuracaktır.",
            font=(FONT, 9), fg=TEXT_SOFT, bg=BG_PANEL, wraplength=410, justify="left", anchor="w"
        ).pack(fill="x", pady=(0, 14))

        info = tk.Frame(inner, bg=BG_ROW_ALT, highlightbackground=BORDER, highlightthickness=1, padx=14, pady=12)
        info.pack(fill="x")
        for line in [
            "• Arka plan medya servisi (CLIPHelper) kurulur",
            "• Bilgisayar açılışında otomatik çalışacak şekilde ayarlanır",
            "• Kurulum sonunda tarayıcı eklentisi ekleme adımları gösterilir",
        ]:
            tk.Label(info, text=line, font=(FONT, 9), fg=TEXT_MAIN, bg=BG_ROW_ALT, anchor="w").pack(fill="x", pady=2)

        tk.Label(
            inner, text="Gereken alan: ~75 MB · Python veya ek kütüphane kurulumu gerekmez.",
            font=(FONT, 8), fg=TEXT_DIM, bg=BG_PANEL, anchor="w"
        ).pack(side="bottom", fill="x")

        WizardButton(self.nav_bar, "Devam Et", command=lambda: self.go_step(2), primary=True, width=100).pack(side="right")
        WizardButton(self.nav_bar, "Geri", disabled=True, width=82).pack(side="right", padx=(0, 8))

    # ------------------------------------------------------------------
    # STEP 2: DESTINATION SELECT (Like Zoom screenshot)
    # ------------------------------------------------------------------
    def _render_step_2(self):
        self.lbl_step_title.config(text="Konum Seçin")

        top = tk.Frame(self.content_box, bg=BG_PANEL, padx=18, pady=14)
        top.pack(fill="x")
        tk.Label(
            top, text="CLIP'i nereye kurmak istiyorsunuz?",
            font=(FONT, 9), fg=TEXT_SOFT, bg=BG_PANEL, anchor="w"
        ).pack(fill="x")

        # Selectable Rows Container
        list_frame = tk.Frame(self.content_box, bg=BORDER)
        list_frame.pack(fill="x", pady=(0, 1))

        self.dest_rows = {}
        self._make_dest_row(
            list_frame, "default",
            "💻   Bu kullanıcı için kur (Önerilen)",
            default_install_dir()
        )
        self._make_dest_row(
            list_frame, "custom",
            "📁   Özel bir klasör seç...",
            self.install_dir.get() if self.dest_choice.get() == "custom" else "Farklı bir konum belirleyin"
        )

        # Bottom summary inside box
        bottom_info = tk.Frame(self.content_box, bg=BG_PANEL, padx=18, pady=14)
        bottom_info.pack(fill="both", expand=True)

        self.lbl_dest_summary = tk.Label(
            bottom_info, text="", font=(FONT, 9), fg=TEXT_SOFT,
            bg=BG_PANEL, wraplength=420, justify="left", anchor="nw"
        )
        self.lbl_dest_summary.pack(fill="both", expand=True)
        self._refresh_dest_rows()

        WizardButton(self.nav_bar, "Devam Et", command=lambda: self.go_step(3), primary=True, width=100).pack(side="right")
        WizardButton(self.nav_bar, "Geri", command=lambda: self.go_step(1), width=82).pack(side="right", padx=(0, 8))

    def _make_dest_row(self, parent, key, title, sub):
        row = tk.Frame(parent, bg=BG_PANEL, padx=18, pady=11, cursor="hand2")
        row.pack(fill="x", pady=(1, 0))
        lbl_t = tk.Label(row, text=title, font=(FONT, 9, "bold"), fg=TEXT_MAIN, bg=BG_PANEL, anchor="w")
        lbl_t.pack(fill="x")
        lbl_s = tk.Label(row, text=sub, font=(MONO, 8), fg=TEXT_DIM, bg=BG_PANEL, anchor="w", padx=24)
        lbl_s.pack(fill="x", pady=(2, 0))

        for w in (row, lbl_t, lbl_s):
            w.bind("<Button-1>", lambda e, k=key: self._select_dest(k))
        self.dest_rows[key] = (row, lbl_t, lbl_s)

    def _select_dest(self, key):
        if key == "custom":
            chosen = filedialog.askdirectory(initialdir=self.install_dir.get())
            if chosen:
                self.install_dir.set(chosen)
                self.dest_choice.set("custom")
            elif self.dest_choice.get() != "custom":
                return
        else:
            self.install_dir.set(default_install_dir())
            self.dest_choice.set("default")
        self._refresh_dest_rows()

    def _refresh_dest_rows(self):
        cur = self.dest_choice.get()
        for k, (row, lt, ls) in self.dest_rows.items():
            if k == cur:
                row.config(bg=ACCENT)
                lt.config(bg=ACCENT, fg="#ffffff")
                ls.config(bg=ACCENT, fg=ROSE_SOFT)
                if k == "custom":
                    ls.config(text=self.install_dir.get())
            else:
                row.config(bg=BG_PANEL)
                lt.config(bg=BG_PANEL, fg=TEXT_MAIN)
                ls.config(bg=BG_PANEL, fg=TEXT_DIM)

        self.lbl_dest_summary.config(
            text=f"Bu yazılımın kurulumu ~75 MB disk alanı gerektirir.\n\n"
                 f"Seçilen hedef: {self.install_dir.get()}"
        )

    # ------------------------------------------------------------------
    # STEP 3: PERMISSIONS
    # ------------------------------------------------------------------
    def _render_step_3(self):
        self.lbl_step_title.config(text="İzinler ve Kurulum Seçenekleri")

        inner = tk.Frame(self.content_box, bg=BG_PANEL, padx=20, pady=16)
        inner.pack(fill="both", expand=True)

        tk.Label(
            inner, text="CLIP'in sorunsuz çalışması için gerekli izinleri onaylayın:",
            font=(FONT, 9), fg=TEXT_SOFT, bg=BG_PANEL, anchor="w"
        ).pack(fill="x", pady=(0, 12))

        self._perm_row(
            inner, self.var_autostart,
            "Bilgisayar Açıldığında Otomatik Başlat",
            "Uygulamayı kaldırmadığınız sürece her açılışta arka planda aktif olur."
        )
        tk.Frame(inner, bg=BORDER, height=1).pack(fill="x", pady=8)
        self._perm_row(
            inner, self.var_shortcut,
            "Masaüstü Kısayolu Oluştur",
            "Masaüstüne CLIP kısayolu ekler."
        )
        if IS_WINDOWS:
            tk.Frame(inner, bg=BORDER, height=1).pack(fill="x", pady=8)
            self._perm_row(
                inner, self.var_uninstall_reg,
                "Windows Uygulamalar Listesine Kaydet",
                "Ayarlar > Uygulamalar üzerinden tek tıkla kaldırma desteği ekler."
            )

        WizardButton(self.nav_bar, "Kur", command=lambda: self.go_step(4), primary=True, width=100).pack(side="right")
        WizardButton(self.nav_bar, "Geri", command=lambda: self.go_step(2), width=82).pack(side="right", padx=(0, 8))

    def _perm_row(self, parent, var, title, desc):
        row = tk.Frame(parent, bg=BG_PANEL)
        row.pack(fill="x", pady=2)
        txt = tk.Frame(row, bg=BG_PANEL)
        txt.pack(side="left", fill="x", expand=True)
        tk.Label(txt, text=title, font=(FONT, 9, "bold"), fg=TEXT_MAIN, bg=BG_PANEL, anchor="w").pack(fill="x")
        tk.Label(txt, text=desc, font=(FONT, 8), fg=TEXT_SOFT, bg=BG_PANEL, anchor="w").pack(fill="x")
        ToggleSwitch(row, var, bg=BG_PANEL).pack(side="right", padx=(10, 0))

    # ------------------------------------------------------------------
    # STEP 4: INSTALLATION
    # ------------------------------------------------------------------
    def _render_step_4(self):
        self.lbl_step_title.config(text="CLIP Kuruluyor")

        inner = tk.Frame(self.content_box, bg=BG_PANEL, padx=20, pady=20)
        inner.pack(fill="both", expand=True)

        self.lbl_prog_status = tk.Label(
            inner, text="Dosyalar hazırlanıyor...", font=(FONT, 10, "bold"),
            fg=TEXT_MAIN, bg=BG_PANEL, anchor="w"
        )
        self.lbl_prog_status.pack(fill="x", pady=(0, 12))

        self.prog = tk.Canvas(inner, height=8, bg=BG_PANEL, highlightthickness=0)
        self.prog.pack(fill="x", pady=(0, 14))
        draw_rounded_rect(self.prog, 0, 0, 420, 8, 4, fill=BG_ROW_ALT, outline=BORDER)
        self.prog_fill = self.prog.create_rectangle(0, 0, 0, 8, fill=ACCENT, width=0)

        self.log_box = tk.Text(
            inner, bg=BG_ROW_ALT, fg=TEXT_SOFT, font=(MONO, 8),
            relief="flat", highlightbackground=BORDER, highlightthickness=1,
            padx=10, pady=8, state="disabled", wrap="word"
        )
        self.log_box.pack(fill="both", expand=True)

        WizardButton(self.nav_bar, "Devam Et", disabled=True, width=100).pack(side="right")
        WizardButton(self.nav_bar, "Geri", disabled=True, width=82).pack(side="right", padx=(0, 8))

        threading.Thread(target=self._run_install_worker, daemon=True).start()

    def _set_progress(self, pct, status_text, log_line=None):
        def _ui():
            self.lbl_prog_status.config(text=status_text)
            w = self.prog.winfo_width() or 420
            self.prog.coords(self.prog_fill, 0, 0, int(w * (pct / 100.0)), 8)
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
            self._set_progress(15, "Eski servis durduruluyor...", "Port 48123 ve aktif süreçler kontrol ediliyor...")
            stop_running_helper()
            time.sleep(0.4)

            self._set_progress(35, "Klasörler oluşturuluyor...", f"Hedef: {target_dir}")
            os.makedirs(target_dir, exist_ok=True)
            if os.path.exists(ext_dir):
                shutil.rmtree(ext_dir, ignore_errors=True)

            self._set_progress(55, "Eklenti dosyaları kopyalanıyor...", "manifest, background, content, popup ve ikonlar yazılıyor...")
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

            self._set_progress(86, "İzinler yapılandırılıyor...", "Otomatik başlatma ve kısayol ayarlanıyor...")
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

            self.ext_dir_result = ext_dir
            self.healthy_result = healthy
            self._set_progress(100, "Kurulum tamamlandı!", "Servis aktif ve hazır." if healthy else "Kurulum tamamlandı.")
            time.sleep(0.4)
            self.after(0, lambda: self.go_step(5))

        except Exception as e:
            self.after(0, lambda: messagebox.showerror("Kurulum Hatası", f"Kurulum sırasında bir hata oluştu:\n{e}"))
            self.after(0, lambda: self.go_step(3))

    # ------------------------------------------------------------------
    # STEP 5: SUMMARY & EXTENSION GUIDE
    # ------------------------------------------------------------------
    def _render_step_5(self):
        self.lbl_step_title.config(text="Özet — Kurulum Tamamlandı")
        ext_dir = self.ext_dir_result or os.path.join(self.install_dir.get(), "extension")

        try:
            self.clipboard_clear()
            self.clipboard_append(ext_dir)
        except Exception:
            pass

        inner = tk.Frame(self.content_box, bg=BG_PANEL, padx=20, pady=16)
        inner.pack(fill="both", expand=True)

        status_row = tk.Frame(inner, bg=BG_PANEL)
        status_row.pack(fill="x", pady=(0, 10))
        tk.Label(status_row, text="✓  Kurulum başarıyla tamamlandı", font=(FONT, 10, "bold"),
                 fg=MINT, bg=BG_PANEL).pack(side="left")
        badge_txt = "● Servis Aktif" if self.healthy_result else "● Hazırlanıyor"
        tk.Label(status_row, text=badge_txt, font=(FONT, 8, "bold"),
                 fg=MINT if self.healthy_result else "#fbbf24",
                 bg=MINT_BG if self.healthy_result else "#2b1d14", padx=8, pady=3).pack(side="right")

        guide = tk.Frame(inner, bg=BG_ROW_ALT, highlightbackground=BORDER, highlightthickness=1, padx=14, pady=12)
        guide.pack(fill="x", pady=(0, 10))

        tk.Label(guide, text="SON ADIM: TARAYICI EKLENTİSİNİ EKLEYİN", font=(FONT, 8, "bold"),
                 fg=ROSE_SOFT, bg=BG_ROW_ALT, anchor="w").pack(fill="x", pady=(0, 6))

        for line in [
            "1. Tarayıcıda chrome://extensions (veya brave://extensions) açın.",
            "2. Sağ üstten Geliştirici Modu (Developer Mode) anahtarını açın.",
            "3. Paketlenmemiş Öğe Yükle'ye basıp aşağıdaki klasörü seçin:",
        ]:
            tk.Label(guide, text=line, font=(FONT, 8), fg=TEXT_MAIN, bg=BG_ROW_ALT, anchor="w").pack(fill="x", pady=1)

        tk.Label(guide, text=ext_dir, font=(MONO, 8), fg=ROSE_SOFT, bg=BG_WINDOW,
                 anchor="w", padx=8, pady=5).pack(fill="x", pady=(6, 8))

        btns = tk.Frame(guide, bg=BG_ROW_ALT)
        btns.pack(fill="x")
        WizardButton(btns, "Eklentileri Aç", command=lambda: self._open_ext(ext_dir),
                     primary=True, width=110, height=28, parent_bg=BG_ROW_ALT).pack(side="left", padx=(0, 6))
        WizardButton(btns, "Yolu Kopyala", command=lambda: self._copy_path(ext_dir),
                     width=100, height=28, parent_bg=BG_ROW_ALT).pack(side="left", padx=(0, 6))
        WizardButton(btns, "Klasörü Aç", command=lambda: open_path_native(ext_dir),
                     width=95, height=28, parent_bg=BG_ROW_ALT).pack(side="left")

        tray_where = "üst menü çubuğundan" if IS_MAC else "sağ alt sistem tepsisinden"
        tk.Label(
            inner,
            text=f"CLIP her açılışta otomatik çalışacaktır. {tray_where} tek tıkla kontrol edebilirsiniz.",
            font=(FONT, 8), fg=TEXT_DIM, bg=BG_PANEL, anchor="w"
        ).pack(side="bottom", fill="x")

        WizardButton(self.nav_bar, "Kapat", command=self.destroy, primary=True, width=92).pack(side="right")

    def _copy_path(self, ext_dir):
        self.clipboard_clear()
        self.clipboard_append(ext_dir)
        messagebox.showinfo("CLIP", f"Klasör yolu panoya kopyalandı:\n\n{ext_dir}")

    def _open_ext(self, ext_dir):
        self.clipboard_clear()
        self.clipboard_append(ext_dir)
        try:
            webbrowser.open("chrome://extensions")
        except Exception:
            pass

    def _switch_to_uninstall(self):
        self.uninstall_mode = True
        self.main_wrap.pack_forget()
        self.geometry("500x300")
        self._build_uninstall_view()

    # ------------------------------------------------------------------
    # UNINSTALL VIEW
    # ------------------------------------------------------------------
    def _build_uninstall_view(self):
        frame = tk.Frame(self.shell, bg=BG_WINDOW, padx=24, pady=20)
        frame.pack(fill="both", expand=True)

        tk.Label(frame, text="CLIP'i Kaldır", font=(FONT, 14, "bold"), fg=TEXT_MAIN, bg=BG_WINDOW, anchor="w").pack(fill="x", pady=(0, 8))
        tk.Label(
            frame,
            text="Arka plan servisi durdurulacak, otomatik başlatma izni silinecek ve kurulum klasörü bilgisayarınızdan kaldırılacaktır.",
            font=(FONT, 9), fg=TEXT_SOFT, bg=BG_WINDOW, wraplength=440, justify="left", anchor="w"
        ).pack(fill="x", pady=(0, 16))

        self.lbl_uninst_status = tk.Label(frame, text="", font=(FONT, 9), fg=ROSE_SOFT, bg=BG_WINDOW, anchor="w")
        self.lbl_uninst_status.pack(fill="x")

        btn_row = tk.Frame(frame, bg=BG_WINDOW)
        btn_row.pack(side="bottom", fill="x")

        WizardButton(btn_row, "Kaldır", command=self._perform_uninstall, primary=True, width=100, parent_bg=BG_WINDOW).pack(side="right")
        WizardButton(btn_row, "İptal", command=self.destroy, width=82, parent_bg=BG_WINDOW).pack(side="right", padx=(0, 8))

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
