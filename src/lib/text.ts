export function hanCount(text: string): number {
  return (text.match(/[\u4e00-\u9fff]/g) ?? []).length
}

export function shuffle<T>(items: T[], seedText: string): T[] {
  const copy = [...items]
  let seed = 0
  for (const char of seedText) seed = (seed * 31 + char.charCodeAt(0)) >>> 0
  for (let i = copy.length - 1; i > 0; i -= 1) {
    seed = (seed * 1664525 + 1013904223) >>> 0
    const j = seed % (i + 1)
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}
