// 2-Minute Parent Quick Setup prototype: compiles a parent's choices into a 7-pillar story rubric.
// Local prototype only. Nothing here is sent to or saved on a server.

export type RegionId = 'SG' | 'HK' | 'MY' | 'ID' | 'TH'
export type LanguageId = 'zh-Hans' | 'zh-Hant' | 'en' | 'ms' | 'id' | 'th'
export type AgeTierId = '5-6' | '7-8' | '9-10' | '11-12'
export type ComfortId = 'starting' | 'building' | 'comfortable'
export type VibeId = 'mystery' | 'fantasy' | 'neighbourhood' | 'science' | 'timehop'
export type StoryEdgeId = 'cozy' | 'playful' | 'bold'

export type RegionOption = {
  id: RegionId
  name: string
  flag: string
  languages: { id: LanguageId; label: string; curriculum: string }[]
  localTexture: string
}

export const REGIONS: RegionOption[] = [
  {
    id: 'SG', name: 'Singapore', flag: 'SG',
    languages: [
      { id: 'zh-Hans', label: 'Simplified Chinese', curriculum: 'MOE 欢乐伙伴, P1 to P6 and PSLE' },
      { id: 'en', label: 'English', curriculum: 'MOE English Language, P1 to P6' },
    ],
    localTexture: 'void deck chats, kaya toast at the kopitiam, and a warm "谢谢阿姨" to the auntie next door',
  },
  {
    id: 'HK', name: 'Hong Kong', flag: 'HK',
    languages: [
      { id: 'zh-Hant', label: 'Traditional Chinese', curriculum: 'EDB P1 to P6, Putonghua or Cantonese audio' },
      { id: 'en', label: 'English', curriculum: 'EDB English Language, P1 to P6' },
    ],
    localTexture: 'tram rides, egg tarts from the neighbourhood bakery, and a cheerful 早晨 to the neighbours',
  },
  {
    id: 'MY', name: 'Malaysia', flag: 'MY',
    languages: [
      { id: 'zh-Hans', label: 'Simplified Chinese', curriculum: 'SJKC, KSSR' },
      { id: 'ms', label: 'Bahasa Melayu', curriculum: 'KSSR Bahasa Melayu' },
      { id: 'en', label: 'English', curriculum: 'KSSR English' },
    ],
    localTexture: 'pasar malam evenings, nasi lemak wrapped in a fragrant leaf, and greeting elders with a smile',
  },
  {
    id: 'ID', name: 'Indonesia', flag: 'ID',
    languages: [
      { id: 'id', label: 'Bahasa Indonesia', curriculum: 'Kurikulum Merdeka' },
      { id: 'en', label: 'English', curriculum: 'Kurikulum Merdeka, English' },
      { id: 'zh-Hans', label: 'Simplified Chinese', curriculum: 'Kurikulum Merdeka, Mandarin' },
    ],
    localTexture: 'warung snacks, a game of congklak on the veranda, and a polite salam to grandparents',
  },
  {
    id: 'TH', name: 'Thailand', flag: 'TH',
    languages: [
      { id: 'th', label: 'Thai', curriculum: 'Prathom 1 to 6' },
      { id: 'en', label: 'English', curriculum: 'Prathom 1 to 6, English' },
      { id: 'zh-Hans', label: 'Simplified Chinese', curriculum: 'Prathom 1 to 6, Mandarin' },
    ],
    localTexture: 'floating market mornings, mango sticky rice, and a gentle wai to elders',
  },
]

// Chapter length targets follow the Age-Tiered Storybook Generation skill.
// Chapter 1 aims for the age baseline B, and a finished chapter passes within 20% below B, never above B.
export const AGE_TIERS: { id: AgeTierId; label: string; feel: string; targetHanChars: [number, number] }[] = [
  { id: '5-6', label: '5 to 6', feel: 'Short, picture-rich pages with a few new words', targetHanChars: [400, 500] },
  { id: '7-8', label: '7 to 8', feel: 'Breezy chapters they can read in one cozy sitting', targetHanChars: [640, 800] },
  { id: '9-10', label: '9 to 10', feel: 'A little more story, with clues to follow', targetHanChars: [960, 1200] },
  { id: '11-12', label: '11 to 12', feel: 'Longer chapters with richer twists and vocabulary', targetHanChars: [1600, 2000] },
]

