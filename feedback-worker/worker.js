/**
 * KLIPS Uninstall Feedback -> GitHub Issues Proxy (Cloudflare Worker)
 *
 * Secret required in Cloudflare Worker Settings -> Variables and Secrets:
 *   GITHUB_TOKEN : Fine-grained GitHub PAT with `Issues: Read & Write` on Eumennn/Klips
 */

const REPO_OWNER = "Eumennn";
const REPO_NAME = "Klips";
const ALLOWED_ORIGINS = new Set([
  "https://eumennn.github.io",
  "http://localhost:8080",
  "http://127.0.0.1:8080",
]);

function corsHeaders(origin) {
  const allowOrigin = ALLOWED_ORIGINS.has(origin) ? origin : "https://eumennn.github.io";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
}

function jsonResponse(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders(origin),
    },
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (request.method !== "POST") {
      return jsonResponse({ ok: false, error: "Method not allowed" }, 405, origin);
    }

    if (!env.GITHUB_TOKEN) {
      return jsonResponse({ ok: false, error: "Server not configured" }, 500, origin);
    }

    let payload;
    try {
      payload = await request.json();
    } catch {
      return jsonResponse({ ok: false, error: "Invalid JSON" }, 400, origin);
    }

    const reasons = Array.isArray(payload.reasons)
      ? payload.reasons.map((r) => String(r).trim()).filter(Boolean).slice(0, 6)
      : [];
    const note = String(payload.note || "").trim().slice(0, 1500);
    const version = String(payload.version || "unknown").trim().slice(0, 32);
    const platform = String(payload.platform || "Unknown").trim().slice(0, 64);
    const isUninstall = Boolean(payload.isUninstall);

    if (reasons.length === 0 && !note) {
      return jsonResponse({ ok: false, error: "Please select a reason or enter a note." }, 400, origin);
    }

    const rawTitle = `[Feedback] ${reasons.length ? reasons.join(", ") : "User Feedback"}`;
    const title = rawTitle.slice(0, 120);

    const body = [
      isUninstall ? "### Uninstall Feedback" : "### User Feedback",
      `- **Version:** \`${version}\``,
      `- **Platform:** \`${platform}\``,
      `- **Tags / Reasons:** ${reasons.length ? reasons.join(", ") : "_Not specified_"}`,
      "",
      "### Details",
      note || "_No additional comments._",
    ].join("\n");

    const ghRes = await fetch(`https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/issues`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${env.GITHUB_TOKEN}`,
        "Accept": "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "KLIPS-Feedback-Worker",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({
        title,
        body,
        labels: isUninstall ? ["feedback", "uninstall"] : ["feedback"],
      }),
    });

    if (!ghRes.ok) {
      const errText = await ghRes.text();
      return jsonResponse({ ok: false, error: `GitHub API ${ghRes.status}: ${errText}` }, 502, origin);
    }

    const created = await ghRes.json();
    return jsonResponse({ ok: true, number: created.number }, 201, origin);
  },
};
