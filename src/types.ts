// Any reader id listed in src/data/chapters/index.ts (chaptersByProfile). The template ships
// the demo readers lammy and piggy; a family's own readers use their own ids.
export type ProfileId = string

export type WordInfo = {
  pinyin: string
  english: string
  gloss: string
  twist?: string
}

export type Segment =
  | { kind: 'word'; text: string }
  | { kind: 'punct'; text: string }

export type Scene = {
  id: string
  title: string
  art: string
  paragraphs: Segment[][]
}

export type Choice = {
  id: string
  label: string
  detail: string
  /** Brief, concrete hint about the trade-off or likely direction of this path (tappable Chinese). */
  ramification?: string
  /** Short English helper shown under the ramification hint. */
  ramificationEn?: string
}

export type Cliffhanger = {
  id: string
  title: string
  blurb: string
  /** Brief, concrete hint about where this direction leads (tappable Chinese). */
  ramification?: string
  /** Short English helper shown under the ramification hint. */
  ramificationEn?: string
}

export type Chapter = {
  id: string
  chapterNumber?: number
  profile: ProfileId
  childName: string
  chineseName: string
  ageLabel: string
  levelLabel: string
  title: string
  subtitle: string
  coverArt: string
  /** Chapter whose Tomorrow pick decides whether this chapter is shown (branch-aware pre-generation). */
  parentChapterId?: string
  /** Show this chapter only when the parent chapter's saved tomorrowPick equals this id. Absent means always show. */
  requiredTomorrowPick?: string
  /** Age-tiered Han character budget for each full reading path (shared scenes plus one branch). Absent means the legacy per-reader range. */
  targetCharRange?: [number, number]
  /** Earlier stumble words deliberately woven back into this chapter (spaced recycling, 3 to 5). */
  recycledStumbleWords?: string[]
  lexicon: Record<string, WordInfo>
  keyWords: string[]
  scenesBeforeFork: Scene[]
  /** Optional mid-chapter choice. Omit it when the chapter has no real turning point; shared scenes then flow to the recap. */
  fork?: {
    title: string
    prompt: string
    choices: [Choice, Choice]
  }
  branches: Record<string, Scene[]>
  decision: {
    mode: 'spoken' | 'written'
    prompt: string
    starters: string[]
    minHanChars: number
  }
  recallIntro: string
  offlinePrompt: string
  offlineStampHint: string
  stumpPrompt: string
  /** Optional end-of-chapter direction choice. Omit it inside a multi-chapter arc with no turning point here. */
  chapter2Choices?: Cliffhanger[]
  /** For a linear chapter without Tomorrow choices: the chapter that follows. Defaults to the next visible chapter. */
  nextChapterId?: string
  /** Marks this chapter as the end of a decision-point-bounded segment even without Tomorrow choices. Chapters with chapter2Choices are always segment ends. */
  segmentEnd?: boolean
}

export type StumbleEntry = {
  text: string
  count: number
  lastAt: number
}

export type Phase =
  | 'cover'
  | 'scene'
  | 'fork'
  | 'gate'
  | 'branch'
  | 'recap'
  | 'recall'
  | 'close'
  | 'tomorrow'
  | 'diligence'
  | 'finish'

export type RecallResult = {
  word: string
  correct: boolean
  attempts: number
}

export type ProfileProgress = {
  version: 1
  chapterId: string
  phase: Phase
  sceneIndex: number
  branchSceneIndex: number
  pendingChoiceId: string | null
  chosenBranchId: string | null
  decisionText: string
  decisionUnlocked: boolean
  parentOverride: boolean
  stumble: Record<string, StumbleEntry>
  recallWords: string[]
  recallResults: RecallResult[]
  recallDone: boolean
  tomorrowChoiceId: string | null
  /** PD-018: how the Tomorrow pick was locked. 'surprise' when the reader tapped Surprise me tomorrow. Missing on older saves, which count as 'chosen'. */
  choiceMode?: 'surprise' | 'chosen' | null
  stamps: {
    firstTryBrave: boolean
    stumbleBuster: boolean
    screenShutTeacher: boolean
    offlineBuilder: boolean
  }
  pinyinHints: boolean
  completedAt: number | null
  updatedAt: number
}
