# UPK-309 — A PR lease Brian reassigns to Pull Requests stays with Pull Requests until its lead or Brian hands it on

ID: UPK-309
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-426 (report 252). R-421 (UPK-302) made a freed lease go to the oldest pending asker, otherwise free. Its builder pointed out that this treats a lease Brian reassigns to Pull Requests as free: the next session that calls `askLease` is granted it on the next pass. Brian answered "Hold it for Pull Requests" (ask:a95be03a).

Cause: `stations/prs/leases.ts` `isFree` counted any station-held lease with no write in flight as free, so `grantAsked` served pending asks from it, and `lib/pr-leases.ts` `HOLDER_ROWS` let a station-held draft go "back in Workers". Nothing recorded that Brian put the lease there on purpose.

## What

- A lease carries `hold: { by: "brian", at } | null`, persisted in the lease book; a book written before reads as unheld.
- `reassignLease` to `prs` (Brian's press, or the PRs lead on his word) sets the hold. A reassign to a session clears it, and so does any change of holder.
- While the hold stands, reconcile keeps the lease with the station (a "held for PRs by Brian" row ahead of the others) and `grantAsked` never grants it.
- `askLease` on a held lease records the ask and answers `waits: "Brian gave #N's lease to Pull Requests; your ask waits for its lead or Brian."`. The PRs lead is mailed once per new ask, the asker's why quoted as data. The lock keeper is not woken.
- The PRs lead's `releaseLease` passes a held lease to the oldest live asker, otherwise frees it (R-421's rule). Its `delegateLease` ends the hold, and the next pass grants the oldest asker.
- Leases that reach the station any other way (release, archive, stop, rest, hand-off) carry no hold and keep R-421's behaviour. The two R-421 tests that reached the station through Brian's reassign now get there by a rest and by a hand-off.
- `leases` shows `held: "held for Pull Requests by Brian since HH:MM"`, or null.
- The lead's brief, the `releaseLease` description and the PRs README say so.

## Comments

- Landed in the commit carrying `Upkeep: R-426 · UPK-309`. Size: reload (station code only).
