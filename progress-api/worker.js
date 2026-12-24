// family-progress-api: private reading-progress log for the home storybook.
// POST /events is open to the storybook origin only (write-only, validated, size-limited).
// GET /summary, GET /events and DELETE /events/test need Authorization: Bearer <READ_TOKEN>.

const SITE_ORIGINS = new Set(["https://your-family-adventure.pages.dev"]);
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

function allowedOrigin(origin) {
  if (!origin) return null;
  if (SITE_ORIGINS.has(origin)) return origin;
  if (/^https:\/\/[a-z0-9-]+\.your-family-adventure\.pages\.dev$/.test(origin)) return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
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
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...corsHeaders(request) },
  });
}

async function authorized(request, env) {
  const header = request.headers.get("Authorization") || "";
  const m = header.match(/^Bearer\s+(.+)$/i);
  if (!m || !env.READ_TOKEN) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(m[1].trim())),
    crypto.subtle.digest("SHA-256", enc.encode(env.READ_TOKEN)),
  ]);
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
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

async function handlePost(request, env) {
  const origin = request.headers.get("Origin");
  if (origin && !allowedOrigin(origin)) return json(request, 403, { ok: false, error: "origin not allowed" });
  const len = Number(request.headers.get("Content-Length") || "0");
  if (len > MAX_BODY) return json(request, 413, { ok: false, error: "payload too large" });
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY) return json(request, 413, { ok: false, error: "payload too large" });
  let p;
  try { p = JSON.parse(text); } catch { return json(request, 400, { ok: false, error: "invalid JSON" }); }
  if (!p || typeof p !== "object" || Array.isArray(p)) return json(request, 400, { ok: false, error: "invalid payload" });

  const reader = typeof p.reader === "string" ? p.reader : "";
  const eventType = typeof p.eventType === "string" ? p.eventType : typeof p.event_type === "string" ? p.event_type : "";
  const chapterId = str(p.chapterId ?? p.chapter_id, 64);
  if (!READERS.has(reader)) return json(request, 400, { ok: false, error: "reader must be a short lowercase reader id, or test" });
  if (!EVENT_TYPES.has(eventType)) return json(request, 400, { ok: false, error: "invalid eventType" });
  if (!chapterId || !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(chapterId)) return json(request, 400, { ok: false, error: "invalid chapterId" });

  let stumble = p.stumbleWords ?? p.stumble_words ?? [];
  if (typeof stumble === "string") { try { stumble = JSON.parse(stumble); } catch { stumble = null; } }
  if (!Array.isArray(stumble)) return json(request, 400, { ok: false, error: "stumbleWords must be an array" });
  stumble = stumble
    .map((w) => (typeof w === "string" ? w : w && typeof w.text === "string" ? w.text : null))
    .filter((w) => w && w.length <= 20)
    .slice(0, 40);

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

  await env.DB.prepare(
    "INSERT INTO reading_events (id, reader, chapter_id, event_type, choice_id, reason_text, stumble_words, recall_passed, tomorrow_pick, diligence_note, device_id, occurred_at, received_at) " +
    "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13) " +
    "ON CONFLICT(id) DO UPDATE SET choice_id = excluded.choice_id, reason_text = excluded.reason_text, stumble_words = excluded.stumble_words, " +
    "recall_passed = excluded.recall_passed, tomorrow_pick = excluded.tomorrow_pick, diligence_note = excluded.diligence_note, " +
    "occurred_at = excluded.occurred_at, received_at = excluded.received_at"
  ).bind(id, reader, chapterId, eventType, choiceId, reasonText, JSON.stringify(stumble), recall, tomorrowPick, diligenceNote, deviceId, occurredAt, receivedAt).run();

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
    const completions = mine.filter((e) => e.eventType === "chapter_completed" || (e.eventType === "manual_sync" && e.diligenceNote && e.diligenceNote.includes('"completed":true')));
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
      startedChapters: [...new Set(starts.map((e) => e.chapterId))],
      lastEventAt: lastEvent ? lastEvent.receivedAt : null,
      lastEventType: lastEvent ? lastEvent.eventType : null,
    };
  }
  const sinceEvents = f.since ? rows.filter((e) => e.receivedAt >= f.since && (f.includeTest || e.reader !== "test")) : null;
  return json(request, 200, {
    ok: true,
    generatedAt: new Date().toISOString(),
    readers,
    eventsSince: sinceEvents ? sinceEvents.slice(-f.limit).reverse() : undefined,
    recentEvents: await recentEvents(env, { ...f, since: null }),
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    try {
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request) });
      if (path === "/" && request.method === "GET") return json(request, 200, { ok: true, service: "family-progress-api" });
      if (path === "/events" && request.method === "POST") return await handlePost(request, env);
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
  },
};
