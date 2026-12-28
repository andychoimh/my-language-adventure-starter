import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  analyticsPageEligible,
  handleRoute,
  installListeners,
  isReviewHost,
  measurementId,
  noteConsentAccepted,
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

  // Keep page content and scroll targets clear of the fixed banner.
  const cardRef = useRef<HTMLElement | null>(null)
  const eligibleNow = analyticsPageEligible(pathname)
  const consentNow = readConsent()
  const visibleNow = eligibleNow && (Boolean(measurementId()) || isReviewHost()) && (consentNow === null || reopened)
  useEffect(() => {
    const el = cardRef.current
    const root = document.documentElement
    if (!visibleNow || !el) {
      root.style.removeProperty('--mla-consent-space')
      root.classList.remove('mla-consent-open')
      return
    }
    const apply = () => root.style.setProperty('--mla-consent-space', Math.ceil(el.getBoundingClientRect().height + 24) + 'px')
    apply()
    root.classList.add('mla-consent-open')
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(apply) : null
    ro?.observe(el)
    return () => {
      ro?.disconnect()
      root.style.removeProperty('--mla-consent-space')
      root.classList.remove('mla-consent-open')
    }
  }, [visibleNow, pathname])

  const eligible = analyticsPageEligible(pathname)
  const consent = readConsent()
  const canAsk = Boolean(measurementId()) || isReviewHost()
  const show = eligible && canAsk && (consent === null || reopened)
  if (!show) return null

  const choose = (value: 'granted' | 'denied') => {
    setReopened(false)
    writeConsent(value)
    handleRoute(pathname, search)
    if (value === 'granted') noteConsentAccepted()
  }

  return (
    <section ref={cardRef} className="mla-consent" role="region" aria-label="Optional site analytics" data-testid="analytics-consent">
      <p className="mla-consent-copy">
        <strong>Can we learn from your visit?</strong> With your permission, we'll understand which public pages help most so we can make this better for other parents. Story pages, names, emails and anything you type in setup are never included.{' '}
        <Link to="/privacy" className="mla-consent-link" data-testid="analytics-privacy-link">Privacy note</Link>
      </p>
      <div className="mla-consent-actions">
        <button type="button" className="mla-consent-btn is-primary" onClick={() => choose('granted')} data-testid="analytics-accept">Yes, happy to help</button>
        <button type="button" className="mla-consent-btn" onClick={() => choose('denied')} data-testid="analytics-decline">No thanks</button>
      </div>
    </section>
  )
}
