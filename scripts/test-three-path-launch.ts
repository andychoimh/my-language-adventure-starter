// Three-path "Pick your path" launch screen: chat-only story prompt, 3 cards, and the waitlist endpoint.
import { readFileSync } from 'node:fs'
import { DEFAULT_CHOICES, withConsent } from '../src/lib/quickSetupRubric'
import {
  buildChatOnlyStoryPrompt,
  buildLocalInteractiveStorybookPrompt,
  buildAiKickoffPrompt,
  buildFamilySiteSpec,
  onboardFamily,
} from '../src/lib/familyWorkspace'
import worker from '../progress-api/_worker.js'

let failures = 0
let count = 0
function check(name: string, ok: boolean) {
  count++
  if (ok) console.log('ok   ' + name)
  else { failures++; console.log('FAIL ' + name) }
}

const now = new Date('2026-12-23T06:00:00.000Z')
const consented = withConsent(DEFAULT_CHOICES, true, now)
const built = onboardFamily(null, {
  ...consented,
  region: 'SG',
  language: 'zh-Hans',
  nickname: 'Mei',
  targetLanguageName: 'Měi',
  ageTier: '7-8',
  comfort: 'starting',
  pinyinHints: true,
  englishHints: true,
  goldenPhrases: true,
  vibes: ['mystery'],
  lovesText: 'otters and rainy days',
  storyEdge: 'cozy',
  storyEdgeChosenByParent: true,
  skipTopics: ['Ghosts'],
  avoidRedLines: 'loud storms',
  respectfulElderNorms: true,
  faithPhilosophyNote: 'kindness and gratitude',
}, { email: 'parent@example.com', digestCadence: 'weekly', parentPin: '5927' }, 'new', null, now)
if (!built.ok) throw new Error('expected onboarding to succeed')
const spec = buildFamilySiteSpec(built.workspace)
const prompt = buildChatOnlyStoryPrompt(spec)

