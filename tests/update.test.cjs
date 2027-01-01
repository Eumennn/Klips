// New-version flow in the background worker: who gets the offer, and when the extension reloads.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

function worker({ limited = false, latest = "2.0.1", update = { success: true }, statuses = [], store = {}, scheme = "chrome-extension", app = null, isStore = false } = {}) {
  const seen = { reloads: 0, checks: 0, available: null, stages: [], github: 0, polls: 0, stats: [] };
  const event = { addListener() {} };
  let onMessage = null;
  const json = (o) => ({ ok: true, status: 200, json: async () => o });
  const context = vm.createContext({
    URL, AbortSignal, TextEncoder, btoa, console: { log() {}, warn() {}, error() {} },
    crypto: { randomUUID: () => "0f0e-random" },
    setTimeout: (f) => setImmediate(f), clearTimeout() {},
    navigator: { platform: "Win32", language: "en" },
    location: { href: `${scheme}://id/background/background.js` },
    fetch: async (url, opts) => {
      const u = new URL(url);
      if (u.hostname === "eu.i.posthog.com") { seen.stats.push(JSON.parse(opts.body)); return json({ status: 1 }); }
      if (u.hostname === "api.github.com") { seen.github++; return limited ? { ok: false, status: 403 } : json({ tag_name: "v" + latest }); }
      if (u.hostname === "github.com") return { ok: true, status: 200, url: "https://github.com/Eumennn/Klips/releases/tag/v" + latest }
      if (u.pathname === "/health" && app) return json({ service: "KLIPS Helper", active: true, version: app });
      if (u.pathname === "/update") return update ? json(update) : { ok: false, status: 404 };
      if (u.pathname === "/update_status") {
        const s = statuses[Math.min(seen.polls++, statuses.length - 1)];
        if (!s) throw new Error("restarting");
        return json(s);
      }
      return { ok: false, status: 404 };
    },
    chrome: {
      runtime: {
        onInstalled: event, onMessage: { addListener(f) { onMessage = f; } },
        onUpdateAvailable: { addListener(f) { seen.available = f; } },
        requestUpdateCheck: async () => { seen.checks++; return { status: "no_update" }; },
        getManifest: () => ({ version: "2.0.0" }), getURL: (p) => `${scheme}://id/${p}`, reload: () => { seen.reloads++; },
      },
      storage: {
        onChanged: event,
        local: {
          get(_k, cb) { const r = { ...store }; if (cb) return cb(r); return Promise.resolve(r); },
          async set(o) { Object.assign(store, o); if (o.klipsUpdate) seen.stages.push(o.klipsUpdate.error || o.klipsUpdate.stage); },
        },
      },
      tabs: { query: async () => [], onRemoved: event }, webRequest: { onBeforeRequest: event },
    },
  });
  context.self = context;
  for (const f of ["content/i18n.js", "content/helper-auth.js", "background/background.js"]) vm.runInContext(read(f), context);
  if (isStore) vm.runInContext("KLIPS_HELPER.isStore = true", context);
  const ask = (action) => new Promise((resolve) => onMessage({ action }, {}, resolve));
  const send = (message, sender) => onMessage(message, sender, () => {});
  return { seen, store, ask, send, run: () => vm.runInContext("startUpdate()", context) };
}

test("the page note comes once a day and not after it was closed for that version", async () => {
  const w = worker();
  assert.equal((await w.ask("UPDATE_OFFER")).latest, "2.0.1");
  assert.equal(await w.ask("UPDATE_OFFER"), null);
  assert.equal((await w.ask("UPDATE_INFO")).latest, "2.0.1");   // the popup still shows it
  assert.equal(w.seen.github, 1);
  w.store.klipsUpdShown = Date.now() - 25 * 3600 * 1000;
  assert.equal((await w.ask("UPDATE_OFFER")).latest, "2.0.1");
  w.store.klipsUpdShown = 0;
  w.store.klipsUpdPageOff = "2.0.1";
  assert.equal(await w.ask("UPDATE_OFFER"), null);
});

test("no offer when this is the newest version, and never on Firefox", async () => {
  assert.equal(await worker({ latest: "2.0.0" }).ask("UPDATE_OFFER"), null);
  const ff = worker({ scheme: "moz-extension" });
  assert.equal(await ff.ask("UPDATE_OFFER"), null);
  assert.equal(ff.seen.github, 0);
});

