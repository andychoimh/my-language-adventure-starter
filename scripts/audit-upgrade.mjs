import { chapters } from '../src/data/chapters/index.ts'
import { scenePlainText } from '../src/data/parse.ts'
let bad = 0
for (const c of Object.values(chapters)) {
  const scenes = [...c.scenesBeforeFork, ...Object.values(c.branches).flat()]
  const missing = new Set()
  for (const s of scenes) for (const p of s.paragraphs) for (const seg of p) if (seg.kind === 'word' && !c.lexicon[seg.text]) missing.add(seg.text)
  console.log(`${c.profile}: missing lexicon keys = ${missing.size}${missing.size ? ' -> ' + [...missing].join(', ') : ''}`)
  if (missing.size) bad++
  for (const [bid, br] of Object.entries(c.branches)) {
    const text = [...c.scenesBeforeFork, ...br].map(s => scenePlainText(s.paragraphs)).join('')
    const present = c.keyWords.filter(w => text.includes(w))
    console.log(`  path ${bid}: golden phrases in text ${present.length}/${c.keyWords.length}: ${present.join(' ')}`)
    const untagged = c.keyWords.filter(w => !c.lexicon[w]?.gloss.includes('好词'))
    if (untagged.length) { console.log('  UNTAGGED', untagged); bad++ }
  }
}
process.exit(bad ? 1 : 0)
