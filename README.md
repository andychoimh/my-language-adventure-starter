# My Language Adventure: Template for Families

Welcome! My Language Adventure is a pick-your-own-adventure Chinese storybook, read together at home. Your child is the hero, picks the path at every turning point, and taps any word to see how it sounds and what it means.

This template is the starting point for your own family's private story site. You stay in charge the whole way: every chapter waits for your 60-second preview before it reaches your child's shelf.

It is open and free to use under [CC BY 4.0](LICENSE).

## What is inside

- The storybook app: a family bookshelf, illustrated chapters, tappable word cards, recall games, and offline "shut the screen" moments.
- Parent Quick Setup at `/setup`: a short, friendly flow where you tell us about your reader, your language, and your family's values.
- A parent settings hub at `/settings`: edit preferences, add a sibling, and preview Chapter 1 before it goes on the shelf.
- Two demo readers, Lammy (older reader) and Piggy (younger reader), with sample chapters so you can see how everything works. Your family's AI replaces these with Chapter 1 written for your own children.
- `AGENTS.md`: the playbook your AI helper follows.
- `family-config.example.json`: a sample of the family config that Quick Setup creates.

## Before you start

- You are the one using the AI. Children under 13 do not use AI chat tools on their own, so you sit beside your child and drive.
- Keep your family's site private. Use nicknames only, never school names, addresses, or photos of your child.

## Path A: let your AI helper do the setup

Best if you use an AI coding helper such as Cursor, Claude Code, Codex, or Grok Bot.

1. Open the Quick Setup page at `/setup` on the My Language Adventure site, and answer the questions about your reader.
2. On the last step, click **Copy AI Kickoff Prompt**. Your family config is already inside the prompt.
3. Paste the prompt into your AI helper.
4. Your helper will clone this template, detach it from this repository (`rm -rf .git && git init`), and, if you have a GitHub account, help you create a fresh private repo of your own. It never pushes back to this template.
5. Follow along as it writes Chapter 1, runs the checks, and opens the 60-second parent preview for you.
6. When you are happy, it walks you through putting the site on your own free Cloudflare Pages account.

## Path B: start from GitHub yourself

Best if you already have a GitHub account.

1. On this repository's GitHub page, click **Use this template**, then **Create a new repository**.
2. Choose **Private** as the visibility, give it a family name, and create it.
3. Finish Quick Setup at `/setup` and download your family config, or copy it from the prompt. Save it as `family-config.json` at the root of your new repository.
   Then run `npm run track:family-config` and commit `family-config.json`. The template ignores that file so family details never reach the public template, but your private repo needs it committed, or a Cloudflare Pages build connected to GitHub will fall back to the demo config.
4. Open your new repository with your AI helper and say: "Read AGENTS.md and family-config.json, then build Chapter 1 for each reader."
5. Review Chapter 1 in the 60-second parent preview. Approve it, or ask for a revision.
6. Deploy for free on Cloudflare Pages: connect your private repository, set the build command to `npm run build` and the output folder to `dist`, and keep the project private to your family by sharing the link only with people you trust.

Before you go live, set a `PARENT_PIN` secret (4 to 8 digits) on your Cloudflare Pages project, because `/settings` and chapter resets fail closed and refuse every PIN until a PIN is configured.

## Run it on your own computer

```bash
npm install
npm test
npm run build
npm run dev
```

Then open the local address shown in the terminal. Add `/setup` to try Parent Quick Setup.

- `/` is the family bookshelf
- `/lammy` is the older demo reader's story
- `/piggy` is the younger demo reader's story
- `/setup` is Parent Quick Setup
- `/settings` is the parent settings hub

## Polish the story-language wording

Story-language text should read the way a native-speaking parent from your region talks at home, never like a word-for-word translation. Your AI helper runs a second native regional editor pass on every chapter and parent note (see `AGENTS.md`).

You can also run the helper yourself:

```bash
npm run polish -- --prompt src/pages/HomePage.tsx
```

- **No API key needed:** with no key, or with `--prompt`, it prints one ready-to-paste editor prompt with your family's region, language, and age tier. Paste it into your own Claude or ChatGPT chat, then paste the polished text back and review it.
- **Optional automatic mode:** if you have an API key, copy `.env.example` to `.env`, add one of `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`, or `OPENROUTER_API_KEY`, and run `npm run polish -- <file>`. It writes `<file>.polished` for you to review and never overwrites your file. Never commit `.env`.

## Our promise for every story

- The child is the hero and steers every turning point.
- Always kid-safe: no gore, no cruelty, and no open AI chat with your child.
- Choices have honest, age-safe consequences.
- Companions may kindly disagree. No automatic praise.
- Every chapter ends cleanly, with a spark for the dinner table.
- Nothing reaches your child until you have previewed it.

## Voice

Everything written for families follows [docs/VOICE-AND-TONALITY.md](docs/VOICE-AND-TONALITY.md): warm, personal, and story first.

## License

Copyright (c) 2026 Andy Choi. Licensed under [CC BY 4.0](LICENSE). Share it, adapt it, and please credit Andy Choi. See [NOTICE](NOTICE) for the attribution notice.

## QA gate (QA Lifecycle Playbook)

This repo ships its own standalone QA gate. `npm run release:check` works on a fresh clone with no extra repos or local files, and it runs the privacy scan, lint, tests, the story eval runner, the build, and the end-to-end audit.

Setup on a fresh clone:

```bash
npm install          # also runs npm run hooks:install (pre-commit privacy hook)
npm run hooks:install
```

If you keep your own list of private words or names to block, never commit it. Put it in the `PRIVACY_DENYLIST` environment variable or a gitignored `.privacy-denylist.json` in the repo root, and the privacy gate will use it. The mode is set in `scripts/qa-gate.config.json`.

Commands:

- `npm run check:privacy` scans the working tree. `npm run check:privacy:history` scans every blob in git history.
- `npm run eval:story` runs the Story and Pedagogy Eval on every chapter. Add `-- --chapter <id>` for one new chapter.
- `npm run release:check` is the one release gate: privacy, lint, `npm test`, story eval, build, then `audit:e2e`. Pass a URL to audit it (`npm run release:check -- https://preview-url`); with no URL it audits a local Pages dev server.
- `npm run deploy:safe` deploys to the Cloudflare Pages preview branch `preview-qa`, audits that preview URL, and then stops without touching production (preview-only is the default). Promote the same build to production only with `npm run deploy:safe -- --promote`, and only when the preview shows 0 P0, P1 and P2 findings; `-- --preview-only` is accepted as an explicit alias for the default.
- `npm run audit:e2e -- <url>` is the single browser and security audit. The older scripts `verify-live.mjs`, `security-live.mjs`, `branch-e2e.mjs`, `reader-state-e2e.mjs` and `e2e.mjs` are retired.

Before requesting review or promoting a deploy, log a check-in row in the Notion QA Compliance Log.

Before public launch, run `npm run coldstart:preflight` and the Cold-Start Playbook Eval in [docs/cold-start-eval.md](docs/cold-start-eval.md).
