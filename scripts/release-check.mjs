#!/usr/bin/env node
// release-check.mjs: the ONE canonical release gate (QA Lifecycle Playbook, Layer 3).
// Usage:
//   npm run release:check                      # audits a local Pages dev server built from this repo
//   npm run release:check -- https://preview   # audits the given URL (use the preview deployment URL)
//   npm run release:check -- --skip-audit      # static checks only
// Chain: privacy scan -> lint -> npm test -> story eval -> build -> audit:e2e.
// Exit 0 only when every step passes AND the audit reports 0 P0, 0 P1 and 0 P2 findings.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startLocalPreview } from './qa-local-preview.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const cfgPath = join(ROOT, 'scripts', 'qa-gate.config.json')
const cfg = existsSync(cfgPath) ? JSON.parse(readFileSync(cfgPath, 'utf8')) : {}
const argv = process.argv.slice(2)
const skipAudit = argv.includes('--skip-audit')
const target = argv.find((a) => /^https?:\/\//.test(a)) || process.env.AUDIT_URL || null

const results = []
function run(name, cmd, args, env = {}) {
  console.log('\n=== ' + name + ': ' + cmd + ' ' + args.join(' '))
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...env } })
  const ok = r.status === 0
  results.push({ name, ok, detail: 'exit ' + r.status })
  return ok
}

let failed = false
failed = !run('privacy', process.execPath, ['scripts/qa-privacy.mjs', '--all']) || failed
failed = !run('lint', 'npm', ['run', 'lint']) || failed
failed = !run('tests', 'npm', ['test']) || failed
if (existsSync(join(ROOT, 'scripts', 'eval-story.mjs'))) failed = !run('story eval', 'npm', ['run', 'eval:story']) || failed
failed = !run('build', 'npm', ['run', 'build']) || failed

let local = null
if (!skipAudit && !failed) {
  let url = target
  if (!url) {
    try { local = await startLocalPreview(ROOT); url = local.url } catch (e) { console.error(String(e.message || e)); results.push({ name: 'local preview', ok: false, detail: 'could not start' }); failed = true }
  }
  if (url) {
    console.log('\n=== audit:e2e against ' + url)
    const env = { ...process.env }
    if (cfg.auditTemplate) env.AUDIT_TEMPLATE = '1'
    const r = spawnSync(process.execPath, ['scripts/audit-e2e.mjs', url], { cwd: ROOT, env, encoding: 'utf8' })
    process.stdout.write(r.stdout || '')
    process.stderr.write(r.stderr || '')
    const m = /Summary: (\d+) passed, P0=(\d+) P1=(\d+) P2=(\d+)/.exec(r.stdout || '')
    const clean = r.status === 0 && m && m[2] === '0' && m[3] === '0' && m[4] === '0'
    results.push({ name: 'audit:e2e ' + url, ok: Boolean(clean), detail: m ? m[0] : 'exit ' + r.status + ', no summary' })
    if (!clean) failed = true
  }
} else if (skipAudit) {
  results.push({ name: 'audit:e2e', ok: true, detail: 'skipped (--skip-audit)' })
} else {
  results.push({ name: 'audit:e2e', ok: false, detail: 'not run because an earlier step failed' })
}
if (local) local.stop()

console.log('\n===== release:check summary =====')
for (const r of results) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + ' (' + r.detail + ')')
console.log(failed ? 'RELEASE CHECK FAILED' : 'RELEASE CHECK PASSED')
process.exit(failed ? 1 : 0)
