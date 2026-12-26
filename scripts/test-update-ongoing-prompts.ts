import { readFileSync } from 'node:fs'
import { DEFAULT_CHOICES, withConsent } from '../src/lib/quickSetupRubric'
import { buildFamilySiteSpec, onboardFamily } from '../src/lib/familyWorkspace'
import { buildChatUpdatePrompt, buildPreviewUpdatePrompt, buildWebsiteUpdatePrompt } from '../src/lib/storyUpdatePrompts'

let failed = 0
function check(name: string, ok: boolean) {
  if (ok) console.log('PASS ' + name)
  else { failed++; console.log('FAIL ' + name) }
}

const now = new Date('2026-12-26T00:00:00Z')
const built = onboardFamily(null, { ...withConsent(DEFAULT_CHOICES, true, now), nickname: 'Mei', ageTier: '9-10' }, { email: 'parent@example.com', digestCadence: 'weekly' }, 'new', null, now)
if (!built.ok) throw new Error('expected onboarding to succeed')
const spec = buildFamilySiteSpec(built.workspace)
const chat = buildChatUpdatePrompt(spec)
const preview = buildPreviewUpdatePrompt(spec)
const site = buildWebsiteUpdatePrompt(spec)
check('chat update keeps the current story', chat.includes('do not restart at Chapter 1') && chat.includes('UPDATED PREFERENCES'))
check('preview update keeps the existing storybook', preview.includes('Keep our existing interactive storybook and all chapters already written'))
check('website update embeds family-config.json', site.includes('Update family-config.json') && site.includes('already-published chapters intact') && site.includes('```json'))
for (const [name, text] of [['chat', chat], ['preview', preview], ['site', site]] as const) {
  check(name + ' update prompt has no em or en dashes', !/[\u2014\u2013]/.test(text))
}
const settings = readFileSync('src/pages/SettingsPage.tsx', 'utf8')
const setup = readFileSync('src/pages/SetupPage.tsx', 'utf8')
const picker = readFileSync('src/components/StorySetupPicker.tsx', 'utf8')
check('settings launch kit allows update mode, defaulting to update', settings.includes('allowUpdateMode') && settings.includes('defaultIntent="update-ongoing"'))
check('setup stays on start a new story', !setup.includes('allowUpdateMode'))
check('picker has both intents and update copy labels', picker.includes('Update ongoing story') && picker.includes('Start a new story') && picker.includes('Copy chat update prompt') && picker.includes('Open Setup.'))
check('fresh story block is gone from settings', !settings.includes('A fresh story for') && !settings.includes('Start a fresh story'))
if (failed) { console.log(failed + ' update ongoing checks failed'); process.exit(1) }
console.log('update ongoing prompts ok')
