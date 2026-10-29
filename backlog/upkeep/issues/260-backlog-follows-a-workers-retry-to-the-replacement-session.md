# UPK-260 — Backlog's lane follows a Workers retry to the replacement session

ID: UPK-260
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-368 (report 147). Backlog started a builder for THE-6628, and Workers retried it onto pi/Opus because the claude-code/DeepSeek account was spent. The replacement session (sess-6faf174c-95a8) opened PR #4190, and `actions.backlog.report` refused its done report twice: "No current Backlog assignment belongs to this session." Backlog finds its builder's roster entry by the slot Workers answered the delegate request with (`lib/delegate-requests.ts` `standingOf`). A retry launches a new slot and session that records only `retryOf: <old slot>`, and nothing followed it. So the lane, its binding and its held binding all kept naming the session that had stopped. Under the fallback-model ladder, every substituted Backlog Worker hit this.

## What

- `standingOf` follows `retryOf` from the slot Workers answered to the newest replacement, including a retry of a retry, and stands that entry for the request. The builder session keeps the request id as its handle, so the lanes' existing roster sync (`lib/lanes/roster.ts` `withRoster`, which matches by handle) re-points `memory.sessions[lane]`, the open binding and the held binding to the replacement session. The assignmentId stays the same. Backlog already remembered the slot (the request's settled result), so nothing new is recorded at start.
- After the re-point the replacement's report is admitted. The replaced session owns nothing, so a late report from it is refused, not double-counted. A retry whose `retryOf` names a slot Backlog never started changes nothing.
- `actions.workers.done` timing out after 120s is not this lookup. `lib/worker-retirement.ts` `done` reads the Workers roster and patches one entry, and never reads Backlog's lanes. The likely cause is contention on the Workers roster or its action queue, which was left for its own report.

Tests: `stations/backlog/tend.station.test.ts`, which covers a retried builder's done report completing the assignment with the replaced session refused, a retry of a retry, and a retry of a slot Backlog never started.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
