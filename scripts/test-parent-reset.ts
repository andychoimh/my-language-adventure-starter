// Unit tests: confirmed, cloud-synced Parent Reset.
// Covers the worker (chapter_reset superseding, PIN and origin checks) and the client
// (local clearing, pending offline reset blocking stale cloud read-back, cloud resets on other devices).
// Run: npx tsx scripts/test-parent-reset.ts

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

type ResetCall = { url: string; body: Record<string, unknown> }
let resetCalls: ResetCall[] = []
let resetMode: 'ok' | 'offline' | 'wrongpin' = 'ok'
g.fetch = async (url: string, init?: RequestInit) => {
  if (init?.method === 'POST' && String(url).endsWith('/reset')) {
    resetCalls.push({ url: String(url), body: JSON.parse(String(init.body)) })
    if (resetMode === 'offline') throw new TypeError('Failed to fetch')
    if (resetMode === 'wrongpin') return new Response(JSON.stringify({ ok: false }), { status: 403 })
    return new Response(JSON.stringify({ ok: true, resetAt: new Date().toISOString() }), { status: 200 })
  }
  return new Response(JSON.stringify({ ok: true }), { status: 200 })
}

const sync = await import('../src/lib/progressSync.ts')
const { emptyProgress, loadProgress, storageKey } = await import('../src/lib/storage.ts')
const worker = (await import('../progress-api/_worker.js')).default

