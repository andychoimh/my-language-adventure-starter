#!/usr/bin/env node
// deploy-preview-first.mjs: preview-first Cloudflare Pages deploy (QA Lifecycle Playbook principle 2).
// Usage:
//   npm run deploy:safe                          # preview -> audit, then STOP (production is not touched)
//   npm run deploy:safe -- --promote             # preview -> audit -> promote to production -> read-only smoke check
//   npm run deploy:safe -- --preview-only        # same as the default: stop after the preview audit
//   npm run deploy:safe -- --project <name>      # override target project(s), repeatable
//   npm run deploy:safe -- --skip-gates          # skip lint/tests/story eval (privacy + build still run); recorded in output
//   npm run deploy:safe -- --chapter <id>        # also run the story eval on this generated chapter
//
// Safety rules:
//   - Unknown flags are rejected (exit 2). Promotion needs an explicit --promote.
//   - --promote refuses a dirty git working tree.
//   - Before deploying, Preview and Production D1 bindings are read from the Cloudflare API. If any
//     Preview D1 database id equals a Production D1 id, or the bindings cannot be read, the deploy stops.
//   - The build output is copied to an immutable snapshot folder; preview and production deploy that snapshot.
//   - A preview audit is retried once only for transport errors, 5xx responses, or a missing summary
//     caused by preview warming, never for P0 to P2 findings and never when the audit script crashed.
//     Both attempts are logged.
//   - After promotion, a read-only smoke check runs against the production URL.
// Projects come from scripts/qa-gate.config.json ("pagesProjects"). Exit 0 only on success.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const cfgPath = join(ROOT, 'scripts', 'qa-gate.config.json')
const cfg = existsSync(cfgPath) ? JSON.parse(readFileSync(cfgPath, 'utf8')) : {}
const argv = process.argv.slice(2)
const projects = []
const chapters = []
let promote = false
let previewOnlyFlag = false
let skipGates = false
function usage(msg) {
  console.error('deploy:safe: ' + msg)
  console.error('Usage: npm run deploy:safe -- [--promote | --preview-only] [--project <name>]... [--chapter <id>]... [--skip-gates]')
  process.exit(2)
}
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]
  if (a === '--project') { const v = argv[++i]; if (!v || v.startsWith('--')) usage('missing value for --project'); projects.push(v) }
  else if (a === '--chapter') { const v = argv[++i]; if (!v || v.startsWith('--')) usage('missing value for --chapter'); chapters.push(v) }
  else if (a === '--promote') promote = true
  else if (a === '--preview-only') previewOnlyFlag = true
  else if (a === '--skip-gates') skipGates = true
  else usage('unknown option: ' + a)
}
if (promote && previewOnlyFlag) usage('--promote and --preview-only cannot be combined')
const previewOnly = !promote
const previewBranch = cfg.previewBranch || 'preview-qa'
if (!projects.length) projects.push(...(cfg.pagesProjects || []))
if (!projects.length) {
  console.error('No Cloudflare Pages project configured. Add "pagesProjects" to scripts/qa-gate.config.json or pass --project <name>.')
  process.exit(2)
}

const log = []
let snapshot = null
function step(name, cmd, args, opts = {}) {
  console.log('\n=== ' + name)
  const r = spawnSync(cmd, args, { cwd: opts.cwd || ROOT, encoding: 'utf8', env: { ...process.env, ...(opts.env || {}) }, maxBuffer: 64 * 1024 * 1024 })
  if (!opts.capture) { process.stdout.write(r.stdout || ''); process.stderr.write(r.stderr || '') }
  return r
}
function summary() {
  console.log('\n===== deploy:safe summary =====')
  for (const l of log) console.log(l)
  if (snapshot) console.log('dist snapshot: ' + snapshot)
}
function fail(msg, code = 1) {
  console.error('\nDEPLOY STOPPED: ' + msg)
  summary()
  process.exit(code)
}

// 0. Promotion requires a clean tree.
if (promote) {
  const st = spawnSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' })
  if (st.status !== 0) fail('could not read git status; refusing to promote', 2)
  if (st.stdout.trim()) fail('--promote refuses a dirty git working tree. Commit or stash changes first:\n' + st.stdout.trim(), 2)
  log.push('PASS clean git working tree (--promote)')
}

