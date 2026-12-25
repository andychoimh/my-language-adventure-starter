// Pages advanced-mode worker for a family's My Language Adventure site:
// serves the progress API under /api/* (same origin as the book) and hands every other
// request to the static book assets.
// Before deploying, replace the placeholder origin below (your-family-adventure.pages.dev)
// with your own Cloudflare Pages address, and add preview hosts if you use them.
// POST /events is accepted from the storybook origins only (write-only, validated, size-limited).
// It requires an allowlisted Origin header. choiceId / tomorrowPick are checked against the known
// chapter choice ids: an unknown but well-formed id is still stored (the child's progress is never
// dropped). An unknown well-formed tomorrowPick is never forwarded to the completion webhook.
// An unknown well-formed choiceId alone does not suppress the webhook, because the webhook
// payload carries tomorrowPick, not choiceId. Malformed ids are refused.
// GET /summary, GET /events and DELETE /events/test need Authorization: Bearer <READ_TOKEN>.
// GET /reader-state is a public, privacy-minimal read-back of completed chapter ids and picks only.
// POST /reset records a parent chapter_reset (parent PIN required). A chapter counts as completed only
// when its newest completion is newer than its newest chapter_reset, so the audit trail stays intact.

const CANONICAL_ORIGIN = "https://your-family-adventure.pages.dev";
const SITE_ORIGINS = new Set([CANONICAL_ORIGIN]);
// Reader ids are short lowercase slugs, so any family reader id works without editing this list.
const READER_ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;
const READERS = { has: (reader) => typeof reader === "string" && READER_ID_PATTERN.test(reader) };
const DEMO_READERS = ["lammy", "piggy"];
function readerNames(rows, includeTest, key = "reader") {
  const names = [...DEMO_READERS];
  for (const r of rows) {
    const id = r[key];
    if (typeof id === "string" && READER_ID_PATTERN.test(id) && id !== "test" && !names.includes(id)) names.push(id);
  }
  if (includeTest) names.push("test");
  return names;
}
const EVENT_TYPES = new Set(["chapter_started", "chapter_completed", "manual_sync"]);
const MAX_BODY = 8 * 1024;
const MAX_PER_DEVICE_PER_HOUR = 120;
const MAX_GLOBAL_PER_HOUR = 2000;
const RESET_READERS = { has: (reader) => READERS.has(reader) && reader !== "test" };
const MAX_RESETS_PER_HOUR = 30;
const MAX_FAILED_PINS_PER_HOUR = 10;
// The Parent PIN lives in the PARENT_PIN secret on the Pages project, unless a parent changed it in Parent Settings
// (then a salted hash in the parent_settings D1 table wins). With neither, PIN checks fail closed.

// Known choice ids from the chapter catalog (src/data/chapters). tomorrowPick must be a
// Tomorrow direction id and choiceId a mid-chapter branch id, so arbitrary untrusted text can
// never be stored or forwarded to the completion webhook or parent emails. Unknown but well-formed
// ids are stored (never dropped). Only an unknown tomorrowPick keeps the completion off the webhook.
// scripts/check-pick-allowlists.ts fails the build (npm run build) and npm test if these lists
// drift from the chapter files.
export const KNOWN_TOMORROW_PICKS = new Set([
  "clock-keeper", "talking-map",
  "underground-key", "watcher-footprints",
  "garden-arrow", "torn-corner",
  "who-tore-map", "owl-message",
  "cave-glow", "big-dino",
  "touch-pearl", "big-dino-guide",
  "sky-nest", "crystal-lake",
]);
export const KNOWN_BRANCH_CHOICES = new Set([
  "archive", "roof",
  "gears", "bells",
  "bridge", "door", "truth",
  "beach", "forest",
  "fruit", "shadow",
]);
// Shape of every real pick id in the chapter catalog (lowercase slug, at most 64 chars).
export const PICK_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;

const CSP = [
  "default-src 'self'",
  "script-src 'self' https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob:",
  "media-src 'self' blob: data:",
  "connect-src 'self' https://cloudflareinsights.com https://static.cloudflareinsights.com",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
  "Content-Security-Policy": CSP,
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Robots-Tag": "noindex, nofollow",
};

function withSecurityHeaders(response, extra = {}) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
  for (const [k, v] of Object.entries(extra)) headers.set(k, v);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// The address this worker is serving, so a family site on its own Pages address works
// without editing the placeholder origin above.
let selfOrigin = null;

// localhost origins are accepted only when the dev flag ALLOW_LOCALHOST_CORS=1 is set (never in production).
let allowLocalhostCors = false;

function allowedOrigin(origin) {
  if (!origin) return null;
  if (selfOrigin && origin === selfOrigin) return origin;
  if (SITE_ORIGINS.has(origin)) return origin;
  if (/^https:\/\/[a-z0-9-]+\.your-family-adventure\.pages\.dev$/.test(origin)) return origin;
  if (allowLocalhostCors && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return null;
}

function corsHeaders(request) {
  const origin = allowedOrigin(request.headers.get("Origin"));
  const h = {
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  if (origin) h["Access-Control-Allow-Origin"] = origin;
  return h;
}

function json(request, status, body) {
  return withSecurityHeaders(new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...corsHeaders(request) },
  }));
}

// Constant-time comparison: both sides are hashed first so lengths always match.
async function authorized(request, env) {
  const header = request.headers.get("Authorization") || "";
  const m = header.match(/^Bearer\s+(.+)$/i);
  if (!m || !env.READ_TOKEN) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(m[1].trim())),
    crypto.subtle.digest("SHA-256", enc.encode(env.READ_TOKEN)),
  ]);
  if (typeof crypto.subtle.timingSafeEqual === "function") {
    return crypto.subtle.timingSafeEqual(a, b);
  }
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

// Read the body with a hard byte cap, so an oversized or chunked body is never fully buffered.
async function readBodyCapped(request, max) {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      try { await reader.cancel(); } catch { /* ignore */ }
      return null;
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { buf.set(c, off); off += c.byteLength; }
  return new TextDecoder().decode(buf);
}

function str(v, max) {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  if (!t) return null;
  return t.length > max ? t.slice(0, max) : t;
}

function isoOrNull(v) {
  if (typeof v !== "string") return null;
  const t = Date.parse(v);
  if (Number.isNaN(t)) return null;
  // Clamp absurd client clocks to now.
  const now = Date.now();
  if (t > now + 24 * 3600 * 1000 || t < Date.UTC(2020, 0, 1)) return new Date(now).toISOString();
  return new Date(t).toISOString();
}

function rowToEvent(r) {
  let stumble = [];
  try { stumble = r.stumble_words ? JSON.parse(r.stumble_words) : []; } catch { stumble = []; }
  return {
    id: r.id,
    reader: r.reader,
    chapterId: r.chapter_id,
    eventType: r.event_type,
    choiceId: r.choice_id,
    reasonText: r.reason_text,
    stumbleWords: stumble,
    recallPassed: r.recall_passed === null ? null : Boolean(r.recall_passed),
    tomorrowPick: r.tomorrow_pick,
    diligenceNote: r.diligence_note,
    deviceId: r.device_id,
    occurredAt: r.occurred_at,
    receivedAt: r.received_at,
  };
}


// Instant post-choice generation trigger.
// When a chapter_completed event carries a tomorrowPick, send one signed webhook to the
// chapter-generation routine. Each (reader, chapterId, tomorrowPick) is sent at most once,
// tracked in webhook_deliveries, so offline sync retries never cause duplicate wakes.
// The webhook runs in ctx.waitUntil and never blocks or fails the kid's /api/events response.

// Fresh family database: create the progress table if it does not exist yet. Any reader id is allowed.
const EVENTS_TABLE_SQL = "CREATE TABLE IF NOT EXISTS reading_events (id TEXT PRIMARY KEY, reader TEXT NOT NULL, chapter_id TEXT NOT NULL, event_type TEXT NOT NULL CHECK (event_type IN ('chapter_started','chapter_completed','manual_sync','chapter_reset','reset_denied')), choice_id TEXT, reason_text TEXT, stumble_words TEXT, recall_passed INTEGER, tomorrow_pick TEXT, diligence_note TEXT, device_id TEXT, occurred_at TEXT NOT NULL, received_at TEXT NOT NULL)";
const EVENTS_INDEX_SQL = ["CREATE INDEX IF NOT EXISTS idx_events_reader_time ON reading_events (reader, received_at)", "CREATE INDEX IF NOT EXISTS idx_events_received ON reading_events (received_at)"];
let eventsTableReady = false;
async function ensureEventsTable(env) {
  if (eventsTableReady || !env || !env.DB) return;
  try {
    await env.DB.prepare(EVENTS_TABLE_SQL).run();
    for (const q of EVENTS_INDEX_SQL) await env.DB.prepare(q).run();
    eventsTableReady = true;
  } catch { /* table may already exist with another shape; queries report their own errors */ }
}

const WEBHOOK_TABLE_SQL = "CREATE TABLE IF NOT EXISTS webhook_deliveries (reader TEXT NOT NULL, chapter_id TEXT NOT NULL, tomorrow_pick TEXT NOT NULL, claimed_at TEXT NOT NULL, delivered_at TEXT, attempts INTEGER NOT NULL DEFAULT 0, last_status INTEGER, PRIMARY KEY (reader, chapter_id, tomorrow_pick))";
const WEBHOOK_ERROR_COLUMN_SQL = "ALTER TABLE webhook_deliveries ADD COLUMN last_error TEXT";
const WEBHOOK_READERS = { has: (reader) => READERS.has(reader) && reader !== "test" };
const WEBHOOK_TIMEOUT_MS = 10000;

