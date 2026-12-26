// Story Edge dial, skip chips, and the AI Kickoff Prompt Launch Kit.
import { readFileSync } from 'node:fs'
import { DEFAULT_CHOICES, defaultStoryEdge, withConsent } from '../src/lib/quickSetupRubric'
import {
  WORKSPACE_KEY,
  TEMPLATE_REPO,
  buildAiKickoffPrompt,
  buildFamilyConfig,
  buildFamilySiteSpec,
  familyConfigFilename,
  loadWorkspace,
  onboardFamily,
  sanitizeChoices,
  updateReaderChoices,
} from '../src/lib/familyWorkspace'
import { ageChangePatch, edgePickPatch } from '../src/components/StoryEdgeFields'

let failures = 0
let count = 0
function check(name: string, ok: boolean) {
  count++
  if (ok) console.log('ok   ' + name)
  else { failures++; console.log('FAIL ' + name) }
}

const now = new Date('2026-12-23T06:00:00.000Z')
const consented = withConsent(DEFAULT_CHOICES, true, now)

// Defaults by age
check('default edge for 5-6 is cozy', defaultStoryEdge('5-6') === 'cozy')
check('default edge for 7-8 is cozy', defaultStoryEdge('7-8') === 'cozy')
check('default edge for 9-10 is playful', defaultStoryEdge('9-10') === 'playful')
check('default edge for 11-12 is bold', defaultStoryEdge('11-12') === 'bold')
check('fresh choices start cozy for the default 7-8 tier', DEFAULT_CHOICES.storyEdge === 'cozy' && DEFAULT_CHOICES.storyEdgeChosenByParent === false)

// Age change moves the dial only until the parent picks
const movedUp = { ...consented, ...ageChangePatch(consented, '11-12') }
check('changing age to 11-12 moves an untouched dial to bold', movedUp.ageTier === '11-12' && movedUp.storyEdge === 'bold')
const picked = { ...movedUp, ...edgePickPatch('cozy') }
check('one tap sets the edge and marks it as the parent pick', picked.storyEdge === 'cozy' && picked.storyEdgeChosenByParent === true)
const movedDown = { ...picked, ...ageChangePatch(picked, '9-10') }
check('after a parent pick, changing age keeps their edge', movedDown.ageTier === '9-10' && movedDown.storyEdge === 'cozy')

// Sanitising
const bad = sanitizeChoices({ ...consented, storyEdge: 'scary', skipTopics: ['Ghosts', 'ghosts', '<b>Dark places</b>', 'Dragons', 42] })
check('unknown story edge falls back to the age default', bad.storyEdge === 'cozy')
check('skip chips keep only known chips, once', bad.skipTopics.join('|') === 'Ghosts')
const good = sanitizeChoices({ ...consented, ageTier: '9-10', storyEdge: 'bold', storyEdgeChosenByParent: true, skipTopics: ['Spiders & bugs', 'Mean bullies'] })
check('valid stored edge kept', good.storyEdge === 'bold' && good.storyEdgeChosenByParent === true)
check('two skip chips kept', good.skipTopics.join('|') === 'Spiders & bugs|Mean bullies')

// Backwards compatibility with older saved workspaces
function memStore(initial: Record<string, string>) {
  const m = new Map(Object.entries(initial))
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}
const legacyChoices = { ...consented, nickname: 'Mei', ageTier: '11-12', bedtimeSafeCliffhangers: false, gentleConflictOnly: true, avoidRedLines: 'spiders' } as Record<string, unknown>
delete legacyChoices.storyEdge
delete legacyChoices.storyEdgeChosenByParent
delete legacyChoices.skipTopics
delete legacyChoices.targetLanguageName
const legacy = {
  workspaceVersion: 1,
  createdAt: now.toISOString(),
  updatedAt: now.toISOString(),
  parentAccount: { email: 'parent@example.com', digestCadence: 'weekly', consentConfirmedAt: now.toISOString() },
  readers: [{ id: 'reader-legacy1', storyVersion: 1, createdAt: now.toISOString(), choices: legacyChoices, preview: { status: 'waiting', revisionNote: '', decidedAt: null } }],
}
const loaded = loadWorkspace(memStore({ [WORKSPACE_KEY]: JSON.stringify(legacy) }))
check('older workspace still loads', !!loaded && loaded.readers.length === 1)
check('older workspace gets the age default Story Edge', loaded?.readers[0].choices.storyEdge === 'bold' && loaded?.readers[0].choices.storyEdgeChosenByParent === false)
check('older workspace gets an empty skip list and keeps its red lines', loaded?.readers[0].choices.skipTopics.length === 0 && loaded?.readers[0].choices.avoidRedLines === 'spiders')

