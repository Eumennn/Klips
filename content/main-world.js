/**
 * KLIPS — page-world bridge (runs with "world": "MAIN").
 *
 * The regular content script runs in Chrome's isolated world, where the page's own JavaScript
 * properties (such as React's __reactFiber$… expandos on DOM nodes) are invisible. That made every
 * React-based ID lookup in content.js silently fail, so KLIPS fell back to the address bar and
 * clipped the wrong video on feeds.
 *
 * This tiny script does only one thing: when content.js dispatches `clip:annotate` on document,
 * it walks the React props of each <video> / tweet and writes the resolved ID into a
 * `data-clip-id` attribute that content.js can read. It never sends anything anywhere.
 */
(function () {
  "use strict";
  if (window.__KLIPS_MAIN_WORLD__) return;
  window.__KLIPS_MAIN_WORLD__ = true;

  const host = location.hostname;
  const IS_IG = host.includes("instagram.com");
  const IS_TT = host.includes("tiktok.com");
  const IS_X = host.includes("x.com") || host.includes("twitter.com");
  const IS_LI = host.includes("linkedin.com");
  if (!IS_IG && !IS_TT && !IS_X && !IS_LI) return;

  /**
   * LinkedIn (2026 player): video.js plays a blob: from an inline HLS manifest, but the player's
   * source list still carries plain MP4 renditions (mp4-720p-…) and a dynamic .m3u8. Those live
   * on the player object only (page world), so copy the best one to data-clip-src.
   */
  function annotateLinkedIn() {
    for (const v of document.querySelectorAll("video")) {
      try {
        const holder = v.closest(".video-js");
        const player = holder && holder.player;
        const sources = (player && typeof player.currentSources === "function" && player.currentSources()) || [];
        const ok = (u) => typeof u === "string" && /^https:\/\/[^/]*licdn\.com\//.test(u);
        const q = (u) => +((u.match(/\/mp4-(\d+)p/i) || [])[1] || 0);
        const mp4 = sources.map(s => s && s.src).filter(u => ok(u) && /\/mp4-\d+p/i.test(u))
          .filter(u => q(u) <= 1080).sort((a, b) => q(b) - q(a))[0];
        const hls = sources.find(s => s && ok(s.src) && /mpegurl/i.test(s.type || ""));
        const best = mp4 || (hls && hls.src);
        if (best) v.setAttribute("data-clip-src", best);
        else v.removeAttribute("data-clip-src");
      } catch (_) {}
    }
  }
  if (IS_LI) {
    document.addEventListener("clip:annotate", annotateLinkedIn);
    return;
  }

  const IG_CODE = /^[A-Za-z0-9_-]{9,15}$/;
  const TT_ID = /^\d{18,20}$/;
  const X_ID = /^\d{15,22}$/;

  function fiberOf(el) {
    // Own keys only (for…in would walk hundreds of inherited DOM properties)
    const k = Object.keys(el).find((key) => key.startsWith("__reactFiber$"));
    return k ? el[k] : null;
  }

  /** Look for an ID-like field on a props object (and one level below it). */
  function scanProps(props) {
    if (!props || typeof props !== "object") return null;
    const queue = [props];
    for (const k of Object.keys(props)) {
      const v = props[k];
      if (v && typeof v === "object" && k !== "children" && !(v instanceof Node)) queue.push(v);
    }
    for (const obj of queue) {
      if (IS_IG) {
        if (typeof obj.code === "string" && IG_CODE.test(obj.code)) return obj.code;
        if (typeof obj.shortcode === "string" && IG_CODE.test(obj.shortcode)) return obj.shortcode;
      } else if (IS_TT) {
        for (const key of ["videoId", "itemId", "awemeId"]) {
          const v = obj[key];
          if ((typeof v === "string" || typeof v === "number") && TT_ID.test(String(v))) return String(v);
        }
        // A bare "id" is only trusted on an item object (authors also have 19-digit ids).
        // Feed cards (2025 layout) carry { id, adjacentVideoIds, pageType, index, … }.
        if ((obj.video || obj.createTime || obj.adjacentVideoIds || obj.pageType) && TT_ID.test(String(obj.id || ""))) {
          return String(obj.id);
        }
      } else if (IS_X) {
        for (const key of ["rest_id", "id_str", "tweetId"]) {
          const v = obj[key];
          if (typeof v === "string" && X_ID.test(v)) return v;
        }
      }
    }
    return null;
  }

  function resolveId(el) {
    // Players re-parent their <video> nodes, so the video's own fiber chain can miss the post
    // component. Walk DOM ancestors too (Instagram Reels: found ~7 levels up, ~21 fibers deep).
    let cur = el;
    for (let up = 0; up < 14 && cur && cur !== document.body; up++, cur = cur.parentElement) {
      let f = fiberOf(cur);
      for (let depth = 0; depth < 30 && f; depth++, f = f.return) {
        try {
          const found = scanProps(f.memoizedProps);
          if (found) return found;
        } catch (_) {}
      }
    }
    return null;
  }

  /** Instagram albums: the post's address stands for all its items, so note this video's own file
   *  (data-clip-src) and its place in the album (data-clip-item; only set inside an album). */
  function annotateAlbumItem(video) {
    let src = null, item = null, cur = video;
    for (let up = 0; up < 14 && cur && cur !== document.body && item === null; up++, cur = cur.parentElement) {
      let f = fiberOf(cur);
      for (let depth = 0; depth < 30 && f; depth++, f = f.return) {
        const p = f.memoizedProps;
        if (!p || typeof p !== "object") continue;
        if (!src && typeof (p.hdSrc || p.sdSrc) === "string") src = p.hdSrc || p.sdSrc;
        if (typeof p.sidecarIndex === "number") { item = p.sidecarIndex; break; }
      }
    }
    if (src) video.setAttribute("data-clip-src", src); else video.removeAttribute("data-clip-src");
    if (item !== null) video.setAttribute("data-clip-item", String(item)); else video.removeAttribute("data-clip-item");
  }

  function annotate() {
    try {
      const targets = IS_X
        ? document.querySelectorAll("article[data-testid='tweet']")
        : IS_TT
          ? document.querySelectorAll("article[data-e2e='recommend-list-item-container'], video")
          : document.querySelectorAll("video");
      targets.forEach((el) => {
        const id = resolveId(el);
        if (id) el.setAttribute("data-clip-id", id);
        else el.removeAttribute("data-clip-id");
        if (IS_IG) annotateAlbumItem(el);
      });
    } catch (_) {}
  }

  // Dispatched synchronously by content.js right before it needs an ID
  document.addEventListener("clip:annotate", annotate);
})();
