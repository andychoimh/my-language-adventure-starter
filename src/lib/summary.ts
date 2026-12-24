import type { Chapter, ProfileProgress } from '../types'

export function buildChapter2Summary(chapter: Chapter, progress: ProfileProgress): string {
  const chNum = chapter.chapterNumber ?? 1
  const nextNum = chNum + 1
  const stumble = Object.values(progress.stumble).sort((a, b) => b.count - a.count)
  const choice = chapter.fork?.choices.find((item) => item.id === (progress.chosenBranchId ?? progress.pendingChoiceId))
  const tomorrow = chapter.chapter2Choices?.find((item) => item.id === progress.tomorrowChoiceId)
  const recall = progress.recallResults
    .map((result) => `${result.word}: ${result.correct ? 'correct' : 'needed another try'} (${result.attempts} attempt${result.attempts === 1 ? '' : 's'})`)
    .join('\n')

  const stumbleLines = stumble.length
    ? stumble.map((entry) => {
        const info = chapter.lexicon[entry.text]
        return `- ${entry.text} (${info?.pinyin ?? '?'}) x${entry.count}: ${info?.english ?? ''}`
      })
    : ['- None tapped. Use the chapter key words instead.']

  const weave = (stumble.length ? stumble.map((entry) => entry.text) : chapter.keyWords).slice(0, 6)

  return [
    `# Chapter ${nextNum} brief: ${chapter.childName} (${chapter.chineseName})`,
    '',
    `Profile: /${chapter.profile}`,
    `Chapter ${chNum}: ${chapter.title}`,
    `Level: ${chapter.levelLabel}`,
    '',
    `## Stumble words to weave into Chapter ${nextNum}`,
    ...stumbleLines,
    '',
    '## Decision gate',
    `Choice: ${choice ? choice.label : 'not chosen yet'}`,
    `Explanation: ${progress.decisionText.trim() || (progress.parentOverride ? 'Parent confirmed the reason was explained in Chinese.' : 'No written explanation saved.')}`,
    '',
    '## Recall',
    recall || 'Recall not finished yet.',
    '',
    '## Tomorrow cliffhanger',
    tomorrow ? `${tomorrow.title}: ${tomorrow.blurb}` : `No Chapter ${nextNum} direction chosen yet.`,
    '',
    `## Prompt for Chapter ${nextNum}`,
    `Write Chapter ${nextNum} for ${chapter.childName} at ${chapter.levelLabel}. Continue from the chosen branch "${choice?.label ?? 'unknown'}".`,
    `Follow the Chapter ${nextNum} direction: ${tomorrow?.title ?? 'parent to choose'}.`,
    `Weave in these exact words naturally, with the same tap-to-lookup support: ${weave.join('、')}.`,
    'Keep the two-lane rules: lookup is free, the mid-chapter choice stays locked until the child explains why in Chinese, and the chapter ends with a screen-shut close.',
  ].join('\n')
}
