/**
 * KLIPS — Universal Video Clipboard (Chrome Extension MV3)
 * Background Service Worker
 */

// UI strings (Chrome: service worker → importScripts; Firefox: listed before this file in the manifest)
if (typeof KLIPS_I18N === "undefined" && typeof importScripts === "function") importScripts("/content/i18n.js");
if (typeof KLIPS_HELPER === "undefined" && typeof importScripts === "function") importScripts("/content/helper-auth.js");
const T = (k, v) => KLIPS_I18N.t(k, v);

// The installer writes extension/lang.json with the language picked there. A new pick (a fresh
// install or reinstall) becomes the language; changing it in the popup later still wins.
async function syncInstallerLanguage() {
  try {
    const res = await fetch(chrome.runtime.getURL("lang.json"));
    if (!res.ok) return;
    const lang = String((await res.json()).lang || "").toLowerCase();
    if (!KLIPS_I18N.languages.includes(lang)) return;
    const { klipsLangInstall } = await chrome.storage.local.get("klipsLangInstall");
    if (klipsLangInstall !== lang) await chrome.storage.local.set({ klipsLang: lang, klipsLangInstall: lang });
  } catch (_) {}   // no lang.json (Firefox add-on, older installs): browser language / popup choice
}
syncInstallerLanguage();

const DEFAULT_SETTINGS = {
  maxDuration: 60,
  maxSizeMB: 50,
  showInPageBadge: true,
  preferredQuality: "720"
};

// Map for active tab media streams (short-lived, max 30 seconds)
const tabMediaStreams = new Map();
const HELPER_URL = "http://127.0.0.1:48123";
// Privileged helper calls carry X-KLIPS-Client + the helper's per-start token (content/helper-auth.js)
const helperFetch = (url, opts) => KLIPS_HELPER.fetch(url, opts);
const IS_MAC = /mac/i.test(navigator.platform);
const HELPER_OFFLINE = IS_MAC
  ? "helperOfflineMac"
  : "helperOfflineWin";

async function getHelperHealth(timeout = 2000) {
  // ?ext= lets the desktop service (and its setup wizard) know the extension is loaded
  const ext = encodeURIComponent((chrome.runtime.getManifest && chrome.runtime.getManifest().version) || "1");
  // ?lang= keeps the tray menu in the extension's language
  // (read from storage, not KLIPS_I18N.lang: right after a change in Settings the storage event
  //  may not have reached this worker yet)
  let lang = KLIPS_I18N.lang;
  try {
    const { klipsLang } = await chrome.storage.local.get("klipsLang");
    if (KLIPS_I18N.languages.includes(klipsLang)) lang = klipsLang;
  } catch (_) {}
  const response = await fetch(`${HELPER_URL}/health?ext=${ext}&lang=${lang}`, { signal: AbortSignal.timeout(timeout) });
  const data = response.ok ? await response.json() : null;
  // "CLIP Helper" = service from installs made before the KLIPS rename (≤2.1.6)
  if (!(data?.service === "KLIPS Helper" || data?.service === "CLIP Helper")) return null;
  // An app that answers but won't take our clips (this copy of the extension was loaded from
  // another folder, so it has no klips-token.json) counts as no app: lite mode instead of
  // "forbidden" on every press.
  return (await helperAccepts()) ? data : null;
}

let helperAuth = { ok: true, at: 0 };
async function helperAccepts() {
  if (Date.now() - helperAuth.at < 60000) return helperAuth.ok;
  let ok = true;   // unreachable or an older app without this check: don't guess "rejected"
  try {
    const res = await helperFetch(`${HELPER_URL}/result?job=klipsauthcheck`, { signal: AbortSignal.timeout(2000) });
    ok = res.status !== 403;
  } catch (_) {}
  helperAuth = { ok, at: Date.now() };
  try { chrome.storage.session.set({ klipsRejected: !ok }); } catch (_) {}
  return ok;
}

async function injectIntoExistingTabs() {
  try {
    const tabs = await chrome.tabs.query({
      url: [
        "*://*.tiktok.com/*",
        "*://*.instagram.com/*",
        "*://*.twitter.com/*",
        "*://*.x.com/*",
        "*://x.com/*",
        "*://twitter.com/*",
        "*://instagram.com/*",
        "*://tiktok.com/*",
        "*://youtube.com/*",
        "*://*.youtube.com/*",
        "*://*.reddit.com/*",
        "*://*.facebook.com/*",
        "*://bsky.app/*",
        "*://*.threads.net/*",
        "*://*.threads.com/*",
        "*://*.tumblr.com/*",
        "*://*.pinterest.com/*",
        "*://*.twitch.tv/*",
        "*://kick.com/*",
        "*://*.vimeo.com/*",
        "*://*.dailymotion.com/*",
        "*://streamable.com/*",
        "*://9gag.com/*",
        "*://*.linkedin.com/*"
      ]
    });
    for (const tab of tabs) {
      if (!tab.id) continue;
      try {
        await chrome.scripting.insertCSS({
          target: { tabId: tab.id },
          files: ["content/content.css"]
        });
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ["content/i18n.js", "content/content.js"]
        });
        if (!/youtube\.com/.test(tab.url || "")) {
          await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ["content/main-world.js"],
            world: "MAIN"
          }).catch(() => {});
        }
        console.log(`⚡ [KLIPS] Injected content script into tab ${tab.id}: ${tab.url}`);
      } catch (err) {}
    }
  } catch (err) {
    console.warn("Failed to inject into existing tabs:", err);
  }
  // WhatsApp Web tabs that were already open: add the drop bridge so dragging a clip in works
  // without reloading WhatsApp.
  try {
    const bridge = chrome.runtime.getManifest().content_scripts.find((c) => (c.js || []).includes("content/drop-bridge.js"));
    const waTabs = await chrome.tabs.query({ url: bridge ? bridge.matches : ["https://web.whatsapp.com/*"] });
    for (const tab of waTabs) {
      if (!tab.id) continue;
      chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content/i18n.js", "content/drop-bridge.js"] }).catch(() => {});
    }
  } catch (_) {}
}

// KLIPS turned off from its menu stays "on" in the browser's own extensions page, so people switch
// it off and on there to get it back. That must work: when the extension was loaded again by hand
// (storage.session is empty and it isn't a browser start or a new version), turn KLIPS on again and
// put the buttons back on the open tabs.
let browserStarted = false;
let installEvent = null;
if (chrome.runtime.onStartup) chrome.runtime.onStartup.addListener(() => { browserStarted = true; });
(async () => {
  try {
    if (!chrome.storage.session) return;
    const { klipsLoaded } = await chrome.storage.session.get("klipsLoaded");
    if (klipsLoaded) return;   // the worker only woke up again
    await chrome.storage.session.set({ klipsLoaded: true });
    await new Promise((r) => setTimeout(r, 2000));   // onStartup / onInstalled arrive right after loading
    if (browserStarted) return;
    if (installEvent && installEvent.previousVersion !== chrome.runtime.getManifest().version) return;
    const { klipsOff } = await chrome.storage.local.get("klipsOff");
    if (klipsOff) await chrome.storage.local.set({ klipsOff: false });
    if (!installEvent) await injectIntoExistingTabs();   // onInstalled does it itself
  } catch (_) {}
})();

chrome.runtime.onInstalled.addListener(async (details) => {
  installEvent = details || {};
  try {
    chrome.runtime.setUninstallURL(`https://klips.click/?uninstalled=1&v=${chrome.runtime.getManifest().version}`);
  } catch (e) {}
  const existing = await chrome.storage.local.get("settings");
  if (!existing.settings) {
    await chrome.storage.local.set({ settings: DEFAULT_SETTINGS, clipHistory: [] });
  }
  chrome.storage.local.remove("klipsUpdate").catch(() => {});   // an update ends with this reload
  // Tell the desktop service right away that the extension is loaded (setup wizard waits for this)
  getHelperHealth().catch(() => null).then((health) => {
    // from the store you get the extension only: show where its desktop app is
    if (KLIPS_HELPER.isStore && !health && installEvent.reason === "install") chrome.tabs.create({ url: "https://klips.click/?ref=cws#pricing" });
  });
  scheduleHelperPing();
  console.log("⚡ [KLIPS] Background Service Worker ready. Re-injecting open tabs...");
  await injectIntoExistingTabs();
});

// NOTE: injection used to also run at top level, i.e. every time the MV3 service worker woke up
// (which happens on every HELPER_HEALTH ping). That re-ran content.js in all open tabs over and
// over, stacking listeners and duplicating buttons. Tabs opened after install get the script
// from the manifest; only already-open tabs need it, once, right after install/update.

// Keep the desktop service informed that the extension is present, also when the service was
// (re)started after the extension loaded — e.g. right after running the setup again.
function scheduleHelperPing() {
  try { chrome.alarms.create("klips-helper-ping", { periodInMinutes: 0.5 }); } catch (_) {}
}
if (chrome.alarms && chrome.alarms.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === "klips-helper-ping") getHelperHealth().catch(() => {});
  });
}
if (chrome.runtime.onStartup) {
  chrome.runtime.onStartup.addListener(() => { scheduleHelperPing(); getHelperHealth().catch(() => {}); });
}

// "OFF" on the toolbar icon while KLIPS is turned off (menu on a Klip button, or the popup switch)
const klipsAction = chrome.action || chrome.browserAction;
function showOffBadge(off) {
  try {
    if (!klipsAction) return;
    klipsAction.setBadgeText({ text: off ? "OFF" : "" });
    if (off) klipsAction.setBadgeBackgroundColor({ color: "#6b7280" });
  } catch (_) {}
}
try {
  chrome.storage.local.get("klipsOff", (r) => showOffBadge(!!(r && r.klipsOff)));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.klipsOff) showOffBadge(!!changes.klipsOff.newValue);
  });
} catch (_) {}

// Right-click on a post on X, Reddit or LinkedIn: "Copy post as image" / "Copy video with post".
// The page knows which post was right-clicked (content.js keeps the last contextmenu target).
const POST_MENU_PAGES = ["https://x.com/*", "https://twitter.com/*", "https://*.reddit.com/*", "https://*.linkedin.com/*"];
async function buildPostMenus() {
  if (!chrome.contextMenus) return;
  try {
    const { klipsLang, klipsOff } = await chrome.storage.local.get(["klipsLang", "klipsOff"]);
    if (KLIPS_I18N.languages.includes(klipsLang)) KLIPS_I18N.setLang(klipsLang);
    await chrome.contextMenus.removeAll();
    if (klipsOff) return;
    for (const [id, key] of [["klips-post-image", "mPostImage"], ["klips-post-video", "mPostVideo"]]) {
      chrome.contextMenus.create({ id, title: KLIPS_I18N.t(key), contexts: ["all"], documentUrlPatterns: POST_MENU_PAGES }, () => void chrome.runtime.lastError);
    }
    // any picture or video on any page (WhatsApp Web, a forum…): content/media-copy.js
    chrome.contextMenus.create({ id: "klips-media-image", title: KLIPS_I18N.t("mCopyImage"), contexts: ["image"], documentUrlPatterns: ["http://*/*", "https://*/*"] }, () => void chrome.runtime.lastError);
    chrome.contextMenus.create({ id: "klips-media-video", title: KLIPS_I18N.t("mCopyVideo"), contexts: ["video"], documentUrlPatterns: ["http://*/*", "https://*/*"] }, () => void chrome.runtime.lastError);
  } catch (_) {}
}
if (chrome.contextMenus) {
  buildPostMenus();
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (tab && tab.id != null && /^klips-media-(image|video)$/.test(info.menuItemId)) { copyMediaFromMenu(info, tab); return; }
    if (!tab || tab.id == null || !/^klips-post-(image|video)$/.test(info.menuItemId)) return;
    chrome.tabs.sendMessage(tab.id, { action: "POST_MENU", what: info.menuItemId.slice(11) }, { frameId: info.frameId || 0 }, () => void chrome.runtime.lastError);
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && (changes.klipsLang || changes.klipsOff)) buildPostMenus();
  });
}

