/**
 * KLIPS — English / Turkish UI strings.
 *
 * Language, first match wins:
 *   1. the choice in the popup                       (chrome.storage.local "klipsLang")
 *   2. the language picked in the installer          (extension/lang.json → copied into
 *      klipsLang by the background script; a new install choice replaces an older one)
 *   3. the browser's language (Turkish → tr, anything else → en)
 *
 * Loaded before content.js, drop-bridge.js, popup.js and background.js.
 */
(function (g) {
  "use strict";
  if (g.KLIPS_I18N) return;

  // key: [English, Turkish]
  const STR = {
    // buttons on the page
    copyTitle: ["Copy to clipboard", "Panoya Kopyala"],
    copyAria: ["KLIPS — Copy to clipboard", "KLIPS — Panoya kopyala"],
    copyVideoAria: ["KLIPS — Copy the video to your clipboard", "KLIPS — Videoyu panoya kopyala"],
    copyStoryAria: ["KLIPS — Copy the story to your clipboard", "KLIPS — Hikâyeyi panoya kopyala"],
    activeHint: ["KLIPS — Copy the video (paste into WhatsApp / Discord)", "KLIPS — Videoyu panoya kopyala (WhatsApp / Discord)"],
    pausedHintMac: ["KLIPS — Paused (restart the KLIPS service)", "KLIPS — Duraklatıldı (KLIPS servisini yeniden başlatın)"],
    pausedHintWin: ["KLIPS — Paused (click the KLIPS icon in the system tray to turn it on)", "KLIPS — Duraklatıldı (açmak için sistem tepsisindeki KLIPS simgesine tıklayın)"],
    offHint: ["KLIPS — Off (click the icon in the bottom-right corner to turn it on)", "KLIPS — Kapalı (Açmak için sağ alttaki simgeye tıklayın)"],
    copyTikTok: ["KLIPS — Copy this TikTok (paste into WhatsApp / Discord)", "KLIPS — TikTok'u Panoya Kopyala (WhatsApp / Discord)"],
    copyShort: ["KLIPS — Copy this Short (paste into WhatsApp / Discord)", "KLIPS — Shorts'u Panoya Kopyala (WhatsApp / Discord)"],
    copyVideoChat: ["KLIPS — Copy the video (paste into WhatsApp / Discord)", "KLIPS — Videoyu Panoya Kopyala (WhatsApp / Discord)"],
    copyLiveHint: ["KLIPS — Copy the last 30 seconds of the stream", "KLIPS — Canlı yayının son 30 saniyesini panoya kopyala"],
    clipBtn: ["Clip", "Klip Al"],
    clipBtnAria: ["Clip (KLIPS)", "Klip Al (KLIPS)"],
    clipBtnTitle: ["KLIPS — Cut a part of the video and copy it", "KLIPS — Videodan klip kırpıp panoya kopyala"],
    clipLiveBtnTitle: ["KLIPS — Clip the stream and copy it", "KLIPS — Yayından klip al ve panoya kopyala"],
    inlineLabel: ["Klip", "Klip"],
    fileExplorer: ["File Explorer", "Dosya Gezgini"],

    // Clip panel
    panelTitle: ["Clip", "Klip Al"],
    panelLiveTitle: ["Live clip", "Canlı Klip"],
    live: ["LIVE", "CANLI"],
    formatGroup: ["Format", "Format Seçimi"],
    saveMp4: ["Save as video (MP4)", "Video (MP4) olarak kaydet"],
    saveMp3: ["Save sound only (MP3)", "Sadece Ses (MP3) olarak kaydet"],
    quality: ["Video quality", "Video kalitesi"],
    lengthLabel: ["Length:", "Süre:"],
    backFromNow: ["Back from now:", "Şu andan geriye:"],
    close: ["Close", "Kapat"],
    rangeHint: ["Drag the handles to pick the part, drag the middle to move it", "Kolları sürükleyerek aralığı seç, ortadan tutup kaydır"],
    start: ["Start", "Başlangıç"],
    end: ["End", "Bitiş"],
    startTag: ["START", "BAŞLANGIÇ"],
    endTag: ["END", "BİTİŞ"],
    now: ["Now", "Şu An"],
    nowStartTitle: ["Use the video's current time as the start", "Videonun şu anki saniyesini başlangıç yap"],
    nowEndTitle: ["Use the video's current time as the end", "Videonun şu anki saniyesini bitiş yap"],
    copyClip: ["Copy clip", "Klibi Kopyala"],
    copyMp3: ["Copy MP3", "MP3'ü Kopyala"],
    preparingClip: ["Preparing clip…", "Klip Hazırlanıyor..."],
    preparingMp3: ["Preparing MP3…", "MP3 Hazırlanıyor..."],
    clipLength: ["Clip length: <strong>{d}</strong> • {badge}", "Klip Süresi: <strong>{d}</strong> • {badge}"],
    badgeMp4: ["MP4 video", "MP4 Video"],
    badgeMp3: ["MP3 audio", "MP3 Ses"],
    compatVideo: ["Copied to your clipboard for WhatsApp / Discord", "WhatsApp / Discord için panoya kopyalanır"],
    compatAudio: ["Copied as an audio file for WhatsApp / Discord", "WhatsApp / Discord için ses dosyası olarak panoya kopyalanır"],
    compatLive: ["The stream up to the moment you're watching — copied to your clipboard", "Yayının izlediğin anına kadarki kısım — panoya kopyalanır"],
    liveShort: ["Last ~30 s + the next <strong>{d}</strong> are recorded • takes about {d}", "Son ~30 sn + sonraki <strong>{d}</strong> kaydedilir • yaklaşık {d} sürer"],
    liveBack: ["<strong>Back from now:</strong> the last {d} are copied • {badge}", "<strong>Şu andan geriye</strong> son {d} kopyalanır • {badge}"],
    sec: ["{n} s", "{n} sn"],
    min: ["{n} min", "{n} dk"],
    minSec: ["{m} min {s} s", "{m} dk {s} sn"],

    // messages
    tweetNotFound: ["⚠️ Couldn't find the post's link. Open the post and try again.", "⚠️ Tweet bağlantısı tespit edilemedi. Lütfen tweet'i açıp tekrar deneyin."],
    linkedinNotFound: ["⚠️ LinkedIn video not found. Play it for a few seconds and try again.", "⚠️ LinkedIn videosu bulunamadı. Videoyu birkaç saniye oynatıp tekrar deneyin."],
    endAfterStart: ["⚠️ The end has to be after the start.", "⚠️ Bitiş süresi başlangıç süresinden büyük olmalı."],
    pausedMac: ["⏸️ KLIPS is paused. Restart the KLIPS service.", "⏸️ KLIPS duraklatıldı. KLIPS servisini yeniden başlatın."],
    pausedWin: ["⏸️ KLIPS is paused. Click the KLIPS icon in the system tray to turn it on.", "⏸️ KLIPS duraklatıldı. Açmak için sistem tepsisindeki KLIPS simgesine tıklayın."],
    clickToCancel: ["Click again to cancel", "İptal etmek için tekrar tıkla"],
    cancelled: ["Cancelled", "İptal edildi"],
    timeout: ["⚠️ This took too long. Reload the page and try again.", "⚠️ İşlem zaman aşımına uğradı. Sayfayı yenileyip tekrar deneyin."],
    captureFailed: ["Couldn't get the video. Reload the page and try again.", "Video yakalanamadı. Lütfen sayfayı yenileyip tekrar deneyin."],
    extUpdated: ["⚠️ KLIPS was updated. Reload the page and try again.", "⚠️ Eklenti güncellendi. Sayfayı yenileyip tekrar deneyin."],

    // result capsule
    audioReady: ["Audio copied — {key}", "Ses panoda — {key}"],
    videoReady: ["Copied — paste with {key}", "Panoda — {key} ile yapıştır"],
    fileReadyNoClip: ["File ready, couldn't copy it to the clipboard", "Dosya hazır, panoya kopyalanamadı"],
    fileReady: ["File ready", "Dosya hazır"],
    openFolder: ["Open the clips folder ({app})", "Klipler Klasörünü Aç ({app})"],
    folderOpened: ["Folder opened", "Klasör açıldı"],
    folderFailed: ["Couldn't open the folder", "Klasör açılamadı"],
    dragTitle: ["Drag it straight into WhatsApp or Discord!", "WhatsApp veya Discord'a doğrudan sürükleyip bırakın!"],
    dragToWeb: ["Drag to web", "Web'e sürükle"],
    preparing: ["Preparing…", "Hazırlanıyor…"],
    dragHelp: ["Drag: drop it into WhatsApp Web, Discord, Telegram Web and other tabs. In desktop apps (Discord, WhatsApp) press {key} — the video is already on your clipboard. Click: the file opens selected in {app}.",
               "Sürükle: WhatsApp Web, Discord, Telegram Web gibi sekmelere bırak. Masaüstü uygulamalarında (Discord, WhatsApp uygulaması) {key} yap — video zaten panoda. Tıkla: dosya {app}'nde seçili açılır."],
    fileOpened: ["File opened — drag it from there", "Dosya açıldı — oradan sürükle"],
    fileOpenFailed: ["Couldn't open the file — paste with {key}", "Dosya açılamadı — {key} ile yapıştır"],
    desktopUsePaste: ["In desktop apps press {key} instead of dragging — the video is on your clipboard", "Masaüstü uygulamasında sürükleme yerine {key} yap — video panoda"],
    dropped: ["Dropped", "Bırakıldı"],
    chatHint: ["In a chat: press {key}, or click “Drag to web” → drag from the file", "Sohbete: {key} ya da “Web'e sürükle”ye tıkla → dosyadan sürükle"],
    downloadMp3: ["Download MP3", "MP3 İndir"],
    downloadMp4: ["Download MP4", "MP4 İndir"],
    downloading: ["Downloading…", "İndiriliyor…"],

    // drop bridge (chat sites)
    tabReload: ["KLIPS was updated — reload this tab (F5)", "KLIPS güncellendi — bu sekmeyi yenileyin (F5)"],
    openChatFirst: ["KLIPS: open a chat first, then drop the video again.", "KLIPS: önce bir sohbet açın, sonra videoyu tekrar bırakın."],
    dropFailed: ["KLIPS couldn't get the clip ({err}). The video is on your clipboard — press {key} in the message box.", "KLIPS klibi alamadı ({err}). Video panoda — mesaj kutusunda {key} yapın."],
    dropMaybe: ["KLIPS: video dropped. If it doesn't show up, press {key} in the message box.", "KLIPS: video bırakıldı. Sohbette görünmüyorsa mesaj kutusunda {key} yapın."],
    dropAdded: ["KLIPS: video added — press Send.", "KLIPS: video eklendi — Gönder’e basın."],
    dropRefused: ["This site didn't accept the drop. The video is on your clipboard — press {key} in the message box.", "Bu site bırakmayı kabul etmedi. Video panoda — mesaj kutusunda {key} yapın."],

    // background
    helperOfflineMac: ["The KLIPS desktop service isn't running. Open KLIPSHelper in Applications › KLIPS (or run the installer again) and try again.", "KLIPS masaüstü servisi çalışmıyor. Uygulamalar › KLIPS klasöründeki KLIPSHelper'ı açın (veya kurulumu yeniden çalıştırın) ve tekrar deneyin."],
    helperOfflineWin: ["The KLIPS desktop service isn't running. Open the KLIPS shortcut on your desktop (or run the installer again) and try again.", "KLIPS masaüstü servisi çalışmıyor. Masaüstündeki KLIPS kısayolunu açın (veya kurulumu yeniden çalıştırın) ve tekrar deneyin."],
    xOpenPost: ["Open the post with the video on X, or paste the post's link.", "X'te videonun bulunduğu gönderiyi açın veya gönderi bağlantısını yapıştırın."],
    mp3Failed: ["MP3 conversion failed. Update and restart the KLIPS desktop service.", "MP3 ses dönüştürme başarısız oldu. Lütfen KLIPS masaüstü servisini güncelleyip yeniden başlatın."],
    tooLong: ["The video took too long and couldn't be copied. Try a shorter one.", "Video çok uzun sürdü ve kopyalanamadı. Daha kısa bir video deneyin."],
    notCopied: ["This video couldn't be copied. Play it, reload the page, then try again.", "Bu video kopyalanamadı. Videoyu oynatıp sayfayı yenileyin, sonra tekrar deneyin."],
    streamFailed: ["Couldn't get the video stream. Reload the page and try again.", "Video akışı yakalanamadı. Lütfen sayfayı yenileyip tekrar deneyin."],
    unknownResult: ["Unknown result.", "Bilinmeyen sonuç."],
    genericError: ["Something went wrong.", "İşlem sırasında hata oluştu."],

    // popup
    statusTitle: ["Desktop service status", "Masaüstü Servis Durumu"],
    ready: ["Ready", "Hazır"],
    paused: ["Paused", "Duraklatıldı"],
    off: ["Off", "Kapalı"],
    serviceOffMac: ["Desktop service is off: open Applications › KLIPS › KLIPSHelper.", "Masaüstü servisi kapalı: Uygulamalar › KLIPS › KLIPSHelper'ı açın."],
    serviceOffWin: ["Desktop service is off: open the KLIPS shortcut on your desktop.", "Masaüstü servisi kapalı: masaüstündeki KLIPS kısayolunu açın."],
    pastePlaceholder: ["Paste a video or audio link…", "Video veya ses bağlantısı yapıştırın..."],
    pasteFromClipboard: ["Paste from clipboard", "Panodan Yapıştır"],
    copyToClipboard: ["Copy to clipboard", "Panoya Kopyala"],
    copyAudio: ["Copy audio to clipboard", "Sesi Panoya Kopyala"],
    preparingVideo: ["Preparing video…", "Video Hazırlanıyor..."],
    preparingAudio: ["Preparing audio…", "Ses Hazırlanıyor..."],
    convertingMp3: ["Converting to MP3 and copying to your clipboard", "MP3 formatına dönüştürülüp panoya kopyalanıyor"],
    convertingH264: ["Converting to H.264 and copying to your clipboard", "H.264 formatına dönüştürülüp panoya kopyalanıyor"],
    downloadFailed: ["Download failed. Check the link.", "İndirme başarısız oldu. Lütfen bağlantıyı kontrol edin."],
    copied: ["Copied to clipboard", "Panoya kopyalandı"],
    copiedBang: ["Copied!", "Panoya Kopyalandı!"],
    pasteIn: ["Paste with {key} in any app that supports it.", "Destekleyen uygulamada {key} ile yapıştırın."],
    recopyOrDownload: ["You can copy it again or download the file.", "Tekrar kopyalayabilir veya dosyayı indirebilirsiniz."],
    showFile: ["↗ Show file — drag it from there into a chat", "↗ Dosyayı göster — oradan sohbete sürükle"],
    dragDesktop: ["↗ Drag to desktop", "↗ Masaüstüne sürükle"],
    dragZoneTitle: ["Click: the file opens selected. To paste into a chat press {key}", "Tıkla: dosya seçili halde açılır. Sohbete yapıştırmak için {key}"],
    helperOffMac2: ["The KLIPS desktop service is off. Open Applications › KLIPS › KLIPSHelper and try again.", "KLIPS masaüstü servisi kapalı. Uygulamalar › KLIPS › KLIPSHelper'ı açıp tekrar deneyin."],
    helperOffWin2: ["The KLIPS desktop service is off. Open the KLIPS shortcut on your desktop and try again.", "KLIPS masaüstü servisi kapalı. Masaüstündeki KLIPS kısayolunu açıp tekrar deneyin."],
    copyFileFailed: ["Couldn't copy the file to the clipboard.", "Dosya panoya kopyalanamadı."],
    clipExpired: ["This clip has expired. Clip the video again.", "Klip süresi dolmuş. Videodan yeniden klip alın."],
    noClips: ["No clips yet. Press the clip button on a video to copy it instantly.", "Henüz klip yok. Videodaki klip butonuna basarak anında panoya kopyalayabilirsiniz."],
    copy: ["Copy", "Kopyala"],
    failed: ["Failed", "Olmadı"],
    pasteRowTitle: ["Copied — paste with {key}", "Panoda — {key} ile yapıştır"],
    justNow: ["just now", "az önce"],
    minAgo: ["{n} min ago", "{n} dk önce"],
    hrAgo: ["{n} h ago", "{n} sa önce"],
    pasteInto: ["Press {key} in Discord or WhatsApp", "Discord veya WhatsApp'a {key} yapın"],
    dragSurfaceTitle: ["Drag & drop", "Sürükle & Bırak"],
    dragSurface: ["↗ Drag into a web chat · in apps press {key}", "↗ Web sohbetine sürükle · uygulamalarda {key}"],
    folder: ["Folder", "Klasör"],
    download: ["Download", "İndir"],
    footerFree: ["Open source & unlimited", "Açık Kaynak & Limitsiz"],
    language: ["Language", "Dil"],
    checking: ["Checking…", "Kontrol…"],
    clear: ["Clear", "Temizle"],
    newClip: ["+ New", "+ Yeni"],
    recentClips: ["Recent clips", "Son Klipler"],
    settings: ["Settings", "Ayarlar"],
    formatAria: ["Format", "Format Seçimi"],
    mp4Label: ["MP4 Video", "MP4 Video"],
    mp3Label: ["MP3 Audio", "MP3 Ses"],
    mp4Title: ["Save as video (MP4)", "Video (MP4) olarak kaydet"],
    mp3Title: ["Save audio only (MP3)", "Sadece Ses (MP3) olarak kaydet"],
  };

  // The desktop helper answers in Turkish; show its known messages in English when needed
  const HELPER_EN = {
    "Twitch şu an reklam gösteriyor — reklam bitince tekrar dene": "Twitch is showing an ad right now — try again when it ends",
    "Canlı yayından klip alınamadı. Yayın açık mı? Biraz sonra tekrar deneyin.": "Couldn't clip the stream. Is it live? Try again in a moment.",
    "Tweet veya video bağlantısı tespit edilemedi. Lütfen tweet'i açıp tekrar deneyin.": "Couldn't find the post or video link. Open the post and try again.",
    "KLIPS şu anda Sistem Tepsisinden kapatıldı (duraklatıldı). Açmak için sağ alttaki simgeye bir kez tıklayın.": "KLIPS is paused from the system tray. Click its icon in the bottom-right corner to turn it on.",
    "İptal edildi": "Cancelled",
    "Video veya ses indirilemedi.": "Couldn't download the video or audio.",
  };

  const pick = (l) => (String(l || "").toLowerCase().startsWith("tr") ? "tr" : "en");
  let lang = pick((g.navigator && (g.navigator.language || "")) || "en");
  const subs = [];

  function t(key, vars) {
    const e = STR[key];
    let s = e ? e[lang === "tr" ? 1 : 0] : key;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
    return s;
  }
  function setLang(l) {
    l = pick(l);
    if (l === lang) return;
    lang = l;
    subs.forEach((f) => { try { f(lang); } catch (_) {} });
  }
  function helperMsg(s) {
    if (lang === "tr" || !s) return s;
    const k = String(s).replace(/^⚠️\s*/, "");
    return HELPER_EN[k] ? (s.startsWith("⚠️") ? "⚠️ " : "") + HELPER_EN[k] : s;
  }

  const ready = new Promise((resolve) => {
    try {
      chrome.storage.local.get("klipsLang", (r) => {
        void (chrome.runtime && chrome.runtime.lastError);
        if (r && r.klipsLang) setLang(r.klipsLang);
        resolve(lang);
      });
      chrome.storage.onChanged.addListener((ch, area) => {
        if (area === "local" && ch.klipsLang && ch.klipsLang.newValue) setLang(ch.klipsLang.newValue);
      });
    } catch (_) { resolve(lang); }
  });

  g.KLIPS_I18N = {
    t, setLang, helperMsg, ready,
    get lang() { return lang; },
    onChange(f) { subs.push(f); },
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
