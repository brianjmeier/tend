# UPK-28 — A fresh database's seed runs where the Worker's own shell would, and a failed seed leaves .env on the database the Worker still holds

ID: UPK-28
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

On dev-brian, `actions.workers.database({fresh:true})` failed with `The seed
(bun run db:seed) failed: Executable not found in $PATH: "bun"` (report R-80,
report 63). `seeded` in `stations/workers/database.ts` ran the adapter's seed
argv bare through the daemon's command runner, so it got the daemon's PATH,
while agents start through the dev-shell wrapper in `lib/shell-agent.ts`.
Worse (R-81): `configureOne` wrote the clone's `.env` and clone record before
seeding, and nothing put them back when the seed threw. The refusal said "You
keep the database you hold", but `.env` named the refused lease's ports.

## What

- `lib/shell-agent.ts` exports `inAgentShell(argv, agentShell | null)`: the
  shell-entry script (enter the dev shell where it applies, else
  `$SHELL -lc`) wrapped around an argv. `inShell` launches agents through it;
  `seeded` runs the adapter's seed through it in the clone's cwd.
- The profile carries `execution.agentShell` (the setting the agents use, or
  null); Workers hands it to `createDatabases`.
- `snapshotClone` in `lib/database-writes.ts` keeps the clone's `.env` text
  (or its absence) and its record before a configure; when a fresh seed
  fails, `configureOne` restores both and the refusal still names the seed.

Tests: `stations/workers/database.test.ts` — a fresh main configure runs
`/bin/sh … bun run db:seed` in the clone; a failed fresh seed leaves `.env`
byte-identical (still port 55022) and the record unchanged; with no `.env`
before, it leaves none and no record. `lib/shell-agent.test.ts` — a real
`/bin/sh` run with a PATH lacking a fake tool and a `$SHELL` whose login adds
it resolves the tool.

## Comments

Fixed by the commit containing this ticket, `fix(workers): a fresh database's
seed runs in the Worker's shell and a failed seed keeps the held .env` (station
code; reload).
Mirrored in ai-sharing's `brian-setup/tend/contexts/`: `shell-agent.ts` and
`database-config.ts` copied into every context's `lib/`; `database-writes.ts`,
`workflow-profile.ts` and `shell-agent.test.ts` patched in place (the mirror
carries caveman and lenient record decoding); `workers/` gets `database.ts`,
its tests and the patched `station.ts`; `prs/pantry.test.ts` copied. The
mirror's suites cannot resolve `tend` there, so the patched files were
syntax-checked with `bun build --no-bundle`.

Red: the seed argv was bare `bun run db:seed`; after a failed seed `.env`
named the new lease; `inAgentShell` did not exist. Green: `lib/shell-agent`,
`stations/workers/`, `stations/prs/pantry`, database lib and profile suites
(1502 pass), rules-engine lab (8 pass), `bun install --frozen-lockfile`,
`bun run check-types` and `bun run check-deps`.