// 0b. Preview D1 must be separate from Production D1.
async function cfAccountId() {
  if (process.env.CLOUDFLARE_ACCOUNT_ID) return process.env.CLOUDFLARE_ACCOUNT_ID
  const p = join(ROOT, '.progress-api.json')
  if (existsSync(p)) {
    try {
      const j = JSON.parse(readFileSync(p, 'utf8'))
      for (const k of ['accountId', 'account_id', 'cloudflareAccountId']) if (typeof j[k] === 'string' && j[k]) return j[k]
    } catch { /* ignore */ }
  }
  const token = process.env.CLOUDFLARE_API_TOKEN
  if (!token) return null
  try {
    const res = await fetch('https://api.cloudflare.com/client/v4/accounts', { headers: { Authorization: 'Bearer ' + token } })
    const j = await res.json()
    if (Array.isArray(j?.result) && j.result.length === 1) return j.result[0].id
  } catch { /* ignore */ }
  return null
}
async function checkD1Isolation(project) {
  const token = process.env.CLOUDFLARE_API_TOKEN
  const account = await cfAccountId()
  if (!token || !account) return { ok: false, detail: 'Cloudflare API token or account id not available, cannot verify Preview vs Production D1 bindings' }
  let res
  try {
    res = await fetch('https://api.cloudflare.com/client/v4/accounts/' + account + '/pages/projects/' + project, { headers: { Authorization: 'Bearer ' + token } })
  } catch (e) {
    return { ok: false, detail: 'Cloudflare API request failed: ' + String(e.message || e) }
  }
  if (!res.ok) return { ok: false, detail: 'Cloudflare API returned HTTP ' + res.status + ' for ' + project }
  const body = await res.json().catch(() => null)
  const dc = body?.result?.deployment_configs
  if (!dc) return { ok: false, detail: 'Cloudflare API response had no deployment_configs' }
  const ids = (env) => Object.entries(env?.d1_databases || {}).map(([binding, v]) => ({ binding, id: v?.id }))
  const prod = ids(dc.production)
  const prev = ids(dc.preview)
  const prodIds = new Set(prod.map((x) => x.id))
  const shared = prev.filter((x) => prodIds.has(x.id))
  const fmt = (list) => list.map((x) => x.binding + '=' + x.id).join(', ') || 'none'
  if (shared.length) return { ok: false, detail: 'Preview and Production share D1: ' + shared.map((x) => x.binding + '=' + x.id).join(', ') }
  return { ok: true, detail: 'preview [' + fmt(prev) + '] production [' + fmt(prod) + ']' }
}
for (const project of projects) {
  const c = await checkD1Isolation(project)
  log.push((c.ok ? 'PASS ' : 'FAIL ') + 'D1 isolation ' + project + ': ' + c.detail)
  console.log((c.ok ? 'PASS ' : 'FAIL ') + 'D1 isolation ' + project + ': ' + c.detail)
  if (!c.ok) fail('Preview D1 isolation check failed for ' + project + '; nothing was deployed')
}

// 1. Gates
if (step('privacy scan', process.execPath, ['scripts/qa-privacy.mjs', '--all']).status !== 0) fail('privacy scan failed')
log.push('PASS privacy scan')
if (!skipGates) {
  if (step('lint', 'npm', ['run', 'lint']).status !== 0) fail('lint failed')
  log.push('PASS lint')
  if (step('tests', 'npm', ['test']).status !== 0) fail('npm test failed')
  log.push('PASS npm test')
  if (existsSync(join(ROOT, 'scripts', 'eval-story.mjs'))) {
    const a = ['run', 'eval:story']
    if (chapters.length) a.push('--', ...chapters.flatMap((c) => ['--chapter', c]))
    if (step('story eval', 'npm', a).status !== 0) fail('story eval failed')
    log.push('PASS story eval' + (chapters.length ? ' (' + chapters.join(', ') + ')' : ''))
  }
} else {
  log.push('SKIP lint, tests, story eval (--skip-gates)')
}
if (step('build', 'npm', ['run', 'build']).status !== 0) fail('build failed')
log.push('PASS build')

// Immutable snapshot of dist.
snapshot = mkdtempSync(join(tmpdir(), 'mla-dist-snapshot-'))
cpSync(join(ROOT, 'dist'), snapshot, { recursive: true })
log.push('SNAPSHOT dist copied to ' + snapshot)

let commit = ''
try { commit = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim() } catch { /* ignore */ }

