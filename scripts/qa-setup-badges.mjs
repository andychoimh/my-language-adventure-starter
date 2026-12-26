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


const updateExpected = {
  chat: { button: 'Copy chat update prompt', marker: 'do not restart at Chapter 1' },
  preview: { button: 'Copy preview update prompt', marker: 'Keep our existing interactive storybook and all chapters already written' },
  website: { button: 'Copy website update prompt', marker: 'Update family-config.json' },
}

async function checkIntentSplit(page, tag) {
  const picker = page.getByTestId('story-setup-picker')
  const body = await page.locator('body').innerText()
  if (await page.getByTestId('intent-switch').count()) fail(tag + ' /settings still shows the intent switch')
  if (body.includes('What would you like to do?')) fail(tag + ' /settings still says "What would you like to do?"')
  if (body.includes('Start a new story')) fail(tag + ' /settings still offers "Start a new story"')
  const kicker = (await page.locator('#apply-updates .st-section-kicker').innerText()).trim()
  if (kicker !== '3 · Apply your updates') fail(tag + ' section 3 kicker was "' + kicker + '"')
  const jump = page.locator('.st-jump a[href="#apply-updates"]')
  if (!(await jump.count()) || (await jump.innerText()).trim() !== '3 · Apply your updates') fail(tag + ' jump pill for Apply your updates is missing')
  const heading = (await page.locator('#apply-updates + h2').innerText()).trim()
  if (heading !== 'Copy your update prompt') fail(tag + ' section 3 heading was "' + heading + '"')
  const lede = (await page.locator('#apply-updates + h2 + p').innerText()).trim()
  if (!lede.startsWith('Every change you made to your readers or family settings above is already baked in.')) fail(tag + ' section 3 lede was "' + lede + '"')
  const setupLink = page.getByTestId('apply-setup-link')
  if (!(await setupLink.count())) fail(tag + ' quiet Open Setup link is missing below the picker')
  else {
    const t = (await setupLink.innerText()).replace(/\s+/g, ' ').trim()
    if (t !== 'Starting a brand-new book from Chapter 1? Open Setup.') fail(tag + ' setup link text was "' + t + '"')
    if ((await setupLink.locator('a').getAttribute('href')) !== '/setup') fail(tag + ' Open Setup does not link to /setup')
    const linkTop = await setupLink.evaluate((el) => el.getBoundingClientRect().top)
    const pickerBottom = await picker.evaluate((el) => el.getBoundingClientRect().bottom)
    if (!(linkTop >= pickerBottom - 1)) fail(tag + ' Open Setup link is not below the picker')
  }
  const peek = picker.getByTestId('peek-prompt-drawer')
  if (!(await peek.evaluate((el) => el.open))) await peek.locator('summary').click()
  for (const id of ['chat', 'preview', 'website']) {
    await picker.getByTestId('door-option-' + id).click()
    await page.waitForTimeout(150)
    const label = (await picker.getByTestId('copy-kickoff-prompt').innerText()).trim()
    const text = (await picker.getByTestId('peek-prompt-text').textContent()) || ''
    const intent = await picker.getByTestId('peek-prompt-text').getAttribute('data-intent')
    if (label !== updateExpected[id].button) fail(tag + ' /settings update ' + id + ' button label was "' + label + '"')
    if (!text.includes(updateExpected[id].marker)) fail(tag + ' /settings update ' + id + ' peek is not the update prompt')
    if (intent !== 'update-ongoing') fail(tag + ' /settings update ' + id + ' peek intent was ' + intent)
    if (id === 'website') {
      if (!(await picker.getByTestId('download-spec').count()) || !(await picker.getByTestId('view-config-drawer').count())) fail(tag + ' /settings website update is missing family-config.json download or view')
    }
    console.log('  ' + tag + ' /settings update ' + id + ': "' + label + '"')
  }
  await picker.getByTestId('door-option-chat').click()

  // Bridge buttons jump to Apply your updates.
  const readerBridge = page.getByTestId('bridge-reader-link')
  const familyBridge = page.getByTestId('bridge-family-link')
  if (!(await readerBridge.count())) fail(tag + ' section 1 bridge button is missing')
  else {
    const t = (await readerBridge.innerText()).trim()
    if (!/^Done adjusting .+\? Go to Apply your updates$/.test(t)) fail(tag + ' section 1 bridge text was "' + t + '"')
    const panelBottom = await page.getByTestId('active-reader-panel').evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY)
    const top = await readerBridge.evaluate((el) => el.getBoundingClientRect().top + window.scrollY)
    if (!(top >= panelBottom - 80 && top <= panelBottom + 4)) fail(tag + ' section 1 bridge is not at the bottom of the child panel')
  }
  if (!(await familyBridge.count())) fail(tag + ' section 2 bridge button is missing')
  else if ((await familyBridge.innerText()).trim() !== 'Done with family settings? Go to Apply your updates') fail(tag + ' section 2 bridge text was wrong')
  for (const [name, btn] of [['section 1', readerBridge], ['section 2', familyBridge]]) {
    if (!(await btn.count())) continue
    if ((await btn.getAttribute('href')) !== '#apply-updates') fail(tag + ' ' + name + ' bridge does not point to #apply-updates')
    await page.evaluate(() => window.scrollTo(0, 0))
    await btn.click()
    await page.waitForTimeout(900)
    const targetTop = await page.locator('#apply-updates').evaluate((el) => el.getBoundingClientRect().top)
    if (Math.abs(targetTop) > 120) fail(tag + ' ' + name + ' bridge landed with Apply your updates at ' + Math.round(targetTop))
    if (!page.url().includes('#apply-updates')) fail(tag + ' ' + name + ' bridge did not set #apply-updates')
    console.log('  ' + tag + ' ' + name + ' bridge jumped to Apply your updates (top ' + Math.round(targetTop) + ')')
  }
  await page.evaluate(() => { history.replaceState(null, '', location.pathname); window.scrollTo(0, 0) })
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

  if (await page.getByTestId('intent-switch').count()) fail(tag + ' /setup should not show the update or new story switch')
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
  if (/A fresh story for|Start a fresh story|Story version/.test(settingsText)) fail(tag + ' /settings still shows the fresh story or story version clutter')
  const continuity = (await page.getByTestId('continuity-note').innerText().catch(() => '')).trim()
  if (continuity !== 'Reading helpers update right away. Story changes shape the next chapter onward, leaving past chapters as written.') fail(tag + ' continuity note was "' + continuity + '"')
  if (!(await page.getByTestId('settings-launch-kit').getByTestId('story-setup-picker').count())) fail(tag + ' /settings launch kit is missing the shared picker')
  if (!(await page.getByTestId('reader-settings').count())) fail(tag + ' /settings family settings are missing')
  const setupLabel = await page.evaluate(() => document.body.innerText)
  console.log(tag + ' /settings preview card count: ' + previewCards + ', launch kit picker present')
  await checkIntentSplit(page, tag)
  overflow = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth)
  if (overflow > 0) fail(tag + ' /settings horizontal overflow ' + overflow)

  // Redesigned settings: four scoped sections, in order.
  const scopes = await page.$$eval('[data-testid^="scope-"]', (els) => els.map((el) => el.getAttribute('data-testid') + '=' + (el.textContent || '').trim()))
  if (scopes.join('|') !== 'scope-readers=One child|scope-family=Whole family|scope-launch=All settings|scope-account=Whole account') fail(tag + ' settings scopes were ' + scopes.join('|'))
  const order = await page.evaluate(() => ['active-reader-panel', 'email-settings', 'settings-launch-kit', 'delete-section'].map((id) => {
    const el = document.querySelector('[data-testid="' + id + '"]')
    return el ? el.getBoundingClientRect().top + window.scrollY : -1
  }))
  if (!(order[0] < order[1] && order[1] < order[2] && order[2] < order[3])) fail(tag + ' settings sections out of order ' + order.join(','))
  const panel = page.getByTestId('active-reader-panel')
  if (!(await panel.getByTestId('reader-settings').count())) fail(tag + ' reader settings are outside the child panel')
  if (await panel.getByTestId('email-settings').count()) fail(tag + ' family email sits inside the child panel')
  if (!(await page.getByTestId('reader-selector').getByTestId('add-sibling-link').count())) fail(tag + ' reader selector is missing + Add another child')
  if ((await page.getByTestId('reader-selector').locator('[role="tab"]').count()) < 1) fail(tag + ' reader selector shows no child tab')

  // Add a second reader, then switch tabs: only the child panel should change.
  const familyBefore = await page.getByTestId('email-settings').innerText()
  await page.getByTestId('add-sibling-link').click()
  await page.waitForTimeout(500)
  const nick2 = page.getByTestId('nickname-input')
  await nick2.fill('Second Reader')
  for (let i = 0; i < 6; i++) {
    if (await page.getByTestId('build-site-btn').count()) { await page.getByTestId('build-site-btn').click(); break }
    await page.getByTestId('next-btn').click()
    await page.waitForTimeout(300)
  }
  await page.getByTestId('what-happens-next').waitFor({ timeout: 15000 })
  await page.goto(base + '/settings', { waitUntil: 'networkidle' })
  await page.getByTestId('settings-launch-kit').waitFor({ timeout: 15000 })
  const tabs = page.getByTestId('reader-selector').locator('[role="tab"]')
  const tabCount = await tabs.count()
  if (tabCount !== 2) fail(tag + ' expected 2 reader tabs after adding a sibling, found ' + tabCount)
  const banners = []
  for (let i = 0; i < tabCount; i++) {
    await tabs.nth(i).click()
    await page.waitForTimeout(200)
    banners.push((await page.getByTestId('active-reader-banner').innerText()).replace(/\s+/g, ' ').trim())
    const nickValue = await page.getByTestId('settings-nickname').inputValue()
    if (!banners[i].includes(nickValue)) fail(tag + ' banner "' + banners[i] + '" does not match nickname field "' + nickValue + '"')
    if ((await tabs.nth(i).getAttribute('aria-selected')) !== 'true') fail(tag + ' clicked reader tab is not selected')
  }
  if (tabCount === 2 && banners[0] === banners[1]) fail(tag + ' switching readers did not change the child panel banner')
  const familyAfter = await page.getByTestId('email-settings').innerText()
  if (familyAfter !== familyBefore) fail(tag + ' family settings changed when switching readers')
  const famTop = await page.getByTestId('scope-family').evaluate((el) => el.getBoundingClientRect().top + window.scrollY)
  const panelBottom = await panel.evaluate((el) => el.getBoundingClientRect().bottom + window.scrollY)
  if (!(panelBottom <= famTop + 1)) fail(tag + ' family section is not below the child panel')
  console.log(tag + ' readers: ' + tabCount + ' tabs, banners: ' + banners.join(' / '))
  overflow = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth)
  if (overflow > 0) fail(tag + ' /settings with two readers horizontal overflow ' + overflow)

  // Brand lockup goes home from /settings and /setup.
  for (const path of ['/settings', '/setup']) {
    await page.goto(base + path, { waitUntil: 'networkidle' })
    const brand = page.getByTestId('brand-home-link').first()
    if (!(await brand.count())) { fail(tag + ' ' + path + ' has no brand home link'); continue }
    const label = await brand.getAttribute('aria-label')
    if (label !== 'My Language Adventure home') fail(tag + ' ' + path + ' brand aria-label was ' + label)
    await brand.click()
    await page.waitForTimeout(500)
    const landed = new URL(page.url()).pathname
    if (landed !== '/') fail(tag + ' brand click from ' + path + ' landed on ' + landed)
  }
  await page.goto(base + '/', { waitUntil: 'networkidle' })
  const homeBrand = page.getByTestId('brand-home-link').first()
  if (await homeBrand.count()) {
    await homeBrand.click()
    await page.waitForTimeout(400)
    if (new URL(page.url()).pathname !== '/') fail(tag + ' landing brand did not stay on /')
  } else fail(tag + ' home page has no brand home link')
  console.log(tag + ' brand lockup returns home from /settings and /setup')

  if (errors.length) fail(tag + ' errors: ' + errors.join(' | '))
  else console.log(tag + ' errors: none')
  await context.close()
}
await browser.close()
console.log(failures ? failures + ' QA failure(s)' : 'PASS two doors, round badges, and the shared picker on /setup and /settings')
process.exit(failures ? 1 : 0)
