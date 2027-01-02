// "Copy this image / video" from the right-click menu: the video goes to the desktop app in
// pieces, or waits in the extension (lite) when there is no app.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

function worker({ app = true, copyWorks = true, pageResult, files = {} } = {}) {
  const copies = [];
  const store = {};
  const posts = [];
  const cached = [];
  const menus = [];
  const scripts = [];
  const event = { addListener() {} };
  let onMessage = null;
  let n = 0;
  const context = vm.createContext({
    URL, AbortSignal, AbortController, TextEncoder, TextDecoder, Blob, Response, btoa, atob, console: { log() {}, warn() {}, error() {} },
    crypto: { randomUUID: () => "id-" + (++n) },
    setTimeout: (f) => setImmediate(f), clearTimeout() {},
    navigator: { platform: "Win32", language: "en", userAgent: "Windows" },
    location: { href: "chrome-extension://id/background/background.js" },
    fetch: async (url, opts = {}) => {
      if (String(url).includes("/health")) return app ? { ok: true, json: async () => ({ service: "KLIPS Helper", media: true, version: "2.1.84" }) } : Promise.reject(new TypeError("refused"));
      if (files[url] !== undefined) return typeof files[url] === "number" ? new Response("", { status: files[url] }) : new Response(files[url], { headers: { "Content-Type": "video/mp4" } });
      if (/^https:\/\/(packaged-media\.redd\.it|video\.twimg\.com)\//.test(String(url))) {
        return new Response(new Uint8Array(30000), { headers: { "Content-Type": "video/mp4" } });
      }
      if (String(url).includes("/copy?")) {
        copies.push(String(url));
        return copyWorks ? { ok: true, json: async () => ({ success: true }) } : { ok: false, status: 404 };
      }
      if (String(url).includes("/media")) {
        posts.push({ url: String(url), body: opts.body, type: opts.headers && opts.headers["Content-Type"] });
        return { ok: true, json: async () => ({ success: true }) };
      }
      return { ok: false, status: 404 };
    },
    caches: { open: async () => ({ match: async () => cached.length ? {} : undefined, put: async (k, r) => { const body = Buffer.from(await r.arrayBuffer()); cached.push({ k, size: body.length, body }); } }) },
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
      tabs: { query: async () => [], onRemoved: event, get: async (id) => ({ id, url: "https://web.whatsapp.com/" }), sendMessage(_id, msg, _opts, cb) { if (cb && msg && msg.action === "MEDIA_COPY") cb({ result: msg.mediaType === "image" ? "image" : "video" }); } },
      webRequest: { onBeforeRequest: event },
      scripting: { executeScript: async (o) => { scripts.push(o); return pageResult === undefined ? [] : [{ result: typeof pageResult === "function" ? pageResult(o) : pageResult }]; } },
    },
  });
  context.self = context;
  for (const f of ["content/i18n.js", "content/helper-auth.js", "background/background.js"]) vm.runInContext(read(f), context);
  const ask = (message) => new Promise((resolve) => { if (onMessage(message, {}, resolve) === false) {} });
  const raw = (message, sender, reply) => onMessage(message, sender, reply);
  return { ask, raw, copies, posts, cached, store, menus, scripts };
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

test("pressed again: the file really goes on the clipboard again", async () => {
  const w = worker();
  assert.equal((await w.ask({ action: "COPY_AGAIN", filePath: "C:\\t\\a b.mp4" })).success, true);
  assert.match(w.copies[0], /\/copy\?path=C%3A%5Ct%5Ca%20b\.mp4$/);
  assert.equal((await worker({ copyWorks: false }).ask({ action: "COPY_AGAIN", filePath: "C:\\gone.mp4" })).success, false);
  assert.equal((await w.ask({ action: "COPY_AGAIN" })).success, false);
  const lite = worker({ app: false });
  assert.equal((await lite.ask({ action: "COPY_AGAIN", marker: "https://x.com/a" })).success, false);
  const begin = await lite.ask({ action: "MEDIA_BEGIN", size: 2000, ext: "mp4", source: "https://x.com/a", marker: "https://x.com/a" });
  await lite.ask({ action: "MEDIA_CHUNK", id: begin.id, base64: b64(new Uint8Array(2000)) });
  await lite.ask({ action: "MEDIA_END", id: begin.id });
  assert.equal((await lite.ask({ action: "COPY_AGAIN", marker: "https://x.com/a" })).success, true);
  assert.equal((await lite.ask({ action: "COPY_AGAIN", marker: "https://x.com/b" })).success, false);
});

