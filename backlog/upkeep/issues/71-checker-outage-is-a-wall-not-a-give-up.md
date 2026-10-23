# UPK-71 — A worker the Safety checker could not judge waits out a wall; the PR is not given up at its head

ID: UPK-71
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

Report R-128 (PRs lead, #3580). The fix lane's worker failed 4 times because the Safety checker was down (every check answered `verdict: "unavailable"`). Each failed report counted toward `failures.fix`, so the station gave up on #3580 at its head and never tried again once the checker recovered; #3977, #4065 and #3892 queued behind it until a press. The checker outage itself (unpriced pi models refused by the R-102 cap) was fixed separately in tend 5d097560.

## What

- `lib/worker-diagnostics.ts` `hasMetCheckerOutage`: the worker's latest turn holds a failed tool answer that starts with the checker's own `PERMISSION_CHECKER_UNAVAILABLE` marker. The worker's prose is not read.
- PRs Io `metCheckerOutage(session)` reads the session's transcript through it.
- `stations/prs/store.ts` `settleChecked`: a `failed` report from a worker that met the outage parks the lane at the same head with `waitsOn: {kind: "checker-back", at: now + 1h}` instead of becoming a counted failure. `failures[lane]` is not raised. Once the clock passes `at`, the lane starts again at the same head, and its brief opens "What changed: the Safety checker's wall has passed." A press starts it sooner.
- The lead is mailed `Station trouble on #N (title, fix lane): waiting for the Safety checker; it retries at HH:MM UTC.` (`lib/lanes/station-trouble.ts` `wallToLead`). The row reads the same.
- `lib/lanes/parking.ts` and `memory.ts` know the `checker-back` wait; the backlog station's conditions answer it too. Workers cannot file it: `readWaitsOn` is unchanged.
- No migration: a give-up already recorded at a head clears with a press.

## Comments

- Tests: `ticks.test.ts` "a fixer that fails because the Safety checker is down waits out the wall…" (4 rounds: never given up, no failure counted, lead mailed, restarted after the wall at the same head). It fails before the fix. The regression test "a failed report decides nothing by itself…" still gives up after 4 ordinary failures. `worker-diagnostics.test.ts` covers the detector: latest turn only, not a refusal, not the worker's words.
- Landed in the commit that adds this ticket.
