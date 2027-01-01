const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const i18n = fs.readFileSync(path.join(__dirname, "../content/i18n.js"), "utf8");
const helperAuth = fs.readFileSync(path.join(__dirname, "../content/helper-auth.js"), "utf8");

const background = fs.readFileSync(
  process.env.KLIPS_BACKGROUND || path.join(__dirname, "../background/background.js"), "utf8"
);

function loadWorker(fetch, platform = "MacIntel") {
  const event = { addListener() {} };
  const context = vm.createContext({
    fetch, URL, AbortSignal, console: { log() {}, warn() {} },
    navigator: { platform },
    chrome: {
      runtime: { onInstalled: event, onMessage: event },
      tabs: { query: async () => [], onRemoved: event },
      webRequest: { onBeforeRequest: event }
    }
  });
  vm.runInContext(i18n, context); vm.runInContext(helperAuth, context);
  vm.runInContext(background, context);
  return context.resolveVideo;
}

const xPost = "https://x.com/example/status/1234567890123456789";
const xAudioInit = "https://video.twimg.com/ext_tw_video/123/pu/aud/mp4a/clip.mp4";

test("X home is rejected without sending any media request", async () => {
  const requests = [];
  const resolve = loadWorker(async (url) => { requests.push(url); throw new Error("offline"); });
  const result = await resolve("https://x.com/home", 1, xAudioInit);
  assert.equal(result.success, false);
  assert.match(result.error, /post's link/);
  assert.deepEqual(requests, []);
});

test("an offline Mac helper does not turn an X stream into a download", async () => {
  const requests = [];
  const resolve = loadWorker(async (url) => { requests.push(url); throw new Error("offline"); });
  const result = await resolve(xPost, 1, xAudioInit);
  assert.equal(result.success, false);
  assert.match(result.error, /KLIPSHelper/);
  assert.equal(requests.length, 1);
  assert.match(requests[0], /^http:\/\/127\.0\.0\.1:48123\/health(\?ext=[\w.]+(&lang=[a-z]{2})?)?$/);
});

test("an X post omits the DOM stream and reports the helper's actual clipboard result", async () => {
  for (const copied of [false, true]) {
    const requests = [];
    const resolve = loadWorker(async (url) => {
      requests.push(new URL(url));
      const response = requests.length === 1
        ? { service: "KLIPS Helper", active: true }
        : { success: true, filePath: "/tmp/KLIPS/video.mp4", clipboardCopied: copied };
      return { ok: true, json: async () => response };
    });
    const result = await resolve(xPost, 1, xAudioInit);
    assert.equal(result.success, true);
    assert.equal(result.clipboardCopied, copied);
    const clip = requests.find((u) => u.pathname === "/clip");
    assert.equal(clip.searchParams.get("dom_src"), "");
  }
});

test("an app that rejects this copy of the extension counts as no app (no /clip, no 'forbidden')", async () => {
  const paths = [];
  const resolve = loadWorker(async (url) => {
    const p = new URL(url).pathname;
    paths.push(p);
    if (p === "/health") return { ok: true, status: 200, json: async () => ({ service: "KLIPS Helper", active: true }) };
    return { ok: false, status: 403, json: async () => ({ success: false, error: "forbidden" }) };
  });
  const result = await resolve(xPost, 1, xAudioInit);
  assert.equal(result.success, false);
  assert.ok(!paths.includes("/clip"));
  assert.doesNotMatch(result.error, /forbidden/i);
});

test("the fallback copy keeps the chosen quality and trim range", async () => {
  const clips = [];
  const resolve = loadWorker(async (url) => {
    const u = new URL(url);
    if (u.pathname !== "/clip") return { ok: true, json: async () => ({ service: "KLIPS Helper", active: true }) };
    clips.push(u);
    if (clips.length === 1) return { ok: false, status: 500, json: async () => ({}) };
    return { ok: true, json: async () => ({ success: true, filePath: "video.mp4", clipboardCopied: true }) };
  }, "Win32");
  const result = await resolve("https://www.tiktok.com/@a/video/123", 1, "https://v16.tiktokcdn.com/clip.mp4",
    null, 2, 7.5, "mp4", null, null, null, 720);
  assert.equal(result.clipboardCopied, true);
  assert.equal(clips.length, 2);
  for (const u of clips) {
    assert.equal(u.searchParams.get("max_height"), "720");
    assert.equal(u.searchParams.get("start_time"), "2");
    assert.equal(u.searchParams.get("end_time"), "7.5");
  }
});

test("a desktop service that answers late is still used", async () => {
  const paths = [];
  const resolve = loadWorker(async (url) => {
    paths.push(new URL(url).pathname);
    if (paths.length === 1) throw Object.assign(new Error("late"), { name: "TimeoutError" });
    return { ok: true, json: async () => paths.length === 2 ? { service: "KLIPS Helper", active: true } : { success: true, clipboardCopied: true } };
  }, "Win32");
  const result = await resolve("https://www.tiktok.com/@a/video/123", 1, "https://v16.tiktokcdn.com/clip.mp4");
  assert.equal(result.clipboardCopied, true);
  assert.deepEqual(paths, ["/health", "/health", "/result", "/clip"]);   // /result: does the app take this copy?
});

test("X post cards use the player's MP4 and never retry without the card", async () => {
  const card = "a".repeat(24);
  const mp4 = "https://video.twimg.com/ext_tw_video/123/vid/720x720/movie.mp4?tag=12";
  for (const src of [mp4, xAudioInit, "https://example.com/movie.mp4"]) {
    const requests = [];
    const resolve = loadWorker(async (url) => {
      const u = new URL(url);
      requests.push(u);
      if (u.pathname === "/health") return { ok: true, json: async () => ({ service: "KLIPS Helper", active: true }) };
      throw new Error("disconnected");
    }, "Win32");
    const result = await resolve(xPost, 1, "blob:ignored", src, null, null, "mp4", null, null, null, null, false, card);
    assert.equal(result.success, false);
    const clips = requests.filter(u => u.pathname === "/clip");
    assert.equal(clips.length, 1);
    assert.equal(clips[0].searchParams.get("card"), card);
    assert.equal(clips[0].searchParams.get("dom_src"), src === mp4 ? mp4 : "");
  }
});

test("preparation is opt-in at the helper and never calls /clip or third-party fallbacks", async () => {
  for (const supported of [false, true]) {
    const paths = [];
    const resolve = loadWorker(async url => {
      const path = new URL(url).pathname;
      paths.push(path);
      return {ok: true, json: async () => path === "/health"
        ? {service: "KLIPS Helper", active: true, prepare_video: supported}
        : {success: true, prepared: true}};
    }, "Win32");
    const r = await resolve(xPost, 1, null, null, null, null, "mp4", null, "warm123", null, 720, false, null, null, true);
    assert.equal(r.success, supported);
    assert.equal(paths.includes("/prepare"), supported);
    assert.ok(paths.every(p => ["/health", "/result", "/prepare"].includes(p)));
  }
});
