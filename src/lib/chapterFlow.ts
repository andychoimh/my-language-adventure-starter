import type { Chapter, Phase, ProfileProgress } from '../types'

// Arc-first chapter flow helpers.
// A mid-chapter fork is optional: without one, the shared scenes flow straight to the recap.
// An end-of-chapter Tomorrow choice is optional: without one, the chapter flows on linearly.

export function hasFork(chapter: Pick<Chapter, 'fork'>): boolean {
  return Boolean(chapter.fork && chapter.fork.choices?.length)
}

export function hasTomorrowChoices(chapter: Pick<Chapter, 'chapter2Choices'>): boolean {
  return Boolean(chapter.chapter2Choices && chapter.chapter2Choices.length)
}

/** Page shown after the last shared scene. */
export function phaseAfterSharedScenes(chapter: Pick<Chapter, 'fork'>): Phase {
  return hasFork(chapter) ? 'fork' : 'recap'
}

/** Page shown after the recall quiz. */
export function phaseAfterRecall(chapter: Pick<Chapter, 'chapter2Choices'>): Phase {
  return hasTomorrowChoices(chapter) ? 'tomorrow' : 'diligence'
}

/**
 * Make saved progress safe for the current flow.
 * Older saves may sit on the removed written-reason gate: send them into the chosen branch,
 * or back to the choice page when no branch was picked. Phases that no longer exist for a
 * chapter without a fork or without Tomorrow choices are redirected too.
 */
export function normalizeProgress<T extends Pick<ProfileProgress, 'phase' | 'pendingChoiceId' | 'chosenBranchId' | 'branchSceneIndex'>>(chapter: Chapter, progress: T): T {
  let next = progress
  const fork = hasFork(chapter)
  if ((next.phase as string) === 'gate') {
    const branchId = next.chosenBranchId ?? next.pendingChoiceId
    if (branchId && chapter.branches[branchId]) {
      next = { ...next, phase: 'branch', chosenBranchId: branchId, branchSceneIndex: next.chosenBranchId ? next.branchSceneIndex : 0 }
    } else {
      next = { ...next, phase: fork ? 'fork' : 'recap' }
    }
  }
  if (!fork && (next.phase === 'fork' || next.phase === 'branch')) {
    next = { ...next, phase: 'recap' }
  }
  if (next.phase === 'branch' && next.chosenBranchId && !chapter.branches[next.chosenBranchId]) {
    next = { ...next, phase: fork ? 'fork' : 'recap' }
  }
  if (!hasTomorrowChoices(chapter) && ((next.phase as string) === 'tomorrow' || (next.phase as string) === 'close')) {
    next = { ...next, phase: 'diligence' }
  }
  return next
}

/** Next chapter in a linear arc: explicit nextChapterId, else the next visible chapter in story order. */
export function linearNextChapterId(chapter: Chapter, visible: Chapter[]): string | null {
  if (chapter.nextChapterId && visible.some((c) => c.id === chapter.nextChapterId)) return chapter.nextChapterId
  const index = visible.findIndex((c) => c.id === chapter.id)
  if (index < 0) return null
  return visible[index + 1]?.id ?? null
}