test("the page says 'copied again' only after a copy that worked", async () => {
  const src = read("content/content.js").replace(/\r\n/g, "\n");
  const code = src.slice(src.indexOf("  const DUP_WINDOW ="), src.indexOf("  /** One anonymous count per press (see sendStat"));
  const said = [], sent = [], links = [];
  let answer = { success: true }, now = 1e6;
  const c = vm.createContext({
    Date: { now: () => now }, T: (k) => k, PASTE_KEY: "Ctrl+V", ICONS: {}, stat() {}, showDynamicIslandMessage: (m) => said.push(m),
    navigator: { clipboard: { writeText: async (t) => links.push(t) } }, chrome: { runtime: { sendMessage: async (m) => { sent.push(m); return answer; } } },
  });
  vm.runInContext(code + "\nglobalThis.again = copiedAgain; globalThis.remember = rememberCopy;", c);
  assert.equal(await c.again("v1"), false);            // never copied
  c.remember("v1", "C:\\v1.mp4");
  assert.equal(await c.again("v2"), false);            // another video
  assert.equal(sent.length, 0);
  assert.equal(await c.again("v1"), true);
  assert.equal(sent[0].filePath, "C:\\v1.mp4");
  assert.equal(said.length, 1);
  assert.equal(await c.again("v1"), true);             // the same tap arriving twice
  assert.equal(sent.length, 1);
  now += 5000; answer = { success: false };            // the file is gone: clip it anew, say nothing
  assert.equal(await c.again("v1"), false);
  assert.equal(said.length, 1);
  c.remember("lite", null); answer = { success: true };
  assert.equal(await c.again("lite", "https://x.com/a"), true);
  assert.deepEqual(links, ["https://x.com/a"]);
});

const REDDIT_MP4 = "https://packaged-media.redd.it/abc123/pb/m2-res_720p.mp4?m=DASHPlaylist.mpd&v=1&e=1&s=x";

test("Reddit without the app: the player's own MP4 is taken", async () => {
  const w = worker({ app: false });
  const r = await w.ask({ action: "LITE_CLIP", url: "https://v.redd.it/abc123", domSrc: REDDIT_MP4, marker: "https://v.redd.it/abc123" });
  assert.equal(r.success, true, r.error);
  assert.equal(w.cached[0].size, 30000);
  assert.equal(w.store.klipsPending.marker, "https://v.redd.it/abc123");
  // a real playlist is still no plain file
  assert.equal((await w.ask({ action: "LITE_CLIP", url: "https://v.redd.it/abc123", domSrc: "https://v.redd.it/abc123/DASHPlaylist.mpd" })).success, false);
});

