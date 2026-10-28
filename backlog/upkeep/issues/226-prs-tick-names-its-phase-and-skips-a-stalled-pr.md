# UPK-226 — The PRs tick names its phase and pull request, and skips a PR whose wait never answers

ID: UPK-226
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-330. On the devbox on 2026-10-28, the PRs loop pass hung on "the pull requests tick" until its 10-minute abort. This kept happening after R-312's ledger fix was synced (16:27, 17:25, 17:37, 17:49). Monitors, presses and fixes were held up for tens of minutes. The tick was one opaque step: nothing said which phase or PR it was waiting on, and no single PR's wait had a deadline.

## What

- `lib/tick-watch.ts` times every phase of a pass and every pull request inside one. Each wait gets a deadline through an injected `pause(ms, signal)`. A pass over 30 s, or one with a phase over 10 s, logs its slowest phases and slowest PRs with their times.
- The lanes core (`lib/lanes/store.ts`) runs each pass step as a named phase. Its per-PR work (`guarded`: start, settle, ack, stop, halt, parked checks, orphans, effect checks, ledger; and `routeStuck`'s hand-on to the lead) is bounded per PR. After 45 s that PR is skipped for this pass, with a log line naming the PR and the phase. The PR's lock (`exclusive`) is still held by the stalled work, so the next pass cannot start it a second time.
- A lanes-core phase (the GitHub read, a lane, effect checks) bounded at 3 min ends that pass and tells the PRs lead once, the same way a let-go hung pass does. The next pass runs whole.
- The PRs store's own tick phases (run comments, Backlog and sessions, stamping, settling, filings, handbacks, fixers) are each bounded at 3 min. Past that the pass ends with `PhaseOverran` naming the phase, instead of running to the 10-minute abort.
- The PRs loop's step is named by `standing.where()`, so `PassStopped` reads, for example, "waited on the pull requests tick, in the review lane, on #2".
- A deadline is past only when the injected clock says so: a fake `sleep` that returns at once bounds nothing.
- The PRs `Io` gains a required `pause`. The station binds it to its `sleep` seam. Backlog's lane store runs `UNWATCHED`.

Hot path: profiled a local copy of the devbox's real `prs.json` (3.7 MB, 85 open PRs, 296 memories, 3,306 assignments, 5,819 receipts). The copy was kept outside the repo and deleted afterwards. In the fixture a tick takes 20–560 ms, so the tick's own CPU is not what hangs. The hang is a wait that never answers. A likely one: `leaseGuarded` awaits `tend.sessions.send` to a lease holder. #4107 and #4157 sat in "lease is with …, so Pull Requests asked it" during the window. That wait is now bounded per PR, and the new log names whichever wait stalls.

Tests: `pass-watch.test.ts` (fake GitHub stalls on #2: the pass names #2 while it waits, skips it after its deadline, finishes, and #1's review still starts), `large-state.test.ts` (a synthetic devbox-shaped state over 2 MB: one pass under 10 s, nothing skipped), `lib/tick-watch.test.ts`, `lib/pass-step.test.ts`.

Size: reload.

## Comments

- The devbox's 80–100% daemon CPU is not explained by the PRs tick on this state. The keeper's check (c) after reload, along with the new slow-pass and skip lines, should show whether it comes from elsewhere (for example `actions.prs.refresh` / `actions.prs.wait`, which overlap the main-thread-blocked warnings).
- Landed in the commit that adds this ticket.
