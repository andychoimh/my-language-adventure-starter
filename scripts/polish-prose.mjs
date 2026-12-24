#!/usr/bin/env node
// npm run polish: native regional prose polish for My Language Adventure.
// Zero extra dependencies: uses only Node built-ins (fetch, fs, path).
//
//   npm run polish -- --prompt src/pages/HomePage.tsx   print a copy-paste editor prompt
//   npm run polish -- src/data/chapters/<reader>-ch1.ts  call a model if an API key is set,
//                                                        otherwise fall back to --prompt mode
//
// API keys are optional. Set one of ANTHROPIC_API_KEY, DEEPSEEK_API_KEY, or
// OPENROUTER_API_KEY in your shell or in a local .env file (never commit .env).

import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()

function loadDotEnv() {
  const file = path.join(root, '.env')
  if (!fs.existsSync(file)) return
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (!m) continue
    let value = m[2].trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1)
    if (value && process.env[m[1]] === undefined) process.env[m[1]] = value
  }
}

function readConfig() {
  for (const name of ['family-config.json', 'family-config.example.json']) {
    const file = path.join(root, name)
    if (fs.existsSync(file)) {
      try {
        return { name, data: JSON.parse(fs.readFileSync(file, 'utf8')) }
      } catch (err) {
        console.error('Could not read ' + name + ': ' + err.message)
      }
    }
  }
  return { name: null, data: {} }
}

// Walk the config and collect every value for the given keys, in order.
function collect(node, keys, out = []) {
  if (Array.isArray(node)) {
    for (const item of node) collect(item, keys, out)
  } else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (keys.includes(k) && (typeof v === 'string' || typeof v === 'number') && String(v).trim()) out.push(String(v).trim())
      else collect(v, keys, out)
    }
  }
  return out
}

function uniq(list) {
  return [...new Set(list)]
}

function familyProfile(cfg) {
  const d = cfg.data
  const regionNames = uniq(collect(d, ['regionName']))
  const regionCodes = uniq(collect(d, ['region']))
  const langs = uniq(collect(d, ['targetLanguage']))
  const langLabels = uniq(collect(d, ['targetLanguageLabel']))
  const tiers = uniq(collect(d, ['ageTier']))
  const texture = uniq(collect(d, ['localTexture']))
  const values = uniq(collect(d, ['familyValues', 'valuesNotes', 'values']))
  return {
    source: cfg.name || 'no config found (using defaults)',
    region: regionNames[0] || regionCodes[0] || 'the family\'s home region',
    targetLanguage: langLabels[0] || langs[0] || 'the story language',
    languageCode: langs[0] || '',
    ageTiers: tiers.length ? tiers.join(', ') : 'not set',
    localTexture: texture[0] || '',
    values: values[0] || '',
  }
}

const REGIONAL_NOTES = [
  {
    match: /singapore|\bSG\b/i,
    lang: /zh|chinese/i,
    note: 'Write everyday Singapore Mandarin, the way a warm Singaporean parent talks to their child at home. Prefer local, natural phrasing (for example 有空的话, 点一下生字, 随口问一句) and avoid Mainland app or web-novel jargon such as 打卡, 掌舵, or 奇妙感觉. Use Simplified characters.',
  },
  {
    match: /malaysia|\bMY\b/i,
    lang: /zh|chinese/i,
    note: 'Write everyday Malaysian Chinese, natural for a Malaysian Chinese-speaking family at home. Avoid Mainland-only app jargon. Use Simplified characters unless the family config says otherwise.',
  },
  {
    match: /hong kong|\bHK\b/i,
    lang: /zh|chinese|yue|cantonese/i,
    note: 'Write the register the family reads at home in Hong Kong. If the story is in Cantonese, keep spoken Cantonese wording; if in written Chinese, use Hong Kong written style and the script the family config names (often Traditional).',
  },
  {
    match: /taiwan|\bTW\b/i,
    lang: /zh|chinese/i,
    note: 'Write natural Taiwan Mandarin with Traditional characters and Taiwan vocabulary (for example 影片, 捷運) unless the family config says otherwise.',
  },
  {
    match: /indonesia|\bID\b/i,
    lang: /id|bahasa|indonesian/i,
    note: 'Write warm, simple Bahasa Indonesia as Indonesian families speak it with their children at home.',
  },
  {
    match: /thailand|\bTH\b/i,
    lang: /th|thai/i,
    note: 'Write warm, simple Thai as Thai families speak it with their children at home, with natural particles and polite tone.',
  },
]

