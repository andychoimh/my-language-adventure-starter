// Finish the Cloudflare Pages output so a family site works out of the box:
// 1. Put the progress API worker at dist/_worker.js (Pages advanced mode serves /api/* itself).
// 2. Keep the SPA fallback in dist/_redirects so direct reader links such as /<reader> load the book.
// 3. Leave out dist/404.html. When 404.html exists, Pages serves it with HTTP 404 for unknown paths
//    and the SPA fallback never runs, so a direct link to a reader page would show "not found".
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

// Pages runs _worker.js as a module worker, and newer runtimes refuse to start it when it has named
// exports that are not handlers ("Incorrect type for map entry ..."). The tests import those named
// exports from progress-api/_worker.js, so only the deployed copy drops the `export` keyword.
const workerSource = readFileSync('progress-api/_worker.js', 'utf8')
writeFileSync('dist/_worker.js', workerSource.replace(/^export (?!default\b)/gm, ''))
const redirects = '/* /index.html 200\n'
if (!existsSync('dist/_redirects') || readFileSync('dist/_redirects', 'utf8').trim() !== redirects.trim()) {
  writeFileSync('dist/_redirects', redirects)
}
rmSync('dist/404.html', { force: true })
console.log('Pages output ready: dist/_worker.js, dist/_redirects (SPA fallback), no dist/404.html')

// Public showcase builds are meant to be found. Family builds stay hidden from search engines.
if (process.env.VITE_SITE_MODE === 'public-showcase') {
  const workerPath = 'dist/_worker.js'
  let worker = readFileSync(workerPath, 'utf8')
  worker = worker.replace('\n  "X-Robots-Tag": "noindex, nofollow",', '')
  worker = worker.replace('User-agent: *\\nDisallow: /\\n', 'User-agent: *\\nAllow: /\\n')
  // Let the consent-gated GA4 tag load and send hits on the public showcase only.
  // Family-home builds keep the stricter policy, since they never load analytics.
  const cspEdits = [
    ["script-src 'self' https://static.cloudflareinsights.com", "script-src 'self' https://static.cloudflareinsights.com https://www.googletagmanager.com"],
    ["connect-src 'self' https://cloudflareinsights.com https://static.cloudflareinsights.com", "connect-src 'self' https://cloudflareinsights.com https://static.cloudflareinsights.com https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com"],
    ["img-src 'self' data: blob:", "img-src 'self' data: blob: https://www.googletagmanager.com https://*.google-analytics.com"],
  ]
  for (const [from, to] of cspEdits) {
    if (!worker.includes(from)) {
      console.error('prepare-pages: CSP directive not found, cannot allow GA4: ' + from)
      process.exit(1)
    }
    worker = worker.replace(from, to)
  }
  writeFileSync(workerPath, worker)
  for (const name of ['dist/index.html', 'dist/200.html']) {
    if (!existsSync(name)) continue
    let html = readFileSync(name, 'utf8')
    html = html.replace('<html lang="zh-Hans">', '<html lang="en">')
    html = html.replace(/\s*<meta name="robots" content="noindex, nofollow" \/?>/, '')
    html = html.replace('<title>My Language Adventure · Home Edition</title>', '<title>My Language Adventure</title>')
    writeFileSync(name, html)
  }
  console.log('Public showcase: indexing allowed, English landing metadata')
}
