/**
 * KLIPS — Universal Video Clipboard
 * Ultra-Clean Minimalist Pure Icon Aesthetic
 * Apple Dynamic Island · Zero Collision · Instant WhatsApp/Discord Paste
 */

(function () {
  "use strict";

  // KLIPS puts itself into the open tabs again after it was loaded. Not while the copy that is
  // there makes a clip: its button vanished in the middle of it.
  if (typeof window.__KLIPS_BUSY__ === "function" && window.__KLIPS_BUSY__()) return;

  // A previous copy of this script (older extension build or re-injection) must fully shut down first,
  // otherwise listeners/intervals pile up and buttons get injected twice.
  if (typeof window.__KLIPS_TEARDOWN__ === "function") {
    try { window.__KLIPS_TEARDOWN__(); } catch (_) {}
  }
  if (window.__KLIPS_INTERVAL__) clearInterval(window.__KLIPS_INTERVAL__);
  if (window.__KLIPS_OBSERVER__) window.__KLIPS_OBSERVER__.disconnect();
  if (window.__KLIPS_HEALTH_INTERVAL__) clearInterval(window.__KLIPS_HEALTH_INTERVAL__);

  const IS_STORE = false;   // tools/build_store.mjs turns this on
  const KLIPS_LISTENERS = [];
  function on(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    KLIPS_LISTENERS.push([target, type, fn, opts]);
  }

  const ALL_KLIPS_SELECTORS = ".clip-tiktok-action-wrapper, .clip-tiktok-bar-btn, .clip-reels-action-wrapper, .clip-shorts-action-wrapper, .clip-x-action-wrapper, .clip-yt-watch-btn-wrapper, .clip-dm-video-wrapper, .clip-generic-wrapper, .clip-yt-flyout-panel, .clip-portal-capsule, .clip-update-note";

  console.log("⚡ [KLIPS] Universal Video Clipboard active.");

  // KLIPS finds some videos' real file in the page's resource list (LinkedIn, Instagram stories).
  // The browser keeps only 250 entries by default, which a busy feed fills in seconds — after
  // that new videos were never listed. Keep more, and drop the oldest when it fills up.
  if (/(^|\.)(linkedin|instagram)\.com$/.test(window.location.hostname)) {
    try {
      performance.setResourceTimingBufferSize(4000);
      performance.addEventListener("resourcetimingbufferfull", () => {
        try { performance.clearResourceTimings(); } catch (_) {}
      });
    } catch (_) {}
  }

  // SVG Icons (Ultra-sleek modern icons, pure icon design)
  const ICONS = {
    bolt: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>`,
    drag: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="12" r="1"></circle><circle cx="9" cy="5" r="1"></circle><circle cx="9" cy="19" r="1"></circle><circle cx="15" cy="12" r="1"></circle><circle cx="15" cy="5" r="1"></circle><circle cx="15" cy="19" r="1"></circle></svg>`,
    folder: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>`,
    download: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>`,
    close: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`,
    spinner: `<span class="clip-ext-spinner"></span>`,
    check: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>`,
    star: `<svg width="14" height="14" viewBox="0 0 24 24" fill="#fbbf24" stroke="#fbbf24" stroke-width="1"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>`,
    photo: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"></rect><circle cx="8.5" cy="8.5" r="1.6"></circle><path d="M21 15l-5-5L5 21"></path></svg>`,
    scissors: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3"></circle><circle cx="6" cy="18" r="3"></circle><line x1="20" y1="4" x2="8.12" y2="15.88"></line><line x1="14.47" y1="14.48" x2="20" y2="20"></line><line x1="8.12" y1="8.12" x2="12" y2="12"></line></svg>`
  };

  // Universal Video Clipboard (100% Free & Unlimited Open Source)
  const IS_MAC = navigator.platform.toUpperCase().indexOf("MAC") >= 0 || navigator.userAgent.includes("Mac");
  const PASTE_KEY = IS_MAC ? "⌘V" : "Ctrl+V";
  const T = (k, v) => KLIPS_I18N.t(k, v);
  const FILE_EXPLORER_NAME = () => (IS_MAC ? "Finder" : T("fileExplorer"));
  const PAUSED_HINT = () => T(IS_MAC ? "pausedHintMac" : "pausedHintWin");
  const ACTIVE_HINT = () => T("activeHint");

  // System Companion State (Defaults to true at top level)
  let isCompanionActive = true;   // false = the app runs but is paused from its tray icon
  let helperMissing = false;      // true = the app doesn't answer at all (not installed / not running): lite mode
  let healthAt = 0;               // when helperMissing was last checked

  /**
   * Page-world bridge: React fiber data (video IDs, shortcodes) is only visible in the page's
   * MAIN world. main-world.js listens for this event and writes the IDs onto the <video> /
   * card elements as data attributes, which this isolated content script can read.
   */
  function annotateFromPageWorld() {
    try { document.dispatchEvent(new CustomEvent("clip:annotate")); } catch (_) {}
  }

  /**
   * Fetch a finished clip from the local helper as a File (via the background worker, which is
   * not subject to the page's CSP or Local Network Access rules).
   */
  function loadClipFile(url, name, mime) {
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage({ action: "FETCH_CLIP_FILE", url }, (res) => {
          if (chrome.runtime.lastError || !res || !res.success) return reject(new Error((res && res.error) || "fetch failed"));
          const bin = atob(res.base64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          resolve(new File([bytes], name, { type: mime }));
        });
      } catch (e) { reject(e); }
    });
  }

  /** Returns the element among `els` whose vertical center is closest to the viewport center. */
  function closestToViewportCenter(els) {
    const centerY = window.innerHeight / 2;
    let best = null;
    let bestDiff = Infinity;
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (r.height < 40 || r.bottom < 0 || r.top > window.innerHeight) continue;
      const diff = Math.abs(r.top + r.height / 2 - centerY);
      if (diff < bestDiff) { bestDiff = diff; best = el; }
    }
    return best;
  }



  /**
   * Helper: Find the actively playing / centered TikTok video element
   */
  function getActiveTikTokVideoElement() {
    const videos = Array.from(document.querySelectorAll("video"));
    if (videos.length === 0) return null;
    if (videos.length === 1) return videos[0];

    // Priority 1: video that is actively unpaused and playing on screen
    const onScreen = (v) => {
      const r = v.getBoundingClientRect();
      return r.width >= 50 && r.height >= 50 && r.bottom > 0 && r.top < window.innerHeight;
    };
    const playing = videos.find(v => !v.paused && v.readyState >= 2 && v.currentTime > 0 && onScreen(v));
    if (playing) return playing;

    // Priority 2: visible video closest to vertical center of viewport (never pick offscreen preloaded video)
    const centerY = window.innerHeight / 2;
    let best = null;
    let minDiff = Infinity;
    for (const v of videos) {
      if (!onScreen(v)) continue;
      const rect = v.getBoundingClientRect();
      const mid = rect.top + rect.height / 2;
      const diff = Math.abs(mid - centerY);
      if (diff < minDiff) {
        minDiff = diff;
        best = v;
      }
    }
    return best;
  }

  /**
   * Helper: Extract exact TikTok video URL or 19-digit ID from container or active video
   */
  function findTikTokVideoUrl(targetEl) {
    const pageVideoMatch = window.location.href.match(/https?:\/\/(?:www\.)?tiktok\.com\/@[^/?#]+\/video\/(\d+)/);

    // 0. TikTok 2027 Cinema layout: direct data-player-item-id on the active feed-video section
    if (targetEl && targetEl.querySelector && targetEl !== document.body && !/^(MAIN|HTML)$/.test(targetEl.tagName)) {
      const itemNode = (targetEl.getAttribute && targetEl.getAttribute("data-player-item-id"))
        ? targetEl
        : targetEl.querySelector("[data-player-item-id]");
      const itemId = itemNode ? itemNode.getAttribute("data-player-item-id") : null;
      if (itemId && /^\d{18,20}$/.test(itemId)) {
        if (pageVideoMatch && pageVideoMatch[1] === itemId) return pageVideoMatch[0];
        const userA = targetEl.querySelector("a[href*='/@']");
        const uMatch = userA ? userA.href.match(/@([^/?#]+)/) : null;
        return `https://www.tiktok.com/${uMatch ? "@" + uMatch[1] : "@tiktok"}/video/${itemId}`;
      }
    }

    // 1. Card-specific ID: TikTok tags each card's player as "xgwrapper-<n>-<videoId>".
    //    Checked BEFORE the address bar, because a /video/ page keeps listing more videos below.
    if (targetEl && targetEl.querySelector && targetEl !== document.body && !/^(MAIN|HTML)$/.test(targetEl.tagName)) {
      let xgMatch = null;
      try { xgMatch = (targetEl.outerHTML || "").match(/xgwrapper-\d+-(\d{18,20})/); } catch (_) {}
      if (xgMatch) {
        if (pageVideoMatch && pageVideoMatch[1] === xgMatch[1]) return pageVideoMatch[0];
        const userA = targetEl.querySelector("a[href*='/@']");
        const uMatch = userA ? userA.href.match(/@([^/?#]+)/) : null;
        return `https://www.tiktok.com/${uMatch ? "@" + uMatch[1] : "@tiktok"}/video/${xgMatch[1]}`;
      }
    }

    // 1a. ID annotated by the page-world bridge (React props of the card or its video)
    if (targetEl && targetEl.querySelector && targetEl !== document.body && !/^(MAIN|HTML)$/.test(targetEl.tagName)) {
      annotateFromPageWorld();
      const tagged = (targetEl.getAttribute && targetEl.getAttribute("data-clip-id")) ? targetEl
        : targetEl.querySelector("[data-clip-id]");
      const id = tagged ? tagged.getAttribute("data-clip-id") : null;
      if (id && /^\d{18,20}$/.test(id)) {
        if (pageVideoMatch && pageVideoMatch[1] === id) return pageVideoMatch[0];
        const userA = targetEl.querySelector("a[href*='/@']");
        const uMatch = userA ? userA.href.match(/@([^/?#]+)/) : null;
        return `https://www.tiktok.com/${uMatch ? "@" + uMatch[1] : "@tiktok"}/video/${id}`;
      }
    }

    // 1b. Direct standalone video URL in address bar (clean canonical URL without query string)
    if (pageVideoMatch) return pageVideoMatch[0];

    // 1c. A feed card: its own link or nothing. Anything else on the page belongs to another video
    //     (TikTok loads the next ones and their ads ahead).
    const ownCard = targetEl && targetEl.closest && targetEl.closest("article, [data-e2e='recommend-list-item-container']");
    if (ownCard) {
      const own = ownCard.querySelector("a[href*='/video/']");
      return own ? own.href : window.location.href;
    }

    // 2. Check all inputs/textareas on page (e.g. TikTok share/copy link input in right sidebar)
    const allInputs = document.querySelectorAll("input, textarea");
    for (const inp of allInputs) {
      const val = (inp.value || inp.getAttribute("value") || "").trim();
      if (val.includes("tiktok.com") && val.includes("/video/")) {
        const m = val.match(/https?:\/\/(?:www\.)?tiktok\.com\/@[^/]+\/video\/(\d{18,20})/);
        if (m) return m[0];
        const m2 = val.match(/\/video\/(\d{18,20})/);
        if (m2) return `https://www.tiktok.com/@tiktok/video/${m2[1]}`;
      }
    }

    // 3. Find active playing video and inspect its hierarchy
    const activeVideo = getActiveTikTokVideoElement();
    const candidateContainers = [
      targetEl ? targetEl.closest("article, [data-e2e='recommend-list-item-container'], [data-e2e='browse-video-container'], [class*='DivItemContainer'], [class*='ItemContainer']") : null,
      activeVideo ? activeVideo.closest("article, [data-e2e='recommend-list-item-container'], [data-e2e='browse-video-container'], [class*='DivItemContainer'], [class*='ItemContainer'], section") : null,
      activeVideo ? activeVideo.parentElement : null
    ];

    for (const container of candidateContainers) {
      if (!container) continue;

      // 3a. Check direct video anchors inside container
      const videoAnchor = container.querySelector("a[href*='/video/']");
      if (videoAnchor && videoAnchor.href) return videoAnchor.href;

      // 3b. Check all anchors inside container
      for (const a of container.querySelectorAll("a[href]")) {
        if (a.href && a.href.includes("/video/")) return a.href;
      }

      // 3c. Check HTML attributes & regex for 18-20 digit TikTok ID
      try {
        const html = container.outerHTML;
        const match = html.match(/\/video\/(\d{18,20})/);
        if (match && match[1]) {
          const userA = container.querySelector("a[href*='/@']");
          const uMatch = userA ? userA.href.match(/@([^/?]+)/) : null;
          const uName = uMatch ? `@${uMatch[1]}` : "@tiktok";
          return `https://www.tiktok.com/${uName}/video/${match[1]}`;
        }
        const idMatch = html.match(/data-video-id="(\d{18,20})"/);
        if (idMatch && idMatch[1]) {
          return `https://www.tiktok.com/@tiktok/video/${idMatch[1]}`;
        }
        const xgMatch = html.match(/xgwrapper-\d+-(\d{18,20})/);
        if (xgMatch && xgMatch[1]) {
          return `https://www.tiktok.com/@tiktok/video/${xgMatch[1]}`;
        }
      } catch (e) {}

      // 3d. Inspect React Fiber on activeVideo / container
      try {
        let cur = activeVideo || container;
        for (let step = 0; step < 8 && cur; step++) {
          const fiberKey = Object.keys(cur).find(k => k.startsWith("__reactFiber$") || k.startsWith("__reactProps$"));
          if (fiberKey && cur[fiberKey]) {
            let f = cur[fiberKey];
            for (let depth = 0; depth < 6 && f; depth++) {
              const props = f.memoizedProps || f.props;
              if (props) {
                const s = JSON.stringify(props, (k, v) => (typeof v === 'string' || typeof v === 'number' ? v : (typeof v === 'object' && v !== null && k !== 'children' ? v : undefined)));
                const m = s && (s.match(/"(?:id|itemId|videoId)":"(\d{18,20})"/i) || s.match(/\/video\/(\d{18,20})/));
                if (m && m[1]) {
                  return `https://www.tiktok.com/@tiktok/video/${m[1]}`;
                }
              }
              f = f.return;
            }
          }
          cur = cur.parentElement;
        }
      } catch (e) {}
    }

    // 4. Check all visible anchors on screen with /video/ closest to viewport center
    const allVideoAnchors = Array.from(document.querySelectorAll("a[href*='/video/']"));
    if (allVideoAnchors.length > 0) {
      const centerY = window.innerHeight / 2;
      let bestA = null;
      let minDiff = Infinity;
      for (const a of allVideoAnchors) {
        const r = a.getBoundingClientRect();
        const diff = Math.abs(r.top + r.height / 2 - centerY);
        if (diff < minDiff) {
          minDiff = diff;
          bestA = a;
        }
      }
      if (bestA && bestA.href) return bestA.href;
    }

    // 5. Check rehydration state script
    try {
      const script = document.getElementById("__UNIVERSAL_DATA_FOR_REHYDRATION__") || document.getElementById("SIGI_STATE");
      if (script && script.textContent) {
        const ids = Array.from(script.textContent.matchAll(/"(?:id|itemId)":"(\d{18,20})"/g), m => m[1]);
        if (ids.length > 0) {
          return `https://www.tiktok.com/@tiktok/video/${ids[0]}`;
        }
      }
    } catch (e) {}

    // 6. Regex search in body HTML
    try {
      const bodyHtml = document.body.innerHTML;
      const bMatch = bodyHtml.match(/https?:\/\/(?:www\.)?tiktok\.com\/@[^"'\s<>]+\/video\/(\d{18,20})/);
      if (bMatch) return bMatch[0];
      const anyMatch = bodyHtml.match(/\/video\/(\d{18,20})/);
      if (anyMatch && anyMatch[1]) {
        return `https://www.tiktok.com/@tiktok/video/${anyMatch[1]}`;
      }
    } catch (e) {}

    return window.location.href;
  }

  /**
   * Helper: Check if element is inside TikTok comments drawer, list or comment card
   */
  function isCommentElement(el) {
    if (!el) return false;
    return !!el.closest("[data-e2e*='comment-item'], [data-e2e*='comment-level'], [class*='DivCommentItem'], [class*='CommentItem'], [class*='comment-item'], [class*='comment-level'], [class*='ReplyItem'], [data-e2e*='reply-item'], [class*='CommentList'], [data-e2e*='comment-list']");
  }

  /**
   * Create the round KLIPS button used in TikTok's native action column.
   */
  function createTikTokBarButton(onActivate) {
    const btnWrapper = document.createElement("div");
    btnWrapper.className = "clip-tiktok-bar-btn";
    if (!isCompanionActive) btnWrapper.classList.add("clip-paused");
    btnWrapper.title = isCompanionActive ? ACTIVE_HINT() : PAUSED_HINT();
    btnWrapper.setAttribute("role", "button");
    btnWrapper.setAttribute("tabindex", "0");
    btnWrapper.setAttribute("aria-label", T("copyAria"));
    btnWrapper.innerHTML = `<div class="clip-tiktok-action-circle">${ICONS.scissors}</div>`;
    const stop = (e) => { e.stopPropagation(); };
    btnWrapper.addEventListener("pointerdown", stop, { capture: true });
    btnWrapper.addEventListener("mousedown", stop, { capture: true });
    btnWrapper.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      onActivate(btnWrapper);
    }, { capture: true });
    btnWrapper.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        onActivate(btnWrapper);
      }
    });
    return btnWrapper;
  }

  let tiktokBarAnchor = null;
  let tiktokFeedCard = null;
  let tiktokRaf = 0;

  function pickActiveTikTokMedia(card) {
    if (!card) return null;
    const cardRect = card.getBoundingClientRect();
    const cardMidX = cardRect.left + cardRect.width / 2;
    const candidates = Array.from(card.querySelectorAll("canvas, video")).filter(el => {
      const r = el.getBoundingClientRect();
      if (r.width < 200 || r.height < 300) return false;
      if (r.bottom <= 0 || r.top >= window.innerHeight || r.right <= 0 || r.left >= window.innerWidth) return false;
      try {
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.05) return false;
      } catch (_) {}
      return true;
    });
    if (candidates.length === 0) return null;
    if (candidates.length === 1) return candidates[0];
    const score = (el) => {
      const r = el.getBoundingClientRect();
      const visW = Math.max(0, Math.min(r.right, window.innerWidth) - Math.max(r.left, 0));
      const visH = Math.max(0, Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0));
      const centerDist = Math.abs((r.left + r.width / 2) - cardMidX);
      return visW * visH - centerDist * 400;
    };
    return candidates.sort((a, b) => score(b) - score(a))[0];
  }

  function positionTikTokFeedBtn(btnWrapper, card, media) {
    if (!btnWrapper || !card || !card.isConnected) return false;
    const activeMedia = (media && media.isConnected) ? media : pickActiveTikTokMedia(card);
    if (!activeMedia) return false;
    const cardRect = card.getBoundingClientRect();
    const vRect = activeMedia.getBoundingClientRect();

    // 1. Locate Like button & Author Avatar (PP) on the right side of this video card
    const likeBtn = card.querySelector("[data-e2e*='like'], button[aria-label*='like' i], button[aria-label*='beğen' i]");
    const allImgs = Array.from(card.querySelectorAll("img")).filter(img => {
      const r = img.getBoundingClientRect();
      return r.left > cardRect.left + cardRect.width * 0.40 &&
             r.top < cardRect.top + cardRect.height * 0.75 &&
             r.width >= 20 && r.width <= 90 &&
             r.height >= 20 && r.height <= 90;
    });
    const allUserLinks = Array.from(card.querySelectorAll("a[href*='/@']")).filter(a => {
      const r = a.getBoundingClientRect();
      return r.left > cardRect.left + cardRect.width * 0.40 &&
             r.top < cardRect.top + cardRect.height * 0.75 &&
             r.width >= 20 && r.height >= 20;
    });
    const avatarCandidates = Array.from(card.querySelectorAll("[data-e2e*='avatar' i], [class*='Avatar' i], [class*='avatar' i]")).filter(el => {
      const r = el.getBoundingClientRect();
      return r.left > cardRect.left + cardRect.width * 0.40 &&
             r.top < cardRect.top + cardRect.height * 0.75 &&
             r.width >= 20 && r.height >= 20;
    });
    const avatarTarget = allImgs[0] || allUserLinks[0] || avatarCandidates[0];

    let targetLeft = 0;
    let targetTop = 0;
    if (avatarTarget) {
      const aRect = avatarTarget.getBoundingClientRect();
      targetLeft = Math.round(aRect.left + (aRect.width - 44) / 2);
      targetTop = Math.round(aRect.top - 44 - 16);
    } else if (likeBtn) {
      const lRect = likeBtn.getBoundingClientRect();
      targetLeft = Math.round(lRect.left + (lRect.width - 44) / 2);
      targetTop = Math.round(lRect.top - 120);
    } else {
      // Fallback rail: anchor cleanly above TikTok's visible right-side UP (^) arrow when present
      const navPrev = document.querySelector("button[data-e2e='feed-navigation-prev']");
      const pr = navPrev ? navPrev.getBoundingClientRect() : null;
      if (pr && pr.width >= 20 && pr.height >= 20 && pr.left > window.innerWidth * 0.5 && pr.right <= window.innerWidth + 2 && pr.top >= 64) {
        targetLeft = Math.round(pr.left + (pr.width - 44) / 2);
        targetTop = Math.round(pr.top - 56);
      } else {
        targetLeft = Math.round(vRect.right + 12);
        targetTop = Math.round(vRect.top + 16);
      }
    }

    targetLeft = Math.max(8, Math.min(window.innerWidth - 52, targetLeft));
    targetTop = Math.max(12, Math.min(window.innerHeight - 56, targetTop));

    btnWrapper.style.position = "fixed";
    btnWrapper.style.left = `${targetLeft}px`;
    btnWrapper.style.top = `${targetTop}px`;
    btnWrapper.style.zIndex = "2147483647";
    btnWrapper.style.margin = "0";
    btnWrapper.style.transform = "none";
    return true;
  }

  function positionTikTokBarBtn(btn, bar) {
    if (!btn || !bar || !bar.isConnected) return false;
    const r = bar.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0 || r.bottom <= 0 || r.top >= window.innerHeight || r.right <= 0 || r.left >= window.innerWidth) {
      return false;
    }
    const left = Math.round(Math.max(8, Math.min(window.innerWidth - 56, r.left + (r.width - 48) / 2)));
    let top = Math.round(r.top - 50);
    // Avoid colliding with TikTok's vertical feed prev/next arrows above the action column
    const navNext = document.querySelector("button[data-e2e='feed-navigation-next']");
    const navPrev = document.querySelector("button[data-e2e='feed-navigation-prev']");
    if (navNext) {
      const nr = navNext.getBoundingClientRect();
      if (nr.width > 0 && nr.height > 0 && Math.abs((nr.left + nr.width / 2) - (left + 24)) < 60 && nr.bottom <= r.top + 8) {
        const gap = r.top - nr.bottom;
        if (gap >= 54) {
          top = Math.round(nr.bottom + (gap - 40) / 2);
        } else if (navPrev) {
          const pr = navPrev.getBoundingClientRect();
          if (pr.width > 0 && pr.top >= 60) top = Math.round(pr.top - 52);
        }
      }
    }
    if (top < 12) {
      top = (r.bottom + 54 <= window.innerHeight) ? Math.round(r.bottom + 8) : 12;
    }
    btn.style.position = "fixed";
    btn.style.left = `${left}px`;
    btn.style.top = `${top}px`;
    btn.style.zIndex = "2147483647";
    btn.style.margin = "0";
    return true;
  }

  function scheduleTikTokReposition() {
    if (tiktokRaf || !window.location.hostname.includes("tiktok.com")) return;
    tiktokRaf = requestAnimationFrame(() => {
      tiktokRaf = 0;
      const btn = document.querySelector("body > .clip-tiktok-bar-btn");
      if (btn && tiktokBarAnchor && tiktokBarAnchor.isConnected) {
        positionTikTokBarBtn(btn, tiktokBarAnchor);
      }
      const feedBtn = document.querySelector("body > .clip-tiktok-action-wrapper:not(.clip-tiktok-arrow-nav-btn)");
      if (feedBtn && tiktokFeedCard && tiktokFeedCard.isConnected) {
        positionTikTokFeedBtn(feedBtn, tiktokFeedCard, null);
      }
    });
  }
  on(window, "scroll", scheduleTikTokReposition, { capture: true, passive: true });
  on(window, "resize", scheduleTikTokReposition, { passive: true });

  /**
   * 2. TikTok Action-Bar Adapter (current TikTok web layout, 2025+)
   * Mounted on document.body (position: fixed) outside TikTok's React root so we NEVER mutate
   * React-owned <section>/<article> children (which can trigger React reconciler crashes and wipe
   * TikTok's overlay UI). Positioned directly above the active action column using viewport coords.
   * Returns the number of action bars handled (0 → caller falls back to the legacy adapters).
   */
  function handleTikTokActionBars() {
    const likeItems = Array.from(document.querySelectorAll("[data-e2e='like-icon'], [data-e2e='browse-like-icon']"));
    const bars = [];
    const seen = new Set();
    for (const like of likeItems) {
      if (isCommentElement(like)) continue;
      let bar = like.closest("section[class*='ActionBar'], [data-e2e='anchoring-engagement-vertical'] > section");
      if (!bar) {
        const sec = like.closest("section");
        if (sec && sec.childElementCount >= 2) {
          const r = sec.getBoundingClientRect();
          if (r.width > 0 && r.width <= 120 && r.height >= 120) bar = sec;
        }
      }
      if (!bar || seen.has(bar) || bar.closest(".clip-tiktok-bar-btn")) continue;
      const r = bar.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0 || r.bottom <= 0 || r.top >= window.innerHeight || r.right <= 0 || r.left >= window.innerWidth) continue;
      seen.add(bar);
      bars.push(bar);
    }
    if (bars.length === 0) {
      tiktokBarAnchor = null;
      document.querySelectorAll(".clip-tiktok-bar-btn").forEach(el => {
        if (el.getAttribute("data-loading") !== "true") el.remove();
      });
      return 0;
    }

    // Legacy overlay buttons must never coexist with the native-column button
    tiktokFeedCard = null;
    document.querySelectorAll(".clip-tiktok-action-wrapper, .clip-tiktok-arrow-nav-btn").forEach(el => {
      if (el.getAttribute("data-loading") !== "true") el.remove();
    });

    const activeBar = closestToViewportCenter(bars) || bars[0];
    tiktokBarAnchor = activeBar;

    const cardOnScreen = () => {
      const ownCard = tiktokBarAnchor && tiktokBarAnchor.isConnected
        ? tiktokBarAnchor.closest("article, [data-e2e='recommend-list-item-container']")
        : null;
      return ownCard || closestToViewportCenter(
        document.querySelectorAll("article[data-e2e='recommend-list-item-container'], article")
      );
    };

    const existing = Array.from(document.querySelectorAll(".clip-tiktok-bar-btn"));
    let btn = existing.find(el => el.parentElement === document.body) || null;
    for (const el of existing) {
      if (el !== btn && el.getAttribute("data-loading") !== "true") el.remove();
    }

    if (btn && canSwapForBusy(btn)) {
      const busy = busyIsLost() ? (() => {
        annotateFromPageWorld();
        const url = findTikTokVideoUrl(cardOnScreen() || getActiveTikTokVideoElement());
        return /\/(video|photo)\/\d+/.test(url || "") ? lostBusyButton("clip-tiktok-bar-btn", url) : null;
      })() : null;
      if (busy) { btn.replaceWith(busy); btn = busy; }
    }

    if (!btn) {
      const busy = busyIsLost() ? (() => {
        annotateFromPageWorld();
        const url = findTikTokVideoUrl(cardOnScreen() || getActiveTikTokVideoElement());
        return /\/(video|photo)\/\d+/.test(url || "") ? lostBusyButton("clip-tiktok-bar-btn", url) : null;
      })() : null;
      btn = busy || createTikTokBarButton((wrapper) => {
        const card = cardOnScreen();
        annotateFromPageWorld();
        // TikTok 2027 Cinema player renders the active card via <canvas> with no <video> inside card:
        // never fall back to an offscreen preloaded <video> from the next card.
        const video = card ? card.querySelector("video") : getActiveTikTokVideoElement();
        wrapper.__klipsPickEl = video || (card && (card.querySelector("canvas, [data-e2e='feed-video'], [id*='xgwrapper']") || card)) || null;
        const exactUrl = findTikTokVideoUrl(card || video);
        console.log("⚡ [KLIPS] TikTok captured URL:", exactUrl);
        triggerCapture(wrapper, video, "tiktok", exactUrl);
      });
      document.body.appendChild(btn);
    }

    positionTikTokBarBtn(btn, activeBar);
    return bars.length;
  }

  /**
   * 2a. TikTok Feed Adapter (fallback when no native action bar is detected)
   * Mounted on document.body (position: fixed) outside TikTok's React root so it never mutates
   * React-owned card nodes or styles. Anchors to the single active feed card closest to center.
   */
  function handleTikTokFeed() {
    if (!window.location.hostname.includes("tiktok.com")) return;

    const removeFeedButtons = () => {
      tiktokFeedCard = null;
      document.querySelectorAll(".clip-tiktok-action-wrapper:not(.clip-tiktok-arrow-nav-btn)").forEach(el => {
        if (el.getAttribute("data-loading") !== "true") el.remove();
      });
    };

    // Target only unique top-level video cards (prevents nested container duplicate buttons)
    let cards = Array.from(document.querySelectorAll(
      "[data-e2e='recommend-list-item-container']"
    ));
    if (cards.length === 0) {
      cards = Array.from(document.querySelectorAll("article, [class*='DivItemContainer'], [class*='ItemContainer']")).filter(c => {
        return !c.parentElement || !c.parentElement.closest("article, [class*='ItemContainer'], [class*='DivItemContainer']");
      });
    }

    const eligible = cards.filter(card => {
      if (card.closest("nav, aside, header, [role='navigation'], [role='search'], [role='dialog'], [data-e2e='browse-video'], [data-e2e='browse-video-container'], [class*='browse-video-container']")) return false;
      const media = pickActiveTikTokMedia(card);
      if (!media) return false;
      const cardRect = card.getBoundingClientRect();
      if (cardRect.width < 100 || cardRect.height < 420) return false;
      if (cardRect.bottom <= 0 || cardRect.top >= window.innerHeight) return false;
      const isGridTile =
        !!media.closest("a[href*='/video/'], a[href*='/photo/']") ||
        !!card.closest("[data-e2e*='explore-item' i], [data-e2e='user-post-item'], [data-e2e='user-post-item-list'], [data-e2e*='search_top-item' i], [data-e2e*='search-card' i], [class*='DivThreeColumnContainer'], [class*='VideoFeedV2'], [class*='ExploreContainer']") ||
        card.matches("[data-e2e*='explore-item' i], [data-e2e='user-post-item'], [data-e2e*='search' i]");
      return !isGridTile;
    });

    const card = closestToViewportCenter(eligible) || eligible[0];
    if (!card) { removeFeedButtons(); return; }

    const media = pickActiveTikTokMedia(card);
    if (!media) { removeFeedButtons(); return; }
    tiktokFeedCard = card;

    const existing = Array.from(document.querySelectorAll(".clip-tiktok-action-wrapper:not(.clip-tiktok-arrow-nav-btn)"));
    let btnWrapper = existing.find(el => el.parentElement === document.body) || null;
    for (const el of existing) {
      if (el !== btnWrapper && el.getAttribute("data-loading") !== "true") el.remove();
    }

    if (!btnWrapper) {
      btnWrapper = document.createElement("div");
      btnWrapper.className = "clip-tiktok-action-wrapper";
      if (!isCompanionActive) btnWrapper.classList.add("clip-paused");
      btnWrapper.title = isCompanionActive ? T("copyTikTok") : T("offHint");
      btnWrapper.innerHTML = `<div class="clip-tiktok-action-circle" title="${T("copyTitle")}">${ICONS.scissors}</div>`;
      btnWrapper.addEventListener("pointerdown", (e) => e.stopPropagation(), { capture: true });
      btnWrapper.addEventListener("mousedown", (e) => e.stopPropagation(), { capture: true });
      btnWrapper.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const activeCard = closestToViewportCenter(document.querySelectorAll("[data-e2e='recommend-list-item-container'], article")) || card;
        const activeVideo = activeCard ? activeCard.querySelector("video") : getActiveTikTokVideoElement();
        btnWrapper.__klipsPickEl = activeVideo || (activeCard && (activeCard.querySelector("canvas, [data-e2e='feed-video'], [id*='xgwrapper']") || activeCard)) || null;
        annotateFromPageWorld();
        const exactUrl = findTikTokVideoUrl(activeCard || activeVideo);
        console.log("⚡ [KLIPS] TikTok Feed captured URL:", exactUrl);
        triggerCapture(btnWrapper, activeVideo, "tiktok", exactUrl);
      }, { capture: true });
      document.body.appendChild(btnWrapper);
    }

    positionTikTokFeedBtn(btnWrapper, card, media);
  }

  /**
   * Helper: Locate the upward-pointing navigation arrow (^) in TikTok modal/theater/DM video view.
   * Completely immune to TikTok class name obfuscation and single/pair button variations.
   */
  function findTikTokModalUpArrow() {
    // 1. Direct query with known selectors (strictly in the right-of-video zone)
    // Only the browse/modal player counts. The For You feed also has prev/next arrows
    // (data-e2e="feed-navigation-*"), which previously made the feed look like a modal and
    // moved the KLIPS button onto the feed's scroll arrows.
    const inModal = !!document.querySelector("[data-e2e='browse-video'], [data-e2e='browse-video-container'], [class*='browse-video-container'], [role='dialog'] video");
    if (!inModal) return null;
    const exactSelectors = [
      "button[data-e2e='browse-arrow-up']",
      "button[data-e2e='arrow-up']",
      "button[data-e2e='video-arrow-up']",
      "button[data-e2e='video-arrow-prev']",
      "button[aria-label*='önceki' i]",
      "button[aria-label*='previous' i]",
      "button[aria-label*='yukarı' i]"
    ];
    for (const sel of exactSelectors) {
      const matches = document.querySelectorAll(sel);
      for (const el of matches) {
        if (el.closest(".clip-tiktok-action-wrapper, .clip-portal-capsule, .clip-dm-video-wrapper, .clip-tiktok-arrow-nav-btn")) continue;
        if ((el.getAttribute("data-e2e") || "").startsWith("feed-navigation")) continue;
        const r = el.getBoundingClientRect();
        // Strict boundary: must be right of center (40% - 92% of viewport width) and in middle vertical zone
        if (r.left > window.innerWidth * 0.40 && r.left < window.innerWidth * 0.92 &&
            r.top > 80 && r.bottom < window.innerHeight - 60) {
          return el;
        }
      }
    }

    // 2. Geometry Search: Find circular/pill navigation buttons in the right zone of the video
    const allButtons = Array.from(document.querySelectorAll("button, [role='button'], div[class*='Arrow'], div[class*='arrow']"));
    const arrowCandidates = allButtons.filter(el => {
      // Must not be our own injected element
      if (el.closest(".clip-tiktok-action-wrapper, .clip-portal-capsule, .clip-dm-video-wrapper, .clip-tiktok-arrow-nav-btn")) return false;

      const r = el.getBoundingClientRect();
      // Must be between 40% and 92% of viewport width (right of the video)
      if (r.left < window.innerWidth * 0.40 || r.left > window.innerWidth * 0.92) return false;
      // Must be in middle vertical zone
      if (r.top < 80 || r.bottom > window.innerHeight - 60) return false;
      // Dimensions: 24px - 68px
      if (r.width < 24 || r.width > 68 || r.height < 24 || r.height > 68) return false;

      // Must contain an SVG icon
      if (!el.querySelector("svg")) return false;

      // Must have NO visible text (rules out comments, counts, usernames)
      const text = el.textContent.trim();
      if (text.length > 0 && !/^[\s\n]*$/.test(text)) return false;

      // Strictly ignore close, more, or search buttons
      const aria = (el.getAttribute("aria-label") || "").toLowerCase();
      const e2e = (el.getAttribute("data-e2e") || "").toLowerCase();
      if (aria.includes("close") || aria.includes("kapat") || aria.includes("more") || aria.includes("daha")) return false;
      if (e2e.includes("close") || e2e.includes("more") || e2e.startsWith("feed-navigation")) return false;

      return true;
    });

    if (arrowCandidates.length === 0) return null;

    // If both up and down arrows are present, the UP arrow is physically the topmost one (smaller top)
    arrowCandidates.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
    return arrowCandidates[0];
  }

  /**
   * 2b. TikTok Video Detail / Modal / DM Open Video Adapter
   * Covers: /video/ URL, VideoDetail DOM, AND videos opened from DM (/messages).
   * Strictly places ONE button directly ABOVE the UP arrow (^) on screen.
   * Completely purges ANY stray button at the top-left, to the left, or near close buttons!
   */
  function handleTikTokModal() {
    if (!window.location.hostname.includes("tiktok.com")) return;

    // 1. ALWAYS PURGE ANY BUTTON AT TOP-LEFT OR ROGUE (Sol üst ve sol taraf temizliği)
    // In modal/DM view, NO feed buttons (.clip-tiktok-action-wrapper not .clip-tiktok-arrow-nav-btn) are allowed!
    document.querySelectorAll(".clip-tiktok-action-wrapper:not(.clip-tiktok-arrow-nav-btn), .clip-dm-video-wrapper").forEach(el => {
      el.remove();
    });

    // 2. Find the UP arrow button on the right side of the video
    const upArrow = findTikTokModalUpArrow();
    if (!upArrow) return;

    const arrowRect = upArrow.getBoundingClientRect();
    const targetLeft = arrowRect.left + (arrowRect.width - 40) / 2;
    const targetTop = arrowRect.top - 48;

    const existingModalBtn = document.querySelector(".clip-tiktok-arrow-nav-btn");

    if (existingModalBtn) {
      const bRect = existingModalBtn.getBoundingClientRect();
      // If position drifted (e.g. scroll/resize), re-align directly above upArrow
      if (Math.abs(bRect.left - targetLeft) > 5 || Math.abs(bRect.top - targetTop) > 5) {
        existingModalBtn.style.left = `${targetLeft}px`;
        existingModalBtn.style.top = `${targetTop}px`;
      }
      // Enforce strictly single button
      document.querySelectorAll(".clip-tiktok-arrow-nav-btn").forEach(el => {
        if (el !== existingModalBtn) el.remove();
      });
      return;
    }

    // Purge any extra modal buttons
    document.querySelectorAll(".clip-tiktok-arrow-nav-btn").forEach(el => el.remove());

    const btnWrapper = document.createElement("div");
    btnWrapper.className = "clip-tiktok-action-wrapper clip-tiktok-arrow-nav-btn";
    if (!isCompanionActive) btnWrapper.classList.add("clip-paused");
    btnWrapper.title = isCompanionActive 
      ? T("copyTikTok") 
      : T("offHint");
    btnWrapper.innerHTML = `
      <div class="clip-tiktok-action-circle" title="${T("copyTitle")}" style="width: 40px !important; height: 40px !important;">
        ${ICONS.scissors}
      </div>
    `;

    btnWrapper.addEventListener("pointerdown", (e) => e.stopPropagation(), { capture: true });
    btnWrapper.addEventListener("mousedown", (e) => e.stopPropagation(), { capture: true });
    btnWrapper.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();

      const curVideo = getActiveTikTokVideoElement() || document.querySelector("video");
      const exactUrl = findTikTokVideoUrl(upArrow.closest("article, section, main") || document.body);
      console.log("⚡ [KLIPS] TikTok Arrow Nav captured URL:", exactUrl);
      triggerCapture(btnWrapper, curVideo, "tiktok", exactUrl);
    }, { capture: true });

    // Directly mount with fixed positioning directly ABOVE upArrow
    btnWrapper.style.position = "fixed";
    btnWrapper.style.left = `${targetLeft}px`;
    btnWrapper.style.top = `${targetTop}px`;
    btnWrapper.style.zIndex = "2147483647";
    btnWrapper.style.margin = "0";

    document.body.appendChild(btnWrapper);

    // Strictly enforce single modal button
    document.querySelectorAll(".clip-tiktok-arrow-nav-btn").forEach(el => {
      if (el !== btnWrapper) el.remove();
    });
  }

  /**
   * 2c. TikTok DM / Messages Video Adapter
   * When a video is opened in TikTok DMs, it uses the exact same modal/theater player as /video/ detail pages.
   * Delegates directly to handleTikTokModal() so the button sits above the UP arrow (^) on the right, never at top-left.
   */
  function handleTikTokDMVideo() {
    handleTikTokModal();
  }

  /**
   * Helper: Resolve exact Instagram Reel/Post URL even from generic feed / profile URLs
   */
  function findInstagramVideoUrl(likeBtn, videoEl, postCard) {
    // 0. Shortcode annotated by the page-world bridge for THIS card (most precise on /reels/ feeds)
    annotateFromPageWorld();
    const tagged = (videoEl && videoEl.getAttribute("data-clip-id")) ? videoEl
      : (postCard ? postCard.querySelector("[data-clip-id]") : null);
    const taggedCode = tagged ? tagged.getAttribute("data-clip-id") : null;
    if (taggedCode && /^[A-Za-z0-9_-]{9,15}$/.test(taggedCode)) {
      return `https://www.instagram.com/reel/${taggedCode}/`;
    }

    // 0b. Anchors inside this card that point to a specific post
    if (postCard) {
      for (const a of postCard.querySelectorAll("a[href*='/reel/'], a[href*='/p/']")) {
        const m = (a.getAttribute("href") || "").match(/\/(?:reel|p)\/([A-Za-z0-9_-]{9,15})\/?/);
        if (m) return `https://www.instagram.com/reel/${m[1]}/`;
      }
    }

    // 1. Direct shortcode in window.location (e.g. /reel/Deq97_KI_CW/ or /p/Deq97_KI_CW/)
    const pathMatch = window.location.pathname.match(/\/(?:reel|reels|p)\/([A-Za-z0-9_-]{9,15})\/?/);
    if (pathMatch && pathMatch[1] && pathMatch[1] !== "reels") {
      return `https://www.instagram.com/reel/${pathMatch[1]}/`;
    }

    // 2. Search postCard, dialog, article (never fall back to document.body across unrelated feed posts)
    const containers = [
      postCard,
      likeBtn ? likeBtn.closest("div[role='dialog'], article, section") : null,
      videoEl ? videoEl.closest("div[role='dialog'], article, section") : null,
      document.querySelector("div[role='dialog']")
    ];

    for (const c of containers) {
      if (!c) continue;

      // Anchors with /reel/ or /p/
      const anchors = c.querySelectorAll("a[href*='/reel/'], a[href*='/p/'], a[href*='/reels/']");
      for (const a of anchors) {
        const h = a.getAttribute("href") || a.href || "";
        const m = h.match(/\/(?:reel|reels|p)\/([A-Za-z0-9_-]{9,15})\/?/);
        if (m && m[1] && m[1] !== "reels") {
          return `https://www.instagram.com/reel/${m[1]}/`;
        }
      }

      // Time tag links (Instagram timestamps)
      const times = c.querySelectorAll("time");
      for (const t of times) {
        const a = t.closest("a");
        if (a) {
          const h = a.getAttribute("href") || a.href || "";
          const m = h.match(/\/(?:reel|reels|p)\/([A-Za-z0-9_-]{9,15})\/?/);
          if (m && m[1]) {
            return `https://www.instagram.com/reel/${m[1]}/`;
          }
        }
      }
    }

    return window.location.href;
  }

  /**
   * 3. Instagram Reels Adapter (Directly ABOVE the Like / Beğeni button, ZERO rogue buttons)
   */
  // Instagram can emit touchend, pointerup and click for one tap. Menu commands
  // deliberately click the same control and must not be swallowed as duplicates.
  function ignoreInstagramPress(event, button, last, now) {
    if (event && event.type !== "click" && (event.button > 0 || suppressNextClick === button)) return true;
    if (button.__klipsRange || button.__klipsSpeed || button.__klipsSound) return false;
    return now - last < 800;
  }

  function handleInstagram() {
    if (!window.location.hostname.includes("instagram.com")) return;

    // Direct and Stories have their own controls, even when the post row is still mounted.
    if (/^\/(direct|stories)\//.test(location.pathname)) {
      document.querySelectorAll(".clip-reels-action-wrapper:not([data-loading='true'])").forEach(el => el.remove());
      return;
    }

    // Clean up any rogue buttons inside comments or lists
    document.querySelectorAll("ul .clip-reels-action-wrapper, [role='list'] .clip-reels-action-wrapper, [class*='Comment'] .clip-reels-action-wrapper, [class*='comment'] .clip-reels-action-wrapper, [data-testid*='comment'] .clip-reels-action-wrapper").forEach(el => el.remove());

    // 1. Instantly remove any rogue buttons that are not positioned right above a Like button
    document.querySelectorAll(".clip-reels-action-wrapper").forEach(el => {
      if (el.closest("ul, [role='list'], [class*='Comment'], [class*='comment'], [data-testid*='comment']")) {
        el.remove();
        return;
      }
      // Valid only while it still sits in an action bar that contains a Like button
      // (above Like on Reels, after Share/Send in post rows).
      const bar = el.parentElement;
      const inLikeBar = bar && bar.querySelector("svg[aria-label*='Beğen' i], svg[aria-label*='Like' i], svg[aria-label*='Begen' i]");
      if (!inLikeBar) {
        el.remove();
      }
    });

    // 2. Query all Like icons (Turkish & English & universal heart SVG)
    const likeIcons = document.querySelectorAll(
      "svg[aria-label='Beğen'], svg[aria-label='Like'], svg[aria-label='Beğenmekten Vazgeç'], svg[aria-label='Unlike'], svg[aria-label*='Beğen' i], svg[aria-label*='Like' i], svg[aria-label*='Begen' i]"
    );

    likeIcons.forEach(svg => {
      // STRICT FILTER: Ignore comment likes (comments are inside lists, comment threads, dialog forms or have tiny dimensions)
      if (svg.closest("ul, [role='list'], [class*='Comment'], [class*='comment'], [data-testid*='comment'], form, div[role='dialog'] ul, div[role='dialog'] form") || (svg.clientWidth && svg.clientWidth < 20)) {
        return;
      }

      const likeBtn = svg.closest("button, div[role='button'], span[role='button']") || svg.parentElement;
      if (!likeBtn) return;
      if (likeBtn.closest("ul, [role='list'], [class*='Comment'], [class*='comment'], [data-testid*='comment']")) return;

      // Resolve THIS post's own card: the largest ancestor that contains exactly one <video>.
      // (On /reels/ every reel lives in one big <section>, so "closest section" used to return
      //  the first reel's video for every button.)
      let postCard = null;
      let videoEl = null;
      let mediaCard = null;   // the smallest one that holds the post's photos / videos (albums: all of them)
      let parent = likeBtn.parentElement;
      // A post card never contains another post's Like button. Stopping there keeps a PHOTO post
      // from borrowing the video of the reel/post next to it (the button used to show on photos).
      const bigLikes = (el) => Array.from(el.querySelectorAll("svg[aria-label='Beğen'], svg[aria-label='Like'], svg[aria-label='Beğenmekten Vazgeç'], svg[aria-label='Unlike']"))
        .filter(s => !s.closest("ul, [role='list'], form") && (s.getBoundingClientRect().width || 24) >= 20).length;
      for (let i = 0; i < 16 && parent && parent !== document.body; i++) {
        if (bigLikes(parent) > 1) break;
        const vids = parent.querySelectorAll("video");
        if (!mediaCard && (vids.length || photosIn(parent).length)) mediaCard = parent;
        if (vids.length === 1) {
          postCard = parent;
          videoEl = vids[0];
        } else if (vids.length > 1) {
          break;
        }
        parent = parent.parentElement;
      }

      const shown = mediaCard && instagramShown(mediaCard);
      if (!shown) {
        const b = findInstagramActionBar(likeBtn);
        if (b) b.row.querySelectorAll(":scope > .clip-reels-action-wrapper").forEach(x => x.remove());
        return;
      }
      // Find Instagram's own action BAR (the flex container whose children are Like, Comment,
      // Share…) and the bar item that holds Like. KLIPS becomes a sibling item of that bar.
      // The old code inserted into Like's inner (block) wrapper, which pushed the heart onto its
      // own line in post view and squeezed the icons together on Reels.
      const bar = findInstagramActionBar(likeBtn);
      if (!bar) return;
      const targetUnit = bar.item;

      // Already injected in this bar? Move it past a count it ended up in front of (older builds,
      // or Instagram rendering the count after we inserted).
      const existing = bar.row.querySelector(":scope > .clip-reels-action-wrapper");
      if (existing) {
        // the album moved on, or Instagram put another post into the same window
        existing.__klipsPost = { likeBtn, postCard, mediaCard };
        if (existing.getAttribute("data-loading") !== "true" && existing.getAttribute("data-busy") !== "true") setPhotoLook(existing, !!shown.photo);
        let after = existing;
        while (after.nextElementSibling && isCountItem(after.nextElementSibling)) after = after.nextElementSibling;
        if (after !== existing) after.insertAdjacentElement("afterend", existing);
        if (bar.horizontal && !existing.matches(":hover")) alignWithIcon(existing, svg);
        return;
      }

      const btnWrapper = document.createElement("div");
      btnWrapper.className = "clip-reels-action-wrapper";
      if (!isCompanionActive) btnWrapper.classList.add("clip-paused");
      btnWrapper.title = isCompanionActive ? ACTIVE_HINT() : PAUSED_HINT();
      btnWrapper.innerHTML = `
        <div class="clip-action-circle">${ICONS.scissors}</div>
      `;
      btnWrapper.__klipsPost = { likeBtn, postCard, mediaCard };
      btnWrapper.__klipsVideo = () => (instagramShown(btnWrapper.__klipsPost.mediaCard) || {}).video || null;
      btnWrapper.__klipsPhotos = () => { const p = (instagramShown(btnWrapper.__klipsPost.mediaCard) || {}).photo; return p ? [p] : []; };
      setPhotoLook(btnWrapper, !!shown.photo);

      btnWrapper.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.stopImmediatePropagation(); }, { capture: true });
      btnWrapper.addEventListener("mousedown", (e) => { e.stopPropagation(); e.stopImmediatePropagation(); }, { capture: true });
      btnWrapper.addEventListener("touchstart", (e) => { e.stopPropagation(); e.stopImmediatePropagation(); }, { capture: true });

      let lastInstaTrigger = 0;
      btnWrapper.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        const now = Date.now();
        if (ignoreInstagramPress(e, btnWrapper, lastInstaTrigger, now)) return;
        lastInstaTrigger = now;

        const { likeBtn, postCard, mediaCard } = btnWrapper.__klipsPost;
        if (btnWrapper.getAttribute("data-loading") !== "true") {
          const shownNow = instagramShown(mediaCard);   // at this moment: an album may have moved on
          if (shownNow && shownNow.photo) {
            setPhotoLook(btnWrapper, true);
            copyShownPhotos(btnWrapper, [shownNow.photo]);
            return;
          }
          setPhotoLook(btnWrapper, false);
        }
        const videoEl = btnWrapper.__klipsVideo() || mediaCard.querySelector("video");
        if (!videoEl) return;

        // Keep video playing — Instagram's click handler may pause it
        const wasPlaying = !videoEl.paused;
        if (wasPlaying) {
          for (const delay of [0, 20, 60, 150]) {
            setTimeout(() => { if (videoEl && videoEl.paused) videoEl.play().catch(() => {}); }, delay);
          }
        }

        // One video of an album: the post's address stands for all of them, so take its own file
        annotateFromPageWorld();
        const itemSrc = videoEl.getAttribute("data-clip-item") !== null && videoEl.getAttribute("data-clip-src");
        if (itemSrc && /^https:\/\/[^/]+\.(cdninstagram\.com|fbcdn\.net)\//.test(itemSrc)) {
          triggerCapture(btnWrapper, videoEl, "instagram_album", itemSrc);
          return;
        }

        const exactUrl = findInstagramVideoUrl(likeBtn, videoEl, postCard || mediaCard);
        console.log("⚡ [KLIPS] Instagram resolved URL:", exactUrl);

        triggerCapture(btnWrapper, videoEl, "instagram", exactUrl);
      }, { capture: true });

      // Insert as its own bar item: ABOVE Like on Reels (column) or LEFT of Like in posts (row),
      // copying Instagram's spacing so the bar keeps its rhythm.
      const itemStyle = window.getComputedStyle(targetUnit);
      if (bar.horizontal) {
        // Post / DM-shared post: put KLIPS at the END of the icon group, right of Share/Send,
        // so Like stays first where people expect it.
        btnWrapper.classList.add("clip-inline");
        // Logged-in rows also hold Save (bookmark) at the far right of the SAME row, so "last
        // icon" put KLIPS next to Save. Anchor on the Share/Send icon explicitly instead.
        const icons = Array.from(bar.row.children).filter(ch => ch !== btnWrapper && ch.querySelector("svg"));
        const labelOf = (ch) => Array.from(ch.querySelectorAll("svg[aria-label]")).map(s => s.getAttribute("aria-label")).join(" ");
        const isSend = (ch) => /paylaş|share|gönder|send|direct|mesaj/i.test(labelOf(ch));
        const isSave = (ch) => /kaydet|save|kaldır|remove|koleksiyon|collection/i.test(labelOf(ch));
        // last match: "Repost / Yeniden paylaş" also contains "paylaş" and comes BEFORE Send
        const sendItem = icons.filter(isSend).pop();
        const nonSave = icons.filter(ch => !isSave(ch));
        let anchor = sendItem || nonSave[nonSave.length - 1] || targetUnit;
        // Instagram shows counts ("3,1 B") as separate items right after an icon: skip them, so
        // KLIPS never lands between the Send icon and its count.
        while (anchor.nextElementSibling && anchor.nextElementSibling !== btnWrapper && isCountItem(anchor.nextElementSibling)) {
          anchor = anchor.nextElementSibling;
        }
        anchor.insertAdjacentElement("afterend", btnWrapper);
        alignWithIcon(btnWrapper, svg);
      } else {
        btnWrapper.classList.add("clip-column");
        btnWrapper.style.setProperty("margin-bottom", itemStyle.marginBottom || "20px", "important");
        targetUnit.insertAdjacentElement("beforebegin", btnWrapper);
      }
    });
  }

  /** Instagram lines its icons up in more than one way: put the middle of our circle on the middle
   *  of the Like icon, whatever the row does. */
  function alignWithIcon(btn, svg) {
    const circle = btn.querySelector(".clip-action-circle");
    const a = svg && svg.getBoundingClientRect(), b = circle && circle.getBoundingClientRect();
    if (!a || !b || !a.height || !b.height) return;
    const now = parseFloat(btn.style.top) || 0;
    const top = Math.round((now + a.top + a.height / 2 - b.top - b.height / 2) * 2) / 2;
    if (Math.abs(top) > 24 || Math.abs(top - now) < 0.5) return;
    btn.style.setProperty("position", "relative", "important");
    btn.style.setProperty("top", `${top}px`, "important");
  }

  /** An action-bar item that only shows a number ("677", "3,1 B", "12K"): no icon of its own. */
  function isCountItem(el) {
    if (!el || el.classList.contains("clip-reels-action-wrapper") || el.querySelector("svg, img")) return false;
    const text = (el.textContent || "").trim();
    return text.length > 0 && text.length <= 12 && /^[\d.,]+\s*[A-Za-zÇĞİÖŞÜçğıöşü]{0,3}$/.test(text);
  }

  /**
   * Walk up from Instagram's Like button to the action bar: the nearest flex container with at
   * least 3 children that contain icons (Like, Comment, Share, Save…). Returns the bar, the bar
   * child that holds Like, and the bar's direction.
   */
  function findInstagramActionBar(likeBtn) {
    let item = likeBtn;
    for (let depth = 0; depth < 9 && item && item.parentElement && item.parentElement !== document.body; depth++) {
      const row = item.parentElement;
      const cs = window.getComputedStyle(row);
      if (cs.display.includes("flex") && row.childElementCount >= 3) {
        const iconSiblings = Array.from(row.children).filter(ch => ch !== item && ch.querySelector("svg")).length;
        if (iconSiblings >= 2) {
          const horizontal = cs.flexDirection === "row" || cs.flexDirection === "row-reverse";
          return { row, item, horizontal };
        }
      }
      item = row;
    }
    return null;
  }

  /**
   * Helper: Find Grok button / logo in tweet (whether at top-right header or in action group)
   */
  function findGrokElement(tweet) {
    if (!tweet) return null;

    // 1. Direct attribute match (Grok / Explain / Açıkla)
    const direct = tweet.querySelector(
      "[data-testid*='grok' i], " +
      "[data-testid*='Grok' i], " +
      "button[aria-label*='grok' i], " +
      "button[aria-label*='açıkla' i], " +
      "button[aria-label*='acikla' i], " +
      "button[aria-label*='explain' i], " +
      "div[aria-label*='grok' i], " +
      "div[aria-label*='açıkla' i], " +
      "div[aria-label*='explain' i], " +
      "a[href*='/i/grok']"
    );
    if (direct) {
      return direct.closest("button, [role='button']") || direct;
    }

    // 2. SVG labelled as Grok.
    // NOTE: the old numeric SVG-path heuristics ("9.67", "5.08"…) and the "first non-caret header
    // button" fallback matched Follow/Subscribe buttons and random icons, which is why the KLIPS
    // pill frequently landed in the wrong place. Only explicit Grok labels are trusted now;
    // otherwise the button goes into the action bar (see handleTwitter).
    for (const svg of tweet.querySelectorAll("svg[aria-label]")) {
      if (/grok|açıkla|acikla|explain/i.test(svg.getAttribute("aria-label"))) {
        return svg.closest("button, [role='button']") || svg;
      }
    }

    // 3. Action bar (div[role='group']) search for any Grok button
    const group = tweet.querySelector("div[role='group']");
    if (group) {
      const groupGrok = group.querySelector("[data-testid*='grok' i], [aria-label*='grok' i], [aria-label*='açıkla' i], [aria-label*='explain' i]");
      if (groupGrok) return groupGrok.closest("button, [role='button']") || groupGrok;
    }

    return null;
  }

  /**
   * Helper: Resolve exact X / Twitter status URL
   */
  function findTwitterTweetUrl(tweetEl) {
    if (!tweetEl) return null;

    // 1. Time element link (canonical tweet permalink: <a href="/user/status/123..."><time ...></time></a>)
    const timeEl = tweetEl.querySelector("time");
    if (timeEl) {
      const parentA = timeEl.closest("a");
      if (parentA && parentA.href && /\/status\/\d+/.test(parentA.href)) {
        return parentA.href;
      }
    }
    // 1b. The newer site: the date link has an id ending in "-time"
    const timeLink = tweetEl.querySelector("a[id$='-time'][href*='/status/']");
    if (timeLink && /\/status\/\d+/.test(timeLink.href)) return timeLink.href;

    // 2. Query all links inside the tweet that point to a status
    const anchors = Array.from(tweetEl.querySelectorAll("a[href*='/status/']"));
    for (const a of anchors) {
      const h = a.getAttribute("href") || a.href || "";
      const m = h.match(/\/([a-zA-Z0-9_]+)\/status\/(\d{15,22})/);
      if (m && m[2]) {
        return `https://x.com/${m[1]}/status/${m[2]}`;
      }
    }

    // 3. Tweet id annotated by the page-world bridge
    annotateFromPageWorld();
    const taggedTweet = tweetEl.getAttribute("data-clip-id") ? tweetEl : tweetEl.querySelector("[data-clip-id]");
    const taggedId = taggedTweet ? taggedTweet.getAttribute("data-clip-id") : null;
    if (taggedId && /^\d{15,22}$/.test(taggedId)) {
      return `https://x.com/i/status/${taggedId}`;
    }

    // 3b. Inspect React Fiber on tweetEl for tweet id (only works when running in the page world)
    try {
      let cur = tweetEl;
      for (let step = 0; step < 6 && cur; step++) {
        const fiberKey = Object.keys(cur).find(k => k.startsWith("__reactFiber$") || k.startsWith("__reactProps$"));
        if (fiberKey && cur[fiberKey]) {
          let f = cur[fiberKey];
          for (let depth = 0; depth < 8 && f; depth++) {
            const props = f.memoizedProps || f.props;
            if (props) {
              const s = JSON.stringify(props, (k, v) => (typeof v === 'string' || typeof v === 'number' ? v : (typeof v === 'object' && v !== null && k !== 'children' ? v : undefined)));
              const m = s && s.match(/"(?:id_str|rest_id|tweet_id)":"(\d{15,22})"/);
              if (m && m[1]) {
                return `https://x.com/i/status/${m[1]}`;
              }
            }
            f = f.return;
          }
        }
        cur = cur.parentElement;
      }
    } catch (_) {}

    // 4. Current page address if on a tweet status page
    if (/\/status\/\d+/.test(window.location.href)) {
      const m = window.location.href.match(/https?:\/\/(?:www\.)?(?:twitter|x)\.com\/[^\/]+\/status\/(\d+)/);
      if (m) return m[0];
    }

    return null;
  }

  /**
   * 4. X / Twitter Adapter (Clean #350842 Pill Button placed directly to the LEFT of Grok logo)
   */
  function handleTwitter() {
    if (!window.location.hostname.includes("x.com") && !window.location.hostname.includes("twitter.com")) return;

    const tweets = document.querySelectorAll("article[data-testid='tweet'], article[role='article'], article");
    tweets.forEach(tweet => {
      // A tweet nested inside another tweet article is handled by the outer one
      if (tweet.parentElement && tweet.parentElement.closest("article")) return;

      // A post with photos and videos gets one button for each kind
      const videoEl = tweet.querySelector("video");
      if (videoEl && !tweet.querySelector(".clip-x-action-wrapper:not(.clip-photo)")) addTweetButton(tweet, videoEl);
      const photoBtn = tweet.querySelector(".clip-x-action-wrapper.clip-photo");
      const hasPhotos = photosIn(tweet).length > 0;
      if (hasPhotos && !photoBtn) addTweetButton(tweet, null);
      else if (!hasPhotos && photoBtn) photoBtn.remove();   // it was the cover of a video that loaded later
    });
    handleXMediaViewer();
  }

  // reply/like/repost in X's action bar: data-testid in the older site, data-engagement-action in the newer one
  const X_BAR_ITEM = "[data-testid='reply'], [data-testid='like'], [data-testid='unlike'], [data-testid='retweet'], " +
    "[data-engagement-action='reply'], [data-engagement-action='like'], [data-engagement-action='retweet']";

  /** The action bar (reply, repost, like…) among the groups in root that pass keep. */
  function xBar(root, keep) {
    const groups = Array.from(root.querySelectorAll("div[role='group']")).filter(keep);
    return groups.find((g) => g.querySelector(X_BAR_ITEM)) || groups[0] || null;
  }

  /**
   * The full-screen media viewer (…/status/123/video/1, …/photo/1): the video sits outside any
   * post, so the posts' buttons never see it. One button goes into the bar under the video.
   */
  function handleXMediaViewer() {
    const dialog = document.querySelector("[role='dialog'][aria-modal='true']");
    const route = window.location.pathname.match(/\/status\/(\d{15,22})\/(video|photo)\/(\d+)/);
    const old = document.querySelector(".clip-x-modal");
    const videos = dialog && route ? Array.from(dialog.querySelectorAll("video")).filter((v) => !v.closest("article")) : [];
    if (!videos.length) { if (old) old.remove(); return; }
    if (old && dialog.contains(old)) return;
    if (old) old.remove();
    const bar = xBar(dialog, (g) => !g.closest("article"));
    if (!bar) return;

    const btnWrapper = document.createElement("div");
    btnWrapper.className = "clip-x-action-wrapper clip-x-modal";
    if (!isCompanionActive) btnWrapper.classList.add("clip-paused");
    btnWrapper.title = isCompanionActive ? ACTIVE_HINT() : PAUSED_HINT();
    btnWrapper.setAttribute("role", "button");
    btnWrapper.setAttribute("aria-label", T("copyAria"));
    btnWrapper.innerHTML = `<div class="clip-x-action-circle"><span class="clip-x-icon">${ICONS.scissors}</span></div>`;
    btnWrapper.addEventListener("pointerdown", (e) => e.stopPropagation());
    btnWrapper.addEventListener("mousedown", (e) => e.stopPropagation());
    btnWrapper.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      // read again on click: the viewer's arrows change the address without a new page
      const now = window.location.pathname.match(/\/status\/(\d{15,22})\/(video|photo)\/(\d+)/);
      const shown = Array.from(dialog.querySelectorAll("video")).filter((v) => !v.closest("article"));
      const video = shown.find((v) => !v.paused && !v.ended) || shown[0];
      if (!now || !video) { showDynamicIslandMessage(T("tweetNotFound")); return; }
      const exactUrl = `https://x.com/i/status/${now[1]}` + (now[2] === "video" ? `/video/${now[3]}` : "");
      triggerCapture(btnWrapper, video, "x", exactUrl);
    });
    placeInXBar(bar, btnWrapper);
  }

  /** Which of the post's photos/videos this is ("…/status/1/video/2"); null when it has only one. */
  function tweetMediaIndex(tweet, video) {
    const photos = photosIn(tweet);
    const quoted = (el) => { const q = el.closest("div[role='link']"); return !!q && tweet.contains(q); };
    const items = Array.from(tweet.querySelectorAll("video, img")).filter((el) => (el.tagName === "VIDEO" || photos.includes(el)) && !quoted(el));
    const i = items.indexOf(video);
    const gif = /\/tweet_video\//.test(video.currentSrc || video.src || "");
    return items.length > 1 && i >= 0 && !gif ? i + 1 : null;
  }

  /** videoEl: the post's video; null = the button for its photos */
  function addTweetButton(tweet, videoEl) {
    // X drops posts that are far off the screen and builds them anew on the way back
    const status = videoEl && busyIsLost() ? (String(findTwitterTweetUrl(tweet) || "").match(/\/status\/(\d+)/) || [])[1] : null;
    const busy = status && lostBusyButton("clip-x-action-wrapper", (u) => (u.match(/\/status\/(\d+)/) || [])[1] === status);
    if (busy && !busy.classList.contains("clip-x-modal")) { placeTweetButton(tweet, busy); return; }
    const btnWrapper = document.createElement("div");
    btnWrapper.className = "clip-x-action-wrapper";
    if (!isCompanionActive) btnWrapper.classList.add("clip-paused");
    btnWrapper.title = isCompanionActive ? ACTIVE_HINT() : PAUSED_HINT();
    btnWrapper.setAttribute("role", "button");
    btnWrapper.setAttribute("aria-label", T("copyAria"));
    btnWrapper.innerHTML = `
      <div class="clip-x-action-circle">
        <span class="clip-x-icon">${ICONS.scissors}</span>
      </div>
    `;

    btnWrapper.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.stopImmediatePropagation(); }, { capture: true });
    btnWrapper.addEventListener("mousedown", (e) => { e.stopPropagation(); e.stopImmediatePropagation(); }, { capture: true });
    btnWrapper.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      if (!videoEl) { copyShownPhotos(btnWrapper, shownPhotos(tweet)); return; }
      // several videos: the one that plays, else the first
      const videos = Array.from(tweet.querySelectorAll("video"));
      const video = videos.find((v) => !v.paused && !v.ended) || videos[0] || videoEl;
      let exactUrl = findTwitterTweetUrl(tweet);
      const index = exactUrl && tweetMediaIndex(tweet, video);
      const base = index && exactUrl.match(/^https?:\/\/[^/]+\/[^/]+\/status\/\d+/);
      if (base) exactUrl = `${base[0]}/video/${index}`;

      if (!exactUrl) {
        showDynamicIslandMessage(T("tweetNotFound"));
        return;
      }

      triggerCapture(btnWrapper, video, "x", exactUrl);
    }, { capture: true });

    if (!videoEl) {
      btnWrapper.__klipsPhotos = () => shownPhotos(tweet);
      setPhotoLook(btnWrapper, true);
    }
    placeTweetButton(tweet, btnWrapper);
  }

  function placeTweetButton(tweet, btnWrapper) {
    // An icon in the post's header, left of Grok ("Explain this post"); the action bar when the post has no Grok
    const grokEl = findGrokElement(tweet);
    const grokBar = grokEl && grokEl.closest("div[role='group']");
    if (grokEl && !grokBar) {
      let targetUnit = grokEl.closest("button, [role='button']") || grokEl;
      if (targetUnit.parentElement && targetUnit.parentElement.childElementCount === 1 && targetUnit.parentElement !== tweet) {
        targetUnit = targetUnit.parentElement;
      }
      btnWrapper.classList.add("clip-x-head");
      targetUnit.insertAdjacentElement("beforebegin", btnWrapper);
      return;
    }
    // only a real action bar: a bare role=group can be the video player's own controls
    const group = xBar(tweet, (g) => g.closest("article") === tweet && !!g.querySelector(X_BAR_ITEM));
    if (group) placeInXBar(group, btnWrapper);
  }

  /** Puts the button into an X action bar, before Bookmark/Share. */
  function placeInXBar(group, btnWrapper) {
    const shareOrBookmark = group.querySelector(
      "[data-testid='bookmark'], [data-testid='removeBookmark'], [data-engagement-action='bookmark'], [data-engagement-action='share'], " +
      "[aria-label*='Share' i], [aria-label*='Paylaş' i], [data-testid='share']"
    );
    if (shareOrBookmark) {
      // Walk up to the toolbar's direct child so the pill becomes its own toolbar item
      let itemWrapper = shareOrBookmark;
      while (itemWrapper.parentElement && itemWrapper.parentElement !== group) {
        itemWrapper = itemWrapper.parentElement;
      }
      if (itemWrapper.parentElement === group) group.insertBefore(btnWrapper, itemWrapper);
      else group.appendChild(btnWrapper);
    } else if (group.lastElementChild) {
      group.insertBefore(btnWrapper, group.lastElementChild);
    } else {
      group.appendChild(btnWrapper);
    }
  }

  // #not-in-store
  /**
   * Helper: Resolve exact YouTube Shorts URL
   */
  function findYouTubeShortsUrl(reel, videoEl) {
    // 1. Direct shortcode in window.location (e.g. /shorts/v3cWqK-4X3c)
    const m = window.location.pathname.match(/\/shorts\/([a-zA-Z0-9_-]{11})/);
    if (m && m[1]) {
      // If reel is active or only one reel on page, current URL is exact
      if (!reel || reel.hasAttribute("is-active") || document.querySelectorAll("ytd-reel-video-renderer").length <= 1) {
        return `https://www.youtube.com/shorts/${m[1]}`;
      }
    }

    // 2. Check reel container anchors with /shorts/
    if (reel) {
      const anchors = reel.querySelectorAll("a[href*='/shorts/']");
      for (const a of anchors) {
        const h = a.getAttribute("href") || a.href || "";
        const match = h.match(/\/shorts\/([a-zA-Z0-9_-]{11})/);
        if (match && match[1]) {
          return `https://www.youtube.com/shorts/${match[1]}`;
        }
      }

      // Check data attributes or id
      const dataId = reel.getAttribute("data-video-id");
      if (dataId && /^[a-zA-Z0-9_-]{11}$/.test(dataId)) {
        return `https://www.youtube.com/shorts/${dataId}`;
      }
    }

    // 3. Check active reel renderer in DOM
    const activeReel = document.querySelector("ytd-reel-video-renderer[is-active]");
    if (activeReel) {
      const a = activeReel.querySelector("a[href*='/shorts/']");
      if (a) {
        const match = (a.getAttribute("href") || a.href || "").match(/\/shorts\/([a-zA-Z0-9_-]{11})/);
        if (match && match[1]) return `https://www.youtube.com/shorts/${match[1]}`;
      }
    }

    // 4. Fallback to window.location
    if (window.location.href.includes("/shorts/")) {
      const clean = window.location.href.match(/https?:\/\/(?:www\.)?youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/);
      if (clean) return clean[0];
      return window.location.href.split("?")[0];
    }

    return window.location.href;
  }

  // #end
  /**
   * Helper: Format seconds to MM:SS or HH:MM:SS
   */
  function formatTime(seconds) {
    if (isNaN(seconds) || seconds < 0) seconds = 0;
    const s = Math.floor(seconds);
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;
    if (hrs > 0) {
      return `${hrs.toString().padStart(2, "0")}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
    }
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  }

  /**
   * Timer-style mask for the range inputs: keep only digits and fill them from the right as
   * SS, then MM, then H — "2" → 00:02, "130" → 01:30, "0200" (colon deleted from 02:00) → 02:00.
   */
  function maskTimeDigits(value) {
    const d = String(value).replace(/\D/g, "").replace(/^0+/, "").slice(-6);
    const ss = d.slice(-2).padStart(2, "0");
    const mm = d.slice(-4, -2).padStart(2, "0");
    const hh = d.slice(0, -4);
    return hh ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  /**
   * Helper: Parse MM:SS or HH:MM:SS or raw seconds to float seconds
   */
  function parseTimeToSeconds(str) {
    if (typeof str === "number") return str;
    if (!str) return 0;
    const t = String(str).trim();
    // Digits only (colon deleted, or typed like a timer): last two digits are seconds,
    // the two before are minutes — "200" is 2:00, never 200 seconds.
    if (/^\d{3,6}$/.test(t)) return parseTimeToSeconds(maskTimeDigits(t));
    const parts = t.split(":").map(p => parseFloat(p) || 0);
    if (parts.length === 3) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    } else if (parts.length === 2) {
      return parts[0] * 60 + parts[1];
    } else if (parts.length === 1) {
      return parts[0];
    }
    return 0;
  }

  // #not-in-store
  /**
   * 5. YouTube Shorts Adapter (Strictly restricted to /shorts/ URLs)
   */
  function handleYouTubeShorts() {
    if (!window.location.hostname.includes("youtube.com")) return;

    // STRICT: Only run when actively on a YouTube Shorts page URL
    const isShortsPage = window.location.pathname.startsWith("/shorts") || window.location.href.includes("/shorts/");
    if (!isShortsPage) {
      document.querySelectorAll(".clip-shorts-action-wrapper").forEach(el => el.remove());
      return;
    }

    // Clean up any rogue buttons that were mistakenly injected into actual comment boxes
    document.querySelectorAll(
      "#comments .clip-shorts-action-wrapper, " +
      "ytd-comments .clip-shorts-action-wrapper, " +
      "ytd-comment-view-model .clip-shorts-action-wrapper, " +
      "ytd-comment-thread-renderer .clip-shorts-action-wrapper, " +
      "ytd-comment-renderer .clip-shorts-action-wrapper"
    ).forEach(el => el.remove());

    const isCommentSection = (el) => el.closest(
      "#comments, ytd-comments, ytd-comment-view-model, ytd-comment-thread-renderer, ytd-comment-renderer, #comment-section-renderer"
    );

    // Strategy 1: Target Like button inside Shorts action bar (Primary & most reliable)
    const likeButtons = document.querySelectorAll(
      // 2025+ Shorts layout: action column is <reel-action-bar-view-model> (no #actions id)
      "ytd-reel-video-renderer reel-action-bar-view-model > like-button-view-model, " +
      "ytd-shorts reel-action-bar-view-model > like-button-view-model, " +
      "ytd-shorts #actions like-button-view-model, " +
      "ytd-shorts #actions ytd-like-button-renderer, " +
      "ytd-shorts #actions #like-button, " +
      "ytd-reel-video-renderer #actions like-button-view-model, " +
      "ytd-reel-video-renderer #actions ytd-like-button-renderer, " +
      "ytd-reel-video-renderer #actions #like-button, " +
      "ytd-reel-player-overlay-renderer #actions like-button-view-model, " +
      "ytd-reel-player-overlay-renderer #actions #like-button, " +
      "ytd-reel-video-renderer like-button-view-model, " +
      "ytd-shorts like-button-view-model"
    );

    likeButtons.forEach(likeBtn => {
      if (isCommentSection(likeBtn)) return;
      // The player itself also contains a like-button-view-model (overlay); never attach there
      if (likeBtn.closest("#movie_player, .html5-video-player")) return;
      const parent = likeBtn.parentElement;
      const there = parent && parent.querySelector(".clip-shorts-action-wrapper");
      if (!parent || (there && !canSwapForBusy(there))) return;

      const reel = likeBtn.closest("ytd-reel-video-renderer, ytd-shorts") || document;
      const busy = lostBusyButton("clip-shorts-action-wrapper", findYouTubeShortsUrl(reel));
      // the row came a moment before the address changed, and got a fresh button
      if (there) { if (busy) there.replaceWith(busy); return; }
      if (busy) { likeBtn.insertAdjacentElement("beforebegin", busy); return; }
      const videoEl = reel.querySelector ? reel.querySelector("video") : document.querySelector("video");

      const btnWrapper = document.createElement("div");
      btnWrapper.className = "clip-shorts-action-wrapper";
      if (!isCompanionActive) btnWrapper.classList.add("clip-paused");
      btnWrapper.title = isCompanionActive
        ? T("copyShort")
        : T("offHint");
      btnWrapper.innerHTML = `
        <div class="clip-shorts-action-circle" title="${T("copyTitle")}">${ICONS.scissors}</div>
      `;

      btnWrapper.addEventListener("pointerdown", (e) => e.stopPropagation());
      btnWrapper.addEventListener("mousedown", (e) => e.stopPropagation());
      btnWrapper.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();

        const curVideo = (reel.querySelector ? reel.querySelector("video") : null) || videoEl || document.querySelector("video");
        const exactUrl = findYouTubeShortsUrl(reel, curVideo);
        console.log("⚡ [KLIPS] YouTube Shorts captured URL:", exactUrl);

        triggerCapture(btnWrapper, curVideo, "shorts", exactUrl);
      });

      likeBtn.insertAdjacentElement("beforebegin", btnWrapper);
    });

    // Strategy 2: Target #actions containers on Shorts (Fallback if like button selector changes)
    const actionContainers = document.querySelectorAll(
      "ytd-shorts #actions, " +
      "ytd-reel-video-renderer #actions, " +
      "ytd-reel-player-overlay-renderer #actions, " +
      "#actions.ytd-reel-player-overlay-renderer, " +
      "#reel-actions"
    );

    actionContainers.forEach(container => {
      if (isCommentSection(container)) return;
      if (container.querySelector(".clip-shorts-action-wrapper")) return;
      // Strategy 1 already placed a button for this reel (new layout has no #actions wrapper around it)
      const reelHost = container.closest("ytd-reel-video-renderer");
      if (reelHost && reelHost.querySelector(".clip-shorts-action-wrapper")) return;

      const reel = container.closest("ytd-reel-video-renderer, ytd-shorts") || document;
      const busy = lostBusyButton("clip-shorts-action-wrapper", findYouTubeShortsUrl(reel));
      if (busy) { container.prepend(busy); return; }
      const videoEl = reel.querySelector ? reel.querySelector("video") : document.querySelector("video");

      const btnWrapper = document.createElement("div");
      btnWrapper.className = "clip-shorts-action-wrapper";
      if (!isCompanionActive) btnWrapper.classList.add("clip-paused");
      btnWrapper.title = isCompanionActive
        ? T("copyShort")
        : T("offHint");
      btnWrapper.innerHTML = `
        <div class="clip-shorts-action-circle" title="${T("copyTitle")}">${ICONS.scissors}</div>
      `;

      btnWrapper.addEventListener("pointerdown", (e) => e.stopPropagation());
      btnWrapper.addEventListener("mousedown", (e) => e.stopPropagation());
      btnWrapper.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();

        const curVideo = (reel.querySelector ? reel.querySelector("video") : null) || videoEl || document.querySelector("video");
        const exactUrl = findYouTubeShortsUrl(reel, curVideo);
        console.log("⚡ [KLIPS] YouTube Shorts captured URL:", exactUrl);

        triggerCapture(btnWrapper, curVideo, "shorts", exactUrl);
      });

      if (container.firstElementChild) {
        container.insertBefore(btnWrapper, container.firstElementChild);
      } else {
        container.appendChild(btnWrapper);
      }
    });
  }

  /**
   * 6. YouTube Horizontal Video Adapter (/watch)
   * Places a 100% native-matching pill button right next to the Like/Dislike segmented button.
   * Clicking it opens a compact, floating trimmer flyout panel to select time and copy to clipboard.
   */
  function handleYouTubeWatch() {
    if (!window.location.hostname.includes("youtube.com")) return;

    const isWatch = window.location.pathname.startsWith("/watch") || window.location.search.includes("v=");
    if (!isWatch) {
      document.querySelectorAll(".clip-yt-watch-btn-wrapper").forEach(el => el.remove());
      return;
    }

    // Clean up any stray Shorts buttons that shouldn't be here
    document.querySelectorAll(".clip-shorts-action-wrapper").forEach(el => el.remove());

    // Also remove any KLIPS buttons that ended up inside the comments section (failsafe)
    document.querySelectorAll("#comments .clip-yt-watch-btn-wrapper, ytd-comments .clip-yt-watch-btn-wrapper, ytd-comment-thread-renderer .clip-yt-watch-btn-wrapper, ytd-comment-renderer .clip-yt-watch-btn-wrapper").forEach(el => el.remove());

    // STRICT: Only target the video-level action bar — NEVER comment section buttons
    // ytd-watch-metadata is the metadata panel below the video (title + actions), never inside comments
    const topLevelButtons = (
      document.querySelector("ytd-watch-metadata #top-level-buttons-computed") ||
      document.querySelector("ytd-watch-flexy #top-level-buttons-computed") ||
      document.querySelector("#above-the-fold #top-level-buttons-computed") ||
      document.querySelector("#meta #top-level-buttons-computed")
    );

    // Extra guard: must be a descendant of the main watch page metadata, never inside ytd-comments
    if (!topLevelButtons) return;
    if (topLevelButtons.closest("ytd-comments, ytd-comment-thread-renderer, ytd-comment-renderer, #comments")) return;

    // Check if button already injected
    if (topLevelButtons.querySelector(".clip-yt-watch-btn-wrapper")) return;

    // Find Like/Dislike segmented button
    const likeSegment = topLevelButtons.querySelector(
      "segmented-like-dislike-button-view-model, " +
      "ytd-segmented-like-dislike-button-renderer, " +
      "like-button-view-model, " +
      "#segmented-like-button"
    );

    const watchId = new URLSearchParams(window.location.search).get("v");
    const busy = watchId && lostBusyButton("clip-yt-watch-btn-wrapper", `https://www.youtube.com/watch?v=${watchId}`);
    if (busy) {
      const next = Array.from(topLevelButtons.children).find((c) => likeSegment && c.contains(likeSegment));
      topLevelButtons.insertBefore(busy, next || topLevelButtons.firstChild);
      return;
    }

    const btnWrapper = document.createElement("div");
    btnWrapper.className = "clip-yt-watch-btn-wrapper";

    btnWrapper.addEventListener("pointerdown", (e) => e.stopPropagation());
    btnWrapper.addEventListener("mousedown", (e) => e.stopPropagation());
    btnWrapper.addEventListener("click", (e) => e.stopPropagation());

    const watchBtn = document.createElement("button");
    watchBtn.className = "clip-yt-watch-btn";
    if (!isCompanionActive) watchBtn.classList.add("clip-paused");
    watchBtn.setAttribute("type", "button");
    watchBtn.setAttribute("aria-label", T("clipBtnAria"));
    watchBtn.title = T("clipBtnTitle");
    watchBtn.innerHTML = `
      <span class="clip-yt-watch-icon">${ICONS.scissors}</span>
      <span class="clip-yt-watch-label">${T("clipBtn")}</span>
    `;

    watchBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
    watchBtn.addEventListener("mousedown", (e) => e.stopPropagation());
    watchBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleYouTubeWatchTrimmer(btnWrapper);
    });

    btnWrapper.appendChild(watchBtn);

    // Place directly to the LEFT of the Like/Dislike segmented button
    if (likeSegment) {
      let targetChild = likeSegment;
      while (targetChild && targetChild.parentElement && targetChild.parentElement !== topLevelButtons) {
        targetChild = targetChild.parentElement;
      }
      if (targetChild && targetChild.parentElement === topLevelButtons) {
        targetChild.insertAdjacentElement("beforebegin", btnWrapper);
      } else {
        topLevelButtons.insertAdjacentElement("afterbegin", btnWrapper);
      }
    } else {
      topLevelButtons.insertAdjacentElement("afterbegin", btnWrapper);
    }
  }

  // #end
  /**
   * Twitch / Kick: a "Klip Al" button in the channel header, LEFT of Follow (like YouTube's next
   * to Like). It opens the same panel: on a live broadcast "the last 15 s – 2 min", on a past
   * broadcast (VOD) a start–end range.
   */
  function handleStreamHeaderClipButton() {
    const h = window.location.hostname;
    if (!/(^|\.)(twitch\.tv|kick\.com)$/.test(h)) return;

    const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const textOf = (el) => (el.textContent || "").replace(/\s+/g, " ").trim();
    let follow = null;
    let subscribe = null;
    if (h.includes("twitch.tv")) {
      follow = document.querySelector("button[data-a-target='follow-button'], button[data-a-target='unfollow-button']");
      subscribe = document.querySelector("button[data-a-target='subscribe-button'], button[data-a-target='subscribed-button']");
    } else {
      const buttons = Array.from(document.querySelectorAll("button")).filter(visible);
      // Kick renders the header twice (desktop and narrow layouts, one hidden): take the visible
      // one by its test id, which stays the same when followed or in another language
      follow = buttons.find(b => /^(un)?follow(ing)?-button$/i.test(b.getAttribute("data-testid") || ""))
        || buttons.find(b => /^(takip et|takibi bırak|takip ediliyor|follow|unfollow|following)$/i.test(textOf(b)));
      subscribe = buttons.find(b => /^(abone ol|abonesin|subscribe|subscribed|gift)$/i.test(textOf(b)));
    }
    // never in the chat column
    if (follow && follow.closest("[data-a-target='chat-scroller'], #chatroom, [class*='chat' i] aside")) follow = null;

    const existing = document.querySelector(".clip-stream-header-wrapper");
    if (!follow || !visible(follow)) {
      if (existing) existing.remove();
      return;
    }

    // The header item holding Follow: walk up until the parent also holds Subscribe (same row)
    let item = follow;
    if (subscribe) {
      while (item.parentElement && !item.parentElement.contains(subscribe) && item.parentElement !== document.body) {
        item = item.parentElement;
      }
    }
    // Look like the site's own buttons: copy Follow's size, corners, padding and type
    const matchSiteButton = (btn) => {
      const cs = getComputedStyle(follow);
      for (const prop of ["height", "border-radius", "padding-left", "padding-right", "font-size", "font-weight", "font-family", "line-height", "letter-spacing"]) {
        const v = cs.getPropertyValue(prop);
        if (v && v !== "normal" && v !== "auto") btn.style.setProperty(prop, v, "important");
      }
      btn.style.setProperty("min-height", cs.height, "important");
      // Twitch pads the label inside a child, not the button: keep the text off the edges
      for (const side of ["padding-left", "padding-right"]) {
        if ((parseFloat(cs.getPropertyValue(side)) || 0) < 10) btn.style.setProperty(side, "12px", "important");
      }
    };
    if (existing && existing.nextElementSibling === item) {
      const btn = existing.querySelector(".clip-yt-watch-btn");
      if (btn && !btn.__klipsStyled) { matchSiteButton(btn); btn.__klipsStyled = true; }
      return;
    }
    if (existing) existing.remove();

    const btnWrapper = document.createElement("div");
    btnWrapper.className = "clip-yt-watch-btn-wrapper clip-stream-header-wrapper";
    for (const t of ["pointerdown", "mousedown", "click"]) btnWrapper.addEventListener(t, (e) => e.stopPropagation());
    const watchBtn = document.createElement("button");
    watchBtn.className = "clip-yt-watch-btn";
    if (!isCompanionActive) watchBtn.classList.add("clip-paused");
    watchBtn.type = "button";
    watchBtn.setAttribute("aria-label", T("clipBtnAria"));
    watchBtn.title = T("clipLiveBtnTitle");
    watchBtn.innerHTML = `<span class="clip-yt-watch-icon">${ICONS.scissors}</span><span class="clip-yt-watch-label">${T("clipBtn")}</span>`;
    watchBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleYouTubeWatchTrimmer(btnWrapper);
    });
    btnWrapper.appendChild(watchBtn);
    item.insertAdjacentElement("beforebegin", btnWrapper);
    matchSiteButton(watchBtn);
    watchBtn.__klipsStyled = true;
  }

  /**
   * A small "Klip" pill for a post's own action row (LinkedIn: right of Send; Reddit: next to
   * Share). Styled inline: on Reddit it lives inside the post's shadow DOM, where content.css
   * doesn't reach.
   */
  function makeInlineClipButton({ height = 32, fontSize = 13, radius = 999, photo = false } = {}) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "clip-inline-action";
    btn.setAttribute("aria-label", T("copyVideoAria"));
    btn.title = isCompanionActive ? ACTIVE_HINT() : PAUSED_HINT();
    btn.style.cssText = [
      "display:inline-flex", "align-items:center", "justify-content:center", "gap:5px",
      `height:${height}px`, "min-height:0", "padding:0 12px 0 9px", "margin:0 0 0 4px", "border:0",
      `border-radius:${radius}px`, photo ? "background:#111" : "background:linear-gradient(135deg,#3b1046,#9c3f82)", "color:#fff",
      "font:inherit", `font-size:${fontSize}px`, "font-weight:600", "line-height:1", "cursor:pointer",
      "white-space:nowrap", "flex:0 0 auto", "width:max-content", "box-sizing:border-box",
      photo ? "box-shadow:inset 0 0 0 1px rgba(255,255,255,.22)" : "box-shadow:inset 0 1px 0 rgba(255,255,255,.18)", "vertical-align:middle", "align-self:center",
      // above the card-wide "open post" link (Reddit lays one over the whole post in feeds)
      "position:relative", "z-index:3", "pointer-events:auto",
      isCompanionActive || photo ? "" : "opacity:.45",
    ].filter(Boolean).join(";");
    btn.innerHTML = `<span class="clip-inline-icon" style="display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px">${ICONS.scissors.replace('width="17" height="17"', 'width="15" height="15"')}</span><span>Klip</span>`;
    if (photo) setPhotoLook(btn, true);
    // keep presses away from the post (Reddit opens the post / LinkedIn the video on click)
    for (const t of ["pointerdown", "mousedown", "mouseup", "touchstart"]) {
      btn.addEventListener(t, (e) => { e.stopPropagation(); e.stopImmediatePropagation(); }, { capture: true });
    }
    return btn;
  }

  // Inline Klip pills are handled at the very first moment a click exists (window, capture
  // phase): Reddit/LinkedIn have their own listeners higher up that would otherwise open the
  // post before the button's own listener ever ran. composedPath() sees into shadow roots.
  for (const type of ["click", "auxclick", "pointerup", "mouseup"]) {
    on(window, type, (e) => {
      const btn = e.composedPath && e.composedPath().find(n => n && n.classList && n.classList.contains("clip-inline-action"));
      if (!btn) return;
      // This runs before the document listener that ends a long-press, and stops the event: end it
      // here, or every plain click opened the KLIPS menu 550 ms later.
      cancelPress();
      e.preventDefault();
      e.stopImmediatePropagation();
      if (type === "click" && typeof btn.__klipsAction === "function") btn.__klipsAction();
    }, true);
  }

  /**
   * Line the pill up with its neighbour (Share / Send) by measuring both: rows mix inline and
   * flex items and baseline rules, so on Reddit's post page it sat a few pixels lower.
   */
  function alignWith(btn, neighbour, prev = null) {
    const fix = () => {
      if (!btn.isConnected || !neighbour.isConnected) return;
      const a = neighbour.getBoundingClientRect(), b = btn.getBoundingClientRect();
      if (!a.height || !b.height) return;
      const delta = (a.top + a.height / 2) - (b.top + b.height / 2);
      if (Math.abs(delta) >= 0.5) {
        const cur = parseFloat(btn.style.top) || 0;
        btn.style.top = `${cur + delta}px`;   // position:relative → shifts only the pill
      }
      // Same space on the left as between the site's own buttons
      if (prev) {
        const want = typeof prev === "function" ? prev() : (prev.isConnected ? a.left - prev.getBoundingClientRect().right : null);
        if (want != null && want >= 0 && want < 40) {
          const have = b.left - a.right;
          const ml = parseFloat(getComputedStyle(btn).marginLeft) || 0;   // the stylesheet's 4px counts too
          if (Math.abs(want - have) >= 0.5) btn.style.marginLeft = `${Math.max(0, ml + want - have)}px`;
        }
      }
    };
    requestAnimationFrame(() => { fix(); setTimeout(fix, 400); });
    // the row re-renders later (counts load, fonts swap, the window narrows): measure again
    try {
      const row = btn.parentElement;
      if (row && typeof ResizeObserver === "function") {
        let raf = 0;
        const ro = new ResizeObserver(() => {
          if (!btn.isConnected) { ro.disconnect(); return; }
          cancelAnimationFrame(raf); raf = requestAnimationFrame(fix);
        });
        ro.observe(row);
        ro.observe(neighbour);
      }
    } catch (_) {}
  }

  /** The child of `row` that contains `el` (or null). */
  function rowChildOf(row, el) {
    let item = el;
    while (item && item.parentElement !== row) item = item.parentElement;
    return item;
  }

  /** LinkedIn: KLIPS right of the post's Send button (Like · Comment · Repost · Send). */
  function handleLinkedInActionBars() {
    if (!/(^|\.)linkedin\.com$/.test(window.location.hostname)) return;
    const site = GENERIC_SITES.find(s => s.name === "linkedin");
    const label = (b) => `${b.getAttribute("aria-label") || ""} ${b.textContent || ""}`.trim();
    // videos first: a post with both gets the button of its video
    for (const video of [...document.querySelectorAll("video"), ...photosIn(document.body)]) {
      const isPhoto = video.tagName === "IMG";
      const r = video.getBoundingClientRect();
      if (r.width < 160 || r.height < 120) continue;
      const card = linkedInCard(video);
      const existing = card && card.querySelector(".clip-inline-action");
      if (existing && !isPhoto && existing.classList.contains("clip-photo")) existing.remove();   // the video came later
      else if (!card || existing) continue;
      // Send is an <a aria-label="Gönder"> on the new feed, a <button> on the old one
      const buttons = Array.from(card.querySelectorAll("button, a[aria-label], [role='button']"))
        .filter(b => !b.closest("form, .comments-comment-box, [class*='comment-box']") && !b.contains(video));
      const send = buttons.filter(b => /^(gönder|send)\b|\b(gönder|send)$/i.test(label(b)) || /send-privately|send/i.test(b.getAttribute("data-control-name") || "")).pop();
      const like = buttons.find(b => /beğen|like|react|tepki düğmesi/i.test(label(b)));
      if (!send) continue;
      // the action row = the nearest ancestor of Send that also holds Like
      let row = send.parentElement;
      while (row && row !== card && !(like && row.contains(like))) row = row.parentElement;
      const item = row && row !== card ? rowChildOf(row, send) : send;
      // LinkedIn's actions are icon buttons with 44 px hit areas: a compact pill reads as one of
      // them, a 40 px one looked like a banner
      const btn = makeInlineClipButton({ height: 30, fontSize: 13, photo: isPhoto });
      btn.style.setProperty("padding", "0 11px 0 9px");
      btn.style.setProperty("gap", "5px");
      btn.style.setProperty("margin-left", "4px");
      if (isPhoto) btn.__klipsPhotos = () => shownPhotos(card);
      btn.__klipsAction = isPhoto ? () => copyShownPhotos(btn, shownPhotos(card)) : () => {
        const url = resolveGenericUrl(site, video);
        console.log("⚡ [KLIPS] linkedin resolved URL:", url);
        // Only a feed page URL means the video's own file wasn't found (yt-dlp can't read the feed)
        if (!/licdn\.com|\/(posts|feed\/update)\//.test(url)) {
          showDynamicIslandMessage(T("linkedinNotFound"));
          return;
        }
        triggerCapture(btn, video, "linkedin", url);
      };
      item.insertAdjacentElement("afterend", btn);
      alignWith(btn, send);
    }
  }

  /** Reddit: KLIPS next to the post's Share button (inside shreddit-post's shadow root). */
  function handleRedditActionBars() {
    if (!/(^|\.)reddit\.com$/.test(window.location.hostname)) return;
    const site = GENERIC_SITES.find(s => s.name === "reddit");
    for (const post of document.querySelectorAll("shreddit-post")) {
      const player = post.querySelector("shreddit-player-2, shreddit-player") || (post.querySelector("video") && post);
      const isPhoto = !player && photosIn(post).length > 0;
      if (!player && !isPhoto) continue;
      const roots = [post, post.shadowRoot].filter(Boolean);
      const existing = roots.map(r => r.querySelector(".clip-inline-action")).find(Boolean);
      if (existing && player && existing.classList.contains("clip-photo")) existing.remove();   // the player came later
      else if (existing) continue;
      let share = null;
      for (const root of roots) {
        share = root.querySelector("shreddit-post-share-button, [data-testid='share-button'], button[aria-label*='share' i], button[aria-label*='paylaş' i]")
          || Array.from(root.querySelectorAll("button")).find(b => /^(share|paylaş)$/i.test((b.textContent || "").trim()));
        if (share) break;
      }
      if (!share) continue;
      // same height as Reddit's pill (Share's own button lives in its shadow root)
      const shareBtn = (share.shadowRoot && share.shadowRoot.querySelector("button")) || share;
      const btn = makeInlineClipButton({ height: Math.max(28, Math.min(40, Math.round(shareBtn.getBoundingClientRect().height) || 32)), photo: isPhoto });
      if (isPhoto) btn.__klipsPhotos = () => shownPhotos(post);
      btn.__klipsAction = isPhoto ? () => copyShownPhotos(btn, shownPhotos(post)) : () => {
        const video = (player.shadowRoot && player.shadowRoot.querySelector("video")) || post.querySelector("video");
        const url = resolveGenericUrl(site, player);
        console.log("⚡ [KLIPS] reddit resolved URL:", url);
        triggerCapture(btn, video, "reddit", url);
      };
      share.insertAdjacentElement("afterend", btn);
      alignWith(btn, shareBtn, () => redditRowGap(share, shareBtn, btn));
    }
  }

  /**
   * The space Reddit leaves between its own action pills (vote · comments · award · share).
   * Measured on what is drawn: a custom element's pill is the button in its shadow root, a
   * display:contents wrapper is its children's box. Climbs from Share until a level whose
   * items sit side by side in one row, and returns the median gap between them (null if none).
   */
  function redditRowGap(share, shareBtn, btn) {
    const visual = (el) => {
      const inner = el.shadowRoot && el.shadowRoot.querySelector("button, a");
      let r = (inner || el).getBoundingClientRect();
      if (!r.width && el.children.length) {
        const rs = Array.from(el.children).map(c => c.getBoundingClientRect()).filter(x => x.width);
        if (rs.length) r = { left: Math.min(...rs.map(x => x.left)), right: Math.max(...rs.map(x => x.right)), top: Math.min(...rs.map(x => x.top)), bottom: Math.max(...rs.map(x => x.bottom)), width: 1 };
      }
      return r;
    };
    const s = shareBtn.getBoundingClientRect();
    const mid = s.top + s.height / 2;
    let node = share;
    for (let depth = 0; depth < 5 && node && node.parentElement; depth++, node = node.parentElement) {
      const items = Array.from(node.parentElement.children)
        .filter(c => c !== btn && !c.classList.contains("clip-inline-action"))
        .map(c => ({ c, r: c === node && node === share ? s : visual(c) }))
        .filter(({ r }) => r.width > 0 && Math.abs((r.top + r.bottom) / 2 - mid) < 12)
        .sort((x, y) => x.r.left - y.r.left);
      if (items.length < 3) continue;
      const gaps = [];
      for (let i = 1; i < items.length; i++) {
        const g = items[i].r.left - items[i - 1].r.right;
        if (g >= 0 && g < 40) gaps.push(g);
      }
      if (gaps.length < 2) continue;
      gaps.sort((x, y) => x - y);
      const want = gaps[Math.floor(gaps.length / 2)];
      btn.dataset.klipsGap = String(Math.round(want * 10) / 10);   // for debugging in DevTools
      return want;
    }
    btn.dataset.klipsGap = "8?";
    return 8;   // row not measurable (split across shadow roots): Reddit's own pill spacing
  }

  function setWatchBtnActive(watchBtn, isActive) {
    if (!watchBtn) return;
    if (isActive) {
      watchBtn.classList.add("active");
    } else {
      watchBtn.classList.remove("active");
    }
  }

  /**
   * Is this video a LIVE broadcast? Then a clip is "the last N seconds", not a start–end range.
   * YouTube: the player's LIVE badge. Twitch / Kick: a channel page (one path segment) whose
   * player has no fixed length.
   */
  function isLiveStream(video) {
    const h = window.location.hostname;
    if (h.includes("youtube.com")) {
      // (the badge itself is disabled while you watch the newest moment, and hidden with the controls)
      if (document.querySelector("#movie_player.ytp-live, #movie_player .ytp-time-display.ytp-live")) return true;
      const badge = document.querySelector("#movie_player .ytp-live-badge");
      if (badge && getComputedStyle(badge).display !== "none") return true;
      // an ad is playing: the player shows the ad's length, the page knows what comes after it
      if (!document.querySelector("#movie_player.ad-showing")) return false;
      const meta = (name) => document.querySelector(`meta[itemprop='${name}']`);
      const id = meta("identifier");
      return !!(id && id.content && window.location.href.includes(id.content) && meta("isLiveBroadcast") && !meta("endDate"));
    }
    if (/(^|\.)(twitch\.tv|kick\.com)$/.test(h)) {
      const parts = window.location.pathname.split("/").filter(Boolean);
      if (parts.length !== 1 || /^(videos|clips|directory|search|settings|following|browse|categories)$/i.test(parts[0])) return false;
      // The channel's LIVE / CANLI badge. Kick's player reports a fixed length for the live
      // window, so the video's duration alone said "not live" and the whole broadcast was
      // downloaded instead of the last seconds.
      // (matched by its text — class names are generated; only leaf elements, so it stays cheap)
      const badge = Array.from(document.querySelectorAll("p, span, div"))
        .some(el => el.childElementCount === 0
          && /^(live|canlı|canli|en direct|en vivo|ao vivo|live now)$/i.test((el.textContent || "").trim())
          && el.getBoundingClientRect().width > 0
          && !el.closest("[data-a-target='chat-scroller'], #chatroom, [class*='chat' i]"));
      if (badge) return true;
      const d = video ? video.duration : NaN;
      return !video || !isFinite(d) || d > 86400 || d === 0;
    }
    return false;
  }

  /**
   * Compact Floating Clipper Flyout for YouTube Watch Videos (Zero-Overflow Inter UI)
   */
  // Quality picked in the Klip Al panel (remembered across pages)
  let klipsQuality = 720;
  try {
    chrome.storage.local.get("klipsQuality", (r) => {
      if (r && [360, 480, 720].includes(r.klipsQuality)) klipsQuality = r.klipsQuality;
    });
  } catch (_) {}

  function toggleYouTubeWatchTrimmer(btnWrapper) {
    const existingFlyout = document.querySelector(".clip-yt-flyout-panel");
    const watchBtn = btnWrapper.querySelector(".clip-yt-watch-btn");

    // Klip Al pressed while its clip is still being made: cancel it instead of opening the panel
    if (cancelCapture(btnWrapper)) return;

    if (existingFlyout) {
      if (existingFlyout.__clip_cleanup) existingFlyout.__clip_cleanup();
      else existingFlyout.remove();
      setWatchBtnActive(watchBtn, false);
      return;
    }

    setWatchBtnActive(watchBtn, true);

    // The video being watched: the biggest one that is loaded. YouTube keeps empty players of
    // Shorts and previews in the page, and the first <video> was often one of those (no bar, 00:00).
    const pickVideo = () => Array.from(document.querySelectorAll("video")).map((v) => {
      const r = v.getBoundingClientRect();
      return { v, main: v.closest("#movie_player") ? 1 : 0, loaded: v.readyState > 0 ? 1 : 0, area: r.width * r.height };
    }).sort((a, b) => (b.area > 0) - (a.area > 0) || b.main - a.main || b.loaded - a.loaded || b.area - a.area).map((x) => x.v)[0] || null;
    let videoEl = pickVideo();
    const curTime = videoEl ? (videoEl.currentTime || 0) : 0;

    // Initial default: Last 30 seconds ending at current time
    let initEnd = Math.floor(curTime);
    if (initEnd < 1) initEnd = Math.min(30, Math.floor((videoEl && isFinite(videoEl.duration) && videoEl.duration) || 30)) || 30;
    let initStart = Math.max(0, initEnd - 30);

    const flyout = document.createElement("div");
    flyout.className = "clip-yt-flyout-panel";

    // Fixed horizontal dock at bottom-center of viewport
    flyout.style.position = "fixed";
    flyout.style.bottom = "28px";
    flyout.style.left = "50%";
    flyout.style.transform = "translateX(-50%)";
    flyout.style.zIndex = "2147483647";

    flyout.innerHTML = `
      <div class="clip-flyout-top-row">
        <div class="clip-flyout-brand">
          <span class="clip-flyout-icon">${ICONS.scissors}</span>
          <span class="clip-flyout-title">${T("panelTitle")}</span>
          <span class="clip-flyout-time-tag" id="clip-cur-time-display">${formatTime(curTime)}</span>
        </div>

        <div class="clip-flyout-format-wrap">
          <div class="clip-format-segmented" role="radiogroup" aria-label="${T("formatGroup")}">
            <button type="button" class="clip-format-pill active" data-format="mp4" title="${T("saveMp4")}">MP4</button>
            <button type="button" class="clip-format-pill" data-format="mp3" title="${T("saveMp3")}">MP3</button>
          </div>
        </div>

        <div class="clip-quality-wrap">
          <button type="button" class="clip-quality-btn" aria-haspopup="listbox" aria-expanded="false" title="${T("quality")}">
            <span class="clip-quality-val">720p</span>
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
          </button>
          <div class="clip-quality-menu" role="listbox" hidden>
            <button type="button" role="option" data-q="720" aria-selected="true">720p</button>
            <button type="button" role="option" data-q="480">480p</button>
            <button type="button" role="option" data-q="360">360p</button>
          </div>
        </div>

        <div class="clip-flyout-presets-wrap">
          <span class="clip-presets-title">${T("lengthLabel")}</span>
          <button type="button" class="clip-preset-pill" data-preset="15">15s</button>
          <button type="button" class="clip-preset-pill active" data-preset="30">30s</button>
          <button type="button" class="clip-preset-pill" data-preset="60">60s</button>
        </div>

        <button class="clip-flyout-close" type="button" title="${T("close")}">✕</button>
      </div>

      <div class="clip-range" id="clip-range" hidden>
        <div class="clip-range-track" title="${T("rangeHint")}">
          <div class="clip-range-sel"></div>
          <div class="clip-range-playhead"></div>
          <div class="clip-range-handle" data-h="s" role="slider" aria-label="${T("start")}" tabindex="0"></div>
          <div class="clip-range-handle" data-h="e" role="slider" aria-label="${T("end")}" tabindex="0"></div>
        </div>
        <div class="clip-range-scale"><span class="clip-range-a"></span><span class="clip-range-b"></span></div>
      </div>

      <div class="clip-flyout-main-row">
        <div class="clip-time-pill-group">
          <span class="clip-time-tag">${T("startTag")}</span>
          <input type="text" class="clip-time-inp" id="clip-start-inp" value="${formatTime(initStart)}" placeholder="00:00">
          <button type="button" class="clip-time-snap-btn" id="clip-snap-start" title="${T("nowStartTitle")}">${T("now")}</button>
        </div>

        <div class="clip-time-pill-group">
          <span class="clip-time-tag">${T("endTag")}</span>
          <input type="text" class="clip-time-inp" id="clip-end-inp" value="${formatTime(initEnd)}" placeholder="00:30">
          <button type="button" class="clip-time-snap-btn" id="clip-snap-end" title="${T("nowEndTitle")}">${T("now")}</button>
        </div>

        <button type="button" class="clip-flyout-submit-btn" id="clip-flyout-submit">
          <span class="clip-submit-icon">${ICONS.scissors}</span>
          <span class="clip-submit-text">${T("copyClip")}</span>
        </button>
      </div>

      <div class="clip-flyout-bottom-row">
        <span id="clip-duration-summary">${T("clipLength", { d: T("sec", { n: 30 }), badge: '<span class="clip-fmt-tag-mp4">' + T("badgeMp4") + '</span>' })}</span>
        <span class="clip-summary-compat">${T("compatVideo")}</span>
      </div>
    `;

    // Event Listeners for Flyout
    flyout.addEventListener("pointerdown", (e) => e.stopPropagation());
    flyout.addEventListener("mousedown", (e) => e.stopPropagation());
    flyout.addEventListener("click", (e) => e.stopPropagation());

    const cleanupFlyout = () => {
      clearInterval(ticker);
      document.removeEventListener("pointerdown", onOutsideClick);
      if (document.body.contains(flyout)) flyout.remove();
      setWatchBtnActive(watchBtn, false);
    };
    flyout.__clip_cleanup = cleanupFlyout;

    const closeBtn = flyout.querySelector(".clip-flyout-close");
    closeBtn.addEventListener("click", cleanupFlyout);

    // LIVE broadcast: no start/end — the presets mean "the last N seconds" of the stream
    const isLive = isLiveStream(videoEl);
    // live: how many seconds back from now (a preset, or the bar's left handle)
    const LIVE_MAX = 60;
    let liveN = 30;
    const livePresetSeconds = () => liveN;
    if (isLive) {
      flyout.classList.add("clip-live");
      flyout.querySelector(".clip-flyout-title").textContent = T("panelLiveTitle");
      flyout.querySelector("#clip-cur-time-display").textContent = "● " + T("live");
      flyout.querySelector(".clip-presets-title").textContent = T("backFromNow");
      const compat = flyout.querySelector(".clip-summary-compat");
      if (compat) compat.textContent = T("compatLive");
      // (!important: content.css sets display with !important, which beat a plain inline style)
      flyout.querySelectorAll(".clip-time-pill-group, .clip-flyout-format-wrap").forEach(g => { g.style.setProperty("display", "none", "important"); });
    }

    const startInp = flyout.querySelector("#clip-start-inp");
    const endInp = flyout.querySelector("#clip-end-inp");
    const durationSummary = flyout.querySelector("#clip-duration-summary");
    const presetPills = flyout.querySelectorAll(".clip-preset-pill");
    const formatPills = flyout.querySelectorAll(".clip-format-pill");
    const submitBtn = flyout.querySelector("#clip-flyout-submit");
    const curTimeDisplay = flyout.querySelector("#clip-cur-time-display");

    let selectedFormat = "mp4";

    function updateSummary() {
      if (isLive) {
        const n = livePresetSeconds();
        const label = (s) => s >= 60 ? T("min", { n: s / 60 }) : T("sec", { n: s });
        // Kick / Twitch keep only the last ~30 s of a live stream; anything longer is recorded
        // as the stream goes on, so say that instead of promising "the last 2 minutes"
        const shortWindow = /(^|\.)(twitch\.tv|kick\.com)$/.test(window.location.hostname);
        if (shortWindow && n > 30) {
          durationSummary.innerHTML = T("liveShort", { d: label(n - 30) });
        } else {
          durationSummary.innerHTML = T("liveBack", { d: label(n), badge: '<span class="clip-fmt-tag-mp4">' + T("badgeMp4") + '</span>' });
        }
        return;
      }
      const s = parseTimeToSeconds(startInp.value);
      const e = parseTimeToSeconds(endInp.value);
      const diff = Math.max(0, e - s);
      const diffStr = diff >= 60 ? T("minSec", { m: Math.floor(diff / 60), s: Math.floor(diff % 60) }) : T("sec", { n: Math.floor(diff) });
      const isMp3 = selectedFormat === "mp3";
      const badge = isMp3 ? '<span class="clip-fmt-tag-mp3">' + T("badgeMp3") + '</span>' : '<span class="clip-fmt-tag-mp4">' + T("badgeMp4") + '</span>';
      durationSummary.innerHTML = T("clipLength", { d: diffStr, badge });
      const compatSpan = flyout.querySelector(".clip-summary-compat");
      if (compatSpan) {
        compatSpan.textContent = isMp3 
          ? T("compatAudio")
          : T("compatVideo");
      }
    }

    // Format selection (MP4 vs MP3)
    const setFormat = (fmt) => {
      selectedFormat = (fmt || "mp4").toLowerCase();
      formatPills.forEach(p => {
        if (p.getAttribute("data-format") === selectedFormat) p.classList.add("active");
        else p.classList.remove("active");
      });
      const isMp3 = selectedFormat === "mp3";
      // sound only: no picture quality to choose
      const qw = flyout.querySelector(".clip-quality-wrap");
      if (qw) {
        if (isMp3) qw.style.setProperty("display", "none", "important");
        else qw.style.removeProperty("display");
      }
      const submitText = submitBtn.querySelector(".clip-submit-text");
      if (submitText) {
        submitText.textContent = isMp3 ? T("copyMp3") : T("copyClip");
      }
      updateSummary();
    };

    formatPills.forEach(pill => {
      const onSelect = (e) => {
        if (e) {
          e.preventDefault();
          e.stopPropagation();
        }
        const fmt = pill.getAttribute("data-format") || "mp4";
        setFormat(fmt);
      };
      pill.addEventListener("click", onSelect);
      pill.addEventListener("pointerdown", onSelect);
    });

    // Time update ticker for header display
    const ticker = setInterval(() => {
      if (!document.body.contains(flyout)) {
        clearInterval(ticker);
        return;
      }
      if (!isLive && window.location.hostname.includes("youtube.com") && isLiveStream(videoEl)) {   // opened during the ad before a stream
        cleanupFlyout();
        toggleYouTubeWatchTrimmer(btnWrapper);
        return;
      }
      if (!isLive && !videoDuration()) {      // not loaded yet, or YouTube put in another player
        videoEl = pickVideo();
        if (videoDuration()) syncRange();
      }
      if (videoEl && curTimeDisplay && !isLive) {
        curTimeDisplay.textContent = formatTime(videoEl.currentTime || 0);
        if (!drag) renderRange();      // moving playhead
      }
    }, 250);

    // Preset Buttons
    presetPills.forEach(pill => {
      pill.addEventListener("click", () => {
        presetPills.forEach(p => p.classList.remove("active"));
        pill.classList.add("active");
        const secs = parseInt(pill.getAttribute("data-preset"), 10);
        if (isLive) { liveN = secs; updateSummary(); renderRange(); return; }
        const cur = videoEl ? (videoEl.currentTime || 0) : curTime;
        const e = Math.max(1, Math.floor(cur));
        const s = Math.max(0, e - secs);
        startInp.value = formatTime(s);
        endInp.value = formatTime(e);
        clipLen = secs;
        updateSummary();
        syncRange();
      });
    });

    // Snap Buttons
    flyout.querySelector("#clip-snap-start").addEventListener("click", () => {
      presetPills.forEach(p => p.classList.remove("active"));
      const cur = videoEl ? (videoEl.currentTime || 0) : 0;
      startInp.value = formatTime(cur);
      keepOrder(startInp);
      updateSummary();
      syncRange();
    });

    flyout.querySelector("#clip-snap-end").addEventListener("click", () => {
      presetPills.forEach(p => p.classList.remove("active"));
      const cur = videoEl ? (videoEl.currentTime || 0) : 0;
      endInp.value = formatTime(cur);
      keepOrder(endInp);
      updateSummary();
      syncRange();
    });

    // A start behind the end (a part further on in the video) takes the end along, and an end
    // before the start the start. The clip keeps the length it had.
    let clipLen = Math.max(5, initEnd - initStart);
    let lastTyped = null;      // a field whose time was typed and not checked yet
    function keepOrder(changed) {
      lastTyped = null;
      const D = Math.floor(videoDuration());
      let s = parseTimeToSeconds(startInp.value), e = parseTimeToSeconds(endInp.value);
      if (D) { s = Math.min(s, D - 1); e = Math.min(e, D); }
      if (changed === startInp && (e <= s || e - s > 600)) e = D ? Math.min(D, s + clipLen) : s + clipLen;
      else if (changed === endInp && e <= s) { e = Math.max(1, e); s = Math.max(0, e - clipLen); }
      if (e > s && e - s <= 600) clipLen = Math.max(5, e - s);
      startInp.value = formatTime(s);
      endInp.value = formatTime(e);
    }

    // Timer-style inputs: the colon can't be lost, so the minutes never turn into seconds
    for (const inp of [startInp, endInp]) {
      inp.setAttribute("inputmode", "numeric");
      inp.addEventListener("input", () => {
        lastTyped = inp;
        const masked = maskTimeDigits(inp.value);
        if (inp.value !== masked) {
          inp.value = masked;
          inp.setSelectionRange(masked.length, masked.length);
        }
        presetPills.forEach(p => p.classList.remove("active"));
        updateSummary();
        renderRange();
      });
      // 00:75 → 01:15 once the user leaves the field
      inp.addEventListener("blur", () => { keepOrder(inp); updateSummary(); syncRange(); });
      inp.addEventListener("focus", () => inp.select());
    }

    // ── Range timeline: drag either handle (or the selection itself) to pick the clip ──
    // The track shows a zoomed window around the selection (a 30 s clip in a 24 min video
    // would otherwise be a sliver); it re-centres when a drag ends.
    const range = flyout.querySelector("#clip-range");
    const track = range.querySelector(".clip-range-track");
    const selEl = range.querySelector(".clip-range-sel");
    const playEl = range.querySelector(".clip-range-playhead");
    const handleS = range.querySelector('[data-h="s"]');
    const handleE = range.querySelector('[data-h="e"]');
    const scaleA = range.querySelector(".clip-range-a");
    const scaleB = range.querySelector(".clip-range-b");
    const videoDuration = () => (videoEl && isFinite(videoEl.duration) && videoEl.duration > 1 ? videoEl.duration : 0);
    let win = { a: 0, b: 1 };
    let drag = null;

    function fitWindow() {
      const D = videoDuration();
      if (!D) return;
      const s = parseTimeToSeconds(startInp.value), e = parseTimeToSeconds(endInp.value);
      const span = Math.min(D, Math.max(90, (Math.max(1, e - s)) * 3));
      const a = Math.max(0, Math.min(D - span, (s + e) / 2 - span / 2));
      win = { a, b: a + span };
    }
    function pct(t) { return ((t - win.a) / (win.b - win.a)) * 100; }
    function renderRange() {
      if (isLive) {
        // live: the bar is the last LIVE_MAX seconds; the right edge is "now", the left
        // handle picks how far back the clip starts
        range.hidden = false;
        range.classList.add("clip-range-live");
        const left = ((LIVE_MAX - liveN) / LIVE_MAX) * 100;
        handleS.style.left = `${left}%`;
        handleE.style.left = "100%";
        selEl.style.left = `${left}%`;
        selEl.style.width = `${100 - left}%`;
        playEl.style.display = "";
        playEl.style.left = "100%";
        scaleA.textContent = "-" + T("sec", { n: LIVE_MAX });
        scaleB.textContent = "● " + T("live");
        handleS.setAttribute("aria-valuetext", T("sec", { n: liveN }));
        return;
      }
      const D = videoDuration();
      range.hidden = !D;
      if (range.hidden) return;
      const s = Math.max(win.a, Math.min(win.b, parseTimeToSeconds(startInp.value)));
      const e = Math.max(win.a, Math.min(win.b, parseTimeToSeconds(endInp.value)));
      handleS.style.left = `${pct(s)}%`;
      handleE.style.left = `${pct(e)}%`;
      selEl.style.left = `${pct(s)}%`;
      selEl.style.width = `${Math.max(0, pct(e) - pct(s))}%`;
      const cur = videoEl ? videoEl.currentTime || 0 : 0;
      playEl.style.display = cur >= win.a && cur <= win.b ? "" : "none";
      playEl.style.left = `${pct(cur)}%`;
      scaleA.textContent = formatTime(win.a);
      scaleB.textContent = formatTime(win.b);
      handleS.setAttribute("aria-valuetext", startInp.value);
      handleE.setAttribute("aria-valuetext", endInp.value);
    }
    function syncRange() { fitWindow(); renderRange(); }

    function timeAt(clientX) {
      const r = track.getBoundingClientRect();
      const t = win.a + ((clientX - r.left) / r.width) * (win.b - win.a);
      return Math.max(0, Math.min(videoDuration(), t));
    }
    function setRange(s, e) {
      s = Math.max(0, Math.round(s));
      e = Math.min(Math.round(e), Math.floor(videoDuration()) || Math.round(e));
      startInp.value = formatTime(s);
      endInp.value = formatTime(e);
      presetPills.forEach(p => p.classList.remove("active"));
      updateSummary();
      renderRange();
    }
    function setLiveN(n) {
      liveN = Math.max(5, Math.min(LIVE_MAX, Math.round(n)));
      presetPills.forEach(p => p.classList.toggle("active", parseInt(p.getAttribute("data-preset"), 10) === liveN));
      updateSummary();
      renderRange();
    }
    function dragTo(clientX) {
      if (track.getBoundingClientRect().width < 20) return;   // not laid out (hidden / collapsed)
      if (isLive) {
        const r = track.getBoundingClientRect();
        const frac = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
        setLiveN((1 - frac) * LIVE_MAX);
        return;
      }
      const t = timeAt(clientX);
      let s = parseTimeToSeconds(startInp.value), e = parseTimeToSeconds(endInp.value);
      // a handle dragged past the other one pushes it along
      if (drag.mode === "s") { s = Math.max(0, Math.min(t, videoDuration() - 1), drag.e0 - 600); e = Math.max(drag.e0, s + 1); }
      else if (drag.mode === "e") { e = Math.min(Math.max(t, 1), drag.s0 + 600); s = Math.min(drag.s0, e - 1); }
      else {
        const len = drag.e0 - drag.s0;
        s = Math.max(0, Math.min(videoDuration() - len, drag.s0 + (t - drag.t0)));
        e = s + len;
      }
      setRange(s, e);
    }
    track.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      ev.stopPropagation();
      const t = timeAt(ev.clientX);
      const s = parseTimeToSeconds(startInp.value), e = parseTimeToSeconds(endInp.value);
      const h = ev.target.closest(".clip-range-handle");
      const mode = isLive ? "s" : h ? h.getAttribute("data-h")
        : ev.target.closest(".clip-range-sel") ? "m"
        : Math.abs(t - s) <= Math.abs(t - e) ? "s" : "e";
      drag = { mode, t0: t, s0: s, e0: e };
      track.classList.add("dragging");
      try { track.setPointerCapture(ev.pointerId); } catch (_) {}
      if (mode !== "m") dragTo(ev.clientX);
    });
    track.addEventListener("pointermove", (ev) => { if (drag) dragTo(ev.clientX); });
    const endDrag = () => {
      if (!drag) return;
      drag = null;
      clipLen = Math.max(5, parseTimeToSeconds(endInp.value) - parseTimeToSeconds(startInp.value));
      track.classList.remove("dragging");
      syncRange();    // the video keeps playing where it is — the bar only picks the range
    };
    track.addEventListener("pointerup", endDrag);
    track.addEventListener("pointercancel", endDrag);
    // keyboard: ←/→ moves the focused handle 1 s (Shift: 5 s)
    for (const h of [handleS, handleE]) {
      h.addEventListener("keydown", (ev) => {
        if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
        ev.preventDefault();
        ev.stopPropagation();
        const step = (ev.shiftKey ? 5 : 1) * (ev.key === "ArrowLeft" ? -1 : 1);
        if (isLive) { if (h === handleS) setLiveN(liveN - step); return; }
        const s = parseTimeToSeconds(startInp.value), e = parseTimeToSeconds(endInp.value);
        if (h === handleS) setRange(Math.max(e - 600, Math.min(s + step, e - 1)), e);
        else setRange(s, Math.min(s + 600, Math.max(e + step, s + 1)));
        syncRange();
      });
    }
    if (videoEl && !videoDuration() && !isLive) videoEl.addEventListener("loadedmetadata", syncRange, { once: true });

    // ── Quality: a small menu that opens on click (360p / 480p / 720p) ──
    const qWrap = flyout.querySelector(".clip-quality-wrap");
    const qBtn = qWrap.querySelector(".clip-quality-btn");
    const qMenu = qWrap.querySelector(".clip-quality-menu");
    const setQualityMenu = (open) => { qMenu.hidden = !open; qBtn.setAttribute("aria-expanded", String(open)); };
    const showQuality = () => {
      qBtn.querySelector(".clip-quality-val").textContent = `${klipsQuality}p`;
      qMenu.querySelectorAll("[data-q]").forEach(o => o.setAttribute("aria-selected", String(+o.getAttribute("data-q") === klipsQuality)));
    };
    showQuality();
    qBtn.addEventListener("click", (ev) => { ev.stopPropagation(); setQualityMenu(qMenu.hidden); });
    qMenu.addEventListener("click", (ev) => {
      const o = ev.target.closest("[data-q]");
      if (!o) return;
      ev.stopPropagation();
      klipsQuality = +o.getAttribute("data-q");
      try { chrome.storage.local.set({ klipsQuality }); } catch (_) {}
      showQuality();
      setQualityMenu(false);
    });
    flyout.addEventListener("pointerdown", (ev) => { if (!qWrap.contains(ev.target)) setQualityMenu(false); }, true);

    // Submit Action
    submitBtn.addEventListener("click", () => {
      if (!isLive && lastTyped) keepOrder(lastTyped);
      if (isLive) {
        const n = livePresetSeconds();
        let liveUrl = window.location.href;
        try {
          const vid = new URL(window.location.href).searchParams.get("v");
          if (vid) liveUrl = `https://www.youtube.com/watch?v=${vid}`;
        } catch (_) {}
        submitBtn.disabled = true;
        submitBtn.querySelector(".clip-submit-text").textContent = T("preparingClip");
        console.log(`⚡ [KLIPS] Live clip: last ${n}s of`, liveUrl);
        triggerCapture(btnWrapper, videoEl, "youtube", liveUrl, null, null, "mp4", n, klipsQuality);
        setTimeout(() => { cleanupFlyout(); }, 1200);
        return;
      }
      const s = parseTimeToSeconds(startInp.value);
      const e = parseTimeToSeconds(endInp.value);

      if (e <= s) {
        showDynamicIslandMessage(T("endAfterStart"));
        endInp.focus();
        return;
      }
      if (e - s > 600) {
        showDynamicIslandMessage("⚠️ Klip en fazla 10 dakika olabilir.");
        return;
      }

      const activePill = flyout.querySelector(".clip-format-pill.active");
      const chosenFormat = activePill ? (activePill.getAttribute("data-format") || selectedFormat) : selectedFormat;
      const isMp3 = chosenFormat === "mp3";

      submitBtn.disabled = true;
      submitBtn.querySelector(".clip-submit-icon").innerHTML = ICONS.spinner;
      submitBtn.querySelector(".clip-submit-text").textContent = isMp3 ? T("preparingMp3") : T("preparingClip");

      // Keep ONLY the video id. The old split("&")[0] dropped v= when the URL started with
      // ?list=… or ?app=… (playlists, mixes), so the wrong video was clipped.
      let cleanUrl = window.location.href;
      try {
        const vid = new URL(window.location.href).searchParams.get("v");
        if (vid) cleanUrl = `https://www.youtube.com/watch?v=${vid}`;
      } catch (_) {}
      console.log(`⚡ [KLIPS] Trimming YouTube ${chosenFormat.toUpperCase()} clip:`, cleanUrl, s, e);

      triggerCapture(btnWrapper, videoEl, "youtube", cleanUrl, s, e, chosenFormat, null, chosenFormat === "mp3" ? null : klipsQuality);

      // Close flyout after initiating capture
      setTimeout(() => {
        cleanupFlyout();
      }, 1200);
    });

    if (isLive) updateSummary();
    document.body.appendChild(flyout);
    syncRange();

    // Click outside listener to dismiss
    const onOutsideClick = (e) => {
      if (!flyout.contains(e.target) && !btnWrapper.contains(e.target)) {
        cleanupFlyout();
      }
    };
    setTimeout(() => {
      document.addEventListener("pointerdown", onOutsideClick);
    }, 120);
  }



  /**
   * Helper: Scan performance resource timing for direct Instagram/Facebook CDN video stream
   */
  /**
   * Instagram tells video and sound streams apart only inside the base64 "efg" parameter
   * ({"vencode_tag": "…_audio", "video_id": …}). Returns { kind: "audio"|"video", id }.
   */
  function igStreamInfo(url) {
    let kind = null;
    let id = null;
    try {
      const efg = new URL(url).searchParams.get("efg");
      if (efg) {
        const meta = JSON.parse(atob(efg.replace(/-/g, "+").replace(/_/g, "/")));
        const tag = String(meta.vencode_tag || "").toLowerCase();
        if (tag) kind = /audio|heaac/.test(tag) ? "audio" : "video";
        if (meta.video_id) id = String(meta.video_id);
      }
    } catch (_) {}
    if (!kind) kind = /audio|heaac|\.m4a/i.test(url) ? "audio" : "video";
    return { kind, id };
  }

  const cleanIgStreamUrl = (u) => u
    .replace(/[?&]bytestart=\d+/gi, "")
    .replace(/[?&]byteend=\d+/gi, "")
    .replace(/\?&/g, "?")
    .replace(/&&+/g, "&")
    .replace(/[?&]$/, "");

  /**
   * Latest Instagram video stream the page loaded, plus the SOUND stream of the same clip
   * (stories and some reels deliver them separately). { video, audio } — either may be null.
   */
  function findInstagramCdnStreams() {
    const out = { video: null, audio: null };
    try {
      const entries = performance.getEntriesByType("resource")
        .map(e => e.name || "")
        .filter(n => n.startsWith("http") && /cdninstagram\.com|fbcdn\.net/i.test(n))
        .filter(n => !/\.(jpe?g|png|webp|js|css)(\?|$)/i.test(n));
      let videoId = null;
      for (let i = entries.length - 1; i >= 0; i--) {
        const n = entries[i];
        const low = n.toLowerCase();
        if (!(low.includes(".mp4") || low.includes("/v/t50") || low.includes("/v/t64") || low.includes("/v/t2") || low.includes("bytestart=") || low.includes("mime_type=video_mp4") || low.includes("efg="))) continue;
        const info = igStreamInfo(n);
        if (info.kind === "video") { out.video = cleanIgStreamUrl(n); videoId = info.id; break; }
      }
      if (out.video) {
        for (let i = entries.length - 1; i >= 0; i--) {
          const info = igStreamInfo(entries[i]);
          if (info.kind !== "audio") continue;
          if (videoId && info.id && info.id !== videoId) continue; // sound of a different clip
          out.audio = cleanIgStreamUrl(entries[i]);
          break;
        }
      }
    } catch (_) {}
    return out;
  }

  function findInstagramCdnStream() {
    const s = findInstagramCdnStreams();
    if (s.video) return s.video;
    try {
      const entries = performance.getEntriesByType("resource");
      for (let i = entries.length - 1; i >= 0; i--) {
        const name = entries[i].name || "";
        if (!name.startsWith("http")) continue;
        const low = name.toLowerCase();

        // Must be Instagram / Facebook video CDN
        const isCdn = low.includes("cdninstagram.com") || low.includes("fbcdn.net");
        if (!isCdn) continue;

        // Strictly reject audio streams, static images and scripts
        if (low.includes("audio") || low.includes("dash_ln_heaac") || low.includes(".m4a")) continue;
        if (low.includes(".jpg") || low.includes(".jpeg") || low.includes(".png") || low.includes(".webp") || low.includes(".js") || low.includes(".css")) continue;

        // Video signatures
        if (low.includes(".mp4") || low.includes("/v/t50") || low.includes("/v/t64") || low.includes("/v/t2") || low.includes("bytestart=") || low.includes("mime_type=video_mp4") || low.includes("efg=")) {
          return name
            .replace(/[?&]bytestart=\d+/gi, "")
            .replace(/[?&]byteend=\d+/gi, "")
            .replace(/\?&/g, "?")
            .replace(/&&+/g, "&")
            .replace(/[?&]$/, "");
        }
      }
    } catch (e) {}
    return null;
  }

  /**
   * Safe recursive property finder for React Fiber without throwing on circular structures
   */
  function safeExtractInstagramUrl(obj, depth = 0, seen = new WeakSet()) {
    if (!obj || depth > 5 || typeof obj !== "object") return null;
    if (seen.has(obj)) return null;
    seen.add(obj);

    if (typeof obj.playable_url === "string" && obj.playable_url.startsWith("http")) return obj.playable_url;
    if (typeof obj.playableUrl === "string" && obj.playableUrl.startsWith("http")) return obj.playableUrl;
    if (typeof obj.video_url === "string" && obj.video_url.startsWith("http")) return obj.video_url;
    if (typeof obj.videoUrl === "string" && obj.videoUrl.startsWith("http")) return obj.videoUrl;
    if (typeof obj.code === "string" && /^[A-Za-z0-9_-]{9,15}$/.test(obj.code)) {
      return `https://www.instagram.com/reel/${obj.code}/`;
    }

    if (Array.isArray(obj.video_versions) && obj.video_versions.length > 0) {
      const best = obj.video_versions[0];
      if (best && typeof best.url === "string") return best.url;
    }

    for (const key of Object.keys(obj)) {
      if (key === "_owner" || key === "stateNode" || key === "return" || key === "child" || key === "sibling") continue;
      const val = obj[key];
      if (typeof val === "string") {
        if ((val.includes("cdninstagram.com") || val.includes("fbcdn.net")) && (val.includes(".mp4") || val.includes("/v/t50"))) {
          return val;
        }
        const m = val.match(/"code":"([A-Za-z0-9_-]{9,15})"/);
        if (m) return `https://www.instagram.com/reel/${m[1]}/`;
      } else if (typeof val === "object" && val !== null) {
        const found = safeExtractInstagramUrl(val, depth + 1, seen);
        if (found) return found;
      }
    }
    return null;
  }

  /**
   * Helper: Resolve Instagram URL from DM message, card or player
   */
  function findInstagramDirectUrl(videoEl) {
    if (!videoEl) return window.location.href;

    // 1. Direct CDN stream from performance resource timing
    const cdnStream = findInstagramCdnStream();
    if (cdnStream) return cdnStream;

    // 2. Direct video source if progressive http
    if (videoEl.currentSrc && videoEl.currentSrc.startsWith("http") && !videoEl.currentSrc.startsWith("blob:")) {
      return videoEl.currentSrc;
    }
    if (videoEl.src && videoEl.src.startsWith("http") && !videoEl.src.startsWith("blob:")) {
      return videoEl.src;
    }

    // 3. Check parent message hierarchy for Reel / Post links
    let cur = videoEl;
    for (let i = 0; i < 12 && cur && cur !== document.body; i++) {
      const anchors = cur.querySelectorAll("a[href*='/reel/'], a[href*='/p/'], a[href*='/reels/']");
      for (const a of anchors) {
        const h = a.getAttribute("href") || a.href || "";
        const m = h.match(/\/(?:reel|reels|p)\/([A-Za-z0-9_-]{9,15})/);
        if (m && m[1] && m[1] !== "reels") {
          return `https://www.instagram.com/reel/${m[1]}/`;
        }
      }
      cur = cur.parentElement;
    }

    // 4. React Fiber inspection
    try {
      cur = videoEl;
      for (let i = 0; i < 10 && cur && cur !== document.body; i++) {
        const fiberKey = Object.keys(cur).find(k => k.startsWith("__reactFiber$") || k.startsWith("__reactProps$"));
        if (fiberKey && cur[fiberKey]) {
          let fiber = cur[fiberKey];
          for (let f = 0; f < 8 && fiber; f++) {
            const props = fiber.memoizedProps || fiber.props;
            if (props) {
              const res = safeExtractInstagramUrl(props);
              if (res) return res;
            }
            fiber = fiber.return;
          }
        }
        cur = cur.parentElement;
      }
    } catch (e) {}

    // 5. Check if inside dialog / modal
    const dialog = videoEl.closest("div[role='dialog']");
    if (dialog) {
      const anchors = dialog.querySelectorAll("a[href*='/reel/'], a[href*='/p/']");
      for (const a of anchors) {
        const h = a.getAttribute("href") || a.href || "";
        const m = h.match(/\/(?:reel|reels|p)\/([A-Za-z0-9_-]{9,15})/);
        if (m && m[1]) return `https://www.instagram.com/reel/${m[1]}/`;
      }
    }

    // 6. Check window pathname
    const m = window.location.pathname.match(/\/(?:reel|reels|p)\/([A-Za-z0-9_-]{9,15})/);
    if (m && m[1] && m[1] !== "reels") {
      return `https://www.instagram.com/reel/${m[1]}/`;
    }

    return window.location.href;
  }

  /**
   * Adapter for Instagram DM / Direct Messages format
   * Injects sleek floating KLIPS button onto video messages and shared Reel cards in DMs
   */
  function handleInstagramDM() {
    if (!window.location.hostname.includes("instagram.com")) return;

    // Only on Direct Messages. Elsewhere (Reels, feed, profile) the native Like-column button is used —
    // running this everywhere used to add a SECOND overlay button on top of every reel.
    if (!window.location.pathname.startsWith("/direct/")) {
      document.querySelectorAll(".clip-dm-video-wrapper").forEach(el => el.remove());
      return;
    }

    // A. Handle <video> elements in DMs
    const allVideos = document.querySelectorAll("video");
    allVideos.forEach(videoEl => {

      const rect = videoEl.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 40) return;

      // Locate outermost video container / message bubble
      let container = videoEl.parentElement;
      while (container && container.parentElement && container.parentElement !== document.body) {
        const pr = container.parentElement.getBoundingClientRect();
        if (Math.abs(pr.width - rect.width) < 25 && Math.abs(pr.height - rect.height) < 25) {
          container = container.parentElement;
        } else {
          break;
        }
      }
      if (!container || container === document.body) container = videoEl.parentElement;
      if (!container) return;

      if (container.querySelector(":scope > .clip-dm-video-wrapper")) {
        return;
      }

      const compPos = window.getComputedStyle(container).position;
      if (compPos === "static") {
        container.style.position = "relative";
      }

      const btnWrapper = document.createElement("div");
      btnWrapper.className = "clip-dm-video-wrapper";
      btnWrapper.title = T("copyVideoChat");
      btnWrapper.innerHTML = `
        <div class="clip-dm-action-circle" title="${T("copyTitle")}">
          ${ICONS.scissors}
        </div>
      `;

      // Absolute suppression of pointer / mouse down events in capture phase to prevent Instagram from pausing
      const stopEarly = (e) => {
        e.stopPropagation();
        e.stopImmediatePropagation();
      };
      btnWrapper.addEventListener("pointerdown", stopEarly, { capture: true });
      btnWrapper.addEventListener("mousedown", stopEarly, { capture: true });
      btnWrapper.addEventListener("touchstart", stopEarly, { capture: true });

      let lastTriggerTime = 0;
      const doTrigger = (e) => {
        if (e) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
        }

        const now = Date.now();
        if (ignoreInstagramPress(e, btnWrapper, lastTriggerTime, now)) return;
        lastTriggerTime = now;

        // Preserve playback state: ensure video doesn't get paused by Instagram click handlers
        const wasPlaying = !videoEl.paused;
        if (wasPlaying) {
          for (const delay of [0, 15, 50, 150, 300]) {
            setTimeout(() => {
              if (videoEl && videoEl.paused) videoEl.play().catch(() => {});
            }, delay);
          }
        }

        const exactUrl = findInstagramDirectUrl(videoEl);
        console.log("⚡ [KLIPS] Instagram DM video resolved URL:", exactUrl);

        triggerCapture(btnWrapper, videoEl, "instagram", exactUrl);
      };

      btnWrapper.addEventListener("click", doTrigger, { capture: true });
      btnWrapper.addEventListener("pointerup", doTrigger, { capture: true });
      btnWrapper.addEventListener("touchend", doTrigger, { capture: true });

      container.appendChild(btnWrapper);
    });

    // B. Handle shared Reel preview cards in DMs before video is initiated
    if (window.location.pathname.includes("/direct/")) {
      const dmCards = document.querySelectorAll("a[href*='/reel/'], a[href*='/p/']");
      dmCards.forEach(cardAnchor => {
        if (cardAnchor.querySelector("video") || cardAnchor.querySelector(".clip-dm-video-wrapper")) return;
        const rect = cardAnchor.getBoundingClientRect();
        if (rect.width < 60 || rect.height < 60) return;

        const compPos = window.getComputedStyle(cardAnchor).position;
        if (compPos === "static") {
          cardAnchor.style.position = "relative";
        }

        const btnWrapper = document.createElement("div");
        btnWrapper.className = "clip-dm-video-wrapper";
        btnWrapper.title = T("copyVideoChat");
        btnWrapper.innerHTML = `
          <div class="clip-dm-action-circle" title="${T("copyTitle")}">
            ${ICONS.scissors}
          </div>
        `;

        const stopEarly = (e) => {
          e.stopPropagation();
          e.stopImmediatePropagation();
        };
        btnWrapper.addEventListener("pointerdown", stopEarly, { capture: true });
        btnWrapper.addEventListener("mousedown", stopEarly, { capture: true });
        btnWrapper.addEventListener("touchstart", stopEarly, { capture: true });

        let lastTriggerTime = 0;
        const onCardAction = (e) => {
          if (e) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
          }

          const now = Date.now();
          if (ignoreInstagramPress(e, btnWrapper, lastTriggerTime, now)) return;
          lastTriggerTime = now;

          const exactUrl = cardAnchor.href;
          console.log("⚡ [KLIPS] Instagram DM card resolved URL:", exactUrl);
          triggerCapture(btnWrapper, null, "instagram", exactUrl);
        };

        btnWrapper.addEventListener("click", onCardAction, { capture: true });
        btnWrapper.addEventListener("pointerup", onCardAction, { capture: true });
        btnWrapper.addEventListener("touchend", onCardAction, { capture: true });

        cardAnchor.appendChild(btnWrapper);
      });
    }
  }

  /**
   * Trigger Video Capture & Windows Clipboard Copy
   */
  /**
   * KLIPS menu on the one-click Klip buttons (Shorts, Reels, TikTok, X, Reddit, LinkedIn…):
   * right-click or long-press opens it. It holds:
   *  - Trim clip…: a window in the middle of the page with a preview of the video and a range
   *    bar; the chosen part is cut and copied (the same button click, with a range attached)
   *  - Video quality: the default for every clip (the same setting as on the settings page)
   *  - Language: the language of the buttons, messages and the desktop service
   *  - Turn KLIPS off: hides every KLIPS button on every site until it's turned back on from
   *    the extension popup (or by switching the extension off and on in the browser)
   * A plain click stays one click. The YouTube watch-page button has its own panel.
   */
  const QUALITY_TARGETS = ".clip-tiktok-bar-btn, .clip-tiktok-action-wrapper, .clip-reels-action-wrapper, .clip-x-action-wrapper, " +
    ".clip-shorts-action-wrapper, .clip-inline-action, .clip-dm-video-wrapper, .clip-generic-wrapper";
  const QUALITY_CHOICES = [0, 1080, 720, 480, 360];
  const SPEED_CHOICES = [0.5, 0.75, 1.25, 1.5, 2];   // the app (FFmpeg atempo) takes 0.5-2
  const TRIM_MAX = 600;
  let qualityMenuEl = null;
  let menuGeneration = 0;
  let trimEl = null;
  let suppressNextClick = null;

  function closeQualityMenu() {
    menuGeneration++;
    if (qualityMenuEl) { qualityMenuEl.remove(); qualityMenuEl = null; }
  }

  /** The video a Klip button belongs to: the nearest visible one (the playing one wins ties). */
  function videoNear(w) {
    const wr = w.getBoundingClientRect();
    const cx = wr.left + wr.width / 2, cy = wr.top + wr.height / 2;
    let best = null, bestD = Infinity;
    for (const v of document.querySelectorAll("video")) {
      const r = v.getBoundingClientRect();
      if (r.width < 80 || r.height < 80 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      const dx = Math.max(r.left - cx, 0, cx - r.right), dy = Math.max(r.top - cy, 0, cy - r.bottom);
      const d = Math.hypot(dx, dy) - (v.paused ? 0 : 60);
      if (d < bestD) { bestD = d; best = v; }
    }
    return best;
  }
  const trimmable = (v) => !!v && isFinite(v.duration) && v.duration >= 2 && !isLiveStream(v);

  const menuIcon = {
    trim: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/></svg>',
    audio: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>',
    speed: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 17a9 9 0 1 1 17 0"/><line x1="12" y1="15" x2="16.5" y2="9.5"/><circle cx="12" cy="15" r="1.2" fill="currentColor"/></svg>',
    lang: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19M12 2.5c3 3 4 6 4 9.5s-1 6.500-4 9.500c-3-3-4-6-4-9.500s1-6.500 4-9.500z"/></svg>',
    off: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/></svg>',
    postImage: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8.5" r="2"/><line x1="12.5" y1="8.5" x2="17" y2="8.5"/><line x1="6" y1="13.5" x2="18" y2="13.5"/><line x1="6" y1="17" x2="14" y2="17"/></svg>',
    postVideo: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><line x1="6" y1="7.5" x2="18" y2="7.5"/><line x1="3" y1="11" x2="21" y2="11"/><path d="M10.5 13.8v4.4l3.8-2.2z" fill="currentColor"/></svg>',
  };

  async function openQualityMenu(wrapper, x, y) {
    closeQualityMenu();
    const generation = menuGeneration;
    let current = 0;
    try {
      const r = await chrome.storage.local.get("klipsDefaultQuality");
      if (QUALITY_CHOICES.includes(r.klipsDefaultQuality)) current = r.klipsDefaultQuality;
    } catch (_) {}
    if (generation !== menuGeneration || !wrapper.isConnected) return;
    const menu = document.createElement("div");
    menu.className = "clip-quality-popover";
    menu.setAttribute("role", "menu");
    const addItem = (icon, label, cls, onPick) => {
      const item = document.createElement("button");
      item.type = "button";
      item.setAttribute("role", "menuitem");
      item.className = cls;
      item.innerHTML = `<span class="clip-qp-ico">${icon}</span><span class="clip-qp-label"></span>`;
      item.querySelector(".clip-qp-label").textContent = label;
      item.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); closeQualityMenu(); onPick(); });
      menu.appendChild(item);
      return item;
    };
    const sep = () => { const s = document.createElement("div"); s.className = "clip-qp-sep"; menu.appendChild(s); };

    const isPhoto = wrapper.classList.contains("clip-photo");
    const video = isPhoto ? null : (wrapper.__klipsVideo && wrapper.__klipsVideo()) || videoNear(wrapper);
    if (isPhoto) {
      addItem(ICONS.download, T("photoDownload"), "clip-qp-item", () => downloadPhotos(wrapper.__klipsPhotos ? wrapper.__klipsPhotos() : []));
      sep();
    }
    if (trimmable(video)) {
      addItem(menuIcon.trim, T("mTrim"), "clip-qp-item", () => openTrimWindow(wrapper, video));
      sep();
    }
    if (!isPhoto && !(video && isLiveStream(video))) {
      addItem(menuIcon.audio, helperMissing ? T("saveMp3").replace("MP3", "M4A") : T("saveMp3"), "clip-qp-item", () => saveSound(wrapper));
      sep();
    }
    if (!isPhoto) {
      // "Copy at speed ›": a click opens the speeds under it; a speed copies the video (not a setting)
      const head = document.createElement("button");
      head.type = "button";
      head.setAttribute("role", "menuitem");
      head.setAttribute("aria-expanded", "false");
      head.className = "clip-qp-item clip-qp-lang";
      head.innerHTML = `<span class="clip-qp-ico">${menuIcon.speed}</span><span class="clip-qp-label"></span><span class="clip-qp-value"></span>`;
      head.querySelector(".clip-qp-label").textContent = T("mSpeedTitle");
      const speeds = document.createElement("div");
      speeds.className = "clip-qp-chips";
      speeds.setAttribute("role", "group");
      speeds.style.display = "none";
      head.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const open = speeds.style.display === "none";
        speeds.style.display = open ? "" : "none";
        head.setAttribute("aria-expanded", String(open));
        place();
      });
      for (const s of SPEED_CHOICES) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "clip-qp-chip";
        chip.setAttribute("role", "menuitem");
        chip.textContent = `${s}x`;
        chip.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); closeQualityMenu(); copyAtSpeed(wrapper, s); });
        speeds.appendChild(chip);
      }
      menu.append(head, speeds);
      sep();
    }
    const post = postRoot(wrapper);
    if (post) {
      addItem(menuIcon.postImage, T("mPostImage"), "clip-qp-item", () => copyPostImage(post));
      if (!isPhoto) addItem(menuIcon.postVideo, T("mPostVideo"), "clip-qp-item", () => copyVideoWithPost(post, wrapper));
      sep();
    }

    const title = document.createElement("div");
    title.className = "clip-qp-title";
    title.textContent = T("qMenuTitle");
    menu.appendChild(title);
    const row = document.createElement("div");
    row.className = "clip-qp-chips";
    row.setAttribute("role", "group");
    for (const q of QUALITY_CHOICES) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "clip-qp-chip";
      chip.setAttribute("role", "menuitemradio");
      chip.setAttribute("aria-checked", String(q === current));
      chip.textContent = q ? `${q}p` : T("sQualityAuto");
      chip.addEventListener("click", async (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        closeQualityMenu();
        try { await chrome.storage.local.set({ klipsDefaultQuality: q }); } catch (_) {}
        showDynamicIslandMessage(T("mQualitySet", { q: q ? `${q}p` : T("sQualityAuto") }), { info: true });
      });
      row.appendChild(chip);
    }
    if (isPhoto) title.remove();   // quality is a video setting
    else { menu.appendChild(row); sep(); }

    // Language: one row with the current one; a click opens the list under it
    const langItem = document.createElement("button");
    langItem.type = "button";
    langItem.setAttribute("role", "menuitem");
    langItem.setAttribute("aria-expanded", "false");
    langItem.className = "clip-qp-item clip-qp-lang";
    langItem.innerHTML = `<span class="clip-qp-ico">${menuIcon.lang}</span><span class="clip-qp-label"></span><span class="clip-qp-value"></span>`;
    langItem.querySelector(".clip-qp-label").textContent = T("language");
    langItem.querySelector(".clip-qp-value").textContent = KLIPS_I18N.languageNames[KLIPS_I18N.lang];
    const langList = document.createElement("div");
    langList.className = "clip-qp-chips";
    langList.setAttribute("role", "group");
    langList.style.display = "none";
    for (const code of KLIPS_I18N.languages) {
      const opt = document.createElement("button");
      opt.type = "button";
      opt.className = "clip-qp-chip";
      opt.setAttribute("role", "menuitemradio");
      opt.setAttribute("aria-checked", String(code === KLIPS_I18N.lang));
      opt.textContent = KLIPS_I18N.languageNames[code];
      opt.addEventListener("click", async (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        closeQualityMenu();
        try { await chrome.storage.local.set({ klipsLang: code }); } catch (_) {}
        KLIPS_I18N.setLang(code);
        showDynamicIslandMessage(`${T("language")}: ${KLIPS_I18N.languageNames[code]}`, { info: true });
      });
      langList.appendChild(opt);
    }
    langItem.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const open = langList.style.display === "none";
      langList.style.display = open ? "" : "none";
      langItem.setAttribute("aria-expanded", String(open));
      place();
    });
    menu.append(langItem, langList);
    // (No "Turn KLIPS off" here any more: it was pressed by accident. The popup's switch does it.)

    menu.addEventListener("click", (ev) => ev.stopPropagation());
    document.documentElement.appendChild(menu);
    const place = () => {   // keeps the whole menu on the screen, also after the language list opens
      const r = menu.getBoundingClientRect();
      menu.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + "px";
      menu.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + "px";
    };
    place();
    qualityMenuEl = menu;
    const first = menu.querySelector("button");
    if (first) first.focus({ preventScroll: true });
  }

  /** "1:23.5", "83", "83,5" or "1:02:03" → seconds; null when it isn't a time. */
  function parseTrimTime(text) {
    const parts = String(text).trim().replace(",", ".").split(":");
    if (parts.length > 3 || !parts.every((p, i) => (i === parts.length - 1 ? /^\d+(\.\d*)?$/ : /^\d+$/).test(p))) return null;
    return parts.reduce((sum, p) => sum * 60 + Number(p), 0);
  }

  /** Trim window: preview of the page's own video (drawn on a canvas, so it works for blob:
   *  streams too), play/pause, and a range bar over the whole video. */
  function closeTrimWindow() {
    if (trimEl && trimEl.__cleanup) trimEl.__cleanup();
  }

  function openTrimWindow(wrapper, video) {
    closeTrimWindow();
    const D = video.duration;
    const fmt = (t) => {
      t = Math.max(0, t);
      const m = Math.floor(t / 60), s = Math.floor(t % 60), d = Math.floor((t * 10) % 10);
      return `${m}:${String(s).padStart(2, "0")}.${d}`;
    };
    const cur = video.currentTime || 0;
    let s = 0, e = D;
    if (D > 60) { s = Math.max(0, Math.min(D - 30, cur - 15)); e = Math.min(D, s + 30); }
    const wasPlaying = !video.paused;
    const wasMuted = video.muted;

    const back = document.createElement("div");
    back.className = "clip-trim-backdrop";
    back.innerHTML = `
      <div class="clip-trim-card" role="dialog" aria-modal="true">
        <div class="clip-trim-head">
          <span class="clip-trim-title">${menuIcon.trim}<span></span></span>
          <button type="button" class="clip-trim-x">✕</button>
        </div>
        <div class="clip-trim-stage">
          <canvas class="clip-trim-canvas"></canvas>
          <button type="button" class="clip-trim-play"></button>
        </div>
        <div class="clip-range">
          <div class="clip-range-track">
            <div class="clip-range-sel"></div>
            <div class="clip-range-playhead"></div>
            <div class="clip-range-handle" data-h="s" role="slider" tabindex="0"></div>
            <div class="clip-range-handle" data-h="e" role="slider" tabindex="0"></div>
          </div>
          <div class="clip-range-scale"><span>0:00</span><span class="clip-trim-dur"></span></div>
        </div>
        <div class="clip-trim-foot">
          <span class="clip-trim-times">
            <input type="text" class="clip-trim-time" data-t="s" inputmode="decimal" autocomplete="off" spellcheck="false">
            <span>–</span>
            <input type="text" class="clip-trim-time" data-t="e" inputmode="decimal" autocomplete="off" spellcheck="false">
            <span class="clip-trim-info"></span>
          </span>
          <button type="button" class="clip-trim-go">${menuIcon.trim}<span></span></button>
        </div>
      </div>`;
    const $ = (sel) => back.querySelector(sel);
    $(".clip-trim-title span").textContent = T("trimTitle");
    $(".clip-trim-x").title = T("close");
    $(".clip-trim-play").title = T("trimPlay");
    $(".clip-range-track").title = T("rangeHint");
    $('[data-h="s"]').setAttribute("aria-label", T("start"));
    $('[data-h="e"]').setAttribute("aria-label", T("end"));
    $(".clip-trim-dur").textContent = fmt(D);
    $(".clip-trim-go span").textContent = T("copyClip");

    const canvas = $(".clip-trim-canvas");
    const ctx = canvas.getContext("2d");
    const playBtn = $(".clip-trim-play");
    const track = $(".clip-range-track");
    const selEl = $(".clip-range-sel"), playEl = $(".clip-range-playhead");
    const hS = $('[data-h="s"]'), hE = $('[data-h="e"]');
    const info = $(".clip-trim-info");
    const inS = $('[data-t="s"]'), inE = $('[data-t="e"]');
    inS.title = T("start");
    inE.title = T("end");
    inS.setAttribute("aria-label", T("start"));
    inE.setAttribute("aria-label", T("end"));

    // canvas size follows the video's shape (vertical Shorts stay vertical)
    function sizeCanvas() {
      const vw = video.videoWidth || 9, vh = video.videoHeight || 16;
      const maxW = Math.min(innerWidth * 0.86, 720), maxH = innerHeight * 0.58;
      const k = Math.min(maxW / vw, maxH / vh);
      const w = Math.round(vw * k), h = Math.round(vh * k), dpr = Math.min(2, devicePixelRatio || 1);
      canvas.style.width = w + "px";
      canvas.style.height = h + "px";
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    sizeCanvas();

    const pct = (t) => (t / D) * 100;
    let lastS = "", lastE = "", lastInfo = "", lastPaused = null, lastPlayLeft = "";
    function render() {
      const pPct = pct(video.currentTime || 0) + "%";
      if (pPct !== lastPlayLeft) { playEl.style.left = pPct; lastPlayLeft = pPct; }
      const sTxt = fmt(s), eTxt = fmt(e);
      if (sTxt !== lastS || eTxt !== lastE) {
        const sPct = pct(s) + "%", ePct = pct(e) + "%";
        hS.style.left = sPct;
        hE.style.left = ePct;
        selEl.style.left = sPct;
        selEl.style.width = Math.max(0, pct(e) - pct(s)) + "%";
        hS.setAttribute("aria-valuetext", sTxt);
        hE.setAttribute("aria-valuetext", eTxt);
        lastS = sTxt;
        lastE = eTxt;
      }
      if (document.activeElement !== inS && inS.value !== sTxt) inS.value = sTxt;
      if (document.activeElement !== inE && inE.value !== eTxt) inE.value = eTxt;
      const infoTxt = `· ${T("sec", { n: Math.round((e - s) * 10) / 10 })}`;
      if (infoTxt !== lastInfo) { info.textContent = infoTxt; lastInfo = infoTxt; }
      if (video.paused !== lastPaused) {
        playBtn.textContent = video.paused ? "▶" : "❚❚";
        lastPaused = video.paused;
      }
    }

    let drag = null, raf = 0;
    // loop inside the chosen part while it plays (every frame, and on timeupdate as a backstop
    // for when frames don't run, e.g. a background tab)
    const keepInRange = () => {
      if (!drag && !video.paused && (video.currentTime >= e - 0.04 || video.currentTime < s - 0.25)) video.currentTime = s;
    };
    const onTime = () => { keepInRange(); render(); };
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("play", onTime);
    video.addEventListener("pause", onTime);
    function frame() {
      raf = requestAnimationFrame(frame);
      if (!video.isConnected) { cleanup(); return; }
      keepInRange();
      try { ctx.drawImage(video, 0, 0, canvas.width, canvas.height); } catch (_) {}
      render();
    }

    const seek = (t) => { try { video.currentTime = Math.max(0, Math.min(D, t)); } catch (_) {} };
    const play = () => { const p = video.play(); if (p && p.catch) p.catch(() => {}); };
    const togglePlay = () => { if (video.paused) { if (video.currentTime >= e - 0.05 || video.currentTime < s) seek(s); play(); } else video.pause(); render(); };
    playBtn.addEventListener("click", togglePlay);
    canvas.addEventListener("click", togglePlay);

    const timeAt = (clientX) => {
      const r = track.getBoundingClientRect();
      return Math.max(0, Math.min(D, ((clientX - r.left) / r.width) * D));
    };
    const round = (t) => Math.round(t * 10) / 10;
    function dragTo(clientX) {
      const t = timeAt(clientX);
      if (drag.mode === "s") { s = round(Math.max(e - TRIM_MAX, Math.min(t, e - 1))); seek(s); }
      else if (drag.mode === "e") { e = round(Math.min(s + TRIM_MAX, Math.max(t, s + 1), D)); seek(e); }
      else {
        const len = drag.e0 - drag.s0;
        s = round(Math.max(0, Math.min(D - len, drag.s0 + (t - drag.t0))));
        e = round(s + len);
        seek(s);
      }
      render();
    }
    track.addEventListener("pointerdown", (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      const t = timeAt(ev.clientX);
      const h = ev.target.closest(".clip-range-handle");
      const mode = h ? h.getAttribute("data-h") : ev.target.closest(".clip-range-sel") ? "m" : Math.abs(t - s) <= Math.abs(t - e) ? "s" : "e";
      drag = { mode, t0: t, s0: s, e0: e, playing: !video.paused };
      video.pause();
      track.classList.add("dragging");
      try { track.setPointerCapture(ev.pointerId); } catch (_) {}
      if (mode !== "m") dragTo(ev.clientX);
    });
    track.addEventListener("pointermove", (ev) => { if (drag) dragTo(ev.clientX); });
    const endDrag = () => {
      if (!drag) return;
      const resume = drag.playing || drag.mode !== "e";
      drag = null;
      track.classList.remove("dragging");
      seek(s);
      if (resume) play();
    };
    track.addEventListener("pointerup", endDrag);
    track.addEventListener("pointercancel", endDrag);
    for (const h of [hS, hE]) {
      h.addEventListener("keydown", (ev) => {
        if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
        ev.preventDefault();
        ev.stopPropagation();
        const step = (ev.shiftKey ? 1 : 0.1) * (ev.key === "ArrowLeft" ? -1 : 1);
        if (h === hS) { s = round(Math.max(0, e - TRIM_MAX, Math.min(s + step, e - 1))); seek(s); }
        else { e = round(Math.min(D, s + TRIM_MAX, Math.max(e + step, s + 1))); seek(e); }
        render();
      });
    }

    // Start / end typed by hand: "1:23.5", "83" or "1:02:03". A start after the end (or the other
    // way round) moves the whole part and keeps its length.
    function setTime(which, t) {
      const len = Math.min(e - s, TRIM_MAX);
      if (which === "s") {
        s = round(Math.max(0, Math.min(t, D - 1)));
        if (e < s + 1) e = round(Math.min(D, s + len));
        e = Math.min(e, round(s + TRIM_MAX));
      } else {
        e = round(Math.min(D, Math.max(t, 1)));
        if (s > e - 1) s = round(Math.max(0, e - len));
        s = Math.max(s, round(e - TRIM_MAX), 0);
      }
      seek(s);
    }
    function commitTime(input) {
      const t = parseTrimTime(input.value);
      if (t !== null && input.value !== fmt(input === inS ? s : e)) setTime(input.dataset.t, t);
      input.value = fmt(input === inS ? s : e);
      render();
    }
    for (const input of [inS, inE]) {
      input.addEventListener("focus", () => input.select());
      input.addEventListener("blur", () => commitTime(input));
    }

    $(".clip-trim-go").addEventListener("click", () => {
      if (e - s < 0.5) { showDynamicIslandMessage(T("endAfterStart")); return; }
      wrapper.__klipsRange = { s: round(s), e: round(e), at: Date.now() };
      cleanup();
      wrapper.click();   // the button's own handler finds the video URL; triggerCapture adds the range
    });

    const onKey = (ev) => {
      const input = ev.target === inS || ev.target === inE ? ev.target : null;
      if (input && ev.key !== "Escape") {
        ev.stopPropagation();   // the page's shortcuts must not react to what is typed here
        if (ev.key === "Enter") { ev.preventDefault(); $(".clip-trim-go").focus({ preventScroll: true }); }   // leaving the field applies it
        else if (ev.key === "ArrowUp" || ev.key === "ArrowDown") {
          ev.preventDefault();
          commitTime(input);
          setTime(input.dataset.t, (input === inS ? s : e) + (ev.key === "ArrowUp" ? 1 : -1));
          input.value = fmt(input === inS ? s : e);
          render();
        }
        return;
      }
      if (ev.key === "Escape") { ev.stopPropagation(); cleanup(); }
      else if (ev.key === " " && !ev.target.closest("button")) { ev.preventDefault(); ev.stopPropagation(); togglePlay(); }
    };
    const onResize = () => sizeCanvas();
    function cleanup() {
      cancelAnimationFrame(raf);
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("play", onTime);
      video.removeEventListener("pause", onTime);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onResize);
      back.remove();
      if (trimEl === back) trimEl = null;
      video.muted = wasMuted;
      if (!wasPlaying) video.pause(); else play();
    }
    back.__cleanup = cleanup;
    $(".clip-trim-x").addEventListener("click", cleanup);
    back.addEventListener("pointerdown", (ev) => { if (ev.target === back) cleanup(); });
    // the page underneath must not see clicks, keys or scrolls made in the window
    for (const type of ["click", "mousedown", "pointerup", "dblclick", "contextmenu", "keyup", "keypress", "focusin", "focusout"]) {
      back.addEventListener(type, (ev) => ev.stopPropagation());
    }
    // a wheel over the window must not scroll the page (on Shorts / Reels that moves to the next video)
    back.addEventListener("wheel", (ev) => { ev.preventDefault(); ev.stopPropagation(); }, { passive: false });
    back.addEventListener("touchmove", (ev) => { if (!ev.target.closest(".clip-range-track")) ev.preventDefault(); }, { passive: false });
    back.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onResize);
    if (!video.videoWidth) video.addEventListener("loadedmetadata", sizeCanvas, { once: true });

    document.documentElement.appendChild(back);
    trimEl = back;
    seek(s);
    play();
    raf = requestAnimationFrame(frame);
    $(".clip-trim-go").focus({ preventScroll: true });
  }

  /** Off switch (menu → Turn KLIPS off, popup → toggle): no KLIPS buttons on any site. */
  let klipsOff = false;
  function removeAllKlipsUi() {
    closeQualityMenu();
    closeTrimWindow();
    const sel = ALL_KLIPS_SELECTORS + ", .clip-inline-action";
    document.querySelectorAll(sel).forEach(el => el.remove());
    // Reddit / LinkedIn put their action bars in shadow roots
    document.querySelectorAll("*").forEach(el => {
      if (el.shadowRoot) el.shadowRoot.querySelectorAll(sel).forEach(x => x.remove());
    });
  }
  function setKlipsOff(off) {
    klipsOff = !!off;
    if (klipsOff) removeAllKlipsUi();
    else scheduleScan(50);
  }
  try {
    chrome.storage.local.get("klipsOff", (r) => { if (r && r.klipsOff) setKlipsOff(true); });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes.klipsOff && !!changes.klipsOff.newValue !== klipsOff) setKlipsOff(changes.klipsOff.newValue);
    });
  } catch (_) {}

  const qualityTarget = (el) => {
    const w = el && el.closest && el.closest(QUALITY_TARGETS);
    return w && w.getAttribute("data-loading") !== "true" ? w : null;
  };
  on(document, "contextmenu", (e) => {
    const w = qualityTarget(e.target);
    if (!w) return;
    e.preventDefault();
    e.stopPropagation();
    openQualityMenu(w, e.clientX, e.clientY);
  }, true);
  let pressTimer = null, pressStart = null;
  on(document, "pointerdown", (e) => {
    if (qualityMenuEl && !qualityMenuEl.contains(e.target)) closeQualityMenu();
    suppressNextClick = null;   // a new press: a long-press that ended without a click is over
    const w = e.button === 0 ? qualityTarget(e.target) : null;
    if (!w) return;
    pressStart = { x: e.clientX, y: e.clientY };
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => {
      pressTimer = null;
      suppressNextClick = w;   // the click that ends this press must not start a clip
      openQualityMenu(w, pressStart.x, pressStart.y);
    }, 550);
  }, true);
  const cancelPress = () => { clearTimeout(pressTimer); pressTimer = null; };
  on(document, "pointerup", cancelPress, true);
  on(document, "pointercancel", cancelPress, true);
  on(document, "pointermove", (e) => {
    if (pressTimer && pressStart && Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y) > 8) cancelPress();
  }, true);
  on(document, "click", (e) => {
    cancelPress();   // a click means the press is over, even if its pointerup never reached us
    if (suppressNextClick && suppressNextClick.contains(e.target) && e.isTrusted) {
      suppressNextClick = null;
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }, true);
  on(document, "keydown", (e) => { if (e.key === "Escape") closeQualityMenu(); }, true);
  on(window, "scroll", (e) => { if (qualityMenuEl && !qualityMenuEl.contains(e.target)) closeQualityMenu(); }, { passive: true, capture: true });
  // Discoverable: the button's tooltip mentions the menu
  on(document, "pointerover", (e) => {
    const w = qualityTarget(e.target);
    if (!w) return;
    if (w.classList.contains("clip-photo")) return;
    const hint = T("qHint");
    const holder = w.title ? w : (w.querySelector("[title]") || w);
    if (!String(holder.title || "").includes(hint)) holder.title = (holder.title ? holder.title + "\n" : "") + hint;
  }, true);

  /**
   * The button while a clip is being made: only the finished part is lit, with a moving liquid
   * edge (30% done = 30% lit), the outline fills along with it, and scissors cut the word along its
   * middle, from left to right. Drawn over the button, so its size never changes. Styled and animated from here
   * instead of content.css, which doesn't reach into Reddit's shadow DOM.
   */
  function startButtonFill(face) {
    const w = face ? face.offsetWidth : 0, h = face ? face.offsetHeight : 0;
    if (!w || !h) return null;
    const NS = "http://www.w3.org/2000/svg";
    const add = (parent, tag, attrs = {}, css = {}) => {
      const el = document.createElementNS(NS, tag);
      for (const k in attrs) el.setAttribute(k, attrs[k]);
      for (const k in css) el.style.setProperty(k, css[k], "important");
      parent.appendChild(el);
      return el;
    };
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const loop = (el, frames, duration, more = {}) => { if (!calm) el.animate(frames, { duration, iterations: Infinity, easing: "linear", ...more }); };
    const look = getComputedStyle(face);
    const round = w < h * 1.4;
    const r = Math.min(parseFloat(look.borderTopLeftRadius) || 0, h / 2, w / 2) || (round ? h / 2 : 0);
    const oldPosition = look.position === "static" ? face.style.getPropertyValue("position") : null;
    const labelEl = Array.from(face.querySelectorAll("span")).reverse().find((s) => !s.children.length && s.textContent.trim());
    const label = round || !labelEl ? "" : labelEl.textContent.trim();

    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", "klips-fill");
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.setAttribute("aria-hidden", "true");
    const css = { position: "absolute", left: `${-face.clientLeft}px`, top: `${-face.clientTop}px`, width: `${w}px`, height: `${h}px`, "max-width": "none", "max-height": "none", margin: "0", padding: "0", display: "block", overflow: "hidden", "border-radius": `${r}px`, "pointer-events": "none", transform: "none" };
    for (const k in css) svg.style.setProperty(k, css[k], "important");

    // the lit button
    const id = "klips-lit-" + Math.random().toString(36).slice(2, 9);
    const grad = add(add(svg, "defs"), "linearGradient", { id, x1: 0, y1: 0, x2: 1, y2: 1 });
    const colors = ["#8a2f86", "#f07cc6"].map((c, i) => add(grad, "stop", { offset: i }, { "stop-color": c, transition: "stop-color .35s" }));
    add(svg, "rect", { width: w, height: h }, { fill: `url(#${id})` });

    // the word, cut along its middle: scissors run from left to right, the upper half lifts off
    // the lower one behind them. Round buttons have no word, only the scissors.
    const size = round ? Math.min(w, h) * 0.46 : Math.min(h * 0.56, 18);
    const T0 = 2600;
    const wordWidth = label ? Math.min(labelEl.offsetWidth || label.length * 7, w - 8) : 0;
    const left = (w - wordWidth) / 2, right = (w + wordWidth) / 2;
    if (label) {
      const font = getComputedStyle(labelEl);
      const gap = Math.min(3, h * 0.1), tilt = Math.atan2(gap * 1.6, wordWidth) * 180 / Math.PI;
      for (const [part, y, dir] of [["top", -h, -1], ["bottom", h / 2, 1]]) {
        const clip = add(svg.firstChild, "clipPath", { id: `${id}-${part}` });
        add(clip, "rect", { x: -w, y, width: w * 3, height: h * 1.5 });
        const half = add(svg, "g", { "clip-path": `url(#${id}-${part})` }, { "transform-origin": `${right}px ${h / 2}px` });
        add(half, "text", { x: w / 2, y: h / 2, "text-anchor": "middle", "dominant-baseline": "central" },
          { fill: "#fff", "font-family": font.fontFamily, "font-size": font.fontSize, "font-weight": font.fontWeight, "letter-spacing": "normal" }).textContent = label;
        const whole = { transform: "translateY(0px) rotate(0deg)" }, open = { transform: `translateY(${dir * gap}px) rotate(0deg)` };
        loop(half, [whole, { ...whole, offset: 0.1 }, { transform: `translateY(0px) rotate(${-dir * tilt}deg)`, offset: 0.48 }, { ...open, offset: 0.56 }, { ...open, offset: 0.82, easing: "ease-in-out" }, { ...whole, offset: 0.92 }, whole], T0);
      }
    }
    let cut = null;
    if (round || !calm) {
      cut = add(svg, "g");
      const tool = add(cut, "g", { transform: `translate(${w / 2} ${h / 2}) scale(${size / 24}) translate(-12 -12)` });
      const line = { fill: "none", stroke: "#fff", "stroke-width": "2.4", "stroke-linecap": "round", "stroke-linejoin": "round" };
      for (const [cy, y2, dir] of [[6, 20, -1], [18, 4, 1]]) {
        const blade = add(tool, "g", {}, { "transform-origin": "12px 12px" });
        add(blade, "circle", { cx: 6, cy, r: 3 }, line);
        add(blade, "path", { d: `M8.12 ${cy === 6 ? 8.12 : 15.88}L20 ${y2}` }, line);
        loop(blade, [{ transform: "rotate(0deg)" }, { transform: `rotate(${dir * 32}deg)`, offset: 0.4 }, { transform: "rotate(0deg)" }], label ? 320 : 560, { easing: "ease-in-out" });
      }
      if (!round) {
        const at = (x) => ({ transform: `translateX(${x - w / 2}px)` });
        loop(cut, [at(-size), { ...at(left - size / 2), offset: 0.1 }, { ...at(right), offset: 0.48 }, { ...at(w + size), offset: 0.62 }, at(w + size)], T0);
      }
    }
    // the part that is not done yet lies in the dark; its edge is the surface of the liquid.
    // Pills fill from the left, round buttons from the bottom (the same drawing, turned).
    const along = round ? h : w, across = round ? w : h;
    const amp = Math.max(1.6, across * 0.08), wave = across * 1.1;
    const tank = add(svg, "g", round ? { transform: `translate(0 ${h}) rotate(-90)` } : {});
    const level = add(tank, "g", {}, { transition: "transform .7s cubic-bezier(.3,.9,.3,1)" });
    for (const [a, len, ms, back, dark] of [[amp * 1.5, wave * 1.35, 2300, true, 0.3], [amp, wave, 1500, false, 0.42]]) {
      let d = `M0 ${-len}`;
      for (let y = -len, s = 1; y < across + len; y += len / 2, s = -s) d += `q${s * a * 2} ${len / 4} 0 ${len / 2}`;
      const veil = add(level, "path", { d: `${d}H${along * 2 + 40}V${-len}Z` }, { fill: `rgba(22,6,30,${dark})` });
      loop(veil, [{ transform: `translateY(${back ? -len : 0}px)` }, { transform: `translateY(${back ? 0 : -len}px)` }], ms);
    }

    // outline
    const sw = h < 26 ? 1.5 : 2;
    const edge = { x: sw / 2, y: sw / 2, width: w - sw, height: h - sw, rx: Math.max(0, r - sw / 2), pathLength: 100 };
    add(svg, "rect", edge, { fill: "none", stroke: "rgba(255,255,255,.2)", "stroke-width": sw });
    const ring = add(svg, "rect", edge, { fill: "none", stroke: "#fff", "stroke-width": sw, "stroke-linecap": "round", "stroke-dasharray": "0 101", transition: "stroke-dasharray .7s cubic-bezier(.3,.9,.3,1)" });

    if (oldPosition !== null) face.style.setProperty("position", "relative", "important");
    // pct: what the desktop service reports. drift: a little more while it is silent (see triggerCapture)
    const set = (pct, drift = 0) => {
      const p = Math.min(100, pct + drift);
      svg.dataset.pct = String(Math.round(pct));
      level.style.setProperty("transform", `translateX(${(p / 100) * (along + amp * 4) - amp * 2}px)`, "important");
      ring.style.setProperty("stroke-dasharray", `${p} ${p >= 100 ? 0 : 100 - p + 1}`, "important");
    };
    set(0);
    face.appendChild(svg);
    return {
      set,
      /** Copied: the whole button turns green, with its word (or the scissors) at rest. */
      done() {
        set(100);
        svg.dataset.done = "1";
        svg.getAnimations({ subtree: true }).forEach((a) => { if (!(a instanceof CSSTransition)) a.cancel(); });
        if (cut && label) cut.remove();
        tank.remove();
        colors.forEach((c, i) => c.style.setProperty("stop-color", ["#059669", "#22c55e"][i], "important"));
      },
      remove() {
        svg.remove();
        if (oldPosition !== null) { if (oldPosition) face.style.setProperty("position", oldPosition); else face.style.removeProperty("position"); }
      },
    };
  }
  /** YouTube sometimes builds its button row anew while a clip is being made, and the working
   *  button was replaced by a fresh one: it looked stuck, and pressing again started the same clip
   *  twice. The scan puts the working button back instead. */
  const busyButtons = new Map();   // button -> link of the video it is copying
  const busyIsLost = () => Array.from(busyButtons.keys()).some((b) => !b.isConnected && b.getAttribute("data-loading") === "true");
  const canSwapForBusy = (btn) => btn.getAttribute("data-loading") !== "true" && !btn.__klipsFill && busyIsLost();
  function lostBusyButton(cls, url) {
    const same = typeof url === "function" ? url : (its) => its === url;
    for (const [btn, its] of busyButtons) {
      if (btn.getAttribute("data-loading") !== "true") busyButtons.delete(btn);
      else if (!btn.isConnected && same(its) && btn.classList.contains(cls)) { btn.__klipsMoved = true; return btn; }
    }
    return null;
  }

  /** The browser stopped the extension's worker in the middle of a clip. The desktop service goes
   *  on: wait for its answer. undefined = the button was let go meanwhile (cancelled, standstill). */
  async function lostResult(btn, jobId) {
    for (let silent = 0; silent < 6;) {
      await new Promise((r) => setTimeout(r, 1000));
      if (btn.getAttribute("data-loading") !== "true") return undefined;
      const r = await new Promise((done) => {
        try { chrome.runtime.sendMessage({ action: "CLIP_RESULT", jobId }, (x) => done(chrome.runtime.lastError ? null : x)); } catch (_) { done(null); }
      });
      if (r && r.result) return r.result;
      silent = r && r.known ? 0 : silent + 1;
    }
    return null;
  }

  /** The same video pressed again: its file is still here, so it goes on the clipboard again at
   *  once (something else may have been copied since). false = the file is gone, clip it anew. */
  const DUP_WINDOW = 10 * 60 * 1000;
  let lastCopy = { key: null, at: 0, filePath: null };
  let againAt = 0;
  async function copiedAgain(key, marker) {
    if (!key || lastCopy.key !== key || Date.now() - lastCopy.at > DUP_WINDOW) return false;
    if (!marker && !lastCopy.filePath) return false;
    if (Date.now() - againAt < 700) return true;   // the same tap often arrives twice
    againAt = Date.now();
    let r = null;
    try {
      if (marker) await navigator.clipboard.writeText(marker);   // still inside the click
      r = await chrome.runtime.sendMessage({ action: "COPY_AGAIN", filePath: lastCopy.filePath, marker });
    } catch (_) {}
    if (!r || !r.success) { againAt = 0; return false; }
    lastCopy.at = Date.now();
    showDynamicIslandMessage(T("alreadyCopied", { key: PASTE_KEY }), { info: true, icon: ICONS.check });
    stat("already-copied", marker ? "web" : "app");
    return true;
  }
  function rememberCopy(key, filePath) { lastCopy = { key, at: Date.now(), filePath: filePath || null }; }
  /** One anonymous count per press (see sendStat in background.js; off in Settings). */
  function stat(result, mode) {
    try { chrome.runtime.sendMessage({ action: "STAT", result: String(result || "error"), mode }, () => void chrome.runtime.lastError); } catch (_) {}
    if (result === "ok") {
      countForRating();
      try {
        chrome.storage.local.get("klipsCopyTotal", (r) => {
          if (chrome.runtime.lastError) return;
          chrome.storage.local.set({ klipsCopyTotal: ((r && r.klipsCopyTotal) || 0) + 1 }, () => void chrome.runtime.lastError);
        });
      } catch (_) {}
    }
  }

  /** After the 10th video copied, ask once for a rating in the store it came from. Never again
   *  after that, whatever the answer; no reward is offered (store rules). */
  const RATE_AFTER = 10;
  function rateUrl() {
    if (/Firefox\//.test(navigator.userAgent)) return "https://addons.mozilla.org/firefox/addon/klips-copy-videos-not-links/reviews/";
    if (IS_STORE) return "https://chromewebstore.google.com/detail/fdednbmgodbelkbeapeboibkodpmpmid/reviews";
    return null;   // copies from the site have no store page to rate on
  }
  function countForRating() {
    const url = rateUrl();
    if (!url) return;
    try {
      chrome.storage.local.get("klipsRate", (r) => {
        if (chrome.runtime.lastError) return;
        const s = (r && r.klipsRate) || { n: 0, asked: false };
        if (s.asked) return;
        s.n = (s.n || 0) + 1;
        if (s.n >= RATE_AFTER) s.asked = true;
        chrome.storage.local.set({ klipsRate: s }, () => void chrome.runtime.lastError);
        if (!s.asked) return;
        // after the "copied" message has been read
        setTimeout(() => showDynamicIslandMessage(T("rateAsk"), {
          info: true, icon: ICONS.star || ICONS.check, action: { label: T("rateBtn"), url },
        }), 5000);
      });
    } catch (_) {}
  }

  /** Reddit streams picture and sound apart, which only the app can join. Its player also names
   *  ready MP4 files with sound: the largest up to 720p of the player showing this very video. */
  function redditMp4(videoEl, url) {
    const id = (String(url || "").match(/v\.redd\.it\/([a-z0-9]+)/i) || [])[1];
    const root = videoEl && videoEl.getRootNode && videoEl.getRootNode();
    const own = (root && root.host) || (videoEl && videoEl.closest && videoEl.closest("shreddit-player-2, shreddit-player"));
    const isIt = (p) => {
      const post = p.closest("shreddit-post");
      return [p.getAttribute("src"), p.getAttribute("preview"), post && post.getAttribute("content-href")]
        .some((a) => (String(a || "").match(/v\.redd\.it\/([a-z0-9]+)/i) || [])[1] === id);
    };
    const player = own && own.getAttribute("packaged-media-json") ? own
      : id ? Array.from(document.querySelectorAll("shreddit-player-2, shreddit-player")).find(isIt) : null;
    let best = null;
    try {
      const list = JSON.parse(player.getAttribute("packaged-media-json")).playbackMp4s.permutations;
      for (const { source } of list) {
        if (!/^https:\/\/([a-z0-9-]+\.)*redd\.it\//i.test(source.url)) continue;
        const side = Math.min(source.dimensions.width, source.dimensions.height);
        const better = !best || (best.side > 720 ? side < best.side : side <= 720 && side > best.side);
        if (better) best = { side, url: source.url };
      }
    } catch (_) {}
    return best && best.url;
  }

  /** Lite mode, no desktop app: the video's link goes on the clipboard right away (still inside
   *  the click, so the browser allows it) and the file waits in the extension. Ctrl+V in a web
   *  chat pastes the file in place of that link (drop-bridge.js); anywhere else, the link. */
  async function liteCapture(targetWrapper, videoEl, exactUrl, sound = false) {
    if (targetWrapper.getAttribute("data-loading") === "true") return;
    const isCdn = (u) => /cdninstagram\.com|fbcdn\.net|licdn\.com|tiktokcdn|twimg\.com/i.test(u || "");
    let link = exactUrl && /^https?:/i.test(exactUrl) && !isCdn(exactUrl) ? exactUrl : location.href;
    let domSrc = videoEl ? (videoEl.currentSrc || videoEl.src || null) : null;
    if (!domSrc && isCdn(exactUrl)) domSrc = exactUrl;
    if (/(^|\.)reddit\.com$/.test(location.hostname)) {
      domSrc = redditMp4(videoEl, exactUrl) || domSrc;
      link = link.replace(/\/DASHPlaylist\.mpd$/, "");   // pasted where no file fits, this opens the post
    }
    const onTikTok = /(^|\.)tiktok\.com$/.test(location.hostname);
    // no address of its own (a feed): the page's address alone would also match the next video
    const dupKey = [sound ? "lite-sound" : "lite", link, link === exactUrl && !/instagram\.com$/.test(location.hostname) ? "" : domSrc || ""].join("|");
    if (await copiedAgain(dupKey, link)) return;
    let copied = false;
    try { await navigator.clipboard.writeText(link); copied = true; } catch (_) {}
    targetWrapper.setAttribute("data-loading", "true");
    showDynamicIslandMessage(T(sound ? "preparingAudio" : "litePreparing"), { info: true, icon: ICONS.spinner });
    let res = null;
    // X and TikTok play a stream, but their pages also hold the plain file: the mark tells the worker which video/card
    const pickEl = videoEl || (onTikTok && targetWrapper.__klipsPickEl) || null;
    const pick = pickEl && /(^|\.)(x|twitter|tiktok)\.com$/.test(location.hostname) ? Math.random().toString(36).slice(2).padEnd(10, "0") : undefined;
    if (pick) pickEl.setAttribute("data-klips-pick", pick);
    try { res = await chrome.runtime.sendMessage({ action: "LITE_CLIP", url: link, domSrc, marker: link, pick, sound }); }
    catch (_) { res = { success: false, error: "reload" }; }
    if (pick) pickEl.removeAttribute("data-klips-pick");
    targetWrapper.removeAttribute("data-loading");
    resetButtonState(targetWrapper);
    stat(res && res.success ? (copied ? "ok" : "no-clipboard") : (res && res.error) || "error", "web");
    const save = res && res.success ? { label: sound ? T("downloadMp3").replace("MP3", "M4A") : T("downloadMp4"), run: () => saveLiteClip(res.name) } : null;
    if (res && res.success && copied) {
      rememberCopy(dupKey);
      showDynamicIslandMessage(T("liteReady", { key: PASTE_KEY }), { info: true, icon: ICONS.check, action: save });
    } else if (res && res.success) {
      showDynamicIslandMessage(T("liteNoClipboard"), { action: save });   // the video is ready, the browser refused the clipboard
    } else if (res && res.error === "no-sound") {
      showDynamicIslandMessage(T("noSound"));
    } else if (res && res.error === "reload") {
      showDynamicIslandMessage(T("extUpdated"));
    } else {
      showNeedsAppMessage(res && res.error === "too-big" ? "liteTooBig" : onTikTok ? "liteNeedsAppTikTok" : "liteNeedsApp");
    }
  }

  /** The file that waits in the extension, saved to Downloads (no desktop app needed). */
  async function saveLiteClip(name) {
    let r = null;
    try { r = await chrome.runtime.sendMessage({ action: "GET_LITE_CLIP" }); } catch (_) {}
    if (!r || !r.success || r.name !== name) { showDynamicIslandMessage(T("liteGone")); return false; }   // a newer clip took its place
    const bin = atob(r.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: /\.m4a$/.test(name) ? "audio/mp4" : "video/mp4" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return true;
  }

  // Only the foreground player can warm a clip. This runs from media events;
  // no timer polls every player in an idle tab.
  let canPrepare = null; // Count playback while waiting for helper capability.
  let watched = null;
  const watchSource = v => v.currentSrc || v.src || "";
  const newClipJob = () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36);

  function dropWatch() {
    const w = watched;
    watched = null;
    if (!w?.pending || w.claimed || w.done) return;
    try { chrome.runtime.sendMessage({ action: "CANCEL_JOB", jobId: w.job }, () => void chrome.runtime.lastError); } catch (_) {}
  }

  function watchVisible(v) {
    if (!v.isConnected || document.hidden || klipsOff || !isCompanionActive) return false;
    const r = v.getBoundingClientRect();
    const width = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
    const height = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    return width >= 150 && height >= 120 &&
      width * height >= 0.5 * Math.min(r.width, innerWidth) * Math.min(r.height, innerHeight);
  }

  function watchUrl(v) {
    const host = location.hostname;
    if (/(^|\.)(x|twitter)\.com$/.test(host)) {
      const tweet = v.closest("article");
      if (!tweet) return null;
      const link = findTwitterTweetUrl(tweet);
      const index = link && tweetMediaIndex(tweet, v);
      const base = index && link.match(/^https?:\/\/[^/]+\/[^/]+\/status\/\d+/);
      return base ? base[0] + "/video/" + index : link;
    }
    if (/(^|\.)tiktok\.com$/.test(host)) {
      // Never background-prefetch TikTok with browser cookies while passively scrolling (can trip CDN/WAF limits).
      return null;
    }
    if (/(^|\.)instagram\.com$/.test(host)) {
      const btn = Array.from(document.querySelectorAll(".clip-reels-action-wrapper")).find(b => b.__klipsVideo?.() === v);
      if (!btn?.__klipsPost) return null;
      const { likeBtn, postCard, mediaCard } = btn.__klipsPost;
      const item = v.hasAttribute("data-clip-item") && v.getAttribute("data-clip-src");
      if (item && /^https:\/\/[^/]+\.(cdninstagram\.com|fbcdn\.net)\//.test(item)) return item;
      const url = findInstagramVideoUrl(likeBtn, v, postCard || mediaCard);
      if (!/\/(reel|reels|p|tv)\/[\w-]+/.test(url || "")) return null;
      const slide = location.search.match(/[?&]img_index=(\d+)/);
      return slide && !url.includes("img_index=") ? url + (url.includes("?") ? "&" : "?") + "img_index=" + slide[1] : url;
    }
    const site = genericSite();
    if (!site) return null;
    const url = resolveGenericUrl(site, v.closest("shreddit-player-2,shreddit-player") || v);
    // Do not resolve an ambiguous feed page as a video.
    if (!url || (url === location.href.split("#")[0] && (!location.pathname.slice(1) ||
        (site.linkRe && !site.linkRe.test(url))))) return null;
    return url;
  }

  async function xPlayerUrl(video, job) {
    if (!video || !/(^|\.)(x|twitter)\.com$/.test(location.hostname)) return null;
    video.setAttribute("data-klips-pick", job);
    try { return await chrome.runtime.sendMessage({ action: "X_POST_MP4", pick: job }); }
    catch (_) { return null; }
    finally { if (video.getAttribute("data-klips-pick") === job) video.removeAttribute("data-klips-pick"); }
  }

  async function prepareWatched(w) {
    const inPageUrl = await xPlayerUrl(w.video, w.job);
    if (watched !== w || !watchVisible(w.video) || watchSource(w.video) !== w.src) return false;
    const response = await chrome.runtime.sendMessage({
      action: "PREPARE_VIDEO", url: w.url, jobId: w.job, inPageUrl, domSrc: w.src
    });
    return response?.success === true;
  }

  function watchPlayback(event) {
    const v = event.target;
    if (!event.isTrusted || canPrepare === false || document.hidden || klipsOff || isUserScrolling || !isCompanionActive ||
        v.tagName !== "VIDEO" || v.paused || v.ended || v.seeking || v.readyState < 2 ||
        !Number.isFinite(v.duration) || v.duration <= 0 || v.duration > 600 ||
        /\/(direct|messages|stories|story|live)(\/|$)/.test(location.pathname) ||
        navigator.connection?.saveData || !watchSource(v)) return;
    const now = performance.now();
    if (watched?.video === v && now - watched.last < 400) return;
    if (!watchVisible(v)) return;
    if (watched && watched.video !== v && !watched.video.paused && now - watched.last < 1500 && watchVisible(watched.video)) return;
    if (!watched || watched.video !== v || watched.src !== watchSource(v) || watched.page !== location.href) {
      dropWatch();
      watched = { video: v, src: watchSource(v), page: location.href, last: now, elapsed: 0, time: v.currentTime };
      return;
    }
    const w = watched;
    const dt = now - w.last;
    w.last = now;
    if (w.pending || w.claimed || v.currentTime === w.time) return;
    w.time = v.currentTime;
    if (dt < 1800) w.elapsed += dt;
    if (!canPrepare || w.elapsed < 10000 || Array.from(busyButtons.keys()).some(btn => btn.getAttribute("data-loading") === "true")) return;
    w.claimed = true;
    if (isLiveStream(v)) return;
    try { w.url = watchUrl(v); } catch (_) { return; }
    if (!w.url || !/^https:\/\//i.test(w.url)) return;
    w.claimed = false;
    w.job = newClipJob();
    w.pending = prepareWatched(w).catch(() => false).finally(() => { w.done = true; });
  }
  on(document, "timeupdate", watchPlayback, true);
  on(document, "visibilitychange", () => { if (document.hidden) dropWatch(); });
  on(window, "pagehide", dropWatch);
  on(document, "emptied", e => { if (watched?.video === e.target) dropWatch(); }, true);

  async function triggerCapture(targetWrapper, videoEl, platform, exactUrl, startTime, endTime, mediaFormat = "mp4", liveSeconds = null, maxHeight = null) {
    // "Copy sound only (MP3)" from the menu rides along with the click it makes (see saveSound)
    let soundOnly = false;
    const soundHolder = [targetWrapper, targetWrapper.closest && targetWrapper.closest(QUALITY_TARGETS)].find(w => w && w.__klipsSound);
    if (soundHolder) {
      const at = soundHolder.__klipsSound.at;
      soundHolder.__klipsSound = null;
      if (Date.now() - at < 5000 && !liveSeconds) { mediaFormat = "mp3"; soundOnly = true; }
    }
    // The 5-second check may be old (a tab opened in the background, the app just quit): ask now.
    // A missing app answers at once, so the click's clipboard permission is still there after it.
    if (!targetWrapper.getAttribute("data-loading") && Date.now() - healthAt > 4000) {
      try { helperMissing = !(await chrome.runtime.sendMessage({ action: "HELPER_HEALTH" })); healthAt = Date.now(); } catch (_) {}
    }
    if (helperMissing && !targetWrapper.getAttribute("data-loading")) {
      // No desktop app: a plain video, or its sound (soundOnly), can still go into web chats (lite
      // mode). The YouTube panel's MP3, trimmed ranges and live streams need the app.
      const plain = (soundOnly || String(mediaFormat).toLowerCase() !== "mp3") && !liveSeconds && (startTime === undefined || startTime === null);
      if (plain) return liteCapture(targetWrapper, videoEl, exactUrl, soundOnly);
      showNeedsAppMessage("liteNeedsApp");
      return;
    }
    if (!isCompanionActive) {
      showDynamicIslandMessage(IS_MAC
        ? T("pausedMac")
        : T("pausedWin"));
      return;
    }
    // Trim window: the range rides along with the button click it makes (see openTrimWindow)
    const rangeHolder = [targetWrapper, targetWrapper.closest && targetWrapper.closest(QUALITY_TARGETS)].find(w => w && w.__klipsRange);
    if (rangeHolder) {
      const r = rangeHolder.__klipsRange;
      rangeHolder.__klipsRange = null;
      if ((startTime === undefined || startTime === null) && !liveSeconds && Date.now() - r.at < 5000) {
        startTime = r.s;
        endTime = r.e;
      }
    }
    // "Copy video with post": the card the app already has rides along the same way
    let card = null;
    const cardHolder = [targetWrapper, targetWrapper.closest && targetWrapper.closest(QUALITY_TARGETS)].find(w => w && w.__klipsCard);
    if (cardHolder) {
      const c = cardHolder.__klipsCard;
      cardHolder.__klipsCard = null;
      if (Date.now() - c.at < 5000 && String(mediaFormat).toLowerCase() !== "mp3") card = c.id;
    }
    // "Copy at 1.5x / 2x" from the menu, the same way
    let speed = null;
    const speedHolder = [targetWrapper, targetWrapper.closest && targetWrapper.closest(QUALITY_TARGETS)].find(w => w && w.__klipsSpeed);
    if (speedHolder) {
      const sp = speedHolder.__klipsSpeed;
      speedHolder.__klipsSpeed = null;
      if (Date.now() - sp.at < 5000 && String(mediaFormat).toLowerCase() !== "mp3") speed = sp.s;
    }
    console.log("⚡ [KLIPS] Capturing video...", platform, exactUrl, startTime, endTime, mediaFormat);

    const hasTimeRange = startTime !== undefined && startTime !== null && endTime !== undefined && endTime !== null;

    // Pressed again while it's working: that's the way out — cancel this clip
    if (targetWrapper.getAttribute("data-loading") === "true") {
      cancelCapture(targetWrapper);
      return;
    }
    // live streams change every second: always a new clip
    // an Instagram album has one address for all its videos: the slide and the video itself tell them apart
    const slide = platform === "instagram" ? location.search + " " + ((videoEl && (videoEl.currentSrc || videoEl.src)) || "") : "";
    const dupKey = liveSeconds ? null : [slide, exactUrl || location.href + " " + ((videoEl && (videoEl.currentSrc || videoEl.src)) || ""), String(mediaFormat || "mp4").toLowerCase(), startTime ?? "", endTime ?? "", maxHeight ?? "", card ?? "", speed ?? ""].join("|");
    if (await copiedAgain(dupKey)) return;
    targetWrapper.setAttribute("data-loading", "true");
    offerUpdate();   // a new version? says so in the corner, the clip goes on as usual

    const circle = targetWrapper.querySelector(".clip-shorts-action-circle, .clip-tiktok-action-circle, .clip-action-circle, .clip-x-action-circle, .clip-dm-action-circle, .clip-inline-icon");
    const boltIcon = targetWrapper.querySelector(".clip-ext-icon-bolt");
    const watchIcon = targetWrapper.querySelector(".clip-yt-watch-icon");

    // The button fills to the real percentage the desktop service reports (download → convert →
    // clipboard), so 70% done looks 70% done.
    const jobId = newClipJob();
    const warm = watched?.video === videoEl && videoEl && watched.src === watchSource(videoEl)
      && watched.page === location.href && !watched.claimed && !liveSeconds && mediaFormat === "mp4" ? watched : null;
    if (warm) warm.claimed = true;
    else if (watched?.pending && !watched.claimed) dropWatch();
    const ringHost = circle || boltIcon || watchIcon;
    if (circle && circle.__clipOrig === undefined) circle.__clipOrig = circle.innerHTML;
    const face = circle ? (circle.classList.contains("clip-inline-icon") ? targetWrapper : circle)
      : (watchIcon && watchIcon.closest(".clip-yt-watch-btn")) || boltIcon;
    if (targetWrapper.__klipsFill) targetWrapper.__klipsFill.remove();
    const fill = targetWrapper.__klipsFill = startButtonFill(face);
    if (!fill && ringHost) ringHost.innerHTML = ICONS.spinner;
    const setRing = (pct) => { if (fill) fill.set(pct); };
    let lastPct = 0, drift = 0;
    let cancelled = false, safetyTimeout;
    const startedAt = Date.now();
    if (ringHost) ringHost.title = T("clickToCancel");
    targetWrapper.__klipsCancel = () => {
      // the same tap often arrives as pointerup + click: ignore the echo of the press that started it
      if (Date.now() - startedAt < 700) return false;
      cancelled = true;
      if (warm?.pending && !warm.done) {
        try { chrome.runtime.sendMessage({ action: "CANCEL_JOB", jobId: warm.job }, () => void chrome.runtime.lastError); } catch (_) {}
      }
      clearTimeout(safetyTimeout);
      clearInterval(progressTimer);
      targetWrapper.removeAttribute("data-loading");
      targetWrapper.__klipsCancel = null;
      resetButtonState(targetWrapper);
      try { chrome.runtime.sendMessage({ action: "CANCEL_JOB", jobId }, () => void chrome.runtime.lastError); } catch (_) {}
      showDynamicIslandMessage(T("cancelled"), { info: true });
      return true;
    };
    const progressTimer = setInterval(() => {
      if (targetWrapper.getAttribute("data-loading") !== "true") { clearInterval(progressTimer); return; }
      try {
        chrome.runtime.sendMessage({ action: "GET_PROGRESS", jobId: warm?.pending && !warm.done ? warm.job : jobId }, (p) => {
          if (chrome.runtime.lastError || !p || targetWrapper.getAttribute("data-loading") !== "true") return;
          if (typeof p.pct === "number" && p.pct > lastPct) {
            drift = Math.max(0, drift - (p.pct - lastPct));   // never backwards
            lastPct = p.pct;
            watchForStandstill();
          }
        });
        // between two reports it creeps on, slower and slower: a step that takes long isn't a stop
        drift += (Math.min(10, 98 - lastPct) - drift) * 0.03;
        if (fill && lastPct < 98) fill.set(lastPct, Math.max(0, drift));
      } catch (_) { clearInterval(progressTimer); }
    }, 350);

    let targetUrl = exactUrl || window.location.href;
    busyButtons.set(targetWrapper, targetUrl);
    const isTargetMp3 = String(mediaFormat).toLowerCase() === "mp3";
    let domSrc = videoEl ? (videoEl.currentSrc || videoEl.src) : null;
    if (exactUrl && (exactUrl.includes("cdninstagram.com") || exactUrl.includes("fbcdn.net") || /^https:\/\/[^/]*licdn\.com\//.test(exactUrl))) {
      domSrc = exactUrl;   // a CDN file the page resolved: the helper downloads it directly
    }
    const igShortcode = targetUrl.match(/\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]{9,15})/);
    const hasIgShortcode = !!igShortcode;
    // an open album: the address says which of its pictures and videos is showing
    const igSlide = platform === "instagram" && igShortcode && location.pathname.includes(igShortcode[1]) && location.search.match(/[?&]img_index=(\d+)/);
    if (igSlide && !targetUrl.includes("img_index=")) targetUrl += (targetUrl.includes("?") ? "&" : "?") + "img_index=" + igSlide[1];
    let audioSrc = null;
    if (platform === "instagram" && (!hasIgShortcode || targetUrl.includes("/direct/"))) {
      const streams = findInstagramCdnStreams();
      const cdn = streams.video || findInstagramCdnStream();
      audioSrc = streams.audio; // stories: sound comes as its own stream, the helper merges it
      if (cdn) {
        domSrc = cdn;
        if (!targetUrl || targetUrl.includes("/direct/")) {
          targetUrl = cdn;
        }
      }
    }
    const title = document.title || "Video";

    // Long YouTube ranges and MP3 conversion legitimately take longer than short-form clips
    const timeoutMs = liveSeconds ? liveSeconds * 1000 + 120000 : (hasTimeRange ? 180000 : (isTargetMp3 ? 90000 : 60000));
    // counts from the last progress: a long clip that moves on is never given up
    const watchForStandstill = () => { clearTimeout(safetyTimeout); safetyTimeout = setTimeout(giveUp, timeoutMs); };
    const giveUp = () => {
      cancelled = true;
      if (targetWrapper.getAttribute("data-loading") === "true") {
        targetWrapper.removeAttribute("data-loading");
        resetButtonState(targetWrapper);
        showDynamicIslandMessage(T("timeout"));
        stat("timeout", "app");
      }
    };
    watchForStandstill();

    let prepared = null;
    if (warm?.pending && warm.url === targetUrl && await warm.pending) prepared = warm.job;
    if (targetWrapper.getAttribute("data-loading") !== "true") return;
    if (cancelled) return;
    const inPageUrl = !prepared && !isTargetMp3 ? await xPlayerUrl(videoEl, jobId) : null;
    if (cancelled) return;

    try {
      chrome.runtime.sendMessage(
        {
          action: "RESOLVE_VIDEO",
          prepared,
          url: targetUrl,
          domSrc: domSrc,
          audioSrc: audioSrc,
          jobId: jobId,
          liveSeconds: liveSeconds,
          maxHeight: maxHeight,
          card: card,
          inPageUrl,
          speed: speed,
          title: title,
          startTime: startTime,
          endTime: endTime,
          format: mediaFormat || "mp4"
        },
        async (response) => {
          if (cancelled) { void chrome.runtime.lastError; return; }   // user cancelled: drop the result
          if (chrome.runtime.lastError) {
            response = await lostResult(targetWrapper, jobId);
            if (cancelled || response === undefined) return;
          }
          targetWrapper.__klipsCancel = null;
          clearTimeout(safetyTimeout);
          clearInterval(progressTimer);
          if (response && response.success) setRing(100);
          targetWrapper.removeAttribute("data-loading");

          if (chrome.runtime.lastError || !response || !response.success) {
            const errText = (response && response.error) ? KLIPS_I18N.helperMsg(response.error) : (chrome.runtime.lastError ? chrome.runtime.lastError.message : T("captureFailed"));
            showDynamicIslandMessage(`⚠️ ${errText}`);
            resetButtonState(targetWrapper);
            stat((response && response.error) || "error", "app");
            return;
          }

          setTimeout(() => {   // let it fill up first
            if (targetWrapper.__klipsFill !== fill) return;   // pressed again already
            if (fill) fill.done();
            else for (const icon of [circle, boltIcon, watchIcon]) if (icon) icon.innerHTML = ICONS.check;
          }, fill ? 450 : 0);

          // Helper servisi çalışıyorsa doğrudan sistem panosuna (Ctrl+V / Cmd+V) kopyalandı
          const clipboardReady = !!response.clipboardCopied;
          if (clipboardReady && dupKey) rememberCopy(dupKey, response.filePath);
          stat(clipboardReady ? "ok" : "no-clipboard", "app");

          // Masaüstü servisi açık değilse otomatik doğrudan tarayıcı indirmesini tetikle (yalnızca tam ve geçerli MP4 için)
          const isFragmentOrChunk = (url) => {
            if (!url) return true;
            const u = url.toLowerCase();
            return u.includes(".m3u8") || u.includes(".m4s") || u.includes(".mpd") || u.includes("init.") || u.includes("frag") || u.includes("bytestart=");
          };

          if (!clipboardReady && !response.filePath && !IS_MAC && response.videoUrl && !isFragmentOrChunk(response.videoUrl)) {
            try {
              chrome.runtime.sendMessage({
                action: "TRIGGER_DOWNLOAD",
                videoUrl: response.videoUrl,
                platform: platform,
                format: mediaFormat || "mp4"
              });
            } catch (_) {}
          }

          // Drag & drop needs a real File in the DataTransfer — otherwise dropping into WhatsApp Web,
          // Discord or another tab does nothing. Previously the File was assigned asynchronously to a
          // local variable AFTER its (null) value had already been passed to the capsule, so drags
          // never carried the video. A shared holder fixes that, and the bytes are fetched by the
          // background worker because page CSP / Chrome's Local Network Access block requests from
          // TikTok/Instagram pages to 127.0.0.1.
          const isAudioClip = (response.filename && response.filename.endsWith(".mp3")) || mediaFormat === "mp3";
          const dragFile = { file: null, state: response.videoUrl ? "loading" : "none", onchange: null };
          if (response.videoUrl) {
            const name = response.filename || `KLIPS_${platform}_${Date.now()}.${isAudioClip ? "mp3" : "mp4"}`;
            loadClipFile(response.videoUrl, name, isAudioClip ? "audio/mpeg" : "video/mp4")
              .then((file) => { dragFile.file = file; dragFile.state = "ready"; })
              .catch(() => { dragFile.state = "failed"; })
              .finally(() => { if (dragFile.onchange) dragFile.onchange(); });
          }

          renderDynamicIsland(targetWrapper, response.videoUrl, platform, response.filename, response.filePath, dragFile, clipboardReady, mediaFormat, response.keptId);
          setTimeout(() => resetButtonState(targetWrapper), 3000);
        }
      );
    } catch (err) {
      clearTimeout(safetyTimeout);
      targetWrapper.removeAttribute("data-loading");
      resetButtonState(targetWrapper);
      showDynamicIslandMessage(T("extUpdated"));
    }
  }

  /** "KLIPS x is available" in the corner, with an Update button. The background worker decides
   *  whether it's time (new version, at most once a day, not closed for this version). */
  function offerUpdate() {
    try {
      chrome.runtime.sendMessage({ action: "UPDATE_OFFER" }, (info) => {
        if (chrome.runtime.lastError || !info || !info.latest) return;
        showUpdateNote(info);
      });
    } catch (_) {}
  }

  function showUpdateNote(info) {
    document.querySelectorAll(".clip-update-note").forEach(el => el.remove());
    const make = (tag, cls, text) => {
      const el = document.createElement(tag);
      el.className = cls;
      if (text) el.textContent = text;
      return el;
    };
    const note = make("div", "clip-update-note");
    note.setAttribute("role", "status");
    ["pointerdown", "mousedown", "click", "keydown"].forEach(t => note.addEventListener(t, (e) => e.stopPropagation()));
    const texts = make("div", "clip-update-texts");
    const sub = make("span", "clip-update-sub", T("updPageSub"));
    texts.append(make("strong", "clip-update-title", T(info.app ? "updAppTitle" : "updTitle", { v: info.latest })), sub);
    const go = make("button", "clip-update-go", T("updBtn"));
    const x = make("button", "clip-update-x", "×");
    go.type = x.type = "button";
    x.setAttribute("aria-label", T("updDismiss"));
    note.append(texts, go, x);

    let hideTimer = setTimeout(close, 15000);      // ignored: back tomorrow
    let mode = "update";
    const onStorage = (changes, area) => {
      const u = area === "local" && changes.klipsUpdate && changes.klipsUpdate.newValue;
      if (!u || mode === "update") return;
      sub.textContent = KLIPS_I18N.updateText(u);
      if (u.stage === "error") {
        mode = "site";
        go.textContent = T("updHow");
        go.style.removeProperty("display");
        hideTimer = setTimeout(close, 20000);
      }
    };
    function close() {
      clearTimeout(hideTimer);
      try { chrome.storage.onChanged.removeListener(onStorage); } catch (_) {}
      note.remove();
    }
    try { chrome.storage.onChanged.addListener(onStorage); } catch (_) {}
    go.addEventListener("click", () => {
      if (mode === "site") {
        window.open("https://klips.click/#pricing", "_blank", "noopener");
        close();
        return;
      }
      mode = "running";
      clearTimeout(hideTimer);
      go.style.setProperty("display", "none", "important");
      sub.textContent = KLIPS_I18N.updateText({ stage: "downloading", pct: 0 });
      try { chrome.runtime.sendMessage({ action: "UPDATE_KLIPS" }, () => void chrome.runtime.lastError); } catch (_) { close(); }
    });
    x.addEventListener("click", () => {
      if (mode === "update") { try { chrome.storage.local.set({ klipsUpdPageOff: info.latest }); } catch (_) {} }
      close();
    });
    document.body.appendChild(note);
  }

  /** Cancel the clip this button is making. True if there was one to cancel (or it was the
   *  same tap that started it, which must not start the panel / another clip either). */
  function cancelCapture(targetWrapper) {
    if (!targetWrapper || targetWrapper.getAttribute("data-loading") !== "true") return false;
    if (typeof targetWrapper.__klipsCancel === "function") targetWrapper.__klipsCancel();
    return true;
  }

  function resetButtonState(targetWrapper) {
    if (!targetWrapper || targetWrapper.getAttribute("data-loading") === "true") return;   // pressed again: the new clip owns the button
    // put back into a rebuilt row (lostBusyButton): it still knows the old row, so a fresh one takes over
    if (targetWrapper.__klipsMoved) { targetWrapper.remove(); scanAll(true); return; }
    if (targetWrapper.__klipsFill) { targetWrapper.__klipsFill.remove(); targetWrapper.__klipsFill = null; }
    const circle = targetWrapper.querySelector(".clip-shorts-action-circle, .clip-tiktok-action-circle, .clip-action-circle, .clip-x-action-circle, .clip-dm-action-circle, .clip-inline-icon");
    const boltIcon = targetWrapper.querySelector(".clip-ext-icon-bolt");
    const watchIcon = targetWrapper.querySelector(".clip-yt-watch-icon");

    if (targetWrapper.classList.contains("clip-photo")) { if (circle) circle.innerHTML = ICONS.photo; return; }   // the album moved on to a photo
    if (circle) circle.innerHTML = circle.__clipOrig !== undefined ? circle.__clipOrig : ICONS.scissors;
    if (boltIcon) boltIcon.innerHTML = ICONS.scissors;
    if (watchIcon) watchIcon.innerHTML = ICONS.scissors;
  }

  /**
   * Render Unified Apple Dynamic Island Capsule at Top-Center
   */
  let islandDismissTimeout = null;

  function renderDynamicIsland(targetWrapper, videoUrl, platform, customFilename, filePath, preloadedFile, clipboardReady, mediaFormat = "mp4", keptId = null) {
    // the saved copy in Downloads/KLIPS ("Keep my clips", or the download button below)
    let savedId = Number.isInteger(keptId) ? keptId : null;
    const existing = document.querySelector(".clip-portal-capsule");
    if (existing) existing.remove();

    if (islandDismissTimeout) clearTimeout(islandDismissTimeout);

    const capsule = document.createElement("div");
    capsule.className = "clip-portal-capsule";

    capsule.addEventListener("pointerdown", (e) => e.stopPropagation());
    capsule.addEventListener("mousedown", (e) => e.stopPropagation());
    capsule.addEventListener("click", (e) => e.stopPropagation());

    const isAudio = (customFilename && customFilename.endsWith(".mp3")) || mediaFormat === "mp3";
    const filename = customFilename || `KLIPS_${platform || (isAudio ? "audio" : "video")}_${Date.now()}.${isAudio ? "mp3" : "mp4"}`;

    // 1. Status Indicator
    const statusSpan = document.createElement("span");
    statusSpan.className = "clip-island-status";
    if (isAudio && savedId !== null) {
      statusSpan.innerHTML = `${ICONS.check} <span>${T("keptIn")}</span>`;
    } else if (clipboardReady) {
      statusSpan.innerHTML = isAudio
        ? `${ICONS.check} <span>${T("audioReady", { key: PASTE_KEY })}</span>`
        : `${ICONS.check} <span>${T("videoReady", { key: PASTE_KEY })}</span>`;
    } else {
      statusSpan.textContent = filePath ? T("fileReadyNoClip") : T("fileReady");
    }

    // 2. Divider
    const div1 = document.createElement("span");
    div1.className = "clip-island-divider";

    // 3. Open Folder in Explorer Button
    const folderBtn = document.createElement("button");
    folderBtn.className = "clip-portal-icon-btn";
    folderBtn.title = T("openFolder", { app: FILE_EXPLORER_NAME() });
    folderBtn.innerHTML = ICONS.folder;
    folderBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      try {
        const result = await chrome.runtime.sendMessage(savedId !== null
          ? { action: "SHOW_DOWNLOAD", downloadId: savedId }
          : { action: "OPEN_KLIPS_FOLDER", filePath });
        statusSpan.textContent = result?.success ? T("folderOpened") : T("folderFailed");
      } catch (_) {
        statusSpan.textContent = T("folderFailed");
      }
    });

    // 4. Divider
    const div2 = document.createElement("span");
    div2.className = "clip-island-divider";

    // 5. Drag Handle Button
    const dragBtn = document.createElement("div");
    dragBtn.className = "clip-portal-drag-btn";
    dragBtn.setAttribute("draggable", "true");
    dragBtn.title = T("dragTitle");
    // Chrome does not let a file created inside a web page be dropped onto ANOTHER site or app
    // (WhatsApp Web, Discord…) — only onto the desktop / a folder. So this control:
    //   • drag   → into web chats (drop-bridge.js), onto the desktop or into a folder
    //   • click  → only says how; the folder button next to it opens the folder
    dragBtn.innerHTML = `${ICONS.drag} <span class="clip-drag-label">${T("dragToWeb")}</span>`;
    dragBtn.setAttribute("role", "button");
    dragBtn.setAttribute("tabindex", "0");
    const dragLabel = dragBtn.querySelector(".clip-drag-label");
    const dragFile = preloadedFile || { file: null, state: "none" };
    const syncDragState = () => {
      dragBtn.classList.toggle("loading", dragFile.state === "loading");
      // "Web'e sürükle": dragging works into web chats (WhatsApp Web, Discord, Telegram Web…) and
      // onto the desktop; desktop APPS only get the file name from a browser, so they use Ctrl+V.
      dragLabel.textContent = dragFile.state === "loading" ? T("preparing") : T("dragToWeb");
      dragBtn.title = T("dragHelp", { key: PASTE_KEY });
    };
    dragFile.onchange = syncDragState;
    syncDragState();

    const showDragHint = () => { statusSpan.innerHTML = `<span>${T("chatHint", { key: PASTE_KEY })}</span>`; };
    dragBtn.addEventListener("click", (e) => { e.stopPropagation(); showDragHint(); });
    dragBtn.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); showDragHint(); }
    });

    dragBtn.addEventListener("dragstart", (e) => {
      dragBtn.classList.add("dragging");
      if (dragFile.file) {
        // A real File: some targets accept it directly
        e.dataTransfer.items.add(dragFile.file);
      }
      // Chrome often drops page-made Files on the way to another tab, but keeps custom types.
      // KLIPS' drop bridge on chat sites reads this and fetches the clip from the local helper itself.
      if (videoUrl) e.dataTransfer.setData("application/x-klips-clip", JSON.stringify({ name: filename, url: videoUrl, mime: isAudio ? "audio/mpeg" : "video/mp4" }));
      const dataMime = isAudio ? "audio/mpeg" : "video/mp4";
      // Chrome-only: lets a drop onto the desktop / a folder save the file
      if (videoUrl) e.dataTransfer.setData("DownloadURL", `${dataMime}:${filename}:${videoUrl}`);
      // The link: dropped on the tab bar, the clip opens in a new tab (with only the file there,
      // the browser searched for its name). On chat sites the drop bridge takes the drop first.
      if (videoUrl) e.dataTransfer.setData("text/uri-list", videoUrl);
      e.dataTransfer.effectAllowed = "copy";
      // Keep the capsule alive while the user drags into another tab
      if (islandDismissTimeout) clearTimeout(islandDismissTimeout);
    });

    dragBtn.addEventListener("dragend", (e) => {
      dragBtn.classList.remove("dragging");
      // Dropped outside the browser window (Discord / WhatsApp / Telegram desktop apps): a browser
      // can hand those apps only the file NAME, never the real file — but the clip is already on
      // the clipboard, so Ctrl+V/⌘V pastes the video there.
      const outside = e.clientX <= 0 || e.clientY <= 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight;
      if (outside) {
        statusSpan.innerHTML = `<span>${T("desktopUsePaste", { key: PASTE_KEY })}</span>`;
        startDismissTimer(capsule, targetWrapper, 7000);
        return;
      } else if (e.dataTransfer && e.dataTransfer.dropEffect !== "none") {
        statusSpan.innerHTML = `${ICONS.check} <span>${T("dropped")}</span>`;
      } else {
        // Dropped somewhere that refused the browser-made file (e.g. another site): explain the way that works
        statusSpan.innerHTML = `<span>${T("chatHint", { key: PASTE_KEY })}</span>`;
      }
      startDismissTimer(capsule, targetWrapper, 4000);
    });

    // 6. Divider
    const div3 = document.createElement("span");
    div3.className = "clip-island-divider";

    // 7. Download Button
    const downloadBtn = document.createElement("button");
    downloadBtn.className = "clip-portal-icon-btn";
    const syncDownloadBtn = () => {
      downloadBtn.title = savedId !== null ? T("keptShow") : (isAudio ? T("downloadMp3") : T("downloadMp4"));
      downloadBtn.innerHTML = savedId !== null ? ICONS.check : ICONS.download;
    };
    syncDownloadBtn();
    downloadBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      if (savedId !== null) {
        // already saved: show it instead of saving a second copy
        chrome.runtime.sendMessage({ action: "SHOW_DOWNLOAD", downloadId: savedId }).catch(() => {});
        statusSpan.innerHTML = `${ICONS.check} <span>${T("keptIn")}</span>`;
        return;
      }
      if (!videoUrl) return;
      statusSpan.innerHTML = `${ICONS.check} <span>${T("downloading")}</span>`;
      try {
        const res = await chrome.runtime.sendMessage({ action: "TRIGGER_DOWNLOAD", videoUrl, platform, format: isAudio ? "mp3" : "mp4", filename: customFilename });
        if (res && res.success && Number.isInteger(res.downloadId)) {
          savedId = res.downloadId;
          syncDownloadBtn();
          statusSpan.innerHTML = `${ICONS.check} <span>${T("keptIn")}</span>`;
        }
      } catch (_) {}
    });

    // 8. Close Button
    const closeBtn = document.createElement("button");
    closeBtn.className = "clip-portal-icon-btn clip-portal-close-btn";
    closeBtn.title = T("close");
    closeBtn.innerHTML = ICONS.close;
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      dismissCapsule(capsule, targetWrapper);
    });

    capsule.appendChild(statusSpan);
    capsule.appendChild(div1);
    capsule.appendChild(folderBtn);
    capsule.appendChild(div2);
    capsule.appendChild(dragBtn);
    capsule.appendChild(div3);
    capsule.appendChild(downloadBtn);
    capsule.appendChild(closeBtn);

    document.body.appendChild(capsule);

    capsule.addEventListener("mouseenter", () => {
      if (islandDismissTimeout) clearTimeout(islandDismissTimeout);
    });
    capsule.addEventListener("mouseleave", () => {
      // Leaving the capsule while dragging the file to another tab must not remove the drag source
      if (dragBtn.classList.contains("dragging")) return;
      startDismissTimer(capsule, targetWrapper, 4000);
    });

    startDismissTimer(capsule, targetWrapper, 7000);
  }

  function startDismissTimer(capsule, targetWrapper, delay) {
    if (islandDismissTimeout) clearTimeout(islandDismissTimeout);
    islandDismissTimeout = setTimeout(() => {
      dismissCapsule(capsule, targetWrapper);
    }, delay);
  }

  function dismissCapsule(capsule, targetWrapper) {
    if (document.body.contains(capsule)) {
      capsule.style.opacity = "0";
      capsule.style.transform = "translate(-50%, -20px) scale(0.96)";
      capsule.style.transition = "all 0.3s cubic-bezier(0.16, 1, 0.3, 1)";
      setTimeout(() => {
        capsule.remove();
        if (targetWrapper) resetButtonState(targetWrapper);
      }, 300);
    }
  }

  /** The app-needed messages: with an Install button that opens the download part of the site. */
  function showNeedsAppMessage(key) {
    showDynamicIslandMessage(T(key), {
      action: { label: T("installApp"), url: `https://klips.click/?ref=${IS_STORE ? "cws" : "ext"}-island#pricing` },
    });
  }

  function showDynamicIslandMessage(message, { info = false, icon = null, action = null } = {}) {
    const existing = document.querySelector(".clip-portal-capsule");
    if (existing) existing.remove();

    const capsule = document.createElement("div");
    capsule.className = "clip-portal-capsule";
    capsule.classList.add(info ? "clip-capsule-info" : "clip-capsule-error");
    capsule.setAttribute("role", info ? "status" : "alert");
    // info: a drawn icon (an emoji like ⏹️ renders as a blue box on Windows) and neutral colours
    const infoIcon = icon ? icon : info ? `<svg class="clip-island-info-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg>` : "";
    capsule.innerHTML = `
      <span class="clip-island-status ${info ? "clip-island-info" : "clip-island-error"}">${infoIcon}<span class="clip-island-msg"></span></span>
      <span class="clip-island-divider"></span>
      <button class="clip-portal-icon-btn clip-portal-close-btn" title="${T("close")}" aria-label="${T("close")}">${ICONS.close}</button>
    `;
    // textContent: error strings can come from the helper/network and must never be parsed as HTML
    capsule.querySelector(".clip-island-msg").textContent = String(message);
    if (action) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "clip-island-action";
      btn.textContent = action.label;
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        capsule.remove();
        if (!action.run) window.open(action.url, "_blank", "noopener");
        else if (await action.run()) showDynamicIslandMessage(T("liteSaved"), { info: true, icon: ICONS.check });
      });
      capsule.insertBefore(btn, capsule.querySelector(".clip-island-divider"));
    }

    capsule.querySelector(".clip-portal-close-btn").addEventListener("click", () => capsule.remove());
    document.body.appendChild(capsule);

    setTimeout(() => {
      dismissCapsule(capsule, null);
    }, action ? 9000 : 4500);    // time to read it and press the button
  }

  /* ==========================================================================
     Intelligent Scroll-Aware Engine (Zero Layout Shifts / Zero Scroll Glitches)
     ========================================================================== */
  let isUserScrolling = false;
  let scrollDebounceTimer = null;
  let scanDebounceTimer = null;
  let lastScanAt = -Infinity;

  function onUserScrollActivity() {
    isUserScrolling = true;
    if (scrollDebounceTimer) clearTimeout(scrollDebounceTimer);
    scrollDebounceTimer = setTimeout(() => {
      isUserScrolling = false;
      scheduleScan(100);
    }, 250);
  }

  // Detect any user scrolling or paging (wheel, scroll, touch, or arrow keys)
  on(window, "wheel", onUserScrollActivity, { passive: true });
  on(window, "scroll", onUserScrollActivity, { passive: true });
  on(window, "touchmove", onUserScrollActivity, { passive: true });
  on(window, "keydown", (e) => {
    if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Space"].includes(e.code)) {
      onUserScrollActivity();
    }
  }, { passive: true });
  // Fixed-position buttons (TikTok modal) must follow the layout on resize / zoom
  on(window, "resize", () => scheduleScan(120), { passive: true });

  function scheduleScan(delay = 180) {
    if (document.hidden || isUserScrolling) return; // Strictly freeze all DOM modifications during active scroll
    if (scanDebounceTimer) clearTimeout(scanDebounceTimer);
    scanDebounceTimer = setTimeout(() => {
      scanDebounceTimer = null;
      if (!isUserScrolling) {
        scanAll();
      }
    }, delay);
  }

  /** Feeds with one video per screen: every swipe brings a new row of buttons, and someone who swipes
   *  on and on would not see KLIPS at all if it waited for the end of the scrolling. */
  const isSwipeFeed = () => /(^|\.)tiktok\.com$/.test(location.hostname) || /^\/(shorts|reels?)(\/|$)/.test(location.pathname);
  let swipeScanTimer = null;
  function scanWhileSwiping() {
    if (swipeScanTimer || !isSwipeFeed()) return;
    swipeScanTimer = setTimeout(() => { swipeScanTimer = null; scanAll(true); }, 150);
  }

  // SPA navigation detection. (Patching history.pushState from a content script does nothing:
  // content scripts live in an isolated world and never see the page's own pushState calls.)
  let lastHref = window.location.href;
  function handleUrlChange() {
    if (window.location.href === lastHref) return;
    lastHref = window.location.href;
    if (window.location.hostname.includes("tiktok.com")) {
      document.querySelectorAll(".clip-tiktok-action-wrapper, .clip-tiktok-arrow-nav-btn, .clip-dm-video-wrapper").forEach(el => el.remove());
    }
    // A trimmer opened for the previous YouTube video must not clip the next one
    const flyout = document.querySelector(".clip-yt-flyout-panel");
    if (flyout) {
      if (flyout.__clip_cleanup) flyout.__clip_cleanup();
      else flyout.remove();
    }
  }

  /* ==========================================================================
     Community & video sites (Reddit, Facebook, Bluesky, Threads, Tumblr, Pinterest,
     Twitch, Kick, Vimeo, Dailymotion, Streamable, 9GAG, LinkedIn)
     A small KLIPS button in the top-right corner of every visible video. The link of the post the
     video belongs to is resolved per site, and the desktop service (yt-dlp) downloads it.
     ========================================================================== */
  const GENERIC_SITES = [
    {
      name: "reddit", host: /(^|\.)reddit\.com$/,
      players: "shreddit-player-2, shreddit-player, video",
      // Reddit's own stream (v.redd.it DASH) downloads without an account; the post permalink
      // needs a logged-in session for yt-dlp, so prefer the stream.
      media: (el) => {
        const post = el.closest("shreddit-post");
        const host = el.closest("shreddit-player-2, shreddit-player");
        const cands = [
          post && post.getAttribute("content-href"),
          host && host.getAttribute("src"),
          host && host.getAttribute("preview"),
          post && post.getAttribute("post-media-url"),
          !post && el.closest(".thing[data-url]") && el.closest(".thing[data-url]").getAttribute("data-url"),   // old.reddit.com
        ];
        for (const c of cands) {
          const m = String(c || "").match(/v\.redd\.it\/([a-z0-9]+)/i);
          if (m) return `https://v.redd.it/${m[1]}/DASHPlaylist.mpd`;
        }
        return null;
      },
      permalink: (el) => {
        const post = el.closest("shreddit-post");
        const p = post && (post.getAttribute("permalink") || "");
        if (p) return new URL(p, location.origin).href;
        const thing = el.closest(".thing[data-permalink]"); // old.reddit.com
        if (thing) return new URL(thing.getAttribute("data-permalink"), location.origin).href;
        return null;
      },
    },
    { name: "facebook", host: /(^|\.)facebook\.com$/, linkRe: /\/(videos|reel|watch|share\/[rv])\/|[?&]v=\d+/ },
    { name: "bluesky", host: /(^|\.)bsky\.app$/, linkRe: /\/profile\/[^/]+\/post\/[\w]+/ },
    { name: "threads", host: /(^|\.)threads\.(net|com)$/, linkRe: /\/@[^/]+\/post\/[\w-]+/ },
    { name: "tumblr", host: /(^|\.)tumblr\.com$/, linkRe: /\/post\/\d+|tumblr\.com\/[^/]+\/\d+/ },
    { name: "pinterest", host: /(^|\.)pinterest\.[a-z.]+$/, linkRe: /\/pin\/\d+/ },
    { name: "twitch", host: /(^|\.)twitch\.tv$/, linkRe: /\/clip\/|clips\.twitch\.tv\/|\/videos\/\d+/ },
    { name: "kick", host: /(^|\.)kick\.com$/, linkRe: /\/clips?\/|\/videos\// },
    { name: "vimeo", host: /(^|\.)vimeo\.com$/ },
    { name: "dailymotion", host: /(^|\.)dailymotion\.com$/ },
    { name: "streamable", host: /(^|\.)streamable\.com$/ },
    { name: "9gag", host: /(^|\.)9gag\.com$/, linkRe: /\/gag\/\w+/ },
    {
      name: "linkedin", host: /(^|\.)linkedin\.com$/,
      // LinkedIn plays a plain MP4 from its CDN (dms.licdn.com) — the most reliable source.
      media: (el) => findLinkedInVideoUrl(el),
      // Otherwise the post itself: feed cards carry their activity URN
      permalink: (el) => {
        const card = el.closest("[data-urn*='activity'], [data-id*='activity'], [data-urn*='ugcPost']");
        const urn = card && (card.getAttribute("data-urn") || card.getAttribute("data-id"));
        return urn ? `https://www.linkedin.com/feed/update/${urn}/` : null;
      },
      linkRe: /\/(posts|feed\/update)\//,
    },
  ];

  /**
   * LinkedIn's MP4 for this player. The page plays it through Media Source (blob:), and the
   * requests can come from a service worker the extension can't tie to the tab — so read it
   * from the page itself: the player's data-sources JSON, then the page's own resource list.
   */
  function findLinkedInVideoUrl(el) {
    const isMp4 = (u) => typeof u === "string" && /^https:\/\/[^/]*licdn\.com\//.test(u) && /\/mp4-\d+p/i.test(u);
    const quality = (u) => (u.match(/\/mp4-(\d+)p/i) || [])[1] | 0;
    const v = el.tagName === "VIDEO" ? el : el.querySelector("video");
    const direct = v && (v.currentSrc || v.src || (v.querySelector("source") || {}).src);
    if (isMp4(direct)) return direct;
    // 0. the player's own source list, copied by main-world.js (MP4 rendition or dynamic .m3u8)
    if (v) {
      try { document.dispatchEvent(new CustomEvent("clip:annotate")); } catch (_) {}
      const fromPlayer = v.getAttribute("data-clip-src");
      if (fromPlayer && /^https:\/\/[^/]*licdn\.com\//.test(fromPlayer)) return fromPlayer;
    }
    // 1. data-sources='[{"src":"https://dms.licdn.com/playlist/vid/…/mp4-720p-30fp-crf28/…","type":"video/mp4"}, …]'
    const cands = [];
    let node = v || el;
    for (let i = 0; i < 8 && node && node !== document.body; i++, node = node.parentElement) {
      for (const holder of [node, ...node.querySelectorAll("[data-sources]")]) {
        const raw = holder.getAttribute && holder.getAttribute("data-sources");
        if (!raw) continue;
        try {
          for (const s of JSON.parse(raw)) if (s && isMp4(s.src)) cands.push(s.src);
        } catch (_) {
          for (const m of raw.matchAll(/https:\\?\/\\?\/[^"'\s]*licdn\.com[^"'\s]*/g)) {
            const u = m[0].replace(/\\\//g, "/").replace(/&amp;/g, "&");
            if (isMp4(u)) cands.push(u);
          }
        }
      }
      if (cands.length) break;
    }
    if (cands.length) return cands.sort((a, b) => quality(b) - quality(a))[0];
    // 2. what the page actually loaded — only files of THIS video (a feed loads many), newest
    //    first: an MP4 rendition, else an HLS playlist. Without the video's id, give up instead
    //    of guessing (the caller then asks the user to play it).
    const id = linkedInVideoId(v || el);
    if (!id) return null;
    try {
      const names = performance.getEntriesByType("resource").map(e => e.name).filter(u => u.includes(`/${id}/`));
      const mp4s = names.filter(isMp4);
      if (mp4s.length) return mp4s[mp4s.length - 1].replace(/[?&]range=[^&]*/i, "");
      const hls = names.filter(u => /^https:\/\/[^/]*licdn\.com\/.*\.m3u8(\?|$)/i.test(u));
      if (hls.length) return hls[hls.length - 1];
    } catch (_) {}
    return null;
  }

  /**
   * LinkedIn's media id of a player (e.g. D5605AQHiyY6rrFdGcg): every URL of that video — cover,
   * MP4 renditions, HLS — carries it as /v2/<id>/ or /vid/<id>/. Read from the poster, then from
   * the cover image inside the same card.
   */
  function linkedInVideoId(el) {
    const pick = (u) => {
      const m = typeof u === "string" && u.match(/\/(?:v2|vid)\/([A-Za-z0-9_-]{12,})\/(?:videocover|mp4-|hls-)/);
      return m ? m[1] : null;
    };
    const v = el && (el.tagName === "VIDEO" ? el : el.querySelector && el.querySelector("video"));
    const fromVideo = v && (pick(v.poster) || pick(v.getAttribute("data-clip-src")));
    if (fromVideo) return fromVideo;
    const card = el && linkedInCard(el);
    if (!card) return null;
    const ids = new Set();
    for (const img of card.querySelectorAll("img[src*='videocover'], [style*='videocover']")) {
      const id = pick(img.getAttribute("src") || "") || pick(img.getAttribute("style") || "");
      if (id) ids.add(id);
    }
    return ids.size === 1 ? [...ids][0] : null;   // two covers in one card → can't tell which
  }

  /**
   * The LinkedIn post card around `el`. The 2026 feed uses [role=listitem] cards without URNs,
   * and media carousels nest more list items inside — so climb to the list item that also holds
   * the post's Send control; older layouts keep their URN classes.
   */
  function linkedInCard(el) {
    const legacy = el.closest(".feed-shared-update-v2, [data-urn*='activity'], [data-id*='activity'], [data-urn*='ugcPost']");
    if (legacy) return legacy;
    const hasSend = (n) => !!n.querySelector("a[aria-label='Gönder' i], a[aria-label='Send' i], button[aria-label*='gönder' i], button[aria-label*='send' i]");
    let li = el.closest("[role='listitem']"), first = li;
    while (li && !hasSend(li)) li = li.parentElement && li.parentElement.closest("[role='listitem']");
    return li || first || el.closest("article, [role='article']");
  }

  function genericSite() {
    const h = window.location.hostname;
    return GENERIC_SITES.find(s => s.host.test(h)) || null;
  }

  function resolveGenericUrl(site, el) {
    try {
      if (site.media) {
        const m = site.media(el);
        if (m) return m;
      }
      if (site.permalink) {
        const p = site.permalink(el);
        if (p) return p;
      }
      if (site.linkRe) {
        let cur = el;
        for (let i = 0; i < 14 && cur && cur !== document.body; i++, cur = cur.parentElement) {
          for (const a of cur.querySelectorAll("a[href]")) {
            if (site.linkRe.test(a.href)) return a.href.split("#")[0];
          }
        }
      }
    } catch (_) {}
    return window.location.href.split("#")[0];
  }

  function handleGenericVideoSites() {
    const site = genericSite();
    if (!site) return;
    // Twitch / Kick: the channel header's "Klip Al" button does the job — no second button
    // on top of the player (it stays on pages without that header, e.g. clips.twitch.tv)
    if ((site.name === "twitch" || site.name === "kick") && document.querySelector(".clip-stream-header-wrapper")) {
      document.querySelectorAll(".clip-generic-wrapper:not(.clip-story-wrapper)").forEach(el => el.remove());
      return;
    }
    // LinkedIn / Reddit: the button sits in the post's own action row (Send / Share) instead —
    // only posts whose row wasn't found keep the corner button
    if (site.name === "linkedin" || site.name === "reddit") {
      document.querySelectorAll(".clip-generic-wrapper:not(.clip-story-wrapper)").forEach(el => {
        const post = site.name === "linkedin" ? linkedInCard(el) : el.closest("article, [role='article'], shreddit-post");
        if (post && (post.querySelector(".clip-inline-action") || (post.shadowRoot && post.shadowRoot.querySelector(".clip-inline-action")))) el.remove();
      });
    }

    const players = Array.from(document.querySelectorAll(site.players || "video"));
    for (const player of players) {
      if (site.name === "linkedin" || site.name === "reddit") {
        const post = site.name === "linkedin" ? linkedInCard(player) : player.closest("article, [role='article'], shreddit-post");
        if (post && (post.querySelector(".clip-inline-action") || (post.shadowRoot && post.shadowRoot.querySelector(".clip-inline-action")))) continue;
      }
      // A <video> inside Reddit's player host is handled through the host
      if (player.tagName === "VIDEO" && player.closest("shreddit-player-2, shreddit-player")) continue;
      const rect = player.getBoundingClientRect();
      if (rect.width < 160 || rect.height < 120) continue;
      const innerVideo = player.tagName === "VIDEO" ? player
        : (player.shadowRoot && player.shadowRoot.querySelector("video")) || player.querySelector("video");

      // Container that covers the player exactly (custom-element hosts can't take children, so
      // use their parent), positioned so the absolute button sits in its corner.
      let container = player.tagName === "VIDEO" || player.shadowRoot ? player.parentElement : player;
      while (container && container.parentElement && container.parentElement !== document.body) {
        const pr = container.parentElement.getBoundingClientRect();
        if (Math.abs(pr.width - rect.width) < 4 && Math.abs(pr.height - rect.height) < 4) container = container.parentElement;
        else break;
      }
      if (!container || container === document.body) continue;
      if (container.querySelector(":scope > .clip-generic-wrapper")) continue;
      if (window.getComputedStyle(container).position === "static") container.style.position = "relative";

      const btnWrapper = document.createElement("div");
      btnWrapper.className = "clip-generic-wrapper";
      if (!isCompanionActive) btnWrapper.classList.add("clip-paused");
      btnWrapper.title = isCompanionActive ? ACTIVE_HINT() : PAUSED_HINT();
      btnWrapper.setAttribute("role", "button");
      btnWrapper.setAttribute("aria-label", T("copyAria"));
      btnWrapper.innerHTML = `<div class="clip-dm-action-circle">${ICONS.scissors}</div>`;
      if (isLiveStream(innerVideo)) btnWrapper.title = T("copyLiveHint");

      const stopEarly = (e) => { e.stopPropagation(); e.stopImmediatePropagation(); };
      btnWrapper.addEventListener("pointerdown", stopEarly, { capture: true });
      btnWrapper.addEventListener("mousedown", stopEarly, { capture: true });
      btnWrapper.addEventListener("click", (e) => {
        e.preventDefault();
        stopEarly(e);
        // Twitch / Kick LIVE: the last 30 seconds of the stream (downloading "the video" of a live
        // channel would record the broadcast forever)
        if (isLiveStream(innerVideo)) {
          const liveUrl = window.location.href.split("?")[0];
          console.log(`⚡ [KLIPS] ${site.name} live clip (last 30s):`, liveUrl);
          triggerCapture(btnWrapper, innerVideo, site.name, liveUrl, null, null, "mp4", 30);
          return;
        }
        const url = resolveGenericUrl(site, player);
        console.log(`⚡ [KLIPS] ${site.name} resolved URL:`, url);
        triggerCapture(btnWrapper, innerVideo, site.name, url);
      }, { capture: true });

      container.appendChild(btnWrapper);
    }
  }

  /* ==========================================================================
     Stories (Instagram /stories/…, TikTok story viewer)
     One KLIPS button on the story that is playing, below the viewer's own top controls.
     Story pages need the logged-in session, so the background passes the browser's cookies for
     these URLs to the local helper (and to nowhere else).
     ========================================================================== */
  function handleStories() {
    const host = window.location.hostname;
    const isIg = host.includes("instagram.com");
    const isTt = host.includes("tiktok.com");
    if (!isIg && !isTt) return;
    const path = window.location.pathname;
    const onStoryPage = isIg ? /^\/stories\//.test(path) : /\/story\//.test(path);

    let candidates = Array.from(document.querySelectorAll("video"));
    if (!onStoryPage) candidates = [];
    // The story that is playing: the largest visible video (side previews are small)
    let active = null;
    let bestArea = 0;
    for (const v of candidates) {
      const r = v.getBoundingClientRect();
      if (r.width < 150 || r.height < 250 || r.bottom <= 0 || r.top >= window.innerHeight) continue;
      if (r.width * r.height > bestArea) { bestArea = r.width * r.height; active = v; }
    }

    // Instagram: a photo story
    if (!active && isIg && onStoryPage) {
      for (const img of photosIn(document.body)) {
        const r = img.getBoundingClientRect();
        if (r.height < 250 || r.bottom <= 0 || r.top >= window.innerHeight) continue;
        if (r.width * r.height > bestArea) { bestArea = r.width * r.height; active = img; }
      }
    }
    const isPhoto = !!active && active.tagName === "IMG";

    // Remove story buttons that no longer sit on the playing story
    document.querySelectorAll(".clip-story-wrapper").forEach(w => {
      if (w.classList.contains("clip-photo") !== isPhoto || !active || !w.parentElement || !w.parentElement.contains(active)) w.remove();
    });
    if (!active) return;

    // Container that covers the video exactly
    let container = active.parentElement;
    const vr = active.getBoundingClientRect();
    while (container && container.parentElement && container.parentElement !== document.body) {
      const pr = container.parentElement.getBoundingClientRect();
      if (Math.abs(pr.width - vr.width) < 4 && Math.abs(pr.height - vr.height) < 4) container = container.parentElement;
      else break;
    }
    if (!container || container === document.body) return;
    if (container.querySelector(":scope > .clip-story-wrapper")) return;
    if (window.getComputedStyle(container).position === "static") container.style.position = "relative";

    const btnWrapper = document.createElement("div");
    btnWrapper.className = "clip-generic-wrapper clip-story-wrapper";
    if (!isCompanionActive) btnWrapper.classList.add("clip-paused");
    btnWrapper.title = isCompanionActive ? ACTIVE_HINT() : PAUSED_HINT();
    btnWrapper.setAttribute("role", "button");
    btnWrapper.setAttribute("aria-label", T("copyStoryAria"));
    btnWrapper.innerHTML = `<div class="clip-dm-action-circle">${ICONS.scissors}</div>`;

    if (isPhoto) {
      btnWrapper.__klipsPhotos = () => [active];
      setPhotoLook(btnWrapper, true);
    }

    // Story viewers pause / skip on press — keep our presses to ourselves
    const stopEarly = (e) => { e.stopPropagation(); e.stopImmediatePropagation(); };
    for (const t of ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend"]) {
      btnWrapper.addEventListener(t, stopEarly, { capture: true });
    }
    btnWrapper.addEventListener("click", (e) => {
      e.preventDefault();
      stopEarly(e);
      if (isPhoto) { copyShownPhotos(btnWrapper, [active]); return; }
      const url = isIg ? window.location.href.split("?")[0] : (findTikTokVideoUrl(container) || window.location.href);
      console.log("⚡ [KLIPS] story resolved URL:", url);
      triggerCapture(btnWrapper, active, isIg ? "instagram" : "tiktok", url);
    }, { capture: true });

    container.appendChild(btnWrapper);
  }

  /* ==========================================================================
     Photos: a black Klip button copies the photo itself (Ctrl+V pastes the picture). It sits where
     the Klip button of a video post sits. Albums: what is on screen at the moment of the click.
     ========================================================================== */
  const PHOTO_SRC = [
    [/(^|\.)instagram\.com$/, /^https:\/\/[^/]+\.(cdninstagram\.com|fbcdn\.net)\//],
    [/(^|\.)(x|twitter)\.com$/, /^https:\/\/pbs\.twimg\.com\/media\//],
    [/(^|\.)reddit\.com$/, /^https:\/\/(preview|external-preview|i)\.redd\.it\//],
    // not profile pictures, logos, video covers and link previews
    [/(^|\.)linkedin\.com$/, /^https:\/\/media\.licdn\.com\/dms\/image\/(?!.*(profile-|company-logo|videocover|video-cover|articleshare|background))/],
  ].filter(([host]) => host.test(window.location.hostname)).map(([, src]) => src)[0];

  const parentOf = (n) => n.assignedSlot || n.parentElement || (n.getRootNode() instanceof ShadowRoot ? n.getRootNode().host : null);

  /** Size of the part of `el` that is not cut off inside `card` (album slides are cut off by their frame). */
  function visibleArea(el, card) {
    let { left, top, right, bottom } = el.getBoundingClientRect();
    for (let n = parentOf(el); n && n !== document.body; n = parentOf(n)) {
      const cs = window.getComputedStyle(n);
      if (cs.overflowX !== "visible" || cs.overflowY !== "visible") {
        const r = n.getBoundingClientRect();
        left = Math.max(left, r.left); right = Math.min(right, r.right);
        top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom);
      }
      if (n === card) break;
    }
    return Math.max(0, right - left) * Math.max(0, bottom - top);
  }

  /** The post's photos, in order: no avatars, previews of other posts, video covers or blurred backdrops. */
  function photosIn(card) {
    if (!PHOTO_SRC) return [];
    const videos = Array.from(card.querySelectorAll("video"), (v) => v.getBoundingClientRect()).filter((r) => r.width && r.height);
    const isCover = (r) => videos.some((v) => Math.abs(v.left + v.width / 2 - r.left - r.width / 2) < 30 && Math.abs(v.top + v.height / 2 - r.top - r.height / 2) < 30);
    const list = Array.from(card.querySelectorAll("img")).filter((img) => {
      if (!PHOTO_SRC.test(img.currentSrc || img.src)) return false;
      if (img.closest("a[href*='/reel/'], shreddit-player, shreddit-player-2, .video-js, [class*='background-image'], shreddit-comment")) return false;
      const link = img.closest("a[href*='/p/']");
      if (link && /instagram\.com$/.test(window.location.hostname)) return false;
      const r = img.getBoundingClientRect();
      return r.width >= 140 && r.height >= 100 && !isCover(r);
    });
    // X: the photos of a quoted post only when the post has none of its own
    const own = list.filter((img) => { const q = img.closest("div[role='link']"); return !q || !card.contains(q); });
    return own.length ? own : list;
  }

  /** The photos that can be seen right now, each once. */
  function shownPhotos(card) {
    const seen = new Set();
    return photosIn(card).filter((img) => {
      const r = img.getBoundingClientRect();
      const url = photoUrl(img);
      if (seen.has(url) || visibleArea(img, card) < r.width * r.height * 0.5) return false;
      seen.add(url);
      return true;
    });
  }

  /** The largest version the page knows of. */
  function photoUrl(img) {
    const best = String(img.srcset || "").split(/,\s+/).map((c) => c.trim().split(/\s+/))
      .map(([url, w]) => ({ url, w: parseFloat(w) || 0 }))
      .filter((c) => PHOTO_SRC.test(c.url)).sort((a, b) => b.w - a.w)[0];
    const url = best ? best.url : img.currentSrc || img.src;
    if (!/^https:\/\/pbs\.twimg\.com\//.test(url)) return url;
    const u = new URL(url);
    u.searchParams.set("name", "orig");
    return u.href;
  }

  /** The button of a photo: icon, colour (class clip-photo), tooltip. Back to a Klip button with on = false. */
  function setPhotoLook(btn, on) {
    if (btn.classList.contains("clip-photo") === on && btn.__klipsLook) return;
    btn.__klipsLook = true;
    btn.classList.toggle("clip-photo", on);
    btn.classList.toggle("clip-paused", !on && !isCompanionActive);
    const icon = btn.querySelector(".clip-action-circle, .clip-x-icon, .clip-dm-action-circle, .clip-inline-icon");
    if (icon) { icon.innerHTML = on ? ICONS.photo : ICONS.scissors; icon.removeAttribute("title"); }
    btn.title = on ? T("photoCopy") : isCompanionActive ? ACTIVE_HINT() : PAUSED_HINT();
    btn.setAttribute("aria-label", on ? T("photoCopy") : T("copyAria"));
  }

  /** Click on a photo button: one photo is copied, several side by side ask which one. */
  function copyShownPhotos(btn, photos) {
    if (btn.getAttribute("data-busy") === "true") return;
    if (!photos.length) { showDynamicIslandMessage(T("photoFailed")); return; }
    if (photos.length === 1) { copyPhoto(btn, photoUrl(photos[0])); return; }
    closeQualityMenu();
    const menu = document.createElement("div");
    menu.className = "clip-quality-popover clip-photo-picker";
    menu.setAttribute("role", "menu");
    const title = document.createElement("div");
    title.className = "clip-qp-title";
    title.textContent = T("photoPick");
    const grid = document.createElement("div");
    grid.className = "clip-photo-grid";
    photos.forEach((img, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "menuitem");
      b.setAttribute("aria-label", `${T("photoCopy")} ${i + 1}`);
      const t = document.createElement("img");
      t.src = img.currentSrc || img.src;
      t.alt = "";
      b.appendChild(t);
      b.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); closeQualityMenu(); copyPhoto(btn, photoUrl(img)); });
      grid.appendChild(b);
    });
    menu.append(title, grid);
    menu.addEventListener("click", (ev) => ev.stopPropagation());
    document.documentElement.appendChild(menu);
    const a = btn.getBoundingClientRect(), r = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(a.left, innerWidth - r.width - 8)) + "px";
    menu.style.top = (a.bottom + r.height + 14 < innerHeight ? a.bottom + 6 : Math.max(8, a.top - r.height - 6)) + "px";
    qualityMenuEl = menu;
  }

  async function copyPhoto(btn, url) {
    const icon = btn.querySelector(".clip-action-circle, .clip-x-icon, .clip-dm-action-circle, .clip-inline-icon");
    const show = (html) => { if (icon) icon.innerHTML = html; };
    btn.setAttribute("data-busy", "true");
    show(ICONS.spinner);
    // Clipboards take PNG only. The picture is handed over as a promise: the browser then still
    // counts the click although the photo has to be fetched first.
    const png = (async () => {
      const res = await chrome.runtime.sendMessage({ action: "FETCH_PHOTO", url });
      if (!res || !res.success) throw new Error((res && res.error) || "fetch failed");
      const bin = atob(res.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const bmp = await createImageBitmap(new Blob([bytes], { type: res.type }));
      const canvas = document.createElement("canvas");
      canvas.width = bmp.width;
      canvas.height = bmp.height;
      canvas.getContext("2d").drawImage(bmp, 0, 0);
      return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("no PNG"))), "image/png"));
    })();
    png.catch(() => {});
    let done = false;
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      done = true;
    } catch (e) { console.warn("[KLIPS] photo copy failed:", e); }
    btn.removeAttribute("data-busy");
    show(done ? ICONS.check : ICONS.photo);
    if (done) setTimeout(() => { if (btn.classList.contains("clip-photo") && btn.getAttribute("data-busy") !== "true") show(ICONS.photo); }, 1800);
    showDynamicIslandMessage(done ? T("photoCopied", { key: PASTE_KEY }) : T("photoFailed"), { info: done, icon: done ? ICONS.check : null });
  }

  async function downloadPhotos(photos) {
    let ok = photos.length > 0;
    for (const img of photos) {
      let res = null;
      try { res = await chrome.runtime.sendMessage({ action: "DOWNLOAD_PHOTO", url: photoUrl(img) }); } catch (_) {}
      ok = ok && !!(res && res.success);
    }
    if (!ok) showDynamicIslandMessage(T("photoFailed"));
  }

  /** What an Instagram post shows right now: { video } or { photo }; null when it has neither. */
  function instagramShown(card) {
    let best = null, bestArea = 0;
    for (const v of card.querySelectorAll("video")) {
      const a = visibleArea(v, card);
      if (a > bestArea && a > 15000) { bestArea = a; best = { video: v }; }
    }
    for (const img of photosIn(card)) {
      const a = visibleArea(img, card);
      if (a > bestArea * (best && best.video ? 2 : 1) && a > 15000) { bestArea = a; best = { photo: img }; }   // a video's cover lies under it
    }
    return best;
  }

  // ===== Post card: "Copy post as image" and "Copy video with post" (X, Reddit, LinkedIn) =====
  // Right-click on a post (the browser's menu) or the KLIPS menu on a Klip button. The card is drawn
  // here from what the page shows: avatar, name, text, date. As an image it goes on the clipboard;
  // for a video the desktop app puts it above the clip (POST_CARD, then the clip with &card=).

  let lastContextTarget = null;
  on(document, "contextmenu", (e) => { lastContextTarget = (e.composedPath && e.composedPath()[0]) || e.target; }, true);

  function postSite() {
    const h = window.location.hostname;
    return /(^|\.)(x|twitter)\.com$/.test(h) ? "x" : /(^|\.)reddit\.com$/.test(h) ? "reddit" : /(^|\.)linkedin\.com$/.test(h) ? "linkedin" : null;
  }
  const climbTo = (el, sel) => { for (let n = el; n; n = parentOf(n)) if (n.matches && n.matches(sel)) return n; return null; };
  function postRoot(el) {
    const site = postSite();
    if (!site || !el) return null;
    if (el.nodeType !== 1) el = parentOf(el);
    if (!el) return null;
    if (site === "x") return climbTo(el, "article[data-testid='tweet'], article");
    if (site === "reddit") return climbTo(el, "shreddit-post");
    return linkedInCard(el);
  }

  /** Text as it reads: emoji pictures (X) give their alt text, line breaks stay. */
  function readableText(el) {
    if (!el) return "";
    let out = "";
    const walk = (n) => {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) out += c.textContent;
        else if (c.nodeType === 1) {
          if (c.tagName === "IMG") out += c.alt || "";
          else if (c.tagName === "BR") out += "\n";
          else if (c.classList.contains("visually-hidden")) continue;   // LinkedIn's copy for screen readers
          else {
            const block = /^(P|DIV|LI)$/.test(c.tagName);
            if (block && out && !out.endsWith("\n")) out += "\n";
            walk(c);
          }
        }
      }
    };
    walk(el);
    return out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  const firstLine = (s) => String(s || "").split("\n").map((x) => x.trim()).find(Boolean) || "";
  function postDate(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return "";
    const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
    const day = d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
    return `${time} · ${day}`;
  }

  /** Extract fields from an X post container (main tweet, parent tweet, or nested quote card). */
  function extractXFields(container, { isQuote = false } = {}) {
    const quoted = (el) => {
      if (isQuote) return false;
      const q = el.closest("div[role='link'], div[role='blockquote'], [data-testid='quoteTweet']");
      return !!q && q !== container && container.contains(q);
    };
    const user = Array.from(container.querySelectorAll("[data-testid='User-Name']")).find((u) => !quoted(u)) || null;
    const author = !user && Array.from(container.querySelectorAll("[id$='-author']")).find((a) => !quoted(a)) || null;
    const baseAuthor = (!user && !author) ? (
      Array.from(container.querySelectorAll("[data-anchor-to-hovered-child]")).find((el) => !quoted(el) && el.querySelector("img[src*='/profile_images/']"))
      || (() => {
        const handleLink = Array.from(container.querySelectorAll("a[href^='/'], span")).find((a) => !quoted(a) && /^@\w+$/.test(a.textContent.trim()));
        return handleLink ? handleLink.closest("div.flex.items-start, div[data-anchor-to-hovered-child]") || handleLink.parentElement?.parentElement : null;
      })()
    ) : null;
    const authorBox = user || author || baseAuthor;
    const part = (name) => author ? container.querySelector(`[id='${CSS.escape(author.id.slice(0, -7) + name)}']`) : null;
    const bits = Array.from((authorBox || container).querySelectorAll(user ? "span" : "a, span"), (s) => s.textContent.trim()).filter(Boolean);
    const name = authorBox ? bits.find((b) => !/^@\w+$/.test(b) && b !== "·" && !/^\d+[smhd]$/.test(b)) || "" : "";
    const handle = Array.from((authorBox || container).querySelectorAll("span, a"), (s) => s.textContent.trim()).find((b) => /^@\w+$/.test(b)) || "";
    const verified = !!(user
      ? user.querySelector("svg[data-testid='icon-verified']")
      : authorBox && authorBox.querySelector("[aria-haspopup='dialog'] svg, svg use[href*='verified']"));
    const av = Array.from(container.querySelectorAll("[data-testid='Tweet-User-Avatar'] img")).find((i) => !quoted(i))
      || (authorBox ? authorBox.querySelector("img[src*='/profile_images/']") : null)
      || Array.from(container.querySelectorAll("img[src*='/profile_images/']")).find((i) => !quoted(i))
      || null;
    const avatar = av ? av.src.replace(/_(normal|bigger|mini)(\.\w+)$/, "_200x200$2") : null;
    let textEl = author ? part("-text") : Array.from(container.querySelectorAll("[data-testid='tweetText']")).find((t) => !quoted(t));
    if (!textEl && (baseAuthor || isQuote)) {
      textEl = Array.from(container.querySelectorAll("div[dir='auto'], span[dir='auto']")).find((el) =>
        !quoted(el) &&
        !(authorBox && authorBox.contains(el)) &&
        !el.closest("button, [role='button'], [role='group'], [contenteditable]") &&
        !el.querySelector("div[dir='auto']") &&
        readableText(el).length > 0 &&
        !/^@\w+$/.test(readableText(el))
      ) || null;
    }
    const text = readableText(textEl);
    let date = "";
    const time = Array.from(container.querySelectorAll("time")).find((t) => !quoted(t));
    if (time) date = postDate(time.getAttribute("datetime"));
    else if (!isQuote) {
      const link = part("-time");
      const id = ((link && link.getAttribute("href")) || findTwitterTweetUrl(container) || "").match(/\/status\/(\d{15,22})/);
      if (id) date = postDate(new Date(Number(BigInt(id[1]) >> 22n) + 1288834974657).toISOString());
    }
    const video = Array.from(container.querySelectorAll("video")).find((v) => !quoted(v));
    const photos = photosIn(container).filter((img) => !quoted(img));
    let photo = null, isVideo = false;
    if (photos[0]) photo = photoUrl(photos[0]);
    else if (video && video.poster) { photo = video.poster; isVideo = true; }
    return { name, handle, verified, avatar, text: text.slice(0, isQuote ? 420 : 1200), date, photo, isVideo };
  }

  /** Find an embedded quote tweet inside an X post, if present. */
  function extractXQuote(root) {
    const candidates = Array.from(root.querySelectorAll("div[role='link'], div[role='blockquote'], [data-testid='quoteTweet']"))
      .filter((el) => el !== root && root.contains(el) && !el.closest("a"));
    for (const box of candidates) {
      const hasAuthor = !!(box.querySelector("[data-testid='User-Name'], img[src*='/profile_images/']") ||
        Array.from(box.querySelectorAll("span, a")).some((s) => /^@\w+$/.test(s.textContent.trim())));
      if (!hasAuthor) continue;
      const q = extractXFields(box, { isQuote: true });
      if (q.name || q.handle || q.text) return q;
    }
    return null;
  }

  /** Detect whether an X article draws a vertical thread connector bar down to the next reply. */
  function hasXThreadLine(article) {
    if (!article) return false;
    const scope = article.closest("[data-testid='cellInnerDiv']") || article;
    const aRect = article.getBoundingClientRect();
    if (aRect.width < 80 || aRect.height < 40) return false;
    const av = article.querySelector("[data-testid='Tweet-User-Avatar'], img[src*='/profile_images/']");
    const avRect = av ? av.getBoundingClientRect() : null;
    for (const div of scope.querySelectorAll("div")) {
      if (div.childElementCount > 0) continue;
      const r = div.getBoundingClientRect();
      if (r.width < 1 || r.width > 4 || r.height < 12) continue;
      if (r.left > aRect.left + 96) continue;
      if (avRect && r.top < avRect.bottom - 4) continue;
      const bg = window.getComputedStyle(div).backgroundColor;
      if (bg && bg !== "transparent" && bg !== "rgba(0, 0, 0, 0)") return true;
    }
    return false;
  }

  /** Find the direct parent tweet when copying a reply on X (thread / status page or connected feed thread). */
  function findXParentArticle(root) {
    const timeline = root.closest("section, [aria-label*='Timeline' i], main") || document;
    const articles = Array.from(timeline.querySelectorAll("article[data-testid='tweet'], article"));
    const idx = articles.indexOf(root);
    if (idx <= 0) return null;

    // 1. Directly connected by X's vertical thread line from the previous article
    if (hasXThreadLine(articles[idx - 1])) return articles[idx - 1];

    // 2. On a /status/<id> thread page:
    const statusMatch = location.pathname.match(/\/status\/(\d{15,22})/);
    if (!statusMatch) return null;
    const statusId = statusMatch[1];
    const focalIdx = articles.findIndex((a) => {
      const u = findTwitterTweetUrl(a) || "";
      return u.includes(`/status/${statusId}`);
    });

    // If root IS the focal tweet and there's an ancestor above it, the one right above is its parent
    if (focalIdx === idx && idx > 0) return articles[idx - 1];

    // If root is a reply BELOW the focal tweet, pair it with the handle it replies to (or the focal tweet)
    if (focalIdx >= 0 && idx > focalIdx) {
      const replyHint = Array.from(root.querySelectorAll("div")).find((el) =>
        el.childElementCount <= 4 &&
        /replying to|yanıt olarak|en respuesta a|en réponse à|in risposta a|antwort an/i.test(el.textContent || "")
      );
      const replyToHandle = replyHint
        ? (replyHint.textContent.match(/@\w+/) || [])[0]?.toLowerCase()
        : null;
      if (replyToHandle) {
        for (let i = idx - 1; i >= focalIdx; i--) {
          const h = Array.from(articles[i].querySelectorAll("span, a"), (s) => s.textContent.trim().toLowerCase())
            .find((b) => /^@\w+$/.test(b));
          if (h === replyToHandle) return articles[i];
        }
      }
      return articles[focalIdx];
    }
    return null;
  }

  /** What the card shows; null when the post can't be read. */
  function postData(root) {
    const site = postSite();
    if (!root || !site) return null;
    const d = { site, name: "", handle: "", verified: false, avatar: null, title: "", text: "", date: "", photo: null, isVideo: false, parent: null, quote: null };
    if (site === "x") {
      Object.assign(d, extractXFields(root));
      d.quote = extractXQuote(root);
      const parentArt = findXParentArticle(root);
      if (parentArt && parentArt !== root) {
        const p = extractXFields(parentArt);
        if (p.name || p.text) {
          p.text = p.text.slice(0, 500);
          d.parent = p;
        }
      }
    } else if (site === "reddit") {
      d.name = root.getAttribute("subreddit-prefixed-name") || "";
      const author = root.getAttribute("author");
      d.handle = author ? `u/${author}` : "";
      d.title = root.getAttribute("post-title") || "";
      d.text = readableText(root.querySelector("[slot='text-body']"));
      d.date = postDate(root.getAttribute("created-timestamp"));
      const photo = photosIn(root)[0];
      const player = root.querySelector("shreddit-player-2, shreddit-player");
      if (photo) d.photo = photoUrl(photo);
      else if (player && player.getAttribute("poster")) { d.photo = player.getAttribute("poster"); d.isVideo = true; }
    } else {
      const shown = (el) => { const h = el && el.querySelector("span[aria-hidden='true']"); return firstLine(h ? h.textContent : el ? el.textContent : ""); };
      const actor = root.querySelector(".update-components-actor__title, .update-components-actor__name");
      const link = Array.from(root.querySelectorAll("a[href*='/in/'], a[href*='/company/']")).find((a) => firstLine(a.textContent));
      d.name = shown(actor) || shown(link);
      d.handle = shown(root.querySelector(".update-components-actor__description"));
      d.date = shown(root.querySelector(".update-components-actor__sub-description")).replace(/[•·\s]+$/, "").replace(/\s*•\s*$/, "");
      d.text = readableText(root.querySelector(".update-components-text, .feed-shared-inline-show-more-text, [data-testid='expandable-text-box'], .feed-shared-text"));
      const av = root.querySelector(".update-components-actor__avatar-image, .update-components-actor__image img, .update-components-actor img")
        || Array.from(root.querySelectorAll("img")).find((i) => /licdn\.com/.test(i.src) && i.getBoundingClientRect().width <= 72 && i.getBoundingClientRect().width >= 24);
      d.avatar = av ? av.currentSrc || av.src : null;
      const photo = photosIn(root)[0];
      const video = root.querySelector("video");
      if (photo) d.photo = photoUrl(photo);
      else if (video && video.poster) { d.photo = video.poster; d.isVideo = true; }
    }
    d.text = d.text.slice(0, 1200);
    return d.name || d.text || d.title ? d : null;
  }

  async function loadPicture(url) {
    if (!url) return null;
    try {
      // a slow picture must not hold up the copy: after 4 s the card goes without it
      const res = await Promise.race([chrome.runtime.sendMessage({ action: "FETCH_PHOTO", url }), new Promise(r => setTimeout(() => r(null), 4000))]);
      if (!res || !res.success) return null;
      const bin = atob(res.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return await createImageBitmap(new Blob([bytes], { type: res.type }));
    } catch (_) { return null; }
  }

  /** Lines that fit in maxW; at most maxLines, the last one ends with "…" when text is left over. */
  function fitLines(g, text, maxW, maxLines) {
    const lines = [];
    for (const para of String(text).split("\n")) {
      if (!para.trim()) { lines.push(""); continue; }
      let line = "";
      for (const word of para.split(/(\s+)/)) {
        if (!word) continue;
        if (g.measureText(line + word).width <= maxW) { line += word; continue; }
        if (!word.trim()) { lines.push(line.trimEnd()); line = ""; continue; }   // a space at the edge
        if (line.trim()) { lines.push(line.trimEnd()); line = ""; }
        if (g.measureText(word).width <= maxW) { line = word; continue; }
        for (const ch of Array.from(word)) {   // one word wider than the line: split it
          if (line && g.measureText(line + ch).width > maxW) { lines.push(line); line = ""; }
          line += ch;
        }
      }
      lines.push(line.trimEnd());
    }
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    if (lines.length > maxLines) {
      lines.length = maxLines;
      let last = lines[maxLines - 1];
      while (last && g.measureText(last + "…").width > maxW) last = Array.from(last).slice(0, -1).join("");
      lines[maxLines - 1] = last.trimEnd() + "…";
    }
    return lines;
  }

  const CARD_W = 1080;
  const CARD_FONT = '"Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, "Helvetica Neue", Arial, "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
  const SITE_LABEL = { x: "x.com", reddit: "reddit.com", linkedin: "linkedin.com" };

  /** The card as a canvas, CARD_W wide (dark, like the sites' dark mode). Supports X parent+reply threads and quote cards. */
  async function drawPostCard(d, { withPhoto }) {
    const W = CARD_W, pad = 56, inner = W - pad * 2;
    const [avatar, pic, parentAv, parentPic, quoteAv, quotePic] = await Promise.all([
      loadPicture(d.avatar),
      withPhoto ? loadPicture(d.photo) : null,
      d.parent ? loadPicture(d.parent.avatar) : null,
      d.parent && withPhoto ? loadPicture(d.parent.photo) : null,
      d.quote ? loadPicture(d.quote.avatar) : null,
      d.quote && withPhoto ? loadPicture(d.quote.photo) : null,
    ]);
    const c = document.createElement("canvas");
    const g = c.getContext("2d");
    const font = (w, px) => `${w} ${px}px ${CARD_FONT}`;

    const drawRoundRect = (x, y, w, h, r) => {
      g.beginPath();
      g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
      g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
    };
    const drawAvatar = (img, name, cx, cy, radius) => {
      g.save();
      g.beginPath(); g.arc(cx, cy, radius, 0, Math.PI * 2); g.closePath();
      if (img) { g.clip(); g.drawImage(img, cx - radius, cy - radius, radius * 2, radius * 2); }
      else {
        g.fillStyle = "#6d1f7e"; g.fill();
        g.fillStyle = "#fff"; g.font = font(700, Math.round(radius * 0.92)); g.textAlign = "center";
        g.fillText(Array.from((name || "?").replace(/^r\//, ""))[0].toUpperCase(), cx, cy + Math.round(radius * 0.34));
        g.textAlign = "left";
      }
      g.restore();
    };
    const drawVerified = (vx, vy, rad = 16) => {
      g.fillStyle = "#1d9bf0";
      g.beginPath(); g.arc(vx, vy, rad, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#fff"; g.lineWidth = rad >= 15 ? 4.5 : 3.2; g.lineCap = "round"; g.lineJoin = "round";
      const s = rad / 16;
      g.beginPath(); g.moveTo(vx - 7 * s, vy + 1 * s); g.lineTo(vx - 2 * s, vy + 6 * s); g.lineTo(vx + 8 * s, vy - 6 * s); g.stroke();
    };
    const drawMediaBox = (img, isVid, x, y, w, h, r) => {
      g.save();
      drawRoundRect(x, y, w, h, r);
      g.clip();
      const scale = Math.max(w / img.width, h / img.height);
      const dw = img.width * scale, dh = img.height * scale;
      g.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
      g.restore();
      if (isVid) {
        const cx = x + w / 2, cy = y + h / 2, pr = Math.min(64, Math.round(h * 0.2));
        g.fillStyle = "rgba(0,0,0,.55)"; g.beginPath(); g.arc(cx, cy, pr, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#fff"; g.beginPath();
        g.moveTo(cx - pr * 0.31, cy - pr * 0.5); g.lineTo(cx + pr * 0.53, cy); g.lineTo(cx - pr * 0.31, cy + pr * 0.5);
        g.closePath(); g.fill();
      }
    };

    // Measure parent post (for X replies)
    const pIndent = 96 + 24;
    const pTextW = inner - pIndent;
    let pLines = [], pPicH = 0, pBlockH = 0;
    if (d.parent) {
      g.font = font(400, 36);
      pLines = d.parent.text ? fitLines(g, d.parent.text, pTextW, withPhoto ? 6 : 4) : [];
      if (parentPic) pPicH = Math.round(Math.min(360, (parentPic.height * pTextW) / parentPic.width));
      const pContentH = 44 + (pLines.length ? 14 + pLines.length * 48 : 0) + (pPicH ? 18 + pPicH : 0);
      pBlockH = Math.max(96, pContentH) + 36;
    }

    // Measure main post
    g.font = font(700, 46);
    const titleLines = d.title ? fitLines(g, d.title, inner, 6) : [];
    g.font = font(400, d.site === "reddit" ? 36 : 40);
    const maxMainLines = d.parent || d.quote ? (withPhoto ? 8 : 10) : (withPhoto && pic ? 10 : 16);
    const textLines = d.text ? fitLines(g, d.text, inner, maxMainLines) : [];
    const textLH = d.site === "reddit" ? 50 : 56;
    let picH = 0;
    if (pic) picH = Math.round(Math.min(1150, (pic.height * inner) / pic.width));

    // Measure quote card (for X quote tweets)
    const qPad = 26, qInner = inner - qPad * 2;
    let qLines = [], qPicH = 0, qBlockH = 0;
    if (d.quote) {
      g.font = font(400, 34);
      qLines = d.quote.text ? fitLines(g, d.quote.text, qInner, withPhoto ? 6 : 4) : [];
      if (quotePic) qPicH = Math.round(Math.min(420, (quotePic.height * qInner) / quotePic.width));
      qBlockH = qPad + 42 + (qLines.length ? 14 + qLines.length * 46 : 0) + (qPicH ? 18 + qPicH : 0) + qPad;
    }

    const headH = 96;
    let H = pad + pBlockH + headH;
    if (titleLines.length) H += 30 + titleLines.length * 58;
    if (textLines.length) H += (titleLines.length ? 18 : 30) + textLines.length * textLH;
    if (qBlockH) H += 28 + qBlockH;
    if (picH) H += 34 + picH;
    if (d.date) H += 34 + 36;
    H += pad - 8;
    c.width = W;
    c.height = H + (H % 2);

    g.fillStyle = "#000";
    g.fillRect(0, 0, c.width, c.height);
    g.textBaseline = "alphabetic";

    const ax = pad, nx = ax + 96 + 24;
    const label = SITE_LABEL[d.site] || "";
    g.font = font(400, 30);
    const labelW = g.measureText(label).width;

    // 1. Optional parent post + X vertical thread connector line
    let mainTop = pad;
    if (d.parent) {
      const py = pad;
      drawAvatar(parentAv, d.parent.name, ax + 48, py + 44, 42);
      // vertical thread line from parent avatar down to reply avatar
      const lineTop = py + 44 + 42 + 10;
      const lineBot = py + pBlockH - 10;
      if (lineBot > lineTop + 4) {
        g.fillStyle = "#333639";
        g.fillRect(ax + 46, lineTop, 4, lineBot - lineTop);
      }
      g.font = font(700, 34);
      let pName = d.parent.name || d.parent.handle;
      const pNameMax = W - pad - labelW - 36 - nx - (d.parent.verified ? 38 : 0);
      while (pName && g.measureText(pName).width > pNameMax) pName = Array.from(pName).slice(0, -2).join("") + "…";
      g.fillStyle = "#e7e9ea";
      g.fillText(pName, nx, py + 34);
      let hx = nx + g.measureText(pName).width + 12;
      if (d.parent.verified) { drawVerified(hx + 10, py + 23, 13); hx += 34; }
      if (d.parent.handle) {
        g.fillStyle = "#71767b"; g.font = font(400, 30);
        let ph = d.parent.handle;
        const phMax = W - pad - labelW - 24 - hx;
        if (phMax > 60) {
          while (ph && g.measureText(ph).width > phMax) ph = Array.from(ph).slice(0, -2).join("") + "…";
          g.fillText(ph, hx, py + 34);
        }
      }
      g.fillStyle = "#71767b"; g.font = font(400, 30);
      g.fillText(label, W - pad - labelW, py + 34);

      let pCurY = py + 44;
      if (pLines.length) {
        pCurY += 14;
        g.fillStyle = "#d6d9db"; g.font = font(400, 36);
        for (const l of pLines) { pCurY += 48; g.fillText(l, nx, pCurY - 12); }
      }
      if (pPicH && parentPic) {
        pCurY += 18;
        drawMediaBox(parentPic, d.parent.isVideo, nx, pCurY, pTextW, pPicH, 22);
      }
      mainTop = pad + pBlockH;
    }

    // 2. Main/target post header
    const ay = mainTop;
    drawAvatar(avatar, d.name, ax + 48, ay + 48, 48);
    const nameMax = W - pad - (d.parent ? 0 : labelW + 32) - nx - (d.verified ? 46 : 0);
    g.font = font(700, 38);
    let name = d.name;
    while (name && g.measureText(name).width > nameMax) name = Array.from(name).slice(0, -2).join("") + "…";
    g.fillStyle = "#e7e9ea";
    g.fillText(name, nx, ay + 42);
    if (d.verified) drawVerified(nx + g.measureText(name).width + 24, ay + 29, 16);
    g.fillStyle = "#71767b";
    g.font = font(400, 32);
    let handle = d.handle;
    while (handle && g.measureText(handle).width > W - pad - nx) handle = Array.from(handle).slice(0, -2).join("") + "…";
    g.fillText(handle, nx, ay + 86);
    if (!d.parent) {
      g.font = font(400, 30);
      g.fillText(label, W - pad - labelW, ay + 42);
    }

    // 3. Main/target post body
    let y = ay + headH;
    if (titleLines.length) {
      y += 30;
      g.fillStyle = "#e7e9ea"; g.font = font(700, 46);
      for (const l of titleLines) { y += 58; g.fillText(l, pad, y - 12); }
    }
    if (textLines.length) {
      y += titleLines.length ? 18 : 30;
      g.fillStyle = titleLines.length ? "#c4c7c9" : "#e7e9ea";
      g.font = font(400, d.site === "reddit" ? 36 : 40);
      for (const l of textLines) { y += textLH; g.fillText(l, pad, y - 14); }
    }

    // 4. Optional quoted post box
    if (qBlockH && d.quote) {
      y += 28;
      g.save();
      drawRoundRect(pad, y, inner, qBlockH, 24);
      g.fillStyle = "#0a0b0e"; g.fill();
      g.strokeStyle = "#2f3336"; g.lineWidth = 2; g.stroke();
      g.restore();

      const qx = pad + qPad, qy = y + qPad;
      drawAvatar(quoteAv, d.quote.name, qx + 20, qy + 20, 20);
      let qhx = qx + 52;
      g.font = font(700, 31);
      let qName = d.quote.name || d.quote.handle;
      const qNameMax = qx + qInner - qhx - (d.quote.verified ? 32 : 0) - 120;
      while (qName && g.measureText(qName).width > Math.max(120, qNameMax)) qName = Array.from(qName).slice(0, -2).join("") + "…";
      g.fillStyle = "#e7e9ea";
      g.fillText(qName, qhx, qy + 30);
      qhx += g.measureText(qName).width + 10;
      if (d.quote.verified) { drawVerified(qhx + 10, qy + 20, 12); qhx += 30; }
      if (d.quote.handle) {
        g.fillStyle = "#71767b"; g.font = font(400, 28);
        let qh = d.quote.handle;
        const qhMax = qx + qInner - qhx;
        if (qhMax > 40) {
          while (qh && g.measureText(qh).width > qhMax) qh = Array.from(qh).slice(0, -2).join("") + "…";
          g.fillText(qh, qhx, qy + 30);
        }
      }
      let qCurY = qy + 42;
      if (qLines.length) {
        qCurY += 14;
        g.fillStyle = "#e7e9ea"; g.font = font(400, 34);
        for (const l of qLines) { qCurY += 46; g.fillText(l, qx, qCurY - 12); }
      }
      if (qPicH && quotePic) {
        qCurY += 18;
        drawMediaBox(quotePic, d.quote.isVideo, qx, qCurY, qInner, qPicH, 18);
      }
      y += qBlockH;
    }

    // 5. Main post photo & timestamp
    if (picH && pic) {
      y += 34;
      drawMediaBox(pic, d.isVideo, pad, y, inner, picH, 28);
      y += picH;
    }
    if (d.date) {
      y += 34 + 36;
      g.fillStyle = "#71767b"; g.font = font(400, 32);
      g.fillText(d.date, pad, y - 6);
    }
    return c;
  }

  const canvasPng = (c) => new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("no PNG"))), "image/png"));

  async function copyPostImage(root) {
    const d = postData(root);
    if (!d) { showDynamicIslandMessage(T("postFailed")); return; }
    // handed over as a promise, like photos: the click still counts while the card is drawn
    const png = drawPostCard(d, { withPhoto: true }).then(canvasPng);
    png.catch(() => {});
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      showDynamicIslandMessage(T("postCopied", { key: PASTE_KEY }), { info: true, icon: ICONS.check });
      stat("post_image", "web");
    } catch (e) {
      console.warn("[KLIPS] post copy failed:", e);
      showDynamicIslandMessage(T("postFailed"));
    }
  }

  /** The video Klip button of a post (not a photo button). */
  function postVideoButton(root) {
    for (const r of [root, root && root.shadowRoot].filter(Boolean)) {
      const b = Array.from(r.querySelectorAll(".clip-x-action-wrapper, .clip-inline-action, .clip-generic-wrapper")).find((w) => !w.classList.contains("clip-photo"));
      if (b) return b;
    }
    return null;
  }

  /** Copy at 1.5x / 2x: needs the app (FFmpeg); the button's own click does the rest. */
  async function copyAtSpeed(wrapper, s) {
    if (wrapper.getAttribute("data-loading") === "true") return;
    let health = null;
    try { health = await chrome.runtime.sendMessage({ action: "HELPER_HEALTH" }); } catch (_) {}
    if (!health) { showNeedsAppMessage("liteNeedsApp"); return; }
    if (!health.busy && !health.speed) { showDynamicIslandMessage(T("speedUpdateApp")); return; }
    wrapper.__klipsSpeed = { s, at: Date.now() };
    wrapper.click();
  }

  /** "Copy sound only": the button's own click finds the video. The app makes an MP3; without it
   *  the extension takes the sound out as it is (M4A, see m4aFromMp4 in background.js). */
  function saveSound(wrapper) {
    if (wrapper.getAttribute("data-loading") === "true") return;
    wrapper.__klipsSound = { at: Date.now() };
    wrapper.click();
  }

  async function copyVideoWithPost(root, wrapper) {
    wrapper = wrapper || postVideoButton(root);
    if (!wrapper) { showDynamicIslandMessage(T("postNoVideo")); return; }
    if (wrapper.getAttribute("data-loading") === "true") return;
    let health = null;
    try { health = await chrome.runtime.sendMessage({ action: "HELPER_HEALTH" }); } catch (_) {}
    if (!health) { showDynamicIslandMessage(T("postNeedsApp")); return; }
    if (!health.busy && !health.post_card) { showDynamicIslandMessage(T("postUpdateApp")); return; }
    const d = postData(root);
    if (!d) { showDynamicIslandMessage(T("postFailed")); return; }
    let res = null;
    try {
      const c = await drawPostCard(d, { withPhoto: false });
      res = await chrome.runtime.sendMessage({ action: "POST_CARD", base64: c.toDataURL("image/png").split(",")[1] });
    } catch (_) {}
    if (!res || !res.success) { showDynamicIslandMessage(T("postFailed")); return; }
    wrapper.__klipsCard = { id: res.card, at: Date.now() };
    wrapper.click();   // the button's own handler finds the video; triggerCapture adds the card
  }

  try {
    chrome.runtime.onMessage.addListener((message) => {
      if (!message || message.action !== "POST_MENU" || klipsOff) return;
      const root = postRoot(lastContextTarget);
      if (!root) { showDynamicIslandMessage(T("postNotFound")); return; }
      if (message.what === "image") copyPostImage(root);
      else copyVideoWithPost(root, null);
    });
  } catch (_) {}

  function scanAll(whileScrolling = false) {
    if (!isExtensionAlive()) { teardown(); return; }
    if (klipsOff) return;   // turned off from the KLIPS menu or the popup
    handleUrlChange();
    if ((isUserScrolling && !whileScrolling) || document.hidden) return;

    lastScanAt = performance.now();
    // TikTok: route mutually exclusively based on modal vs feed
    if (window.location.hostname.includes("tiktok.com") && /\/story\//.test(location.pathname)) {
      document.querySelectorAll(".clip-tiktok-action-wrapper, .clip-tiktok-bar-btn").forEach(el => {
        if (el.getAttribute("data-loading") !== "true") el.remove();
      });
    } else if (window.location.hostname.includes("tiktok.com")) {
      let handledBars = 0;
      try { handledBars = handleTikTokActionBars(); } catch (e) { console.warn("[KLIPS] TikTok bar err:", e); }
      const isModal = !handledBars && (
        !!findTikTokModalUpArrow() ||
        !!document.querySelector("[data-e2e='browse-video-container'], [data-e2e='browse-video'], [class*='browse-video-container']")
      );

      if (handledBars) {
        // native action column handled everything
      } else if (isModal) {
        try { handleTikTokModal(); } catch (e) { console.warn("[KLIPS] TikTok Modal err:", e); }
      } else {
        document.querySelectorAll(".clip-tiktok-arrow-nav-btn").forEach(el => el.remove());
        try { handleTikTokFeed(); } catch (e) { console.warn("[KLIPS] TikTok Feed err:", e); }
      }
    }

    try { handleInstagram(); } catch (e) { console.warn("[KLIPS] Instagram err:", e); }
    try { handleTwitter(); } catch (e) { console.warn("[KLIPS] Twitter err:", e); }
    // #not-in-store
    try { handleYouTubeShorts(); } catch (e) { console.warn("[KLIPS] YouTube Shorts err:", e); }
    try { handleYouTubeWatch(); } catch (e) { console.warn("[KLIPS] YouTube Watch err:", e); }
    // #end
    try { handleInstagramDM(); } catch (e) { console.warn("[KLIPS] Instagram DM err:", e); }
    try { handleStreamHeaderClipButton(); } catch (e) { console.warn("[KLIPS] Stream header err:", e); }
    try { handleLinkedInActionBars(); } catch (e) { console.warn("[KLIPS] LinkedIn bar err:", e); }
    try { handleRedditActionBars(); } catch (e) { console.warn("[KLIPS] Reddit bar err:", e); }
    try { handleGenericVideoSites(); } catch (e) { console.warn("[KLIPS] Generic sites err:", e); }
    try { handleStories(); } catch (e) { console.warn("[KLIPS] Stories err:", e); }
  }

  // Initial delayed scan
  scheduleScan(150);

  // Keep a 1.5 s safety check for continuously mutating feeds. Stable pages only
  // need a periodic fallback for layout changes that emit no DOM or media event.
  window.__KLIPS_INTERVAL__ = setInterval(() => {
    if (watched && (!watchVisible(watched.video) || watched.page !== location.href)) dropWatch();
    if (document.hidden || isUserScrolling || klipsOff) return;
    if (scanDebounceTimer || performance.now() - lastScanAt >= 5500) {
      clearTimeout(scanDebounceTimer);
      scanDebounceTimer = null;
      scanAll();
    }
  }, 1500);

  // Sync state with System Tray Companion (active vs paused/colorless)
  async function syncCompanionState() {
    if (!isExtensionAlive()) { teardown(); return; }
    if (document.hidden) return;
    try {
      const data = await chrome.runtime.sendMessage({ action: "HELPER_HEALTH" });
      helperMissing = !data;
      if (!data?.busy) canPrepare = !!data?.prepare_video && !chrome.extension?.inIncognitoContext;
      if (canPrepare === false || data?.active === false) dropWatch();
      healthAt = Date.now();
      if (data) {
        const active = data.active !== false;
        if (isCompanionActive !== active) {
          isCompanionActive = active;
          document.querySelectorAll(".clip-tiktok-action-wrapper, .clip-tiktok-bar-btn, .clip-reels-action-wrapper, .clip-shorts-action-wrapper, .clip-x-action-wrapper, .clip-yt-watch-btn, .clip-dm-video-wrapper, .clip-generic-wrapper").forEach(el => {
            if (el.classList.contains("clip-photo")) return;   // photos need no desktop service
            el.classList.toggle("clip-paused", !isCompanionActive);
            el.title = isCompanionActive ? ACTIVE_HINT() : PAUSED_HINT();
          });
        }
      }
    } catch (e) {}
  }
  KLIPS_I18N.onChange(() => {
    document.querySelectorAll(ALL_KLIPS_SELECTORS + ", .clip-inline-action").forEach(el => el.remove());
    scheduleScan(50);
  });

  window.__KLIPS_HEALTH_INTERVAL__ = setInterval(syncCompanionState, 5000);
  syncCompanionState();

  // Debounced MutationObserver: NEVER fires synchronously during scroll!
  window.__KLIPS_OBSERVER__ = new MutationObserver(() => {
    if (document.hidden || klipsOff) return;
    if (isUserScrolling) { scanWhileSwiping(); return; }
    scheduleScan(250);
  });
  window.__KLIPS_OBSERVER__.observe(document.body || document.documentElement, { childList: true, subtree: true });

  // #not-in-store
  // YouTube SPA & Playback hooks for instant button appearance
  on(window, "yt-navigate-finish", () => scheduleScan(50));
  // #end
  on(window, "yt-page-data-updated", () => scheduleScan(80));
  on(document, "play", () => scheduleScan(50), true);
  on(document, "playing", () => scheduleScan(50), true);
  on(document, "loadedmetadata", () => scheduleScan(80), true);
  on(window, "popstate", () => { handleUrlChange(); scheduleScan(50); });
  on(document, "visibilitychange", () => { if (!document.hidden) scheduleScan(50); });

  /** After the extension is reloaded/updated, this old copy loses chrome.runtime and must stop. */
  function isExtensionAlive() {
    try { return !!(chrome.runtime && chrome.runtime.id); } catch (_) { return false; }
  }

  function teardown() {
    dropWatch();
    if (tiktokRaf) { cancelAnimationFrame(tiktokRaf); tiktokRaf = 0; }
    tiktokBarAnchor = null;
    tiktokFeedCard = null;
    clearInterval(window.__KLIPS_INTERVAL__);
    clearInterval(window.__KLIPS_HEALTH_INTERVAL__);
    if (window.__KLIPS_OBSERVER__) window.__KLIPS_OBSERVER__.disconnect();
    if (scanDebounceTimer) clearTimeout(scanDebounceTimer);
    if (scrollDebounceTimer) clearTimeout(scrollDebounceTimer);
    if (swipeScanTimer) clearTimeout(swipeScanTimer);
    KLIPS_LISTENERS.splice(0).forEach(([t, type, fn, opts]) => {
      try { t.removeEventListener(type, fn, opts); } catch (_) {}
    });
    closeQualityMenu();
    closeTrimWindow();
    document.querySelectorAll(ALL_KLIPS_SELECTORS + ", .clip-inline-action").forEach(el => el.remove());
    if (window.__KLIPS_TEARDOWN__ === teardown) window.__KLIPS_TEARDOWN__ = null;
  }
  window.__KLIPS_TEARDOWN__ = teardown;
  window.__KLIPS_BUSY__ = () => isExtensionAlive() && Array.from(busyButtons.keys()).some((b) => b.getAttribute("data-loading") === "true");

})();
