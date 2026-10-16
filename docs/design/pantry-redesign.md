# Pantry redesign: a database per Worker, sized to what it needs

Status: design, not built. Base: tend `28d39af01`. Station:
`examples/stations/brian/stations/pantry`; live copy
`~/dev/ai-sharing/brian-setup/tend/contexts/pantry` on dev-brian. Earlier design:
`backlog/pantry/design.md` (slice 1, 2026-10-01).

Ruled by Brian: Postgres-only per Worker by default, everything else shared; a Worker says what it
needs (`db | auth | full`); new databases start from a prepared golden volume; no instance cap,
memory admission and disk limit starts instead.

## What stands today, measured on dev-brian (2026-10-16)

- 31 GiB memory, 8 cores, 242 GB disk with 49 GB free. Supabase CLI 2.105.0,
  `supabase/postgres:17.6.1.132`. Docker has 7.2 GB of images, 25 volumes (2.5 GB) and 250 instance
  folders (1.1 GB). Pantry's volumes are not what fills the disk. The clones are the likely cause
  (70 workspaces; `du` on them did not finish in 90 s).
- **Three stacks are running, and each holds about 1.3 GiB.** In the live copy the excluded services
  are named `meta`, `inbucket` and `analytics`. CLI 2.105 does not recognise those names and ignores
  them without an error, so logflare (500 MiB), postgres-meta (75 MiB) and mailpit run in every
  stack. Main already uses the correct names (`postgres-meta`, `mailpit`, `logflare`). The live copy
  is behind main.
- The live pool holds 18 records: 3 ready (isolated), 9 stopped shared, and 6 failed whose folders
  are gone. The 6 failed ones log "Could not put away …: failed to change workdir" every 10 s. Main
  fixed this (a gone workdir is taken down by label, and the failure is told once). The live copy
  does not have that fix yet.
- The monorepo checkout (`7c361a0f2`) has 444 migrations (4.2 MB), one seed
  (`seeds/local-role-passwords.sql`), no `supabase/functions`, `api.schemas = ["postgrest"]`, and an
  auth hook `pg-functions://postgres/public/hook_reject_non_sso_user_creation`.

### What the monorepo touches

CI already worked this out (`.github/workflows/ci-flow.yml`, THE-4103; it was verified on CLI
2.105.0):

| Use | Services CI runs | Evidence |
| --- | --- | --- |
| Migrations, `db:codegen`, Supabase security checks | db only (every other service excluded) | "all 286 migrations apply … with only the db container running" |
| Integration tests (`packages/db`, dashboard, pred-eng) and `db:seed` | db, kong, gotrue, postgrest, mailpit | admin API calls `auth.admin.createUser/updateUserById/…`; invites need an SMTP sink; there is a PostgREST lockdown test |
| Playwright e2e, dashboard dev server | the integration set plus realtime | `.channel(` in five dashboard hooks (comments, notifications, bellwether, pipeline status) |
| Never | storage-api, imgproxy, edge-runtime, studio, postgres-meta, logflare, vector, supavisor | "file storage is GCS, never Supabase storage"; the repo has no edge functions |

Migrations use `pg_cron`, `vector`, `pg_trgm` and three `CREATE ROLE`s. They do not use vault or
pgsodium. `realtime.*` (10 files) and `auth.users` (37 files) work without those services running,
because the CLI's database initialisation creates their schemas.

### Measurements

Each was measured once, in a throwaway project under `/tmp` on dev-brian. Its ports were 59000–59399
and its project ids were `pm1`–`pm4`. Everything was removed afterwards.

| What | Time | Memory (idle) | Disk |
| --- | --- | --- | --- |
| `supabase start`, db only, empty volume (all 444 migrations + seed) | 28.6 s | 93 MiB | 105 MB volume |
| `supabase start` with main's exclude list, empty volume | 42.7 s | 734 MiB (7 containers) | 105 MB |
| Copy a stopped volume into a new one (`docker run --rm … cp -a`) | 0.8–1.8 s | — | +105 MB |
| `supabase start`, db only, from the copied volume ("Starting database from backup…", migrations not replayed, 444 present) | 12.4 s | 65–80 MiB | — |
| `supabase start`, auth set (kong, gotrue, postgrest, mailpit), from the copy | 23.1 s | 186 MiB (5 containers); `/auth/v1/health` 200, `/rest/v1/` 200 | — |
| `supabase start` with main's exclude list, from the copy | 23.3 s | 680 MiB | — |
| A plain `docker run` of the postgres image on a copied volume, until `pg_isready` | 0.8 s (2.7 s including the copy) | 78 MiB | — |
| `supabase stop` | 11.2–11.6 s | — | — |
| `CREATE DATABASE … TEMPLATE postgres` in a running cluster | refused: "2 other sessions using the database" (pg_cron and pg_net hold `postgres`) | — | — |

