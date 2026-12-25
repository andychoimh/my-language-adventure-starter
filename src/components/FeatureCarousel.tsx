import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'

export type FeatureSlide = {
  id: string
  tab: string
  kicker: string
  title: string
  body: string
  gif: string
  poster: string
  alt: string
}

export function FeatureCarousel({ slides }: { slides: FeatureSlide[] }) {
  const [index, setIndex] = useState(0)
  const [reduced, setReduced] = useState(false)
  const stripRef = useRef<HTMLDivElement | null>(null)
  const touchX = useRef<number | null>(null)
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const baseId = useId()
  const slide = slides[index]
  const showPoster = reduced

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReduced(media.matches)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [])

  function go(next: number) {
    const count = slides.length
    setIndex(((next % count) + count) % count)
  }

  useEffect(() => {
    const strip = stripRef.current
    const tab = tabRefs.current[index]
    if (!strip || !tab) return
    if (strip.scrollWidth <= strip.clientWidth + 1) return
    const left = tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    strip.scrollTo({ left: Math.max(0, left), behavior: reduce ? 'auto' : 'smooth' })
  }, [index])

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, current: number) {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault()
      const next = (current + 1) % slides.length
      go(next)
      tabRefs.current[next]?.focus()
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault()
      const next = (current - 1 + slides.length) % slides.length
      go(next)
      tabRefs.current[next]?.focus()
    } else if (event.key === 'Home') {
      event.preventDefault()
      go(0)
      tabRefs.current[0]?.focus()
    } else if (event.key === 'End') {
      event.preventDefault()
      go(slides.length - 1)
      tabRefs.current[slides.length - 1]?.focus()
    }
  }

  return (
    <div className="lp-carousel" data-testid="feature-carousel">
      <div className="lp-carousel-tabs" role="tablist" aria-label="Adventure features" ref={stripRef}>
        {slides.map((item, i) => (
          <button
            key={item.id}
            ref={(node) => { tabRefs.current[i] = node }}
            type="button"
            role="tab"
            id={baseId + '-tab-' + i}
            aria-selected={i === index}
            aria-controls={baseId + '-panel'}
            tabIndex={i === index ? 0 : -1}
            className={'lp-carousel-tab' + (i === index ? ' is-active' : '')}
            data-testid={'feature-tab-' + (i + 1)}
            onClick={() => go(i)}
            onKeyDown={(event) => onTabKey(event, i)}
          >
            <span className="lp-carousel-num" aria-hidden="true">{i + 1}</span>
            <span>{item.tab}</span>
          </button>
        ))}
      </div>

      <div
        className="lp-carousel-stage"
        role="tabpanel"
        id={baseId + '-panel'}
        aria-labelledby={baseId + '-tab-' + index}
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'ArrowRight') {
            event.preventDefault()
            go(index + 1)
          } else if (event.key === 'ArrowLeft') {
            event.preventDefault()
            go(index - 1)
          }
        }}
        onTouchStart={(event) => {
          touchX.current = event.changedTouches[0]?.clientX ?? null
        }}
        onTouchEnd={(event) => {
          const start = touchX.current
          touchX.current = null
          if (start == null) return
          const dx = (event.changedTouches[0]?.clientX ?? start) - start
          if (dx <= -40) go(index + 1)
          else if (dx >= 40) go(index - 1)
        }}
      >
        <figure className="lp-carousel-media">
          <img
            key={slide.id + (showPoster ? '-poster' : '-gif')}
            src={showPoster ? slide.poster : slide.gif}
            alt={slide.alt}
            width={960}
            height={600}
            decoding="async"
          />
          {reduced ? (
            <figcaption className="lp-carousel-motion-note">Still picture, because reduced motion is on.</figcaption>
          ) : null}
        </figure>
        <div className="lp-carousel-copy">
          <p className="lp-eyebrow">{slide.kicker}</p>
          <h3>{slide.title}</h3>
          <p>{slide.body}</p>
          <div className="lp-carousel-controls">
            <button type="button" className="lp-carousel-nav" data-testid="feature-prev" onClick={() => go(index - 1)}>
              Previous
            </button>
            <p className="lp-carousel-count" aria-live="polite">{index + 1} of {slides.length}</p>
            <button type="button" className="lp-carousel-nav" data-testid="feature-next" onClick={() => go(index + 1)}>
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
