// Writes docs/stats.json: Chrome Web Store users and rating, GitHub stars.
// Run daily by .github/workflows/stats.yml; the site reads the file (no third-party request from visitors).
import fs from "node:fs";

const STORE_ID = "fdednbmgodbelkbeapeboibkodpmpmid";
const REPO = "Eumennn/Klips";
const OUT = new URL("../docs/stats.json", import.meta.url);

const num = (s) => {
  if (!s) return null;
  const m = String(s).replace(/,/g, "").match(/([\d.]+)\s*([KM])?/i);
  if (!m) return null;
  return Math.round(parseFloat(m[1]) * ({ k: 1e3, m: 1e6 }[(m[2] || "").toLowerCase()] || 1));
};

const old = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {};
const out = { ...old };

try {
  const res = await fetch(`https://chromewebstore.google.com/detail/${STORE_ID}?hl=en`, { headers: { "Accept-Language": "en" } });
  const text = (await res.text()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  // The item's own numbers come first; related items further down have only ratings.
  // The item's header reads "... 1 rating 6 users"; a page with no rating yet has only "6 users"
  const pair = text.match(/\b([\d.,]+[KM]?)\s+ratings?\s+([\d.,]+[KM]?\+?)\s+users?\b/i);
  const users = pair ? [null, pair[2]] : text.match(/\b([\d.,]+[KM]?\+?)\s+users?\b/i);
  const ratings = pair ? [null, pair[1]] : null;
  const rating = text.match(/(\d(?:\.\d)?) out of 5/);
  if (users) out.users = num(users[1]);
  if (ratings) out.ratings = num(ratings[1]);
  if (rating && ratings) out.rating = parseFloat(rating[1]);
} catch (e) { console.warn("store:", e.message); }

try {
  const res = await fetch(`https://api.github.com/repos/${REPO}`, { headers: { "User-Agent": "klips-stats" } });
  const j = await res.json();
  if (typeof j.stargazers_count === "number") out.stars = j.stargazers_count;
} catch (e) { console.warn("github:", e.message); }

const same = ["users", "ratings", "rating", "stars"].every((k) => out[k] === old[k]);
if (same) { console.log("unchanged", out); process.exit(0); }
out.at = new Date().toISOString().slice(0, 10);
fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
console.log("updated", out);
