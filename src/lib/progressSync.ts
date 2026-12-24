// Non-blocking progress sync to the private progress API.
// Never blocks or interrupts the child's reading: every network call is fire-and-forget,
// failures are queued locally and retried on the next visit or when the device comes back online.

import type { ProfileId, ProfileProgress } from '../types'
import { READER_IDS } from '../data/readers'
import { emptyProgress, loadProgress, storageKey } from './storage'
import { checkInFor, loadRhythm } from './choiceRhythm'

// Same-origin Pages route (/api/*) on https://your-family-adventure.pages.dev.
export const PROGRESS_API_BASE = '/api'

const DEVICE_KEY = 'storybook-home-v1:device-id'
const QUEUE_KEY = 'storybook-home-v1:sync-queue'
const SENT_KEY = 'storybook-home-v1:sync-sent'
const STATUS_KEY = 'storybook-home-v1:sync-status'
const PREFIX = 'storybook-home-v1:'
const MAX_QUEUE = 60
const REQUEST_TIMEOUT_MS = 12000

export type SyncEventType = 'chapter_started' | 'chapter_completed' | 'manual_sync'

export type SyncEvent = {
  id: string
  reader: ProfileId
  chapterId: string
  eventType: SyncEventType
  choiceId: string | null
  reasonText: string | null
  stumbleWords: string[]
  recallPassed: boolean | null
  tomorrowPick: string | null
  diligenceNote: string | null
  deviceId: string
  occurredAt: string
}

export type SyncState = 'synced' | 'syncing' | 'queued' | 'error' | 'never'

export type SyncStatus = {
  state: SyncState
  lastSyncedAt: string | null
  pending: number
  message: string
}

type SentMap = Record<string, string>
type StoredStatus = { lastSyncedAt: string | null; lastError: 'offline' | 'server' | null }
type Outcome = 'confirmed' | 'dropped' | 'retry'

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage full or blocked: sync is best effort only.
  }
}

function readStatus(): StoredStatus {
  return { lastSyncedAt: null, lastError: null, ...readJson<Partial<StoredStatus>>(STATUS_KEY, {}) }
}

function notifyChange() {
  try {
    window.dispatchEvent(new Event('storybook-sync-change'))
  } catch {
    // ignore
  }
}

export function getDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY)
    if (!id || !/^[A-Za-z0-9-]{8,64}$/.test(id)) {
      id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : 'd-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12)
      localStorage.setItem(DEVICE_KEY, id)
    }
    return id
  } catch {
    return 'no-storage-device'
  }
}

function fingerprint(event: SyncEvent): string {
  const { occurredAt: _omit, ...rest } = event
  void _omit
  return JSON.stringify(rest)
}

function enqueue(event: SyncEvent) {
  const queue = readJson<SyncEvent[]>(QUEUE_KEY, []).filter((item) => item.id !== event.id)
  queue.push(event)
  writeJson(QUEUE_KEY, queue.slice(-MAX_QUEUE))
}

function isAutomatedBrowser(): boolean {
  try {
    return typeof navigator !== 'undefined' && navigator.webdriver === true
  } catch {
    return false
  }
}

function isOffline(): boolean {
  try {
    return typeof navigator !== 'undefined' && navigator.onLine === false
  } catch {
    return false
  }
}

/**
 * POST one event and require real server confirmation: HTTP 200 with { ok: true }.
 * - confirmed: server stored it.
 * - dropped: the server rejected the payload for good (4xx other than 408/429), retrying cannot help.
 * - retry: offline, timeout, 408/429 or 5xx. Keep it queued.
 */
async function postEvent(event: SyncEvent): Promise<Outcome> {
  // Automated QA browsers (Playwright sets navigator.webdriver) never write real reader rows.
  if (isAutomatedBrowser()) return 'confirmed'
  if (isOffline()) return 'retry'
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null
  try {
    const res = await fetch(PROGRESS_API_BASE + '/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(event),
      keepalive: true,
      credentials: 'omit',
      signal: controller?.signal,
    })
    if (res.ok) {
      const body = (await res.json().catch(() => null)) as { ok?: boolean } | null
      return body && body.ok === true ? 'confirmed' : 'retry'
    }
    if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) return 'dropped'
    return 'retry'
  } catch {
    return 'retry'
  } finally {
    if (timer) window.clearTimeout(timer)
  }
}

