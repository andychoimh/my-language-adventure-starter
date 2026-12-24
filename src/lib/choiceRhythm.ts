// PD-018: "Surprise me tomorrow" vs "Let me choose the path" gate, plus the adaptive
// 1 to 3 chapter choice rhythm. Everything here is privacy-minimal: only 'surprise' or
// 'chosen' per decision point, a one-tap check-in answer, and the parent's rhythm override.
// No names, no free text. Stored on this device only.

import type { ProfileId, ProfileProgress } from '../types'

export type ChoiceMode = 'surprise' | 'chosen'
export type CadenceAnswer = 'more-choices' | 'just-right' | 'more-story' | 'skip'
export type RhythmOverride = 'auto' | 'more-choices' | 'balanced' | 'more-story'
export type RhythmLean = 'more-choices' | 'balanced' | 'more-story'

export type CheckIn = { chapterId: string; answer: CadenceAnswer; at: number }
export type ReaderRhythm = { override: RhythmOverride; checkIns: CheckIn[] }

const RHYTHM_PREFIX = 'storybook-home-v1:choice-rhythm:'
const PROGRESS_PREFIX = 'storybook-home-v1:'

export const RHYTHM_OVERRIDES: { id: RhythmOverride; label: string; hint: string }[] = [
  { id: 'auto', label: 'Auto (learns from reader)', hint: 'Follows how your reader uses the gate and the little check-ins.' },
  { id: 'more-choices', label: 'More choices (1 to 2 chapters)', hint: 'Choice points come sooner, every 1 to 2 chapters.' },
  { id: 'balanced', label: 'Balanced (1 to 3 chapters)', hint: 'Choice points every 1 to 3 chapters.' },
  { id: 'more-story', label: 'More story first (2 to 3 chapters)', hint: 'Longer story stretches, choice points every 2 to 3 chapters.' },
]

export const LEAN_LABELS: Record<RhythmLean, string> = {
  'more-choices': 'More choices (1 to 2 chapters)',
  balanced: 'Balanced (1 to 3 chapters)',
  'more-story': 'More story first (2 to 3 chapters)',
}

/** Suggested chapters per segment inside the 1 to 3 chapter band. */
export const LEAN_SEGMENT: Record<RhythmLean, { min: number; max: number; suggested: number }> = {
  'more-choices': { min: 1, max: 2, suggested: 2 },
  balanced: { min: 1, max: 3, suggested: 2 },
  'more-story': { min: 2, max: 3, suggested: 3 },
}

function hashString(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/**
 * Pick one real allowed Tomorrow choice for "Surprise me tomorrow".
 * Seeded by reader and chapter, so it is stable if the page reloads, and always one of the
 * chapter's own choice ids, so allowlists, segment generation and webhooks keep working.
 */
export function surprisePickFor(reader: string, chapterId: string, choiceIds: string[]): string | null {
  const ids = choiceIds.filter((id) => typeof id === 'string' && id.trim())
  if (!ids.length) return null
  return ids[hashString(reader + ':' + chapterId + ':surprise') % ids.length]
}

/** Mode of a locked pick. Older saves locked before PD-018 count as 'chosen'. */
export function lockedChoiceMode(progress: Pick<ProfileProgress, 'tomorrowChoiceId' | 'choiceMode'>): ChoiceMode | null {
  if (!progress.tomorrowChoiceId) return null
  return progress.choiceMode === 'surprise' ? 'surprise' : 'chosen'
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

export function loadRhythm(reader: string): ReaderRhythm {
  const stored = readJson<Partial<ReaderRhythm> | null>(RHYTHM_PREFIX + reader, null)
  const override = stored && RHYTHM_OVERRIDES.some((o) => o.id === stored.override) ? (stored.override as RhythmOverride) : 'auto'
  const checkIns = Array.isArray(stored?.checkIns)
    ? stored!.checkIns.filter((c): c is CheckIn => Boolean(c && typeof c.chapterId === 'string' && typeof c.answer === 'string'))
    : []
  return { override, checkIns }
}

function saveRhythm(reader: string, rhythm: ReaderRhythm) {
  try {
    localStorage.setItem(RHYTHM_PREFIX + reader, JSON.stringify(rhythm))
  } catch {
    // ignore
  }
}

export function saveRhythmOverride(reader: string, override: RhythmOverride) {
  saveRhythm(reader, { ...loadRhythm(reader), override })
}

export function recordCheckIn(reader: string, chapterId: string, answer: CadenceAnswer) {
  const rhythm = loadRhythm(reader)
  const checkIns = rhythm.checkIns.filter((c) => c.chapterId !== chapterId)
  checkIns.push({ chapterId, answer, at: Date.now() })
  saveRhythm(reader, { ...rhythm, checkIns: checkIns.slice(-20) })
}

export function checkInFor(reader: string, chapterId: string): CadenceAnswer | null {
  return loadRhythm(reader).checkIns.find((c) => c.chapterId === chapterId)?.answer ?? null
}

/** Every saved chapter record for one reader on this device. */
export function loadReaderRecords(reader: string): ProfileProgress[] {
  const out: ProfileProgress[] = []
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)
      if (!key || !key.startsWith(PROGRESS_PREFIX + reader)) continue
      const rest = key.slice((PROGRESS_PREFIX + reader).length)
      if (rest !== '' && !rest.startsWith(':')) continue
      try {
        const parsed = JSON.parse(localStorage.getItem(key) ?? 'null') as ProfileProgress | null
        if (parsed && parsed.version === 1 && typeof parsed.chapterId === 'string') out.push(parsed)
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
  return out
}

/** Locked decision points for a reader, oldest first. */
export function lockedDecisionPoints(records: Pick<ProfileProgress, 'chapterId' | 'tomorrowChoiceId' | 'choiceMode' | 'updatedAt'>[]) {
  return records
    .filter((r) => Boolean(r.tomorrowChoiceId))
    .sort((a, b) => (a.updatedAt ?? 0) - (b.updatedAt ?? 0))
    .map((r) => ({ chapterId: r.chapterId, mode: lockedChoiceMode(r) as ChoiceMode }))
}

/**
 * Show the gentle check-in after every 2nd locked decision point (2nd, 4th, ...),
 * counting this chapter's lock.
 */
export function shouldOfferCheckIn(lockedCount: number): boolean {
  return lockedCount >= 2 && lockedCount % 2 === 0
}

/**
 * The reader's current lean. Parent override wins. Otherwise weigh check-in answers
 * (stronger signal) and passive gate modes from the last few decision points.
 */
export function computeLean(override: RhythmOverride, modes: ChoiceMode[], checkIns: CadenceAnswer[]): RhythmLean {
  if (override !== 'auto') return override
  let score = 0
  for (const mode of modes.slice(-6)) score += mode === 'surprise' ? 1 : -1
  for (const answer of checkIns.filter((a) => a !== 'skip').slice(-4)) {
    if (answer === 'more-story') score += 2
    if (answer === 'more-choices') score -= 2
  }
  if (score >= 2) return 'more-story'
  if (score <= -2) return 'more-choices'
  return 'balanced'
}

export function readerLean(reader: ProfileId | string): { lean: RhythmLean; rhythm: ReaderRhythm; lockedCount: number; modes: ChoiceMode[] } {
  const rhythm = loadRhythm(reader)
  const modes = lockedDecisionPoints(loadReaderRecords(reader)).map((d) => d.mode)
  const lean = computeLean(rhythm.override, modes, rhythm.checkIns.map((c) => c.answer))
  return { lean, rhythm, lockedCount: modes.length, modes }
}
