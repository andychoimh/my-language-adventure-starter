// Repeatable, non-destructive product audit for My Language Adventure.
// Usage: npm run audit:e2e [-- https://site.example]
//   default target: AUDIT_URL or http://127.0.0.1:4173
// Checks: security headers (CSP, HSTS, X-Robots-Tag), robots.txt, crawler meta,
// /settings PIN gate, PIN leaks in JS bundles, CORS/Origin rules on mutating APIs,
// demo reader slugs, parent links on /, mobile overflow, console errors,
// and @axe-core/playwright WCAG 2.1 A/AA scans.
// It never submits a valid waitlist email, never resets progress, and never writes D1 rows.
import { chromium } from 'playwright'
import AxeBuilder from '@axe-core/playwright'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const BASE = (process.argv[2] || process.env.AUDIT_URL || 'http://127.0.0.1:4173').replace(/\/+$/, '')
const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)/.test(BASE)
const launchOpts = existsSync('/usr/bin/google-chrome') ? { executablePath: '/usr/bin/google-chrome', headless: true } : { headless: true }

const findings = []
const passes = []
function flag(sev, id, msg) { findings.push({ sev, id, msg }) }
function pass(id, msg) { passes.push({ id, msg }) }
function expect(ok, sev, id, msg) { if (ok) pass(id, msg); else flag(sev, id, msg) }

async function head(path, init) {
  const res = await fetch(BASE + path, { redirect: 'manual', ...init })
  return res
}

// ---------- HTTP probes ----------
const root = await head('/')
const H = (r, k) => r.headers.get(k) || ''
expect(/default-src 'self'/.test(H(root, 'content-security-policy')), 'P1', 'headers:csp', 'CSP present on /')
expect(H(root, 'x-frame-options') === 'DENY', 'P1', 'headers:xfo', 'X-Frame-Options DENY')
expect(H(root, 'x-content-type-options') === 'nosniff', 'P1', 'headers:nosniff', 'X-Content-Type-Options nosniff')
expect(/max-age=\d+/.test(H(root, 'strict-transport-security')), isLocal ? 'P2' : 'P1', 'headers:hsts', 'Strict-Transport-Security present' + (isLocal ? ' (optional on local preview)' : ''))
// Public showcase builds are meant to be found. Family builds must stay hidden.
const SHOWCASE = process.env.VITE_SITE_MODE === 'public-showcase' || process.env.AUDIT_SITE_MODE === 'public-showcase'
const previewHost = /\.pages\.dev$/.test(new URL(BASE).hostname)
if (SHOWCASE) {
  const tag = H(root, 'x-robots-tag')
  // Cloudflare adds its own X-Robots-Tag: noindex to *.pages.dev preview deployments.
  const cloudflarePreviewNoindex = previewHost && /noindex/.test(tag)
  expect(!/noindex/.test(tag) || cloudflarePreviewNoindex, 'P0', 'showcase:x-robots-tag', 'showcase X-Robots-Tag on /: ' + (tag || '(none)') + (cloudflarePreviewNoindex ? ' (Cloudflare preview host adds noindex; production custom domain must not)' : ''))
} else {
  expect(/noindex/.test(H(root, 'x-robots-tag')), 'P0', 'privacy:x-robots-tag', 'X-Robots-Tag noindex on /')
}

