// Unit test: decision-point-bounded segment status (SEGMENT_COMPLETE, WAITING_FOR_PICK, MISSING_SEGMENT).
// Run: npx tsx scripts/test-segment-status.ts
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { chaptersByProfile } from '../src/data/chapters/index.ts'
import { analyseSegment, isDecisionPoint } from './segment-status.mjs'
import { analyse } from './check-buffer.mjs'
import { filterVisibleChapters } from '../src/lib/chapterVisibility.ts'
import { allocateStumbleWords } from '../src/lib/stumbleScheduler.ts'
import type { Chapter } from '../src/types.ts'

let pass = 0
let fail = 0
function check(name: string, ok: boolean, detail = '') {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' | ' + detail : ''}`)
}

const helpers = { filterVisibleChapters, allocateStumbleWords }
const done = (...entries: [string, string | null][]) => ({ completedChapters: entries.map(([chapterId, tomorrowPick]) => ({ chapterId, tomorrowPick, stumbleWords: ['脚印', '发光', '线索', '钟楼', '监视', '盘旋', '档案室', '泛黄', '岛上', '海边', '拍手', '勇敢'] })) })

// Fixtures built from real chapter shapes, never written to disk.
const base = chaptersByProfile[Object.keys(chaptersByProfile)[0]][0]
const choice = (id: string) => ({ id, title: id, blurb: id })
const dp = (id: string, n: number, parent: string | undefined, pick: string | undefined, options: string[]): Chapter => ({
  ...base, id, chapterNumber: n, parentChapterId: parent, requiredTomorrowPick: pick, chapter2Choices: options.map(choice), segmentEnd: undefined,
})
const linear = (id: string, n: number, parent: string | undefined): Chapter => ({
  ...base, id, chapterNumber: n, parentChapterId: parent, requiredTomorrowPick: undefined, chapter2Choices: undefined, segmentEnd: undefined,
})

// 1. Decision-point detection.
check('chapter with Tomorrow choices is a decision point', isDecisionPoint(dp('x', 1, undefined, undefined, ['a', 'b'])))
check('chapter with segmentEnd true is a decision point', isDecisionPoint({ ...linear('y', 2, 'x'), segmentEnd: true }))
check('linear chapter is not a decision point', !isDecisionPoint(linear('z', 2, 'x')))

// 2. Real current chapters: for every configured reader, Chapter 1 finished with its first Tomorrow pick.
const READER_IDS = Object.keys(chaptersByProfile).filter((id) => (chaptersByProfile[id] ?? []).length > 0)
for (const reader of READER_IDS) {
  const list = chaptersByProfile[reader]
  const ch1 = list[0]
  const pick = ch1.chapter2Choices?.[0]?.id ?? null
  const now = analyseSegment(reader, list, done([ch1.id, pick]))
  check(`real ${reader}: ch1 done gives a known segment status`, ['SEGMENT_COMPLETE', 'WAITING_FOR_PICK', 'MISSING_SEGMENT'].includes(now.segmentStatus), now.segmentStatus)
  if (now.segmentStatus === 'SEGMENT_COMPLETE' && now.decisionChapterAhead) {
    check(`real ${reader}: the decision chapter ahead is in this reader's catalog`, list.some((c) => c.id === now.decisionChapterAhead), String(now.decisionChapterAhead))
  }
  check(`real ${reader}: beyondDecisionPoint lists only this reader's chapters`, (now.beyondDecisionPoint ?? []).every((id: string) => list.some((c) => c.id === id)), (now.beyondDecisionPoint ?? []).join(','))
}
const untaggedFixture = analyseSegment('fx-untagged', [dp('fx-ch1', 1, undefined, undefined, ['cave-glow', 'big-dino']), dp('fx-ch2', 2, 'fx-ch1', undefined, ['a', 'b'])], done(['fx-ch1', 'big-dino']))
check('fixture: untagged continuation still flags pickMismatch', untaggedFixture.pickMismatch?.lockedPick === 'big-dino', JSON.stringify(untaggedFixture.pickMismatch))

// 3. WAITING_FOR_PICK.
const none = analyseSegment('fx', [dp('fx-ch1', 1, undefined, undefined, ['left', 'right'])], { completedChapters: [] })
check('nothing completed yet: WAITING_FOR_PICK', none.segmentStatus === 'WAITING_FOR_PICK', none.segmentStatus)
const waitList = [dp('fx-ch1', 1, undefined, undefined, ['left', 'right']), dp('fx-ch2', 2, 'fx-ch1', undefined, ['a', 'b'])]
const ch2NoPick = analyseSegment('fx', waitList, done(['fx-ch1', 'left'], ['fx-ch2', null]))
check('finished decision-point fx-ch2 without a pick: WAITING_FOR_PICK', ch2NoPick.segmentStatus === 'WAITING_FOR_PICK', ch2NoPick.segmentStatus)
const waitingReport = analyse('fx', waitList, done(['fx-ch1', 'left'], ['fx-ch2', null]), helpers)
check('WAITING_FOR_PICK has no manifest and needs no generation', waitingReport.nextSegmentManifest.length === 0 && waitingReport.generationNeeded === false)

