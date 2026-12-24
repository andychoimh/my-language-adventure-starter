// Family config for the reader app and Parent Settings.
// A family's AI helper saves the config from /setup as family-config.json at the repo root.
// The app bundles family-config.json when it exists, and otherwise falls back to
// family-config.example.json (the template's demo config), so the choices a parent made in
// /setup (reading helpers, Parent PIN) drive the deployed book without hand edits.
// This module is safe to import from Node test scripts: it never uses Vite-only syntax.

export type ReaderHelpers = {
  pinyinHints: boolean
  englishHints: boolean
  goldenPhrases: boolean
}

export type FamilyConfigReader = {
  readerId: string
  nickname: string
  targetLanguageName: string | null
  storyVersion: number
  ageTier: string | null
  region: string | null
  language: string | null
  comfort: string | null
  helpers: ReaderHelpers
  vibes: string[]
  lovesText: string
  storyEdge: string | null
  skipTopics: string[]
  respectfulElderNorms: boolean
  faithPhilosophyNote: string
  preview: { status: 'waiting' | 'approved' | 'held'; revisionNote: string; decidedAt: string | null }
}

export type FamilyConfig = {
  compiledAt: string | null
  parentAccount: {
    email: string
    digestCadence: 'wed-sun' | 'weekly' | 'paused'
    consentTimestamp: string | null
    parentPin: string
  }
  readers: FamilyConfigReader[]
}

// The Parent PIN is checked on the server only and is never bundled into the site.
export const DEFAULT_PARENT_PIN = ''
export const DEFAULT_HELPERS: ReaderHelpers = { pinyinHints: false, englishHints: true, goldenPhrases: true }

export function isFourDigitPin(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}$/.test(value)
}

declare const __MLA_FAMILY_CONFIG__: unknown

function rawConfig(): unknown {
  if (typeof __MLA_FAMILY_CONFIG__ !== 'undefined') return __MLA_FAMILY_CONFIG__
  // Node (unit tests): read the same files the Vite build bundles.
  try {
    const proc = (globalThis as { process?: { versions?: { node?: string }; cwd?: () => string } }).process
    if (!proc?.versions?.node) return null
    const getBuiltin = (proc as unknown as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule
    if (typeof getBuiltin !== 'function') return null
    const fs = getBuiltin('node:fs') as { readFileSync: (p: string, enc: string) => string }
    const root = proc.cwd ? proc.cwd() : '.'
    for (const name of ['family-config.json', 'family-config.example.json']) {
      try {
        return JSON.parse(fs.readFileSync(root + '/' + name, 'utf8'))
      } catch {
        // try the next file
      }
    }
  } catch {
    // no config available
  }
  return null
}

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {})
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback)
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

export function parseFamilyConfig(raw: unknown): FamilyConfig | null {
  const root = obj(raw)
  const site = obj(root.siteProvisioning)
  if (!Array.isArray(site.readers) || !site.readers.length) return null
  const account = obj(root.parentAccount)
  const cadence = account.digestCadence
  const readers: FamilyConfigReader[] = site.readers.filter((r) => r && typeof r === 'object').map((r) => {
    const rec = obj(r)
    const rubric = obj(rec.rubric)
    const pillars = obj(rubric.pillars)
    const p1 = obj(pillars.pillar1_readerProfile)
    const p2 = obj(pillars.pillar2_regionalGrounding)
    const p3 = obj(pillars.pillar3_storyVibe)
    const p4 = obj(pillars.pillar4_familyValuesAndRedLines)
    const support = obj(p1.support)
    const preview = obj(rec.chapterPreview)
    const status = preview.status === 'approved' || preview.status === 'held' ? preview.status : 'waiting'
    return {
      readerId: str(rec.readerId),
      nickname: str(rec.nickname) || str(p1.nickname),
      targetLanguageName: str(rec.targetLanguageName) || str(p1.targetLanguageName) || null,
      storyVersion: typeof rec.storyVersion === 'number' && rec.storyVersion >= 1 ? Math.floor(rec.storyVersion) : 1,
      ageTier: str(p1.ageTier) || null,
      region: str(p2.region) || null,
      language: str(p2.targetLanguage) || null,
      comfort: str(p1.readingComfort) || null,
      helpers: {
        pinyinHints: bool(support.tapToRevealPronunciation, DEFAULT_HELPERS.pinyinHints),
        englishHints: bool(support.tapToRevealEnglishHints, DEFAULT_HELPERS.englishHints),
        goldenPhrases: bool(support.goldenPhrases, DEFAULT_HELPERS.goldenPhrases),
      },
      vibes: strList(p3.vibes),
      lovesText: str(p3.lovesText),
      storyEdge: str(rec.storyEdge) || str(p4.storyEdge) || null,
      skipTopics: strList(p4.skipTopics),
      respectfulElderNorms: bool(p4.respectfulFamilyAndElderNorms, true),
      faithPhilosophyNote: str(p4.faithPhilosophyNote),
      preview: {
        status,
        revisionNote: str(preview.revisionNote),
        decidedAt: typeof preview.decidedAt === 'string' ? preview.decidedAt : null,
      },
    }
  })
  if (!readers.length) return null
  return {
    compiledAt: typeof root.compiledAt === 'string' ? root.compiledAt : null,
    parentAccount: {
      email: str(account.email),
      digestCadence: cadence === 'weekly' || cadence === 'paused' ? cadence : 'wed-sun',
      consentTimestamp: typeof account.consentTimestamp === 'string' ? account.consentTimestamp : null,
      parentPin: DEFAULT_PARENT_PIN,
    },
    readers,
  }
}

let cached: FamilyConfig | null | undefined

export function getFamilyConfig(): FamilyConfig | null {
  if (cached === undefined) cached = parseFamilyConfig(rawConfig())
  return cached
}

/** Always empty: the Parent PIN lives only in the server secret. */
export function familyParentPin(): string {
  return getFamilyConfig()?.parentAccount.parentPin ?? DEFAULT_PARENT_PIN
}

export function slugifyName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

/**
 * Match a reader route id (for example "lammy") to a reader in the family config.
 * Order: same id, nickname slug equals the route id, story-language name equals the route id,
 * then, when the book and the config each have exactly one reader, that reader.
 */
export function configReaderFor(profile: string, siteReaderIds: string[], config: FamilyConfig | null = getFamilyConfig()): FamilyConfigReader | null {
  if (!config) return null
  const byId = config.readers.find((r) => r.readerId === profile)
  if (byId) return byId
  const bySlug = config.readers.find((r) => slugifyName(r.nickname) === profile)
  if (bySlug) return bySlug
  const byStoryName = config.readers.find((r) => r.targetLanguageName === profile)
  if (byStoryName) return byStoryName
  if (config.readers.length === 1 && siteReaderIds.length === 1) return config.readers[0]
  return null
}

export function helpersFor(profile: string, siteReaderIds: string[]): ReaderHelpers {
  return configReaderFor(profile, siteReaderIds)?.helpers ?? DEFAULT_HELPERS
}
