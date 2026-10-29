# UPK-247 — PRs: a reload never leaves a red line on a row, and a card refusal clears once the card is drawn

ID: UPK-247
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-355 (report 210). After Brian reloaded the devbox PRs station, eight rows showed "Could not draw the worker card of sess-…: The station "prs" was reloaded; this handle belongs to a retired activation." and kept it. `roster()` in `stations/prs/io.ts` took its handle from `current()` before awaiting `delegation.reconcile` and the database-writes list, so a reload during those awaits left every draw on the retired activation. `drawUnlessGone` reported that as a refusal, and `withRoster` folded the refusal into the PR's `actionError` (`cardRefused ?? memory.actionError`), where a later clean roster never cleared it.

Three more rows showed "#N's fix worker died; its work was let go." from the 23:24Z reboot.

## What

- `lib/session-gone.ts`: a draw that fails because its activation was retired returns `skipped`, recognised by the daemon's stable message (the SDK exposes no class or code for it).
- `stations/prs/io.ts` `roster()`: the handle for drawing is read from `current()` after the awaits.
- `lib/lanes/roster.ts`: a card refusal is the session's `cardRefused`, set from the latest roster and dropped when the roster no longer reports it or the session leaves the board. It is no longer folded into `actionError`.
- `lib/lanes/memory.ts` `cardRefusalOf`; the PRs row shows its `actionError`, else its sessions' card refusal.
- "worker died": the shared lanes store already clears it when the lane starts a new worker for the subject (`started` outcome) and when the subject's stamp (the PR's head) moves (`forgottenAtNewStamps`). The new store tests pin both; no change was needed. The three devbox rows were PRs with no new start and no new head since the reboot.

## Comments

- Landed in the commit carrying this ticket (trailer `R-355 · UPK-247`).
