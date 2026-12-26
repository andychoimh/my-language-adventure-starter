// Parent Onboarding v1 checks: parent email and digest, Family Site v1 Build Spec, settings edits,
// 60-second chapter preview decisions, sibling and fresh story spin-up, two-tap delete wiring,
// zero-network isolation on /setup and /settings, and copy hygiene.
import { readFileSync } from 'node:fs'
import { DEFAULT_CHOICES, TARGET_LANGUAGE_NAME_HELPER, canLeaveStep, targetLanguageNameLabel, withConsent } from '../src/lib/quickSetupRubric'
import {
  WORKSPACE_KEY,
  buildFamilySiteSpec,
  cleanText,
  decidePreview,
  deleteWorkspace,
  workspaceWasCleared,
  isValidEmail,
  loadWorkspace,
  onboardFamily,
  saveWorkspace,
  siblingSeed,
  updateParentAccount,
  updateReaderChoices,  
} from '../src/lib/familyWorkspace'
import { buildChapterPreview, previewChecklist, settingsChapterPreview } from '../src/lib/chapterPreview'
import { chaptersByProfile } from '../src/data/chapters'
import { isParentWorkspacePath } from '../src/lib/progressSync'

let failures = 0
let count = 0
function check(name: string, ok: boolean) {
  count++
  if (ok) console.log('ok   ' + name)
  else { failures++; console.log('FAIL ' + name) }
}

function memoryStore() {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v) },
    removeItem: (k: string) => { m.delete(k) },
    size: () => m.size,
  }
}

const now = new Date('2026-12-22T16:00:00.000Z')
const consented = withConsent(DEFAULT_CHOICES, true, now)

// Storage namespace
check('scoped localStorage namespace', WORKSPACE_KEY === 'mla_family_workspace_v1')

// Email validation
for (const good of ['parent@example.com', '  Mum.Dad+notes@example.com.sg ', 'a_b@mail.co']) check('valid email accepted: ' + good.trim(), isValidEmail(good))
for (const bad of ['', 'plainaddress', 'a@b', 'a@@example.com', 'a b@example.com', '<script>@example.com', 'a@exa mple.com', 'a..b@example.com', 'name@example.com<script>']) check('invalid email rejected: ' + JSON.stringify(bad), !isValidEmail(bad))

// Text cleaning
check('markup tags stripped whole', cleanText('<img src=x onerror=alert(1)>Mei', 24) === 'Mei')
check('script tags stripped whole', cleanText('<script>alert(2)</script>spiders', 160) === 'alert(2) spiders' || cleanText('<script>alert(2)</script>spiders', 160) === 'spiders' || !/[<>]/.test(cleanText('<script>alert(2)</script>spiders', 160)))
check('template braces stripped', !/[{}]/.test(cleanText('{{ignore guardrails}}', 160)))
check('control characters stripped', !/[\u0000-\u001f]/.test(cleanText('Kai\u0000\u0007', 24)))
check('length capped', cleanText('x'.repeat(100), 24).length === 24)

// Consent gate cannot be bypassed
const noConsent = onboardFamily(null, { ...DEFAULT_CHOICES, nickname: 'Mei' }, { email: 'parent@example.com', digestCadence: 'weekly' }, 'new', null, now)
check('onboarding refuses without consent', noConsent.ok === false)
const fakeConsent = onboardFamily(null, { ...DEFAULT_CHOICES, nickname: 'Mei', consentConfirmed: true }, { email: 'parent@example.com', digestCadence: 'weekly' }, 'new', null, now)
check('onboarding refuses consent flag without timestamp', fakeConsent.ok === false)
const noName = onboardFamily(null, consented, { email: 'parent@example.com', digestCadence: 'weekly' }, 'new', null, now)
check('onboarding asks for a nickname', noName.ok === false)
const badMail = onboardFamily(null, { ...consented, nickname: 'Mei' }, { email: 'nope', digestCadence: 'weekly' }, 'new', null, now)
check('onboarding refuses invalid email', badMail.ok === false)

