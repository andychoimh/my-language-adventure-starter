// Shared helper for unit tests: map the demo reader names used in fixtures (lammy, piggy)
// onto the readers actually configured in src/data/chapters/index.ts.
// With the template's demo readers nothing changes. With one family reader, both fixture
// readers map onto that reader; with N readers they map onto the first two.
import { chaptersByProfile } from '../src/data/chapters/index.ts'

export const CONFIGURED_READERS: string[] = Object.keys(chaptersByProfile).filter((id) => (chaptersByProfile[id] ?? []).length > 0)

const slot = (i: number) => CONFIGURED_READERS[Math.min(i, CONFIGURED_READERS.length - 1)] ?? 'lammy'
export const R1 = slot(0)
export const R2 = slot(1)

const MAP: Record<string, string> = { lammy: R1, piggy: R2 }

/** Rewrite demo reader ids and chapter ids inside fixture text. */
export function mapReaders<T>(value: T): T {
  if (R1 === 'lammy' && R2 === 'piggy') return value
  const copy = JSON.parse(JSON.stringify(value))
  // When both fixture readers map onto one configured reader, keep only the first fixture reader.
  if (R1 === R2 && copy && typeof copy === 'object' && copy.readers && typeof copy.readers === 'object') delete copy.readers.piggy
  const text = JSON.stringify(copy)
  const mapped = text.replace(/\b(lammy|piggy)\b/g, (m) => MAP[m])
  return JSON.parse(mapped) as T
}

export function mapReaderText(text: string): string {
  if (R1 === 'lammy' && R2 === 'piggy') return text
  return text.replace(/\b(lammy|piggy)\b/g, (m) => MAP[m])
}