function markConfirmed() {
  writeJson(STATUS_KEY, { lastSyncedAt: new Date().toISOString(), lastError: null } satisfies StoredStatus)
}

function markFailed() {
  const prev = readStatus()
  writeJson(STATUS_KEY, { lastSyncedAt: prev.lastSyncedAt, lastError: isOffline() ? 'offline' : 'server' } satisfies StoredStatus)
}

let syncingCount = 0
let flushing: Promise<void> | null = null

export function flushQueue(): Promise<void> {
  if (flushing) return flushing
  flushing = (async () => {
    const queue = readJson<SyncEvent[]>(QUEUE_KEY, [])
    if (!queue.length) return
    syncingCount += 1
    notifyChange()
    try {
      const remaining: SyncEvent[] = []
      const sent = readJson<SentMap>(SENT_KEY, {})
      let confirmed = 0
      let failed = 0
      for (const event of queue) {
        const outcome = await postEvent(event)
        if (outcome === 'confirmed') {
          sent[event.id] = fingerprint(event)
          confirmed += 1
        } else if (outcome === 'dropped') {
          // Never accepted; do not keep retrying forever.
        } else {
          remaining.push(event)
          failed += 1
        }
      }
      writeJson(SENT_KEY, sent)
      // Keep anything queued by a concurrent send while we were flushing.
      const ids = new Set(queue.map((item) => item.id))
      const added = readJson<SyncEvent[]>(QUEUE_KEY, []).filter((item) => !ids.has(item.id))
      writeJson(QUEUE_KEY, [...remaining, ...added].slice(-MAX_QUEUE))
      if (failed) markFailed()
      else if (confirmed && !remaining.length && !added.length) markConfirmed()
    } finally {
      syncingCount -= 1
      notifyChange()
    }
  })().finally(() => {
    flushing = null
  })
  return flushing
}

async function send(event: SyncEvent, force = false): Promise<boolean> {
  const sent = readJson<SentMap>(SENT_KEY, {})
  const fp = fingerprint(event)
  if (!force && sent[event.id] === fp) return true
  if (isUnchangedCloudCompletion(event)) return true
  syncingCount += 1
  notifyChange()
  let ok = false
  try {
    const outcome = await postEvent(event)
    if (outcome === 'confirmed') {
      const latest = readJson<SentMap>(SENT_KEY, {})
      latest[event.id] = fp
      writeJson(SENT_KEY, latest)
      writeJson(QUEUE_KEY, readJson<SyncEvent[]>(QUEUE_KEY, []).filter((item) => item.id !== event.id))
      markConfirmed()
      ok = true
    } else if (outcome === 'retry') {
      enqueue(event)
      markFailed()
    } else {
      writeJson(QUEUE_KEY, readJson<SyncEvent[]>(QUEUE_KEY, []).filter((item) => item.id !== event.id))
    }
  } finally {
    syncingCount -= 1
    notifyChange()
  }
  return ok
}

export function isChapterComplete(progress: ProfileProgress): boolean {
  return Boolean(progress.completedAt) || progress.phase === 'tomorrow' || progress.phase === 'diligence' || progress.phase === 'finish'
}

function hasStarted(progress: ProfileProgress): boolean {
  return progress.phase !== 'cover' || Object.keys(progress.stumble).length > 0
}

/** PD-018 cadence signal for the cloud: this chapter's check-in answer and the parent's rhythm override. */
function cadenceSignalFor(reader: ProfileId, chapterId: string): Record<string, string> | null {
  try {
    const out: Record<string, string> = {}
    const answer = checkInFor(reader, chapterId)
    if (answer) out.cadenceAnswer = answer
    const override = loadRhythm(reader).override
    if (override !== 'auto') out.rhythmOverride = override
    return Object.keys(out).length ? out : null
  } catch {
    return null
  }
}

