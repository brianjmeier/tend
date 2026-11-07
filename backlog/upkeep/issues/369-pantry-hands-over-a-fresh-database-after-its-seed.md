# UPK-369 — Pantry hands a fresh database to the Worker only after its own seed (and retry) has finished

ID: UPK-369
Status: done
Type: bug
Created: 2026-11-06
Project: upkeep

## Why

R-499 (report 216). A Worker that asked `actions.workers.database({fresh: true})` saw its `.env` (main lease) or `.pantry/<name>.env` (named lease) written before Workers' own `db:seed` and its one retry had finished, so it seeded alongside Workers. Two seeds on one database fail with 25P02 in `e2eCommentsWorkspaces`; builders hit it as "the first db:seed fails, the second passes". `configureOne` called `configureClone` before `seedInBackground`, and `namedReady` called `writeLeaseEnv` before `seedNamedInBackground`.

## What

- A fresh lease runs the adapter's seed (with its one retry) against the new database's keys passed as the seed's environment, and only then writes `.env` / `.pantry/<name>.env` and answers Pantry or mails the Worker. Two failures answer failed with the seed's last error and write no env.
- The ready answer and mail end "Seeded with bun run db:seed; do not seed it again."; worker-databases guidance says not to re-run the standard seed on a fresh database.
- Shared (non-fresh) leases are unchanged. `snapshotClone` lost its last caller and is gone.

## Comments

- Landed in the commit carrying `R-499 · UPK-369`. Tests: `database.test.ts` "a fresh main lease writes .env and mails ready only once its seed has finished…", "a fresh named lease writes its env file and mails ready only once its seed has finished", and the reworked fail-once and fresh-configure cases.
