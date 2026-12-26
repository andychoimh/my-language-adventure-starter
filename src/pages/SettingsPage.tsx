import { useEffect, useMemo, useState } from 'react'
import { scrollPageToTop } from '../lib/scrollPageToTop'
import { IS_SHOWCASE } from '../lib/siteMode'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AGE_TIERS,
  COMFORT_LEVELS,
  VIBES,
  type AgeTierId,
  type ComfortId,
  type VibeId,
  TARGET_LANGUAGE_NAME_HELPER,
  targetLanguageNameLabel,
  targetLanguageNamePlaceholder,
} from '../lib/quickSetupRubric'
import {
  DIGEST_CADENCES,
  buildAiKickoffPrompt,
  buildChatOnlyStoryPrompt,
  buildLocalInteractiveStorybookPrompt,
  TEMPLATE_REPO,
  buildFamilyConfig,
  buildFamilySiteSpec,
  decidePreview,
  familyConfigFilename,
  deleteWorkspace,
  workspaceWasCleared,
  workspaceFromFamilyConfig,
  isValidEmail,
  loadWorkspace,
  saveWorkspace,
  updateParentAccount,
  updateReaderChoices,
  type DigestCadence,
  type FamilyWorkspace,
} from '../lib/familyWorkspace'
import { previewChecklist, settingsChapterPreview } from '../lib/chapterPreview'
import { getFamilyConfig } from '../lib/familyConfig'
import { changeParentPin, cleanLivePinInput, isLivePin, pinChangeMessage } from '../lib/parentPin'
import { StoryEdgeFields, ageChangePatch } from '../components/StoryEdgeFields'
import { StorySetupPicker } from '../components/StorySetupPicker'
import { buildChatUpdatePrompt, buildPreviewUpdatePrompt, buildWebsiteUpdatePrompt } from '../lib/storyUpdatePrompts'
import { ChoiceRhythmSetting } from '../components/TomorrowChoiceGate'
import { chaptersByProfile } from '../data/chapters'
import '../setup.css'