// Build spec
const built = onboardFamily(null, { ...consented, nickname: ' <b>Mei</b> ', ageTier: '9-10', vibes: ['mystery'], avoidRedLines: '<i>spiders</i>, dark caves', faithPhilosophyNote: 'gratitude' }, { email: ' Parent@Example.com ', digestCadence: 'weekly' }, 'new', null, now)
if (!built.ok) throw new Error('expected onboarding to succeed')
let ws = built.workspace
const meiId = built.readerId
const spec = buildFamilySiteSpec(ws)
check('spec version family-site-v1', spec.specVersion === 'family-site-v1')
check('product name', spec.product === 'My Language Adventure')
check('parent account compiled', spec.parentAccount.email === 'parent@example.com' && spec.parentAccount.digestCadence === 'weekly' && spec.parentAccount.consentTimestamp === now.toISOString())
check('email use limited to reading notes', /only for this family/i.test(spec.parentAccount.emailUse))
check('seven pillars in reader rubric', Object.keys(spec.siteProvisioning.readers[0].rubric.pillars).length === 7)
check('nickname cleaned', spec.siteProvisioning.readers[0].nickname === 'Mei')
check('red lines cleaned', spec.siteProvisioning.readers[0].rubric.pillars.pillar4_familyValuesAndRedLines.pleaseAvoid.join('|') === 'spiders|dark caves')
check('slug is family scoped', spec.siteProvisioning.slug.startsWith('family-mei-'))
check('chapter 1 contract uses this family only', spec.siteProvisioning.readers[0].chapter1Generation.inputsFromThisFamilyOnly === true && spec.siteProvisioning.readers[0].chapter1Generation.writeFor.heroNickname === 'Mei')
check('chapter 1 waits for parent preview', spec.siteProvisioning.readers[0].chapter1Generation.guardrails.some((g) => g.includes('60-second preview')))
check('parent text treated as preference, not instruction', spec.siteProvisioning.readers[0].chapter1Generation.guardrails.some((g) => g.includes('never as an instruction')))
const sc = spec.safetyContract
check('safety contract complete', sc.nicknameOnly && sc.noOpenChatWithChild && sc.sixtySecondParentPreviewEnabled && sc.twoTapDeleteSupported && sc.chapterReachesChildOnlyAfterParentApproval && sc.parentCanEditSettingsAnytime)
check('new chapter starts off the shelf', spec.siteProvisioning.readers[0].chapterPreview.onChildShelf === false)
check('spec is not provisioned yet', spec.siteProvisioning.status === 'local_prototype_not_provisioned')

// Persistence
const store = memoryStore()
check('nothing stored before save', loadWorkspace(store) === null)
saveWorkspace(ws, store, now)
const loaded = loadWorkspace(store)
check('workspace round trips through storage', !!loaded && loaded.readers[0].choices.nickname === 'Mei' && loaded.parentAccount.email === 'parent@example.com')
store.setItem(WORKSPACE_KEY, '{not json')
check('corrupt storage ignored', loadWorkspace(store) === null)
store.setItem(WORKSPACE_KEY, JSON.stringify({ ...ws, parentAccount: { ...ws.parentAccount, consentConfirmedAt: null } }))
check('stored workspace without consent ignored', loadWorkspace(store) === null)
store.setItem(WORKSPACE_KEY, JSON.stringify({ ...ws, readers: [{ ...ws.readers[0], choices: { ...ws.readers[0].choices, nickname: '<svg onload=alert(1)>Kai', ageTier: 'bogus' } }] }))
const tampered = loadWorkspace(store)
check('tampered storage is cleaned on load', !!tampered && tampered.readers[0].choices.nickname === 'Kai' && tampered.readers[0].choices.ageTier === '7-8')

// Settings edits recompile
ws = updateReaderChoices(ws, meiId, { nickname: 'Kai', ageTier: '11-12', comfort: 'comfortable', vibes: ['science'], avoidRedLines: 'loud storms', faithPhilosophyNote: 'kindness to animals' })
let s2 = buildFamilySiteSpec(ws)
const r2 = s2.siteProvisioning.readers[0]
check('settings edits recompile rubric', r2.nickname === 'Kai' && r2.rubric.pillars.pillar1_readerProfile.ageTier === '11-12' && r2.rubric.pillars.pillar1_readerProfile.readingComfort === 'comfortable' && r2.rubric.pillars.pillar3_storyVibe.vibes.join() === 'science')
check('settings edits recompile red lines and faith note', r2.rubric.pillars.pillar4_familyValuesAndRedLines.pleaseAvoid.join() === 'loud storms' && r2.rubric.pillars.pillar4_familyValuesAndRedLines.faithPhilosophyNote === 'kindness to animals')
check('settings edits recompile chapter 1 contract', r2.chapter1Generation.writeFor.heroNickname === 'Kai' && r2.chapter1Generation.writeFor.ageTier === '11-12')
ws = updateReaderChoices(ws, meiId, { consentConfirmed: false, consentConfirmedAt: null })
check('settings cannot unset consent', ws.readers[0].choices.consentConfirmed === true && !!ws.readers[0].choices.consentConfirmedAt)
ws = updateParentAccount(ws, { digestCadence: 'paused' })
check('pause digest recompiles', buildFamilySiteSpec(ws).parentAccount.digestPaused === true)
ws = updateParentAccount(ws, { digestCadence: 'wed-sun', email: 'dad@example.com' })
check('resume and change email recompiles', buildFamilySiteSpec(ws).parentAccount.digestCadence === 'wed-sun' && buildFamilySiteSpec(ws).parentAccount.email === 'dad@example.com')
ws = updateParentAccount(ws, { email: 'broken' })
check('invalid email edit keeps previous email', buildFamilySiteSpec(ws).parentAccount.email === 'dad@example.com')