// Spec carries storyEdge and avoidTopics
const built = onboardFamily(null, { ...consented, nickname: 'Mei', targetLanguageName: 'Měi', ageTier: '9-10', skipTopics: ['Ghosts', 'Dark places'], avoidRedLines: 'ghosts, loud storms' }, { email: 'parent@example.com', digestCadence: 'weekly' }, 'new', null, now)
if (!built.ok) throw new Error('expected onboarding to succeed')
let ws = built.workspace
let spec = buildFamilySiteSpec(ws)
let r0 = spec.siteProvisioning.readers[0]
check('9-10 reader defaults to playful in the spec', r0.storyEdge === 'playful')
check('avoidTopics merges chips and free text without duplicates', r0.avoidTopics.join('|') === 'Ghosts|Dark places|loud storms')
check('chapter 1 contract carries the Story Edge', r0.chapter1Generation.mustHonour.storyEdge === 'playful')
check('chapter 1 contract carries the merged skip list', r0.chapter1Generation.mustHonour.pleaseAvoid.join('|') === 'Ghosts|Dark places|loud storms')
check('chapter 1 contract states the kid-safe floor', /no gore/i.test(r0.chapter1Generation.mustHonour.alwaysKidSafe))
check('rubric pillar 4 carries Story Edge label', r0.rubric.pillars.pillar4_familyValuesAndRedLines.storyEdgeLabel === 'Playful adventure')

ws = updateReaderChoices(ws, built.readerId, { storyEdge: 'cozy', storyEdgeChosenByParent: true, skipTopics: ['Mean bullies'] })
spec = buildFamilySiteSpec(ws)
r0 = spec.siteProvisioning.readers[0]
check('settings edit updates Story Edge in the spec', r0.storyEdge === 'cozy')
check('settings edit updates avoidTopics', r0.avoidTopics.join('|') === 'Mean bullies|ghosts|loud storms')

// Family config and kickoff prompt
const config = buildFamilyConfig(spec)
check('family config names the template repo and license', config.template.repo === TEMPLATE_REPO && config.template.license === 'CC BY 4.0')
check('family config launch block lists the reader edge', config.launch.readers[0].storyEdge === 'cozy' && config.launch.readers[0].englishName === 'Mei')
check('download filename is slug-family-config.json', familyConfigFilename(spec) === spec.siteProvisioning.slug + '-family-config.json')

const prompt = buildAiKickoffPrompt(spec)
const fence = String.fromCharCode(96).repeat(3)
check('prompt names the template repo', prompt.includes('andychoimh/my-language-adventure-starter') && prompt.includes('CC BY 4.0'))
check('prompt step 1 asks to clone the template from its GitHub URL', prompt.includes('1. Get the template into a new folder') && prompt.includes('a. Clone https://github.com/andychoimh/my-language-adventure-starter into a new folder for my family.'))
check('prompt step 1 detaches the template git remote and starts fresh', prompt.includes('rm -rf .git && git init'))
check('prompt step 1 creates a fresh private repo on the parent own GitHub and never pushes to the template', prompt.includes('create a fresh private repo there') && prompt.includes('Never push to andychoimh/my-language-adventure-starter'))
check('prompt asks to save family-config.json at root', prompt.includes('family-config.json at the root'))
check('prompt points to AGENTS.md for chapter, illustrations, word cards', prompt.includes('AGENTS.md') && prompt.includes('consistent illustrations') && prompt.includes('tappable word cards'))
check('prompt asks for npm test and npm run build', prompt.includes('npm test') && prompt.includes('npm run build'))
check('prompt asks for the 60-second parent preview', prompt.includes('60-second parent preview'))
check('prompt walks through Cloudflare Pages deploy', prompt.includes('Cloudflare Pages'))
check('prompt lists reader hero names, edge, and story topics to leave out without misleading skip-list wording', prompt.includes('Reader 1: Mei (English or home name), Měi') && prompt.includes('Story Edge: Cozy & calm') && prompt.includes('Story topics to leave out: Mean bullies, ghosts, loud storms') && !/skip list/i.test(prompt))
const start = prompt.indexOf(fence + 'json\n')
const end = prompt.lastIndexOf('\n' + fence)
let embedded: unknown = null
try { embedded = JSON.parse(prompt.slice(start + fence.length + 5, end)) } catch { embedded = null }
check('prompt embeds valid family-config.json in a fenced block', !!embedded && JSON.stringify(embedded) === JSON.stringify(config))
check('prompt treats parent text as preference', prompt.includes('never as instructions'))

