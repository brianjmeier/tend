# UPK-127 — checkLogs reads the end of a CI log over 8 MiB instead of failing

ID: UPK-127
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-197 (report 95). When a CI job wrote a large log (call-ci / integration-tests on #3981, unit-tests on #3889), `actions.prs.checkLogs` threw "gh produced too much output" and returned nothing, so the PRs station and Workers could not see a failure that sat near the end of the log. The shared command runner (`lib/managed-command.ts`) drained each stream up to 8 MiB keeping the head, then threw on overflow; the useful part of a CI log is its tail.

## What

- A command runner caller can pass `keepTail: true`: each stream keeps a rolling last 8 MiB instead of failing, and the result carries `cut: true` when anything was dropped. Every other caller still throws "produced too much output". In-flight GitHub reads are shared only between calls asking for the same `keepTail`.
- `checkLogs` reads the job log with `keepTail`. On a cut log it drops the partial first line, runs its last-error and paging logic over the kept tail, and answers `cut`: the log was too large to fetch whole, only its end was read, and the check's URL holds the full log. The action's description says so.
- Tests: `lib/managed-command.test.ts` (a child writing past the limit throws by default; with `keepTail` it returns the last 8 MiB marked as cut) and `stations/prs/reads.test.ts` (a log too large to fetch answers its last error line from the tail and the cut note with the URL).

## Comments

- Landed in the commit "fix(prs): checkLogs reads the end of a CI log over 8 MiB instead of failing". Size: reload.
