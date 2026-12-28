import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { cloudflareBeaconEligible, isLiveHost, onConsentChange, readConsent } from '../lib/analytics'
import { OPEN_CONSENT_EVENT } from '../components/AnalyticsConsent'
import '../landing.css'
import '../analytics.css'

const SUBSTACK_URL = 'https://dontaskthebotfirst.substack.com'

export function PrivacyPage() {
  const [, setTick] = useState(0)
  useEffect(() => onConsentChange(() => setTick((t) => t + 1)), [])
  const consent = readConsent()
  const choice = consent === 'granted' ? 'You said yes to sharing your visit.' : consent === 'denied' ? 'You said no thanks to sharing your visit.' : 'You have not chosen yet.'
  return (
    <div className="lp privacy-page" data-testid="privacy-page">
      <header className="lp-top">
        <Link className="lp-brand" to="/" aria-label="My Language Adventure home">
          <span>
            <span className="lp-brand-en">My Language Adventure</span>
            <span className="lp-brand-zh" lang="zh-Hans">我的语言冒险</span>
          </span>
        </Link>
        <nav className="lp-nav" aria-label="Page">
          <Link to="/">Back to the start</Link>
        </nav>
      </header>
      <main className="privacy-main">
        <p className="lp-eyebrow">Privacy note</p>
        <h1>What this site counts, and what it never counts</h1>
        <h2>Learning from your visit</h2>
        <p>If you say yes, I use Google Analytics to learn from visits to the public pages: the welcome page, the demo shelf, and parent setup. It helps me understand which pages families open, where they came from, and where setup feels confusing, so I can make this better for other parents.</p>
        <p>Nothing from Google Analytics loads until you say yes. If you say no thanks, Google Analytics learns nothing from your visit.</p>
        {cloudflareBeaconEligible() ? (
          <>
            <h2>{isLiveHost() ? 'A simple visit count' : 'A simple visit count on this test site'}</h2>
            <p>{isLiveHost() ? 'I also use' : 'On this test version of the site, I also use'} Cloudflare Web Analytics on the same public pages. It uses no cookies and does not follow you around. It gives me a simple count of visits, including visits from families who say no thanks to Google Analytics, so I can tell low interest apart from low consent.</p>
          </>
        ) : null}
        <h2>Never inside the story</h2>
        <p>Google Analytics never runs inside the demo story pages, Parent Controls, or any family's private storybook site.</p>
        <h2>Never names or typed answers</h2>
        <p>I never send names, emails, or anything you type during setup to analytics. There are no ads, and visit data is never sold.</p>
        <h2>Your choice</h2>
        <p data-testid="privacy-choice">{choice}</p>
        <button type="button" className="lp-btn lp-btn-ghost" onClick={() => window.dispatchEvent(new Event(OPEN_CONSENT_EVENT))} data-testid="privacy-change-choice">Change my choice</button>
        <h2>Setup stays in your browser</h2>
        <p>Your setup choices stay in your own browser. The one exception is the waitlist, which keeps only your email if you choose to join.</p>
      </main>
      <footer className="lp-foot">
        <p>My Language Adventure is a personal project by Andy Choi.</p>
        <p>
          <Link to="/">Back to My Language Adventure</Link>
          <span aria-hidden="true"> · </span>
          <a href={SUBSTACK_URL} target="_blank" rel="noreferrer">Don't Ask the Bot First</a>
        </p>
      </footer>
    </div>
  )
}
