import { useEffect, useMemo, useState } from 'react'
import { scrollPageToTop } from '../lib/scrollPageToTop'
import { Link } from 'react-router-dom'
import { StoryText } from '../components/StoryText'
import { chaptersByProfile } from '../data/chapters'
import type { Chapter, Scene } from '../types'

function chapterLabel(chapter: Chapter, index: number) {
  const n = chapter.chapterNumber ?? index + 1
  return 'Chapter ' + n + (chapter.subtitle ? ': ' + chapter.subtitle.replace(/^Chapter \d+\s*[·:-]\s*/, '') : '')
}

function SceneBlock({ scene, lexicon }: { scene: Scene; lexicon: Chapter['lexicon'] }) {
  return (
    <section className="pp-scene">
      {scene.title ? <h3 className="pp-scene-title" lang="zh-Hans">{scene.title}</h3> : null}
      <StoryText paragraphs={scene.paragraphs} lexicon={lexicon} showPinyin={false} tapped={{}} onWordTap={() => {}} highlightGolden={false} />
    </section>
  )
}

/**
 * /parent-preview: a read-only Parent Preview shell. A parent can see a chapter the way it reads
 * on the page, pick any chapter from this site's catalog, and read a short note about what comes
 * next. It never reads or writes reading progress.
 */
export function ParentPreviewPage() {
  const readers = useMemo(() => Object.keys(chaptersByProfile).filter((id) => (chaptersByProfile[id] ?? []).length > 0), [])
  const [reader, setReader] = useState(readers[0] ?? '')
  const chapters = chaptersByProfile[reader] ?? []
  const [chapterId, setChapterId] = useState(chapters[0]?.id ?? '')
  const chapterIndex = Math.max(0, chapters.findIndex((c) => c.id === chapterId))
  const chapter: Chapter | undefined = chapters[chapterIndex] ?? chapters[0]

  function chooseReader(next: string) {
    setReader(next)
    setChapterId((chaptersByProfile[next] ?? [])[0]?.id ?? '')
  }

  useEffect(() => {
    scrollPageToTop()
  }, [reader, chapterId])

  const branchKeys = chapter ? Object.keys(chapter.branches ?? {}) : []

  return (
    <div className="pp-page" data-testid="parent-preview" lang="en">
      <div className="pp-ribbon" role="note" data-testid="parent-preview-ribbon">
        <span className="pp-ribbon-tag">Parent Preview</span>
        <span>Only you can see this page. Nothing here changes your child's progress.</span>
      </div>
      <main className="pp-main">
        <header className="pp-head">
          <p className="pp-eyebrow">My Language Adventure</p>
          <h1>See the story the way your child sees it</h1>
          <p className="pp-lead">Pick a reader and a chapter, then scroll through it just as it appears in their book.</p>
        </header>

        <div className="pp-controls">
          {readers.length > 1 ? (
            <fieldset className="pp-readers">
              <legend>Reader</legend>
              {readers.map((id) => {
                const name = chaptersByProfile[id]?.[0]?.childName || id
                return (
                  <button key={id} type="button" className={'pp-chip' + (id === reader ? ' is-active' : '')} aria-pressed={id === reader} onClick={() => chooseReader(id)} data-testid="parent-preview-reader">
                    {name}
                  </button>
                )
              })}
            </fieldset>
          ) : null}
          <label className="pp-select-label" htmlFor="pp-chapter">Chapter</label>
          <select id="pp-chapter" className="pp-select" value={chapter?.id ?? ''} onChange={(e) => setChapterId(e.target.value)} data-testid="parent-preview-chapter">
            {chapters.map((c, i) => (
              <option key={c.id} value={c.id}>{chapterLabel(c, i)}</option>
            ))}
          </select>
        </div>

        {chapter ? (
          <article className="pp-book" data-testid="parent-preview-book" aria-label="Chapter preview">
            <div className="pp-cover">
              <p className="pp-cover-kicker">{chapter.ageLabel}</p>
              <h2 className="pp-cover-title" lang="zh-Hans">{chapter.title}</h2>
              {chapter.subtitle ? <p className="pp-cover-sub">{chapter.subtitle}</p> : null}
            </div>
            <div className="pp-story" lang="zh-Hans">
              {chapter.scenesBeforeFork.map((scene) => <SceneBlock key={scene.id} scene={scene} lexicon={chapter.lexicon} />)}
              {chapter.fork ? (
                <section className="pp-fork">
                  <h3 className="pp-scene-title">{chapter.fork.title}</h3>
                  <p className="pp-fork-prompt">{chapter.fork.prompt}</p>
                  <ul className="pp-fork-choices">
                    {chapter.fork.choices.map((choice) => <li key={choice.id}>{choice.label}</li>)}
                  </ul>
                </section>
              ) : null}
              {branchKeys.map((key) => (
                <section key={key} className="pp-branch">
                  <p className="pp-branch-label" lang="en">One path from here</p>
                  {(chapter.branches[key] ?? []).map((scene) => <SceneBlock key={scene.id} scene={scene} lexicon={chapter.lexicon} />)}
                </section>
              ))}
            </div>
          </article>
        ) : (
          <p className="pp-empty">No chapters are on this shelf yet.</p>
        )}

        <aside className="pp-note" data-testid="parent-preview-note">
          <h2>Coming soon to Parent Preview</h2>
          <p>Soon, freshly written chapters will wait here as drafts first. You will be able to read each one, check it feels right for your child, and only then send it to their story link.</p>
        </aside>

        <p className="pp-back"><Link to="/settings">Back to parent settings</Link></p>
      </main>
    </div>
  )
}
