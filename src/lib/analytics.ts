// Privacy-first GA4 analytics for the PUBLIC showcase site only.
//
// Hard rules:
// - Only public-showcase builds (VITE_SITE_MODE=public-showcase). Family-home builds never load analytics.
// - Only the public pages: /, /demo, /setup, /privacy. Never the reader, /settings, /parent-preview or /s/ links.
// - Nothing from Google loads until the visitor taps "Yes, happy to help".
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
    __MLA_ANALYTICS__?: { gaMeasurementId?: string; cfBeaconToken?: string; cfBeaconTokenLive?: string }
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
const sentSections = new Set<string>()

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

type TrackOptions = { beacon?: boolean }

export function track(event: string, params: Params = {}, options: TrackOptions = {}) {
  if (!canSend()) return
  const extra: Params = options.beacon ? { transport_type: 'beacon' } : {}
  gtag('event', event, { ...params, ...extra, ...pageParams(window.location.pathname, window.location.search) })
}

/** Right after the visitor taps "Yes, happy to help". Declines are never sent to Google. */
export function noteConsentAccepted() {
  track('consent_choice', { choice: 'accepted' })
}

/** Call on every route change. Loads, sends page views, or switches the tag off. */
export function handleRoute(pathname: string, search: string) {
  const path = normalizePath(pathname)
  // Cloudflare Web Analytics runs on the staging host's public pages whatever the Google choice.
  syncCloudflareBeacon(path)
  if (!analyticsPageEligible(path)) {
    disableTag()
    lastPath = ''
    stopWatchingLandingSections()
    return
  }
  if (readConsent() !== 'granted' || !measurementId()) {
    stopWatchingLandingSections()
    return
  }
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
  } else if (previous === '/setup') {
    noteSetupLeft()
  }
  if (path === '/') watchLandingSections()
  else stopWatchingLandingSections()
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

const ABANDON_KEY = 'mla-setup-abandoned-sent'
let abandonSentMemory = false

function abandonAlreadySent(): boolean {
  try {
    return sessionStorage.getItem(ABANDON_KEY) === '1'
  } catch {
    return abandonSentMemory
  }
}

/** Setup began, was not finished, and the visitor left or hid the page. Once per browser session. */
export function noteSetupLeft(beacon = false) {
  if (setupCompleted || !lastStepSent) return
  if (abandonAlreadySent()) return
  if (!canSend()) return
  abandonSentMemory = true
  try {
    sessionStorage.setItem(ABANDON_KEY, '1')
  } catch {
    // memory flag still holds for this page
  }
  track('setup_abandoned', { last_step: setupLastStep }, { beacon })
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
  guardCloudflareSpa()

  document.addEventListener(
    'click',
    (ev) => {
      if (!analyticsPageEligible()) return
      const target = ev.target as Element | null
      const link = target?.closest('a,button') as HTMLElement | null
      if (!link) return
      const testId = labelFor(link)
      const cta = ctaId(testId, link)
      const book = link.closest('a[data-testid^="shelf-book-"]')
      if (book && ['/', '/demo'].includes(normalizePath(window.location.pathname))) {
        const bookId = (book.getAttribute('data-testid') || '').slice('shelf-book-'.length)
        if (/^[a-z0-9-]{1,32}$/.test(bookId)) track('demo_book_opened', { book_id: bookId }, { beacon: true })
      }
      if (cta) {
        track('cta_click', { cta_id: cta })
        if (cta === 'demo_book' && normalizePath(window.location.pathname) === '/') track('showcase_opened', { source: 'landing_demo_book' })
      }
      if (testId === 'copy-kickoff-prompt') {
        const mode = (document.querySelector('[data-testid="peek-prompt-text"]') as HTMLElement | null)?.dataset.mode || ''
        const intent = (document.querySelector('[data-testid="peek-prompt-text"]') as HTMLElement | null)?.dataset.intent || ''
        if (intent === 'update-ongoing') track('update_prompt_copied', { mode: safeMode(mode) })
        else track('door_chosen', { door: 'own_ai_app', mode: safeMode(mode) })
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
          }
          // Other external links are covered by GA4 enhanced measurement (click / outbound).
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
    checkSetupValidation()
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
    track('js_error', { error_type: safeErrorType(e.error && e.error.name), source_file: fileOnly(e.filename) })
  })
  window.addEventListener('unhandledrejection', (e) => {
    if (!analyticsPageEligible()) return
    const reason = e.reason as { name?: string } | undefined
    track('js_error', { error_type: safeErrorType(reason?.name, 'UnhandledRejection'), source_file: '' })
  })

  // Leaving setup: the tab is hidden or closed (mobile tab close included), sent by beacon.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return
    if (normalizePath(window.location.pathname) === '/setup') noteSetupLeft(true)
  })
  window.addEventListener('pagehide', () => {
    if (normalizePath(window.location.pathname) === '/setup') noteSetupLeft(true)
  })
}
let pendingWaitlist = false

