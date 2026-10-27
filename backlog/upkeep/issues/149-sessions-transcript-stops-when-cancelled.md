# UPK-149 — sessions.transcript stops when its call is cancelled

ID: UPK-149
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-234 (report 128). When the Mac daemon exited for the alpha.167 install switch, the `sessions.transcript` calls it was serving (one reading a devbox conversation) did not end when cancelled. The daemon waited 1 s, logged `a call ignored the stop and was let go: ForeignWorkUnjoinedError: The sessions.transcript call did not end within 1000 ms of its cancellation` at error level, and exited, feeding the log watcher another report. `procedures.ts` called both transcript paths without `execution.signal`, and the session host's `conversationTranscript` took no signal: a call queued for a read slot waited on a promise that never rejected, and the resting read and sent-turn read ran to completion.

## What

- `sessions.transcript` passes `execution?.signal` to the agent (peers) and person paths, as `sessions.await` does.
- The session host's transcript read takes the signal: an already-aborted call takes no slot; a call aborted while queued leaves the queue and rejects with the abort reason, without leaking a slot or waking a later waiter twice; the resting read is raced against the abort and its late answer ignored, so the slot frees at once and the next queued read starts. The signal reaches `readRestingTranscript`, whose `readRestingTail` already checks it between reads.
- The shutdown bound and the let-go reporting are unchanged.
- Tests: `session-transcript-pages.test.ts` (abort mid-read, abort while queued, already aborted) and `daemon-server.test.ts` (a shutdown during a held resting read reports nothing let go).

## Comments

Fixed in the commit that adds this ticket.