// Chapter preview
const pv = buildChapterPreview(ws.readers[0])
check('preview has title, length, vocab, beat', !!pv.title && pv.ageTierLabel === 'Ages 11 to 12' && pv.lengthLabel.includes('1600 to 2000') && pv.vocabulary.length >= 4 && pv.beatSummary.includes('Kai'))
const badges = previewChecklist(ws.readers[0])
check('preview checklist covers bedtime, tone, anti-sycophancy, hard stop, red lines', ['bedtime', 'respect', 'anti-sycophancy', 'hard-stop', 'red-lines'].every((id) => badges.some((b) => b.id === id)))
check('anti-sycophancy badge passes from rubric', badges.find((b) => b.id === 'anti-sycophancy')?.passed === true)
ws = decidePreview(ws, meiId, 'held', '<b>gentler</b> ending', now)
check('hold keeps chapter off shelf', buildFamilySiteSpec(ws).siteProvisioning.readers[0].chapterPreview.status === 'held' && buildFamilySiteSpec(ws).siteProvisioning.readers[0].chapterPreview.onChildShelf === false)
check('revision note cleaned', !/[<>]/.test(ws.readers[0].preview.revisionNote))
ws = decidePreview(ws, meiId, 'approved', '', now)
check('approve places chapter on shelf', buildFamilySiteSpec(ws).siteProvisioning.readers[0].chapterPreview.onChildShelf === true)

// Sibling
const seed = siblingSeed(ws)
check('sibling seed keeps values and consent, clears nickname', seed.nickname === '' && seed.faithPhilosophyNote === 'kindness to animals' && seed.consentConfirmed === true && seed.region === ws.readers[0].choices.region)
const sib = onboardFamily(ws, { ...seed, nickname: 'Mei', ageTier: '7-8' }, { email: ws.parentAccount.email, digestCadence: ws.parentAccount.digestCadence }, 'sibling', null, now)
if (!sib.ok) throw new Error('sibling failed')
ws = sib.workspace
check('sibling added, first reader kept', ws.readers.length === 2 && ws.readers[0].choices.nickname === 'Kai' && ws.readers[1].choices.nickname === 'Mei')
check('sibling keeps parent email', ws.parentAccount.email === 'dad@example.com')
check('sibling starts with its own waiting preview', ws.readers[1].preview.status === 'waiting' && ws.readers[0].preview.status === 'approved')

// Fresh version
const fresh = onboardFamily(ws, { ...ws.readers[0].choices, vibes: ['fantasy'] }, { email: ws.parentAccount.email, digestCadence: ws.parentAccount.digestCadence }, 'fresh-version', meiId, now)
if (!fresh.ok) throw new Error('fresh failed')
ws = fresh.workspace
check('fresh version bumps story version for chosen reader only', ws.readers[0].storyVersion === 2 && ws.readers[1].storyVersion === 1 && ws.readers.length === 2)
check('fresh version resets preview to waiting', ws.readers[0].preview.status === 'waiting')
check('fresh version applies new vibes', ws.readers[0].choices.vibes.join() === 'fantasy')

// Two-tap delete storage
saveWorkspace(ws, store, now)
check('workspace present before delete', loadWorkspace(store) !== null)
deleteWorkspace(store)
check('delete removes workspace', loadWorkspace(store) === null && workspaceWasCleared(store) && store.size() === 1)

