// Parent PIN checks happen on the server (POST /api/verify-pin). The live PIN is the PARENT_PIN secret,
// unless a parent changed it in Parent Settings (then a salted hash in D1 wins).
// The PIN is never bundled into the site's JavaScript and never written to localStorage.

export type PinCheck = 'ok' | 'wrong' | 'locked' | 'unconfigured' | 'dev' | 'error'

function isLocalDevHost(): boolean {
  try {
    const host = window.location.hostname
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]'
  } catch {
    return false
  }
}

/** Ask the server whether this PIN is the family's Parent PIN. */
export async function verifyParentPin(pin: string): Promise<PinCheck> {
  try {
    const res = await fetch('/api/verify-pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ pin }),
    })
    const type = res.headers.get('content-type') || ''
    // Plain local preview (vite) has no Worker, so the route is missing or falls back to the page HTML.
    if (res.status === 404 || res.status === 405 || !type.includes('application/json')) {
      return isLocalDevHost() ? 'dev' : 'error'
    }
    if (res.status === 200) return 'ok'
    if (res.status === 429) return 'locked'
    if (res.status === 503) return 'unconfigured'
    if (res.status === 401 || res.status === 403) return 'wrong'
    return 'error'
  } catch {
    return isLocalDevHost() ? 'dev' : 'error'
  }
}

export function pinCheckMessage(result: PinCheck): string {
  if (result === 'wrong') return 'Hmm, that PIN did not match. Give it another go.'
  if (result === 'locked') return 'Too many tries for now. Please wait a little while and try again.'
  if (result === 'unconfigured') return 'The Parent PIN is not set up on this site yet. A grown-up can add it in the hosting settings.'
  return 'The PIN check could not reach the server. Please check your connection and try again.'
}

const SETTINGS_UNLOCK_KEY = 'mla_settings_unlocked_v1'

/** Settings stays unlocked for this browser tab only (sessionStorage holds a flag, never the PIN). */
export function settingsUnlockedThisTab(): boolean {
  try {
    return sessionStorage.getItem(SETTINGS_UNLOCK_KEY) === '1'
  } catch {
    return false
  }
}

export function rememberSettingsUnlocked() {
  try {
    sessionStorage.setItem(SETTINGS_UNLOCK_KEY, '1')
  } catch {
    // Session storage may be blocked. The page stays unlocked in memory for this visit.
  }
}

export function forgetSettingsUnlocked() {
  try {
    sessionStorage.removeItem(SETTINGS_UNLOCK_KEY)
  } catch {
    // ignore
  }
}

export type PinChange = 'ok' | 'wrong' | 'locked' | 'invalid' | 'same' | 'unconfigured' | 'dev' | 'error'

/** Ask the server to change the live Parent PIN. Requires the current PIN. Neither PIN is stored in the browser. */
export async function changeParentPin(currentPin: string, newPin: string): Promise<PinChange> {
  try {
    const res = await fetch('/api/change-pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ currentPin, newPin }),
    })
    const type = res.headers.get('content-type') || ''
    if (res.status === 404 || res.status === 405 || !type.includes('application/json')) {
      return isLocalDevHost() ? 'dev' : 'error'
    }
    if (res.status === 200) return 'ok'
    if (res.status === 429) return 'locked'
    if (res.status === 503) return 'unconfigured'
    if (res.status === 401 || res.status === 403) return 'wrong'
    if (res.status === 400) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null
      return body?.error && /different/.test(body.error) ? 'same' : 'invalid'
    }
    return 'error'
  } catch {
    return isLocalDevHost() ? 'dev' : 'error'
  }
}

export function pinChangeMessage(result: PinChange): string {
  if (result === 'ok') return 'Done! Your new Parent PIN is live now. Use it next time you open the Parent Panel or Parent Settings.'
  if (result === 'wrong') return 'Hmm, the current PIN did not match, so nothing changed. Give it another go.'
  if (result === 'locked') return 'Too many tries for now. Please wait a little while and try again.'
  if (result === 'invalid') return 'The new Parent PIN needs 4 to 8 digits.'
  if (result === 'same') return 'That is already your current PIN. Pick a different one if you want to change it.'
  if (result === 'unconfigured') return 'The Parent PIN is not set up on this site yet. A grown-up can add it in the hosting settings.'
  if (result === 'dev') return 'Local preview: no server is running here, so the PIN was not changed.'
  return 'We could not reach the server to change the PIN. Please check your connection and try again.'
}

/** Keep only up to 8 digits while the parent types a PIN. */
export function cleanLivePinInput(value: string): string {
  return value.replace(/\D/g, '').slice(0, 8)
}

export function isLivePin(value: string): boolean {
  return /^\d{4,8}$/.test(value)
}