function toHex(buffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmacSha256Hex(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return toHex(sig);
}

// Stripe-style signature: t=<unix_seconds>,v1=<hex HMAC-SHA256 of "<t>.<rawBody>">
export async function buildSignatureHeader(secret, unixSeconds, rawBody) {
  const v1 = await hmacSha256Hex(secret, `${unixSeconds}.${rawBody}`);
  return `t=${unixSeconds},v1=${v1}`;
}

// GitHub-style signature used by the routine webhook gateway: sha256=<hex HMAC-SHA256 of the raw body>
export async function buildHubSignatureHeader(secret, rawBody) {
  const hex = await hmacSha256Hex(secret, rawBody);
  return `sha256=${hex}`;
}

// Headers for the chapter-generation routine webhook. The gateway needs the Bearer key to pass
// its auth gate and X-Hub-Signature-256 to prove the body was not tampered with. The Stripe-style
// X-Storybook-Signature stays for receivers that verify it.
export async function buildWebhookHeaders(secret, unixSeconds, rawBody) {
  return {
    "Content-Type": "application/json",
    "Authorization": `Bearer ${secret}`,
    "X-Hub-Signature-256": await buildHubSignatureHeader(secret, rawBody),
    "X-Storybook-Signature": await buildSignatureHeader(secret, unixSeconds, rawBody),
  };
}

export const CADENCE_DAYS = {
  twice_weekly: ["wed", "sun"],
  weekly: ["sun"],
  paused: [],
};

const CADENCE_LABELS = {
  twice_weekly: "Twice a week (Wed and Sun at 9:00 PM SGT)",
  weekly: "Once a week (Sun at 9:00 PM SGT)",
  paused: "Parent reading notes paused",
};

const DIGEST_PREF_TABLE_SQL =
  "CREATE TABLE IF NOT EXISTS parent_digest_preferences (" +
  "family_id TEXT PRIMARY KEY DEFAULT 'default', " +
  "cadence TEXT NOT NULL CHECK (cadence IN ('twice_weekly', 'weekly', 'paused')) DEFAULT 'twice_weekly', " +
  "days_json TEXT NOT NULL DEFAULT '[\"wed\",\"sun\"]', " +
  "local_time TEXT NOT NULL DEFAULT '21:00', " +
  "timezone TEXT NOT NULL DEFAULT 'Asia/Singapore', " +
  "updated_at TEXT NOT NULL)";

// Digest preference links are signed with their own secret, separate from the outbound
// webhook secret. No fallback: if DIGEST_PREF_SECRET is not set, links are refused.
export const DIGEST_LINK_TTL_SECONDS = 30 * 24 * 3600;

export function digestSigningKey(env) {
  const secret = typeof env?.DIGEST_PREF_SECRET === "string" ? env.DIGEST_PREF_SECRET.trim() : "";
  return secret;
}

export function digestLinkExpiry(nowMs = Date.now()) {
  return Math.floor(nowMs / 1000) + DIGEST_LINK_TTL_SECONDS;
}

// Returns the expiry as a canonical decimal string, or null when missing or malformed.
export function normalizeExp(exp) {
  const t = typeof exp === "number" ? String(exp) : typeof exp === "string" ? exp.trim() : "";
  if (!/^[0-9]{1,12}$/.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) && n > 0 ? String(n) : null;
}

export async function signDigestPreference(secret, family, cadence, exp) {
  return hmacSha256Hex(secret, `digest-pref:${family}:${cadence}:${exp}`);
}

export async function verifyDigestPreferenceSig(secret, family, cadence, exp, sig) {
  if (!secret || typeof sig !== "string" || !/^[a-f0-9]{64}$/i.test(sig.trim())) return false;
  const expected = await signDigestPreference(secret, family, cadence, exp);
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(sig.trim().toLowerCase())),
    crypto.subtle.digest("SHA-256", enc.encode(expected.toLowerCase())),
  ]);
  if (typeof crypto.subtle.timingSafeEqual === "function") {
    return crypto.subtle.timingSafeEqual(a, b);
  }
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

function defaultDigestPreference(familyId = "default") {
  return {
    familyId,
    cadence: "twice_weekly",
    days: ["wed", "sun"],
    localTime: "21:00",
    timezone: "Asia/Singapore",
    updatedAt: null,
  };
}

async function readDigestPreference(env, familyId = "default") {
  try {
    const row = await env.DB.prepare(
      "SELECT family_id, cadence, days_json, local_time, timezone, updated_at FROM parent_digest_preferences WHERE family_id = ?1"
    ).bind(familyId).first();
    if (!row) return defaultDigestPreference(familyId);
    let days = CADENCE_DAYS[row.cadence] || ["wed", "sun"];
    try {
      const parsed = JSON.parse(row.days_json);
      if (Array.isArray(parsed)) days = parsed;
    } catch { /* fallback */ }
    return {
      familyId: row.family_id || familyId,
      cadence: row.cadence || "twice_weekly",
      days,
      localTime: row.local_time || "21:00",
      timezone: row.timezone || "Asia/Singapore",
      updatedAt: row.updated_at || null,
    };
  } catch {
    // Fail safe: never pretend the default applies when the stored preference could not be read,
    // otherwise a paused parent could be emailed after a transient database error.
    return { familyId, cadence: "unknown", days: [], localTime: null, timezone: null, updatedAt: null, error: true };
  }
}

function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function digestPrefPage({ title, heading, statusLine, bodyCopy, inner, footer }) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex" />
  <title>My Language Adventure · ${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:24px;background:#faf7f0;color:#222;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;line-height:1.6;">
  <main style="max-width:540px;margin:32px auto;background:#fff;border:1px solid #e7dfd0;border-radius:16px;padding:28px;box-shadow:0 6px 20px rgba(31,78,95,0.06);">
    <p style="margin:0 0 8px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#6c7a80;font-weight:700;">My Language Adventure</p>
    <h1 style="margin:0 0 12px;font-size:22px;color:#1f4e5f;">${escapeHtml(heading)}</h1>
    ${statusLine ? `<p style="margin:0 0 14px;padding:12px 14px;background:#f5f9fa;border-left:4px solid #1f4e5f;border-radius:8px;font-weight:600;color:#1f4e5f;">${escapeHtml(statusLine)}</p>` : ""}
    <p style="margin:0 0 20px;font-size:15px;color:#3d484d;">${escapeHtml(bodyCopy)}</p>
    ${inner || ""}
    ${footer ? `<p style="margin:16px 0 0;font-size:13px;color:#7a858a;">${escapeHtml(footer)}</p>` : ""}
  </main>
</body>
</html>`;
}

function htmlResponse(html, status) {
  return withSecurityHeaders(new Response(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  }));
}

function hiddenField(name, value) {
  return `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}" />`;
}

const PILL = "display:inline-block;padding:10px 14px;border-radius:999px;font-weight:600;font-size:14px;margin:4px;cursor:pointer;";

// Switch buttons are POST forms too, so a link prefetch or scanner can never change the schedule.
async function renderSwitchForms(secret, family, currentCadence, exp) {
  const out = [];
  for (const [cadence, label] of [
    ["twice_weekly", "Twice a week (Wed & Sun)"],
    ["weekly", "Once a week (Sun)"],
    ["paused", "Pause notes"],
  ]) {
    if (cadence === currentCadence) {
      out.push(`<span style="${PILL}background:#1f4e5f;color:#fff;">${escapeHtml(label)} (Current)</span>`);
      continue;
    }
    const sig = await signDigestPreference(secret, family, cadence, exp);
    out.push(
      `<form method="POST" action="/api/digest-preference" style="display:inline;">` +
      hiddenField("family", family) + hiddenField("cadence", cadence) + hiddenField("exp", exp) + hiddenField("sig", sig) +
      `<button type="submit" style="${PILL}background:#f3efe6;color:#1f4e5f;border:1px solid #d9d1c2;">${escapeHtml(label)}</button></form>`
    );
  }
  return out.join("");
}

// GET landing page: shows what the link would change and asks the parent to confirm. Writes nothing.
async function renderDigestConfirmHtml(secret, family, cadence, exp, sig) {
  const label = CADENCE_LABELS[cadence] || cadence;
  const inner = `<form method="POST" action="/api/digest-preference" style="margin:0 0 8px;">` +
    hiddenField("family", family) + hiddenField("cadence", cadence) + hiddenField("exp", exp) + hiddenField("sig", sig) +
    `<button type="submit" style="${PILL}padding:12px 20px;background:#1f4e5f;color:#fff;border:0;font-size:15px;">Confirm: ${escapeHtml(label)}</button></form>` +
    `<p style="margin:12px 0 0;font-size:13px;color:#7a858a;">Nothing changes until you press Confirm. If you did not mean to open this, just close the page.</p>`;
  return digestPrefPage({
    title: "Confirm Reading Note Preference",
    heading: cadence === "paused" ? "Pause your parent reading notes?" : "Change how often you get reading notes?",
    statusLine: label,
    bodyCopy: "Please confirm this change to your My Language Adventure parent reading notes. The quiet 9:00 PM SGT background check keeps running either way, so every chapter stays ready on time.",
    inner,
  });
}

