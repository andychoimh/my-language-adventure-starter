import type { Chapter } from '../types'

// Branch-aware chapter visibility for the rolling pre-generation pipeline.
// A chapter with requiredTomorrowPick is shown only when its parent chapter's saved
// tomorrow pick matches. A chapter without requiredTomorrowPick is shown whenever its
// parent chapter is shown (plain continuation), or always when it has no parent.

export type PickRecord = {
  tomorrowChoiceId?: string | null
  tomorrowPick?: string | null
}

export type ProgressByChapterId = Record<string, PickRecord | null | undefined>

export function pickOf(record: PickRecord | null | undefined): string | null {
  if (!record) return null
  return record.tomorrowChoiceId ?? record.tomorrowPick ?? null
}

export function filterVisibleChapters(list: Chapter[], progressByChapterId: ProgressByChapterId): Chapter[] {
  const byId = new Map(list.map((chapter) => [chapter.id, chapter]))
  const memo = new Map<string, boolean>()

  function visible(chapter: Chapter, trail: Set<string>): boolean {
    const cached = memo.get(chapter.id)
    if (cached !== undefined) return cached
    if (trail.has(chapter.id)) return false
    trail.add(chapter.id)
    let ok = true
    const parent = chapter.parentChapterId ? byId.get(chapter.parentChapterId) : undefined
    if (chapter.parentChapterId && parent && !visible(parent, trail)) ok = false
    if (ok && chapter.requiredTomorrowPick) {
      const parentPick = chapter.parentChapterId ? pickOf(progressByChapterId[chapter.parentChapterId]) : null
      if (parentPick !== chapter.requiredTomorrowPick) ok = false
    }
    trail.delete(chapter.id)
    memo.set(chapter.id, ok)
    return ok
  }

  return list.filter((chapter) => visible(chapter, new Set()))
}

export function chapterNumberOf(chapter: Chapter, fallbackIndex: number): number {
  if (chapter.chapterNumber) return chapter.chapterNumber
  const match = /-ch(\d+)/.exec(chapter.id)
  if (match) return Number(match[1])
  return fallbackIndex + 1
}

export function isProgressComplete(progress: { completedAt?: number | null; phase?: string } | null | undefined): boolean {
  if (!progress) return false
  if (progress.completedAt) return true
  return progress.phase === 'tomorrow' || progress.phase === 'diligence' || progress.phase === 'finish'
}
