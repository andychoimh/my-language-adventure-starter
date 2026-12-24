import { Fragment } from 'react'
import type { Segment, WordInfo } from '../types'

function groupSegments(paragraph: Segment[]): Segment[][] {
  const groups: Segment[][] = []
  for (const segment of paragraph) {
    if (segment.kind === 'punct' && groups.length > 0) {
      groups[groups.length - 1].push(segment)
    } else {
      groups.push([segment])
    }
  }
  return groups
}

type Props = {
  paragraphs: Segment[][]
  lexicon: Record<string, WordInfo>
  keyWords?: string[]
  showPinyin: boolean
  tapped: Record<string, number>
  onWordTap: (word: string) => void
  size?: string
  /** Parent setup choice: highlight golden phrases (default true). */
  highlightGolden?: boolean
}

export function StoryText({ paragraphs, lexicon, keyWords, showPinyin, tapped, onWordTap, size = 'older', highlightGolden = true }: Props) {
  const keyWordSet = new Set(keyWords ?? [])

  return (
    <div className={`story-text story-text-${size}`}>
      {paragraphs.map((paragraph, paragraphIndex) => (
        <p key={paragraphIndex}>
          {groupSegments(paragraph).map((group, groupIndex) => (
            <Fragment key={groupIndex}>
              {groupIndex > 0 ? <wbr /> : null}
              <span className="word-group">
                {group.map((segment, segmentIndex) => {
                  if (segment.kind === 'punct') {
                    return (
                      <span key={segmentIndex} className="punct">
                        {segment.text}
                      </span>
                    )
                  }
                  const info = lexicon[segment.text]
                  const count = tapped[segment.text] ?? 0
                  const isKeyWord = highlightGolden && (keyWordSet.has(segment.text) || Boolean(info?.gloss?.includes('好词')))
                  return (
                    <button
                      key={segmentIndex}
                      type="button"
                      className={`word-btn${isKeyWord ? ' is-keyword' : ''}${count ? ' is-tapped' : ''}`}
                      data-word={segment.text}
                      onClick={() => onWordTap(segment.text)}
                    >
                      {showPinyin && info ? <span className="word-pinyin">{info.pinyin}</span> : null}
                      <span className="word-han">{segment.text}</span>
                    </button>
                  )
                })}
              </span>
            </Fragment>
          ))}
        </p>
      ))}
    </div>
  )
}
