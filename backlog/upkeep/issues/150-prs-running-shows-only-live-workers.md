# UPK-150 — PRs page: Running shows only PRs a worker is on; queued and stuck PRs get their own groups

ID: UPK-150
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-232 (report 126). The PRs page's Running group held PRs nothing was running on: station trouble (#3964, #3905, #4115), a refused report (#3913), a fix pending behind another's lease (#3995). Brian: "most prs 'running' are not running really". `SITUATIONS` in `examples/stations/brian/stations/prs/view.ts` gave plate and state `working` to Pending, Report refused, Station trouble, Self-review findings with Workers and the Gave up rows, none of which has a live worker turn, and `PLATE` in `view-presentation.ts` had no place for queued or stuck work.

## What

- `PLATE` gains `stuck` ("Stuck", after Needs you) and `queued` ("Queued", after Working), both in the sidebar and unfolded; the orders are renumbered.
- Pending, Waiting for memory and Self-review findings with Workers are plate `queued`, state `queued`. The optimistic Pending projection and `asDrawn` in `intents.ts` place a pending row the same way, so a press no longer flashes into Working.
- Station trouble and Report refused are plate `stuck`, state `broken`: off Running, and still not under Needs you, since the station asks the worker again and the lead brings it to Brian.
- The Gave up rows that carry a press (Retry verdict, Retry follow-ups, Fix, Review) are plate `needsYou`, state `needs`: Brian's press unsticks them.
- Working keeps Self-review, Fixing, Reviewing, Reviewing again, Judging the ejection, Reading the approvals, Waiting on its sub-Worker, Pushing and Stopping. The lead's plate words come from `PLATES`, so it gains the two plates by itself.

Tests: `view.test.ts`: station trouble and a refused report land in Stuck, a pending press in Queued, a fix given up on in Needs you, a running fixer in Working; an invariant that every `working` row in `SITUATIONS` has a check for a live worker, a stop or a push. Fixtures that asserted the old plates are updated in `page.test.ts`, `presses.test.ts`, `ticks.test.ts`, `intents.test.ts`, `presentation.test.ts`, `sync-behavior.test.ts` and `testing/tend.test.ts`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
