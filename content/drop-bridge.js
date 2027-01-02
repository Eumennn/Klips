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

  // ---------- WhatsApp Web Media Viewer (Lightbox) one-click KLIPS button ----------
  // Mounted on document.documentElement inside a closed Shadow DOM (position: fixed) so we NEVER
  // mutate WhatsApp's React tree. Appears ONLY when a video or photo is opened in WhatsApp Web's
  // fullscreen media viewer, aligned right next to WhatsApp's top-right toolbar icons.
  if (IS_WHATSAPP) {
    let klipsOff = false;
    let waHost = null;
    let waBtn = null;
    let waBusy = false;
    let waDoneTimer = null;
    let waScanTimer = null;
    let waHelperOnline = null;
    let waHelperCheckedAt = 0;

    function refreshWaHelperState() {
      if (Date.now() - waHelperCheckedAt < 15000 && waHelperOnline !== null) return;
      waHelperCheckedAt = Date.now();
      try {
        chrome.runtime.sendMessage({ action: "HELPER_HEALTH" }, (res) => {
          void chrome.runtime.lastError;
          waHelperOnline = !!res;
        });
      } catch (_) {}
    }

    async function blobToPng(blob) {
      if (blob.type === "image/png") return blob;
      const bmp = await createImageBitmap(blob);
      const c = document.createElement("canvas");
      c.width = bmp.width;
      c.height = bmp.height;
      c.getContext("2d").drawImage(bmp, 0, 0);
      if (bmp.close) bmp.close();
      return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("no-png"))), "image/png"));
    }

    function pngFromImgEl(img, src) {
      const el = (img && img.isConnected && img.naturalWidth)
        ? img
        : Array.from(document.querySelectorAll("img")).find((i) => (i.currentSrc === src || i.src === src) && i.naturalWidth);
      if (!el || !el.naturalWidth) return Promise.reject(new Error("no-img"));
      const c = document.createElement("canvas");
      c.width = el.naturalWidth;
      c.height = el.naturalHeight;
      c.getContext("2d").drawImage(el, 0, 0);
      return new Promise((ok, no) => {
        try { c.toBlob((b) => (b ? ok(b) : no(new Error("no-png"))), "image/png"); } catch (e) { no(e); }
      });
    }

    async function readWaImageBlob(src) {
      try {
        const res = await fetch(src, { credentials: "include" });
        if (res.ok) return await res.blob();
      } catch (_) {}
      if (/^https?:/i.test(src)) {
        try {
          const res = await fetch(src, { credentials: "omit", cache: "no-store" });
          if (res.ok) return await res.blob();
        } catch (_) {}
        const r = await chrome.runtime.sendMessage({ action: "FETCH_MEDIA", url: src });
        if (r && r.success) {
          const bin = atob(r.base64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          return new Blob([bytes], { type: r.type || "" });
        }
      }
      throw new Error("fetch-failed");
    }

    function readWaImageAsPng(src, imgEl) {
      return readWaImageBlob(src).then(blobToPng).catch(() => pngFromImgEl(imgEl, src));
    }

    const WA_SCISSORS = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/></svg>';
    const WA_CHECK = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
    const WA_SPIN = '<span class="spin"></span>';

    try {
      chrome.storage.local.get("klipsOff", (r) => { void chrome.runtime.lastError; klipsOff = !!(r && r.klipsOff); scheduleWaScan(50); });
      chrome.storage.onChanged.addListener((ch, area) => {
        if (area === "local" && ch.klipsOff) { klipsOff = !!ch.klipsOff.newValue; scheduleWaScan(10); }
      });
    } catch (_) {}

    function isOutsideChat(el) {
      return !!el && !el.closest("#main, #pane-side, klips-wa-viewer-btn");
    }

    function findWhatsAppViewer() {
      if (klipsOff || !inCharge()) return null;
      const vw = window.innerWidth, vh = window.innerHeight;
      if (vw < 360 || vh < 300) return null;

      // 1. Locate top-right viewer toolbar buttons outside #main and #pane-side
      const topBtns = Array.from(document.querySelectorAll("button, [role='button']")).filter((el) => {
        if (!isOutsideChat(el)) return false;
        const r = el.getBoundingClientRect();
        return r.width >= 24 && r.width <= 72 && r.height >= 24 && r.height <= 72 &&
               r.top >= 0 && r.top <= 110 && r.left > vw * 0.42 && r.right <= vw + 2;
      });
      if (topBtns.length < 2) return null;

      const isCloseBtn = (el) => {
        if (el.querySelector("[data-icon='x-viewer'], [data-icon='x'], [data-icon='close']")) return true;
        const lbl = `${el.getAttribute("aria-label") || ""} ${el.getAttribute("title") || ""}`;
        return /\b(close|kapat|cerrar|chiudi|fermer|schließen)\b/i.test(lbl);
      };
      const isMediaAction = (el) => {
        if (el.querySelector("[data-icon*='download' i], [data-icon*='forward' i], [data-icon*='star' i], [data-icon*='zoom' i]")) return true;
        const lbl = `${el.getAttribute("aria-label") || ""} ${el.getAttribute("title") || ""}`;
        return /\b(download|indir|descargar|scarica|télécharger|herunterladen|forward|ilet|star|yıldız)/i.test(lbl);
      };

      const closeBtn = topBtns.find(isCloseBtn);
      if (!closeBtn) return null;
      const closeRect = closeBtn.getBoundingClientRect();
      const rowBtns = topBtns.filter((el) => Math.abs(el.getBoundingClientRect().top - closeRect.top) <= 24);
      if (!rowBtns.some(isMediaAction) && rowBtns.length < 3) return null;

      // 2. Locate the large opened video or image in the center stage (outside #main & #pane-side)
      const area = (el) => {
        const r = el.getBoundingClientRect();
        const w = Math.min(r.right, vw) - Math.max(r.left, 0);
        const h = Math.min(r.bottom, vh) - Math.max(r.top, 0);
        return w > 0 && h > 0 ? w * h : 0;
      };
      const videos = Array.from(document.querySelectorAll("video")).filter((v) => {
        if (!isOutsideChat(v)) return false;
        const src = v.currentSrc || v.src;
        if (!src) return false;
        const r = v.getBoundingClientRect();
        return r.width >= 160 && r.height >= 120 && r.top >= 20 && r.bottom <= vh + 4 && area(v) >= 160 * 120;
      }).sort((a, b) => area(b) - area(a));

      let media = null;
      if (videos.length) {
        media = { type: "video", src: videos[0].currentSrc || videos[0].src };
      } else {
        const imgs = Array.from(document.querySelectorAll("img")).filter((img) => {
          if (!isOutsideChat(img)) return false;
          const src = img.currentSrc || img.src;
          if (!src || img.naturalWidth < 120 || img.naturalHeight < 120) return false;
          const r = img.getBoundingClientRect();
          // Exclude top-left sender avatar and bottom thumbnail filmstrip
          return r.width >= 180 && r.height >= 140 && r.top >= 24 && r.bottom <= vh + 4 && area(img) >= 180 * 140;
        }).sort((a, b) => area(b) - area(a));
        if (imgs.length) media = { type: "image", src: imgs[0].currentSrc || imgs[0].src, el: imgs[0] };
      }
      if (!media) return null;

      // 3. Position cleanly to the left of the viewer's top-right toolbar icons
      const leftmost = rowBtns.reduce((min, el) => {
        const r = el.getBoundingClientRect();
        return !min || r.left < min.left ? r : min;
      }, null);
      if (!leftmost) return null;
      return {
        media,
        left: Math.max(12, Math.round(leftmost.left - 48)),
        top: Math.max(8, Math.round(leftmost.top + (leftmost.height - 38) / 2)),
      };
    }

    function ensureWaButton() {
      if (waHost && waHost.isConnected) return;
      document.querySelectorAll("klips-wa-viewer-btn").forEach((el) => el.remove());
      waHost = document.createElement("klips-wa-viewer-btn");
      waHost.style.cssText = "position:fixed;z-index:2147483647;display:none;pointer-events:auto;";
      const sh = waHost.attachShadow({ mode: "closed" });
      sh.innerHTML = `<style>
        button{all:unset;box-sizing:border-box;width:38px;height:38px;border-radius:50%;cursor:pointer;
          display:inline-flex;align-items:center;justify-content:center;color:#fff;
          background:linear-gradient(135deg,#3b1046,#9c3f82);
          border:1px solid rgba(255,255,255,.22);
          box-shadow:0 4px 14px rgba(53,8,66,.55);
          transition:transform .16s cubic-bezier(.16,1,.3,1),filter .16s,background .16s}
        button:hover{transform:scale(1.08);filter:brightness(1.12)}
        button:active{transform:scale(.95)}
        button:focus-visible{outline:2px solid #e8b8d8;outline-offset:2px}
        button.ok{background:#10b981;border-color:rgba(255,255,255,.3)}
        button.busy{cursor:progress;opacity:.92}
        .spin{width:16px;height:16px;border-radius:50%;border:2px solid rgba(255,255,255,.28);border-top-color:#fff;animation:s .7s linear infinite}
        @keyframes s{to{transform:rotate(360deg)}}
      </style><button type="button">${WA_SCISSORS}</button>`;
      waBtn = sh.querySelector("button");
      waBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
      waBtn.addEventListener("mousedown", (e) => e.stopPropagation());
      waBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (waBusy || !inCharge()) return;
        const found = findWhatsAppViewer();
        if (!found) { hideWaButton(); return; }
        waBusy = true;
        clearTimeout(waDoneTimer);
        waBtn.className = "busy";
        waBtn.innerHTML = WA_SPIN;

        // Images MUST invoke navigator.clipboard.write synchronously inside this click event
        // so Chrome/Brave keeps the user's transient click gesture (an async background round-trip
        // triggers NotAllowedError).
        if (found.media.type === "image") {
          const png = readWaImageAsPng(found.media.src, found.media.el);
          png.catch(() => {});
          try {
            navigator.clipboard.write([new ClipboardItem({ "image/png": png })]).then(() => {
              waBusy = false;
              try {
                chrome.storage.local.get("klipsCopyTotal", (st) => {
                  void chrome.runtime.lastError;
                  chrome.storage.local.set({ klipsCopyTotal: ((st && st.klipsCopyTotal) || 0) + 1 }, () => void chrome.runtime.lastError);
                });
              } catch (_) {}
              toast(T("mediaImageCopied", { key: PASTE_KEY }), 4000);
              if (!waBtn) return;
              waBtn.className = "ok";
              waBtn.innerHTML = WA_CHECK;
              waDoneTimer = setTimeout(() => {
                if (waBtn && !waBusy) { waBtn.className = ""; waBtn.innerHTML = WA_SCISSORS; }
              }, 1800);
            }, (err) => {
              waBusy = false;
              if (waBtn) { waBtn.className = ""; waBtn.innerHTML = WA_SCISSORS; }
              const why = (err && (err.name || err.message)) || "error";
              console.warn("[KLIPS] WhatsApp image copy failed:", why);
              toast(why === "SecurityError" ? T("mediaImageBlocked") : `${T("mediaFailed")} (${String(why).slice(0, 40)})`, 4500);
            });
          } catch (err) {
            waBusy = false;
            if (waBtn) { waBtn.className = ""; waBtn.innerHTML = WA_SCISSORS; }
            const why = (err && (err.name || err.message)) || "error";
            toast(`${T("mediaFailed")} (${String(why).slice(0, 40)})`, 4500);
          }
          return;
        }

        // Videos: in Lite mode (no desktop app), also write the page marker synchronously inside
        // the click gesture so media-copy.js doesn't hit NotAllowedError after the background hop.
        const preLinkPromise = waHelperOnline === false
          ? navigator.clipboard.writeText(location.href).then(() => true, () => false)
          : Promise.resolve(false);
        preLinkPromise.then((preLinked) => {
          try {
            chrome.runtime.sendMessage(
              { action: "COPY_WHATSAPP_MEDIA", mediaType: found.media.type, srcUrl: found.media.src, preLinked },
              (res) => {
                void chrome.runtime.lastError;
                waBusy = false;
                if (!waBtn) return;
                if (res && res.success) {
                  waBtn.className = "ok";
                  waBtn.innerHTML = WA_CHECK;
                  waDoneTimer = setTimeout(() => {
                    if (waBtn && !waBusy) { waBtn.className = ""; waBtn.innerHTML = WA_SCISSORS; }
                  }, 1800);
                } else {
                  waBtn.className = "";
                  waBtn.innerHTML = WA_SCISSORS;
                }
              }
            );
          } catch (_) {
            waBusy = false;
            if (waBtn) { waBtn.className = ""; waBtn.innerHTML = WA_SCISSORS; }
          }
        });
      });
      (document.documentElement || document.body).appendChild(waHost);
    }

    function hideWaButton() {
      if (waHost) waHost.style.display = "none";
    }

    function updateWaViewerButton() {
      if (!inCharge()) {
        if (waObserver) waObserver.disconnect();
        if (waHost) waHost.remove();
        return;
      }
      const found = findWhatsAppViewer();
      if (!found) { hideWaButton(); return; }
      refreshWaHelperState();
      ensureWaButton();
      const label = found.media.type === "image" ? T("mCopyImage") : T("mCopyVideo");
      waBtn.title = label;
      waBtn.setAttribute("aria-label", label);
      waHost.style.left = `${found.left}px`;
      waHost.style.top = `${found.top}px`;
      waHost.style.display = "block";
    }

    function scheduleWaScan(delay = 120) {
      if (!inCharge()) return;
      clearTimeout(waScanTimer);
      waScanTimer = setTimeout(updateWaViewerButton, delay);
    }

    const waObserver = new MutationObserver(() => scheduleWaScan(120));
    if (document.body) waObserver.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", () => scheduleWaScan(80), { passive: true });
    window.addEventListener("keyup", () => scheduleWaScan(120), { passive: true });
    scheduleWaScan(300);
  }
})();
