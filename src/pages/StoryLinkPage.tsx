import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ReaderPage } from './ReaderPage'
import { chaptersByProfile } from '../data/chapters'

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/

type LinkState = { status: 'loading' } | { status: 'ready'; readerId: string } | { status: 'inactive' }

/** Warm fallback when a story link is unknown, revoked, expired, or points at a reader not on this site. */
export function StoryLinkInactive() {
  return (
    <main className="story-link-page" data-testid="story-link-inactive" lang="en">
      <section className="story-link-card">
        <svg className="story-link-art" viewBox="0 0 120 90" aria-hidden="true" focusable="false">
          <path d="M12 20c14-6 30-6 46 2v56c-16-8-32-8-46-2z" fill="#f7f2e7" stroke="#c9a24d" strokeWidth="3" strokeLinejoin="round" />
          <path d="M108 20c-14-6-30-6-46 2v56c16-8 32-8 46-2z" fill="#faf5ea" stroke="#c9a24d" strokeWidth="3" strokeLinejoin="round" />
          <path d="M22 36h26M22 46h22M22 56h26M72 36h26M76 46h22M72 56h26" stroke="#d9c9a8" strokeWidth="3" strokeLinecap="round" />
          <circle cx="60" cy="14" r="6" fill="#c85a32" />
        </svg>
        <h1>This storybook link isn't active</h1>
        <p>It may have been switched off, or it might be an old link. Ask a grown-up for a fresh one, and the story can pick up right where it left off.</p>
        <Link className="story-link-home" to="/">Go to the bookshelf</Link>
      </section>
    </main>
  )
}

/**
 * /s/<token>: a private family story link. The token is resolved by GET /api/story-link/<token>,
 * which returns only the reader id. The reader's own book then loads exactly as it does on /<reader>.
 */
export function StoryLinkPage() {
  const { token = '' } = useParams()
  const [state, setState] = useState<LinkState>({ status: 'loading' })

  useEffect(() => {
    let cancelled = false
    if (!TOKEN_PATTERN.test(token)) {
      setState({ status: 'inactive' })
      return
    }
    setState({ status: 'loading' })
    fetch('/api/story-link/' + encodeURIComponent(token), { cache: 'no-store', headers: { Accept: 'application/json' } })
      .then(async (res) => {
        if (!res.ok) return null
        const body = (await res.json()) as { ok?: boolean; readerId?: unknown }
        return body && body.ok === true && typeof body.readerId === 'string' ? body.readerId : null
      })
      .catch(() => null)
      .then((readerId) => {
        if (cancelled) return
        if (readerId && Object.prototype.hasOwnProperty.call(chaptersByProfile, readerId) && (chaptersByProfile[readerId] ?? []).length > 0) {
          setState({ status: 'ready', readerId })
        } else {
          setState({ status: 'inactive' })
        }
      })
    return () => {
      cancelled = true
    }
  }, [token])

  useEffect(() => {
    if (state.status === 'ready') document.documentElement.lang = 'zh-Hans'
    else document.title = 'My Language Adventure'
  }, [state.status])

  if (state.status === 'loading') {
    return (
      <main className="story-link-page" data-testid="story-link-loading" lang="en" aria-busy="true">
        <p className="story-link-loading">Opening your storybook...</p>
      </main>
    )
  }
  if (state.status === 'inactive') return <StoryLinkInactive />
  return <ReaderPage profile={state.readerId} />
}