check('chat prompt names the child and story-language name', prompt.includes('Mei') && prompt.includes('Měi'))
check('chat prompt carries country and language', prompt.includes('Singapore') && prompt.includes('Simplified Chinese'))
check('chat prompt carries age tier and length', prompt.includes('Age tier: 7 to 8') && prompt.includes('Chinese characters'))
check('chat prompt carries comfort level', prompt.includes('just starting out'))
check('chat prompt carries reading helpers', prompt.includes('pinyin') && prompt.includes('English meaning hints') && prompt.includes('golden phrases'))
check('chat prompt carries themes and loves', prompt.includes('Mystery') && prompt.includes('otters and rainy days'))
check('chat prompt carries Story Edge', prompt.includes('Story Edge: Cozy & calm'))
check('chat prompt carries values note', prompt.includes('kindness and gratitude') && prompt.includes('respectful family and elder manners'))
check('chat prompt carries skip list', prompt.includes('Ghosts') && prompt.includes('loud storms'))
check('chat prompt asks for native Singapore voice with do and don\'t examples', /natively in the story language/.test(prompt) && prompt.includes('Singapore Simplified Chinese') && prompt.includes('巴士') && prompt.includes('巴刹') && prompt.includes('小贩中心') && prompt.includes('公交车') && prompt.includes('translationese'))
check('chat prompt asks for a silent Singapore editor second check', prompt.includes('silent second check as a Singapore children\'s book editor'))
check('chat prompt gives page size, sentence, and hard-word guidance for the age tier', prompt.includes('Page size in chat: about 120 to 160 Chinese characters') && prompt.includes('Sentences:') && prompt.includes('Hard words:'))
check('chat prompt starts with a parent-first preview gate', prompt.includes('Parent Preview first') && prompt.includes('2-line setup check') && prompt.includes('Reply ready to start reading') && prompt.includes('Do not switch to reading mode until I reply ready'))
check('chat prompt reads one page at a time with illustration or scene cue and word helper', prompt.includes('one page at a time') && prompt.includes('Never paste a whole chapter as one wall of text') && prompt.includes('storybook illustration') && prompt.includes('[Scene:') && prompt.includes('word helper'))
check('chat prompt lists the parent commands with bracketed word placeholder', ['- ready:', '- next:', 'word [word]', '- 1, 2, or 3', '- easier:', '- harder:', '- shorter:', '- parent note:'].every((c) => prompt.includes(c)) && !prompt.includes('<word>'))
check('chat prompt keeps pinyin in Word helper when pinyin off is used', prompt.includes('remove line-by-line pinyin from story sentences ONLY, while keeping pinyin inside the Word helper items'))
check('chat prompt forbids fetching stock or web images on toggles and next turns', prompt.includes('Never fetch stock photos or web images on pinyin off, pinyin on, word [word], art off, or next turns'))
check('chat prompt word lookup gives pinyin, English, Singapore example, and saves the stumble', prompt.includes('Give the pinyin, a plain English meaning, and one everyday Singapore example sentence') && prompt.includes('stumbled-word list'))
check('chat prompt asks for 2 or 3 choices with a one-line hint under each', prompt.includes('2 or 3 distinct options') && prompt.includes('short one-line hint under each option') && prompt.includes('小提示'))
check('chat prompt puts choices at real turning points', prompt.includes('Put a decision only at a real turning point') && prompt.includes('Chapter 1 should reach a meaningful turning point'))
check('chat prompt bakes in honest consequences', prompt.includes('honest, age-safe consequences') && prompt.includes('small detour or a muddle'))
check('chat prompt bakes in trusted grown-ups and growth', prompt.includes('Trusted grown-ups are always within reach') && prompt.includes('trying, repairing, and being kind'))
check('chat prompt bakes in kindly pushback and no automatic praise', prompt.includes('Kindly pushback, never flattery') && prompt.includes('No automatic praise') && prompt.includes('curious question'))
check('chat prompt bakes in a clean ending and dinner-table spark', prompt.includes('ends cleanly on purpose') && prompt.includes('No quizzes, no comprehension drills, no scores, no streaks') && prompt.includes('dinner-table spark question'))
check('chat prompt recycles 3 to 5 stumbled words and adapts length', prompt.includes('3 to 5 saved stumbled words') && prompt.includes('make the next chapter shorter'))
check('chat prompt links optional public references and stays self-contained', prompt.includes('https://github.com/andychoimh/my-language-adventure-starter') && prompt.includes('AGENTS.md') && prompt.includes('every rule you need is below') && !prompt.includes('npm'))
check('chat prompt leaves out parent email and PIN', !prompt.includes('parent@example.com') && !prompt.includes('5927'))
check('chat prompt keeps the parent as facilitator', prompt.includes('never open a free chat with my child'))
const localPrompt = buildLocalInteractiveStorybookPrompt(spec)
check('local interactive prompt carries reader details and leaves out email and PIN', localPrompt.includes('Mei') && localPrompt.includes('Měi') && !localPrompt.includes('parent@example.com') && !localPrompt.includes('5927'))
check('local interactive prompt forbids hosting and supports Artifact, Canvas, and storybook.html', localPrompt.includes('Do NOT set up GitHub, Cloudflare, databases, or any web hosting') && localPrompt.includes('Claude Artifact') && localPrompt.includes('Canvas') && localPrompt.includes('storybook.html'))
check('local interactive prompt includes Parent Preview, Word Cards, Web Speech, SVG art, and Chapter 2 handoff', localPrompt.includes('Parent Preview Gate First') && localPrompt.includes('Tap-to-Reveal Word Cards') && localPrompt.includes('window.speechSynthesis') && localPrompt.includes('inline SVG illustration on EVERY page') && localPrompt.includes('Never fetch external images or stock photos') && localPrompt.includes('Continue to Chapter 2'))
check('local interactive prompt enforces Singapore Simplified Chinese, no erhua, no pillar numbers, no em dashes', localPrompt.includes('Singapore Simplified Chinese') && localPrompt.includes('No Northern erhua') && !/pillar/i.test(localPrompt) && !localPrompt.includes(String.fromCharCode(0x2014)) && !localPrompt.includes(String.fromCharCode(0x2013)))

