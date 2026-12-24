import type { WordInfo } from '../types'
import { choiceLexicon } from '../data/choiceLexicon'

const HAN = /[\u4e00-\u9fff]/

/** Chapter lexicon first, then the shared fallback used on choice and quiz screens. */
export function lookupWord(word: string, lexicon: Record<string, WordInfo>): WordInfo | undefined {
  return lexicon[word] ?? choiceLexicon[word]
}

/** Combined dictionary for segmenting plain Chinese UI text into tappable words. */
export function lookupLexicon(lexicon: Record<string, WordInfo>): Record<string, WordInfo> {
  return { ...choiceLexicon, ...lexicon }
}

export type TextPiece = { kind: 'word' | 'text'; text: string }

/** Longest-match segmentation so story words such as 档案室 stay whole and tappable. */
export function segmentPlainText(text: string, lexicon: Record<string, WordInfo>): TextPiece[] {
  const keys = Object.keys(lexicon)
    .filter((key) => key.length > 0 && HAN.test(key))
    .sort((a, b) => b.length - a.length)
  const pieces: TextPiece[] = []
  let buffer = ''
  let i = 0
  const flush = () => {
    if (buffer) pieces.push({ kind: 'text', text: buffer })
    buffer = ''
  }
  while (i < text.length) {
    const match = keys.find((key) => text.startsWith(key, i))
    if (match) {
      flush()
      pieces.push({ kind: 'word', text: match })
      i += match.length
      continue
    }
    const ch = text[i]
    if (HAN.test(ch)) {
      flush()
      pieces.push({ kind: 'word', text: ch })
    } else {
      buffer += ch
    }
    i += 1
  }
  flush()
  return pieces
}

/** Han pieces of a plain string that have no word card in the chapter lexicon or the shared fallback. */
export function missingLookupWords(text: string, lexicon: Record<string, WordInfo>): string[] {
  const merged = lookupLexicon(lexicon)
  return segmentPlainText(text, merged)
    .filter((piece) => piece.kind === 'word' && !lookupWord(piece.text, lexicon))
    .map((piece) => piece.text)
}

type Props = {
  text: string
  lexicon: Record<string, WordInfo>
  showPinyin: boolean
  tapped: Record<string, number>
  onWordTap: (word: string) => void
  className?: string
}

/**
 * Inline tappable Chinese text for choice cards, hints, and quiz screens.
 * Each word is a span with role=button (never a nested <button>), and taps stop
 * propagation so looking a word up never commits the surrounding choice.
 */
export function TappableText({ text, lexicon, showPinyin, tapped, onWordTap, className }: Props) {
  const merged = lookupLexicon(lexicon)
  const pieces = segmentPlainText(text, merged)
  return (
    <span className={`tappable-text${className ? ` ${className}` : ''}`}>
      {pieces.map((piece, index) => {
        if (piece.kind === 'text') {
          return (
            <span key={index} className="punct">
              {piece.text}
            </span>
          )
        }
        const info = lookupWord(piece.text, lexicon)
        const count = tapped[piece.text] ?? 0
        const tap = (event: { stopPropagation: () => void; preventDefault: () => void }) => {
          event.stopPropagation()
          event.preventDefault()
          onWordTap(piece.text)
        }
        return (
          <span
            key={index}
            role="button"
            tabIndex={0}
            className={`word-btn inline-word${count ? ' is-tapped' : ''}`}
            data-word={piece.text}
            aria-label={`Look up ${piece.text}`}
            onClick={tap}
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') tap(event)
            }}
          >
            {showPinyin && info ? <span className="word-pinyin">{info.pinyin}</span> : null}
            <span className="word-han">{piece.text}</span>
          </span>
        )
      })}
    </span>
  )
}
