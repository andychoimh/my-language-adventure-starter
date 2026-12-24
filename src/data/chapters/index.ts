import type { Chapter, ProfileId } from '../../types'
import { filterVisibleChapters, type ProgressByChapterId } from '../../lib/chapterVisibility'
import { lammyChapter1 } from './lammy-ch1'
import { lammyChapter2 } from './lammy-ch2'
import { lammyChapter3 } from './lammy-ch3'
import { lammyChapter4 } from './lammy-ch4'
import { piggyChapter1 } from './piggy-ch1'
import { piggyChapter2 } from './piggy-ch2'
import { piggyChapter3 } from './piggy-ch3'
import { piggyChapter4 } from './piggy-ch4'

// Demo readers for the template: Lammy (older reader) and Piggy (younger reader).
// A family's own AI replaces these sample chapters with Chapter 1 written for each real reader.
export const chaptersByProfile: Record<ProfileId, Chapter[]> = {
  lammy: [lammyChapter1, lammyChapter2, lammyChapter3, lammyChapter4],
  piggy: [piggyChapter1, piggyChapter2, piggyChapter3, piggyChapter4],
}

export const chapters: Record<ProfileId, Chapter> = {
  lammy: lammyChapter1,
  piggy: piggyChapter1,
}

export function getChapters(profile: ProfileId): Chapter[] {
  return chaptersByProfile[profile]
}

/**
 * Chapters this reader may see, in story order.
 * Branch variants appear only when the parent chapter's saved tomorrow pick matches requiredTomorrowPick.
 * Chapters without requiredTomorrowPick always appear, unless their parent chapter is itself hidden.
 */
export function getVisibleChaptersForReader(reader: ProfileId, progressByChapterId: ProgressByChapterId): Chapter[] {
  return filterVisibleChapters(chaptersByProfile[reader], progressByChapterId)
}

export function getChapter(profile: ProfileId, chapterId?: string): Chapter {
  const list = chaptersByProfile[profile]
  if (chapterId) {
    const found = list.find((c) => c.id === chapterId)
    if (found) return found
  }
  return list[list.length - 1] ?? chapters[profile]
}
