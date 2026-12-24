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