function deploy(project, branch) {
  const args = ['wrangler', 'pages', 'deploy', snapshot, '--project-name', project, '--branch', branch, '--commit-dirty=true']
  if (commit) args.push('--commit-hash', commit)
  const r = step('deploy ' + project + ' --branch=' + branch, 'npx', args, { capture: true })
  const out = (r.stdout || '') + (r.stderr || '')
  process.stdout.write(out)
  const urls = [...out.matchAll(/https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.pages\.dev/g)].map((m) => m[0])
  return { ok: r.status === 0, url: urls[0] || null }
}

function auditPreview(url) {
  const env = cfg.auditTemplate ? { AUDIT_TEMPLATE: '1' } : {}
  const r = step('audit:e2e ' + url, process.execPath, ['scripts/audit-e2e.mjs', url], { env, capture: true })
  const out = (r.stdout || '') + (r.stderr || '')
  process.stdout.write(out)
  const m = /Summary: (\d+) passed, P0=(\d+) P1=(\d+) P2=(\d+)/.exec(r.stdout || '')
  const findings = m ? Number(m[2]) + Number(m[3]) + Number(m[4]) : 0
  const clean = r.status === 0 && Boolean(m) && findings === 0
  const transport = /ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|fetch failed|net::ERR|socket hang up|TimeoutError|Navigation timeout/i.test(out)
  const server5xx = /\b50[0234]\b/.test(out) && !m
  // A crashed audit script (spawn failure, signal, syntax error, uncaught exception) is never retried.
  const crashed = Boolean(r.error) || Boolean(r.signal) || /(?:SyntaxError|ReferenceError|ERR_MODULE_NOT_FOUND|Cannot find module|Cannot find package)|\n\s+at .+\(?[^\n]*:\d+:\d+\)?/.test(out)
  // Retry once only for transient transport errors, 5xx responses, or a missing summary that is not a crash
  // (for example a preview deployment that is still warming up). Findings are never retried.
  const retryable = !clean && findings === 0 && !crashed && (!m || transport || server5xx)
  const line = (m ? m[0] : 'no summary (exit ' + r.status + (r.signal ? ', signal ' + r.signal : '') + ')') + (crashed ? ' [audit script crashed]' : '')
  return { clean, findings, retryable, crashed, line }
}

// 2 + 3. Preview deploys and audits. Audit every preview before promoting any project.
const previews = []
for (const project of projects) {
  const d = deploy(project, previewBranch)
  if (!d.ok || !d.url) fail('preview deploy failed for ' + project)
  const alias = 'https://' + previewBranch + '.' + project + '.pages.dev'
  console.log('preview deployment: ' + d.url + ' (branch alias ' + alias + ')')
  log.push('PREVIEW ' + project + ': ' + d.url + ' (alias ' + alias + ')')
  previews.push({ project, url: d.url })
}
// Give the edge time to serve the new preview deployments before the first audit.
await new Promise((r) => setTimeout(r, 25000))
let allGreen = true
for (const p of previews) {
  let a = auditPreview(p.url)
  log.push((a.clean ? 'PASS ' : 'FAIL ') + 'preview audit attempt 1 ' + p.project + ' ' + p.url + ': ' + a.line)
  if (!a.clean && a.retryable) {
    console.log('preview audit attempt 1 hit a transport, 5xx, or missing-summary error; retrying once after 15s')
    await new Promise((r) => setTimeout(r, 15000))
    a = auditPreview(p.url)
    log.push((a.clean ? 'PASS ' : 'FAIL ') + 'preview audit attempt 2 ' + p.project + ' ' + p.url + ': ' + a.line)
  } else if (!a.clean) {
    log.push('NO RETRY preview audit ' + p.project + ': ' + (a.crashed ? 'audit script crashed' : 'findings present') + ' (' + a.line + ')')
  }
  if (!a.clean) allGreen = false
}
if (!allGreen) fail('preview audit failed; production was NOT changed')

// 4. Promote only with explicit --promote.
if (previewOnly) {
  log.push('STOP preview audit green: production not changed (pass --promote to promote)')
  summary()
  process.exit(0)
}
for (const project of projects) {
  const d = deploy(project, 'main')
  if (!d.ok) fail('production deploy failed for ' + project)
  const prodUrl = 'https://' + project + '.pages.dev'
  log.push('PROMOTED ' + project + ' to production: ' + (d.url || '') + ' (' + prodUrl + ')')
  // Production aliases can serve the previous deployment for a short while, so retry the read-only smoke check.
  let smoke
  for (let attempt = 1; attempt <= 6; attempt++) {
    await new Promise((r) => setTimeout(r, attempt === 1 ? 8000 : 10000))
    smoke = await smokeCheck(prodUrl)
    console.log('post-promote smoke attempt ' + attempt + ' ' + project + ': ' + (smoke.ok ? 'PASS ' : 'FAIL ') + smoke.detail)
    if (smoke.ok) break
  }
  log.push((smoke.ok ? 'PASS ' : 'FAIL ') + 'post-promote smoke ' + project + ': ' + smoke.detail)
  if (!smoke.ok) fail('post-promote smoke check failed for ' + project + ' (production was already updated; review immediately)')
}
summary()
console.log('DEPLOY SAFE COMPLETE')

