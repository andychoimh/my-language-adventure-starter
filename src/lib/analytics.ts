// Privacy-first GA4 analytics for the PUBLIC showcase site only.
//
// Hard rules:
// - Only public-showcase builds (VITE_SITE_MODE=public-showcase). Family-home builds never load analytics.
// - Only the public pages: /, /demo, /setup, /privacy. Never the reader, /settings, /parent-preview or /s/ links.
// - Nothing from Google loads until the visitor taps "Yes, count visits".
// - Events carry fixed labels only. Page locations are rebuilt from origin + path + UTM tags, never raw query strings.
import { IS_SHOWCASE } from './siteMode'

export const CONSENT_KEY = 'mla-analytics-consent'
export const ALLOWED_PATHS = ['/', '/demo', '/setup', '/privacy']
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']

type Consent = 'granted' | 'denied' | null
type Params = Record<string, string | number | boolean>

declare global {
  interface Window {
    dataLayer?: unknown[]
    gtag?: (...args: unknown[]) => void
    __MLA_ANALYTICS__?: { gaMeasurementId?: string }
    [key: `ga-disable-${string}`]: boolean | undefined
  }
}

export function normalizePath(pathname: string): string {
  const p = (pathname || '/').replace(/\/+$/, '')
  return p === '' ? '/' : p
}

export function isAllowedPath(pathname: string): boolean {
  return ALLOWED_PATHS.includes(normalizePath(pathname))
}

/** Analytics may run on this page at all (regardless of consent or ID). */
export function analyticsPageEligible(pathname: string = window.location.pathname): boolean {
  return IS_SHOWCASE && isAllowedPath(pathname)
}

export function measurementId(): string {
  const runtime = typeof window !== 'undefined' ? window.__MLA_ANALYTICS__?.gaMeasurementId : ''
  const build = (import.meta.env.VITE_GA_MEASUREMENT_ID as string | undefined) || ''
  const id = String(runtime || build || '').trim()
  return /^G-[A-Z0-9]{4,}$/.test(id) ? id : ''
}

/** Staging and local hosts show the banner for review even before a Measurement ID exists. */
export function isReviewHost(hostname: string = window.location.hostname): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.pages.dev')
}

export function readConsent(): Consent {
  try {
    const v = localStorage.getItem(CONSENT_KEY)
    return v === 'granted' || v === 'denied' ? v : null
  } catch {
    return null
  }
}

const listeners = new Set<() => void>()
export function onConsentChange(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function writeConsent(value: Consent) {
  try {
    if (value) localStorage.setItem(CONSENT_KEY, value)
    else localStorage.removeItem(CONSENT_KEY)
  } catch {
    // storage blocked: the choice lasts for this page only
  }
  if (value !== 'granted') disableTag()
  listeners.forEach((fn) => fn())
}

let loaded = false
let lastPath = ''
const sentScroll = new Set<string>()

function disableTag() {
  const id = measurementId()
  if (id) window[`ga-disable-${id}`] = true
}

function cleanLocation(pathname: string, search: string): string {
  const url = new URL(window.location.origin + normalizePath(pathname))
  const q = new URLSearchParams(search)
  for (const k of UTM_KEYS) {
    const v = q.get(k)
    if (v && /^[\w.-]{1,64}$/.test(v)) url.searchParams.set(k, v.toLowerCase())
  }
  return url.toString()
}

function cleanReferrer(): string {
  try {
    if (!document.referrer) return ''
    const r = new URL(document.referrer)
    return r.origin + r.pathname
  } catch {
    return ''
  }
}

function pageParams(pathname: string, search: string): Params {
  return {
    page_location: cleanLocation(pathname, search),
    page_path: normalizePath(pathname),
    page_title: document.title,
    page_referrer: cleanReferrer(),
  }
}

function gtag(...args: unknown[]) {
  window.dataLayer = window.dataLayer || []
  // gtag expects the arguments object, not an array.
  // eslint-disable-next-line prefer-rest-params
  window.dataLayer.push(arguments)
  void args
}

function loadTag(pathname: string, search: string) {
  const id = measurementId()
  if (!id || loaded) return
  loaded = true
  window[`ga-disable-${id}`] = false
  window.gtag = gtag as Window['gtag']
  gtag('consent', 'default', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'denied',
  })
  gtag('consent', 'update', { analytics_storage: 'granted' })
  gtag('js', new Date())
  gtag('config', id, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    ...pageParams(pathname, search),
  })
  const s = document.createElement('script')
  s.async = true
  s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(id)
  s.dataset.mlaAnalytics = 'ga4'
  document.head.appendChild(s)
}

