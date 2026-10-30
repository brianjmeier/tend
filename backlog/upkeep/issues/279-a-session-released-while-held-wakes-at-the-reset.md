# UPK-279 — A session held for its agent's limit wakes when the limit resets, even if its process was released while held

ID: UPK-279
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-393 (report 231). The litellm budget ran out at about 21:48Z and reset at 00:00Z. 19 PRs reviewers and fixers stayed dead after the reset and their PRs read "Working" indefinitely; each one's last transcript item was the 429 budget_exceeded note. `moveOnLimit` (`apps/daemon/src/conversations/conversation-host.ts`) held each session only on its in-memory Running entry (`heldForAgent`). Releasing the idle process dropped that entry, and the hold and its failed prompt with it. `sweepRoutes` woke held sessions only from `running`, and revived released ones only with a `home`, so nothing woke them; the timer was not even armed. Their summary kept `waitingForAgent` for good, and the lanes' `isStalled` (`examples/stations/brian/lib/lanes/memory.ts`) spared any session waiting for its agent, past the 120-min ceiling too, so the PRs station never reaped them.

## What

Daemon:
- The run record keeps the hold as `held: {limit, until, failedPrompt}` (`ConversationHeld` in `state-document.ts`; the prompt in the `HandoffPrompt` shape). `writeSummary` mirrors the live hold onto the record, so it is written when moveOnLimit holds and cleared when wakeHeld wakes; `adopt` restores a recorded hold onto a revived conversation, so a revive by hand keeps the hold too.
- `sweepRoutes` wakes a released session whose recorded hold the ladder no longer holds: it revives it and runs `wakeHeld` on it, which re-sends the failed prompt with delivery start, or hands it off when the ladder says move. `nextRoutingAt` watches released held sessions, and arms for the soonest future `until` as well as the ledger's marks; `armReleasedReturns` at boot sweeps them.
- The summary carries `waitingForAgent` only while a hold stands, live or recorded: shutdown and boot keep it for a recorded hold, and boot drops it from a released session without one.

Lanes and PRs:
- The PRs roster carries the hold's end (`waitingUntil`) and whether the session is alive. `isStalled` spares a waiting session only while it is alive and its until is ahead (or unknown); past it, the 20-min stall and 120-min ceiling apply, so `reapStalled` restarts the work. The station reads only fields today's daemon already gives (`waitingForAgent.until`, `alive`).

Tests: `conversation-host-usage-limit.test.ts` ("released while it is held": revived at the reset with the failed prompt once; the same across a daemon restart; boot drops a stale waiting glance), `lib/lanes/memory.test.ts` (a session waiting for its agent), `prs/io.test.ts`, `prs/ticks.test.ts` (a reviewer reaped once its hold ended an hour ago). The held-and-still-running wake stays covered by the existing "ladder order decides" tests.

Size: install.

## Comments

- Landed in the commit that adds this ticket. A prompt to a held session does not clear its hold (the R-299 test relies on that); only a wake does. The Backlog station fills `waitingForAgent` the same way and still spares its workers indefinitely; it was left out of this spec's scope.
