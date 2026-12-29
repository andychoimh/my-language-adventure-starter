// Daily 9 PM read-only progress stock-take for a self-hosted Family website.
//
// Parent Reading Note emails are not part of the Family website flow. Families on the
// self-hosted paths use their own AI app, and nothing here sends email. The digest fields
// stay in the JSON report only so older saved preferences and tests keep working, and the
// human-readable output below no longer prints a digest.
// Usage: node scripts/daily-stocktake.mjs [--date YYYY-MM-DD] [--dry-run] [--summary-file path] [--json]
//        node scripts/daily-stocktake.mjs --mark-digest-sent [--date YYYY-MM-DD]
//
// --mark-digest-sent ONLY records lastDigestSentDate in .last-daily-stocktake.json (default: today in
// SGT) and exits. Run it strictly after a confirmed parent email send. Generating a digest never
// marks it as sent, so a failed send can be retried.
//
// Strictly read-only toward chapters: NEVER generates chapters.
// Updates .last-daily-stocktake.json every night (unless --dry-run), even when cadence === 'paused'.
// Ops alerts fire ONLY when a reader has MISSING_SEGMENT or the progress API fails.
// Parent email digests follow a fixed Asia/Singapore schedule (twice_weekly = Wed & Sun, weekly = Sun, paused = never).

import { createHmac } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { analyseSegment } from './segment-status.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_ORIGIN = 'https://your-family-adventure.pages.dev'
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const WEEKDAY_LABELS = { sun: 'Sun', mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat' }
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function todaySgtDate(now = new Date()) {
  const sgt = new Date(now.getTime() + 8 * 3600 * 1000)
  return sgt.toISOString().slice(0, 10)
}

export function sgtWeekdayOf(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number)
  if (!y || !m || !d) throw new Error('Invalid --date (expected YYYY-MM-DD): ' + dateStr)
  const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return WEEKDAYS[utcDay]
}

export function formatFriendlyDate(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number)
  const wd = WEEKDAY_LABELS[sgtWeekdayOf(dateStr)]
  const mon = MONTH_LABELS[m - 1] || String(m)
  return `${wd}, ${d} ${mon} ${y}`
}

export function isDigestDueForDate(cadence, dateStr) {
  const wd = sgtWeekdayOf(dateStr)
  if (cadence === 'twice_weekly') return wd === 'wed' || wd === 'sun'
  if (cadence === 'weekly') return wd === 'sun'
  return false
}

export function computeActivityBucket(lastCompletedAt, dateStr) {
  if (!lastCompletedAt) return 'paused'
  const lastMs = Date.parse(lastCompletedAt)
  if (Number.isNaN(lastMs)) return 'paused'
  // Compare against 21:00 SGT (13:00 UTC) on dateStr.
  const [y, m, d] = dateStr.split('-').map(Number)
  const refMs = Date.UTC(y, m - 1, d, 13, 0, 0)
  const diffDays = (refMs - lastMs) / (24 * 3600 * 1000)
  if (diffDays <= 3) return 'active'
  if (diffDays <= 7) return 'quiet_4d'
  return 'paused'
}

// Preference links are signed with DIGEST_PREF_SECRET, separate from the outbound webhook key,
// and carry a signed expiry (Unix seconds) so forwarded or logged links stop working.
export const DIGEST_LINK_TTL_SECONDS = 30 * 24 * 3600
export const VALID_CADENCES = ['twice_weekly', 'weekly', 'paused']
export const PREF_READ_ERROR_REASON = 'Unable to read parent digest preference; skipping email to avoid messaging a paused parent'

export function digestLinkExpiry(nowMs = Date.now()) {
  return Math.floor(nowMs / 1000) + DIGEST_LINK_TTL_SECONDS
}

export function signDigestPreferenceNode(secret, family, cadence, exp) {
  if (!secret) return ''
  return createHmac('sha256', secret).update(`digest-pref:${family}:${cadence}:${exp}`).digest('hex')
}