test("a store-updated extension next to an older app offers to update the app, not itself", async () => {
  const ff = worker({ scheme: "moz-extension", app: "1.9.5" });
  const info = await ff.ask("UPDATE_INFO");
  assert.deepEqual({ ...info }, { latest: "2.0.0", current: "1.9.5", app: true });
  assert.equal(ff.seen.github, 0);   // the store's version is the target, no GitHub call
  for (const app of ["2.0.1", "2.0.3"]) assert.equal(await worker({ scheme: "moz-extension", app }).ask("UPDATE_INFO"), null);
});

test("a store copy offers the app's new release before the store has the new extension", async () => {
  const w = worker({ scheme: "moz-extension", app: "2.0.0", statuses: [{ stage: "downloading", pct: 5, installed: "2.0.0" }, { stage: "idle", pct: 0, installed: "2.0.1" }] });
  assert.deepEqual({ ...await w.ask("UPDATE_INFO") }, { latest: "2.0.1", current: "2.0.0", app: true });
  await w.run();
  assert.equal(w.seen.stages.at(-1), "done");
  // rolled back: the app is still at the extension's version, which is not what was asked for
  const back = worker({ scheme: "moz-extension", app: "2.0.0", statuses: [{ stage: "idle", pct: 0, installed: "2.0.0" }] });
  await back.run();
  assert.equal(back.seen.stages.at(-1), "failed");
});

test("GitHub's hourly limit does not hide a new version, and an old answer is better than none", async () => {
  assert.equal((await worker({ limited: true }).ask("UPDATE_INFO")).latest, "2.0.1");
  const w = worker({ limited: true, latest: "x", store: { klipsLatest: { v: "2.0.1", t: 1 } } });
  assert.equal((await w.ask("UPDATE_INFO")).latest, "2.0.1");
});

test("no offer when the installed app is current but its reused exe names an older version", async () => {
  const opts = { scheme: "moz-extension", app: "1.9.5", latest: "2.0.0" };
  assert.equal(await worker({ ...opts, statuses: [{ stage: "idle", installed: "2.0.0" }] }).ask("UPDATE_INFO"), null);
  const old = await worker({ ...opts, statuses: [{ stage: "idle", installed: "1.9.6" }] }).ask("UPDATE_INFO");
  assert.equal(old.current, "1.9.6");
});

test("updating the app from a store copy finishes without reloading the extension", async () => {
  const w = worker({ scheme: "moz-extension", app: "1.9.5", statuses: [
    { stage: "downloading", pct: 50, installed: "1.9.5" },
    null,
    { stage: "idle", pct: 0, installed: "2.0.0" },     // the new app: same version as the extension
  ] });
  await w.run();
  assert.equal(w.seen.reloads, 0);
  assert.equal(w.seen.stages.at(-1), "done");
});

test("reloads once the new files are in, also across a helper restart", async () => {
  const w = worker({ statuses: [
    { stage: "downloading", pct: 40, installed: "2.0.0" },
    { stage: "restarting", pct: 96, installed: "2.0.1" },
    null,                                              // nobody answers for a moment
    { stage: "idle", pct: 0, installed: "2.0.1" },     // the new helper
  ] });
  await w.run();
  assert.equal(w.seen.reloads, 1);
  assert.deepEqual(w.seen.stages, ["downloading", "downloading", "restarting", "restarting", "done"]);
});

test("a rolled-back, blocked or unsupported update says so and does not reload", async () => {
  for (const [opts, expected] of [
    [{ statuses: [null, { stage: "idle", pct: 0, installed: "2.0.0" }] }, "failed"],
    [{ statuses: [{ stage: "error", error: "blocked", installed: "2.0.0" }] }, "blocked"],
    [{ update: null }, "unsupported"],
    [{ update: { success: false, error: "unsupported" } }, "unsupported"],
  ]) {
    const w = worker(opts);
    await w.run();
    assert.equal(w.seen.reloads, 0);
    assert.equal(w.seen.stages.at(-1), expected);
  }
});

test("every update text exists in all six languages", () => {
  const src = read("content/i18n.js");
  for (const key of ["updAppTitle", "updAppSub", "updPageSub", "updRunning", "updRestart", "updDone", "updFailed", "updBlocked", "updNotReady", "updCopyCmd", "updHow"]) {
    assert.equal(src.split(`${key}: `).length - 1, 5, key);   // [en, tr] + es, it, fr, de
  }
});

const settle = () => new Promise((r) => setTimeout(r, 20));

