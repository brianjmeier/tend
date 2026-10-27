# UPK-141 — A tools listing that races its session's move is not logged as a stuck session

ID: UPK-141
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-222 (report 118). Devbox session sess-d11a3b85-d9d9 is a babysitter for PR #4106. Each fix round moves it between PRs and Workers, on its own request: `prs.to-workers` at 03:33:13, `workers.to-prs` at 03:55:25. A tools listing that raced each move was refused once, and the daemon logged that the session "calls with a credential for "workers", but it is registered in "prs" and never moved from "workers"; its Tend tools stay refused until it is restarted". The log watcher filed that as a stuck session twice (R-220/221, R-222/223), and a wrong fix was specced from it.

`declarationFailureLine` (`apps/daemon/src/sessions/session-host.ts`) printed the issuer resolved before the move landed. A session whose move was in flight read as never moved, with a restart instruction. The devbox's live state holds one record for the session: in prs, `movedFrom: ["workers"]`. Nothing was duplicated, and no station re-registers it.

## What

- The failure line is built when it is written, from the session's current record. It names the station that holds the session, and the caller's credential is resolved through `movedFrom` at that time.
- When the caller resolves to the station holding the session, the refusal was a move landing, and the next call declares with the new holder (R-214, R-220). Nothing is logged.
- The "restart it from <station>" line stays for a credential from a station the session has no relation to, logged once.
- The refusal itself, the R-214/R-220 repair, and state decode are unchanged. There is no flip guard.

## Comments

- Tests in `session-host.test.ts`:
  - A tools listing that races the session's own move logs no line.
  - A listing that races a move there and back is refused and logs nothing; before the fix it logged "could not be declared". The next call is granted.
  - The existing "a station mismatch that does not resolve is logged once" test still holds the restart line for an unrelated station.
- Size: install. No station code changed.
- Commit: see `fix(sessions): a tools listing that races its session's move is not logged as a stuck session`.