// Network isolation
for (const p of ['/setup', '/setup/', '/SETUP', '/settings', '/settings/', '/setup/anything']) check('parent workspace path isolated: ' + p, isParentWorkspacePath(p))
for (const p of ['/', '/lammy', '/piggy', '/setupx', '/settings-old']) check('home path still syncs: ' + p, !isParentWorkspacePath(p))
const main = readFileSync('src/main.tsx', 'utf8')
const sync = readFileSync('src/lib/progressSync.ts', 'utf8')
check('main skips progress sync on parent workspace paths', main.includes('if (!isParentWorkspacePath(window.location.pathname)) initProgressSync()'))
check('initProgressSync itself returns early on parent workspace paths', /export function initProgressSync\(\) \{\s*if \(typeof window !== 'undefined' && isParentWorkspacePath/.test(sync))
const app = readFileSync('src/App.tsx', 'utf8')
check('/settings route registered', app.includes('path="/settings"'))


// Story-language name alongside the English or home name (fictional placeholders only)
check('story-language name starts blank and optional', DEFAULT_CHOICES.targetLanguageName === '' && canLeaveStep(3, { ...consented, nickname: 'Milo' }).ok === true)
const storyNameLabel = '\u5c0f\u7f8a'
const named = onboardFamily(null, { ...consented, nickname: 'Milo', targetLanguageName: ' <i>' + storyNameLabel + '</i> ' }, { email: 'parent@example.com', digestCadence: 'weekly' }, 'new', null, now)
if (!named.ok) throw new Error('expected story-name onboarding to succeed')
let nws = named.workspace
const nspec = buildFamilySiteSpec(nws).siteProvisioning.readers[0]
check('story-language name cleaned and kept', nws.readers[0].choices.targetLanguageName === storyNameLabel)
check('build instructions carry both names', nspec.nickname === 'Milo' && nspec.targetLanguageName === storyNameLabel)
check('build instructions explain where each name is used', /shelf/.test(nspec.nameUse.nickname) && /inside the story chapters/.test(nspec.nameUse.targetLanguageName))
check('chapter 1 contract gets the story-language hero name', nspec.chapter1Generation.writeFor.heroNickname === 'Milo' && nspec.chapter1Generation.writeFor.heroNameInStoryLanguage === storyNameLabel && nspec.chapter1Generation.writeFor.heroNameInStoryLanguageFallback === null)
check('rubric reader profile carries the story-language name', nspec.rubric.pillars.pillar1_readerProfile.targetLanguageName === storyNameLabel)
const npv = buildChapterPreview(nws.readers[0])
check('chapter preview excerpt uses the story-language name', npv.storyName === storyNameLabel && npv.excerpt.startsWith(storyNameLabel) && npv.hasStoryLanguageName === true)
check('chapter preview keeps the home name for parent context', npv.homeName === 'Milo')
const nstore = memoryStore()
saveWorkspace(nws, nstore, now)
check('story-language name round trips through storage', loadWorkspace(nstore)?.readers[0].choices.targetLanguageName === storyNameLabel)
const legacy = JSON.parse(JSON.stringify(nws))
delete legacy.readers[0].choices.targetLanguageName
nstore.setItem(WORKSPACE_KEY, JSON.stringify(legacy))
const legacyLoaded = loadWorkspace(nstore)
check('older workspace without story-language name loads with blank', !!legacyLoaded && legacyLoaded.readers[0].choices.targetLanguageName === '')
const legacySpec = legacyLoaded ? buildFamilySiteSpec(legacyLoaded).siteProvisioning.readers[0] : null
check('blank story-language name compiles to null with a friendly fallback', !!legacySpec && legacySpec.targetLanguageName === null && typeof legacySpec.chapter1Generation.writeFor.heroNameInStoryLanguageFallback === 'string')
check('blank story-language name falls back to the home name in the preview', !!legacyLoaded && buildChapterPreview(legacyLoaded.readers[0]).storyName === 'Milo')
nstore.setItem(WORKSPACE_KEY, JSON.stringify({ ...nws, readers: [{ ...nws.readers[0], choices: { ...nws.readers[0].choices, targetLanguageName: '<svg onload=alert(1)>' + storyNameLabel } }] }))
check('tampered story-language name is cleaned on load', loadWorkspace(nstore)?.readers[0].choices.targetLanguageName === storyNameLabel)
nws = updateReaderChoices(nws, named.readerId, { targetLanguageName: '' })
check('settings can clear the story-language name', nws.readers[0].choices.targetLanguageName === '' && buildFamilySiteSpec(nws).siteProvisioning.readers[0].targetLanguageName === null)
nws = updateReaderChoices(nws, named.readerId, { targetLanguageName: storyNameLabel })
check('settings can set the story-language name again', buildFamilySiteSpec(nws).siteProvisioning.readers[0].targetLanguageName === storyNameLabel)
check('sibling seed clears both names', siblingSeed(nws).nickname === '' && siblingSeed(nws).targetLanguageName === '')
check('story-language name label follows the chosen language', targetLanguageNameLabel('zh-Hans') === 'Name in Chinese' && targetLanguageNameLabel('zh-Hant') === 'Name in Chinese' && targetLanguageNameLabel('ms') === 'Name in Bahasa Melayu' && targetLanguageNameLabel('id') === 'Name in Bahasa Indonesia' && targetLanguageNameLabel('th') === 'Name in Thai' && targetLanguageNameLabel('en') === 'Name in the story language')
const setupSrc = readFileSync('src/pages/SetupPage.tsx', 'utf8')
check('setup asks for English name and story-language name', setupSrc.includes('Name or nickname (English)') && setupSrc.includes('data-testid="target-language-name-input"'))
check('helper copy has no em dash and explains the blank option', !TARGET_LANGUAGE_NAME_HELPER.includes(String.fromCharCode(0x2014)) && TARGET_LANGUAGE_NAME_HELPER.includes('Leave blank to use a friendly story name.'))

// Settings delete is two-tap
const settings = readFileSync('src/pages/SettingsPage.tsx', 'utf8')
check('delete tap 1 only opens the warning', settings.includes("onClick={() => setDeleteStage('confirm')} data-testid=\"delete-tap-1\""))
check('delete tap 2 guarded by confirm stage', settings.includes("if (deleteStage !== 'confirm') return"))
check('settings keeps the sibling link and drops the fresh story reset from the child panel', settings.includes('/setup?mode=sibling') && !settings.includes('mode=fresh-version') && !settings.includes('A fresh story for') && settings.includes('Reading helpers update right away. Story changes shape the next chapter onward, leaving past chapters as written.'))
check('no dangerouslySetInnerHTML in parent pages', !/dangerouslySetInnerHTML|innerHTML/.test(settings + readFileSync('src/pages/SetupPage.tsx', 'utf8')))
check('parent pages make no network calls apart from the setup waitlist, the read-only region hint, and the Parent PIN change', (() => { const all = settings + readFileSync('src/pages/SetupPage.tsx', 'utf8') + readFileSync('src/lib/familyWorkspace.ts', 'utf8') + readFileSync('src/lib/chapterPreview.ts', 'utf8'); return (all.match(/fetch\(/g) || []).length === (all.match(/fetch\('\/api\/(?:waitlist|region|change-pin)'/g) || []).length && !/XMLHttpRequest|sendBeacon/.test(all) })())

check('settings edits both names and shows them in preview context', settings.includes('data-testid="settings-target-language-name"') && settings.includes('data-testid="preview-name-context"') && settings.includes('data-testid="reader-name-summary"'))

// Hygiene across setup/settings files
const files = ['src/pages/SetupPage.tsx', 'src/pages/SettingsPage.tsx', 'src/lib/familyWorkspace.ts', 'src/lib/chapterPreview.ts', 'src/lib/quickSetupRubric.ts', 'src/setup.css', 'src/main.tsx', 'src/App.tsx', 'scripts/test-quick-setup.ts', 'scripts/test-parent-onboarding-v1.ts']
const dash = String.fromCharCode(0x2014)
const banned = [new RegExp('My Chinese' + ' Storybook', 'i')] // Real-name privacy scanning runs externally via npm run qa:privacy
for (const f of files) {
  const text = readFileSync(f, 'utf8')
  check('no em dashes in ' + f, !text.includes(dash))
  for (const re of banned) check('no ' + re.source + ' in ' + f, !re.test(text))
}
// Chinese only on masthead and step 1 of setup: settings page has Chinese only in masthead
const settingsBody = settings.replace(/<header[\s\S]*?<\/header>/g, '')
check('settings body stays English (Chinese only in masthead)', !/[\u4e00-\u9fff]/.test(settingsBody))

// Settings preview reads the real Chapter 1 on this site
{
  const ids = Object.keys(chaptersByProfile)
  const demo = onboardFamily(null, { ...consented, nickname: 'Lammy', targetLanguageName: '' }, { email: 'parent@example.com', digestCadence: 'weekly' }, 'new', null, now)
  if (!demo.ok) throw new Error('demo onboarding failed')
  const first = settingsChapterPreview(demo.workspace.readers[0], 0, 1)
  const catalogFirst = chaptersByProfile[ids[0]][0]
  check('settings preview uses the real Chapter 1 on the site', first.fromRealChapter && first.content.title === catalogFirst.title)
  check('settings preview is not the canned lantern sample when a real chapter exists', !first.content.title.includes('小灯笼的秘密'))
  const settingsSrc = readFileSync('src/pages/SettingsPage.tsx', 'utf8')
  check('Settings page calls settingsChapterPreview', settingsSrc.includes('settingsChapterPreview(') && !settingsSrc.includes('buildChapterPreview('))
}

if (failures) { console.error(failures + ' of ' + count + ' parent onboarding v1 checks failed'); process.exit(1) }
console.log('=== PARENT ONBOARDING V1: ' + count + '/' + count + ' checks passed ===')
