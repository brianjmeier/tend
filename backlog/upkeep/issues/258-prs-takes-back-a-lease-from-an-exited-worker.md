# UPK-258 — PRs takes back a lease whose holding Worker has stopped

ID: UPK-258
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-367 (report 218). On dev-brian, #4106 sat at "broken · its lease is with d8e522e5-… · starting a fixer · stalled", held by sess-13560f64-1356, a Workers session that had exited hours before. #4173, #4176, #4177, #4174, #4162 and #4157 were stuck the same way. `leaseSessionsOf` (`stations/prs/lease-io.ts`) counted every unarchived Workers roster entry with a sessionId as alive, and a Worker that has exited stays on the roster. So `reconcileLeases` kept the lease on the "holder stands" row forever, and no fixer started. R-364 fixed the same roster≠running gap for grants.

## What

- `leaseIoOf` takes two new seams: `life(sessionId)`, the session's state on the board (null when it is gone), and `now`. A roster entry stands only while its session is on the board and not `isExited` (`lib/session-life.ts`). A session that has exited keeps standing for `EXITED_GRACE_MS` (30 minutes, now in `lib/session-life.ts` and shared with the Workers database pause grace), counted from when PRs first saw it exited, so a Worker that is restarting or reviving keeps its PR. A session gone from the board stands no longer at once.
- `onBranches` reads the same filter, so a Worker that has exited is not "on its branch".
- PRs binds `life` with `sessions.await`: `gone` means not on the board, `resting` means not alive. A wait that errors leaves the session standing, as before.
- `reconcileLeases` takes `exited`, the roster holders past the grace. When one loses its lease, and it did not hand the PR over or settle its lane, it is told "You no longer hold #N's lease: your session stopped…" under a `lease-moved` request id.
- PRs' own sessions (`own`) are unchanged. Nothing needs migrating: after reload, PRs sees the stuck holders exited and frees their PRs once the grace has passed.

Tests: `stations/prs/leases.test.ts` "a lease whose holding Worker has stopped" covers five cases: an exited holder past the grace loses a non-draft PR to the station and is told; one under the grace keeps it; one idle at its prompt keeps it; one gone from the board stands no longer; a draft's exited holder lets the lease go, and a Worker standing on the branch takes it.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
