/**
 * KLIPS feedback → PRIVATE GitHub repository (Cloudflare Worker)
 *
 * Feedback used to be filed as issues on the public Eumennn/Klips repo, so anyone could read
 * what users wrote. It now goes to a separate PRIVATE repository, and the worker refuses to
 * post if that repository is not private.
 *
 * Configuration (Cloudflare → Worker → Settings → Variables and Secrets):
 *   FEEDBACK_REPO : "owner/name" of a PRIVATE repo, e.g. "Eumennn/klips-feedback" (wrangler.toml [vars])
 *   GITHUB_TOKEN  : secret — fine-grained PAT with "Issues: Read and write" (+ "Metadata: Read")
 *                   on FEEDBACK_REPO only
 */

const ALLOWED_ORIGINS = new Set([
  "https://klips.click",
  "https://www.klips.click",
  "https://eumennn.github.io",   // the old address, until every page has moved
  "http://localhost:8080",
  "http://127.0.0.1:8080",
]);

const RECENT = new Map(); // ip -> timestamps of recent posts (fallback rate limit)

function corsHeaders(origin) {
  const allowOrigin = ALLOWED_ORIGINS.has(origin) ? origin : "https://klips.click";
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
    headers: { "Content-Type": "application/json", ...corsHeaders(origin) },
  });
}

function gh(env, path, init = {}) {
  return fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      "Authorization": `Bearer ${env.GITHUB_TOKEN}`,
      "Accept": "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "KLIPS-Feedback-Worker",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.headers || {}),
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
    if (!ALLOWED_ORIGINS.has(origin)) {
      return jsonResponse({ ok: false, error: "Forbidden" }, 403, origin);
    }

    // Rate limit per IP: the Origin header is easy to fake from a script, so it alone can't stop
    // someone flooding the feedback repo. Uses the FEEDBACK_LIMITER binding (wrangler.toml) when
    // deployed, plus a small per-isolate fallback.
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    if (env.FEEDBACK_LIMITER) {
      const { success } = await env.FEEDBACK_LIMITER.limit({ key: ip });
      if (!success) return jsonResponse({ ok: false, error: "Too many requests, try again later." }, 429, origin);
    }
    const now = Date.now();
    const hits = (RECENT.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
    if (hits.length >= 5) return jsonResponse({ ok: false, error: "Too many requests, try again later." }, 429, origin);
    hits.push(now);
    RECENT.set(ip, hits);
    if (RECENT.size > 5000) RECENT.clear();

    const repo = String(env.FEEDBACK_REPO || "").trim();
    if (!env.GITHUB_TOKEN || !/^[\w.-]+\/[\w.-]+$/.test(repo)) {
      return jsonResponse({ ok: false, error: "Server not configured" }, 500, origin);
    }

    let payload;
    try {
      payload = await request.json();
    } catch {
      return jsonResponse({ ok: false, error: "Invalid JSON" }, 400, origin);
    }

    const reasons = Array.isArray(payload.reasons)
      ? payload.reasons.slice(0, 6).map((r) => String(r).trim().slice(0, 60)).filter(Boolean)
      : [];
    const note = String(payload.note || "").trim().slice(0, 1500);
    const version = String(payload.version || "unknown").trim().slice(0, 32);
    const platform = String(payload.platform || "Unknown").trim().slice(0, 64);
    const isUninstall = Boolean(payload.isUninstall);

    if (reasons.length === 0 && !note) {
      return jsonResponse({ ok: false, error: "Please select a reason or enter a note." }, 400, origin);
    }

    // Fail safe: never write user feedback into a repository anyone can read.
    const repoRes = await gh(env, `/repos/${repo}`);
    if (!repoRes.ok) {
      return jsonResponse({ ok: false, error: "Feedback storage unavailable" }, 502, origin);
    }
    const repoInfo = await repoRes.json();
    if (repoInfo.private !== true) {
      return jsonResponse({ ok: false, error: "Feedback storage is not private" }, 500, origin);
    }

    const title = `[Feedback] ${reasons.length ? reasons.join(", ") : "User feedback"}`.slice(0, 120);
    const body = [
      isUninstall ? "### Uninstall feedback" : "### Feedback",
      `- **Version:** \`${version}\``,
      `- **Platform:** \`${platform}\``,
      `- **Reasons:** ${reasons.length ? reasons.join(", ") : "_Not specified_"}`,
      "",
      "### Details",
      note || "_No additional comments._",
    ].join("\n");

    const ghRes = await gh(env, `/repos/${repo}/issues`, {
      method: "POST",
      body: JSON.stringify({ title, body, labels: isUninstall ? ["feedback", "uninstall"] : ["feedback"] }),
    });

    if (!ghRes.ok) {
      // Don't leak GitHub API details to the browser
      return jsonResponse({ ok: false, error: "Could not store feedback" }, 502, origin);
    }
    return jsonResponse({ ok: true }, 201, origin);
  },
};