The plain container accepted `postgres:postgres` and `app_user:app_user_local_dev` from the host.
All 444 migrations, the Supabase roles and every extension were there, and `cron.job` was readable.

## The shape

**One Postgres per lease, cloned from a golden volume for its schema. The CLI starts only the
services the lease needs.**

- **Shared across all Workers:** the images, one **golden volume per schema**, and Pantry's shared
  leases (one running database per schema and need, which every Worker on that schema reuses, as
  today).
- **Per lease:** one Docker volume cloned from the golden volume, and the containers its need asks
  for.
- **Cannot be shared across databases:** gotrue, postgrest and kong. Each one serves a single
  database. gotrue keeps users in that database's `auth.users`, which 37 migrations reference, and
  the auth hook names a function inside it. Sharing them would mean one database for everyone. So
  the ruled "everything else shared" holds for images and golden volumes, but not for the auth set
  (open question 1).

| Need | Services kept (CLI `-x` excludes the rest) | Idle memory measured | Admission ask |
| --- | --- | --- | --- |
| `db` | db | 65–93 MiB | 512 MiB |
| `auth` | db, kong, gotrue, postgrest, mailpit | 186 MiB | 768 MiB |
| `full` | `auth` + realtime | ~400 MiB (estimate: auth + realtime 197–218 MiB) | 1.25 GiB |

The table lives in `kinds/supabase.ts` as one map from need to the services kept. The exclude list
is everything the CLI version knows minus that set. The existing `inbucket`/`mailpit` version switch
stays. The `exclude` setting goes, because a per-need list replaces it. The admission asks are the
measured idle figure with room for a test run's connections. They were not measured under load (open
question 3).

**How a lease's database starts** (recommended: alternative A below):

1. Preflight and digest, as today.
2. Make sure the golden volume for `(digest, CLI version, postgres image)` is ready (next section).
3. Record the instance as `preparing`. Copy the workdir (as today, including `content_path` files).
   Create volume `supabase_db_pantry-<id>` carrying the project label, and fill it with `docker run
   --rm -v <golden>:/from:ro -v <new>:/to <postgres image> cp -a /from/. /to/`.
4. Ask for memory for the need's bytes (today's `startWhenMemoryAllows`). Then run `supabase start
   -x <excluded for need> --workdir …`. The CLI finds the volume and starts "from backup" without
   replaying migrations. Then `docker update --restart=no`, and read `supabase status`.

## How `needs` reaches Pantry

The protocol (`lib/pantry-protocol.ts`) changes in four places. Every `needs` field is required.

```ts
export type Need = "db" | "auth" | "full";
export type LeaseAsk = { kind: "supabase"; source: string; mode: LeaseMode; needs: Need; holder: Holder };
export type DatabaseConnect =
  | { needs: "db"; dbUrl: string }
  | { needs: "auth" | "full"; dbUrl: string; apiUrl: string; anonKey: string; serviceRoleKey: string };
export type Leased = { lease: string; instance: string; mode: LeaseMode; needs: Need; connect: DatabaseConnect; configured: Configured };
```

- **Workers** (`stations/workers/database.ts`): `databaseInput` gains a required `needs` enum with
  one line per value. `db` is for migrations, codegen and SQL-only tests. `auth` is for integration
  tests and `db:seed`. `full` is for the dashboard dev server and e2e. `ask` passes the value
  through.
- **Lease ids:** the lease request id stays `lease-<mode>-<session>`. Asking with a different need
  works like asking on a different schema does today: the holder keeps its database until the new
  one is up.
- **Configure:** `ConfigureAsk` carries the union. The monorepo adapter writes the DB keys
  (`SUPABASE_DB_URL`, `…_MIGRATION_URL`, `…_APP_URL`, `DB_SSL`, `SUPABASE_APP_USER_PASSWORD`) for
  every need. It writes the API keys only when `connect` has them. For a `db` lease it puts the API
  keys back to their recorded baseline, so a Worker's `.env` never points at a kong that no longer
  runs. The `done` gate keeps checking the full key set.
- **Shared checkout:** a second Worker in the same checkout lands on that checkout's database when
  it asks for `shared` and that database already offers at least the need asked for (`db < auth <
  full`). Otherwise it is stood in a clone of its own, which is today's `HELD_ELSEWHERE` route.
- **PRs** sends nothing itself. Its lanes are Worker sessions holding the published `database`
  action. Only the skill text changes: `pantry-guidance.ts` gains the need table above, and review
  lanes that run integration tests ask `auth`. `stations/prs/pantry.test.ts` fixtures gain `needs`.
- **Placement:** a shared ask reuses a usable shared instance with the same digest whose need covers
  the asked need. Otherwise it prepares a new one. A shared instance is never upgraded in place,
  because restarting it with more services would cut every other holder off from Postgres for about
  23 s.

