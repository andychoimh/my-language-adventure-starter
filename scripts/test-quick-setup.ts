// Parent Quick Setup prototype checks: 7-pillar rubric compiler, consent gate, and copy hygiene.
import { readFileSync } from 'node:fs'
import {
  DEFAULT_CHOICES,
  REGIONS,
  canLeaveStep,
  compileRubric,
  compileRubricIfConsented,
  withConsent,
  withRegion,
  type SetupChoices,
} from '../src/lib/quickSetupRubric'

let failures = 0
function check(name: string, ok: boolean) {
  if (ok) console.log('ok   ' + name)
  else { failures++; console.log('FAIL ' + name) }
}

const fixedNow = new Date('2026-12-22T13:40:00.000Z')

// Defaults
check('default region is Singapore fallback', DEFAULT_CHOICES.region === 'SG')
check('default language is Simplified Chinese', DEFAULT_CHOICES.language === 'zh-Hans')
check('consent starts unticked', DEFAULT_CHOICES.consentConfirmed === false && DEFAULT_CHOICES.consentConfirmedAt === null)
check('five launch regions', REGIONS.map((r) => r.id).join(',') === 'SG,HK,MY,ID,TH')

// Consent gate
check('step 1 blocked without consent', canLeaveStep(1, DEFAULT_CHOICES).ok === false)
const consented = withConsent(DEFAULT_CHOICES, true, fixedNow)
check('step 1 opens once consent is ticked', canLeaveStep(1, consented).ok === true)
check('consent timestamp recorded', consented.consentConfirmedAt === '2026-12-22T13:40:00.000Z')
const unticked = withConsent(consented, false)
check('unticking consent closes the gate again', canLeaveStep(1, unticked).ok === false && unticked.consentConfirmedAt === null)
check('no rubric handed on without consent', compileRubricIfConsented(DEFAULT_CHOICES) === null)
check('rubric handed on with consent', compileRubricIfConsented(consented) !== null)
check('confirmed flag without timestamp still blocks', canLeaveStep(1, { ...DEFAULT_CHOICES, consentConfirmed: true }).ok === false)

// Nickname gate
check('step 3 asks for a nickname', canLeaveStep(3, { ...consented, nickname: '   ' }).ok === false)
check('step 3 passes with a nickname', canLeaveStep(3, { ...consented, nickname: 'Kai' }).ok === true)

// Region and language
const hk = withRegion(consented, 'HK')
check('switching to HK moves to Traditional Chinese', hk.language === 'zh-Hant')
const thFromEn = withRegion({ ...consented, language: 'en' }, 'TH')
check('English carries across regions that offer it', thFromEn.language === 'en')
const idFromHant = withRegion(hk, 'ID')
check('unsupported language falls back to region default', idFromHant.language === 'id')

