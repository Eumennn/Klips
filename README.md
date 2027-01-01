# KLIPS — Copy videos, not links

<p align="left">
  <a href="https://github.com/Eumennn/Klips/stargazers"><img src="https://img.shields.io/github/stars/Eumennn/Klips?style=flat&color=9c3f82&logo=github" alt="GitHub stars"></a>
  <a href="https://chromewebstore.google.com/detail/fdednbmgodbelkbeapeboibkodpmpmid?utm_source=github"><img src="https://img.shields.io/badge/Chrome%20Web%20Store-Install-3b1046?logo=googlechrome&logoColor=white" alt="Chrome Web Store"></a>
  <a href="https://addons.mozilla.org/firefox/addon/klips-copy-videos-not-links/?utm_source=github"><img src="https://img.shields.io/badge/Firefox%20Add--ons-Install-3b1046?logo=firefox&logoColor=white" alt="Firefox Add-ons"></a>
  <a href="https://github.com/Eumennn/Klips/releases/latest"><img src="https://img.shields.io/github/v/release/Eumennn/Klips?style=flat&color=6d1f7e" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-22c55e" alt="MIT License"></a>
</p>

**The Share button sends a link. KLIPS sends the video.**

KLIPS is a free, open-source browser extension that copies the video itself, not the link, from TikTok, Instagram Reels, YouTube Shorts, X, Reddit and LinkedIn. One button under every video puts it on your clipboard as an **MP4** (or **MP3**). Paste it into WhatsApp, Discord, Telegram or Slack with `Ctrl+V` (`⌘V` on Mac) and it plays right there, instead of a link or a broken embed. No downloader sites, no ads, no files piling up in Downloads.

🌐 **Website:** [klips.click](https://klips.click/) · 🧩 **[Add to Chrome](https://chromewebstore.google.com/detail/fdednbmgodbelkbeapeboibkodpmpmid?utm_source=github)** · 🦊 **[Add to Firefox](https://addons.mozilla.org/firefox/addon/klips-copy-videos-not-links/?utm_source=github)** · Free · Open source · Windows & macOS · Chrome, Brave, Edge, Firefox, Zen

💻 The extension works in desktop browsers on Windows and macOS (and pastes directly into web chats with zero desktop install). 📱 **Mobile:** [Android beta app](https://klips.click/#android) and an on-device [iPhone Shortcut](https://klips.click/#iphone) via `a-Shell mini`.

<p align="center"><img src="docs/media/demo-copy-paste.gif" width="800" alt="Press Klip under a video, then paste it into a chat: the video plays in the chat"></p>

## What it does

- **One click, real video:** works on TikTok, Instagram (Reels, Stories, DMs), YouTube and Shorts, X, Reddit, LinkedIn, Facebook, Twitch, Kick and more.
- **Trim & speed:** right-click (or long-press) the Klip button to **Trim clip** with a live preview, adjust **0.5x–2x speed**, extract **MP3 audio**, or **Copy video with post** (including X reply threads & quote tweets).
- **Long videos and live streams:** on YouTube, pick a range on a timeline; on a live stream, grab the last 15–60 seconds.
- **Pick the quality:** Original, 1080p, 720p, 480p or 360p from the same right-click menu. The number is the short side, so 720p is 720x1280 on vertical videos.
- **Fits chat limits:** big clips are shrunk to fit Discord's 10 MB limit automatically.
- **Nothing piles up:** clips wait in a temp folder and delete themselves after 10 minutes.
- **100% private & local:** zero accounts, zero servers, zero watermarks.

<p align="center"><img src="docs/media/demo-trim.gif" width="800" alt="Right-click the Klip button, choose Trim clip, drag the handles and copy only that part"></p>

## How it works locally

| Layer | What it does | Where it runs |
| --- | --- | --- |
| **Web / Lite mode** | Extracts progressive MP4s or muxes separate video + audio streams in-browser and hands them to web chats via `content/drop-bridge.js`. | 100% inside your browser |
| **Optional desktop helper** | Lightweight local server (`clip_helper.py` on `127.0.0.1:48123` using `yt-dlp` + `FFmpeg`) unlocks system clipboard for native Discord/WhatsApp apps, trimming, speed, MP3, and post cards. | 100% on your machine (`127.0.0.1`) |
| **Cross-tab drop bridge** | Rescues browser-created `File` drops & pastes inside WhatsApp Web, Discord Web, Telegram Web, Slack, and Messenger. | Content script on chat tabs |
| **Any-page media copy** | Reads byte-range protected streams (including WhatsApp Web's `/stream/video` service-worker streams) directly in page context. | On-demand via `content/media-copy.js` |

## Installation

### macOS (Apple silicon & Intel) — one line, nothing to unzip

Open **Terminal** (⌘ Space → "Terminal") and paste:

```bash
curl -fsSL https://klips.click/install.sh | bash
```

It downloads the right build for your Mac, installs KLIPS into `~/Applications/KLIPS`, starts it at login and opens your browser's extensions page. No Gatekeeper prompts (files fetched with `curl` aren't quarantined).

Prefer an app? Download `KLIPS-Setup-macOS-AppleSilicon-v*.dmg` or `KLIPS-Setup-macOS-Intel-v*.dmg` from [Releases](https://github.com/Eumennn/Klips/releases/latest). If macOS blocks **KLIPS Setup**, right-click → **Open**, or **System Settings → Privacy & Security → Open Anyway**.

Uninstall: open `~/Applications/KLIPS/Uninstall KLIPS.command`, or run
`curl -fsSL https://klips.click/install.sh | bash -s -- --uninstall`

### Windows — one line (Terminal, PowerShell or Command Prompt)

```
powershell -c "irm https://klips.click/install.ps1 | iex"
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

Firefox, Zen or LibreWolf: install KLIPS from [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/klips-copy-videos-not-links/?utm_source=github). It works in web chats right away; the desktop app above adds the WhatsApp and Discord apps, trimming and MP3.

### Updates

When there is a new version, KLIPS says so after you press Klip and in the extension popup. Press **Update** and it installs the new version and reloads itself. Coming from a version before 2.1.53? Run the install command once more and click **Reload** on the KLIPS card.

## How to use

- Press the **Klip** button on any video: the round button in the side rail on Shorts, Reels and TikTok, or the button next to Share on posts.
- When **Copied** appears, press `Ctrl+V` (`⌘V` on Mac) in any chat or app that accepts files. In a browser chat (WhatsApp Web, Discord, Telegram Web) you can also drag the clip in from the capsule.
- **Right-click** (or long-press) the Klip button for the KLIPS menu: **Trim clip**, **Video quality**, and **Turn KLIPS off**, which hides the buttons on every site until you switch it back on in the extension popup.
- On regular YouTube videos, **Clip** next to the Like button opens the range trimmer (MP4 or MP3, presets, or the last seconds of a live stream).
- Press the button again while a clip is being made to cancel it.

## Disclaimer

KLIPS is open-source software intended for personal use only. Users are responsible for complying with applicable copyright laws and platform terms of service.