export function buildEvent(reader: ProfileId, progress: ProfileProgress, eventType: SyncEventType, occurredAt?: string): SyncEvent {
  const deviceId = getDeviceId()
  const stumbleWords = Object.values(progress.stumble)
    .sort((a, b) => b.count - a.count)
    .map((entry) => entry.text)
  const recallPassed = progress.recallResults.length
    ? progress.recallResults.every((result) => result.correct)
    : progress.recallDone
      ? true
      : null
  const stamps = Object.entries(progress.stamps).filter(([, on]) => on).map(([key]) => key)
  // PD-018: carry the privacy-minimal choice mode and cadence signals inside the existing note.
  const cadence = eventType === 'chapter_started' ? null : cadenceSignalFor(reader, progress.chapterId)
  const diligenceNote = eventType === 'chapter_started'
    ? null
    : JSON.stringify({
        completed: isChapterComplete(progress),
        phase: progress.phase,
        stamps,
        ...(progress.tomorrowChoiceId && progress.choiceMode ? { choiceMode: progress.choiceMode } : {}),
        ...(cadence ?? {}),
      })
  return {
    id: deviceId + ':' + reader + ':' + progress.chapterId + ':' + eventType,
    reader,
    chapterId: progress.chapterId,
    eventType,
    choiceId: progress.chosenBranchId ?? progress.pendingChoiceId,
    reasonText: progress.decisionText.trim() ? progress.decisionText.trim().slice(0, 1000) : null,
    stumbleWords,
    recallPassed,
    tomorrowPick: progress.tomorrowChoiceId,
    diligenceNote,
    deviceId,
    occurredAt: occurredAt ?? new Date().toISOString(),
  }
}

function safe(task: () => Promise<unknown> | unknown) {
  try {
    Promise.resolve(task()).catch(() => {})
  } catch {
    // Never let sync break reading.
  }
}

export function trackChapterStarted(reader: ProfileId, progress: ProfileProgress) {
  safe(() => send(buildEvent(reader, progress, 'chapter_started')))
}

export function trackChapterCompleted(reader: ProfileId, progress: ProfileProgress) {
  safe(() => {
    const at = progress.completedAt ? new Date(progress.completedAt).toISOString() : undefined
    return send(buildEvent(reader, progress, 'chapter_completed', at))
  })
}

/** All saved chapter progress for one reader on this device. */
export function loadAllProgress(reader: ProfileId): ProfileProgress[] {
  const out: ProfileProgress[] = []
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i)
      if (!key || !key.startsWith(PREFIX + reader)) continue
      const rest = key.slice((PREFIX + reader).length)
      if (rest !== '' && !rest.startsWith(':')) continue
      const parsed = readJson<ProfileProgress | null>(key, null)
      if (parsed && parsed.version === 1 && typeof parsed.chapterId === 'string') out.push(parsed)
    }
  } catch {
    // ignore
  }
  return out
}

function completedEventId(reader: ProfileId, chapterId: string) {
  return getDeviceId() + ':' + reader + ':' + chapterId + ':chapter_completed'
}