/** "Copy this image / video" from the right-click menu: puts content/media-copy.js into the
 *  frame that was clicked (the click gives access to that tab) and tells it what to copy. */
async function copyMediaFromMenu(info, tab) {
  const what = info.menuItemId === "klips-media-image" ? "image" : info.menuItemId === "klips-media-auto" ? "auto" : "video";
  let host = "";
  try { host = new URL(info.frameUrl || info.pageUrl || tab.url || "").hostname; } catch (_) {}
  // the store copy stays away from YouTube (store rules), as everywhere else
  if (KLIPS_HELPER.isStore && /(^|\.)(youtube\.com|youtu\.be|googlevideo\.com)$/.test(host)) return;
  try {
    const { klipsLang } = await chrome.storage.local.get("klipsLang");
    if (KLIPS_I18N.languages.includes(klipsLang)) KLIPS_I18N.setLang(klipsLang);
  } catch (_) {}
  const T = KLIPS_I18N.t;
  const isMac = /Mac/i.test(navigator.userAgent || "");
  const strings = { pasteKey: isMac ? "⌘V" : "Ctrl+V" };
  for (const k of ["mediaImageCopied", "mediaVideoCopied", "mediaVideoLite", "mediaWorking", "mediaWorkingPct",
    "mediaFailed", "mediaStream", "mediaNone", "mediaTooBig", "mediaNeedsApp", "mediaNothing", "mediaImageBlocked", "mediaNoClipboard"]) strings[k] = T(k);
  const target = { tabId: tab.id, frameIds: [info.frameId || 0] };
  try {
    await chrome.scripting.executeScript({ target, files: ["content/media-copy.js"] });
  } catch (e) {
    console.warn("[KLIPS] media copy: can't run on this page:", e && e.message);
    return;
  }
  return await new Promise((resolve) => {
    chrome.tabs.sendMessage(tab.id, { action: "MEDIA_COPY", mediaType: what, srcUrl: info.srcUrl || "", strings, preLinked: !!info.preLinked },
      { frameId: info.frameId || 0 }, (r) => {
        void chrome.runtime.lastError;
        const result = (r && r.result) || "";
        if (result) {
          sendStat("media-" + result, /lite|image/.test(result) ? "web" : "app", info.pageUrl || tab.url || "");
          if (result === "video" || result === "video-lite" || result === "image") {
            try {
              chrome.storage.local.get("klipsCopyTotal", (st) => {
                void chrome.runtime.lastError;
                chrome.storage.local.set({ klipsCopyTotal: ((st && st.klipsCopyTotal) || 0) + 1 }, () => void chrome.runtime.lastError);
              });
            } catch (_) {}
          }
        }
        resolve(result);
      });
  });
}

// Alt+Shift+C: the same for the video or picture on screen. For sites with their own right-click
// menu (Discord, WhatsApp Web), where the browser's menu, and so KLIPS's item, doesn't show.
if (chrome.commands && chrome.commands.onCommand) {
  chrome.commands.onCommand.addListener(async (command, tab) => {
    if (command !== "copy-media") return;
    if (!tab) [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || tab.id == null || !/^https?:/i.test(tab.url || "")) return;
    copyMediaFromMenu({ menuItemId: "klips-media-auto", frameId: 0, pageUrl: tab.url, srcUrl: "" }, tab);
  });
}

/** Runs in the page (world MAIN, so through the page's own service worker): reads a file the way
 *  a video player does, in byte ranges, and posts it to media-copy.js. Self-contained: it is
 *  sent to the page as source text. */
function readByRangesInPage(url, nonce, max) {
  const post = (data, transfer) => window.postMessage(Object.assign({ klipsMediaNonce: nonce }, data), location.origin, transfer || []);
  (async () => {
    const parts = [];
    let at = 0, total = null, type = "";
    for (let round = 0; round < 5000; round++) {
      const res = await fetch(url, { headers: { Range: `bytes=${at}-` }, credentials: "include" });
      if (res.status === 200 && at === 0) {          // the whole file at once
        const buf = await res.arrayBuffer();
        post({ buf, type: res.headers.get("Content-Type") || "" }, [buf]);
        return;
      }
      if (res.status !== 206) throw new Error(`http-${res.status}`);
      type = type || res.headers.get("Content-Type") || "";
      const range = /bytes\s+(\d+)-(\d+)\/(\d+|\*)/i.exec(res.headers.get("Content-Range") || "");
      const buf = await res.arrayBuffer();
      if (!buf.byteLength) break;
      if (range && Number(range[1]) !== at) throw new Error("range-mismatch");
      parts.push(buf);
      at += buf.byteLength;
      if (at > max) throw new Error("too-big");
      if (range && range[3] !== "*") total = Number(range[3]);
      if (!range || (total !== null && at >= total)) break;
      if (total) post({ progress: Math.round((at / total) * 100) });
    }
    const whole = new Uint8Array(at);
    let o = 0;
    for (const p of parts) { whole.set(new Uint8Array(p), o); o += p.byteLength; }
    post({ buf: whole.buffer, type }, [whole.buffer]);
  })().catch((e) => post({ error: String((e && e.message) || e).slice(0, 40) }));
}

// Videos sent in pieces by media-copy.js (a message can't carry a big file in one go)
const mediaUploads = new Map();
const MEDIA_MAX = 500 * 1024 * 1024;

// LinkedIn video sources per tab: { mp4, mp4At, hls, hlsAt }
const linkedinStreams = new Map();

chrome.tabs.onRemoved.addListener((tabId) => {
  tabMediaStreams.delete(tabId);
  linkedinStreams.delete(tabId);
});

/**
 * Universal Media Sniffer
 * Listens to video stream requests for direct fallback, scoped strictly per tab
 */
if (chrome.webRequest && chrome.webRequest.onBeforeRequest) {
  chrome.webRequest.onBeforeRequest.addListener(
    (details) => {
      const { url, tabId } = details;
      if (!tabId || tabId <= 0) return;

      try {
        if (url.includes("tiktokcdn") || url.includes("byteoversea") || url.includes("tiktokcdn-us") || url.includes("tiktokv")) {
          if (url.includes(".mp4") || url.includes("mime_type=video_mp4") || url.includes("/video/tos/")) {
            tabMediaStreams.set(tabId, { videoUrl: url, platform: "tiktok", timestamp: Date.now() });
          }
        } else if (/^https:\/\/[^/]*\.licdn\.com\//i.test(url)) {
          // LinkedIn plays most feed videos through Media Source (blob:), fed by an HLS playlist
          // or a plain MP4 from dms.licdn.com. Keep the latest of each for this tab.
          const path = url.split("?")[0].toLowerCase();
          const rec = linkedinStreams.get(tabId) || {};
          if (path.endsWith(".m3u8")) {
            // the master playlist comes first; variant playlists follow — keep the first of a burst
            if (!rec.hls || Date.now() - rec.hlsAt > 4000) { rec.hls = url; rec.hlsAt = Date.now(); }
          } else if (/\/playlist\/vid\//.test(path) && /\/mp4-\d+p/.test(path) && !/\.(ts|m4s|aac|vtt)$/.test(path)) {
            // Only the MP4 renditions (".../mp4-720p-30fp-crf28/..."). The same /playlist/vid/
            // path also serves the video's thumbnails ("thumbnail-with-play-button-overlay"),
            // which used to be picked as "the video" — the helper then found no video in it.
            const q = (path.match(/\/mp4-(\d+)p/) || [])[1] | 0;
            if (!rec.mp4 || Date.now() - rec.mp4At > 4000 || q >= (rec.mp4Q || 0)) {
              rec.mp4 = url; rec.mp4At = Date.now(); rec.mp4Q = q;
            }
          }
          linkedinStreams.set(tabId, rec);
        } else if (url.includes("cdninstagram.com") || url.includes("fbcdn.net")) {
          // STRICT FILTER: reject audio-only streams and segments
          // Instagram marks sound streams only inside the base64 "efg" parameter (vencode_tag)
          let efgAudio = false;
          try {
            const efg = new URL(url).searchParams.get("efg");
            if (efg) efgAudio = /audio|heaac/i.test(JSON.parse(atob(efg.replace(/-/g, "+").replace(/_/g, "/"))).vencode_tag || "");
          } catch (_) {}
          const isAudio = efgAudio || url.includes("audio") || url.includes("dash_ln_heaac") || url.includes(".m4a");
          const isSegment = url.includes(".m4s") || url.includes(".mpd") || url.includes(".m3u8");
          const isImage = url.includes(".jpg") || url.includes(".jpeg") || url.includes(".png") || url.includes(".webp");
          if (!isAudio && !isSegment && !isImage && (url.includes(".mp4") || url.includes("bytestart=") || url.includes("/v/t50") || url.includes("/v/t64") || url.includes("/v/t2") || url.includes("mime_type=video_mp4"))) {
            const cleanUrl = url
              .replace(/&bytestart=\d+/gi, "")
              .replace(/&byteend=\d+/gi, "")
              .replace(/bytestart=\d+&?/gi, "")
              .replace(/byteend=\d+&?/gi, "");
            tabMediaStreams.set(tabId, { videoUrl: cleanUrl, platform: "instagram", timestamp: Date.now() });
          }
        }
      } catch (err) {
        console.warn("[KLIPS] Sniffer catch:", err);
      }
    },
    {
      urls: [
        "*://*.tiktokcdn.com/*",
        "*://*.tiktokcdn-us.com/*",
        "*://*.tiktokcdn-eu.com/*",
        "*://*.tiktokv.com/*",
        "*://*.tiktokv.us/*",
        "*://*.byteoversea.com/*",
        "*://*.ibytedtos.com/*",
        "*://*.myqcloud.com/*",
        "*://*.cdninstagram.com/*",
        "*://*.fbcdn.net/*",
        "*://*.licdn.com/*"
      ]
    }
  );
}

// Lite mode (no desktop app): the one clip waiting to be pasted into a web chat
const LITE_KEY = "https://klips.invalid/pending.mp4";
const LITE_MAX = 40 * 1024 * 1024;   // base64 must stay well below Chrome's 64 MB message limit

/** Saves a clip into Downloads/KLIPS (outside Temp, so the app's cleaner never deletes it). */
function downloadClip(url, name, platform, format) {
  const ext = format === "mp3" ? "mp3" : "mp4";
  let base = String(name || "").replace(/\.(mp4|mp3)$/i, "").replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").replace(/^[\s.]+|[\s.]+$/g, "").slice(0, 100);
  if (!base) base = `KLIPS_${String(platform || "media").replace(/[^\w-]/g, "")}_${Date.now()}`;
  return new Promise((resolve, reject) => {
    chrome.downloads.download({ url, filename: `KLIPS/${base}.${ext}`, conflictAction: "uniquify", saveAs: false }, (id) => {
      if (chrome.runtime.lastError || id === undefined) reject(new Error(chrome.runtime.lastError ? chrome.runtime.lastError.message : "download failed"));
      else resolve(id);
    });
  });
}

/** One track ("vide" or "soun") of an MP4: its boxes and where every sample is. Plain and fragmented
 *  files. Nothing is decoded. Throws an error with liteCode when there is no such track or its
 *  format is another one. */
