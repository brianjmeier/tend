# UPK-255 — Lanes: card-refusal and dead-worker errors saved before R-355 clear when the memory is read

ID: UPK-255
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-363 (report 215). After R-355 the PRs page still showed red lines on 20 rows: 17 carried "Could not draw the worker card of sess-…: … retired activation" and 3 carried "#N's fix/review worker died; its work was let go." R-355 changed how new errors are written, not the ones already saved. The card errors name sessions that are gone, so no later draw ever cleared them; the dead-worker errors clear only on the lane's next worker or a head move, and those PRs had neither.

## What

`known` in `lib/lanes/memory.ts` reads a row's `actionError` through `standingActionError`:

- An error starting with `CARD_REFUSAL_PREFIX` (shared with `lib/session-gone.ts`) reads as none: card refusals live only in the roster's `cardRefused`.
- A "worker died; its work was let go" error (written by `workerDiedWords`, shared with `lib/lanes/store.ts`) reads as none when its lane has no live binding (none, or `completed`), no reserved slot and no running worker. R-355's clears stay.
- Every other error is kept.

It runs on decode, so PRs and Workers clear on their next load after reload.

## Comments

- Tests: `lib/lanes/memory.test.ts` (both saved kinds, held lanes keep it, other errors stay) and `stations/prs/ticks.test.ts` (rows rebooted from such memory show no red line).