async function renderDigestPreferenceHtml(secret, pref, exp) {
  const heading = pref.cadence === "paused"
    ? "Parent reading notes are paused"
    : "Your reading note schedule is updated";
  const bodyCopy = pref.cadence === "paused"
    ? "You will not receive scheduled reading note emails until you turn them back on. Our quiet 9:00 PM SGT background check still runs so every chapter stays ready on time."
    : "We have saved your new schedule. Our quiet 9:00 PM SGT background check continues running every night so every chapter stays ready on time.";
  const inner = `<div style="margin:0 0 8px;">
      <p style="margin:0 0 8px;font-size:13px;color:#6c7a80;font-weight:600;">Switch anytime:</p>
      <div>${await renderSwitchForms(secret, pref.familyId, pref.cadence, exp)}</div>
    </div>`;
  return digestPrefPage({
    title: "Reading Note Preference",
    heading,
    statusLine: CADENCE_LABELS[pref.cadence] || pref.cadence,
    bodyCopy,
    inner,
    footer: "Updated at " + (pref.updatedAt || ""),
  });
}

function renderDigestLegacyLinkHtml() {
  return digestPrefPage({
    title: "Older Link",
    heading: "This link is from an older email or has expired",
    statusLine: "",
    bodyCopy: "This link is from an older email or has expired. Please use the links in your latest Parent Reading Note to change how often you get these notes. Your current reading note schedule has not changed.",
  });
}

function renderDigestExpiredHtml() {
  return digestPrefPage({
    title: "Link Expired",
    heading: "This link has expired",
    statusLine: "",
    bodyCopy: "This link has expired. You can use the links in your next reading note. Your current reading note schedule has not changed.",
  });
}

function wantsJsonResponse(request, fromForm) {
  const accept = (request.headers.get("Accept") || "").toLowerCase();
  if (accept.includes("text/html")) return false;
  if (fromForm) return false;
  return accept.includes("application/json") || request.method === "POST";
}

export async function handleDigestPreference(request, env, url) {
  let family = url.searchParams.get("family") || "default";
  let cadence = url.searchParams.get("cadence") || "";
  let sig = url.searchParams.get("sig") || "";
  let expRaw = url.searchParams.get("exp") || "";
  let fromForm = false;

  if (request.method === "POST") {
    const len = Number(request.headers.get("Content-Length") || "0");
    if (len > MAX_BODY) return json(request, 413, { ok: false, error: "payload too large" });
    const text = await readBodyCapped(request, MAX_BODY);
    if (text === null) return json(request, 413, { ok: false, error: "payload too large" });
    const ctype = (request.headers.get("Content-Type") || "").toLowerCase();
    if (text.trim()) {
      let body;
      if (ctype.includes("application/x-www-form-urlencoded")) {
        fromForm = true;
        const form = new URLSearchParams(text);
        body = Object.fromEntries(["family", "cadence", "sig", "exp"].map((k) => [k, form.get(k)]));
      } else {
        try { body = JSON.parse(text); } catch { return json(request, 400, { ok: false, error: "invalid JSON" }); }
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) return json(request, 400, { ok: false, error: "invalid payload" });
      if (typeof body.family === "string" && body.family.trim()) family = body.family.trim();
      if (typeof body.cadence === "string") cadence = body.cadence.trim();
      if (typeof body.sig === "string") sig = body.sig.trim();
      if (typeof body.exp === "string" || typeof body.exp === "number") expRaw = String(body.exp);
    }
  }

  family = family.trim() || "default";
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(family)) {
    return json(request, 400, { ok: false, error: "invalid family" });
  }
  if (!Object.prototype.hasOwnProperty.call(CADENCE_DAYS, cadence)) {
    return json(request, 400, { ok: false, error: "cadence must be twice_weekly, weekly or paused" });
  }
  const exp = normalizeExp(expRaw);
  if (!exp) {
    // Links from older emails carry no exp. Parents opening them in a browser get a friendly page.
    if (request.method === "GET" && !wantsJsonResponse(request, false)) {
      return htmlResponse(renderDigestLegacyLinkHtml(), 400);
    }
    return json(request, 400, { ok: false, error: "missing or invalid exp" });
  }

  const secret = digestSigningKey(env);
  if (!secret) {
    console.error("digest-preference: DIGEST_PREF_SECRET is not configured");
    return json(request, 503, { ok: false, error: "digest preference links are not configured" });
  }
  if (!sig || !(await verifyDigestPreferenceSig(secret, family, cadence, exp, sig))) {
    return json(request, 403, { ok: false, error: "invalid signature" });
  }
  if (Math.floor(Date.now() / 1000) > Number(exp)) {
    if (wantsJsonResponse(request, fromForm)) return json(request, 410, { ok: false, error: "link expired" });
    return htmlResponse(renderDigestExpiredHtml(), 410);
  }

  // GET never writes: email scanners and link prefetchers only see the confirmation page.
  if (request.method === "GET") {
    if (wantsJsonResponse(request, false) && (request.headers.get("Accept") || "").toLowerCase().includes("application/json")) {
      return json(request, 200, { ok: true, confirmRequired: true, familyId: family, cadence, exp: Number(exp) });
    }
    return htmlResponse(await renderDigestConfirmHtml(secret, family, cadence, exp, sig), 200);
  }

  const days = CADENCE_DAYS[cadence];
  const updatedAt = new Date().toISOString();
  await env.DB.prepare(DIGEST_PREF_TABLE_SQL).run();
  await env.DB.prepare(
    "INSERT INTO parent_digest_preferences (family_id, cadence, days_json, local_time, timezone, updated_at) " +
    "VALUES (?1, ?2, ?3, '21:00', 'Asia/Singapore', ?4) " +
    "ON CONFLICT(family_id) DO UPDATE SET cadence = excluded.cadence, days_json = excluded.days_json, updated_at = excluded.updated_at"
  ).bind(family, cadence, JSON.stringify(days), updatedAt).run();

  const pref = {
    familyId: family,
    cadence,
    days,
    localTime: "21:00",
    timezone: "Asia/Singapore",
    updatedAt,
    backgroundCheckActive: true,
  };

  if (wantsJsonResponse(request, fromForm)) return json(request, 200, { ok: true, ...pref });
  // Fresh switch buttons get a fresh 30 day window.
  return htmlResponse(await renderDigestPreferenceHtml(secret, pref, String(digestLinkExpiry())), 200);
}

