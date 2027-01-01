// The app-needed messages and the Install button exist in every language.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function load() {
  const context = { console, navigator: { language: "en-US" } };
  context.window = context;
  context.self = context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../content/i18n.js"), "utf8"), context);
  return context.KLIPS_I18N;
}

test("app-needed messages and the Install button in all six languages", () => {
  const i18n = load();
  for (const lang of i18n.languages) {
    i18n.setLang(lang);
    for (const key of ["liteNeedsApp", "liteNeedsAppTikTok", "installApp", "pausedHintWin", "rateAsk", "rateBtn", "starAsk", "starBtn"]) {
      const text = i18n.t(key);
      assert.ok(text && text !== key, `${lang}: ${key} is missing`);
    }
    assert.ok(i18n.t("installApp").length <= 14, `${lang}: button text too long`);
    assert.doesNotMatch(i18n.t("liteNeedsApp"), /window|ventana|finestra|fenêtre|Fenster|pencere/i, `${lang}: still points at a window`);
  }
});
