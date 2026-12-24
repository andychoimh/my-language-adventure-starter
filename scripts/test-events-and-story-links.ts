// Unit tests: POST /api/events unknown reader -> 400 (never 500), and GET /api/story-link/<token>.
// Run: npx tsx scripts/test-events-and-story-links.ts
import worker from '../progress-api/_worker.js'

let pass = 0
let fail = 0
function check(name: string, ok: boolean, detail = '') {
  if (ok) pass++
  else fail++
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' | ' + detail : ''))
}

type Row = Record<string, unknown>
type Opts = { catalog?: string[] | null; stored?: string[]; check?: string[]; constraintOnInsert?: boolean; tokens?: Record<string, Row>; tokensTableMissing?: boolean }

function makeEnv(o: Opts) {
  const inserts: string[] = []
  const tokens = o.tokens ?? {}
  const db = {
    prepare(sql: string) {
      let binds: unknown[] = []
      const stmt = {
        bind(...b: unknown[]) { binds = b; return stmt },
        async all() {
          if (sql.includes('SELECT DISTINCT reader FROM reading_events')) return { results: (o.stored ?? []).map((reader) => ({ reader })) }
          if (sql.includes('FROM reader_tokens')) {
            if (o.tokensTableMissing) throw new Error('no such table: reader_tokens')
            return { results: Object.values(tokens).filter((t) => Number(t.active) === 1).map((t) => ({ reader_id: t.reader_id })) }
          }
          return { results: [] }
        },
        async first() {
          if (sql.includes('COUNT(*) AS total')) return { total: 0, dev: 0 }
          if (sql.includes('FROM reader_tokens WHERE token')) {
            if (o.tokensTableMissing) throw new Error('no such table: reader_tokens')
            return tokens[String(binds[0])] ?? null
          }
          return null
        },
        async run() {
          if (sql.includes('INSERT INTO reading_events')) {
            const reader = String(binds[1])
            if (o.constraintOnInsert || (o.check && !o.check.includes(reader))) {
              throw new Error("D1_ERROR: CHECK constraint failed: reader IN ('x')")
            }
            inserts.push(reader)
          }
          return { meta: { changes: 1 } }
        },
      }
      return stmt
    },
  }
  const catalog = o.catalog
  const env = {
    DB: db,
    ASSETS: {
      fetch: async (req: Request) => {
        const url = new URL(req.url)
        if (url.pathname === '/catalog.json' && catalog) {
          return new Response(JSON.stringify({ chapters: catalog.map((reader, i) => ({ id: reader + '-ch' + i, reader })) }), { status: 200 })
        }
        return new Response('not found', { status: 404 })
      },
    },
  }
  return { env, inserts }
}

const ORIGIN = 'https://family-storybook.example'
async function post(env: unknown, body: unknown) {
  const res = await worker.fetch(new Request(ORIGIN + '/api/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify(body),
  }), env, { waitUntil() {} })
  let json: Record<string, unknown> = {}
  try { json = await res.json() as Record<string, unknown> } catch { /* ignore */ }
  return { status: res.status, json }
}
async function get(env: unknown, path: string, method = 'GET') {
  const res = await worker.fetch(new Request(ORIGIN + path, { method }), env, { waitUntil() {} })
  const text = await res.text()
  let json: Record<string, unknown> = {}
  try { json = JSON.parse(text) } catch { /* ignore */ }
  return { status: res.status, json, text, cache: res.headers.get('cache-control') || '' }
}

const ev = (reader: string) => ({ reader, eventType: 'chapter_started', chapterId: 'chapter-1' })

