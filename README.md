# KLIPS — Copy videos, not links

🌐 **Website & Download:** [https://eumennn.github.io/Klips/](https://eumennn.github.io/Klips/)

KLIPS turns any YouTube Short, TikTok, Instagram Reel, or X video into a ready-to-paste **MP4** or **MP3** file directly on your clipboard — paste it straight into Discord, WhatsApp, or Telegram with `Ctrl+V` (`⌘V` on Mac).

## Installation

### macOS (Apple silicon & Intel) — one line, nothing to unzip

Open **Terminal** (⌘ Space → "Terminal") and paste:

```bash
curl -fsSL https://eumennn.github.io/Klips/install.sh | bash
```

It downloads the right build for your Mac, installs KLIPS into `~/Applications/KLIPS`, starts it at login and opens your browser's extensions page. No Gatekeeper prompts (files fetched with `curl` aren't quarantined).

Prefer an app? Download `KLIPS-Setup-macOS-AppleSilicon-v*.dmg` or `KLIPS-Setup-macOS-Intel-v*.dmg` from [Releases](https://github.com/Eumennn/Klips/releases/latest). If macOS blocks **KLIPS Setup**, right-click → **Open**, or **System Settings → Privacy & Security → Open Anyway**.

Uninstall: open `~/Applications/KLIPS/Uninstall KLIPS.command`, or run
`curl -fsSL https://eumennn.github.io/Klips/install.sh | bash -s -- --uninstall`

### Windows — one line (Terminal, PowerShell or Command Prompt)

```
powershell -c "irm https://eumennn.github.io/Klips/install.ps1 | iex"
```

It installs KLIPS into `%LOCALAPPDATA%\KLIPS`, starts it with Windows and opens your browser's extensions page. Before you paste a command from the internet, check what it does: [read the script](docs/install.ps1).
Uninstall: **Settings → Apps → KLIPS**.

Prefer a setup app? Download `KLIPS-Setup-Windows-v*.exe` from [Releases](https://github.com/Eumennn/Klips/releases/latest). If SmartScreen says "Windows protected your PC", click **More info → Run anyway**.

> **⚠️ Smart App Control (Windows 11)**
> If you see `WinError 4551` or "Smart App Control blocked KLIPS": this Windows 11 feature blocks **every** app that isn't code-signed, and KLIPS isn't signed yet. Signed builds are on the way ([docs/SIGNING.md](docs/SIGNING.md)) and will fix this for everyone. There's no "run anyway" option, and KLIPS doesn't try to get around it.
> To use KLIPS before then: **Windows Security → App & browser control → Smart App Control settings → Off**, then run the install again. On some Windows versions it can't be turned back on without resetting Windows, so decide for yourself. Most PCs already have it off.

### Portable (no install)

1. Download `KLIPS-Portable-Windows-x64.zip` (or `KLIPS-Portable-macOS-arm64.tar.gz` / `KLIPS-Portable-macOS-x86_64.tar.gz`) from [Releases](https://github.com/Eumennn/Klips/releases/latest) and unpack it anywhere, for example on a USB stick. `PORTABLE.txt` inside has these steps too.
2. Run `KLIPSHelper.exe` (macOS: `KLIPSHelper`) from the unpacked `KLIPS` folder. It stays in the tray / menu bar.
3. Add the `extension` folder next to it to your browser as below.

Nothing is registered: KLIPS doesn't start with the computer and there's nothing to uninstall. Delete the folder to remove it. Each `.sha256` file on the release page lets you check the download. Smart App Control (below) blocks the portable version too.

### Add the browser extension (both platforms)

Open `chrome://extensions` (or `brave://` / `edge://`), turn on **Developer mode**, click **Load unpacked** and choose the installed `extension` folder (on macOS: press ⌘⇧G and paste `~/Applications/KLIPS/extension`). Already added? Click **Reload** on the KLIPS card.
## How to Use

- Click the **KLIPS** button next to any video on YouTube Shorts, TikTok, Instagram Reels, or X.
- On standard horizontal YouTube videos, click **Clip** next to the Like button and pick your start/end range.
- Once **Copied to clipboard** appears, press `Ctrl+V` (`⌘V` on Mac) in any app that accepts file pasting.
- Use the **Download** button in the popup to save a copy directly, or **Folder** to view cached temporary clips.

## Disclaimer

KLIPS is open-source software intended for personal use only. Users are responsible for complying with applicable copyright laws and platform terms of service.
