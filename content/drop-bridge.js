/**
 * KLIPS — drop bridge for web chat apps (WhatsApp Web, Telegram Web, Discord, Messenger, Instagram/X DMs…).
 *
 * Why it exists: when a clip is dragged out of the KLIPS capsule into ANOTHER tab, Chrome usually
 * drops the File that the page attached — the target only sees our custom drag type. WhatsApp
 * additionally ignores files that have no file-system entry, even when they do arrive.
 *
 * What we do: the KLIPS drag carries "application/x-klips-clip" = {name, url, mime}, where url is
 * the clip served by the local KLIPS helper. On drop we take over, fetch the clip through the
 * extension's background (pages can't reach 127.0.0.1 themselves) and hand it to the app:
 *   • WhatsApp: its own "Photos & videos" picker, then a paste; confirmed by the media preview.
 *   • Other apps: a drop event carrying the real File at the same spot, then a paste.
 * If the app still doesn't take it, we focus the message box and say Ctrl+V/⌘V — the clip is on
 * the clipboard already. Drops that aren't KLIPS clips are never touched.
 */
(function () {
  "use strict";
  const T = (k, v) => KLIPS_I18N.t(k, v);
  // When KLIPS is updated or reloaded, the copy already running in an open tab loses its link to
  // the extension (chrome.runtime disappears). Each copy therefore gets a token: the newest copy
  // takes over, and older or disconnected copies step aside instead of grabbing the drop and failing.
  const TOKEN = Math.random().toString(36).slice(2);
  window.__KLIPS_DROP_BRIDGE__ = TOKEN;
  const alive = () => {
    try { return !!(chrome && chrome.runtime && chrome.runtime.id); } catch (_) { return false; }
  };
  const inCharge = () => window.__KLIPS_DROP_BRIDGE__ === TOKEN && alive();

  const MARKER = "application/x-klips-clip";
  const IS_WHATSAPP = location.hostname === "web.whatsapp.com";
  const IS_MAC = /mac/i.test(navigator.platform || navigator.userAgent);
  const PASTE_KEY = IS_MAC ? "⌘V" : "Ctrl+V";
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = (...a) => console.log("⚡ [KLIPS drop]", ...a);
  let replaying = false; // true while we re-dispatch our own synthetic drop

  const typesOf = (dt) => Array.prototype.slice.call((dt && dt.types) || []);
  const hasMarker = (dt) => typesOf(dt).includes(MARKER);

  function readMarker(dt) {
    try {
      const raw = dt.getData(MARKER);
      if (!raw) return null;
      if (raw.trim().startsWith("{")) return JSON.parse(raw);
      return { name: raw, url: `http://127.0.0.1:48123/video/${encodeURIComponent(raw)}` }; // older KLIPS builds
    } catch (_) { return null; }
  }

  /** The first dropped media file, plus whether it has a real file-system entry. */
  function droppedMedia(dt) {
    for (const item of Array.from((dt && dt.items) || [])) {
      if (item.kind !== "file") continue;
      const file = item.getAsFile && item.getAsFile();
      if (!file) continue;
      if (!/^(video|audio)\//.test(file.type) && !/\.(mp4|mov|m4v|webm|mp3|m4a)$/i.test(file.name)) continue;
      let entry = null;
      try { entry = item.webkitGetAsEntry ? item.webkitGetAsEntry() : null; } catch (_) {}
      return { file, hasEntry: !!entry };
    }
    return null;
  }

  function fetchClip(info) {
    return new Promise((resolve, reject) => {
      if (!alive()) return reject(new Error(T("tabReload")));
      try {
        chrome.runtime.sendMessage({ action: "FETCH_CLIP_FILE", url: info.url }, (res) => {
          if (chrome.runtime.lastError || !res || !res.success) {
            return reject(new Error((res && res.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message) || "fetch failed"));
          }
          const bin = atob(res.base64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const mime = info.mime || (/\.mp3$/i.test(info.name) ? "audio/mpeg" : "video/mp4");
          resolve(new File([bytes], info.name || "KLIPS.mp4", { type: mime }));
        });
      } catch (e) { reject(e); }
    });
  }

  // ---------- UI ----------
  let toastEl = null;
  let toastTimer = null;
  function toast(text, ms = 4500) {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.setAttribute("role", "status");
      toastEl.style.cssText = "position:fixed;top:20px;left:50%;transform:translateX(-50%);z-index:2147483647;" +
        "max-width:min(560px,calc(100vw - 32px));padding:10px 16px;border-radius:18px;background:rgba(14,14,16,.95);" +
        "color:#f5f5f7;font:600 13px/1.4 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;text-align:center;" +
        "border:1px solid rgba(255,255,255,.12);box-shadow:0 20px 50px rgba(0,0,0,.5);pointer-events:none";
      document.documentElement.appendChild(toastEl);
    }
    toastEl.textContent = text;
    toastEl.style.display = "block";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.style.display = "none"; }, ms);
  }

  // ---------- message box ----------
  function findComposer(near) {
    if (IS_WHATSAPP) {
      return document.querySelector("#main footer div[contenteditable='true']")
        || document.querySelector("footer div[contenteditable='true'][role='textbox']")
        || document.querySelector("div[contenteditable='true'][data-tab='10']");
    }
    const editable = (el) => el && (el.isContentEditable || el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && el.type === "text"));
    if (editable(document.activeElement)) return document.activeElement;
    const all = Array.from(document.querySelectorAll("[contenteditable='true'], [role='textbox'], textarea"))
      .filter((el) => el.offsetParent !== null && el.getBoundingClientRect().width > 80);
    if (!all.length) return null;
    if (!near) return all[all.length - 1];
    // the message box closest to where the clip was dropped
    const d = (el) => { const r = el.getBoundingClientRect(); return Math.hypot(r.left + r.width / 2 - near.x, r.top + r.height / 2 - near.y); };
    return all.sort((a, b) => d(a) - d(b))[0];
  }

  function pasteFile(target, file) {
    const dt = new DataTransfer();
    dt.items.add(file);
    target.focus();
    target.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    log("dispatched paste");
  }

  /** Resolves true if a new media preview (video / blob image) appears within `ms`. */
  function waitForPreview(ms) {
    return new Promise((resolve) => {
      const sel = "video, img[src^='blob:'], [style*='blob:']";
      const before = new Set(document.querySelectorAll(sel));
      const check = () => Array.from(document.querySelectorAll(sel)).some((el) => !before.has(el));
      const obs = new MutationObserver(() => { if (check()) { obs.disconnect(); clearTimeout(t); resolve(true); } });
      obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["src", "style"] });
      const t = setTimeout(() => { obs.disconnect(); resolve(check()); }, ms);
    });
  }

  // ---------- WhatsApp ----------
  function findMediaInput() {
    return Array.from(document.querySelectorAll("input[type='file']"))
      .find((i) => /video|image\/\*/i.test(i.getAttribute("accept") || "")) || null;
  }
  function findAttachButton() {
    const footer = document.querySelector("#main footer") || document;
    const icon = footer.querySelector("[data-icon='plus-rounded'], [data-icon='plus'], [data-icon='attach-menu-plus'], [data-icon='clip'], [data-icon='attach']");
    if (icon) return icon.closest("button, div[role='button'], span[role='button']") || icon;
    return footer.querySelector("button[title*='Ekle' i], button[title*='Attach' i], [aria-label*='Ekle' i][role='button'], [aria-label*='Attach' i][role='button'], button[aria-label*='Ekle' i], button[aria-label*='Attach' i]");
  }
  async function attachViaPicker(file) {
    let input = findMediaInput();
    if (!input) {
      const btn = findAttachButton();
      if (!btn) { log("attach button not found"); return false; }
      btn.click();
      for (let i = 0; i < 12 && !input; i++) { await wait(80); input = findMediaInput(); }
    }
    if (!input) { log("media input not found"); return false; }
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    log("handed file to WhatsApp picker");
    return true;
  }
  async function deliverWhatsApp(file, composer) {
    // Paste first: it's the route a real Ctrl+V takes, and WhatsApp opens it as a VIDEO.
    // Handing the file to the attach picker sometimes made WhatsApp treat it as a document
    // ("preview not available"), so the picker is only the fallback.
    const pasted = waitForPreview(2500);
    pasteFile(composer, file);
    if (await pasted) return true;
    const picked = waitForPreview(2500);
    let handed = false;
    try { handed = await attachViaPicker(file); } catch (_) {}
    return handed ? await picked : false;
  }

  // ---------- other chat apps ----------
  function replayDrop(target, file, x, y) {
    const dt = new DataTransfer();
    dt.items.add(file);
    const opts = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, dataTransfer: dt };
    replaying = true;
    try {
      target.dispatchEvent(new DragEvent("dragenter", opts));
      target.dispatchEvent(new DragEvent("dragover", opts));
      const notCanceled = target.dispatchEvent(new DragEvent("drop", opts));
      log("replayed drop, accepted:", !notCanceled);
      return !notCanceled; // an app that handles the drop calls preventDefault()
    } finally {
      replaying = false;
    }
  }
  async function deliverGeneric(file, target, x, y) {
    const previewing = waitForPreview(2500);
    const accepted = replayDrop(target, file, x, y);
    if (await previewing) return "preview";
    const composer = findComposer({ x, y });
    if (composer) {
      const second = waitForPreview(2000);
      pasteFile(composer, file);
      if (await second) return "preview";
    }
    return accepted ? "accepted" : false; // handled, but no visible preview we could detect
  }

  // ---------- lite mode: Ctrl+V of a KLIPS link pastes the video ----------
  // Without the desktop app, the Klip button puts the video's link on the clipboard and keeps the
  // file in the extension (background LITE_CLIP). Only a real paste whose text is exactly that link
  // is taken over; anything else the user copied since pastes as usual.
  let pending = null;
  const LITE_TTL = 30 * 60 * 1000;
  try {
    chrome.storage.local.get("klipsPending", (r) => { void chrome.runtime.lastError; pending = (r && r.klipsPending) || null; });
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area === "local" && ch.klipsPending) pending = ch.klipsPending.newValue || null;
    });
  } catch (_) {}

  function fetchLiteClip() {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ action: "GET_LITE_CLIP" }, (res) => {
        if (chrome.runtime.lastError || !res || !res.success) return reject(new Error((res && res.error) || "gone"));
        const bin = atob(res.base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        resolve(new File([bytes], res.name || "KLIPS.mp4", { type: /\.webm$/i.test(res.name || "") ? "video/webm" : /\.mov$/i.test(res.name || "") ? "video/quicktime" : /\.m4a$/i.test(res.name || "") ? "audio/mp4" : "video/mp4" }));
      });
    });
  }

  window.addEventListener("paste", (e) => {
    if (!e.isTrusted || !inCharge() || !pending || !pending.marker) return;   // our own paste is untrusted
    if (Date.now() - pending.at > LITE_TTL) return;
    const dt = e.clipboardData;
    if (!dt || Array.from(dt.items || []).some((i) => i.kind === "file")) return;
    const text = (dt.getData("text/plain") || "").trim();
    if (text !== pending.marker) return;

    e.preventDefault();
    e.stopImmediatePropagation();
    const target = e.target instanceof Element ? e.target : null;
    const composer = IS_WHATSAPP ? findComposer() : (target && (target.isContentEditable || target.tagName === "TEXTAREA") ? target : findComposer());
    const fallbackToLink = () => {
      // the app didn't take the file: give back what a normal paste would have, the link
      if (composer) { composer.focus(); try { document.execCommand("insertText", false, text); } catch (_) {} }
    };
    if (!composer) { toast(T("openChatFirst")); return; }
    const sound = /\.m4a$/i.test(pending.name || "");
    if (!sound) toast(T("litePasting"), 3000);
    (async () => {
      let file;
      try { file = await fetchLiteClip(); }
      catch (_) { fallbackToLink(); toast(T("liteGone"), 5000); return; }
      // a sound shows no preview we could wait for, and WhatsApp's photo picker doesn't take it
      if (sound) { pasteFile(composer, file); toast(T("soundAdded"), 4000); return; }
      if (IS_WHATSAPP) {
        // No link on failure here: the attach picker may still open the video a moment later,
        // and the user would send both.
        toast(T((await deliverWhatsApp(file, composer)) ? "dropAdded" : "liteMaybe", { key: PASTE_KEY }), 4000);
        return;
      }
      // Other chats: one paste. No preview we can see doesn't mean refused (Discord lists
      // uploads without a <video>), so no second attempt that could add the clip twice.
      const shown = waitForPreview(2500);
      pasteFile(composer, file);
      toast(T((await shown) ? "dropAdded" : "liteMaybe", { key: PASTE_KEY }), 4000);
    })();
  }, true);

  // ---------- events ----------
  window.addEventListener("dragover", (e) => {
    if (replaying || !inCharge()) return;
    const dt = e.dataTransfer;
    if (hasMarker(dt) || (IS_WHATSAPP && typesOf(dt).includes("Files"))) {
      e.preventDefault();
      dt.dropEffect = "copy";
    }
  }, true);

  window.addEventListener("drop", (e) => {
    if (replaying || !inCharge()) return;
    const dt = e.dataTransfer;
    const info = hasMarker(dt) ? readMarker(dt) : null;
    const media = droppedMedia(dt);

    if (!info) {
      // Not from KLIPS. On WhatsApp, still rescue browser-made media files (no file-system entry).
      if (!(IS_WHATSAPP && media && !media.hasEntry)) return;
    } else if (!IS_WHATSAPP && media) {
      return; // the real file arrived — let the app handle it natively
    }

    e.preventDefault();
    e.stopImmediatePropagation();
    const target = e.target instanceof Element ? e.target : document.body;
    const x = e.clientX, y = e.clientY;
    log("KLIPS clip dropped", info ? info.name : media.file.name, "file arrived:", !!media);

    const composer = IS_WHATSAPP ? findComposer() : null;
    if (IS_WHATSAPP && !composer) {
      toast(T("openChatFirst"));
      return;
    }
    toast("KLIPS: video ekleniyor…", 3000);

    (async () => {
      let file = media && media.file;
      if (!file) {
        try { file = await fetchClip(info); }
        catch (err) {
          log("fetch failed:", err.message);
          const c = composer || findComposer({ x, y });
          if (c) c.focus();
          toast(T("dropFailed", { err: err.message, key: PASTE_KEY }), 6500);
          return;
        }
      }
      const ok = IS_WHATSAPP ? await deliverWhatsApp(file, composer) : await deliverGeneric(file, target, x, y);
      if (ok === "accepted") {
        toast(T("dropMaybe", { key: PASTE_KEY }), 5000);
      } else if (ok) {
        toast(T("dropAdded"), 2500);
      } else {
        const c = composer || findComposer({ x, y });
        if (c) c.focus();
        toast(T("dropRefused", { key: PASTE_KEY }), 6500);
      }
    })();
  }, true);
})();
