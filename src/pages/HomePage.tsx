import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { getChapters, getVisibleChaptersForReader } from '../data/chapters'
import { chapterNumberOf, isProgressComplete } from '../lib/chapterVisibility'
import { loadProgress } from '../lib/storage'
import { findArrivedAhead, startCatalogPolling, type Catalog } from '../lib/catalogPoll'
import { onProgressHydrated } from '../lib/progressSync'
import type { Chapter, ProfileId } from '../types'
import { READERS } from '../data/readers'
import { IS_SHOWCASE } from '../lib/siteMode'

function visibleFor(profile: ProfileId) {
  const all = getChapters(profile)
  const progressByChapterId: Record<string, ReturnType<typeof loadProgress>> = {}
  for (const chapter of all) progressByChapterId[chapter.id] = loadProgress(profile, chapter.id)
  const visible = getVisibleChaptersForReader(profile, progressByChapterId)
  return { visible: visible.length ? visible : [all[0]], progressByChapterId }
}

function cardStatus(profile: ProfileId) {
  const { visible, progressByChapterId } = visibleFor(profile)
  const unfinishedIndex = visible.findIndex((c) => !isProgressComplete(progressByChapterId[c.id]))
  const index = unfinishedIndex >= 0 ? unfinishedIndex : visible.length - 1
  const current = visible[index]
  const num = chapterNumberOf(current, index)
  const progress = progressByChapterId[current.id]
  if (unfinishedIndex < 0) return `第 ${num} 章读完了`
  if (progress.phase !== 'cover') return `继续第 ${num} 章`
  return `翻开第 ${num} 章`
}

function numOf(chapter: Chapter, index: number) {
  return chapterNumberOf(chapter, index)
}

/**
 * Does this reader have an unread chapter waiting ahead of their latest completed chapter?
 * Counts chapters already in this bundle, plus chapters that appeared live in /catalog.json
 * after this bundle was built.
 */
function hasNewChapter(profile: ProfileId, catalog: Catalog | null) {
  const all = getChapters(profile)
  const { visible, progressByChapterId } = visibleFor(profile)
  let lastCompleted = 0
  visible.forEach((chapter, index) => {
    if (isProgressComplete(progressByChapterId[chapter.id])) lastCompleted = Math.max(lastCompleted, numOf(chapter, index))
  })
  if (lastCompleted < 1) return false
  const unreadInBundle = visible.some((chapter, index) => numOf(chapter, index) > lastCompleted && !isProgressComplete(progressByChapterId[chapter.id]))
  if (unreadInBundle) return true
  const picks = progressByChapterId as Parameters<typeof findArrivedAhead>[4]
  return findArrivedAhead(catalog, profile, lastCompleted, all, picks).length > 0
}

function NewBadge() {
  return (
    <span className="new-chapter-badge" data-testid="new-chapter-badge">
      <span className="new-badge-zh">新章节</span>
      <span className="new-badge-en">New!</span>
    </span>
  )
}

