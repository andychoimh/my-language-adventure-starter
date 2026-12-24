// Unit tests: live Parent PIN override (POST /api/change-pin, D1 parent_settings) and GET /api/region.
// Run: npx tsx scripts/test-pin-and-region.ts
import worker from '../progress-api/_worker.js'

let pass = 0
let fail = 0
function check(name: string, ok: boolean, detail = '') {
  if (ok) pass++
  else fail++
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' | ' + detail : ''))
}

const HOST_PIN = '1357'
function makeEnv(opts: { parentPin?: string | null; dbDown?: boolean } = {}) {
  const settings = new Map<string, string>()
  let denied = 0
  const db = {
    prepare(sql: string) {
      let binds: unknown[] = []
      const stmt = {
        bind(...b: unknown[]) { binds = b; return stmt },
        async all() { return { results: [] } },
        async first() {
          if (opts.dbDown && sql.includes('parent_settings')) throw new Error('D1_ERROR: unavailable')
          if (sql.includes("FROM parent_settings WHERE key = 'parent_pin_hash'")) {
            const v = settings.get('parent_pin_hash')
            return v ? { value: v } : null
          }
          if (sql.includes("event_type = 'reset_denied'")) return { denied }
          if (sql.includes('AS resets')) return { resets: 0, denied }
          if (sql.includes('COUNT(*)')) return { total: 0, dev: 0, n: 0 }
          return null
        },
        async run() {
          if (opts.dbDown && sql.includes('parent_settings')) throw new Error('D1_ERROR: unavailable')
          if (sql.includes('INSERT INTO parent_settings')) settings.set('parent_pin_hash', String(binds[0]))
          if (sql.includes("'reset_denied'")) denied++
          return { meta: { changes: 1 } }
        },
      }
      return stmt
    },
  }
  const env: Record<string, unknown> = { DB: db, ASSETS: { fetch: async () => new Response('not found', { status: 404 }) } }
  if (opts.parentPin !== null) env.PARENT_PIN = opts.parentPin ?? HOST_PIN
  return { env, settings, deniedCount: () => denied }
}

const ORIGIN = 'https://family-storybook.example'
async function call(env: unknown, path: string, body?: unknown, extra: { origin?: string | null; cf?: unknown; method?: string } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (extra.origin !== null) headers.Origin = extra.origin ?? ORIGIN
  const method = extra.method ?? (body === undefined ? 'GET' : 'POST')
  const req = new Request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  if (extra.cf) Object.defineProperty(req, 'cf', { value: extra.cf })
  const res = await worker.fetch(req, env, { waitUntil() {} })
  const text = await res.text()
  let json: Record<string, unknown> = {}
  try { json = JSON.parse(text) } catch { /* ignore */ }
  return { status: res.status, json, text, headers: res.headers }
}

// 1. Fallback to the hosting PIN while no override exists
{
  const { env } = makeEnv()
  let r = await call(env, '/api/verify-pin', { pin: HOST_PIN })
  check('verify: hosting PIN works before any change', r.status === 200, String(r.status))
  r = await call(env, '/api/verify-pin', { pin: '0000' })
  check('verify: wrong PIN is 403', r.status === 403, String(r.status))
}

