# UPK-46 — A Safety reviewer whose model errors tells the agent "checker unavailable" right away and is replaced, instead of holding checks for 30 minutes

ID: UPK-46
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

R-99 (report 26): on the devbox the Safety reviewer's model failed every turn
(429 budget exceeded, then 401 unknown key) and its session went to status
`failed`. Safety's `reviewer.ts` ended a held check only on a verdict, the
`REVIEW_GIVE_UP_MS` deadline (30 minutes) or the could-not-prompt grace, and
`standingFor` read only `alive`, so the failed reviewer kept being prompted
and reused. Agents heard "backed up" and, half an hour later, "did not answer
within 1800 seconds".

## What

- `reviewer.ts`: a reviewer is failed when its board glance has status
  `failed`, or its turn ended with its program exiting with a non-zero code.
  `reconcile` finds failed reviewers on Safety's board; it runs on every
  review, on every `gated` call and on the station's 30-second pass.
- A failed reviewer's held checks are rejected at once with "The Safety
  reviewer could not run: <why>", so the gate tells the agent
  `PERMISSION_CHECKER_UNAVAILABLE` with that reason. The reviewer is archived,
  dropped from `assigned` and never found again from a stale board, so the
  next check or `gated` starts a fresh one.
- A reviewer that fails before giving any verdict makes its caller wait before
  the next start: 15 seconds, doubling, at most 4 minutes, on the injected
  clock. Checks during the wait are refused at once with the same reason; a
  verdict clears the wait.
- `REVIEW_GIVE_UP_MS` stays as the backstop for a reviewer that is alive but
  silent. README says a reviewer that cannot run is reported and replaced.

## Comments

- The board glance carries no error text, only the status, so the reason
  names the status ("its last turn ended in an error.") rather than the
  provider's message.
- Model choice and the price cap stay with R-102.
- Landed with the commit "fix(safety): report a Safety reviewer that cannot
  run at once and replace it" (size: reload).