function mp4Track(u8, want) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const sound = want === "soun";
  const fail = (code) => { throw Object.assign(new Error(code), { liteCode: code }); };
  const format = sound ? "lite-sound-format" : "lite-video-format";
  const u32 = (at) => dv.getUint32(at);
  const u64 = (at) => u32(at) * 4294967296 + u32(at + 4);
  const name = (at) => String.fromCharCode(u8[at], u8[at + 1], u8[at + 2], u8[at + 3]);
  const boxes = (from, to) => {
    const list = [];
    for (let at = from; at + 8 <= to;) {
      let size = u32(at), head = 8;
      if (size === 1) { size = u64(at + 8); head = 16; } else if (size === 0) size = to - at;
      if (size < head || at + size > to) break;
      list.push({ type: name(at + 4), at, body: at + head, end: at + size });
      at += size;
    }
    return list;
  };
  const kids = (b, type) => boxes(b.body, b.end).filter((x) => x.type === type);
  const kid = (b, ...path) => path.reduce((x, type) => x && kids(x, type)[0], b);

  const top = boxes(0, u8.length);
  const moov = top.find((b) => b.type === "moov");
  if (!moov) fail(format);
  const trak = kids(moov, "trak").find((t) => { const h = kid(t, "mdia", "hdlr"); return h && name(h.body + 8) === want; });
  if (!trak) fail(sound ? "no-sound" : format);
  const mdia = kid(trak, "mdia"), minf = kid(mdia, "minf"), stbl = kid(minf, "stbl");
  const stsd = kid(stbl, "stsd");
  if (!stsd || !(sound ? ["mp4a"] : ["avc1", "avc3"]).includes(name(stsd.body + 12))) fail(format);

  // every sample: where it is, its size, its length in time; for pictures also the shift between
  // decoding and showing it (cts) and whether playing can start there (key)
  const samples = [];
  const table = (type) => { const b = kid(stbl, type); return b ? { n: u32(b.body + 4), at: b.body + 8 } : { n: 0, at: 0 }; };
  const stsz = kid(stbl, "stsz"), stsc = table("stsc"), stts = table("stts"), ctts = table("ctts"), stss = table("stss");
  const wide = !kid(stbl, "stco"), stco = table(wide ? "co64" : "stco");
  const count = stsz ? u32(stsz.body + 8) : 0, same = stsz ? u32(stsz.body + 4) : 0;
  for (let c = 0, s = 0, run = 0; c < stco.n && s < count; c++) {
    while (run + 1 < stsc.n && u32(stsc.at + (run + 1) * 12) <= c + 1) run++;
    let at = wide ? u64(stco.at + c * 8) : u32(stco.at + c * 4);
    for (let k = u32(stsc.at + run * 12 + 4); k > 0 && s < count; k--, s++) {
      const size = same || u32(stsz.body + 12 + s * 4);
      samples.push({ at, size, time: 0, cts: 0, key: !stss.at });
      at += size;
    }
  }
  for (let i = 0, s = 0; i < stts.n; i++) {
    for (let k = u32(stts.at + i * 8); k > 0 && s < samples.length; k--) samples[s++].time = u32(stts.at + i * 8 + 4);
  }
  for (let i = 0, s = 0; i < ctts.n; i++) {
    for (let k = u32(ctts.at + i * 8); k > 0 && s < samples.length; k--) samples[s++].cts = dv.getInt32(ctts.at + i * 8 + 4);
  }
  for (let i = 0; i < stss.n; i++) { const s = samples[u32(stss.at + i * 4) - 1]; if (s) s.key = true; }
  const tkhd = kid(trak, "tkhd"), id = u32(tkhd.body + (u8[tkhd.body] === 1 ? 20 : 12));
  const mvex = kid(moov, "mvex"), trex = mvex && kids(mvex, "trex").find((b) => u32(b.body + 4) === id);
  const pieces = samples.length === 0;
  for (const moof of pieces ? top.filter((b) => b.type === "moof") : []) {
    for (const traf of kids(moof, "traf")) {
      const tfhd = kid(traf, "tfhd");
      if (!tfhd || u32(tfhd.body + 4) !== id) continue;
      const f = u32(tfhd.body) & 0xffffff;
      let p = tfhd.body + 8, base = moof.at, time = trex ? u32(trex.body + 12) : 0, size = trex ? u32(trex.body + 16) : 0, flags = trex ? u32(trex.body + 20) : 0;
      if (f & 1) { base = u64(p); p += 8; }
      if (f & 2) p += 4;
      if (f & 8) { time = u32(p); p += 4; }
      if (f & 16) { size = u32(p); p += 4; }
      if (f & 32) flags = u32(p);
      let at = base;
      for (const trun of kids(traf, "trun")) {
        const g = u32(trun.body) & 0xffffff;
        let q = trun.body + 8, first = null;
        if (g & 1) { at = base + dv.getInt32(q); q += 4; }
        if (g & 4) { first = u32(q); q += 4; }
        for (let k = u32(trun.body + 4); k > 0; k--) {
          const one = { at, size, time, cts: 0 };
          let flag = first !== null ? first : flags;
          first = null;
          if (g & 0x100) { one.time = u32(q); q += 4; }
          if (g & 0x200) { one.size = u32(q); q += 4; }
          if (g & 0x400) { flag = u32(q); q += 4; }
          if (g & 0x800) { one.cts = dv.getInt32(q); q += 4; }
          one.key = !(flag & 0x10000);
          samples.push(one);
          at += one.size;
        }
      }
    }
  }
  if (!samples.length) fail(sound ? "no-sound" : format);
  if (samples.some((s) => s.at + s.size > u8.length)) fail(format);

  const mvhd = kid(moov, "mvhd"), mdhd = kid(mdia, "mdhd");
  const scale = (b) => u32(b.body + (u8[b.body] === 1 ? 20 : 12)) || 1;
  const copy = (b) => b ? u8.slice(b.at, b.end) : new Uint8Array(0);
  // the header boxes, with the length filled in: a file in pieces has none there
  const timed = (b, v0, v1, value) => {
    const a = copy(b), long = u8[b.body] === 1, at = b.body - b.at + (long ? v1 + 4 : v0);
    if (pieces) new DataView(a.buffer).setUint32(at, Math.round(value));
    return a;
  };
  const total = samples.reduce((n, s) => n + s.time, 0);
  const elst = kid(trak, "edts", "elst");
  return {
    u8, sound, samples, scale: scale(mdhd), movieScale: scale(mvhd), total,
    stsd: copy(stsd), hdlr: copy(kid(mdia, "hdlr")), dinf: copy(kid(minf, "dinf")), kind: copy(kid(minf, sound ? "smhd" : "vmhd")),
    mvhd: (length, next) => { const a = timed(mvhd, 16, 24, length); new DataView(a.buffer).setUint32(a.length - 4, next); return a; },
    mdhd: () => timed(mdhd, 16, 24, total),
    tkhd: (length, newId) => { const a = timed(tkhd, 20, 28, length); new DataView(a.buffer).setUint32(tkhd.body - tkhd.at + (u8[tkhd.body] === 1 ? 20 : 12), newId); return a; },
    edts: (length) => {
      const b = kid(trak, "edts"), a = copy(b);
      if (pieces && elst && u8[elst.body] === 0 && u32(elst.body + 4) === 1 && u32(elst.body + 8) === 0) new DataView(a.buffer).setUint32(elst.body + 8 - b.at, Math.round(length));
      return a;
    },
  };
}

/** A plain MP4 (or M4A) made of these tracks, their samples copied as they are. */
function mp4FromTracks(tracks, brands) {
  const num = (...n) => { const a = new Uint8Array(n.length * 4), v = new DataView(a.buffer); n.forEach((x, i) => v.setInt32(i * 4, x)); return a; };
  const join = (parts) => { const a = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { a.set(p, at); at += p.length; } return a; };
  const text = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  const box = (type, ...parts) => { const b = join(parts); return join([num(b.length + 8), text(type), b]); };
  // equal neighbours are written once, with how many there are
  const packed = (samples, key) => {
    const runs = [];
    for (const s of samples) { const last = runs[runs.length - 1]; if (last && last[1] === s[key]) last[0]++; else runs.push([1, s[key]]); }
    return [num(runs.length), ...runs.map((r) => num(...r))];
  };
  const movieScale = tracks[0].movieScale;
  const lengths = tracks.map((t) => t.total * movieScale / t.scale);
  // picture and sound take turns in the file, so a player never has to jump far
  const chunks = [];
  tracks.forEach((t, n) => {
    const per = t.sound ? 40 : 15;
    let time = 0;
    t.samples.forEach((s, i) => {
      if (i % per === 0) chunks.push({ n, from: i, to: Math.min(i + per, t.samples.length), time: time / t.scale });
      time += s.time;
    });
  });
  chunks.sort((a, b) => a.time - b.time || a.n - b.n);
  const ftyp = box("ftyp", text(brands.slice(0, 4)), num(0x200), text(brands));
  const build = (start) => {
    const offsets = tracks.map(() => []);
    let at = start;
    for (const c of chunks) {
      offsets[c.n].push(at);
      for (let i = c.from; i < c.to; i++) at += tracks[c.n].samples[i].size;
    }
    return box("moov", tracks[0].mvhd(Math.max(...lengths), tracks.length + 1), ...tracks.map((t, n) => {
      const per = t.sound ? 40 : 15, all = t.samples, many = offsets[n].length, rest = all.length % per;
      const runs = rest && many > 1 ? [[1, per, 1], [many, rest, 1]] : [[1, Math.min(per, all.length), 1]];
      const keys = all.flatMap((s, i) => s.key ? [i + 1] : []);
      return box("trak", t.tkhd(lengths[n], n + 1), t.edts(lengths[n]), box("mdia", t.mdhd(), t.hdlr, box("minf", t.kind, t.dinf, box("stbl",
        t.stsd, box("stts", num(0), ...packed(all, "time")),
        ...(all.some((s) => s.cts) ? [box("ctts", num(all.some((s) => s.cts < 0) ? 0x1000000 : 0), ...packed(all, "cts"))] : []),
        ...(keys.length < all.length ? [box("stss", num(0, keys.length), ...keys.map((k) => num(k)))] : []),
        box("stsc", num(0, runs.length, ...runs.flat())),
        box("stsz", num(0, 0, all.length), ...all.map((s) => num(s.size))), box("stco", num(0, many), ...offsets[n].map((o) => num(o)))))));
    }));
  };
  const head = ftyp.length + build(0).length + 8;
  return join([ftyp, build(head), box("mdat", ...chunks.flatMap((c) => tracks[c.n].samples.slice(c.from, c.to).map((s) => tracks[c.n].u8.subarray(s.at, s.at + s.size))))]);
}

/** The sound of an MP4 as an M4A file, without the desktop app: the AAC samples are copied as they
 *  are (nothing is decoded), so it is quick and loses nothing. */
function m4aFromMp4(u8) { return mp4FromTracks([mp4Track(u8, "soun")], "M4A mp42isom"); }

/** Reddit keeps picture and sound in two files, and not every player names a ready MP4 with both.
 *  Without the desktop app they are joined here: the largest H.264 picture up to 720p that fits. */