const REDDIT_HOME = "https://v.redd.it/abc123/";
const mpd = (sets) => `<?xml version="1.0"?><MPD><Period>${sets}</Period></MPD>`;
const PICTURES = `<AdaptationSet contentType="video" mimeType="video/mp4"><Representation bandwidth="900000" codecs="avc1.4d401f" height="1920" width="1080"><BaseURL>CMAF_1080.mp4</BaseURL><SegmentBase indexRange="1-2"><Initialization range="0-1"/></SegmentBase></Representation><Representation bandwidth="300000" codecs="avc1.4d401f" height="480" width="270"><BaseURL>CMAF_270.mp4</BaseURL></Representation><Representation bandwidth="500000" codecs="avc1.4d401f" height="1280" width="720"><BaseURL>CMAF_720.mp4</BaseURL></Representation></AdaptationSet>`;
const SOUNDS = `<AdaptationSet contentType="audio"><Representation bandwidth="64000" codecs="mp4a.40.2" mimeType="audio/mp4"><BaseURL>CMAF_AUDIO_64.mp4</BaseURL></Representation><Representation bandwidth="128000" codecs="mp4a.40.2" mimeType="audio/mp4"><BaseURL>CMAF_AUDIO_128.mp4</BaseURL></Representation></AdaptationSet>`;
const media = (n) => new Uint8Array(fs.readFileSync(path.join(__dirname, "media", n)));
const redditFiles = (more) => ({ [REDDIT_HOME + "DASHPlaylist.mpd"]: mpd(PICTURES + SOUNDS), [REDDIT_HOME + "CMAF_720.mp4"]: media("reddit-picture.mp4"), [REDDIT_HOME + "CMAF_AUDIO_128.mp4"]: media("reddit-sound.mp4"), ...more });
const redditAsk = async (files, more) => { const w = worker({ app: false, files }); const r = await w.ask({ action: "LITE_CLIP", url: "https://v.redd.it/abc123", domSrc: "blob:https://www.reddit.com/1", marker: "https://v.redd.it/abc123", ...more }); return { r, w }; };

test("Reddit without the app: picture and sound are joined when the player names no ready file", async () => {
  const { r, w } = await redditAsk(redditFiles());
  assert.equal(r.success, true, r.error);
  assert.match(r.name, /^KLIPS_reddit_\d+\.mp4$/);
  const out = w.cached[0].body;
  assert.equal(out.toString("latin1", 4, 8), "ftyp");
  for (const box of ["vide", "soun", "ctts", "stss"]) assert.equal(out.includes(box), true, box);
  for (const box of ["moof", "mvex"]) assert.equal(out.includes(box), false, box);
  if (process.env.KLIPS_JOINED) fs.writeFileSync(process.env.KLIPS_JOINED, out);   // to play it and look
  // a signed link that ran out, and the sound alone
  assert.equal((await redditAsk(redditFiles({ [REDDIT_MP4]: 403 }), { domSrc: REDDIT_MP4 })).r.success, true);
  const alone = await redditAsk(redditFiles(), { sound: true });
  assert.match(alone.r.name, /\.m4a$/);
  assert.equal(alone.w.cached[0].body.includes("vide"), false);
});

test("Reddit without the app: no sound is fine, a missing sound or a strange list is not", async () => {
  const list = REDDIT_HOME + "DASHPlaylist.mpd";
  const silent = await redditAsk(redditFiles({ [list]: mpd(PICTURES) }));
  assert.equal(silent.r.success, true, silent.r.error);
  assert.equal(silent.w.cached[0].body.includes("soun"), false);
  assert.equal((await redditAsk(redditFiles({ [REDDIT_HOME + "CMAF_AUDIO_128.mp4"]: 403 }))).r.error, "lite-http-403");
  assert.equal((await redditAsk(redditFiles({ [list]: mpd(PICTURES.replace(/CMAF_(\d+)/g, "https://evil.example/CMAF_$1")) }))).r.error, "lite-no-source");
  assert.equal((await redditAsk(redditFiles({ [list]: 404 }))).r.error, "lite-http-404");
  assert.equal((await redditAsk(redditFiles({ [REDDIT_HOME + "CMAF_720.mp4"]: new Uint8Array(500) }))).r.error, "lite-video-format");
});

const X_MP4 = "https://video.twimg.com/amplify_video/2135/vid/avc1/1920x1080/AbC.mp4?tag=16";

