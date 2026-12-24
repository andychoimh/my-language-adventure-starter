import { useState, type ReactNode } from 'react'
import {
  LEAN_LABELS,
  RHYTHM_OVERRIDES,
  checkInFor,
  computeLean,
  loadReaderRecords,
  lockedChoiceMode,
  lockedDecisionPoints,
  readerLean,
  recordCheckIn,
  saveRhythmOverride,
  shouldOfferCheckIn,
  surprisePickFor,
  type CadenceAnswer,
  type ChoiceMode,
  type RhythmOverride,
} from '../lib/choiceRhythm'
import { loadProgress } from '../lib/storage'
import { isChapterComplete, trackChapterCompleted } from '../lib/progressSync'
import type { ProfileId, ProfileProgress } from '../types'

type GateProps = {
  profile: ProfileId
  chapterId: string
  progress: ProfileProgress
  choiceIds: string[]
  update: (patch: Partial<ProfileProgress>) => void
  /** The existing A/B(/C) path cards, rendered only when the reader wants to choose. */
  children: ReactNode
}

const CHECK_INS: { id: CadenceAnswer; zh: string; en: string }[] = [
  { id: 'more-choices', zh: '多一点选择', en: 'More choices!' },
  { id: 'just-right', zh: '刚刚好', en: 'Just right' },
  { id: 'more-story', zh: '先多讲点故事', en: 'More story first' },
]

function CadenceCheckIn({ profile, chapterId }: { profile: ProfileId; chapterId: string }) {
  const [answer, setAnswer] = useState<CadenceAnswer | null>(() => checkInFor(profile, chapterId))
  const lockedCount = lockedDecisionPoints(loadReaderRecords(profile)).length
  if (!shouldOfferCheckIn(lockedCount) && !answer) return null
  if (answer) {
    return (
      <p className="cadence-thanks" role="status" data-testid="cadence-thanks">
        {answer === 'skip' ? '好的，下次见！ · All right, see you next time!' : '谢谢你告诉我！ · Thanks for telling me!'}
      </p>
    )
  }
  const pick = (value: CadenceAnswer) => {
    recordCheckIn(profile, chapterId, value)
    setAnswer(value)
    // Optional cadence signal to the cloud, tucked into the existing completion note.
    try {
      const saved = loadProgress(profile, chapterId)
      if (isChapterComplete(saved)) trackChapterCompleted(profile, saved)
    } catch {
      // ignore
    }
  }
  return (
    <div className="cadence-checkin" data-testid="cadence-checkin">
      <p className="cadence-question">选择的感觉怎么样？ · How did the choices feel?</p>
      <div className="cadence-options">
        {CHECK_INS.map((c) => (
          <button key={c.id} type="button" className="cadence-btn" data-cadence={c.id} onClick={() => pick(c.id)}>
            <span className="nav-zh">{c.zh}</span>
            <span className="nav-en">{c.en}</span>
          </button>
        ))}
        <button type="button" className="cadence-skip" data-cadence="skip" onClick={() => pick('skip')}>
          跳过 · Skip
        </button>
      </div>
    </div>
  )
}

/**
 * PD-018 binary choice-entry gate. The reader first picks between a surprise and choosing.
 * "Surprise me tomorrow" quietly locks one real allowed branch without revealing it.
 */
