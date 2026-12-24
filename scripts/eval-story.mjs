#!/usr/bin/env node
// eval-story.mjs (repo wrapper): Story & Pedagogy Eval for this repo's chapter files.
// Converts each TypeScript chapter in src/data/chapters into the JSON shape expected by the
// canonical runner in the maintainer QA repo (scripts/eval-story.mjs), then runs that runner.
//
// Usage:
//   npm run eval:story                     # every chapter in src/data/chapters
//   npm run eval:story -- --chapter <id>   # one chapter (repeatable), e.g. a newly generated chapter
//   npm run eval:story -- --rubric <file>  # override rubric
//   npm run eval:story -- --keep           # keep the converted JSON in .qa-eval/ (gitignored)
// Env: QA_PLAYBOOK_DIR (default ../qa-playbook next to this repo)
// Exit codes follow the canonical runner: 0 all passed, 1 failure, 2 usage/input error.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const only = []
let rubric = null
let keep = false
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--chapter') only.push(argv[++i])
  else if (argv[i] === '--rubric') rubric = resolve(argv[++i])
  else if (argv[i] === '--keep') keep = true
  else { console.error('Unknown option: ' + argv[i]); process.exit(2) }
}

function playbookRunner() {
  const candidates = [process.env.QA_PLAYBOOK_DIR, resolve(ROOT, '..', 'qa-playbook'), resolve(ROOT, '.qa-playbook')].filter(Boolean)
  for (const dir of candidates) {
    const p = join(dir, 'scripts', 'eval-story.mjs')
    if (existsSync(p)) return p
  }
  // Public clones do not have the private qa-playbook repo: use the bundled public-safe copy.
  const bundled = join(ROOT, 'scripts', 'eval-story-standalone.mjs')
  if (existsSync(bundled)) return bundled
  console.error('Story eval runner not found (qa-playbook or scripts/eval-story-standalone.mjs).')
  process.exit(2)
}
const runner = playbookRunner()

const load = (p) => import(pathToFileURL(join(ROOT, p)).href) // loaded through tsx
const index = await load('src/data/chapters/index.ts')
const { scenePlainText } = await load('src/data/parse.ts')
const byProfile = index.chaptersByProfile ?? {}
const all = []
for (const list of Object.values(byProfile)) for (const c of list) if (!all.includes(c)) all.push(c)
if (!all.length) { console.error('No chapters found in src/data/chapters/index.ts (chaptersByProfile).'); process.exit(2) }

const plain = (scenes) => (scenes ?? []).map((s) => scenePlainText(s.paragraphs)).join('\n')
const han = (t) => (t.match(/\p{Script=Han}/gu) || []).length

// Age-tier length floors (Han characters across one full reading path: shared scenes plus one branch).
// The configured minimum for the chapter's age tier. A chapter can ask for more, never less.
function tierFloor(chapter) {
  const age = String(chapter.ageLabel ?? '')
  if (/\b7\b|early/i.test(age)) return 200
  if (/\b(9|10)\b/.test(age)) return 600
  return 450
}
function floorFor(chapter) {
  const tier = tierFloor(chapter)
  const target = Array.isArray(chapter.targetCharRange) && chapter.targetCharRange.length ? Number(chapter.targetCharRange[0]) : NaN
  // A chapter's own targetCharRange may raise the floor above its tier minimum, but never lower it.
  return Number.isFinite(target) ? Math.max(tier, target) : tier
}
function tierFor(chapter) {
  const age = String(chapter.ageLabel ?? '')
  if (/\b7\b|early/i.test(age)) return 'early-primary'
  if (/\b(9|10)\b/.test(age)) return 'middle-primary'
  return 'upper-primary'
}

function toEvalChapter(c) {
  const shared = plain(c.scenesBeforeFork)
  const branchIds = Object.keys(c.branches ?? {})
  // Evaluate the shortest full reading path, so the floor applies to every path a child can take.
  let pathText = shared
  if (branchIds.length) {
    const texts = branchIds.map((b) => plain(c.branches[b]))
    pathText = shared + '\n' + texts.sort((a, b) => han(a) - han(b))[0]
  }
  const choices = []
  if (c.fork?.choices?.length) {
    choices.push({
      prompt: c.fork.prompt ?? c.fork.title ?? 'fork',
      options: c.fork.choices.map((o) => ({
        id: o.id,
        label: o.label,
        // Ramifications are forward-looking hints, and branch text is not passed as outcomeText,
        // so choice continuity cannot be measured honestly in v1 and is reported as skipped.
        consequence: c.branches?.[o.id]?.length ? (o.ramification || o.detail || o.label || '') : '',
        hasBranch: Boolean(c.branches?.[o.id]?.length),
      })),
    })
  }
  if (Array.isArray(c.chapter2Choices) && c.chapter2Choices.length) {
    choices.push({
      prompt: 'Tomorrow',
      options: c.chapter2Choices.map((o) => ({ id: o.id, label: o.title, consequence: o.ramification || o.blurb || '' })),
    })
  }
  return {
    id: c.id,
    // No per-chapter language: the rubric (--rubric or the runner default) decides the language,
    // so a chapter can never override rubric.language.
    tier: tierFor(c),
    text: pathText,
    // Only real recycled stumble words are scored. keyWords are target golden phrases, not stumbles,
    // so without recycledStumbleWords the runner reports the stumble-word check as skipped for v1.
    recycledStumbleWords: Array.isArray(c.recycledStumbleWords) ? c.recycledStumbleWords : undefined,
    stumbleWords: Array.isArray(c.keyWords) ? c.keyWords : undefined,
    choices,
    lengthFloor: floorFor(c),
  }
}

const selected = only.length ? all.filter((c) => only.includes(c.id)) : all
for (const id of only) if (!all.some((c) => c.id === id)) { console.error('Unknown chapter id: ' + id); process.exit(2) }

const outDir = join(ROOT, '.qa-eval')
rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })
const files = []
for (const c of selected) {
  const f = join(outDir, c.id + '.json')
  writeFileSync(f, JSON.stringify(toEvalChapter(c), null, 2) + '\n')
  files.push(f)
}
const args = [runner, ...files, '--out', join(outDir, 'report.json'), '--skip-choice-continuity']
if (rubric) args.push('--rubric', rubric)
const res = spawnSync(process.execPath, args, { stdio: ['ignore', 'ignore', 'inherit'], cwd: ROOT })
if (existsSync(join(outDir, 'report.json'))) {
  const report = JSON.parse(readFileSync(join(outDir, 'report.json'), 'utf8'))
  for (const r of report.results ?? []) {
    const len = r.checks.find((k) => k.id === 'length_floor')
    const st = r.checks.find((k) => k.id === 'stumble_ratio')
    const cc = r.checks.find((k) => k.id === 'choice_continuity')
    console.log('  ' + r.id + ': ' + r.tier + ', ' + (len?.detail ?? '') + '; stumble ' + (st?.status === 'skip' ? 'skipped' : (st?.detail ?? st?.status ?? '')) + '; choice continuity ' + (cc?.status ?? ''))
  }
}
if (!keep) rmSync(outDir, { recursive: true, force: true })
process.exit(res.status ?? 2)