## The golden volume

- **Key:** Pantry's existing digest (config less ports and `project_id`, migrations, seeds,
  functions), plus the CLI version and the postgres image tag. The image tag is read from the
  golden's own container at build time (`docker inspect`). A CLI upgrade therefore makes every
  golden stale, and each one is rebuilt the next time it is asked for.
- **Record first:** `pool.json` gains `goldens: { key, digest, state: "building" | "ready" |
  "failed" | "removing", volume, bytes, builtAt, lastUsedAt, error? }`. A golden is saved as
  `building` before its workdir or volume exists, the same rule as record-before-prepare.
- **Build:** copy the workdir to `pantry/golden/<key12>/supabase` with `project_id =
  "pantry-g-<key12>"` and a reserved port block. Run `supabase start -x <all but db>` (28.6 s on
  today's schema), then `supabase stop` without `--no-backup` (11 s). The volume
  `supabase_db_pantry-g-<key12>` stays behind with no container attached. That is the golden volume.
  While the build runs, Pantry follows the database's logs and classifies failures as "Your source
  is broken" or "This is Pantry's trouble", exactly as `bringUp` does now. A failed build refuses
  every ask waiting on it with that same sentence. An unchanged re-ask is refused with that sentence
  again instead of rebuilding.
- **One build at a time per key:** the `jobs` map is keyed by golden too. Every lease that asks for
  a schema while its golden is building waits in line, and the Worker's card reads "preparing its
  schema".
- **Clone:** a volume copy (step 3 above), not a template database. Template databases were measured
  and refused: pg_cron and pg_net keep sessions on `postgres`. pg_cron also runs in only one
  database per cluster, roles are cluster-wide (three migrations create roles), and the auth hook
  names database `postgres`.
- **Generations:** a dirty shared instance no longer runs `supabase db reset`, which replays every
  migration. It is stopped, its volume is replaced with a fresh clone, and it is started again
  (about 1.5 s for the copy plus the start).
- **Invalidation and removal:** a golden whose key no instance names is removed after `goldenTtl`
  (24 h since it was last used, matching `dataTtlMs`). Under disk pressure it is removed earlier
  (next section). The sweep of unnamed folders and labelled volumes extends to `golden/` and
  `pantry-g-*`, keeping today's rule: only things changed after `pool.json` began are swept.
- **Disk accounting:** each golden and each instance volume records its bytes, read from `docker
  system df -v` once per pass. They are already listed there by label. The page shows the totals ("4
  schemas · 0.4 GB; 7 databases · 1.1 GB"). A clone costs the golden's size (105 MB today). A seeded
  or used database grows (265–577 MB were seen in the pool).

## Removing the cap

- `maxInstances`, the `hasCapacity` and `recycle` placement branches, the "none came free within 10
  minutes" refusal and the draw's `max` all go. The page header reads "N databases running" with the
  memory and disk figures.
- **Memory:** each start already waits for `tend.memory.ask`. It now asks for the need's bytes
  instead of the flat 2.5 GiB. While a start waits for memory, Pantry stops its longest-idle shared
  instance and keeps its data. This is the old `recycle` rule, now triggered by a memory wait
  instead of a count. As the memory-admission ruling says, a memory wait has no time limit.
- **Disk floor:** before it builds a golden or clones a volume, Pantry reads the free space on
  Docker's root (`docker info -f '{{.DockerRootDir}}'`, then `df -B1 --output=avail`). If the start
  would leave less than `diskFloor` free (proposed 15 GB), Pantry first removes what it owns, in
  this order: the kept data of stopped shared instances (oldest first), then goldens that no
  instance names (least recently used first). If that is still not enough, the ask waits and the
  Worker's card reads "waiting for disk". After 10 minutes it is refused with "This is Pantry's
  trouble: dev-brian is low on disk (N GB free)". The check lives in Pantry, not in core: it is only
  about Pantry's own disk.
- **Ports:** blocks `55000 + 100·n`, n ≤ 99, are now the only hard ceiling (100 databases plus
  goldens). Memory runs out first (31 GiB at 512 MiB is about 60 databases).

## Moving today's pool over

- `pool.json` gains `goldens` and `Instance.needs`. On the first pass of the new build, records
  written by the old build are read once: any instance without `needs` becomes `needs: "full"`,
  which is what it actually runs. The file is then written back, so the old shape is never read
  twice.
- **Running instances** (three isolated on dev-brian) keep running until their leases end. Their
  next re-ask lands on the new path.
- **Stopped shared instances' kept data** (nine records, 0.1–0.6 GB each) is removed at cutover.
  This loses nothing anyone could use: a stopped shared instance always has `dirty: true`, because
  the idle stop only follows the last release, so its data would be reset before any holder saw it.
- **Failed records with no folder** (six) are taken down by label and dropped, using main's existing
  fix.
- **The 238 old folders, strays and `supabase_db_monorepo`** stay as they are today: reported, never
  stopped automatically.
- **Before the redesign lands:** mirroring main's Pantry to the live copy fixes the exclude names on
  its own, and saves about 600 MiB per running stack (open question 5).

## What stays from today

Preflight (duplicate migration versions refused before anything starts). The "whose trouble"
sentences, now also on golden builds. Following the database logs during a start.
Record-before-prepare and a removal saved as `removing`, both extended to goldens. The sweep that
never takes a starting database or its source's stack, and never sweeps what a lost record named.
`--restart=no`, so nothing comes back at boot. Copying `content_path` files. A holder keeps its
database while it switches schema, and now also while it switches need. One checkout serving many
Workers. Leases that renew or expire. Strays with a Stop press. Memory admission. A put-away failure
told once. The `supabase` PATH shim and the `done` gate.

## Test plan

| Where | What it proves |
| --- | --- |
| `pool.test.ts` (fake driver, injected clock and ids) | a shared ask reuses a covering need, never a weaker one; two asks on a new digest start one golden build; a failed build refuses both with the source sentence and an unchanged re-ask is refused without a rebuild; a generation re-clones instead of resetting; a disk shortfall removes stopped data, then unused goldens, then waits, then refuses after 10 min; a memory wait stops the longest-idle shared instance; 20 asks with memory and disk all start (no cap); a legacy `pool.json` is read once and written back; a golden left `building` with no volume is removed through its record |
| `kinds/supabase.test.ts` | the exclude list per need on CLI 2.16 and 2.105; the golden key moves with the CLI version and the image; the clone command line |
| protocol decode | a missing `needs` is refused; `connect` decodes as the union |
| `workers/database.test.ts` | `needs` passes through; a `db` lease writes the DB keys and puts the API keys back to baseline; in a shared checkout a weaker need lands on its database and a stronger need gets a clone of its own |
| `prs/pantry.test.ts` | fixtures gain `needs`; archiving still restores `.env` |
| opt-in devbox smoke (`PANTRY_SMOKE=1`, ports 59xxx, cleans up) | a golden built from a real monorepo checkout; `db`, `auth`, `full` leases with 444 migrations, `/auth/v1/health` 200, db < 20 s and auth < 35 s; `docker stats` during `packages/db` `test:integration` on the `auth` lease, which sets the admission sizes |
| live proof on dev-brian after install | one Worker per need: `bun run db:migrate`, `test:integration` on `auth`, the dashboard dev server on `full` |

## Alternatives

| | Start time (from golden) | Memory per lease | Mechanisms | Risk |
| --- | --- | --- | --- | --- |
| **A. CLI per lease, `-x` by need, volume cloned from golden** (recommended) | db 12.4 s, auth 23 s | 65–93 / 186 / ~400 MiB | one (the CLI) | low: the same path CI runs; the CLI keeps the keys, JWT and the schema initialisation its services need |
| B. Plain `postgres` container for `db`, CLI for `auth`/`full` | db 2.7 s | 78 MiB | two | Pantry owns a container spec copied from the golden's `docker inspect` (image, command, env, mounts) and has to follow it across CLI upgrades |
| C. One shared cluster, a template database per lease | ~1 s (expected) | one Postgres | one | measured refusal: pg_cron and pg_net keep sessions on `postgres`; pg_cron runs in one database only; roles are cluster-wide; the auth hook and the apps name `postgres` |
| D. Keep full stacks and add only the golden volume and the correct exclude names | 23 s | 680 MiB | one | smallest change, but every lease still carries storage and realtime for nothing |

I recommend A now. B is a follow-up slice to take only if a 12 s `db` start proves to matter: it
adds a second mechanism to save about 10 s. Reject C. D is what A becomes if every Worker asks
`full`.

## Open questions for Brian

1. gotrue, postgrest and kong cannot be shared across databases. Is a per-lease auth set (186 MiB)
   acceptable, with "shared" meaning images, golden volumes and shared leases?
2. Should `needs` be required on the `database` action, or default to `db` as ruled? Your rule
   against defaults points to required. The ruling says `db` by default.
3. Admission sizes: are 512 MiB / 768 MiB / 1.25 GiB acceptable until the smoke run measures a real
   test load?
4. Is a 15 GB disk floor acceptable, and may Pantry remove its own stopped data and unused goldens
   on its own when it is under the floor?
5. Should main's Pantry be mirrored to the live copy now, for the exclude-name fix and the put-away
   fix, before the redesign?
6. May the nine stopped shared instances' data be removed at cutover? It is reset before reuse
   anyway.
7. Is storage-api out of `full`? The monorepo never uses Supabase storage.
8. Later: build a branch's golden from main's golden plus only its new migrations (`supabase
   migration up`), instead of a 28 s full build?

