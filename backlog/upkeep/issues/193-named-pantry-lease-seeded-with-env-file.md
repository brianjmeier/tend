# UPK-193 — A fresh named Pantry lease is seeded like main and answers with its own env file

ID: UPK-193
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-282. warm-gopher asked `actions.workers.database {needs:'auth', lease:'p2', fresh:true}`. The database came up without the repository's standard seed: no seed-data-workspace, and no global processing types (prem-liability, contract-dispute, paraquat). The answer gave only URLs, so SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY were missing, and withCheckpoint and automated-test-users failed. Workers seeded only from `configureOne`, and Pantry asks Workers to configure only the main slot. A named lease never reached the seed, and its answer (`readyLine` with `NAMED_NOTE`) dropped the API keys that `leased.connect` carried.

## What

- When Pantry settles a named lease, Workers writes `adapter.values(connect)` to `.pantry/<lease>.env` in the Worker's checkout. The `.pantry/` directory carries its own `.gitignore` (`*`), because the monorepo's `.gitignore` does not cover `.env.pantry.*`. The answer names the file and how to load it, and `.env` stays on main. This applies both to the in-call answer and to the answer mailed later.
- A fresh named lease raises its needs to the seed's (auth), like main. Workers then runs `adapter.seed` in the checkout in the background, with that lease's env pairs. The asking call answers "seeding", and the Worker is mailed ready once the seed passes. A seed that fails twice gives the lease back, removes its env file, and mails the failure.
- Freshness for a named lease comes from that lease's own ask, never from main's request. Configure (and `isFreshAsk`) stays main-only, because Pantry configures only main.
- Releasing a named lease removes its env file; releasing all removes `.pantry/`.
- The database action's description and the `worker-databases` guidance describe the env file.

Tests: `examples/stations/brian/stations/workers/database.test.ts` ("a named database"): a fresh named lease is seeded against its own connect and mailed ready with its env file; it asks Pantry for auth; a non-fresh named lease is not reseeded while main's standing ask is fresh; a failing seed releases the lease and removes the file; a late answer is mailed with the env file; a release removes the file.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
