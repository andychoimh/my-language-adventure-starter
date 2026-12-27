import { Link } from 'react-router-dom'
import { FeatureCarousel, type FeatureSlide } from '../components/FeatureCarousel'
import { HomePage } from './HomePage'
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

const FEATURES: FeatureSlide[] = [
  {
    id: 'stories-and-guardrails',
    tab: 'Favourite stories',
    kicker: 'Inspired by what they love',
    title: 'Based on their favourite stories',
    body: 'The adventure can borrow the mood of the books, worlds, and styles your child already loves, from dinosaur books to gentle space stories. You shape it with the guardrails you choose: the values to honour, and how gentle or exciting the story should feel.',
    gif: '/images/features/feature-1-stories-and-guardrails.gif',
    poster: '/images/features/feature-1-stories-and-guardrails-poster.jpg',
    alt: 'Parent setup choosing a story style, typing favourite books, and setting how exciting the adventure feels',
  },
  {
    id: 'tap-tricky-word',
    tab: 'In-story word help',
    kicker: 'Help stays inside the story',
    title: 'Explain and pronounce words without leaving the story',
    body: 'When a word stops them, one tap opens the pinyin, the meaning, and a little audio. Then the card closes and the story carries on, so looking a word up never feels like leaving the book.',
    gif: '/images/features/feature-2-tap-tricky-word.gif',
    poster: '/images/features/feature-2-tap-tricky-word-poster.jpg',
    alt: 'A chapter page where tapping a Chinese word opens a card with pinyin, meaning, and a hear the word button',
  },
  {
    id: 'choice-changes-path',
    tab: 'Choose how it unfolds',
    kicker: 'They steer',
    title: 'Choose how the story unfolds',
    body: 'At the end of a chapter, your child picks the direction for tomorrow. The next chapter follows that choice, so the path belongs to them.',
    gif: '/images/features/feature-3-choice-changes-path.gif',
    poster: '/images/features/feature-3-choice-changes-path-poster.jpg',
    alt: 'Chapter ending with two path cards, and one card locked in after it is chosen',
  },
  {
    id: 'parent-in-charge',
    tab: 'Parent stays in charge',
    kicker: 'A grown-up drives the tools',
    title: 'Parent stays in charge',
    body: 'You preview the chapter the way your child will see it, and a grown-up runs the story tools. There is no open chatbot talking to your child alone.',
    gif: '/images/features/feature-5-parent-in-charge.gif',
    poster: '/images/features/feature-5-parent-in-charge-poster.jpg',
    alt: 'Parent Preview page, marked as only for the grown-up, switching between the two demo readers',
  },
  {
    id: 'age-tiered',
    tab: 'Adjusts to their age',
    kicker: 'Written for their age',
    title: "Adjusts to your child's age",
    body: "Pick your child's age and reading comfort during setup, from early readers up to confident older kids. Each chapter adjusts its length, vocabulary, and pacing to match where they are right now, as you can see in the two demo books below.",
    gif: '/images/features/feature-4-age-tiered-stories.gif',
    poster: '/images/features/feature-4-age-tiered-stories-poster.jpg',
    alt: 'Lammy chapter with richer prose, then the demo shelf, then Piggy chapter with shorter illustrated pages',
  },
]