async function redditFromPieces(id, signal) {
  const fail = (code) => Object.assign(new Error(code), { liteCode: code });
  const home = `https://v.redd.it/${id}/`;
  const get = async (name, max) => {
    const res = await fetch(home + name, { signal });
    if (!res.ok) throw fail(`lite-http-${res.status}`);
    if (Number(res.headers.get("Content-Length") || 0) > max) { if (res.body) res.body.cancel().catch(() => {}); return null; }
    const u8 = new Uint8Array(await res.arrayBuffer());
    return u8.length > max ? null : u8;
  };
  const list = await get("DASHPlaylist.mpd", 1024 * 1024);
  if (!list) throw fail("lite-no-source");
  const pictures = [], sounds = [];
  for (const [, setHead, inside] of new TextDecoder().decode(list).matchAll(/<AdaptationSet\b([^>]*)>([\s\S]*?)<\/AdaptationSet>/g)) {
    for (const [, head, body] of inside.matchAll(/<Representation\b([^>]*[^/])>([\s\S]*?)<\/Representation>/g)) {
      const attr = (n) => (head.match(new RegExp(`\\b${n}="([^"]*)"`)) || setHead.match(new RegExp(`\\b${n}="([^"]*)"`)) || [])[1] || "";
      const file = ((body.match(/<BaseURL>\s*([^<\s]+)\s*<\/BaseURL>/) || [])[1] || "").replace(/&amp;/g, "&");
      if (!/^[\w.-]+(\?[\w.=&%-]*)?$/.test(file)) continue;   // only a file next to the list, never another address
      const type = `${attr("contentType")} ${attr("mimeType")}`, codecs = attr("codecs");
      const one = { file, rate: Number(attr("bandwidth")) || 0, side: Math.min(Number(attr("width")) || 0, Number(attr("height")) || 0) };
      if (/video/.test(type) && (!codecs || /^avc/.test(codecs))) pictures.push(one);
      else if (/audio/.test(type) && (!codecs || /^mp4a/.test(codecs))) sounds.push(one);
    }
  }
  if (!pictures.length) throw fail("lite-no-source");
  const small = pictures.filter((p) => p.side <= 720).sort((a, b) => b.side - a.side || b.rate - a.rate);
  const order = small.length ? small : pictures.sort((a, b) => a.side - b.side).slice(0, 1);
  sounds.sort((a, b) => b.rate - a.rate);
  const sound = sounds.length ? await get(sounds[0].file, LITE_MAX) : null;
  if (sounds.length && !sound) throw new Error("too-big");
  for (const p of order) {
    const picture = await get(p.file, LITE_MAX - (sound ? sound.length : 0));
    if (picture) return mp4FromTracks([mp4Track(picture, "vide"), ...(sound ? [mp4Track(sound, "soun")] : [])], "isomiso2avc1mp41");
  }
  throw new Error("too-big");
}

/** "Keep my clips" (settings): a copy of every clip the app made goes to Downloads/KLIPS. */
async function keepCopy(result, format) {
  try {
    const { klipsKeep } = await chrome.storage.local.get("klipsKeep");
    if (klipsKeep !== true || !result || !result.videoUrl || !String(result.videoUrl).startsWith(HELPER_URL + "/")) return null;
    return await downloadClip(result.videoUrl, result.filename, result.platform, format);
  } catch (e) {
    console.warn("[KLIPS] keep copy failed:", e);
    return null;
  }
}

/**
 * Universal Video & Audio Resolution
 */
