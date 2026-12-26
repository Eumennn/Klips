// "Keep my clips": a copy of each clip the app made goes to Downloads/KLIPS, only when it is switched on.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

function worker(store = {}) {
  const downloads = [];
  const shown = [];
  const event = { addListener() {} };
  let onMessage = null;
  const context = vm.createContext({
    URL, AbortSignal, TextEncoder, btoa, console: { log() {}, warn() {}, error() {} },
    crypto: { randomUUID: () => "0f0e-random" },
    setTimeout: (f) => setImmediate(f), clearTimeout() {},
    navigator: { platform: "Win32", language: "en" },
    location: { href: "chrome-extension://id/background/background.js" },
    fetch: async () => ({ ok: false, status: 404 }),
    chrome: {
      runtime: {
        onInstalled: event, onMessage: { addListener(f) { onMessage = f; } },
        getManifest: () => ({ version: "2.0.0" }), getURL: (p) => `chrome-extension://id/${p}`,
      },
      storage: {
        onChanged: event,
        local: {
          get(_k, cb) { const r = { ...store }; if (cb) return cb(r); return Promise.resolve(r); },
          async set(o) { Object.assign(store, o); },
        },
      },
      downloads: {
        download(opts, cb) { downloads.push(opts); cb(downloads.length); },
        show(id) { shown.push(id); },
      },
      tabs: { query: async () => [], onRemoved: event }, webRequest: { onBeforeRequest: event },
    },
  });
  context.self = context;
  for (const f of ["content/i18n.js", "content/helper-auth.js", "background/background.js"]) vm.runInContext(read(f), context);
  const keep = (result, format = "mp4", always = false) => { Object.assign(context, { __r: result, __f: format, __a: always }); return vm.runInContext("keepCopy(__r, __f, __a)", context); };
  const ask = (message) => new Promise((resolve) => onMessage(message, {}, resolve));
  return { downloads, shown, keep, ask, store };
}

const clip = { videoUrl: "http://127.0.0.1:48123/video/KLIPS_tiktok_1.mp4", filename: "KLIPS_tiktok_1.mp4", platform: "tiktok" };

test("off by default: nothing is saved", async () => {
  const w = worker();
  assert.equal(await w.keep(clip), null);
  assert.equal(w.downloads.length, 0);
});

test("on: the clip is saved into Downloads/KLIPS and its download id comes back", async () => {
  const w = worker({ klipsKeep: true });
  assert.equal(await w.keep(clip), 1);
  assert.equal(w.downloads[0].filename, "KLIPS/KLIPS_tiktok_1.mp4");
  assert.equal(w.downloads[0].url, clip.videoUrl);
  assert.equal(w.downloads[0].conflictAction, "uniquify");
  assert.equal(w.downloads[0].saveAs, false);
});

test("only files from the app are kept, and odd names can't leave the KLIPS folder", async () => {
  const w = worker({ klipsKeep: true });
  assert.equal(await w.keep({ ...clip, videoUrl: "https://klips.invalid/pending.mp4" }), null);
  assert.equal(await w.keep({ ...clip, filename: "../..\\evil:name?.mp4" }, "mp3"), 1);
  assert.equal(w.downloads[0].filename, "KLIPS/_.._evil_name_.mp3");
  await w.keep({ ...clip, filename: "" });
  assert.match(w.downloads[1].filename, /^KLIPS\/KLIPS_tiktok_\d+\.mp4$/);
});

test("the download button saves there too, and a saved copy can be shown", async () => {
  const w = worker();
  const res = await w.ask({ action: "TRIGGER_DOWNLOAD", videoUrl: clip.videoUrl, platform: "x", format: "mp4", filename: "KLIPS_x_5.mp4" });
  assert.equal(res.success, true);
  assert.equal(w.downloads[0].filename, "KLIPS/KLIPS_x_5.mp4");
  assert.equal((await w.ask({ action: "SHOW_DOWNLOAD", downloadId: res.downloadId })).success, true);
  assert.deepEqual(w.shown, [res.downloadId]);
});

test("save sound only: the MP3 is saved also when keeping clips is off", async () => {
  const w = worker();
  w.store.klipsKeep = false;
  assert.equal(await w.keep({ ...clip, filename: "KLIPS_tiktok_1.mp3" }, "mp3", true), 1);
  assert.equal(w.downloads[0].filename, "KLIPS/KLIPS_tiktok_1.mp3");
  assert.equal(await w.keep(clip), null);
});