const robots = await head('/robots.txt')
const robotsType = H(robots, 'content-type')
const robotsBody = await robots.text()
if (SHOWCASE) {
  expect(robots.status === 200 && /text\/plain/.test(robotsType) && /Allow:\s*\//.test(robotsBody) && !/Disallow:\s*\//.test(robotsBody), 'P0', 'showcase:robots', `showcase robots.txt ${robots.status} ${robotsType}: ${robotsBody.trim().replace(/\n/g, ' ')}`)
} else {
  expect(robots.status === 200 && /text\/plain/.test(robotsType) && /Disallow:\s*\//.test(robotsBody), 'P0', 'privacy:robots', `robots.txt ${robots.status} ${robotsType}`)
}
const rootHtml = await root.text()
if (SHOWCASE) {
  expect(!/<meta name="robots"[^>]*noindex/.test(rootHtml), 'P0', 'showcase:meta-robots', 'showcase index.html must not carry a noindex robots meta')
} else {
  expect(/<meta name="robots" content="noindex, nofollow"/.test(rootHtml), 'P0', 'privacy:meta-robots', 'meta robots noindex, nofollow in index.html')
}

// Origin rules. POST with invalid bodies so nothing is ever stored.
async function postJson(path, origin, body) {
  const headers = { 'Content-Type': 'application/json' }
  if (origin) headers.Origin = origin
  const res = await fetch(BASE + path, { method: 'POST', headers, body: JSON.stringify(body) })
  return res.status
}
for (const path of ['/api/waitlist', '/api/reset', '/api/verify-pin']) {
  const foreign = await postJson(path, 'https://evil.example', { email: 'not-an-email' })
  const missing = await postJson(path, null, { email: 'not-an-email' })
  if (path === '/api/waitlist' && foreign === 404) { pass('api:waitlist', 'no waitlist endpoint on this site'); continue }
  expect(foreign === 403, 'P0', `origin:${path}:foreign`, `${path} foreign Origin -> ${foreign} (want 403)`)
  expect(missing === 403, 'P0', `origin:${path}:missing`, `${path} missing Origin -> ${missing} (want 403)`)
}
const localOpt = await fetch(BASE + '/api/reader-state', { method: 'OPTIONS', headers: { Origin: 'http://localhost:5173' } })
const localAcao = localOpt.headers.get('access-control-allow-origin')
expect(!localAcao, isLocal ? 'P2' : 'P1', 'cors:localhost', `localhost CORS in production: ${localAcao || 'not allowed'}`)

const state = await head('/api/reader-state')
let readerKeys = []
try { readerKeys = Object.keys((await state.json()).readers || {}) } catch { /* ignore */ }
const demo = readerKeys.filter((k) => k === 'lammy' || k === 'piggy')
if (process.env.AUDIT_TEMPLATE === '1') pass('privacy:demo-readers', 'template mode: demo readers allowed')
else expect(demo.length === 0, 'P1', 'privacy:demo-readers', `reader-state readers: ${readerKeys.join(', ') || '(none)'}`)

// Consolidated from retired legacy scripts (security-live.mjs, verify-live.mjs). All non-destructive.
for (const path of ['/api/summary', '/api/events']) {
  const res = await head(path)
  expect(res.status === 401, 'P0', 'legacy:api-auth:' + path, 'GET ' + path + ' without token -> ' + res.status + ' (want 401)')
}
const rsRes = await head('/api/reader-state')
const rsText = await rsRes.clone().text()
expect(/no-store/.test(H(rsRes, 'cache-control')), 'P1', 'legacy:reader-state-no-store', 'reader-state Cache-Control: ' + (H(rsRes, 'cache-control') || 'missing'))
expect(!/stumble|reasonText|reason_text|diligence|deviceId|device_id|tappedWords|digestPreference/i.test(rsText), 'P0', 'legacy:reader-state-minimal', 'reader-state exposes no stumble, reason, diligence, device, tapped-word or digest fields')
{
  const origin = new URL(BASE).origin
  const post = (body, o = origin) => fetch(BASE + '/api/events', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: o }, body })
  const bad = await post('{nope')
  expect(bad.status === 400, 'P1', 'legacy:events-invalid-json', 'POST /api/events invalid JSON -> ' + bad.status + ' (want 400)')
  const big = await post(JSON.stringify({ reader: 'test', chapterId: 'qa-audit', eventType: 'manual_sync', reasonText: 'x'.repeat(9000) }))
  expect(big.status === 413, 'P1', 'legacy:events-oversize', 'POST /api/events over 8 KB -> ' + big.status + ' (want 413)')
  const look = await post('{}', 'https://evil.' + new URL(BASE).hostname + '.example.com')
  expect(look.status === 403, 'P0', 'legacy:events-lookalike-origin', 'POST /api/events lookalike Origin -> ' + look.status + ' (want 403)')
}

