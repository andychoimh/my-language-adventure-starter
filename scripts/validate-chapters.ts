// Chapter validator: Han character budgets, word-card lexicon, recycled stumble words, and per-page art.
// Legacy chapters (no targetCharRange) keep their original per-reader ranges.
// Age-tiered chapters declare targetCharRange: [min, max] from the Age-Tiered Storybook Generation skill.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chaptersByProfile } from '../src/data/chapters/index.ts'
import { countHan, scenePlainText } from '../src/data/parse.ts'
import type { Chapter, ProfileId, Scene } from '../src/types.ts'
import { missingLookupWords } from '../src/components/TappableText.tsx'

// Readers without their own legacy range (a family's own reader ids) use this default.
const LEGACY_DEFAULT_RANGE: [number, number] = [450, 550]
const LEGACY_RANGE: Record<ProfileId, [number, number]> = {
  lammy: [450, 550],
  piggy: [220, 280],
}

// Per-page density guide from the age-tiered skill (illustrated story pages).
const PAGE_DENSITY: Record<ProfileId, [number, number]> = {
  lammy: [100, 200],
  piggy: [60, 120],
}

const illoSrc = readFileSync(join(process.cwd(), 'src', 'components', 'Illustrations.tsx'), 'utf8')
const artFiles: Record<string, string> = {}
const mapBlock = illoSrc.match(/export const ART_FILES[^{]*\{([\s\S]*?)\n\}/)
for (const m of (mapBlock?.[1] ?? '').matchAll(/'([^']+)'\s*:\s*'([^']+)'/g)) artFiles[m[1]] = m[2]

function wordsInScene(scene: Scene): string[] {
  return scene.paragraphs.flatMap((paragraph) =>
    paragraph.filter((segment) => segment.kind === 'word').map((segment) => segment.text),
  )
}

function hanInScenes(scenes: Scene[]): number {
  return scenes.reduce((sum, scene) => sum + countHan(scenePlainText(scene.paragraphs)), 0)
}

let failures = 0
function fail(msg: string) {
  failures++
  console.log('  FAIL ' + msg)
}

function checkArt(chapter: Chapter, where: string, name: string, seen: Map<string, string>) {
  const src = artFiles[name]
  if (!src) return fail(`${where}: art "${name}" is not mapped in ART_FILES`)
  if (!existsSync(join(process.cwd(), 'public', src))) return fail(`${where}: art file public${src} is missing`)
  const prev = seen.get(name)
  if (prev) return fail(`${where}: reuses illustration "${name}" already used by ${prev}; every story page needs its own distinct illustration`)
  seen.set(name, where)
}

function checkChapter(chapter: Chapter) {
  const tiered = Array.isArray(chapter.targetCharRange)
  const legacy = LEGACY_RANGE[chapter.profile] ?? LEGACY_DEFAULT_RANGE
  const [min, max] = tiered ? chapter.targetCharRange! : legacy
  console.log(`\n${chapter.profile} [${chapter.id}] ${chapter.title}`)
  console.log(`  budget: ${min}-${max} Han characters per full reading path (${tiered ? 'age-tiered targetCharRange' : 'legacy range'})`)

  // Word cards: every story word and every key word needs a lexicon entry with pinyin, English and gloss.
  const missing = new Set<string>()
  const incomplete = new Set<string>()
  const scenes = [...chapter.scenesBeforeFork, ...Object.values(chapter.branches).flat()]
  for (const scene of scenes) {
    for (const word of wordsInScene(scene)) if (!chapter.lexicon[word]) missing.add(word)
  }
  for (const kw of chapter.keyWords) if (!chapter.lexicon[kw]) missing.add(kw)
  for (const [word, info] of Object.entries(chapter.lexicon)) {
    if (!info.pinyin?.trim() || !info.english?.trim() || !info.gloss?.trim()) incomplete.add(word)
  }
  if (missing.size) fail(`word cards missing for: ${[...missing].join(', ')}`)
  if (incomplete.size) fail(`word cards incomplete (pinyin, English or gloss) for: ${[...incomplete].join(', ')}`)
  if (!missing.size && !incomplete.size) console.log(`  PASS word cards: complete (${Object.keys(chapter.lexicon).length} entries)`)

  // Illustrations: every story page has its own mapped, existing art.
  const seen = new Map<string, string>()
  chapter.scenesBeforeFork.forEach((s, i) => checkArt(chapter, `scene ${i + 1}`, s.art, seen))
  for (const [branchId, branchScenes] of Object.entries(chapter.branches)) {
    const branchSeen = new Map(seen)
    branchScenes.forEach((s, i) => checkArt(chapter, `branch ${branchId} scene ${i + 1}`, s.art, branchSeen))
  }

  // Recycled stumble words must actually appear in the story on every reading path.
  if (chapter.recycledStumbleWords?.length) {
    const allText = [...chapter.scenesBeforeFork, ...Object.values(chapter.branches).flat()]
      .map((s) => scenePlainText(s.paragraphs))
      .join('')
    const absent = chapter.recycledStumbleWords.filter((w) => !allText.includes(w))
    if (absent.length) fail(`recycled stumble words not found in story: ${absent.join(', ')}`)
    const n = chapter.recycledStumbleWords.length
    if (n < 3 || n > 5) fail(`recycled stumble words: ${n}, expected 3 to 5`)
    else console.log(`  PASS recycled stumble words (${n}): ${chapter.recycledStumbleWords.join(', ')}`)
  }

  // Choice and quiz screens: ramification hints, and every Chinese word tappable with a real word card.
  const lookupTexts: [string, string][] = []
  if (chapter.fork) {
    lookupTexts.push(['fork title', chapter.fork.title], ['fork prompt', chapter.fork.prompt])
    for (const choice of chapter.fork.choices) {
      lookupTexts.push([`fork ${choice.id} label`, choice.label], [`fork ${choice.id} detail`, choice.detail])
      if (choice.ramification) lookupTexts.push([`fork ${choice.id} ramification`, choice.ramification])
      else fail(`fork choice ${choice.id} has no ramification hint`)
      if (/理由|写出|说出/.test(chapter.fork.prompt)) fail(`fork prompt still asks for a reason before continuing: ${chapter.fork.prompt}`)
    }
    for (const choice of chapter.fork.choices) {
      if (!chapter.branches[choice.id]) fail(`fork choice ${choice.id} has no matching branch`)
    }
  }
  for (const choice of chapter.chapter2Choices ?? []) {
    lookupTexts.push([`tomorrow ${choice.id} title`, choice.title])
    if (choice.ramification) lookupTexts.push([`tomorrow ${choice.id} ramification`, choice.ramification])
    else fail(`tomorrow choice ${choice.id} has no ramification hint`)
  }
  lookupTexts.push(['recall intro', chapter.recallIntro])
  for (const [word, info] of Object.entries(chapter.lexicon)) if (info.twist) lookupTexts.push([`recall twist for ${word}`, info.twist])
  const lookupMissing = new Set<string>()
  for (const [, text] of lookupTexts) for (const word of missingLookupWords(text, chapter.lexicon)) lookupMissing.add(word)
  if (lookupMissing.size) fail(`choice/quiz words without a word card: ${[...lookupMissing].join(', ')}`)
  else console.log(`  PASS choice and quiz screens: ${lookupTexts.length} texts fully tappable${chapter.fork ? '' : ' (no mid-chapter fork)'}${chapter.chapter2Choices?.length ? '' : ' (linear, no Tomorrow choice)'}`)

  const shared = hanInScenes(chapter.scenesBeforeFork)
  console.log(`  shared scenes: ${shared} Han characters across ${chapter.scenesBeforeFork.length} pages`)
  const [dMin, dMax] = PAGE_DENSITY[chapter.profile] ?? [40, 200]
  // Chapters with no in-chapter branches (linear, or a decision only at the end) are one reading path:
  // the shared scenes. Always check their length too.
  const paths: [string, Scene[]][] = Object.entries(chapter.branches)
  if (!paths.length) paths.push(['linear (no in-chapter branch)', []])
  for (const [branchId, branchScenes] of paths) {
    const total = shared + hanInScenes(branchScenes)
    const pages = chapter.scenesBeforeFork.length + branchScenes.length
    const ok = total >= min && total <= max
    console.log(`  ${ok ? 'PASS' : 'FAIL'} path ${branchId}: ${total} Han characters, ${pages} illustrated story pages`)
    if (!ok) failures++
    if (tiered) {
      const perPage = [...chapter.scenesBeforeFork, ...branchScenes].map((s) => countHan(scenePlainText(s.paragraphs)))
      const dense = perPage.map((n, i) => ({ n, i })).filter(({ n }) => n < dMin || n > dMax)
      if (dense.length) {
        console.log(`  NOTE path ${branchId}: page density outside ${dMin}-${dMax} chars/page on page(s) ${dense.map((d) => `${d.i + 1} (${d.n})`).join(', ')}`)
      } else {
        console.log(`  PASS path ${branchId}: every page within ${dMin}-${dMax} chars/page`)
      }
    }
  }
}

for (const list of Object.values(chaptersByProfile)) for (const ch of list) checkChapter(ch)

if (failures) {
  console.error(`\nValidation failed: ${failures} problem(s).`)
  process.exitCode = 1
} else {
  console.log('\nValidation passed.')
}
