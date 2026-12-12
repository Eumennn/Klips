// Rebuilds the FAQPage structured data in docs/index.html from the visible FAQ (#faq <details>).
// Search engines and AI answer engines read it; run this after editing the FAQ:
//   node tools/faq_jsonld.mjs
import fs from "node:fs";

const FILE = new URL("../docs/index.html", import.meta.url);
let html = fs.readFileSync(FILE, "utf8");

const start = html.indexOf('<section class="section" id="faq"');
const end = html.indexOf("</section>", start);
if (start < 0 || end < 0) throw new Error("FAQ section not found");
const faq = html.slice(start, end);

const text = (s) => s
  .replace(/<br\s*\/?>/gi, " ")
  .replace(/<\/p>\s*<p>/gi, " ")
  .replace(/<[^>]+>/g, "")
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
  .replace(/\s+/g, " ")
  .trim();

const items = [...faq.matchAll(/<details[^>]*>\s*<summary>([\s\S]*?)<\/summary>\s*<div class="ans">([\s\S]*?)<\/div>\s*<\/details>/g)]
  .map((m) => ({ "@type": "Question", name: text(m[1]), acceptedAnswer: { "@type": "Answer", text: text(m[2]) } }))
  .filter((q) => q.name && q.acceptedAnswer.text);
if (items.length < 5) throw new Error(`only ${items.length} FAQ items found`);

const block = `<script type="application/ld+json" id="faq-ld">\n${JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: items }, null, 1)}\n</script>`;
const re = /<script type="application\/ld\+json" id="faq-ld">[\s\S]*?<\/script>/;
html = re.test(html) ? html.replace(re, () => block) : html.replace("</head>", () => `${block}\n</head>`);
fs.writeFileSync(FILE, html);
console.log(`FAQPage: ${items.length} questions`);
