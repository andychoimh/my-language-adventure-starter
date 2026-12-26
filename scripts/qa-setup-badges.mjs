// qa-setup-badges.mjs: permanent mobile check that circular step badges on /setup stay round.
// Usage: node scripts/qa-setup-badges.mjs <base-url>
// Walks /setup to the final "What happens next" and Three Doors step, then asserts every
// circular badge (1, 2, 3 and I, II, III) is square within 1px and at least 24px wide
// at 390x844 and 375x812. Also checks console, page, network errors and horizontal overflow.
import { chromium } from 'playwright'

const base = (process.argv[2] || '').replace(/\/$/, '')
if (!base) {
  console.error('Usage: node scripts/qa-setup-badges.mjs <base-url>')
  process.exit(2)
}

export async function walkSetupToFinalStep(page) {
  await page.goto(base + '/setup', { waitUntil: 'networkidle' })
  const consent = page.locator('input[type="checkbox"]').first()
  if (await consent.count()) {
    if (!(await consent.isChecked())) await consent.check()
  }
  await page.getByTestId('next-btn').click()
  // Step 2: reader nickname
  const nick = page.locator('input[type="text"]').first()
  if (await nick.count()) await nick.fill('Little Reader')
  for (let i = 0; i < 6; i++) {
    const build = page.getByTestId('build-site-btn')
    if (await build.count()) {
      await build.click()
      break
    }
    const nextBtn = page.getByTestId('next-btn')
    if (!(await nextBtn.count())) break
    await nextBtn.click()
    await page.waitForTimeout(250)
  }
  await page.getByTestId('what-happens-next').waitFor({ timeout: 15000 })
}

const viewports = [
  { width: 390, height: 844 },
  { width: 375, height: 812 },
]

const browser = await chromium.launch(process.env.QA_CHROME_PATH ? { executablePath: process.env.QA_CHROME_PATH } : {})
let failures = 0
for (const vp of viewports) {
  const context = await browser.newContext({ viewport: vp, permissions: ['clipboard-read', 'clipboard-write'] })
  const page = await context.newPage()
  const errors = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()) })
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
  page.on('requestfailed', (r) => errors.push('requestfailed: ' + r.url()))
  page.on('response', (r) => { if (r.status() >= 400) errors.push('http ' + r.status() + ': ' + r.url()) })
  try {
    await walkSetupToFinalStep(page)
  } catch (e) {
    console.log('FAIL ' + vp.width + 'x' + vp.height + ' could not reach final step: ' + e.message)
    failures++
    await context.close()
    continue
  }
  const badges = await page.$$eval('.qs-next-num, .qs-door-num, .qs-spinup-num', (els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect()
      return { text: (el.textContent || '').trim(), w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 }
    }),
  )
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  console.log(vp.width + 'x' + vp.height + ' badges: ' + badges.map((b) => b.text + ' ' + b.w + 'x' + b.h).join(', '))
  for (const b of badges) {
    if (Math.abs(b.w - b.h) > 1 || b.w < 24) {
      console.log('FAIL badge ' + b.text + ' is ' + b.w + 'x' + b.h)
      failures++
    }
  }
  if (badges.length < 6) {
    console.log('FAIL expected at least 6 circular badges, found ' + badges.length)
    failures++
  }
  if (overflow > 0) {
    console.log('FAIL horizontal overflow ' + overflow)
    failures++
  }
  if (errors.length) {
    console.log('FAIL errors: ' + errors.join(' | '))
    failures++
  }
  await context.close()
}
await browser.close()
console.log(failures ? failures + ' badge QA failure(s)' : 'PASS circular badges stay round on mobile')
process.exit(failures ? 1 : 0)
