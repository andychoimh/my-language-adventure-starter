// Make a PRIVATE family repo track its own family-config.json.
//
// The public starter template ignores family-config.json so a family's details never land in the
// public template or a public fork. A private family repo is different: a GitHub-connected
// Cloudflare Pages build only sees committed files, so if family-config.json stays ignored there,
// the build falls back to family-config.example.json and ships the demo story.
//
// Run this once in the family's own private repo, after saving family-config.json:
//   npm run track:family-config
// It removes the ignore line and stages family-config.json. It never commits or pushes.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

function git(args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  } catch {
    return null
  }
}

const remotes = git(['remote', '-v']) ?? ''
if (/andychoimh\/my-language-adventure-starter/i.test(remotes)) {
  console.error('This folder still points at the public starter template (andychoimh/my-language-adventure-starter).')
  console.error('Never commit family-config.json there. Detach first (rm -rf .git && git init), create the family\'s own private repo, then run this again.')
  process.exit(1)
}

if (!existsSync('family-config.json')) {
  console.error('family-config.json is missing. Finish /setup and save the downloaded file as family-config.json at the repo root first.')
  process.exit(1)
}
try {
  JSON.parse(readFileSync('family-config.json', 'utf8'))
} catch {
  console.error('family-config.json is not valid JSON. Fix it before tracking it.')
  process.exit(1)
}

if (existsSync('.gitignore')) {
  const before = readFileSync('.gitignore', 'utf8')
  const after = before
    .split('\n')
    .filter((line) => !/^\/?family-config\.json\s*$/.test(line.trim()))
    .join('\n')
  if (after !== before) {
    writeFileSync('.gitignore', after.endsWith('\n') ? after : after + '\n')
    console.log('Removed the family-config.json line from .gitignore.')
  } else {
    console.log('.gitignore does not ignore family-config.json.')
  }
}

const added = git(['add', '.gitignore', 'family-config.json'])
if (added === null) {
  console.log('Could not run git add. Run: git add .gitignore family-config.json')
} else {
  console.log('Staged family-config.json and .gitignore. Now commit and push to the private family repo.')
}
console.log('Keep the family repo private: family-config.json holds the family\'s setup choices.')
