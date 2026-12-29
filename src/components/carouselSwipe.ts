export type CarouselTouchStart = {
  x: number
  y: number
  scrollY: number
  identifier: number
}

// Returns 1 for next slide, -1 for previous slide, and 0 when the touch was not a deliberate horizontal swipe.
export function carouselSwipe(
  start: Pick<CarouselTouchStart, 'x' | 'y' | 'scrollY'>,
  end: Pick<CarouselTouchStart, 'x' | 'y' | 'scrollY'>,
): -1 | 0 | 1 {
  const dx = end.x - start.x
  const dy = end.y - start.y
  if (![dx, dy, start.scrollY, end.scrollY].every(Number.isFinite)) return 0
  if (end.scrollY !== start.scrollY) return 0
  const horizontal = Math.abs(dx)
  if (horizontal < 60 || horizontal < 2 * Math.abs(dy)) return 0
  return dx < 0 ? 1 : -1
}
