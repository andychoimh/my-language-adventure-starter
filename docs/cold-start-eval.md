# Cold-Start Playbook Eval: My Language Adventure template

Status: staged, not yet run. Run this before any public launch of the template repo.
Rubric source: the QA Lifecycle Playbook cold-start eval checklist (section 3.2).

## Purpose
Prove that a first-time parent can go from this template to a working private family site by following only the public materials, with no help from the author.

## Setup
- **Tester:** a bot or person who did not write the README, `AGENTS.md`, or `/setup` copy.
- **Environment:** a clean machine or container with none of the author's local files, no private denylist file unless the public instructions say how to get one, and fresh test accounts (GitHub, Cloudflare, AI helper) where the path needs them.
- **Materials:** only this repository as a public user would receive it.
- **Rule:** the tester never asks the author. Every moment they would need to is logged as a stall.
- **Target commit:** record the commit SHA of the clean single-commit export being tested.

## Paths to test
Run each path separately, ideally with a different tester.

| Path | Public entry point | Promised end state |
| :--- | :--- | :--- |
| A | README "Path A: let your AI helper do the setup" plus `AGENTS.md` | Chapter 1 written for the family, previewed by the parent, deployed to the family's own Cloudflare Pages |
| B | README "Path B: start from GitHub yourself" plus `AGENTS.md` | Same end state, starting from "Use this template" |
| Local | README "Run it on your own computer" | `npm install`, `npm test`, `npm run build`, `npm run dev` work and the demo readers open |

## Steps log

| # | Path | Instruction step | What the tester did | Result (OK / Stall / Failed) | Time spent | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | | | | | | |

## Rubric

| Area | Question | Pass? | Notes |
| :--- | :--- | :--- | :--- |
| Prerequisites | Are required accounts, tools, and versions listed before step 1? | | |
| Order | Can steps be followed top to bottom without jumping ahead or back? | | |
| Completeness | Is every command, click, and config value given, with no assumed knowledge? | | |
| Accuracy | Do commands and screens match what the tester actually sees? | | |
| Placeholders | Are placeholders such as `your-family-adventure.pages.dev` clearly marked and explained? | | |
| Secrets | Are keys, tokens, and the Parent PIN handled safely, with no real secret in the docs? | | |
| Privacy | Does `npm run check:privacy:history` pass in strict mode on the export? | | |
| Errors | Does the guide say what to do when a step fails? | | |
| Parent preview | Does the promised 60-second parent preview actually exist and work as described? | | |
| Outcome | Does the tester reach a working deployed site? | | |
| Time | Is total time reasonable for a busy parent? | | |

## Known gaps to probe (from the Assumed vs Built Wiring Tracker)
- The README says every chapter waits for a 60-second parent preview. Check whether that preview gate is built or only described.
- Doors 1 and 2 (AI subscription and GitHub template) have no automatic loop for chapters after Chapter 1. Check whether the docs tell parents how later chapters arrive.
- The Parent PIN shown in `/settings` does not change the live `PARENT_PIN` secret. Check whether the docs explain how to change the PIN.

## Stalls and gaps

| # | Path | Step | Problem | Severity (Critical / High / Medium / Low) | Suggested fix |
| :--- | :--- | :--- | :--- | :--- | :--- |
| | | | | | |

## Verdict
- [ ] **PASS**: setup finished with no stalls and no Critical or High gaps.
- [ ] **PASS WITH FIXES**: setup finished, but stalls or Medium gaps need fixing and a re-run.
- [ ] **FAIL**: setup could not be finished without outside help, or a Critical gap exists.

Re-run after fixes: date, tester, verdict.
