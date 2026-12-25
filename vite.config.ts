import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Bundle the family's family-config.json (saved from /setup), falling back to the template's
// family-config.example.json, so the reader and Parent Settings start from the parent's choices.
// In family-home mode a fallback prints a loud warning, so a deploy can never silently ship the demo.
function bundledFamilyConfig(): string {
  const showcase = process.env.VITE_SITE_MODE === 'public-showcase'
  const real = resolve(process.cwd(), 'family-config.json')
  if (existsSync(real)) {
    try {
      const parsed = JSON.parse(readFileSync(real, 'utf8'))
      if (parsed && typeof parsed === 'object' && parsed.parentAccount && typeof parsed.parentAccount === 'object') {
        delete parsed.parentAccount.parentPin
      }
      console.log('Family config: bundled family-config.json')
      return JSON.stringify(parsed)
    } catch {
      if (!showcase) warnFallback('family-config.json exists but could not be read as JSON')
    }
  } else if (!showcase) {
    warnFallback('family-config.json is missing from this build')
  }
  const example = resolve(process.cwd(), 'family-config.example.json')
  if (existsSync(example)) {
    try {
      const parsed = JSON.parse(readFileSync(example, 'utf8'))
      // Never bundle the Parent PIN: it is checked on the server (PARENT_PIN secret) only.
      if (parsed && typeof parsed === 'object' && parsed.parentAccount && typeof parsed.parentAccount === 'object') {
        delete parsed.parentAccount.parentPin
      }
      return JSON.stringify(parsed)
    } catch {
      // ignore an unreadable example config
    }
  }
  return 'null'
}

// Loud on purpose: a GitHub-connected Cloudflare Pages build only sees files that are committed.
// If family-config.json is gitignored in a private family repo, the build quietly used the demo
// example config and shipped the sample story. This warning makes that visible in the build log.
function warnFallback(reason: string): void {
  const line = '!'.repeat(78)
  console.warn(
    [
      '',
      line,
      'WARNING: ' + reason + '.',
      'This family-home build is falling back to family-config.example.json, the demo config.',
      'If this is a family site, the deployed book will use the demo readers and sample choices,',
      "not this family's own setup.",
      'Fix for a private family repo: remove the "family-config.json" line from .gitignore,',
      'then run: git add -f family-config.json && git commit -m "Track family config" && git push',
      'Or deploy the built dist folder directly with Wrangler from the folder that has family-config.json.',
      'If this is the public starter template itself, this warning is expected.',
      line,
      '',
    ].join('\n'),
  )
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: {
    __MLA_FAMILY_CONFIG__: bundledFamilyConfig(),
  },
  preview: {
    allowedHosts: true,
  },
  server: {
    allowedHosts: true,
  },
})
