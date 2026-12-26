import { useId, useState, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'

// One shared "How would you like to read?" picker, used on /setup, in the /settings Launch Kit,
// and ready for any future page that shows setup instructions. Keeping it in one place means
// the three ways to read, the Copy button, and the Peek drawer can never drift apart.

export type DoorMode = 'chat' | 'preview' | 'website'
export type StoryIntent = 'start-new' | 'update-ongoing'

export const DOOR_OPTIONS: { id: DoorMode; title: string; sub: string; desc: string; button: string }[] = [
  {
    id: 'chat',
    title: 'Chat story',
    sub: 'Fastest · Read in chat',
    desc: 'Paste this into a normal chat in ChatGPT, Claude, Gemini, or Grok. Your AI reads the story with you one illustrated page at a time, and you just type next or 1 / 2. No clickable book needed.',
    button: 'Copy chat story prompt',
  },
  {
    id: 'preview',
    title: 'Clickable preview',
    sub: 'Interactive · No website needed',
    desc: 'Opens a clickable storybook with tap-to-read word cards, read-aloud audio, and illustrations right inside Claude or ChatGPT (or saved as one file on your computer). When your child picks a path, ask your AI to add Chapter 2.',
    button: 'Copy clickable preview prompt',
  },
  {
    id: 'website',
    title: 'Family website',
    sub: 'Permanent link · Free hosting',
    desc: 'Builds your own private family link that your kids can open anytime on any phone, iPad, or computer, hosted free.',
    button: 'Copy family website prompt',
  },
]

export const WEBSITE_HELPER_NOTE = 'Best with a coding AI like Claude Code, Codex, Cursor, or Grok Bot, which sets up the free website for you.'

type Props = {
  chatPrompt: string
  previewPrompt: string
  websitePrompt: string
  configJson: string
  configFilename: string
  templateRepo: string
  /** Settings shows the Update ongoing story vs Start a new story switch. Setup leaves it off. */
  allowUpdateMode?: boolean
  defaultIntent?: StoryIntent
  updateChatPrompt?: string
  updatePreviewPrompt?: string
  updateWebsitePrompt?: string
}

const UPDATE_BUTTON: Record<DoorMode, string> = {
  chat: 'Copy chat update prompt',
  preview: 'Copy preview update prompt',
  website: 'Copy website update prompt',
}

const UPDATE_DESC: Record<DoorMode, string> = {
  chat: 'Paste this into the chat where you have been reading, in ChatGPT, Claude, Gemini, or Grok. Your AI keeps the story going from the last chapter you read and applies your changes from the next chapter onward.',
  preview: 'Paste this into the Claude or ChatGPT thread that built your clickable storybook, or use it with your saved storybook.html. Your storybook keeps every chapter already written and updates from the next chapter onward.',
  website: 'Paste this into Claude Code, Codex, Cursor, or Grok Bot. It updates family-config.json in your existing family website, keeps every published chapter, and uses your changes from the next chapter onward.',
}

export function StorySetupPicker({ chatPrompt, previewPrompt, websitePrompt, configJson, configFilename, templateRepo, allowUpdateMode = false, defaultIntent = 'start-new', updateChatPrompt = '', updatePreviewPrompt = '', updateWebsitePrompt = '' }: Props) {
  const [mode, setMode] = useState<DoorMode>('chat')
  const [intent, setIntent] = useState<StoryIntent>(allowUpdateMode ? defaultIntent : 'start-new')
  const updating = allowUpdateMode && intent === 'update-ongoing'
  const [copied, setCopied] = useState(false)
  const [jsonCopied, setJsonCopied] = useState(false)
  const titleId = useId()

  const promptFor = (m: DoorMode) => {
    if (updating) return m === 'chat' ? updateChatPrompt : m === 'preview' ? updatePreviewPrompt : updateWebsitePrompt
    return m === 'chat' ? chatPrompt : m === 'preview' ? previewPrompt : websitePrompt
  }
  const chooseIntent = (next: StoryIntent) => {
    setIntent(next)
    setCopied(false)
  }
  const selected = DOOR_OPTIONS.find((opt) => opt.id === mode) ?? DOOR_OPTIONS[0]

  const choose = (next: DoorMode) => {
    setMode(next)
    setCopied(false)
  }

  const onKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const order: DoorMode[] = ['chat', 'preview', 'website']
    const i = order.indexOf(mode)
    let nextIndex = -1
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (i + 1) % order.length
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (i + order.length - 1) % order.length
    if (event.key === 'Home') nextIndex = 0
    if (event.key === 'End') nextIndex = order.length - 1
    if (nextIndex < 0) return
    event.preventDefault()
    choose(order[nextIndex])
    const group = event.currentTarget.parentElement
    group?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[nextIndex]?.focus()
  }

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(promptFor(mode))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2200)
    } catch {
      setCopied(false)
    }
  }

  const copyJson = async () => {
    try {
      await navigator.clipboard.writeText(configJson)
      setJsonCopied(true)
      window.setTimeout(() => setJsonCopied(false), 2200)
    } catch {
      setJsonCopied(false)
    }
  }

  const downloadJson = () => {
    try {
      const blob = new Blob([configJson], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = configFilename
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      // ignore
    }
  }

  return (
    <div className="qs-lane ssp" data-testid="story-setup-picker">
      {allowUpdateMode ? (
        <div className="ssp-intent" data-testid="intent-switch-block">
          <h4 id={titleId + '-intent'}>What would you like to do?</h4>
          <div className="qs-mode-toggle ssp-intent-toggle" role="radiogroup" aria-labelledby={titleId + '-intent'} data-testid="intent-switch">
            <button type="button" role="radio" aria-checked={intent === 'update-ongoing'} className={'qs-mode-opt' + (intent === 'update-ongoing' ? ' is-active' : '')} onClick={() => chooseIntent('update-ongoing')} data-testid="intent-update">
              <span className="qs-mode-title">Update ongoing story</span>
              <span className="qs-mode-sub">Keep current chapters · Apply changes from the next chapter</span>
            </button>
            <button type="button" role="radio" aria-checked={intent === 'start-new'} className={'qs-mode-opt' + (intent === 'start-new' ? ' is-active' : '')} onClick={() => chooseIntent('start-new')} data-testid="intent-start-new">
              <span className="qs-mode-title">Start a new story</span>
              <span className="qs-mode-sub">Begin a brand-new book from Chapter 1</span>
            </button>
          </div>
          {intent === 'start-new' ? (
            <p className="ssp-setup-link" data-testid="intent-setup-link">
              Want the full step-by-step wizard for a new book? <Link to="/setup">Open Setup.</Link>
            </p>
          ) : null}
        </div>
      ) : null}
      <h4 id={titleId}>How would you like to read?</h4>
      <div className="qs-mode-toggle qs-door-picker" role="radiogroup" aria-labelledby={titleId} data-testid="door-picker">
        {DOOR_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={mode === opt.id}
            tabIndex={mode === opt.id ? 0 : -1}
            className={'qs-mode-opt' + (mode === opt.id ? ' is-active' : '')}
            onClick={() => choose(opt.id)}
            onKeyDown={onKey}
            data-testid={'door-option-' + opt.id}
          >
            <span className="qs-mode-title">{opt.title}</span>
            <span className="qs-mode-sub">{opt.sub}</span>
          </button>
        ))}
      </div>
      <p className="qs-mode-desc" data-testid="door-mode-desc" aria-live="polite">{updating ? UPDATE_DESC[mode] : selected.desc}</p>
      {mode === 'website' ? (
        <p className="qs-mode-note" data-testid="website-helper-note">{WEBSITE_HELPER_NOTE}</p>
      ) : null}
      <button type="button" className="qs-btn qs-btn-primary qs-btn-copy-prompt" onClick={copyPrompt} data-testid="copy-kickoff-prompt">
        {copied ? 'Copied!' : updating ? UPDATE_BUTTON[mode] : selected.button}
      </button>

      <details className="qs-drawer ssp-peek" data-testid="peek-prompt-drawer">
        <summary>Peek inside this prompt</summary>
        <p className="ssp-peek-note" data-testid="peek-prompt-label">
          {updating
            ? 'This is the ' + selected.title + ' update prompt, ready to paste into your existing ' + (mode === 'website' ? 'family website project' : mode === 'preview' ? 'storybook thread' : 'chat') + '.'
            : 'This is the ' + selected.title + ' prompt for a brand-new story, exactly as the Copy button copies it.'}
        </p>
        <pre className="qs-json" data-testid="peek-prompt-text" data-mode={mode} data-intent={updating ? 'update-ongoing' : 'start-new'}>{promptFor(mode)}</pre>
      </details>

      {mode === 'website' ? (
        <div className="ssp-website-extras" data-testid="website-extras">
          <button type="button" className="qs-btn qs-btn-ghost" onClick={downloadJson} data-testid="download-spec">Download family-config.json</button>
          <details className="qs-drawer ssp-peek" data-testid="view-config-drawer">
            <summary>View family-config.json</summary>
            <div className="qs-json-bar">
              <p>
                Your family's setup file. Starter template:{' '}
                <a href={'https://github.com/' + templateRepo} target="_blank" rel="noreferrer" data-testid="starter-template-link">{templateRepo}</a>
              </p>
              <button type="button" className="qs-copy" onClick={copyJson} data-testid="copy-spec">{jsonCopied ? 'Copied' : 'Copy JSON'}</button>
            </div>
            <pre className="qs-json" data-testid="build-spec-json">{configJson}</pre>
          </details>
        </div>
      ) : null}
    </div>
  )
}