export function TomorrowChoiceGate({ profile, chapterId, progress, choiceIds, update, children }: GateProps) {
  const [stage, setStage] = useState<'gate' | 'choosing'>('gate')
  // When a surprise is locked and the reader wants to choose instead, hide which branch was picked.
  const [reconsidering, setReconsidering] = useState(false)
  const locked: ChoiceMode | null = lockedChoiceMode(progress)

  const lockSurprise = () => {
    const pick = progress.choiceMode === 'surprise' && progress.tomorrowChoiceId
      ? progress.tomorrowChoiceId
      : surprisePickFor(profile, chapterId, choiceIds)
    if (!pick) return
    update({ tomorrowChoiceId: pick, choiceMode: 'surprise' })
    setReconsidering(false)
    setStage('gate')
  }

  if (locked === 'surprise' && !reconsidering) {
    return (
      <div className="tomorrow-gate" data-testid="tomorrow-gate" data-gate-state="surprise-locked">
        <div className="surprise-confirm" role="status" aria-live="polite" data-testid="surprise-confirm">
          <span className="surprise-confirm-spark" aria-hidden="true">✨</span>
          <strong>明天的故事是个惊喜！</strong>
          <span className="surprise-confirm-en">Tomorrow's chapter is a surprise!</span>
          <span>我们已经帮你把冒险存好了，下次再来看。 · We saved your adventure for next time.</span>
        </div>
        <button type="button" className="gate-back-link" data-testid="surprise-choose-instead" onClick={() => { setReconsidering(true); setStage('choosing') }}>
          其实，我想自己选 · Actually, let me choose the path
        </button>
        <CadenceCheckIn profile={profile} chapterId={chapterId} />
      </div>
    )
  }

  if (locked === 'chosen' || stage === 'choosing') {
    return (
      <div className="tomorrow-gate" data-testid="tomorrow-gate" data-gate-state={locked === 'chosen' ? 'chosen-locked' : 'choosing'}>
        {locked !== 'chosen' ? (
          <button type="button" className="gate-back-link" data-testid="actually-surprise" onClick={lockSurprise}>
            其实，给我惊喜吧 · Actually, surprise me
          </button>
        ) : null}
        {children}
        {locked === 'chosen' ? <CadenceCheckIn profile={profile} chapterId={chapterId} /> : null}
      </div>
    )
  }

  return (
    <div className="tomorrow-gate" data-testid="tomorrow-gate" data-gate-state="gate">
      <p className="gate-question">明天的路，你想怎么走？ · How would you like to go tomorrow?</p>
      <div className="gate-grid">
        <button type="button" className="gate-btn gate-surprise" data-testid="gate-surprise" onClick={lockSurprise}>
          <span className="gate-emblem" aria-hidden="true">✨</span>
          <span className="gate-copy">
            <strong><span lang="zh-Hans">明天给我惊喜</span> · Surprise me tomorrow</strong>
            <span className="gate-sub">让故事继续流动，等明天给你一个惊喜。 · Keep the story flowing and let tomorrow surprise you.</span>
          </span>
        </button>
        <button type="button" className="gate-btn gate-choose" data-testid="gate-choose" onClick={() => setStage('choosing')}>
          <span className="gate-emblem" aria-hidden="true">🧭</span>
          <span className="gate-copy">
            <strong><span lang="zh-Hans">让我来选路</span> · Let me choose the path</strong>
            <span className="gate-sub">先看看前面的路，决定接下来往哪走。 · Peek at the paths ahead and steer where we go next.</span>
          </span>
        </button>
      </div>
    </div>
  )
}


/** Parent Panel control in /settings: Choice Rhythm override plus the reader's current lean. */
export function ChoiceRhythmSetting({ readerKey, readerName }: { readerKey: string; readerName: string }) {
  const [tick, setTick] = useState(0)
  void tick
  const { lean, rhythm, lockedCount, modes } = readerLean(readerKey)
  const autoLean = computeLean('auto', modes, rhythm.checkIns.map((c) => c.answer))
  const surprises = modes.filter((m) => m === 'surprise').length
  const set = (value: RhythmOverride) => {
    saveRhythmOverride(readerKey, value)
    setTick((t) => t + 1)
  }
  return (
    <div className="qs-rhythm" data-testid="choice-rhythm">
      <h3 className="qs-mini-head">Choice Rhythm</h3>
      <p className="qs-helper" data-testid="choice-rhythm-lean">
        {readerName || 'Your reader'} leans towards: <strong>{LEAN_LABELS[lean]}</strong>
        {rhythm.override !== 'auto' ? ' (set by you)' : ' (learned from this reader so far)'}
        {'. '}
        {lockedCount
          ? lockedCount + ' decision point' + (lockedCount === 1 ? '' : 's') + ' locked on this device, ' + surprises + ' as a surprise.'
          : 'No decision points locked on this device yet.'}
        {rhythm.override !== 'auto' ? ' On Auto, the lean would be ' + LEAN_LABELS[autoLean] + '.' : ''}
      </p>
      <div className="qs-pills" role="group" aria-label="Choice Rhythm">
        {RHYTHM_OVERRIDES.map((o) => (
          <button
            key={o.id}
            type="button"
            className={'qs-pill' + (rhythm.override === o.id ? ' is-on' : '')}
            aria-pressed={rhythm.override === o.id}
            onClick={() => set(o.id)}
            title={o.hint}
            data-testid={'choice-rhythm-' + o.id}
          >
            <span className="qs-pill-main">{o.label}</span>
          </button>
        ))}
      </div>
      <span className="qs-helper">Saved on this device only. It shapes how long the story runs between choice points, always within 1 to 3 chapters.</span>
    </div>
  )
}