const kickoff = buildAiKickoffPrompt(spec)
check('chat prompt has no pillar numbers', !/pillar/i.test(prompt))
check('kickoff prompt has no pillar numbers in its wording', !/pillar/i.test(kickoff.replace(/"pillars?\d*[^"]*"/g, '')))
check('kickoff prompt states the full story guardrails', kickoff.includes('honest, age-safe consequences') && kickoff.includes('no automatic praise') && kickoff.includes('dinner-table spark') && kickoff.includes('Trusted grown-ups'))
check('prompts have no multi-language leftovers', ['Hong Kong', 'Malaysia', 'Indonesia', 'Thailand', 'Bahasa', 'Traditional Chinese'].every((w) => !prompt.includes(w) && !kickoff.includes(w)))

const setup = readFileSync('src/pages/SetupPage.tsx', 'utf8')
const css = readFileSync('src/setup.css', 'utf8')
const picker = readFileSync('src/components/StorySetupPicker.tsx', 'utf8')
const settings = readFileSync('src/pages/SettingsPage.tsx', 'utf8')
const landing = readFileSync('src/pages/LandingPage.tsx', 'utf8')
check('preface heading replaces the blueprint heading', setup.includes('The story you shaped is ready to begin.') && !setup.includes('story blueprint is ready'))
check('bookplate framed as before chapter one', setup.includes('data-testid="preface-bookplate"') && setup.includes('Before Chapter One'))
check('bookplate inscription weaves names, language, region, and Story Edge', setup.includes('data-testid="bookplate-inscription"') && setup.includes('const inscription') && setup.includes('targetLanguageLabel') && setup.includes('storyEdgeLabel'))
check('receipt table tucked into parent details drawer', /parent-details-drawer[\s\S]*build-spec-summary/.test(setup) && setup.includes('Parent details &amp; bookplate notes'))
check('what happens next has three story beats', setup.includes('data-testid="what-happens-next"') && setup.includes('Choose the door that fits you') && !setup.includes('Pick a door below') && setup.includes('60-second peek') && setup.includes('shapes Chapter 2'))
check('two doors use literary numerals and emblems', setup.includes('qs-door-num" aria-hidden="true">I<') && setup.includes('qs-door-num" aria-hidden="true">II<') && !setup.includes('>III<') && (setup.match(/qs-door-emblem/g) || []).length === 2 && setup.includes('Two doors. Choose the one that feels like you.') && !setup.includes('Three doors'))
check('no generic pill tags on the doors', !setup.includes('qs-path-tag'))
check('two path cards render and the GitHub door is gone', setup.includes('data-testid="path-card-ai"') && setup.includes('data-testid="path-card-waitlist"') && !setup.includes('path-card-builder') && !setup.includes("I'm comfortable with GitHub"))
check('card 1 title and tag', setup.includes('I already use Claude, ChatGPT, Gemini, or similar'))
check('card 1 renders the shared 3-option picker', setup.includes('<StorySetupPicker') && picker.includes('data-testid="door-picker"') && picker.includes('role="radiogroup"') && picker.includes("title: 'Chat story'") && picker.includes("title: 'Clickable preview'") && picker.includes("title: 'Family website'") && picker.includes('Copy chat story prompt') && picker.includes('Copy clickable preview prompt') && picker.includes('Copy family website prompt') && !setup.includes('lane-chat') && !setup.includes('Inside your AI app'))
check('step number badges cannot shrink into ovals', /\.qs-next-num \{[^}]*flex-shrink: 0/.test(css) && /\.qs-door-num \{[^}]*flex-shrink: 0/.test(css))
check('shared picker embeds peek that follows the selected option', picker.includes('Peek inside this prompt') && picker.includes('promptFor(mode)') && picker.includes('data-testid="peek-prompt-text"'))
const builderCard = setup.slice(setup.indexOf('data-testid="path-card-builder"'), setup.indexOf('data-testid="path-card-waitlist"'))
check('family website option keeps config download, view, and starter link', picker.includes('Download family-config.json') && picker.includes('View family-config.json') && picker.includes('Copy JSON') && picker.includes('starter-template-link') && picker.includes('Best with a coding AI like Claude Code, Codex, Cursor, or Grok Bot, which sets up the free website for you.'))
check('settings uses the same shared picker', settings.includes('<StorySetupPicker') && !settings.includes('Peek inside the AI Kickoff Prompt'))
check('card 1 lanes have no helper lines under the buttons', !setup.includes('already inside the prompt') && !setup.includes('leaves out your email and PIN'))
check('what happens next and landing no longer mention the starter kit door', setup.includes('Use your own AI app right now, or join the waitlist for an online version.') && !setup.includes('build from our free starter kit') && !landing.includes('three paths') && !landing.includes('starter kit') && landing.includes('one of two doors'))
check('card 3 punchy waitlist copy', setup.includes('Give me my own story online') && setup.includes('Get an online version you can log in to and open for your kids right in the browser. Leave your email to join the early access waitlist.') && !setup.includes('Totally fair') && !setup.includes('spin up a hosted version'))
check('card 3 short privacy line', setup.includes("We only save your email and your child's age group, never their name."))
check('card 3 email input and join button', setup.includes('data-testid="waitlist-email-input"') && setup.includes('Join the waitlist'))
check('Step 5 has no reading-notes email field', !setup.includes('data-testid="parent-email-input"'))
check('waitlist email starts from a saved parent email only when one exists', setup.includes("setWaitlistEmail((result.workspace.parentAccount.email || '').trim())"))
check('waitlist posts to /api/waitlist and never sends a name', setup.includes("fetch('/api/waitlist'") && !/waitlistPayload[\s\S]{0,400}nickname/.test(setup))
check('waitlist has a confirmation and offline mailto fallback', setup.includes('data-testid="waitlist-confirmation"') && setup.includes('data-testid="waitlist-mailto"'))
check('path card and 2-way toggle styles exist', css.includes('.qs-paths') && css.includes('.qs-path-waitlist') && css.includes('.qs-mode-toggle') && css.includes('.qs-mode-opt'))

// Waitlist endpoint
const SITE = 'https://your-family-adventure.pages.dev'
const ctx = { waitUntil() {} }
function mockDb(opts: { fail?: boolean } = {}) {
  const calls: { sql: string; args: unknown[] }[] = []
  return {
    calls,
    db: {
      prepare(sql: string) {
        const entry = { sql, args: [] as unknown[] }
        calls.push(entry)
        return {
          bind(...args: unknown[]) { entry.args = args; return this },
          async run() { if (opts.fail && sql.startsWith('INSERT')) throw new Error('boom'); return { meta: { changes: 1 } } },
          async all() { return { results: [] } },
          async first() { return null },
        }
      },
    },
  }
}
const post = (body: unknown, env: unknown) => (worker as { fetch: (r: Request, e: unknown, c: unknown) => Promise<Response> }).fetch(
  new Request(SITE + '/api/waitlist', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: SITE }, body: typeof body === 'string' ? body : JSON.stringify(body) }),
  env,
  ctx,
)

