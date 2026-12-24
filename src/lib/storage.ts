import type { ProfileId, ProfileProgress } from '../types'
import { helpersFor } from './familyConfig'
import { READER_IDS } from '../data/readers'

const PREFIX = 'storybook-home-v1'

export function storageKey(profile: ProfileId, chapterId?: string): string {
  if (!chapterId || chapterId === `${profile}-ch1`) {
    return `${PREFIX}:${profile}`
  }
  return `${PREFIX}:${profile}:${chapterId}`
}

export function emptyProgress(chapterId: string): ProfileProgress {
  return {
    version: 1,
    chapterId,
    phase: 'cover',
    sceneIndex: 0,
    branchSceneIndex: 0,
    pendingChoiceId: null,
    chosenBranchId: null,
    decisionText: '',
    decisionUnlocked: false,
    parentOverride: false,
    stumble: {},
    recallWords: [],
    recallResults: [],
    recallDone: false,
    tomorrowChoiceId: null,
    choiceMode: null,
    stamps: {
      firstTryBrave: false,
      stumbleBuster: false,
      screenShutTeacher: false,
      offlineBuilder: false,
    },
    pinyinHints: false,
    completedAt: null,
    updatedAt: Date.now(),
  }
}

/** Empty progress for a chapter the reader has not opened yet, with the pinyin choice from /setup applied. */
export function freshProgress(profile: ProfileId, chapterId: string): ProfileProgress {
  return { ...emptyProgress(chapterId), pinyinHints: helpersFor(profile, READER_IDS).pinyinHints }
}

export function loadProgress(profile: ProfileId, chapterId: string): ProfileProgress {
  try {
    const raw = localStorage.getItem(storageKey(profile, chapterId))
    // A fresh chapter starts with the pinyin helper the parent chose in /setup (family-config.json).
    if (!raw) return freshProgress(profile, chapterId)
    const parsed = JSON.parse(raw) as ProfileProgress
    if (parsed.version !== 1 || parsed.chapterId !== chapterId) return freshProgress(profile, chapterId)
    // Older saves used one stacked closing page; continue on the split Tomorrow page.
    if ((parsed.phase as string) === 'close') parsed.phase = 'tomorrow'
    return { ...emptyProgress(chapterId), ...parsed, stamps: { ...emptyProgress(chapterId).stamps, ...parsed.stamps } }
  } catch {
    return freshProgress(profile, chapterId)
  }
}

export function saveProgress(profile: ProfileId, progress: ProfileProgress) {
  const next = { ...progress, updatedAt: Date.now() }
  localStorage.setItem(storageKey(profile, progress.chapterId), JSON.stringify(next))
  return next
}

export function clearProgress(profile: ProfileId, chapterId?: string) {
  localStorage.removeItem(storageKey(profile, chapterId))
}