// 4. MISSING_SEGMENT.
const otherList = [dp('fx-ch1', 1, undefined, undefined, ['clock-keeper', 'talking-map']), { ...dp('fx-ch2', 2, 'fx-ch1', 'clock-keeper', ['a', 'b']) }]
const otherPick = analyse('fx', otherList, done(['fx-ch1', 'talking-map']), helpers)
check('locked talking-map with no chapter for that pick: MISSING_SEGMENT', otherPick.segmentStatus === 'MISSING_SEGMENT', otherPick.segmentStatus)
check('MISSING_SEGMENT manifest plans up to 3 chapters tagged with the locked pick', otherPick.nextSegmentManifest.length === 3 && otherPick.nextSegmentManifest[0].chapterId === 'fx-ch2-talking-map' && otherPick.nextSegmentManifest[0].requiredTomorrowPick === 'talking-map', JSON.stringify(otherPick.nextSegmentManifest.map((m: any) => m.chapterId)))
check('MISSING_SEGMENT manifest carries 3 to 5 spaced stumble words per slot', otherPick.nextSegmentManifest.every((m: any) => m.stumbleWords.length >= 3 && m.stumbleWords.length <= 5), JSON.stringify(otherPick.nextSegmentManifest.map((m: any) => m.stumbleWords)))
check('MISSING_SEGMENT sets generationNeeded', otherPick.generationNeeded === true)

// Segment of linear chapters: decision at chapter 1, pick locked, ch2 and ch3 linear, no decision point yet.
const ch1 = dp('fx-ch1', 1, undefined, undefined, ['left', 'right'])
const ch2 = { ...linear('fx-ch2', 2, 'fx-ch1'), requiredTomorrowPick: 'left' }
const ch3 = linear('fx-ch3', 3, 'fx-ch2')
const partial = analyse('fx', [ch1, ch2, ch3], done(['fx-ch1', 'left']), helpers)
check('locked pick leads to linear chapters but no decision point yet: MISSING_SEGMENT', partial.segmentStatus === 'MISSING_SEGMENT', partial.segmentStatus)
check('partial segment plans only the remaining chapter of the 3-chapter maximum', partial.nextSegmentManifest.length === 1 && partial.nextSegmentManifest[0].chapterNumber === 4, JSON.stringify(partial.nextSegmentManifest.map((m: any) => m.chapterId)))

// Segment ends with segmentEnd on a linear chapter.
const ch4End = { ...linear('fx-ch4', 4, 'fx-ch3'), segmentEnd: true }
const ended = analyseSegment('fx', [ch1, ch2, ch3, ch4End], done(['fx-ch1', 'left']))
check('segmentEnd true closes the segment: SEGMENT_COMPLETE', ended.segmentStatus === 'SEGMENT_COMPLETE' && ended.decisionChapterAhead === 'fx-ch4', ended.segmentStatus)

// Child finished a linear chapter mid-segment, decision point still ahead.
const midDone = analyseSegment('fx', [ch1, ch2, ch3, ch4End], done(['fx-ch1', 'left'], ['fx-ch2', null]))
check('linear chapter finished mid-segment with decision point ahead: SEGMENT_COMPLETE', midDone.segmentStatus === 'SEGMENT_COMPLETE', midDone.segmentStatus)
const midStuck = analyseSegment('fx', [ch1, ch2, ch3], done(['fx-ch1', 'left'], ['fx-ch2', null]))
check('linear chapter finished mid-segment with no decision point ahead: MISSING_SEGMENT', midStuck.segmentStatus === 'MISSING_SEGMENT', midStuck.segmentStatus)

// Next pick after a decision point: finished fx-ch2 and picked underground-key, fx-ch3 continues untagged and is a decision point.
const nextList = [dp('fx-ch1', 1, undefined, undefined, ['clock-keeper', 'talking-map']), dp('fx-ch2', 2, 'fx-ch1', 'clock-keeper', ['underground-key', 'watcher-footprints']), dp('fx-ch3', 3, 'fx-ch2', undefined, ['a', 'b'])]
const nextPick = analyseSegment('fx', nextList, done(['fx-ch1', 'clock-keeper'], ['fx-ch2', 'underground-key']))
check('finished fx-ch2, picked underground-key, fx-ch3 is a decision point: SEGMENT_COMPLETE', nextPick.segmentStatus === 'SEGMENT_COMPLETE' && nextPick.decisionChapterAhead === 'fx-ch3', nextPick.segmentStatus)

// 5. CLI stays runnable and importing check-buffer.mjs does not run it.
const dir = mkdtempSync(join(tmpdir(), 'segment-'))
const file = join(dir, 'summary.json')
const cliReaders = Object.fromEntries(READER_IDS.map((reader) => { const ch1 = chaptersByProfile[reader][0]; return [reader, done([ch1.id, ch1.chapter2Choices?.[0]?.id ?? null])] }))
writeFileSync(file, JSON.stringify({ readers: cliReaders }))
const cli = spawnSync(process.execPath, ['scripts/check-buffer.mjs', '--summary-file', file], { encoding: 'utf8' })
check('CLI runs cleanly with a summary file', cli.status === 0 && cli.stdout.includes('segment status: '), cli.stderr.slice(0, 200))
check('CLI prints a segment status for each configured reader', READER_IDS.every((reader) => cli.stdout.includes(reader)), cli.stdout.slice(0, 200))
check('CLI output has no em dash', !cli.stdout.includes('\u2014'))
const cliJson = spawnSync(process.execPath, ['scripts/check-buffer.mjs', '--json', '--summary-file', file], { encoding: 'utf8' })
let parsed: any = null
try { parsed = JSON.parse(cliJson.stdout) } catch {}
check('CLI --json reports segmentStatus per reader', parsed?.readers?.length === READER_IDS.length && parsed.readers.every((r: any) => typeof r.segmentStatus === 'string'))

console.log(`\n${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
