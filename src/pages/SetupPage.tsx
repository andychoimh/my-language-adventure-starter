import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AGE_TIERS,
  COMFORT_LEVELS,
  DEFAULT_CHOICES,
  REGIONS,
  VIBES,
  canLeaveStep,
  compileRubric,
  regionById,
  withConsent,
  withRegion,
  type AgeTierId,
  type ComfortId,
  type LanguageId,
  type SetupChoices,
  type VibeId,
  TARGET_LANGUAGE_NAME_HELPER,
  targetLanguageNameLabel,
  targetLanguageNamePlaceholder,
} from '../lib/quickSetupRubric'
import {
  DIGEST_CADENCES,
  buildAiKickoffPrompt,
  buildChatOnlyStoryPrompt,
  buildFamilyConfig,
  buildFamilySiteSpec,
  familyConfigFilename,
  freshVersionSeed,
  cleanPinInput,
  isFourDigitPin,
  isValidEmail,
  loadWorkspace,
  onboardFamily,
  saveWorkspace,
  siblingSeed,
  TEMPLATE_REPO,
  type DigestCadence,
  type FamilyWorkspace,
} from '../lib/familyWorkspace'
import { StoryEdgeFields, ageChangePatch } from '../components/StoryEdgeFields'
import { storyEdgeById } from '../lib/quickSetupRubric'
import '../setup.css'

const STEP_NAMES = ['Welcome', 'Home & Language', 'Your Reader', 'Story & Values', 'Story Promise']

function Emblem({ small }: { small?: boolean }) {
  return (
    <picture className={'qs-emblem' + (small ? ' is-small' : '')}>
      <source type="image/webp" srcSet="/brand/emblem.webp" />
      <img src="/brand/emblem-256.png" alt="" aria-hidden="true" width={256} height={256} decoding="async" />
    </picture>
  )
}

function Pill({ on, onClick, children, testId }: { on: boolean; onClick: () => void; children: ReactNode; testId?: string }) {
  return (
    <button type="button" className={'qs-pill' + (on ? ' is-on' : '')} aria-pressed={on} onClick={onClick} data-testid={testId}>
      {children}
    </button>
  )
}

function Toggle({ on, onChange, title, hint, testId }: { on: boolean; onChange: (v: boolean) => void; title: string; hint?: string; testId?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} className={'qs-toggle' + (on ? ' is-on' : '')} onClick={() => onChange(!on)} data-testid={testId}>
      <span className="qs-toggle-track" aria-hidden="true"><span className="qs-toggle-knob" /></span>
      <span className="qs-toggle-text">
        <span className="qs-toggle-title">{title}</span>
        {hint ? <span className="qs-toggle-hint">{hint}</span> : null}
      </span>
    </button>
  )
}

