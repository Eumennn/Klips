// Q&A for drag & drop: the background worker must hand the content script a real file
// (base64) for finished clips only, and the capsule must receive the File once it is ready.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const i18n = fs.readFileSync(path.join(__dirname, "../content/i18n.js"), "utf8");
const helperAuth = fs.readFileSync(path.join(__dirname, "../content/helper-auth.js"), "utf8");

const background = fs.readFileSync(path.join(__dirname, "../background/background.js"), "utf8");
const content = fs.readFileSync(path.join(__dirname, "../content/content.js"), "utf8");

function loadBackground(fetchImpl) {
  let onMessage = null;
  const event = { addListener() {} };
  const context = vm.createContext({
    fetch: fetchImpl, URL, AbortSignal, btoa, Uint8Array, String, Number, Math,
    console: { log() {}, warn() {}, error() {} },
    navigator: { platform: "Win32" },
    chrome: {
      runtime: { onInstalled: event, onMessage: { addListener(fn) { onMessage = fn; } } },
      tabs: { query: async () => [], onRemoved: event },
      webRequest: { onBeforeRequest: event },
    },
  });
  vm.runInContext(i18n, context); vm.runInContext(helperAuth, context);
  vm.runInContext(background, context);
  return (msg) => new Promise((resolve) => {
    const keepOpen = onMessage(msg, { tab: { id: 1 } }, resolve);
    assert.equal(keepOpen, true, "async handler must return true");
  });
}

function fakeResponse(bytes, { ok = true, status = 200, length } = {}) {
  return {
    ok, status,
    headers: { get: (h) => (h.toLowerCase() === "content-length" ? String(length ?? bytes.length) : null) },
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
}

test("FETCH_CLIP_FILE returns the exact clip bytes as base64", async () => {
  const bytes = new Uint8Array(200000).map((_, i) => (i * 31) % 256);
  const send = loadBackground(async () => fakeResponse(bytes));
  const res = await send({ action: "FETCH_CLIP_FILE", url: "http://127.0.0.1:48123/video/KLIPS_tiktok_1.mp4" });
  assert.equal(res.success, true);
  assert.equal(res.size, bytes.length);
  assert.deepEqual(new Uint8Array(Buffer.from(res.base64, "base64")), bytes);
});

test("FETCH_CLIP_FILE refuses anything that is not a local KLIPS clip", async () => {
  const requested = [];
  const send = loadBackground(async (u) => { requested.push(u); return fakeResponse(new Uint8Array(1)); });
  for (const url of ["https://evil.example/x.mp4", "http://127.0.0.1:48123/copy?path=C:/x", "http://127.0.0.1:9999/video/a.mp4"]) {
    const res = await send({ action: "FETCH_CLIP_FILE", url });
    assert.equal(res.success, false, url);
  }
  assert.deepEqual(requested, []);
});

test("FETCH_CLIP_FILE caps size so the message never exceeds Chrome's limit", async () => {
  const send = loadBackground(async () => fakeResponse(new Uint8Array(10), { length: 60 * 1024 * 1024 }));
  const res = await send({ action: "FETCH_CLIP_FILE", url: "http://127.0.0.1:48123/video/big.mp4" });
  assert.equal(res.success, false);
  assert.match(res.error, /too large/);
});

test("FETCH_CLIP_FILE reports helper errors instead of hanging", async () => {
  const send = loadBackground(async () => fakeResponse(new Uint8Array(0), { ok: false, status: 404 }));
  const res = await send({ action: "FETCH_CLIP_FILE", url: "http://127.0.0.1:48123/video/gone.mp4" });
  assert.equal(res.success, false);
  assert.match(res.error, /404/);
});

test("content script passes a shared holder (not a stale null) to the capsule", () => {
  // Regression: v2.1.6 passed `preloadedFile` by value before the async fetch finished,
  // so every drag was empty.
  assert.match(content, /const dragFile = \{ file: null, state:/);
  assert.match(content, /renderDynamicIsland\([^)]*dragFile/);
  assert.match(content, /e\.dataTransfer\.items\.add\(dragFile\.file\)/);
  assert.match(content, /setData\("text\/uri-list", videoUrl\)/, "dropped on the tab bar, the clip opens in a new tab");
  assert.doesNotMatch(content, /fetch\(response\.videoUrl/, "page-origin fetch to 127.0.0.1 is blocked by CSP / Local Network Access");
});

test("loadClipFile decodes base64 into a File with the right bytes and type", async () => {
  const start = content.indexOf("function loadClipFile(");
  let depth = 0, end = content.indexOf("{", start);
  for (; end < content.length; end++) { if (content[end] === "{") depth++; else if (content[end] === "}" && --depth === 0) break; }
  const src = content.slice(start, end + 1);
  const bytes = new Uint8Array([0, 1, 2, 250, 255, 128]);
  const ctx = vm.createContext({
    atob, Uint8Array, Promise, Error,
    File: class { constructor(parts, name, opts) { this.parts = parts; this.name = name; this.type = opts.type; } },
    chrome: { runtime: { lastError: null, sendMessage: (msg, cb) => cb({ success: true, base64: Buffer.from(bytes).toString("base64") }) } },
  });
  vm.runInContext(src + "; this.loadClipFile = loadClipFile;", ctx);
  const file = await ctx.loadClipFile("http://127.0.0.1:48123/video/a.mp4", "a.mp4", "video/mp4");
  assert.equal(file.name, "a.mp4");
  assert.equal(file.type, "video/mp4");
  assert.deepEqual(Array.from(file.parts[0]), Array.from(bytes));
});