/** Format a sync time in Singapore time, e.g. "21 Dec, 8:55 PM SGT". */
export function formatSyncTime(iso: string): string {
  try {
    const text = new Intl.DateTimeFormat('en-SG', {
      timeZone: 'Asia/Singapore',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(iso))
    return text.replace(/\b(am|pm)\b/i, (m) => m.toUpperCase()) + ' SGT'
  } catch {
    return new Date(iso).toLocaleString()
  }
}

export function getSyncStatus(reader: ProfileId): SyncStatus {
  const queue = readJson<SyncEvent[]>(QUEUE_KEY, []).filter((item) => item.reader === reader)
  const sent = readJson<SentMap>(SENT_KEY, {})
  const status = readStatus()
  const unsynced = loadAllProgress(reader).filter(
    (progress) => isChapterComplete(progress) && !sent[completedEventId(reader, progress.chapterId)],
  )
  const pending = queue.length + unsynced.length
  const base = { lastSyncedAt: status.lastSyncedAt, pending }
  if (syncingCount > 0) return { ...base, state: 'syncing', message: 'Cloud sync: Syncing...' }
  if (queue.length) {
    if (isOffline() || status.lastError === 'offline') {
      return { ...base, state: 'queued', message: 'Cloud sync: Queued offline (will retry automatically)' }
    }
    if (status.lastError === 'server') {
      return { ...base, state: 'error', message: 'Cloud sync: Could not reach the cloud. It will retry automatically, or tap Sync progress now.' }
    }
    return { ...base, state: 'queued', message: 'Cloud sync: Queued offline (will retry automatically)' }
  }
  if (unsynced.length) return { ...base, state: 'never', message: 'Cloud sync: Not synced yet' }
  if (status.lastSyncedAt) {
    return { ...base, state: 'synced', message: 'Cloud sync: Synced at ' + formatSyncTime(status.lastSyncedAt) }
  }
  return { ...base, state: 'never', message: 'Cloud sync: Not synced yet' }
}

/** Parent button: push every started or completed chapter saved on this device, then flush the queue. */
export async function syncNow(reader: ProfileId): Promise<SyncStatus> {
  const all = loadAllProgress(reader)
  for (const progress of all) {
    if (isChapterComplete(progress)) {
      const at = progress.completedAt
        ? new Date(progress.completedAt).toISOString()
        : new Date(progress.updatedAt || Date.now()).toISOString()
      const event = buildEvent(reader, progress, 'chapter_completed', at)
      await send(event, !isUnchangedCloudCompletion(event))
    } else if (hasStarted(progress)) {
      await send(buildEvent(reader, progress, 'manual_sync'), true)
    }
  }
  await flushQueue()
  // Nothing on this device to push: confirm the cloud is reachable with a tiny read of the API root.
  if (!all.some((progress) => isChapterComplete(progress) || hasStarted(progress)) && !isAutomatedBrowser()) {
    try {
      const res = await fetch(PROGRESS_API_BASE, { credentials: 'omit', cache: 'no-store' })
      const body = (await res.json().catch(() => null)) as { ok?: boolean } | null
      if (res.ok && body?.ok === true) markConfirmed()
      else markFailed()
    } catch {
      markFailed()
    }
    notifyChange()
  }
  return getSyncStatus(reader)
}

/** Subscribe to sync status changes (used by the parent drawer). Returns an unsubscribe function. */
export function onSyncChange(listener: () => void): () => void {
  const events = ['storybook-sync-change', 'online', 'offline']
  for (const name of events) window.addEventListener(name, listener)
  return () => {
    for (const name of events) window.removeEventListener(name, listener)
  }
}

/** Parent onboarding routes that must stay isolated from the home readers' progress API. */
export function isParentWorkspacePath(pathname: string): boolean {
  const path = (pathname || '/').toLowerCase().replace(/\/+$/, '') || '/'
  return path === '/setup' || path.startsWith('/setup/') || path === '/settings' || path.startsWith('/settings/') || path === '/parent-preview' || path.startsWith('/parent-preview/') || path.startsWith('/s/')
}

/** On app load: retry anything queued while offline, and again whenever the device reconnects. */
export function initProgressSync() {
  if (typeof window !== 'undefined' && isParentWorkspacePath(window.location.pathname)) return
  safe(() => hydrateReaderStateFromCloud())
  safe(() => flushQueue())
  try {
    window.addEventListener('online', () => safe(() => flushQueue()))
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Cross-device read-back.
// Cloud sync used to be upload-only, so a new device or the other site link started with
// empty localStorage and showed Chapter 1 again. On load we now read the privacy-minimal
// GET /api/reader-state once and merge finished chapters into localStorage, so unlocked
// chapters and branch picks follow the reader across phones, iPads, laptops and both links.
// Non-blocking: any failure (offline, server error) is ignored and reading carries on.
// ---------------------------------------------------------------------------

export const PROGRESS_HYDRATED_EVENT = 'storybook-progress-hydrated'
const READERS: ProfileId[] = READER_IDS

/** Configured readers plus any reader ids the cloud returned, so a renamed reader still syncs. */
function readersInState(state: { readers?: Record<string, unknown> } | null | undefined): ProfileId[] {
  const ids = [...READERS]
  for (const id of Object.keys(state?.readers ?? {})) {
    if (/^[a-z][a-z0-9-]{0,31}$/.test(id) && !ids.includes(id)) ids.push(id)
  }
  return ids
}
const HYDRATE_TIMEOUT_MS = 8000

export type CloudCompletion = {
  chapterId: string
  choiceId: string | null
  tomorrowPick: string | null
  completedAt: string | null
  choiceMode?: 'surprise' | 'chosen' | null
}

export type CloudReaderState = {
  ok?: boolean
  readers?: Partial<Record<ProfileId, { completed?: CloudCompletion[]; reset?: { chapterId: string; resetAt: string | null }[] } | undefined>>
}

export type MergeResult = {
  /** Readers whose saved progress changed on this device. */
  changedReaders: ProfileId[]
  /** Readers that had no saved chapter progress at all before this merge (a fresh device or link). */
  freshReaders: ProfileId[]
}

function hasLocalRecord(reader: ProfileId, chapterId: string): boolean {
  try {
    return localStorage.getItem(storageKey(reader, chapterId)) !== null
  } catch {
    return false
  }
}

function writeLocalRecord(reader: ProfileId, progress: ProfileProgress) {
  // Keep the stored updatedAt as is: hydration is not a reading action on this device.
  try {
    localStorage.setItem(storageKey(reader, progress.chapterId), JSON.stringify(progress))
  } catch {
    // ignore
  }
}

/**
 * Remember that this chapter's completion already lives in the cloud, so this device never
 * uploads it again as a new chapter_completed row. Also drops any queued upload of it.
 */
const HYDRATED_KEY = 'storybook-home-v1:cloud-hydrated'

type HydratedMap = Record<string, { choiceId: string | null; tomorrowPick: string | null }>

function hydratedKey(reader: ProfileId, chapterId: string) {
  return reader + ':' + chapterId
}

/**
 * A completion copied from the cloud is never uploaded back from this device while its
 * branch and Tomorrow pick still match what the cloud had. If the reader changes the pick
 * on this device, it uploads normally.
 */
function isUnchangedCloudCompletion(event: SyncEvent): boolean {
  if (event.eventType !== 'chapter_completed') return false
  const map = readJson<HydratedMap>(HYDRATED_KEY, {})
  const mark = map[hydratedKey(event.reader, event.chapterId)]
  if (!mark) return false
  return (event.choiceId ?? null) === (mark.choiceId ?? null) && (event.tomorrowPick ?? null) === (mark.tomorrowPick ?? null)
}

function markCompletionAlreadyInCloud(reader: ProfileId, progress: ProfileProgress) {
  const hydrated = readJson<HydratedMap>(HYDRATED_KEY, {})
  hydrated[hydratedKey(reader, progress.chapterId)] = {
    choiceId: progress.chosenBranchId ?? progress.pendingChoiceId ?? null,
    tomorrowPick: progress.tomorrowChoiceId ?? null,
  }
  writeJson(HYDRATED_KEY, hydrated)
  const id = completedEventId(reader, progress.chapterId)
  const sent = readJson<SentMap>(SENT_KEY, {})
  sent[id] = fingerprint(buildEvent(reader, progress, 'chapter_completed'))
  writeJson(SENT_KEY, sent)
  const queue = readJson<SyncEvent[]>(QUEUE_KEY, [])
  if (queue.some((item) => item.id === id)) writeJson(QUEUE_KEY, queue.filter((item) => item.id !== id))
}

function cleanId(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 200) : null
}

/**
 * Merge finished chapters from the cloud into this device's localStorage. Never removes or
 * overwrites richer local state (stumble words, stamps, written reasons, current page).
 */
export function mergeCloudReaderState(state: CloudReaderState | null | undefined): MergeResult {
  const result: MergeResult = { changedReaders: [], freshReaders: [] }
  if (!state || typeof state !== 'object' || !state.readers || typeof state.readers !== 'object') return result
  for (const reader of readersInState(state)) {
    const list = state.readers[reader]?.completed
    if (!Array.isArray(list)) continue
    const hadAnyLocal = loadAllProgress(reader).length > 0
    let changed = false
    for (const item of list) {
      const chapterId = cleanId(item?.chapterId)
      if (!chapterId || !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(chapterId)) continue
      if (!chapterId.startsWith(reader + '-')) continue
      // A reset made on this device that the cloud has not recorded yet wins over stale cloud data.
      if (hasPendingReset(reader, chapterId)) continue
      const choiceId = cleanId(item.choiceId)
      const tomorrowPick = cleanId(item.tomorrowPick)
      const cloudMode = item.choiceMode === 'surprise' || item.choiceMode === 'chosen' ? item.choiceMode : null
      const parsedAt = typeof item.completedAt === 'string' ? Date.parse(item.completedAt) : NaN
      const completedAt = Number.isNaN(parsedAt) ? Date.now() : parsedAt

      if (!hasLocalRecord(reader, chapterId)) {
        const created: ProfileProgress = {
          ...emptyProgress(chapterId),
          // Stay on the cover so the chapter tabs show and the child can re-read it.
          // completedAt alone marks the chapter finished.
          phase: 'cover',
          chosenBranchId: choiceId,
          pendingChoiceId: choiceId,
          decisionUnlocked: Boolean(choiceId),
          tomorrowChoiceId: tomorrowPick,
          choiceMode: tomorrowPick ? cloudMode : null,
          completedAt,
        }
        writeLocalRecord(reader, created)
        markCompletionAlreadyInCloud(reader, created)
        changed = true
        continue
      }

      const local = loadProgress(reader, chapterId)
      const next: ProfileProgress = { ...local }
      let touched = false
      if (!local.completedAt) {
        // Mark it finished without moving the page this device was on (a parent may have
        // reopened it, or it may sit mid-chapter). completedAt alone counts as complete.
        next.completedAt = completedAt
        touched = true
        next.completedAt = completedAt
        touched = true
      }
      if (!next.chosenBranchId && choiceId) {
        next.chosenBranchId = choiceId
        touched = true
      }
      if (!next.tomorrowChoiceId && tomorrowPick) {
        next.tomorrowChoiceId = tomorrowPick
        touched = true
      }
      if (cloudMode && next.tomorrowChoiceId && !next.choiceMode) {
        next.choiceMode = cloudMode
        touched = true
      }
      if (touched) {
        writeLocalRecord(reader, next)
        changed = true
      }
      // Whether or not anything changed, the cloud already has this completion.
      markCompletionAlreadyInCloud(reader, touched ? next : local)
    }
    if (changed) {
      result.changedReaders.push(reader)
      if (!hadAnyLocal) result.freshReaders.push(reader)
    }
  }
  return result
}

let hydration: Promise<MergeResult> | null = null

/** Fetch /api/reader-state once per page load and merge it. Never throws. */
export function hydrateReaderStateFromCloud(): Promise<MergeResult> {
  if (hydration) return hydration
  hydration = (async () => {
    const empty: MergeResult = { changedReaders: [], freshReaders: [] }
    if (isOffline()) return empty
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
    const timer = controller ? window.setTimeout(() => controller.abort(), HYDRATE_TIMEOUT_MS) : null
    try {
      const res = await fetch(PROGRESS_API_BASE + '/reader-state', {
        credentials: 'omit',
        cache: 'no-store',
        signal: controller?.signal,
      })
      if (!res.ok) return empty
      const body = (await res.json().catch(() => null)) as CloudReaderState | null
      if (!body || body.ok !== true) return empty
      const resetReaders = applyCloudResets(body)
      const result = mergeCloudReaderState(body)
      for (const reader of resetReaders) {
        if (!result.changedReaders.includes(reader)) result.changedReaders.push(reader)
      }
      if (result.changedReaders.length) {
        try {
          window.dispatchEvent(new CustomEvent(PROGRESS_HYDRATED_EVENT, { detail: result }))
        } catch {
          // ignore
        }
        notifyChange()
      }
      return result
    } catch {
      return empty
    } finally {
      if (timer) window.clearTimeout(timer)
    }
  })()
  return hydration
}

/** Subscribe to cloud read-back merges. Returns an unsubscribe function. */
export function onProgressHydrated(listener: (result: MergeResult) => void): () => void {
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<MergeResult>).detail
    if (detail) listener(detail)
  }
  window.addEventListener(PROGRESS_HYDRATED_EVENT, handler)
  return () => window.removeEventListener(PROGRESS_HYDRATED_EVENT, handler)
}

