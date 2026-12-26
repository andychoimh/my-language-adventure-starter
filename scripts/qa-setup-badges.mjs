// qa-setup-badges.mjs: permanent check for the two-door /setup page and the shared story setup picker.
// Usage: QA_CHROME_PATH=/usr/bin/google-chrome node scripts/qa-setup-badges.mjs <base-url>
// Walks /setup to the final "What happens next" and Two doors step, then opens /settings.
// At 390x844, 375x812 and 1280x800 it asserts:
//   - every circular badge (1, 2, 3 and I, II) is square within 1px and at least 24px wide
//   - Door II is the waitlist, and the old GitHub door is gone
//   - on BOTH /setup and /settings, clicking Chat story, Clickable preview and Family website
//     updates the Copy button label and the "Peek inside this prompt" text
//   - selecting Family website exposes "Download family-config.json" and "View family-config.json"
//   - 0 console errors, 0 page errors, 0 failed requests, 0 horizontal overflow
import { chromium } from 'playwright'

const base = (process.argv[2] || '').replace(/\/$/, '')
if (!base) {
  console.error('Usage: node scripts/qa-setup-badges.mjs <base-url>')
  process.exit(2)
}

async function walkSetupToFinalStep(page) {
  await page.goto(base + '/setup', { waitUntil: 'networkidle' })
  const consent = page.getByTestId('consent-checkbox')
  if (await consent.count()) {
    if (!(await consent.isChecked())) await consent.check()
  }
  await page.getByTestId('next-btn').click()
  const nick = page.getByTestId('nickname-input')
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
  { width: 1280, height: 800 },
]

const expected = {
  chat: { button: 'Copy chat story prompt', marker: 'storybook engine' },
  preview: { button: 'Copy clickable preview prompt', marker: 'single-file interactive storybook' },
  website: { button: 'Copy family website prompt', marker: 'private My Language Adventure story site' },
}

let failures = 0
const fail = (msg) => { console.log('FAIL ' + msg); failures++ }

async function checkPicker(page, where, tag) {
  const picker = page.getByTestId('story-setup-picker')
  if ((await picker.count()) !== 1) { fail(tag + ' ' + where + ' expected one shared picker, found ' + (await picker.count())); return }
  const peek = picker.getByTestId('peek-prompt-drawer')
  if (!(await peek.count())) { fail(tag + ' ' + where + ' missing Peek inside this prompt'); return }
  if (!(await peek.evaluate((el) => el.open))) await peek.locator('summary').click()
  const seen = {}
  for (const id of ['chat', 'preview', 'website']) {
    await picker.getByTestId('door-option-' + id).click()
    await page.waitForTimeout(150)
    const label = (await picker.getByTestId('copy-kickoff-prompt').innerText()).trim()
    const peekText = (await picker.getByTestId('peek-prompt-text').textContent()) || ''
    const peekMode = await picker.getByTestId('peek-prompt-text').getAttribute('data-mode')
    const checked = await picker.getByTestId('door-option-' + id).getAttribute('aria-checked')
    seen[id] = peekText
    if (label !== expected[id].button) fail(tag + ' ' + where + ' ' + id + ' button label was "' + label + '"')
    if (peekMode !== id) fail(tag + ' ' + where + ' ' + id + ' peek shows mode ' + peekMode)
    if (!peekText.includes(expected[id].marker)) fail(tag + ' ' + where + ' ' + id + ' peek text does not match this option')
    if (checked !== 'true') fail(tag + ' ' + where + ' ' + id + ' is not aria-checked')
    const extras = await picker.getByTestId('website-extras').count()
    if (id === 'website') {
      const dl = await picker.getByTestId('download-spec').count()
      const view = await picker.getByTestId('view-config-drawer').count()
      const note = await picker.getByTestId('website-helper-note').count()
      if (!extras || !dl || !view) fail(tag + ' ' + where + ' family website is missing download or view family-config.json')
      if (!note) fail(tag + ' ' + where + ' family website is missing the coding AI note')
      if (view) {
        const drawer = picker.getByTestId('view-config-drawer')
        if (!(await drawer.evaluate((el) => el.open))) await drawer.locator('summary').click()
        const json = (await picker.getByTestId('build-spec-json').textContent()) || ''
        if (!json.trim().startsWith('{')) fail(tag + ' ' + where + ' family-config.json view is empty')
        const link = (await picker.getByTestId('starter-template-link').innerText()).trim()
        if (link !== 'andychoimh/my-language-adventure-starter') fail(tag + ' ' + where + ' starter link was ' + link)
      }
    } else if (extras) {
      fail(tag + ' ' + where + ' ' + id + ' should not show family website extras')
    }
    console.log('  ' + tag + ' ' + where + ' ' + id + ': "' + label + '", peek ' + peekText.length + ' chars, mode ' + peekMode)
  }
  if (seen.chat === seen.preview || seen.preview === seen.website || seen.chat === seen.website) {
    fail(tag + ' ' + where + ' peek text did not change between options')
  }
  await picker.getByTestId('door-option-chat').click()
}

