# UPK-403 — Pantry silently takes back a lease when its holder sits idle and its database goes unused for 2 hours (phase 1)

ID: UPK-403
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-544 (report 289). Workers forget to release their database leases, so databases stay held, and running, for idle agents for hours. Pantry renewed a lease for as long as Workers named its holder (`pool.ts` serveRenew), whether or not the holder or its database did anything, and `expired()` released only leases nobody renewed. Pantry never read whether a database was used, and Workers never said whether a holder was idle. Brian chose phase 1: take such leases back silently; the agent notices only when it next needs the database.

## What

- Workers' renew carries `idle`: each working holder at rest (`laneAtRest`), with no background tasks (the session's `backgroundTasks`, feature-detected: when absent, at rest alone decides) and no monitors in Workers' `monitors.json`. Pantry reads a renew without `idle` as none idle.
- Each lease keeps `idleSince` and `lastUsedAt`. Once a minute Pantry reads each leased running database's `pg_stat_database` counters (xact_commit + xact_rollback, numbackends) through the Supabase driver, probing from `template1` so the probe's own connection and transactions are not counted; `lastUsedAt` is set at grant and whenever the counters move or a connection is open. A failed read counts as used.
- A lease whose holder has been idle and whose database unused, both for `reclaimIdleMinutes` (pantry settings, default 120), is released with "its holder sat idle and its database went unused for 2 hours", with no `database-lost` mail. A database left with no lease stops with its data kept a day (an isolated one is no longer dropped with its lease); a shared one another holder still holds stays up.
- The same holder asking for the same lease name and mode within that day gets that database back, started with its data, and Workers rewrites the env file through the usual configure; anyone else, a fresh ask, or after the day, gets an ordinary new lease.
- The Pantry page names, on a taken-back database, whose it was and why; a held lease unused for over 30 minutes reads "unused for 1h20".

Tests: `pantry/pool.test.ts` (fake driver and clock): idle + flat counters for 2h01 releases silently and stops the isolated database with its data; counters moved 10 minutes ago, or a connection open, keeps it; a holder not idle keeps it; the same holder 3 hours later gets the same instance started again, and a new one after the day; another holder gets a new one; on a shared database one idle holder's lease goes while the other keeps it up; `lastUsedAt` moves only with the counters. `workers/database.test.ts`: idle from at rest, background tasks and monitors, and at rest alone without `backgroundTasks`. `pantry/store.test.ts`, `pantry/kinds/supabase.test.ts`, `pantry/tend.view.test.tsx` cover the record, the probe and the page.

## Comments

- Landed in the commit that carries this ticket (trailer `R-544 · UPK-403`).
- Open for phase 2: an auth or full stack's own services (PostgREST, Realtime, Auth) hold connections and run queries on the database, so their counters may keep moving and such leases may never read as unused; only db-only leases are sure to be taken back. Telling client connections from the stack's own would need `pg_stat_activity`, which the spec left out.
