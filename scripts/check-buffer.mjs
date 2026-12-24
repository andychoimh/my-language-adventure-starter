// Decision-point segment check for My Language Adventure.
// Usage: node scripts/check-buffer.mjs [--json] [--summary-file path]
// Reads .progress-api.json (never prints readToken), fetches GET <apiBase>/summary,
// inspects src/data/chapters/ for every configured reader, and prints each reader's segmentStatus
// (SEGMENT_COMPLETE, WAITING_FOR_PICK or MISSING_SEGMENT) plus, only for MISSING_SEGMENT,
// the segment manifest with 3 to 5 spaced stumble words per planned chapter.
// This script never generates chapters. Generation is triggered only by the instant
// completion webhook after a child locks a Tomorrow pick, and only for MISSING_SEGMENT.
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'
import { analyseSegment, chapterNumberOf, MAX_SEGMENT_CHAPTERS } from './segment-status.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const jsonOnly = args.includes('--json')
const fileIdx = args.indexOf('--summary-file')

async function loadChapters() {
  const { createServer } = await import('vite')
  const server = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' })
  try {
    const mod = await server.ssrLoadModule('/src/data/chapters/index.ts')
    const vis = await server.ssrLoadModule('/src/lib/chapterVisibility.ts')
    const sched = await server.ssrLoadModule('/src/lib/stumbleScheduler.ts')
    return { chaptersByProfile: mod.chaptersByProfile, filterVisibleChapters: vis.filterVisibleChapters, allocateStumbleWords: sched.allocateStumbleWords }
  } finally {
    await server.close()
  }
}

async function loadSummary() {
  if (fileIdx >= 0) return JSON.parse(readFileSync(args[fileIdx + 1], 'utf8'))
  const cfgPath = join(root, '.progress-api.json')
  if (!existsSync(cfgPath)) throw new Error('Missing .progress-api.json')
  const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'))
  const res = await fetch(cfg.apiBase.replace(/\/$/, '') + '/summary', { headers: { Authorization: 'Bearer ' + cfg.readToken } })
  if (!res.ok) throw new Error('summary HTTP ' + res.status)
  return res.json()
}

// PD-018 choice rhythm: read the reader's cadence lean from synced completion notes
// (choiceMode 'surprise' | 'chosen', optional cadenceAnswer and rhythmOverride) and turn it
// into a suggested segment length inside the 1 to 3 chapter band.
export const RHYTHM_SEGMENT = {
  'more-choices': { min: 1, max: 2, suggested: 2 },
  balanced: { min: 1, max: 3, suggested: 2 },
  'more-story': { min: 2, max: 3, suggested: 3 },
}