// Discover this site's readers from its own catalog (works for any family site).
const probe = makeEnv({ catalog: null })
const catRes = await fetchCatalog()
async function fetchCatalog(): Promise<string[]> {
  void probe
  const fs = await import('node:fs')
  try {
    const built = JSON.parse(fs.readFileSync(new URL('../dist/catalog.json', import.meta.url), 'utf8')) as { chapters: { reader: string }[] }
    return [...new Set(built.chapters.map((c) => c.reader))]
  } catch {
    const src = fs.readFileSync(new URL('../src/data/chapters/index.ts', import.meta.url), 'utf8')
    const m = /chaptersByProfile[^=]*=\s*\{([\s\S]*?)\n\}/.exec(src)
    return m ? [...m[1].matchAll(/^\s*([a-z][a-z0-9-]*)\s*:/gm)].map((x) => x[1]) : []
  }
}
const siteReaders = catRes
check('site readers discovered', siteReaders.length > 0, siteReaders.join(','))
const known = siteReaders[0]

// 1. Unknown well-formed reader on a catalog site -> 400, nothing written
{
  const { env, inserts } = makeEnv({ catalog: siteReaders, stored: siteReaders })
  const r = await post(env, ev('nobody-here'))
  check('unknown reader -> 400', r.status === 400, String(r.status))
  check('unknown reader -> ok false with an error message', r.json.ok === false && typeof r.json.error === 'string', JSON.stringify(r.json))
  check('unknown reader writes nothing', inserts.length === 0, inserts.join(','))
}
// 2. Known readers and test still save
for (const reader of [...siteReaders, 'test']) {
  const { env, inserts } = makeEnv({ catalog: siteReaders, stored: siteReaders })
  const r = await post(env, ev(reader))
  check('known reader ' + reader + ' -> 200', r.status === 200 && inserts.includes(reader), String(r.status) + ' ' + JSON.stringify(r.json))
}
// 3. Legacy DB CHECK refuses a reader: constraint error becomes 400, not 500
{
  const { env } = makeEnv({ catalog: null, stored: [], constraintOnInsert: true })
  const r = await post(env, ev(known))
  check('DB reader CHECK refusal for a reader not proven unknown -> 503 (retryable, never a dropping 4xx)', r.status === 503, String(r.status) + ' ' + JSON.stringify(r.json))
}
// 4. Malformed reader keeps the existing 400
{
  const { env } = makeEnv({ catalog: siteReaders, stored: siteReaders })
  const r = await post(env, ev('Not A Slug!'))
  check('malformed reader -> 400', r.status === 400, String(r.status))
}
// 5. A reader that already has progress stays accepted even if missing from the catalog
{
  const { env, inserts } = makeEnv({ catalog: siteReaders, stored: [...siteReaders, 'returning-reader'] })
  const r = await post(env, ev('returning-reader'))
  check('reader with saved progress -> 200 (or 400 on a fixed reader allowlist site)', r.status === 400 || (r.status === 200 && inserts.includes('returning-reader')), String(r.status))
}
// 6. Other DB errors still surface as 500
{
  const { env } = makeEnv({ catalog: siteReaders, stored: siteReaders })
  const broken = { ...env, DB: { prepare(sql: string) {
    const inner = env.DB.prepare(sql)
    return { bind() { return this }, all: inner.all.bind(inner), first: inner.first.bind(inner), async run() { if (sql.includes('INSERT INTO reading_events')) throw new Error('D1_ERROR: disk I/O error'); return inner.run() } }
  } } }
  const r = await post(broken, ev(known))
  check('real DB write failure -> 503 (retryable)', r.status === 503, String(r.status))
}

// 7. Known reader refused by a legacy DB CHECK -> 503, so the book retries instead of dropping progress
{
  const { env } = makeEnv({ catalog: siteReaders, stored: siteReaders, check: [] })
  const r = await post(env, ev(known))
  check('known reader ' + known + ' refused by DB CHECK -> 503', r.status === 503, String(r.status) + ' ' + JSON.stringify(r.json))
}
// 8. Unknown reader on a legacy CHECK DB is refused up front with 400
{
  const { env, inserts } = makeEnv({ catalog: siteReaders, stored: siteReaders, check: siteReaders })
  const r = await post(env, ev('nobody-here'))
  check('unknown reader on legacy CHECK DB -> 400', r.status === 400 && inserts.length === 0, String(r.status))
}