function httpsWebhookUrl(raw) {
  try {
    const u = new URL(String(raw));
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

async function recordWebhookOutcome(env, reader, chapterId, tomorrowPick, status, ok, error) {
  try {
    await env.DB.prepare(
      "UPDATE webhook_deliveries SET attempts = attempts + 1, last_status = ?4, delivered_at = ?5, last_error = ?6 WHERE reader = ?1 AND chapter_id = ?2 AND tomorrow_pick = ?3"
    ).bind(reader, chapterId, tomorrowPick, status, ok ? new Date().toISOString() : null, ok ? null : (error || null)).run();
  } catch {
    // last_error column may not exist yet; fall back to the original columns.
    await env.DB.prepare(
      "UPDATE webhook_deliveries SET attempts = attempts + 1, last_status = ?4, delivered_at = ?5 WHERE reader = ?1 AND chapter_id = ?2 AND tomorrow_pick = ?3"
    ).bind(reader, chapterId, tomorrowPick, status, ok ? new Date().toISOString() : null).run();
  }
}

export async function deliverChapterWebhook(env, payload) {
  const { reader, chapterId, tomorrowPick } = payload;
  const deliveryId = crypto.randomUUID();
  try {
    if (!env.WEBHOOK_URL || !env.WEBHOOK_SIGNING_SECRET) return;
    await env.DB.prepare(WEBHOOK_TABLE_SQL).run();
    try { await env.DB.prepare(WEBHOOK_ERROR_COLUMN_SQL).run(); } catch { /* column already exists */ }
    const nowIso = new Date().toISOString();
    const claim = await env.DB.prepare(
      "INSERT OR IGNORE INTO webhook_deliveries (reader, chapter_id, tomorrow_pick, claimed_at, attempts) VALUES (?1, ?2, ?3, ?4, 0)"
    ).bind(reader, chapterId, tomorrowPick, nowIso).run();
    if ((claim.meta?.changes ?? 0) === 0) {
      // Already claimed. Retry only if an earlier attempt failed and the claim is older than 2 minutes.
      const staleBefore = new Date(Date.now() - 120 * 1000).toISOString();
      const retry = await env.DB.prepare(
        "UPDATE webhook_deliveries SET claimed_at = ?4 WHERE reader = ?1 AND chapter_id = ?2 AND tomorrow_pick = ?3 AND delivered_at IS NULL AND claimed_at < ?5 AND attempts < 5"
      ).bind(reader, chapterId, tomorrowPick, nowIso, staleBefore).run();
      if ((retry.meta?.changes ?? 0) === 0) return;
    }

    const hookUrl = httpsWebhookUrl(env.WEBHOOK_URL);
    if (!hookUrl) {
      console.error("chapter webhook not sent: WEBHOOK_URL is not a valid https URL", { deliveryId, reader, chapterId });
      await recordWebhookOutcome(env, reader, chapterId, tomorrowPick, 0, false, "WEBHOOK_URL is not a valid https URL");
      return;
    }

    const body = JSON.stringify({ ...payload, deliveryId, sentAt: new Date().toISOString() });
    const unixSeconds = Math.floor(Date.now() / 1000);
    const headers = await buildWebhookHeaders(env.WEBHOOK_SIGNING_SECRET, unixSeconds, body);
    let status = 0;
    let error = null;
    try {
      const res = await fetch(hookUrl, {
        method: "POST",
        headers,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
      });
      status = res.status;
      if (status >= 300 && status < 400) error = "webhook responded with a redirect (" + status + "), not followed";
      else if (!(status >= 200 && status < 300)) error = "webhook responded with HTTP " + status;
    } catch (err) {
      status = 0;
      error = "webhook request failed: " + (err && err.name ? err.name : "network error");
    }
    const ok = status >= 200 && status < 300;
    if (!ok) console.error("chapter webhook delivery failed", { deliveryId, reader, chapterId, status, error });
    await recordWebhookOutcome(env, reader, chapterId, tomorrowPick, status, ok, error);
  } catch (err) {
    // Never surface webhook problems to the reader, but do not hide them from logs.
    console.error("chapter webhook delivery error", { deliveryId, reader, chapterId, error: err && err.message ? err.message : String(err) });
  }
}

function scheduleChapterWebhook(ctx, env, info) {
  try {
    if (!ctx || typeof ctx.waitUntil !== "function") return;
    if (!env.WEBHOOK_URL || !env.WEBHOOK_SIGNING_SECRET) return;
    if (!WEBHOOK_READERS.has(info.reader)) return;
    if (info.eventType !== "chapter_completed" || !info.tomorrowPick) return;
    const payload = {
      event: "chapter_completed",
      reader: info.reader,
      chapterId: info.chapterId,
      tomorrowPick: info.tomorrowPick,
      completedAt: info.completedAt,
      stumbleWordCount: info.stumbleWordCount,
    };
    ctx.waitUntil(deliverChapterWebhook(env, payload));
  } catch {
    // ignore
  }
}


// ---------- Reader allowlist for POST /api/events ----------
// A reader is known to this storybook when it is the QA reader "test", when the site's own
// /catalog.json lists a chapter for it, when it already has saved progress, or when an active
// story link points at it. If none of these sources can be read, the check steps aside and the
// database constraint fallback below still turns a refused reader into a 400.
const DB_WRITE_FAILED = Symbol("db write failed");

async function catalogReaderIds(env, request) {
  if (!env || !env.ASSETS || typeof env.ASSETS.fetch !== "function") return null;
  try {
    const res = await env.ASSETS.fetch(new Request(new URL("/catalog.json", request.url).toString()));
    if (!res || !res.ok) return null;
    const data = await res.json();
    const ids = new Set();
    for (const c of (data && Array.isArray(data.chapters) ? data.chapters : [])) {
      if (c && typeof c.reader === "string" && READER_ID_PATTERN.test(c.reader)) ids.add(c.reader);
    }
    return ids;
  } catch {
    return null;
  }
}

// Returns "known", "unknown" (every reader source was readable and none lists this reader), or
// "unverified" (a reader source could not be read, so this reader cannot be proven unknown).
// Callers answer 400 only for "unknown". "unverified" is let through to the insert, whose failures
// answer 503, so the book keeps the event queued instead of dropping a child's progress.
async function eventReaderStatus(env, request, reader) {
  if (reader === "test") return "known";
  if (READERS instanceof Set) return READERS.has(reader) ? "known" : "unknown";
  const known = new Set();
  let catalogReadable = false;
  const fromCatalog = await catalogReaderIds(env, request);
  if (fromCatalog) {
    catalogReadable = true;
    for (const id of fromCatalog) known.add(id);
  }
  let storedReadable = false;
  let storedCount = 0;
  try {
    const rows = await env.DB.prepare("SELECT DISTINCT reader FROM reading_events").all();
    storedReadable = true;
    for (const r of rows.results || []) if (typeof r.reader === "string") { known.add(r.reader); storedCount++; }
  } catch { /* progress table unreadable: a reader known only from saved progress cannot be ruled out */ }
  try {
    const rows = await env.DB.prepare("SELECT DISTINCT reader_id FROM reader_tokens WHERE active = 1").all();
    for (const r of rows.results || []) if (typeof r.reader_id === "string") known.add(r.reader_id);
  } catch { /* story links table not created yet: no linked readers to add */ }
  if (known.has(reader)) return "known";
  // Catalog unreadable and no saved rows to fall back on: the site's readers are unknown right now.
  if (!catalogReadable && (!storedReadable || storedCount === 0)) return "unverified";
  // Saved progress unreadable: a reader that only exists in saved progress cannot be ruled out.
  if (!storedReadable) return "unverified";
  // Brand new site: catalog readable but empty and no saved rows yet. Let the first event through.
  if (known.size === 0) return "unverified";
  return "unknown";
}

function isReaderConstraintError(err) {
  const msg = String((err && err.message) || err || "");
  return /CHECK constraint failed/i.test(msg) && /reader/i.test(msg);
}

// ---------- Story links: /s/<token> for multi-parent family links ----------
// Additive table: maps an opaque random token to one reader. Created on first use, so no
// manual migration is needed (see progress-api/migrations/20261224-reader-tokens.sql).
export const READER_TOKENS_TABLE_SQL = "CREATE TABLE IF NOT EXISTS reader_tokens (token TEXT PRIMARY KEY, reader_id TEXT NOT NULL, family_id TEXT NOT NULL DEFAULT 'default', display_name TEXT, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, expires_at TEXT)";
export const STORY_LINK_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
let readerTokensReady = false;
async function ensureReaderTokensTable(env) {
  if (readerTokensReady || !env || !env.DB) return;
  try {
    await env.DB.prepare(READER_TOKENS_TABLE_SQL).run();
    readerTokensReady = true;
  } catch { /* reported by the lookup itself */ }
}

// GET /api/story-link/<token>: resolves an active token to its reader id only.
// Unknown, malformed, revoked, or expired tokens all get the same 404, with no detail.
async function handleStoryLink(request, env, token) {
  const notFound = () => json(request, 404, { ok: false, error: "not found" });
  if (!STORY_LINK_TOKEN_PATTERN.test(token)) return notFound();
  if (!env || !env.DB) return notFound();
  await ensureReaderTokensTable(env);
  let row = null;
  try {
    row = await env.DB.prepare("SELECT reader_id, active, expires_at FROM reader_tokens WHERE token = ?1").bind(token).first();
  } catch {
    return notFound();
  }
  if (!row || Number(row.active) !== 1) return notFound();
  if (row.expires_at) {
    const t = Date.parse(row.expires_at);
    if (!Number.isFinite(t) || t <= Date.now()) return notFound();
  }
  const readerId = row.reader_id;
  if (typeof readerId !== "string" || !READER_ID_PATTERN.test(readerId) || readerId === "test") return notFound();
  return json(request, 200, { ok: true, readerId });
}

async function handlePost(request, env, ctx) {
  const origin = request.headers.get("Origin");
  // Browser calls from the book always carry an allowed Origin. Foreign or missing origins are refused.
  if (!origin || !allowedOrigin(origin)) return json(request, 403, { ok: false, error: "origin not allowed" });
  const len = Number(request.headers.get("Content-Length") || "0");
  if (len > MAX_BODY) return json(request, 413, { ok: false, error: "payload too large" });
  const text = await readBodyCapped(request, MAX_BODY);
  if (text === null) return json(request, 413, { ok: false, error: "payload too large" });
  let p;
  try { p = JSON.parse(text); } catch { return json(request, 400, { ok: false, error: "invalid JSON" }); }
  if (!p || typeof p !== "object" || Array.isArray(p)) return json(request, 400, { ok: false, error: "invalid payload" });

  const reader = typeof p.reader === "string" ? p.reader : "";
  const eventType = typeof p.eventType === "string" ? p.eventType : typeof p.event_type === "string" ? p.event_type : "";
  const chapterId = str(p.chapterId ?? p.chapter_id, 64);
  if (!READERS.has(reader)) return json(request, 400, { ok: false, error: "reader must be a short lowercase reader id, or test" });
  if (!EVENT_TYPES.has(eventType)) return json(request, 400, { ok: false, error: "invalid eventType" });
  if (!chapterId || !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(chapterId)) return json(request, 400, { ok: false, error: "invalid chapterId" });
  // A well-formed reader id that does not belong to this storybook is a client mistake, not a server
  // fault. Older family databases also refuse unknown readers with a CHECK constraint, which used to
  // surface as a 500. Both cases now answer 400 "unknown reader" and nothing is written.
  if ((await eventReaderStatus(env, request, reader)) === "unknown") return json(request, 400, { ok: false, error: "unknown reader" });
  // No progress database (static or public showcase deploy): validate first, then say there is nowhere to store events.
  // Unknown readers above still answer 400. Known readers get a quiet local-only answer instead of a 500.
  if (!env || !env.DB) {
    if (!DEMO_READERS.includes(reader) && reader !== "test") return json(request, 400, { ok: false, error: "unknown reader" });
    return json(request, 200, { ok: true, stored: false, mode: "local" });
  }

  let stumble = p.stumbleWords ?? p.stumble_words ?? [];
  if (typeof stumble === "string") { try { stumble = JSON.parse(stumble); } catch { stumble = null; } }
  if (!Array.isArray(stumble)) return json(request, 400, { ok: false, error: "stumbleWords must be an array" });
  stumble = [...new Set(
    stumble
      .map((w) => (typeof w === "string" ? w.trim() : w && typeof w.text === "string" ? w.text.trim() : null))
      .filter((w) => w && w.length <= 20)
  )].slice(0, 40);

  let recall = p.recallPassed ?? p.recall_passed;
  recall = recall === undefined || recall === null ? null : recall ? 1 : 0;

  const choiceId = str(p.choiceId ?? p.choice_id, 64);
  const reasonText = str(p.reasonText ?? p.reason_text, 1000);
  const tomorrowPick = str(p.tomorrowPick ?? p.tomorrow_pick, 200);
  const diligenceNote = str(p.diligenceNote ?? p.diligence_note, 500);
  const deviceId = str(p.deviceId ?? p.device_id, 64);
  for (const v of [choiceId, reasonText, tomorrowPick, diligenceNote, deviceId]) {
    if (v === undefined) return json(request, 400, { ok: false, error: "text fields must be strings" });
  }
  // Malformed pick ids (spaces, markup, punctuation) are refused. A well-formed id that is simply
  // not in the allowlist yet (for example a newly generated decision chapter) is stored so the
  // child's completion is never dropped. Only an unknown tomorrowPick suppresses the completion
  // webhook: the webhook payload carries tomorrowPick, not choiceId, so an unknown well-formed
  // mid-chapter choiceId with a known tomorrowPick still schedules the webhook normally.
  for (const [name, raw] of [["tomorrowPick", p.tomorrowPick ?? p.tomorrow_pick], ["choiceId", p.choiceId ?? p.choice_id]]) {
    if (typeof raw === "string" && raw.trim().length > 64) return json(request, 400, { ok: false, error: name + " is too long" });
  }
  for (const [name, v] of [["tomorrowPick", tomorrowPick], ["choiceId", choiceId]]) {
    if (v && !PICK_ID_PATTERN.test(v)) return json(request, 400, { ok: false, error: "malformed " + name });
  }
  const unknownPick = Boolean(tomorrowPick && !KNOWN_TOMORROW_PICKS.has(tomorrowPick));
  const now = new Date();
  const occurredAt = isoOrNull(p.occurredAt ?? p.occurred_at) || now.toISOString();
  const receivedAt = now.toISOString();

  const hourAgo = new Date(now.getTime() - 3600 * 1000).toISOString();
  const counts = await env.DB.prepare(
    "SELECT COUNT(*) AS total, SUM(CASE WHEN device_id = ?1 THEN 1 ELSE 0 END) AS dev FROM reading_events WHERE received_at >= ?2"
  ).bind(deviceId ?? "", hourAgo).first();
  if ((counts?.total ?? 0) >= MAX_GLOBAL_PER_HOUR || (deviceId && (counts?.dev ?? 0) >= MAX_PER_DEVICE_PER_HOUR)) {
    return json(request, 429, { ok: false, error: "rate limited" });
  }

  let id = str(p.id, 200);
  if (!id) id = [deviceId || crypto.randomUUID(), reader, chapterId, eventType].join(":");
  if (!/^[A-Za-z0-9:._-]{1,200}$/.test(id)) return json(request, 400, { ok: false, error: "invalid id" });

  const inserted = await env.DB.prepare(
    "INSERT INTO reading_events (id, reader, chapter_id, event_type, choice_id, reason_text, stumble_words, recall_passed, tomorrow_pick, diligence_note, device_id, occurred_at, received_at) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13) " +
    "ON CONFLICT(id) DO UPDATE SET choice_id = excluded.choice_id, reason_text = excluded.reason_text, stumble_words = excluded.stumble_words, " +
    "recall_passed = excluded.recall_passed, tomorrow_pick = excluded.tomorrow_pick, diligence_note = excluded.diligence_note, " +
    "occurred_at = excluded.occurred_at, received_at = excluded.received_at"
  ).bind(id, reader, chapterId, eventType, choiceId, reasonText, JSON.stringify(stumble), recall, tomorrowPick, diligenceNote, deviceId, occurredAt, receivedAt).run().catch((err) => {
    // The reader already passed the known-reader check above, so a database failure here (including
    // an old reader CHECK constraint that does not know this reader yet) is a server-side problem.
    // Answer 503 so the book keeps the event queued and retries. A 4xx would make it drop the
    // child's progress for good.
    console.error("events insert failed", { reader, chapterId, constraint: isReaderConstraintError(err) });
    return DB_WRITE_FAILED;
  });
  if (inserted === DB_WRITE_FAILED) return json(request, 503, { ok: false, error: "temporarily unavailable" });

  if (unknownPick) {
    if (eventType === "chapter_completed") {
      console.warn("chapter webhook skipped: unknown tomorrowPick", { reader, chapterId, choiceId, tomorrowPick });
      return json(request, 200, { ok: true, id, webhookSkipped: "unknown_pick" });
    }
    return json(request, 200, { ok: true, id });
  }

  scheduleChapterWebhook(ctx, env, { reader, chapterId, eventType, tomorrowPick, completedAt: occurredAt, stumbleWordCount: stumble.length });

  return json(request, 200, { ok: true, id });
}

function parseFilters(url) {
  const sinceRaw = url.searchParams.get("since");
  let since = null;
  if (sinceRaw) {
    const t = Date.parse(sinceRaw);
    if (Number.isNaN(t)) return { error: "since must be an ISO timestamp" };
    since = new Date(t).toISOString();
  }
  let limit = Number(url.searchParams.get("limit") || "50");
  if (!Number.isFinite(limit) || limit < 1) limit = 50;
  limit = Math.min(Math.floor(limit), 500);
  const reader = url.searchParams.get("reader");
  if (reader && !READERS.has(reader)) return { error: "invalid reader" };
  const includeTest = url.searchParams.get("includeTest") === "1" || reader === "test";
  return { since, limit, reader, includeTest };
}

async function recentEvents(env, f) {
  const where = [];
  const binds = [];
  if (f.since) { binds.push(f.since); where.push("received_at >= ?" + binds.length); }
  if (f.reader) { binds.push(f.reader); where.push("reader = ?" + binds.length); }
  else if (!f.includeTest) where.push("reader <> 'test'");
  binds.push(f.limit);
  const sql = "SELECT * FROM reading_events" + (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY received_at DESC LIMIT ?" + binds.length;
  const res = await env.DB.prepare(sql).bind(...binds).all();
  return (res.results || []).map(rowToEvent);
}

async function handleEvents(request, env, url) {
  const f = parseFilters(url);
  if (f.error) return json(request, 400, { ok: false, error: f.error });
  return json(request, 200, { ok: true, events: await recentEvents(env, f) });
}

async function handleSummary(request, env, url) {
  const f = parseFilters(url);
  if (f.error) return json(request, 400, { ok: false, error: f.error });
  const all = await env.DB.prepare("SELECT * FROM reading_events ORDER BY occurred_at ASC, received_at ASC").all();
  const rows = (all.results || []).map(rowToEvent);
  const readers = {};
  const names = readerNames(rows, f.includeTest);
  for (const reader of names) {
    const mine = rows.filter((e) => e.reader === reader);
    // A parent chapter_reset supersedes every completion of that chapter that is not newer than it.
    const resets = latestResets(mine, (e) => e.chapterId, (e) => e.eventType, (e) => e.occurredAt, (e) => e.receivedAt);
    const completions = mine.filter((e) => isCompletionRow(e.eventType, e.diligenceNote) && !supersededByReset(resets, e.chapterId, e.occurredAt, e.receivedAt));
    const byChapter = new Map();
    for (const e of completions) {
      const prev = byChapter.get(e.chapterId);
      if (!prev) byChapter.set(e.chapterId, { ...e });
      else byChapter.set(e.chapterId, {
        ...prev, ...Object.fromEntries(Object.entries(e).filter(([, v]) => v !== null && v !== undefined && !(Array.isArray(v) && v.length === 0))),
        occurredAt: e.occurredAt > prev.occurredAt ? e.occurredAt : prev.occurredAt,
      });
    }
    const completed = [...byChapter.values()].sort((a, b) => (a.occurredAt < b.occurredAt ? -1 : 1));
    const latest = completed[completed.length - 1] || null;
    const starts = mine.filter((e) => e.eventType === "chapter_started");
    const lastEvent = mine[mine.length - 1] || null;
    readers[reader] = {
      completedChapters: completed.map((e) => ({
        chapterId: e.chapterId,
        completedAt: e.occurredAt,
        choiceId: e.choiceId,
        reasonText: e.reasonText,
        stumbleWords: e.stumbleWords,
        recallPassed: e.recallPassed,
        tomorrowPick: e.tomorrowPick,
        diligenceNote: e.diligenceNote,
      })),
      completedChapterIds: completed.map((e) => e.chapterId),
      totalCompletions: completed.length,
      latestCompletion: latest ? {
        chapterId: latest.chapterId,
        completedAt: latest.occurredAt,
        completedAtSgt: new Date(Date.parse(latest.occurredAt) + 8 * 3600 * 1000).toISOString().replace("Z", "+08:00"),
        stumbleWords: latest.stumbleWords,
        tomorrowPick: latest.tomorrowPick,
        choiceId: latest.choiceId,
        recallPassed: latest.recallPassed,
      } : null,
      tappedWords: (() => {
        const byChapter = {};
        const all = [];
        const seen = new Set();
        for (const e of completed) {
          const unique = [...new Set((e.stumbleWords || []).filter((word) => typeof word === "string" && word.trim()))];
          byChapter[e.chapterId] = unique;
          for (const word of unique) {
            if (!seen.has(word)) { seen.add(word); all.push(word); }
          }
        }
        return { all, byChapter, totalUnique: all.length };
      })(),
      startedChapters: [...new Set(starts.map((e) => e.chapterId))],
      lastEventAt: lastEvent ? lastEvent.receivedAt : null,
      lastEventType: lastEvent ? lastEvent.eventType : null,
    };
  }
  const sinceEvents = f.since ? rows.filter((e) => e.receivedAt >= f.since && (f.includeTest || e.reader !== "test")) : null;
  const digestPreference = await readDigestPreference(env, "default");
  const digestPreferenceError = digestPreference?.error === true;
  return json(request, 200, {
    ok: true,
    generatedAt: new Date().toISOString(),
    readers,
    digestPreference: digestPreferenceError ? null : digestPreference,
    digestPreferenceError,
    eventsSince: sinceEvents ? sinceEvents.slice(-f.limit).reverse() : undefined,
    recentEvents: await recentEvents(env, { ...f, since: null }),
  });
}

// PD-018: read the privacy-minimal choice mode out of the stored completion note.
function choiceModeFromNote(note) {
  if (typeof note !== "string" || !note.includes("choiceMode")) return null;
  try {
    const parsed = JSON.parse(note);
    return parsed && (parsed.choiceMode === "surprise" || parsed.choiceMode === "chosen") ? parsed.choiceMode : null;
  } catch {
    return null;
  }
}

// Lightweight cross-device read-back: which chapters each reader has finished, and which
// branch / Tomorrow direction they picked. Returns nothing personal: no stumble words,
// no written reasons, no diligence notes, no device ids. Same rule as /summary for what
// counts as a completion (chapter_completed, or manual_sync marked completed).


async function handleReaderState(request, env, url) {
  const origin = request.headers.get("Origin");
  if (origin && !allowedOrigin(origin)) return json(request, 403, { ok: false, error: "origin not allowed" });
  // Static or public deploys with no progress database keep working from the browser's own storage.
  if (!env || !env.DB) return json(request, 200, { ok: true, mode: "local", readers: {} });
  const wanted = url.searchParams.get("reader");
  if (wanted && (!READERS.has(wanted) || wanted === "test")) return json(request, 400, { ok: false, error: "reader must be a short lowercase reader id" });
  const all = await env.DB.prepare(
    "SELECT reader, chapter_id, event_type, choice_id, tomorrow_pick, diligence_note, occurred_at, received_at FROM reading_events " +
    "WHERE reader <> 'test' AND event_type IN ('chapter_completed', 'manual_sync', 'chapter_reset') ORDER BY occurred_at ASC, received_at ASC"
  ).all();
  const names = wanted ? [wanted] : readerNames(all.results || [], false);
  const readers = {};
  for (const reader of names) {
    const mine = (all.results || []).filter((r) => r.reader === reader);
    const resets = latestResets(mine, (r) => r.chapter_id, (r) => r.event_type, (r) => r.occurred_at, (r) => r.received_at);
    const byChapter = new Map();
    const superseded = new Set();
    for (const r of mine) {
      if (r.event_type === "chapter_reset") continue;
      if (r.event_type === "manual_sync" && !(typeof r.diligence_note === "string" && r.diligence_note.includes('"completed":true'))) continue;
      if (supersededByReset(resets, r.chapter_id, r.occurred_at, r.received_at)) {
        superseded.add(r.chapter_id);
        continue;
      }
      const prev = byChapter.get(r.chapter_id);
      byChapter.set(r.chapter_id, {
        chapterId: r.chapter_id,
        choiceId: r.choice_id ?? prev?.choiceId ?? null,
        tomorrowPick: r.tomorrow_pick ?? prev?.tomorrowPick ?? null,
        completedAt: prev && prev.completedAt > r.occurred_at ? prev.completedAt : r.occurred_at,
      });
    }
    // Chapters whose latest reset is newer than every completion: other devices clear them locally.
    // PD-018: latest recorded choice mode per chapter, only added when present.
    const modeByChapter = new Map();
    for (const r of mine) {
      if (r.event_type === "chapter_reset" || !byChapter.has(r.chapter_id)) continue;
      const mode = choiceModeFromNote(r.diligence_note);
      if (mode) modeByChapter.set(r.chapter_id, mode);
    }
    for (const [chapterId, entry] of byChapter) {
      if (entry.tomorrowPick && modeByChapter.has(chapterId)) entry.choiceMode = modeByChapter.get(chapterId);
    }
    const resetList = [...superseded].filter((id) => !byChapter.has(id)).sort().map((chapterId) => ({ chapterId, resetAt: resets.get(chapterId) }));
    readers[reader] = {
      completed: [...byChapter.values()].sort((a, b) => (a.completedAt < b.completedAt ? -1 : a.completedAt > b.completedAt ? 1 : 0)),
      reset: resetList,
    };
  }
  return json(request, 200, { ok: true, readers });
}

// Completion time used for supersede checks. occurred_at is when the chapter was finished on the
// device (kept even if the upload was queued offline), so a completion that reaches the cloud late
// cannot undo a reset the parent made after it. A chapter finished again after the reset has a
// newer occurred_at and counts again. Rows without occurred_at fall back to received_at.
function completionTime(occurredAt, receivedAt) {
  if (typeof occurredAt === "string" && occurredAt) return occurredAt;
  return typeof receivedAt === "string" ? receivedAt : "";
}

function isCompletionRow(eventType, diligenceNote) {
  if (eventType === "chapter_completed") return true;
  return eventType === "manual_sync" && typeof diligenceNote === "string" && diligenceNote.includes('"completed":true');
}

// Latest chapter_reset time per chapter id, for one reader's rows.
function latestResets(rows, chapterOf, typeOf, occurredOf, receivedOf) {
  const resets = new Map();
  for (const r of rows) {
    if (typeOf(r) !== "chapter_reset") continue;
    const id = chapterOf(r);
    // Reset rows are stamped by the server, so occurred_at and received_at are the same instant.
    const t = completionTime(occurredOf(r), receivedOf(r));
    const prev = resets.get(id);
    if (!prev || t > prev) resets.set(id, t);
  }
  return resets;
}

function supersededByReset(resets, chapterId, occurredAt, receivedAt) {
  const resetAt = resets.get(chapterId);
  return Boolean(resetAt) && !(completionTime(occurredAt, receivedAt) > resetAt);
}

// Parent PIN override: a parent can change the live PIN in Parent Settings. The new PIN is stored
// only as a salted SHA-256 hash in parent_settings (key parent_pin_hash, format sha256:<salt>:<hex>).
// With no stored hash, the PARENT_PIN secret on the Pages project stays the live PIN.
const PARENT_SETTINGS_TABLE_SQL = "CREATE TABLE IF NOT EXISTS parent_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)";
const PIN_HASH_PATTERN = /^sha256:([0-9a-f]{32}):([0-9a-f]{64})$/;
const NEW_PIN_PATTERN = /^\d{4,8}$/;

function pinBytesToHex(buffer) {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function pinSha256Hex(text) {
  return pinBytesToHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

function pinConstantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hashParentPin(pin, saltHex) {
  return "sha256:" + saltHex + ":" + (await pinSha256Hex(saltHex + ":" + pin));
}

// Returns the stored hash string, null when no override exists, or undefined when D1 cannot be read.
async function storedParentPinHash(env) {
  if (!env || !env.DB) return undefined;
  try {
    await env.DB.prepare(PARENT_SETTINGS_TABLE_SQL).run();
    const row = await env.DB.prepare("SELECT value FROM parent_settings WHERE key = 'parent_pin_hash'").first();
    return row && typeof row.value === "string" && row.value ? row.value : null;
  } catch {
    return undefined;
  }
}

// status: "ok" | "wrong" | "unconfigured" | "unavailable"
async function checkParentPin(env, given) {
  const stored = await storedParentPinHash(env);
  if (stored === undefined) return "unavailable";
  const pin = typeof given === "string" ? given : "";
  if (stored) {
    const m = PIN_HASH_PATTERN.exec(stored);
    // A damaged override fails closed instead of silently reviving the old hosting PIN.
    if (!m) return "unconfigured";
    if (!pin) return "wrong";
    const digest = await pinSha256Hex(m[1] + ":" + pin);
    return pinConstantTimeEqual(digest, m[2]) ? "ok" : "wrong";
  }
  const expected = configuredParentPin(env);
  if (!expected) return "unconfigured";
  if (!pin) return "wrong";
  return (await pinMatches(pin, expected)) ? "ok" : "wrong";
}

async function readPinBody(request) {
  const origin = request.headers.get("Origin");
  if (!origin || !allowedOrigin(origin)) return { error: [403, "origin not allowed"] };
  const len = Number(request.headers.get("Content-Length") || "0");
  if (len > 1000) return { error: [413, "payload too large"] };
  const text = await readBodyCapped(request, 1000);
  if (text === null) return { error: [413, "payload too large"] };
  let p;
  try { p = JSON.parse(text); } catch { return { error: [400, "invalid JSON"] }; }
  if (!p || typeof p !== "object" || Array.isArray(p)) return { error: [400, "invalid payload"] };
  return { body: p };
}

const pinText = (v) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

// Change the live Parent PIN. Requires the current PIN, shares the wrong-PIN lockout with verify and reset.
async function handleChangePin(request, env) {
  const parsed = await readPinBody(request);
  if (parsed.error) return json(request, parsed.error[0], { ok: false, error: parsed.error[1] });
  const p = parsed.body;
  if (!env.DB) return json(request, 503, { ok: false, error: "not configured" });
  if ((await failedPinsLastHour(env)) >= MAX_FAILED_PINS_PER_HOUR) return json(request, 429, { ok: false, error: "too many wrong PIN attempts, try later" });
  const currentPin = pinText(p.currentPin);
  const newPin = pinText(p.newPin);
  if (!currentPin) return json(request, 401, { ok: false, error: "current parent PIN required" });
  const check = await checkParentPin(env, currentPin);
  if (check === "unavailable") return json(request, 503, { ok: false, error: "PIN check is unavailable right now" });
  if (check === "unconfigured") return json(request, 503, { ok: false, error: "parent PIN is not configured" });
  if (check !== "ok") {
    await recordDeniedPin(env, null);
    return json(request, 403, { ok: false, error: "wrong parent PIN" });
  }
  if (!NEW_PIN_PATTERN.test(newPin)) return json(request, 400, { ok: false, error: "new PIN must be 4 to 8 digits" });
  if (newPin === currentPin) return json(request, 400, { ok: false, error: "new PIN must be different from the current PIN" });
  const salt = pinBytesToHex(crypto.getRandomValues(new Uint8Array(16)));
  const value = await hashParentPin(newPin, salt);
  try {
    await env.DB.prepare(
      "INSERT INTO parent_settings (key, value, updated_at) VALUES ('parent_pin_hash', ?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
    ).bind(value, new Date().toISOString()).run();
  } catch {
    return json(request, 503, { ok: false, error: "could not save the new PIN right now" });
  }
  return json(request, 200, { ok: true });
}

// Region hint for Quick Setup, from Cloudflare's edge geolocation. Only launch regions are returned.
const LAUNCH_REGIONS = new Set(["SG", "HK", "MY", "ID", "TH"]);
function handleRegion(request) {
  const raw = request.cf && typeof request.cf.country === "string" ? request.cf.country.toUpperCase() : "";
  const detected = LAUNCH_REGIONS.has(raw);
  const body = JSON.stringify({ ok: true, region: detected ? raw : "SG", detected, country: /^[A-Z]{2}$/.test(raw) ? raw : null });
  const res = new Response(body, { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  return withSecurityHeaders(res);
}

function configuredParentPin(env) {
  return env && typeof env.PARENT_PIN === "string" && env.PARENT_PIN ? env.PARENT_PIN : null;
}

// Count a wrong PIN (never the guessed PIN) so the 4-digit PIN cannot be brute forced.
async function recordDeniedPin(env, deviceId) {
  const nowIso = new Date().toISOString();
  try {
    await env.DB.prepare(
      "INSERT INTO reading_events (id, reader, chapter_id, event_type, device_id, occurred_at, received_at) VALUES (?1, 'test', 'reset-pin', 'reset_denied', ?2, ?3, ?3)"
    ).bind("reset-denied:" + crypto.randomUUID(), deviceId ?? null, nowIso).run();
  } catch {
    // Counting is best effort; the wrong PIN is still refused.
  }
}

async function failedPinsLastHour(env) {
  const hourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS denied FROM reading_events WHERE event_type = 'reset_denied' AND received_at >= ?1"
  ).bind(hourAgo).first();
  return row?.denied ?? 0;
}

// Parent Settings unlock: checks the PIN on the server. Shares the wrong-PIN lockout with /api/reset.
async function handleVerifyPin(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin || !allowedOrigin(origin)) return json(request, 403, { ok: false, error: "origin not allowed" });
  const len = Number(request.headers.get("Content-Length") || "0");
  if (len > 1000) return json(request, 413, { ok: false, error: "payload too large" });
  const text = await readBodyCapped(request, 1000);
  if (text === null) return json(request, 413, { ok: false, error: "payload too large" });
  let p;
  try { p = JSON.parse(text); } catch { return json(request, 400, { ok: false, error: "invalid JSON" }); }
  if (!p || typeof p !== "object" || Array.isArray(p)) return json(request, 400, { ok: false, error: "invalid payload" });
  if (!env.DB) return json(request, 503, { ok: false, error: "not configured" });
  if ((await failedPinsLastHour(env)) >= MAX_FAILED_PINS_PER_HOUR) return json(request, 429, { ok: false, error: "too many wrong PIN attempts, try later" });
  const pin = typeof p.pin === "string" ? p.pin : typeof p.pin === "number" ? String(p.pin) : "";
  const verifyCheck = await checkParentPin(env, pin);
  if (verifyCheck === "unavailable") return json(request, 503, { ok: false, error: "PIN check is unavailable right now" });
  if (verifyCheck === "unconfigured") return json(request, 503, { ok: false, error: "parent PIN is not configured" });
  if (!pin || verifyCheck !== "ok") {
    await recordDeniedPin(env, null);
    return json(request, pin ? 403 : 401, { ok: false, error: pin ? "wrong parent PIN" : "parent PIN required" });
  }
  return json(request, 200, { ok: true });
}

async function pinMatches(given, expected) {
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(String(given))),
    crypto.subtle.digest("SHA-256", enc.encode(String(expected))),
  ]);
  if (typeof crypto.subtle.timingSafeEqual === "function") return crypto.subtle.timingSafeEqual(a, b);
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

// Parent reset: append a chapter_reset event for one (reader, chapter). Nothing is deleted.
async function handleReset(request, env) {
  const origin = request.headers.get("Origin");
  // Browser calls from the book always carry an allowed Origin. Foreign or missing origins are refused.
  if (!origin || !allowedOrigin(origin)) return json(request, 403, { ok: false, error: "origin not allowed" });
  const len = Number(request.headers.get("Content-Length") || "0");
  if (len > MAX_BODY) return json(request, 413, { ok: false, error: "payload too large" });
  const text = await readBodyCapped(request, MAX_BODY);
  if (text === null) return json(request, 413, { ok: false, error: "payload too large" });
  let p;
  try { p = JSON.parse(text); } catch { return json(request, 400, { ok: false, error: "invalid JSON" }); }
  if (!p || typeof p !== "object" || Array.isArray(p)) return json(request, 400, { ok: false, error: "invalid payload" });

  const reader = typeof p.reader === "string" ? p.reader : "";
  const chapterId = typeof p.chapterId === "string" ? p.chapterId.trim() : "";
  if (!RESET_READERS.has(reader)) return json(request, 400, { ok: false, error: "reader must be a short lowercase reader id" });
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(chapterId) || !chapterId.startsWith(reader + "-ch")) {
    return json(request, 400, { ok: false, error: "invalid chapterId for this reader" });
  }
  const deviceId = str(p.deviceId, 64);
  if (deviceId === undefined || (deviceId && !/^[A-Za-z0-9-]{1,64}$/.test(deviceId))) return json(request, 400, { ok: false, error: "invalid deviceId" });

  const hourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
  const recent = await env.DB.prepare(
    "SELECT SUM(CASE WHEN event_type = 'chapter_reset' THEN 1 ELSE 0 END) AS resets, " +
    "SUM(CASE WHEN event_type = 'reset_denied' THEN 1 ELSE 0 END) AS denied FROM reading_events WHERE received_at >= ?1"
  ).bind(hourAgo).first();
  if ((recent?.denied ?? 0) >= MAX_FAILED_PINS_PER_HOUR) return json(request, 429, { ok: false, error: "too many wrong PIN attempts, try later" });
  if ((recent?.resets ?? 0) >= MAX_RESETS_PER_HOUR) return json(request, 429, { ok: false, error: "rate limited" });

  const pin = typeof p.pin === "string" ? p.pin : typeof p.pin === "number" ? String(p.pin) : "";
  const resetCheck = await checkParentPin(env, pin);
  if (resetCheck === "unavailable") return json(request, 503, { ok: false, error: "PIN check is unavailable right now" });
  if (resetCheck === "unconfigured") return json(request, 503, { ok: false, error: "parent PIN is not configured" });
  if (!pin || resetCheck !== "ok") {
    // Count failed attempts (never the guessed PIN) so the 4-digit PIN cannot be brute forced.
    const nowIso = new Date().toISOString();
    try {
      await env.DB.prepare(
        "INSERT INTO reading_events (id, reader, chapter_id, event_type, device_id, occurred_at, received_at) VALUES (?1, 'test', 'reset-pin', 'reset_denied', ?2, ?3, ?3)"
      ).bind("reset-denied:" + crypto.randomUUID(), deviceId ?? null, nowIso).run();
    } catch {
      // Counting is best effort; the wrong PIN is still refused below.
    }
    return json(request, pin ? 403 : 401, { ok: false, error: pin ? "wrong parent PIN" : "parent PIN required" });
  }

  const nowIso = new Date().toISOString();
  const id = "reset:" + crypto.randomUUID();
  await env.DB.prepare(
    "INSERT INTO reading_events (id, reader, chapter_id, event_type, device_id, occurred_at, received_at) VALUES (?1, ?2, ?3, 'chapter_reset', ?4, ?5, ?5)"
  ).bind(id, reader, chapterId, deviceId ?? null, nowIso).run();
  return json(request, 200, { ok: true, reader, chapterId, resetAt: nowIso });
}

// Founding Family Waitlist from the final /setup screen.
// Stores only the parent's email, home region, story language, and age tiers. Never a child's name.
const WAITLIST_TABLE_SQL = "CREATE TABLE IF NOT EXISTS waitlist_signups (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, region TEXT, target_language TEXT, age_tiers TEXT, created_at TEXT NOT NULL)";
const WAITLIST_REGIONS = new Set(["SG", "HK", "MY", "ID", "TH"]);
const WAITLIST_LANGUAGES = new Set(["zh-Hans", "zh-Hant", "en", "ms", "id", "th"]);
const WAITLIST_AGE_TIERS = new Set(["5-6", "7-8", "9-10", "11-12"]);

function isWaitlistEmail(value) {
  return typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

// Waitlist signups go to the dedicated WAITLIST_DB when it is bound, so waitlist emails stay
// separate from the family progress database. Setups with a single D1 binding fall back to DB.
function waitlistDb(env) {
  return (env && (env.WAITLIST_DB || env.DB)) || null;
}

const WAITLIST_RATE_TABLE_SQL = "CREATE TABLE IF NOT EXISTS waitlist_rate_limits (ip_hash TEXT NOT NULL, hour_bucket TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (ip_hash, hour_bucket))";
const MAX_WAITLIST_PER_IP_PER_HOUR = 5;
let waitlistReady = false;

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return toHex(digest);
}

// Make sure the waitlist table exists, duplicate emails are merged, and email is unique.
async function ensureWaitlistTables(db) {
  if (waitlistReady) return;
  await db.prepare(WAITLIST_TABLE_SQL).run();
  try {
    await db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_waitlist_email ON waitlist_signups (email)").run();
  } catch {
    // Older rows may hold duplicate emails. Keep the first signup for each email, then add the unique index.
    await db.prepare("DELETE FROM waitlist_signups WHERE id NOT IN (SELECT MIN(id) FROM waitlist_signups GROUP BY email)").run();
    await db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_waitlist_email ON waitlist_signups (email)").run();
  }
  await db.prepare(WAITLIST_RATE_TABLE_SQL).run();
  waitlistReady = true;
}

// Returns true when this hashed IP is over the hourly limit. Raw IPs are never stored.
async function waitlistRateLimited(request, db) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const ipHash = await sha256Hex("waitlist:" + ip);
  const bucket = new Date().toISOString().slice(0, 13);
  await db.prepare(
    "INSERT INTO waitlist_rate_limits (ip_hash, hour_bucket, count) VALUES (?1, ?2, 1) ON CONFLICT(ip_hash, hour_bucket) DO UPDATE SET count = count + 1"
  ).bind(ipHash, bucket).run();
  const row = await db.prepare("SELECT count FROM waitlist_rate_limits WHERE ip_hash = ?1 AND hour_bucket = ?2").bind(ipHash, bucket).first();
  if (Math.random() < 0.05) {
    const cutoff = new Date(Date.now() - 2 * 3600 * 1000).toISOString().slice(0, 13);
    try { await db.prepare("DELETE FROM waitlist_rate_limits WHERE hour_bucket < ?1").bind(cutoff).run(); } catch { /* ignore */ }
  }
  return (row?.count ?? 1) > MAX_WAITLIST_PER_IP_PER_HOUR;
}

async function handleWaitlist(request, env) {
  const origin = request.headers.get("Origin");
  // Browser calls from the setup page always carry an allowed Origin. Foreign or missing origins are refused.
  if (!origin || !allowedOrigin(origin)) return json(request, 403, { ok: false, error: "origin not allowed" });
  const len = Number(request.headers.get("Content-Length") || "0");
  if (len > 2000) return json(request, 413, { ok: false, error: "too large" });
  const text = await readBodyCapped(request, 2000);
  if (text === null) return json(request, 413, { ok: false, error: "too large" });
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    return json(request, 400, { ok: false, error: "invalid json" });
  }
  const email = body && typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!isWaitlistEmail(email)) return json(request, 400, { ok: false, error: "invalid email" });
  const region = body && WAITLIST_REGIONS.has(body.region) ? body.region : null;
  const targetLanguage = body && WAITLIST_LANGUAGES.has(body.targetLanguage) ? body.targetLanguage : null;
  const tiers = body && Array.isArray(body.ageTiers) ? body.ageTiers : [];
  const ageTiers = [...new Set(tiers.filter((t) => WAITLIST_AGE_TIERS.has(t)))].join(",") || null;
  const db = waitlistDb(env);
  if (!db) return json(request, 200, { ok: true, saved: false, mode: "local" });
  try {
    await ensureWaitlistTables(db);
    if (await waitlistRateLimited(request, db)) return json(request, 429, { ok: false, error: "too many signups, try later" });
    const result = await db.prepare(
      "INSERT INTO waitlist_signups (email, region, target_language, age_tiers, created_at) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(email) DO NOTHING"
    ).bind(email, region, targetLanguage, ageTiers, new Date().toISOString()).run();
    const inserted = (result?.meta?.changes ?? 1) > 0;
    if (!inserted) return json(request, 200, { ok: true, saved: true, alreadyJoined: true });
    return json(request, 200, { ok: true, saved: true });
  } catch {
    // Never show a parent an error for joining the waitlist.
    return json(request, 200, { ok: true, saved: false, mode: "local" });
  }
}