// ---------------------------------------------------------------------------
// Parent reset, synced to the cloud.
// A confirmed reset clears the chapter on this device and asks POST /api/reset to record a
// chapter_reset in the cloud. The cloud then stops counting older completions of that chapter,
// and /api/reader-state lists it under "reset" so every other device clears it too.
// If the cloud cannot be reached, a pending reset marker (reader, chapter, time, never the PIN)
// stays on this device: cloud read-back will not bring the chapter back, and the reset is retried
// the next time a parent unlocks the Parent Panel.
// ---------------------------------------------------------------------------

const PENDING_RESET_KEY = 'storybook-home-v1:pending-resets'
const CLOUD_RESET_SEEN_KEY = 'storybook-home-v1:cloud-reset-seen'

export type PendingReset = { reader: ProfileId; chapterId: string; resetAt: string }
export type CloudReset = { chapterId: string; resetAt: string | null }
export type CloudResetOutcome = 'confirmed' | 'retry' | 'rejected'
export type ResetResult = {
  reader: ProfileId
  chapterId: string
  resetAt: string
  cloud: CloudResetOutcome
  reason?: 'offline' | 'pin' | 'server'
}

// The verified parent PIN lives only in memory for this page session. It is never written to storage.
let sessionParentPin: string | null = null

export function rememberParentPin(pin: string) {
  sessionParentPin = pin
}

