// qa-local-preview.mjs: start a local Cloudflare Pages dev server (dist + _worker.js + a local D1)
// so audit:e2e can run against a production-like local target when no URL is given.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

async function freePort() {
  return new Promise((res, rej) => {
    const s = createServer()
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)) })
    s.on('error', rej)
  })
}

export async function startLocalPreview(root, log = console.log) {
  if (!existsSync(join(root, 'dist', '_worker.js'))) throw new Error('dist/_worker.js missing. Run npm run build first.')
  const port = await freePort()
  const persist = mkdtempSync(join(tmpdir(), 'qa-local-d1-'))
  const child = spawn('npx', ['wrangler', 'pages', 'dev', 'dist', '--port', String(port), '--ip', '127.0.0.1', '--d1', 'DB', '--persist-to', persist], {
    cwd: root, stdio: ['ignore', 'pipe', 'pipe'], detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
  })
  let out = ''
  child.stdout.on('data', (d) => { out += d })
  child.stderr.on('data', (d) => { out += d })
  const url = 'http://127.0.0.1:' + port
  const deadline = Date.now() + 90000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('wrangler pages dev exited early:\n' + out.slice(-2000))
    try {
      const r = await fetch(url + '/')
      if (r.ok) { log('local preview ready at ' + url); return { url, stop } }
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500))
  }
  stop()
  throw new Error('local preview did not start within 90s:\n' + out.slice(-2000))

  function stop() {
    try { process.kill(-child.pid, 'SIGTERM') } catch { try { child.kill('SIGTERM') } catch { /* gone */ } }
  }
}