async function resolveVideo(url, tabId, domSrc, inPageUrl, startTime, endTime, format = "mp4", audioSrc = null, jobId = null, liveSeconds = null, maxHeight = null, lite = false, card = null, speed = null, preparing = false, prepared = null) {
  const cleanUrl = (url || "").trim();
  const platform = detectPlatform(cleanUrl);
  const isMp3 = (String(format).toLowerCase() === "mp3");

  if (KLIPS_HELPER.isStore && platform === "shorts") return { success: false, error: T("storeNoYoutube") };
  if (platform === "x" && !/\/status\/\d+(?:[/?#]|$)/.test(cleanUrl)) {
    return { success: false, error: T("xOpenPost") };
  }

  // Substitute sniffed stream URL for blob: or missing stream on TikTok or Instagram DM (never when IG shortcode exists)
  const hasIgShortcode = platform === "instagram" && /\/(?:reel|reels|p|tv)\/[A-Za-z0-9_-]{9,15}/.test(cleanUrl);
  let effectiveDomSrc = platform === "x" || hasIgShortcode ? null : domSrc;
  if (platform === "x" && !isMp3 && isTwitterProgressiveMp4(inPageUrl)) {
    effectiveDomSrc = inPageUrl;
  }
  // TikTok's feed loads the next videos and their ads ahead, so the last stream of the tab is often
  // not the one being watched: only messages and stories, where one video is open, may use it.
  const maySniff = platform !== "x" && !hasIgShortcode && (platform !== "tiktok" || /\/(messages|story|stories)\b/.test(cleanUrl.split("?")[0]));
  if (maySniff && (!effectiveDomSrc || effectiveDomSrc.startsWith("blob:")) && tabId && tabMediaStreams.has(tabId)) {
    const streamRec = tabMediaStreams.get(tabId);
    if (streamRec?.platform === platform && Date.now() - streamRec.timestamp < 30000) {
      effectiveDomSrc = streamRec.videoUrl;
      console.log("⚡ [KLIPS] Substituted sniffed stream for blob:", effectiveDomSrc.slice(0, 80));
    }
  }

  // LinkedIn: the player is usually a blob: fed by MP4 or HLS from dms.licdn.com. Use the stream
  // the page loaded last: a progressive MP4 goes in as dom_src; an HLS playlist becomes the URL
  // yt-dlp downloads (the post URL itself needs a login and is often not recognised).
  let helperTarget = cleanUrl;
  if (platform === "linkedin" && (!effectiveDomSrc || effectiveDomSrc.startsWith("blob:")) && tabId && linkedinStreams.has(tabId)) {
    const rec = linkedinStreams.get(tabId);
    const fresh = (t) => t && Date.now() - t < 120000;
    if (rec.mp4 && fresh(rec.mp4At) && (!rec.hls || rec.mp4At >= rec.hlsAt)) {
      effectiveDomSrc = rec.mp4;
    } else if (rec.hls && fresh(rec.hlsAt)) {
      helperTarget = rec.hls;
      effectiveDomSrc = null;
    }
    console.log("⚡ [KLIPS] LinkedIn stream:", (effectiveDomSrc || helperTarget).slice(0, 90));
  }

  // Filter out invalid/segmented/audio domSrc
  if (effectiveDomSrc) {
    const low = effectiveDomSrc.toLowerCase();
    // the kind of file is in the path: Reddit's plain MP4s carry "?m=DASHPlaylist.mpd"
    if (/\.(m4s|m3u8|mpd)/.test(low.split("?")[0]) || low.includes("audio") || low.includes("dash_ln_heaac")) {
      effectiveDomSrc = null;
    }
  }

  // Range and quality the user picked: every /clip request needs them, the fallback one too
  let clipOptions = "";
  if (startTime !== undefined && startTime !== null && endTime !== undefined && endTime !== null) {
    clipOptions += `&start_time=${encodeURIComponent(startTime)}&end_time=${encodeURIComponent(endTime)}`;
  }
  if ([360, 480, 720, 1080].includes(maxHeight)) clipOptions += `&max_height=${maxHeight}`;
  // "Copy video with post": the card the page sent to the app first (POST_CARD)
  if (typeof card === "string" && /^[a-f0-9]{24}$/.test(card)) clipOptions += `&card=${card}`;
  // copy at another speed (0.5x-2x): the app changes picture and sound with FFmpeg
  if ([0.5, 0.75, 1.25, 1.5, 2].includes(speed)) clipOptions += `&speed=${speed}`;

  // 1. Primary Engine: Local KLIPS Helper Companion (port 48123)
  let helperOnline = false;
  let helperError = null;
  try {
    const health = lite ? null : await getHelperHealth().catch((e) => { if (e && e.name === "TimeoutError") return getHelperHealth(15000); throw e; });   // off fails at once; no answer yet = a busy computer
    if (health) {
      helperOnline = true;
      console.log(`⚡ [KLIPS] Using local KLIPS Helper service on port 48123 (Range: ${startTime}-${endTime}, Format: ${format})...`);
      
      if (preparing && (!health.prepare_video || health.active === false)) return { success: false };
      const route = preparing ? "prepare" : "clip";
      if (!preparing && /^[a-z0-9]{6,32}$/.test(prepared || "")) clipOptions += `&prepared=${prepared}`;
      let helperUrl = `${HELPER_URL}/${route}?url=${encodeURIComponent(helperTarget)}&dom_src=${encodeURIComponent(effectiveDomSrc || "")}&format=${encodeURIComponent(format || "mp4")}${clipOptions}`;
      // Instagram stories: separate sound stream, merged by the helper (only CDN URLs are passed on)
      if (audioSrc && /^https:\/\/[^/]*(cdninstagram\.com|fbcdn\.net)\//i.test(audioSrc)) {
        helperUrl += `&audio_src=${encodeURIComponent(audioSrc)}`;
      }
      // Lets the page show real progress on the button (see GET_PROGRESS)
      if (jobId && /^[a-z0-9]{6,32}$/.test(jobId)) helperUrl += `&job=${jobId}`;
      // Live streams: only the last N seconds (the page URL is the live channel / watch page)
      if (Number.isInteger(liveSeconds) && liveSeconds >= 5 && liveSeconds <= 300) helperUrl += `&live_seconds=${liveSeconds}`;
      const cookieParam = await cookiesParamFor(cleanUrl);
      if (cookieParam) helperUrl += `&cookies=${cookieParam}`;
      const clipRes = await helperFetch(helperUrl, { signal: AbortSignal.timeout(175000) });
      if (clipRes.ok) {
        const data = await clipRes.json();
        if (preparing) return { success: data?.prepared === true };
        if (data && data.success) {
          return {
            success: true,
            videoUrl: data.videoUrl,
            filename: data.filename,
            filePath: data.filePath,
            clipboardCopied: data.clipboardCopied === true,
            platform: platform,
            sourceUrl: cleanUrl,
            format: isMp3 ? "mp3" : "mp4"
          };
        }
        if (data && !data.success && data.error) {
          return {
            success: false,
            error: data.error === "post_card_failed" ? T("postFailed") : data.error
          };
        }
      } else {
        try {
          const errData = await clipRes.json();
          if (errData && errData.error) {
            return {
              success: false,
              error: errData.error
            };
          }
        } catch (_) {}
        if (isMp3) {
          return {
            success: false,
            error: T("mp3Failed")
          };
        }
      }
    }
  } catch (e) {
    console.warn("[KLIPS] Local helper request failed:", e);
    helperError = e && e.name === "TimeoutError"
      ? T("tooLong")
      : null;
  }

  if (preparing || card || (IS_MAC && !lite) || isMp3) {
    return { success: false, error: helperError || (card && helperOnline ? T("postFailed") : T(HELPER_OFFLINE)) };
  }

  // Helper: If local companion is running, ensure resolved video stream is copied to OS clipboard
  async function ensureClipboardCopied(result) {
    if (lite) return result;   // no desktop app: the caller keeps the file in the browser (LITE_CLIP)
    if (!result || !result.success || result.clipboardCopied) return result;
    if (!result.videoUrl) return result;

    try {
      const helperUrl = `http://127.0.0.1:48123/clip?url=${encodeURIComponent(result.videoUrl)}&dom_src=${encodeURIComponent(result.videoUrl)}&format=${encodeURIComponent(format || "mp4")}${clipOptions}`;
      const res = await helperFetch(helperUrl, { signal: AbortSignal.timeout(90000) });
      if (res.ok) {
        const data = await res.json();
        if (data && data.success) {
          console.log("⚡ [KLIPS] Fallback stream successfully copied to OS clipboard via companion!");
          return {
            ...result,
            filename: data.filename || result.filename,
            filePath: data.filePath,
            videoUrl: data.videoUrl,
            clipboardCopied: data.clipboardCopied === true
          };
        }
      }
    } catch (_) {}

    // The desktop service is running but couldn't put this video on the clipboard either. Don't
    // hand back a bare URL: the page would fall back to a browser download, which looks like
    // "KLIPS downloads instead of copying". (That download is only for when the service is off.)
    if (helperOnline) {
      return { success: false, error: helperError || T("notCopied") };
    }
    return result;
  }

  // 2. Direct DOM video element source (Instagram, TikTok, X)
  if (effectiveDomSrc && effectiveDomSrc.startsWith("http") && !effectiveDomSrc.startsWith("blob:")) {
    return await ensureClipboardCopied({
      success: true,
      videoUrl: effectiveDomSrc,
      platform: platform,
      sourceUrl: cleanUrl
    });
  }

  // 3. Tab-specific sniffed stream (valid up to 30 seconds)
  if (maySniff && tabId && tabMediaStreams.has(tabId)) {
    const rec = tabMediaStreams.get(tabId);
    if (rec.platform === platform && Date.now() - rec.timestamp < 30000) {
      tabMediaStreams.delete(tabId);
      return await ensureClipboardCopied({
        success: true,
        videoUrl: rec.videoUrl,
        platform: rec.platform,
        sourceUrl: cleanUrl
      });
    }
  }

  // 5. Dedicated API Fallbacks (When helper is offline)
  // #not-in-store
  // A) TikTok: TikWM API
  if (platform === "tiktok" && cleanUrl.includes("/video/")) {
    try {
      const res = await fetch(`https://www.tikwm.com/api/?url=${encodeURIComponent(cleanUrl)}`, { signal: AbortSignal.timeout(15000) });
      const data = await res.json();
      if (data && data.data && data.data.play) {
        return await ensureClipboardCopied({
          success: true,
          videoUrl: data.data.play,
          platform: "tiktok",
          sourceUrl: cleanUrl
        });
      }
    } catch (e) {
      console.warn("TikWM failed:", e);
    }
  }

  // #end
  // B) X (Twitter): Syndication & FxTwitter Fallback
  if (platform === "x") {
    try {
      const tweetId = cleanUrl.match(/status\/(\d+)/)?.[1];
      if (tweetId) {
        let directMp4 = null;

        // 1. Twitter Syndication API
        try {
          const synRes = await fetch(`https://cdn.syndication.twimg.com/tweet-result?id=${tweetId}&token=1`);
          if (synRes.ok) {
            const synData = await synRes.json();
            const variants = synData.video?.variants || [];
            const mp4s = variants
              .map(v => v.src || v.url)
              .filter(isTwitterProgressiveMp4);
            if (mp4s.length > 0) {
              directMp4 = mp4s[mp4s.length - 1];
            }
          }
        } catch (_) {}

        // #not-in-store
        // 2. FxTwitter API
        if (!directMp4) {
          try {
            const fxRes = await fetch(`https://api.fxtwitter.com/x/status/${tweetId}`);
            if (fxRes.ok) {
              const fxData = await fxRes.json();
              const videos = fxData.tweet?.media?.videos || fxData.tweet?.media?.all?.filter(m => m.type === "video") || [];
              for (const v of videos) {
                const variants = v.variants || v.formats || [];
                const mp4s = variants
                  .map(varItem => varItem.url || varItem.src)
                  .filter(isTwitterProgressiveMp4);
                if (mp4s.length > 0) {
                  directMp4 = mp4s[mp4s.length - 1];
                  break;
                }
                if (isTwitterProgressiveMp4(v.url)) {
                  directMp4 = v.url;
                  break;
                }
              }
            }
          } catch (_) {}
        }
        // #end

        if (directMp4) {
          return await ensureClipboardCopied({
            success: true,
            videoUrl: directMp4.replace(/&amp;/g, "&"),
            platform: "x",
            sourceUrl: cleanUrl
          });
        }
      }
    } catch (e) {
      console.warn("Twitter fallback failed:", e);
    }
  }

  // 6. Direct MP4 / WebM link
  if (cleanUrl.match(/\.(mp4|webm|mov)(\?.*)?$/i)) {
    return await ensureClipboardCopied({
      success: true,
      videoUrl: cleanUrl,
      platform: "direct",
      sourceUrl: cleanUrl
    });
  }

  return {
    success: false,
    error: T("streamFailed")
  };
}

/**
 * Sites like Vimeo, Facebook, Threads or a Reddit permalink only serve video to a logged-in
 * session, so yt-dlp needs the user's cookies for that site. They are sent ONLY to the local
 * KLIPS service (127.0.0.1), written to a temporary cookies file for that one download and
 * deleted right after. Never for other domains.
 */
const COOKIE_SITES = /(^|\.)(reddit\.com|facebook\.com|threads\.(net|com)|vimeo\.com|linkedin\.com|tumblr\.com|pinterest\.com|twitch\.tv|kick\.com|dailymotion\.com|bsky\.app|9gag\.com|streamable\.com)$/i;

async function cookiesParamFor(url) {
  try {
    const { hostname: host, pathname } = new URL(url);
    // Stories are only visible to a logged-in account (Instagram / TikTok); posts keep their own path.
    const isStory = /(^|\.)(instagram|tiktok)\.com$/i.test(host) && /\/stories?\//i.test(pathname);
    if ((!COOKIE_SITES.test(host) && !isStory) || !chrome.cookies || !chrome.cookies.getAll) return "";
    const cookies = await chrome.cookies.getAll({ url });
    if (!cookies.length) return "";
    const lines = ["# Netscape HTTP Cookie File"];
    for (const c of cookies) {
      const domain = c.hostOnly ? c.domain : (c.domain.startsWith(".") ? c.domain : "." + c.domain);
      lines.push([domain, c.hostOnly ? "FALSE" : "TRUE", c.path || "/", c.secure ? "TRUE" : "FALSE",
        Math.floor(c.expirationDate || 0), c.name, c.value].join("\t"));
    }
    const bytes = new TextEncoder().encode(lines.join("\n") + "\n");
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    const param = encodeURIComponent(btoa(bin));
    return param.length < 48000 ? param : ""; // keep the request line well under the helper's limit
  } catch (_) {
    return "";
  }
}

/** Runs inside X's page: the plain MP4 the page keeps next to the video it plays. The video is the
 *  one content.js marked, and the search ends at its own post, so it can't be another post's. */
function xVideoInPage(pick) {
  const video = document.querySelector(`video[data-klips-pick="${pick}"]`);
  let fiber = null;
  for (let el = video, i = 0; el && !fiber && i < 8; el = el.parentElement, i++) {
    const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
    if (key) fiber = el[key];
  }
  for (let i = 0; fiber && i < 60; fiber = fiber.return, i++) {
    if (fiber.type === "article") return null;
    const src = fiber.memoizedProps && fiber.memoizedProps.progressiveSrc;
    if (typeof src === "string") return src;
  }
  return null;
}

/** The same inside TikTok's page: its player gets the video's data, with the address of the MP4 (picture
 *  and sound together). The first data above the marked video is that player's own. */
function tiktokVideoInPage(pick) {
  const video = document.querySelector(`[data-klips-pick="${pick}"]`);
  let fiber = null;
  for (let el = video, i = 0; el && !fiber && i < 14; el = el.parentElement, i++) {
    const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
    if (key) fiber = el[key];
  }
  for (let i = 0; fiber && i < 40; fiber = fiber.return, i++) {
    for (const v of Object.values(fiber.memoizedProps || {})) {
      const data = v && typeof v === "object" && (v.video && typeof v.video === "object" ? v.video : v);
      if (data && typeof data.playAddr === "string" && data.playAddr) return { url: data.playAddr, id: String(v.id || data.id || "") };
    }
  }
  return null;
}

function isTikTokMp4(value) {
  try {
    const { protocol, hostname } = new URL(value);
    return protocol === "https:" && /(^|\.)(tiktok\.com|tiktokcdn(-us|-eu)?\.com|tiktokv\.(com|us))$/.test(hostname);
  } catch (_) { return false; }
}

/** Runs on TikTok's page: many of its files are only given to the page itself, the way its player asks. */
async function fetchOnPage(url, max) {
  try {
    const res = await fetch(url, { credentials: "include", signal: AbortSignal.timeout(90000) });
    if (!res.ok || Number(res.headers.get("Content-Length") || 0) > max) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length > max) return null;
    let binary = "";
    for (let i = 0; i < buf.length; i += 0x8000) binary += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(binary);
  } catch (_) { return null; }
}

/** The plain MP4 that X's or TikTok's own page holds for the video content.js marked. */
async function videoOnPage(sender, pick, url) {
  try {
    const host = new URL(sender.url || sender.tab.url).hostname;
    const tiktok = /(^|\.)tiktok\.com$/.test(host);
    if (!(tiktok || /(^|\.)(x|twitter)\.com$/.test(host)) || !/^[a-z0-9]{8,32}$/.test(String(pick))) return null;
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: sender.tab.id, frameIds: [sender.frameId || 0] }, world: "MAIN", func: tiktok ? tiktokVideoInPage : xVideoInPage, args: [pick],
    });
    if (!res || !res.result) return null;
    if (!tiktok) return isTwitterProgressiveMp4(res.result) ? { videoUrl: res.result, platform: "x" } : null;
    const wanted = (String(url).match(/\/video\/(\d+)/) || [])[1];
    if (!isTikTokMp4(res.result.url) || (wanted && res.result.id && wanted !== res.result.id)) return null;   // another video's data
    const [file] = await chrome.scripting.executeScript({
      target: { tabId: sender.tab.id, frameIds: [sender.frameId || 0] }, func: fetchOnPage, args: [res.result.url, LITE_MAX],
    });
    return { videoUrl: res.result.url, platform: "tiktok", file: file && file.result };
  } catch (_) { return null; }
}

function isTwitterProgressiveMp4(value) {
  try {
    const { hostname, pathname } = new URL(value);
    return hostname === "video.twimg.com" && /\.mp4$/i.test(pathname) &&
      !/\/(?:aud|audio|mp4a)\/|init|frag/i.test(pathname);
  } catch {
    return false;
  }
}

function detectPlatform(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host.includes("tiktok.com")) return "tiktok";
    if (host.includes("instagram.com")) return "instagram";
    if (/(?:^|\.)(?:twitter|x)\.com$/.test(host)) return "x";
    if (/(?:^|\.)linkedin\.com$/.test(host)) return "linkedin";
    if (host.includes("youtube.com") || host.includes("youtu.be")) return "shorts";
    return "other";
  } catch {
    return "other";
  }
}

async function saveToHistory(clipItem) {
  try {
    const { clipHistory = [] } = await chrome.storage.local.get("clipHistory");
    const updated = [
      {
        id: "clip_" + Date.now(),
        timestamp: new Date().toISOString(),
        ...clipItem
      },
      ...clipHistory.filter(item => item.sourceUrl !== clipItem.sourceUrl)
    ].slice(0, 10);

    await chrome.storage.local.set({ clipHistory: updated });
  } catch (err) {
    console.error("Failed to save history:", err);
  }
}

// Quality: the YouTube panel sends its own pick; every other Klip uses the default from the
// settings page (klipsDefaultQuality: 0 = original, or 360 / 480 / 720 / 1080 — the short side).
async function chosenMaxHeight(message) {
  if (message.maxHeight != null || message.format === "mp3") return message.maxHeight ?? null;
  try {
    const { klipsDefaultQuality } = await chrome.storage.local.get("klipsDefaultQuality");
    return [360, 480, 720, 1080].includes(klipsDefaultQuality) ? klipsDefaultQuality : null;
  } catch (_) {
    return null;
  }
}

const cancelledJobs = new Set();   // job ids the user cancelled with a second press