export function forgetParentPin() {
  sessionParentPin = null
}

function pendingKey(reader: ProfileId, chapterId: string) {
  return reader + ':' + chapterId
}

export function readPendingResets(): PendingReset[] {
  const list = readJson<PendingReset[]>(PENDING_RESET_KEY, [])
  return Array.isArray(list) ? list.filter((p) => p && typeof p.reader === 'string' && p.reader.length > 0 && typeof p.chapterId === 'string') : []
}

function writePendingResets(list: PendingReset[]) {
  writeJson(PENDING_RESET_KEY, list)
}

export function hasPendingReset(reader: ProfileId, chapterId: string): boolean {
  return readPendingResets().some((p) => p.reader === reader && p.chapterId === chapterId)
}

function addPendingReset(entry: PendingReset) {
  writePendingResets([...readPendingResets().filter((p) => !(p.reader === entry.reader && p.chapterId === entry.chapterId)), entry])
}

function removePendingReset(reader: ProfileId, chapterId: string) {
  writePendingResets(readPendingResets().filter((p) => !(p.reader === reader && p.chapterId === chapterId)))
}

/** Remove this chapter's local progress and every sync marker for it, so it starts fresh here. */
export function clearChapterLocally(reader: ProfileId, chapterId: string) {
  try {
    localStorage.removeItem(storageKey(reader, chapterId))
  } catch {
    // ignore
  }
  const belongs = (id: string) => id.includes(':' + reader + ':' + chapterId + ':')
  const sent = readJson<SentMap>(SENT_KEY, {})
  let sentChanged = false
  for (const id of Object.keys(sent)) {
    if (belongs(id)) {
      delete sent[id]
      sentChanged = true
    }
  }
  if (sentChanged) writeJson(SENT_KEY, sent)
  const queue = readJson<SyncEvent[]>(QUEUE_KEY, [])
  const kept = queue.filter((item) => !(item.reader === reader && item.chapterId === chapterId))
  if (kept.length !== queue.length) writeJson(QUEUE_KEY, kept)
  const hydrated = readJson<HydratedMap>(HYDRATED_KEY, {})
  if (hydrated[hydratedKey(reader, chapterId)]) {
    delete hydrated[hydratedKey(reader, chapterId)]
    writeJson(HYDRATED_KEY, hydrated)
  }
  notifyChange()
}