test("X without the app: the page's own MP4 is taken, only from X and only a plain file", async () => {
  const msg = { action: "LITE_CLIP", url: "https://x.com/a/status/2135", domSrc: "blob:https://x.com/1", marker: "https://x.com/a/status/2135", pick: "abcdef1234" };
  const send = (pageResult, url, m = msg) => { const w = worker({ app: false, pageResult }); return new Promise((done) => w.raw(m, { url, tab: { id: 7, url }, frameId: 0 }, (r) => done({ r, w }))); };
  const good = await send(X_MP4, "https://x.com/a/status/2135");
  assert.equal(good.r.success, true, good.r.error);
  assert.equal(good.w.cached[0].size, 30000);
  assert.equal(good.w.scripts.at(-1).world, "MAIN");
  assert.deepEqual([...good.w.scripts.at(-1).args], ["abcdef1234"]);
  assert.equal((await send("https://evil.example/a.mp4", "https://x.com/a/status/2135")).r.success, false);
  const other = await send(X_MP4, "https://notx.com/a");
  assert.equal(other.w.scripts.filter((s) => s.world === "MAIN").length, 0);
  const odd = await send(X_MP4, "https://x.com/a/status/2135", { ...msg, pick: '"] , *' });
  assert.equal(odd.w.scripts.filter((s) => s.world === "MAIN").length, 0);
});

test("X: the search starts at the marked video and ends at its own post", () => {
  const src = read("background/background.js").replace(/\r\n/g, "\n");
  const code = src.slice(src.indexOf("function xVideoInPage("), src.indexOf("/** The same inside TikTok"));
  const find = (chain, marked = true) => {
    const fiber = chain.reduceRight((up, f) => ({ return: up, memoizedProps: null, ...f }), null);
    const video = { __reactFiber$abc: fiber, parentElement: null };
    const c = vm.createContext({ document: { querySelector: (s) => marked && s.includes("abcdef1234") ? video : null } });
    return vm.runInContext(code + "\nxVideoInPage('abcdef1234')", c);
  };
  assert.equal(find([{ type: "video" }, { memoizedProps: { progressiveSrc: X_MP4 } }, { type: "article" }]), X_MP4);
  assert.equal(find([{ type: "video" }, { type: "article" }, { memoizedProps: { progressiveSrc: X_MP4 } }]), null);
  assert.equal(find([{ memoizedProps: { progressiveSrc: X_MP4 } }], false), null);
});

test("Reddit: the MP4 comes from the player that shows this video, up to 720p", () => {
  const src = read("content/content.js").replace(/\r\n/g, "\n");
  const code = src.slice(src.indexOf("  function redditMp4("), src.indexOf("  /** Lite mode, no desktop app: the video's link goes"));
  const file = (id, w, h) => ({ source: { url: `https://packaged-media.redd.it/${id}/${w}x${h}.mp4?m=DASHPlaylist.mpd`, dimensions: { width: w, height: h } } });
  const player = (id, list) => ({ closest: () => null, getAttribute: (a) => a === "src" ? `https://v.redd.it/${id}/HLSPlaylist.m3u8` : a === "packaged-media-json" && list ? JSON.stringify({ playbackMp4s: { permutations: list } }) : null });
  const one = player("one", [file("one", 270, 480), file("one", 720, 1280), file("one", 1080, 1920)]);
  const two = player("two", [file("two", 1920, 1080), file("two", 640, 360)]);
  const bare = player("bare", null);
  const evil = player("evil", [{ source: { url: "https://evil.example/redd.it/a.mp4", dimensions: { width: 1, height: 1 } } }]);
  const c = vm.createContext({ document: { querySelectorAll: () => [one, two, bare, evil] } });
  vm.runInContext(code + "\nglobalThis.find = redditMp4;", c);
  const video = (host) => ({ getRootNode: () => ({ host }), closest: () => null });
  assert.match(c.find(video(one), "https://v.redd.it/one/DASHPlaylist.mpd"), /one\/720x1280/);
  assert.match(c.find(null, "https://v.redd.it/two/DASHPlaylist.mpd"), /two\/640x360/);
  assert.equal(c.find(null, "https://v.redd.it/three/DASHPlaylist.mpd"), null);   // never another post's video
  assert.equal(c.find(video(bare), "https://v.redd.it/bare/DASHPlaylist.mpd"), null);
  assert.equal(c.find(video(evil), "https://v.redd.it/evil/DASHPlaylist.mpd"), null);
  assert.equal(c.find(null, null), null);
});

