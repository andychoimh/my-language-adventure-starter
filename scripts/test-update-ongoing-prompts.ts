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
check('settings picker is fixed to update ongoing', settings.includes('intent="update-ongoing"'))
check('settings has no intent toggle', !settings.includes('What would you like to do?') && !picker.includes('What would you like to do?') && !picker.includes('intent-switch'))
check('section 3 is Apply your updates', settings.includes('3 · Apply your updates') && settings.includes('id="apply-updates"') && settings.includes('Copy your update prompt') && settings.includes('Every change you made to your readers or family settings above is already baked in.'))
check('quiet Open Setup link sits under the picker', settings.includes('Starting a brand-new book from Chapter 1?') && settings.includes('data-testid="apply-setup-link"'))
check('bridge buttons point to Apply your updates', settings.includes('bridge-reader-link') && settings.includes('Done with family settings? Go to Apply your updates') && (settings.match(/href="#apply-updates"/g) || []).length >= 3)
check('setup stays on start a new story', !setup.includes('intent='))
check('picker has update copy labels and no start new toggle', !picker.includes('Start a new story') && picker.includes('Copy chat update prompt'))
check('fresh story block is gone from settings', !settings.includes('A fresh story for') && !settings.includes('Start a fresh story'))
if (failed) { console.log(failed + ' update ongoing checks failed'); process.exit(1) }
console.log('update ongoing prompts ok')
