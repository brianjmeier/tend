export const pantryGuidance = `---
name: worker-databases
description: Use when working with a local database in a Worker checkout.
---

Before running app checks, tests or migrations against a local database, call
the Workers database action once. Workers tells you when it is ready, and gives
you your own clone when this checkout's database cannot carry your work. Call it
again after you change a migration, and when work resumes after you said done.
Let Pantry own local database startup and
reset operations.

Say what the database needs; there is no default. Ask for the least that
carries your work, the way CI does:

| needs | runs | ask for it for |
| --- | --- | --- |
| db | Postgres only | migrations, db:migrate, db:codegen, Supabase security checks, SQL-only tests |
| auth | db, kong, gotrue, PostgREST, Mailpit | integration tests (packages/db, dashboard, pred-eng), db:seed, reviewing a PR by running its integration tests |
| full | auth and realtime | the dashboard dev server, Playwright e2e |

Supabase Storage, Studio, edge functions and analytics never run: the monorepo
keeps files in GCS. With db, your .env names only the database and its Supabase
API keys go back to what they were; ask auth when a test calls the API.

Storage comes with the lease. With auth or full, Pantry starts a fake GCS of
your lease's own and names it in the same file as the database, as
STORAGE_EMULATOR_HOST; it stops when the lease goes. Bun loads .env by itself,
so every GCS client run in the checkout goes to that fake GCS, and the ready
answer says where GCS goes. For a run that must reach real GCS (a replay seeded
to a real sandbox bucket), ask with storage: "none": Pantry runs no fake GCS
for that lease, writes no STORAGE_EMULATOR_HOST, and takes down one it already
runs. Never run gcs:start or
gcs:stop: they start and stop the one fake GCS on port 4443 every Worker on
this machine would share. To make the buckets a test needs, run
FAKE_GCS_BASE_URL=$STORAGE_EMULATOR_HOST bun run gcs:setup with that file loaded.

Which database you get says what is in it. Without fresh, Workers may hand
you the shared database every Worker on this schema uses: it keeps whatever
earlier work migrated or seeded, and the answer says so. Ask with fresh: true
for a clean database of your own, started from the schema and given the
repository's standard seed (in the monorepo, db:seed) before Workers answers.
Workers writes its keys and tells you only once that seed has finished, and the
answer says "Seeded with": do not run the standard seed again on a fresh
database, since two seeds at once on one database fail.

You may hold up to 3 databases at once, each under a lease name. main (the
default) is the one your .env points at. Ask with lease "a", "b" or any short
name for another database of your own — for a second PR or a red proof beside
your main work. Your .env still points at your main database; Workers writes
each other database's keys to .pantry/<name>.env in your checkout (git-ignored),
so load that file for what you run against it:
set -a; . ./.pantry/a.env; set +a. With fresh: true it gets the same standard
seed as main before Workers answers. Give one back with
releaseDatabase { lease }; releaseDatabase with no lease gives back all of them.
A Worker you delegated that is finished gives its databases back when you call
releaseDatabase { holder: its session id }.

Pantry's refusal says whose trouble it is. "Your source is broken" means the
fix is in your checkout: do what the refusal says, then ask again. Asking
again without that fix fails the same way, and it is not a Tend report.
"This is Pantry's trouble" means your source is fine: ask again, and report it
if it repeats. When you ask again on another schema or with another need, the
database you hold stays yours until the new one is up.\n`
