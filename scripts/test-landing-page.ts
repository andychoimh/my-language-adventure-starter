// Landing page voice and parent spine checks (source level).
import { readFileSync } from 'node:fs'
import { carouselSwipe } from '../src/components/carouselSwipe'

const home = readFileSync('src/pages/HomePage.tsx', 'utf8')
const css = readFileSync('src/styles.css', 'utf8')
const html = readFileSync('index.html', 'utf8')
const readme = readFileSync('README.md', 'utf8')
const voice = readFileSync('docs/VOICE-AND-TONALITY.md', 'utf8')

let failures = 0
function check(name: string, ok: boolean) {
  if (ok) console.log('ok   ' + name)
  else { failures++; console.log('FAIL ' + name) }
}

check('landing h1 is My Language Adventure', home.includes('<h1 className="shelf-title-en">My Language Adventure</h1>'))
check('landing has Chinese tagline 我的语言冒险', home.includes('我的语言冒险'))
check('no 中文故事书 heading on landing', !home.includes('中文故事书'))
check('no cold instructional subtitle', !home.includes('Pick a book from the shelf'))
check('warm welcome present', home.includes('Welcome to the family bookshelf.'))
check('bottom parent note removed', !home.includes('shelf-note') && !css.includes('.shelf-note'))
check('parent spine button present', home.includes('data-testid="parent-spine"') && home.includes('aria-expanded={noteOpen}'))
check('spine labelled in English and Chinese', home.includes('>Note for Parents<') && home.includes('给爸爸妈妈的话'))
check('spine is a button, not a link', /<button\s+type="button"\s+className=\{'parent-spine'/.test(home))
check('bilingual parent note panel', home.includes('data-testid="parent-note-panel"') && home.includes('lang="zh-Hans"') && home.includes('A little note for you, Mum and Dad'))
check('parent note has a close control', home.includes('parent-note-close'))
check('meta description names the product correctly', html.includes('My Language Adventure') && !html.includes('Chinese Storybook'))
check('README links the voice guide', readme.includes('docs/VOICE-AND-TONALITY.md'))
check('voice guide frames the product', voice.includes('pick-your-own-adventure Chinese storybook'))

const swipeStart = { x: 180, y: 300, scrollY: 500 }
const swipe = (dx: number, dy: number, scroll = 0) =>
  carouselSwipe(swipeStart, { x: 180 + dx, y: 300 + dy, scrollY: 500 + scroll })

check('carousel swipe left goes to next slide', swipe(-100, 0) === 1)
check('carousel swipe right goes to previous slide', swipe(100, 0) === -1)
check('carousel accepts 60px horizontal swipes', swipe(-60, 0) === 1 && swipe(60, 0) === -1)
check('carousel accepts horizontal movement exactly twice the vertical movement', swipe(-60, 30) === 1 && swipe(80, -40) === -1)
check('carousel ignores taps and short swipes', swipe(0, 0) === 0 && swipe(45, 0) === 0 && swipe(-59, 0) === 0)
check('carousel ignores vertical scrolling with sideways drift', swipe(45, -150) === 0 && swipe(-45, 150) === 0)
check('carousel ignores diagonal gestures', swipe(100, 51) === 0 && swipe(-100, -80) === 0)
check('carousel ignores gestures during which the page scrolled', swipe(100, 0, 20) === 0 && swipe(-100, 5, -1) === 0)
check('carousel ignores invalid coordinates', swipe(Number.NaN, 0) === 0)

const dash = String.fromCharCode(0x2014)
for (const [name, text] of [['HomePage', home], ['index.html', html], ['voice guide', voice], ['README', readme]] as const) {
  check('no em dashes in ' + name, !text.includes(dash))
}
const landingCss = css.slice(css.indexOf('Landing voice refresh'))
check('no em dashes in new landing CSS', !landingCss.includes(dash))

if (failures) { console.error(failures + ' landing checks failed'); process.exit(1) }
console.log('All landing page checks passed')
