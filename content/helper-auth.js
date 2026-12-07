/**
 * KLIPS — authenticated calls to the local helper (127.0.0.1:48123).
 *
 * The helper writes a fresh secret into this extension's folder (klips-token.json) each time it
 * starts. Privileged endpoints (/clip, /copy, /open_file, …) accept Chromium callers only with
 * that token, so another installed extension can't drive the helper. Web pages and other
 * extensions can't read the file. When the helper restarts the token changes: a 403 re-reads it
 * once. The Firefox add-on (signed .xpi) has no such file and the helper doesn't ask it for one.
 * The Chrome Web Store copy has no file either: it gets the token from POST /token, where the
 * helper knows it by the id the browser writes into Origin.
 */
(function (root) {
  "use strict";
  const IS_STORE = false;   // tools/build_store.mjs turns this on
  let token = null;
  async function readToken(fresh) {
    if (fresh || !token) {
      try {
        const res = IS_STORE
          ? await fetch("http://127.0.0.1:48123/token", { method: "POST", headers: { "X-KLIPS-Client": "1" }, signal: AbortSignal.timeout(3000) })
          : await fetch(chrome.runtime.getURL("klips-token.json"), { cache: "no-store" });
        token = res.ok ? String((await res.json()).token || "") : "";
      } catch (_) {
        token = "";
      }
    }
    return token;
  }
  async function headers(extra, fresh) {
    const t = await readToken(fresh);
    return Object.assign({}, extra || {}, { "X-KLIPS-Client": "1" }, t ? { "X-KLIPS-Token": t } : {});
  }
  async function helperFetch(url, opts) {
    opts = opts || {};
    let res = await fetch(url, Object.assign({}, opts, { headers: await headers(opts.headers) }));
    if (res.status === 403) res = await fetch(url, Object.assign({}, opts, { headers: await headers(opts.headers, true) }));
    return res;
  }
  root.KLIPS_HELPER = { fetch: helperFetch, isStore: IS_STORE };
})(typeof globalThis !== "undefined" ? globalThis : self);
