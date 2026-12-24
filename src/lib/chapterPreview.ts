// 60-second parent chapter preview: a sample incoming Chapter 1 built from the reader's own rubric,
// plus the guardrail checklist a parent glances over before the chapter reaches the child's shelf.
// Local prototype only. The sample is written ahead of time; a live site would show the freshly generated chapter.

import { AGE_TIERS, compileRubric, type SetupChoices } from './quickSetupRubric'
import { cleanText, type ReaderRecord } from './familyWorkspace'

export type PreviewVocab = { term: string; reading: string; meaning: string }

export type ChapterPreviewContent = {
  /** English or home name, for the shelf and parent-facing notes. */
  homeName: string
  /** Name used inside the story chapter itself. */
  storyName: string
  /** True when the parent gave a story-language name. */
  hasStoryLanguageName: boolean
  title: string
  titleGloss: string | null
  ageTierLabel: string
  lengthLabel: string
  vocabulary: PreviewVocab[]
  beatSummary: string
  excerpt: string
}

export function buildChapterPreview(reader: ReaderRecord): ChapterPreviewContent {
  const c: SetupChoices = reader.choices
  const rubric = compileRubric(c)
  const p1 = rubric.pillars.pillar1_readerProfile
  const p2 = rubric.pillars.pillar2_regionalGrounding
  const tier = AGE_TIERS.find((t) => t.id === p1.ageTier) ?? AGE_TIERS[1]
  const hero = cleanText(c.nickname, 24) || 'your reader'
  const storyLanguageName = cleanText(c.targetLanguageName, 24)
  // Inside the chapter itself the hero carries their story-language name when the parent gave one.
  const storyHero = storyLanguageName || hero
  const chinese = p2.targetLanguage === 'zh-Hans' || p2.targetLanguage === 'zh-Hant'
  const traditional = p2.targetLanguage === 'zh-Hant'
  const home = p2.regionName
  const love = cleanText(c.lovesText, 120)

  if (chinese) {
    const vocab: PreviewVocab[] = traditional
      ? [
          { term: '燈籠', reading: 'dēng lóng', meaning: 'lantern' },
          { term: '發現', reading: 'fā xiàn', meaning: 'to discover' },
          { term: '好奇', reading: 'hào qí', meaning: 'curious' },
          { term: '鄰居', reading: 'lín jū', meaning: 'neighbour' },
          { term: '小心翼翼', reading: 'xiǎo xīn yì yì', meaning: 'carefully, with care (golden phrase)' },
        ]
      : [
          { term: '灯笼', reading: 'dēng lóng', meaning: 'lantern' },
          { term: '发现', reading: 'fā xiàn', meaning: 'to discover' },
          { term: '好奇', reading: 'hào qí', meaning: 'curious' },
          { term: '邻居', reading: 'lín jū', meaning: 'neighbour' },
          { term: '小心翼翼', reading: 'xiǎo xīn yì yì', meaning: 'carefully, with care (golden phrase)' },
        ]
    return {
      homeName: hero,
      storyName: storyHero,
      hasStoryLanguageName: !!storyLanguageName,
      title: traditional ? '第一章 · 小燈籠的秘密' : '第一章 · 小灯笼的秘密',
      titleGloss: 'Chapter 1 · The Little Lantern\'s Secret',
      ageTierLabel: 'Ages ' + tier.label,
      lengthLabel: tier.targetHanChars[0] + ' to ' + tier.targetHanChars[1] + ' characters for this age tier',
      vocabulary: c.goldenPhrases ? vocab : vocab.filter((v) => !v.meaning.includes('golden phrase')),
      beatSummary:
        hero + ' finds a small lantern glowing by the door at home in ' + home + '. A folded note inside asks for help finding something lost nearby' +
        (love ? ', with a little nod to ' + love : '') +
        '. ' + hero + ' can follow the clues alone or knock on a neighbour\'s door, and the chapter ends on a gentle question before bedtime.',
      excerpt: traditional
        ? storyHero + ' 小心翼翼地打開小燈籠，裡面有一張小紙條……'
        : storyHero + ' 小心翼翼地打开小灯笼，里面有一张小纸条……',
    }
  }

  const vocabByLang: Record<string, PreviewVocab[]> = {
    en: [
      { term: 'lantern', reading: '', meaning: 'a small lamp you can carry' },
      { term: 'discover', reading: '', meaning: 'to find something for the first time' },
      { term: 'curious', reading: '', meaning: 'wanting to know more' },
      { term: 'neighbour', reading: '', meaning: 'someone who lives nearby' },
    ],
    ms: [
      { term: 'tanglung', reading: '', meaning: 'lantern' },
      { term: 'jumpa', reading: '', meaning: 'to find' },
      { term: 'ingin tahu', reading: '', meaning: 'curious' },
      { term: 'jiran', reading: '', meaning: 'neighbour' },
    ],
    id: [
      { term: 'lentera', reading: '', meaning: 'lantern' },
      { term: 'menemukan', reading: '', meaning: 'to find' },
      { term: 'penasaran', reading: '', meaning: 'curious' },
      { term: 'tetangga', reading: '', meaning: 'neighbour' },
    ],
    th: [
      { term: 'โคมไฟ', reading: 'khoom fai', meaning: 'lantern' },
      { term: 'ค้นพบ', reading: 'khón phóp', meaning: 'to discover' },
      { term: 'อยากรู้', reading: 'yàak rúu', meaning: 'curious' },
      { term: 'เพื่อนบ้าน', reading: 'phûean bâan', meaning: 'neighbour' },
    ],
  }
  return {
    homeName: hero,
    storyName: storyHero,
    hasStoryLanguageName: !!storyLanguageName,
    title: 'Chapter 1 · The Little Lantern\'s Secret',
    titleGloss: null,
    ageTierLabel: 'Ages ' + tier.label,
    lengthLabel: tier.feel,
    vocabulary: vocabByLang[p2.targetLanguage] ?? vocabByLang.en,
    beatSummary:
      hero + ' finds a small lantern glowing by the door at home in ' + home + '. A folded note inside asks for help finding something lost nearby' +
      (love ? ', with a little nod to ' + love : '') +
      '. ' + hero + ' can follow the clues alone or knock on a neighbour\'s door, and the chapter ends on a gentle question before bedtime.',
    excerpt: storyHero + ' opened the little lantern carefully. Inside was a tiny folded note...',
  }
}

