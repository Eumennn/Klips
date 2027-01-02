const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const contentJs = fs.readFileSync(path.join(__dirname, "../content/content.js"), "utf8");
const contentCss = fs.readFileSync(path.join(__dirname, "../content/content.css"), "utf8");
const popupHtml = fs.readFileSync(path.join(__dirname, "../popup/popup.html"), "utf8");
const popupJs = fs.readFileSync(path.join(__dirname, "../popup/popup.js"), "utf8");

test("TikTok adapters mount outside React's DOM (document.body fixed portal) and skip background prefetch", () => {
  const barFn = contentJs.slice(
    contentJs.indexOf("function handleTikTokActionBars()"),
    contentJs.indexOf("function handleTikTokFeed()")
  );
  const feedFn = contentJs.slice(
    contentJs.indexOf("function handleTikTokFeed()"),
    contentJs.indexOf("function findTikTokModalUpArrow()")
  );
  assert.ok(barFn.includes("document.body.appendChild(btn)"), "action bar button mounts on document.body");
  assert.doesNotMatch(barFn, /\bbar\.insertBefore\b|\bbar\.appendChild\b/, "must not mutate TikTok React <section>");
  assert.ok(feedFn.includes("document.body.appendChild(btnWrapper)"), "feed fallback mounts on document.body");
  assert.doesNotMatch(feedFn, /\bcard\.appendChild\b|\bcard\.style\.position\b/, "must not mutate TikTok React <article>");
  assert.match(contentCss, /\.clip-tiktok-bar-btn\s*\{[^}]*position:\s*fixed\s*!important/s, "bar button CSS is fixed");

  const watchFn = contentJs.slice(
    contentJs.indexOf("function watchUrl(v)"),
    contentJs.indexOf("async function xPlayerUrl(")
  );
  assert.match(watchFn, /tiktok\\\.com[\s\S]{0,160}return null;/, "TikTok must not trigger background /prepare fetches");
});

test("X post card parser supports parent reply threads and nested quote tweets", () => {
  assert.ok(contentJs.includes("function extractXFields("), "extractXFields helper exists");
  assert.ok(contentJs.includes("function extractXQuote("), "extractXQuote helper exists");
  assert.ok(contentJs.includes("function findXParentArticle("), "findXParentArticle helper exists");
  assert.ok(contentJs.includes("function hasXThreadLine("), "hasXThreadLine helper exists");
  const drawFn = contentJs.slice(
    contentJs.indexOf("async function drawPostCard("),
    contentJs.indexOf("const canvasPng =")
  );
  assert.ok(drawFn.includes("if (d.parent)"), "drawPostCard renders parent thread post");
  assert.ok(drawFn.includes("if (qBlockH && d.quote)"), "drawPostCard renders nested quote card");
  assert.ok(drawFn.includes('"#333639"'), "drawPostCard draws vertical thread connector line");
});

test("Popup includes one-time dismissible GitHub Star nudge after 5+ clips", () => {
  assert.ok(popupHtml.includes('id="star-banner"'), "popup has star banner");
  assert.ok(popupHtml.includes('id="star-btn"'), "popup has star button");
  assert.ok(popupJs.includes("klipsStarDismissed"), "popup tracks permanent dismissal");
  assert.ok(popupJs.includes("total < 5"), "star banner waits until 5+ clips");
  assert.ok(popupJs.includes("https://github.com/Eumennn/Klips"), "star button opens GitHub repo");
});

test("TikTok 2027 Cinema player: reads data-player-item-id, handles canvas cards, avoids nav arrows", () => {
  const bgJs = fs.readFileSync(path.join(__dirname, "../background/background.js"), "utf8");
  assert.ok(contentJs.includes("data-player-item-id"), "reads TikTok Cinema data-player-item-id");
  assert.ok(contentJs.includes("feed-navigation-next"), "checks TikTok feed navigation arrows for spacing");
  assert.ok(contentJs.includes("function pickActiveTikTokMedia(card)"), "picks centered visible canvas/video in active TikTok cards");
  assert.ok(contentJs.includes("function positionTikTokFeedBtn("), "repositions TikTok feed fallback button cleanly");
  assert.ok(contentJs.includes("button[data-e2e='feed-navigation-prev']"), "anchors fallback button above visible right-rail UP arrow");
  assert.ok(contentJs.includes("wrapper.__klipsPickEl"), "passes active card/canvas pick target for Lite mode");
  assert.ok(bgJs.includes('querySelector(`[data-klips-pick="${pick}"]`)'), "tiktokVideoInPage matches canvas/card pick element");
});
