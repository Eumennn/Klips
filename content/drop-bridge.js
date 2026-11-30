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
    pasteFile(composer, file);
  }, true);
})();