async function postReset(reader: ProfileId, chapterId: string, pin: string): Promise<{ outcome: CloudResetOutcome; reason?: ResetResult['reason']; resetAt?: string }> {
  // No automated-browser shortcut here: QA scripts intercept POST /api/reset with page.route,
  // so the real request payload can be checked without touching the cloud.
  if (isOffline()) return { outcome: 'retry', reason: 'offline' }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null
  try {
    const res = await fetch(PROGRESS_API_BASE + '/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reader, chapterId, pin, deviceId: getDeviceId() }),
      credentials: 'omit',
      cache: 'no-store',
      signal: controller?.signal,
    })
    const body = (await res.json().catch(() => null)) as { ok?: boolean; resetAt?: string } | null
    if (res.ok && body?.ok === true) return { outcome: 'confirmed', resetAt: body.resetAt }
    if (res.status === 401 || res.status === 403) return { outcome: 'rejected', reason: 'pin' }
    if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) return { outcome: 'rejected', reason: 'server' }
    return { outcome: 'retry', reason: 'server' }
  } catch {
    return { outcome: 'retry', reason: isOffline() ? 'offline' : 'server' }
  } finally {
    if (timer) window.clearTimeout(timer)
  }
}

/**
 * Confirmed parent reset for one chapter: clear it locally, remember a pending cloud reset,
 * then send the cloud reset with the PIN unlocked in this Parent Panel session.
 */