test("an Instagram album: the next video is never taken for the one just copied", () => {
  const src = read("content/content.js").replace(/\r\n/g, "\n");
  const code = src.slice(src.indexOf('    const slide = platform === "instagram"'), src.indexOf("    if (await copiedAgain(dupKey)) return;"));
  const key = (platform, exactUrl, search, currentSrc) => vm.runInNewContext(`(() => { ${code}; return dupKey; })()`, {
    platform, exactUrl, location: { search, href: "https://x.test/" }, videoEl: { currentSrc },
    liveSeconds: null, mediaFormat: "mp4", startTime: null, endTime: null, maxHeight: null, card: null, speed: null });
  const p = "https://www.instagram.com/p/ABCDEFGHIJK/";
  assert.notEqual(key("instagram", p, "?img_index=1", "blob:1"), key("instagram", p, "?img_index=2", "blob:2"));
  assert.notEqual(key("instagram", p, "", "blob:1"), key("instagram", p, "", "blob:2"));
  assert.equal(key("instagram", p, "", "blob:1"), key("instagram", p, "", "blob:1"));
  assert.equal(key("x", "https://x.com/i/status/1", "", "blob:1"), key("x", "https://x.com/i/status/1", "", "blob:2"));
});

test("sound without the app: the AAC samples are copied untouched, also from a file in pieces", () => {
  const src = read("background/background.js").replace(/\r\n/g, "\n");
  const at = src.indexOf("function mp4Track");
  const m4a = vm.runInNewContext(`${src.slice(at, src.indexOf("\n/** Reddit keeps picture", at))}; m4aFromMp4`);
  const file = (n) => new Uint8Array(fs.readFileSync(path.join(__dirname, "media", n)));
  const mdat = (u8) => { const b = Buffer.from(u8); return b.subarray(b.indexOf("mdat") + 4).toString("base64"); };
  const plain = m4a(file("sound.mp4")), pieces = m4a(file("sound-pieces.mp4"));
  assert.equal(Buffer.from(plain).toString("latin1", 4, 12), "ftypM4A ");
  assert.equal(Buffer.from(plain).includes("vide"), false);
  assert.equal(mdat(plain).length > 200, true);
  assert.equal(mdat(plain), mdat(pieces));
  assert.equal(mdat(m4a(plain)), mdat(plain));   // its own result is a file it can read
  assert.throws(() => m4a(file("silent.mp4")), (e) => e.liteCode === "no-sound");
  assert.throws(() => m4a(new Uint8Array(500)), (e) => e.liteCode === "lite-sound-format");
});

test("sound without the app: every language has its messages", () => {
  const w = worker({ app: false });
  assert.ok(w);
  const src = read("content/i18n.js");
  for (const k of ["liteSaved", "soundAdded", "noSound", "verBoth", "verWait"]) assert.equal(src.split(`${k}: `).length - 1, 5, k);
});