let pass = 0
let fail = 0
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' | ' + detail : ''}`)
}

// ---------------- Worker with an in-memory D1 stand-in ----------------
type Row = Record<string, string | null>
function makeEnv(rows: Row[], parentPin?: string) {
  return {
    READ_TOKEN: 'unit-test-token',
    PARENT_PIN: parentPin ?? '5927',
    ALLOW_LOCALHOST_CORS: '1',
    DB: {
      prepare(sql: string) {
        let binds: unknown[] = []
        const stmt = {
          bind(...args: unknown[]) { binds = args; return stmt },
          async all() {
            const sorted = [...rows].sort((a, b) => String(a.occurred_at).localeCompare(String(b.occurred_at)) || String(a.received_at).localeCompare(String(b.received_at)))
            return { results: sorted }
          },
          async first() {
            if (sql.includes('reset_denied')) {
              const since = String(binds[0])
              return {
                resets: rows.filter((r) => r.event_type === 'chapter_reset' && String(r.received_at) >= since).length,
                denied: rows.filter((r) => r.event_type === 'reset_denied' && String(r.received_at) >= since).length,
              }
            }
            return null
          },
          async run() {
            if (!sql.startsWith('CREATE') && sql.includes("'reset_denied'")) {
              rows.push({ id: String(binds[0]), reader: 'test', chapter_id: 'reset-pin', event_type: 'reset_denied', device_id: (binds[1] as string) ?? null, occurred_at: String(binds[2]), received_at: String(binds[2]) })
            } else if (!sql.startsWith('CREATE') && sql.includes("'chapter_reset'")) {
              rows.push({ id: String(binds[0]), reader: String(binds[1]), chapter_id: String(binds[2]), event_type: 'chapter_reset', device_id: (binds[3] as string) ?? null, occurred_at: String(binds[4]), received_at: String(binds[4]) })
            }
            return { meta: { changes: 1 } }
          },
        }
        return stmt
      },
    },
    ASSETS: { fetch: async () => new Response('asset') },
  }
}

const SITE = 'https://your-family-adventure.pages.dev'
const baseRows = (): Row[] => [
  { id: 'a1', reader: 'lammy', chapter_id: 'lammy-ch1', event_type: 'chapter_completed', choice_id: 'archive', tomorrow_pick: 'clock-keeper', diligence_note: '{"completed":true}', occurred_at: '2026-12-21T12:00:44.482Z', received_at: '2026-12-21T13:25:10.204Z', stumble_words: '["屋顶"]', reason_text: null, device_id: 'dev-1', recall_passed: null },
  { id: 's1', reader: 'piggy', chapter_id: 'piggy-ch1', event_type: 'chapter_completed', choice_id: 'beach', tomorrow_pick: 'big-dino', diligence_note: '{"completed":true}', occurred_at: '2026-12-21T03:35:25.445Z', received_at: '2026-12-21T12:32:39.713Z', stumble_words: '[]', reason_text: null, device_id: 'dev-2', recall_passed: null },
]

async function call(env: unknown, path: string, init?: RequestInit) {
  return worker.fetch(new Request(SITE + path, init), env, { waitUntil() {} })
}
function resetReq(body: unknown, origin: string | null = SITE): RequestInit {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (origin) headers.Origin = origin
  return { method: 'POST', headers, body: JSON.stringify(body) }
}
type State = { readers: Record<string, { completed: { chapterId: string; tomorrowPick: string | null }[]; reset: { chapterId: string; resetAt: string }[] }> }
type Summary = { readers: Record<string, { completedChapterIds: string[] }> }
const state = async (env: unknown) => (await (await call(env, '/api/reader-state')).json()) as State
const summary = async (env: unknown) => (await (await call(env, '/api/summary', { headers: { Authorization: 'Bearer unit-test-token' } })).json()) as Summary

{
  const rows = baseRows()
  const env = makeEnv(rows)
  let res = await call(env, '/api/reset', resetReq({ reader: 'lammy', chapterId: 'lammy-ch1', pin: '5927' }, 'https://evil.example'))
  check('worker: foreign Origin reset is 403', res.status === 403, String(res.status))
  res = await call(env, '/api/reset', resetReq({ reader: 'lammy', chapterId: 'lammy-ch1', pin: '5927' }, 'https://evil.your-family-adventure.pages.dev.example.com'))
  check('worker: lookalike Origin reset is 403', res.status === 403, String(res.status))
  res = await call(env, '/api/reset', resetReq({ reader: 'lammy', chapterId: 'lammy-ch1', pin: '5927' }, null))
  check('worker: missing Origin reset is 403', res.status === 403, String(res.status))
  res = await call(env, '/api/reset', resetReq({ reader: 'lammy', chapterId: 'lammy-ch1' }))
  check('worker: missing PIN is 401', res.status === 401, String(res.status))
  res = await call(env, '/api/reset', resetReq({ reader: 'lammy', chapterId: 'lammy-ch1', pin: '0000' }))
  check('worker: wrong PIN is 403', res.status === 403, String(res.status))
  res = await call(env, '/api/reset', resetReq({ reader: 'test', chapterId: 'lammy-ch1', pin: '5927' }))
  check('worker: reader test is 400', res.status === 400, String(res.status))
  res = await call(env, '/api/reset', resetReq({ reader: 'lammy', chapterId: 'piggy-ch1', pin: '5927' }))
  check('worker: chapter of the other reader is 400', res.status === 400, String(res.status))
  res = await call(env, '/api/reset', resetReq({ reader: 'lammy', chapterId: '../x', pin: '5927' }))
  check('worker: malformed chapterId is 400', res.status === 400, String(res.status))
  res = await call(env, '/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: SITE }, body: '{bad' })
  check('worker: invalid JSON is 400', res.status === 400, String(res.status))
  res = await call(env, '/api/reset', { method: 'GET' })
  check('worker: GET /api/reset is 404', res.status === 404, String(res.status))
  check('worker: refused resets wrote no chapter_reset rows', rows.filter((r) => r.event_type === 'chapter_reset').length === 0)
  check('worker: wrong/missing PIN attempts counted as reset_denied under reader test', rows.filter((r) => r.event_type === 'reset_denied' && r.reader === 'test').length === 2)
  check('worker: denied rows never store the guessed PIN', !JSON.stringify(rows).includes('0000'))
  let st = await state(env)
  check('worker: before reset lammy ch1 completed', st.readers.lammy.completed.length === 1 && st.readers.lammy.reset.length === 0)

  res = await call(env, '/api/reset', resetReq({ reader: 'lammy', chapterId: 'lammy-ch1', pin: '5927', deviceId: 'dev-parent' }, 'https://your-family-adventure.pages.dev'))
  const body = (await res.json()) as { ok: boolean; resetAt: string }
  check('worker: valid reset from legacy host is 200', res.status === 200 && body.ok === true, String(res.status))
  const resetRows = rows.filter((r) => r.event_type === 'chapter_reset')
  check('worker: chapter_reset recorded with occurred_at and received_at', resetRows.length === 1 && Boolean(resetRows[0].occurred_at) && Boolean(resetRows[0].received_at))
  check('worker: audit trail keeps the original completion row', rows.some((r) => r.id === 'a1'))
  st = await state(env)
  check('worker: reset supersedes older completion in reader-state', st.readers.lammy.completed.length === 0, JSON.stringify(st.readers.lammy))
  check('worker: reader-state lists lammy-ch1 as reset', st.readers.lammy.reset.length === 1 && st.readers.lammy.reset[0].chapterId === 'lammy-ch1')
  check('worker: piggy untouched by lammy reset', st.readers.piggy.completed.length === 1 && st.readers.piggy.reset.length === 0)
  check('worker: reader-state still leaks nothing sensitive', !/stumble|reason|diligence|device/i.test(JSON.stringify(st)))
  let sum = await summary(env)
  check('worker: summary treats reset chapter as not completed', !sum.readers.lammy.completedChapterIds.includes('lammy-ch1'), JSON.stringify(sum.readers.lammy.completedChapterIds))
  check('worker: summary keeps piggy ch1', sum.readers.piggy.completedChapterIds.includes('piggy-ch1'))

  // Late offline upload of the OLD completion (occurred before reset, received after) must not undo the reset.
  rows.push({ id: 'a1-late', reader: 'lammy', chapter_id: 'lammy-ch1', event_type: 'chapter_completed', choice_id: 'archive', tomorrow_pick: 'clock-keeper', diligence_note: '{"completed":true}', occurred_at: '2026-12-21T12:00:44.482Z', received_at: new Date(Date.now() + 60000).toISOString(), stumble_words: '[]', reason_text: null, device_id: 'dev-3', recall_passed: null })
  st = await state(env)
  check('worker: late-synced old completion does not undo the reset', st.readers.lammy.completed.length === 0)

  // Child finishes the chapter again after the reset.
  const later = new Date(Date.now() + 3600 * 1000).toISOString()
  rows.push({ id: 'a1-again', reader: 'lammy', chapter_id: 'lammy-ch1', event_type: 'chapter_completed', choice_id: 'roof', tomorrow_pick: 'talking-map', diligence_note: '{"completed":true}', occurred_at: later, received_at: later, stumble_words: '[]', reason_text: null, device_id: 'dev-1', recall_passed: null })
  st = await state(env)
  check('worker: newer completion supersedes the reset in reader-state', st.readers.lammy.completed.length === 1 && st.readers.lammy.completed[0].tomorrowPick === 'talking-map', JSON.stringify(st.readers.lammy))
  check('worker: reader-state no longer lists it as reset', st.readers.lammy.reset.length === 0)
  sum = await summary(env)
  check('worker: newer completion supersedes the reset in summary', sum.readers.lammy.completedChapterIds.includes('lammy-ch1'))
}

{
  const rows = baseRows()
  const env = makeEnv(rows, '8642')
  let res = await call(env, '/api/reset', resetReq({ reader: 'piggy', chapterId: 'piggy-ch1', pin: '5927' }))
  check('worker: env.PARENT_PIN overrides fallback PIN', res.status === 403, String(res.status))
  res = await call(env, '/api/reset', resetReq({ reader: 'piggy', chapterId: 'piggy-ch1', pin: '8642' }, 'http://localhost:5173'))
  check('worker: env.PARENT_PIN accepted from localhost dev', res.status === 200, String(res.status))
}

{
  const rows = baseRows()
  const env = makeEnv(rows)
  for (let i = 0; i < 10; i++) await call(env, '/api/reset', resetReq({ reader: 'lammy', chapterId: 'lammy-ch1', pin: '1111' }))
  const res = await call(env, '/api/reset', resetReq({ reader: 'lammy', chapterId: 'lammy-ch1', pin: '5927' }))
  check('worker: too many wrong PINs locks resets for the hour (429)', res.status === 429, String(res.status))
  check('worker: lockout wrote no chapter_reset', rows.filter((r) => r.event_type === 'chapter_reset').length === 0)
}

// manual_sync marked completed is also superseded
{
  const rows: Row[] = [
    { id: 'm1', reader: 'lammy', chapter_id: 'lammy-ch2', event_type: 'manual_sync', choice_id: null, tomorrow_pick: null, diligence_note: '{"completed":true}', occurred_at: '2026-12-22T01:00:00.000Z', received_at: '2026-12-22T01:00:00.000Z' },
    { id: 'r1', reader: 'lammy', chapter_id: 'lammy-ch2', event_type: 'chapter_reset', occurred_at: '2026-12-22T02:00:00.000Z', received_at: '2026-12-22T02:00:00.000Z' },
  ]
  const env = makeEnv(rows)
  const st = await state(env)
  const sum = await summary(env)
  check('worker: completed manual_sync older than reset is not completed', st.readers.lammy.completed.length === 0 && !sum.readers.lammy.completedChapterIds.includes('lammy-ch2'))
}

// ---------------- Client ----------------
const cloudBoth = {
  ok: true,
  readers: {
    lammy: { completed: [{ chapterId: 'lammy-ch1', choiceId: 'archive', tomorrowPick: 'clock-keeper', completedAt: '2026-12-21T12:00:44.482Z' }], reset: [] },
    piggy: { completed: [{ chapterId: 'piggy-ch1', choiceId: 'beach', tomorrowPick: 'big-dino', completedAt: '2026-12-21T03:35:25.445Z' }], reset: [] },
  },
}
const seedLammy = () => {
  const done = { ...emptyProgress('lammy-ch1'), phase: 'finish' as const, completedAt: Date.parse('2026-12-21T12:00:44.482Z'), updatedAt: Date.parse('2026-12-21T12:00:44.482Z'), tomorrowChoiceId: 'clock-keeper', chosenBranchId: 'archive', stumble: { '屋顶': { text: '屋顶', count: 2, lastAt: 1 } } }
  store.setItem(storageKey('lammy', 'lammy-ch1'), JSON.stringify(done))
  store.setItem('storybook-home-v1:sync-sent', JSON.stringify({ 'dev:lammy:lammy-ch1:chapter_completed': 'x', 'dev:piggy:piggy-ch1:chapter_completed': 'y' }))
  store.setItem('storybook-home-v1:cloud-hydrated', JSON.stringify({ 'lammy:lammy-ch1': { choiceId: 'archive', tomorrowPick: 'clock-keeper' } }))
}

// Confirmed reset online
store.clear()
seedLammy()
sync.rememberParentPin('5927')
resetCalls = []
resetMode = 'ok'
let result = await sync.resetChapterEverywhere('lammy', 'lammy-ch1')
check('client: confirmed reset reports cloud confirmed', result.cloud === 'confirmed', JSON.stringify(result))
check('client: reset posts reader, chapter and in-memory PIN', resetCalls.length === 1 && resetCalls[0].body.reader === 'lammy' && resetCalls[0].body.chapterId === 'lammy-ch1' && resetCalls[0].body.pin === '5927', JSON.stringify(resetCalls))
check('client: local chapter progress cleared', store.getItem(storageKey('lammy', 'lammy-ch1')) === null)
check('client: SENT_KEY marker for the chapter cleared, other reader kept', !Object.keys(JSON.parse(store.getItem('storybook-home-v1:sync-sent') || '{}')).some((k) => k.includes(':lammy:lammy-ch1:')) && Object.keys(JSON.parse(store.getItem('storybook-home-v1:sync-sent') || '{}')).some((k) => k.includes(':piggy:')))
check('client: hydrated marker cleared', !store.getItem('storybook-home-v1:cloud-hydrated')?.includes('lammy:lammy-ch1'))
check('client: no pending reset left after confirmed cloud reset', !sync.hasPendingReset('lammy', 'lammy-ch1'))
check('client: PIN never written to storage', ![...Array(store.length).keys()].some((i) => (store.getItem(store.key(i)!) || '').includes('5927')))

// Offline reset: pending marker prevents stale cloud resurrection
store.clear()
seedLammy()
resetCalls = []
resetMode = 'offline'
Object.defineProperty(globalThis, 'navigator', { value: { onLine: false, webdriver: false }, configurable: true })
result = await sync.resetChapterEverywhere('lammy', 'lammy-ch1')
Object.defineProperty(globalThis, 'navigator', { value: { onLine: true, webdriver: false }, configurable: true })
check('client: offline reset reports retry/offline', result.cloud === 'retry' && result.reason === 'offline', JSON.stringify(result))
check('client: offline reset still clears local progress', store.getItem(storageKey('lammy', 'lammy-ch1')) === null)
check('client: offline reset stores pending marker', sync.hasPendingReset('lammy', 'lammy-ch1'))
check('client: pending marker does not contain the PIN', !(store.getItem('storybook-home-v1:pending-resets') || '').includes('5927'))
let merged = sync.mergeCloudReaderState(cloudBoth)
sync.applyCloudResets(cloudBoth)
check('client: pending offline reset blocks stale cloud completion from coming back', store.getItem(storageKey('lammy', 'lammy-ch1')) === null, JSON.stringify(merged))
check('client: other reader still hydrates normally', Boolean(loadProgress('piggy', 'piggy-ch1').completedAt))

// Back online: unlock retries the pending reset
resetMode = 'ok'
resetCalls = []
const flushed = await sync.flushPendingResets()
check('client: pending reset flushed with remembered PIN', flushed.confirmed === 1 && flushed.remaining === 0 && resetCalls[0]?.body.pin === '5927', JSON.stringify(flushed))
check('client: pending marker removed after flush', !sync.hasPendingReset('lammy', 'lammy-ch1'))

// Wrong PIN keeps pending
store.clear()
seedLammy()
resetMode = 'wrongpin'
result = await sync.resetChapterEverywhere('lammy', 'lammy-ch1')
check('client: rejected PIN reported and pending kept', result.cloud === 'rejected' && result.reason === 'pin' && sync.hasPendingReset('lammy', 'lammy-ch1'))
sync.forgetParentPin()
resetCalls = []
await sync.flushPendingResets()
check('client: no PIN in memory means no retry is sent', resetCalls.length === 0)

// Another device sees the cloud reset
store.clear()
seedLammy()
const cloudReset = {
  ok: true,
  readers: {
    lammy: { completed: [], reset: [{ chapterId: 'lammy-ch1', resetAt: '2026-12-22T00:00:00.000Z' }] },
    piggy: { completed: cloudBoth.readers.piggy.completed, reset: [] },
  },
}
let changed = sync.applyCloudResets(cloudReset)
sync.mergeCloudReaderState(cloudReset)
check('other device: cloud reset clears older local completion', store.getItem(storageKey('lammy', 'lammy-ch1')) === null && changed.includes('lammy'), JSON.stringify(changed))
// Child reads again on this device after the reset: same cloud reset must not wipe the new reading.
const fresh = { ...emptyProgress('lammy-ch1'), phase: 'scene' as const, sceneIndex: 1, updatedAt: Date.parse('2026-12-22T01:00:00.000Z') }
store.setItem(storageKey('lammy', 'lammy-ch1'), JSON.stringify(fresh))
changed = sync.applyCloudResets(cloudReset)
check('other device: reading started after the reset is not wiped by the same reset', store.getItem(storageKey('lammy', 'lammy-ch1')) !== null && changed.length === 0)

// Local completion newer than the cloud reset (finished again elsewhere) stays
store.clear()
const newer = { ...emptyProgress('lammy-ch1'), completedAt: Date.parse('2026-12-22T03:00:00.000Z'), updatedAt: Date.parse('2026-12-22T03:00:00.000Z') }
store.setItem(storageKey('lammy', 'lammy-ch1'), JSON.stringify(newer))
sync.applyCloudResets(cloudReset)
check('other device: completion newer than cloud reset is kept', Boolean(loadProgress('lammy', 'lammy-ch1').completedAt))

console.log(`\n=== PARENT RESET UNIT: ${pass}/${pass + fail} passed ===`)
if (fail) process.exit(1)