// JS bundle PIN leak: fetch every script referenced by the pages.
// Forbidden PIN values are never written in this committed script. They are loaded from the
// QA_FORBIDDEN_PINS env var (comma separated) and/or a gitignored JSON file
// ({ "forbiddenPins": ["..."] }) at QA_FORBIDDEN_PINS_FILE or the maintainer private QA folder/forbidden-pins.json.
const forbiddenPins = new Set()
for (const v of (process.env.QA_FORBIDDEN_PINS || '').split(',')) if (v.trim()) forbiddenPins.add(v.trim())
const pinFile = process.env.QA_FORBIDDEN_PINS_FILE || '/workspace/qa-private/forbidden-pins.json'
let pinSource = forbiddenPins.size ? 'env' : ''
if (existsSync(pinFile)) {
  try {
    const cfgPins = JSON.parse(readFileSync(pinFile, 'utf8')).forbiddenPins || []
    for (const v of cfgPins) if (String(v).trim()) forbiddenPins.add(String(v).trim())
    pinSource = pinSource ? pinSource + '+file' : 'file'
  } catch { /* unreadable config counts as missing below */ }
}
const forbiddenPinPatterns = [/FALLBACK_PARENT_PIN/, ...[...forbiddenPins].map((v) => new RegExp(v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))]
function countPinHits(text) { return forbiddenPinPatterns.reduce((n, re) => n + (text.match(new RegExp(re.source, 'g')) || []).length, 0) }
// Maintainer machines load the private forbidden PIN list and get a real leak check.
// CI runners and public clones have no private list and no private secrets, so a missing list
// is reported as a notice instead of a P2. The FALLBACK_PARENT_PIN marker is always checked.
if (forbiddenPins.size > 0) {
  expect(true, 'P2', 'security:pin-list-configured', `forbidden PIN list loaded from ${pinSource} (${forbiddenPins.size} value(s))`)
} else {
  console.log('NOTE security:pin-list-configured: no private forbidden PIN list on this machine (set QA_FORBIDDEN_PINS or the gitignored pins file to enable the real PIN leak check); only the FALLBACK_PARENT_PIN marker is checked')
}
const assets = new Set()
for (const p of ['/', '/setup', '/settings']) {
  const html = await (await head(p)).text()
  for (const m of html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)) assets.add(m[1])
}
let pinHits = 0
for (const a of assets) {
  const js = await (await head(a)).text()
  pinHits += countPinHits(js)
  // follow imported chunks
  for (const m of js.matchAll(/["']\.\/(assets\/)?([A-Za-z0-9_.-]+\.js)["']|"(\/assets\/[^"]+\.js)"/g)) {
    const name = m[3] || '/assets/' + m[2]
    if (!assets.has(name)) assets.add(name)
  }
}
if (existsSync('dist/assets')) {
  for (const f of readdirSync('dist/assets').filter((f) => f.endsWith('.js'))) {
    pinHits += countPinHits(readFileSync(join('dist/assets', f), 'utf8'))
  }
}
expect(pinHits === 0, 'P0', 'security:bundle-pin', `PIN hits in JS bundles: ${pinHits} (checked ${assets.size} live assets plus local dist)`)

// ---------- Browser checks ----------
const browser = await chromium.launch(launchOpts)
const homePage = await browser.newPage()
await homePage.goto(BASE + '/', { waitUntil: 'networkidle' })
const readers = [...new Set((await homePage.locator('[data-testid^="shelf-book-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid').replace('shelf-book-', '')))) )]
for (const href of await homePage.locator('.shelf-books a.standing-book').evaluateAll((els) => els.map((e) => e.getAttribute('href') || ''))) {
  const id = href.replace(/^\//, '')
  if (/^[a-z0-9-]+$/.test(id) && !readers.includes(id)) readers.push(id)
}
await homePage.close()

async function visit(path, viewport, label) {
  const ctx = await browser.newContext({ viewport })
  const page = await ctx.newPage()
  const errors = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(BASE + path, { waitUntil: 'networkidle' })
  await page.waitForTimeout(400)
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  const lang = await page.evaluate(() => document.documentElement.lang)
  return { ctx, page, errors, overflow, lang }
}

const routes = ['/', '/setup', '/settings', ...readers.map((r) => '/' + r)]
for (const path of routes) {
  for (const [label, vp] of [['desktop', { width: 1280, height: 800 }], ['tablet', { width: 768, height: 1024 }], ['mobile', { width: 390, height: 844 }]]) {
    const v = await visit(path, vp, label)
    const broken = await v.page.evaluate(() => [...document.querySelectorAll('img')].filter((img) => {
      const st = getComputedStyle(img)
      return st.display !== 'none' && st.visibility !== 'hidden' && img.complete && img.naturalWidth === 0
    }).map((img) => img.getAttribute('src')))
    expect(broken.length === 0, 'P2', `images:broken:${path}:${label}`, `${path} ${label}: broken images ${broken.length}${broken.length ? ' | ' + broken.slice(0, 3).join(', ') : ''}`)
    expect(v.overflow <= 0, 'P2', `mobile:overflow:${path}:${label}`, `${path} ${label}: horizontal overflow ${v.overflow}px`)
    expect(v.errors.length === 0, 'P2', `console:${path}:${label}`, `${path} ${label}: console errors ${v.errors.length}${v.errors.length ? ' | ' + v.errors.slice(0, 2).join(' ; ') : ''}`)
    if (path === '/setup' || path === '/settings') expect(v.lang === 'en', 'P2', `a11y:lang:${path}:${label}`, `${path} html lang=${v.lang}`)
    if (path === '/settings' && label !== 'tablet') {
      const gate = await v.page.locator('[data-testid="settings-pin-gate"]').count()
      const pinField = await v.page.locator('[data-testid="settings-pin"]').count()
      if (SHOWCASE) {
        const settings = await v.page.locator('[data-testid="parent-settings"]').count()
        expect(gate === 0 && settings === 1, 'P0', `security:settings-gate:${label}`, `showcase /settings shows PIN gate (${gate}) and settings content (${settings}), want no PIN gate`)
      } else {
        expect(gate === 1 && pinField === 0, 'P0', `security:settings-gate:${label}`, `/settings shows PIN gate (${gate}) and no settings content (${pinField})`)
      }
    }
    if (path === '/setup' && label === 'desktop') {
      const t = await v.page.locator('[data-testid="parent-pin-setup"]').getAttribute('type').catch(() => null)
      if (t !== null) expect(t === 'password', 'P2', 'privacy:setup-pin-masked', `setup PIN input type=${t}`)
      const mailto = await v.page.locator('a[href^="mailto:?"]').count()
      expect(mailto === 0, 'P1', 'onboarding:blank-mailto', `blank mailto links on /setup: ${mailto}`)
    }
    if (path === '/settings' && label === 'mobile') {
      // gate link tap target
      if (!SHOWCASE) {
        const h = await v.page.locator('.settings-gate-link').first().evaluate((el) => el.getBoundingClientRect().height).catch(() => 0)
        expect(h >= 44, 'P2', 'mobile:tap-settings-back', `settings gate back link height ${Math.round(h)}px`)
      }
    }
    if (label === 'desktop') {
      const axe = await new AxeBuilder({ page: v.page }).withTags(['wcag2a', 'wcag2aa']).analyze()
      const bad = axe.violations.filter((x) => x.impact === 'critical' || x.impact === 'serious')
      const minor = axe.violations.filter((x) => x.impact !== 'critical' && x.impact !== 'serious')
      expect(bad.length === 0, 'P1', `axe:${path}`, `${path} axe critical/serious: ${bad.length}${bad.length ? ' | ' + bad.map((b) => b.id + ' (' + b.nodes.length + ')').join(', ') : ''}${minor.length ? ' | minor: ' + minor.map((b) => b.id).join(', ') : ''}`)
    }
    if (path === '/' && label === 'desktop') {
      await v.page.locator('[data-testid="parent-spine"]').click().catch(() => {})
      const links = await v.page.locator('[data-testid="parent-note-links"] a').count()
      if (SHOWCASE) {
        const settingsLinks = await v.page.locator('[data-testid="parent-note-links"] a[href="/settings"]').count()
        expect(links >= 1 && settingsLinks === 0, 'P1', 'showcase:parent-links', `showcase Note for Parents links: ${links}, settings links: ${settingsLinks}`)
      } else {
        expect(links >= 2, 'P1', 'onboarding:parent-links', `parent links in Note for Parents: ${links}`)
      }
    }
    await v.ctx.close()
  }
}

// WordCard Escape, on the first reader.
if (readers.length) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await ctx.newPage()
  await page.goto(BASE + '/' + readers[0], { waitUntil: 'networkidle' })
  const start = page.getByTestId('start-chapter')
  if (await start.count()) await start.click().catch(() => {})
  for (let i = 0; i < 6 && !(await page.locator('.word-btn').count()); i++) {
    const next = page.getByTestId('next-page')
    if (await next.count()) await next.click().catch(() => {})
    await page.waitForTimeout(200)
  }
  const word = page.locator('.word-btn').first()
  if (await word.count()) {
    await word.click()
    await page.waitForSelector('.sheet-backdrop', { timeout: 3000 }).catch(() => {})
    const opened = await page.locator('.word-card').count()
    await page.keyboard.press('Escape')
    await page.waitForTimeout(250)
    const left = await page.locator('.sheet-backdrop').count()
    expect(opened === 1 && left === 0, 'P1', 'a11y:wordcard-escape', `WordCard opened=${opened}, backdrop after Escape=${left}`)
  } else {
    flag('P2', 'a11y:wordcard-escape', 'no tappable word found to test Escape')
  }
  // Parent button label
  const parentLabel = await page.locator('[data-testid="parent-panel-open"]').innerText().catch(() => '')
  expect(/Parent/.test(parentLabel), 'P2', 'ux:parent-button-bilingual', `reader Parent button: ${parentLabel.trim()}`)
  const stamps = await page.locator('.stamp-list').count()
  expect(stamps === 0, 'P2', 'ux:stamps-removed', `stamp checkbox lists in reader: ${stamps}`)
  await ctx.close()
}

