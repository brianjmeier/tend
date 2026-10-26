# UPK-113 — Monitor checks can read GitHub again: a refused command fails at once naming what's allowed, and timeoutMs bounds Safety's judgement too

ID: UPK-113
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-176. Since the saved-code sync (SC-10) at 18:16 on 26 Oct, a Workers monitor had no working way to read GitHub:
- `sh -c "gh …"` is refused by the `sh -c*` rule.
- Plain argv `gh pr list -R get-theo-ai/monorepo --limit 1 --json number` was refused at once with "PRs reads only Workers' allowed GitHub commands", without saying which commands those are.
- Other read-only gh shapes, each given timeoutMs 10000, hung until the whole 50-60 s monitor timed out.

sleek-kite's review herald fell back to a 15-minute wake timer that costs a model turn every time.

Cause:
- `monitor-runner.ts` awaited `tend.permissions.judgeCommand` with no deadline and no signal, so a command waiting on Safety's review ignored `api.run`'s `timeoutMs`.
- `lib/github-requests.ts` refused any shape outside Workers' three babysit reads, with a refusal that named none, and the routed wait polled for up to 3 minutes whatever the call's timeoutMs.
- `monitor-guidance.ts` did not tell authors to use argv without a shell, or which GitHub reads they may run.

## What

- **Judgement is bounded.** `admitCommand` races the verdict against the call's `timeoutMs` and signal. With no verdict in time the call fails with "<argv> was not judged within <n> ms."; an allowed command runs with only what is left of its timeoutMs.
- **The GitHub wait is bounded** by the call's `timeoutMs`, falling back to 3 minutes only when none is given.
- **Monitors get the GitHub reads Workers' PR tools use** (`GITHUB_READS` in `lib/github-requests.ts`): `gh pr list` (`--state`, `--head`, `--base`, `--author`, `--label`, `--json`, `--limit` up to 100; no `--search`, and no `:` or `"` in a filter value, so no search qualifier can widen the repository), `gh pr view <n>` and `gh pr checks <n>` (`--json`), each with or without `-R`/`--repo` for the profile's repositories (PRs pins its own repository when none is given), and `gh api [-X GET] repos/<repo>/<path>`. Nothing that writes, no `--jq`, no repeated flags, no `..` in an endpoint.
- **A refusal names what's allowed**: "PRs reads only these GitHub commands: …, where <repo> is …". The Workers side refuses a non-matching shape, any write included, at once, before a request opens.
- **Guidance**: a "Running commands" section says to run commands as argv with no shell (`sh -c` is refused) and lists every read from `GITHUB_READS`.

Tests: `monitor-runner.test.ts` (an unanswered judge fails within timeoutMs 100; a slow verdict leaves the rest of the timeout), `github-requests.test.ts` (the reports' list, view, checks and api GET are answered; `gh pr merge` and `gh api -X POST` are refused at once with the list; the wait ends at the call's timeoutMs), `monitor-guidance.test.ts`.

## Comments

- Landed in the commit that adds this ticket (`fix(workers): …monitors read GitHub again`). Size: reload.
