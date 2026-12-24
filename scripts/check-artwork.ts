// Build-time artwork check. See STORYBOOK-DESIGN-SPEC.md section 5.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { chaptersByProfile } from '../src/data/chapters/index.ts'
import type { Chapter } from '../src/types.ts'

const root = process.cwd()
const illoDir = join(root, 'public', 'illustrations')
const MAX_BYTES = 160 * 1024
const MIN_ART_PER_CHAPTER = 6
const errors: string[] = []

// Read the art map from the component source so the check matches what the app renders.
const illoSrc = readFileSync(join(root, 'src', 'components', 'Illustrations.tsx'), 'utf8')
const artFiles: Record<string, string> = {}
const mapBlock = illoSrc.match(/export const ART_FILES[^{]*\{([\s\S]*?)\n\}/)
if (!mapBlock) errors.push('Illustrations.tsx: export const ART_FILES map not found')
for (const m of (mapBlock?.[1] ?? '').matchAll(/'([^']+)'\s*:\s*'([^']+)'/g)) artFiles[m[1]] = m[2]

function webpSize(buf: Buffer): { w: number; h: number } | null {
  if (buf.length < 30 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null
  const chunk = buf.toString('ascii', 12, 16)
  if (chunk === 'VP8X') return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) }
  if (chunk === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff }
  if (chunk === 'VP8L') {
    const b = buf.readUInt32LE(21)
    return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 }
  }
  return null
}

const checkedFiles = new Set<string>()
function checkArt(chapter: Chapter, where: string, name: string, used: Set<string>) {
  const src = artFiles[name]
  if (!src) {
    errors.push(`${chapter.id} ${where}: art "${name}" has no entry in ART_FILES (flat placeholder or missing art)`)
    return
  }
  if (!src.startsWith('/illustrations/') || !src.endsWith('.webp')) {
    errors.push(`${chapter.id} ${where}: art "${name}" maps to "${src}", which is not a .webp under public/illustrations/`)
    return
  }
  used.add(src)
  if (checkedFiles.has(src)) return
  checkedFiles.add(src)
  const file = join(root, 'public', src)
  if (!existsSync(file)) {
    errors.push(`${chapter.id} ${where}: missing file public${src}`)
    return
  }
  const bytes = statSync(file).size
  if (bytes >= MAX_BYTES) errors.push(`public${src}: ${Math.round(bytes / 1024)} KB, must be under 160 KB`)
  const dims = webpSize(readFileSync(file))
  if (!dims) errors.push(`public${src}: not a valid WebP file`)
  else if (dims.w !== 960 || dims.h !== 540) errors.push(`public${src}: ${dims.w}x${dims.h}, must be 960x540`)
}

let chaptersChecked = 0
for (const list of Object.values(chaptersByProfile)) {
  for (const chapter of list) {
    chaptersChecked++
    const used = new Set<string>()
    checkArt(chapter, 'cover', chapter.coverArt, used)
    chapter.scenesBeforeFork.forEach((s) => checkArt(chapter, `scene ${s.id}`, s.art, used))
    for (const [branchId, scenes] of Object.entries(chapter.branches)) {
      scenes.forEach((s) => checkArt(chapter, `branch ${branchId} scene ${s.id}`, s.art, used))
    }
    if (used.size < MIN_ART_PER_CHAPTER) {
      errors.push(`${chapter.id}: only ${used.size} distinct illustrations, need at least ${MIN_ART_PER_CHAPTER}`)
    }
    console.log(`${chapter.id}: ${used.size} distinct .webp illustrations`)
  }
}

// No flat placeholder SVG art anywhere in active story rendering or on the shelf.
if (/<svg[\s>]/.test(illoSrc)) errors.push('Illustrations.tsx: contains inline <svg> art; flat placeholder SVGs are not allowed')
const homeSrc = readFileSync(join(root, 'src', 'pages', 'HomePage.tsx'), 'utf8')
if (/<svg[\s>]/.test(homeSrc)) errors.push('HomePage.tsx: contains inline <svg> on the bookshelf; covers must use framed .webp art')
const shelfImgs = [...homeSrc.matchAll(/<img[^>]*src="([^"]+)"/g)].map((m) => m[1])
// A bookshelf rendered from the readers list shows one cover per configured reader.
const dynamicShelf = /READERS\.map\(/.test(homeSrc) && /src=\{reader\.coverSrc\}/.test(homeSrc)
const profiles = Object.keys(chaptersByProfile).length
if (!dynamicShelf && shelfImgs.length < profiles) errors.push(`HomePage.tsx: bookshelf shows ${shelfImgs.length} cover images for ${profiles} readers`)
// The brand emblem in the masthead is allowed alongside the shelf covers.
const brandEmblems = new Set(['/brand/emblem-256.png'])
for (const src of shelfImgs) {
  if (brandEmblems.has(src)) {
    if (!existsSync(join(root, 'public', src))) errors.push(`HomePage.tsx: brand emblem public${src} is missing`)
  }
  else if (!src.startsWith('/illustrations/') || !src.endsWith('.webp')) errors.push(`HomePage.tsx: shelf image "${src}" is not a .webp under public/illustrations/`)
  else if (!existsSync(join(root, 'public', src))) errors.push(`HomePage.tsx: shelf image public${src} is missing`)
}
if (existsSync(illoDir)) {
  for (const f of readdirSync(illoDir)) {
    if (f.toLowerCase().endsWith('.svg')) errors.push(`public/illustrations/${f}: SVG files are not allowed in the illustrations folder`)
  }
}

if (errors.length) {
  console.error('\nArtwork check failed:')
  for (const e of errors) console.error('  - ' + e)
  process.exit(1)
}
console.log(`\nArtwork check passed: ${chaptersChecked} active chapters, ${checkedFiles.size} .webp files, no placeholder SVGs.`)