function safeMode(mode: string): string {
  return ['chat', 'preview', 'website'].includes(mode) ? mode : 'unknown'
}

const ERROR_TYPES = ['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'URIError', 'EvalError', 'AggregateError', 'UnhandledRejection']
function safeErrorType(name: unknown, fallback = 'Error'): string {
  return typeof name === 'string' && ERROR_TYPES.includes(name) ? name : fallback
}

// Landing sections: one section_view per section per visit to the landing page.
const LANDING_SECTIONS: Record<string, string> = {
  how: 'how_it_works',
  demo: 'demo_shelf',
  why: 'about',
  substack: 'substack',
}
let sectionObserver: IntersectionObserver | null = null
let sectionRetry = 0
let sectionTries = 0

function stopWatchingLandingSections() {
  sectionObserver?.disconnect()
  sectionObserver = null
  window.clearTimeout(sectionRetry)
}

function watchLandingSections() {
  if (typeof IntersectionObserver === 'undefined') return
  stopWatchingLandingSections()
  sectionTries = 0
  const found = Object.keys(LANDING_SECTIONS)
    .map((id) => document.getElementById(id))
    .filter((el): el is HTMLElement => Boolean(el))
  if (!found.length) {
    // The landing may not be painted yet on the first route call.
    if (sectionTries++ > 20) return
    sectionRetry = window.setTimeout(() => {
      if (normalizePath(window.location.pathname) === '/' && canSend()) watchLandingSections()
    }, 300)
    return
  }
  sectionObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        const id = LANDING_SECTIONS[entry.target.id]
        if (!id || sentSections.has(id)) continue
        sentSections.add(id)
        track('section_view', { section_id: id })
        sectionObserver?.unobserve(entry.target)
      }
    },
    { threshold: 0.3 },
  )
  found.forEach((el) => sectionObserver?.observe(el))
}

// Setup validation nudges: report only a fixed step and a fixed field id, never the message or any typed value.
const nudgeSeen = new Map<string, boolean>()
function checkSetupValidation() {
  if (normalizePath(window.location.pathname) !== '/setup') return
  const page = document.querySelector('.qs-page[data-step]')
  const step = Number(page?.getAttribute('data-step')) || 1
  const stepNudge = document.querySelector('[data-testid="step-nudge"]')
  const buildNudge = document.querySelector('[data-testid="build-nudge"]')
  const waitlistNote = document.querySelector('[data-testid="waitlist-note"]')
  const fire = (key: string, present: boolean, field: string, atStep: number) => {
    const was = nudgeSeen.get(key) || false
    nudgeSeen.set(key, present)
    if (present && !was) track('setup_validation_error', { step: atStep, field_id: field })
  }
  fire('step', Boolean(stepNudge), step === 1 ? 'parent_consent' : 'reader_nickname', step)
  let buildField = 'build'
  if (buildNudge) {
    const pin = document.querySelector('[data-testid="parent-pin-setup"]')
    const nick = (document.querySelector('[data-testid="nickname-input"]') as HTMLInputElement | null)?.value
    if (pin?.getAttribute('aria-invalid') === 'true') buildField = 'parent_pin'
    else if (nick !== undefined && nick.trim() === '') buildField = 'reader_nickname'
    else if (document.querySelector('[data-testid="consent-checkbox"]:not(:checked)')) buildField = 'parent_consent'
  }
  fire('build', Boolean(buildNudge), buildField, 4)
  fire('waitlist', Boolean(waitlistNote), 'waitlist_email', 4)
}