export function LandingPage() {
  return (
    <div className="lp">
      <header className="lp-top">
        <Link className="lp-brand" to="/" aria-label="My Language Adventure home" data-testid="brand-home-link">
          <Emblem small />
          <span>
            <span className="lp-brand-en">My Language Adventure</span>
            <span className="lp-brand-zh" lang="zh-Hans">我的语言冒险</span>
          </span>
        </Link>
        <nav className="lp-nav" aria-label="Page">
          <a href="#demo">Try the demo</a>
          <a href="#why">Why I built this</a>
          <Link className="lp-btn lp-btn-primary lp-nav-cta" to="/setup" aria-label="Set up your family's story"><span className="lp-nav-cta-full">Set up your family's story</span><span className="lp-nav-cta-short">Set up</span></Link>
        </nav>
      </header>

      <main id="top">
        <section className="lp-hero" aria-labelledby="lp-hero-title">
          <div className="lp-hero-copy">
            <p className="lp-eyebrow">A storybook your child steers</p>
            <h1 id="lp-hero-title">A pick-your-own-adventure Chinese storybook, where your child decides what happens next.</h1>
            <p className="lp-lede">Sometimes getting your kids to enjoy reading Chinese can feel worse than making them do homework. My Language Adventure changes that by turning Chinese reading into a story your child actually asks to open, because every turning point is theirs to pick while you stay close by.</p>
            <div className="lp-actions">
              <Link className="lp-btn lp-btn-primary" to="/setup" data-testid="hero-setup-cta">Set up your family's story</Link>
              <a className="lp-text-link" href="#demo">Try a demo chapter</a>
            </div>
          </div>
          <div className="lp-hero-art">
            <img src="/images/hero-adventure-older.jpg" alt="Two young adventurers holding lanterns on a garden path, with owls flying toward a glowing castle at night" width={960} height={540} decoding="async" />
            <img src="/images/hero-adventure-younger.jpg" alt="A cheerful green dinosaur on a sunny tropical beach, with palm trees and a bright blue sea" width={960} height={540} decoding="async" />
          </div>
        </section>

        <section className="lp-section" id="how" aria-labelledby="lp-how-title">
          <p className="lp-eyebrow">How it works</p>
          <h2 id="lp-how-title">What makes the adventure work</h2>
          <FeatureCarousel slides={FEATURES} />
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
          <div className="lp-about-copy">
            <p className="lp-eyebrow">Who I am and why I built this</p>
            <h2 id="lp-why-title">Built by a dad, at our own dining table</h2>
            <p>I'm Andy Choi, a dad of two in Singapore. I want my kids to grow up learning how to use AI the right way, and this is my starter project to show them how useful AI can be when it is done properly.</p>
            <p>Both of my kids were great at Chinese in preschool. Then primary school started, English took over the day, and their interest in reading Chinese kept sliding. School already gave them plenty of homework, and I did not want to put them in tuition. I wanted them to build their language skills through a love of reading.</p>
            <p>Normal Chinese storybooks were no easier. A book they would actually pick up could be too hard by page two, and a few unfamiliar characters in one paragraph were enough for them to lose the plot and shut the book. I built My Language Adventure because I wanted them to have a reason to enjoy opening a Chinese story at night.</p>
          </div>
          <figure className="lp-about-portrait">
            <img src="/images/family-dining-table.jpg" alt="Andy Choi and his family gathered around their wooden dining table with an open illustrated storybook" width={1000} height={750} decoding="async" />
          </figure>
        </section>

        <section className="lp-section lp-substack" id="substack" aria-labelledby="lp-substack-title">
          <p className="lp-eyebrow">From the same dining table</p>
          <h2 id="lp-substack-title">Don't Ask the Bot First</h2>
          <p>Don't Ask the Bot First is my free Substack of field notes and playbooks on raising kids who use AI as a thinking partner, not a shortcut.</p>
          <a className="lp-btn lp-btn-ghost" href={SUBSTACK_URL} target="_blank" rel="noreferrer" data-testid="substack-link">Read Don't Ask the Bot First</a>
        </section>

        <section className="lp-close" aria-labelledby="lp-close-title">
          <h2 id="lp-close-title">Set up your family's story</h2>
          <p>Setup takes a few unhurried minutes. At the end, you choose one of two doors: use your own AI app right now, or join the waitlist for an online version.</p>
          <Link className="lp-btn lp-btn-primary" to="/setup" data-testid="closing-setup-cta">Set up your family's story</Link>
        </section>
      </main>

      <footer className="lp-foot">
        <p>My Language Adventure is a personal project by Andy Choi.</p>
        <p>
          Shared under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>
          <span aria-hidden="true"> · </span>
          <a href={SUBSTACK_URL} target="_blank" rel="noreferrer">Don't Ask the Bot First</a>
          <span aria-hidden="true"> · </span>
          <Link to="/privacy" data-testid="footer-privacy-link">Privacy note</Link>
        </p>
      </footer>
    </div>
  )
}
