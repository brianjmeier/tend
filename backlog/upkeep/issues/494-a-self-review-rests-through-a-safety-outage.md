# UPK-494 — A self-review that fails during a Safety outage rests until the checker answers

ID: UPK-494
Status: done
Type: bug
Created: 2026-11-19
Project: upkeep

## Why

R-729 (report 374). The Safety reviewer key went over its $400 budget (422 budget_exceeded), so the checker answered `PERMISSION_CHECKER_UNAVAILABLE`. crisp-gopher's self-review of #4551 at d8fdaf7 filed `failed` at 19:57, 19:58 and 20:00 UTC on 19 Nov. Each time, Fixers sent the same brief straight back out (messages 254–256), at the same head and with Safety still down.

Cause, read from the devbox transcript and Fixers state: (a) and a missing rule.

- `hasMetCheckerOutage` (`lib/worker-diagnostics.ts`) counted only a failed tool output that *starts with* `PERMISSION_CHECKER_UNAVAILABLE`. The worker met the outage inside codemode. That output starts with `Script failed … Script error:\nError: PERMISSION_CHECKER_UNAVAILABLE`, so the outage was missed and `settleChecked` did not park the review on `checker-back`.
- The run was on the `self-review` lane (Brian's own PR), which had no `isNotParked` rule. A park there would have been ignored anyway, and R-724's `decision-saved` park covers only the `review` lane.

## What

- A failed tool output with a line that is exactly `PERMISSION_CHECKER_UNAVAILABLE` or `Error: PERMISSION_CHECKER_UNAVAILABLE` counts as meeting the outage.
- The self-review lane checks `isNotParked("self-review")`. A self-review that fails on a checker outage rests on `checker-back` until the checker answers, the head moves, or the hour-long wall probe runs, as the fix lane already does.

Tests: `lib/worker-diagnostics.test.ts` (a codemode-wrapped outage counts; a mention inside other output does not). `lib/pr-station/ticks.test.ts` ("a self-review that reports failed while the Safety checker is down (R-729)": nobody is briefed while the head stays; one brief once the checker answers; a new head briefs it again). The fake's `metCheckerOutage` now runs the real detector over the checker's output. The self-review read pin is in `pr-station/properties.test.ts`.

Not changed: the parked self-review does not show on the Fixers row (the Lead hears it as station trouble), and a non-outage failed self-review still retries as before.

## Comments

- Landed in the commit `fix(fixers): a self-review that fails on a Safety outage rests until the checker answers` (R-729 · UPK-494).
