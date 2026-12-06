// CI only: the real extension in a real Chrome (npm i --no-save puppeteer).
//  - right-click menu: the language list changes the language
//  - "Turn KLIPS off", then off/on (or Reload) on the browser's extensions page brings KLIPS back,
//    on tabs that are already open too; a browser restart keeps it off
import puppeteer from "puppeteer";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import assert from "node:assert/strict";

const ext = path.resolve(process.argv[2] || ".");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "klips-e2e-"));
const shots = path.resolve("e2e-shots");
fs.mkdirSync(shots, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BTN = ".clip-generic-wrapper";
const MENU = ".clip-quality-popover";

const launch = () => puppeteer.launch({
  headless: false, userDataDir: profile, defaultViewport: { width: 1000, height: 700 },
  ignoreDefaultArgs: ["--disable-extensions"],
  args: [`--load-extension=${ext}`, `--disable-extensions-except=${ext}`, "--no-sandbox"],
});

async function openSite(browser) {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on("request", (r) => r.url().startsWith("https://bsky.app/")
    ? r.respond({ contentType: "text/html", body: '<body style="margin:0;background:#334"><main><div style="width:640px;height:360px"><video style="width:640px;height:360px;background:#000"></video></div></main></body>' })
    : r.continue());
  await page.goto("https://bsky.app/profile/a/post/b");
  return page;
}
const shown = (page, sel, visible = true) => page.waitForFunction((s, v) => !!document.querySelector(s) === v, { timeout: 12000 }, sel, visible);
const menuButton = (page, sel) => page.click(`${MENU} ${sel}`);
async function turnOff(page) {
  await page.bringToFront();
  await page.click(BTN, { button: "right" });
  await shown(page, MENU);
  assert.equal(await page.$$eval(MENU, (m) => m.length), 1, "one menu");
  await menuButton(page, ".clip-qp-off");
  await shown(page, BTN, false);
}

let browser = await launch();
try {
  let page = await openSite(browser);
  await shown(page, BTN);
  const admin = await browser.newPage();
  await admin.goto("chrome://extensions");
  const id = await admin.evaluate(async () => (await chrome.developerPrivate.getExtensionsInfo()).find((e) => e.name.includes("KLIPS")).id);
  await admin.evaluate(() => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));   // Reload needs it
  const setEnabled = (enabled) => admin.evaluate((extensionId, enabled) => chrome.management.setEnabled(extensionId, enabled), id, enabled);

  // language
  await page.bringToFront();
  await page.click(BTN, { button: "right" });
  await shown(page, MENU);
  await menuButton(page, ".clip-qp-lang");
  await page.screenshot({ path: path.join(shots, "menu-language.png") });
  const box = await page.$eval(MENU, (m) => { const r = m.getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; });
  assert.ok(box[0] >= 0 && box[1] <= box[2], `menu is on the screen: ${box}`);
  await page.evaluate((s) => [...document.querySelectorAll(`${s} button`)].find((b) => b.textContent === "Deutsch").click(), MENU);
  await sleep(800);
  await page.click(BTN, { button: "right" });
  await shown(page, MENU);
  assert.match(await page.$eval(`${MENU} .clip-qp-off`, (b) => b.textContent), /KLIPS ausschalten/);
  await page.keyboard.press("Escape");
  await page.mouse.click(900, 650);
  console.log("ok: language menu");

  // off/on on the extensions page
  await turnOff(page);
  await sleep(3000);
  assert.equal(await page.$(BTN), null, "stays off");
  await setEnabled(false); await sleep(1000); await setEnabled(true);
  await shown(page, BTN);
  console.log("ok: off/on on the extensions page");

  // the Reload button there
  await turnOff(page);
  await admin.evaluate((x) => chrome.developerPrivate.reload(x, { failQuietly: true }), id);
  await shown(page, BTN);
  console.log("ok: Reload on the extensions page");

  // a browser restart keeps it off
  await turnOff(page);
  await sleep(1000);
  await browser.close();
  browser = await launch();
  await sleep(4000);
  page = await openSite(browser);
  await sleep(4000);
  assert.equal(await page.$(BTN), null, "still off after a browser restart");
  console.log("ok: a browser restart keeps it off");
} catch (e) {
  for (const [i, p] of (await browser.pages()).entries()) await p.screenshot({ path: path.join(shots, `fail-${i}.png`) }).catch(() => {});
  throw e;
} finally {
  await browser.close();
}