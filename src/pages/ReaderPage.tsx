import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { scrollPageToTop } from '../lib/scrollPageToTop'
import { SHELF_PATH } from '../lib/siteMode'
import { Link } from 'react-router-dom'
import { ParentPanel } from '../components/ParentPanel'
import { SceneArt } from '../components/Illustrations'
import { StoryText } from '../components/StoryText'
import { TappableText, lookupWord } from '../components/TappableText'
import { WordCard } from '../components/WordCard'
import { getChapters, getVisibleChaptersForReader } from '../data/chapters'
import { chapterNumberOf, isProgressComplete, type ProgressByChapterId } from '../lib/chapterVisibility'
import { optionsForWord, pickRecallWords } from '../lib/recall'
import { speakMandarin } from '../lib/speech'
import { clearProgress, freshProgress, loadProgress, saveProgress } from '../lib/storage'
import { readerStyle, isYoungerReader, READER_IDS } from '../data/readers'
import { helpersFor } from '../lib/familyConfig'
import { hydrateReaderStateFromCloud, isChapterComplete, onProgressHydrated, trackChapterCompleted, trackChapterStarted } from '../lib/progressSync'
import { findArrivedNextChapter, startCatalogPolling, type Catalog } from '../lib/catalogPoll'
import { hasFork, hasTomorrowChoices, linearNextChapterId, normalizeProgress, phaseAfterRecall, phaseAfterSharedScenes } from '../lib/chapterFlow'
import { TomorrowChoiceGate } from '../components/TomorrowChoiceGate'
import type { Chapter, Phase, ProfileId, ProfileProgress, Scene } from '../types'

type Props = { profile: ProfileId }

type TrailIcon = 'book' | 'page' | 'fork' | 'talk' | 'path' | 'spark' | 'star' | 'chat' | 'moon'

type TrailStep = {
  id: string
  label: string
  icon: TrailIcon
}