async function handleApi(request, env, url, ctx) {
  const path = url.pathname.slice(4).replace(/\/+$/, "") || "/";
  try {
    if (request.method === "OPTIONS") return withSecurityHeaders(new Response(null, { status: 204, headers: corsHeaders(request) }));
    if (path === "/" && request.method === "GET") return json(request, 200, { ok: true, service: "my-language-adventure-progress-api" });
    if (path === "/events" && request.method === "POST") return await handlePost(request, env, ctx);
    if (path === "/waitlist" && request.method === "POST") return await handleWaitlist(request, env);
    if (path === "/reader-state" && request.method === "GET") return await handleReaderState(request, env, url);
    if (path === "/story-link" || path.startsWith("/story-link/")) {
      if (request.method !== "GET" && request.method !== "HEAD") return json(request, 405, { ok: false, error: "method not allowed" });
      let token = "";
      try { token = path === "/story-link" ? "" : decodeURIComponent(path.slice("/story-link/".length)); } catch { token = ""; }
      return await handleStoryLink(request, env, token);
    }
    if (path === "/reset" && request.method === "POST") return await handleReset(request, env);
    if (path === "/verify-pin" && request.method === "POST") return await handleVerifyPin(request, env);
    if (path === "/change-pin" && request.method === "POST") return await handleChangePin(request, env);
    if (path === "/region" && (request.method === "GET" || request.method === "HEAD")) return handleRegion(request);
    if (path === "/digest-preference" && (request.method === "GET" || request.method === "POST")) return await handleDigestPreference(request, env, url);
    if ((path === "/summary" || path === "/events") && request.method === "GET") {
      if (!(await authorized(request, env))) return json(request, 401, { ok: false, error: "unauthorized" });
      return path === "/summary" ? await handleSummary(request, env, url) : await handleEvents(request, env, url);
    }
    if (path === "/events/test" && request.method === "DELETE") {
      if (!(await authorized(request, env))) return json(request, 401, { ok: false, error: "unauthorized" });
      const r = await env.DB.prepare("DELETE FROM reading_events WHERE reader = 'test'").run();
      const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM reading_events WHERE reader = 'test'").first();
      return json(request, 200, { ok: true, deleted: r.meta?.changes ?? null, remainingTestRows: left?.n ?? null });
    }
    return json(request, 404, { ok: false, error: "not found" });
  } catch {
    return json(request, 500, { ok: false, error: "server error" });
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    selfOrigin = url.origin;
    allowLocalhostCors = Boolean(env && env.ALLOW_LOCALHOST_CORS === "1");
    const isApi = url.pathname === "/api" || url.pathname.startsWith("/api/");
    if (isApi) {
      await ensureEventsTable(env);
      return handleApi(request, env, url, ctx);
    }

    if (url.pathname === "/robots.txt") {
      return withSecurityHeaders(new Response("User-agent: *\nDisallow: /\n", {
        status: 200,
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
      }));
    }
    const asset = await env.ASSETS.fetch(request);
    // The live chapter catalog must never be cached, so the ready banner sees new chapters at once.
    if (url.pathname === "/catalog.json") return withSecurityHeaders(asset, { "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8" });
    return withSecurityHeaders(asset);
  },
};