// Compiled rubric shape
const sample: SetupChoices = {
  ...consented,
  nickname: '  Mei ',
  ageTier: '9-10',
  vibes: ['mystery', 'fantasy'],
  lovesText: 'puzzle games',
  avoidRedLines: 'spiders, getting lost in the dark',
  faithPhilosophyNote: 'gratitude before meals',
}
const r = compileRubric(sample)
const pillars = Object.keys(r.pillars)
check('seven pillars compiled', pillars.length === 7)
check('pillar order 1 to 7', pillars.every((k, i) => k.startsWith('pillar' + (i + 1) + '_')))
check('consent block present', r.parentConsent.confirmed === true && r.parentConsent.confirmedAt === fixedNow.toISOString() && r.parentConsent.facilitatorRole === 'parent_or_guardian')
check('privacy boundary present', r.privacyBoundary.nicknameOnly === true && r.privacyBoundary.noSensitiveChildData === true && r.privacyBoundary.noModelTraining === true)
check('nickname trimmed', r.pillars.pillar1_readerProfile.nickname === 'Mei')
check('age tier compiled', r.pillars.pillar1_readerProfile.ageTier === '9-10')
check('region compiled', r.pillars.pillar2_regionalGrounding.region === 'SG' && r.pillars.pillar2_regionalGrounding.curriculum.includes('PSLE'))
check('vibes compiled', r.pillars.pillar3_storyVibe.vibeLabels.join('|') === 'Mystery & Clues|Gentle Fantasy & Creatures')
check('borrow vibe never copy', r.pillars.pillar3_storyVibe.borrowTheVibeNeverCopyCharacters === true)
check('red lines split', r.pillars.pillar4_familyValuesAndRedLines.pleaseAvoid.join('|') === 'spiders|getting lost in the dark')
check('parent preview before child reads', r.pillars.pillar4_familyValuesAndRedLines.parentPreviewBeforeChildReads === true)
check('pillar 5 honest consequences', r.pillars.pillar5_protagonistGrowthAndTrustedAdults.choicesHaveHonestAgeSafeConsequences === true && r.pillars.pillar5_protagonistGrowthAndTrustedAdults.childSteersTheStory === true)
check('pillar 6 anti-sycophancy', r.pillars.pillar6_kindlyPushbackAndAntiSycophancy.companionsMayKindlyDisagree === true && r.pillars.pillar6_kindlyPushbackAndAntiSycophancy.noAutomaticPraise === true)
const p7 = r.pillars.pillar7_hardStopAndRealWorldSpark
check('pillar 7 hard stop, no streaks, loot boxes, or infinite scroll', p7.hardChapterStop && !p7.streaks && !p7.lootBoxes && !p7.infiniteScroll && p7.dinnerTableSpark)
check('no open-ended chat with child', r.aiGuardrails.noOpenEndedChatWithChild === true && r.aiGuardrails.parentIsFacilitator === true)
const json = JSON.stringify(r)
check('rubric JSON has no birthdate, school, or photo fields', !/birth|schoolName|photo|location/i.test(json))
const unconfirmed = compileRubric(DEFAULT_CHOICES)
check('compiled consent reflects unticked state', unconfirmed.parentConsent.confirmed === false && unconfirmed.parentConsent.confirmedAt === null)
const en = compileRubric({ ...consented, nickname: 'Kai', language: 'en' })
check('non-Chinese track drops pinyin and character targets', en.pillars.pillar1_readerProfile.support.tapToRevealPronunciation === false && en.pillars.pillar1_readerProfile.targetHanChars === null)

// Wiring and hygiene
const app = readFileSync('src/App.tsx', 'utf8')
const home = readFileSync('src/pages/HomePage.tsx', 'utf8')
const page = readFileSync('src/pages/SetupPage.tsx', 'utf8')
const css = readFileSync('src/setup.css', 'utf8')
const lib = readFileSync('src/lib/quickSetupRubric.ts', 'utf8')
check('/setup route registered', app.includes('path="/setup"'))
check('landing page offers parent setup link inside the Note for Parents', home.includes('parent-note-links') && home.includes('to="/setup"'))
check('setup rubric library sends nothing', !/fetch\(|XMLHttpRequest|sendBeacon/.test(lib))
check('setup page only calls the waitlist endpoint and the read-only region hint', (page.match(/fetch\(/g) || []).length === (page.match(/fetch\('\/api\/waitlist'/g) || []).length + (page.match(/fetch\('\/api\/region'/g) || []).length && !/XMLHttpRequest|sendBeacon/.test(page))
check('prototype note present', page.includes('Your choices stay in this browser only. The one exception is the waitlist, which sends only your email if you choose to join.'))
check('consent checkbox present', page.includes('data-testid="consent-checkbox"'))
check('generic nickname placeholder', page.includes('e.g., Milo'))
check('uses the Two Worlds emblem', page.includes('/brand/emblem.webp'))

const dash = String.fromCharCode(0x2014)
for (const [name, text] of [['SetupPage', page], ['setup.css', css], ['quickSetupRubric', lib], ['test file', readFileSync('scripts/test-quick-setup.ts', 'utf8')]] as const) {
  check('no em dashes in ' + name, !text.includes(dash))
}
const banned = ['My Chinese' + ' Storybook'] // Real-name privacy scanning runs externally via npm run qa:privacy
for (const word of banned) {
  const re = new RegExp('\\b' + word.replace('*', '\\*') + '\\b')
  check('setup files avoid "' + word + '"', !re.test(page) && !re.test(lib) && !re.test(css))
}

if (failures) { console.error(failures + ' quick setup checks failed'); process.exit(1) }
console.log('All quick setup checks passed')
