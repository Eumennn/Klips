/**
 * KLIPS — "Copy this image / video" from the right-click menu, on any page (WhatsApp Web, a news
 * site, a forum…). Put into the page only when that menu item is clicked (background.js).
 *
 *   • picture → PNG on the clipboard (the browser can do that itself; a GIF becomes still)
 *   • video   → the file the page plays goes to the desktop app, which puts it on the clipboard.
 *               Without the app it waits in the extension and a Ctrl+V in a web chat pastes it.
 *
 * Videos a page plays in pieces (blob: from MediaSource, as on YouTube or TikTok) can't be read
 * here: the KLIPS button on those sites handles them.
 */
(function () {
  "use strict";
  if (window.__klipsMediaCopy) return;
  window.__klipsMediaCopy = true;

  const CHUNK = 4 * 1024 * 1024;
  let S = {};                    // texts, sent along by background.js in the page's language

  /* ---------- a small message at the top of the page ---------- */
  let toastHost = null, toastTimer = null;
  function toast(text, kind) {
    if (!toastHost) {
      toastHost = document.createElement("klips-media-toast");
      const sh = toastHost.attachShadow({ mode: "closed" });
      sh.innerHTML = `<style>
        div{position:fixed;top:18px;left:50%;transform:translateX(-50%);z-index:2147483647;max-width:min(520px,calc(100vw - 32px));
          padding:11px 18px;border-radius:999px;background:rgba(14,14,16,.95);color:#f5f5f7;border:1px solid rgba(255,255,255,.14);
          font:600 13px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;box-shadow:0 18px 50px -12px rgba(0,0,0,.8);
          transition:opacity .25s;pointer-events:none}
        div.ok{color:#9ff0c4}div.bad{color:#ffb4b4;border-color:rgba(255,107,107,.35)}div.hide{opacity:0}
      </style><div class="hide" role="status"></div>`;
      toastHost._box = sh.querySelector("div");
      (document.body || document.documentElement).appendChild(toastHost);
    }
    const box = toastHost._box;
    box.textContent = text;
    box.className = kind || "";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { box.className = (kind || "") + " hide"; }, kind === "busy" ? 60000 : 4500);
  }
  /** "This one couldn't be copied." with a short reason, so a report can say what went wrong. */
  function failed(code) {
    console.warn("[KLIPS] media copy failed:", code);
    toast(t("mediaFailed") + " (" + String(code).slice(0, 40) + ")", "bad");
    return String(code);
  }
  const t = (k, v) => { let s = S[k] || k; for (const a in (v || {})) s = s.replace("{" + a + "}", v[a]); return s; };

  /* ---------- which element ---------- */
  let lastTarget = null;
  document.addEventListener("contextmenu", (e) => { lastTarget = (e.composedPath && e.composedPath()[0]) || e.target; }, true);

  /** Like querySelectorAll, but also inside open shadow roots (many players live in one). */
  function deepAll(selector, root) {
    const found = Array.from(root.querySelectorAll(selector));
    if (root.shadowRoot) found.push(...deepAll(selector, root.shadowRoot));
    for (const el of root.querySelectorAll("*")) if (el.shadowRoot) found.push(...deepAll(selector, el.shadowRoot));
    return found;
  }
  const biggestFirst = (a, b) => visibleArea(b) - visibleArea(a);
  function visibleArea(el) {
    const r = el.getBoundingClientRect();
    const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0), h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    return w > 0 && h > 0 ? w * h : 0;
  }
  /** The video for a src the menu gave (or none): the right-clicked one, else the biggest on screen. */
  function findVideo(src) {
    const all = deepAll("video", document);
    if (src) {
      const same = all.find((v) => v.currentSrc === src || v.src === src);
      if (same) return same;
    }
    if (lastTarget && lastTarget.closest) {
      const v = lastTarget.tagName === "VIDEO" ? lastTarget : lastTarget.closest("video");
      if (v) return v;
    }
    return all.sort(biggestFirst)[0] || null;
  }

  /** Alt+Shift+C: what is under the mouse, else the biggest video on screen, else the biggest
   *  picture (small ones, like avatars and emoji, don't count). */
  function pickOnScreen() {
    const imgSrc = (i) => i.currentSrc || i.src;
    const bigImg = (i) => i.naturalWidth >= 120 && i.naturalHeight >= 120 && visibleArea(i) >= 120 * 120 && imgSrc(i);
    const hovered = Array.from(document.querySelectorAll(":hover")).pop();
    for (let el = hovered; el && el !== document.body; el = el.parentElement) {
      if (el.tagName === "VIDEO" && (el.currentSrc || el.src)) return { type: "video", src: el.currentSrc || el.src };
      if (el.tagName === "IMG" && bigImg(el)) return { type: "image", src: imgSrc(el) };
      // the mouse is on a player's controls or a picture's frame: look inside that box
      const v = deepAll("video", el).filter((x) => visibleArea(x) && (x.currentSrc || x.src)).sort(biggestFirst)[0];
      if (v) return { type: "video", src: v.currentSrc || v.src };
      const imgs = deepAll("img", el).filter(bigImg);
      if (imgs.length === 1) return { type: "image", src: imgSrc(imgs[0]) };
      if (imgs.length > 1) break;
    }
    const videos = deepAll("video", document).filter((v) => visibleArea(v) && (v.currentSrc || v.src));
    if (videos.length) {
      const v = videos.sort(biggestFirst)[0];
      return { type: "video", src: v.currentSrc || v.src };
    }
    const imgs = deepAll("img", document).filter(bigImg).sort(biggestFirst);
    return imgs.length ? { type: "image", src: imgSrc(imgs[0]) } : null;
  }

  /* ---------- reading the file ---------- */
  async function readHere(url) {
    const res = await fetch(url, { credentials: "include" });
    if (!res.ok) throw new Error("http-" + res.status);
    return res.blob();
  }
  /** Servers that allow every site ("*") refuse a request with cookies: ask once more without.
   *  Past the cache, which may hold the picture without the header that allows it. */
  async function readWithoutCookies(url) {
    const res = await fetch(url, { credentials: "omit", cache: "no-store" });
    if (!res.ok) throw new Error("http-" + res.status);
    return res.blob();
  }
  /** Through the extension (no CORS there) for files on another server. */
  async function readThroughExtension(url) {
    const r = await chrome.runtime.sendMessage({ action: "FETCH_MEDIA", url });
    if (!r || !r.success) throw new Error((r && r.error) || "fetch-failed");
    const bin = atob(r.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: r.type || "" });
  }
  /** Read by the page itself, the way its player asks (byte ranges). WhatsApp Web plays videos
   *  from an address its own service worker makes up (/stream/video?key=…); asked plainly, that
   *  address is a 404. The file comes back through window messages. */
  function readInPage(url) {
    return new Promise((ok, no) => {
      const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36);
      let timer = null;
      const onMsg = (e) => {
        if (e.source !== window || !e.data || e.data.klipsMediaNonce !== nonce) return;
        if (e.data.progress) { toast(t("mediaWorkingPct", { pct: Math.min(99, e.data.progress) }), "busy"); return; }
        window.removeEventListener("message", onMsg);
        clearTimeout(timer);
        if (e.data.error) no(new Error(e.data.error));
        else ok(new Blob([e.data.buf], { type: e.data.type || "" }));
      };
      window.addEventListener("message", onMsg);
      timer = setTimeout(() => { window.removeEventListener("message", onMsg); no(new Error("page-timeout")); }, 5 * 60 * 1000);
      chrome.runtime.sendMessage({ action: "FETCH_IN_PAGE", url, nonce }).then((r) => {
        if (!r || !r.success) { window.removeEventListener("message", onMsg); clearTimeout(timer); no(new Error((r && r.error) || "page-refused")); }
      }, (e) => { window.removeEventListener("message", onMsg); clearTimeout(timer); no(e); });
    });
  }
  async function readMedia(url) {
    try { return await readHere(url); } catch (e) {
      if (!/^https?:/i.test(url)) throw e;
      if (new URL(url, location.href).origin === location.origin) return readInPage(url);
      try { return await readWithoutCookies(url); } catch (_) {}
      return readThroughExtension(url);
    }
  }

  /* ---------- pictures ---------- */
  async function toPng(blob) {
    if (blob.type === "image/png") return blob;
    const bmp = await createImageBitmap(blob);
    const c = document.createElement("canvas");
    c.width = bmp.width; c.height = bmp.height;
    c.getContext("2d").drawImage(bmp, 0, 0);
    return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("no-png"))), "image/png"));
  }
  /** An <img> that can be drawn as it is (same site, or served for other sites). */
  function pngFromImg(src) {
    const img = deepAll("img", document).find((i) => i.currentSrc === src || i.src === src);
    if (!img || !img.naturalWidth) return Promise.reject(new Error("no-img"));
    const c = document.createElement("canvas");
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext("2d").drawImage(img, 0, 0);
    return new Promise((ok, no) => { try { c.toBlob((b) => (b ? ok(b) : no(new Error("no-png"))), "image/png"); } catch (e) { no(e); } });
  }
  async function copyImage(src) {
    // handed over as a promise at once, so the menu click still counts while the file loads
    const png = readMedia(src).then(toPng).catch(() => pngFromImg(src));
    png.catch(() => {});
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      toast(t("mediaImageCopied", { key: S.pasteKey }), "ok");
      return "image";
    } catch (e) {
      const why = (e && (e.name || e.message)) || "error";
      // the picture's server lets nobody but the browser itself read it
      if (why === "SecurityError") { toast(t("mediaImageBlocked"), "bad"); return "image-SecurityError"; }
      return failed("image-" + why);
    }
  }

  /* ---------- videos ---------- */
  function blobToBase64(blob) {
    return new Promise((ok, no) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result).split(",")[1] || "");
      r.onerror = () => no(r.error);
      r.readAsDataURL(blob);
    });
  }
  async function copyVideo(src, preLinked = false) {
    const video = findVideo(src);
    const url = src || (video && (video.currentSrc || video.src));
    if (!url) { toast(t("mediaNone"), "bad"); return "video-none"; }
    toast(t("mediaWorking"), "busy");
    // without the app the page's address goes on the clipboard and a Ctrl+V in a web chat pastes
    // the file: put it there now, a long read later the browser may no longer allow it
    const putLink = () => navigator.clipboard.writeText(location.href).then(() => true, () => false);
    let noApp = false;
    const linking = chrome.runtime.sendMessage({ action: "HELPER_HEALTH" }).then((app) => { noApp = !app; return noApp && (preLinked || putLink()); }, () => !!preLinked);
    let blob;
    try { blob = await readMedia(url); } catch (e) {
      // a blob: that can't be read is a MediaSource stream (pieces), not a file
      if (/^blob:/.test(url)) { toast(t("mediaStream"), "bad"); return "video-stream"; }
      return failed("fetch-" + ((e && e.message) || "error"));
    }
    if (!blob.size || /^(text|application\/(json|xml))/i.test(blob.type)) { return failed("not-video-" + (blob.type || blob.size)); }
    let linked = !!(await linking) || !!preLinked;
    const ext = (/video\/(mp4|webm|quicktime)/.exec(blob.type) || [])[1] || "mp4";
    const begin = await chrome.runtime.sendMessage({
      action: "MEDIA_BEGIN", size: blob.size, ext: ext === "quicktime" ? "mov" : ext,
      source: location.href, marker: location.href, noApp,
    });
    if (!begin || !begin.id) { toast(t(begin && begin.error === "too-big" ? "mediaTooBig" : "mediaNeedsApp"), "bad"); return (begin && begin.error) || "video-refused"; }
    if (begin.lite && !linked) linked = await putLink();
    for (let at = 0; at < blob.size; at += CHUNK) {
      const ok = await chrome.runtime.sendMessage({ action: "MEDIA_CHUNK", id: begin.id, base64: await blobToBase64(blob.slice(at, at + CHUNK)) });
      if (!ok || !ok.success) return failed("send");
      toast(t("mediaWorkingPct", { pct: Math.min(99, Math.round(((at + CHUNK) / blob.size) * 100)) }), "busy");
    }
    const done = await chrome.runtime.sendMessage({ action: "MEDIA_END", id: begin.id });
    if (!done || !done.success) return failed("save-" + ((done && done.error) || (begin.lite ? "lite" : "app")));
    if (done.lite && !linked) { toast(t("mediaNoClipboard"), "bad"); return "video-no-clipboard"; }
    toast(t(done.lite ? "mediaVideoLite" : "mediaVideoCopied", { key: S.pasteKey }), "ok");
    return done.lite ? "video-lite" : "video";
  }

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (!msg || msg.action !== "MEDIA_COPY") return;
    S = msg.strings || {};
    let type = msg.mediaType, src = msg.srcUrl;
    if (type === "auto") {
      const found = pickOnScreen();
      if (!found) { toast(t("mediaNothing"), "bad"); reply({ result: "auto-none" }); return; }
      type = found.type; src = found.src;
    }
    const run = type === "image" ? copyImage(src) : copyVideo(src, !!msg.preLinked);
    run.then((result) => reply({ result }), (e) => reply({ result: failed((e && (e.name || e.message)) || "error") }));
    return true;
  });
})();
