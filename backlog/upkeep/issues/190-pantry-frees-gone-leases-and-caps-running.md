# UPK-190 — Pantry frees databases leased to gone sessions, caps how many run, and says why a start failed

ID: UPK-190
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-289 (reports 117, 119–122, 124, 125). On the devbox, Workers could not get databases for hours. First, disk was under Pantry's 15 GB floor and each request waited 10 minutes before it was refused. After disk was freed, nine starts failed with only "Stopping containers... Error status 503". Ten `supabase_db` containers were running, and two of them were leased to sessions that were gone.

Workers' `renewAskOf` (`workers/database.ts`) built its renewal from every unarchived roster entry. A holder missing from the board was never paused, and it was sent as live without a name. Pantry therefore kept renewing those leases as "gone · <id>", and neither expiry nor release ever fired. `freeableOf` (`pantry/lease-policy.ts`) freed only stopped databases, so the disk wait could not free the gone leases' running databases either. Nothing capped how many databases ran except the memory floor. A failed `supabase start` was refused with docker's bare message.

## What

- **Workers:** a holder missing from the board that Tend answers is gone (`answeredGone`, cached once true) is left out of the renewal, both live and paused. Pantry releases its lease on the next pass (`isUnknown`), and `endUnrenewed` ends Workers' clone record.
  - Departure from the spec: the spec counted every holder missing from the board as ended. PRs reviewers hold leases but stand outside Workers' board, so that rule would have paused live reviewers. Only sessions Tend confirms gone are dropped.
- **Pantry:** the disk wait can also free a running shared database nobody leases, longest idle first. It does this after stopped databases and before unused schemas.
- **Pantry:** `PoolSettings.maxRunning` (Pantry setting `maxRunning`, default `8`, a whole number of at least 1).
  - `startOf` checks the cap before it asks for memory. A start at the cap waits ("waiting for another database to stop"), and `roomOf` stops the longest-idle shared database for it.
- **Pantry:** a failed start's refusal reads like this example: "The database failed to start (docker: …). Pantry runs 10 databases, 8 leased to A, B; 17.0 GB disk, 19.0 GB memory free." Free memory is the local host's `availableBytes` from `tend.memory.machines()`.

Tests: `workers/database.test.ts` (a holder Tend says is gone is not renewed), `pantry/pool.test.ts` (the running cap; a gone holder's running database freed by the disk wait; refusals naming the pool's state), `pantry/station.test.ts` (reading `maxRunning`).

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
