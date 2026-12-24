// Unit test: no written-reason gate, saved 'gate' progress compatibility, optional fork / linear chapters,
// ramification hints, and full tap-to-lookup coverage on choice and quiz text.
// Run: npx tsx scripts/test-choice-flow.ts
import { chaptersByProfile } from '../src/data/chapters/index.ts'
import { hasFork, hasTomorrowChoices, linearNextChapterId, normalizeProgress, phaseAfterRecall, phaseAfterSharedScenes } from '../src/lib/chapterFlow.ts'
import { lookupWord, missingLookupWords, segmentPlainText, lookupLexicon } from '../src/components/TappableText.tsx'
import type { Chapter, ProfileProgress } from '../src/types.ts'

let pass = 0
let fail = 0
function check(name: string, ok: boolean, detail = '') {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' | ' + detail : ''}`)
}

const base = (chapterId: string, patch: Partial<ProfileProgress>): ProfileProgress => ({
  version: 1, chapterId, phase: 'cover', sceneIndex: 0, branchSceneIndex: 0, pendingChoiceId: null, chosenBranchId: null,
  decisionText: '', decisionUnlocked: false, parentOverride: false, stumble: {}, recallWords: [], recallResults: [], recallDone: false,
  tomorrowChoiceId: null, stamps: { firstTryBrave: false, stumbleBuster: false, screenShutTeacher: false, offlineBuilder: false },
  pinyinHints: false, completedAt: null, updatedAt: 0, ...patch,
})

const READER_IDS = Object.keys(chaptersByProfile).filter((id) => (chaptersByProfile[id] ?? []).length > 0)
const lammy1 = chaptersByProfile[READER_IDS[0]][0]
const firstId = lammy1.id

// Existing ids unchanged (D1 progress keys stay intact).
// Existing ids stay stable (progress keys stay intact): every chapter id starts with its reader id.
for (const profile of READER_IDS) {
  const got = chaptersByProfile[profile].map((c) => c.id)
  check(`${profile} chapter ids belong to ${profile}`, got.length > 0 && got.every((id) => id.startsWith(profile + '-ch')), got.join(','))
}

for (const list of Object.values(chaptersByProfile)) for (const ch of list) {
  check(`${ch.id}: fork choices carry ramification hints`, !ch.fork || ch.fork.choices.every((c) => Boolean(c.ramification && c.ramificationEn)))
  check(`${ch.id}: tomorrow choices carry ramification hints`, (ch.chapter2Choices ?? []).every((c) => Boolean(c.ramification && c.ramificationEn)))
  const texts = [
    ...(ch.fork ? [ch.fork.title, ch.fork.prompt, ...ch.fork.choices.flatMap((c) => [c.label, c.detail, c.ramification ?? ''])] : []),
    ...(ch.chapter2Choices ?? []).flatMap((c) => [c.title, c.ramification ?? '']),
    ch.recallIntro,
  ]
  const missing = texts.flatMap((t) => missingLookupWords(t, ch.lexicon))
  check(`${ch.id}: every choice/quiz word has a word card`, missing.length === 0, missing.join(','))
}

// 档案室 stays one tappable word (the word Lammy could not look up on the choice button).
const archiveChapter = Object.values(chaptersByProfile).flat().find((c) => c.lexicon['档案室'])
if (archiveChapter) {
  const seg = segmentPlainText('跟凯去安静的档案室', lookupLexicon(archiveChapter.lexicon)).map((p) => p.text)
  check('档案室 segmented as one word on choice label', seg.includes('档案室'), seg.join('|'))
}
check('fallback lookup returns real pinyin', lookupWord('理由', {})?.pinyin === 'lǐ yóu')

// Saved progress on the removed gate.
const realFork = Object.values(chaptersByProfile).flat().find((c) => c.fork && c.fork.choices.length >= 2)
// Fixture fork for catalogs whose chapters have no mid-chapter fork (linear chapters with a Tomorrow choice).
const fixtureFork: Chapter = {
  ...lammy1,
  id: lammy1.id,
  fork: { title: '分岔路', prompt: '走哪条路？', choices: [
    { id: 'left-path', label: '左边', detail: '左边的路', ramification: '也许更快', ramificationEn: 'Maybe faster' },
    { id: 'right-path', label: '右边', detail: '右边的路', ramification: '也许更稳', ramificationEn: 'Maybe steadier' },
  ] },
  branches: { 'left-path': [], 'right-path': [] },
}
const forkChapter = realFork ?? fixtureFork
const forkIds = forkChapter.fork?.choices.map((c) => c.id) ?? ['a', 'b']
const gatePending = normalizeProgress(forkChapter, base(forkChapter.id, { phase: 'gate', pendingChoiceId: forkIds[1] }))
check('saved gate with pending choice goes straight to branch', gatePending.phase === 'branch' && gatePending.chosenBranchId === forkIds[1] && gatePending.branchSceneIndex === 0, JSON.stringify({ p: gatePending.phase, b: gatePending.chosenBranchId }))
const gateEmpty = normalizeProgress(forkChapter, base(forkChapter.id, { phase: 'gate' }))
check('saved gate without a choice returns to fork', gateEmpty.phase === 'fork', gateEmpty.phase)
const gateChosen = normalizeProgress(forkChapter, base(forkChapter.id, { phase: 'gate', pendingChoiceId: forkIds[0], chosenBranchId: forkIds[0], branchSceneIndex: 0 }))
check('saved gate with chosen branch keeps branch', gateChosen.phase === 'branch' && gateChosen.chosenBranchId === forkIds[0])

// Optional fork and linear Tomorrow.
const noFork: Chapter = { ...lammy1, id: firstId, fork: undefined, branches: {} }
check('no fork: last shared scene flows to recap', phaseAfterSharedScenes(noFork) === 'recap' && !hasFork(noFork))
check('no fork: saved fork/branch/gate phases land on recap', (['fork', 'branch', 'gate'] as const).every((ph) => normalizeProgress(noFork, base(firstId, { phase: ph as ProfileProgress['phase'] })).phase === 'recap'))
const second: Chapter = chaptersByProfile[READER_IDS[0]][1] ?? { ...lammy1, id: firstId + '-next' }
const visibleWithSecond = chaptersByProfile[READER_IDS[0]].some((c) => c.id === second.id) ? chaptersByProfile[READER_IDS[0]] : [lammy1, second]
const linear: Chapter = { ...second, chapter2Choices: undefined }
check('no Tomorrow choices: recall flows to diligence', phaseAfterRecall(linear) === 'diligence' && !hasTomorrowChoices(linear))
check('no Tomorrow choices: saved tomorrow phase moves to diligence', normalizeProgress(linear, base(linear.id, { phase: 'tomorrow' })).phase === 'diligence')
check('linear next defaults to next visible chapter', linearNextChapterId(lammy1, chaptersByProfile[READER_IDS[0]]) === (chaptersByProfile[READER_IDS[0]][1]?.id ?? null))
check('explicit nextChapterId wins', linearNextChapterId({ ...lammy1, nextChapterId: second.id }, visibleWithSecond) === second.id)
const choiceChapter = Object.values(chaptersByProfile).flat().find((c) => c.fork && (c.chapter2Choices?.length ?? 0) > 0)
if (choiceChapter) check('chapters with choices keep Tomorrow page', phaseAfterRecall(choiceChapter) === 'tomorrow' && phaseAfterSharedScenes(choiceChapter) === 'fork')

console.log(`\n=== CHOICE FLOW: ${pass}/${pass + fail} checks passed ===`)
if (fail) process.exit(1)
