/**
 * KLIPS — Modern Minimalist Popup Controller
 */

document.addEventListener("DOMContentLoaded", async () => {
  const IS_MAC = navigator.platform.toUpperCase().indexOf("MAC") >= 0 || navigator.userAgent.includes("Mac");
  const PASTE_KEY = IS_MAC ? "⌘V" : "Ctrl+V";
  const T = (k, v) => KLIPS_I18N.t(k, v);
  await KLIPS_I18N.ready;

  function applyStaticI18n() {
    document.documentElement.lang = KLIPS_I18N.lang;
    document.querySelectorAll("[data-i18n]").forEach(el => { el.textContent = T(el.dataset.i18n, { key: PASTE_KEY }); });
    document.querySelectorAll("[data-i18n-title]").forEach(el => { el.title = T(el.dataset.i18nTitle, { key: PASTE_KEY }); });
    document.querySelectorAll("[data-i18n-placeholder]").forEach(el => { el.placeholder = T(el.dataset.i18nPlaceholder); });
    document.querySelectorAll("[data-i18n-aria]").forEach(el => { el.setAttribute("aria-label", T(el.dataset.i18nAria)); });
    // Strings that contain the paste shortcut keep it in its own styled <span>
    document.querySelectorAll("[data-i18n-key]").forEach(el => {
      const [before, after = ""] = T(el.dataset.i18nKey, { key: "\u0000" }).split("\u0000");
      const keyEl = document.createElement("span");
      keyEl.className = "paste-target-key";
      keyEl.textContent = PASTE_KEY;
      el.replaceChildren(before, keyEl, after);
    });
  }
  applyStaticI18n();

  // Language picker: shows the short code (EN, TR…), the list shows each language in its own name
  const langSelect = document.getElementById("lang-select");
  if (langSelect) {
    for (const code of KLIPS_I18N.languages) {
      const opt = document.createElement("option");
      opt.value = code;
      opt.textContent = code === KLIPS_I18N.lang ? code.toUpperCase() : KLIPS_I18N.languageNames[code];
      langSelect.appendChild(opt);
    }
    langSelect.value = KLIPS_I18N.lang;
    langSelect.addEventListener("change", async () => {
      await chrome.storage.local.set({ klipsLang: langSelect.value });
      location.reload();
    });
  }

  // On/off for every site (the KLIPS menu on a Klip button can turn it off too)
  const power = document.getElementById("klips-power");
  const offNote = document.getElementById("off-note");
  if (power) {
    const showPower = (off) => {
      power.checked = !off;
      if (offNote) offNote.hidden = !off;
      document.body.classList.toggle("klips-off", !!off);
    };
    const { klipsOff } = await chrome.storage.local.get("klipsOff");
    showPower(klipsOff);
    power.addEventListener("change", async () => {
      const off = !power.checked;
      await chrome.storage.local.set({ klipsOff: off });
      showPower(off);
    });
  }

  try {
    const versionTag = document.getElementById("brand-version");
    if (versionTag) versionTag.textContent = "v" + chrome.runtime.getManifest().version;
  } catch (_) {}

  // New version? One press: the desktop service swaps the files and the extension reloads itself
  // (background.js, UPDATE_KLIPS). If that isn't possible, the button copies the install line.
  (async () => {
    try {
      const info = await chrome.runtime.sendMessage({ action: "UPDATE_INFO" });
      const { klipsUpdDismissed, klipsUpdate } = await chrome.storage.local.get(["klipsUpdDismissed", "klipsUpdate"]);
      const isRunning = (u) => !!u && u.stage !== "error" && Date.now() - u.t < 15000;
      // closed: quiet for a day, not for good (this is the only place with the button)
      const closed = klipsUpdDismissed && klipsUpdDismissed.v === (info && info.latest) && Date.now() - klipsUpdDismissed.t < 24 * 3600 * 1000;
      if (!info || (closed && !isRunning(klipsUpdate))) return;
      const banner = document.getElementById("update-banner");
      const sub = document.getElementById("upd-sub");
      const btn = document.getElementById("upd-btn");
      const x = document.getElementById("upd-x");
      let copyMode = false;
      document.getElementById("upd-title").textContent = T(info.app ? "updAppTitle" : "updTitle", { v: info.latest });
      sub.textContent = T(info.app ? "updAppSub" : "updSub", { v: info.current });
      const show = (u) => {
        if (!u) return;
        btn.hidden = x.hidden = u.stage !== "error";
        sub.textContent = KLIPS_I18N.updateText(u);
        if (u.stage === "error") {
          copyMode = u.error !== "blocked" && u.error !== "notready";
          btn.textContent = T(copyMode ? "updCopyCmd" : "updBtn");
        }
      };
      if (isRunning(klipsUpdate)) show(klipsUpdate);
      banner.hidden = false;
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "local" && changes.klipsUpdate) show(changes.klipsUpdate.newValue);
      });
      btn.addEventListener("click", async () => {
        if (!copyMode) {
          chrome.runtime.sendMessage({ action: "UPDATE_KLIPS" });
          return;
        }
        const cmd = IS_MAC
          ? "curl -fsSL https://klips.click/install.sh | bash"
          : 'powershell -c "irm https://klips.click/install.ps1 | iex"';
        try { await navigator.clipboard.writeText(cmd); } catch (_) { return; }
        btn.textContent = T("updCopied");
        sub.textContent = T(IS_MAC ? "updStepsMac" : "updStepsWin");
      });
      x.addEventListener("click", async () => {
        banner.hidden = true;
        await chrome.storage.local.set({ klipsUpdDismissed: { v: info.latest, t: Date.now() } });
      });
    } catch (_) {}
  })();

  const pasteKbd = document.getElementById("paste-kbd");
  if (pasteKbd) pasteKbd.textContent = PASTE_KEY;

  document.querySelectorAll(".paste-target-key").forEach(el => {
    el.textContent = PASTE_KEY;
  });

  const urlInput = document.getElementById("video-url-input");
  const pasteBtn = document.getElementById("paste-btn");
  const clearInputBtn = document.getElementById("clear-input-btn");
  const processBtn = document.getElementById("process-btn");

  const inputSection = document.getElementById("input-section");
  const processingSection = document.getElementById("processing-section");
  const readySection = document.getElementById("ready-section");
  const previewVideo = document.getElementById("preview-video");
  const dragZone = document.getElementById("popup-drag-zone");
  const resultTitle = readySection.querySelector(".success-msg strong");
  const resultHint = readySection.querySelector(".success-msg > span");
  const resultIcon = readySection.querySelector(".success-icon");

  const actionDownloadBtn = document.getElementById("action-download-btn");
  const actionFolderBtn = document.getElementById("action-folder-btn");
  const actionRecopyBtn = document.getElementById("action-recopy-btn");
  const actionNewBtn = document.getElementById("action-new-btn");

  const historyList = document.getElementById("history-list");
  const clearHistoryBtn = document.getElementById("clear-history-btn");

  const statusDot = document.getElementById("status-dot");
  const statusText = document.getElementById("status-text");
  const openFolderBtn = document.getElementById("open-folder-btn");
  const openWizardBtn = document.getElementById("open-wizard-btn");

  let currentResolvedData = null;

  const PLATFORMS = {
    // #not-in-store
    shorts: { name: "YouTube", icon: "▶", matches: (u) => u.includes("youtube.com") || u.includes("youtu.be") },
    // #end
    tiktok: { name: "TikTok", icon: "♪", matches: (u) => u.includes("tiktok.com") },
    instagram: { name: "Instagram", icon: "◎", matches: (u) => u.includes("instagram.com") },
    x: { name: "X", icon: "𝕏", matches: (u) => u.includes("twitter.com") || u.includes("x.com") }
  };

  function detectPlatform(url) {
    const u = (url || "").toLowerCase();
    for (const [key, p] of Object.entries(PLATFORMS)) {
      if (p.matches(u)) return { key, ...p };
    }
    return null;
  }

  urlInput.addEventListener("input", (e) => {
    if (clearInputBtn) clearInputBtn.style.display = e.target.value.trim() ? "block" : "none";
  });

  if (clearInputBtn) {
    clearInputBtn.addEventListener("click", () => {
      urlInput.value = "";
      clearInputBtn.style.display = "none";
      urlInput.focus();
    });
  }

  /** Shown when the app and the extension are not at the same version. */
  function showVersions(app) {
    const note = document.getElementById("ver-note");
    const own = chrome.runtime.getManifest().version;
    if (!note) return;
    note.hidden = !/^\d+\.\d+\.\d+$/.test(String(app || "")) || own === app;
    if (note.hidden) return;
    note.textContent = T("verBoth", { ext: own, app });
    const a = own.split(".").map(Number), b = app.split(".").map(Number);
    const i = b.findIndex((n, k) => n !== a[k]);
    if (KLIPS_HELPER.isStore && b[i] > a[i]) {
      note.textContent += " " + T("verWait");
      chrome.runtime.sendMessage({ action: "CHECK_STORE" }).catch(() => {});
    }
  }

  // Health check
  async function checkCompanionStatus() {
    try {
      const data = await chrome.runtime.sendMessage({ action: "HELPER_HEALTH" });
      if (data) {
        document.getElementById("service-status-pill")?.removeAttribute("title");
        showVersions(data.version);
        if (data.active !== false) {
          if (statusText) statusText.textContent = T("ready");
          if (statusDot) {
            statusDot.className = "status-pulse";
            statusDot.style.background = "#10b981";
          }
        } else {
          if (statusText) statusText.textContent = T("paused");
          if (statusDot) {
            statusDot.className = "status-pulse offline";
            statusDot.style.background = "#f59e0b";
          }
        }
        return;
      }
    } catch (_) {}

    // No app: not "off" any more. Videos still paste into web chats (lite mode, drop-bridge.js).
    if (statusText) statusText.textContent = T("webMode");
    let rejected = false;
    try { rejected = await chrome.runtime.sendMessage({ action: "HELPER_REJECTED" }); } catch (_) {}
    document.getElementById("service-status-pill")?.setAttribute("title", T(rejected ? "helperRejected" : "webModeTip"));
    if (statusDot) {
      statusDot.className = "status-pulse";
      statusDot.style.background = "#60a5fa";
    }
  }

  await checkCompanionStatus();

  // Without the app KLIPS works in web chats (lite mode); the app adds desktop apps and every site.
  // A browser can't open Terminal or run a program, so: the command goes to the clipboard, the card
  // says where to paste it, and it turns green by itself as soon as the app answers.
  (async () => {
    const up = async () => { try { return !!(await chrome.runtime.sendMessage({ action: "HELPER_HEALTH" })); } catch (_) { return false; } };
    if (await up()) return;
    const card = document.getElementById("setup-banner");
    const sub = document.getElementById("setup-sub");
    const copy = document.getElementById("setup-copy");
    card.hidden = false;
    copy.addEventListener("click", async () => {
      const cmd = IS_MAC
        ? "curl -fsSL https://klips.click/install.sh | bash"
        : 'powershell -c "irm https://klips.click/install.ps1 | iex"';
      try { await navigator.clipboard.writeText(cmd); } catch (_) {
        sub.textContent = cmd;   // couldn't copy: show it, so it can be selected by hand
        sub.style.userSelect = "all";
        return;
      }
      copy.textContent = T("updCopied");
      sub.textContent = T(IS_MAC ? "setStepsMac" : "setStepsWin");
    });
    document.getElementById("setup-other").addEventListener("click", () => {
      chrome.tabs.create({ url: "https://klips.click/?ref=ext#pricing" });
    });
    const timer = setInterval(async () => {
      if (!(await up())) return;
      clearInterval(timer);
      card.classList.add("ok");
      document.getElementById("setup-title").textContent = T("setReady");
      sub.textContent = T("setReadySub");
      document.querySelector(".setup-actions").hidden = true;
      checkCompanionStatus();
    }, 2000);
  })();

  // Tab auto-detect
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.url) {
      const p = detectPlatform(tab.url);
      if (p && (p.key !== "x" || /\/status\/\d+(?:[/?#]|$)/.test(tab.url))) {
        urlInput.value = tab.url;
        if (clearInputBtn) clearInputBtn.style.display = "block";
      }
      // A site without a KLIPS button (WhatsApp Web, Discord, a forum…): copy what it shows
      if (!p && /^https?:/i.test(tab.url) && !/^https?:\/\/([^/]*\.)?(youtube\.com|youtu\.be)\//i.test(tab.url)) setupPageCopy(tab);
    }
  } catch (_) {}

  async function setupPageCopy(tab) {
    const box = document.getElementById("page-copy");
    const btn = document.getElementById("page-copy-btn");
    if (!box || !btn) return;
    box.hidden = false;
    btn.addEventListener("click", () => {
      // the popup closes first, so the page has the focus again (the clipboard needs it)
      chrome.runtime.sendMessage({ action: "COPY_MEDIA_TAB", tabId: tab.id }).catch(() => {});
      window.close();
    });
    // the shortcut, or a way to set one (browsers don't always give it the suggested keys)
    let shortcut = "";
    try {
      const cmd = (await chrome.commands.getAll()).find((c) => c.name === "copy-media");
      shortcut = (cmd && cmd.shortcut) || "";
    } catch (_) {}
    const kbd = document.getElementById("page-copy-kbd");
    const set = document.getElementById("page-copy-set");
    if (shortcut) {
      kbd.textContent = shortcut;
      kbd.title = T("pShortcutTitle");
      kbd.hidden = false;
    } else if (chrome.commands && chrome.commands.openShortcutSettings) {
      set.hidden = false;   // Firefox
      set.addEventListener("click", () => { chrome.commands.openShortcutSettings(); window.close(); });
    } else if (!/firefox/i.test(navigator.userAgent)) {
      set.hidden = false;   // Chromium: chrome://extensions/shortcuts (Brave, Edge and Opera open their own)
      set.addEventListener("click", () => { chrome.tabs.create({ url: "chrome://extensions/shortcuts" }); window.close(); });
    }
  }

  // Paste shortcut
  pasteBtn.addEventListener("click", async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        urlInput.value = text.trim();
        if (clearInputBtn) clearInputBtn.style.display = "block";
        urlInput.focus();
      }
    } catch (_) {
      urlInput.focus();
    }
  });

  // Format Selector (MP4 vs MP3)
  let selectedFormat = "mp4";
  const formatPills = document.querySelectorAll(".popup-format-pill");
  const processBtnText = document.getElementById("process-btn-text");

  formatPills.forEach(pill => {
    pill.addEventListener("click", () => {
      formatPills.forEach(p => p.classList.remove("active"));
      pill.classList.add("active");
      selectedFormat = pill.getAttribute("data-format") || "mp4";
      if (processBtnText) {
        processBtnText.textContent = (selectedFormat === "mp3") ? T("copyAudio") : T("copyToClipboard");
      }
    });
  });

  // Process Video / Audio
  async function handleProcessVideo() {
    const url = urlInput.value.trim();
    if (!url) {
      urlInput.focus();
      return;
    }

    inputSection.style.display = "none";
    processingSection.style.display = "flex";

    const isMp3 = selectedFormat === "mp3";
    const stateTitle = processingSection.querySelector(".state-title");
    const stateSub = processingSection.querySelector(".state-sub");
    if (stateTitle) stateTitle.textContent = isMp3 ? T("preparingAudio") : T("preparingVideo");
    if (stateSub) stateSub.textContent = isMp3 ? T("convertingMp3") : T("convertingH264");

    chrome.runtime.sendMessage(
      { action: "RESOLVE_VIDEO", url: url, format: selectedFormat },
      (response) => {
        processingSection.style.display = "none";
        checkCompanionStatus();

        if (chrome.runtime.lastError || !response || !response.success) {
          alert((response && response.error) ? KLIPS_I18N.helperMsg(response.error) : T("downloadFailed"));
          inputSection.style.display = "flex";
          return;
        }

        currentResolvedData = response;
        showReadyVideo(response);
        loadHistory();
        chrome.storage.local.get("klipsCopyTotal", (r) => {
          void chrome.runtime.lastError;
          chrome.storage.local.set({ klipsCopyTotal: ((r && r.klipsCopyTotal) || 0) + 1 }, () => {
            void chrome.runtime.lastError;
            maybeShowStarBanner();
          });
        });
      }
    );
  }

  processBtn.addEventListener("click", handleProcessVideo);
  urlInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") handleProcessVideo();
  });

  // Ready State View
  function showReadyVideo(data) {
    readySection.style.display = "flex";
    previewVideo.src = data.videoUrl;
    resultIcon.textContent = data.clipboardCopied ? "✓" : "!";
    resultTitle.textContent = data.clipboardCopied ? T("copied") : T("fileReadyNoClip");
    resultHint.textContent = data.clipboardCopied
      ? T("pasteIn", { key: PASTE_KEY })
      : T("recopyOrDownload");
    // Chrome won't drop a browser-made file onto another site/app, so a click shows the real file
    // selected in Explorer/Finder (drag it from there); dragging still works onto the desktop.
    dragZone.firstElementChild.textContent = data.filePath
      ? T("showFile")
      : T("dragDesktop");
    dragZone.title = T("dragZoneTitle", { key: PASTE_KEY });
    dragZone.onclick = () => {
      if (!data.filePath) return;
      KLIPS_HELPER.fetch(`http://127.0.0.1:48123/open_file?path=${encodeURIComponent(data.filePath)}`).catch(() => {});
    };

    const isAudio = (data.filename && data.filename.endsWith(".mp3")) || data.format === "mp3";
    const mime = isAudio ? "audio/mpeg" : "video/mp4";

    const filename = data.filename || `KLIPS_${data.platform || (isAudio ? "audio" : "video")}_${Date.now()}.${isAudio ? "mp3" : "mp4"}`;
    // Pre-load the clip as a real File so dropping into web apps / other tabs works
    // (DownloadURL alone only works when dropping onto the desktop or a folder).
    let dragFile = null;
    const loadToken = {};
    showReadyVideo.current = loadToken;
    dragZone.classList.add("loading");
    fetch(data.videoUrl)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((blob) => { if (showReadyVideo.current === loadToken) dragFile = new File([blob], filename, { type: mime }); })
      .catch(() => {})
      .finally(() => dragZone.classList.remove("loading"));

    dragZone.ondragstart = (e) => {
      dragZone.classList.add("dragging");
      if (dragFile) e.dataTransfer.items.add(dragFile);
      if (data.videoUrl) e.dataTransfer.setData("application/x-klips-clip", JSON.stringify({ name: filename, url: data.videoUrl, mime }));
      const downloadPayload = `${mime}:${filename}:${data.videoUrl}`;
      e.dataTransfer.setData("DownloadURL", downloadPayload);
      // The link: dropped on the tab bar, the clip opens in a new tab. On chat sites the drop bridge takes the drop first.
      if (data.videoUrl) e.dataTransfer.setData("text/uri-list", data.videoUrl);
      e.dataTransfer.effectAllowed = "copy";
    };

    dragZone.ondragend = () => {
      dragZone.classList.remove("dragging");
    };
  }

  actionDownloadBtn.addEventListener("click", async () => {
    if (!currentResolvedData) return;
    const data = currentResolvedData;
    // already in Downloads/KLIPS ("Keep my clips" or an earlier click): show it, no second copy
    if (Number.isInteger(data.keptId)) {
      chrome.runtime.sendMessage({ action: "SHOW_DOWNLOAD", downloadId: data.keptId }).catch(() => {});
      return;
    }
    const isAudio = (data.filename && data.filename.endsWith(".mp3")) || data.format === "mp3";
    try {
      const res = await chrome.runtime.sendMessage({
        action: "TRIGGER_DOWNLOAD",
        videoUrl: data.videoUrl,
        platform: data.platform,
        format: isAudio ? "mp3" : "mp4",
        filename: data.filename
      });
      if (res && res.success && Number.isInteger(res.downloadId)) data.keptId = res.downloadId;
    } catch (_) {}
  });

  if (actionFolderBtn) {
    actionFolderBtn.addEventListener("click", () => {
      if (currentResolvedData && Number.isInteger(currentResolvedData.keptId)) {
        chrome.runtime.sendMessage({ action: "SHOW_DOWNLOAD", downloadId: currentResolvedData.keptId }).catch(() => {});
      } else if (currentResolvedData && currentResolvedData.filePath) {
        KLIPS_HELPER.fetch(`http://127.0.0.1:48123/open_file?path=${encodeURIComponent(currentResolvedData.filePath)}`).catch(() => {});
      } else {
        KLIPS_HELPER.fetch("http://127.0.0.1:48123/open_folder").catch(() => {});
      }
    });
  }

  if (openFolderBtn) {
    openFolderBtn.addEventListener("click", () => {
      KLIPS_HELPER.fetch("http://127.0.0.1:48123/open_folder").catch(() => {});
    });
  }

  if (openWizardBtn) {
    openWizardBtn.addEventListener("click", () => {
      chrome.runtime.openOptionsPage();
      window.close();
    });
  }

  async function recopyClip(item) {
    if (item.filePath) {
      let response;
      try {
        response = await KLIPS_HELPER.fetch(`http://127.0.0.1:48123/copy?path=${encodeURIComponent(item.filePath)}`);
      } catch (_) {
        throw new Error(IS_MAC
          ? T("helperOffMac2")
          : T("helperOffWin2"));
      }
      if (response.ok && (await response.json()).success) {
        return { ...item, clipboardCopied: true };
      }
      if (response.status !== 404) throw new Error(T("copyFileFailed"));
    }
    if (!item.sourceUrl) throw new Error(T("clipExpired"));

    const result = await chrome.runtime.sendMessage({
      action: "RESOLVE_VIDEO", url: item.sourceUrl, format: item.format, title: item.title,
      startTime: item.startTime, endTime: item.endTime, keep: false
    });
    if (Number.isInteger(item.keptId) && result && !Number.isInteger(result.keptId)) result.keptId = item.keptId;
    if (!result?.clipboardCopied) throw new Error(result?.error || T("copyFileFailed"));
    return result;
  }

  actionRecopyBtn.addEventListener("click", async () => {
    if (!currentResolvedData) return;
    actionRecopyBtn.disabled = true;
    try {
      currentResolvedData = await recopyClip(currentResolvedData);
      showReadyVideo(currentResolvedData);
      loadHistory();
    } catch (error) {
      alert(error.message);
    } finally {
      actionRecopyBtn.disabled = false;
    }
  });

  actionNewBtn.addEventListener("click", () => {
    readySection.style.display = "none";
    inputSection.style.display = "flex";
    previewVideo.pause();
    previewVideo.src = "";
    urlInput.value = "";
    if (clearInputBtn) clearInputBtn.style.display = "none";
    currentResolvedData = null;
  });

  // Recent Clips History (Row-based list)
  async function loadHistory() {
    const { clipHistory = [] } = await chrome.storage.local.get("clipHistory");
    historyList.innerHTML = "";
    const historyLabel = document.querySelector(".history-label");
    if (historyLabel) historyLabel.textContent = clipHistory.length ? `${T("recentClips")} · ${clipHistory.length}` : T("recentClips");

    if (clipHistory.length === 0) {
      historyList.innerHTML = `
        <div class="empty-hint">
          ${T("noClips")}
        </div>
      `;
      return;
    }

    clipHistory.forEach(item => {
      const row = document.createElement("div");
      row.className = "clip-row";

      const pInfo = detectPlatform(item.url || item.sourceUrl || item.platform);
      const icon = pInfo ? pInfo.icon : "⚡";
      const timeAgo = formatTimeAgo(new Date(item.timestamp || Date.now()));

      row.innerHTML = `
        <div class="row-left">
          <span class="row-icon">${icon}</span>
          <div class="row-meta">
            <span class="row-title"></span>
            <span class="row-time">${timeAgo}</span>
          </div>
        </div>
        <div class="row-actions">
          <button type="button" class="row-btn" title="${T("copyToClipboard")}">${T("copy")}</button>
        </div>
      `;

      const title = row.querySelector(".row-title");
      title.textContent = item.title || "Video";
      title.title = title.textContent;

      const copyBtn = row.querySelector(".row-btn");
      // One click puts the clip back on the clipboard right here in the list (no view switch,
      // no alert box): the button itself says what happened.
      async function copyFromHistory(event) {
        event.stopPropagation();
        if (copyBtn.disabled) return;
        copyBtn.disabled = true;
        copyBtn.textContent = "…";
        try {
          currentResolvedData = await recopyClip(item);
          copyBtn.textContent = "✓";
          copyBtn.classList.add("done");
          row.title = T("pasteRowTitle", { key: IS_MAC ? "⌘V" : "Ctrl+V" });
        } catch (error) {
          copyBtn.textContent = T("failed");
          copyBtn.classList.add("failed");
          row.title = error.message;
          const time = row.querySelector(".row-time");
          if (time) time.textContent = error.message;
        } finally {
          setTimeout(() => {
            copyBtn.textContent = T("copy");
            copyBtn.classList.remove("done", "failed");
            copyBtn.disabled = false;
          }, 2200);
        }
      }
      row.addEventListener("click", copyFromHistory);
      copyBtn.addEventListener("click", copyFromHistory);

      historyList.appendChild(row);
    });
  }

  clearHistoryBtn.addEventListener("click", async () => {
    try {
      await KLIPS_HELPER.fetch("http://127.0.0.1:48123/clean");
    } catch (_) {}
    await chrome.storage.local.set({ clipHistory: [] });
    loadHistory();
  });

  function formatTimeAgo(date) {
    const s = Math.floor((new Date() - date) / 1000);
    if (s < 60) return T("justNow");
    const m = Math.floor(s / 60);
    if (m < 60) return T("minAgo", { n: m });
    const h = Math.floor(m / 60);
    return T("hrAgo", { n: h });
  }

  async function maybeShowStarBanner() {
    const banner = document.getElementById("star-banner");
    const btn = document.getElementById("star-btn");
    const x = document.getElementById("star-x");
    if (!banner || !btn || !x) return;
    try {
      const { klipsCopyTotal = 0, clipHistory = [], klipsStarDismissed = false } =
        await chrome.storage.local.get(["klipsCopyTotal", "clipHistory", "klipsStarDismissed"]);
      const total = Math.max(Number(klipsCopyTotal) || 0, Array.isArray(clipHistory) ? clipHistory.length : 0);
      if (klipsStarDismissed || total < 5) { banner.hidden = true; return; }
      banner.hidden = false;
      if (!banner.dataset.bound) {
        banner.dataset.bound = "1";
        btn.addEventListener("click", async () => {
          banner.hidden = true;
          await chrome.storage.local.set({ klipsStarDismissed: true });
          chrome.tabs.create({ url: "https://github.com/Eumennn/Klips" });
        });
        x.addEventListener("click", async () => {
          banner.hidden = true;
          await chrome.storage.local.set({ klipsStarDismissed: true });
        });
      }
    } catch (_) {}
  }

  loadHistory();
  maybeShowStarBanner();
});