test("a Klip press sends only the site name, the result and the mode, never the link", async () => {
  const w = worker();
  w.send({ action: "STAT", result: "ok", mode: "web" }, { tab: { url: "https://www.tiktok.com/@someone/video/7685766760280165640?lang=tr" } });
  w.send({ action: "STAT", result: "Error: https://x.com/a b", mode: "app" }, { tab: { url: "https://mobile.twitter.com/a/status/1" } });
  w.send({ action: "STAT", result: "timeout", mode: "app" }, { tab: { url: "https://secret-intranet.example.org/page" } });
  await settle();
  assert.equal(w.seen.stats.length, 3);
  const [a, b, c] = w.seen.stats;
  assert.deepEqual(Object.keys(a).sort(), ["api_key", "distinct_id", "event", "properties"]);
  assert.equal(a.event, "klip");
  assert.equal(a.distinct_id, "0f0e-random");
  assert.deepEqual({ ...a.properties }, { site: "tiktok", result: "ok", mode: "web", version: "2.0.0", store: false, $process_person_profile: false, $geoip_disable: true });
  assert.equal(b.properties.site, "x");
  assert.equal(b.properties.result, "other");   // free text is never sent
  assert.equal(c.properties.site, "other");
  const all = JSON.stringify(w.seen.stats);
  for (const bit of ["7685766760280165640", "someone", "secret-intranet", "status/1"]) assert.ok(!all.includes(bit), bit);
});

test("known helper and localized errors map to short codes instead of 'other'", async () => {
  const w = worker();
  const tab = { tab: { url: "https://www.tiktok.com/@someone/video/123456" } };
  const cases = [
    ["Video veya ses indirilemedi.", "download-failed"],
    ["İptal edildi", "cancelled"],
    ["⚠️ Bu videoda ses yok.", "no-sound"],
    ["KLIPS şu anda Sistem Tepsisinden kapatıldı (duraklatıldı). Açmak için sağ alttaki simgeye bir kez tıklayın.", "helper-paused"],
    ["No se pudo copiar este vídeo. Reprodúcelo, recarga la página e inténtalo de nuevo.", "not-copied"],
    ["Der Beitrag konnte nicht kopiert werden. Klick auf die Seite und versuch es noch einmal.", "post-failed"],
    ["ERROR: Unsupported URL: https://secret.example/private-clip", "unsupported"],
    ["Invalid URL", "invalid-url"],
  ];
  for (const [raw] of cases) w.send({ action: "STAT", result: raw, mode: "app" }, tab);
  await settle();
  assert.deepEqual(w.seen.stats.map((e) => e.properties.result), cases.map(([, expected]) => expected));
  assert.ok(!JSON.stringify(w.seen.stats).includes("secret.example"));
});

test("usage counts stay off when turned off, and Firefox never sends them", async () => {
  const off = worker({ store: { klipsStats: false } });
  off.send({ action: "STAT", result: "ok", mode: "app" }, { tab: { url: "https://www.youtube.com/watch?v=a" } });
  const ff = worker({ scheme: "moz-extension" });
  ff.send({ action: "STAT", result: "ok", mode: "app" }, { tab: { url: "https://www.youtube.com/watch?v=a" } });
  await settle();
  assert.equal(off.seen.stats.length, 0);
  assert.equal(ff.seen.stats.length, 0);
});

test("the usage-stats switch has its text in all six languages", () => {
  const src = read("content/i18n.js");
  for (const key of ["alreadyCopied", "sStats", "sStatsDesc", "sStatsOn", "sStatsOff"]) assert.equal(src.split(`${key}: `).length - 1, 5, key);
});

test("a store copy: the button also asks the browser for the new extension and reloads into it", async () => {
  const w = worker({ isStore: true, app: "1.9.5", statuses: [{ stage: "idle", pct: 0, installed: "2.0.1" }] });
  await w.run();
  assert.equal(w.seen.checks, 1);
  assert.equal(w.seen.reloads, 0);            // the store has nothing new yet
  await w.seen.available({ version: "2.0.1" });
  assert.equal(w.seen.reloads, 1);
});

test("a store copy: without a press nothing is reloaded, and the browser is asked once an hour", async () => {
  const w = worker({ isStore: true, app: "2.0.1" });
  await w.ask("CHECK_STORE"); await settle();
  await w.ask("CHECK_STORE"); await settle();
  assert.equal(w.seen.checks, 1);
  await w.seen.available({ version: "2.0.1" });
  assert.equal(w.seen.reloads, 0);
  const folder = worker();
  await folder.ask("CHECK_STORE"); await settle();
  assert.equal(folder.seen.checks, 0);
});