function regionalNote(profile) {
  const hit = REGIONAL_NOTES.find((r) => r.match.test(profile.region) && r.lang.test(profile.targetLanguage + ' ' + profile.languageCode))
  if (hit) return hit.note
  return 'Write the way a warm, native-speaking parent from ' + profile.region + ' would talk to their child in ' + profile.targetLanguage + ', using that region\'s everyday vocabulary, script, and rhythm.'
}

function buildPrompt(profile, filePath, content) {
  const lines = [
    'You are a native children\'s book copy-editor. Polish the file below so it reads as if it was written natively by a warm parent from the family\'s region, never as a translation from English.',
    '',
    'Family settings (from ' + profile.source + '):',
    '- Region: ' + profile.region,
    '- Story language: ' + profile.targetLanguage + (profile.languageCode ? ' (' + profile.languageCode + ')' : ''),
    '- Reader age tier(s): ' + profile.ageTiers,
  ]
  if (profile.localTexture) lines.push('- Local texture the family likes: ' + profile.localTexture)
  if (profile.values) lines.push('- Family values notes: ' + profile.values)
  lines.push(
    '',
    'Regional voice:',
    '- ' + regionalNote(profile),
    '',
    'Editing rules:',
    '1. Remove translationese: literal sentence-by-sentence phrasing, stiff clause order, and words no local parent would say out loud.',
    '2. Keep the meaning, warmth, and intent. Keep it age-appropriate for the reader age tier(s).',
    '3. Keep the code exactly as it is: TypeScript, JSON, and JSX structure, imports, keys, ids, class names, attributes, English text, and comments.',
    '4. Keep every tappable story word, word-card token, pinyin or pronunciation, and lexicon entry working. Do not split, merge, or rename tokens.',
    '5. Keep the story length close to the original, inside the age tier\'s target character count.',
    '6. Keep the child as the hero who steers the story. No automatic praise, and nothing scary or cruel.',
    '7. Do not use em dashes.',
    '',
    'Output: return the full polished file only, with no commentary, ready to replace the original. I will review it before using it.',
    '',
    'File: ' + filePath,
    '----- BEGIN FILE -----',
    content.replace(/\n$/, ''),
    '----- END FILE -----',
  )
  return lines.join('\n')
}

function pickProvider() {
  if (process.env.ANTHROPIC_API_KEY) return 'anthropic'
  if (process.env.DEEPSEEK_API_KEY) return 'deepseek'
  if (process.env.OPENROUTER_API_KEY) return 'openrouter'
  return null
}

