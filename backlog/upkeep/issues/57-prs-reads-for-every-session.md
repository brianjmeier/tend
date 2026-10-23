# UPK-57 — PRs offers every session complete PR reads: find, view, diff and check logs (slice 1 of the pr-tools replacement)

ID: UPK-57
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

R-115 (report 38): agents read PRs with pr-tools, then fall back to raw `gh`.
190 shortfalls across 103 sessions. Most are reads: no comment text, body,
reviews or timeline; threads with only one of their two ids; CI as one word
with no per-check list or failed logs; output cut without a word (9 of 15
PRs, diff stopped at 60 KB, 10 of 37 threads, merged PRs shown as CLOSED);
and breakage (timeouts, spawn errors, refusing outside a git repo). Brian
approved replacing pr-tools with verbs the PRs station offers every session.
This slice is the reads.

## What

- `stations/prs/reads.ts`: `find`, `view`, `diff` and check logs, through the
  station's GitHub runner (budget, retries, command service), with no cwd.
  `repo` is an optional owner/name among the managed repositories, and
  defaults to the PRs repository. Lists answer `{shown, total, next}` with a
  `more` line when partial; bodies, diffs and logs page and name the next
  page; diff names every file not shown under `remaining`. Errors are plain
  words with the next step: unmanaged repository (names the managed ones),
  unknown PR, bad `include`, unknown check (lists the checks), spent rate
  limit (when to retry), timeout or 5xx (retried, then safe to retry),
  signed-out gh, gh that cannot start.
- `stations/prs/station.ts`: actions `find`, `view`, `diff`, `checkLogs`, all
  `access: "all"`, with catalogue descriptions that carry every input, its
  default, paging and an example call. The check-log read is `checkLogs`
  because `actions.prs.logs` already is the sub-Worker log read fixers use.
- Briefs: the self-review reads the PR's files with
  `actions.prs.diff({ nameOnly: true })`; the follow-ups worker reads
  approvals with `actions.prs.view({ include: ["reviews", "threads"] })`.
  The verdict brief keeps `gh run` for merge-group runs, which are not the
  PR's own checks.
- README section "Reading pull requests from any session".
- Tests: `reads.test.ts` (a–h and every error case, against a fake runner
  behind the real command service and budget), `read-actions-access.test.ts`
  (i), and the brief tests.

## Comments

- Fix commit: see `feat(prs): every session reads pull requests through the PRs station` on tend main.
- Writes (edit body/title/base, merge, close, dismiss) are slice 2.
