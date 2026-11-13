# UPK-461 — A Workers pass bounds its card redraws and names the steps that took its time

ID: UPK-461
Status: done
Type: bug
Created: 2026-11-13
Project: upkeep

## Why

R-638 (report 330). On the devbox, two Workers passes in a row (13 Nov 19:13:54Z and 19:25:32Z) ran past the 10-minute limit and were stopped with StoppedPassError, while the daemon itself was not blocked. Both stops were inside `wearChips` (`workers/station.ts:427`), which redrew every on-board Worker whose chips changed one at a time, with no limit on each draw. `wornChips` was set before the draw, so a draw that failed or hung was never retried with the same chips. The step runner did not log how long each step took, so it was unproven whether the draws or earlier steps used the 10 minutes.

## What

- `namedSteps` (`lib/pass-step.ts`) takes `{ pass, now, report }` and times each step. A stopped pass logs one line naming the step it was in and every step over 1 s, slowest first: "the Workers pass was stopped after 8m52s in wearing chips; its steps took: wearing chips 7m12s, ticking databases 1m40s." A pass that finishes with a step over 30 s (`SLOW_STEP_MS`) logs "the Workers pass took …; its steps took: …". Workers is the only station on `namedSteps`; the other stations' single-call `passSteps` waits are unchanged.
- `workers/chip-wearing.ts` redraws changed cards 8 at a time (`DRAW_CONCURRENCY`), each bounded by 10 s (`DRAW_LIMIT_MS`, through the injected `io.wait`). Chips count as worn only after a draw succeeds, so a failed or timed-out draw is retried next pass. A timed-out draw is warned about once per session until it draws again. An arriving session is forgotten as before.
- Not yet known whether another step is the real cost: the new timing line answers that on the next slow pass on the devbox. If it names a step other than wearing chips, Upkeep specs that step.

Tests: `workers/chip-wearing.test.ts` (20 Workers with one hung draw finish after the draw limit with the other 19 drawn and the hung one retried; a thrown draw is retried; one warning per hung session; unchanged chips not redrawn; at most 8 at once), `lib/pass-step.test.ts` (stopped and slow-pass timing lines), `workers/tend.station.test.ts` (the stopped-pass line from a real Workers pass).

## Comments

- Landed in the commit that carries this ticket (`R-638 · UPK-461`).
