// Which face this build shows.
// family-home (default): the private family bookshelf at /, hidden from search engines.
// public-showcase: the public landing page at /, with the demo bookshelf at /demo.
// Set VITE_SITE_MODE=public-showcase only when building the public site.
export const SITE_MODE: 'family-home' | 'public-showcase' =
  import.meta.env.VITE_SITE_MODE === 'public-showcase' ? 'public-showcase' : 'family-home'

export const IS_SHOWCASE = SITE_MODE === 'public-showcase'

/** Where the bookshelf lives in this build. */
export const SHELF_PATH = IS_SHOWCASE ? '/demo' : '/'