function canSend(): boolean {
  return loaded && readConsent() === 'granted' && analyticsPageEligible()
}

export function track(event: string, params: Params = {}) {
  if (!canSend()) return
  gtag('event', event, { ...params, ...pageParams(window.location.pathname, window.location.search) })
}

/** Call on every route change. Loads, sends page views, or switches the tag off. */
export function handleRoute(pathname: string, search: string) {
  const path = normalizePath(pathname)
  if (!analyticsPageEligible(path)) {
    disableTag()
    lastPath = ''
    return
  }
  if (readConsent() !== 'granted' || !measurementId()) return
  const id = measurementId()
  window[`ga-disable-${id}`] = false
  // gtag sends its own page_view when the tag is configured, even with send_page_view: false.
  // So only send a manual page_view for later route changes, never on the load that starts the tag.
  const tagWasLoaded = loaded
  loadTag(path, search)
  if (lastPath === path) return
  const previous = lastPath
  lastPath = path
  if (tagWasLoaded) gtag('event', 'page_view', pageParams(path, search))
  if (path === '/') track('landing_view')
  if (path === '/demo') track('showcase_opened', { source: 'demo_page' })
  if (path === '/setup') {
    let resumed = false
    try {
      resumed = Boolean(localStorage.getItem('mla_setup_draft_v1'))
    } catch {
      resumed = false
    }
    setupCompleted = false
    setupLastStep = 1
    track('setup_started', { resumed })
  } else if (previous === '/setup' && !setupCompleted) {
    track('setup_abandoned', { last_step: setupLastStep })
  }
}

// Setup progress, reported by SetupPage through a DOM data attribute so the page needs no analytics imports.
let setupCompleted = false
let setupLastStep = 1
let lastStepSent = 0

export function noteSetupStep(step: number, built: boolean) {
  if (!analyticsPageEligible() || normalizePath(window.location.pathname) !== '/setup') return
  setupLastStep = step
  if (step !== lastStepSent) {
    lastStepSent = step
    const names = ['welcome', 'your_reader', 'story_and_values', 'story_promise']
    track('setup_step_view', { step, step_name: names[step - 1] || String(step) })
  }
  if (built && !setupCompleted) {
    setupCompleted = true
    track('setup_completed')
  }
}

export function noteSetupLeft() {
  if (normalizePath(window.location.pathname) === '/setup' && !setupCompleted && lastStepSent) {
    track('setup_abandoned', { last_step: setupLastStep })
  }
}

function labelFor(el: Element): string {
  const t = el.closest('[data-testid]')
  const id = t?.getAttribute('data-testid') || ''
  return /^[\w-]{1,60}$/.test(id) ? id : el.tagName.toLowerCase()
}

function ctaId(testId: string, el: Element): string {
  if (testId === 'hero-setup-cta') return 'hero_setup'
  if (testId === 'closing-setup-cta') return 'closing_setup'
  if (testId === 'landing-demo-link') return 'demo_shelf_link'
  if (testId.startsWith('shelf-book-')) return 'demo_book'
  if (testId === 'parent-setup-link') return 'setup_link'
  if (el.closest('.lp-nav-cta')) return 'nav_setup'
  const text = (el.textContent || '').trim().toLowerCase()
  if (el.closest('.lp') && text === 'try a demo chapter') return 'hero_demo'
  if (el.closest('.home-parent-foot') && text.includes('set up')) return 'setup_link'
  return ''
}

