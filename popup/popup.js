/**
 * KLIPS — Modern Minimalist Popup Controller
 */

document.addEventListener("DOMContentLoaded", async () => {
  const IS_MAC = navigator.platform.toUpperCase().indexOf("MAC") >= 0 || navigator.userAgent.includes("Mac");
  const PASTE_KEY = IS_MAC ? "⌘V" : "Ctrl+V";

  try {
    const versionTag = document.getElementById("brand-version");
    if (versionTag) versionTag.textContent = "v" + chrome.runtime.getManifest().version;
  } catch (_) {}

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
    shorts: { name: "YouTube", icon: "▶", matches: (u) => u.includes("youtube.com") || u.includes("youtu.be") },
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

  // Health check
  async function checkCompanionStatus() {
    try {
      const data = await chrome.runtime.sendMessage({ action: "HELPER_HEALTH" });
      if (data) {
        document.getElementById("service-status-pill")?.removeAttribute("title");
        if (data.active !== false) {
          if (statusText) statusText.textContent = "Hazır";
          if (statusDot) {
            statusDot.className = "status-pulse";
            statusDot.style.background = "#10b981";
          }
        } else {
          if (statusText) statusText.textContent = "Duraklatıldı";
          if (statusDot) {
            statusDot.className = "status-pulse offline";
            statusDot.style.background = "#f59e0b";
          }
        }
        return;
      }
    } catch (_) {}

    if (statusText) statusText.textContent = "Kapalı";
    document.getElementById("service-status-pill")?.setAttribute(
      "title", IS_MAC
        ? "Masaüstü servisi kapalı: Uygulamalar › KLIPS › KLIPSHelper'ı açın."
        : "Masaüstü servisi kapalı: masaüstündeki KLIPS kısayolunu açın."
    );
    if (statusDot) {
      statusDot.className = "status-pulse offline";
      statusDot.style.background = "#ef4444";
    }
  }

  await checkCompanionStatus();

  // Tab auto-detect
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.url) {
      const p = detectPlatform(tab.url);
      if (p && (p.key !== "x" || /\/status\/\d+(?:[/?#]|$)/.test(tab.url))) {
        urlInput.value = tab.url;
        if (clearInputBtn) clearInputBtn.style.display = "block";
      }
    }
  } catch (_) {}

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
        processBtnText.textContent = (selectedFormat === "mp3") ? "Sesi Panoya Kopyala" : "Panoya Kopyala";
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
    if (stateTitle) stateTitle.textContent = isMp3 ? "Ses Hazırlanıyor..." : "Video Hazırlanıyor...";
    if (stateSub) stateSub.textContent = isMp3 ? "MP3 formatına dönüştürülüp panoya kopyalanıyor" : "H.264 formatına dönüştürülüp panoya kopyalanıyor";

    chrome.runtime.sendMessage(
      { action: "RESOLVE_VIDEO", url: url, format: selectedFormat },
      (response) => {
        processingSection.style.display = "none";
        checkCompanionStatus();

        if (chrome.runtime.lastError || !response || !response.success) {
          alert((response && response.error) ? response.error : "İndirme başarısız oldu. Lütfen bağlantıyı kontrol edin.");
          inputSection.style.display = "flex";
          return;
        }

        currentResolvedData = response;
        showReadyVideo(response);
        loadHistory();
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
    resultTitle.textContent = data.clipboardCopied ? "Panoya kopyalandı" : "Dosya hazır, panoya kopyalanamadı";
    resultHint.textContent = data.clipboardCopied
      ? `Destekleyen uygulamada ${PASTE_KEY} ile yapıştırın.`
      : "Tekrar kopyalayabilir veya dosyayı indirebilirsiniz.";
    // Chrome won't drop a browser-made file onto another site/app, so a click shows the real file
    // selected in Explorer/Finder (drag it from there); dragging still works onto the desktop.
    dragZone.firstElementChild.textContent = data.filePath
      ? "↗ Dosyayı göster — oradan sohbete sürükle"
      : "↗ Masaüstüne sürükle";
    dragZone.title = "Tıkla: dosya seçili halde açılır. Sohbete yapıştırmak için " + PASTE_KEY;
    dragZone.onclick = () => {
      if (!data.filePath) return;
      fetch(`http://127.0.0.1:48123/open_file?path=${encodeURIComponent(data.filePath)}`, { headers: { "X-KLIPS-Client": "1" } }).catch(() => {});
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
      // No text/uri-list or text/plain: chat apps would paste the 127.0.0.1 link instead of the file
      e.dataTransfer.effectAllowed = "copy";
    };

    dragZone.ondragend = () => {
      dragZone.classList.remove("dragging");
    };
  }

  actionDownloadBtn.addEventListener("click", () => {
    if (!currentResolvedData) return;
    const isAudio = (currentResolvedData.filename && currentResolvedData.filename.endsWith(".mp3")) || currentResolvedData.format === "mp3";
    chrome.runtime.sendMessage({
      action: "TRIGGER_DOWNLOAD",
      videoUrl: currentResolvedData.videoUrl,
      platform: currentResolvedData.platform,
      format: isAudio ? "mp3" : "mp4"
    });
  });

  if (actionFolderBtn) {
    actionFolderBtn.addEventListener("click", () => {
      if (currentResolvedData && currentResolvedData.filePath) {
        fetch(`http://127.0.0.1:48123/open_file?path=${encodeURIComponent(currentResolvedData.filePath)}`, { headers: { "X-KLIPS-Client": "1" } }).catch(() => {});
      } else {
        fetch("http://127.0.0.1:48123/open_folder", { headers: { "X-KLIPS-Client": "1" } }).catch(() => {});
      }
    });
  }

  if (openFolderBtn) {
    openFolderBtn.addEventListener("click", () => {
      fetch("http://127.0.0.1:48123/open_folder", { headers: { "X-KLIPS-Client": "1" } }).catch(() => {});
    });
  }

  if (openWizardBtn) {
    openWizardBtn.addEventListener("click", () => {
      fetch("http://127.0.0.1:48123/open_wizard", { headers: { "X-KLIPS-Client": "1" } }).catch(() => {});
    });
  }

  async function recopyClip(item) {
    if (item.filePath) {
      let response;
      try {
        response = await fetch(`http://127.0.0.1:48123/copy?path=${encodeURIComponent(item.filePath)}`, { headers: { "X-KLIPS-Client": "1" } });
      } catch (_) {
        throw new Error(IS_MAC
          ? "KLIPS masaüstü servisi kapalı. Uygulamalar › KLIPS › KLIPSHelper'ı açıp tekrar deneyin."
          : "KLIPS masaüstü servisi kapalı. Masaüstündeki KLIPS kısayolunu açıp tekrar deneyin.");
      }
      if (response.ok && (await response.json()).success) {
        return { ...item, clipboardCopied: true };
      }
      if (response.status !== 404) throw new Error("Dosya panoya kopyalanamadı.");
    }
    if (!item.sourceUrl) throw new Error("Klip süresi dolmuş. Videodan yeniden klip alın.");

    const result = await chrome.runtime.sendMessage({
      action: "RESOLVE_VIDEO", url: item.sourceUrl, format: item.format, title: item.title,
      startTime: item.startTime, endTime: item.endTime
    });
    if (!result?.clipboardCopied) throw new Error(result?.error || "Dosya panoya kopyalanamadı.");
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
    if (historyLabel) historyLabel.textContent = clipHistory.length ? `Son Klipler · ${clipHistory.length}` : "Son Klipler";

    if (clipHistory.length === 0) {
      historyList.innerHTML = `
        <div class="empty-hint">
          Henüz klip yok. Videodaki klip butonuna basarak anında panoya kopyalayabilirsiniz.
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
          <button type="button" class="row-btn" title="Panoya Kopyala">Kopyala</button>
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
          copyBtn.textContent = "✓ Panoda";
          copyBtn.classList.add("done");
          row.title = `Panoda — ${IS_MAC ? "⌘V" : "Ctrl+V"} ile yapıştır`;
        } catch (error) {
          copyBtn.textContent = "Olmadı";
          copyBtn.classList.add("failed");
          row.title = error.message;
          const time = row.querySelector(".row-time");
          if (time) time.textContent = error.message;
        } finally {
          setTimeout(() => {
            copyBtn.textContent = "Kopyala";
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
      await fetch("http://127.0.0.1:48123/clean", { headers: { "X-KLIPS-Client": "1" } });
    } catch (_) {}
    await chrome.storage.local.set({ clipHistory: [] });
    loadHistory();
  });

  function formatTimeAgo(date) {
    const s = Math.floor((new Date() - date) / 1000);
    if (s < 60) return "az önce";
    const m = Math.floor(s / 60);
    if (m < 60) return `${m} dk önce`;
    const h = Math.floor(m / 60);
    return `${h} sa önce`;
  }

  loadHistory();
});