// ---------- New versions ----------
// The Chromium extension is loaded unpacked, so the browser never updates it. The popup and, once
// a day, a small note on the page after pressing Klip offer the new version; the desktop helper
// swaps the files (clip_helper.py, install_update) and this worker reloads the extension.
// The Firefox add-on updates itself.
const IS_FIREFOX = /^moz-extension:/.test(typeof location === "undefined" ? "" : location.href);
let clipsRunning = 0;

function newerVersion(a, b) {
  const pa = String(a).split(".").map(Number), pb = String(b).split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

/** Newest release on GitHub, asked again when the last answer is older than maxAge. GitHub answers
 *  only 60 API calls an hour per address, and whole providers share one: then the release page's own
 *  redirect says it (not in the store copy, which has no access to github.com), else the last answer. */
async function latestRelease(maxAge) {
  const { klipsLatest } = await chrome.storage.local.get("klipsLatest");
  if (klipsLatest && Date.now() - (klipsLatest.t || 0) < maxAge) return klipsLatest.v;
  const ask = async (url, read) => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      const m = res.ok && /(?:^|\/)v?(\d+\.\d+\.\d+)$/.exec(String(await read(res)));
      return m ? m[1] : null;
    } catch (_) { return null; }
  };
  const v = await ask("https://api.github.com/repos/Eumennn/Klips/releases/latest", async (r) => (await r.json()).tag_name)
    || await ask("https://github.com/Eumennn/Klips/releases/latest", (r) => r.url);
  if (!v) return klipsLatest ? klipsLatest.v : null;
  await chrome.storage.local.set({ klipsLatest: { v, t: Date.now() } });
  return v;
}

/** { latest, current } when there is something newer to install, else null. */
async function updateInfo(maxAge = 10 * 60 * 1000) {
  const current = chrome.runtime.getManifest().version;
  if (IS_FIREFOX || KLIPS_HELPER.isStore) {
    // Both stores update the extension themselves, but not the desktop app next to it: when the
    // store brings a newer extension, offer to bring the app up to the same version (same release).
    // /health itself, not getHelperHealth(): an app too old to know this copy (403 on clips) is
    // exactly the one that needs the offer. If it can't update itself, the offer copies the
    // install command, which brings any old app up to date.
    let health = null;
    try {
      const res = await fetch(`${HELPER_URL}/health`, { signal: AbortSignal.timeout(2000) });
      health = res.ok ? await res.json() : null;
    } catch (_) {}
    let app = health && /^\d+\.\d+\.\d+$/.test(String(health.version || "")) ? health.version : null;
    if (app && newerVersion(current, app)) {
      // Apps up to 2.1.73 can name an older version than the one installed (the release reuses the
      // exe when its code did not change): the files on disk have the last word.
      try {
        const res = await fetch(`${HELPER_URL}/update_status`, { signal: AbortSignal.timeout(2000) });
        const { installed } = res.ok ? await res.json() : {};
        if (/^\d+\.\d+\.\d+$/.test(String(installed || "")) && newerVersion(installed, app)) app = installed;
      } catch (_) {}
    }
    if (!app) return null;
    if (newerVersion(current, app)) return { latest: current, current: app, app: true };
    // The store takes days to bring a new extension; the app does not have to wait for it
    const latest = await latestRelease(maxAge);
    return latest && newerVersion(latest, app) ? { latest, current: app, app: true } : null;
  }
  const latest = await latestRelease(maxAge);
  return latest && newerVersion(latest, current) ? { latest, current } : null;
}

/** The note on the page: once a day, and never again for a version the user closed it for. */
async function updateOfferForPage() {
  const info = await updateInfo(3600 * 1000);
  if (!info) return null;
  const { klipsUpdPageOff, klipsUpdShown } = await chrome.storage.local.get(["klipsUpdPageOff", "klipsUpdShown"]);
  if (klipsUpdPageOff === info.latest || Date.now() - (klipsUpdShown || 0) < 24 * 3600 * 1000) return null;
  await chrome.storage.local.set({ klipsUpdShown: Date.now() });
  return info;
}

let updateRun = null;
/** The store copy of the extension itself. The browser looks for a new one every few hours; this asks
 *  now. Without a press nothing is reloaded: the browser puts it in when KLIPS is idle. */
async function checkStoreUpdate(pressed) {
  if (IS_FIREFOX || !KLIPS_HELPER.isStore || !chrome.runtime.requestUpdateCheck) return;
  try {
    const { klipsExtReady, klipsExtCheck } = await chrome.storage.local.get(["klipsExtReady", "klipsExtCheck"]);
    if (pressed) {
      await chrome.storage.local.set({ klipsExtAsked: Date.now() });
      if (klipsExtReady && newerVersion(klipsExtReady, chrome.runtime.getManifest().version)) return await reloadForUpdate();
    } else if (Date.now() - (klipsExtCheck || 0) < 3600 * 1000) return;   // the browser limits how often
    await chrome.storage.local.set({ klipsExtCheck: Date.now() });
    await chrome.runtime.requestUpdateCheck();   // a new one arrives at onUpdateAvailable below
  } catch (_) {}
}

async function reloadForUpdate() {
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  await pause(1500);   // the popup says "updated" first
  for (let i = 0; i < 180 && clipsRunning > 0; i++) await pause(1000);   // don't cut off a clip
  await chrome.storage.local.set({ klipsExtAsked: 0 });
  chrome.runtime.reload();
}

if (chrome.runtime.onUpdateAvailable) chrome.runtime.onUpdateAvailable.addListener(async (details) => {
  if (!KLIPS_HELPER.isStore || IS_FIREFOX) return;
  await chrome.storage.local.set({ klipsExtReady: details.version });
  const { klipsExtAsked } = await chrome.storage.local.get("klipsExtAsked");
  if (Date.now() - (klipsExtAsked || 0) < 10 * 60 * 1000) await reloadForUpdate();
});

function startUpdate() {
  if (!updateRun) updateRun = runUpdate().catch(() => reportUpdate("error", 0, "failed")).finally(() => { updateRun = null; });
  return updateRun;
}

// Popup and page follow storage.klipsUpdate (the write also keeps this worker awake)
function reportUpdate(stage, pct, error = null) {
  return chrome.storage.local.set({ klipsUpdate: { stage, pct, error, t: Date.now() } });
}

async function runUpdate() {
  const current = chrome.runtime.getManifest().version;
  // Store / Firefox copy: only the app is updated, to the newest release, and this
  // extension stays as it is (no reload). A folder copy is replaced with a newer one and reloads.
  const appOnly = IS_FIREFOX || KLIPS_HELPER.isStore;
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  await reportUpdate("downloading", 0);
  const info = appOnly ? await updateInfo().catch(() => null) : null;
  const target = info ? info.latest : current;      // what the app has to be at afterwards
  let started = null;
  try {
    const res = await helperFetch(`${HELPER_URL}/update`, { signal: AbortSignal.timeout(5000) });
    started = res.ok ? await res.json() : null;
  } catch (_) {}
  // no helper, one from before this feature (404), or a source checkout
  if (!started || !started.success) return reportUpdate("error", 0, "unsupported");

  let pct = 0;
  const deadline = Date.now() + 12 * 60 * 1000;
  while (Date.now() < deadline) {
    await pause(1000);
    let s = null;
    try {
      const res = await fetch(`${HELPER_URL}/update_status`, { signal: AbortSignal.timeout(2000) });
      s = res.ok ? await res.json() : null;
    } catch (_) {}
    if (!s) { await reportUpdate("restarting", pct); continue; }   // the helper is changing places
    if (s.stage === "error") return reportUpdate("error", 0, s.error || "failed");
    if (s.stage === "idle" || s.stage === "done") {
      // "idle" = a freshly started helper: the version on disk says whether the update went in
      const went = appOnly ? !!s.installed && !newerVersion(target, s.installed) : newerVersion(s.installed, current);
      if (!went) return reportUpdate("error", 0, "failed");
      if (appOnly) { helperAuth = { ok: true, at: 0 }; await reportUpdate("done", 100); return checkStoreUpdate(true); }   // new app, new token
      for (let i = 0; i < 180 && clipsRunning > 0; i++) await pause(1000);   // don't cut off a clip
      await reportUpdate("done", 100);
      await pause(1200);
      chrome.runtime.reload();
      return;
    }
    pct = s.pct || pct;
    await reportUpdate(s.stage, pct);
  }
  return reportUpdate("error", 0, "failed");
}

/** Photos are read only from the picture servers of the sites that have a photo button. */
function photoUrlOf(text) {
  try {
    const url = new URL(text);
    return url.protocol === "https:" && /(\.cdninstagram\.com|\.fbcdn\.net|^pbs\.twimg\.com|^(preview|external-preview|i)\.redd\.it|^media\.licdn\.com)$/.test(url.hostname) ? url : null;
  } catch (_) { return null; }
}

/** Anonymous usage counts, so a site that broke shows up before anyone has to write in.
 *  Sent per Klip press: the site's name (from a fixed list, never the link or page), the result
 *  ("ok" or a short error code), app or web mode, and the extension version, with a random id
 *  made on this computer. No person profile, no location. One switch in Settings turns it off.
 *  Firefox copies send nothing. */
const STATS_KEY = "phc_AeJU5FK58jd5sKG6G74bKThDb95eGBsSpGPZXnWYLAeD";
const STATS_URL = "https://eu.i.posthog.com/capture/";
const STAT_SITES = ["tiktok", "instagram", "x", "twitter", "youtube", "reddit", "facebook", "linkedin", "bsky", "threads",
  "tumblr", "pinterest", "twitch", "kick", "vimeo", "dailymotion", "streamable", "9gag"];
function statSite(url) {
  try {
    const parts = new URL(url).hostname.split(".");
    const name = parts.length > 1 ? parts[parts.length - 2] : "";
    return name === "twitter" ? "x" : STAT_SITES.includes(name) ? name : "other";
  } catch (_) { return "other"; }
}
/** A short name for an error the app or a site wrote out as a sentence. Only the name is sent, never the text. */
function statResult(result) {
  const s = String(result || "error");
  if (/^[a-z0-9_-]{1,40}$/i.test(s)) return s;
  const known = typeof KLIPS_I18N !== "undefined" && KLIPS_I18N.errorKey && KLIPS_I18N.errorKey(s);
  if (known) return known;
  const http = s.match(/\bHTTP(?: Error)?\s*(\d{3})\b/i);
  if (http) return `http-${http[1]}`;
  const kinds = [
    ["bot-check", /not a bot|captcha|unusual traffic/i],   // before login: YouTube says "Sign in to confirm you're not a bot"
    ["login", /sign in|log ?in|cookies?|confirm (you|your age)|age[- ]restrict|members[- ]only|private video|giriş yap/i],
    ["rate-limit", /too many requests|rate[- ]?limit|429/i],
    ["unavailable", /unavailable|removed|deleted|no longer|does not exist|not found|kaldırıl/i],
    ["unsupported", /unsupported url/i],
    ["invalid-url", /invalid url|no url or stream/i],
    ["format", /requested format|no video formats|format is not available|drm/i],
    ["ffmpeg", /ffmpeg/i],
    ["timeout", /timed? ?out|too long|zaman aşımı|çok uzun/i],
    ["network", /network|connection|resolve host|unreachable|ssl|bağlantı/i],
    ["clipboard", /clipboard|pano/i],
  ];
  for (const [name, re] of kinds) if (re.test(s)) return name;
  return "other";
}

