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

Storage, Studio, edge functions and analytics never run: the monorepo keeps
files in GCS. With db, your .env names only the database and its Supabase API
keys go back to what they were; ask auth when a test calls the API.

Pantry's refusal says whose trouble it is. "Your source is broken" means the
fix is in your checkout: do what the refusal says, then ask again. Asking
again without that fix fails the same way, and it is not a Tend report.
"This is Pantry's trouble" means your source is fine: ask again, and report it
if it repeats. When you ask again on another schema or with another need, the
database you hold stays yours until the new one is up.\n`