async function smokeCheck(base) {
  const problems = []
  const notes = []
  const get = async (path) => {
    try { return await fetch(base + path, { redirect: 'manual', headers: { 'Cache-Control': 'no-cache' } }) } catch (e) { problems.push(path + ' fetch error ' + String(e.message || e)); return null }
  }
  // The promoted build must be the snapshot that passed the preview audit: compare the live HTML
  // and its hashed JS/CSS assets against the immutable dist snapshot.
  const snapHtml = existsSync(join(snapshot, 'index.html')) ? readFileSync(join(snapshot, 'index.html'), 'utf8') : ''
  const snapAssets = [...new Set([...snapHtml.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((x) => x[1]))]
  const snapTitle = (/<title>([^<]*)<\/title>/.exec(snapHtml) || [])[1] || ''
  if (!snapHtml || !snapAssets.length) problems.push('dist snapshot has no index.html with hashed /assets references to compare against')
  const checkHtml = (path, status, html) => {
    notes.push(path + ' ' + status)
    if (status !== 200) { problems.push(path + ' returned ' + status); return }
    if (!/My Language Adventure/.test(html)) problems.push(path + ' does not mention My Language Adventure')
    const title = (/<title>([^<]*)<\/title>/.exec(html) || [])[1] || ''
    if (snapTitle && title !== snapTitle) problems.push(path + ' title "' + title + '" differs from the snapshot title "' + snapTitle + '"')
    const liveAssets = [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((x) => x[1]))]
    const missing = snapAssets.filter((a) => !liveAssets.includes(a))
    if (missing.length) problems.push(path + ' does not serve the promoted build (missing snapshot assets: ' + missing.join(', ') + ')')
  }
  const home = await get('/')
  if (home) checkHtml('/', home.status, await home.text())
  for (const asset of snapAssets) {
    const res = await get(asset)
    if (!res) continue
    const type = res.headers.get('content-type') || ''
    notes.push(asset + ' ' + res.status)
    const wantType = asset.endsWith('.css') ? /text\/css/ : /javascript/
    if (res.status !== 200 || !wantType.test(type)) { problems.push(asset + ' returned ' + res.status + ' ' + type); continue }
    const live = Buffer.from(await res.arrayBuffer())
    const local = existsSync(join(snapshot, asset.slice(1))) ? readFileSync(join(snapshot, asset.slice(1))) : null
    if (!local || !live.equals(local)) problems.push(asset + ' content differs from the promoted snapshot')
  }
  const catalog = await get('/catalog.json')
  if (catalog) {
    notes.push('/catalog.json ' + catalog.status)
    let j = null
    try { j = await catalog.json() } catch { /* not json */ }
    if (catalog.status !== 200 || !j || !Array.isArray(j.chapters) || j.chapters.length === 0) problems.push('/catalog.json unexpected response ' + catalog.status)
  }
  const region = await get('/api/region')
  if (region) {
    notes.push('/api/region ' + region.status)
    let j = null
    try { j = await region.json() } catch { /* ignore */ }
    if (region.status !== 200 || !j || !['SG', 'HK', 'MY', 'ID', 'TH'].includes(j.region)) problems.push('/api/region unexpected response ' + region.status)
  }
  const link = await get('/api/story-link/smokecheckbogus123')
  if (link) {
    notes.push('/api/story-link/<bogus> ' + link.status)
    let j = null
    try { j = await link.json() } catch { /* ignore */ }
    if (link.status !== 404 || !j || j.ok !== false) problems.push('/api/story-link/<bogus> returned ' + link.status + ' (want 404 with ok:false)')
  }
  const settings = await get('/settings')
  if (settings) checkHtml('/settings', settings.status, await settings.text())
  return { ok: problems.length === 0, detail: (problems.length ? problems.join('; ') + ' | ' : '') + notes.join(', ') }
}