// Overnight build 24 Dec 2026: unknown reader on POST /api/events, story links, Parent Preview. All read-only.
{
  const origin = new URL(BASE).origin
  const res = await fetch(BASE + '/api/events', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify({ reader: 'nobody-here-qa-audit', eventType: 'chapter_started', chapterId: 'qa-audit' }) })
  const body = await res.text()
  expect(res.status === 400, res.status >= 500 ? 'P1' : 'P2', 'events:unknown-reader-400', 'POST /api/events unknown reader -> ' + res.status + ' (want 400, never 500) ' + body.slice(0, 80))
}
{
  for (const tok of ['bogusbogusbogus123', 'short']) {
    const res = await head('/api/story-link/' + tok)
    expect(res.status === 404, 'P1', 'story-link:api-404:' + tok, 'GET /api/story-link/' + tok + ' -> ' + res.status + ' (want 404)')
    if (tok !== 'short') expect(/no-store/.test(H(res, 'cache-control')), 'P2', 'story-link:api-no-store', 'story-link Cache-Control: ' + (H(res, 'cache-control') || 'missing'))
  }
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 404/.test(m.text())) errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(String(e)))
  const resp = await page.goto(BASE + '/s/bogusbogusbogus123', { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="story-link-inactive"]', { timeout: 8000 }).catch(() => {})
  const inactive = await page.locator('[data-testid="story-link-inactive"]').count()
  const text = await page.locator('body').innerText().catch(() => '')
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(resp && resp.status() === 200, 'P1', 'story-link:route-200', '/s/<bogus> HTTP ' + (resp ? resp.status() : 'none') + ' (want 200 SPA shell)')
  expect(inactive === 1 && /storybook link isn't active/.test(text), 'P1', 'story-link:friendly-fallback', '/s/<bogus> shows the friendly inactive screen: ' + inactive)
  expect(errors.length === 0, 'P2', 'story-link:console', '/s/<bogus> console/page errors: ' + errors.length + (errors.length ? ' | ' + errors.slice(0, 2).join(' ; ') : ''))
  expect(overflow <= 0, 'P2', 'story-link:mobile-overflow', '/s/<bogus> mobile overflow px: ' + overflow)
  await ctx.close()
}
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(BASE + '/parent-preview', { waitUntil: 'load' })
  await page.waitForSelector('[data-testid="parent-preview"]', { timeout: 8000 }).catch(() => {})
  const shell = await page.locator('[data-testid="parent-preview"]').count()
  const ribbon = await page.locator('[data-testid="parent-preview-ribbon"]').innerText().catch(() => '')
  const options = await page.locator('[data-testid="parent-preview-chapter"] option').count()
  const words = await page.locator('[data-testid="parent-preview-book"] .word-han').count()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(shell === 1 && /Parent Preview/.test(ribbon), 'P1', 'parent-preview:renders', '/parent-preview shell=' + shell + ' ribbon=' + JSON.stringify(ribbon.slice(0, 40)))
  expect(options > 0 && words > 0, 'P1', 'parent-preview:chapter', '/parent-preview chapter options=' + options + ' story words=' + words)
  expect(errors.length === 0, 'P2', 'parent-preview:console', '/parent-preview console/page errors: ' + errors.length + (errors.length ? ' | ' + errors.slice(0, 2).join(' ; ') : ''))
  expect(overflow <= 0, 'P2', 'parent-preview:mobile-overflow', '/parent-preview mobile overflow px: ' + overflow)
  await ctx.close()
}
// Second overnight pass 24 Dec 2026: live PIN change endpoint and edge region hint. All read-only
// (no current PIN is ever sent, so no denied-PIN row is written and no PIN can change).
{
  const origin = new URL(BASE).origin
  const post = (body, o) => fetch(BASE + '/api/change-pin', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(o ? { Origin: o } : {}) }, body: JSON.stringify(body) })
  let res = await post({ newPin: '000000' }, origin)
  let body = await res.text()
  if (SHOWCASE && res.status === 503 && /not configured/.test(body)) {
    pass('showcase:change-pin-no-db', 'POST /api/change-pin without a progress DB -> 503 not configured (expected on the public showcase)')
  } else {
    expect(res.status === 401, 'P1', 'change-pin:missing-current-401', 'POST /api/change-pin without current PIN -> ' + res.status + ' (want 401) ' + body.slice(0, 80))
  }
  expect(!/sha256|parent_pin_hash/.test(body), 'P0', 'change-pin:no-hash-leak', 'change-pin response does not expose the PIN hash')
  res = await post({ currentPin: '0000', newPin: '000000' }, 'https://evil.example')
  expect(res.status === 403, 'P0', 'change-pin:foreign-origin', 'POST /api/change-pin foreign Origin -> ' + res.status + ' (want 403)')
  res = await post({ currentPin: '0000', newPin: '000000' }, null)
  expect(res.status === 403, 'P0', 'change-pin:missing-origin', 'POST /api/change-pin missing Origin -> ' + res.status + ' (want 403)')
  res = await fetch(BASE + '/api/change-pin')
  expect(res.status === 404 || res.status === 405, 'P2', 'change-pin:get-rejected', 'GET /api/change-pin -> ' + res.status + ' (want 404 or 405)')
}
{
  const res = await fetch(BASE + '/api/region', { headers: { Accept: 'application/json' } })
  let json = null
  try { json = await res.json() } catch { /* not json */ }
  const okRegion = json && ['SG', 'HK', 'MY', 'ID', 'TH'].includes(json.region)
  expect(res.status === 200 && okRegion, 'P1', 'region:launch-region', 'GET /api/region -> ' + res.status + ' ' + JSON.stringify(json) + ' (want a launch region)')
  expect(/no-store/.test(res.headers.get('cache-control') || ''), 'P2', 'region:no-store', 'GET /api/region Cache-Control: ' + (res.headers.get('cache-control') || 'missing'))
}

