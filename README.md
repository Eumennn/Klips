# KLIPS — Copy videos, not links

🌐 **Website & Download:** [https://eumennn.github.io/Klips/](https://eumennn.github.io/Klips/)

KLIPS turns any YouTube Short, TikTok, Instagram Reel, or X video into a ready-to-paste **MP4** or **MP3** file directly on your clipboard — paste it straight into Discord, WhatsApp, or Telegram with `Ctrl+V` (`⌘V` on Mac).

## Installation

1. Download the latest installer for your OS from the [website](https://eumennn.github.io/Klips/) or [GitHub Releases](https://github.com/Eumennn/Klips/releases/latest):
   - **Windows:** `KLIPS-Setup-Windows-v*.exe`
   - **macOS:** `KLIPS-Setup-macOS-v*.dmg`
2. Run the setup wizard — it installs the background media service (`KLIPSHelper`) and stages the browser extension automatically (no Python or manual dependencies required).
3. At the final step, open your Chromium browser's extensions page (`chrome://extensions`, `brave://extensions`, or `edge://extensions`), enable **Developer Mode**, click **Load unpacked**, and select the installed `extension` folder.
   - If you already loaded the extension previously, click **Reload** on the extension card.

On Windows, you can pause, resume, or exit the service anytime from the system tray icon. On macOS, `KLIPSHelper` runs silently in the background via LaunchAgent.

### Windows SmartScreen & macOS Gatekeeper Notice

Because KLIPS is a free, open-source project and is not signed with a paid Microsoft/Apple code-signing certificate, your OS may show a standard warning on first launch:

- **Windows ("Windows protected your PC" blue SmartScreen popup):**
  1. Click **More info**.
  2. Click **Run anyway** to launch `KLIPS-Setup-Windows-v*.exe`.
- **macOS ("cannot be opened because the developer cannot be verified" / Gatekeeper):**
  1. Open the `.dmg` and drag **KLIPS Setup** (or the app) out, then **Right-click (or Control-click) → Open** instead of double-clicking.
  2. If macOS still blocks it, go to **System Settings → Privacy & Security**, scroll down, and click **Open Anyway**.
  3. *(Optional Terminal fallback if macOS marks an unsigned app as damaged)*: run `xattr -cr "/Applications/KLIPS Kurulum.app"` (or the extracted `.app` path).

## How to Use

- Click the **KLIPS** button next to any video on YouTube Shorts, TikTok, Instagram Reels, or X.
- On standard horizontal YouTube videos, click **Clip** next to the Like button and pick your start/end range.
- Once **Copied to clipboard** appears, press `Ctrl+V` (`⌘V` on Mac) in any app that accepts file pasting.
- Use the **Download** button in the popup to save a copy directly, or **Folder** to view cached temporary clips.

## Disclaimer

KLIPS is open-source software intended for personal use only. Users are responsible for complying with applicable copyright laws and platform terms of service.
