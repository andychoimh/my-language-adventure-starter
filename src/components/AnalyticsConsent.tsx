import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  analyticsPageEligible,
  handleRoute,
  installListeners,
  isReviewHost,
  measurementId,
  onConsentChange,
  readConsent,
  writeConsent,
} from '../lib/analytics'
import '../analytics.css'

export const OPEN_CONSENT_EVENT = 'mla-open-consent'

export function AnalyticsConsent() {
  const { pathname, search } = useLocation()
  const [, setTick] = useState(0)
  const [reopened, setReopened] = useState(false)

  useEffect(() => onConsentChange(() => setTick((t) => t + 1)), [])
  useEffect(() => {
    const open = () => setReopened(true)
    window.addEventListener(OPEN_CONSENT_EVENT, open)
    return () => window.removeEventListener(OPEN_CONSENT_EVENT, open)
  }, [])
  useEffect(() => {
    installListeners()
  }, [])
  useEffect(() => {
    handleRoute(pathname, search)
  }, [pathname, search])

  const eligible = analyticsPageEligible(pathname)
  const consent = readConsent()
  const canAsk = Boolean(measurementId()) || isReviewHost()
  const show = eligible && canAsk && (consent === null || reopened)
  if (!show) return null

  const choose = (value: 'granted' | 'denied') => {
    setReopened(false)
    writeConsent(value)
    handleRoute(pathname, search)
  }

  return (
    <section className="mla-consent" role="region" aria-label="Optional visit counting" data-testid="analytics-consent">
      <p className="mla-consent-copy">
        <strong>May I count visits to these public pages?</strong> It helps me see whether families find this site useful. Story pages, names, emails and anything typed in setup are never counted.{' '}
        <Link to="/privacy" className="mla-consent-link" data-testid="analytics-privacy-link">Privacy note</Link>
      </p>
      <div className="mla-consent-actions">
        <button type="button" className="mla-consent-btn is-primary" onClick={() => choose('granted')} data-testid="analytics-accept">Yes, count visits</button>
        <button type="button" className="mla-consent-btn" onClick={() => choose('denied')} data-testid="analytics-decline">No thanks</button>
      </div>
    </section>
  )
}
