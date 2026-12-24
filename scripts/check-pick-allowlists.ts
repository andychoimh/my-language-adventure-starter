// Build-time drift check: the worker's pick allowlists must match the chapter catalog.
// Run: npx tsx scripts/check-pick-allowlists.ts   (wired into npm run build and npm test)
//
// progress-api/_worker.js only forwards known Tomorrow picks to the completion webhook.
// If a new chapter introduces pick ids that are missing from the worker lists, the build
// fails here so the worker lists are updated before that chapter can ship.
import { chaptersByProfile } from '../src/data/chapters/index.ts'
import { KNOWN_TOMORROW_PICKS, KNOWN_BRANCH_CHOICES } from '../progress-api/_worker.js'

export function catalogPickIds(catalog: Record<string, any[]> = chaptersByProfile as any) {
  const tomorrowIds = new Set<string>()
  const branchIds = new Set<string>()
  for (const reader of Object.keys(catalog)) {
    for (const c of catalog[reader] || []) {
      for (const o of c.chapter2Choices || []) if (o?.id) tomorrowIds.add(o.id)
      if (c.requiredTomorrowPick) tomorrowIds.add(c.requiredTomorrowPick)
      for (const o of c.fork?.choices || []) if (o?.id) branchIds.add(o.id)
      for (const k of Object.keys(c.branches || {})) branchIds.add(k)
    }
  }
  return { tomorrowIds, branchIds }
}

export function compareAllowlists(workerIds: Iterable<string>, catalogIds: Set<string>) {
  const worker = new Set(workerIds)
  return {
    missingInWorker: [...catalogIds].filter((id) => !worker.has(id)).sort(),
    extraInWorker: [...worker].filter((id) => !catalogIds.has(id)).sort(),
  }
}

const isEntry = (process.argv[1] || '').endsWith('check-pick-allowlists.ts')
if (isEntry) {
  const { tomorrowIds, branchIds } = catalogPickIds()
  const problems: string[] = []
  const checks: [string, Iterable<string>, Set<string>][] = [
    ['KNOWN_TOMORROW_PICKS', KNOWN_TOMORROW_PICKS, tomorrowIds],
    ['KNOWN_BRANCH_CHOICES', KNOWN_BRANCH_CHOICES, branchIds],
  ]
  for (const [name, workerIds, catalogIds] of checks) {
    const { missingInWorker, extraInWorker } = compareAllowlists(workerIds, catalogIds)
    if (missingInWorker.length) problems.push(`${name} in progress-api/_worker.js is missing catalog ids: ${missingInWorker.join(', ')}`)
    if (extraInWorker.length) problems.push(`${name} in progress-api/_worker.js lists ids not in the catalog: ${extraInWorker.join(', ')}`)
    if (!missingInWorker.length && !extraInWorker.length) console.log(`  PASS ${name} matches the chapter catalog (${catalogIds.size} ids)`)
  }
  if (problems.length) {
    for (const p of problems) console.error('  FAIL ' + p)
    console.error('Pick allowlist drift: update progress-api/_worker.js to match src/data/chapters before building.')
    process.exit(1)
  }
  console.log('Pick allowlist check passed.')
}