export function signPreferenceLinks(origin, secret, family = 'default', exp = digestLinkExpiry()) {
  const cleanOrigin = String(origin || DEFAULT_ORIGIN).replace(/\/+$/, '')
  const out = {}
  for (const cadence of VALID_CADENCES) {
    const sig = signDigestPreferenceNode(secret, family, cadence, exp)
    // Unsigned links only ever appear in a --dry-run preview when DIGEST_PREF_SECRET is missing.
    out[cadence] = sig
      ? `${cleanOrigin}/api/digest-preference?family=${encodeURIComponent(family)}&cadence=${cadence}&exp=${exp}&sig=${sig}`
      : `${cleanOrigin}/api/digest-preference?family=${encodeURIComponent(family)}&cadence=${cadence}&exp=${exp}&sig=preview-unsigned`
  }
  return out
}

// Returns the trimmed secret, or '' when it is not set. Never throws.
export function optionalDigestPrefSecret(env = process.env) {
  return typeof env.DIGEST_PREF_SECRET === 'string' ? env.DIGEST_PREF_SECRET.trim() : ''
}

export function readDigestPrefSecret(env = process.env) {
  const secret = typeof env.DIGEST_PREF_SECRET === 'string' ? env.DIGEST_PREF_SECRET.trim() : ''
  if (!secret) {
    throw new Error('DIGEST_PREF_SECRET is not set. Set it in the environment before building parent reading note links (it is separate from the webhook key).')
  }
  return secret
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function pickLabelFor(chapter, pickId) {
  if (!chapter || !pickId) return null
  const match = (chapter.chapter2Choices || []).find((c) => c.id === pickId)
  return match ? { title: match.title, blurb: match.blurb || '' } : null
}

function dinnerSparkFor(readerKey, chapter, pickInfo) {
  if (!chapter) {
    return readerKey === 'lammy'
      ? 'Ask what kind of mystery clue she would want to find first when she opens Chapter 1.'
      : 'Ask what kind of dinosaur companion he would want to meet when he opens Chapter 1.'
  }
  if (pickInfo) {
    return readerKey === 'lammy'
      ? `Ask why she picked "${pickInfo.title}" for the next turn, and what she thinks might go wrong if she rushes in.`
      : `Ask why he picked "${pickInfo.title}" next, and let him act out how Tuantuan should handle it.`
  }
  return readerKey === 'lammy'
    ? `Ask which moment in "${chapter.title}" surprised her most and what she would have done differently.`
    : `Ask him to show you his favourite word from "${chapter.title}" and tell you that scene in his own words.`
}

const SKIP_HIGHLIGHT_WORDS = new Set([
  '的', '了', '地', '得', '一', '有', '在', '是', '我', '你', '他', '她', '它', '们', '我们',
  '没', '就', '去', '找', '来', '叫', '说', '看', '把', '被', '和', '与', '很', '都', '也',
  '一条', '一颗', '一座', '一只', '一个', '路', '小猪', '小羊', '阿乐', '团团',
])

function highlightWords(words) {
  const meaningful = words.filter((w) => w.length >= 2 && !SKIP_HIGHLIGHT_WORDS.has(w))
  return (meaningful.length ? meaningful : words).slice(0, 3)
}

function pronounFor(reader) {
  return reader === 'lammy' ? 'She' : reader === 'piggy' ? 'He' : 'They'
}

function rhythmPhrase(bucket) {
  if (bucket === 'active') return 'read recently and kept a steady pace'
  if (bucket === 'quiet_4d') return 'had a few quiet days since the last chapter, with no rush to jump back in'
  return 'had a quiet stretch lately, and the next chapter is waiting whenever they feel ready'
}

function renderChildTextBlock(child) {
  const name = child.childName
  const storyLine = child.latestCompletedChapter
    ? child.lastLockedPickLabel
      ? `${name} finished ${child.latestCompletedTitle} and chose "${child.lastLockedPickLabel}" for what happens next.`
      : `${name} finished ${child.latestCompletedTitle}.`
    : `${name} has Chapter 1 ready to open whenever the time feels right.`

  let wordsLine
  const pron = pronounFor(child.reader)
  if (child.tappedWordsLatest.length > 0) {
    const shown = highlightWords(child.tappedWordsLatest).join(', ')
    wordsLine = `${pron} ${rhythmPhrase(child.activityBucket)}, and tapped ${shown} to check the meaning.`
  } else if (child.targetWords.length > 0 && child.latestCompletedChapter) {
    const shown = child.targetWords.slice(0, 3).join(', ')
    wordsLine = `${pron} ${rhythmPhrase(child.activityBucket)} with no tapped lookups logged in the latest chapter (target phrases: ${shown}).`
  } else {
    wordsLine = `${pron} ${rhythmPhrase(child.activityBucket)}.`
  }

  return `${storyLine} ${wordsLine}\nDinner-table spark: ${child.dinnerTableSpark}`
}

function renderEmailHtml({ dateLabel, children, links, cadence }) {
  const childCards = children.map((child) => {
    const name = escapeHtml(child.childName)
    const statusBadge = child.currentChapterTitle
      ? `Up next: ${escapeHtml(child.currentChapterTitle)}`
      : child.latestCompletedChapter ? 'Caught up for now' : 'Ready for next pick'
    const storyLine = child.latestCompletedChapter
      ? child.lastLockedPickLabel
        ? `${name} finished <strong>${escapeHtml(child.latestCompletedTitle)}</strong> and chose <strong>${escapeHtml(child.lastLockedPickLabel)}</strong> for what happens next.`
        : `${name} finished <strong>${escapeHtml(child.latestCompletedTitle)}</strong>.`
      : `${name} has Chapter 1 ready to open whenever the time feels right.`

    let wordsLine
    const pron = pronounFor(child.reader)
    if (child.tappedWordsLatest.length > 0) {
      const shown = escapeHtml(highlightWords(child.tappedWordsLatest).join(', '))
      wordsLine = `${pron} ${escapeHtml(rhythmPhrase(child.activityBucket))}, and tapped <strong>${shown}</strong> to check the meaning.`
    } else if (child.targetWords.length > 0 && child.latestCompletedChapter) {
      const shown = escapeHtml(child.targetWords.slice(0, 3).join(', '))
      wordsLine = `${pron} ${escapeHtml(rhythmPhrase(child.activityBucket))} with no tapped lookups logged in the latest chapter (target phrases: ${shown}).`
    } else {
      wordsLine = `${pron} ${escapeHtml(rhythmPhrase(child.activityBucket))}.`
    }

    return `
      <div style="background:#ffffff;border:1px solid #e7dfd0;border-radius:14px;padding:18px 20px;margin:0 0 16px;">
        <div style="margin:0 0 8px;">
          <span style="font-size:17px;font-weight:700;color:#1f4e5f;">${name}</span>
          <span style="display:inline-block;margin-left:8px;padding:3px 9px;border-radius:999px;background:#f3efe6;color:#5c6b70;font-size:12px;font-weight:600;">${statusBadge}</span>
        </div>
        <p style="margin:0 0 8px;font-size:15px;color:#2c363a;line-height:1.55;">${storyLine} ${wordsLine}</p>
        <p style="margin:0;padding:10px 12px;background:#f7f4ec;border-radius:10px;font-size:14px;color:#3d484d;line-height:1.5;">
          <strong style="color:#1f4e5f;">Dinner-table spark:</strong> ${escapeHtml(child.dinnerTableSpark)}
        </p>
      </div>`
  }).join('')

  const btnStyle = (active) => active
    ? 'display:inline-block;padding:9px 14px;border-radius:999px;background:#1f4e5f;color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;margin:4px 6px 4px 0;'
    : 'display:inline-block;padding:9px 14px;border-radius:999px;background:#f3efe6;color:#1f4e5f;border:1px solid #d9d1c2;text-decoration:none;font-size:13px;font-weight:600;margin:4px 6px 4px 0;'

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>My Language Adventure · Reading Note</title>
</head>
<body style="margin:0;padding:20px;background:#faf7f0;color:#222222;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:580px;margin:0 auto;">
    <p style="margin:0 0 4px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#6c7a80;font-weight:700;">My Language Adventure</p>
    <h1 style="margin:0 0 6px;font-size:22px;color:#1f4e5f;">Parent Reading Note</h1>
    <p style="margin:0 0 18px;font-size:14px;color:#5c6b70;">${escapeHtml(dateLabel)} · Warm story check-in, no scores or streaks</p>
    ${childCards}
    <div style="background:#ffffff;border:1px solid #e7dfd0;border-radius:14px;padding:16px 20px;margin:18px 0 0;">
      <p style="margin:0 0 8px;font-size:13px;font-weight:600;color:#5c6b70;">Tap any option below and confirm on the next page to update your preference:</p>
      <div>
        <a href="${escapeHtml(links.twice_weekly)}" style="${btnStyle(cadence === 'twice_weekly')}">Twice a week (Wed &amp; Sun)</a>
        <a href="${escapeHtml(links.weekly)}" style="${btnStyle(cadence === 'weekly')}">Once a week (Sun)</a>
        <a href="${escapeHtml(links.paused)}" style="${btnStyle(cadence === 'paused')}">Pause notes</a>
      </div>
      <p style="margin:12px 0 0;font-size:12px;color:#7a858a;line-height:1.5;">
        Pausing only stops these email notes. The quiet 9:00 PM SGT background check stays on so every chapter remains ready.
      </p>
    </div>
  </div>
</body>
</html>`
}

export function buildStocktakeReport({ summary, chaptersByProfile, dateStr, signingSecret = '', apiOrigin = DEFAULT_ORIGIN, lastDigestSentDate = null, linkExp = digestLinkExpiry() }) {
  // Fail safe: only trust an explicitly stored, known cadence. Anything missing, invalid or
  // flagged as a read error means we skip the email rather than risk messaging a paused parent.
  const rawPref = summary?.digestPreference
  const prefReadable = Boolean(summary) && summary.digestPreferenceError !== true && Boolean(rawPref) &&
    typeof rawPref === 'object' && rawPref.error !== true && VALID_CADENCES.includes(rawPref.cadence)
  const pref = prefReadable ? rawPref : {
    familyId: rawPref?.familyId || 'default',
    cadence: 'unknown',
    days: [],
    localTime: rawPref?.localTime || '21:00',
    timezone: rawPref?.timezone || 'Asia/Singapore',
    updatedAt: rawPref?.updatedAt || null,
  }
  const familyId = pref.familyId || 'default'
  const cadence = pref.cadence
  const readers = {}
  const missingReaders = []

  const readerIds = Object.keys(chaptersByProfile).filter((r) => (chaptersByProfile[r] || []).length > 0)
  for (const reader of readerIds) {
    const list = chaptersByProfile[reader] || []
    const byId = new Map(list.map((c) => [c.id, c]))
    const sr = summary?.readers?.[reader] || {}
    const seg = analyseSegment(reader, list, sr)
    const latestComp = sr.latestCompletion || null
    const latestCh = seg.latestCompletedChapter ? byId.get(seg.latestCompletedChapter) : null
    const pickInfo = pickLabelFor(latestCh, seg.tomorrowPick)
    // Never show the last completed chapter as "Up next". With nothing unread ahead, say caught up.
    const nextChId = seg.segmentChaptersAhead[0] || (seg.latestCompletedChapter ? null : (list[0]?.id ?? null))
    const nextCh = nextChId ? byId.get(nextChId) : null

    const tappedLatest = [...new Set(
      (sr.tappedWords?.byChapter?.[seg.latestCompletedChapter] || latestComp?.stumbleWords || [])
        .filter((w) => typeof w === 'string' && w.trim())
    )]
    const tappedAll = [...new Set(
      (sr.tappedWords?.all || tappedLatest).filter((w) => typeof w === 'string' && w.trim())
    )]
    const targetWords = Array.isArray(latestCh?.keyWords) ? latestCh.keyWords : []
    const tappedSet = new Set(tappedLatest)
    const assumedKnownWords = targetWords.filter((w) => !tappedSet.has(w))
    const activityBucket = computeActivityBucket(latestComp?.completedAt || null, dateStr)

    if (seg.segmentStatus === 'MISSING_SEGMENT') missingReaders.push(reader)

    readers[reader] = {
      reader,
      childName: list[0]?.childName || (reader === 'lammy' ? 'Lammy' : 'Piggy'),
      chineseName: list[0]?.chineseName || '',
      latestCompletedChapter: seg.latestCompletedChapter,
      latestCompletedTitle: latestCh?.title || seg.latestCompletedChapter || null,
      lastCompletedAt: latestComp?.completedAt || null,
      lastCompletedAtSgt: latestComp?.completedAtSgt || null,
      lastLockedPick: seg.tomorrowPick,
      lastLockedPickLabel: pickInfo?.title || seg.tomorrowPick || null,
      currentChapterId: nextChId,
      currentChapterTitle: nextCh ? (nextCh.title || nextChId) : null,
      upNextLabel: nextCh ? (nextCh.title || nextChId) : (seg.latestCompletedChapter ? 'Caught up for now' : null),
      segmentStatus: seg.segmentStatus,
      decisionChapterAhead: seg.decisionChapterAhead,
      segmentChaptersAhead: seg.segmentChaptersAhead,
      pickMismatch: seg.pickMismatch,
      activityBucket,
      tappedWordsLatest: tappedLatest,
      tappedWordsAll: tappedAll,
      targetWords,
      assumedKnownWords,
      recallPassed: latestComp?.recallPassed ?? null,
      dinnerTableSpark: dinnerSparkFor(reader, latestCh, pickInfo),
    }
  }

  const reasons = []
  if (missingReaders.length > 0) reasons.push(`Missing segment after locked pick for: ${missingReaders.join(', ')}`)
  if (!prefReadable) reasons.push(PREF_READ_ERROR_REASON)
  const alreadySentToday = Boolean(lastDigestSentDate) && lastDigestSentDate === dateStr
  const digestDue = prefReadable && !alreadySentToday && isDigestDueForDate(cadence, dateStr)
  const alertNeeded = reasons.length > 0
  const alertReason = alertNeeded ? reasons.join('; ') : null
  const preferenceLinks = signPreferenceLinks(apiOrigin, signingSecret, familyId, linkExp)

  let digestNote = null
  let emailSubject = null
  let emailText = null
  let emailHtml = null

  if (digestDue) {
    const dateLabel = formatFriendlyDate(dateStr)
    const childList = readerIds.map((id) => readers[id]).filter(Boolean)
    const blocks = childList.map(renderChildTextBlock)
    digestNote = `My Language Adventure · Parent Reading Note (${dateLabel})\n\n${blocks.join('\n\n')}`
    emailSubject = `My Language Adventure: Reading note for ${childList.map((c) => c.childName).join(' and ') || 'your reader'} (${dateLabel})`
    emailText = [
      `My Language Adventure: Parent Reading Note (${dateLabel})`,
      '',
      ...blocks.flatMap((b) => [b, '']),
      'Tap any option below and confirm on the next page to update your preference:',
      `- Twice a week (Wed & Sun): ${preferenceLinks.twice_weekly}`,
      `- Once a week (Sun): ${preferenceLinks.weekly}`,
      `- Pause notes: ${preferenceLinks.paused}`,
      '',
      'Pausing only stops these email notes. The quiet 9:00 PM SGT background check stays on so every chapter remains ready.',
    ].join('\n')
    emailHtml = renderEmailHtml({ dateLabel, children: childList, links: preferenceLinks, cadence })
  }

  return {
    checkedAt: new Date().toISOString(),
    dateSgt: dateStr,
    weekdaySgt: sgtWeekdayOf(dateStr),
    digestPreference: {
      familyId,
      cadence,
      days: pref.days || [],
      localTime: pref.localTime || '21:00',
      timezone: pref.timezone || 'Asia/Singapore',
      updatedAt: pref.updatedAt || null,
    },
    alertNeeded,
    alertReason,
    digestDue,
    alreadySentToday,
    digestPreferenceError: !prefReadable,
    readers,
    preferenceLinks,
    digestNote,
    emailSubject,
    emailText,
    emailHtml,
  }
}

async function loadChapters() {
  const { createServer } = await import('vite')
  const server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' })
  try {
    const mod = await server.ssrLoadModule('/src/data/chapters/index.ts')
    return mod.chaptersByProfile
  } finally {
    await server.close()
  }
}

const STATE_FILE = '.last-daily-stocktake.json'

function statePathFor(rootDir) {
  return join(rootDir, STATE_FILE)
}

export function readStocktakeState(rootDir = root) {
  const statePath = statePathFor(rootDir)
  try { return existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : {} } catch { return {} }
}

export function isValidDateStr(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || ''))) return false
  const [y, m, d] = String(dateStr).split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

// Post-send marker: only updates lastDigestSentDate, keeps every other snapshot field, sends nothing.
export function markDigestSent(dateStr = todaySgtDate(), rootDir = root) {
  if (!isValidDateStr(dateStr)) throw new Error('Invalid --date (expected YYYY-MM-DD): ' + dateStr)
  const previous = readStocktakeState(rootDir)
  const next = { ...(previous && typeof previous === 'object' ? previous : {}), lastDigestSentDate: dateStr }
  writeFileSync(statePathFor(rootDir), JSON.stringify(next, null, 2) + '\n')
  return next
}

async function loadSummaryAndConfig(summaryFile) {
  const cfgPath = join(root, '.progress-api.json')
  const cfg = existsSync(cfgPath) ? JSON.parse(readFileSync(cfgPath, 'utf8')) : {}
  const apiOrigin = cfg.apiBase ? new URL(cfg.apiBase).origin : DEFAULT_ORIGIN

  if (summaryFile) {
    const summary = JSON.parse(readFileSync(summaryFile, 'utf8'))
    return { summary, apiOrigin }
  }
  if (!cfg.apiBase || !cfg.readToken) throw new Error('Missing apiBase or readToken in .progress-api.json')
  const res = await fetch(cfg.apiBase.replace(/\/+$/, '') + '/summary', {
    headers: { Authorization: 'Bearer ' + cfg.readToken },
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw new Error('GET /summary failed with HTTP ' + res.status)
  const summary = await res.json()
  return { summary, apiOrigin }
}

// DIGEST_PREF_SECRET is only needed when a parent email with signed preference links is actually
// built for a real send. Non-digest nights never read it. A --dry-run without it still succeeds
// in preview mode with unsigned placeholder links. A real digest-due run without it throws.
export function resolveSigningSecret({ digestDue, dryRun, env = process.env }) {
  // Not due: use the secret if present to sign links, but never require it.
  if (!digestDue) return { signingSecret: optionalDigestPrefSecret(env), previewMode: false }
  const secret = optionalDigestPrefSecret(env)
  if (secret) return { signingSecret: secret, previewMode: false }
  if (dryRun) return { signingSecret: '', previewMode: true }
  return { signingSecret: readDigestPrefSecret(env), previewMode: false }
}

export async function runStocktake({ dateStr = todaySgtDate(), dryRun = false, summaryFile = null, env = process.env, rootDir = root, chaptersByProfile = null } = {}) {
  if (!isValidDateStr(dateStr)) throw new Error('Invalid --date (expected YYYY-MM-DD): ' + dateStr)
  const chapters = chaptersByProfile || await loadChapters()
  const { summary, apiOrigin } = await loadSummaryAndConfig(summaryFile)
  const previous = readStocktakeState(rootDir)
  const lastDigestSentDate = typeof previous.lastDigestSentDate === 'string' ? previous.lastDigestSentDate : null

  // First pass without links tells us whether a digest is due tonight.
  const probe = buildStocktakeReport({ summary, chaptersByProfile: chapters, dateStr, signingSecret: '', apiOrigin, lastDigestSentDate })
  const { signingSecret, previewMode } = resolveSigningSecret({ digestDue: probe.digestDue, dryRun, env })
  const report = signingSecret
    ? buildStocktakeReport({ summary, chaptersByProfile: chapters, dateStr, signingSecret, apiOrigin, lastDigestSentDate })
    : probe
  report.previewMode = previewMode
  if (previewMode) report.previewNote = 'Preview mode: DIGEST_PREF_SECRET is not set, so the preference links are unsigned placeholders and will not work.'

  if (!dryRun) {
    // Store silent background snapshot without secrets or signed URLs. Never touches lastDigestSentDate:
    // only --mark-digest-sent, called after a confirmed send, records that a digest went out.
    const snapshot = {
      checkedAt: report.checkedAt,
      dateSgt: report.dateSgt,
      weekdaySgt: report.weekdaySgt,
      digestPreference: report.digestPreference,
      alertNeeded: report.alertNeeded,
      alertReason: report.alertReason,
      digestDue: report.digestDue,
      lastDigestSentDate,
      readers: report.readers,
    }
    writeFileSync(statePathFor(rootDir), JSON.stringify(snapshot, null, 2) + '\n')
  }
  return report
}

async function main() {
  const args = process.argv.slice(2)
  const dateIdx = args.indexOf('--date')
  const dateStr = dateIdx >= 0 ? args[dateIdx + 1] : todaySgtDate()

  if (args.includes('--record-sent')) {
    throw new Error('--record-sent was removed because generation must never mark a digest as sent. After a confirmed email send, run: node scripts/daily-stocktake.mjs --mark-digest-sent [--date YYYY-MM-DD]')
  }
  if (args.includes('--mark-digest-sent')) {
    const next = markDigestSent(dateStr)
    console.log(`Marked parent reading note as sent for ${next.lastDigestSentDate} (SGT).`)
    return
  }

  const dryRun = args.includes('--dry-run')
  const jsonOnly = args.includes('--json')
  const summaryIdx = args.indexOf('--summary-file')
  const summaryFile = summaryIdx >= 0 ? args[summaryIdx + 1] : null

  const report = await runStocktake({ dateStr, dryRun, summaryFile })

  if (jsonOnly) {
    console.log(JSON.stringify(report, null, 2))
    return
  }

  console.log(`Daily 9 PM Read-Only Stock-Take (${report.dateSgt} SGT, ${report.weekdaySgt})`)
  console.log(`Digest preference: ${report.digestPreference.cadence} | digestDue: ${report.digestDue} | alertNeeded: ${report.alertNeeded}${report.alreadySentToday ? ' | already sent today' : ''}`)
  if (report.previewMode) console.log(report.previewNote)
  if (report.alertNeeded) console.log(`Alert: ${report.alertReason}`)
  for (const r of Object.values(report.readers)) {
    console.log(`\n[${r.childName}] segment=${r.segmentStatus} | activity=${r.activityBucket} | last=${r.latestCompletedChapter || 'none'} | pick=${r.lastLockedPick || 'none'} | next=${r.currentChapterId || r.upNextLabel || 'none'}`)
    console.log(`  tappedWords: ${r.tappedWordsLatest.length ? r.tappedWordsLatest.join(', ') : '(none logged)'}`)
  }
}

const isEntry = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url
if (isEntry) {
  main().catch((err) => {
    console.error('Stock-take failed:', err?.message || String(err))
    process.exit(1)
  })
}
