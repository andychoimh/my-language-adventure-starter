import { Link } from 'react-router-dom'
import { HomePage } from './HomePage'
import { READERS } from '../data/readers'
import '../landing.css'

const SUBSTACK_URL = 'https://dontaskthebotfirst.substack.com'

function Emblem({ small }: { small?: boolean }) {
  return (
    <picture className={'lp-emblem' + (small ? ' is-small' : '')}>
      <source type="image/webp" srcSet="/brand/emblem.webp" />
      <img src="/brand/emblem-256.png" alt="" aria-hidden="true" width={256} height={256} decoding="async" />
    </picture>
  )
}

const FEATURES = [
  {
    title: 'Stories that fit their age',
    body: "Lammy's chapters are written for older readers, around age 11. Piggy's are written for younger readers, around age 7. Each story meets your child where their reading is.",
  },
  {
    title: 'Tap a tricky word',
    body: 'One tap shows the pinyin, the meaning, and a little audio, without breaking the spell of the story. Words they paused on can come back later, gently, inside a new chapter.',
  },
  {
    title: 'Their choice changes the path',
    body: 'At every turning point, your child decides what happens next, and the story follows that choice.',
  },
  {
    title: 'You stay the grown-up in charge',
    body: 'You set the guardrails before a chapter is written, and you get a 60-second preview of each new chapter before your child reads it.',
  },
  {
    title: 'No open AI chat with your child',
    body: 'A grown-up runs the story tools. There is no unguarded chatbot talking to your child alone, and the story never does the thinking for them.',
  },
]

export function LandingPage() {
  const covers = READERS.slice(0, 2)
  return (
    <div className="lp">
      <header className="lp-top">
        <a className="lp-brand" href="#top">
          <Emblem small />
          <span>
            <span className="lp-brand-en">My Language Adventure</span>
            <span className="lp-brand-zh" lang="zh-Hans">我的语言冒险</span>
          </span>
        </a>
        <nav className="lp-nav" aria-label="Page">
          <a href="#demo">Try the demo</a>
          <a href="#why">Why I built this</a>
          <Link className="lp-btn lp-btn-primary lp-nav-cta" to="/setup">Set up your family's story</Link>
        </nav>
      </header>

      <main id="top">
        <section className="lp-hero" aria-labelledby="lp-hero-title">
          <div className="lp-hero-copy">
            <p className="lp-eyebrow">A storybook your child steers</p>
            <h1 id="lp-hero-title">A pick-your-own-adventure storybook in another language, where your child decides what happens next.</h1>
            <p className="lp-lede">Reading in another language can start to feel like homework. My Language Adventure turns it into a story your child asks to open, because every turning point belongs to them, and a grown-up stays close by.</p>
            <div className="lp-actions">
              <Link className="lp-btn lp-btn-primary" to="/setup" data-testid="hero-setup-cta">Set up your family's story</Link>
              <a className="lp-text-link" href="#demo">Try a demo chapter</a>
            </div>
          </div>
          <div className="lp-hero-art" aria-hidden="true">
            {covers.map((reader) => (
              <img key={reader.id} src={reader.coverSrc} alt="" width={960} height={540} decoding="async" />
            ))}
          </div>
        </section>

        <section className="lp-section" id="how" aria-labelledby="lp-how-title">
          <p className="lp-eyebrow">How it works</p>
          <h2 id="lp-how-title">What makes the adventure work</h2>
          <ul className="lp-features">
            {FEATURES.map((f) => (
              <li key={f.title} className="lp-feature">
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="lp-demo" id="demo" aria-labelledby="lp-demo-title">
          <div className="lp-demo-intro">
            <p className="lp-eyebrow">Try it once</p>
            <h2 id="lp-demo-title">Two demo adventures, ready to open</h2>
            <p>Open Lammy's story or Piggy's story and see how a chapter feels before you set up one for your own family.</p>
          </div>
          <HomePage variant="embedded" />
          <p className="lp-demo-more">
            <Link to="/demo" data-testid="landing-demo-link">Open the demo shelf on its own</Link>
          </p>
        </section>

        <section className="lp-section lp-about" id="why" aria-labelledby="lp-why-title">
          <p className="lp-eyebrow">Who I am and why I built this</p>
          <h2 id="lp-why-title">Built by a dad, at our own dining table</h2>
          <p>I'm Andy Choi, a dad in Singapore. I built My Language Adventure because reading in another language had started to feel like something to get through, rather than something to look forward to.</p>
          <p>I wanted a story where my child is the hero, where a tricky word is an invitation to tap and listen, and where AI helps write the next chapter only inside guardrails a parent sets. This is a personal parenting project, shared so other families can try it too.</p>
        </section>

        <section className="lp-section lp-substack" id="substack" aria-labelledby="lp-substack-title">
          <p className="lp-eyebrow">From the same dining table</p>
          <h2 id="lp-substack-title">Don't Ask the Bot First</h2>
          <p>Don't Ask the Bot First is my free Substack of field notes and playbooks on raising kids who use AI as a thinking partner, not a shortcut.</p>
          <a className="lp-btn lp-btn-ghost" href={SUBSTACK_URL} target="_blank" rel="noreferrer" data-testid="substack-link">Read Don't Ask the Bot First</a>
        </section>

        <section className="lp-close" aria-labelledby="lp-close-title">
          <h2 id="lp-close-title">Set up your family's story</h2>
          <p>Setup takes a few unhurried minutes. At the end, you choose one of three paths: use your own AI chat app, start from the free starter repo, or join the waitlist for a hosted story.</p>
          <Link className="lp-btn lp-btn-primary" to="/setup" data-testid="closing-setup-cta">Set up your family's story</Link>
        </section>
      </main>

      <footer className="lp-foot">
        <p>My Language Adventure is a personal project by Andy Choi.</p>
        <p>
          Shared under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>
          <span aria-hidden="true"> · </span>
          <a href={SUBSTACK_URL} target="_blank" rel="noreferrer">Don't Ask the Bot First</a>
        </p>
      </footer>
    </div>
  )
}