async function callModel(provider, prompt) {
  const system = 'You are a careful native children\'s book copy-editor. Return only the polished file contents.'
  let url, headers, body, extract
  if (provider === 'anthropic') {
    url = 'https://api.anthropic.com/v1/messages'
    headers = { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' }
    body = { model: process.env.POLISH_MODEL || 'claude-sonnet-4-5', max_tokens: 16000, system, messages: [{ role: 'user', content: prompt }] }
    extract = (j) => (j.content || []).map((c) => c.text || '').join('')
  } else {
    const isDeepseek = provider === 'deepseek'
    url = isDeepseek ? 'https://api.deepseek.com/chat/completions' : 'https://openrouter.ai/api/v1/chat/completions'
    const key = isDeepseek ? process.env.DEEPSEEK_API_KEY : process.env.OPENROUTER_API_KEY
    headers = { 'content-type': 'application/json', authorization: 'Bearer ' + key }
    body = {
      model: process.env.POLISH_MODEL || (isDeepseek ? 'deepseek-chat' : 'anthropic/claude-sonnet-4.5'),
      messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }],
    }
    extract = (j) => j.choices?.[0]?.message?.content || ''
  }
  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) })
  const text = await res.text()
  if (!res.ok) throw new Error(provider + ' returned HTTP ' + res.status + ': ' + text.slice(0, 300))
  let out = extract(JSON.parse(text)).trim()
  const fence = out.match(/^```[a-zA-Z]*\n([\s\S]*?)\n```$/)
  if (fence) out = fence[1]
  const block = out.match(/----- BEGIN FILE -----\n([\s\S]*?)\n----- END FILE -----/)
  if (block) out = block[1]
  if (!out) throw new Error(provider + ' returned an empty answer')
  return out + '\n'
}

function simpleDiff(before, after) {
  const a = before.split('\n')
  const b = after.split('\n')
  const out = []
  const max = Math.max(a.length, b.length)
  for (let i = 0; i < max; i++) {
    if (a[i] === b[i]) continue
    if (a[i] !== undefined) out.push('- ' + a[i])
    if (b[i] !== undefined) out.push('+ ' + b[i])
  }
  return out
}

function usage() {
  console.log([
    'Usage: npm run polish -- [--prompt] <file>',
    '',
    '  <file>     Chapter, page, or copy file to polish, for example src/pages/HomePage.tsx',
    '  --prompt   Always print a copy-paste editor prompt, even if an API key is set.',
    '',
    'With no API key, prompt mode runs automatically. Nothing is sent anywhere in prompt mode.',
  ].join('\n'))
}

async function main() {
  const args = process.argv.slice(2)
  if (args.includes('--help') || args.includes('-h')) return usage()
  const forcePrompt = args.includes('--prompt')
  const fileArg = args.find((a, i) => !a.startsWith('-') && args[i - 1] !== '--file') || (args.includes('--file') ? args[args.indexOf('--file') + 1] : null)
  if (!fileArg) {
    usage()
    process.exitCode = 1
    return
  }
  const filePath = path.resolve(root, fileArg)
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    console.error('File not found: ' + fileArg)
    process.exitCode = 1
    return
  }
  loadDotEnv()
  const profile = familyProfile(readConfig())
  const content = fs.readFileSync(filePath, 'utf8')
  const prompt = buildPrompt(profile, path.relative(root, filePath) || fileArg, content)
  const provider = forcePrompt ? null : pickProvider()

  const printPrompt = (reason) => {
    console.error(reason)
    console.error('Copy everything between the lines below into Claude, ChatGPT, or your AI helper, then paste the polished file back and review it.\n')
    console.log(prompt)
  }

  if (!provider) {
    printPrompt(forcePrompt ? 'Prompt mode (--prompt).' : 'No API key found (ANTHROPIC_API_KEY, DEEPSEEK_API_KEY, OPENROUTER_API_KEY), so here is a prompt you can paste into your own AI chat.')
    return
  }

  try {
    console.error('Polishing ' + fileArg + ' with ' + provider + ' for ' + profile.region + ' / ' + profile.targetLanguage + '...')
    const polished = await callModel(provider, prompt)
    const outPath = filePath + '.polished'
    fs.writeFileSync(outPath, polished, 'utf8')
    const diff = simpleDiff(content, polished)
    console.log(diff.length ? diff.join('\n') : '(no changes suggested)')
    console.error('\nWrote ' + path.relative(root, outPath) + '. Review it, then replace the original if you are happy. Run npm test and npm run build afterwards.')
  } catch (err) {
    printPrompt('The API call did not work (' + err.message + '). Falling back to prompt mode.')
  }
}

main()
