// CI only: the real extension in a real Chrome (npm i --no-save puppeteer).
//  - right-click menu: the language list changes the language
//  - "Turn KLIPS off", then off/on (or Reload) on the browser's extensions page brings KLIPS back,
//    on tabs that are already open too; a browser restart keeps it off
//  - trim window: start and end can be typed
//  - YouTube live streams, and TikTok's feed that loads the next videos ahead
//  - photos on Instagram, X, Reddit and LinkedIn are copied as pictures; albums: what is on screen
import puppeteer from "puppeteer";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

const ext = path.resolve(process.argv[2] || ".");
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "klips-e2e-"));
const shots = path.resolve("e2e-shots");
fs.mkdirSync(shots, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const IS_STORE = /IS_STORE = true/.test(fs.readFileSync(path.join(ext, "content/helper-auth.js"), "utf8"));
const BTN = ".clip-generic-wrapper";
const MENU = ".clip-quality-popover";

const launch = () => puppeteer.launch({
  headless: false, userDataDir: profile, defaultViewport: { width: 1000, height: 700 },
  ignoreDefaultArgs: ["--disable-extensions"],
  args: [`--load-extension=${ext}`, `--disable-extensions-except=${ext}`, "--no-sandbox", "--ignore-certificate-errors",
    "--host-resolver-rules=" + ["www.instagram.com", "x.com", "www.reddit.com", "www.linkedin.com", "scontent.cdninstagram.com", "pbs.twimg.com", "preview.redd.it", "media.licdn.com"].map((h) => `MAP ${h} 127.0.0.1:8443`)
      // test presses must not reach the real usage counts
      .concat("MAP eu.i.posthog.com 127.0.0.1:9").join(",")],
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

// Stand-ins for the sites' picture servers and for the desktop service (what was it asked for?)
const color = { one: [200, 30, 30], two: [30, 160, 60], three: [40, 60, 200] };
function png(size, rgb) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(zlib.crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array(size).fill(Buffer.from(rgb)))]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(Buffer.concat(Array(size).fill(row)))), chunk("IEND", Buffer.alloc(0))]);
}
const IMG = (host, name, size = 400) => `https://${host}/${name}.png?size=${size}`;
const like = (label) => `<div><div role="button"><svg aria-label="${label}" width="24" height="24"></svg></div></div>`;
const slide = (x, inner) => `<li style="position:absolute;left:0;transform:translateX(${x}px);width:468px;height:468px;list-style:none">${inner}</li>`;
const ig = (name) => `<div><img style="width:468px;height:468px" src="${IMG("scontent.cdninstagram.com", "dms/" + name)}" srcset="${IMG("scontent.cdninstagram.com", "dms/" + name)} 640w, ${IMG("scontent.cdninstagram.com", "dms/" + name, 900)} 1080w"><div style="position:absolute;inset:0"></div></div>`;
const PAGES = {
  // a post window as on instagram.com: an album of photo, video, photo; the next slides are cut off
  "www.instagram.com": `<article style="display:flex"><div style="position:relative;width:468px;height:468px;overflow:hidden"><ul id="u" style="margin:0;padding:0">${slide(0, ig("one"))}${slide(468, '<video style="width:468px;height:468px;background:#000"></video>')}${slide(936, ig("three"))}</ul></div>
    <div style="width:300px"><ul><li>caption and comments</li></ul><section style="display:flex;align-items:flex-start;height:54px">${like("Beğen")}${like("Yorum Yap")}${like("Yeniden paylaş")}${like("Paylaş")}<div style="margin-left:auto"><svg aria-label="Kaydet" width="24" height="24"></svg></div></section></div></article>
    <a href="/p/OTHERPOST12/"><img style="width:300px;height:300px" src="${IMG("scontent.cdninstagram.com", "dms/two")}"></a>`,
  "x.com": `<article data-testid="tweet"><a href="/a/status/1234567890123456789"><time>1h</time></a><div style="display:flex;gap:4px">${["one", "two"].map((n, i) => `<a role="link" href="/a/status/1/photo/${i + 1}"><div data-testid="tweetPhoto"><img style="width:250px;height:250px" src="https://pbs.twimg.com/media/${n}.png?format=png&name=small"></div></a>`).join("")}</div>
    <div role="group" style="display:flex;gap:20px;margin-top:20px"><div><button data-testid="like">like</button></div><div><button data-testid="bookmark">save</button></div></div></article>
    <article id="clip"><a href="/a/status/2234567890123456789"><time>1h</time></a><div class="hdr" style="display:flex;gap:6px"><button aria-label="Grok actions">g</button><button aria-label="More">…</button></div><div style="position:relative;width:300px;height:200px"><img style="position:absolute;width:300px;height:200px" src="https://pbs.twimg.com/media/three.png?format=png&name=small"><video style="position:absolute;width:300px;height:200px"></video></div><div role="group" style="display:flex;gap:20px"><div><button data-testid="like">like</button></div><div><button data-testid="bookmark">save</button></div></div></article>
    <article id="mix"><a href="/a/status/3234567890123456789"><time>1h</time></a><div style="display:flex;gap:4px"><img style="width:250px;height:200px" src="https://pbs.twimg.com/media/one.png?format=png&name=small"><video style="width:250px;height:200px;background:#000"></video></div><div role="group" style="display:flex;gap:20px"><div><button data-testid="like">like</button></div><div><button data-testid="bookmark">save</button></div></div></article>`,
  "www.reddit.com": `<shreddit-post style="display:block" permalink="/r/a/comments/b/"><div style="position:relative;width:500px;height:400px;overflow:hidden"><img style="position:absolute;width:500px;height:400px" src="${IMG("preview.redd.it", "one")}"><img style="position:absolute;left:500px;width:500px;height:400px" src="${IMG("preview.redd.it", "two")}"></div><div style="display:flex"><button>1</button><button>2</button><button aria-label="Share">Share</button></div></shreddit-post>`,
  "www.linkedin.com": `<div data-urn="urn:li:activity:1"><img style="width:48px;height:48px" src="${IMG("media.licdn.com", "dms/image/v2/a/profile-displayphoto")}"><img style="width:500px;height:400px;display:block" src="${IMG("media.licdn.com", "dms/image/v2/a/feedshare-shrink/three")}"><div style="display:flex"><button aria-label="Like">Like</button><button aria-label="Comment">Comment</button><button aria-label="Send">Send</button></div></div>`,
};
const asked = [];
let clipToken, slowClip = 4000, slowSince = 0, slowAll = 0;
const COPIED = '{"success":true,"clipboardCopied":true,"filename":"a.mp4","filePath":"/a.mp4","videoUrl":"http://127.0.0.1:48123/video/a.mp4"}';
function startServers() {
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=test", "-keyout", "/tmp/k.pem", "-out", "/tmp/c.pem"], { stdio: "ignore" });
  https.createServer({ key: fs.readFileSync("/tmp/k.pem"), cert: fs.readFileSync("/tmp/c.pem") }, (req, res) => {
    const u = new URL(req.url, "https://" + req.headers.host);
    const pic = /(one|two|three|profile-displayphoto)\.png$/.exec(u.pathname);
    if (pic) {
      const size = u.searchParams.get("name") === "orig" ? 900 : +u.searchParams.get("size") || 400;
      res.writeHead(200, { "Content-Type": "image/png" }); res.end(png(size, color[pic[1]] || [0, 0, 0])); return;
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><body style="margin:0">${PAGES[req.headers.host.split(":")[0]] || ""}</body>`);
  }).listen(8443, "127.0.0.1").unref();
  http.createServer((req, res) => {
    asked.push(decodeURIComponent(req.url));
    res.writeHead(200, { "Content-Type": "application/json" });
    if (req.url === "/token") { assert.match(req.headers.origin || "", /^chrome-extension:\/\/[a-p]{32}$/); res.end('{"token":"from-post"}'); return; }
    if (req.url.startsWith("/clip")) clipToken = req.headers["x-klips-token"];
    if (req.url.startsWith("/progress")) { res.end(`{"pct":${slowSince ? Math.min(95, Math.round((Date.now() - slowSince) / 800)) : 30}}`); return; }
    if (req.url.startsWith("/result")) { res.end(`{"known":true,"result":${Date.now() - slowSince > slowClip ? COPIED : null}}`); return; }
    const slow = req.url.startsWith("/clip") && decodeURIComponent(req.url).includes("/status/2234567890123456789") ? slowClip : req.url.startsWith("/clip") ? slowAll : 0;
    setTimeout(() => res.end(req.url.startsWith("/health") ? '{"service":"KLIPS Helper","active":true,"version":"0.0.1"}' : slow > 4000 ? COPIED : '{"success":false,"error":"test"}'), slow);
  }).listen(48123, "127.0.0.1").unref();
}

async function testPhotos(browser) {
  const open = async (host) => {
    await browser.defaultBrowserContext().overridePermissions(`https://${host}`, ["clipboard-read", "clipboard-write", "clipboard-sanitized-write"]);
    const page = await browser.newPage();
    page.on("console", (m) => { if (/KLIPS/.test(m.text()) && m.type() !== "log") console.log(`  [${host}]`, m.text()); });
    page.on("pageerror", (e) => console.log(`  [${host}] page error`, e.message));
    await page.goto(`https://${host}/`);
    return page;
  };
  /** What a paste would give: size and colour of the picture on the clipboard. */
  const pasted = (page) => page.evaluate(async () => {
    const items = await navigator.clipboard.read();
    const bmp = await createImageBitmap(await items[0].getType("image/png"));
    const c = document.createElement("canvas"); c.width = c.height = 1;
    const x = c.getContext("2d"); x.drawImage(bmp, 0, 0);
    return { size: bmp.width, rgb: [...x.getImageData(0, 0, 1, 1).data].slice(0, 3) };
  });
  const copied = async (page) => { await page.waitForFunction(() => /Ctrl\+V/.test((document.querySelector(".clip-island-msg") || {}).textContent || ""), { timeout: 8000 }); await sleep(150); };
  const closeMessage = (page) => page.evaluate(() => document.querySelectorAll(".clip-portal-capsule").forEach((n) => n.remove()));

  // Instagram: photo → video → photo in one album
  let page = await open("www.instagram.com");
  const B = ".clip-reels-action-wrapper";
  await shown(page, B);
  await sleep(1500);
  const off = await page.evaluate(() => { const y = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.top + r.height / 2; }; return y(".clip-action-circle") - y("section svg"); });
  assert.ok(Math.abs(off) < 1, `the button is on the line of Instagram's icons: ${off} px off`);
  await page.evaluate(() => {
    document.querySelector("video")["__reactFiber$x"] = { memoizedProps: { hdSrc: "https://scontent.cdninstagram.com/second_item.mp4" }, return: { memoizedProps: { sidecarIndex: 1 }, return: null } };
  });
  const go = (n) => page.evaluate((n) => { document.getElementById("u").style.transform = `translateX(${-468 * n}px)`; }, n);
  await shown(page, `section > ${B}.clip-photo`);
  assert.equal(await page.$$eval(B, (n) => n.length), 1, "one button");
  await page.screenshot({ path: path.join(shots, "photo-instagram.png") });
  await page.click(B);
  await copied(page);
  assert.deepEqual(await pasted(page), { size: 900, rgb: color.one });
  await closeMessage(page);
  await page.click(B, { button: "right" });
  await shown(page, MENU);
  await page.screenshot({ path: path.join(shots, "photo-menu.png") });
  await page.keyboard.press("Escape");
  await go(1);
  await shown(page, `${B}.clip-photo`, false);
  await sleep(900);   // a second press within 0.8 s counts as a double click
  await page.click(B);
  await sleep(1500);
  assert.ok(asked.some((u) => u.startsWith("/clip") && u.includes("second_item.mp4")), `the album's own video: ${asked.filter((u) => u.startsWith("/clip"))}`);
  await sleep(1000);
  await go(2);
  await closeMessage(page);
  await page.click(B);          // at once: the click counts what is on screen, not the last look around
  await copied(page);
  assert.deepEqual(await pasted(page), { size: 900, rgb: color.three });
  await page.close();
  console.log("ok: Instagram album");

  // X: two photos side by side → which one?
  page = await open("x.com");
  await shown(page, ".clip-x-action-wrapper.clip-photo");
  await shown(page, "#clip .clip-x-action-wrapper");
  const kinds = (sel) => page.$$eval(`${sel} .clip-x-action-wrapper`, (n) => n.map((b) => b.classList.contains("clip-photo") ? "photo" : "video"));
  assert.deepEqual(await kinds("[data-testid=tweet]"), ["photo"]);
  assert.deepEqual(await kinds("#clip"), ["video"], "a video's cover is no photo");
  assert.deepEqual((await kinds("#mix")).sort(), ["photo", "video"]);
  assert.ok(await page.$eval("#clip .clip-x-action-wrapper", (b) => b.parentElement.classList.contains("hdr") && b.nextElementSibling.getAttribute("aria-label") === "Grok actions"), "with Grok, the icon sits left of it in the header");
  assert.ok(await page.$eval("#mix .clip-x-action-wrapper", (b) => b.parentElement.getAttribute("role") === "group"), "without Grok, it goes into the action bar");
  // the button fills to the real percentage without changing size, and is itself again afterwards
  const pill = "#clip .clip-x-action-circle";
  const look = () => page.$eval(pill, (n) => [n.offsetWidth, n.offsetHeight, n.textContent.trim()]);
  const before = await look();
  await page.click("#clip .clip-x-action-wrapper");
  await shown(page, `${pill} .klips-fill[data-pct="30"]`);
  await sleep(900);
  assert.deepEqual((await look()).slice(0, 2), before.slice(0, 2));
  await page.screenshot({ path: path.join(shots, "fill-x.png"), clip: { x: 0, y: 0, width: 520, height: 600 } });
  await shown(page, ".klips-fill", false);
  assert.deepEqual(await look(), before);
  await closeMessage(page);
  // scrolled away and back: X built the post anew, the working button is in it again
  await page.click("#clip .clip-x-action-wrapper");
  await shown(page, "#clip .klips-fill");
  await page.$eval("#clip", (n) => { n.querySelectorAll(".clip-x-action-wrapper").forEach((b) => b.remove()); n.outerHTML = n.outerHTML; });
  await shown(page, "#clip .klips-fill");
  await shown(page, ".klips-fill", false);
  await shown(page, "#clip .clip-x-action-wrapper");
  assert.deepEqual(await look(), before);
  await closeMessage(page);
  await page.click("#mix .clip-x-action-wrapper:not(.clip-photo)");
  await sleep(1200);
  assert.ok(asked.some((u) => u.startsWith("/clip") && u.includes("/status/3234567890123456789/video/2")), `second item: ${asked.filter((u) => u.startsWith("/clip"))}`);
  await closeMessage(page);
  await page.click(".clip-x-action-wrapper");
  await shown(page, ".clip-photo-picker");
  await sleep(500);
  await page.screenshot({ path: path.join(shots, "photo-x.png") });
  await page.click(".clip-photo-grid button:nth-child(2)");
  await copied(page);
  assert.deepEqual(await pasted(page), { size: 900, rgb: color.two });
  await page.close();
  if (IS_STORE) assert.equal(clipToken, "from-post", "the store copy asks the helper for its token");
  console.log("ok: X photos");

  // Reddit gallery (second picture cut off) and LinkedIn
  for (const [host, rgb] of [["www.reddit.com", color.one], ["www.linkedin.com", color.three]]) {
    page = await open(host);
    await shown(page, ".clip-inline-action.clip-photo");
    await page.screenshot({ path: path.join(shots, `photo-${host}.png`) });
    await page.click(".clip-inline-action");
    await copied(page);
    assert.deepEqual(await pasted(page), { size: 400, rgb });
    await page.close();
    console.log(`ok: ${host} photo`);
  }
}

/** A clip that takes longer than a minute but moves on is not given up, and one whose worker the
 *  browser stops half-way still arrives. */
async function testSlowClip(browser, ms, stopWorker) {
  slowClip = ms;
  const page = await browser.newPage();
  page.on("console", (m) => { if (/KLIPS/.test(m.text())) console.log("  [slow]", m.text()); });
  await page.goto("https://x.com/");
  await shown(page, "#clip .clip-x-action-wrapper");
  const before = asked.length, began = Date.now();
  slowSince = began;  // time the click, excluding page setup on slow machines
  await page.click("#clip .clip-x-action-wrapper");
  if (stopWorker) {
    await sleep(3000);
    const target = await browser.waitForTarget((x) => x.type() === "service_worker" && x.url().endsWith("/background/background.js"));
    await (await target.worker()).close();
  }
  const state = () => page.evaluate(() => [!!document.querySelector(".klips-fill:not([data-done])"), !!document.querySelector(".klips-fill[data-done]"), [...document.querySelectorAll(".clip-portal-capsule")].map((n) => n.textContent.trim().replace(/\s+/g, " ")).join(" | ")]);
  let last = "", s;
  while (Date.now() - began < 90000) {
    s = await state();
    if (JSON.stringify(s) !== last) console.log("  slow clip", ((Date.now() - began) / 1000).toFixed(1), "s:", last = JSON.stringify(s));
    if (!s[0]) break;
    await sleep(300);
  }
  await page.screenshot({ path: path.join(shots, "slow-clip.png") });
  assert.equal(asked.slice(before).filter((u) => u.startsWith("/clip")).length, 1, "asked once");
  assert.ok(Date.now() - began > ms - 1500 && s[1] && /Ctrl\+V/.test(s[2]), `a clip that takes ${ms / 1000} s is copied: ${JSON.stringify(s)}`);
  slowClip = 4000;
  slowSince = 0;
  await page.close();
  console.log("ok: slow clip" + (stopWorker ? ", worker stopped" : ""));
}

// YouTube's page after a visit to Shorts: an empty player comes first
const YOUTUBE = '<body style="margin:0"><ytd-shorts hidden><video></video></ytd-shorts><div style="width:200px;height:100px"><video style="width:200px;height:100px"></video></div><ytd-watch-flexy><div id="movie_player"><video muted src="/v.wav" style="width:640px;height:360px"></video></div><ytd-watch-metadata><div id="top-level-buttons-computed" style="display:flex"><like-button-view-model><button>like</button></like-button-view-model></div></ytd-watch-metadata></ytd-watch-flexy>';
async function testYouTubePanel(browser) {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on("request", (r) => r.url().endsWith("/v.wav") ? r.respond({ contentType: "audio/wav", body: wav })
    : r.url().startsWith("https://www.youtube.com/") ? r.respond({ contentType: "text/html", body: YOUTUBE }) : r.continue());
  await page.goto("https://www.youtube.com/watch?v=abcdefghijk");
  await shown(page, ".clip-yt-watch-btn");
  await page.waitForFunction(() => document.querySelector("#movie_player video").duration > 59);
  await page.click(".clip-yt-watch-btn");
  await shown(page, ".clip-yt-flyout-panel #clip-range:not([hidden])");
  // a part further on in the video: a start behind the end takes the end along
  const range = () => page.$$eval("#clip-start-inp, #clip-end-inp", (n) => n.map((x) => x.value).join("-"));
  assert.equal(await range(), "00:00-00:30");
  await page.click("#clip-start-inp");
  await page.keyboard.type("0040");
  await page.click(".clip-flyout-title");
  await page.$eval("#clip-start-inp", (n) => n.blur());
  assert.equal(await range(), "00:40-01:00");
  await page.screenshot({ path: path.join(shots, "youtube-panel.png") });
  // YouTube builds its row of buttons anew while the clip is made: the working button comes back
  slowAll = 6000;
  const before = asked.length;
  await page.click("#clip-flyout-submit");
  await shown(page, ".clip-yt-watch-btn .klips-fill");
  await page.$eval("#top-level-buttons-computed", (n) => { n.innerHTML = "<like-button-view-model><button>like</button></like-button-view-model>"; });
  await shown(page, ".clip-yt-watch-btn .klips-fill");
  await shown(page, ".clip-yt-watch-btn .klips-fill[data-done]");
  await page.screenshot({ path: path.join(shots, "youtube-done.png") });
  const clips = asked.slice(before).filter((u) => u.startsWith("/clip"));
  assert.ok(clips.length === 1 && clips[0].includes("start_time=40&end_time=60"), `one clip, 0:40 to 1:00: ${clips}`);
  // a press on "Drag to web" says how to drag, it opens no folder
  await shown(page, ".clip-portal-drag-btn");
  await page.click(".clip-portal-drag-btn");
  await sleep(500);
  assert.match(await page.$eval(".clip-island-status", (n) => n.textContent), /Ctrl\+V/);
  assert.deepEqual(asked.slice(before).filter((u) => u.startsWith("/open")), []);
  slowAll = 0;
  await page.close();
  console.log("ok: YouTube panel");
}

/** A live stream: the panel opened during the ad before it changes to the last N seconds. */
async function testYouTubeLive(browser) {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  const live = YOUTUBE.replace('<div id="movie_player">', '<div id="movie_player" class="ad-showing"><div class="ytp-time-display"><button class="ytp-live-badge" disabled style="display:none">Live</button></div>');
  page.on("request", (r) => r.url().endsWith("/v.wav") ? r.respond({ contentType: "audio/wav", body: wav })
    : r.url().startsWith("https://www.youtube.com/") ? r.respond({ contentType: "text/html", body: (r.url().includes("aaaaaaaaaaa") ? '<meta itemprop="identifier" content="aaaaaaaaaaa"><meta itemprop="isLiveBroadcast" content="True">' : "") + live }) : r.continue());
  const open = async (id) => {
    await page.goto("https://www.youtube.com/watch?v=" + id);
    await shown(page, ".clip-yt-watch-btn");
    await page.click(".clip-yt-watch-btn");
    await shown(page, ".clip-yt-flyout-panel");
  };
  await open("aaaaaaaaaaa");
  assert.ok(await page.$(".clip-yt-flyout-panel.clip-live"), "the page says what comes after the ad");
  await open("bbbbbbbbbbb");
  assert.equal(await page.$(".clip-yt-flyout-panel.clip-live"), null);
  await page.evaluate(() => {
    document.querySelector("#movie_player").className = "";
    document.querySelector(".ytp-time-display").classList.add("ytp-live");
    document.querySelector(".ytp-live-badge").style.display = "";
  });
  await shown(page, ".clip-yt-flyout-panel.clip-live");
  await page.screenshot({ path: path.join(shots, "youtube-live.png") });
  const before = asked.length;
  await page.click("#clip-flyout-submit");
  await sleep(1500);
  const clips = asked.slice(before).filter((u) => u.startsWith("/clip"));
  assert.ok(clips.length === 1 && clips[0].includes("v=bbbbbbbbbbb") && clips[0].includes("live_seconds=30") && !clips[0].includes("start_time"), `the last 30 s: ${clips}`);
  await page.close();
  console.log("ok: YouTube live");
}

/** TikTok loads the next video (an ad here) ahead: the clip is the one on screen. */
async function testTikTok(browser) {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  const card = (i, id) => `<article data-e2e="recommend-list-item-container" style="display:block;height:680px"><div${id ? ` id="xgwrapper-0-${id}"` : ""}><video style="width:380px;height:660px;background:#000"></video></div></article>`;
  const TIKTOK = `<body style="margin:0"><main>${card(0, "7685766760280165640")}${card(1, "")}${card(2, "7698730426059246869")}</main>
    <div data-e2e="anchoring-engagement-vertical" style="position:fixed;left:420px;top:200px"><section class="SectionActionBarContainer"><div><div data-e2e="like-icon" style="width:48px;height:48px">like</div></div></section></div>
    <script>for (const v of document.querySelectorAll("video")) v.src = URL.createObjectURL(new Blob(["x"]));</script>`;
  let loaded = 0;
  page.on("request", (r) => r.url().includes("tiktokcdn.com/") ? (loaded++, r.respond({ contentType: "video/mp4", body: "x" }))
    : r.url().startsWith("https://www.tiktok.com/") ? r.respond({ contentType: "text/html", body: TIKTOK }) : r.continue());
  await page.goto("https://www.tiktok.com/foryou");
  await shown(page, ".clip-tiktok-bar-btn");
  assert.equal(await page.$eval(".clip-tiktok-bar-btn", (n) => n.textContent.trim()), "", "no text under the button");
  const clip = async () => {
    await page.evaluate(() => fetch("https://v16.tiktokcdn.com/video/tos/the-ad/?mime_type=video_mp4", { mode: "no-cors" }).catch(() => {}));
    const before = asked.length;
    await page.click(".clip-tiktok-bar-btn");
    await sleep(1500);
    return asked.slice(before).filter((u) => u.startsWith("/clip"));
  };
  let clips = await clip();
  await page.screenshot({ path: path.join(shots, "tiktok.png") });
  assert.ok(loaded > 0 && clips.length === 1 && clips[0].includes("/video/7685766760280165640") && !clips[0].includes("the-ad"), `the video on screen: ${clips}`);
  // TikTok builds the bar anew on every swipe: the working button comes back, a fresh one follows it
  const BAR = ".clip-tiktok-bar-btn";
  slowAll = 6000;
  await page.click(BAR);
  await shown(page, `${BAR} .klips-fill`);
  await page.$eval(".SectionActionBarContainer", (n) => { n.outerHTML = '<section class="SectionActionBarContainer"><div><div data-e2e="like-icon" style="width:48px;height:48px">like</div></div></section>'; });
  await shown(page, `${BAR} .klips-fill`);
  await shown(page, `${BAR} .klips-fill[data-done]`);
  await shown(page, ".klips-fill", false);
  assert.equal(await page.$$eval(BAR, (n) => n.length), 1, "one button afterwards");
  slowAll = 0;
  // someone who swipes on and on: the button is there before the scrolling ends
  await page.evaluate(() => { window.scrolling = setInterval(() => dispatchEvent(new Event("scroll")), 50); document.querySelector(".clip-tiktok-bar-btn").remove(); });
  await shown(page, BAR);
  await page.evaluate(() => clearInterval(window.scrolling));
  // a card that does not say which video it is: no clip rather than another video
  await page.evaluate(() => scrollTo(0, 680));
  await sleep(1000);
  clips = await clip();
  assert.ok(clips.every((u) => !/the-ad|\/video\//.test(u)), `no other video: ${clips}`);
  await page.close();
  console.log("ok: TikTok");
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
// The KLIPS menu has no off item any more: the popup's switch turns KLIPS off
async function turnOff(page, id) {
  const pop = await page.browser().newPage();
  await pop.goto(`chrome-extension://${id}/popup/popup.html`);
  await pop.waitForSelector("#klips-power");
  await pop.evaluate(() => { const s = document.getElementById("klips-power"); if (s.checked) s.click(); });
  await sleep(500);
  await pop.close();
  await page.bringToFront();
  await shown(page, BTN, false);
}

startServers();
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
  await shown(page, BTN);      // it is put in anew when KLIPS starts again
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
  assert.equal(await page.$$eval(MENU, (m) => m.length), 1, "one menu");
  assert.match(await page.$eval(MENU, (m) => m.textContent), /Videoqualität/);
  assert.equal(await page.$(`${MENU} .clip-qp-off`), null, "no off item in the menu");
  await page.keyboard.press("Escape");
  await page.mouse.click(900, 650);
  console.log("ok: language menu");

  await testTrim(browser);
  await testPhotos(browser);
  await testSlowClip(browser, 12000, true);
  if (!IS_STORE) {
    await testSlowClip(browser, 68000, false);
    await testYouTubePanel(browser);
    await testYouTubeLive(browser);
  }
  await testTikTok(browser);

  // off/on on the extensions page
  await turnOff(page, id);
  await sleep(3000);
  assert.equal(await page.$(BTN), null, "stays off");
  await setEnabled(false); await sleep(1000); await setEnabled(true);
  await shown(page, BTN);
  console.log("ok: off/on on the extensions page");

  // the Reload button there
  await turnOff(page, id);
  await admin.evaluate((x) => chrome.developerPrivate.reload(x, { failQuietly: true }), id);
  await shown(page, BTN);
  console.log("ok: Reload on the extensions page");

  // a browser restart keeps it off
  await turnOff(page, id);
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