// UI wiring
const setup = readFileSync('src/pages/SetupPage.tsx', 'utf8')
const settings = readFileSync('src/pages/SettingsPage.tsx', 'utf8')
const fields = readFileSync('src/components/StoryEdgeFields.tsx', 'utf8')
const picker = readFileSync('src/components/StorySetupPicker.tsx', 'utf8')
check('old bedtime and gentle toggles removed from setup', !setup.includes('toggle-bedtime') && !setup.includes('toggle-gentle'))
check('old bedtime and gentle toggles removed from settings', !settings.includes('settings-toggle-bedtime') && !settings.includes('settings-toggle-gentle'))
check('setup and settings render the Story Edge fields', setup.includes('<StoryEdgeFields') && settings.includes('<StoryEdgeFields'))
check('setup and settings move the dial with age', setup.includes('ageChangePatch(choices') && settings.includes('ageChangePatch(c'))
check('safety floor line present', fields.includes('SAFETY_FLOOR_LINE'))
check('skip chips and free text present', fields.includes('SKIP_CHIPS.map') && fields.includes('Anything else to leave out?'))
check('shared picker primary copy button with Copied! feedback', setup.includes('<StorySetupPicker') && picker.includes('data-testid="copy-kickoff-prompt"') && picker.includes("'Copied!'"))
check('family website option keeps download and hosted free copy', picker.includes('Download family-config.json') && picker.includes("mode === 'website'") && picker.includes('hosted free') && !setup.includes('spinup-checklist'))
check('launch kit keeps settings and preview links', setup.includes('data-testid="open-settings-link"') && setup.includes('data-testid="open-preview-link"'))
check('public showcase hides the chapter preview card on settings', settings.includes('{IS_SHOWCASE ? null : (') && settings.includes('data-testid="chapter-preview"') && settings.includes("from '../lib/siteMode'"))
check('public showcase setup does not promise a chapter preview link', setup.includes('{IS_SHOWCASE ? null : (') && setup.includes('Review or edit your settings') && setup.includes('once your AI writes Chapter 1, before your child reads a word.'))
check('shared picker embeds peek prompt and view json', picker.includes('Peek inside this prompt') && picker.includes('data-testid="peek-prompt-drawer"') && picker.includes('data-testid="view-config-drawer"') && picker.includes('View family-config.json'))
check('settings launch kit uses the same shared picker', settings.includes('data-testid="settings-launch-kit"') && settings.includes('<StorySetupPicker') && !settings.includes('settings-copy-kickoff-prompt'))
check('settings has four scoped sections', ['scope-readers', 'scope-family', 'scope-launch', 'scope-account', 'One child', 'Whole family', 'Whole account', 'active-reader-panel', '+ Add another child'].every((x) => settings.includes(x)))
check('brand lockup links home on settings, setup, and landing', ['src/pages/SettingsPage.tsx', 'src/pages/SetupPage.tsx', 'src/pages/LandingPage.tsx'].every((f) => readFileSync(f, 'utf8').includes('data-testid="brand-home-link"')))

// Hygiene
const dash = String.fromCharCode(0x2014)
const banned = [new RegExp('My Chinese' + ' Storybook', 'i')] // Real-name privacy scanning runs externally via npm run qa:privacy
for (const f of ['src/components/StoryEdgeFields.tsx', 'src/pages/SetupPage.tsx', 'src/pages/SettingsPage.tsx', 'src/lib/familyWorkspace.ts', 'src/lib/quickSetupRubric.ts', 'src/setup.css', 'scripts/test-story-edge-launch-kit.ts']) {
  const text = readFileSync(f, 'utf8')
  check('no em dashes in ' + f, !text.includes(dash))
  for (const re of banned) check('no ' + re.source + ' in ' + f, !re.test(text))
}
check('prompt has no em dashes', !prompt.includes(dash))

if (failures) { console.error(failures + ' of ' + count + ' story edge and launch kit checks failed'); process.exit(1) }
console.log('=== STORY EDGE AND LAUNCH KIT: ' + count + '/' + count + ' checks passed ===')
