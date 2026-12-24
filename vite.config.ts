import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Bundle the family's family-config.json (saved from /setup), falling back to the template's
// family-config.example.json, so the reader and Parent Settings start from the parent's choices.
function bundledFamilyConfig(): string {
  for (const name of ['family-config.json', 'family-config.example.json']) {
    const file = resolve(process.cwd(), name)
    if (!existsSync(file)) continue
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'))
      // Never bundle the Parent PIN: it is checked on the server (PARENT_PIN secret) only.
      if (parsed && typeof parsed === 'object' && parsed.parentAccount && typeof parsed.parentAccount === 'object') {
        delete parsed.parentAccount.parentPin
      }
      return JSON.stringify(parsed)
    } catch {
      // ignore an unreadable config and try the fallback
    }
  }
  return 'null'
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
