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
- Gates green before you push: \`bun install --frozen-lockfile\`, \`bun run check-types\`, \`bun run check-deps\`, and the tests you touched with \`env -u CLAUDECODE bun test <paths>\`.
- No explanatory comments, no nested ternaries, required fields over optional ones; IO is injected.
- Commit with Conventional Commits (\`fix(scope): …\`) and push to tend \`main\`. Rebase on \`origin/main\` first; never merge, never force push.
- When the change touches \`examples/stations/brian/\`, mirror it into the setup's station folders (the brief names them): \`cmp\` each lib file before you copy it, commit and push ai-sharing \`main\`.
- Keep the spec and outcome as a done ticket: \`backlog/upkeep/issues/NN-slug.md\` with \`ID:\`, \`Status: done\`, \`Type: bug\`, \`Created:\`, \`Project: upkeep\` header lines, \`## Why\`, \`## What\`, and \`## Comments\` naming the commit; add its row to \`backlog/README.md\`. Commit it with the fix.
- Then call \`landed\` with the commit and the size. Station code reloads by itself; an install is Brian's to run.
`
