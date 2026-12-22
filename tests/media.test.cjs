// "Copy this image / video" from the right-click menu: the video goes to the desktop app in
// pieces, or waits in the extension (lite) when there is no app.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

function worker({ app = true } = {}) {
  const store = {};
  const posts = [];
  const cached = [];
  const menus = [];
  const scripts = [];
  const event = { addListener() {} };
  let onMessage = null;
  let n = 0;
  const context = vm.createContext({
    URL, AbortSignal, TextEncoder, Blob, Response, btoa, atob, console: { log() {}, warn() {}, error() {} },
    crypto: { randomUUID: () => "id-" + (++n) },
    setTimeout: (f) => setImmediate(f), clearTimeout() {},
    navigator: { platform: "Win32", language: "en", userAgent: "Windows" },
    location: { href: "chrome-extension://id/background/background.js" },
    fetch: async (url, opts = {}) => {
      if (String(url).includes("/health")) return app ? { ok: true, json: async () => ({ service: "KLIPS Helper", media: true, version: "2.1.84" }) } : Promise.reject(new TypeError("refused"));
      if (String(url).includes("/media")) {
        posts.push({ url: String(url), body: opts.body, type: opts.headers && opts.headers["Content-Type"] });
        return { ok: true, json: async () => ({ success: true }) };
      }
      return { ok: false, status: 404 };
    },
    caches: { open: async () => ({ put: async (k, r) => cached.push({ k, size: (await r.arrayBuffer()).byteLength }) }) },
    chrome: {
      runtime: {
        onInstalled: event, onMessage: { addListener(f) { onMessage = f; } }, lastError: null,
        getManifest: () => ({ version: "2.0.0" }), getURL: (p) => `chrome-extension://id/${p}`,
      },
      storage: {
        onChanged: event,
        local: { get(_k, cb) { const r = { ...store }; if (cb) return cb(r); return Promise.resolve(r); }, async set(o) { Object.assign(store, o); } },
        session: { get: async () => ({}), set() {} },
      },
      contextMenus: { removeAll: async () => {}, create(o) { menus.push(o); }, onClicked: event },
      tabs: { query: async () => [], onRemoved: event, get: async (id) => ({ id, url: "https://web.whatsapp.com/" }), sendMessage() {} },
      webRequest: { onBeforeRequest: event },
      scripting: { executeScript: async (o) => { scripts.push(o); return []; } },
    },
  });
  context.self = context;
  for (const f of ["content/i18n.js", "content/helper-auth.js", "background/background.js"]) vm.runInContext(read(f), context);
  const ask = (message) => new Promise((resolve) => { if (onMessage(message, {}, resolve) === false) {} });
  const raw = (message, sender, reply) => onMessage(message, sender, reply);
  return { ask, raw, posts, cached, store, menus, scripts };
}

const b64 = (bytes) => Buffer.from(bytes).toString("base64");

test("with the app: the pieces arrive whole and go to POST /media", async () => {
  const w = worker();
  const data = new Uint8Array(3000).map((_, i) => i % 251);
  const begin = await w.ask({ action: "MEDIA_BEGIN", size: data.length, ext: "webm", source: "https://web.whatsapp.com/", marker: "https://web.whatsapp.com/" });
  assert.equal(begin.lite, false);
  assert.ok(begin.id);
  assert.equal((await w.ask({ action: "MEDIA_CHUNK", id: begin.id, base64: b64(data.slice(0, 1000)) })).success, true);
  assert.equal((await w.ask({ action: "MEDIA_CHUNK", id: begin.id, base64: b64(data.slice(1000)) })).success, true);
  const end = await w.ask({ action: "MEDIA_END", id: begin.id });
  assert.equal(end.success, true);
  assert.equal(w.posts.length, 1);
  assert.match(w.posts[0].url, /\/media\?ext=webm&source=https%3A%2F%2Fweb\.whatsapp\.com%2F$/);
  assert.equal(w.posts[0].type, "video/webm");
  assert.deepEqual(new Uint8Array(await w.posts[0].body.arrayBuffer()), data);
});

test("without the app: the file waits for a paste in a web chat", async () => {
  const w = worker({ app: false });
  const begin = await w.ask({ action: "MEDIA_BEGIN", size: 2000, ext: "mp4", source: "https://example.com/a", marker: "https://example.com/a" });
  assert.equal(begin.lite, true);
  await w.ask({ action: "MEDIA_CHUNK", id: begin.id, base64: b64(new Uint8Array(2000)) });
  const end = await w.ask({ action: "MEDIA_END", id: begin.id });
  assert.deepEqual([end.success, end.lite], [true, true]);
  assert.equal(w.cached[0].size, 2000);
  assert.equal(w.store.klipsPending.marker, "https://example.com/a");
  assert.equal(w.posts.length, 0);
});

