# UPK-168 — The PRs loop skips a worker whose session vanished mid-tick instead of failing whole

ID: UPK-168
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-255 (report 144). On the devbox, the PRs loop and `actions.prs.refresh` failed whole at 19:19, 19:40 and 20:02 with 'The session "…" does not exist.' `roster()` in `prs/io.ts` drew a card for every worker listed in the tick's `ctx.sessions` snapshot. A session retired or archived after the snapshot made `tend.sessions.draw` throw, and the throw escaped `roster()` and ended the tick (through `retireFinishedFixers`) and the refresh. The daemon's refusal is an uncoded `speakably`, so `isSessionNotFound` can't recognise it.

## What

- `lib/session-gone.ts` gains `drawUnlessGone`: it draws a card, and if the draw throws, asks the daemon afresh whether the session is gone (`answeredGone`, a `sessions.await … until: "gone"` read, not the snapshot). Gone: skipped silently. Still there: it answers the refusal as `Could not draw the worker card of <session>: <why>`.
- `prs/io.ts` `roster()` draws each worker's card through it, carries on with the next worker, and puts a refusal on that worker's roster entry as `cardRefused`. Nothing else in `roster()` changes.
- `lib/lanes/roster.ts` `withRoster` turns a live session's `cardRefused` into its subject's `actionError` (the PR's error line) without keeping it on the session; `lanes/store.ts` counts an `actionError` change as a roster change.
- No other draw shares the snapshot: the Workers station's chip draw is already `quietly`, and its arrival and the launch draws act on a session just handed to them.

Tests: `prs/io.test.ts` (a vanished worker is skipped and the next is drawn; a still-listed refused worker carries the refusal and the next is drawn), `lib/lanes/roster.test.ts` (a refusal becomes the subject's action error; no refusal leaves it), `prs/ticks.test.ts` (a tick puts the refusal on that worker's PR only). The refresh path reads the same `roster()`.

Follow-up (install): code the daemon's `sessions.draw` refusal as SessionNotFound, then switch the fresh read to `isSessionNotFound`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
