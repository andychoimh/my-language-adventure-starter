/** Jump to the top of the page after a route, wizard step, or reader page change.
 *  iOS Safari can ignore a smooth scroll, and it can also keep the tapped button in view,
 *  so this uses an instant jump and repeats it after the next paint. */
export function scrollPageToTop() {
  const jump = () => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    document.documentElement.scrollTop = 0
    document.body.scrollTop = 0
    const roots = document.querySelectorAll<HTMLElement>('[data-scroll-root], .reader-page, .book-page, .qs-room')
    roots.forEach((el) => {
      if (el.scrollHeight > el.clientHeight + 2 && getComputedStyle(el).overflowY !== 'visible') el.scrollTop = 0
    })
  }
  const active = document.activeElement
  if (active instanceof HTMLElement && active !== document.body) active.blur()
  jump()
  requestAnimationFrame(() => {
    jump()
    requestAnimationFrame(jump)
  })
  window.setTimeout(jump, 60)
  window.setTimeout(jump, 280)
}
