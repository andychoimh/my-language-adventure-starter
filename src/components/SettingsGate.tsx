import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  pinCheckMessage,
  rememberSettingsUnlocked,
  settingsUnlockedThisTab,
  verifyParentPin,
} from '../lib/parentPin'
import { IS_SHOWCASE } from '../lib/siteMode'
import '../setup.css'

const KEYPAD = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'] as const

/**
 * Parent Settings opens only after the server confirms the Parent PIN.
 * The unlocked flag lives in React memory and sessionStorage for this tab. The PIN itself is never stored.
 */
export function SettingsGate({ children }: { children: ReactNode }) {
  const [unlocked, setUnlocked] = useState(() => settingsUnlockedThisTab())
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [checking, setChecking] = useState(false)

  async function submit(next: string) {
    if (checking) return
    if (next.length < 4) {
      setPin(next)
      return
    }
    setChecking(true)
    setError('')
    const result = await verifyParentPin(next)
    setChecking(false)
    setPin('')
    if (result === 'ok' || result === 'dev') {
      if (result === 'dev') setNote('Local preview: no server PIN check is running here, so Settings opened without it.')
      rememberSettingsUnlocked()
      setUnlocked(true)
      return
    }
    setError(pinCheckMessage(result))
  }

  function pressKey(key: (typeof KEYPAD)[number]) {
    setError('')
    if (key === 'clear') return setPin('')
    if (key === 'back') return setPin((current) => current.slice(0, -1))
    if (pin.length >= 8) return
    setPin(pin + key)
  }

  if (IS_SHOWCASE || unlocked) return <>{children}</>

  return (
    <main className="qs-room settings-gate-room" data-testid="settings-pin-gate">
      <article className="qs-page">
        <section
          className="qs-step settings-gate"
          aria-labelledby="settings-gate-title"
          onKeyDown={(event) => {
            if (/^[0-9]$/.test(event.key)) pressKey(event.key as (typeof KEYPAD)[number])
            else if (event.key === 'Backspace') pressKey('back')
            else if (event.key === 'Enter') void submit(pin)
          }}
        >
          <p className="qs-eyebrow">For parents · 给爸爸妈妈</p>
          <h1 id="settings-gate-title">Parent Settings is for grown-ups</h1>
          <p className="qs-lede">Pop in the Parent PIN (4 to 8 digits) to open your family's settings. Young readers, ask Mum or Dad to help.</p>
          <input
            className="pin-hidden-input"
            data-testid="settings-pin-input"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={8}
            aria-label="Parent PIN"
            value={pin}
            autoFocus
            onChange={(event) => {
              setError('')
              setPin(event.target.value.replace(/\D/g, '').slice(0, 8))
            }}
          />
          <div className="pin-dots" aria-hidden="true">
            {Array.from({ length: Math.max(4, pin.length) }, (_, idx) => idx).map((idx) => (
              <span key={idx} className={'pin-dot' + (idx < pin.length ? ' is-filled' : '')} />
            ))}
          </div>
          <p className="pin-error" role="alert" data-testid="settings-pin-error">{checking ? 'Checking...' : error}</p>
          <div className="pin-keypad">
            {KEYPAD.map((key) => (
              <button
                key={key}
                type="button"
                className={'pin-key' + (key === 'clear' || key === 'back' ? ' pin-key-util' : '')}
                data-testid={'settings-pin-key-' + key}
                aria-label={key === 'back' ? 'Delete last digit' : key === 'clear' ? 'Clear PIN' : 'Digit ' + key}
                onClick={() => pressKey(key)}
              >
                {key === 'back' ? 'Del' : key === 'clear' ? 'C' : key}
              </button>
            ))}
          </div>
          <button type="button" className="qs-copy settings-gate-unlock" data-testid="settings-pin-unlock" disabled={checking || pin.length < 4} onClick={() => void submit(pin)}>
            Open Parent Settings
          </button>
          <p className="settings-gate-back"><Link to="/" className="qs-mast-link settings-gate-link">Back to the bookshelf</Link></p>
          {note ? <p className="qs-helper" role="status">{note}</p> : null}
        </section>
      </article>
    </main>
  )
}
