/**
 * KLIPS — drop bridge for WhatsApp Web.
 *
 * Discord accepts a clip dragged out of the KLIPS capsule, but WhatsApp Web reads dropped items
 * as file-system entries (webkitGetAsEntry), which browsers can't create for files made by an
 * extension — so the drop was silently ignored. WhatsApp does accept PASTED files, so when a
 * KLIPS clip is dropped here we hand the very same file to the open chat as a paste: WhatsApp
 * then shows its normal media preview with the Send button.
 */
(function () {
  "use strict";
  if (window.__KLIPS_DROP_BRIDGE__) return;
  window.__KLIPS_DROP_BRIDGE__ = true;

  const MARKER = "application/x-klips-clip";
  const isKlipsDrag = (dt) => !!dt && Array.prototype.includes.call(dt.types || [], MARKER);

  function findComposer() {
    // Message box of the open chat (footer of the conversation pane)
    return document.querySelector("#main footer div[contenteditable='true']")
      || document.querySelector("footer div[contenteditable='true'][role='textbox']")
      || document.querySelector("div[contenteditable='true'][data-tab='10']");
  }

  let toastEl = null;
  let toastTimer = null;
  function toast(text) {
    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.setAttribute("role", "status");
      toastEl.style.cssText = "position:fixed;top:20px;left:50%;transform:translateX(-50%);z-index:2147483647;" +
        "padding:10px 16px;border-radius:999px;background:rgba(14,14,16,.95);color:#f5f5f7;" +
        "font:600 13px -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;" +
        "border:1px solid rgba(255,255,255,.12);box-shadow:0 20px 50px rgba(0,0,0,.5);pointer-events:none";
      document.documentElement.appendChild(toastEl);
    }
    toastEl.textContent = text;
    toastEl.style.display = "block";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.style.display = "none"; }, 3500);
  }

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  function findMediaInput() {
    // The "Photos & videos" picker of WhatsApp's attach menu
    return Array.from(document.querySelectorAll("input[type='file']"))
      .find((i) => /video|image\/\*/i.test(i.getAttribute("accept") || "")) || null;
  }

  function findAttachButton() {
    const footer = document.querySelector("#main footer") || document;
    const icon = footer.querySelector("[data-icon='plus-rounded'], [data-icon='plus'], [data-icon='attach-menu-plus'], [data-icon='clip']");
    if (icon) return icon.closest("button, div[role='button']") || icon;
    return footer.querySelector("button[title*='Ekle' i], button[title*='Attach' i], [aria-label*='Ekle' i][role='button'], [aria-label*='Attach' i][role='button'], button[aria-label*='Ekle' i], button[aria-label*='Attach' i]");
  }

  /**
   * Most reliable route: give the file to WhatsApp's own "Photos & videos" picker. Setting the
   * input's files + a change event is exactly what choosing a file in the dialog does, and it
   * opens WhatsApp's media preview with the Send button.
   */
  async function attachViaPicker(file) {
    let input = findMediaInput();
    if (!input) {
      const btn = findAttachButton();
      if (!btn) return false;
      btn.click();
      for (let i = 0; i < 10 && !input; i++) { await wait(80); input = findMediaInput(); }
    }
    if (!input) return false;
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  function pasteFile(target, file) {
    const dt = new DataTransfer();
    dt.items.add(file);
    target.focus();
    const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
    target.dispatchEvent(ev);
  }

  window.addEventListener("dragover", (e) => {
    if (!isKlipsDrag(e.dataTransfer)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  }, true);

  window.addEventListener("drop", (e) => {
    if (!isKlipsDrag(e.dataTransfer)) return;
    const file = e.dataTransfer.files && e.dataTransfer.files[0];
    if (!file) return; // nothing we can hand over — let WhatsApp try its own handling
    e.preventDefault();
    e.stopImmediatePropagation();
    const composer = findComposer();
    if (!composer) {
      toast("KLIPS: önce bir sohbet açın, sonra videoyu tekrar bırakın.");
      return;
    }
    attachViaPicker(file).then((ok) => {
      if (!ok) pasteFile(composer, file); // fallback when the attach menu can't be found
    }).catch(() => pasteFile(composer, file));
  }, true);
})();
