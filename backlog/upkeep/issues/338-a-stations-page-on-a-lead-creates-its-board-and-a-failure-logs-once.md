# UPK-338 — A station's page on a lead creates its board when missing, and a failure logs once instead of on every pass

ID: UPK-338
Status: done
Type: bug
Created: 2026-11-03
Project: upkeep

## Why

R-462 (report 273). On dev-brian, one hour held 309 "the lead's page of unsaved work could not be drawn" and 1,365 "project lead … status page could not be drawn" lines. `createLeadPage` and `createStatusPages` read with `readWholeBoard` naming the board and expected a missing board to read as revision 0. The daemon's `board.read` refuses a named missing board (`apps/daemon/src/sessions/session-boards.ts`, confirmed on a live session), for a session holding other boards and for one holding none. So the read threw, the patch with `create` was never reached, and nothing recorded the failure. Rested work and batches failed the same way, silently, because their callers swallow errors. The suites passed because their fakes answered a missing board with an empty one.

## What

- `lib/lead-page.ts` owns it: `createLeadPages` reads the session's boards without naming one, as the monitor box does, makes a missing board with its name and the page, writes nothing when the page already reads the same, and writes nothing for an empty page on a missing board. `createLeadPage` keeps the one-lead behaviour on top of it. Backlog's `createStatusPages` uses `createLeadPages`, so each project's lead keeps its own page and name.
- A failure logs once per lead, board and reason, and retries on a backoff (a minute, doubling, at most an hour). `lib/backoff.ts` holds the rule, shared with session retirement. The helper takes `now` and `warn`; callers no longer catch.
- A failure on one lead no longer holds back the next lead's page.
- Callers checked on a daemon-shaped board: unsaved work, rested work, batches and Backlog's status pages. The Kept clones plate (`stations/workers/kept-clones.tsx`) is a station region, not a board page, and is unaffected.
- The daemon and the kit are unchanged, so the size is reload.

Tests: `testing/daemon-boards.ts` answers as the daemon does. `lib/lead-page.test.ts` is new. `lib/batch-page.test.ts`, `lib/rested-work.test.ts`, `stations/backlog/project-status.test.ts` and the unsaved-work cases in `stations/workers/tend.station.test.ts` now run on it.

## Comments

Fixed in the commit carrying `R-462 · UPK-338`.

Not changed: `readWholeBoard`'s revision-0 fallback never applies when the board is named, because the daemon refuses first. `readDestination` in the kit and `stations/workers/workflows/workflow-board.ts` also read through it. A removal from a lead that has stopped leading is tried once and logged, not retried, as before.
