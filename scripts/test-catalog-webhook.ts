// Unit tests: live catalog polling helpers and the webhook HMAC signature helper.
// Run: npx tsx scripts/test-catalog-webhook.ts
import { createHmac } from 'node:crypto'
import {
  CATALOG_POLL_MS,
  fetchCatalog,
  findArrivedAhead,
  findArrivedNextChapter,
  parseCatalog,
  startCatalogPolling,
  visibleCatalogChapters,
  type Catalog,
} from '../src/lib/catalogPoll.ts'
import { buildSignatureHeader, buildHubSignatureHeader, buildWebhookHeaders, deliverChapterWebhook } from '../progress-api/_worker.js'

let pass = 0
let fail = 0
function check(name: string, ok: boolean, detail = '') {
  if (ok) pass++
  else fail++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' | ' + detail : ''}`)
}

const ch = (id: string, reader: string, chapterNumber: number, parentChapterId: string | null = null, requiredTomorrowPick: string | null = null) =>
  ({ id, reader, chapterNumber, title: id, parentChapterId, requiredTomorrowPick })

const live: Catalog = {
  buildId: 'test',
  generatedAt: '',
  chapters: [
    ch('lammy-ch1', 'lammy', 1),
    ch('lammy-ch2', 'lammy', 2, 'lammy-ch1', 'clock-keeper'),
    ch('lammy-ch3', 'lammy', 3, 'lammy-ch2'),
    ch('lammy-ch4', 'lammy', 4, 'lammy-ch3'),
    ch('piggy-ch1', 'piggy', 1),
    ch('piggy-ch2', 'piggy', 2),
    ch('piggy-ch3', 'piggy', 3, 'piggy-ch2'),
    ch('lammy-ch2-map', 'lammy', 2, 'lammy-ch1', 'talking-map'),
  ],
}

// parseCatalog
check('parseCatalog accepts a valid catalog', parseCatalog(JSON.parse(JSON.stringify(live)))?.chapters.length === 8)
check('parseCatalog rejects html or junk', parseCatalog('<html>') === null && parseCatalog({ nope: 1 }) === null)
check('poll interval is 30 seconds', CATALOG_POLL_MS === 30000)

// visibility
const visClock = visibleCatalogChapters(live, 'lammy', { 'lammy-ch1': { tomorrowChoiceId: 'clock-keeper' } }).map((c) => c.id).join(',')
check('catalog visibility honours clock-keeper pick', visClock === 'lammy-ch1,lammy-ch2,lammy-ch3,lammy-ch4', visClock)
const visMap = visibleCatalogChapters(live, 'lammy', { 'lammy-ch1': { tomorrowChoiceId: 'talking-map' } }).map((c) => c.id).join(',')
check('catalog visibility honours talking-map pick', visMap === 'lammy-ch1,lammy-ch2-map', visMap)

// next chapter arrival on the Tomorrow page
const piggyBundle = [{ id: 'piggy-ch1', chapterNumber: 1 }, { id: 'piggy-ch2', chapterNumber: 2 }]
const piggyPicks = { 'piggy-ch1': { completedAt: 1 }, 'piggy-ch2': { tomorrowChoiceId: 'touch-pearl' } }
const arrived = findArrivedNextChapter(live, 'piggy', 'piggy-ch2', 2, piggyBundle, piggyPicks)
check('piggy ch3 newly live is detected as arrived', arrived?.id === 'piggy-ch3', arrived?.id ?? 'null')
const notYet = findArrivedNextChapter({ ...live, chapters: live.chapters.filter((c) => c.id !== 'piggy-ch3') }, 'piggy', 'piggy-ch2', 2, piggyBundle, piggyPicks)
check('no arrival while ch3 is not live', notYet === null)
const inBundle = findArrivedNextChapter(live, 'piggy', 'piggy-ch2', 2, [...piggyBundle, { id: 'piggy-ch3', chapterNumber: 3 }], piggyPicks)
check('chapter already in bundle is not reported as newly arrived', inBundle === null)
const lammyBundleOld = [{ id: 'lammy-ch1', chapterNumber: 1 }]
const wrongPick = findArrivedNextChapter(live, 'lammy', 'lammy-ch1', 1, lammyBundleOld, { 'lammy-ch1': { tomorrowChoiceId: 'talking-map' } })
check('arrival follows the chosen branch (talking-map gets lammy-ch2-map)', wrongPick?.id === 'lammy-ch2-map', wrongPick?.id ?? 'null')
const clockPick = findArrivedNextChapter(live, 'lammy', 'lammy-ch1', 1, lammyBundleOld, { 'lammy-ch1': { tomorrowChoiceId: 'clock-keeper' } })
check('arrival follows the chosen branch (clock-keeper gets lammy-ch2)', clockPick?.id === 'lammy-ch2', clockPick?.id ?? 'null')
check('null catalog means nothing arrived', findArrivedNextChapter(null, 'piggy', 'piggy-ch2', 2, piggyBundle, piggyPicks) === null)

// bookshelf
const shelf = findArrivedAhead(live, 'piggy', 2, piggyBundle, piggyPicks).map((c) => c.id).join(',')
check('bookshelf sees newly deployed piggy-ch3 ahead of completed ch2', shelf === 'piggy-ch3', shelf)
check('bookshelf ignores arrivals when nothing is completed', findArrivedAhead(live, 'piggy', 0, piggyBundle, piggyPicks).length === 0)

// fetchCatalog
const jsonRes = (body: unknown, type = 'application/json') => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': type } })
let seenUrl = ''
const okFetch = (async (url: string) => { seenUrl = String(url); return jsonRes(live) }) as unknown as typeof fetch
const fetched = await fetchCatalog(okFetch)
check('fetchCatalog parses catalog', fetched?.chapters.length === 8)
check('fetchCatalog cache-busts with ?t=', /^\/catalog\.json\?t=\d+$/.test(seenUrl), seenUrl)
const htmlFetch = (async () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } })) as unknown as typeof fetch
check('fetchCatalog ignores SPA html fallback', (await fetchCatalog(htmlFetch)) === null)
const errFetch = (async () => { throw new Error('offline') }) as unknown as typeof fetch
check('fetchCatalog survives offline', (await fetchCatalog(errFetch)) === null)

// polling scheduler
{
  const intervals: Array<() => void> = []
  const listeners: Record<string, () => void> = {}
  const doc = { visibilityState: 'visible', addEventListener: (t: string, f: () => void) => { listeners['doc:' + t] = f }, removeEventListener: (t: string) => { delete listeners['doc:' + t] } }
  const win = { addEventListener: (t: string, f: () => void) => { listeners['win:' + t] = f }, removeEventListener: (t: string) => { delete listeners['win:' + t] } }
  let calls = 0
  const counting = (async () => { calls++; return jsonRes(live) }) as unknown as typeof fetch
  let delivered = 0
  const stop = startCatalogPolling(() => { delivered++ }, {
    fetcher: counting,
    env: { setInterval: (fn) => { intervals.push(fn); return 1 }, clearInterval: () => { intervals.length = 0 }, document: doc, window: win },
  })
  await new Promise((r) => setTimeout(r, 10))
  check('polling checks immediately on start', calls === 1 && delivered === 1, `calls=${calls}`)
  intervals[0]?.()
  await new Promise((r) => setTimeout(r, 10))
  check('interval tick polls while visible', calls === 2, `calls=${calls}`)
  doc.visibilityState = 'hidden'
  intervals[0]?.()
  await new Promise((r) => setTimeout(r, 10))
  check('interval tick skipped while hidden', calls === 2, `calls=${calls}`)
  doc.visibilityState = 'visible'
  listeners['doc:visibilitychange']?.()
  await new Promise((r) => setTimeout(r, 10))
  check('visibilitychange to visible polls immediately', calls === 3, `calls=${calls}`)
  listeners['win:focus']?.()
  await new Promise((r) => setTimeout(r, 10))
  check('focus polls immediately', calls === 4, `calls=${calls}`)
  stop()
  check('stop removes listeners and timer', intervals.length === 0 && !listeners['win:focus'] && !listeners['doc:visibilitychange'])
}

// HMAC signature
{
  const secret = 'unit-test-secret'
  const body = JSON.stringify({ event: 'chapter_completed', reader: 'lammy', chapterId: 'lammy-ch1', tomorrowPick: 'clock-keeper' })
  const header = await buildSignatureHeader(secret, 1797840000, body)
  const expected = createHmac('sha256', secret).update(`1797840000.${body}`).digest('hex')
  check('signature header is t=<unix>,v1=<hex>', header === `t=1797840000,v1=${expected}`, header.slice(0, 14) + '...')
  const other = await buildSignatureHeader(secret, 1797840001, body)
  check('signature changes with timestamp', other !== header)
}

// GitHub-style hub signature and combined gateway headers
{
  const secret = 'unit-test-secret'
  const body = JSON.stringify({ event: 'chapter_completed', reader: 'lammy', chapterId: 'lammy-ch1', tomorrowPick: 'clock-keeper' })
  const hub = await buildHubSignatureHeader(secret, body)
  const expectedHub = 'sha256=' + createHmac('sha256', secret).update(body).digest('hex')
  check('hub signature header is sha256=<hex of raw body>', hub === expectedHub, hub.slice(0, 12) + '...')
  const otherBody = await buildHubSignatureHeader(secret, body + ' ')
  check('hub signature changes when the body changes', otherBody !== hub)
  const headers = await buildWebhookHeaders(secret, 1797840000, body)
  check('webhook headers include Authorization: Bearer <secret>', headers['Authorization'] === `Bearer ${secret}`)
  check('webhook headers include X-Hub-Signature-256', headers['X-Hub-Signature-256'] === expectedHub)
  check('webhook headers keep X-Storybook-Signature', headers['X-Storybook-Signature'] === await buildSignatureHeader(secret, 1797840000, body))
  check('webhook headers set JSON content type', headers['Content-Type'] === 'application/json')
}

// Delivery + dedupe with a fake D1 and fake fetch
{
  type Row = { claimed_at: string; delivered_at: string | null; attempts: number; last_status?: number; last_error?: string | null }
  const rows = new Map<string, Row>()
  const DB = {
    prepare(sql: string) {
      let binds: unknown[] = []
      const stmt = {
        bind(...b: unknown[]) { binds = b; return stmt },
        async run() {
          if (sql.startsWith('CREATE TABLE')) return { meta: { changes: 0 } }
          const key = binds.slice(0, 3).join('|')
          if (sql.startsWith('INSERT OR IGNORE')) {
            if (rows.has(key)) return { meta: { changes: 0 } }
            rows.set(key, { claimed_at: String(binds[3]), delivered_at: null, attempts: 0 })
            return { meta: { changes: 1 } }
          }
          if (sql.startsWith('UPDATE webhook_deliveries SET claimed_at')) {
            const row = rows.get(key)
            if (row && !row.delivered_at && row.claimed_at < String(binds[4]) && row.attempts < 5) { row.claimed_at = String(binds[3]); return { meta: { changes: 1 } } }
            return { meta: { changes: 0 } }
          }
          if (sql.startsWith('UPDATE webhook_deliveries SET attempts')) {
            const row = rows.get(key)!
            row.attempts++
            row.delivered_at = (binds[4] as string | null) ?? null
            row.last_status = binds[3] as number
            row.last_error = (binds[5] as string | null) ?? null
            return { meta: { changes: 1 } }
          }
          return { meta: { changes: 0 } }
        },
      }
      return stmt
    },
  }
  const realErrorOuter = console.error
  console.error = () => {}
  const sent: Array<{ url: string; headers: Record<string, string>; body: string }> = []
  const sentInits: RequestInit[] = []
  let throwNext = false
  let nextStatus = 200
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    sent.push({ url: String(url), headers: init.headers as Record<string, string>, body: String(init.body) })
    sentInits.push(init)
    if (throwNext) throw new TypeError('network down')
    return new Response('{}', { status: nextStatus })
  }) as typeof fetch
  const env = { DB, WEBHOOK_URL: 'https://example.invalid/hook', WEBHOOK_SIGNING_SECRET: 'unit-test-secret' }
  const payload = { event: 'chapter_completed', reader: 'lammy', chapterId: 'lammy-ch4', tomorrowPick: 'owl-message', completedAt: '2026-12-21T12:00:00.000Z', stumbleWordCount: 5 }
  await deliverChapterWebhook(env, payload)
  await deliverChapterWebhook(env, payload)
  await deliverChapterWebhook(env, payload)
  check('same (reader, chapter, pick) is delivered once across retries', sent.length === 1, `sent=${sent.length}`)
  const first = sent[0]
  check('delivery posts JSON to WEBHOOK_URL', first?.url === env.WEBHOOK_URL && first?.headers['Content-Type'] === 'application/json')
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(first?.headers['X-Storybook-Signature'] ?? '')
  const okSig = m ? createHmac('sha256', env.WEBHOOK_SIGNING_SECRET).update(`${m[1]}.${first.body}`).digest('hex') === m[2] : false
  check('delivery signature verifies against the raw body', okSig)
  check('delivery sends Authorization: Bearer with the signing secret', first?.headers['Authorization'] === `Bearer ${env.WEBHOOK_SIGNING_SECRET}`)
  const hubHeader = first?.headers['X-Hub-Signature-256'] ?? ''
  const okHub = /^sha256=[0-9a-f]{64}$/.test(hubHeader) && hubHeader === 'sha256=' + createHmac('sha256', env.WEBHOOK_SIGNING_SECRET).update(first.body).digest('hex')
  check('delivery X-Hub-Signature-256 verifies against the raw body', okHub)
  const firstBody = JSON.parse(first.body)
  check('delivery body matches the agreed shape plus deliveryId and sentAt', JSON.stringify(Object.keys(firstBody)) === JSON.stringify(['event', 'reader', 'chapterId', 'tomorrowPick', 'completedAt', 'stumbleWordCount', 'deliveryId', 'sentAt']))
  check('delivery body has a UUID deliveryId and ISO sentAt', /^[0-9a-f-]{36}$/.test(firstBody.deliveryId) && !Number.isNaN(Date.parse(firstBody.sentAt)))
  check('delivery fetch does not follow redirects', sentInits[0]?.redirect === 'manual', String(sentInits[0]?.redirect))
  await deliverChapterWebhook(env, { ...payload, tomorrowPick: 'who-tore-map' })
  check('a different pick for the same chapter is a new delivery', sent.length === 2, `sent=${sent.length}`)

  // failure then retry after the stale window
  nextStatus = 500
  const failPayload = { ...payload, chapterId: 'lammy-ch5' }
  await deliverChapterWebhook(env, failPayload)
  await deliverChapterWebhook(env, failPayload)
  check('failed delivery is not retried immediately', sent.length === 3, `sent=${sent.length}`)
  const row = rows.get('lammy|lammy-ch5|owl-message')!
  row.claimed_at = new Date(Date.now() - 5 * 60 * 1000).toISOString()
  nextStatus = 200
  await deliverChapterWebhook(env, failPayload)
  await deliverChapterWebhook(env, failPayload)
  check('failed delivery is retried later and then deduped', sent.length === 4 && Boolean(row.delivered_at), `sent=${sent.length}`)

  const before = sent.length
  await deliverChapterWebhook({ DB, WEBHOOK_URL: '', WEBHOOK_SIGNING_SECRET: '' }, { ...payload, chapterId: 'lammy-ch6' })
  check('no delivery when webhook secrets are missing', sent.length === before)

  // Failure paths
  const errors: string[] = []
  const realError = console.error
  console.error = (...a: unknown[]) => { errors.push(a.map(String).join(' ')) }
  try {
    const beforeHttp = sent.length
    nextStatus = 200
    await deliverChapterWebhook({ DB, WEBHOOK_URL: 'http://example.invalid/hook', WEBHOOK_SIGNING_SECRET: 'unit-test-secret' }, { ...payload, chapterId: 'lammy-ch7' })
    const httpRow = rows.get('lammy|lammy-ch7|owl-message')!
    check('non-https WEBHOOK_URL is never fetched', sent.length === beforeHttp, `sent=${sent.length - beforeHttp}`)
    check('non-https WEBHOOK_URL records failure status and error', httpRow.attempts === 1 && !httpRow.delivered_at && String(httpRow.last_error).includes('https'), JSON.stringify(httpRow))

    await deliverChapterWebhook({ DB, WEBHOOK_URL: 'not a url', WEBHOOK_SIGNING_SECRET: 'unit-test-secret' }, { ...payload, chapterId: 'lammy-ch8' })
    check('malformed WEBHOOK_URL is never fetched and records failure', sent.length === beforeHttp && rows.get('lammy|lammy-ch8|owl-message')?.attempts === 1)

    nextStatus = 302
    await deliverChapterWebhook(env, { ...payload, chapterId: 'lammy-ch9' })
    const redirRow = rows.get('lammy|lammy-ch9|owl-message')!
    check('3xx redirect is treated as a failed delivery', sent.length === beforeHttp + 1 && redirRow.last_status === 302 && !redirRow.delivered_at && String(redirRow.last_error).includes('redirect'), JSON.stringify(redirRow))

    throwNext = true
    await deliverChapterWebhook(env, { ...payload, chapterId: 'lammy-ch10' })
    throwNext = false
    const netRow = rows.get('lammy|lammy-ch10|owl-message')!
    check('network error records failed status 0 and error text', netRow.last_status === 0 && !netRow.delivered_at && String(netRow.last_error).includes('webhook request failed'), JSON.stringify(netRow))

    nextStatus = 503
    await deliverChapterWebhook(env, { ...payload, chapterId: 'lammy-ch11' })
    nextStatus = 200
    const fiveRow = rows.get('lammy|lammy-ch11|owl-message')!
    check('5xx response records last_status and error, and is not marked delivered', fiveRow.last_status === 503 && !fiveRow.delivered_at && String(fiveRow.last_error).includes('503'), JSON.stringify(fiveRow))
    check('failed deliveries are logged with console.error', errors.filter((e) => e.includes('chapter webhook')).length >= 4, String(errors.length))
    const ids = sent.map((x) => JSON.parse(x.body).deliveryId)
    check('each delivery attempt gets its own deliveryId', new Set(ids).size === ids.length, `${new Set(ids).size}/${ids.length}`)
  } finally {
    console.error = realError
  }

  globalThis.fetch = realFetch
  console.error = realErrorOuter
}

console.log(`\n${pass}/${pass + fail} passed`)
if (fail) process.exit(1)