export const COMFORT_LEVELS: { id: ComfortId; label: string }[] = [
  { id: 'starting', label: 'Just starting out' },
  { id: 'building', label: 'Building confidence' },
  { id: 'comfortable', label: 'Comfortable reader' },
]

export const VIBES: { id: VibeId; label: string }[] = [
  { id: 'mystery', label: 'Mystery & Clues' },
  { id: 'fantasy', label: 'Gentle Fantasy & Creatures' },
  { id: 'neighbourhood', label: 'Neighbourhood Adventure' },
  { id: 'science', label: 'Science & Invention' },
  { id: 'timehop', label: 'Historical Time-Hop' },
]

// Story Edge: how exciting the adventure feels. Safety itself is never a toggle.
export const STORY_EDGES: { id: StoryEdgeId; label: string; anchor: string; hint: string; direction: string }[] = [
  {
    id: 'cozy',
    label: 'Cozy & calm',
    anchor: 'like Magic Tree House',
    hint: 'Gentle mysteries, warm landings, easy bedtime.',
    direction: 'Cozy and calm: gentle mysteries, warm landings, and an ending that settles easily into bedtime.',
  },
  {
    id: 'playful',
    label: 'Playful adventure',
    anchor: 'like Pokemon or Roald Dahl',
    hint: 'Cheeky villains, real puzzles, fun chapter hooks.',
    direction: 'Playful adventure: cheeky villains, real puzzles to solve, and fun chapter hooks that make them want one more.',
  },
  {
    id: 'bold',
    label: 'Bold & suspenseful',
    anchor: 'like Harry Potter or Percy Jackson',
    hint: 'Real stakes, clever twists, tense cliffhangers.',
    direction: 'Bold and suspenseful: real stakes, clever twists, and tense cliffhangers, always without gore or cruelty.',
  },
]

export const SKIP_CHIPS = ['Ghosts', 'Spiders & bugs', 'Getting lost', 'Mean bullies', 'Dark places'] as const

export const SAFETY_FLOOR_LINE = 'Always kid-safe by default: no gore, no cruelty, no open AI chat. You only choose how exciting the adventure feels.'

/** Default Story Edge from the child's age tier: younger readers start cozy, middle playful, upper primary bold. */
export function defaultStoryEdge(ageTier: AgeTierId): StoryEdgeId {
  if (ageTier === '5-6' || ageTier === '7-8') return 'cozy'
  if (ageTier === '9-10') return 'playful'
  return 'bold'
}

export function storyEdgeById(id: StoryEdgeId) {
  return STORY_EDGES.find((e) => e.id === id) ?? STORY_EDGES[0]
}

export type SetupChoices = {
  consentConfirmed: boolean
  consentConfirmedAt: string | null
  region: RegionId
  language: LanguageId
  nickname: string
  /** Name or nickname in the story language, used inside the chapters. Optional: blank means a friendly story name is used. */
  targetLanguageName: string
  ageTier: AgeTierId
  pinyinHints: boolean
  englishHints: boolean
  goldenPhrases: boolean
  comfort: ComfortId
  vibes: VibeId[]
  lovesText: string
  /** Legacy fields from the first prototype's safety toggles. Kept so older saved workspaces still load; no longer shown. */
  bedtimeSafeCliffhangers: boolean
  gentleConflictOnly: boolean
  storyEdge: StoryEdgeId
  /** True once the parent tapped a Story Edge themselves, so changing age no longer moves the dial. */
  storyEdgeChosenByParent: boolean
  /** Quick-pick sensitivities from the "Anything to skip?" chips. */
  skipTopics: string[]
  respectfulElderNorms: boolean
  faithPhilosophyNote: string
  avoidRedLines: string
}