test("too big, too much, or a missing piece is refused", async () => {
  const lite = worker({ app: false });
  assert.equal((await lite.ask({ action: "MEDIA_BEGIN", size: 41 * 1024 * 1024, ext: "mp4" })).error, "too-big");
  const w = worker();
  const begin = await w.ask({ action: "MEDIA_BEGIN", size: 10, ext: "exe" });
  assert.equal((await w.ask({ action: "MEDIA_CHUNK", id: begin.id, base64: b64(new Uint8Array(11)) })).success, false);
  assert.equal((await w.ask({ action: "MEDIA_END", id: begin.id })).success, false);
  const b2 = await w.ask({ action: "MEDIA_BEGIN", size: 10, ext: "exe" });
  await w.ask({ action: "MEDIA_CHUNK", id: b2.id, base64: b64(new Uint8Array(5)) });
  assert.equal((await w.ask({ action: "MEDIA_END", id: b2.id })).success, false);
  assert.equal(w.posts.length, 0);
});

test("reading inside the page is only for the page's own site", async () => {
  const w = worker();
  const ask = (message, sender) => new Promise((resolve) => w.raw(message, sender, resolve));
  const tab = { id: 7, url: "https://web.whatsapp.com/" };
  const other = await ask({ action: "FETCH_IN_PAGE", url: "https://evil.example/a.mp4", nonce: "abcdefgh12" }, { tab, url: tab.url, frameId: 0 });
  assert.deepEqual([other.success, other.error], [false, "page-refused"]);
  const badNonce = await ask({ action: "FETCH_IN_PAGE", url: "https://web.whatsapp.com/stream/video?key=1", nonce: "x" }, { tab, url: tab.url, frameId: 0 });
  assert.equal(badNonce.success, false);
  const ok = await ask({ action: "FETCH_IN_PAGE", url: "https://web.whatsapp.com/stream/video?key=1", nonce: "abcdefgh12" }, { tab, url: tab.url, frameId: 0 });
  assert.equal(ok.success, true);
  assert.equal(w.scripts[0].world, "MAIN");
  assert.equal(w.scripts[0].target.tabId, 7);
  assert.equal(w.scripts[0].args[0], "https://web.whatsapp.com/stream/video?key=1");
});

test("the popup's button copies what the active tab shows; a page can't ask for it", async () => {
  const w = worker();
  const ask = (message, sender) => new Promise((resolve) => { w.raw(message, sender, resolve); setImmediate(resolve); });
  await ask({ action: "COPY_MEDIA_TAB", tabId: 42 }, { tab: { id: 9, url: "https://evil.example/" } });
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  assert.equal(w.scripts.length, 0);
  await ask({ action: "COPY_MEDIA_TAB", tabId: 42 }, {});
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  assert.equal(w.scripts.length, 1);
  assert.equal(w.scripts[0].target.tabId, 42);
  assert.equal(w.scripts[0].files[0], "content/media-copy.js");
});

test("Alt+Shift+C is declared, and its text exists in every language", () => {
  const m = JSON.parse(read("manifest.json"));
  assert.equal(m.commands["copy-media"].suggested_key.default, "Alt+Shift+C");
  const i18n = read("content/i18n.js");
  assert.equal((i18n.match(/mediaNothing:/g) || []).length, 5);   // en/tr pair + es, it, fr, de
  assert.match(read("background/background.js"), /onCommand\.addListener[\s\S]{0,300}"copy-media"[\s\S]{0,400}klips-media-auto/);
});

test("the right-click menu has copy image and copy video for every page", async () => {
  const w = worker();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  const ids = w.menus.map((m) => m.id);
  assert.ok(ids.includes("klips-media-image") && ids.includes("klips-media-video"));
  const video = w.menus.find((m) => m.id === "klips-media-video");
  assert.equal(JSON.stringify(video.contexts), JSON.stringify(["video"]));
  assert.equal(JSON.stringify(video.documentUrlPatterns), JSON.stringify(["http://*/*", "https://*/*"]));
  assert.equal(video.title, "KLIPS: Copy this video");
});
