// Unit test: branch-aware chapter visibility and the spaced stumble-word scheduler.
// Run: npx tsx scripts/test-branch-visibility.ts
import { chaptersByProfile, getVisibleChaptersForReader } from '../src/data/chapters/index.ts'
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
const ids = (list: Chapter[]) => list.map((c) => c.id).join(',')

// 1 to 3. Every configured reader, whatever the family's reader ids are.
const READER_IDS = Object.keys(chaptersByProfile).filter((id) => (chaptersByProfile[id] ?? []).length > 0)
check('at least one reader is configured', READER_IDS.length >= 1, READER_IDS.join(','))
for (const reader of READER_IDS) {
  const list = chaptersByProfile[reader]
  const first = list[0]
  const fresh = ids(getVisibleChaptersForReader(reader, {}))
  check(`${reader} with no progress shows only ${first.id}`, fresh === first.id, fresh)

  // Chapters gated on a Tomorrow pick appear only when the parent chapter was finished with that pick.
  for (const gated of list.filter((c) => c.requiredTomorrowPick && c.parentChapterId === first.id)) {
    const parentId = gated.parentChapterId!
    const unlocked = getVisibleChaptersForReader(reader, { [parentId]: { tomorrowChoiceId: gated.requiredTomorrowPick! } }).map((c) => c.id)
    check(`${reader}: ${gated.id} unlocks after ${parentId} pick ${gated.requiredTomorrowPick}`, unlocked.includes(gated.id), unlocked.join(','))
    const cloud = getVisibleChaptersForReader(reader, { [parentId]: { tomorrowPick: gated.requiredTomorrowPick! } }).map((c) => c.id)
    check(`${reader}: cloud summary shape (tomorrowPick) unlocks ${gated.id} too`, cloud.includes(gated.id), cloud.join(','))
    const otherPick = 'some-other-pick'
    const hidden = getVisibleChaptersForReader(reader, { [parentId]: { tomorrowChoiceId: otherPick } }).map((c) => c.id)
    check(`${reader}: ${gated.id} stays hidden after a different pick`, !hidden.includes(gated.id), hidden.join(','))
  }
  // Ungated later chapters appear once their parent chapter is visible.
  const visibleAll = getVisibleChaptersForReader(reader, Object.fromEntries(list.map((c) => [c.id, { tomorrowChoiceId: c.chapter2Choices?.[0]?.id ?? null }]))).map((c) => c.id)
  check(`${reader}: visible chapters are all from this reader's catalog`, visibleAll.every((id) => list.some((c) => c.id === id)), visibleAll.join(','))
}

// 4. Fixture: two branch variants for the same next chapter, plus a continuation of each.
const base = chaptersByProfile[READER_IDS[0]][0]
const baseId = base.id
const variantA: Chapter = { ...base, id: 'fx-ch2-a', chapterNumber: 2, parentChapterId: baseId, requiredTomorrowPick: 'clock-keeper' }
const variantB: Chapter = { ...base, id: 'fx-ch2-b', chapterNumber: 2, parentChapterId: baseId, requiredTomorrowPick: 'talking-map' }
const contB: Chapter = { ...base, id: 'fx-ch3-b', chapterNumber: 3, parentChapterId: 'fx-ch2-b' }
const gatedA3: Chapter = { ...base, id: 'fx-ch3-a', chapterNumber: 3, parentChapterId: 'fx-ch2-a', requiredTomorrowPick: 'underground-key' }
const fixture = [base, variantA, variantB, contB, gatedA3]
check('fixture: no pick hides both variants', ids(filterVisibleChapters(fixture, {})) === baseId)
check('fixture: pick A shows only variant A', ids(filterVisibleChapters(fixture, { [baseId]: { tomorrowChoiceId: 'clock-keeper' } })) === baseId + ',fx-ch2-a')
check('fixture: pick B shows variant B and its continuation', ids(filterVisibleChapters(fixture, { [baseId]: { tomorrowChoiceId: 'talking-map' } })) === baseId + ',fx-ch2-b,fx-ch3-b')
check(
  'fixture: picking variant A tomorrow option unlocks gated next chapter',
  ids(filterVisibleChapters(fixture, { [baseId]: { tomorrowChoiceId: 'clock-keeper' }, 'fx-ch2-a': { tomorrowChoiceId: 'underground-key' } })) === baseId + ',fx-ch2-a,fx-ch3-a',
)

// 5. Spaced scheduler: 3 to 5 words per slot, spread across slots, function words skipped.
const stumble = ['的', '钟楼', '监视', '屏住呼吸', '线索', '凯', '鸦雀无声', '泛黄', '岔路口', '当机立断', '犹豫不决', '秘密基地', '盘旋', '档案室', '霉味', '黑影']
const alloc = allocateStumbleWords(
  [{ chapterId: baseId, chapterNumber: 1, words: stumble }],
  [],
  [2, 3, 4].map((n) => ({ chapterId: `lammy-ch${n}`, chapterNumber: n })),
)
const all = Object.values(alloc)
check('scheduler gives 3 to 5 words per slot', all.every((w) => w.length >= 3 && w.length <= 5), JSON.stringify(alloc))
const flat = all.flat()
check('scheduler spreads different words across slots', new Set(flat).size === flat.length, flat.join('、'))
check('scheduler skips function words and names', !flat.some((w) => ['的', '凯'].includes(w)))
const faded = allocateStumbleWords(
  [{ chapterId: baseId, chapterNumber: 1, words: stumble }],
  [2, 3, 4].map((n) => ({ chapterId: `lammy-ch${n}`, chapterNumber: n, recycledStumbleWords: ['钟楼'] })),
  [{ chapterId: 'lammy-ch5', chapterNumber: 5 }],
)
check('scheduler retires a word after 3 recycles', !faded['lammy-ch5'].includes('钟楼'), faded['lammy-ch5'].join('、'))

console.log(`\n=== BRANCH VISIBILITY: ${pass}/${pass + fail} checks passed ===`)
if (fail) process.exit(1)
