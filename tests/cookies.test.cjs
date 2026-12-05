// Q&A: session cookies are passed to the local helper only for the listed community sites,
// in Netscape format, and never for other domains.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const i18n = fs.readFileSync(path.join(__dirname, "../content/i18n.js"), "utf8");
const helperAuth = fs.readFileSync(path.join(__dirname, "../content/helper-auth.js"), "utf8");

const background = fs.readFileSync(path.join(__dirname, "../background/background.js"), "utf8");

function load(cookieStore) {
  const event = { addListener() {} };
  const ctx = vm.createContext({
    fetch: async () => { throw new Error("offline"); }, URL, AbortSignal, btoa, TextEncoder, Uint8Array, String, Math, encodeURIComponent,
    console: { log() {}, warn() {}, error() {} },
    navigator: { platform: "Win32" },
    chrome: {
      runtime: { onInstalled: event, onMessage: event },
      tabs: { query: async () => [], onRemoved: event },
      webRequest: { onBeforeRequest: event },
      cookies: { getAll: async ({ url }) => cookieStore(url) },
    },
  });
  vm.runInContext(i18n, ctx); vm.runInContext(helperAuth, ctx);
  vm.runInContext(background, ctx);
  return ctx.cookiesParamFor;
}

const sample = [
  { domain: ".reddit.com", hostOnly: false, path: "/", secure: true, expirationDate: 1999999999.5, name: "reddit_session", value: "abc" },
  { domain: "www.reddit.com", hostOnly: true, path: "/", secure: false, name: "loid", value: "x y" },
];

test("cookies for an allow-listed site become a Netscape cookies file", async () => {
  const param = await load(() => sample)("https://www.reddit.com/r/videos/comments/abc/x/");
  const text = Buffer.from(decodeURIComponent(param), "base64").toString("utf8");
  const lines = text.trim().split("\n");
  assert.equal(lines[0], "# Netscape HTTP Cookie File");
  assert.equal(lines[1], [".reddit.com", "TRUE", "/", "TRUE", "1999999999", "reddit_session", "abc"].join("\t"));
  assert.equal(lines[2], ["www.reddit.com", "FALSE", "/", "FALSE", "0", "loid", "x y"].join("\t"));
});

test("no cookies are read for sites outside the list", async () => {
  let asked = 0;
  const fn = load(() => { asked++; return sample; });
  for (const url of ["https://x.com/a/status/1", "https://bank.example/", "https://www.youtube.com/watch?v=x", "not a url"]) {
    assert.equal(await fn(url), "");
  }
  assert.equal(asked, 0);
});

test("oversized cookie jars are skipped instead of breaking the request", async () => {
  const big = Array.from({ length: 900 }, (_, i) => ({ domain: ".vimeo.com", hostOnly: false, path: "/", secure: true, name: "c" + i, value: "v".repeat(60) }));
  assert.equal(await load(() => big)("https://vimeo.com/1"), "");
});
