/**
 * KLIPS — settings page (opened from the popup's Settings link / the browser's extension options)
 */
document.addEventListener("DOMContentLoaded", async () => {
  const HELPER = "http://127.0.0.1:48123";
  const IS_MAC = navigator.platform.toUpperCase().includes("MAC") || navigator.userAgent.includes("Mac");
  const T = (k, v) => KLIPS_I18N.t(k, v);
  const $ = (id) => document.getElementById(id);
  const helperGet = (path) => KLIPS_HELPER.fetch(HELPER + path, { signal: AbortSignal.timeout(4000) });

  await KLIPS_I18N.ready;

  function applyI18n() {
    document.documentElement.lang = KLIPS_I18N.lang;
    document.title = T("sTitle");
    document.querySelectorAll("[data-i18n]").forEach(el => { el.textContent = T(el.dataset.i18n); });
    document.querySelectorAll("[data-i18n-aria]").forEach(el => { el.setAttribute("aria-label", T(el.dataset.i18nAria)); });
  }

  try { $("ext-version").textContent = "v" + chrome.runtime.getManifest().version; } catch (_) {}

  // Language
  const select = $("lang-select");
  for (const code of KLIPS_I18N.languages) {
    const opt = document.createElement("option");
    opt.value = code;
    opt.textContent = KLIPS_I18N.languageNames[code];
    select.appendChild(opt);
  }
  select.value = KLIPS_I18N.lang;
  let savedTimer = null;
  select.addEventListener("change", async () => {
    await chrome.storage.local.set({ klipsLang: select.value });
    KLIPS_I18N.setLang(select.value);   // storage.onChanged does this too; set now so the page updates at once
    // Tell the desktop service right away (its tray menu follows the extension's language)
    chrome.runtime.sendMessage({ action: "HELPER_HEALTH" }).catch(() => {});
    $("lang-saved").hidden = false;
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => { $("lang-saved").hidden = true; }, 1600);
  });
  KLIPS_I18N.onChange(() => { applyI18n(); refreshService(); });

  // Default quality for every Klip (the YouTube panel keeps its own pick)
  const quality = $("quality-select");
  try {
    const { klipsDefaultQuality } = await chrome.storage.local.get("klipsDefaultQuality");
    quality.value = String([360, 480, 720, 1080].includes(klipsDefaultQuality) ? klipsDefaultQuality : 0);
  } catch (_) {}
  let qualityTimer = null;
  quality.addEventListener("change", async () => {
    await chrome.storage.local.set({ klipsDefaultQuality: Number(quality.value) });
    $("quality-saved").hidden = false;
    clearTimeout(qualityTimer);
    qualityTimer = setTimeout(() => { $("quality-saved").hidden = true; }, 1600);
  });

  // Keep my clips: a copy of every clip in Downloads/KLIPS (the background saves it)
  const keep = $("keep-select");
  try {
    const { klipsKeep } = await chrome.storage.local.get("klipsKeep");
    keep.value = klipsKeep === true ? "on" : "off";
  } catch (_) {}
  let keepTimer = null;
  keep.addEventListener("change", async () => {
    await chrome.storage.local.set({ klipsKeep: keep.value === "on" });
    $("keep-saved").hidden = false;
    clearTimeout(keepTimer);
    keepTimer = setTimeout(() => { $("keep-saved").hidden = true; }, 1600);
  });

  // Anonymous usage stats (Firefox copies send none: no switch there)
  const stats = $("stats-select");
  if (/^moz-extension:/.test(location.href)) $("stats-card").hidden = true;
  try {
    const { klipsStats } = await chrome.storage.local.get("klipsStats");
    stats.value = klipsStats === false ? "off" : "on";
  } catch (_) {}
  let statsTimer = null;
  stats.addEventListener("change", async () => {
    await chrome.storage.local.set({ klipsStats: stats.value === "on" });
    $("stats-saved").hidden = false;
    clearTimeout(statsTimer);
    statsTimer = setTimeout(() => { $("stats-saved").hidden = true; }, 1600);
  });

  // Desktop service
  async function refreshService() {
    const pill = $("service-pill");
    let data = null;
    try { data = await chrome.runtime.sendMessage({ action: "HELPER_HEALTH" }); } catch (_) {}
    pill.classList.remove("ok", "paused", "off");
    const running = data && (data.active !== undefined || data.status);
    if (!running) {
      pill.classList.add("off");
      $("service-state").textContent = T("off");
      $("service-details").textContent = T(IS_MAC ? "serviceOffMac" : "serviceOffWin");
    } else {
      const paused = data.active === false || data.status === "paused";
      pill.classList.add(paused ? "paused" : "ok");
      $("service-state").textContent = T(paused ? "paused" : "ready");
      const parts = [];
      if (data.version) parts.push(T("sVersion", { v: data.version }));
      if (data.yt_dlp) parts.push("yt-dlp " + data.yt_dlp);
      if (data.has_ffmpeg) parts.push("FFmpeg");
      $("service-details").textContent = parts.join(" · ");
    }
    ["open-setup", "open-folder", "clean-now"].forEach(id => { $(id).disabled = !running; });
  }

  $("open-setup").addEventListener("click", () => { helperGet("/open_wizard").catch(() => {}); });
  $("open-folder").addEventListener("click", () => { helperGet("/open_folder").catch(() => {}); });
  $("clean-now").addEventListener("click", async () => {
    const btn = $("clean-now");
    try {
      await helperGet("/clean");
      await chrome.storage.local.set({ clipHistory: [] });
      btn.textContent = T("sDeleted");
      setTimeout(() => { btn.textContent = T("sDeleteNow"); }, 1600);
    } catch (_) {}
  });

  applyI18n();
  refreshService();
});