export function SetupPage() {
  const [step, setStep] = useState(1)
  const [choices, setChoices] = useState<SetupChoices>(DEFAULT_CHOICES)
  const [nudge, setNudge] = useState('')
  const [copied, setCopied] = useState(false)
  const [showCounts, setShowCounts] = useState(false)
  const topRef = useRef<HTMLDivElement | null>(null)
  const [params] = useSearchParams()
  const [workspace, setWorkspace] = useState<FamilyWorkspace | null>(() => loadWorkspace())
  const requestedMode = params.get('mode')
  const mode: 'new' | 'sibling' | 'fresh-version' =
    workspace && (requestedMode === 'sibling' || requestedMode === 'fresh-version') ? requestedMode : 'new'
  const targetReaderId = params.get('reader')
  const [email, setEmail] = useState(() => workspace?.parentAccount.email ?? '')
  const [cadence, setCadence] = useState<DigestCadence>(() => workspace?.parentAccount.digestCadence ?? 'wed-sun')
  const [showPin, setShowPin] = useState(false)
  const [parentPin, setParentPin] = useState(() => workspace?.parentAccount.parentPin ?? '')
  const [builtReaderId, setBuiltReaderId] = useState<string | null>(null)
  const [buildNudge, setBuildNudge] = useState('')
  const [specCopied, setSpecCopied] = useState(false)
  const [promptCopied, setPromptCopied] = useState(false)
  const [chatCopied, setChatCopied] = useState(false)
  const [waitlistEmail, setWaitlistEmail] = useState('')
  const [waitlistStatus, setWaitlistStatus] = useState<'idle' | 'sending' | 'done' | 'offline'>('idle')
  const [waitlistNote, setWaitlistNote] = useState('')
  const seeded = useRef(false)

  useEffect(() => {
    if (seeded.current || !workspace || mode === 'new') return
    seeded.current = true
    setChoices(mode === 'sibling' ? siblingSeed(workspace) : freshVersionSeed(workspace, targetReaderId ?? workspace.readers[0].id))
    setStep(mode === 'sibling' ? 3 : 4)
  }, [workspace, mode, targetReaderId])

  useEffect(() => {
    document.title = 'Parent Setup · My Language Adventure'
  }, [])

  // Edge region auto-detect: pre-select the region Cloudflare sees for this visitor,
  // unless the parent already picked a region or this browser already has a family workspace.
  const regionTouched = useRef(false)
  const [regionHint, setRegionHint] = useState('')
  useEffect(() => {
    if (loadWorkspace()) return
    let cancelled = false
    fetch('/api/region', { headers: { Accept: 'application/json' }, cache: 'no-store' })
      .then((res) => ((res.headers.get('content-type') || '').includes('application/json') ? res.json() : null))
      .then((data: { region?: string; detected?: boolean } | null) => {
        if (cancelled || regionTouched.current || !data || typeof data.region !== 'string') return
        const id = data.region as SetupChoices['region']
        if (!REGIONS.some((r) => r.id === id)) return
        setChoices((c) => (regionTouched.current ? c : withRegion(c, id)))
        if (data.detected) setRegionHint('We pre-picked ' + regionById(id).name + ' from where you seem to be. Tap another place if home is somewhere else.')
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const update = (patch: Partial<SetupChoices>) => setChoices((c) => ({ ...c, ...patch }))
  const region = regionById(choices.region)
  const language = region.languages.find((l) => l.id === choices.language) ?? region.languages[0]
  const chinese = language.id === 'zh-Hans' || language.id === 'zh-Hant'
  const tier = AGE_TIERS.find((t) => t.id === choices.ageTier) ?? AGE_TIERS[1]
  const reader = choices.nickname.trim() || 'your reader'

  const goTo = (next: number) => {
    setNudge('')
    setStep(next)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  const next = () => {
    const gate = canLeaveStep(step, choices)
    if (!gate.ok) {
      setNudge(gate.message)
      return
    }
    goTo(Math.min(5, step + 1))
  }

  const rubric = compileRubric(choices)
  const rubricJson = JSON.stringify(rubric, null, 2)
  const copyJson = async () => {
    try {
      await navigator.clipboard.writeText(rubricJson)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2200)
    } catch {
      setCopied(false)
    }
  }

  // Steps 2 to 4 are always walked in order, and every step gate (including the Step 1 consent) must pass
  // before the story promise on Step 5 can be built, so consent can never be skipped by jumping ahead.
  const gatesPass = [1, 2, 3].every((n) => canLeaveStep(n, choices).ok)
  const consentedNow = canLeaveStep(1, choices).ok
  const visibleStep = step >= 5 && !gatesPass ? (consentedNow ? 3 : 1) : step

  const builtSpec = useMemo(() => (workspace ? buildFamilySiteSpec(workspace) : null), [workspace])
  const kickoffPrompt = builtSpec ? buildAiKickoffPrompt(builtSpec) : ''
  const configJson = builtSpec ? JSON.stringify(buildFamilyConfig(builtSpec), null, 2) : ''
  const chatOnlyPrompt = builtSpec ? buildChatOnlyStoryPrompt(builtSpec) : ''
  // Bookplate inscription: weave the family's choices into a warm preface line instead of a receipt table.
  const inscription = (() => {
    const readers = builtSpec?.siteProvisioning.readers ?? []
    if (!readers.length) return 'A story written for your family is waiting just past this page.'
    const names = readers.map((r) => (r.targetLanguageName ? r.nickname + ' (' + r.targetLanguageName + ')' : r.nickname))
    const nameList = names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]
    const langs = [...new Set(readers.map((r) => r.rubric.pillars.pillar2_regionalGrounding.targetLanguageLabel))]
    const langList = langs.length === 1 ? langs[0] : langs.slice(0, -1).join(', ') + ' and ' + langs[langs.length - 1]
    const region = readers[0].rubric.pillars.pillar2_regionalGrounding.regionName
    const edges = [...new Set(readers.map((r) => r.rubric.pillars.pillar4_familyValuesAndRedLines.storyEdgeLabel.toLowerCase().replace(' & ', ' and ')))]
    const edgeList = edges.length === 1 ? edges[0] : edges.slice(0, -1).join(', ') + ' and ' + edges[edges.length - 1]
    const vibes = [...new Set(readers.flatMap((r) => r.rubric.pillars.pillar3_storyVibe.vibeLabels.map((v) => v.toLowerCase().replace(' & ', ' and '))))].slice(0, 2)
    const vibeList = vibes.length ? vibes.join(' and ') : 'curious discoveries'
    return 'For ' + nameList + ', a ' + langList + ' adventure set close to home in ' + region + ', full of ' + vibeList + ', told in a ' + edgeList + ' spirit. '
      + (readers.length === 1 ? 'Every turning point belongs to ' + readers[0].nickname + '.' : 'Every turning point belongs to them.')
  })()

  const skipList = [...choices.skipTopics, ...choices.avoidRedLines.split(/[,\uFF0C;]/).map((x) => x.trim()).filter(Boolean)]

  const buildSite = () => {
    if (!gatesPass) {
      setBuildNudge(consentedNow ? 'A first name or fun nickname helps the story feel like theirs. Head back to Your Reader.' : canLeaveStep(1, choices).message)
      return
    }
    const result = onboardFamily(workspace, choices, { email, digestCadence: cadence, parentPin }, mode, targetReaderId)
    if (!result.ok) {
      setBuildNudge(result.message)
      return
    }
    setBuildNudge('')
    setWorkspace(saveWorkspace(result.workspace))
    setBuiltReaderId(result.readerId)
    setWaitlistEmail((result.workspace.parentAccount.email || email).trim())
    setWaitlistStatus('idle')
    setWaitlistNote('')
  }

  const copySpec = async () => {
    try {
      await navigator.clipboard.writeText(configJson)
      setSpecCopied(true)
      window.setTimeout(() => setSpecCopied(false), 2200)
    } catch {
      setSpecCopied(false)
    }
  }
  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(kickoffPrompt)
      setPromptCopied(true)
      window.setTimeout(() => setPromptCopied(false), 2200)
    } catch {
      setPromptCopied(false)
    }
  }
  const copyChatPrompt = async () => {
    try {
      await navigator.clipboard.writeText(chatOnlyPrompt)
      setChatCopied(true)
      window.setTimeout(() => setChatCopied(false), 2200)
    } catch {
      setChatCopied(false)
    }
  }

  // Founding Family Waitlist: sends only the parent's email plus region, language, and age tiers.
  // Never sends a child's name. Any failure still ends in a warm confirmation, never an error.
  const waitlistPayload = () => {
    const readers = builtSpec?.siteProvisioning.readers ?? []
    const first = readers[0]?.rubric.pillars.pillar2_regionalGrounding
    return {
      email: waitlistEmail.trim(),
      region: first?.region ?? '',
      targetLanguage: first?.targetLanguage ?? '',
      ageTiers: [...new Set(readers.map((r) => r.rubric.pillars.pillar1_readerProfile.ageTier))],
    }
  }
  // Only offer the email fallback when a waitlist contact address is configured.
  const waitlistFallbackEmail = String(import.meta.env.VITE_WAITLIST_FALLBACK_EMAIL ?? '').trim()
  const waitlistMailto = waitlistFallbackEmail
    ? 'mailto:' + waitlistFallbackEmail + '?subject=' + encodeURIComponent('Founding Family Waitlist: My Language Adventure') +
      '&body=' + encodeURIComponent('Please add me to the founding-family waitlist: ' + waitlistEmail.trim())
    : '' 
  const joinWaitlist = async (e: FormEvent) => {
    e.preventDefault()
    const value = waitlistEmail.trim()
    if (!isValidEmail(value)) {
      setWaitlistNote('Pop in an email we can reach you at, like you@example.com.')
      return
    }
    setWaitlistNote('')
    setWaitlistStatus('sending')
    try {
      const res = await fetch('/api/waitlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(waitlistPayload()),
      })
      const data = res.ok ? ((await res.json().catch(() => null)) as { ok?: boolean; saved?: boolean } | null) : null
      setWaitlistStatus(data && data.ok && data.saved ? 'done' : 'offline')
    } catch {
      setWaitlistStatus('offline')
    }
  }

  const downloadSpec = () => {
    try {
      const blob = new Blob([configJson], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = builtSpec ? familyConfigFilename(builtSpec) : 'family-family-config.json'
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      // ignore
    }
  }

  const toggleVibe = (v: VibeId) =>
    setChoices((c) => ({ ...c, vibes: c.vibes.includes(v) ? c.vibes.filter((x) => x !== v) : [...c.vibes, v] }))

  return (
    <main className="qs-room" data-testid="quick-setup">
      <header className="qs-masthead">
        <Emblem small />
        <div>
          <p className="qs-kicker">For parents · 给爸爸妈妈</p>
          <p className="qs-brand">My Language Adventure <span lang="zh-Hans">我的语言冒险</span></p>
        </div>
        <span className="qs-masthead-right">
          {workspace ? <Link to="/settings" className="qs-mast-link" data-testid="masthead-settings-link">Parent settings</Link> : null}
        </span>
      </header>

      <nav className="qs-progress" aria-label="Setup steps">
        <ol>
          {STEP_NAMES.map((name, i) => {
            const n = i + 1
            const state = n < visibleStep ? ' is-done' : n === visibleStep ? ' is-now' : ''
            return (
              <li key={name} className={'qs-step-dot' + state} aria-current={n === visibleStep ? 'step' : undefined}>
                <span className="qs-dot" aria-hidden="true">{n < visibleStep ? '✓' : n}</span>
                <span className="qs-dot-label">{name}</span>
              </li>
            )
          })}
        </ol>
        <p className="qs-step-count" data-testid="step-count">Step {visibleStep} of 5 · {STEP_NAMES[visibleStep - 1]}</p>
      </nav>

      {mode !== 'new' && !builtReaderId ? (
        <p className="qs-mode-banner" data-testid="mode-banner">
          {mode === 'sibling'
            ? 'Adding another reader to your family. Your email, reading notes, and family values are already filled in.'
            : 'Starting a fresh story version. Your reader and family values are kept, so change anything you like.'}
        </p>
      ) : null}
      {workspace && mode === 'new' && !builtReaderId && step === 1 ? (
        <p className="qs-mode-banner" data-testid="existing-banner">
          Your family story is already set up in this browser. <Link to="/settings">Open Parent Settings</Link> to change anything, add a reader, or start fresh.
        </p>
      ) : null}

      <article className="qs-page" ref={topRef} data-step={visibleStep}>
        {visibleStep === 1 ? (
          <section className="qs-step" data-testid="setup-step-1">
            <div className="qs-welcome-head">
              <Emblem />
              <p className="qs-eyebrow">A warm hello, from one parent to another</p>
              <h1>Welcome. Pull up a chair.</h1>
            </div>
            <p className="qs-lede">Hi there. Between school runs, dinner, and everything else on your plate, finding a story your child actually wants to read in another language can feel like a small miracle. Thank you for stopping by. This takes about two unhurried minutes, and you can change anything later.</p>

            <section className="qs-card qs-intent" aria-labelledby="qs-intent-title">
              <h2 id="qs-intent-title">Why this book exists</h2>
              <p>We made My Language Adventure so that reading in another language feels like an adventure your child asks for, not homework they put off. Your child is the hero. At every turning point they choose where the story goes, and the story follows them.</p>
              <p>We also wanted children to meet AI the thoughtful way: as a story partner that helps write the next chapter inside guardrails you set, never as a shortcut for their own thinking, and never as an unguarded chatbot talking to them alone.</p>
              <p className="qs-zh" lang="zh-Hans">我们希望，用另一种语言阅读，能成为孩子主动期待的一场冒险。孩子是故事的主角，每一次转折都由孩子自己选择方向。我们也希望孩子看到，AI 可以是一位贴心的故事伙伴，而不是思考的捷径，更不是没有大人把关、直接和孩子聊天的工具。</p>
            </section>

            <section className="qs-card qs-privacy" aria-labelledby="qs-privacy-title" data-testid="privacy-card">
              <h2 id="qs-privacy-title">What we keep, and what we never collect</h2>
              <div className="qs-privacy-grid">
                <div>
                  <h3>We keep only</h3>
                  <ul>
                    <li>A first name or nickname, so the story feels like theirs.</li>
                    <li>The reading preferences you choose here, like age, language, and story vibe.</li>
                    <li>Which words they tapped and which path they chose, so the next chapter fits.</li>
                  </ul>
                </div>
                <div>
                  <h3>We never collect</h3>
                  <ul>
                    <li>Full legal names. A first name or nickname is plenty.</li>
                    <li>Birthdates, school names, or photos.</li>
                    <li>Location tracking.</li>
                    <li>Child accounts or passwords.</li>
                    <li>Ad trackers.</li>
                  </ul>
                  <p className="qs-strong-line">We never sell your family's data, and we never train AI models on your child.</p>
                </div>
              </div>
              <div className="qs-privacy-sub">
                <h3>How AI stays safe and discerning</h3>
                <ul>
                  <li>You set the guardrails first, before a single chapter is written.</li>
                  <li>There is no open-ended AI chat with your child. A grown-up runs the story tools.</li>
                  <li>Every chapter is checked against your family rubric before it reaches the shelf.</li>
                  <li>You get a 60-second preview of each new chapter before your child reads it.</li>
                  <li>Every chapter ends cleanly. No streaks, no loot boxes, no infinite scroll.</li>
                </ul>
              </div>
              <div className="qs-privacy-sub">
                <h3>You stay in charge</h3>
                <p>Delete your family's story data, or pause parent emails, anytime in two taps.</p>
              </div>
            </section>

            <label className={'qs-consent' + (choices.consentConfirmed ? ' is-on' : '')} data-testid="consent-label">
              <input
                type="checkbox"
                checked={choices.consentConfirmed}
                onChange={(e) => { setChoices((c) => withConsent(c, e.target.checked)); setNudge('') }}
                data-testid="consent-checkbox"
              />
              <span>I am this child's parent or guardian, I'm setting up this story for them, and I understand how their nickname and reading preferences are used.</span>
            </label>
          </section>
        ) : null}

        {visibleStep === 2 ? (
          <section className="qs-step" data-testid="setup-step-2">
            <p className="qs-eyebrow">Home and language</p>
            <h1>Where does your family call home?</h1>
            <p className="qs-lede">Stories feel warmer when the streets, snacks, and greetings sound familiar. Pick the place that fits best, then the language your child is growing into.</p>
            <div className="qs-region-grid" role="group" aria-label="Region">
              {REGIONS.map((r) => (
                <button
                  type="button"
                  key={r.id}
                  className={'qs-region' + (r.id === choices.region ? ' is-on' : '')}
                  aria-pressed={r.id === choices.region}
                  onClick={() => { regionTouched.current = true; setRegionHint(''); setChoices((c) => withRegion(c, r.id)) }}
                  data-testid={'region-' + r.id}
                >
                  <span className="qs-region-code" aria-hidden="true">{r.flag}</span>
                  <span className="qs-region-name">{r.name}</span>
                  <span className="qs-region-langs">{r.languages.map((l) => l.label).join(' · ')}</span>
                </button>
              ))}
            </div>

            <h2 className="qs-subhead">Which language is the adventure in?</h2>
            <div className="qs-pills" role="group" aria-label="Target language">
              {regionHint ? <p className="qs-helper" role="status" data-testid="region-hint">{regionHint}</p> : null}
              {region.languages.map((l) => (
                <Pill key={l.id} on={l.id === choices.language} onClick={() => update({ language: l.id as LanguageId })} testId={'language-' + l.id}>
                  <span className="qs-pill-main">{l.label}</span>
                  <span className="qs-pill-sub">{l.curriculum}</span>
                </Pill>
              ))}
            </div>

            <aside className="qs-note">
              <strong>A little taste of home.</strong> In {region.name}, that might be {region.localTexture}. We sprinkle in everyday local texture like this, gently, so the story feels like it happened just around the corner.
            </aside>
          </section>
        ) : null}

        {visibleStep === 3 ? (
          <section className="qs-step" data-testid="setup-step-3">
            <p className="qs-eyebrow">Your reader</p>
            <h1>Who is the hero of this story?</h1>
            <div className="qs-inline-grid qs-name-grid" data-testid="reader-name-fields">
            <label className="qs-field">
              <span className="qs-label">Name or nickname (English)</span>
              <input
                type="text"
                value={choices.nickname}
                maxLength={24}
                placeholder="e.g., Milo"
                autoComplete="off"
                onChange={(e) => { update({ nickname: e.target.value }); setNudge('') }}
                data-testid="nickname-input"
              />
              <span className="qs-helper">Used on the shelf, around the site, and in your Parent Reading Notes. First name or a fun nickname only, please. No last names needed.</span>
            </label>
            <label className="qs-field">
              <span className="qs-label">{targetLanguageNameLabel(language.id)} <span className="qs-optional">(optional)</span></span>
              <input
                type="text"
                value={choices.targetLanguageName}
                maxLength={24}
                placeholder={targetLanguageNamePlaceholder(language.id)}
                autoComplete="off"
                lang={chinese ? language.id : undefined}
                onChange={(e) => { update({ targetLanguageName: e.target.value }); setNudge('') }}
                data-testid="target-language-name-input"
              />
              <span className="qs-helper">{TARGET_LANGUAGE_NAME_HELPER}</span>
            </label>
            </div>

            <h2 className="qs-subhead">How old is your reader?</h2>
            <div className="qs-pills qs-age-pills" role="group" aria-label="Age tier">
              {AGE_TIERS.map((t) => (
                <Pill key={t.id} on={t.id === choices.ageTier} onClick={() => update(ageChangePatch(choices, t.id as AgeTierId))} testId={'age-' + t.id}>
                  <span className="qs-pill-main">{t.label}</span>
                  <span className="qs-pill-sub">{showCounts && chinese ? t.targetHanChars[0] + ' to ' + t.targetHanChars[1] + ' characters' : t.feel}</span>
                </Pill>
              ))}
            </div>
            {chinese ? (
              <button type="button" className="qs-textbtn" onClick={() => setShowCounts((v) => !v)} aria-pressed={showCounts}>
                {showCounts ? 'Show the reading feel instead' : 'Curious about chapter length? Show character counts'}
              </button>
            ) : null}

            <h2 className="qs-subhead">A little help along the way</h2>
            <p className="qs-helper">If a word feels tricky, they can tap it and see. Curiosity is part of the adventure, never a mistake.</p>
            <div className="qs-toggle-list">
              {chinese ? (
                <Toggle on={choices.pinyinHints} onChange={(v) => update({ pinyinHints: v })} title={language.id === 'zh-Hant' ? 'Tap to hear and see pronunciation' : 'Tap to reveal pinyin'} hint="Pronunciation appears right above the word." testId="toggle-pinyin" />
              ) : null}
              {language.id !== 'en' ? (
                <Toggle on={choices.englishHints} onChange={(v) => update({ englishHints: v })} title="Tap to reveal English hints" hint="A gentle meaning, without breaking the spell of the story." testId="toggle-english" />
              ) : null}
              {chinese ? (
                <Toggle on={choices.goldenPhrases} onChange={(v) => update({ goldenPhrases: v })} title="Golden phrases" hint="Lovely phrases worth keeping, gathered as they read." testId="toggle-golden" />
              ) : null}
            </div>

            <h2 className="qs-subhead">How does reading feel for them right now? <span className="qs-optional">(optional)</span></h2>
            <div className="qs-pills" role="group" aria-label="Reading comfort">
              {COMFORT_LEVELS.map((c) => (
                <Pill key={c.id} on={c.id === choices.comfort} onClick={() => update({ comfort: c.id as ComfortId })} testId={'comfort-' + c.id}>
                  <span className="qs-pill-main">{c.label}</span>
                </Pill>
              ))}
            </div>
            <p className="qs-helper">No need to get this exactly right. Chapter 1 starts gently and adapts on its own to the words your child taps.</p>
          </section>
        ) : null}

        {visibleStep === 4 ? (
          <section className="qs-step" data-testid="setup-step-4">
            <p className="qs-eyebrow">Story and family values</p>
            <h1>What kind of adventure lights them up?</h1>
            <div className="qs-pills" role="group" aria-label="Story vibe">
              {VIBES.map((v) => (
                <Pill key={v.id} on={choices.vibes.includes(v.id)} onClick={() => toggleVibe(v.id)} testId={'vibe-' + v.id}>
                  <span className="qs-pill-main">{v.label}</span>
                </Pill>
              ))}
            </div>
            <p className="qs-helper">Pick as many as you like, or none at all.</p>

            <label className="qs-field">
              <span className="qs-label">Books, shows, or games they love <span className="qs-optional">(optional)</span></span>
              <input type="text" value={choices.lovesText} maxLength={120} placeholder="e.g., dinosaur books, puzzle games, gentle space stories" onChange={(e) => update({ lovesText: e.target.value })} data-testid="loves-input" />
              <span className="qs-helper">We borrow the vibe, never the characters. Their favourites inspire the mood, and the story stays original.</span>
            </label>

            <h2 className="qs-subhead">The feel of the adventure</h2>
            <StoryEdgeFields choices={choices} onChange={update} idPrefix="" />

            <h2 className="qs-subhead">Your family's values</h2>
            <div className="qs-toggle-list">
              <Toggle on={choices.respectfulElderNorms} onChange={(v) => update({ respectfulElderNorms: v })} title="Respectful family and elder norms" hint="Characters greet elders warmly and look out for family and neighbours." testId="toggle-elders" />
            </div>

            <label className="qs-field">
              <span className="qs-label">Family faith or philosophy note <span className="qs-optional">(optional)</span></span>
              <input type="text" value={choices.faithPhilosophyNote} maxLength={160} placeholder="e.g., kindness to animals, gratitude before meals" onChange={(e) => update({ faithPhilosophyNote: e.target.value })} data-testid="faith-input" />
              <span className="qs-helper">If your family holds values you'd like the story to honour, tell us in your own words.</span>
            </label>

          </section>
        ) : null}

        {visibleStep === 5 ? (
          <section className="qs-step" data-testid="setup-step-5">
            {!builtReaderId ? (
            <>
            <div className="qs-welcome-head">
              <Emblem />
              <p className="qs-eyebrow">Your story promise</p>
              <h1>{reader === 'your reader' ? 'Here is the story you just shaped' : 'Here is the story you just shaped for ' + reader}</h1>
            </div>
            <div className="qs-card qs-promise" data-testid="story-promise">
              <p>Once upon a tomorrow, <strong>{reader}</strong> opens a book set close to home in <strong>{region.name}</strong>, told in <strong>{language.label}</strong>. The adventure leans into <strong>{choices.vibes.length ? choices.vibes.map((v) => VIBES.find((x) => x.id === v)?.label.toLowerCase()).join(', ') : 'whatever sparks their curiosity'}</strong>{choices.lovesText.trim() ? <>, with a wink to the things they love ({choices.lovesText.trim()})</> : null}.</p>
              <p>The chapters are written for a reader aged <strong>{tier.label}</strong>: {tier.feel.toLowerCase()}. {chinese && choices.pinyinHints ? 'If a word feels tricky, a tap reveals the pronunciation' : 'If a word feels tricky, a tap can help'}{language.id !== 'en' && choices.englishHints ? ', and an English hint is there too' : ''}. {reader === 'your reader' ? 'Your reader' : reader} decides every turning point, and the story follows.</p>
              <p>The adventure is <strong>{storyEdgeById(choices.storyEdge).label.toLowerCase()}</strong>, {storyEdgeById(choices.storyEdge).anchor}, and it is always kid-safe: no gore, no cruelty, no open AI chat.{choices.respectfulElderNorms ? ' Characters greet elders warmly and look out for family and neighbours.' : ''}{choices.faithPhilosophyNote.trim() ? <> It honours {choices.faithPhilosophyNote.trim()}.</> : null}{skipList.length ? <> It steers clear of {skipList.join(', ')}.</> : null}</p>
              <p>And when a chapter ends, it ends. {reader === 'your reader' ? 'Your reader' : reader} can close the book and tell you what happened over dinner.</p>
            </div>

            <details className="qs-drawer" data-testid="builtin-guardrails">
              <summary>Our built-in guardrails (Pillars 5 to 7)</summary>
              <div className="qs-guard-list">
                <div>
                  <h2 className="qs-pillar-head">Pillar 5 · Growing heroes and trusted grown-ups</h2>
                  <p>Your child steers the story. Choices have honest, age-safe consequences, so a hasty pick might mean a detour or a small muddle to untangle. Trusted adults are always within reach when help is needed, and heroes grow by trying, repairing, and being kind.</p>
                </div>
                <div>
                  <h2 className="qs-pillar-head">Pillar 6 · Kindly pushback, never flattery</h2>
                  <p>Story companions can kindly disagree, ask "are you sure?", or point out a clue the hero missed. There is no automatic praise. When praise comes, it is specific and earned, and a mistake becomes a curious question rather than a pat on the head.</p>
                </div>
                <div>
                  <h2 className="qs-pillar-head">Pillar 7 · A clean ending and a dinner-table spark</h2>
                  <p>Every chapter ends on purpose. No streaks, no loot boxes, no infinite scroll. Each ending leaves a small spark for real life, like asking "why did you choose that?" once the screen is closed, or trying one story word at the dinner table.</p>
                </div>
              </div>
            </details>

            <details className="qs-drawer" data-testid="rubric-json-drawer">
              <summary>View compiled rubric JSON</summary>
              <div className="qs-json-bar">
                <p>The 7-pillar rubric, compiled live from your choices.</p>
                <button type="button" className="qs-copy" onClick={copyJson} data-testid="copy-json">{copied ? 'Copied' : 'Copy JSON'}</button>
              </div>
              <pre className="qs-json" data-testid="rubric-json">{rubricJson}</pre>
            </details>

            <section className="qs-card qs-account" aria-labelledby="qs-account-title" data-testid="parent-account-section">
              <h2 id="qs-account-title">Where can we send your Parent Reading Notes?</h2>
              <p>Every so often, we send a warm little note about where your reader steered the story and the words they leaned into. Pop in your email and tell us how often you'd like to hear from us.</p>
              <label className="qs-field">
                <span className="qs-label">Parent email{cadence === 'paused' ? ' (optional while notes are paused)' : ''}</span>
                <input
                  type="email"
                  inputMode="email"
                  value={email}
                  maxLength={254}
                  placeholder="you@example.com"
                  autoComplete="email"
                  onChange={(e) => { setEmail(e.target.value); setBuildNudge('') }}
                  data-testid="parent-email-input"
                  aria-invalid={email.trim() !== '' && !isValidEmail(email)}
                />
                <span className="qs-helper">Your email is only used for your family's reading notes. We never sell it, never share it, and you can pause the notes anytime.</span>
              </label>
              <h3 className="qs-mini-head">How often would you like a note?</h3>
              <div className="qs-pills" role="group" aria-label="Reading note cadence">
                {DIGEST_CADENCES.map((c) => (
                  <Pill key={c.id} on={cadence === c.id} onClick={() => { setCadence(c.id); setBuildNudge('') }} testId={'cadence-' + c.id}>
                    <span className="qs-pill-main">{c.label}</span>
                    <span className="qs-pill-sub">{c.hint}</span>
                  </Pill>
                ))}
              </div>
              <label className="qs-field qs-pin-field">
                <span className="qs-label">Parent PIN (4 digits)</span>
                <input
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="new-password"
                  value={parentPin}
                  maxLength={4}
                  placeholder="4 digits"
                  onChange={(e) => { setParentPin(cleanPinInput(e.target.value)); setBuildNudge('') }}
                  data-testid="parent-pin-setup"
                  aria-invalid={parentPin !== '' && !isFourDigitPin(parentPin)}
                />
                <button type="button" className="qs-copy qs-pin-toggle" onClick={() => setShowPin((v) => !v)} aria-pressed={showPin} data-testid="parent-pin-toggle">{showPin ? 'Hide' : 'Show'}</button>
                <span className="qs-helper">Grown-ups use this PIN to open the Parent Panel and Parent Settings. Pick any 4 digits, and keep it somewhere safe. It stays in this visit only and is never saved in this browser.</span>
              </label>
            </section>

              <div className="qs-build-cta">
                <button type="button" className="qs-btn qs-btn-primary qs-btn-wide" onClick={buildSite} data-testid="build-site-btn">
                  {mode === 'sibling' ? 'Add this reader to our family story' : mode === 'fresh-version' ? 'Begin this fresh story version' : 'Build our family story'}
                </button>
                <p className="qs-helper">This gathers everything you chose into your family's build instructions. For now it stays safely in this browser.</p>
                {buildNudge ? <p className="qs-nudge" role="status" data-testid="build-nudge">{buildNudge}</p> : null}
              </div>
            </>
            ) : null}
            {builtReaderId && builtSpec ? (
              <section className="qs-card qs-built qs-preface" aria-labelledby="qs-built-title" data-testid="build-complete">
                <div className="qs-bookplate" data-testid="preface-bookplate">
                  <span className="qs-bookplate-corner is-tl" aria-hidden="true" />
                  <span className="qs-bookplate-corner is-tr" aria-hidden="true" />
                  <span className="qs-bookplate-corner is-bl" aria-hidden="true" />
                  <span className="qs-bookplate-corner is-br" aria-hidden="true" />
                  <p className="qs-preface-kicker">Before Chapter One</p>
                  <div className="qs-rule" aria-hidden="true"><span>&#10086;</span></div>
                  <h2 id="qs-built-title">The story you shaped is ready to begin.</h2>
                  <p className="qs-inscription" data-testid="bookplate-inscription">{inscription}</p>
                  <p className="qs-inscription-sign">Written for your family, with you holding the first page.</p>
                  <div className="qs-rule" aria-hidden="true"><span>&#10086;</span></div>
                </div>

                <div className="qs-next" data-testid="what-happens-next">
                  <h3 className="qs-next-title">What happens next</h3>
                  <ol className="qs-next-beats">
                    <li><span className="qs-next-num" aria-hidden="true">1</span><span><strong>Pick a door below</strong> to open Chapter 1.</span></li>
                    <li><span className="qs-next-num" aria-hidden="true">2</span><span><strong>Take a 60-second peek</strong> before your child reads a word.</span></li>
                    <li><span className="qs-next-num" aria-hidden="true">3</span><span><strong>Hand over the book.</strong> Your child's choice at the end shapes Chapter 2.</span></li>
                  </ol>
                </div>

                <p className="qs-doors-lead">Three doors. Choose the one that feels like you.</p>
                <div className="qs-paths qs-doors" data-testid="path-cards">
                  <article className="qs-path qs-door qs-path-ai" aria-labelledby="qs-path-ai-title" data-testid="path-card-ai">
                    <div className="qs-door-head">
                      <span className="qs-door-num" aria-hidden="true">I</span>
                      <svg className="qs-door-emblem" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
                        <path d="M10 38c8-2 14-8 18-18l6-12 4 4-12 6c-6 8-10 14-16 20z" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" />
                        <path d="M10 38l4-6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
                        <path d="M36 6l1.6 3.4L41 11l-3.4 1.6L36 16l-1.6-3.4L31 11l3.4-1.6z" fill="currentColor" />
                      </svg>
                      <h3 id="qs-path-ai-title">I already use Claude, ChatGPT, Gemini, or similar</h3>
                    </div>
                    <div className="qs-lane" data-testid="lane-agent">
                      <h4>Using an AI agent</h4>
                      <p>Using Claude Code, Cowork, Cursor, Codex, or Grok Bot? Get your family's own story site, built for you.</p>
                      <button type="button" className="qs-btn qs-btn-primary qs-btn-copy-prompt" onClick={copyPrompt} data-testid="copy-kickoff-prompt">
                        {promptCopied ? 'Copied!' : 'Copy Full-Site Kickoff Prompt'}
                      </button>
                    </div>
                    <div className="qs-lane" data-testid="lane-chat">
                      <h4>Using web or app chat</h4>
                      <p>Using Claude, ChatGPT, Gemini, or Grok chat? Read Chapter 1 right in the chat, no setup.</p>
                      <button type="button" className="qs-btn qs-btn-primary qs-btn-copy-prompt" onClick={copyChatPrompt} data-testid="copy-chat-only-prompt">
                        {chatCopied ? 'Copied!' : 'Copy Chat-Only Story Prompt'}
                      </button>
                    </div>
                  </article>

                  <article className="qs-path qs-door qs-path-builder" aria-labelledby="qs-path-builder-title" data-testid="path-card-builder">
                    <div className="qs-door-head">
                      <span className="qs-door-num" aria-hidden="true">II</span>
                      <svg className="qs-door-emblem" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
                        <circle cx="24" cy="24" r="16" fill="none" stroke="currentColor" strokeWidth="2.4" />
                        <path d="M24 12l4 12-4 12-4-12z" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
                        <path d="M24 12l4 12h-8z" fill="currentColor" />
                      </svg>
                      <h3 id="qs-path-builder-title">I'm comfortable with GitHub</h3>
                    </div>
                    <ol className="qs-spinup" data-testid="spinup-checklist">
                      <li><span className="qs-spinup-num" aria-hidden="true">1</span><span>Clone <a href={'https://github.com/' + TEMPLATE_REPO} target="_blank" rel="noreferrer">andychoimh/my-language-adventure-template</a> (click <strong>Use this template</strong>).</span></li>
                      <li><span className="qs-spinup-num" aria-hidden="true">2</span><span>Drop in your downloaded <code>family-config.json</code> and follow <code>AGENTS.md</code>.</span></li>
                      <li><span className="qs-spinup-num" aria-hidden="true">3</span><span>Build and deploy to your own hosting.</span></li>
                    </ol>
                    <div className="qs-launch-ctas">
                      <button type="button" className="qs-btn qs-btn-ghost" onClick={downloadSpec} data-testid="download-spec">Download family-config.json</button>
                    </div>
                  </article>

                  <article className="qs-path qs-door qs-path-waitlist" aria-labelledby="qs-path-waitlist-title" data-testid="path-card-waitlist">
                    <div className="qs-door-head">
                      <span className="qs-door-num" aria-hidden="true">III</span>
                      <svg className="qs-door-emblem" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
                        <path d="M24 6c-2 4-1 6 0 8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                        <path d="M17 16h14l3 6v14H14V22z" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round" />
                        <path d="M24 24c2.4 2.6 2.4 5.6 0 7.6-2.4-2-2.4-5 0-7.6z" fill="currentColor" />
                        <path d="M12 40h24" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
                      </svg>
                      <h3 id="qs-path-waitlist-title">Give me my own story online</h3>
                    </div>
                    <p>No code needed. Join the waitlist for hosted access, and be first in line for free or discounted early access.</p>
                    {waitlistStatus === 'done' || waitlistStatus === 'offline' ? (
                      <div className="qs-waitlist-done" role="status" data-testid="waitlist-confirmation">
                        <p><strong>Thank you! You are on the founding-family waitlist.</strong> We saved your spot, and we will only use your email to tell you when hosted access is ready.</p>
                        {waitlistStatus === 'offline' && waitlistMailto ? (
                          <p className="qs-helper">If you are offline right now, you can also <a href={waitlistMailto} data-testid="waitlist-mailto">send your signup by email</a>.</p>
                        ) : waitlistStatus === 'offline' ? (
                          <p className="qs-helper" data-testid="waitlist-offline-note">We could not save your spot just now. Please try joining again in a little while.</p>
                        ) : null}
                      </div>
                    ) : (
                      <form className="qs-waitlist-form" onSubmit={joinWaitlist} noValidate data-testid="waitlist-form">
                        <label className="qs-field">
                          <span className="qs-label">Your email</span>
                          <input
                            type="email"
                            inputMode="email"
                            autoComplete="email"
                            value={waitlistEmail}
                            placeholder="you@example.com"
                            onChange={(e) => { setWaitlistEmail(e.target.value); setWaitlistNote('') }}
                            data-testid="waitlist-email-input"
                            aria-invalid={waitlistNote !== ''}
                          />
                        </label>
                        <button type="submit" className="qs-btn qs-btn-primary" disabled={waitlistStatus === 'sending'} data-testid="waitlist-join-btn">
                          {waitlistStatus === 'sending' ? 'Saving your spot...' : 'Join the waitlist'}
                        </button>
                        {waitlistNote ? <p className="qs-nudge" role="status" data-testid="waitlist-note">{waitlistNote}</p> : null}
                        <p className="qs-helper">Email, region, language, and age group only. Never your child's name.</p>
                      </form>
                    )}
                  </article>
                </div>

                <div className="qs-built-actions">
                  <Link to={'/settings?reader=' + encodeURIComponent(builtReaderId)} className="qs-btn qs-btn-ghost" data-testid="open-settings-link">Open Parent Settings</Link>
                  <Link to={'/settings?reader=' + encodeURIComponent(builtReaderId) + '#preview'} className="qs-btn qs-btn-ghost" data-testid="open-preview-link">Peek at the 60-second chapter preview</Link>
                </div>

                <details className="qs-drawer qs-parent-details" data-testid="parent-details-drawer">
                  <summary>Parent details &amp; bookplate notes</summary>
                  <dl className="qs-spec-summary" data-testid="build-spec-summary">
                    <div><dt>Family site</dt><dd data-testid="spec-slug">{builtSpec.siteProvisioning.slug}</dd></div>
                    <div><dt>Readers</dt><dd>{builtSpec.siteProvisioning.readers.map((r) => r.nickname + (r.targetLanguageName ? ', ' + r.targetLanguageName + ' in the story' : '') + ' (story version ' + r.storyVersion + ')').join(', ')}</dd></div>
                    <div><dt>Story Edge</dt><dd data-testid="spec-story-edge">{builtSpec.siteProvisioning.readers.map((r) => r.nickname + ': ' + r.rubric.pillars.pillar4_familyValuesAndRedLines.storyEdgeLabel).join(', ')}</dd></div>
                    <div><dt>Parent Reading Notes</dt><dd>{builtSpec.parentAccount.email || 'No email yet'} · {builtSpec.parentAccount.digestCadenceLabel}</dd></div>
                    <div><dt>Parent PIN</dt><dd data-testid="spec-parent-pin">{builtSpec.parentAccount.parentPin ? 'Set (kept private)' : 'Not set yet'}</dd></div>
                    <div><dt>Safety promise</dt><dd>Always kid-safe · nickname only · no open chat · 60-second parent preview · two-tap delete</dd></div>
                  </dl>
                  <details className="qs-drawer" data-testid="kickoff-prompt-drawer">
                    <summary>Peek inside the Full-Site Kickoff Prompt</summary>
                    <div className="qs-json-bar">
                      <p>Exactly what gets copied, with your family config inside.</p>
                      <button type="button" className="qs-copy" onClick={copyPrompt} data-testid="copy-kickoff-prompt-drawer">{promptCopied ? 'Copied!' : 'Copy Full-Site Kickoff Prompt'}</button>
                    </div>
                    <pre className="qs-json" data-testid="kickoff-prompt-text">{kickoffPrompt}</pre>
                  </details>
                  <details className="qs-drawer" data-testid="chat-only-prompt-drawer">
                    <summary>Peek inside the Chat-Only Story Prompt</summary>
                    <div className="qs-json-bar">
                      <p>Exactly what gets copied for regular chat, with no email or PIN.</p>
                      <button type="button" className="qs-copy" onClick={copyChatPrompt} data-testid="copy-chat-only-prompt-drawer">{chatCopied ? 'Copied!' : 'Copy Chat-Only Story Prompt'}</button>
                    </div>
                    <pre className="qs-json" data-testid="chat-only-prompt-text">{chatOnlyPrompt}</pre>
                  </details>
                  <details className="qs-drawer" data-testid="build-spec-drawer">
                    <summary>View family-config.json</summary>
                    <div className="qs-json-bar">
                      <p>Parent account, the 7-pillar rubric for each reader, Story Edge and skip list, and the safety contract, compiled live.</p>
                      <span className="qs-json-actions">
                        <button type="button" className="qs-copy" onClick={copySpec} data-testid="copy-spec">{specCopied ? 'Copied' : 'Copy JSON'}</button>
                        <button type="button" className="qs-copy qs-copy-ghost" onClick={downloadSpec} data-testid="download-config">Download family-config.json</button>
                      </span>
                    </div>
                    <pre className="qs-json" data-testid="build-spec-json">{configJson}</pre>
                  </details>
                </details>
              </section>
            ) : null}

            <p className="qs-proto-note" data-testid="prototype-note">Your choices stay in this browser only. The one exception is the waitlist, which sends only your email if you choose to join.</p>
          </section>
        ) : null}

        {nudge ? <p className="qs-nudge" role="status" data-testid="step-nudge">{nudge}</p> : null}

        <footer className="qs-nav">
          {visibleStep > 1 ? (
            <button type="button" className="qs-btn qs-btn-ghost" onClick={() => goTo(visibleStep - 1)} data-testid="back-btn">Back a page</button>
          ) : <span />}
          {visibleStep < 5 ? (
            <button
              type="button"
              className={'qs-btn qs-btn-primary' + (step === 1 && !choices.consentConfirmed ? ' is-waiting' : '')}
              onClick={next}
              data-testid="next-btn"
            >
              {visibleStep === 1 ? 'Begin our setup' : step === 4 ? 'See our story promise' : 'Turn the page'}
            </button>
          ) : (
            <button type="button" className="qs-btn qs-btn-ghost" onClick={() => { setBuiltReaderId(null); goTo(1) }} data-testid="restart-btn">Look through it again</button>
          )}
        </footer>
      </article>

      <p className="qs-foot">My Language Adventure · a pick-your-own-adventure storybook in another language</p>
    </main>
  )
}