async function sendStat(result, mode, url) {
  if (IS_FIREFOX) return;
  try {
    const s = await chrome.storage.local.get(["klipsStats", "klipsStatsId"]);
    if (s.klipsStats === false) return;
    let id = s.klipsStatsId;
    if (!id) { id = crypto.randomUUID(); await chrome.storage.local.set({ klipsStatsId: id }); }
    await fetch(STATS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(5000),
      body: JSON.stringify({
        api_key: STATS_KEY,
        event: "klip",
        distinct_id: id,
        properties: {
          site: statSite(url),
          result: statResult(result),
          mode: mode === "web" ? "web" : "app",
          version: chrome.runtime.getManifest().version,
          store: !!KLIPS_HELPER.isStore,
          $process_person_profile: false,
          $geoip_disable: true,
        },
      }),
    });
  } catch (_) {}
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "STAT") {
    sendStat(message.result, message.mode, (sender.tab && sender.tab.url) || sender.url || "");
    return false;
  }

  if (message.action === "HELPER_HEALTH") {
    // No answer within the time limit = a busy app (converting a long clip), not a missing one:
    // pages must not switch to lite mode for that. A refused connection fails at once.
    getHelperHealth().then(sendResponse, (e) => sendResponse(e && e.name === "TimeoutError" ? { busy: true, active: true } : null));
    return true;
  }

  if (message.action === "HELPER_REJECTED") {
    // the app runs, but not for this copy of the extension (kept in session storage: the worker restarts)
    chrome.storage.session.get("klipsRejected").then((r) => sendResponse(!!(r && r.klipsRejected)), () => sendResponse(false));
    return true;
  }

  if (message.action === "OPEN_KLIPS_FOLDER") {
    const path = message.filePath ? `/open_file?path=${encodeURIComponent(message.filePath)}` : "/open_folder";
    helperFetch(HELPER_URL + path)
      .then(response => sendResponse({ success: response.ok }), () => sendResponse({ success: false }));
    return true;
  }

  if (message.action === "COPY_AGAIN") {
    // The same video pressed again. With the app: its file goes on the clipboard once more. Without
    // it: the page has put the link back, and the file must still be waiting for that link here.
    (async () => {
      if (message.marker) {
        const { klipsPending } = await chrome.storage.local.get("klipsPending");
        return !!(klipsPending && klipsPending.marker === String(message.marker) && await (await caches.open("klips-lite")).match(LITE_KEY));
      }
      if (!message.filePath) return false;
      const res = await helperFetch(`${HELPER_URL}/copy?path=${encodeURIComponent(message.filePath)}`, { signal: AbortSignal.timeout(6000) });
      return res.ok && !!(await res.json()).success;
    })().then((success) => sendResponse({ success }), () => sendResponse({ success: false }));
    return true;
  }

  if (message.action === "UPDATE_INFO" || message.action === "UPDATE_OFFER") {
    (message.action === "UPDATE_INFO" ? updateInfo() : updateOfferForPage()).then(sendResponse, () => sendResponse(null));
    return true;
  }

  if (message.action === "CHECK_STORE") {
    checkStoreUpdate(false);
    sendResponse({ success: true });
    return false;
  }

  if (message.action === "UPDATE_KLIPS") {
    startUpdate();
    sendResponse({ success: true });
    return false;
  }

  if (message.action === "X_POST_MP4") {
    if (detectPlatform(sender.url || "") !== "x") return false;
    videoOnPage(sender, message.pick).then(result => sendResponse(result?.videoUrl || null));
    return true;
  }

  if (message.action === "PREPARE_VIDEO") {
    if (!sender.tab?.active || sender.tab.incognito || !/^[a-z0-9]{6,32}$/.test(message.jobId || "")) {
      sendResponse({ success: false });
      return false;
    }
    chosenMaxHeight(message)
      .then(height => resolveVideo(message.url, sender.tab.id, message.domSrc, message.inPageUrl,
        null, null, "mp4", null, message.jobId, null, height, false, null, null, true))
      .then(r => sendResponse({ success: r?.success === true }), () => sendResponse({ success: false }));
    return true;
  }

  if (message.action === "RESOLVE_VIDEO") {
    const tabId = sender.tab ? sender.tab.id : null;
    clipsRunning++;
    chosenMaxHeight(message)
      .then((maxHeight) => resolveVideo(message.url, tabId, message.domSrc, message.inPageUrl, message.startTime, message.endTime, message.format || "mp4", message.audioSrc, message.jobId, message.liveSeconds, maxHeight, false, message.card, message.speed, false, message.prepared))
      .then(async (result) => {
        if (message.jobId && cancelledJobs.has(String(message.jobId))) {
          sendResponse({ success: false, cancelled: true, error: T("cancelled") });
          return;
        }
        if (result && result.success) {
          await saveToHistory({
            videoUrl: result.videoUrl,
            filename: result.filename,
            filePath: result.filePath,
            sourceUrl: result.sourceUrl,
            platform: result.platform,
            format: message.format || "mp4",
            startTime: message.startTime ?? null,
            endTime: message.endTime ?? null,
            title: (message.format === "mp3" ? "🎵 " : "") + (message.title || "KLIPS Video")
          });
          // a copy again from the history is not a new clip: no second saved copy
          if (message.keep !== false) {
            const keptId = await keepCopy(result, message.format === "mp3" ? "mp3" : "mp4");
            if (keptId !== null) result.keptId = keptId;
          }
        }
        sendResponse(result || { success: false, error: T("unknownResult") });
      })
      .catch((err) => {
        console.error("resolveVideo error:", err);
        sendResponse({ success: false, error: err.message || T("genericError") });
      })
      .finally(() => { clipsRunning--; });
    return true;
  }

  if (message.action === "CLIP_RESULT") {
    const job = String(message.jobId || "");
    if (!/^[a-z0-9]{6,32}$/.test(job)) { sendResponse(null); return false; }
    helperFetch(`${HELPER_URL}/result?job=${job}`, { signal: AbortSignal.timeout(3000) })
      .then((res) => res.ok ? res.json() : null).then(sendResponse, () => sendResponse(null));
    return true;
  }

  if (message.action === "CANCEL_JOB") {
    // Second press on a busy button: the helper stops that clip, and whatever it still returns
    // (or a fallback finds) is dropped — no clipboard, no history entry
    const job = String(message.jobId || "");
    if (!/^[a-z0-9]{6,32}$/.test(job)) { sendResponse({ success: false }); return false; }
    cancelledJobs.add(job);
    setTimeout(() => cancelledJobs.delete(job), 10 * 60 * 1000);
    helperFetch(`${HELPER_URL}/cancel?job=${job}`, { signal: AbortSignal.timeout(3000) })
      .then(r => sendResponse({ success: r.ok }), () => sendResponse({ success: false }));
    return true;
  }

  if (message.action === "GET_PROGRESS") {
    const job = String(message.jobId || "");
    if (!/^[a-z0-9]{6,32}$/.test(job)) { sendResponse({ pct: 0 }); return false; }
    fetch(`${HELPER_URL}/progress?job=${job}`, { signal: AbortSignal.timeout(1500) })
      .then(r => r.json()).then(d => sendResponse(d), () => sendResponse({ pct: 0 }));
    return true;
  }

  if (message.action === "FETCH_CLIP_FILE") {
    // Only finished clips served by the local helper; capped so the message stays well below
    // Chrome's 64 MB messaging limit after base64 encoding.
    (async () => {
      try {
        const url = String(message.url || "");
        if (!url.startsWith(`${HELPER_URL}/video/`)) throw new Error("Not a KLIPS clip URL");
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const len = Number(res.headers.get("Content-Length") || 0);
        if (len > 40 * 1024 * 1024) throw new Error("Clip too large to drag");
        const buf = new Uint8Array(await res.arrayBuffer());
        if (buf.length > 40 * 1024 * 1024) throw new Error("Clip too large to drag");
        let binary = "";
        for (let i = 0; i < buf.length; i += 0x8000) {
          binary += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
        }
        sendResponse({ success: true, base64: btoa(binary), size: buf.length });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  // Without the desktop app a browser can't put a video on the clipboard. Lite mode: the page
  // puts the video's link there, and the file waits here. Pasting that exact link into a web chat
  // (drop-bridge.js) pastes the file instead. Only plain MP4 files: streams in pieces need the app.
  if (message.action === "LITE_CLIP") {
    const tabId = sender.tab ? sender.tab.id : null;
    (async () => {
      try {
        const onPage = message.pick ? await videoOnPage(sender, message.pick, message.url) : null;
        let r = onPage ? { success: true, ...onPage }
          : await resolveVideo(message.url, tabId, message.domSrc, null, null, null, "mp4", null, null, null, null, true);
        // each way this fails has its own short name, so the anonymous count shows which one it was
        const fail = (code) => Object.assign(new Error(code), { liteCode: code });
        const src = r && r.success && r.videoUrl;
        const redditId = (String(message.url || "").match(/^https:\/\/v\.redd\.it\/([a-z0-9]+)(?:[/?#]|$)/i) || [])[1];
        if (!src && !redditId) throw fail("lite-no-source");
        if (src && (!/^https:/i.test(src) || /\.(m3u8|mpd|m4s)(\?|$)/i.test(src))) throw fail("lite-stream");
        const ctrl = new AbortController();
        // a stalled download must not leave the button "preparing" for ever
        let timedOut = false;
        const stall = setTimeout(() => { timedOut = true; ctrl.abort(); }, 90000);
        const joined = async () => {
          try {
            const file = await redditFromPieces(redditId, ctrl.signal);
            r = { success: true, platform: "reddit" };
            return new Response(file, { headers: { "Content-Type": "video/mp4" } });
          } catch (e) {
            clearTimeout(stall);
            throw e && (e.liteCode || e.message === "too-big") ? e : fail(timedOut ? "lite-timeout" : "lite-pieces-failed");
          }
        };
        let res = src ? null : await joined();
        try {
          if (!res) res = r.file ? new Response(Uint8Array.from(atob(r.file), (c) => c.charCodeAt(0)), { headers: { "Content-Type": "video/mp4" } })
            : await fetch(src, { credentials: "include", signal: ctrl.signal });
        }
        catch (_) { clearTimeout(stall); throw fail(timedOut ? "lite-timeout" : "lite-fetch-failed"); }
        if (!res.ok && redditId) res = await joined();   // the player's ready file is gone
        if (!res.ok) { clearTimeout(stall); throw fail(`lite-http-${res.status}`); }
        const type = res.headers.get("Content-Type") || "";
        if (/^(text|application\/json)/i.test(type)) throw fail("lite-not-video");
        if (Number(res.headers.get("Content-Length") || 0) > LITE_MAX) { ctrl.abort(); throw new Error("too-big"); }
        // no (honest) length: count while reading and stop past the limit, never load a huge video
        const parts = [];
        let got = 0;
        const reader = res.body.getReader();
        try {
          for (;;) {
            let chunk;
            try { chunk = await reader.read(); }
            catch (_) { throw fail(timedOut ? "lite-timeout" : "lite-fetch-failed"); }
            if (chunk.done) break;
            got += chunk.value.length;
            if (got > LITE_MAX) { ctrl.abort(); throw new Error("too-big"); }
            parts.push(chunk.value);
          }
        } finally { clearTimeout(stall); }
        const video = new Blob(parts, { type: "video/mp4" });
        if (video.size < 20000) throw fail("lite-too-small");
        // "Copy sound only": the video's own AAC sound, as an M4A file
        const kind = message.sound === true ? { type: "audio/mp4", ext: "m4a" } : { type: "video/mp4", ext: "mp4" };
        const blob = message.sound === true ? new Blob([m4aFromMp4(new Uint8Array(await video.arrayBuffer()))], { type: kind.type }) : video;
        const cache = await caches.open("klips-lite");
        await cache.put(LITE_KEY, new Response(blob, { headers: { "Content-Type": kind.type } }));
        const name = `KLIPS_${r.platform || "video"}_${Date.now()}.${kind.ext}`;
        await chrome.storage.local.set({ klipsPending: { marker: String(message.marker || ""), name, size: blob.size, at: Date.now() } });
        sendResponse({ success: true, size: blob.size, name });
      } catch (err) {
        console.warn("[KLIPS] lite clip failed:", err && err.message);
        sendResponse({ success: false, error: err && err.message === "too-big" ? "too-big" : (err && err.liteCode) || "no-plain-file" });
      }
    })();
    return true;
  }

  if (message.action === "GET_LITE_CLIP") {
    (async () => {
      try {
        const { klipsPending } = await chrome.storage.local.get("klipsPending");
        const res = klipsPending && await (await caches.open("klips-lite")).match(LITE_KEY);
        if (!res) throw new Error("gone");
        const buf = new Uint8Array(await res.arrayBuffer());
        let binary = "";
        for (let i = 0; i < buf.length; i += 0x8000) binary += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
        sendResponse({ success: true, base64: btoa(binary), name: klipsPending.name });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (message.action === "FETCH_BLOB") {
    // Fetch video as base64 from background (bypasses content-script CORS restrictions)
    (async () => {
      try {
        const res = await fetch(message.url, {
          headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36" }
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const arrayBuf = await res.arrayBuffer();
        const uint8 = new Uint8Array(arrayBuf);
        // Convert to base64 in chunks to avoid call stack overflow
        let binary = "";
        const chunkSize = 8192;
        for (let i = 0; i < uint8.length; i += chunkSize) {
          binary += String.fromCharCode(...uint8.subarray(i, i + chunkSize));
        }
        const base64 = btoa(binary);
        sendResponse({ success: true, base64, mimeType: "video/mp4" });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  // ----- "Copy this image / video" (content/media-copy.js) -----
  if (message.action === "FETCH_MEDIA") {
    // a picture on another server than the page (no CORS for the page): read it here
    (async () => {
      try {
        if (!/^https?:/i.test(String(message.url || ""))) throw new Error("bad-url");
        const res = await fetch(message.url, { credentials: "include", signal: AbortSignal.timeout(30000) });
        if (!res.ok) throw new Error(`http-${res.status}`);
        const buf = new Uint8Array(await res.arrayBuffer());
        if (buf.length > LITE_MAX) throw new Error("too-big");
        let binary = "";
        for (let i = 0; i < buf.length; i += 0x8000) binary += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
        sendResponse({ success: true, base64: btoa(binary), type: res.headers.get("Content-Type") || "" });
      } catch (err) {
        sendResponse({ success: false, error: (err && err.message) || "fetch-failed" });
      }
    })();
    return true;
  }

  if (message.action === "COPY_MEDIA_TAB") {
    // the popup's "Copy the video on this page"; it has closed by now, give the page its focus back
    if (sender.tab || typeof message.tabId !== "number") return false;
    chrome.tabs.get(message.tabId).then((tab) => {
      if (!tab || !/^https?:/i.test(tab.url || "")) return;
      setTimeout(() => copyMediaFromMenu({ menuItemId: "klips-media-auto", frameId: 0, pageUrl: tab.url, srcUrl: "" }, tab), 150);
    }, () => {});
    return false;
  }

  if (message.action === "COPY_WHATSAPP_MEDIA") {
    // One-click KLIPS button inside WhatsApp Web's fullscreen media viewer (content/drop-bridge.js).
    // Strictly restricted to https://web.whatsapp.com tabs.
    const tab = sender.tab;
    let origin = "";
    try { origin = new URL(sender.url || (tab && tab.url) || "").origin; } catch (_) {}
    if (!tab || tab.id == null || origin !== "https://web.whatsapp.com") {
      sendResponse({ success: false, error: "origin-refused" });
      return false;
    }
    const menuItemId = message.mediaType === "image" ? "klips-media-image"
      : message.mediaType === "video" ? "klips-media-video" : "klips-media-auto";
    const srcUrl = typeof message.srcUrl === "string" && /^(https:\/\/|blob:|data:image\/)/i.test(message.srcUrl)
      ? message.srcUrl : "";
    copyMediaFromMenu({ menuItemId, frameId: sender.frameId || 0, pageUrl: tab.url || sender.url, srcUrl, preLinked: !!message.preLinked }, tab)
      .then((result) => sendResponse({ success: result === "video" || result === "video-lite" || result === "image", result: result || "" }),
            () => sendResponse({ success: false, result: "" }));
    return true;
  }

  if (message.action === "FETCH_IN_PAGE") {
    // a same-site address only the page can read (WhatsApp Web's /stream/video): read it there
    const tabId = sender.tab && sender.tab.id;
    let sameSite = false;
    try { sameSite = new URL(message.url).origin === new URL(sender.url || sender.tab.url).origin; } catch (_) {}
    if (tabId == null || !sameSite || !/^[\w-]{8,64}$/.test(String(message.nonce || ""))) { sendResponse({ success: false, error: "page-refused" }); return false; }
    chrome.scripting.executeScript({
      target: { tabId, frameIds: [sender.frameId || 0] }, world: "MAIN",
      func: readByRangesInPage, args: [message.url, message.nonce, MEDIA_MAX],
    }).then(() => sendResponse({ success: true }), (e) => sendResponse({ success: false, error: "page-" + ((e && e.message) || "error").slice(0, 30) }));
    return true;
  }

  if (message.action === "MEDIA_BEGIN") {
    (async () => {
      const size = Number(message.size) || 0;
      let health = null;
      // (noApp: the page asked a moment ago and there is none)
      if (!message.noApp) try { health = await getHelperHealth(); } catch (_) {}
      const app = !!(health && health.media);
      // without the app the file waits here (as in lite mode), so it must fit in one message later
      if (!size || size > (app ? MEDIA_MAX : LITE_MAX)) { sendResponse({ error: "too-big" }); return; }
      const id = crypto.randomUUID();
      for (const [k, u] of mediaUploads) if (Date.now() - u.at > 10 * 60 * 1000) mediaUploads.delete(k);
      mediaUploads.set(id, { parts: [], got: 0, size, app, at: Date.now(),
        ext: /^(mp4|webm|mov)$/.test(message.ext) ? message.ext : "mp4",
        source: String(message.source || "").slice(0, 2000), marker: String(message.marker || "") });
      sendResponse({ id, lite: !app });
    })();
    return true;
  }

  if (message.action === "MEDIA_CHUNK") {
    const u = mediaUploads.get(message.id);
    try {
      const bin = atob(String(message.base64 || ""));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      if (!u || u.got + bytes.length > u.size) throw new Error("bad");
      u.parts.push(bytes); u.got += bytes.length; u.at = Date.now();
      sendResponse({ success: true });
    } catch (_) {
      mediaUploads.delete(message.id);
      sendResponse({ success: false });
    }
    return false;
  }

  if (message.action === "MEDIA_END") {
    const u = mediaUploads.get(message.id);
    mediaUploads.delete(message.id);
    (async () => {
      try {
        if (!u || u.got !== u.size) throw new Error("incomplete");
        const type = u.ext === "webm" ? "video/webm" : u.ext === "mov" ? "video/quicktime" : "video/mp4";
        const blob = new Blob(u.parts, { type });
        if (u.app) {
          const q = `ext=${u.ext}&source=${encodeURIComponent(u.source)}`;
          const res = await helperFetch(`${HELPER_URL}/media?${q}`, { method: "POST", body: blob, headers: { "Content-Type": type }, signal: AbortSignal.timeout(120000) });
          const data = res.ok ? await res.json() : null;
          sendResponse({ success: !!(data && data.success) });
        } else {
          const cache = await caches.open("klips-lite");
          await cache.put(LITE_KEY, new Response(blob, { headers: { "Content-Type": type } }));
          await chrome.storage.local.set({ klipsPending: { marker: u.marker, name: `KLIPS_video_${Date.now()}.${u.ext}`, size: blob.size, at: Date.now() } });
          sendResponse({ success: true, lite: true });
        }
      } catch (err) {
        console.warn("[KLIPS] media copy failed:", err && err.message);
        sendResponse({ success: false });
      }
    })();
    return true;
  }

  if (message.action === "POST_CARD") {
    // "Copy video with post": hands the card (PNG) to the desktop app; the clip then names it
    (async () => {
      try {
        const bin = atob(String(message.base64 || ""));
        if (!bin.length || bin.length > 8 * 1024 * 1024) throw new Error("bad card");
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const res = await helperFetch(`${HELPER_URL}/post_card`, {
          method: "POST", body: bytes, headers: { "Content-Type": "image/png" }, signal: AbortSignal.timeout(10000),
        });
        const data = res.ok ? await res.json() : null;
        sendResponse(data && data.card ? { success: true, card: data.card } : { success: false });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (message.action === "FETCH_PHOTO") {
    (async () => {
      try {
        const url = photoUrlOf(message.url);
        if (!url) throw new Error("unsupported");
        const res = await fetch(url.href, { signal: AbortSignal.timeout(20000) });
        const type = (res.headers.get("Content-Type") || "").split(";")[0].trim();
        if (!res.ok || !type.startsWith("image/")) throw new Error(`HTTP ${res.status} ${type}`);
        const buf = new Uint8Array(await res.arrayBuffer());
        if (buf.length > 40 * 1024 * 1024) throw new Error("too large");
        let binary = "";
        for (let i = 0; i < buf.length; i += 0x8000) binary += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
        sendResponse({ success: true, base64: btoa(binary), type });
      } catch (err) {
        sendResponse({ success: false, error: err.message });
      }
    })();
    return true;
  }

  if (message.action === "DOWNLOAD_PHOTO") {
    const url = photoUrlOf(message.url);
    if (!url) { sendResponse({ success: false, error: "unsupported" }); return; }
    // Instagram's "stp=dst-jpg…" and X's "format=jpg" say what is really sent, whatever the name in the address is
    const sent = /(?:^|_)dst-(jpe?g|webp|png)/.exec(url.searchParams.get("stp") || "") || /^(jpe?g|webp|png)$/.exec(url.searchParams.get("format") || "");
    const ext = (sent ? sent[1] : (/\.(jpe?g|png|webp|gif|heic)$/i.exec(url.pathname) || [, "jpg"])[1]).toLowerCase().replace("jpeg", "jpg");
    const site = /twimg/.test(url.hostname) ? "x" : /redd\.it/.test(url.hostname) ? "reddit" : /licdn/.test(url.hostname) ? "linkedin" : "instagram";
    chrome.downloads.download({ url: url.href, filename: `KLIPS_${site}_${Date.now()}.${ext}`, saveAs: false }, (downloadId) => {
      const error = chrome.runtime.lastError;
      sendResponse(error ? { success: false, error: error.message } : { success: true, downloadId });
    });
    return true;
  }

  if (message.action === "TRIGGER_DOWNLOAD") {
    const isAudio = message.format === "mp3" || (message.videoUrl && message.videoUrl.endsWith(".mp3"));
    downloadClip(message.videoUrl, message.filename, message.platform, isAudio ? "mp3" : "mp4")
      .then((downloadId) => sendResponse({ success: true, downloadId }),
            (e) => sendResponse({ success: false, error: String(e && e.message || e) }));
    return true;
  }

  // The copy "Keep my clips" (or the download button) saved: show it in its folder
  if (message.action === "SHOW_DOWNLOAD") {
    try { chrome.downloads.show(Number(message.downloadId)); sendResponse({ success: true }); }
    catch (_) { sendResponse({ success: false }); }
    return false;
  }
});
