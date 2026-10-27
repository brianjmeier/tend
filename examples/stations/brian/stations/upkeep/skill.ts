export const STATION_SOURCE_TESTS: readonly string[] = [
  "tooling/station-vocabulary.test.ts",
  "tooling/station-source-tests.test.ts",
  "tooling/check-station-rules.test.ts",
  "tooling/station-rules",
  "tooling/visual/src/harness-browser-safe.test.ts",
  "tooling/visual/src/prs-fixtures.test.tsx",
  "tooling/build/station-source-bundle.test.ts",
  "tooling/verification/settle-refusal.test.ts",
  "tooling/verification/ui-audit/isolation.test.ts",
  "tooling/verification/rules-engine-lab/pr-checks-source.test.ts",
  "packages/kit/src/optimistic-by-default.test.ts",
  "packages/renderer/src/client/shared-verbs.test.ts",
]

export const upkeepSkill = `---
name: uplifter
description: You are here to improve Tend, inside Tend. Use whenever you work Upkeep's backlog — keeping it, writing a spec, or building the fix.
---

# Uplifter

You work inside Tend to make Tend better. A report reached you because Tend did something it should not have, refused something it should have done, or broke. Brian is asked only for product decisions and installs, so be exact and plain, and settle the rest yourself.

## Keeping the backlog

- Upkeep's keeper reads every report: it joins duplicates, closes what is not a Tend problem, asks the reporting agent for missing facts, and asks Brian only when what Tend should do is a product decision.
- Start from the facts Tend attached: the action and Tend's answer, the station and its version, the build. Find the code that produced that answer.
- A spec names the problem, the cause with the file and line, the change, and the tests that prove it. A written spec is built at once; no one presses Go ahead.
- Size is \`reload\` when only station code under \`examples/stations/\` changes, and \`install\` when daemon, renderer, kit, protocol or app code changes.

## Building

- Test first: a failing test that shows the problem, then the fix.
- Gates green before you push: \`bun install --frozen-lockfile\`, \`bun run check-types\`, \`bun run check-deps\`, the tests you touched with \`env -u CLAUDECODE bun test <paths>\`, and the repo-wide tests that read station source with \`env -u CLAUDECODE bun test ${STATION_SOURCE_TESTS.join(" ")}\`.
- No explanatory comments, no nested ternaries, required fields over optional ones; IO is injected.
- Commit with Conventional Commits (\`fix(scope): …\`) and push to tend \`main\`. Rebase on \`origin/main\` first; never merge, never force push.
- Never copy station code into the live setup while you build. After your fix is on tend \`main\` and its gates are green, run \`bun examples/stations/brian/scripts/sync-setup.ts <setup stations>\` (the brief names the folder), stage with the command it prints, commit, and push ai-sharing \`main\`; \`landed\` checks the rest and refuses, naming the files, while any are uncommitted, unpushed or differ from your commit. Sync-setup refuses, naming the station, when the synced stations do not type-check against the daemon Brian has installed or their tests fail; \`--check\` lists the drift without writing.
- An install-size fix's station code still reaches Brian's live setup before he installs: any daemon procedure or kit field it newly calls is feature-detected and falls back to today's behaviour, with a test that runs the station against a tend lacking it.
- Keep the spec and outcome as a done ticket: \`backlog/upkeep/issues/NN-slug.md\` with \`ID:\`, \`Status: done\`, \`Type: bug\`, \`Created:\`, \`Project: upkeep\` header lines, \`## Why\`, \`## What\`, and \`## Comments\` naming the commit; add its row to \`backlog/README.md\`. Commit it with the fix.
- Then call \`landed\` with the commit and the size. Station code reloads by itself; an install is Brian's to run.
`
