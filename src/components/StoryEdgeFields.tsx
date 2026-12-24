import {
  SAFETY_FLOOR_LINE,
  SKIP_CHIPS,
  STORY_EDGES,
  defaultStoryEdge,
  type AgeTierId,
  type SetupChoices,
  type StoryEdgeId,
} from '../lib/quickSetupRubric'

type EdgePatch = Pick<SetupChoices, 'storyEdge' | 'storyEdgeChosenByParent'>

/** When the age tier changes, the Story Edge follows the age default unless the parent already picked one. */
export function ageChangePatch(choices: Pick<SetupChoices, 'storyEdgeChosenByParent'>, ageTier: AgeTierId): Partial<SetupChoices> {
  return choices.storyEdgeChosenByParent ? { ageTier } : { ageTier, storyEdge: defaultStoryEdge(ageTier) }
}

export function edgePickPatch(edge: StoryEdgeId): EdgePatch {
  return { storyEdge: edge, storyEdgeChosenByParent: true }
}

export function StoryEdgeFields({
  choices,
  onChange,
  idPrefix,
}: {
  choices: SetupChoices
  onChange: (patch: Partial<SetupChoices>) => void
  idPrefix: string
}) {
  const suggested = defaultStoryEdge(choices.ageTier)
  const toggleSkip = (chip: string) =>
    onChange({ skipTopics: choices.skipTopics.includes(chip) ? choices.skipTopics.filter((x) => x !== chip) : [...choices.skipTopics, chip] })

  return (
    <div className="qs-edge-block" data-testid={idPrefix + 'story-edge-block'}>
      <p className="qs-safe-floor" data-testid={idPrefix + 'safety-floor'}>
        <span className="qs-safe-floor-mark" aria-hidden="true">&#10003;</span>
        <span>{SAFETY_FLOOR_LINE}</span>
      </p>

      <h3 className="qs-mini-head" id={idPrefix + 'edge-title'}>How exciting should the adventure feel?</h3>
      <div className="qs-edge-grid" role="radiogroup" aria-labelledby={idPrefix + 'edge-title'} data-testid={idPrefix + 'story-edge'}>
        {STORY_EDGES.map((e) => {
          const on = choices.storyEdge === e.id
          return (
            <button
              key={e.id}
              type="button"
              role="radio"
              aria-checked={on}
              className={'qs-edge' + (on ? ' is-on' : '')}
              onClick={() => onChange(edgePickPatch(e.id))}
              data-testid={idPrefix + 'edge-' + e.id}
            >
              <span className="qs-edge-main">{e.label}</span>
              <span className="qs-edge-anchor">{e.anchor}</span>
              <span className="qs-edge-hint">{e.hint}</span>
            </button>
          )
        })}
      </div>
      <p className="qs-helper" data-testid={idPrefix + 'edge-note'}>
        {choices.storyEdgeChosenByParent
          ? 'Your pick. Change it anytime with one tap.'
          : suggested === choices.storyEdge
            ? 'Picked for this age to start with. One tap changes it.'
            : 'One tap changes it.'}
      </p>

      <h3 className="qs-mini-head">Anything to skip? <span className="qs-optional">(optional)</span></h3>
      <p className="qs-helper">Only you know what unsettles your child. Tap any that apply, and the story will steer clear.</p>
      <div className="qs-chips" role="group" aria-label="Anything to skip" data-testid={idPrefix + 'skip-chips'}>
        {SKIP_CHIPS.map((chip) => {
          const on = choices.skipTopics.includes(chip)
          return (
            <button
              key={chip}
              type="button"
              aria-pressed={on}
              className={'qs-chip' + (on ? ' is-on' : '')}
              onClick={() => toggleSkip(chip)}
              data-testid={idPrefix + 'skip-' + chip.toLowerCase().replace(/[^a-z]+/g, '-')}
            >
              {on ? <span aria-hidden="true">&#10005; </span> : null}
              {chip}
            </button>
          )
        })}
      </div>
      <label className="qs-field">
        <span className="qs-label">Anything else to leave out? <span className="qs-optional">(optional)</span></span>
        <input
          type="text"
          value={choices.avoidRedLines}
          maxLength={160}
          placeholder="e.g., loud storms, being left alone"
          onChange={(e) => onChange({ avoidRedLines: e.target.value })}
          data-testid={idPrefix + 'avoid-input'}
        />
        <span className="qs-helper">Separate a few with commas.</span>
      </label>
    </div>
  )
}