test("TikTok without the app: the file comes from the page, only for the video that was pressed", async () => {
  const url = "https://www.tiktok.com/@a/video/111";
  const msg = { action: "LITE_CLIP", url, domSrc: "blob:https://www.tiktok.com/1", marker: url, pick: "abcdef1234" };
  const send = (data) => {
    const w = worker({ app: false, pageResult: (o) => o.func.name === "fetchOnPage" ? b64(new Uint8Array(30000)) : data });
    return new Promise((done) => w.raw(msg, { url, tab: { id: 7, url }, frameId: 0 }, (r) => done({ r, w })));
  };
  const file = "https://v16-webapp-prime.tiktok.com/video/a/?mime_type=video_mp4";
  const good = await send({ url: file, id: "111" });
  assert.equal(good.r.success, true, good.r.error);
  assert.equal(good.w.cached[0].size, 30000);
  assert.equal(good.w.scripts.at(-1).args[0], file);
  for (const bad of [{ url: file, id: "222" }, { url: "https://tiktok.com.evil.example/a.mp4", id: "111" }, null]) {
    const x = await send(bad);
    assert.equal(x.r.success, false);
    assert.equal(x.w.scripts.some((s) => s.func && s.func.name === "fetchOnPage"), false);
  }
});

test("TikTok: the data nearest to the marked video is taken", () => {
  const src = read("background/background.js").replace(/\r\n/g, "\n");
  const at = src.indexOf("function tiktokVideoInPage");
  const code = src.slice(at, src.indexOf("\n}\n", at) + 2);
  const far = { memoizedProps: { videoInfo: { id: "2", video: { playAddr: "https://b" } } } };
  const near = { memoizedProps: { onPlay() {}, videoSource: { id: "1", playAddr: "https://a" } }, return: far };
  const run = (fiber) => vm.runInNewContext(`(${code})("x")`, { document: { querySelector: () => ({ parentElement: { __reactFiber$1: fiber } }) } });
  assert.deepEqual({ ...run(near) }, { url: "https://a", id: "1" });
  assert.deepEqual({ ...run({ memoizedProps: null, return: far }) }, { url: "https://b", id: "2" });
  assert.equal(run({ memoizedProps: { a: 1 } }), null);
});

test("WhatsApp Web lightbox button only works from https://web.whatsapp.com and uses media-copy.js", async () => {
  const w = worker();
  const ask = (message, sender) => new Promise((resolve) => w.raw(message, sender, resolve));
  const evil = await ask(
    { action: "COPY_WHATSAPP_MEDIA", mediaType: "video", srcUrl: "https://web.whatsapp.com/stream/video?key=1" },
    { tab: { id: 9, url: "https://evil.example/" }, url: "https://evil.example/", frameId: 0 }
  );
  assert.deepEqual([evil.success, evil.error], [false, "origin-refused"]);
  assert.equal(w.scripts.length, 0);

  const wa = await ask(
    { action: "COPY_WHATSAPP_MEDIA", mediaType: "video", srcUrl: "https://web.whatsapp.com/stream/video?key=1" },
    { tab: { id: 12, url: "https://web.whatsapp.com/" }, url: "https://web.whatsapp.com/", frameId: 0 }
  );
  assert.deepEqual([wa.success, wa.result], [true, "video"]);
  assert.equal(w.scripts.length, 1);
  assert.equal(w.scripts[0].target.tabId, 12);
  assert.equal(w.scripts[0].files[0], "content/media-copy.js");
  assert.equal(w.store.klipsCopyTotal, 1);

  const bridge = read("content/drop-bridge.js");
  assert.ok(bridge.includes("if (IS_WHATSAPP)"), "lightbox button is gated to WhatsApp Web only");
  assert.ok(bridge.includes('attachShadow({ mode: "closed" })'), "lightbox button uses isolated closed shadow DOM");
  assert.ok(bridge.includes('action: "COPY_WHATSAPP_MEDIA"'), "lightbox button dispatches COPY_WHATSAPP_MEDIA for videos");
  assert.ok(bridge.includes('found.media.type === "image"') && bridge.includes('navigator.clipboard.write([new ClipboardItem({ "image/png": png })])'),
    "WhatsApp lightbox copies images synchronously inside the click gesture to prevent NotAllowedError");
  assert.ok(bridge.includes("preLinked") && read("content/media-copy.js").includes("preLinked"),
    "WhatsApp lightbox passes preLinked gesture clipboard status for Lite video mode");
});
