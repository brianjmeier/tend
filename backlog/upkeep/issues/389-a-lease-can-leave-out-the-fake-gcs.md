# UPK-389 — A Worker can lease a database without the fake GCS, for runs that must reach real sandbox GCS

ID: UPK-389
Status: done
Type: bug
Created: 2026-11-09
Project: upkeep

## Why

R-528 (report 238). Since R-516 an auth or full Pantry lease also starts a fake GCS and writes `STORAGE_EMULATOR_HOST` into the checkout's root `.env`, which Bun loads into every process in the checkout. A Worker ran the monorepo's locked LLM replay, which seeds its fixtures to the real sandbox bucket; pred-eng read the empty fake bucket instead and failed with "External GCS document was not found". The `database` action (`stations/workers/database.ts`) had no way to leave storage out, and neither its ready answer nor `pantry-guidance.ts` said that the `.env` sends every GCS client to the emulator.

## What

- Workers' `database` action takes `storage: "lease" | "none"`, default `lease` (today's behaviour). With `none` the lease ask carries no storage companion, so Pantry starts no fake GCS and the env file names no `STORAGE_EMULATOR_HOST`. A shared checkout whose `.env` names a fake GCS is not shared with a `none` asker.
- Pantry: a lease asked without storage never lands on a shared database that runs one (`admitsStorage` in `lease-policy.ts`). Asking a held isolated lease again with the other storage choice restarts its database, data kept, with the companion brought up or taken down (`changesStorage`); a companion whose instance no longer names storage is taken down.
- The ready answer names the GCS route: "GCS goes to this lease's fake GCS at <url> (STORAGE_EMULATOR_HOST in <file>); ask with storage: \"none\" for runs that must reach real GCS", or "GCS is not emulated for this lease."
- `pantry-guidance.ts`, the action's description, and the Workers and Pantry READMEs say the same.

Tests: `stations/workers/pantry-lease.test.ts` (storage none writes no key and starts no fake GCS; the default gets both and names its route; asking again with none takes the fake GCS down on the same instance), `stations/pantry/pool.test.ts` (in-place switch both ways; a shared none ask avoids a storage-running database).

## Comments

- Landed in the commit that carries this ticket (trailer `R-528 · UPK-389`).
