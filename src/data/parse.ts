import type { Segment } from '../types'

const PUNCT = /^[，。！？、：；“”‘’（）《》…·,.!?:;"'()]+$/

export function segs(line: string): Segment[] {
  return line
    .split('|')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((text) => (PUNCT.test(text) ? { kind: 'punct' as const, text } : { kind: 'word' as const, text }))
}

export function scenePlainText(paragraphs: Segment[][]): string {
  return paragraphs.map((paragraph) => paragraph.map((segment) => segment.text).join('')).join('')
}

export function countHan(text: string): number {
  return (text.match(/[\u4e00-\u9fff]/g) ?? []).length
}
