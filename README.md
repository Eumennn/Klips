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

### Windows

1. Download `KLIPS-Setup-Windows-v*.exe` from the [website](https://eumennn.github.io/Klips/) or [Releases](https://github.com/Eumennn/Klips/releases/latest).
2. If SmartScreen says "Windows protected your PC", click **More info → Run anyway** (KLIPS isn't signed with a paid certificate).
3. Follow the setup wizard. Pause or quit the service anytime from the tray icon.
4. If you see `WinError 4551`, Windows **Smart App Control** has blocked unsigned programs. Signed builds are on the way ([docs/SIGNING.md](docs/SIGNING.md)). Until then: Windows Security → App & browser control → Smart App Control settings → **Off**, then click **Try again**.

### Add the browser extension (both platforms)

Open `chrome://extensions` (or `brave://` / `edge://`), turn on **Developer mode**, click **Load unpacked** and choose the installed `extension` folder (on macOS: press ⌘⇧G and paste `~/Applications/KLIPS/extension`). Already added? Click **Reload** on the KLIPS card.
## How to Use

- Click the **KLIPS** button next to any video on YouTube Shorts, TikTok, Instagram Reels, or X.
- On standard horizontal YouTube videos, click **Clip** next to the Like button and pick your start/end range.
- Once **Copied to clipboard** appears, press `Ctrl+V` (`⌘V` on Mac) in any app that accepts file pasting.
- Use the **Download** button in the popup to save a copy directly, or **Folder** to view cached temporary clips.

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org) (Windows builds, once approval comes through). Committers, reviewers and approvers: [Eumennn](https://github.com/Eumennn). Details: [docs/SIGNING.md](docs/SIGNING.md).

## Disclaimer

KLIPS is open-source software intended for personal use only. Users are responsible for complying with applicable copyright laws and platform terms of service.
