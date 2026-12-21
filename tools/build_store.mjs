// Chrome Web Store copy of the extension: node tools/build_store.mjs <out folder>
// Same code, without YouTube (the store does not allow downloading from it), without the
// third-party look-up services, and with access to the listed sites only.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const root = path.resolve(import.meta.dirname, "..");
const out = path.resolve(process.argv[2] || "dist/store");
fs.rmSync(out, { recursive: true, force: true });
for (const dir of ["background", "content", "popup", "icons"]) fs.cpSync(path.join(root, dir), path.join(out, dir), { recursive: true });
fs.rmSync(path.join(out, "icons", "icon.ico"), { force: true });

for (const file of ["background/background.js", "content/content.js", "content/helper-auth.js", "popup/popup.js"]) {
  const p = path.join(out, file);
  let code = fs.readFileSync(p, "utf8").replaceAll("\r\n", "\n");
  code = code.replace(/^[ \t]*\/\/ #not-in-store\n[\s\S]*?^[ \t]*\/\/ #end\n/gm, "").replace("const IS_STORE = false;", "const IS_STORE = true;");
  assert.ok(!/#not-in-store|#end\b/.test(code), `${file}: unmatched marker`);
  code = code.replace(/^\s*"\*:\/\/(\*\.)?youtube\.com\/\*",\n/gm, "");
  fs.writeFileSync(p, code);
}
assert.match(fs.readFileSync(path.join(out, "content/helper-auth.js"), "utf8"), /IS_STORE = true/);
assert.match(fs.readFileSync(path.join(out, "content/content.js"), "utf8"), /IS_STORE = true/);

const m = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
const youtube = (u) => /youtube|googlevideo/.test(u);
delete m.browser_specific_settings;
delete m.background.scripts;
m.description = "Copy videos, not links. One button on TikTok, Instagram, X, Reddit and more puts the video or photo on your clipboard.";
// activeTab stays: "Copy this image / video" in the right-click menu works on the page that was
// clicked, and only then (no install warning, no access to other sites)
for (const c of m.content_scripts) c.matches = c.matches.filter((u) => !youtube(u));
m.host_permissions = [...new Set([
  ...m.content_scripts.flatMap((c) => c.matches),
  ...m.host_permissions.filter((u) => !youtube(u) && !/^https:\/\/\*\/|localhost/.test(u)),
  // the video and picture servers of those sites
  ...["tiktokcdn-eu.com", "tiktokv.us", "ibytedtos.com", "licdn.com", "redd.it"].map((h) => `*://*.${h}/*`),
])];
assert.ok(m.description.length <= 132);
fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(m, null, 2) + "\n");
console.log(`${out}: KLIPS ${m.version}, ${m.host_permissions.length} site patterns`);