// Unit tests: cross-device cloud read-back merge (mergeCloudReaderState) and the
// privacy-minimal GET /api/reader-state worker endpoint.
// Run: npx tsx scripts/test-reader-state.ts

// --- minimal browser stubs (must exist before the modules run) ---
class MemoryStorage {
  private map = new Map<string, string>()
  get length() { return this.map.size }
  key(i: number) { return [...this.map.keys()][i] ?? null }
  getItem(k: string) { return this.map.has(k) ? this.map.get(k)! : null }
  setItem(k: string, v: string) { this.map.set(k, String(v)) }
  removeItem(k: string) { this.map.delete(k) }
  clear() { this.map.clear() }
}
const store = new MemoryStorage()
const g = globalThis as unknown as Record<string, unknown>
g.localStorage = store
g.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout })
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true, webdriver: false }, configurable: true })
let posted: unknown[] = []
g.fetch = async (_url: string, init?: RequestInit) => {
  if (init?.method === 'POST') posted.push(JSON.parse(String(init.body)))
  return new Response(JSON.stringify({ ok: true }), { status: 200 })
}

const { mergeCloudReaderState, trackChapterCompleted, syncNow, loadAllProgress } = await import('../src/lib/progressSync.ts')
const { emptyProgress, loadProgress, storageKey } = await import('../src/lib/storage.ts')
const worker = (await import('../progress-api/_worker.js')).default

