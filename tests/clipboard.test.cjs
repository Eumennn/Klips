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

function loadWorker(fetch) {
  const event = { addListener() {} };
  const context = vm.createContext({
    fetch, URL, AbortSignal, console: { log() {}, warn() {} },
    navigator: { platform: "MacIntel" },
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
    assert.equal(requests[1].searchParams.get("dom_src"), "");
  }
});