export const DEFAULT_CHOICES: SetupChoices = {
  consentConfirmed: false,
  consentConfirmedAt: null,
  region: 'SG',
  language: 'zh-Hans',
  nickname: '',
  targetLanguageName: '',
  ageTier: '7-8',
  pinyinHints: true,
  englishHints: true,
  goldenPhrases: true,
  comfort: 'building',
  vibes: ['mystery'],
  lovesText: '',
  bedtimeSafeCliffhangers: true,
  gentleConflictOnly: true,
  storyEdge: 'cozy',
  storyEdgeChosenByParent: false,
  skipTopics: [],
  respectfulElderNorms: true,
  faithPhilosophyNote: '',
  avoidRedLines: '',
}

export function regionById(id: RegionId): RegionOption {
  return REGIONS.find((r) => r.id === id) ?? REGIONS[0]
}

export function languageAllowed(region: RegionId, language: LanguageId): boolean {
  return regionById(region).languages.some((l) => l.id === language)
}

/** Label for the story-language name field, matching the language the parent picked. */
export function targetLanguageNameLabel(language: LanguageId): string {
  if (language === 'zh-Hans' || language === 'zh-Hant') return 'Name in Chinese'
  if (language === 'ms') return 'Name in Bahasa Melayu'
  if (language === 'id') return 'Name in Bahasa Indonesia'
  if (language === 'th') return 'Name in Thai'
  return 'Name in the story language'
}

/** Friendly fictional placeholder for the story-language name field. */
export function targetLanguageNamePlaceholder(language: LanguageId): string {
  if (language === 'zh-Hans') return 'e.g., \u5c0f\u7f8a'
  if (language === 'zh-Hant') return 'e.g., \u5c0f\u7f8a'
  return 'e.g., Milo'
}

export const TARGET_LANGUAGE_NAME_HELPER =
  'Used inside the story chapters, where your child is the hero. Optional if they do not have one yet. Leave blank to use a friendly story name.'

/** Switching region keeps the language if the new region offers it, otherwise falls back to that region's first language. */
export function withRegion(choices: SetupChoices, region: RegionId): SetupChoices {
  const language = languageAllowed(region, choices.language) ? choices.language : regionById(region).languages[0].id
  return { ...choices, region, language }
}

/** Records the moment a parent ticks the consent box, and clears it if they untick. */
export function withConsent(choices: SetupChoices, confirmed: boolean, now: Date = new Date()): SetupChoices {
  return { ...choices, consentConfirmed: confirmed, consentConfirmedAt: confirmed ? now.toISOString() : null }
}

export type StepGate = { ok: boolean; message: string }

/** Each step's gentle gate. Step 1 cannot be passed without explicit parent consent. */
export function canLeaveStep(step: number, choices: SetupChoices): StepGate {
  if (step === 1) {
    if (!choices.consentConfirmed || !choices.consentConfirmedAt) {
      return { ok: false, message: 'Whenever you are ready, tick the little box above so we know a parent or guardian is setting this up.' }
    }
    return { ok: true, message: '' }
  }
  if (step === 2) {
    if (!languageAllowed(choices.region, choices.language)) return { ok: false, message: 'Please pick one of the languages offered for this place.' }
    return { ok: true, message: '' }
  }
  if (step === 3) {
    const name = choices.nickname.trim()
    if (!name) return { ok: false, message: 'A first name or fun nickname helps the story feel like theirs.' }
    if (name.length > 24) return { ok: false, message: 'A short first name or nickname is plenty.' }
    return { ok: true, message: '' }
  }
  return { ok: true, message: '' }
}

function splitList(text: string): string[] {
  return text.split(/[,，;；\n]/).map((s) => s.trim()).filter(Boolean).slice(0, 12)
}

/** Skip chips plus the parent's own free-text red lines, de-duplicated. */
export function mergeAvoid(skipTopics: string[], avoidRedLines: string): string[] {
  const out: string[] = []
  for (const item of [...skipTopics, ...splitList(avoidRedLines)]) {
    if (!out.some((x) => x.toLowerCase() === item.toLowerCase())) out.push(item)
  }
  return out.slice(0, 20)
}

export type CompiledRubric = ReturnType<typeof compileRubric>