let pass = 0
let fail = 0
function check(name: string, ok: boolean, detail = '') {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' | ' + detail : ''}`)
}
const tick = () => new Promise((r) => setTimeout(r, 20))
const sentMap = () => JSON.parse(store.getItem('storybook-home-v1:sync-sent') || '{}') as Record<string, string>

const cloud = {
  ok: true,
  readers: {
    lammy: { completed: [{ chapterId: 'lammy-ch1', choiceId: 'archive', tomorrowPick: 'clock-keeper', completedAt: '2026-12-21T12:00:44.482Z' }] },
    piggy: { completed: [{ chapterId: 'piggy-ch1', choiceId: 'beach', tomorrowPick: 'big-dino', completedAt: '2026-12-21T03:35:25.445Z' }] },
  },
}

// 1. Merge into empty localStorage (fresh device)
store.clear()
let result = mergeCloudReaderState(cloud)
const lammy1 = loadProgress('lammy', 'lammy-ch1')
const piggy1 = loadProgress('piggy', 'piggy-ch1')
check('fresh device: both readers reported changed', JSON.stringify(result.changedReaders) === JSON.stringify(['lammy', 'piggy']), JSON.stringify(result))
check('fresh device: both readers reported fresh', JSON.stringify(result.freshReaders) === JSON.stringify(['lammy', 'piggy']))
check('fresh device: lammy ch1 marked complete', Boolean(lammy1.completedAt) && lammy1.phase === 'cover')
check('fresh device: lammy ch1 keeps branch and Tomorrow pick', lammy1.chosenBranchId === 'archive' && lammy1.tomorrowChoiceId === 'clock-keeper')
check('fresh device: lammy completedAt copied from cloud', lammy1.completedAt === Date.parse('2026-12-21T12:00:44.482Z'))
check('fresh device: piggy ch1 keeps Tomorrow pick big-dino', Boolean(piggy1.completedAt) && piggy1.tomorrowChoiceId === 'big-dino')
check('fresh device: new records start with no stumble words', Object.keys(lammy1.stumble).length === 0)
check('fresh device: completions marked as already sent', Object.keys(sentMap()).some((k) => k.endsWith(':lammy:lammy-ch1:chapter_completed')) && Object.keys(sentMap()).some((k) => k.endsWith(':piggy:piggy-ch1:chapter_completed')))

// Hydrated completions must not be uploaded back
posted = []
trackChapterCompleted('lammy', loadProgress('lammy', 'lammy-ch1'))
trackChapterCompleted('piggy', loadProgress('piggy', 'piggy-ch1'))
await tick()
check('fresh device: opening hydrated chapters uploads nothing', posted.length === 0, posted.length + ' posts')
await syncNow('lammy')
await tick()
check('fresh device: parent Sync now does not re-upload hydrated completion', posted.length === 0, posted.length + ' posts')

// Tapping a word on a hydrated chapter changes the fingerprint but must still not upload
const tapped = loadProgress('lammy', 'lammy-ch1')
tapped.stumble = { '档案室': { text: '档案室', count: 1, lastAt: Date.now() } }
store.setItem(storageKey('lammy', 'lammy-ch1'), JSON.stringify(tapped))
trackChapterCompleted('lammy', tapped)
await tick()
check('hydrated chapter with new tapped word still uploads nothing', posted.length === 0, posted.length + ' posts')

// Changing the Tomorrow pick on this device is a real change and uploads
const repicked = { ...loadProgress('lammy', 'lammy-ch1'), tomorrowChoiceId: 'talking-map' }
trackChapterCompleted('lammy', repicked)
await tick()
check('changed Tomorrow pick on hydrated chapter uploads once', posted.length === 1, posted.length + ' posts')

// Second merge is a no-op
result = mergeCloudReaderState(cloud)
check('repeat merge reports no changes', result.changedReaders.length === 0, JSON.stringify(result))

// 2. Existing richer local record is preserved
store.clear()
const rich = {
  ...emptyProgress('lammy-ch1'),
  phase: 'branch' as const,
  branchSceneIndex: 1,
  chosenBranchId: 'roof',
  decisionText: '因为屋顶比较高',
  stumble: { '屋顶': { text: '屋顶', count: 3, lastAt: 1 } },
  stamps: { firstTryBrave: true, stumbleBuster: false, screenShutTeacher: true, offlineBuilder: false },
}
store.setItem(storageKey('lammy', 'lammy-ch1'), JSON.stringify(rich))
result = mergeCloudReaderState(cloud)
const merged = loadProgress('lammy', 'lammy-ch1')
check('richer local: reader not reported fresh', !result.freshReaders.includes('lammy'), JSON.stringify(result))
check('richer local: stumble words preserved', merged.stumble['屋顶']?.count === 3)
check('richer local: stamps preserved', merged.stamps.screenShutTeacher === true && merged.stamps.firstTryBrave === true)
check('richer local: written reason preserved', merged.decisionText === '因为屋顶比较高')
check('richer local: local branch choice preserved', merged.chosenBranchId === 'roof')
check('richer local: page position preserved', merged.phase === 'branch' && merged.branchSceneIndex === 1)
check('richer local: completion filled in from cloud', Boolean(merged.completedAt))
check('richer local: missing Tomorrow pick filled from cloud', merged.tomorrowChoiceId === 'clock-keeper')
posted = []
trackChapterCompleted('lammy', merged)
await tick()
check('richer local: merged completion not uploaded back', posted.length === 0, posted.length + ' posts')

// 3. Local record already complete stays as is
store.clear()
const done = { ...emptyProgress('piggy-ch1'), phase: 'finish' as const, completedAt: 123, tomorrowChoiceId: 'big-dino', chosenBranchId: 'beach' }
store.setItem(storageKey('piggy', 'piggy-ch1'), JSON.stringify(done))
result = mergeCloudReaderState(cloud)
check('already complete local: no change reported for piggy', !result.changedReaders.includes('piggy'), JSON.stringify(result))
check('already complete local: completedAt untouched', loadProgress('piggy', 'piggy-ch1').completedAt === 123)

// 4. Bad payloads are ignored safely
store.clear()
check('null payload ignored', mergeCloudReaderState(null).changedReaders.length === 0)
check('missing readers ignored', mergeCloudReaderState({ ok: true }).changedReaders.length === 0)
mergeCloudReaderState({ ok: true, readers: { lammy: { completed: [{ chapterId: '../x', choiceId: null, tomorrowPick: null, completedAt: null }, { chapterId: 'piggy-ch1', choiceId: null, tomorrowPick: null, completedAt: null }] } } } as never)
check('invalid or cross-reader chapter ids ignored', loadAllProgress('lammy').length === 0 && loadAllProgress('piggy').length === 0)

// 5. Worker endpoint privacy
const rows = [
  { reader: 'lammy', chapter_id: 'lammy-ch1', event_type: 'chapter_completed', choice_id: 'archive', tomorrow_pick: 'clock-keeper', diligence_note: '{"completed":true}', occurred_at: '2026-12-21T12:00:44.482Z', received_at: '2026-12-21T13:25:10.204Z', stumble_words: '["屋顶"]', reason_text: 'secret', device_id: 'dev-1' },
  { reader: 'piggy', chapter_id: 'piggy-ch1', event_type: 'manual_sync', choice_id: 'beach', tomorrow_pick: null, diligence_note: '{"completed":false}', occurred_at: '2026-12-20T01:00:00.000Z', received_at: '2026-12-20T01:00:00.000Z' },
  { reader: 'piggy', chapter_id: 'piggy-ch1', event_type: 'chapter_completed', choice_id: 'beach', tomorrow_pick: 'big-dino', diligence_note: '{"completed":true}', occurred_at: '2026-12-21T03:35:25.445Z', received_at: '2026-12-21T12:32:39.713Z' },
]
const env = {
  READ_TOKEN: 'unit-test-token',
  DB: {
    prepare(sql: string) {
      return {
        bind() { return this },
        async all() {
          if (sql.includes('FROM reading_events') && sql.includes('chapter_completed')) return { results: rows }
          return { results: rows.map((r, i) => ({ ...r, id: 'r' + i, recall_passed: null })) }
        },
        async first() { return null },
        async run() { return { meta: { changes: 0 } } },
      }
    },
  },
  ASSETS: { fetch: async () => new Response('asset') },
}
const call = (path: string, init?: RequestInit) => worker.fetch(new Request('https://your-family-adventure.pages.dev' + path, init), env, { waitUntil() {} })
let res = await call('/api/reader-state')
let body = await res.json() as { ok: boolean; readers: Record<string, { completed: Record<string, unknown>[] }> }
const text = JSON.stringify(body)
check('worker: GET /api/reader-state is 200', res.status === 200, String(res.status))
check('worker: Cache-Control no-store', (res.headers.get('cache-control') || '').includes('no-store'), res.headers.get('cache-control') || '')
check('worker: returns both readers', Boolean(body.readers.lammy && body.readers.piggy))
check('worker: lammy completion fields', JSON.stringify(body.readers.lammy.completed) === JSON.stringify([{ chapterId: 'lammy-ch1', choiceId: 'archive', tomorrowPick: 'clock-keeper', completedAt: '2026-12-21T12:00:44.482Z' }]), JSON.stringify(body.readers.lammy.completed))
check('worker: piggy incomplete manual_sync not counted, completion kept', body.readers.piggy.completed.length === 1 && body.readers.piggy.completed[0].tomorrowPick === 'big-dino', JSON.stringify(body.readers.piggy.completed))
check('worker: no sensitive fields leak', !/stumble|reason|diligence|device/i.test(text), text)
check('worker: security headers on API', res.headers.get('x-content-type-options') === 'nosniff')
res = await call('/api/reader-state?reader=piggy')
body = await res.json() as typeof body
check('worker: ?reader=piggy returns only piggy', Boolean(body.readers.piggy) && !body.readers.lammy)
res = await call('/api/reader-state?reader=test')
check('worker: ?reader=test is 400', res.status === 400, String(res.status))
res = await call('/api/reader-state', { headers: { Origin: 'https://evil.example' } })
check('worker: foreign Origin is 403', res.status === 403, String(res.status))
res = await call('/api/reader-state', { method: 'POST' })
check('worker: POST /api/reader-state is 404', res.status === 404, String(res.status))
res = await call('/api/summary')
check('worker: GET /api/summary without token still 401', res.status === 401, String(res.status))

console.log(`\n=== READER STATE UNIT: ${pass}/${pass + fail} passed ===`)
if (fail) process.exit(1)