function Emblem({ small }: { small?: boolean }) {
  return (
    <picture className={'qs-emblem' + (small ? ' is-small' : '')}>
      <source type="image/webp" srcSet="/brand/emblem.webp" />
      <img src="/brand/emblem-256.png" alt="" aria-hidden="true" width={256} height={256} decoding="async" />
    </picture>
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

/**
 * PD-018: the reader page stores its choice rhythm under the story reader id (the route id).
 * Settings lists readers in the same order as the chapter catalog, so match by position,
 * falling back to the workspace id when there is no matching story reader.
 */
function storyReaderKey(index: number, fallback: string): string {
  const ids = Object.keys(chaptersByProfile).filter((id) => (chaptersByProfile[id as keyof typeof chaptersByProfile] ?? []).length > 0)
  return index >= 0 && ids[index] ? ids[index] : fallback
}

export function SettingsPage() {
  const [params] = useSearchParams()
  // This browser's saved workspace first; otherwise the site's family-config.json (setup may have run elsewhere).
  const [hydratedFromConfig] = useState(() => !loadWorkspace() && !workspaceWasCleared() && !!workspaceFromFamilyConfig(getFamilyConfig()))
  const [workspace, setWorkspace] = useState<FamilyWorkspace | null>(() => {
    const saved = loadWorkspace()
    if (saved) return saved
    if (workspaceWasCleared()) return null
    return workspaceFromFamilyConfig(getFamilyConfig())
  })
  const [activeId, setActiveId] = useState<string | null>(() => params.get('reader'))
  const [emailDraft, setEmailDraft] = useState(() => (loadWorkspace() ?? (workspaceWasCleared() ? null : workspaceFromFamilyConfig(getFamilyConfig())))?.parentAccount.email ?? '')
  const [pinDraft, setPinDraft] = useState('')
  const [currentPinDraft, setCurrentPinDraft] = useState('')
  const [pinSaving, setPinSaving] = useState(false)
  const [showPin, setShowPin] = useState(false)
  const [pinNote, setPinNote] = useState('')
  const [emailNote, setEmailNote] = useState('')
  const [revisionNote, setRevisionNote] = useState('')
  const [holdOpen, setHoldOpen] = useState(false)
  const [deleteStage, setDeleteStage] = useState<'idle' | 'confirm'>('idle')
  const [deleted, setDeleted] = useState(false)
  const [savedNote, setSavedNote] = useState('')

  useEffect(() => {
    document.title = 'Parent Settings · My Language Adventure'
    if (window.location.hash === '#preview') {
      window.setTimeout(() => document.getElementById('preview')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80)
    }
  }, [])

  const spec = useMemo(() => (workspace ? buildFamilySiteSpec(workspace) : null), [workspace])

  const commit = (next: FamilyWorkspace, note = 'Saved, and your build instructions updated.') => {
    setWorkspace(saveWorkspace(next))
    setSavedNote(note)
    window.setTimeout(() => setSavedNote(''), 2600)
  }

  if (!workspace || !spec) {
    return (
      <main className="qs-room" data-testid="settings-empty">
        <header className="qs-masthead">
          <Link to="/" className="qs-brand-home" aria-label="My Language Adventure home" data-testid="brand-home-link">
            <Emblem small />
            <div>
              <p className="qs-kicker">For parents · 给爸爸妈妈</p>
              <p className="qs-brand">My Language Adventure <span lang="zh-Hans">我的语言冒险</span></p>
            </div>
          </Link>
        </header>
        <article className="qs-page">
          <section className="qs-step qs-welcome-head">
            <Emblem />
            <p className="qs-eyebrow">Parent settings</p>
            <h1>{deleted ? 'All cleared. The shelf is fresh again.' : 'The shelf is waiting for its first story.'}</h1>
            <p className="qs-lede" data-testid={deleted ? 'delete-done-note' : 'empty-note'}>
              {deleted
                ? 'Your family story data has been removed from this browser. Whenever you feel like beginning again, the setup is here, about two unhurried minutes.'
                : IS_SHOWCASE ? 'Once you have set up your family story, this is where you can change anything, copy your prompts again, add a reader, or clear everything.' : 'Once you have set up your family story, this is where you can change anything, peek at each new chapter, add a reader, or clear everything.'}
            </p>
            <Link to="/setup" className="qs-btn qs-btn-primary" data-testid="empty-setup-link">Start the parent setup</Link>
          </section>
        </article>
        <p className="qs-foot">My Language Adventure · a pick-your-own-adventure Chinese storybook</p>
      </main>
    )
  }

  const reader = workspace.readers.find((r) => r.id === activeId) ?? workspace.readers[0]
  const c = reader.choices
  const chinese = c.language === 'zh-Hans' || c.language === 'zh-Hant'
  const edit = (patch: Partial<typeof c>) => commit(updateReaderChoices(workspace, reader.id, patch))
  const toggleVibe = (v: VibeId) => edit({ vibes: c.vibes.includes(v) ? c.vibes.filter((x) => x !== v) : [...c.vibes, v] })

  const readerIndex = workspace.readers.findIndex((r) => r.id === reader.id)
  const previewResult = settingsChapterPreview(reader, readerIndex, workspace.readers.length)
  const preview = previewResult.content
  const badges = previewChecklist(reader)
  const status = reader.preview.status

  const saveEmail = () => {
    if (!emailDraft.trim() && workspace.parentAccount.digestCadence === 'paused') {
      setEmailNote('')
      commit(updateParentAccount(workspace, { email: '' }), 'Parent email cleared. Notes are paused, so no email is needed.')
      return
    }
    if (!isValidEmail(emailDraft)) {
      setEmailNote('That email does not look quite right yet. Something like name@example.com works nicely.')
      return
    }
    setEmailNote('')
    commit(updateParentAccount(workspace, { email: emailDraft }), 'Your parent email is updated.')
  }

  const savePin = async () => {
    if (pinSaving) return
    if (!currentPinDraft) {
      setPinNote('Pop in your current Parent PIN first, so we know it is you.')
      return
    }
    if (!isLivePin(pinDraft)) {
      setPinNote('The new Parent PIN needs 4 to 8 digits.')
      return
    }
    setPinSaving(true)
    setPinNote('Saving your new PIN...')
    const result = await changeParentPin(currentPinDraft, pinDraft)
    setPinSaving(false)
    setPinNote(pinChangeMessage(result))
    if (result === 'ok') {
      setCurrentPinDraft('')
      setPinDraft('')
    }
  }

  const configJson = JSON.stringify(buildFamilyConfig(spec), null, 2)
  const kickoffPrompt = buildAiKickoffPrompt(spec)
  const confirmDelete = () => {
    // Only reachable from the second tap, after the warning has been shown.
    if (deleteStage !== 'confirm') return
    deleteWorkspace()
    setWorkspace(null)
    setDeleteStage('idle')
    setDeleted(true)
    scrollPageToTop()
  }

  const readerName = reader.choices.nickname || 'your reader'

  const nicknameList = workspace.readers.map((r) => r.choices.nickname || 'your reader')

  return (
    <main className="qs-room" data-testid="parent-settings" data-hydrated-from-config={hydratedFromConfig ? "true" : "false"}>
      <header className="qs-masthead">
        <Link to="/" className="qs-brand-home" aria-label="My Language Adventure home" data-testid="brand-home-link">
            <Emblem small />
            <div>
              <p className="qs-kicker">For parents · 给爸爸妈妈</p>
              <p className="qs-brand">My Language Adventure <span lang="zh-Hans">我的语言冒险</span></p>
            </div>
        </Link>
        <span className="qs-masthead-right">
          <Link to="/setup" className="qs-mast-link" data-testid="masthead-setup-link">Setup</Link>
        </span>
      </header>

      <article className="qs-page">
        <section className="qs-step">
          <p className="qs-eyebrow">Parent settings</p>
          <h1>Your family's story, in your hands</h1>
          <p className="qs-lede">Change anything whenever you like. Every little adjustment reshapes your family's build instructions right away, and nothing reaches your child's shelf without you.</p>
          <p className="qs-saved" role="status" data-testid="saved-note" aria-live="polite">{savedNote}</p>
          <nav className="st-jump" aria-label="Settings sections" data-testid="settings-jump">
            <a href="#readers">1 · Your readers</a>
            <a href="#family">2 · Family &amp; parent</a>
            <a href="#apply-updates">3 · Apply your updates</a>
            <a href="#clear-device">4 · Clearing the shelf</a>
          </nav>

          <div className="st-section-head" id="readers">
            <p className="st-section-kicker">1 · Your readers</p>
            <span className="st-scope st-scope-child" data-testid="scope-readers">One child</span>
          </div>
          <h2 className="st-section-title">Each child's own story settings</h2>
          <p className="st-section-lede">Pick a child below. Everything inside the card under their name applies only to that child.</p>
          <div className="st-reader-bar" data-testid="reader-selector">
            <div className="qs-pills qs-reader-tabs st-reader-tabs" role="tablist" aria-label="Readers">
              {workspace.readers.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  role="tab"
                  aria-selected={r.id === reader.id}
                  className={'qs-pill st-reader-tab' + (r.id === reader.id ? ' is-on' : '')}
                  onClick={() => { setActiveId(r.id); setHoldOpen(false); setRevisionNote('') }}
                  data-testid={'reader-tab-' + r.choices.nickname}
                >
                  <span className="qs-pill-main">{r.choices.nickname || 'Your reader'}</span>
                  <span className="qs-pill-sub">{AGE_TIERS.find((t) => t.id === r.choices.ageTier)?.label ?? ''}</span>
                </button>
              ))}
            </div>
            <Link to="/setup?mode=sibling" className="st-add-child" data-testid="add-sibling-link">+ Add another child</Link>
          </div>

          <div className="st-reader-panel" role="tabpanel" data-testid="active-reader-panel">
          <div className="st-reader-banner" data-testid="active-reader-banner">
            <span className="st-reader-banner-kicker">Just for this child</span>
            <h3 className="st-reader-banner-title">Editing {readerName}'s settings</h3>
            <p className="st-reader-banner-note" data-testid="continuity-note">Reading helpers update right away. Story changes shape the next chapter onward, leaving past chapters as written.</p>
          </div>


          {/* Public showcase has no AI backend, so no chapter exists yet for this family. Never show the demo chapter as theirs. */}
          {IS_SHOWCASE ? null : (
          <>
          <section className="qs-card" aria-labelledby="qs-preview-title" id="preview" data-testid="chapter-preview">
            <div className="qs-preview-head">
              <div>
                <p className="qs-eyebrow">60-second chapter preview</p>
                <h2 id="qs-preview-title">A peek before {reader.choices.nickname || 'your reader'} reads</h2>
              </div>
              <span className={'qs-status qs-status-' + status} data-testid="preview-status">
                {status === 'approved' ? 'On the shelf' : status === 'held' ? 'Held for a revision' : 'Waiting for your peek'}
              </span>
            </div>
            <p className="qs-helper">Take a minute with the next chapter before your child opens it. You know your family best.</p>

            <div className="qs-preview-title-row">
              <h3 className="qs-preview-title" lang={chinese ? c.language : undefined} data-testid="preview-chapter-title">{preview.title}</h3>
              {preview.titleGloss ? <span className="qs-preview-gloss">{preview.titleGloss}</span> : null}
            </div>
            <p className="qs-helper" data-testid="preview-name-context">
              {preview.hasStoryLanguageName
                ? <>Inside this chapter, {preview.homeName} is <span lang={chinese ? c.language : undefined}>{preview.storyName}</span>.</>
                : <>No story-language name yet, so inside this chapter the hero is {preview.storyName} for now. Add one below whenever you like.</>}
            </p>
            <p className="qs-preview-meta" data-testid="preview-meta">{preview.ageTierLabel} · {preview.lengthLabel} · Story version {reader.storyVersion}</p>

            <h4 className="qs-mini-head">Words they might meet</h4>
            <ul className="qs-vocab" data-testid="preview-vocab">
              {preview.vocabulary.map((v) => (
                <li key={v.term}>
                  <span className="qs-vocab-term" lang={chinese ? c.language : undefined}>{v.term}</span>
                  {v.reading ? <span className="qs-vocab-reading">{v.reading}</span> : null}
                  <span className="qs-vocab-meaning">{v.meaning}</span>
                </li>
              ))}
            </ul>

            <h4 className="qs-mini-head">What happens in this chapter</h4>
            <p data-testid="preview-beat">{preview.beatSummary}</p>
            <blockquote className="qs-excerpt" lang={chinese ? c.language : undefined}>{preview.excerpt}</blockquote>

            <h4 className="qs-mini-head">Guardrail check</h4>
            <ul className="qs-badges" data-testid="preview-badges">
              {badges.map((b) => (
                <li key={b.id} className={'qs-badge' + (b.passed ? ' is-pass' : ' is-warn')} title={b.detail} data-testid={'badge-' + b.id}>
                  <span aria-hidden="true">{b.passed ? '✓' : '!'}</span> {b.label}
                  <span className="qs-sr">{b.passed ? ', passed' : ', needs a look'}</span>
                </li>
              ))}
            </ul>
            <p className="qs-helper">{badges.find((b) => b.id === 'anti-sycophancy')?.detail}</p>

            <div className="qs-preview-actions" role="group" aria-label="Chapter preview decision">
              <button
                type="button"
                className={'qs-btn qs-btn-primary' + (status === 'approved' ? ' is-chosen' : '')}
                aria-pressed={status === 'approved'}
                onClick={() => { commit(decidePreview(workspace, reader.id, 'approved'), 'Lovely. This chapter is on ' + (reader.choices.nickname || 'your reader') + "'s shelf."); setHoldOpen(false) }}
                data-testid="approve-chapter-btn"
              >
                Approve &amp; place on child's shelf
              </button>
              <button
                type="button"
                className={'qs-btn qs-btn-ghost' + (status === 'held' ? ' is-chosen' : '')}
                aria-pressed={status === 'held'}
                onClick={() => setHoldOpen(true)}
                data-testid="hold-chapter-btn"
              >
                Hold &amp; request revision
              </button>
            </div>
            {holdOpen && status !== 'held' ? (
              <div className="qs-hold-box" data-testid="hold-box">
                <label className="qs-field">
                  <span className="qs-label">What would you like changed? <span className="qs-optional">(optional)</span></span>
                  <input type="text" value={revisionNote} maxLength={240} placeholder="e.g., a gentler ending, fewer new words" onChange={(e) => setRevisionNote(e.target.value)} data-testid="revision-note-input" />
                </label>
                <div className="qs-preview-actions">
                  <button type="button" className="qs-btn qs-btn-primary" onClick={() => { commit(decidePreview(workspace, reader.id, 'held', revisionNote), 'Held. This chapter stays off the shelf until it is revised.'); setHoldOpen(false) }} data-testid="confirm-hold-btn">Yes, hold this chapter</button>
                  <button type="button" className="qs-btn qs-btn-ghost" onClick={() => setHoldOpen(false)} data-testid="cancel-hold-btn">Never mind</button>
                </div>
              </div>
            ) : null}
            {status === 'held' && reader.preview.revisionNote ? <p className="qs-helper" data-testid="held-note">Your note for the revision: {reader.preview.revisionNote}</p> : null}
            <p className="qs-helper" data-testid="shelf-note">
              {status === 'approved' ? 'This chapter is ready for your child.' : 'Until you approve it, this chapter stays off your child\'s shelf.'}
            </p>
            {previewResult.fromRealChapter ? (
              <p className="qs-proto-note qs-proto-note-left" data-testid="preview-source-note">
                This is Chapter 1 as it is written on this site. <Link to="/parent-preview" data-testid="preview-read-full-link">Read the full chapter</Link>
              </p>
            ) : (
              <p className="qs-proto-note qs-proto-note-left" data-testid="preview-source-note">Sample Chapter 1 written from your choices. Once Chapter 1 is written for this reader, this shows that chapter.</p>
            )}
          </section>
          </>
          )}

          <section className="st-sub" aria-labelledby="qs-reader-title" data-testid="reader-settings">
            <h3 className="st-sub-title" id="qs-reader-title">About {readerName}</h3>
            <p className="qs-helper" data-testid="reader-name-summary">
              {c.nickname || 'Your reader'} on the shelf and in your reading notes
              {c.targetLanguageName ? <> · <span lang={chinese ? c.language : undefined}>{c.targetLanguageName}</span> inside the story</> : ' · a friendly story name inside the story, until you add one'}
            </p>
            <div className="qs-inline-grid qs-name-grid" data-testid="settings-name-fields">
              <label className="qs-field">
                <span className="qs-label">Name or nickname (English)</span>
                <input type="text" value={c.nickname} maxLength={24} autoComplete="off" onChange={(e) => edit({ nickname: e.target.value })} data-testid="settings-nickname" />
                <span className="qs-helper">Used on the shelf, around the site, and in your Parent Reading Notes. First name or a fun nickname only. Markup characters are gently left out.</span>
              </label>
              <label className="qs-field">
                <span className="qs-label">{targetLanguageNameLabel(c.language)} <span className="qs-optional">(optional)</span></span>
                <input type="text" value={c.targetLanguageName} maxLength={24} autoComplete="off" placeholder={targetLanguageNamePlaceholder(c.language)} lang={chinese ? c.language : undefined} onChange={(e) => edit({ targetLanguageName: e.target.value })} data-testid="settings-target-language-name" />
                <span className="qs-helper">{TARGET_LANGUAGE_NAME_HELPER} Markup characters are gently left out.</span>
              </label>
            </div>

            <h3 className="qs-mini-head">Age</h3>
            <div className="qs-pills" role="group" aria-label="Age tier">
              {AGE_TIERS.map((t) => (
                <button key={t.id} type="button" className={'qs-pill' + (c.ageTier === t.id ? ' is-on' : '')} aria-pressed={c.ageTier === t.id} onClick={() => edit(ageChangePatch(c, t.id as AgeTierId))} data-testid={'settings-age-' + t.id}>
                  <span className="qs-pill-main">{t.label}</span>
                </button>
              ))}
            </div>

            <h4 className="qs-mini-head st-sub-title">Reading helpers</h4>
            <div className="qs-toggle-list">
              {chinese ? <Toggle on={c.pinyinHints} onChange={(v) => edit({ pinyinHints: v })} title="Tap to reveal pronunciation" testId="settings-toggle-pinyin" /> : null}
              {c.language !== 'en' ? <Toggle on={c.englishHints} onChange={(v) => edit({ englishHints: v })} title="Tap to reveal English hints" testId="settings-toggle-english" /> : null}
              {chinese ? <Toggle on={c.goldenPhrases} onChange={(v) => edit({ goldenPhrases: v })} title="Golden phrases" testId="settings-toggle-golden" /> : null}
            </div>

            <h3 className="qs-mini-head">Reading comfort</h3>
            <div className="qs-pills" role="group" aria-label="Reading comfort">
              {COMFORT_LEVELS.map((x) => (
                <button key={x.id} type="button" className={'qs-pill' + (c.comfort === x.id ? ' is-on' : '')} aria-pressed={c.comfort === x.id} onClick={() => edit({ comfort: x.id as ComfortId })} data-testid={'settings-comfort-' + x.id}>
                  <span className="qs-pill-main">{x.label}</span>
                </button>
              ))}
            </div>

            <h4 className="qs-mini-head st-sub-title">Story preferences</h4>
            <div className="qs-pills" role="group" aria-label="Story vibe">
              {VIBES.map((v) => (
                <button key={v.id} type="button" className={'qs-pill' + (c.vibes.includes(v.id) ? ' is-on' : '')} aria-pressed={c.vibes.includes(v.id)} onClick={() => toggleVibe(v.id)} data-testid={'settings-vibe-' + v.id}>
                  <span className="qs-pill-main">{v.label}</span>
                </button>
              ))}
            </div>
            <label className="qs-field">
              <span className="qs-label">Books, shows, or games they love</span>
              <input type="text" value={c.lovesText} maxLength={120} onChange={(e) => edit({ lovesText: e.target.value })} data-testid="settings-loves" />
            </label>

            <h3 className="qs-mini-head">The feel of the adventure</h3>
            <StoryEdgeFields choices={c} onChange={edit} idPrefix="settings-" />

            <h3 className="qs-mini-head">Your family's values</h3>
            <div className="qs-toggle-list">
              <Toggle on={c.respectfulElderNorms} onChange={(v) => edit({ respectfulElderNorms: v })} title="Respectful family and elder norms" testId="settings-toggle-elders" />
            </div>
            <ChoiceRhythmSetting
              readerKey={storyReaderKey(workspace.readers.findIndex((r) => r.id === reader.id), reader.id)}
              readerName={c.nickname || 'Your reader'}
            />

            <label className="qs-field">
              <span className="qs-label">Family faith or philosophy note</span>
              <input type="text" value={c.faithPhilosophyNote} maxLength={160} onChange={(e) => edit({ faithPhilosophyNote: e.target.value })} data-testid="settings-faith" />
            </label>
          </section>
            <div className="st-bridge" data-testid="bridge-reader">
              <a className="st-bridge-btn" href="#apply-updates" data-testid="bridge-reader-link">Done adjusting {readerName}? Go to Apply your updates</a>
            </div>
          </div>

          <div className="st-section-head st-section-break" id="family">
            <p className="st-section-kicker">2 · Family &amp; parent</p>
            <span className="st-scope st-scope-family" data-testid="scope-family">Whole family</span>
          </div>
          <h2 className="st-section-title">Settings shared by your whole family</h2>
          <p className="st-section-lede">These apply to every child, no matter which child is reading.</p>
          <section className="qs-card qs-account st-family-card" aria-labelledby="qs-email-title" data-testid="email-settings">
            <p className="qs-eyebrow">Parent Reading Notes</p>
            <h2 id="qs-email-title">Your email and how often we write</h2>
            <label className="qs-field">
              <span className="qs-label">Parent email</span>
              <div className="qs-email-row">
                <input type="email" inputMode="email" value={emailDraft} maxLength={254} autoComplete="email" onChange={(e) => { setEmailDraft(e.target.value); setEmailNote('') }} data-testid="settings-email" />
                <button type="button" className="qs-copy" onClick={saveEmail} data-testid="save-email-btn">Save email</button>
              </div>
              <span className="qs-helper">Only used for your family's reading notes. Never sold, never shared.</span>
              {emailNote ? <span className="qs-nudge" role="status" data-testid="email-note">{emailNote}</span> : null}
            </label>
            <div className="qs-pills" role="group" aria-label="Reading note cadence">
              {DIGEST_CADENCES.map((d) => (
                <button key={d.id} type="button" className={'qs-pill' + (workspace.parentAccount.digestCadence === d.id ? ' is-on' : '')} aria-pressed={workspace.parentAccount.digestCadence === d.id} onClick={() => commit(updateParentAccount(workspace, { digestCadence: d.id as DigestCadence }), d.id === 'paused' ? 'Parent Reading Notes are paused. Switch them back on whenever you like.' : 'Your reading note rhythm is updated.')} data-testid={'settings-cadence-' + d.id}>
                  <span className="qs-pill-main">{d.id === 'paused' ? 'Pause parent emails' : d.label}</span>
                  <span className="qs-pill-sub">{d.hint}</span>
                </button>
              ))}
            </div>
            {IS_SHOWCASE ? null : (
            <div className="qs-field qs-pin-field" data-testid="pin-change">
              <span className="qs-label">Change your Parent PIN</span>
              <div className="qs-email-row">
                <input type={showPin ? 'text' : 'password'} inputMode="numeric" pattern="[0-9]*" autoComplete="current-password" placeholder="Current PIN" aria-label="Current Parent PIN" value={currentPinDraft} maxLength={8} onChange={(e) => { setCurrentPinDraft(cleanLivePinInput(e.target.value)); setPinNote('') }} data-testid="settings-current-pin" />
              </div>
              <div className="qs-email-row">
                <input type={showPin ? 'text' : 'password'} inputMode="numeric" pattern="[0-9]*" autoComplete="new-password" placeholder="New PIN, 4 to 8 digits" aria-label="New Parent PIN" value={pinDraft} maxLength={8} onChange={(e) => { setPinDraft(cleanLivePinInput(e.target.value)); setPinNote('') }} data-testid="settings-pin" />
                <button type="button" className="qs-copy qs-pin-toggle" onClick={() => setShowPin((v) => !v)} aria-pressed={showPin} data-testid="settings-pin-toggle">{showPin ? 'Hide' : 'Show'}</button>
                <button type="button" className="qs-copy" onClick={() => void savePin()} disabled={pinSaving} data-testid="save-pin-btn">Save PIN</button>
              </div>
              <span className="qs-helper">Opens the Parent Panel and Parent Settings. Saving here changes the live PIN on the server straight away. Your PIN is never shown or saved in this browser.</span>
              {pinNote ? <span className="qs-nudge" role="status" data-testid="pin-note">{pinNote}</span> : null}
            </div>
            )}
          </section>
          <div className="st-bridge" data-testid="bridge-family">
            <a className="st-bridge-btn" href="#apply-updates" data-testid="bridge-family-link">Done with family settings? Go to Apply your updates</a>
          </div>

          <div className="st-section-head st-section-break" id="apply-updates">
            <p className="st-section-kicker">3 · Apply your updates</p>
            <span className="st-scope st-scope-launch" data-testid="scope-launch">All settings</span>
          </div>
          <h2 className="st-section-title">Copy your update prompt</h2>
          <p className="st-section-lede">Every change you made to your readers or family settings above is already baked in. Pick how you read and paste this into your existing AI chat or helper.</p>
          <section className="qs-card qs-launch-card" aria-labelledby="qs-launch-title" data-testid="settings-launch-kit">
            <h2 id="qs-launch-title">Keep the story going with your updates</h2>
            <p>Pick how you would like to read, then copy the update prompt and paste it into the chat or helper you already use. You can peek inside it before you paste it.</p>
            <StorySetupPicker
              chatPrompt={buildChatOnlyStoryPrompt(spec)}
              previewPrompt={buildLocalInteractiveStorybookPrompt(spec)}
              websitePrompt={kickoffPrompt}
              configJson={configJson}
              configFilename={familyConfigFilename(spec)}
              templateRepo={TEMPLATE_REPO}
              intent="update-ongoing"
              updateChatPrompt={buildChatUpdatePrompt(spec)}
              updatePreviewPrompt={buildPreviewUpdatePrompt(spec)}
              updateWebsitePrompt={buildWebsiteUpdatePrompt(spec)}
            />
            <p className="st-setup-bridge" data-testid="apply-setup-link">
              Starting a brand-new book from Chapter 1? <Link to="/setup">Open Setup</Link>.
            </p>
          </section>

          <div className="st-section-head st-section-break" id="clear-device">
            <p className="st-section-kicker">4 · Clearing the shelf</p>
            <span className="st-scope st-scope-account" data-testid="scope-account">Whole account</span>
          </div>
          <section className="qs-card qs-danger" aria-labelledby="qs-delete-title" data-testid="delete-section">
            <h2 id="qs-delete-title">Delete family story data</h2>
            <p>This removes all readers and family settings saved in this browser. It takes two calm taps, so nothing disappears by accident.</p>
            {deleteStage === 'idle' ? (
              <button type="button" className="qs-btn qs-btn-danger" onClick={() => setDeleteStage('confirm')} data-testid="delete-tap-1">Delete family story data</button>
            ) : (
              <div className="qs-delete-confirm" role="alertdialog" aria-labelledby="qs-delete-warn-title" data-testid="delete-confirm">
                <h3 id="qs-delete-warn-title">Just checking, before anything is cleared</h3>
                <p>Tapping the next button removes all of this from this browser:</p>
                <ul data-testid="delete-what-list">
                  <li>The reader {nicknameList.length > 1 ? 'profiles' : 'profile'} for {nicknameList.join(' and ')}, including age, reading comfort, and story vibes.</li>
                  <li>Your family's values, faith or philosophy note, and red lines.</li>
                  <li>Your parent email ({workspace.parentAccount.email}) and reading note rhythm.</li>
                  <li>Chapter preview decisions and the compiled build instructions.</li>
                </ul>
                <p className="qs-strong-line">This cannot be undone.</p>
                <div className="qs-preview-actions">
                  <button type="button" className="qs-btn qs-btn-danger" onClick={confirmDelete} data-testid="delete-tap-2">Yes, delete everything now</button>
                  <button type="button" className="qs-btn qs-btn-ghost" onClick={() => setDeleteStage('idle')} data-testid="delete-cancel">Keep our story</button>
                </div>
              </div>
            )}
          </section>

          <p className="qs-proto-note" data-testid="settings-prototype-note">Everything here stays in this browser only, and nothing is sent to a server yet.</p>
        </section>
      </article>
      <p className="qs-foot">My Language Adventure · a pick-your-own-adventure Chinese storybook</p>
    </main>
  )
}
