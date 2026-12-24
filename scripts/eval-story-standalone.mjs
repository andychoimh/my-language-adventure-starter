#!/usr/bin/env node
// eval-story-standalone.mjs: public-safe copy of the Story & Pedagogy Eval runner from
// the maintainer QA repo (scripts/eval-story.mjs), bundled so a public clone can run
// npm run eval:story and npm run release:check without that private repo.
// scripts/eval-story.mjs prefers the qa-playbook runner when it is available.
// Deterministic rubric checks only (no model calls).
//
// Usage:
//   node eval-story-standalone.mjs <chapter.json | chapter.md | chapter.txt> [more files...] [--rubric <file>] [--out <file>]
//   node eval-story-standalone.mjs --golden <golden-set.json> [--out <file>]
// Options: --rubric <file>, --golden <file>, --out <file>, --quiet, --proxy-stumbles, --skip-choice-continuity
// Exit codes: 0 all passed (golden: all cases matched expectations), 1 failure, 2 usage/input error.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname, extname, basename } from 'node:path'

const DEFAULT_RUBRIC = {
  language: 'auto',
  lengthFloor: 200,
  lengthCeiling: null,
  stumbleRatioCeiling: 0.08,
  requireStumbleData: false,
  choiceContinuity: true,
  requireChoices: false,
  continuityMinOverlap: 1,
  continuityMinOverlapRatio: 0.25,
  zeroEmDash: true,
  maxExclamationsPer100: null,
  bannedPatterns: [],
}

function usage(code = 2) {
  console.error('Usage: node eval-story-standalone.mjs (<chapter file>... [--rubric <file>] | --golden <golden-set.json>) [--out <file>] [--quiet]')
  process.exit(code)
}

const argv = process.argv.slice(2)
const opts = { files: [], rubric: null, golden: null, out: null, quiet: false, proxyStumbles: false, skipChoiceContinuity: false }
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]
  if (a === '--rubric') opts.rubric = argv[++i]
  else if (a === '--golden') opts.golden = argv[++i]
  else if (a === '--out') opts.out = argv[++i]
  else if (a === '--quiet') opts.quiet = true
  else if (a === '--proxy-stumbles') opts.proxyStumbles = true
  else if (a === '--skip-choice-continuity') opts.skipChoiceContinuity = true
  else if (a === '-h' || a === '--help') usage(0)
  else if (a.startsWith('--')) { console.error(`Unknown option: ${a}`); usage() }
  else opts.files.push(a)
}
if ((!opts.golden && opts.files.length === 0) || (opts.golden && opts.files.length)) usage()

function readJson(p) {
  if (!existsSync(p)) { console.error(`File not found: ${p}`); process.exit(2) }
  try { return JSON.parse(readFileSync(p, 'utf8')) } catch (e) { console.error(`Invalid JSON in ${p}: ${e.message}`); process.exit(2) }
}

const fileRubric = opts.rubric ? readJson(resolve(opts.rubric)) : {}