let installed = false
export function installListeners() {
  if (installed || !IS_SHOWCASE) return
  installed = true

  document.addEventListener(
    'click',
    (ev) => {
      if (!analyticsPageEligible()) return
      const target = ev.target as Element | null
      const link = target?.closest('a,button') as HTMLElement | null
      if (!link) return
      const testId = labelFor(link)
      const cta = ctaId(testId, link)
      if (cta) {
        track('cta_click', { cta_id: cta })
        if (cta === 'demo_book' && normalizePath(window.location.pathname) === '/') track('showcase_opened', { source: 'landing_demo_book' })
      }
      if (testId === 'copy-kickoff-prompt') {
        const mode = (document.querySelector('[data-testid="peek-prompt-text"]') as HTMLElement | null)?.dataset.mode || ''
        const intent = (document.querySelector('[data-testid="peek-prompt-text"]') as HTMLElement | null)?.dataset.intent || ''
        if (intent === 'update-ongoing') track('settings_applied', { mode })
        else track('door_chosen', { door: 'own_ai_app', mode })
      }
      const a = link.closest('a') as HTMLAnchorElement | null
      if (a && a.href) {
        let u: URL | null = null
        try {
          u = new URL(a.href, window.location.href)
        } catch {
          u = null
        }
        if (u && /^https?:$/.test(u.protocol) && u.hostname !== window.location.hostname) {
          if (u.hostname.endsWith('substack.com')) {
            const where = a.closest('.lp-foot') ? 'landing_footer' : a.closest('.privacy-page') ? 'privacy' : 'landing_section'
            track('substack_click', { link_location: where })
          } else {
            track('outbound_click', { link_domain: u.hostname })
          }
        }
      }
    },
    true,
  )

  document.addEventListener(
    'submit',
    (ev) => {
      const form = ev.target as Element | null
      if (form?.getAttribute('data-testid') === 'waitlist-form') pendingWaitlist = true
    },
    true,
  )

  // Setup step progress and waitlist success, observed from the rendered DOM.
  const observer = new MutationObserver(() => {
    if (!analyticsPageEligible()) return
    const page = document.querySelector('.qs-page[data-step]')
    if (page && normalizePath(window.location.pathname) === '/setup') {
      const step = Number(page.getAttribute('data-step')) || 1
      noteSetupStep(step, Boolean(document.querySelector('[data-testid="build-complete"]')))
    }
    if (pendingWaitlist && document.querySelector('[data-testid="waitlist-confirmation"]')) {
      const offline = document.querySelector('[data-testid="waitlist-offline-note"]')
      pendingWaitlist = false
      if (!offline) {
        track('door_chosen', { door: 'waitlist' })
        track('waitlist_joined')
      }
    }
  })
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-step'] })

  // Scroll depth on the landing page.
  window.addEventListener(
    'scroll',
    () => {
      if (normalizePath(window.location.pathname) !== '/' || !analyticsPageEligible()) return
      const doc = document.documentElement
      const max = doc.scrollHeight - window.innerHeight
      if (max <= 0) return
      const pct = Math.round(((window.scrollY || doc.scrollTop) / max) * 100)
      for (const mark of [25, 50, 75, 90]) {
        const key = location.pathname + ':' + mark
        if (pct >= mark && !sentScroll.has(key)) {
          sentScroll.add(key)
          track('scroll_depth', { percent: mark })
        }
      }
    },
    { passive: true },
  )

  // JavaScript errors: type and file name only.
  const fileOnly = (src?: string) => {
    try {
      return src ? new URL(src, window.location.href).pathname.split('/').pop() || '' : ''
    } catch {
      return ''
    }
  }
  window.addEventListener('error', (e) => {
    if (!analyticsPageEligible()) return
    track('js_error', { error_type: (e.error && e.error.name) || 'Error', source_file: fileOnly(e.filename) })
  })
  window.addEventListener('unhandledrejection', (e) => {
    if (!analyticsPageEligible()) return
    const reason = e.reason as { name?: string } | undefined
    track('js_error', { error_type: reason?.name || 'UnhandledRejection', source_file: '' })
  })

  // Rage clicks: 3 or more clicks within 1 second inside a 40 px radius.
  let clicks: { t: number; x: number; y: number }[] = []
  let lastRage = 0
  document.addEventListener(
    'click',
    (ev) => {
      if (!analyticsPageEligible()) return
      const now = Date.now()
      clicks = clicks.filter((c) => now - c.t < 1000 && Math.hypot(c.x - ev.clientX, c.y - ev.clientY) < 40)
      clicks.push({ t: now, x: ev.clientX, y: ev.clientY })
      if (clicks.length >= 3 && now - lastRage > 1000) {
        lastRage = now
        const el = ev.target as Element | null
        track('rage_click', { target: el ? labelFor(el) : 'unknown' })
        clicks = []
      }
    },
    true,
  )

  window.addEventListener('pagehide', () => noteSetupLeft())
}
let pendingWaitlist = false