if (SHOWCASE) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await ctx.newPage()
  const errors = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(BASE + '/', { waitUntil: 'load' })
  await page.waitForTimeout(800)
  const fold = await page.evaluate(() => {
    const header = document.querySelector('.lp-top')
    const imgs = [...document.querySelectorAll('.lp-hero-art img')]
    const hs = header ? getComputedStyle(header) : null
    return {
      headerH: header ? header.getBoundingClientRect().height : -1,
      sticky: hs ? hs.position : '',
      images: imgs.map((img) => ({
        src: img.getAttribute('src'),
        bottom: img.getBoundingClientRect().bottom,
        top: img.getBoundingClientRect().top,
        w: img.naturalWidth,
        h: img.naturalHeight,
      })),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      y: window.scrollY,
    }
  })
  expect(fold.headerH > 0 && fold.headerH <= 72, 'P1', 'mobile-fold:header-height', '390x844 header height ' + fold.headerH.toFixed(1) + 'px (want <= 72), position ' + fold.sticky)
  const older = fold.images.find((img) => (img.src || '').includes('hero-adventure-older.jpg'))
  const younger = fold.images.find((img) => (img.src || '').includes('hero-adventure-younger.jpg'))
  expect(Boolean(older && younger && older.w > 0 && younger.w > 0 && older.bottom <= 844 && younger.bottom <= 844 && fold.y === 0), 'P1', 'mobile-fold:hero-images', '390x844 hero bottoms older=' + (older ? older.bottom.toFixed(1) : 'missing') + ' younger=' + (younger ? younger.bottom.toFixed(1) : 'missing') + ' (want both <= 844 at y=0)')
  expect(fold.overflow <= 0, 'P1', 'mobile-fold:overflow', '390x844 horizontal overflow px: ' + fold.overflow)
  expect(errors.length === 0, 'P1', 'mobile-fold:console', '390x844 console/page errors: ' + errors.length + (errors[0] ? ' ' + errors[0] : ''))
  await ctx.close()
}


