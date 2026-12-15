// CI only (Windows): the popup's Update button in a real Chrome next to a real, older KLIPS.
//   node tools/popup_update_e2e.mjs <KLIPS folder of an older release> [store build]
// Without a store build Chrome loads the folder's own extension, like a copy from the installer.
import puppeteer from "puppeteer";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execSync } from "node:child_process";
import assert from "node:assert/strict";

if (!process.env.CI) throw new Error("CI only: this takes KLIPS's port");
const app = path.resolve(process.argv[2]);
const store = process.argv[3] && path.resolve(process.argv[3]);
const ext = store || path.join(app, "extension");
const shots = path.resolve("popup-shots");
const label = store ? "store" : "folder";
fs.mkdirSync(shots, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = async (p) => { try { return await (await fetch("http://127.0.0.1:48123" + p, { signal: AbortSignal.timeout(3000) })).json(); } catch (_) { return null; } };
const until = async (what, f, s) => { const end = Date.now() + s * 1000; while (Date.now() < end) { const v = await f(); if (v) return v; await sleep(500); } throw new Error("timed out: " + what); };
const version = (d) => JSON.parse(fs.readFileSync(path.join(d, "manifest.json"), "utf8")).version;

spawn(path.join(app, "KLIPSHelper.exe"), { cwd: app, detached: true, stdio: "ignore" }).unref();
const browserArgs = [`--load-extension=${ext}`, `--disable-extensions-except=${ext}`, "--no-sandbox", "--host-resolver-rules=MAP eu.i.posthog.com 127.0.0.1:9"];
let browser;
try {
  const first = await until("helper", () => get("/health"), 90);
  const before = version(path.join(app, "extension"));
  console.log(label, "| extension", version(ext), "| app files", before, "| app says", first.version);
  browser = await puppeteer.launch({ headless: false, userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), "klips-pop-")), ignoreDefaultArgs: ["--disable-extensions"], args: browserArgs });
  const worker = await browser.waitForTarget((t) => t.type() === "service_worker" && t.url().endsWith("/background/background.js"), { timeout: 30000 });
  const id = new URL(worker.url()).host;
  // as on a real computer: loading a folder needs developer mode
  const admin = await browser.newPage();
  await admin.goto("chrome://extensions");
  if (!store) await admin.evaluate(() => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));
  const card = () => admin.evaluate(async (x) => { const e = (await chrome.developerPrivate.getExtensionsInfo()).find((i) => i.id === x); return e ? { state: e.state, version: e.version, why: e.disableReasons, errors: (e.manifestErrors || []).length } : null; }, id);
  console.log(label, "| browser", await browser.version(), "| card", JSON.stringify(await card()));
  const open = async () => { const p = await browser.newPage(); await p.setViewport({ width: 400, height: 640 }); await p.goto(`chrome-extension://${id}/popup/popup.html`); await sleep(4000); return p; };
  const banner = (p) => p.evaluate(() => ({ shown: !document.getElementById("update-banner").hidden, title: document.getElementById("upd-title").textContent, sub: document.getElementById("upd-sub").textContent, button: document.getElementById("upd-btn").hidden ? null : document.getElementById("upd-btn").textContent }));
  let page = await open();
  console.log(label, "| id", id, "|", JSON.stringify(await banner(page)));
  await page.screenshot({ path: path.join(shots, `${label}-1-offer.png`) });
  assert.ok((await banner(page)).shown, "the popup offers the update");
  await page.click("#upd-btn");
  const began = Date.now();
  let last = "", end = null;
  while (Date.now() - began < 420000) {
    const s = await get("/update_status");
    let b = null;
    try { b = await banner(page); } catch (_) { b = "popup closed"; }
    const line = JSON.stringify([s, b && b.sub || b, b && b.button]);
    if (line !== last) console.log(`  ${((Date.now() - began) / 1000).toFixed(0)} s`, last = line);
    if (b && b.button) { end = "popup error: " + b.sub; break; }
    if (b === "popup closed" || (store && b && /Done|done|is updated/.test(b.sub))) { end = "done"; break; }
    await sleep(700);
  }
  try { await page.screenshot({ path: path.join(shots, `${label}-2-end.png`) }); } catch (_) {}
  console.log(label, "| ended:", end, "| app files", version(path.join(app, "extension")), "| app says", (await get("/health") || {}).version);
  assert.equal(end, "done");
  assert.notEqual(version(path.join(app, "extension")), before);
  await sleep(5000);
  console.log(label, "| card after:", JSON.stringify(await card()));
  page = await open();
  const after = await banner(page);
  console.log(label, "| popup again:", JSON.stringify(after), "| running extension", await page.evaluate(() => chrome.runtime.getManifest().version));
  await page.screenshot({ path: path.join(shots, `${label}-3-after.png`) });
  assert.equal(after.shown, false, "no second offer");
  console.log("ok:", label);
} finally {
  const log = path.join(app, "klips_helper.log");
  if (fs.existsSync(log)) console.log("--- log\n" + fs.readFileSync(log, "utf8").slice(-3000));
  if (browser) await browser.close().catch(() => {});
  try { execSync("taskkill /F /T /IM KLIPSHelper.exe", { stdio: "ignore" }); } catch (_) {}
}