function StepIcon({ icon }: { icon: TrailIcon }) {
  switch (icon) {
    case 'book':
      return (
        <svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true">
          <path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H16v14H6.5A2.5 2.5 0 0 0 4 18.5V4.5Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        </svg>
      )
    case 'page':
      return (
        <svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true">
          <circle cx="10" cy="10" r="4.5" fill="currentColor" />
        </svg>
      )
    case 'fork':
      return (
        <svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true">
          <path d="M10 17v-5M10 12 5 6M10 12l5-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )
    case 'talk':
      return (
        <svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true">
          <path d="M3 4.5h14v9H9l-4 3v-3H3Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        </svg>
      )
    case 'path':
      return (
        <svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true">
          <path d="M4 15c3-5 9-5 12-10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <circle cx="16" cy="5" r="2" fill="currentColor" />
        </svg>
      )
    case 'spark':
      return (
        <svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true">
          <path d="M11 2 5 11h5l-1 7 6-9h-5l1-7Z" fill="currentColor" />
        </svg>
      )
    case 'star':
      return (
        <svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true">
          <path d="m10 2 2.4 5 5.4.7-4 3.8 1 5.4L10 14.3 5.2 16.9l1-5.4-4-3.8 5.4-.7Z" fill="currentColor" />
        </svg>
      )
    case 'chat':
      return (
        <svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true">
          <circle cx="6" cy="10" r="1.8" fill="currentColor" />
          <circle cx="10" cy="10" r="1.8" fill="currentColor" />
          <circle cx="14" cy="10" r="1.8" fill="currentColor" />
        </svg>
      )
    case 'moon':
      return (
        <svg viewBox="0 0 20 20" width="13" height="13" aria-hidden="true">
          <path d="M14.5 13A6 6 0 0 1 7 5.5a6 6 0 1 0 7.5 7.5Z" fill="currentColor" />
        </svg>
      )
  }
}

function branchLength(chapter: Chapter): number {
  const lengths = Object.values(chapter.branches).map((scenes) => scenes.length)
  return lengths.length ? Math.max(1, ...lengths) : 0
}

function trailSteps(chapter: Chapter): TrailStep[] {
  const branchLen = branchLength(chapter)
  const fork = hasFork(chapter)
  return [
    { id: 'cover', label: 'Cover', icon: 'book' },
    ...chapter.scenesBeforeFork.map((s, idx) => ({ id: `scene-${idx}`, label: `Page ${idx + 1}: ${s.title}`, icon: 'page' as const })),
    ...(fork ? [{ id: 'fork', label: 'Choose the path', icon: 'fork' as const }] : []),
    ...(fork ? Array.from({ length: branchLen }, (_, idx) => ({ id: `branch-${idx}`, label: 'Your path', icon: 'path' as const })) : []),
    { id: 'recap', label: 'Recap', icon: 'book' },
    { id: 'recall', label: 'Recall', icon: 'spark' },
    ...(hasTomorrowChoices(chapter) ? [{ id: 'tomorrow', label: 'Tomorrow', icon: 'star' as const }] : []),
    { id: 'diligence', label: 'Surprise question', icon: 'chat' },
    { id: 'finish', label: 'Shut the screen', icon: 'moon' },
  ]
}

function trailActiveIndex(chapter: Chapter, progress: ProfileProgress): number {
  const shared = chapter.scenesBeforeFork.length
  const forkAt = 1 + shared
  const fork = hasFork(chapter)
  const branchLen = branchLength(chapter)
  const afterFork = fork ? forkAt + 1 : forkAt
  const steps = trailSteps(chapter)
  switch (progress.phase) {
    case 'scene':
      return 1 + progress.sceneIndex
    case 'fork':
      return forkAt
    case 'gate':
      return fork ? forkAt : forkAt
    case 'branch':
      return afterFork + progress.branchSceneIndex
    case 'recap':
      return afterFork + (fork ? branchLen : 0)
    case 'recall':
      return afterFork + (fork ? branchLen : 0) + 1
    case 'tomorrow':
    case 'close':
      return steps.length - (hasTomorrowChoices(chapter) ? 3 : 2)
    case 'diligence':
      return steps.length - 2
    case 'finish':
      return steps.length - 1
    default:
      return 0
  }
}

function PageTrail({ chapter, progress }: { chapter: Chapter; progress: ProfileProgress }) {
  const steps = trailSteps(chapter)
  const activeIndex = trailActiveIndex(chapter, progress)
  return (
    <nav className="page-trail" aria-label="Chapter progress" data-testid="page-trail">
      {steps.map((step, idx) => {
        const state = idx < activeIndex ? 'is-done' : idx === activeIndex ? 'is-now' : 'is-next'
        return (
          <span
            key={step.id}
            className={`trail-dot ${state}`}
            title={step.label}
            aria-current={idx === activeIndex ? 'step' : undefined}
          >
            <StepIcon icon={step.icon} />
          </span>
        )
      })}
    </nav>
  )
}

function PageNav({
  onPrev,
  onNext,
  nextLabel,
  nextDisabled,
  nextTestId,
}: {
  onPrev?: () => void
  onNext?: () => void
  nextLabel?: string
  nextDisabled?: boolean
  nextTestId?: string
}) {
  return (
    <div className="nav-row page-nav">
      {onPrev ? (
        <button type="button" className="ghost-btn nav-btn" data-testid="prev-page" onClick={onPrev}>
          <span className="nav-zh">← 上一页</span>
          <span className="nav-en">Previous</span>
        </button>
      ) : (
        <span />
      )}
      {onNext ? (
        <button type="button" className="primary-btn nav-btn" data-testid={nextTestId ?? 'next-page'} disabled={nextDisabled} onClick={onNext}>
          <span className="nav-zh">{nextLabel ?? '下一页'} →</span>
          <span className="nav-en">Next</span>
        </button>
      ) : null}
    </div>
  )
}

type TapProps = {
  lexicon: Chapter['lexicon']
  showPinyin: boolean
  tapped: Record<string, number>
  onWordTap: (word: string) => void
}

/** Choice badge letters: A, B, C, ... for any number of choices. */
function choiceLetter(idx: number): string {
  return String.fromCharCode(65 + idx)
}

function RamificationHint({ zh, en, ...tap }: { zh?: string; en?: string } & TapProps) {
  if (!zh && !en) return null
  return (
    <span className="ramification" data-testid="ramification">
      <span className="ramification-label">可能的结果 · What may happen</span>
      {zh ? (
        <span className="ramification-zh">
          <TappableText text={zh} {...tap} />
        </span>
      ) : null}
      {en ? <span className="ramification-en">{en}</span> : null}
    </span>
  )
}

/**
 * Choice card: the text area holds tappable words for lookup, and only the separate
 * action button commits the choice, so looking a word up never picks a path by accident.
 */
function ChoiceCard({
  letter,
  picked,
  pickAttrs,
  pickZh,
  pickEn,
  onPick,
  children,
}: {
  letter: string
  picked: boolean
  pickAttrs: Record<string, string>
  pickZh: string
  pickEn: string
  onPick: () => void
  children: ReactNode
}) {
  return (
    <div className={`choice-btn big-choice choice-card${picked ? ' is-picked' : ''}`} data-choice-card={Object.values(pickAttrs)[0]}>
      <span className="choice-letter" aria-hidden="true">{letter}</span>
      <span className="choice-copy">{children}</span>
      <button type="button" className="primary-btn choice-pick-btn" {...pickAttrs} onClick={onPick}>
        <span className="nav-zh">{pickZh}</span>
        <span className="nav-en">{pickEn}</span>
      </button>
    </div>
  )
}

function LeftPlate({ art, title, caption }: { art: string; title: string; caption: string }) {
  return (
    <div className="book-left left-plate" aria-hidden={false}>
      <div className="plate-frame">
        <SceneArt name={art} title={title} />
      </div>
      <p className="plate-caption">{caption}</p>
    </div>
  )
}

// Load saved progress and make it safe for the current flow (old saves may sit on the removed written-reason gate).
function loadChapterProgress(profile: ProfileId, chapter: Chapter): ProfileProgress {
  return normalizeProgress(chapter, loadProgress(profile, chapter.id))
}

function readAllProgress(profile: ProfileId, ids: string[], chapters: Chapter[] = []): ProgressByChapterId {
  const out: ProgressByChapterId = {}
  for (const id of ids) {
    const chapter = chapters.find((c) => c.id === id)
    out[id] = chapter ? loadChapterProgress(profile, chapter) : loadProgress(profile, id)
  }
  return out
}

const OPEN_CHAPTER_KEY = 'storybook-home-v1:open-chapter'

// After the "Chapter N is ready" button reloads the page, open the chapter it asked for.
function takeRequestedChapter(profile: ProfileId, visible: Chapter[]): string | null {
  try {
    const key = `${OPEN_CHAPTER_KEY}:${profile}`
    // An explicit ?chapter=<id> in the link wins over the ready-button request.
    const fromUrl = new URLSearchParams(window.location.search).get('chapter')
    const wanted = fromUrl ?? sessionStorage.getItem(key)
    if (fromUrl) sessionStorage.removeItem(key)
    if (!wanted) return null
    sessionStorage.removeItem(key)
    return visible.some((c) => c.id === wanted) ? wanted : null
  } catch {
    return null
  }
}

// Open the earliest visible chapter the reader has not finished yet, else the latest visible one.
function pickStartChapter(visible: Chapter[], progressByChapterId: ProgressByChapterId, profile: ProfileId): string {
  void profile
  const unfinished = visible.find((c) => !isProgressComplete(progressByChapterId[c.id] as { completedAt?: number | null; phase?: string } | null))
  return (unfinished ?? visible[visible.length - 1]).id
}

export function ReaderPage({ profile }: Props) {
  const youngerReader = isYoungerReader(profile)
  const helpers = helpersFor(profile, READER_IDS)
  const allChapters = getChapters(profile)
  const [progressByChapterId, setProgressByChapterId] = useState<ProgressByChapterId>(() => readAllProgress(profile, allChapters.map((c) => c.id), allChapters))
  const visibleChapters = getVisibleChaptersForReader(profile, progressByChapterId)
  const profileChapters = visibleChapters.length ? visibleChapters : [allChapters[0]]
  const [requestedChapterId] = useState<string | null>(() => takeRequestedChapter(profile, allChapters))
  const [selectedChapterId, setSelectedChapterId] = useState<string>(() => requestedChapterId ?? pickStartChapter(profileChapters, progressByChapterId, profile))
  // True when this page load asked for one specific chapter (ready button or ?chapter=...).
  const explicitChapterRef = useRef(requestedChapterId !== null)
  // True once the reader taps, clicks or types on this page, so a late cloud read-back never yanks them away.
  const interactedRef = useRef(false)
  const chapter = profileChapters.find((c) => c.id === selectedChapterId) ?? profileChapters[profileChapters.length - 1]
  const chapterIndex = profileChapters.findIndex((c) => c.id === chapter.id)
  const chapterNumber = chapterNumberOf(chapter, Math.max(0, chapterIndex))
  const nextChapter = chapterIndex >= 0 ? profileChapters[chapterIndex + 1] : undefined
  const nextChapterNumber = nextChapter ? chapterNumberOf(nextChapter, chapterIndex + 1) : chapterNumber + 1

  const [progress, setProgress] = useState<ProfileProgress>(() => loadChapterProgress(profile, chapter))
  const [activeWord, setActiveWord] = useState<string | null>(null)
  const [parentOpen, setParentOpen] = useState(false)
  const [recallIndex, setRecallIndex] = useState(0)
  const [recallPick, setRecallPick] = useState<string | null>(null)
  const [recallFeedback, setRecallFeedback] = useState('')
  const [recallSolved, setRecallSolved] = useState(false)
  const [liveCatalog, setLiveCatalog] = useState<Catalog | null>(null)

  // Waiting state: the child picked a Tomorrow direction, but the matching next chapter is not in this bundle yet.
  const onTomorrowPage = progress.phase === 'tomorrow' || progress.phase === 'close'
  const waitingForNextChapter = onTomorrowPage && Boolean(progress.tomorrowChoiceId) && !nextChapter

  useEffect(() => {
    if (!waitingForNextChapter) return
    return startCatalogPolling((catalog) => setLiveCatalog(catalog))
  }, [waitingForNextChapter, chapter.id])

  const arrivedNextChapter = waitingForNextChapter
    ? findArrivedNextChapter(liveCatalog, profile, chapter.id, chapterNumber, allChapters, progressByChapterId as Parameters<typeof findArrivedNextChapter>[5])
    : null

  function openArrivedChapter(chapterId: string) {
    try {
      sessionStorage.setItem(`${OPEN_CHAPTER_KEY}:${profile}`, chapterId)
    } catch {
      // ignore
    }
    window.location.reload()
  }

  useEffect(() => {
    scrollPageToTop()
  }, [progress.phase, progress.sceneIndex, progress.branchSceneIndex, recallIndex, selectedChapterId])

  useEffect(() => {
    const mark = () => {
      interactedRef.current = true
    }
    window.addEventListener('pointerdown', mark, true)
    window.addEventListener('keydown', mark, true)
    return () => {
      window.removeEventListener('pointerdown', mark, true)
      window.removeEventListener('keydown', mark, true)
    }
  }, [])

  // Cloud read-back: finished chapters from other devices or the other site link were merged
  // into localStorage. Re-read progress, and on a fresh device (nothing saved here before)
  // open the newest unlocked unread chapter, unless a chapter was asked for or the reader
  // already started doing something.
  useEffect(() => {
    let cancelled = false
    const apply = (fresh: boolean) => {
      if (cancelled) return
      const map = readAllProgress(profile, allChapters.map((c) => c.id), allChapters)
      setProgressByChapterId(map)
      const visible = getVisibleChaptersForReader(profile, map)
      const list = visible.length ? visible : [allChapters[0]]
      if (fresh && !explicitChapterRef.current && !interactedRef.current) {
        const target = pickStartChapter(list, map, profile)
        const targetChapter = allChapters.find((c) => c.id === target)
        setSelectedChapterId(target)
        setProgress(targetChapter ? loadChapterProgress(profile, targetChapter) : loadProgress(profile, target))
        setActiveWord(null)
        setRecallIndex(0)
        setRecallPick(null)
        setRecallFeedback('')
        setRecallSolved(false)
        return
      }
      if (!interactedRef.current) {
        const current = allChapters.find((c) => c.id === selectedChapterId)
        setProgress(current ? loadChapterProgress(profile, current) : loadProgress(profile, selectedChapterId))
      }
    }
    const unsubscribe = onProgressHydrated((result) => {
      if (!result.changedReaders.includes(profile)) return
      apply(result.freshReaders.includes(profile))
    })
    // Covers a read-back that finished before this page mounted.
    hydrateReaderStateFromCloud().then((result) => {
      if (!result.changedReaders.includes(profile)) return
      apply(result.freshReaders.includes(profile))
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile])

  function switchChapter(nextId: string) {
    if (nextId === selectedChapterId) return
    setSelectedChapterId(nextId)
    const nextChapterData = allChapters.find((c) => c.id === nextId)
    setProgress(nextChapterData ? loadChapterProgress(profile, nextChapterData) : loadProgress(profile, nextId))
    setActiveWord(null)
    setRecallIndex(0)
    setRecallPick(null)
    setRecallFeedback('')
    setRecallSolved(false)
  }

  const tappedCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const entry of Object.values(progress.stumble)) counts[entry.text] = entry.count
    return counts
  }, [progress.stumble])

  function update(patch: Partial<ProfileProgress> | ((current: ProfileProgress) => ProfileProgress)) {
    setProgress((current) => {
      const next = typeof patch === 'function' ? patch(current) : { ...current, ...patch }
      const saved = saveProgress(profile, next)
      setProgressByChapterId((map) => ({ ...map, [saved.chapterId]: saved }))
      return saved
    })
  }

  function goTo(phase: Phase, extra: Partial<ProfileProgress> = {}) {
    update({ phase, ...extra })
  }

  function tapWord(word: string) {
    setActiveWord(word)
    update((current) => {
      const previous = current.stumble[word]
      return {
        ...current,
        stumble: {
          ...current.stumble,
          [word]: { text: word, count: (previous?.count ?? 0) + 1, lastAt: Date.now() },
        },
      }
    })
  }

  const branchScenes: Scene[] = progress.chosenBranchId ? chapter.branches[progress.chosenBranchId] ?? [] : []

  const scene: Scene | null =
    progress.phase === 'scene'
      ? chapter.scenesBeforeFork[progress.sceneIndex] ?? null
      : progress.phase === 'branch'
        ? branchScenes[progress.branchSceneIndex] ?? null
        : null

  const recallCount = youngerReader ? 1 : 2
  const currentRecallWord = progress.recallWords[recallIndex]
  const recallOptions = currentRecallWord
    ? optionsForWord(chapter, currentRecallWord, [...progress.recallWords, ...chapter.keyWords])
    : []

  const forkChoices = chapter.fork?.choices ?? []
  const tomorrowChoices = chapter.chapter2Choices ?? []
  const chosenChoice = forkChoices.find((choice) => choice.id === progress.chosenBranchId)
  const linearNextId = hasTomorrowChoices(chapter) ? null : linearNextChapterId(chapter, profileChapters)
  const linearNext = linearNextId ? profileChapters.find((c) => c.id === linearNextId) : undefined
  const chosenBranchScenes = progress.chosenBranchId ? chapter.branches[progress.chosenBranchId] ?? [] : []

  // Quiet background sync: fires once per chapter per device, never blocks reading.
  useEffect(() => {
    if (isChapterComplete(progress)) trackChapterCompleted(profile, progress)
  }, [profile, progress])

  function startReading() {
    trackChapterStarted(profile, progress)
    goTo('scene', { sceneIndex: 0 })
  }

  function nextFromScene() {
    if (progress.sceneIndex < chapter.scenesBeforeFork.length - 1) {
      update({ sceneIndex: progress.sceneIndex + 1 })
      return
    }
    if (phaseAfterSharedScenes(chapter) === 'recap') {
      const words = progress.recallWords.length ? progress.recallWords : pickRecallWords(chapter, progress, recallCount)
      update({ phase: 'recap', recallWords: words })
      return
    }
    goTo('fork')
  }

  function prevFromScene() {
    if (progress.sceneIndex > 0) update({ sceneIndex: progress.sceneIndex - 1 })
    else goTo('cover')
  }

  // No written-reason gate: picking a path goes straight into that branch.
  function choosePath(choiceId: string) {
    update({
      pendingChoiceId: choiceId,
      chosenBranchId: choiceId,
      decisionUnlocked: true,
      phase: 'branch',
      branchSceneIndex: 0,
      stamps: { ...progress.stamps, firstTryBrave: true },
    })
  }

  function nextFromBranch() {
    if (progress.branchSceneIndex < branchScenes.length - 1) {
      update({ branchSceneIndex: progress.branchSceneIndex + 1 })
      return
    }
    const words = progress.recallWords.length ? progress.recallWords : pickRecallWords(chapter, progress, recallCount)
    update({ phase: 'recap', recallWords: words })
    setRecallIndex(0)
    setRecallPick(null)
    setRecallFeedback('')
    setRecallSolved(progress.recallDone)
  }

  function prevFromBranch() {
    if (progress.branchSceneIndex > 0) update({ branchSceneIndex: progress.branchSceneIndex - 1 })
    else if (hasFork(chapter)) goTo('fork')
    else goTo('scene', { sceneIndex: chapter.scenesBeforeFork.length - 1 })
  }

  function submitRecall(word: string) {
    if (!currentRecallWord || recallSolved) return
    setRecallPick(word)
    const info = chapter.lexicon[currentRecallWord]
    const correct = word === currentRecallWord
    const previous = progress.recallResults.find((result) => result.word === currentRecallWord)
    const attempts = (previous?.attempts ?? 0) + 1
    const nextResults = [
      ...progress.recallResults.filter((result) => result.word !== currentRecallWord),
      { word: currentRecallWord, correct: correct || Boolean(previous?.correct), attempts },
    ]
    update({ recallResults: nextResults })
    if (correct) {
      setRecallSolved(true)
      setRecallFeedback(`Yes. ${currentRecallWord} means ${info?.english ?? 'that'}. You spotted it.`)
    } else {
      setRecallSolved(false)
      setRecallFeedback(`Not quite. ${currentRecallWord} means ${info?.english ?? 'something else'}. Try spotting it again.`)
    }
  }

  function nextFromRecall() {
    if (recallIndex < progress.recallWords.length - 1) {
      const nextWord = progress.recallWords[recallIndex + 1]
      const already = progress.recallResults.find((r) => r.word === nextWord)
      setRecallIndex(recallIndex + 1)
      setRecallPick(null)
      setRecallFeedback('')
      setRecallSolved(Boolean(already?.correct))
      return
    }
    update({ phase: phaseAfterRecall(chapter), recallDone: true, stamps: { ...progress.stamps, stumbleBuster: true } })
  }

  // Called only after the parent confirmed the reset in the warning pop-up. The local chapter
  // progress and its sync markers were already cleared (and the cloud reset sent) by the panel.
  // Keep the panel open so the parent can read the reset status.
  function resetAll() {
    clearProgress(profile, chapter.id)
    setProgress(freshProgress(profile, chapter.id))
    setProgressByChapterId(readAllProgress(profile, allChapters.map((c) => c.id), allChapters))
    setActiveWord(null)
    setRecallIndex(0)
    setRecallPick(null)
    setRecallFeedback('')
    setRecallSolved(false)
  }

  const keyPhraseList = chapter.keyWords.join('、')
  const folio = trailActiveIndex(chapter, progress) + 1
  const folioTotal = trailSteps(chapter).length
  const pageKey = `${chapter.id}-${progress.phase}-${progress.sceneIndex}-${progress.branchSceneIndex}-${recallIndex}`
  const lastBranchArt = chosenBranchScenes.length ? chosenBranchScenes[chosenBranchScenes.length - 1].art : chapter.coverArt
  const lastSharedScene = chapter.scenesBeforeFork[chapter.scenesBeforeFork.length - 1]

  const surpriseQuestion =
    youngerReader
      ? `惊喜问题：团团今天遇到了什么转折？用你自己的话说给爸爸或妈妈听。或者，用今天的一个【P2 好词】（${keyPhraseList}）说一个新句子！`
      : `Surprise question: retell the turning point of this chapter in your own words, or use one 【PSLE 好词】 from today in a brand-new Chinese sentence, and say it aloud to Mum or Dad.`

  return (
    <main className={`book-stage reader-page reader-${profile} reader-${readerStyle(profile)} phase-${progress.phase}`}>
      <div className="ribbon-row">
        <Link to={SHELF_PATH} className="ribbon ribbon-home" aria-label="Back to the bookshelf">
          <span>书架</span>
        </Link>
        <div className="ribbon-group">
          <button
            type="button"
            className={`ribbon ribbon-pinyin${progress.pinyinHints ? ' is-on' : ''}`}
            data-testid="pinyin-toggle"
            aria-pressed={progress.pinyinHints}
            onClick={() => update({ pinyinHints: !progress.pinyinHints })}
          >
            <span>拼音 {progress.pinyinHints ? '开' : '关'}</span>
          </button>
          <button type="button" className="ribbon ribbon-parent" data-testid="parent-panel-open" aria-label="Parent Panel, 家长" onClick={() => setParentOpen(true)}>
            <span>家长 · Parent</span>
          </button>
        </div>
      </div>


      {progress.phase === 'cover' ? (
        <div className="cover-wrap" key={pageKey}>
          {profileChapters.length > 1 ? (
            <nav className="bookmark-tabs" aria-label="Chapters" data-testid="chapter-switcher">
              {profileChapters.map((item, idx) => {
                const num = chapterNumberOf(item, idx)
                const isCurrent = item.id === chapter.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`bookmark-tab tab-${idx}${isCurrent ? ' is-active' : ''}`}
                    data-chapter-id={item.id}
                    aria-pressed={isCurrent}
                    onClick={() => switchChapter(item.id)}
                  >
                    第{num}章
                  </button>
                )
              })}
            </nav>
          ) : null}
          <section className="hardcover" data-page="cover">
            <div className="hardcover-spine" aria-hidden="true" />
            <div className="hardcover-face">
              <div className="cover-plate">
                <SceneArt name={chapter.coverArt} title={chapter.title} />
              </div>
              <div className="cover-titleblock">
                <p className="cover-kicker">
                  {[chapter.chineseName, ...chapter.levelLabel.split('·').map((s) => s.trim()).filter(Boolean)].map((seg, idx) => (
                    <span key={idx} className="kicker-seg">{seg}</span>
                  ))}
                </p>
                <h1 className="cover-title">{chapter.title}</h1>
                <div className="cover-rule" aria-hidden="true"><span>◆</span></div>
                <p className="cover-subtitle">{chapter.subtitle}</p>
              </div>
              <button type="button" className="open-book-btn" data-testid="start-chapter" onClick={startReading}>
                <span className="nav-zh">翻开这一章</span>
                <span className="nav-en">Open Chapter {chapterNumber}</span>
              </button>
            </div>
            <div className="hardcover-pages" aria-hidden="true" />
          </section>
        </div>
      ) : null}

      {scene ? (
        <section className="open-book scene-spread" data-page={progress.phase} key={pageKey}>
          <div className="book-left">
            <div className="plate-frame">
              <SceneArt name={scene.art} title={scene.title} />
            </div>
            <p className="plate-caption">{scene.title}</p>
          </div>
          <div className="book-right">
          <p className="running-head">
            <span className="running-title">{chapter.title}</span>
            <span className="running-folio">第 {folio} 页</span>
          </p>
          <p className="eyebrow scene-kicker">
            {progress.phase === 'branch' ? `你的路 · Your path` : `故事 · Scene ${progress.sceneIndex + 1} of ${chapter.scenesBeforeFork.length}`}
          </p>
          <h1 className="scene-title">{scene.title}</h1>
          <StoryText
            paragraphs={scene.paragraphs}
            lexicon={chapter.lexicon}
            keyWords={chapter.keyWords}
            highlightGolden={helpers.goldenPhrases}
            showPinyin={progress.pinyinHints}
            tapped={tappedCounts}
            onWordTap={tapWord}
            size={readerStyle(profile)}
          />
          {progress.phase === 'scene' ? (
            <PageNav onPrev={prevFromScene} onNext={nextFromScene} nextLabel={progress.sceneIndex === chapter.scenesBeforeFork.length - 1 && hasFork(chapter) ? '去选择' : '下一页'} />
          ) : (
            <PageNav onPrev={prevFromBranch} onNext={nextFromBranch} />
          )}
          </div>
        </section>
      ) : null}

      {progress.phase === 'fork' && chapter.fork ? (
        <section className="open-book action-spread" data-page="fork" key={pageKey}>
          <LeftPlate art={lastSharedScene.art} title={chapter.title} caption={chapter.title} />
          <div className="book-right action-sheet">
          <p className="running-head">
            <span className="running-title">{chapter.title}</span>
            <span className="running-folio">第 {folio} 页</span>
          </p>
          <p className="eyebrow">故事接下来去哪里？ · Where does the story go next?</p>
          <h1>
            <TappableText text={chapter.fork.title} lexicon={chapter.lexicon} showPinyin={progress.pinyinHints} tapped={tappedCounts} onWordTap={tapWord} />
          </h1>
          <p className="lede">
            <TappableText text={chapter.fork.prompt} lexicon={chapter.lexicon} showPinyin={progress.pinyinHints} tapped={tappedCounts} onWordTap={tapWord} />
          </p>
          <p className="pick-cue">点词语可以查意思 · Tap any word to look it up. 按“选这条路”才出发 · Press “Choose” to take that path.</p>
          <div className="choice-grid big-choices">
            {chapter.fork.choices.map((choice, idx) => (
              <ChoiceCard
                key={choice.id}
                letter={choiceLetter(idx)}
                picked={progress.chosenBranchId === choice.id || progress.pendingChoiceId === choice.id}
                pickAttrs={{ 'data-choice': choice.id }}
                pickZh={`选这条路 · ${choiceLetter(idx)}`}
                pickEn={`Choose ${choiceLetter(idx)}`}
                onPick={() => choosePath(choice.id)}
              >
                <strong>
                  <TappableText text={choice.label} lexicon={chapter.lexicon} showPinyin={progress.pinyinHints} tapped={tappedCounts} onWordTap={tapWord} />
                </strong>
                <span className="choice-detail">
                  <TappableText text={choice.detail} lexicon={chapter.lexicon} showPinyin={progress.pinyinHints} tapped={tappedCounts} onWordTap={tapWord} />
                </span>
                <RamificationHint zh={choice.ramification} en={helpers.englishHints ? choice.ramificationEn : undefined} lexicon={chapter.lexicon} showPinyin={progress.pinyinHints} tapped={tappedCounts} onWordTap={tapWord} />
              </ChoiceCard>
            ))}
          </div>
          <PageNav onPrev={() => goTo('scene', { sceneIndex: chapter.scenesBeforeFork.length - 1 })} />
          </div>
        </section>
      ) : null}

      {progress.phase === 'recap' ? (
        <section className="open-book action-spread" data-page="recap" key={pageKey}>
          <LeftPlate art={lastBranchArt} title={chapter.title} caption={chapter.title} />
          <div className="book-right action-sheet">
          <p className="running-head">
            <span className="running-title">{chapter.title}</span>
            <span className="running-folio">第 {folio} 页</span>
          </p>
          <p className="eyebrow">故事回顾 · Quick recap</p>
          <h1>今天的故事讲了什么？</h1>
          <div className="recap-box recap-big">
            <ol>
              {chapter.scenesBeforeFork.map((s) => (
                <li key={s.id}>{s.title}</li>
              ))}
              {chosenChoice ? <li>你选了：{chosenChoice.label}</li> : null}
              {chosenBranchScenes.map((s) => (
                <li key={s.id}>{s.title}</li>
              ))}
            </ol>
          </div>
          <PageNav onPrev={() => (branchScenes.length ? goTo('branch', { branchSceneIndex: branchScenes.length - 1 }) : goTo('scene', { sceneIndex: Math.max(0, chapter.scenesBeforeFork.length - 1) }))} onNext={() => goTo('recall')} nextLabel="闪电问题" />
          </div>
        </section>
      ) : null}

      {progress.phase === 'recall' ? (
        <section className="open-book action-spread" data-page="recall" key={pageKey}>
          <LeftPlate art={lastBranchArt} title={chapter.title} caption={chapter.title} />
          <div className="book-right action-sheet">
          <p className="running-head">
            <span className="running-title">{chapter.title}</span>
            <span className="running-folio">第 {folio} 页</span>
          </p>
          <p className="eyebrow">回想一下 · Stumble-Point Recall</p>
          <h1>{youngerReader ? '团团的问题' : `Question ${recallIndex + 1} of ${Math.max(1, progress.recallWords.length)}`}</h1>
          {currentRecallWord ? (
            <>
              <p className="lede">
                <TappableText text={chapter.recallIntro} lexicon={chapter.lexicon} showPinyin={progress.pinyinHints} tapped={tappedCounts} onWordTap={tapWord} />
              </p>
              {!youngerReader && chapter.lexicon[currentRecallWord]?.twist ? (
                <p className="twist-line">
                  <TappableText text={chapter.lexicon[currentRecallWord].twist ?? ''} lexicon={chapter.lexicon} showPinyin={progress.pinyinHints} tapped={tappedCounts} onWordTap={tapWord} />
                </p>
              ) : (
                <div className="recall-prompt">
                  <p className="word-card-pinyin">{chapter.lexicon[currentRecallWord]?.pinyin}</p>
                  <p>{chapter.lexicon[currentRecallWord]?.english}</p>
                  <button type="button" className="speak-btn" onClick={() => speakMandarin(currentRecallWord, () => undefined)}>
                    Hear the word
                  </button>
                </div>
              )}
              {!youngerReader && !chapter.lexicon[currentRecallWord]?.twist ? (
                <p className="hint">Which word means “{chapter.lexicon[currentRecallWord]?.english}”?</p>
              ) : null}
              {!youngerReader && chapter.lexicon[currentRecallWord]?.twist ? <p className="hint">Which word fits the blank?</p> : null}
              <p className="pick-cue">点词语可以查意思 · Tap a word to look it up. 按“选这个”才作答 · Press “Pick this” to answer.</p>
              <div className="choice-grid recall-options">
                {recallOptions.map((option) => (
                  <div
                    key={option}
                    className={`choice-btn recall-card${recallPick === option ? ' is-picked' : ''}`}
                    data-recall-card={option}
                  >
                    <strong>
                      <TappableText text={option} lexicon={chapter.lexicon} showPinyin={progress.pinyinHints} tapped={tappedCounts} onWordTap={tapWord} />
                    </strong>
                    <button
                      type="button"
                      className="primary-btn choice-pick-btn"
                      data-recall-option={option}
                      disabled={recallSolved}
                      onClick={() => submitRecall(option)}
                    >
                      <span className="nav-zh">选这个</span>
                      <span className="nav-en">Pick this</span>
                    </button>
                  </div>
                ))}
              </div>
              {recallFeedback ? <p className={`recall-feedback${recallSolved ? ' is-right' : ' is-wrong'}`}>{recallFeedback}</p> : null}
            </>
          ) : null}
          <PageNav
            onPrev={() => goTo('recap')}
            onNext={nextFromRecall}
            nextDisabled={Boolean(currentRecallWord) && !recallSolved && !progress.recallDone}
            nextTestId="recall-next"
          />
          </div>
        </section>
      ) : null}

      {(progress.phase === 'tomorrow' || progress.phase === 'close') && tomorrowChoices.length ? (
        <section className="open-book action-spread" data-page="tomorrow" key={pageKey}>
          <LeftPlate art={lastBranchArt} title={chapter.title} caption={chapter.title} />
          <div className="book-right action-sheet">
          <p className="running-head">
            <span className="running-title">{chapter.title}</span>
            <span className="running-folio">第 {folio} 页</span>
          </p>
          <p className="eyebrow">第 {chapterNumber} 章读完了 · Chapter {chapterNumber} complete</p>
          <h1>明天的第 {nextChapterNumber} 章</h1>
          <p className="lede">{nextChapter ? `第 ${nextChapterNumber} 章已经准备好了。选一个方向，你选的那一章就会出现在上面的书签里。` : `Tomorrow’s Chapter ${nextChapterNumber}: pick one direction. It will be waiting. It does not open a new chapter tonight.`}</p>
          {nextChapter && progress.tomorrowChoiceId ? (
            <button type="button" className="ghost-btn nav-btn full-btn" data-testid="open-next-chapter" onClick={() => switchChapter(nextChapter.id)}>
              <span className="nav-zh">打开第 {nextChapterNumber} 章</span>
              <span className="nav-en">Open Chapter {nextChapterNumber}</span>
            </button>
          ) : null}
          {waitingForNextChapter ? (
            arrivedNextChapter ? (
              <button type="button" className="ready-btn full-btn" data-testid="chapter-ready" onClick={() => openArrivedChapter(arrivedNextChapter.id)}>
                <span className="nav-zh">第 {arrivedNextChapter.chapterNumber} 章准备好了！打开阅读</span>
                <span className="nav-en">Chapter {arrivedNextChapter.chapterNumber} is ready! Open now</span>
              </button>
            ) : (
              <div className="writing-card" role="status" aria-live="polite" data-testid="writing-next-chapter">
                <span className="writing-spark" aria-hidden="true">✨</span>
                <span className="writing-copy">
                  <strong>正在为你写下一章...</strong>
                  <span>Writing your next chapter... 写好了这里会告诉你。</span>
                </span>
              </div>
            )
          ) : null}
          <TomorrowChoiceGate profile={profile} chapterId={chapter.id} progress={progress} choiceIds={tomorrowChoices.map((c) => c.id)} update={update}>
          <p className="pick-cue">点词语可以查意思 · Tap any word to look it up. 按“选这个”才选方向 · Press “Pick this” to choose.</p>
          <div className="choice-grid big-choices">
            {tomorrowChoices.map((choice, idx) => (
              <ChoiceCard
                key={choice.id}
                letter={choiceLetter(idx)}
                picked={progress.choiceMode !== 'surprise' && progress.tomorrowChoiceId === choice.id}
                pickAttrs={{ 'data-tomorrow': choice.id }}
                pickZh="选这个"
                pickEn={`Pick ${choiceLetter(idx)}`}
                onPick={() => update({ tomorrowChoiceId: choice.id, choiceMode: 'chosen' })}
              >
                <strong>
                  <TappableText text={choice.title} lexicon={chapter.lexicon} showPinyin={progress.pinyinHints} tapped={tappedCounts} onWordTap={tapWord} />
                </strong>
                <span className="choice-detail">{choice.blurb}</span>
                <RamificationHint zh={choice.ramification} en={helpers.englishHints ? choice.ramificationEn : undefined} lexicon={chapter.lexicon} showPinyin={progress.pinyinHints} tapped={tappedCounts} onWordTap={tapWord} />
              </ChoiceCard>
            ))}
          </div>
          </TomorrowChoiceGate>
          <PageNav onPrev={() => goTo('recall')} onNext={() => goTo('diligence')} />
          </div>
        </section>
      ) : null}

      {progress.phase === 'diligence' ? (
        <section className="open-book action-spread" data-page="diligence" key={pageKey}>
          <LeftPlate art={chapter.coverArt} title={chapter.title} caption={chapter.title} />
          <div className="book-right action-sheet">
          <p className="running-head">
            <span className="running-title">{chapter.title}</span>
            <span className="running-folio">第 {folio} 页</span>
          </p>
          <p className="eyebrow">读后小挑战 · 2-minute wrap-up</p>
          <h1>惊喜问题</h1>
          <p className="surprise-question">{surpriseQuestion}</p>
          <PageNav onPrev={() => goTo(hasTomorrowChoices(chapter) ? 'tomorrow' : 'recall')} onNext={() => goTo('finish')} />
          </div>
        </section>
      ) : null}

      {progress.phase === 'finish' ? (
        <section className="open-book action-spread" data-page="finish" key={pageKey}>
          <LeftPlate art={chapter.coverArt} title={chapter.title} caption={chapter.title} />
          <div className="book-right action-sheet">
          <p className="running-head">
            <span className="running-title">{chapter.title}</span>
            <span className="running-folio">第 {folio} 页</span>
          </p>
          <p className="eyebrow">{/quiz/i.test(chapter.offlinePrompt) ? "2 分钟回想小测 · 2-minute recall quiz" : "可选的纸上挑战 · Optional paper challenge"}</p>
          <h1 className="shut-title">今天先关上屏幕吧</h1>
          <p className="shut-en">Shut the screen for today.</p>
          <p className="lede">{chapter.offlinePrompt}</p>
          <details className="stump-box">
            <summary>Bonus: Stump the Parent</summary>
            <p>{chapter.stumpPrompt}</p>
          </details>
          {!hasTomorrowChoices(chapter) && linearNext ? (
            <button type="button" className="primary-btn nav-btn full-btn" data-testid="continue-next-chapter" onClick={() => switchChapter(linearNext.id)}>
              <span className="nav-zh">继续下一章</span>
              <span className="nav-en">Continue to the next chapter</span>
            </button>
          ) : null}
          <PageNav onPrev={() => goTo('diligence')} />
          </div>
        </section>
      ) : null}

      {progress.phase !== 'cover' ? (
        <div className="folio-bar">
          <PageTrail chapter={chapter} progress={progress} />
          <span className="folio-count">{folio} / {folioTotal}</span>
        </div>
      ) : null}

      {activeWord ? (
        <WordCard word={activeWord} info={lookupWord(activeWord, chapter.lexicon)} onClose={() => setActiveWord(null)} showEnglish={helpers.englishHints} />
      ) : null}
      {parentOpen ? (
        <ParentPanel chapter={chapter} progress={progress} onClose={() => setParentOpen(false)} onReset={resetAll} onUpdate={update} />
      ) : null}
    </main>
  )
}