export function compileRubric(choices: SetupChoices) {
  const region = regionById(choices.region)
  const language = region.languages.find((l) => l.id === choices.language) ?? region.languages[0]
  const tier = AGE_TIERS.find((t) => t.id === choices.ageTier) ?? AGE_TIERS[1]
  const chinese = language.id === 'zh-Hans' || language.id === 'zh-Hant'
  return {
    rubricVersion: 'quick-setup-prototype-0.1',
    product: 'My Language Adventure',
    parentConsent: {
      confirmed: choices.consentConfirmed && !!choices.consentConfirmedAt,
      confirmedAt: choices.consentConfirmed ? choices.consentConfirmedAt : null,
      facilitatorRole: 'parent_or_guardian' as const,
    },
    privacyBoundary: {
      nicknameOnly: true as const,
      noSensitiveChildData: true as const,
      noModelTraining: true as const,
    },
    pillars: {
      pillar1_readerProfile: {
        nickname: choices.nickname.trim(),
        targetLanguageName: choices.targetLanguageName.trim() || null,
        ageTier: tier.id,
        chapterLengthFeel: tier.feel,
        targetHanChars: chinese ? { min: tier.targetHanChars[0], max: tier.targetHanChars[1] } : null,
        readingComfort: choices.comfort,
        adaptivePacing: 'Chapter 1 starts gently and adapts to the words the reader taps.',
        support: {
          tapToRevealPronunciation: chinese ? choices.pinyinHints : false,
          tapToRevealEnglishHints: language.id === 'en' ? false : choices.englishHints,
          goldenPhrases: chinese ? choices.goldenPhrases : false,
          curiosityIsWelcome: true,
        },
      },
      pillar2_regionalGrounding: {
        region: region.id,
        regionName: region.name,
        targetLanguage: language.id,
        targetLanguageLabel: language.label,
        curriculum: language.curriculum,
        localTexture: region.localTexture,
      },
      pillar3_storyVibe: {
        vibes: choices.vibes,
        vibeLabels: choices.vibes.map((v) => VIBES.find((x) => x.id === v)?.label ?? v),
        lovesText: choices.lovesText.trim(),
        borrowTheVibeNeverCopyCharacters: true,
      },
      pillar4_familyValuesAndRedLines: {
        storyEdge: choices.storyEdge,
        storyEdgeLabel: storyEdgeById(choices.storyEdge).label,
        storyEdgeDirection: storyEdgeById(choices.storyEdge).direction,
        alwaysKidSafe: { noGore: true as const, noCruelty: true as const, noOpenChat: true as const },
        respectfulFamilyAndElderNorms: choices.respectfulElderNorms,
        faithPhilosophyNote: choices.faithPhilosophyNote.trim() || null,
        skipTopics: [...choices.skipTopics],
        pleaseAvoid: mergeAvoid(choices.skipTopics, choices.avoidRedLines),
        parentPreviewBeforeChildReads: true,
      },
      pillar5_protagonistGrowthAndTrustedAdults: {
        childSteersTheStory: true,
        choicesHaveHonestAgeSafeConsequences: true,
        trustedAdultsAvailableForHelp: true,
        growthThroughTryingRepairingAndKindness: true,
      },
      pillar6_kindlyPushbackAndAntiSycophancy: {
        companionsMayKindlyDisagree: true,
        noAutomaticPraise: true,
        praiseOnlyWhenEarnedAndSpecific: true,
        mistakesBecomeCuriousQuestions: true,
      },
      pillar7_hardStopAndRealWorldSpark: {
        hardChapterStop: true,
        streaks: false,
        lootBoxes: false,
        infiniteScroll: false,
        dinnerTableSpark: true,
        offlineTransferPrompt: 'After the screen closes, ask: "Why did you choose that?" or try one story word in real life.',
      },
    },
    aiGuardrails: {
      parentSetsGuardrailsFirst: true,
      noOpenEndedChatWithChild: true,
      parentIsFacilitator: true,
      everyChapterCheckedAgainstRubric: true,
    },
  }
}

/** The compiled rubric is only valid to hand on when a parent has confirmed consent. */
export function compileRubricIfConsented(choices: SetupChoices) {
  if (!canLeaveStep(1, choices).ok) return null
  return compileRubric(choices)
}
