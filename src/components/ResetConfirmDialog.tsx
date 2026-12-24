import { useEffect, useRef, type KeyboardEvent } from 'react'
import type { Chapter } from '../types'
import { chapterNumberOf } from '../lib/chapterVisibility'

type Props = {
  chapter: Chapter
  chapters: Chapter[]
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}

export function chapterLabel(chapter: Chapter, index = 0): string {
  const n = chapterNumberOf(chapter, index)
  // Some titles already start with "第 2 章："; drop that so the label does not repeat it.
  const title = chapter.title.replace(/^第\s*\d+\s*章\s*[：:·]\s*/, '')
  return `第 ${n} 章 · ${title} / Chapter ${n}`
}

/** Later chapters that hang off this chapter's Tomorrow pick, directly or further down the story. */
export function dependentLaterChapters(chapter: Chapter, chapters: Chapter[]): Chapter[] {
  const found: Chapter[] = []
  const queue = [chapter.id]
  const seen = new Set(queue)
  while (queue.length) {
    const parentId = queue.shift() as string
    for (const item of chapters) {
      if (item.parentChapterId !== parentId || seen.has(item.id)) continue
      seen.add(item.id)
      found.push(item)
      queue.push(item.id)
    }
  }
  return found.sort((a, b) => chapterNumberOf(a, 0) - chapterNumberOf(b, 0))
}

export function ResetConfirmDialog({ chapter, chapters, busy, onCancel, onConfirm }: Props) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const index = chapters.findIndex((c) => c.id === chapter.id)
  const number = chapterNumberOf(chapter, Math.max(0, index))
  const later = dependentLaterChapters(chapter, chapters)
  const pickGated = later.filter((c) => c.requiredTomorrowPick)

  useEffect(() => {
    cancelRef.current?.focus()
  }, [])

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      if (!busy) onCancel()
      return
    }
    if (event.key !== 'Tab') return
    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled])')
    if (!focusable || !focusable.length) return
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  return (
    <div
      className="sheet-backdrop reset-backdrop"
      role="presentation"
      data-testid="reset-confirm-backdrop"
      onClick={(event) => {
        event.stopPropagation()
        if (event.target === event.currentTarget && !busy) onCancel()
      }}
    >
      <div
        ref={dialogRef}
        className="reset-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reset-confirm-title"
        aria-describedby="reset-confirm-body"
        data-testid="reset-confirm-dialog"
        onKeyDown={onKeyDown}
        onClick={(event) => event.stopPropagation()}
      >
        <p className="eyebrow">Please check before resetting</p>
        <h2 id="reset-confirm-title">Reset {chapter.childName}’s Chapter {number}?</h2>
        <div id="reset-confirm-body" className="reset-dialog-body">
          <dl className="reset-facts">
            <dt>Reader</dt>
            <dd data-testid="reset-reader">{chapter.childName} / {chapter.chineseName}</dd>
            <dt>Chapter</dt>
            <dd data-testid="reset-chapter">{chapterLabel(chapter, Math.max(0, index))}</dd>
          </dl>
          <p><strong>This will clear, for this chapter only:</strong></p>
          <ul className="reset-clears" data-testid="reset-clears">
            <li>Reading progress (the page they were on)</li>
            <li>The mid-chapter branch choice and any written reason</li>
            <li>The Tomorrow pick</li>
            <li>Stumble words and recall results</li>
          </ul>
          <p className="reset-scope" data-testid="reset-scope">
            It clears them <strong>on this device AND in the cloud, across all devices</strong> (phones, iPads, laptops and both site links).
          </p>
          {later.length ? (
            <p className="reset-caution" data-testid="reset-caution">
              Caution: later chapters depend on this one
              {pickGated.length ? ' and its Tomorrow pick' : ''}: {later.map((c) => chapterLabel(c)).join('; ')}.
              Resetting Chapter {number} may re-lock {later.length === 1 ? 'that chapter' : 'those chapters'} until Chapter {number} is finished again.
              Their own saved progress is not deleted.
            </p>
          ) : null}
          <p>The cloud keeps a record that a reset happened. This cannot be undone from the app.</p>
        </div>
        <div className="reset-actions">
          <button ref={cancelRef} type="button" className="primary-btn reset-cancel" data-testid="reset-cancel" onClick={onCancel} disabled={busy}>
            Cancel, keep progress
          </button>
          <button type="button" className="ghost-btn reset-confirm" data-testid="reset-confirm" onClick={onConfirm} disabled={busy}>
            {busy ? 'Resetting...' : `Confirm reset of Chapter ${number}`}
          </button>
        </div>
      </div>
    </div>
  )
}
