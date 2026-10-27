# UPK-152 — A lane worker whose checkout was freed is replaced, not retried forever

ID: UPK-152
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-236 (report 105). On the devbox, #4048's fix lane failed 5 times and the PRs lead's `actions.prs.fix` press failed the same way: "The working directory …/prs-workers/workspaces/03f2e7a6-…/checkout could not be resolved." The fix lane's kept session `sess-2b4e88ca-f5ca` had sat finished for days, so the clone sweep (7850da85) freed its clone, as intended. The lane store (`examples/stations/brian/lib/lanes/store.ts`) still started the lane by continuing `sessions[lane]` in its recorded checkout, never checked that the checkout still existed, and counted the daemon's refusal as an ordinary start failure to retry.

## What

- The lane IO's `file` gains `exists(path)`. PRs and Backlog bind it through a new required `checkoutExists` station seam, set to `fs.access` in each `tend.station.ts`.
- Before `perform` (a tick's start) or `press` continues a kept, not-running session for a lane, the store checks its checkout. When it is gone, the store forgets that worker: it drops `sessions[lane]`, its binding and held binding, and gives back a reserved assignment as `settleEnded` does. Then a fresh worker starts in a new workspace with the full brief, and the store logs "<lane> for #N: its old worker's checkout was gone, so a new one starts".
- When the daemon refuses a start, a word-bearing press or a relay with "The working directory … could not be resolved", the store treats it the same way and tries once more. It records no failure and no trouble.
- The clone sweep is unchanged.

Tests: `examples/stations/brian/lib/lanes/gone-checkout.test.ts`: a press with the checkout gone starts a new worker with the whole brief; words are not relayed to the dead worker; a refusal after the check starts fresh with no strike, on both a tick and a press with words; a checkout still there continues in place.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
