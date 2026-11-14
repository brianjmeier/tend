# UPK-472 — A fresh database request carries one migrations digest, so a monorepo checkout's request fits the 16 KiB input cap

ID: UPK-472
Status: done
Type: bug
Created: 2026-11-13
Project: upkeep

## Why

R-671 (report 331). Since R-667 every `actions.workers.database` call with `fresh: true` in a monorepo checkout was refused: "A request's input is at most 16 KiB; this one is 73539 bytes". `database.ts` put `migrations: await migrationsIn(source)`, every migration's name and sha256, into the PANTRY_LEASE request input; hundreds of monorepo migrations made it about 73 KB. No Worker could get a fresh database.

## What

- The lease request input carries `migrationsDigest`, the sha256 over the sorted `name:hash` lines, instead of the per-file map.
- Workers keeps the per-file map in its own state file `lease-migrations.json` (`lib/lease-migrations.ts`, through the private-list seam), keyed by the lease request id. It writes the entry when it opens the request and drops it when the request settles or is refused; an entry whose request is gone is pruned after a minute.
- `driftOf` compares the recorded digest with the checkout's; when they differ it names the changed files from the kept map, or says "your migrations changed" without one. Rebuild and "built from older migrations" behave as in R-667. A request still holding the old `migrations` map reads as before.

Tests: `examples/stations/brian/stations/workers/database.test.ts` (R-671: 700 migrations under 16 KiB, the kept map dropped on settle and on refusal, a missing map still rebuilds and says the migrations changed, an old-shape request names the file; R-667's tests unchanged in behaviour).

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
