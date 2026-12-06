// CI only: the real extension in a real Chrome (npm i --no-save puppeteer).
//  - right-click menu: the language list changes the language
//  - "Turn KLIPS off", then off/on (or Reload) on the browser's extensions page brings KLIPS back,
//    on tabs that are already open too; a browser restart keeps it off
//  - trim window: start and end can be typed
//  - Instagram: pointing at a (covered) photo shows a button that downloads its largest version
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

// 60 s of silence: enough of a "video" for the trim window
const wav = Buffer.alloc(44 + 8000 * 60, 128);
wav.write("RIFF", 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28);
wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write("data", 36); wav.writeUInt32LE(wav.length - 44, 40);

async function testTrim(browser) {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on("request", (r) => r.url().endsWith("/v.wav") ? r.respond({ contentType: "audio/wav", body: wav })
    : r.url().startsWith("https://bsky.app/") ? r.respond({ contentType: "text/html", body: '<body style="margin:0"><main><div style="width:640px;height:360px"><video muted src="/v.wav" style="width:640px;height:360px"></video></div></main><script>window.keys=[];addEventListener("keydown",e=>keys.push(e.key))</script></body>' })
    : r.continue());
  await page.goto("https://bsky.app/profile/a/post/b");
  await shown(page, BTN);
  await page.waitForFunction(() => document.querySelector("video").duration > 59);
  await page.click(BTN, { button: "right" });
  await shown(page, MENU);
  await menuButton(page, ".clip-qp-item");
  await shown(page, ".clip-trim-card");
  const type = async (which, text) => {
    await page.click(`[data-t="${which}"]`);
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
    await sleep(150);
  };
  const times = () => page.$$eval(".clip-trim-time", (n) => n.map((x) => x.value));
  await type("s", "0:12.5"); await type("e", "20");
  assert.deepEqual(await times(), ["0:12.5", "0:20.0"]);
  await type("s", "nonsense");
  assert.deepEqual(await times(), ["0:12.5", "0:20.0"]);
  await page.screenshot({ path: path.join(shots, "trim.png") });
  await type("s", "30");        // past the end: the 7.5 s part moves
  assert.deepEqual(await times(), ["0:30.0", "0:37.5"]);
  await type("e", "99:00");
  assert.deepEqual(await times(), ["0:30.0", "1:00.0"]);
  assert.ok(await page.$(".clip-trim-card"), "still open");
  await page.keyboard.press("Escape");
  await shown(page, ".clip-trim-card", false);
  await page.close();
  console.log("ok: typed trim times");
}

async function testPhoto(browser) {
  const page = await browser.newPage();
  const cdn = "https://scontent.cdninstagram.com/v/";
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080"><rect width="1080" height="1080" fill="teal"/></svg>';
  await page.setRequestInterception(true);
  page.on("request", (r) => r.url().startsWith(cdn) ? r.respond({ contentType: "image/svg+xml", body: svg })
    : r.url().startsWith("https://www.instagram.com/") ? r.respond({ contentType: "text/html", body: `<body style="margin:0"><article style="position:relative"><div style="position:relative;width:468px;height:468px;overflow:hidden"><img style="position:absolute;left:468px;width:468px;height:468px" src="${cdn}next.jpg"><div><img style="width:468px;height:468px" src="${cdn}s.jpg?stp=dst-jpg_e35" srcset="${cdn}s.jpg?stp=dst-jpg_e35 640w, ${cdn}big.heic?stp=dst-jpg_e35_p1080 1080w"></div><div style="position:absolute;inset:0"></div></div><div style="position:absolute;left:468px;top:0;width:300px;height:468px">caption (the album's next photo is cut off under it)</div></article><a href="/p/x/"><img style="width:300px;height:300px" src="${cdn}grid.jpg"></a></body>` })
    : r.continue());
  await page.goto("https://www.instagram.com/someone/");
  await sleep(1000);
  await page.mouse.move(200, 200); await page.mouse.move(210, 210);
  await shown(page, ".clip-photo-btn");
  await page.screenshot({ path: path.join(shots, "photo.png") });
  const target = await browser.waitForTarget((t) => t.type() === "service_worker" && t.url().includes("background"));
  const worker = await target.worker();
  const b = await (await page.$(".clip-photo-btn")).boundingBox();
  await page.mouse.move(b.x + 19, b.y + 19, { steps: 12 });
  await sleep(300);
  await page.mouse.click(b.x + 19, b.y + 19);
  await sleep(1500);
  const got = await worker.evaluate(() => chrome.downloads.search({}));
  assert.equal(got.length, 1, "one download");
  assert.match(got[0].url, /big\.heic\?stp=dst-jpg_e35_p1080$/);
  await page.mouse.move(700, 100, { steps: 5 });
  await shown(page, ".clip-photo-btn", false);
  await page.mouse.move(100, 600, { steps: 5 });   // a preview in the profile grid
  await sleep(500);
  assert.equal(await page.$(".clip-photo-btn"), null);
  await page.close();
  console.log("ok: photo download");
}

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

  await testTrim(browser);
  await testPhoto(browser);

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