function noteOf(e) {
  if (!e || typeof e.diligenceNote !== 'string') return {}
  try {
    const parsed = JSON.parse(e.diligenceNote)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function choiceRhythmFor(summaryReader) {
  const completed = (summaryReader?.completedChapters ?? []).slice().sort((a, b) => (String(a.completedAt) < String(b.completedAt) ? -1 : 1))
  const modes = []
  const answers = []
  let override = 'auto'
  for (const e of completed) {
    const note = noteOf(e)
    const pick = e.tomorrowPick ?? e.tomorrowChoiceId ?? null
    if (pick) modes.push(note.choiceMode === 'surprise' ? 'surprise' : 'chosen')
    if (['more-choices', 'just-right', 'more-story', 'skip'].includes(note.cadenceAnswer)) answers.push(note.cadenceAnswer)
    if (['auto', 'more-choices', 'balanced', 'more-story'].includes(note.rhythmOverride)) override = note.rhythmOverride
  }
  let lean = 'balanced'
  if (override !== 'auto') lean = override
  else {
    let score = 0
    for (const m of modes.slice(-6)) score += m === 'surprise' ? 1 : -1
    for (const a of answers.filter((x) => x !== 'skip').slice(-4)) {
      if (a === 'more-story') score += 2
      if (a === 'more-choices') score -= 2
    }
    if (score >= 2) lean = 'more-story'
    else if (score <= -2) lean = 'more-choices'
  }
  return {
    override,
    lean,
    lockedDecisionPoints: modes.length,
    surprisePicks: modes.filter((m) => m === 'surprise').length,
    checkIns: answers.length,
    segmentChapters: RHYTHM_SEGMENT[lean],
  }
}

export function analyse(reader, list, summaryReader, helpers) {
  const { filterVisibleChapters, allocateStumbleWords } = helpers
  const numbered = list.map((c, i) => ({ c, n: chapterNumberOf(c, i) }))
  const completed = (summaryReader?.completedChapters ?? []).slice()
  const completedIds = new Set(completed.map((e) => e.chapterId))
  const byId = new Map(numbered.map((x) => [x.c.id, x]))

  const seg = analyseSegment(reader, list, summaryReader)

  // Progress map as the reader's device would hold it: tomorrow picks from synced completions.
  const progress = {}
  for (const e of completed) progress[e.chapterId] = { tomorrowPick: e.tomorrowPick ?? null, completedAt: 1 }
  const visible = filterVisibleChapters(list, progress)
  const visibleIds = new Set(visible.map((c) => c.id))
  const unread = visible.filter((c, i) => chapterNumberOf(c, i) > seg.latestCompletedNumber && !completedIds.has(c.id))

  // Manifest: only a MISSING_SEGMENT gets planned slots. Plan up to MAX_SEGMENT_CHAPTERS
  // chapters from the end of the chosen path; the writer stops at the decision-point chapter.
  const slots = []
  if (seg.segmentStatus === 'MISSING_SEGMENT' && seg.missingFrom) {
    const already = seg.segmentChaptersAhead.length
    const remaining = Math.max(1, MAX_SEGMENT_CHAPTERS - already)
    // Number slots straight after the end of the chosen path. If that id already exists
    // (for example another branch's chapter), suffix the locked pick instead of colliding.
    const existingIds = new Set(list.map((c) => c.id))
    for (let k = 1; k <= remaining; k++) {
      const n = seg.missingFrom.chapterNumber + k
      let id = `${reader}-ch${n}`
      if (existingIds.has(id)) id = `${id}-${(k === 1 && seg.missingFrom.lockedPick) || seg.tomorrowPick || 'next'}`
      existingIds.add(id)
      slots.push({
        chapterId: id,
        chapterNumber: n,
        parentChapterId: k === 1 ? seg.missingFrom.chapterId : slots[k - 2].chapterId,
        ...(k === 1 && seg.missingFrom.lockedPick ? { requiredTomorrowPick: seg.missingFrom.lockedPick } : {}),
        segmentPosition: k === remaining ? 'last possible chapter of this segment' : 'continue only if the previous chapter is not a decision point',
        reason: 'MISSING_SEGMENT: write until the next decision-point chapter inclusive, then pause',
      })
    }
  }

  const sources = completed
    .filter((e) => byId.has(e.chapterId))
    .map((e) => ({ chapterId: e.chapterId, chapterNumber: byId.get(e.chapterId).n, words: e.stumbleWords ?? [] }))
  const history = numbered
    .filter((x) => Array.isArray(x.c.recycledStumbleWords))
    .map((x) => ({ chapterId: x.c.id, chapterNumber: x.n, recycledStumbleWords: x.c.recycledStumbleWords }))
  const allocation = slots.length ? allocateStumbleWords(sources, history, slots) : {}
  const planned = numbered
    .filter((x) => x.n > seg.latestCompletedNumber && Array.isArray(x.c.recycledStumbleWords))
    .map((x) => ({ chapterId: x.c.id, visible: visibleIds.has(x.c.id), recycledStumbleWords: x.c.recycledStumbleWords }))

  const generationNeeded = seg.segmentStatus === 'MISSING_SEGMENT'
  const choiceRhythm = choiceRhythmFor(summaryReader)
  // Weight the manifest by the lean: keep at most the lean's max chapters, and when the reader
  // leans towards more story first, mark the first chapter as a continuation unless it must decide.
  const weightedSlots = slots.slice(0, Math.max(1, choiceRhythm.segmentChapters.max - (seg.segmentChaptersAhead?.length ?? 0)))
  if (choiceRhythm.lean === 'more-story' && weightedSlots.length > 1) {
    weightedSlots[0] = { ...weightedSlots[0], segmentPosition: weightedSlots[0].segmentPosition, rhythmHint: 'reader leans towards more story first: prefer a continuation here, decide at chapter 2 or 3' }
  }
  if (choiceRhythm.lean === 'more-choices' && weightedSlots.length) {
    weightedSlots[weightedSlots.length - 1] = { ...weightedSlots[weightedSlots.length - 1], rhythmHint: 'reader leans towards more choices: make a chapter a decision point by chapter 2' }
  }
  return {
    ...seg,
    choiceRhythm,
    generationNeeded,
    // Kept for older callers: true only when a locked pick is missing its segment.
    refillNeeded: generationNeeded,
    visibleChapters: visible.map((c) => c.id),
    hiddenBranchVariants: list.filter((c) => !visibleIds.has(c.id)).map((c) => c.id),
    unreadChaptersAhead: unread.map((c) => c.id),
    unreadCount: unread.length,
    recycledInReadyChapters: planned,
    nextSegmentManifest: weightedSlots.map((s) => ({ ...s, stumbleWords: allocation[s.chapterId] ?? [] })),
  }
}

async function main() {
  const helpers = await loadChapters()
  const summary = await loadSummary()
  const report = {
    checkedAt: new Date().toISOString(),
    rule: 'decision-point-bounded segments',
    readers: Object.keys(helpers.chaptersByProfile).filter((r) => (helpers.chaptersByProfile[r] || []).length > 0).map((r) => analyse(r, helpers.chaptersByProfile[r], summary.readers?.[r], helpers)),
  }
  report.generationNeeded = report.readers.some((r) => r.generationNeeded)

  if (jsonOnly) {
    console.log(JSON.stringify(report, null, 2))
    return
  }
  for (const r of report.readers) {
    console.log(`\n[${r.reader}] latest completed: ${r.latestCompletedChapter ?? 'none'} | tomorrowPick: ${r.tomorrowPick ?? 'none'}`)
    console.log(`  segment status: ${r.segmentStatus}`)
    console.log(`  choice rhythm: ${r.choiceRhythm.lean} (override: ${r.choiceRhythm.override}, surprise picks: ${r.choiceRhythm.surprisePicks}/${r.choiceRhythm.lockedDecisionPoints}) | suggested segment: ${r.choiceRhythm.segmentChapters.suggested} chapters (${r.choiceRhythm.segmentChapters.min} to ${r.choiceRhythm.segmentChapters.max})`)
    console.log(`  reason: ${r.reason}`)
    console.log(`  visible: ${r.visibleChapters.join(', ') || 'none'}`)
    if (r.hiddenBranchVariants.length) console.log(`  hidden branch variants: ${r.hiddenBranchVariants.join(', ')}`)
    console.log(`  unread ahead: ${r.unreadCount} (${r.unreadChaptersAhead.join(', ') || 'none'})`)
    if (r.segmentChaptersAhead.length) console.log(`  segment chapters ahead: ${r.segmentChaptersAhead.join(', ')}`)
    if (r.decisionChapterAhead) console.log(`  decision point ahead: ${r.decisionChapterAhead}`)
    if (r.beyondDecisionPoint.length) console.log(`  already drafted past this decision point (older pre-generated stock, left untouched): ${r.beyondDecisionPoint.join(', ')}`)
    if (r.pickMismatch) console.log(`  pick check: ${r.pickMismatch.note}`)
    console.log(`  generation needed: ${r.generationNeeded ? 'YES (instant completion webhook only)' : 'no'}`)
    for (const p of r.recycledInReadyChapters) console.log(`  spaced stumble words in ${p.chapterId}${p.visible ? '' : ' (hidden)'}: ${p.recycledStumbleWords.join('、')}`)
    if (r.nextSegmentManifest.length) {
      console.log('  next-segment manifest (stop at the decision-point chapter):')
      for (const m of r.nextSegmentManifest) console.log(`    - ${m.chapterId} (ch ${m.chapterNumber}${m.requiredTomorrowPick ? ', pick ' + m.requiredTomorrowPick : ''}): ${m.segmentPosition}; stumble words: ${m.stumbleWords.join('、') || 'n/a'}`)
    } else {
      console.log('  next-segment manifest: none')
    }
  }
  console.log(`\ngenerationNeeded (any reader): ${report.generationNeeded ? 'YES' : 'no'}`)
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) await main()