// 2. Change PIN, then the new PIN is live and the old one is not
{
  const t = makeEnv()
  let r = await call(t.env, '/api/change-pin', { currentPin: '9999', newPin: '246813' })
  check('change: wrong current PIN is 403', r.status === 403 && t.settings.size === 0, String(r.status))
  check('change: wrong current PIN counts toward lockout', t.deniedCount() === 1, String(t.deniedCount()))
  r = await call(t.env, '/api/change-pin', { newPin: '246813' })
  check('change: missing current PIN is 401', r.status === 401 && t.settings.size === 0, String(r.status))
  for (const bad of ['123', '123456789', '12a4', '']) {
    r = await call(t.env, '/api/change-pin', { currentPin: HOST_PIN, newPin: bad })
    check('change: invalid new PIN "' + bad + '" is 400', r.status === 400 && t.settings.size === 0, String(r.status))
  }
  r = await call(t.env, '/api/change-pin', { currentPin: HOST_PIN, newPin: HOST_PIN })
  check('change: same PIN is 400', r.status === 400 && t.settings.size === 0, String(r.status))
  r = await call(t.env, '/api/change-pin', { currentPin: HOST_PIN, newPin: '246813' }, { origin: 'https://evil.example' })
  check('change: foreign Origin is 403', r.status === 403 && t.settings.size === 0, String(r.status))
  r = await call(t.env, '/api/change-pin', { currentPin: HOST_PIN, newPin: '246813' })
  const stored = t.settings.get('parent_pin_hash') ?? ''
  check('change: correct current PIN saves the new PIN', r.status === 200 && r.json.ok === true, String(r.status))
  check('change: stored value is a salted sha256 hash, never the PIN', /^sha256:[0-9a-f]{32}:[0-9a-f]{64}$/.test(stored) && !stored.includes('246813'), stored.slice(0, 16) + '...')
  check('change: response never returns a PIN or hash', !r.text.includes('246813') && !r.text.includes('sha256'), r.text)
  r = await call(t.env, '/api/verify-pin', { pin: '246813' })
  check('verify: new 6-digit PIN works after change', r.status === 200, String(r.status))
  r = await call(t.env, '/api/verify-pin', { pin: HOST_PIN })
  check('verify: old hosting PIN stops working after change', r.status === 403, String(r.status))
  const salt1 = stored.split(':')[1]
  r = await call(t.env, '/api/change-pin', { currentPin: '246813', newPin: '8642' })
  const salt2 = (t.settings.get('parent_pin_hash') ?? '').split(':')[1]
  check('change: current PIN can be the previously changed PIN', r.status === 200, String(r.status))
  check('change: each change uses a fresh random salt', Boolean(salt1 && salt2 && salt1 !== salt2))
  r = await call(t.env, '/api/verify-pin', { pin: '8642' })
  check('verify: second new PIN works', r.status === 200, String(r.status))
}

// 3. Lockout is shared
{
  const t = makeEnv()
  for (let i = 0; i < 10; i++) await call(t.env, '/api/verify-pin', { pin: '0000' })
  const r = await call(t.env, '/api/change-pin', { currentPin: HOST_PIN, newPin: '5555' })
  check('change: locked out after too many wrong PINs (429)', r.status === 429 && t.settings.size === 0, String(r.status))
}

// 4. Fail closed
{
  const t = makeEnv({ parentPin: null })
  const r = await call(t.env, '/api/verify-pin', { pin: '1234' })
  check('verify: no hosting PIN and no override is 503', r.status === 503, String(r.status))
}
{
  const t = makeEnv({ dbDown: true })
  const r = await call(t.env, '/api/verify-pin', { pin: HOST_PIN })
  check('verify: D1 unavailable is 503, never a silent fallback', r.status === 503, String(r.status))
}
{
  const t = makeEnv()
  t.settings.set('parent_pin_hash', 'broken')
  const r = await call(t.env, '/api/verify-pin', { pin: HOST_PIN })
  check('verify: damaged override fails closed (503)', r.status === 503, String(r.status))
}

// 5. Region
{
  const { env } = makeEnv()
  for (const c of ['SG', 'HK', 'MY', 'ID', 'TH']) {
    const r = await call(env, '/api/region', undefined, { cf: { country: c.toLowerCase() } })
    check('region: ' + c + ' maps to itself', r.status === 200 && r.json.region === c && r.json.detected === true, JSON.stringify(r.json))
  }
  let r = await call(env, '/api/region', undefined, { cf: { country: 'US' } })
  check('region: other country falls back to SG', r.status === 200 && r.json.region === 'SG' && r.json.detected === false, JSON.stringify(r.json))
  r = await call(env, '/api/region')
  check('region: unknown country falls back to SG', r.status === 200 && r.json.region === 'SG', JSON.stringify(r.json))
  check('region: Cache-Control no-store', (r.headers.get('Cache-Control') || '').includes('no-store'), String(r.headers.get('Cache-Control')))
}

console.log('\n=== PIN + REGION UNIT: ' + pass + '/' + (pass + fail) + ' passed ===')
if (fail) process.exit(1)
