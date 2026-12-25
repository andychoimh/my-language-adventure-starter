import { DEFAULT_CHOICES, type SetupChoices } from './quickSetupRubric'
import { sanitizeChoices } from './familyWorkspace'

export const SETUP_DRAFT_KEY = 'mla_setup_draft_v1'

export type SetupDraft = {
  v: 1
  step: number
  choices: SetupChoices
}

function clampStep(step: unknown): number {
  const n = typeof step === 'number' ? step : Number(step)
  if (!Number.isInteger(n) || n < 1 || n > 4) return 1
  return n
}

export function readSetupDraft(): SetupDraft | null {
  try {
    const raw = localStorage.getItem(SETUP_DRAFT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { v?: unknown; step?: unknown; choices?: unknown }
    if (!parsed || typeof parsed !== 'object' || parsed.v !== 1 || !parsed.choices || typeof parsed.choices !== 'object') {
      localStorage.removeItem(SETUP_DRAFT_KEY)
      return null
    }
    return { v: 1, step: clampStep(parsed.step), choices: sanitizeChoices(parsed.choices) }
  } catch {
    try { localStorage.removeItem(SETUP_DRAFT_KEY) } catch { /* ignore */ }
    return null
  }
}

export function writeSetupDraft(step: number, choices: SetupChoices) {
  try {
    const draft: SetupDraft = { v: 1, step: clampStep(step), choices: sanitizeChoices(choices) }
    localStorage.setItem(SETUP_DRAFT_KEY, JSON.stringify(draft))
  } catch {
    // Storage can be blocked. The form still works for this visit.
  }
}

export function clearSetupDraft() {
  try { localStorage.removeItem(SETUP_DRAFT_KEY) } catch { /* ignore */ }
}

export function draftHasContent(step: number, choices: SetupChoices): boolean {
  if (step > 1) return true
  if (choices.consentConfirmed) return true
  if (choices.nickname.trim() || choices.targetLanguageName.trim() || choices.lovesText.trim() || choices.avoidRedLines.trim()) return true
  if (choices.skipTopics.length) return true
  return JSON.stringify({ ...choices, region: 'SG', language: 'zh-Hans' }) !== JSON.stringify({ ...DEFAULT_CHOICES, region: 'SG', language: 'zh-Hans' })
}
