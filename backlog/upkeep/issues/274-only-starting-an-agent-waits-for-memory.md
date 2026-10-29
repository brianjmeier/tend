# UPK-274 — Only starting an agent waits for memory: a PRs pass never waits on a queued session, a station write shows as itself, and a Safety judgment starts ahead

ID: UPK-274
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-387 (report 226). The alpha.198 restart on the devbox (21:17:30Z) cancelled PRs' review post for #4198 ("refused: gh was cancelled", retryable). Then 22 sessions queued for memory: 9 PRs Workers including the lead, 12 Safety reviewers, one Backlog spec and one Workers builder. The gate admits about 6 starts a minute, so the review reached GitHub only at 21:22:28Z, once the queue had drained. Brian: "we should not wait on simple things like post on github, only on agents running."

Diagnosis, reproduced in the PRs testing world and `io.test.ts`:

- The re-post is already station-side. `settleReports` (`lib/lanes/store.ts`) peeks the review report and posts again one pass past the trouble's back-off, with no agent started or revived.
- That retry sits in the same sequential pass as every lane. The pass waited on a session that was queued for memory. `withRoster` counts a session waiting for memory as running, so `io.workers.send` / `relay` prompt it. The daemon's `prompt` (`conversation-host.ts`, `withGate`) waits behind the revive that holds the session's gate while it waits for memory (`startWhenMemoryAllows`). So one prompt to a queued fixer, reviewer or lead held the whole PRs pass, #4198's settle included, until memory admitted that start.
- `progress.ts` `isQueuedHere` and the row's "Waiting for memory" counted any session waiting for memory, even one that had already reported, so #4198 read "queued · waiting for memory".
- The daemon's boot sweep already revives only turns the restart cut off (`interruptedTurn`). The bulk of the queue was stations' own starts, and Safety's judgment reviewers waited in the same line as Worker revivals.

## What

- PRs `io.ts`: words for a worker waiting for memory are handed to `tend.manage` and delivered once its start is admitted, the same way they already wait for a clone being prepared. A pass never waits on another session's start.
- `lib/lanes/memory.ts` `isWaitingForMemory` counts only a session whose own work is still pending (not reported). `lib/lanes/station-trouble.ts` `retryingWriteOf` names the station's own settle write it is retrying.
- PRs progress ("Station writing", moving) and the row ("Station writing", working) say "posting the review · retrying: <why>" (other lanes: "settling the <lane> report"), not "queued" or "waiting for memory".
- Memory admission: `StartedBy` gains `"blocking"`, ranked ahead of the person's starts and of automatic ones. `admission.ahead(session)` lifts a start already waiting, or marks that session's next start, once.
- SDK: `tend.memory.ahead({ session })`, trusted station code only, with no wire verb, like `memory.ask`. It refuses a session that is not the station's own.
- Safety (`stations/safety/reviewer.ts`) marks a reviewer started or revived for a judgment as blocking other agents: after its spawn, before its revive. The warm-up reviewer started for a gated caller stays an ordinary start. This is feature-detected (`typeof tend.memory?.ahead === "function"`): on a tend without it, reviewers start as before. A refusal is said once and the reviewer still starts.

Tests:

- `stations/prs/io.test.ts`: words to a worker waiting for memory never hold the pass. This test fails before the fix.
- `stations/prs/ticks.test.ts`: a review post gh cancelled mid-call is posted again from the report while every session waits for memory, with no agent started, spoken to or restored, and the row says "posting the review · retrying: …".
- `stations/prs/view.test.ts`: Working rows allow a station write in flight.
- `apps/daemon/src/machines/memory-admission.test.ts`: a blocking start goes first, a waiting start is lifted, and a mark counts once.
- `apps/daemon/src/conversations/conversation-host.test.ts`: after a restart only the cut-off session waits for memory, and an ended one starts when something is sent to it. This passed before the fix; it pins the daemon's existing behaviour.
- `stations/safety/reviewer.test.ts`: judgments move ahead, a warm-up does not, a tend without `memory.ahead` works as before, and a refusal is said.

## Comments

- Landed in the commit that adds this ticket. Size: install (memory admission, SDK and handle); the station code is feature-detected and reaches the live setup before the install.