function parseFrontMatter(src) {
  const meta = {}
  let body = src
  const m = src.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (m) {
    body = src.slice(m[0].length)
    for (const line of m[1].split(/\r?\n/)) {
      const kv = line.match(/^\s*([A-Za-z_][\w-]*)\s*:\s*(.*)$/)
      if (!kv) continue
      let v = kv[2].trim()
      if (/^\[.*\]$/.test(v)) v = v.slice(1, -1).split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean)
      else if (/^-?\d+(\.\d+)?$/.test(v)) v = Number(v)
      else if (v === 'true' || v === 'false') v = v === 'true'
      else v = v.replace(/^['"]|['"]$/g, '')
      meta[kv[1]] = v
    }
  }
  return { meta, body }
}

function parseMarkdownChoices(body) {
  const choices = []
  let cur = null
  for (const line of body.split(/\r?\n/)) {
    const c = line.match(/^\s*(?:#+\s*)?CHOICE:\s*(.*)$/i)
    if (c) { cur = { prompt: c[1].trim(), options: [] }; choices.push(cur); continue }
    const o = cur && line.match(/^\s*[-*]\s+(.+?)\s*=>\s*(.*)$/)
    if (o) { cur.options.push({ label: o[1].trim(), consequence: o[2].trim() }); continue }
    if (cur && line.trim() === '') continue
    if (cur && !/^\s*[-*]/.test(line)) cur = null
  }
  return choices
}

function textFromPages(pages) {
  return pages.map((p) => {
    if (typeof p === 'string') return p
    if (p && typeof p.text === 'string') return p.text
    if (p && Array.isArray(p.paragraphs)) {
      return p.paragraphs.map((para) => Array.isArray(para)
        ? para.map((seg) => (typeof seg === 'string' ? seg : seg?.text ?? '')).join('')
        : String(para)).join('\n')
    }
    return ''
  }).join('\n')
}

function loadChapter(file) {
  const p = resolve(file)
  if (!existsSync(p)) { console.error(`File not found: ${p}`); process.exit(2) }
  const src = readFileSync(p, 'utf8')
  if (extname(p).toLowerCase() === '.json') {
    const j = JSON.parse(src)
    return normalizeChapter(j, basename(p))
  }
  const { meta, body } = parseFrontMatter(src)
  return normalizeChapter({ ...meta, text: body, choices: meta.choices ?? parseMarkdownChoices(body) }, basename(p))
}

function normalizeChapter(j, fallbackId) {
  const text = typeof j.text === 'string' ? j.text : Array.isArray(j.pages) ? textFromPages(j.pages) : ''
  return {
    id: j.id ?? fallbackId,
    language: j.language,
    tier: j.tier,
    text,
    stumbleWords: Array.isArray(j.stumbleWords) ? j.stumbleWords : typeof j.stumbleWords === 'string' ? [j.stumbleWords] : null,
    recycledStumbleWords: Array.isArray(j.recycledStumbleWords) ? j.recycledStumbleWords : null,
    stumbleCount: typeof j.stumbleCount === 'number' ? j.stumbleCount : null,
    choices: Array.isArray(j.choices) ? j.choices : [],
    lengthFloor: typeof j.lengthFloor === 'number' ? j.lengthFloor : null,
    rubric: j.rubric && typeof j.rubric === 'object' ? j.rubric : {},
  }
}

const HAN = /\p{Script=Han}/gu
function detectLanguage(text) {
  const han = (text.match(HAN) || []).length
  const latin = (text.match(/[A-Za-z]+/g) || []).length
  return han >= latin ? 'zh' : 'en'
}
function storyLength(text, lang) {
  if (lang === 'zh') return (text.match(HAN) || []).length
  return (text.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length
}

const EN_STOP = new Set('the a an and or but to of in on at for with is was were be been it its this that he she they we you i his her their my your as by from into then so not no'.split(' '))
function tokens(s, lang) {
  if (!s) return new Set()
  if (lang === 'zh') {
    const chars = s.match(HAN) || []
    const out = new Set()
    for (let i = 0; i < chars.length - 1; i++) out.add(chars[i] + chars[i + 1])
    if (chars.length === 1) out.add(chars[0])
    return out
  }
  return new Set((s.toLowerCase().match(/[a-z0-9']+/g) || []).filter((w) => w.length > 2 && !EN_STOP.has(w)))
}

function evaluate(chapter, rubric) {
  const lang = (rubric.language && rubric.language !== 'auto') ? rubric.language : (chapter.language ?? detectLanguage(chapter.text))
  const unit = lang === 'zh' ? 'han_chars' : 'words'
  const length = storyLength(chapter.text, lang)
  const checks = []
  const add = (id, status, detail, metrics = {}) => checks.push({ id, status, detail, ...metrics })

  const floor = effectiveFloor(chapter, rubric)
  if (floor == null) add('length_floor', 'skip', 'no floor configured')
  else add('length_floor', length >= floor ? 'pass' : 'fail', `${length} ${unit} vs floor ${floor}`, { length, floor, unit })
  if (rubric.lengthCeiling != null) add('length_ceiling', length <= rubric.lengthCeiling ? 'pass' : 'fail', `${length} ${unit} vs ceiling ${rubric.lengthCeiling}`, { length, ceiling: rubric.lengthCeiling })

  const recycled = Array.isArray(chapter.recycledStumbleWords) ? chapter.recycledStumbleWords.length : null
  const proxy = chapter.stumbleCount ?? (chapter.stumbleWords ? chapter.stumbleWords.length : null)
  const stumbles = recycled ?? (opts.proxyStumbles || opts.golden ? proxy : null)
  if (rubric.stumbleRatioCeiling == null) add('stumble_ratio', 'skip', 'disabled')
  else if (stumbles == null) add('stumble_ratio', 'skip',
    proxy != null ? 'skipped for v1: only proxy stumble data (for example keyWords) was supplied; add recycledStumbleWords, or pass --proxy-stumbles to score the proxy' : 'skipped: no stumble data supplied')
  else {
    const ratio = length ? stumbles / length : Infinity
    add('stumble_ratio', ratio <= rubric.stumbleRatioCeiling ? 'pass' : 'fail',
      `${stumbles} stumble(s) / ${length} ${unit} = ${Number.isFinite(ratio) ? ratio.toFixed(4) : 'inf'} (ceiling ${rubric.stumbleRatioCeiling})`,
      { stumbles, ratio: Number.isFinite(ratio) ? Number(ratio.toFixed(4)) : null, ceiling: rubric.stumbleRatioCeiling })
  }

  if (opts.skipChoiceContinuity) add('choice_continuity', 'skip', 'skipped for v1: choice outcomes are not passed to the eval, so continuity is not measured')
  else if (!rubric.choiceContinuity) add('choice_continuity', 'skip', 'disabled')
  else if (!chapter.choices.length) add('choice_continuity', rubric.requireChoices ? 'fail' : 'skip', 'no choices in chapter')
  else {
    const problems = []
    let optionCount = 0
    chapter.choices.forEach((choice, ci) => {
      const options = Array.isArray(choice?.options) ? choice.options : []
      if (options.length < 2) problems.push(`choice ${ci + 1}: fewer than 2 options`)
      const consequences = []
      options.forEach((o, oi) => {
        optionCount++
        const label = o?.label ?? o?.id ?? `option ${oi + 1}`
        const cons = typeof o?.consequence === 'string' ? o.consequence.trim() : ''
        if (!cons) { problems.push(`choice ${ci + 1} "${label}": missing consequence`); return }
        consequences.push({ label, cons })
        if (typeof o.outcomeText === 'string' && o.outcomeText.trim()) {
          const want = tokens(cons, lang)
          const got = tokens(o.outcomeText, lang)
          const overlap = [...want].filter((t) => got.has(t)).length
          const ratio = want.size ? overlap / want.size : 1
          if (overlap < rubric.continuityMinOverlap || ratio < (rubric.continuityMinOverlapRatio ?? 0.25)) problems.push(`choice ${ci + 1} "${label}": outcome text does not reflect its consequence ("${cons}")`)
        }
      })
      for (let i = 0; i < consequences.length; i++) for (let k = i + 1; k < consequences.length; k++) {
        if (consequences[i].cons === consequences[k].cons) problems.push(`choice ${ci + 1}: "${consequences[i].label}" and "${consequences[k].label}" share the same consequence`)
      }
    })
    add('choice_continuity', problems.length ? 'fail' : 'pass', problems.length ? problems.join('; ') : `${chapter.choices.length} choice(s), ${optionCount} option(s) with distinct consequences`, { problems })
  }

  const allText = [chapter.text, ...chapter.choices.flatMap((c) => [c?.prompt ?? '', ...(c?.options ?? []).flatMap((o) => [o?.label ?? '', o?.consequence ?? '', o?.outcomeText ?? ''])])].join('\n')
  if (rubric.zeroEmDash) {
    const hits = []
    allText.split(/\r?\n/).forEach((line, n) => {
      const idx = line.search(/\u2014|\u2015|\s--\s/)
      if (idx >= 0) hits.push(`line ${n + 1}`)
    })
    add('zero_em_dash', hits.length ? 'fail' : 'pass', hits.length ? `em dash found at ${hits.join(', ')}` : 'no em dashes', { hits })
  }
  if (rubric.maxExclamationsPer100 != null) {
    const ex = (allText.match(/[!！]/g) || []).length
    const per100 = length ? (ex / length) * 100 : 0
    add('exclamation_density', per100 <= rubric.maxExclamationsPer100 ? 'pass' : 'fail', `${ex} exclamation(s), ${per100.toFixed(2)} per 100 ${unit}`)
  }
  for (const pat of rubric.bannedPatterns ?? []) {
    let re
    try { re = new RegExp(pat, 'gu') } catch { add(`banned:${pat}`, 'fail', 'invalid regex in rubric'); continue }
    const found = allText.match(re) || []
    add(`banned:${pat}`, found.length ? 'fail' : 'pass', found.length ? `${found.length} match(es)` : 'no matches')
  }

  const failed = checks.filter((c) => c.status === 'fail').map((c) => c.id)
  return { id: chapter.id, language: lang, tier: chapter.tier ?? null, length, unit, verdict: failed.length ? 'FAIL' : 'PASS', failedChecks: failed, checks }
}

// Chapter JSON may only TIGHTEN rubric limits, never loosen them.
const TIGHTEN_MAX = new Set(['lengthFloor', 'continuityMinOverlap', 'continuityMinOverlapRatio'])
const TIGHTEN_MIN = new Set(['lengthCeiling', 'stumbleRatioCeiling', 'maxExclamationsPer100'])
const TIGHTEN_OR = new Set(['requireStumbleData', 'choiceContinuity', 'requireChoices', 'zeroEmDash'])
function tighten(base, over) {
  const out = { ...base }
  for (const [k, v] of Object.entries(over ?? {})) {
    if (v === undefined) continue
    if (TIGHTEN_MAX.has(k)) out[k] = typeof v === 'number' ? (typeof out[k] === 'number' ? Math.max(out[k], v) : v) : out[k]
    else if (TIGHTEN_MIN.has(k)) out[k] = typeof v === 'number' ? (typeof out[k] === 'number' ? Math.min(out[k], v) : v) : out[k]
    else if (TIGHTEN_OR.has(k)) out[k] = Boolean(out[k]) || v === true
    else if (k === 'bannedPatterns') out[k] = [...new Set([...(out[k] ?? []), ...(Array.isArray(v) ? v : [])])]
    else if (k === 'language') continue
    else out[k] = v
  }
  return out
}
function rubricFor(chapter, extra = {}) {
  const trusted = { ...DEFAULT_RUBRIC, ...fileRubric, ...extra }
  return tighten(trusted, chapter.rubric)
}
function effectiveFloor(chapter, rubric) {
  if (typeof chapter.lengthFloor !== 'number') return rubric.lengthFloor
  if (typeof rubric.lengthFloor !== 'number') return chapter.lengthFloor
  return Math.max(chapter.lengthFloor, rubric.lengthFloor)
}

let report
if (opts.golden) {
  const gp = resolve(opts.golden)
  const golden = readJson(gp)
  const cases = Array.isArray(golden.cases) ? golden.cases : null
  if (!cases) { console.error('Golden set must have a "cases" array'); process.exit(2) }
  const results = cases.map((c, i) => {
    let chapter
    if (c.path) chapter = loadChapter(resolve(dirname(gp), c.path))
    else if (c.chapter) chapter = normalizeChapter(c.chapter, c.id ?? `case-${i + 1}`)
    else { console.error(`Golden case ${c.id ?? i} has neither "path" nor "chapter"`); process.exit(2) }
    const r = evaluate(chapter, rubricFor(chapter, { ...(golden.rubric ?? {}), ...(c.rubric ?? {}) }))
    const expect = (c.expect ?? 'PASS').toUpperCase()
    let matched = r.verdict === expect
    if (matched && Array.isArray(c.expectFailedChecks)) {
      matched = c.expectFailedChecks.every((id) => r.failedChecks.includes(id))
    }
    return { case: c.id ?? chapter.id, expect, matchedExpectation: matched, ...r }
  })
  const mismatches = results.filter((r) => !r.matchedExpectation).length
  report = { ok: mismatches === 0, mode: 'golden', goldenSet: gp, cases: results.length, mismatches, results }
} else {
  const results = opts.files.map((f) => { const ch = loadChapter(f); return { file: f, ...evaluate(ch, rubricFor(ch)) } })
  const failed = results.filter((r) => r.verdict === 'FAIL').length
  report = { ok: failed === 0, mode: 'chapters', chapters: results.length, failed, results }
}

if (!opts.quiet) console.log(JSON.stringify(report, null, 2))
if (opts.out) writeFileSync(resolve(opts.out), JSON.stringify(report, null, 2) + '\n')
if (report.mode === 'golden') {
  for (const r of report.results) console.error(`${r.matchedExpectation ? 'OK  ' : 'MISS'} ${r.case}: verdict ${r.verdict}, expected ${r.expect}${r.failedChecks.length ? ` (failed: ${r.failedChecks.join(', ')})` : ''}`)
  console.error(`${report.ok ? 'PASS' : 'FAIL'} story eval golden set: ${report.cases} case(s), ${report.mismatches} mismatch(es)`)
} else {
  for (const r of report.results) console.error(`${r.verdict} ${r.file}: ${r.length} ${r.unit}${r.failedChecks.length ? ` (failed: ${r.failedChecks.join(', ')})` : ''}`)
  console.error(`${report.ok ? 'PASS' : 'FAIL'} story eval: ${report.chapters} chapter(s), ${report.failed} failed`)
}
process.exit(report.ok ? 0 : 1)