const m = mockDb()
let res = await post({ email: '  Parent@Example.com ', region: 'SG', targetLanguage: 'zh-Hans', ageTiers: ['7-8', '11-12'], nickname: 'Mei' }, { DB: m.db, ASSETS: { fetch: async () => new Response('asset') } })
let body = await res.json() as Record<string, unknown>
check('waitlist with D1 returns saved true', res.status === 200 && body.ok === true && body.saved === true)
const create = m.calls.find((c) => c.sql.includes('CREATE TABLE IF NOT EXISTS waitlist_signups'))
check('waitlist creates waitlist_signups table', !!create)
check('waitlist table has no name column', !!create && !/name/i.test(create.sql))
const insert = m.calls.find((c) => c.sql.startsWith('INSERT INTO waitlist_signups'))
check('waitlist stores normalized email, region, language, age tiers', !!insert && insert.args[0] === 'parent@example.com' && insert.args[1] === 'SG' && insert.args[2] === 'zh-Hans' && insert.args[3] === '7-8,11-12')
check('waitlist never stores a child name', !!insert && !insert.args.includes('Mei'))

res = await post({ email: 'parent@example.com', region: 'SG' }, { ASSETS: { fetch: async () => new Response('asset') } })
body = await res.json() as Record<string, unknown>
check('waitlist without D1 returns local mode, not 500', res.status === 200 && body.ok === true && body.saved === false && body.mode === 'local')

res = await post({ email: 'parent@example.com' }, { DB: mockDb({ fail: true }).db })
body = await res.json() as Record<string, unknown>
check('waitlist D1 failure still returns a clean 200', res.status === 200 && body.ok === true && body.saved === false)

res = await post({ email: 'not-an-email' }, { DB: mockDb().db })
check('waitlist rejects an invalid email with 400', res.status === 400)
res = await post('{bad json', { DB: mockDb().db })
check('waitlist rejects broken json with 400', res.status === 400)

const m2 = mockDb()
res = await post({ email: 'p@example.com', region: 'XX', targetLanguage: 'klingon', ageTiers: ['99'] }, { DB: m2.db })
const ins2 = m2.calls.find((c) => c.sql.startsWith('INSERT INTO waitlist_signups'))
check('waitlist drops unknown region, language, and age tier values', !!ins2 && ins2.args[1] === null && ins2.args[2] === null && ins2.args[3] === null)

// Dedicated WAITLIST_DB keeps waitlist signups out of the family progress database.
const mw = mockDb()
const mp = mockDb()
res = await post({ email: 'waitlist@example.com', region: 'SG' }, { DB: mp.db, WAITLIST_DB: mw.db })
body = await res.json() as Record<string, unknown>
check('waitlist prefers WAITLIST_DB when it is bound', res.status === 200 && body.saved === true && mw.calls.some((c) => c.sql.startsWith('INSERT INTO waitlist_signups')))
check('waitlist never writes to DB when WAITLIST_DB is bound', mp.calls.length === 0)
const mo = mockDb()
res = await post({ email: 'waitlist@example.com' }, { WAITLIST_DB: mo.db })
body = await res.json() as Record<string, unknown>
check('waitlist works with only WAITLIST_DB bound', res.status === 200 && body.saved === true && mo.calls.some((c) => c.sql.startsWith('INSERT INTO waitlist_signups')))

// Hygiene
const dash = String.fromCharCode(0x2014)
for (const f of ['src/pages/SetupPage.tsx', 'src/lib/familyWorkspace.ts', 'src/setup.css', 'progress-api/_worker.js', 'scripts/test-three-path-launch.ts']) {
  check('no em dashes in ' + f, !readFileSync(f, 'utf8').includes(dash))
}
check('chat prompt has no em dashes', !prompt.includes(dash))

if (failures) { console.error(failures + ' of ' + count + ' three-path checks failed'); process.exit(1) }
console.log('=== THREE-PATH LAUNCH: ' + count + '/' + count + ' checks passed ===')
