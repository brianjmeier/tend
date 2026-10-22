# UPK-15 — A session may hold up to 3 named database leases, and fresh: true gives a clean seeded database

ID: UPK-15
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

A session got one lease per mode, so a second parallel database needed a
sub-Worker whose only job was to hold it (R-24, report 19 on dev-brian). A
shared lease is whatever the shared database holds, including another
branch's migrations (R-49), and no ask promised a clean seeded baseline (R-69,
seed half). `leaseRequestId(mode, sessionId)` keyed the ask, Pantry's
`isHeldBy` keyed a lease by holder and mode and `progress` released the other
lease on answer, every lease configured the clone's one `.env`, nothing forced
a new instance, and the shared ready text did not say it carried earlier work.
Goldens apply migrations and `[db.seed] sql_paths`, never the monorepo's
`db:seed`.

Brian ruled 2026-10-22: up to N named leases per session; `fresh: true`
always starts from the golden with the repository's standard seed, declared by
the repository's database adapter, never by Pantry; shared stays and says
plainly what it is.

## What

- Protocol (`lib/pantry-protocol.ts`): `LeaseAsk` gains `slot` (default
  `main`, `^[a-z0-9-]{1,24}$`) and `fresh` (default false);
  `leaseRequestId(mode, sessionId, slot)` keeps today's id for main and
  appends `-<slot>` otherwise; `Leased.configured` is `Configured | null`;
  a release may name `{ holder, slot }`.
- Pantry: a `Lease` carries its slot (records written before read as main);
  `isHeldBy` compares session, slot and mode; `requestState` and placement
  skip reuse when fresh; a 4th distinct slot is refused naming the three held;
  a non-main slot settles `configured: null` with no configure request.
- Workers: the database action takes `lease` and `fresh`. Only main writes the
  clone's `.env`; another slot is always isolated, never moves the Worker to a
  clone of its own, and answers URLs only. `fresh` forces isolated. The
  pending check is per slot. `releaseDatabase { lease }` gives back one; none
  gives back all, and only main puts `.env` back.
- Seed: `DatabaseAdapter.seed = { command, needs }`; the monorepo's is
  `bun run db:seed` with needs `auth` (it creates Supabase auth users). A
  fresh main ask raises its needs to the seed's; `configureOne` runs the seed
  in the clone through the injected runner after writing `.env` and before
  answering Pantry, so the lease is answered only once seeded. A failed seed
  is the configure's refusal.
- Text: the shared answer now says it is every Worker's on this schema and
  keeps earlier work, and points at `fresh: true`; a named lease says it is
  not written to `.env`. `pantryGuidance` and the action descriptions say so.

Tests: `workers/database.test.ts` (named leases reach Pantry as distinct
ids, a fresh main ask raises needs to auth, a named lease leaves `.env`, the
pending check is per slot, the shared note, a fresh configure seeds in the
clone before settling, a failed seed refuses, release by lease);
`pantry/pool.test.ts` (two slots both kept, a 4th refused naming three, fresh
places a new instance from the golden and lets the old go, a named slot
settles `configured: null` without configure, release by holder and slot);
`pantry/store.test.ts` (a lease from before slots reads as main).

## Comments

Fixed by the commit containing this ticket, `feat(workers): named database
leases and fresh seeded databases` (station code; reload).
