import { useEffect, useState } from 'react'
import type { WordInfo } from '../types'
import { speakMandarin, stopSpeaking, type SpeakStatus } from '../lib/speech'

type Props = {
  word: string
  info: WordInfo | undefined
  onClose: () => void
  /** Parent setup choice: show the English hint on the word card (default true). */
  showEnglish?: boolean
}

export function WordCard({ word, info, onClose, showEnglish = true }: Props) {
  const [status, setStatus] = useState<SpeakStatus>('idle')
  const [detail, setDetail] = useState('')

  useEffect(() => {
    return () => stopSpeaking()
  }, [word])

  // Escape closes the word card, like the Close button, and gives focus back to the tapped word.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus()
    }
  }, [onClose])

  function play() {
    speakMandarin(word, (next, message) => {
      setStatus(next)
      setDetail(message ?? '')
    })
  }

  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <section
        className="word-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="word-card-title"
        onClick={(event) => event.stopPropagation()}
      >
        <button type="button" className="icon-close" onClick={onClose} aria-label="Close word card">
          Close
        </button>
        <p className="eyebrow">Word card</p>
        <h2 id="word-card-title" className="word-card-han">
          {word}
        </h2>
        <p className="word-card-pinyin">{info?.pinyin ?? 'Pinyin coming soon'}</p>
        {showEnglish ? <p className="word-card-en">{info?.english ?? 'No English gloss yet.'}</p> : null}
        <p className="word-card-gloss">{info?.gloss ?? '这个词还没有简单解释。'}</p>
        <button type="button" className={`speak-btn${status === 'playing' ? ' is-playing' : ''}`} onClick={play}>
          {status === 'playing' ? 'Playing Mandarin…' : 'Hear the word'}
        </button>
        {status === 'unavailable' || detail ? <p className="speak-fallback">{detail || 'Read the pinyin aloud together.'}</p> : null}
      </section>
    </div>
  )
}
