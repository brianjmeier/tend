# UPK-523 — Independent writes settle while a slow command is pending

ID: UPK-523
Status: done
Landed: 992aa796d1
Type: bug
Created: 2026-12-13
Project: upkeep
Priority: P0

## Why

Multiple programs on builds through 0.1.63 could read and mail while unrelated writes reached 60 seconds without changing state. The largest cluster was on 9 December between 00:20 and 02:02 UTC.

## How it is proved

Find a shared wait across standing, results, leases and role changes. Exercise concurrent reads and writes with controlled time. Tell apart an unstarted write and a lost answer. Keep existing deadlines.

## Reports

Devbox, 17 filings. Last revision and report key prefix for each group

- 30 `776da0328488`
- 33 `7e0ebf327cb1`
- 34 `192809b82152`
- 35 `c1d96d0e2b94`
- 36 `5e5b3734fee6`
- 37 `466d7def0d5f`
- 38 `146898ba886c`
- 39 `f4234e67a434`
- 40 `feec2ab91fcf`
- 45 `1b7f53631f87`
- 50 `308891b33092`
- 54 `a53fac34c999`
- 58 `0c0cb4d1fab9` × 2
- 60 `675339089836`
- 62 `cc76dfb27ae2`
- 66 `47c268fe7bbd`

## Comments

13 December 2026. A delayed roster commit no longer holds up another Tendy’s result or standing. A write still queued for the same Tendy after 30 seconds is refused before it starts and cannot run later. Tests exercise both cases and keep roster-wide changes ordered. The reports came from before the SQLite change in 03300189d6. No reproduction tied the entire December 9 incident to one cause. Leases use a different writer path. If cross-tool stalls recur, record which calls waited on which writer and reopen this ticket.

Proof in `apps/daemon/src/tendies/index.test.ts`.