export function HomePage({ variant = 'home' }: { variant?: 'home' | 'demo' | 'embedded' }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [, setTick] = useState(0)
  useEffect(() => startCatalogPolling((next) => {
    setCatalog(next)
    setTick((t) => t + 1)
  }), [])
  // Cloud read-back: when finished chapters arrive from the cloud, re-read local progress.
  useEffect(() => onProgressHydrated(() => setTick((t) => t + 1)), [])
  const shelfLineEn =
    READERS.length === 1
      ? `${READERS[0].nickname}'s adventure is waiting, and ${READERS[0].nickname} gets to decide where the story goes next.`
      : READERS.length === 2
        ? 'Two adventures are waiting, and the kids get to decide where each story goes next.'
        : `${READERS.length} adventures are waiting, and the kids get to decide where each story goes next.`
  const shelfLineZh = READERS.length === 1 ? (READERS[0].storyLanguageName || READERS[0].nickname) + '的故事正在等着，' : READERS.length === 2 ? '两个故事正在等着，' : String(READERS.length) + '个故事正在等着，'
  const [noteOpen, setNoteOpen] = useState(false)
  const noteRef = useRef<HTMLElement | null>(null)
  const closeNote = () => setNoteOpen(false)
  useEffect(() => {
    if (!noteOpen) return
    noteRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNoteOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [noteOpen])

  return (
    <main className={"bookshelf-room" + (variant === "embedded" ? " is-embedded" : "") + (variant !== "home" ? " is-demo" : "")} data-shelf-variant={variant}>
      {variant === "demo" ? (
        <nav className="shelf-back" aria-label="Back">
          <Link to="/" data-testid="demo-back-link">Back to My Language Adventure</Link>
        </nav>
      ) : null}
      {variant === 'embedded' ? null : (
      <header className="shelf-sign">
        <picture className="shelf-brand">
          <source type="image/webp" srcSet="/brand/emblem.webp" />
          <img src="/brand/emblem-256.png" alt="" aria-hidden="true" width={256} height={256} decoding="async" />
        </picture>
        {variant === 'home' && !IS_SHOWCASE ? <p className="shelf-kicker">Private Home Edition</p> : null}
        <h1 className="shelf-title-en">My Language Adventure</h1>
        <p className="shelf-title-zh" lang="zh-Hans">我的语言冒险</p>
        <p className="shelf-sub">Welcome to the family bookshelf. {shelfLineEn}</p>
        <p className="shelf-sub shelf-sub-zh" lang="zh-Hans"><span>欢迎来到我们家的书架。</span><span>{shelfLineZh}</span><span>接下来往哪里走，由孩子们自己决定。</span></p>
      </header>
      )}

      <section className="bookshelf" aria-label="Choose a book">
        <div className="shelf-books">
          {READERS.map((reader) => (
            <Link key={reader.id} className={`standing-book book-${reader.id} book-${reader.style}`} to={'/' + reader.id} data-testid={'shelf-book-' + reader.id}>
              <span className="standing-spine" aria-hidden="true" />
              <span className="standing-cover">
                <span className="standing-frame">
                  <img className="shelf-emblem" src={reader.coverSrc} alt="" aria-hidden="true" width={960} height={540} />
                  <span className="standing-kicker">{reader.kicker}</span>
                  <span className="standing-han">{reader.title}</span>
                  <span className="standing-name">{reader.storyLanguageName ? reader.nickname + ' · ' + reader.storyLanguageName : reader.nickname}</span>
                </span>
                {hasNewChapter(reader.id, catalog) ? <NewBadge /> : null}
                <span className="standing-cta">{cardStatus(reader.id)}</span>
              </span>
              <span className="standing-pages" aria-hidden="true" />
            </Link>
          ))}

          <button
            type="button"
            className={'parent-spine' + (noteOpen ? ' is-open' : '')}
            data-testid="parent-spine"
            aria-expanded={noteOpen}
            aria-controls="parent-note-panel"
            aria-label={noteOpen ? 'Close the note for parents, 收起给爸爸妈妈的话' : 'Open the note for parents, 打开给爸爸妈妈的话'}
            onClick={() => (noteOpen ? closeNote() : setNoteOpen(true))}
          >
            <span className="parent-spine-band" aria-hidden="true" />
            <span className="parent-spine-en" aria-hidden="true">Note for Parents</span>
            <span className="parent-spine-dot" aria-hidden="true">✦</span>
            <span className="parent-spine-zh" aria-hidden="true" lang="zh-Hans">给爸爸妈妈的话</span>
            <span className="parent-spine-band" aria-hidden="true" />
            <span className="parent-spine-pages" aria-hidden="true" />
          </button>
        </div>
        <div className="shelf-plank" aria-hidden="true" />
      </section>

      {noteOpen ? (
        <section
          className="parent-note-card"
          id="parent-note-panel"
          data-testid="parent-note-panel"
          aria-labelledby="parent-note-title"
          ref={noteRef}
        >
          <button type="button" className="parent-note-close" onClick={closeNote} aria-label="Tuck the note back on the shelf">
            <span aria-hidden="true">×</span> Tuck it back · 放回书架
          </button>
          <div className="parent-note-cols">
            <div className="parent-note-col" lang="en">
              <p className="parent-note-eyebrow">From the family bookshelf</p>
              <h2 id="parent-note-title">A little note for you, Mum and Dad</h2>
              <p>Pull up a chair. Your child is the one steering this story, and that is the whole point.</p>
              <ul>
                <li><strong>They choose the path.</strong> At every turning point, your child decides what happens next, and the story follows their choice.</li>
                <li><strong>Tricky words are welcome.</strong> If a word feels hard, they can tap it for the pinyin, the meaning, and a little audio, without breaking the spell of the story.</li>
                <li><strong>No pressure at all.</strong> When a chapter ends, it ends. No streaks, no scores, no tests, nothing to keep up with.</li>
                <li><strong>Save the chat for later.</strong> Sit nearby if you like, and ask "why did you choose that?" once the screen is closed.</li>
              </ul>
            </div>
            <div className="parent-note-col parent-note-zh" lang="zh-Hans">
              <p className="parent-note-eyebrow">家里的小书架</p>
              <h2>给爸爸妈妈的话</h2>
              <p>有空的话，坐下来陪孩子读一会儿吧。这本故事书最特别的地方，就是让孩子自己做主，带着故事往前走。</p>
              <ul>
                <li><strong>剧情由孩子自己选。</strong>每到关键时刻，孩子可以决定接下来要怎么做，故事也会跟着孩子的决定发展。</li>
                <li><strong>遇到不会读的字也不用怕。</strong>点一下生字，就能看拼音、查意思、听读音，看故事的兴致一点也不会被打断。</li>
                <li><strong>轻松读，完全没压力。</strong>读完一章就告一段落，不算分、不考试，也不用每天追进度。</li>
                <li><strong>读完再慢慢聊。</strong>想陪读就坐在旁边看看，等读完收起屏幕后，再随口问一句：“刚刚你为什么会这样选呀？”</li>
              </ul>
            </div>
            <nav className="home-parent-links" aria-label="For parents" data-testid="parent-note-links">
              <span className="home-parent-links-label">For grown-ups:</span>
              <Link to="/setup" data-testid="parent-setup-link">Set up a family storybook</Link>
              {variant === 'home' && !IS_SHOWCASE ? <Link to="/settings" data-testid="parent-settings-link">Parent settings</Link> : null}
            </nav>
          </div>
        </section>
      ) : null}

      <footer className="home-parent-foot" data-testid="home-parent-foot">
        <Link to="/setup">Set up a family storybook</Link>
        {variant === 'home' && !IS_SHOWCASE ? (
          <>
            <span aria-hidden="true"> · </span>
            <Link to="/settings">Parent settings</Link>
          </>
        ) : null}
        {variant === 'embedded' ? (
          <>
            <span aria-hidden="true"> · </span>
            <Link to="/demo" data-testid="demo-shelf-link">Open the demo shelf</Link>
          </>
        ) : null}
      </footer>
    </main>
  )
}
