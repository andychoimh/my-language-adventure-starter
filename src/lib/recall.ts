import type { Chapter, ProfileProgress } from '../types'
import { shuffle } from './text'

export function pickRecallWords(chapter: Chapter, progress: ProfileProgress, count: number): string[] {
  const tapped = Object.values(progress.stumble)
    .sort((a, b) => b.count - a.count || b.lastAt - a.lastAt)
    .map((entry) => entry.text)
    .filter((word) => chapter.lexicon[word] && word.length >= 1)

  const picked: string[] = []
  for (const word of tapped) {
    if (!picked.includes(word)) picked.push(word)
    if (picked.length >= count) return picked
  }
  for (const word of chapter.keyWords) {
    if (!picked.includes(word) && chapter.lexicon[word]) picked.push(word)
    if (picked.length >= count) return picked
  }
  return picked
}

export function optionsForWord(chapter: Chapter, word: string, pool: string[]): string[] {
  const distractors = pool.filter((item) => item !== word && chapter.lexicon[item])
  const extras = Object.keys(chapter.lexicon).filter(
    (item) => item !== word && item.length >= 2 && !distractors.includes(item),
  )
  const choices = [...new Set([word, ...distractors, ...extras])].slice(0, 3)
  return shuffle(choices, word + pool.join(''))
}