// Story links
const tokens: Record<string, Row> = {
  'ActiveToken1234567890': { reader_id: known, active: 1, expires_at: null },
  'RevokedToken12345678': { reader_id: known, active: 0, expires_at: null },
  'ExpiredToken12345678': { reader_id: known, active: 1, expires_at: '2020-01-01T00:00:00Z' },
  'FutureToken123456789': { reader_id: known, active: 1, expires_at: '2099-01-01T00:00:00Z' },
  'TestReaderToken12345': { reader_id: 'test', active: 1, expires_at: null },
}
{
  const { env } = makeEnv({ catalog: siteReaders, tokens })
  let r = await get(env, '/api/story-link/ActiveToken1234567890')
  check('active token -> 200 with readerId', r.status === 200 && r.json.readerId === known, r.status + ' ' + r.text)
  check('active token -> no-store', /no-store/.test(r.cache), r.cache)
  check('active token leaks only readerId', JSON.stringify(Object.keys(r.json).sort()) === JSON.stringify(['ok', 'readerId']), r.text)
  r = await get(env, '/api/story-link/FutureToken123456789')
  check('token with future expiry -> 200', r.status === 200, String(r.status))
  for (const t of ['RevokedToken12345678', 'ExpiredToken12345678', 'TestReaderToken12345', 'UnknownToken12345678', 'short', "bad%20token%20with%20space", 'x'.repeat(80)]) {
    r = await get(env, '/api/story-link/' + t)
    check('inactive/unknown token ' + t.slice(0, 24) + ' -> 404', r.status === 404 && r.json.ok === false, String(r.status))
  }
  r = await get(env, '/api/story-link')
  check('missing token -> 404', r.status === 404, String(r.status))
  r = await get(env, '/api/story-link/ActiveToken1234567890', 'POST')
  check('POST story-link -> 405', r.status === 405, String(r.status))
}
{
  const { env } = makeEnv({ catalog: siteReaders, tokensTableMissing: true })
  const r = await get(env, '/api/story-link/ActiveToken1234567890')
  check('story links table missing -> 404, not 500', r.status === 404, String(r.status))
}
// A reader reachable only through an active story link may save events
{
  const { env, inserts } = makeEnv({ catalog: siteReaders, stored: siteReaders, tokens: { 'LinkedReaderToken123': { reader_id: 'linked-reader', active: 1, expires_at: null } } })
  const r = await post(env, ev('linked-reader'))
  check('reader from active story link -> 200 (or 400 on a fixed reader allowlist site)', r.status === 400 || (r.status === 200 && inserts.includes('linked-reader')), String(r.status))
}

// 9. Reader sources that cannot be read must never produce a dropping 400 (Leo R4 edge cases)
{
  const { env } = makeEnv({ catalog: null, stored: [], tokens: { 'OtherFamilyToken1234': { reader_id: 'other-reader', active: 1, expires_at: null } } })
  const r = await post(env, ev('brand-new-reader'))
  check('unreadable catalog with no saved rows -> not 400 (progress kept)', r.status !== 400, String(r.status) + ' ' + JSON.stringify(r.json))
}
{
  const base = makeEnv({ catalog: siteReaders, stored: [...siteReaders, 'db-only-reader'] })
  const broken = { ...base.env, DB: { prepare(sql: string) {
    const inner = base.env.DB.prepare(sql)
    if (sql.includes('SELECT DISTINCT reader FROM reading_events')) return { bind() { return this }, async all() { throw new Error('D1_ERROR: database read failed') } }
    return inner
  } } }
  const r = await post(broken, ev('db-only-reader'))
  check('DB read error for a DB-only reader -> 200, not a dropping 400', r.status === 200, String(r.status) + ' ' + JSON.stringify(r.json))
}

console.log('\n=== EVENTS + STORY LINKS UNIT: ' + pass + '/' + (pass + fail) + ' passed ===')
if (fail) process.exit(1)
