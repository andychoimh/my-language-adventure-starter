// Writes dist/catalog.json: the live chapter catalog the app polls for newly deployed chapters.
// Run automatically at the end of `npm run build`.
import { mkdirSync, writeFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { chaptersByProfile } from '../src/data/chapters/index.ts'
import { chapterNumberOf } from '../src/lib/chapterVisibility.ts'

let buildId = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)
try {
  buildId = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim() + '-' + buildId
} catch {
  // keep timestamp id
}

const chapters = []
for (const reader of Object.keys(chaptersByProfile)) {
  chaptersByProfile[reader].forEach((chapter, index) => {
    chapters.push({
      id: chapter.id,
      reader,
      chapterNumber: chapterNumberOf(chapter, index),
      title: chapter.title,
      parentChapterId: chapter.parentChapterId ?? null,
      requiredTomorrowPick: chapter.requiredTomorrowPick ?? null,
    })
  })
}

mkdirSync('dist', { recursive: true })
writeFileSync('dist/catalog.json', JSON.stringify({ buildId, generatedAt: new Date().toISOString(), chapters }, null, 2) + '\n')
console.log(`catalog.json: ${chapters.length} chapters, buildId ${buildId}`)
