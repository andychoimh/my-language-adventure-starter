// The readers on this family's bookshelf, derived from the chapter catalog.
// Add or replace readers in src/data/chapters/index.ts only; routes, the shelf, progress sync,
// and the tests all read this list, so one reader or several readers all work.
import { chaptersByProfile } from './chapters/index'
import { ART_FILES } from '../components/Illustrations'
import type { Chapter, ProfileId } from '../types'

export type ReaderStyle = 'older' | 'younger'

export type ReaderShelfEntry = {
  id: ProfileId
  nickname: string
  storyLanguageName: string
  kicker: string
  title: string
  coverSrc: string
  style: ReaderStyle
}

export const READER_IDS: ProfileId[] = Object.keys(chaptersByProfile).filter((id) => (chaptersByProfile[id] ?? []).length > 0)

export function isReaderId(id: unknown): id is ProfileId {
  return typeof id === 'string' && READER_IDS.includes(id)
}

/** Younger readers get the larger early-primary type; everyone else gets the older-reader layout. */
export function readerStyle(id: ProfileId): ReaderStyle {
  const first: Chapter | undefined = chaptersByProfile[id]?.[0]
  const label = `${first?.ageLabel ?? ''} ${first?.levelLabel ?? ''}`
  return /early|younger|\bage\s*[5-8]\b|\b[5-8]\s*to\s*[5-8]\b|\bp[12]\b/i.test(label) ? 'younger' : 'older'
}

export function isYoungerReader(id: ProfileId): boolean {
  return readerStyle(id) === 'younger'
}

const DEMO_KICKERS: Record<string, string> = {
  lammy: 'Older reader · Demo story',
  piggy: 'Younger reader · Demo story',
}

export const READERS: ReaderShelfEntry[] = READER_IDS.map((id) => {
  const first = chaptersByProfile[id][0]
  return {
    id,
    nickname: first.childName,
    storyLanguageName: first.chineseName,
    kicker: DEMO_KICKERS[id] ?? first.ageLabel,
    title: first.title,
    coverSrc: ART_FILES[first.coverArt] ?? `/illustrations/${first.coverArt}.webp`,
    style: readerStyle(id),
  }
})