if (SHOWCASE) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await ctx.newPage()
  const bottom = async () => {
    await page.evaluate(() => window.scrollTo(0, 9999))
    await page.waitForTimeout(150)
  }
  const y = async () => page.evaluate(() => window.scrollY)

  await page.goto(BASE + '/setup', { waitUntil: 'load' })
  await page.waitForTimeout(500)
  await page.locator('[data-testid=consent-checkbox]').check()
  await bottom()
  await page.locator('[data-testid=next-btn]').click()
  await page.waitForTimeout(500)
  let pos = await y()
  let step = await page.locator('[data-testid=step-count]').innerText()
  expect(pos <= 2 && /Step 2 of 4/.test(step), 'P1', 'scroll-top:setup-begin', 'after Begin our setup scrollY=' + pos + ' (' + step + '), want <= 2')

  await page.locator('[data-testid=nickname-input]').fill('Robin')
  await bottom()
  await page.locator('[data-testid=next-btn]').click()
  await page.waitForTimeout(500)
  pos = await y()
  step = await page.locator('[data-testid=step-count]').innerText()
  expect(pos <= 2 && /Step 3 of 4/.test(step), 'P1', 'scroll-top:setup-next', 'after Turn the page scrollY=' + pos + ' (' + step + '), want <= 2')

  await bottom()
  await page.locator('[data-testid=back-btn]').click()
  await page.waitForTimeout(500)
  pos = await y()
  step = await page.locator('[data-testid=step-count]').innerText()
  expect(pos <= 2 && /Step 2 of 4/.test(step), 'P1', 'scroll-top:setup-back', 'after Back a page scrollY=' + pos + ' (' + step + '), want <= 2')

  await page.goto(BASE + '/', { waitUntil: 'load' })
  await page.waitForTimeout(500)
  await bottom()
  await page.locator('[data-testid=hero-setup-cta]').click()
  await page.waitForTimeout(700)
  pos = await y()
  expect(pos <= 2 && page.url().includes('/setup'), 'P1', 'scroll-top:home-to-setup', 'after / to /setup scrollY=' + pos + ' url=' + page.url() + ', want <= 2')

  await page.goto(BASE + '/lammy', { waitUntil: 'load' })
  await page.waitForTimeout(700)
  const start = page.getByTestId('start-chapter')
  if (await start.count()) {
    await start.click().catch(() => {})
    await page.waitForTimeout(400)
  }
  await bottom()
  const next = page.getByTestId('next-page')
  const hasNext = await next.count()
  if (hasNext) {
    await next.click()
    await page.waitForTimeout(600)
  }
  pos = await y()
  expect(hasNext > 0 && pos <= 2, 'P1', 'scroll-top:reader-next', 'after reader next page scrollY=' + pos + ' nextButtons=' + hasNext + ', want <= 2')
  await ctx.close()
}


