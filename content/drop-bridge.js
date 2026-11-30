/**
 * KLIPS — drop bridge for WhatsApp Web.
 *
 * Discord accepts a clip dragged out of the KLIPS capsule, WhatsApp Web does not: it reads dropped
 * items as file-system entries (webkitGetAsEntry), and a file created by the browser/extension
 * has none, so WhatsApp silently ignores it. Chrome may also strip custom drag types across
 * sites, so we can't rely on a "this came from KLIPS" marker either.
 *
 * What we do instead: on drop, if the dropped video/audio file has no file-system entry (= a
 * browser-made file, never a real file from Explorer/Finder), we take over and hand the same file
 * to WhatsApp through its own "Photos & videos" picker (falling back to a paste). Real files
 * dropped from the desktop are left to WhatsApp untouched. If WhatsApp still doesn't open its media
 * preview, we say so and focus the message box — the clip is already on the clipboard, so ⌘V/Ctrl+V
 * works.
 */
(function () {
  "use strict";
  if (window.__KLIPS_DROP_BRIDGE__) return;
  window.__KLIPS_DROP_BRIDGE__ = true;

  const MARKER = "application/x-klips-clip";
  const IS_MAC = /mac/i.test(navigator.platform || navigator.userAgent);
  const PASTE_KEY = IS_MAC ? "⌘V" : "Ctrl+V";
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const log = (...a) => console.log("⚡ [KLIPS drop]", ...a);

  const hasFiles = (dt) => !!dt && Array.prototype.includes.call(dt.types || [], "Files");

  /** The dropped media file if it was created by the browser (no file-system entry), else null. */
  function browserMadeMediaFile(dt) {
    if (!dt) return null;
    const marked = Array.prototype.includes.call(dt.types || [], MARKER);
    const items = Array.from(dt.items || []).filter((i) => i.kind === "file");
    for (const item of items) {
      const file = item.getAsFile && item.getAsFile();
      if (!file) continue;
      const isMedia = /^(video|audio)\//.test(file.type) || /\.(mp4|mov|m4v|webm|mp3|m4a)$/i.test(file.name);
      if (!isMedia) continue;
      let entry = null;
      try { entry = item.webkitGetAsEntry ? item.webkitGetAsEntry() : null; } catch (_) {}
      if (marked || !entry) return file;
    }
    return null;
  }

  function findComposer() {
    return document.querySelector("#main footer div[contenteditable='true']")
      || document.querySelector("footer div[contenteditable='true'][role='textbox']")
      || document.querySelector("div[contenteditable='true'][data-tab='10']");
  }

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

  function pasteFile(target, file) {
    const dt = new DataTransfer();
    dt.items.add(file);
    target.focus();
    target.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    log("dispatched paste");
  }

  /** Resolves true if WhatsApp shows a media preview (new <video>/blob image) within `ms`. */
  function waitForPreview(ms) {
    return new Promise((resolve) => {
      const before = new Set(document.querySelectorAll("video, img[src^='blob:']"));
      const check = () => Array.from(document.querySelectorAll("video, img[src^='blob:']")).some((el) => !before.has(el));
      const obs = new MutationObserver(() => { if (check()) { obs.disconnect(); clearTimeout(t); resolve(true); } });
      obs.observe(document.body, { childList: true, subtree: true });
      const t = setTimeout(() => { obs.disconnect(); resolve(check()); }, ms);
    });
  }

  // Allow dropping files anywhere in WhatsApp (it may only accept over certain areas)
  window.addEventListener("dragover", (e) => {
    if (!hasFiles(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  }, true);

  window.addEventListener("drop", (e) => {
    const file = browserMadeMediaFile(e.dataTransfer);
    if (!file) return; // real file from the desktop, or not media → WhatsApp handles it
    e.preventDefault();
    e.stopImmediatePropagation();
    log("KLIPS clip dropped:", file.name, file.size);

    const composer = findComposer();
    if (!composer) {
      toast("KLIPS: önce bir sohbet açın, sonra videoyu tekrar bırakın.");
      return;
    }
    toast("KLIPS: video WhatsApp’a ekleniyor…", 2500);
    (async () => {
      const previewing = waitForPreview(2500);
      let handed = false;
      try { handed = await attachViaPicker(file); } catch (_) {}
      if (!handed) pasteFile(composer, file);
      let ok = await previewing;
      if (!ok && handed) { // picker didn't take it — try the paste route once more
        const second = waitForPreview(2000);
        pasteFile(composer, file);
        ok = await second;
      }
      if (ok) {
        toast("KLIPS: video eklendi — Gönder’e basın.", 2500);
      } else {
        composer.focus();
        toast(`WhatsApp bırakmayı kabul etmedi. Video panoda — mesaj kutusunda ${PASTE_KEY} yapın.`, 6000);
      }
    })();
  }, true);
})();