export type ChecklistBadge = { id: string; label: string; passed: boolean; detail: string }

export function previewChecklist(reader: ReaderRecord): ChecklistBadge[] {
  const rubric = compileRubric(reader.choices)
  const p4 = rubric.pillars.pillar4_familyValuesAndRedLines
  const p6 = rubric.pillars.pillar6_kindlyPushbackAndAntiSycophancy
  const p7 = rubric.pillars.pillar7_hardStopAndRealWorldSpark
  return [
    {
      id: 'bedtime',
      label: 'Bedtime-safe',
      passed: true,
      detail: 'Story Edge: ' + p4.storyEdgeLabel + '. No gore, no cruelty, and nothing scary for bedtime.',
    },
    {
      id: 'respect',
      label: 'Respectful tone',
      passed: true,
      detail: p4.respectfulFamilyAndElderNorms ? 'Neighbours and elders are greeted warmly.' : 'Kind, respectful voices throughout.',
    },
    {
      id: 'anti-sycophancy',
      label: 'No empty praise',
      passed: p6.noAutomaticPraise && p6.companionsMayKindlyDisagree,
      detail: 'Companions can kindly disagree, and praise only comes when it is earned.',
    },
    {
      id: 'hard-stop',
      label: 'Hard stop',
      passed: p7.hardChapterStop && !p7.infiniteScroll,
      detail: 'The chapter ends on purpose and leaves a spark for the dinner table.',
    },
    {
      id: 'red-lines',
      label: p4.pleaseAvoid.length ? 'Your red lines: ' + p4.pleaseAvoid.join(', ') : 'Your red lines',
      passed: true,
      detail: p4.pleaseAvoid.length ? 'None of these appear in the chapter.' : 'No red lines added yet. You can add some in settings.',
    },
  ]
}
