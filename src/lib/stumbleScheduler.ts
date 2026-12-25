// Spaced stumble-word scheduler for the rolling chapter pre-generation pipeline.
// Picks 3 to 5 earlier stumble words for each upcoming chapter, favouring words from the
// most recent completed chapter and words tapped often, and retiring a word once it has
// been recycled MAX_RECYCLES times or has already appeared in FADE_AFTER_CHAPTERS later chapters.

export const MIN_WORDS_PER_CHAPTER = 3
export const MAX_WORDS_PER_CHAPTER = 5
export const MAX_RECYCLES = 3
export const FADE_AFTER_CHAPTERS = 5

// Very common function words and names are not useful recycle targets.
const SKIP = new Set([
  '的', '了', '是', '在', '和', '有', '你', '我', '他', '她', '它', '不', '没', '也', '都', '就', '又', '很', '去', '来',
  '一', '这', '那', '吗', '呢', '吧', '着', '地', '得', '个', '上', '下', '里', '我们', '你们', '他们', '可以', '再',
  '虽然', '但是', '因为', '所以', '如果', '可是', '然后', '这个', '那个', '一个', '没有', '什么', '自己', '很小', '第一次', '慢慢来', '试一次', '还有', '就是', '不是', '已经',
  '小羊', '小猪', '阿乐', '团团',
])

export type StumbleSource = {
  chapterId: string
  chapterNumber: number
  words: string[]
}

export type RecycleHistory = {
  chapterId: string
  chapterNumber: number
  recycledStumbleWords: string[]
}

export type WordScore = {
  word: string
  score: number
  taps: number
  sourceChapter: string
  recycledCount: number
}

export function isRecyclable(word: string): boolean {
  const w = word.trim()
  if (!w || SKIP.has(w)) return false
  if (w.length < 2) return false
  return /[\u4e00-\u9fff]/.test(w)
}

export function scoreWords(sources: StumbleSource[], history: RecycleHistory[], targetChapterNumber: number): WordScore[] {
  const agg = new Map<string, { taps: number; latest: number; source: string }>()
  for (const source of sources) {
    const counts = new Map<string, number>()
    for (const raw of source.words) {
      const w = raw.trim()
      if (!isRecyclable(w)) continue
      counts.set(w, (counts.get(w) ?? 0) + 1)
    }
    for (const [w, taps] of counts) {
      const prev = agg.get(w)
      if (!prev || source.chapterNumber >= prev.latest) {
        agg.set(w, { taps: (prev?.taps ?? 0) + taps, latest: source.chapterNumber, source: source.chapterId })
      } else {
        prev.taps += taps
      }
    }
  }
  const out: WordScore[] = []
  for (const [word, info] of agg) {
    const recycledIn = history.filter((h) => h.recycledStumbleWords.includes(word))
    const recycledCount = recycledIn.length
    const firstSource = Math.min(...sources.filter((s) => s.words.includes(word)).map((s) => s.chapterNumber))
    if (recycledCount >= MAX_RECYCLES) continue
    if (targetChapterNumber - firstSource > FADE_AFTER_CHAPTERS) continue
    const recency = 1 / Math.max(1, targetChapterNumber - info.latest)
    const score = recency * 3 + Math.log2(1 + info.taps) - recycledCount * 1.5
    out.push({ word, score, taps: info.taps, sourceChapter: info.source, recycledCount })
  }
  return out.sort((a, b) => b.score - a.score || a.word.localeCompare(b.word, 'zh'))
}

/**
 * Allocate 3 to 5 words for each upcoming slot. Words used in an earlier slot of this batch
 * are pushed back so different words spread across chapters, and come round again only
 * after the pool has been used.
 */
export function allocateStumbleWords(
  sources: StumbleSource[],
  history: RecycleHistory[],
  slots: { chapterId: string; chapterNumber: number }[],
  perChapter = 4,
): Record<string, string[]> {
  const take = Math.min(MAX_WORDS_PER_CHAPTER, Math.max(MIN_WORDS_PER_CHAPTER, perChapter))
  const usedInBatch = new Map<string, number>()
  const result: Record<string, string[]> = {}
  const runningHistory = [...history]
  for (const slot of slots) {
    const ranked = scoreWords(sources, runningHistory, slot.chapterNumber)
    const fresh = ranked.filter((w) => !usedInBatch.has(w.word))
    const reused = ranked.filter((w) => usedInBatch.has(w.word)).sort((a, b) => (usedInBatch.get(a.word)! - usedInBatch.get(b.word)!))
    const chosen = [...fresh, ...reused].slice(0, Math.min(take, Math.max(MIN_WORDS_PER_CHAPTER, fresh.length || take))).map((w) => w.word)
    for (const w of chosen) usedInBatch.set(w, slot.chapterNumber)
    result[slot.chapterId] = chosen
    runningHistory.push({ chapterId: slot.chapterId, chapterNumber: slot.chapterNumber, recycledStumbleWords: chosen })
  }
  return result
}