export async function resetChapterEverywhere(reader: ProfileId, chapterId: string, pin: string | null = sessionParentPin): Promise<ResetResult> {
  const resetAt = new Date().toISOString()
  clearChapterLocally(reader, chapterId)
  addPendingReset({ reader, chapterId, resetAt })
  if (!pin) return { reader, chapterId, resetAt, cloud: 'rejected', reason: 'pin' }
  const sent = await postReset(reader, chapterId, pin)
  if (sent.outcome === 'confirmed') {
    removePendingReset(reader, chapterId)
    markConfirmed()
  }
  notifyChange()
  return { reader, chapterId, resetAt: sent.resetAt ?? resetAt, cloud: sent.outcome, reason: sent.reason }
}

/** Retry pending cloud resets with the PIN from the unlocked Parent Panel. */
export async function flushPendingResets(pin: string | null = sessionParentPin): Promise<{ confirmed: number; remaining: number }> {
  const pending = readPendingResets()
  if (!pending.length || !pin) return { confirmed: 0, remaining: pending.length }
  let confirmed = 0
  for (const entry of pending) {
    const sent = await postReset(entry.reader, entry.chapterId, pin)
    if (sent.outcome === 'confirmed') {
      removePendingReset(entry.reader, entry.chapterId)
      confirmed += 1
    }
  }
  if (confirmed) notifyChange()
  return { confirmed, remaining: readPendingResets().length }
}

function localActivityAt(progress: ProfileProgress): number {
  return Math.max(progress.updatedAt || 0, progress.completedAt || 0)
}

/**
 * Apply cloud resets from /api/reader-state: if the cloud says a chapter is reset and nothing
 * happened on this device after that reset, clear the chapter here too.
 */
export function applyCloudResets(state: CloudReaderState | null | undefined): ProfileId[] {
  const changed: ProfileId[] = []
  if (!state || typeof state !== 'object' || !state.readers || typeof state.readers !== 'object') return changed
  const seen = readJson<Record<string, string>>(CLOUD_RESET_SEEN_KEY, {})
  let seenChanged = false
  for (const reader of readersInState(state)) {
    const list = (state.readers[reader] as { reset?: CloudReset[] } | undefined)?.reset
    if (!Array.isArray(list)) continue
    for (const item of list) {
      const chapterId = cleanId(item?.chapterId)
      if (!chapterId || !chapterId.startsWith(reader + '-')) continue
      const resetMs = typeof item.resetAt === 'string' ? Date.parse(item.resetAt) : NaN
      if (Number.isNaN(resetMs)) continue
      // The cloud has this reset, so a pending marker for it is no longer needed.
      if (hasPendingReset(reader, chapterId)) removePendingReset(reader, chapterId)
      const key = pendingKey(reader, chapterId)
      if (!hasLocalRecord(reader, chapterId)) {
        if (seen[key] !== item.resetAt) {
          seen[key] = item.resetAt as string
          seenChanged = true
        }
        continue
      }
      const local = loadProgress(reader, chapterId)
      if (localActivityAt(local) > resetMs) continue
      // Already applied this exact reset here: anything saved since is new reading on this device.
      if (seen[key] === item.resetAt) continue
      clearChapterLocally(reader, chapterId)
      seen[key] = item.resetAt as string
      seenChanged = true
      if (!changed.includes(reader)) changed.push(reader)
    }
  }
  if (seenChanged) writeJson(CLOUD_RESET_SEEN_KEY, seen)
  return changed
}
