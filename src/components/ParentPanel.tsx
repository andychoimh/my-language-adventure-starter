import { useEffect, useState } from 'react'
import { ResetConfirmDialog } from './ResetConfirmDialog'
import { getChapters } from '../data/chapters'
import type { Chapter, ProfileProgress } from '../types'
import { buildChapter2Summary } from '../lib/summary'
import { pinCheckMessage, verifyParentPin } from '../lib/parentPin'
import {
  flushPendingResets,
  forgetParentPin,
  getSyncStatus,
  onSyncChange,
  readPendingResets,
  rememberParentPin,
  resetChapterEverywhere,
  syncNow,
  type ResetResult,
  type SyncStatus,
} from '../lib/progressSync'

type Props = {
  chapter: Chapter
  progress: ProfileProgress
  onClose: () => void
  onReset: () => void
  onUpdate: (patch: Partial<ProfileProgress>) => void
}

// Parent PIN gate. Kept only in React state, so closing the panel or reloading re-locks it.
// The PIN is checked on the server (POST /api/verify-pin), never compared against a bundled value.

const KEYPAD = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'] as const


export function ParentPanel({ chapter, progress, onClose, onReset }: Props) {
  const chapterNumber = chapter.chapterNumber ?? 1
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState('')
  const [sync, setSync] = useState<SyncStatus>(() => getSyncStatus(chapter.profile))
  const [syncing, setSyncing] = useState(false)
  const [unlocked, setUnlocked] = useState(false)
  const [pin, setPin] = useState('')
  const [pinError, setPinError] = useState('')
  const [checkingPin, setCheckingPin] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [resetStatus, setResetStatus] = useState('')
  const [pendingHere, setPendingHere] = useState(() => readPendingResets().some((p) => p.reader === chapter.profile && p.chapterId === chapter.id))

  // Closing the panel ends the unlocked session, so forget the in-memory PIN.
  useEffect(() => () => forgetParentPin(), [])

  async function tryPin(next: string) {
    if (next.length < 4) {
      setPin(next)
      return
    }
    if (checkingPin) return
    setCheckingPin(true)
    const result = await verifyParentPin(next)
    setCheckingPin(false)
    // 'dev' only happens on a local preview without the server, so the panel can still be tried there.
    if (result === 'ok' || result === 'dev') {
      setPin('')
      setPinError('')
      // Kept in memory only, so a confirmed reset can prove to the cloud that a parent asked for it.
      rememberParentPin(next)
      setUnlocked(true)
      // Retry any reset that was cleared locally while the cloud could not be reached.
      flushPendingResets(next).then(() => {
        setPendingHere(readPendingResets().some((p) => p.reader === chapter.profile && p.chapterId === chapter.id))
      }).catch(() => {})
    } else {
      setPin('')
      setPinError(pinCheckMessage(result))
    }
  }

  function pressKey(key: (typeof KEYPAD)[number]) {
    setPinError('')
    if (key === 'clear') return setPin('')
    if (key === 'back') return setPin((current) => current.slice(0, -1))
    if (pin.length >= 8) return
    setPin(pin + key)
  }

  useEffect(() => {
    const refresh = () => setSync(getSyncStatus(chapter.profile))
    refresh()
    return onSyncChange(refresh)
  }, [chapter.profile, progress, unlocked])

  async function handleSyncNow() {
    setSyncing(true)
    try {
      setSync(await syncNow(chapter.profile))
    } catch {
      setSync(getSyncStatus(chapter.profile))
    } finally {
      setSyncing(false)
    }
  }

  async function confirmReset() {
    setResetting(true)
    setResetStatus('Resetting on this device and in the cloud...')
    setConfirmOpen(false)
    let result: ResetResult
    try {
      result = await resetChapterEverywhere(chapter.profile, chapter.id)
    } catch {
      result = { reader: chapter.profile, chapterId: chapter.id, resetAt: new Date().toISOString(), cloud: 'retry', reason: 'server' }
    }
    onReset()
    setResetting(false)
    setPendingHere(result.cloud !== 'confirmed')
    if (result.cloud === 'confirmed') {
      setResetStatus(`Chapter ${chapterNumber} reset on this device and in the cloud.`)
    } else if (result.reason === 'pin') {
      setResetStatus(`Chapter ${chapterNumber} was reset on this device, but the cloud did not accept the parent PIN, so the cloud copy is not reset yet. Lock and unlock the Parent Panel with the PIN to retry.`)
    } else {
      setResetStatus(`Chapter ${chapterNumber} was reset on this device, but the cloud reset could not reach the server${result.reason === 'offline' ? ' (offline)' : ''}. It is saved as pending and will retry the next time the Parent Panel is unlocked. Until then, cloud sync will not bring this chapter back on this device.`)
    }
  }

  const syncLabel = syncing ? 'Cloud sync: Syncing...' : sync.message
  const stumble = Object.values(progress.stumble).sort((a, b) => b.count - a.count || a.text.localeCompare(b.text, 'zh'))
  const choice = chapter.fork?.choices.find((item) => item.id === progress.chosenBranchId)
  const tomorrow = chapter.chapter2Choices?.find((item) => item.id === progress.tomorrowChoiceId)

  async function copySummary() {
    const text = buildChapter2Summary(chapter, progress)
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setCopyError('')
    } catch {
      setCopyError('Copy failed. Select the summary text and copy it yourself.')
    }
  }

  if (!unlocked) {
    return (
      <div className="sheet-backdrop" onClick={onClose} role="presentation">
        <aside
          className="parent-panel pin-gate"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pin-gate-title"
          data-testid="parent-pin-gate"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (/^[0-9]$/.test(event.key)) pressKey(event.key as (typeof KEYPAD)[number])
            else if (event.key === 'Backspace') pressKey('back')
            else if (event.key === 'Escape') onClose()
          }}
        >
          <button type="button" className="icon-close" onClick={onClose}>
            Close
          </button>
          <p className="eyebrow">Parents only</p>
          <h2 id="pin-gate-title">Enter the parent PIN</h2>
          <p className="pin-hint">Grown-ups only. Ask Mum or Dad to open this page.</p>
          <input
            className="pin-hidden-input"
            data-testid="parent-pin-input"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={8}
            aria-label="Parent PIN"
            value={pin}
            autoFocus
            onChange={(event) => {
              setPinError('')
              setPin(event.target.value.replace(/\D/g, '').slice(0, 8))
            }}
          />
          <div className="pin-dots" aria-hidden="true">
            {Array.from({ length: Math.max(4, pin.length) }, (_, idx) => idx).map((idx) => (
              <span key={idx} className={'pin-dot' + (idx < pin.length ? ' is-filled' : '')} />
            ))}
          </div>
          <p className="pin-error" role="alert" data-testid="parent-pin-error">{pinError}</p>
          <div className="pin-keypad">
            {KEYPAD.map((key) => (
              <button
                key={key}
                type="button"
                className={'pin-key' + (key === 'clear' || key === 'back' ? ' pin-key-util' : '')}
                data-testid={'pin-key-' + key}
                aria-label={key === 'back' ? 'Delete last digit' : key === 'clear' ? 'Clear PIN' : 'Digit ' + key}
                onClick={() => pressKey(key)}
              >
                {key === 'back' ? 'Del' : key === 'clear' ? 'C' : key}
              </button>
            ))}
          </div>
          <button type="button" className="primary-btn pin-unlock" data-testid="parent-pin-unlock" onClick={() => void tryPin(pin)}>
            Unlock
          </button>
        </aside>
      </div>
    )
  }

  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <aside className="parent-panel" role="dialog" aria-modal="true" aria-labelledby="parent-panel-title" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="icon-close" onClick={onClose}>
          Close
        </button>
        <button type="button" className="ghost-btn lock-btn" data-testid="parent-lock" onClick={() => {
            forgetParentPin()
            setUnlocked(false)
          }}>
          Lock
        </button>
        <p className="eyebrow">Parent panel</p>
        <h2 id="parent-panel-title">{chapter.childName} · Chapter {chapterNumber}</h2>

        <section>
          <h3>Stumble words</h3>
          {stumble.length === 0 ? (
            <p>No words tapped yet.</p>
          ) : (
            <ul className="stumble-list">
              {stumble.map((entry) => {
                const info = chapter.lexicon[entry.text]
                return (
                  <li key={entry.text}>
                    <strong>{entry.text}</strong>
                    <span>
                      {info?.pinyin} · {info?.english} · tapped {entry.count}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        <section>
          <h3>Mid-chapter choice</h3>
          <p>Choice: {choice?.label ?? 'Not chosen yet'}</p>
          <p>Explanation: {progress.decisionText.trim() || (progress.parentOverride ? 'Parent confirmed a spoken Chinese explanation.' : 'None saved yet.')}</p>
        </section>

        <section>
          <h3>Tomorrow’s cliffhanger</h3>
          <p>{tomorrow ? `${tomorrow.title}. ${tomorrow.blurb}` : 'Not chosen yet.'}</p>
        </section>

        <section>
          <h3>Chapter 2 summary</h3>
          <pre className="summary-preview">{buildChapter2Summary(chapter, progress)}</pre>
          <button type="button" className="primary-btn" data-testid="copy-summary" onClick={copySummary}>
            {copied ? 'Summary copied' : 'Copy Summary for Chapter 2'}
          </button>
          {copyError ? <p className="speak-fallback">{copyError}</p> : null}
        </section>


        <section className="sync-box" data-testid="cloud-sync">
          <p className="sync-status" data-testid="cloud-sync-status" data-sync-state={syncing ? 'syncing' : sync.state} role="status" aria-live="polite">{syncLabel}</p>
          <button type="button" className="ghost-btn sync-btn" data-testid="cloud-sync-now" onClick={handleSyncNow} disabled={syncing}>
            {syncing ? 'Syncing...' : 'Sync progress now'}
          </button>
        </section>

        <button
          type="button"
          className="ghost-btn danger"
          data-testid="reset-progress"
          disabled={resetting}
          onClick={() => setConfirmOpen(true)}
        >
          {'Reset Chapter ' + chapterNumber + ' progress'}
        </button>
        {resetStatus ? (
          <p className="reset-status" role="status" aria-live="polite" data-testid="reset-status">{resetStatus}</p>
        ) : pendingHere ? (
          <p className="reset-status" role="status" aria-live="polite" data-testid="reset-status">
            A reset of Chapter {chapterNumber} is still waiting to reach the cloud. It will retry while the Parent Panel is unlocked.
          </p>
        ) : null}
        {confirmOpen ? (
          <ResetConfirmDialog
            chapter={chapter}
            chapters={getChapters(chapter.profile)}
            busy={resetting}
            onCancel={() => setConfirmOpen(false)}
            onConfirm={confirmReset}
          />
        ) : null}
      </aside>
    </div>
  )
}
