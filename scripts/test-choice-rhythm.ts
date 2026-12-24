// PD-018 unit checks: surprise pick validity, locked mode, check-in cadence, rhythm lean, buffer weighting.
import { surprisePickFor, lockedChoiceMode, shouldOfferCheckIn, computeLean, lockedDecisionPoints } from '../src/lib/choiceRhythm.ts'
import { choiceRhythmFor } from './check-buffer.mjs'
import { chaptersByProfile } from '../src/data/chapters/index.ts'

let pass = 0
let fail = 0
function check(name: string, ok: boolean, detail = '') {
  if (ok) pass += 1
  else fail += 1
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' | ' + detail : ''))
}

for (const [reader, list] of Object.entries(chaptersByProfile)) {
  for (const ch of list as { id: string; chapter2Choices?: { id: string }[] }[]) {
    const ids = (ch.chapter2Choices ?? []).map((c) => c.id)
    if (!ids.length) continue
    const picks = new Set<string | null>()
    for (let i = 0; i < 5; i += 1) picks.add(surprisePickFor(reader, ch.id, ids))
    const pick = surprisePickFor(reader, ch.id, ids)
    check(reader + ' ' + ch.id + ': surprise pick is an allowed choice and stable', picks.size === 1 && ids.includes(pick as string), String(pick))
  }
}
check('no choices: surprise pick is null', surprisePickFor('x', 'y', []) === null)
check('older locked save counts as chosen', lockedChoiceMode({ tomorrowChoiceId: 'a' }) === 'chosen')
check('surprise lock reported', lockedChoiceMode({ tomorrowChoiceId: 'a', choiceMode: 'surprise' }) === 'surprise')
check('no lock: null', lockedChoiceMode({ tomorrowChoiceId: null, choiceMode: 'surprise' }) === null)
check('check-in on 2nd and 4th lock only', !shouldOfferCheckIn(1) && shouldOfferCheckIn(2) && !shouldOfferCheckIn(3) && shouldOfferCheckIn(4))
check('two surprises lean more story', computeLean('auto', ['surprise', 'surprise'], []) === 'more-story')
check('two chosen lean more choices', computeLean('auto', ['chosen', 'chosen'], []) === 'more-choices')
check('mixed is balanced', computeLean('auto', ['chosen', 'surprise'], []) === 'balanced')
check('check-in more story outweighs', computeLean('auto', ['chosen'], ['more-story', 'more-story']) === 'more-story')
check('parent override wins', computeLean('more-choices', ['surprise', 'surprise', 'surprise'], []) === 'more-choices')
check('skip answers ignored', computeLean('auto', [], ['skip', 'skip']) === 'balanced')
const pts = lockedDecisionPoints([
  { chapterId: 'b', tomorrowChoiceId: 'x', choiceMode: 'surprise', updatedAt: 2 },
  { chapterId: 'a', tomorrowChoiceId: 'y', updatedAt: 1 },
  { chapterId: 'c', tomorrowChoiceId: null, updatedAt: 3 },
] as never)
check('locked decision points ordered, unlocked ignored', pts.length === 2 && pts[0].chapterId === 'a' && pts[1].mode === 'surprise')

const note = (o: object) => JSON.stringify({ completed: true, ...o })
const buf = choiceRhythmFor({ completedChapters: [
  { chapterId: 'r-ch1', tomorrowPick: 'p1', diligenceNote: note({ choiceMode: 'surprise' }), completedAt: '1' },
  { chapterId: 'r-ch3', tomorrowPick: 'p2', diligenceNote: note({ choiceMode: 'surprise', cadenceAnswer: 'more-story' }), completedAt: '2' },
] })
check('buffer: surprise lean suggests 3 chapters (2 to 3)', buf.lean === 'more-story' && buf.segmentChapters.suggested === 3 && buf.segmentChapters.min === 2, JSON.stringify(buf))
const buf2 = choiceRhythmFor({ completedChapters: [
  { chapterId: 'r-ch1', tomorrowPick: 'p1', diligenceNote: note({}), completedAt: '1' },
  { chapterId: 'r-ch3', tomorrowPick: 'p2', diligenceNote: note({ choiceMode: 'chosen' }), completedAt: '2' },
] })
check('buffer: chosen lean suggests 1 to 2 chapters', buf2.lean === 'more-choices' && buf2.segmentChapters.max === 2, JSON.stringify(buf2))
const buf3 = choiceRhythmFor({ completedChapters: [
  { chapterId: 'r-ch1', tomorrowPick: 'p1', diligenceNote: note({ choiceMode: 'surprise', rhythmOverride: 'more-choices' }), completedAt: '1' },
  { chapterId: 'r-ch3', tomorrowPick: 'p2', diligenceNote: note({ choiceMode: 'surprise' }), completedAt: '2' },
] })
check('buffer: synced parent override wins', buf3.lean === 'more-choices' && buf3.override === 'more-choices')
const buf4 = choiceRhythmFor(undefined)
check('buffer: no data is balanced 1 to 3', buf4.lean === 'balanced' && buf4.segmentChapters.max === 3)

console.log('\n=== PD-018 CHOICE RHYTHM: ' + pass + '/' + (pass + fail) + ' passed ===')
if (fail) process.exit(1)
