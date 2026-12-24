#!/usr/bin/env node
// cold-start-preflight.mjs: automated preflight before the manual Cold-Start Playbook Eval.
// Checks that the public setup materials exist and that the template passes the strict privacy
// scans. It does not replace the cold run by an independent tester (see docs/cold-start-eval.md).
// Usage: npm run coldstart:preflight
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' | ' + detail : '')) }

for (const f of ['README.md', 'AGENTS.md', 'LICENSE', 'family-config.example.json', '.env.example', 'docs/cold-start-eval.md']) check('present: ' + f, existsSync(join(ROOT, f)))
const readme = existsSync(join(ROOT, 'README.md')) ? readFileSync(join(ROOT, 'README.md'), 'utf8') : ''
for (const h of ['## Before you start', '## Path A: let your AI helper do the setup', '## Path B: start from GitHub yourself', '## Run it on your own computer']) check('README section: ' + h, readme.includes(h))
const agents = existsSync(join(ROOT, 'AGENTS.md')) ? readFileSync(join(ROOT, 'AGENTS.md'), 'utf8') : ''
check('AGENTS.md starts from a clean family copy', /rm -rf \.git && git init/.test(agents))
const docs = [readme, agents, existsSync(join(ROOT, 'docs/cold-start-eval.md')) ? readFileSync(join(ROOT, 'docs/cold-start-eval.md'), 'utf8') : ''].join('\n')
check('public docs contain no em dashes', !/\u2014/.test(docs))

for (const mode of ['--all', '--history']) {
  const r = spawnSync(process.execPath, ['scripts/qa-privacy.mjs', mode], { cwd: ROOT, encoding: 'utf8' })
  check('strict privacy scan ' + mode, r.status === 0, ((r.stdout || '') + (r.stderr || '')).trim().split('\n').pop())
}
const failed = results.filter((r) => !r.ok).length
console.log('\ncold-start preflight: ' + (results.length - failed) + '/' + results.length + ' passed')
console.log('Manual step still required: an independent tester runs docs/cold-start-eval.md cold.')
process.exit(failed ? 1 : 0)
