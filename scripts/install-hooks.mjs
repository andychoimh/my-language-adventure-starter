#!/usr/bin/env node
// install-hooks.mjs: install the local pre-commit privacy hook (reproducible on any clone).
// Usage: npm run hooks:install        (strict: exits 2 if the hook cannot be installed safely)
//        node scripts/install-hooks.mjs --prepare   (npm "prepare": warns and exits 0 instead)
// The hook runs scripts/qa-privacy.mjs --staged.
//
// Safety rules:
// - Only install when this folder is the top level of its own git repository
//   (git rev-parse --show-toplevel equals this repo root). A ZIP download without .git, or a copy
//   unpacked inside another repository, never writes hooks anywhere.
// - Only write inside this repository's own .git directory. A custom core.hooksPath (shared or
//   outside hooks) is left alone.
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, readFileSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const MARKER = '# managed-by: mla qa-privacy pre-commit'
const prepare = process.argv.includes('--prepare') || process.env.npm_lifecycle_event === 'prepare'

function stop(msg) {
  if (prepare) {
    console.warn('Skipping pre-commit hook install: ' + msg)
    process.exit(0)
  }
  console.error('Hook install stopped: ' + msg)
  process.exit(2)
}
function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
}
const real = (p) => { try { return realpathSync(p) } catch { return resolve(p) } }

let top
try { top = git(['rev-parse', '--show-toplevel']) } catch { stop('this folder is not a git checkout (for example a ZIP download). Run "git init" and then "npm run hooks:install" to enable the privacy hook.') }
if (real(top) !== real(ROOT)) stop('this folder sits inside another git repository (' + top + '), so no hook was written there.')

let hooksPath = ''
try { hooksPath = git(['config', '--get', 'core.hooksPath']) } catch { hooksPath = '' }
const hp = git(['rev-parse', '--git-path', 'hooks'])
const hooksDir = isAbsolute(hp) ? hp : resolve(ROOT, hp)
let gitDir = git(['rev-parse', '--git-common-dir'])
gitDir = isAbsolute(gitDir) ? gitDir : resolve(ROOT, gitDir)
const inside = (child, parent) => {
  const rel = relative(real(parent), real(existsSync(child) ? child : dirname(child)))
  return rel === '' || (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel))
}
if (hooksPath && !inside(hooksDir, gitDir)) stop('core.hooksPath points outside this repository (' + hooksPath + '), so it was left unchanged.')
if (!inside(hooksDir, gitDir)) stop('the hooks directory ' + hooksDir + ' is outside this repository\'s .git directory.')

mkdirSync(hooksDir, { recursive: true })
const hookPath = join(hooksDir, 'pre-commit')
if (existsSync(hookPath)) {
  const cur = readFileSync(hookPath, 'utf8')
  if (!cur.includes(MARKER) && !process.argv.includes('--force')) {
    stop(hookPath + ' exists and is not managed by this installer. Re-run "npm run hooks:install -- --force" to replace it.')
  }
}
writeFileSync(hookPath, '#!/bin/sh\n' + MARKER + '\n# Blocks commits whose staged files fail the privacy scan.\ncd "$(git rev-parse --show-toplevel)" || exit 2\nexec node scripts/qa-privacy.mjs --staged\n')
chmodSync(hookPath, 0o755)
console.log('Installed pre-commit hook: ' + hookPath)
