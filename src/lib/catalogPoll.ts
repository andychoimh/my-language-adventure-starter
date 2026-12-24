// Live chapter catalog polling for the "New Chapter Ready!" banner and the bookshelf badge.
// The build writes /catalog.json (served with Cache-Control: no-store). The app checks it every
// 30 seconds while the tab is visible, and right away when the tab becomes visible or focused.

export const CATALOG_POLL_MS = 30_000
export const CATALOG_PATH = '/catalog.json'

export type CatalogChapter = {
  id: string
  reader: string
  chapterNumber: number
  title: string
  parentChapterId: string | null
  requiredTomorrowPick: string | null
}

export type Catalog = {
  buildId: string
  generatedAt: string
  chapters: CatalogChapter[]
}

export type BundledChapterMeta = {
  id: string
  chapterNumber?: number
}

export type PickMap = Record<string, { tomorrowChoiceId?: string | null; tomorrowPick?: string | null; completedAt?: number | null; phase?: string } | null | undefined>

function str(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null
}

/** Parse and validate a catalog payload. Returns null for anything malformed. */
export function parseCatalog(data: unknown): Catalog | null {
  if (!data || typeof data !== 'object') return null
  const raw = data as Record<string, unknown>
  if (!Array.isArray(raw.chapters)) return null
  const chapters: CatalogChapter[] = []
  for (const item of raw.chapters) {
    if (!item || typeof item !== 'object') continue
    const c = item as Record<string, unknown>
    const id = str(c.id)
    const reader = str(c.reader)
    if (!id || !reader) continue
    const num = typeof c.chapterNumber === 'number' && Number.isFinite(c.chapterNumber) ? c.chapterNumber : Number(/-ch(\d+)/.exec(id)?.[1] ?? 0)
    chapters.push({
      id,
      reader,
      chapterNumber: num,
      title: typeof c.title === 'string' ? c.title : '',
      parentChapterId: str(c.parentChapterId),
      requiredTomorrowPick: str(c.requiredTomorrowPick),
    })
  }
  return {
    buildId: typeof raw.buildId === 'string' ? raw.buildId : '',
    generatedAt: typeof raw.generatedAt === 'string' ? raw.generatedAt : '',
    chapters,
  }
}

function pickOf(map: PickMap, chapterId: string | null): string | null {
  if (!chapterId) return null
  const rec = map[chapterId]
  if (!rec) return null
  return rec.tomorrowChoiceId ?? rec.tomorrowPick ?? null
}

/** Catalog chapters for one reader that this reader may see, given their saved Tomorrow picks. */
export function visibleCatalogChapters(catalog: Catalog, reader: string, picks: PickMap): CatalogChapter[] {
  const list = catalog.chapters.filter((c) => c.reader === reader)
  const byId = new Map(list.map((c) => [c.id, c]))
  const memo = new Map<string, boolean>()
  const visible = (c: CatalogChapter, trail: Set<string>): boolean => {
    const cached = memo.get(c.id)
    if (cached !== undefined) return cached
    if (trail.has(c.id)) return false
    trail.add(c.id)
    let ok = true
    const parent = c.parentChapterId ? byId.get(c.parentChapterId) : undefined
    if (c.parentChapterId && parent && !visible(parent, trail)) ok = false
    if (ok && c.requiredTomorrowPick && pickOf(picks, c.parentChapterId) !== c.requiredTomorrowPick) ok = false
    trail.delete(c.id)
    memo.set(c.id, ok)
    return ok
  }
  return list.filter((c) => visible(c, new Set())).sort((a, b) => a.chapterNumber - b.chapterNumber)
}

/**
 * The next chapter after `currentChapterId` that is live in the catalog, visible for this reader's
 * saved picks, but missing from the bundle this page loaded. Null when nothing new has arrived.
 */
export function findArrivedNextChapter(
  catalog: Catalog | null,
  reader: string,
  currentChapterId: string,
  currentChapterNumber: number,
  bundled: BundledChapterMeta[],
  picks: PickMap,
): CatalogChapter | null {
  if (!catalog) return null
  const bundledIds = new Set(bundled.map((b) => b.id))
  const visible = visibleCatalogChapters(catalog, reader, picks)
  const currentPick = pickOf(picks, currentChapterId)
  const candidates = visible.filter((c) => {
    if (bundledIds.has(c.id)) return false
    if (c.chapterNumber !== currentChapterNumber + 1) return false
    if (c.parentChapterId && c.parentChapterId !== currentChapterId) return false
    if (c.requiredTomorrowPick && c.requiredTomorrowPick !== currentPick) return false
    return true
  })
  return candidates[0] ?? null
}

/**
 * Visible catalog chapters for a reader that sit after their latest completed chapter and are
 * missing from the loaded bundle: newly deployed chapters the bookshelf should flag as "New!".
 */
export function findArrivedAhead(
  catalog: Catalog | null,
  reader: string,
  lastCompletedNumber: number,
  bundled: BundledChapterMeta[],
  picks: PickMap,
): CatalogChapter[] {
  if (!catalog || lastCompletedNumber < 1) return []
  const bundledIds = new Set(bundled.map((b) => b.id))
  return visibleCatalogChapters(catalog, reader, picks).filter((c) => !bundledIds.has(c.id) && c.chapterNumber > lastCompletedNumber)
}

export async function fetchCatalog(fetcher: typeof fetch = fetch): Promise<Catalog | null> {
  try {
    const res = await fetcher(`${CATALOG_PATH}?t=${Date.now()}`, { cache: 'no-store' })
    if (!res.ok) return null
    // Static hosting may label .json as octet-stream, so parse the text and let parseCatalog reject HTML fallbacks.
    const text = await res.text()
    if (!text.trim().startsWith('{')) return null
    return parseCatalog(JSON.parse(text))
  } catch {
    return null
  }
}

type PollEnv = {
  setInterval: (fn: () => void, ms: number) => unknown
  clearInterval: (id: unknown) => void
  document?: { visibilityState?: string; addEventListener: (t: string, fn: () => void) => void; removeEventListener: (t: string, fn: () => void) => void }
  window?: { addEventListener: (t: string, fn: () => void) => void; removeEventListener: (t: string, fn: () => void) => void }
}

/**
 * Start polling the catalog. Calls `onCatalog` with every successfully parsed catalog.
 * Polls every 30 s only while the tab is visible, and immediately on visibilitychange / focus.
 * Returns a stop function.
 */
export function startCatalogPolling(
  onCatalog: (catalog: Catalog) => void,
  options: { intervalMs?: number; fetcher?: typeof fetch; env?: PollEnv } = {},
): () => void {
  const intervalMs = options.intervalMs ?? CATALOG_POLL_MS
  const env = options.env ?? (globalThis as unknown as PollEnv)
  const doc = env.document
  let stopped = false
  let inFlight = false

  const isVisible = () => !doc || doc.visibilityState === undefined || doc.visibilityState === 'visible'

  const check = async () => {
    if (stopped || inFlight || !isVisible()) return
    inFlight = true
    try {
      const catalog = await fetchCatalog(options.fetcher)
      if (!stopped && catalog) onCatalog(catalog)
    } finally {
      inFlight = false
    }
  }
  const onVisible = () => {
    if (isVisible()) void check()
  }

  void check()
  const timer = env.setInterval(() => void check(), intervalMs)
  doc?.addEventListener('visibilitychange', onVisible)
  env.window?.addEventListener('focus', onVisible)

  return () => {
    stopped = true
    env.clearInterval(timer)
    doc?.removeEventListener('visibilitychange', onVisible)
    env.window?.removeEventListener('focus', onVisible)
  }
}
