// The how-to pages: page views and store-button clicks, the same cookieless PostHog setup as the
// home page (no cookies, no session recording, no autocapture). ?notrack turns it off.
(function () {
  var KEY = "phc_AeJU5FK58jd5sKG6G74bKThDb95eGBsSpGPZXnWYLAeD";
  var HOST = "https://eu.i.posthog.com";
  if (!/^phc_[A-Za-z0-9]{20,}$/.test(KEY) || /[?&]notrack/.test(location.search) || navigator.webdriver) return;
  window.posthog = { __SV: 1, _i: [[KEY, {
    api_host: HOST, persistence: "memory", person_profiles: "identified_only",
    autocapture: false, disable_session_recording: true, capture_pageview: true, capture_pageleave: true
  }, "posthog"]] };
  var s = document.createElement("script");
  s.async = true; s.crossOrigin = "anonymous";
  s.src = HOST.replace(".i.posthog.com", "-assets.i.posthog.com") + "/static/array.js";
  document.head.appendChild(s);
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[data-track]");
    var ph = window.posthog;
    if (a && ph && ph.__loaded) ph.capture("guide_cta_clicked", { target: a.getAttribute("data-track"), page: location.pathname });
  });
})();
