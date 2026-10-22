# UPK-41 — A fresh database's seed gets the time it needs, runs outside the asking call, and every Pantry answer reaches its Worker

ID: UPK-41
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

On the devbox (report 66, R-91) most fresh `auth` asks between 20:19 and 21:13
UTC failed with "The seed (bun run db:seed) failed: /bin/sh timed out after
15000ms", and Workers waited 25 to 80+ minutes. In
`examples/stations/brian/stations/workers/database.ts`, `seeded` called
`runChecked` with no `timeoutMs`, so the monorepo seed got `managed-command.ts`'s
15 s default. It also ran inside `configureOne`, which the asking Worker's own
call reached from its poll loop, and the station pass ran it serially for every
pending configure. One failure refused the configure, and nothing retried it.

The missed notices (brisk-panther: its lease was granted at 21:01:54 and no ready
mail followed; swift-dolphin and brisk-panther each got one failure mail across
five or six asks) came from the tick's mail `requestId`,
`pantry-<lease request id>-<state>`. The lease request id is the same for every
ask one Worker makes on one lease. The daemon treats a repeated `requestId` as a
retry of the same send: it drops a repeat silently when the body matches and
refuses it when the body differs. The tick only logged the refusal. So once a
Worker had heard one failure, or one ready, for a lease, every later answer of
the same kind for that lease was lost. The answers also went out only after the
tick had worked through every configure and its seed.

## What

- `DatabaseAdapter.seed` carries `timeoutMs`. The monorepo seed gets 10 minutes,
  and `seeded` passes it to `runChecked`.
- A fresh main configure writes `.env`, then seeds in a job hosted with
  `tend.manage`, and settles the configure when the job ends. Neither the asking
  call nor the station pass waits on it. While the seed runs, the call answers
  "waiting" with "Workers is seeding your database". The Worker then gets one
  ready mail or one failure mail through Pantry's answer.
- A seed that fails or times out runs once more on the same database. A second
  failure refuses the configure with "The seed (…) failed again after one retry
  on the same database: …" and restores `.env` to the database the Worker held,
  as R-80 does.
- The tick mails Pantry's answers before configuring anything. Each mail's
  `requestId` includes the opening time of the lease request, so every answer is
  its own send.

Tests in `workers/database.test.ts`, whose fake `sessions.send` now treats a
repeated `requestId` the way the daemon does:
- a 60 s seed ends ready;
- the call answers "waiting" at once, and exactly one ready mail follows;
- a seed that fails once ends ready with one mail;
- a seed that fails twice ends in one failure mail naming the retry, with `.env`
  unchanged;
- the brisk-panther sequence: repeated failures, then two readies on the same
  lease id, each mailed.

## Comments

Fixed in tend (station code; reload).
