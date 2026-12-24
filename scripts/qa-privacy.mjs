#!/usr/bin/env node
// qa-privacy.mjs: privacy gate wrapper (pre-commit hook, release:check, deploy:safe).
// Modes: --staged (pre-commit), --all (working tree), --history (every blob, path, commit message and author).
//
// 1. When the shared scanner from the maintainer QA repo is available ($QA_PLAYBOOK_DIR, ../qa-playbook,
//    or ./.qa-playbook), it is used with the external denylist for this repo's privacyMode
//    (scripts/qa-gate.config.json: "strict" or "hygiene"). If no denylist is found the scan fails closed (exit 2).
// 2. Maintainer strict mode (--strict, or QA_PRIVACY_STRICT=1) requires the shared scanner AND the private
//    denylist. If either is missing, or no explicit private denylist can be loaded, the scan fails closed
//    (exit 2) and never downgrades to the bundled generic patterns.
// 3. Otherwise, when qa-playbook is absent (a standalone public clone, or CI without the private repo),
//    a built-in standalone scanner runs with a generic secrets and personal-data pattern list, so a public
//    clone can commit and run npm run release:check without the private qa-playbook repo.
// Exit codes: 0 clean, 1 privacy hit, 2 usage/config error.
import { spawnSync, execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
for (const a of argv) {
  if (!['--staged', '--all', '--history', '--strict', '--json'].includes(a)) {
    console.error('qa-privacy: unknown option ' + a + '. Privacy scan fails closed.')
    process.exit(2)
  }
}
const strictRequested = argv.includes('--strict') || /^(?:1|true|yes)$/i.test(process.env.QA_PRIVACY_STRICT || '')
const modeArg = argv.find((a) => ['--staged', '--all', '--history'].includes(a))
if (!modeArg) {
  console.error('Usage: node scripts/qa-privacy.mjs (--staged | --all | --history) [--strict] [--json]')
  process.exit(2)
}

let cfg = {}
const cfgPath = join(ROOT, 'scripts', 'qa-gate.config.json')
if (existsSync(cfgPath)) cfg = JSON.parse(readFileSync(cfgPath, 'utf8'))
if (cfg.privacyMode !== undefined && cfg.privacyMode !== 'strict' && cfg.privacyMode !== 'hygiene') {
  console.error('Unknown privacyMode in scripts/qa-gate.config.json: ' + JSON.stringify(cfg.privacyMode) + ' (use "strict" or "hygiene"). Failing closed.')
  process.exit(2)
}
// An explicit strict request always uses the strict private denylist.
const privacyMode = strictRequested || cfg.privacyMode === 'strict' ? 'strict' : 'hygiene'

function findScanner() {
  for (const dir of [process.env.QA_PLAYBOOK_DIR, resolve(ROOT, '..', 'qa-playbook'), join(ROOT, '.qa-playbook')].filter(Boolean)) {
    const p = join(dir, 'scripts', 'check-privacy.mjs')
    if (existsSync(p)) return p
  }
  return null
}

let config = null
if (!process.env.PRIVACY_DENYLIST && !existsSync(join(ROOT, '.privacy-denylist.json'))) {
  const p = join(process.env.QA_PRIVATE_DIR || '/workspace/qa-private', 'privacy-denylist.' + privacyMode + '.json')
  if (existsSync(p)) config = p
}

const scanner = findScanner()
if (strictRequested) {
  const strictFail = (msg) => {
    console.error('STRICT privacy scan cannot run: ' + msg + ' Strict mode never falls back to the bundled generic secrets scan, so it fails closed. '
      + 'Fix: clone the maintainer QA repo next to this repo (or set QA_PLAYBOOK_DIR), and make the private denylist available at '
      + '$QA_PRIVATE_DIR/privacy-denylist.strict.json (default the maintainer private QA folder) or via PRIVACY_DENYLIST.')
    process.exit(2)
  }
  if (!scanner) strictFail('the shared qa-playbook scanner (scripts/check-privacy.mjs) was not found.')
  const hasExplicit = Boolean(config) || Boolean(process.env.PRIVACY_DENYLIST) || existsSync(join(ROOT, '.privacy-denylist.json'))
  if (!hasExplicit) strictFail('the private strict denylist was not found.')
}
if (scanner) {
  const args = [scanner, modeArg, '--repo', ROOT, '--require-config']
  if (config) args.push('--config', config)
  if (argv.includes('--json')) args.push('--json')
  console.log('privacy gate: ' + privacyMode + ' mode' + (strictRequested ? ' (maintainer strict)' : '') + ', scan ' + modeArg.slice(2))
  const res = spawnSync(process.execPath, args, { stdio: 'inherit' })
  process.exit(res.status ?? 2)
}

// qa-playbook is absent and strict mode was not requested: run the bundled generic secrets scan so
// standalone public clones and CI without the private repo can still block committed secrets.
console.warn('qa-playbook not found: running the bundled generic secrets scan for this ' + privacyMode + ' repo (pass --strict to require the private qa-playbook denylist).')

// ---------- standalone generic scanner (strict public template only) ----------
const GENERIC = [
  { label: 'private-key-block', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { label: 'github-token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g },
  { label: 'aws-access-key', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { label: 'api-key-like', re: /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b|\bsk-[A-Za-z0-9_-]{32,}\b|\bxai-[A-Za-z0-9]{32,}\b|\bAIza[0-9A-Za-z_-]{35}\b/g },
  { label: 'slack-token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g },
  { label: 'cloudflare-account-id-in-url', re: /dash\.cloudflare\.com\/[0-9a-f]{32}/gi },
  { label: 'secret-assignment', re: /\b(?:api[_-]?key|secret|password|passwd|token)\b\s*[:=]\s*['"][A-Za-z0-9_\-+/=]{20,}['"]/gi },
  { label: 'email-address', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
]
const EMAIL_ALLOW = /@(?:example\.(?:com|org|net)(?:\.[a-z]{2})?|[A-Za-z0-9.-]*\.example|users\.noreply\.github\.com)$/i
const SKIP_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.pdf', '.zip', '.gz', '.tar', '.woff', '.woff2', '.ttf', '.otf', '.mp3', '.mp4', '.mov', '.webm', '.wasm'])
const ALLOW_PATHS = new Set(['.privacy-denylist.json'])

function git(args, input) {
  return execFileSync('git', args, { cwd: ROOT, input, maxBuffer: 512 * 1024 * 1024, encoding: 'buffer' })
}
function gitText(args) { return git(args).toString('utf8') }
function failClosed(msg) { console.error(msg + ' Privacy scan fails closed.'); process.exit(2) }

const findings = []
let scanned = 0
function skippable(path, buf) {
  const ext = (path.match(/\.[^./]+$/)?.[0] ?? '').toLowerCase()
  if (SKIP_EXT.has(ext) || ALLOW_PATHS.has(path)) return true
  if (buf && buf.subarray(0, 8000).includes(0)) return true
  return false
}
function scanText(location, path, buf) {
  if (skippable(path, buf)) return
  scanned++
  buf.toString('utf8').split(/\r?\n/).forEach((line, n) => {
    for (const t of GENERIC) {
      t.re.lastIndex = 0
      let m
      while ((m = t.re.exec(line)) !== null) {
        if (t.label === 'email-address' && EMAIL_ALLOW.test(m[0].slice(m[0].indexOf('@')))) continue
        // Made-up addresses in unit tests (for example email-validation fixtures) are not personal data.
        if (t.label === 'email-address' && /^scripts\/test-[^/]+\.ts$/.test(path)) continue
        // Obvious test placeholders such as 'unit-test-signing-secret-0000' are not secrets.
        if (t.label === 'secret-assignment' && /(?:test|example|dummy|placeholder|fake|sample)/i.test(m[0])) continue
        findings.push({ location, line: n + 1, term: t.label })
        if (m[0].length === 0) t.re.lastIndex++
      }
    }
  })
}
function walk(rel = '') {
  const out = []
  for (const name of readdirSync(join(ROOT, rel))) {
    if (name === '.git' || name === 'node_modules' || name === 'dist') continue
    const r = rel ? rel + '/' + name : name
    const st = statSync(join(ROOT, r))
    if (st.isDirectory()) out.push(...walk(r))
    else if (st.isFile()) out.push(r)
  }
  return out
}
let inGit = true
try { gitText(['rev-parse', '--git-dir']) } catch { inGit = false }

if (modeArg === '--staged') {
  if (!inGit) failClosed('Not a git repository, cannot scan staged files.')
  let files
  try { files = gitText(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']).split('\0').filter(Boolean) } catch { failClosed('git diff --cached failed.') }
  for (const f of files) {
    let buf
    try { buf = git(['show', ':' + f]) } catch { failClosed('git show failed for staged file ' + f + '.') }
    scanText(f, f, buf)
  }
} else if (modeArg === '--all') {
  let files
  if (inGit) {
    try { files = gitText(['ls-files', '--cached', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean) } catch { failClosed('git ls-files failed.') }
  } else files = walk()
  for (const f of new Set(files)) {
    const abs = join(ROOT, f)
    if (!existsSync(abs) || !statSync(abs).isFile()) continue
    scanText(f, f, readFileSync(abs))
  }
} else {
  if (!inGit) failClosed('Not a git repository, cannot scan history.')
  let commits = []
  try { commits = gitText(['rev-list', '--all', '--reflog']).split('\n').filter(Boolean) } catch { failClosed('git rev-list failed.') }
  let objs
  try { objs = gitText(['cat-file', '--batch-all-objects', '--batch-check=%(objecttype) %(objectname)']).split('\n') } catch { failClosed('git cat-file failed.') }
  const blobPaths = new Map()
  for (const c of commits) {
    let tree
    try { tree = gitText(['ls-tree', '-r', '-z', c]).split('\0').filter(Boolean) } catch { failClosed('git ls-tree failed for ' + c.slice(0, 7) + '.') }
    for (const entry of tree) {
      const m = entry.match(/^\d+ blob ([0-9a-f]+)\t([\s\S]+)$/)
      if (m && !blobPaths.has(m[1])) blobPaths.set(m[1], m[2])
    }
  }
  for (const b of objs.filter((l) => l.startsWith('blob ')).map((l) => l.slice(5).trim())) {
    let buf
    try { buf = git(['cat-file', 'blob', b]) } catch { failClosed('git cat-file blob failed.') }
    const p = blobPaths.get(b) ?? ''
    scanText((p ? p + ' ' : '') + '[blob ' + b.slice(0, 7) + ']', p, buf)
  }
  for (const c of commits) {
    try {
      scanText('commit message ' + c.slice(0, 7), '', git(['log', '-1', '--format=%B', c]))
      scanText('commit author/committer ' + c.slice(0, 7), '', git(['log', '-1', '--format=%an%n%ae%n%cn%n%ce', c]))
      scanText('tree paths ' + c.slice(0, 7), '', git(['ls-tree', '-r', '--name-only', c]))
    } catch { failClosed('git log failed for ' + c.slice(0, 7) + '.') }
  }
}

const ok = findings.length === 0
if (argv.includes('--json')) {
  console.log(JSON.stringify({ ok, mode: modeArg.slice(2), scanner: 'standalone-generic', scanned, findings }, null, 2))
} else {
  for (const f of findings) console.log('HIT ' + f.location + ':' + f.line + '  [' + f.term + ']')
  console.log((ok ? 'PASS' : 'FAIL') + ' privacy ' + modeArg.slice(2) + ' (standalone generic secrets scan, qa-playbook not present): ' + scanned + ' item(s) scanned against ' + GENERIC.length + ' generic pattern(s); ' + findings.length + ' hit(s)')
}
process.exit(ok ? 0 : 1)