const browser = await chromium.launch(process.env.QA_CHROME_PATH ? { executablePath: process.env.QA_CHROME_PATH } : {})
for (const vp of viewports) {
  const tag = vp.width + 'x' + vp.height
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
    fail(tag + ' could not reach final setup step: ' + e.message)
    await context.close()
    continue
  }

  const badges = await page.$$eval('.qs-next-num, .qs-door-num, .qs-spinup-num', (els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect()
      return { text: (el.textContent || '').trim(), w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 }
    }),
  )
  console.log(tag + ' /setup badges: ' + badges.map((b) => b.text + ' ' + b.w + 'x' + b.h).join(', '))
  for (const b of badges) {
    if (Math.abs(b.w - b.h) > 1 || b.w < 24) fail(tag + ' badge ' + b.text + ' is ' + b.w + 'x' + b.h)
  }
  const doorNums = badges.filter((b) => /^I+$/.test(b.text)).map((b) => b.text)
  if (doorNums.join(',') !== 'I,II') fail(tag + ' door badges were ' + doorNums.join(','))
  const doorsLead = (await page.locator('.qs-doors-lead').innerText()).trim()
  if (!doorsLead.startsWith('Two doors.')) fail(tag + ' doors lead was "' + doorsLead + '"')
  const waitlistDoor = page.getByTestId('path-card-waitlist')
  const waitlistBadge = (await waitlistDoor.locator('.qs-door-num').innerText()).trim()
  if (waitlistBadge !== 'II') fail(tag + ' waitlist door badge is ' + waitlistBadge)
  if (await page.getByTestId('path-card-builder').count()) fail(tag + ' GitHub door is still on /setup')
  if ((await page.getByTestId('waitlist-form').count()) + (await page.getByTestId('waitlist-confirmation').count()) < 1) fail(tag + ' Door II has no waitlist form')
  if (await page.getByTestId('open-preview-link').count()) fail(tag + ' /setup still links to the chapter preview')
  const settingsBtn = (await page.getByTestId('open-settings-link').innerText()).trim()
  if (settingsBtn !== 'Review or edit your settings') fail(tag + ' /setup settings button was "' + settingsBtn + '"')
  const nextText = await page.getByTestId('what-happens-next').innerText()
  if (/starter kit/i.test(nextText)) fail(tag + ' What happens next still mentions the starter kit')

  await checkPicker(page, '/setup', tag)
  let overflow = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth)
  if (overflow > 0) fail(tag + ' /setup horizontal overflow ' + overflow)

  await page.getByTestId('open-settings-link').click()
  try {
    await page.getByTestId('settings-launch-kit').waitFor({ timeout: 15000 })
  } catch (e) {
    fail(tag + ' could not open /settings launch kit: ' + e.message)
    await context.close()
    continue
  }
  if (!page.url().includes('/settings')) fail(tag + ' settings link went to ' + page.url())
  // Public showcase build: no chapter exists yet, so the demo chapter preview must not appear.
  const settingsText = await page.locator('body').innerText()
  const previewCards = await page.getByTestId('chapter-preview').count()
  if (previewCards) fail(tag + ' /settings still shows the chapter preview card')
  for (const needle of ['60-second chapter preview', '60-SECOND CHAPTER PREVIEW', '图书馆的灯笼节', '小羊', 'A peek before']) {
    if (settingsText.toLowerCase().includes(needle.toLowerCase())) fail(tag + ' /settings still shows "' + needle + '"')
  }
  if (!(await page.getByTestId('settings-launch-kit').getByTestId('story-setup-picker').count())) fail(tag + ' /settings launch kit is missing the shared picker')
  if (!(await page.getByTestId('reader-settings').count())) fail(tag + ' /settings family settings are missing')
  const setupLabel = await page.evaluate(() => document.body.innerText)
  console.log(tag + ' /settings preview card count: ' + previewCards + ', launch kit picker present')
  await checkPicker(page, '/settings', tag)
  overflow = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth)
  if (overflow > 0) fail(tag + ' /settings horizontal overflow ' + overflow)

  if (errors.length) fail(tag + ' errors: ' + errors.join(' | '))
  else console.log(tag + ' errors: none')
  await context.close()
}
await browser.close()
console.log(failures ? failures + ' QA failure(s)' : 'PASS two doors, round badges, and the shared picker on /setup and /settings')
process.exit(failures ? 1 : 0)