// Cloudflare Web Analytics: cookieless visit counts, on the staging and live hosts only, public pages only.
// It does not depend on the Google Analytics choice, so it shows how many visitors arrive in total.
const CF_STAGING_HOSTS = ['staging-landing.mylanguageadventure-public.pages.dev']
const CF_LIVE_HOSTS = ['mylanguageadventure.com', 'www.mylanguageadventure.com']
const CF_BEACON_HOSTS = [...CF_STAGING_HOSTS, ...CF_LIVE_HOSTS]

/** True on the live site hostnames, where the privacy note should not call this a test site. */
export function isLiveHost(hostname: string = window.location.hostname): boolean {
  return CF_LIVE_HOSTS.includes(hostname)
}

function cloudflareToken(): string {
  const cfg = typeof window !== 'undefined' ? window.__MLA_ANALYTICS__ : undefined
  const host = typeof window !== 'undefined' ? window.location.hostname : ''
  const t = CF_LIVE_HOSTS.includes(host) ? cfg?.cfBeaconTokenLive : CF_STAGING_HOSTS.includes(host) ? cfg?.cfBeaconToken : ''
  return /^[a-f0-9]{32}$/.test(String(t || '')) ? String(t) : ''
}

export function cloudflareBeaconEligible(pathname: string = window.location.pathname): boolean {
  return IS_SHOWCASE && isAllowedPath(pathname) && CF_BEACON_HOSTS.includes(window.location.hostname) && Boolean(cloudflareToken())
}

function syncCloudflareBeacon(path: string) {
  const existing = document.querySelector('script[data-mla-analytics="cf"]')
  if (!cloudflareBeaconEligible(path)) {
    existing?.remove()
    return
  }
  if (existing) return
  const s = document.createElement('script')
  s.defer = true
  s.src = 'https://static.cloudflareinsights.com/beacon.min.js'
  s.setAttribute('data-cf-beacon', JSON.stringify({ token: cloudflareToken(), spa: false }))
  s.dataset.mlaAnalytics = 'cf'
  document.head.appendChild(s)
}

// The Cloudflare beacon also reports single-page route changes. Drop any report whose page is not a public page,
// so reader, settings, preview and story link routes are never counted, even after arriving from a public page.
let cfGuardInstalled = false
function guardCloudflareSpa() {
  if (cfGuardInstalled || typeof window.fetch !== 'function') return
  cfGuardInstalled = true
  const nativeFetch = window.fetch.bind(window)
  const beaconHost = (url: string) => {
    try {
      const u = new URL(url, window.location.href)
      return u.hostname === 'cloudflareinsights.com' || (u.hostname.endsWith('.cloudflareinsights.com') && u.pathname.includes('/cdn-cgi/rum'))
    } catch {
      return false
    }
  }
  const pageOf = (body: unknown): string | null => {
    try {
      if (typeof body !== 'string') return null
      const data = JSON.parse(body) as { location?: string }
      return typeof data.location === 'string' ? new URL(data.location).pathname : null
    } catch {
      return null
    }
  }
  const blocked = (url: string, body: unknown) => {
    if (!beaconHost(url)) return false
    if (!IS_SHOWCASE || !CF_BEACON_HOSTS.includes(window.location.hostname)) return true
    const reported = pageOf(body)
    const path = reported ?? window.location.pathname
    return !isAllowedPath(path) || !isAllowedPath(window.location.pathname)
  }
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (beaconHost(url) && blocked(url, init?.body)) return Promise.resolve(new Response(null, { status: 204 }))
    return nativeFetch(input, init)
  }) as typeof window.fetch
  const nativeBeacon = navigator.sendBeacon?.bind(navigator)
  if (nativeBeacon) {
    navigator.sendBeacon = ((url: string | URL, data?: BodyInit | null) => {
      const href = typeof url === 'string' ? url : url.href
      if (beaconHost(href)) {
        if (typeof data === 'string') {
          if (blocked(href, data)) return true
        } else if (!isAllowedPath(window.location.pathname)) {
          return true
        }
      }
      return nativeBeacon(url, data)
    }) as typeof navigator.sendBeacon
  }
}