if (SHOWCASE) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await ctx.newPage()
  await page.goto(BASE + '/setup', { waitUntil: 'load' })
  await page.evaluate(() => localStorage.removeItem('mla_setup_draft_v1'))
  await page.reload({ waitUntil: 'load' })
  await page.waitForTimeout(400)
  await page.locator('[data-testid=consent-checkbox]').check()
  await page.locator('[data-testid=next-btn]').click()
  await page.waitForTimeout(300)
  await page.locator('[data-testid=nickname-input]').fill('Robin')
  await page.locator('[data-testid=age-9-10]').click()
  await page.locator('[data-testid=next-btn]').click()
  await page.waitForTimeout(300)
  const loves = page.locator('[data-testid=loves-input]')
  if (await loves.count()) await loves.fill('dinosaur books')
  const beforeStep = await page.locator('[data-testid=step-count]').innerText()

  await page.goto(BASE + '/', { waitUntil: 'load' })
  await page.waitForTimeout(300)
  await page.goto(BASE + '/setup', { waitUntil: 'load' })
  await page.waitForTimeout(500)
  const restoredStep = await page.locator('[data-testid=step-count]').innerText()
  const saved = await page.evaluate(() => {
    try { return JSON.parse(localStorage.getItem('mla_setup_draft_v1') || 'null') } catch { return null }
  })
  const restoredName = saved && saved.choices ? saved.choices.nickname : ''
  const ageOn = saved && saved.choices ? saved.choices.ageTier : ''
  const savedLoves = saved && saved.choices ? saved.choices.lovesText : ''
  const lovesShown = await page.locator('[data-testid=loves-input]').inputValue().catch(() => '')
  await page.locator('[data-testid=back-btn]').click()
  await page.waitForTimeout(300)
  const visibleName = await page.locator('[data-testid=nickname-input]').inputValue().catch(() => '')
  const visibleAge = await page.locator('[data-testid=age-9-10]').getAttribute('aria-pressed').catch(() => null)
  await page.locator('[data-testid=next-btn]').click()
  await page.waitForTimeout(300)
  const backOnStep = await page.locator('[data-testid=step-count]').innerText()
  expect(restoredStep === beforeStep && backOnStep === beforeStep && restoredName === 'Robin' && ageOn === '9-10' && savedLoves === 'dinosaur books' && lovesShown === 'dinosaur books' && visibleName === 'Robin' && visibleAge === 'true', 'P1', 'setup-draft:return', 'after leaving and returning step=' + restoredStep + ' name=' + restoredName + '/' + visibleName + ' age=' + ageOn + '/' + visibleAge + ' loves=' + savedLoves + '/' + lovesShown + ' want ' + beforeStep + ' Robin 9-10 dinosaur books')

  await page.goBack({ waitUntil: 'load' }).catch(() => {})
  await page.waitForTimeout(300)
  await page.goForward({ waitUntil: 'load' }).catch(() => {})
  await page.waitForTimeout(500)
  const againStep = await page.locator('[data-testid=step-count]').innerText().catch(() => '')
  const againSaved = await page.evaluate(() => {
    try { return JSON.parse(localStorage.getItem('mla_setup_draft_v1') || 'null') } catch { return null }
  })
  const againName = againSaved && againSaved.choices ? againSaved.choices.nickname : ''
  expect(againStep === beforeStep && againName === 'Robin', 'P1', 'setup-draft:history', 'after browser back/forward step=' + againStep + ' name=' + againName)

  const fresh = page.locator('[data-testid=setup-start-fresh]')
  const freshCount = await fresh.count()
  if (freshCount) await fresh.click()
  await page.waitForTimeout(300)
  const clearedStep = await page.locator('[data-testid=step-count]').innerText()
  const stored = await page.evaluate(() => localStorage.getItem('mla_setup_draft_v1'))
  expect(freshCount === 1 && /Step 1 of 4/.test(clearedStep) && !stored, 'P1', 'setup-draft:start-fresh', 'start fresh count=' + freshCount + ' step=' + clearedStep + ' stored=' + stored)

  await page.evaluate(() => localStorage.setItem('mla_setup_draft_v1', '{not json'))
  await page.reload({ waitUntil: 'load' })
  await page.waitForTimeout(400)
  const safeStep = await page.locator('[data-testid=step-count]').innerText()
  const crashed = await page.locator('[data-testid=quick-setup]').count()
  expect(crashed === 1 && /Step 1 of 4/.test(safeStep), 'P1', 'setup-draft:corrupt', 'corrupt draft step=' + safeStep + ' setup present=' + crashed)

  await page.locator('[data-testid=consent-checkbox]').check()
  await page.locator('[data-testid=next-btn]').click()
  await page.waitForTimeout(250)
  await page.locator('[data-testid=nickname-input]').fill('Robin')
  await page.locator('[data-testid=next-btn]').click()
  await page.waitForTimeout(250)
  await page.locator('[data-testid=next-btn]').click()
  await page.waitForTimeout(300)
  await page.locator('[data-testid=build-site-btn]').click()
  await page.waitForTimeout(600)
  const preview = page.locator('[data-testid=open-preview-link]')
  const previewCount = await preview.count()
  if (previewCount) await preview.click()
  await page.waitForTimeout(700)
  const pinGate = await page.locator('[data-testid=settings-pin-gate], [data-testid=parent-pin-gate]').count()
  const previewShown = await page.locator('[data-testid=chapter-preview], [data-testid=parent-settings]').count()
  expect(previewCount === 1 && pinGate === 0 && previewShown > 0, 'P1', 'setup-preview:no-pin', 'preview links=' + previewCount + ' pin gates=' + pinGate + ' preview shown=' + previewShown + ' url=' + page.url())
  await ctx.close()
}

await browser.close()

const count = (sev) => findings.filter((f) => f.sev === sev).length
console.log(`\nMy Language Adventure audit: ${BASE}`)
for (const p of passes) console.log(`PASS ${p.id}: ${p.msg}`)
for (const f of findings) console.log(`FAIL [${f.sev}] ${f.id}: ${f.msg}`)
console.log(`\nSummary: ${passes.length} passed, P0=${count('P0')} P1=${count('P1')} P2=${count('P2')}`)
process.exit(count('P0') + count('P1') > 0 ? 1 : 0)
