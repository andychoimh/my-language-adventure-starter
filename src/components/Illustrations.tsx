import type { ProfileId } from '../types'
import { chaptersByProfile } from '../data/chapters/index'
type ArtProps = { name: string; title: string }

// Every active story scene must map to a real .webp illustration under public/illustrations/.
// scripts/check-artwork.ts fails the build if a scene points at anything else.
export const ART_FILES: Record<string, string> = {
  'lammy-ch1-archive-p1': '/illustrations/lammy-ch1-archive-p1.webp',
  'lammy-ch1-cover': '/illustrations/lammy-ch1-cover.webp',
  'lammy-ch1-p1': '/illustrations/lammy-ch1-p1.webp',
  'lammy-ch1-p2': '/illustrations/lammy-ch1-p2.webp',
  'lammy-ch1-p3': '/illustrations/lammy-ch1-p3.webp',
  'lammy-ch1-p4': '/illustrations/lammy-ch1-p4.webp',
  'lammy-ch1-roof-p1': '/illustrations/lammy-ch1-roof-p1.webp',
  'lammy-ch2-bells-p1': '/illustrations/lammy-ch2-bells-p1.webp',
  'lammy-ch2-bells-p2': '/illustrations/lammy-ch2-bells-p2.webp',
  'lammy-ch2-cover': '/illustrations/lammy-ch2-cover.webp',
  'lammy-ch2-gears-p1': '/illustrations/lammy-ch2-gears-p1.webp',
  'lammy-ch2-gears-p2': '/illustrations/lammy-ch2-gears-p2.webp',
  'lammy-ch2-gears-p3': '/illustrations/lammy-ch2-gears-p3.webp',
  'lammy-ch2-p1': '/illustrations/lammy-ch2-p1.webp',
  'lammy-ch2-p2': '/illustrations/lammy-ch2-p2.webp',
  'lammy-ch2-p3': '/illustrations/lammy-ch2-p3.webp',
  'lammy-ch3-bridge-p1': '/illustrations/lammy-ch3-bridge-p1.webp',
  'lammy-ch3-cover': '/illustrations/lammy-ch3-cover.webp',
  'lammy-ch3-door-p1': '/illustrations/lammy-ch3-door-p1.webp',
  'lammy-ch3-p1': '/illustrations/lammy-ch3-p1.webp',
  'lammy-ch3-p2': '/illustrations/lammy-ch3-p2.webp',
  'lammy-ch3-p3': '/illustrations/lammy-ch3-p3.webp',
  'lammy-ch3-p4': '/illustrations/lammy-ch3-p4.webp',
  'lammy-ch4-archive-p1': '/illustrations/lammy-ch4-archive-p1.webp',
  'lammy-ch4-archive-p2': '/illustrations/lammy-ch4-archive-p2.webp',
  'lammy-ch4-cover': '/illustrations/lammy-ch4-cover.webp',
  'lammy-ch4-p1': '/illustrations/lammy-ch4-p1.webp',
  'lammy-ch4-p2': '/illustrations/lammy-ch4-p2.webp',
  'lammy-ch4-p3': '/illustrations/lammy-ch4-p3.webp',
  'lammy-ch4-p4': '/illustrations/lammy-ch4-p4.webp',
  'lammy-ch4-truth-p1': '/illustrations/lammy-ch4-truth-p1.webp',
  'lammy-ch4-truth-p2': '/illustrations/lammy-ch4-truth-p2.webp',
  'piggy-ch1-beach-p1': '/illustrations/piggy-ch1-beach-p1.webp',
  'piggy-ch1-cover': '/illustrations/piggy-ch1-cover.webp',
  'piggy-ch1-forest-p1': '/illustrations/piggy-ch1-forest-p1.webp',
  'piggy-ch1-p1': '/illustrations/piggy-ch1-p1.webp',
  'piggy-ch1-p2': '/illustrations/piggy-ch1-p2.webp',
  'piggy-ch1-p3': '/illustrations/piggy-ch1-p3.webp',
  'piggy-ch1-p4': '/illustrations/piggy-ch1-p4.webp',
  'piggy-ch2-cover': '/illustrations/piggy-ch2-cover.webp',
  'piggy-ch2-fruit-p1': '/illustrations/piggy-ch2-fruit-p1.webp',
  'piggy-ch2-p1': '/illustrations/piggy-ch2-p1.webp',
  'piggy-ch2-p2': '/illustrations/piggy-ch2-p2.webp',
  'piggy-ch2-p3': '/illustrations/piggy-ch2-p3.webp',
  'piggy-ch2-shadow-p1': '/illustrations/piggy-ch2-shadow-p1.webp',
  'piggy-ch3-cover': '/illustrations/piggy-ch3-cover.webp',
  'piggy-ch3-p1': '/illustrations/piggy-ch3-p1.webp',
  'piggy-ch3-p2': '/illustrations/piggy-ch3-p2.webp',
  'piggy-ch3-p3': '/illustrations/piggy-ch3-p3.webp',
  'piggy-ch3-p4': '/illustrations/piggy-ch3-p4.webp',
  'piggy-ch3-p5': '/illustrations/piggy-ch3-p5.webp',
  'piggy-ch3-p6': '/illustrations/piggy-ch3-p6.webp',
  'piggy-ch4-cover': '/illustrations/piggy-ch4-cover.webp',
  'piggy-ch4-p1': '/illustrations/piggy-ch4-p1.webp',
  'piggy-ch4-p2': '/illustrations/piggy-ch4-p2.webp',
  'piggy-ch4-p3': '/illustrations/piggy-ch4-p3.webp',
  'piggy-ch4-p4': '/illustrations/piggy-ch4-p4.webp',
  'piggy-ch4-p5': '/illustrations/piggy-ch4-p5.webp',
  'piggy-ch4-p6': '/illustrations/piggy-ch4-p6.webp',
}

export function SceneArt({ name, title }: ArtProps) {
  const imageSrc = ART_FILES[name]
  if (!imageSrc) {
    // No flat placeholder fallback: render nothing rather than an SVG stand-in.
    return null
  }
  return (
    <figure className="scene-art-figure">
      <img
        className="scene-art scene-art-img"
        src={imageSrc}
        alt={title}
        width={960}
        height={540}
        loading="eager"
        decoding="async"
      />
    </figure>
  )
}

export function ProfileMark({ profile }: { profile: ProfileId }) {
  const cover = chaptersByProfile[profile]?.[0]?.coverArt ?? ''
  const src = ART_FILES[cover] ?? ''
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      className="profile-mark profile-mark-img"
      width={88}
      height={88}
    />
  )
}
