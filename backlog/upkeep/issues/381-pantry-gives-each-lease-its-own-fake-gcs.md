# UPK-381 — Pantry gives each database lease its own fake GCS, so Workers stop sharing one storage emulator on 4443

ID: UPK-381
Status: done
Type: bug
Created: 2026-11-08
Project: upkeep

## Why

R-516 (report 231). Monorepo Workers ran `bun run gcs:start` beside their Pantry database. `docker-compose.fake-gcs.yml` hardcodes `name: monorepo` and port 4443, so every Worker on the devbox shared one fake GCS, and any Worker's `gcs:stop` took everyone's down: on 7 Nov THE-7181 lost a db-lane and a dash-lane run to ECONNREFUSED 127.0.0.1:4443. The database adapter (`lib/database-adapters/monorepo.ts`) declared only the Supabase side, and Pantry (`stations/pantry/pool.ts`, `kinds/supabase.ts`) started, configured and tore down only Supabase, so nothing owned the storage emulator.

## What

- A database adapter may declare a storage companion: compose file, service, container port, env key. The monorepo declares fake GCS (`docker-compose.fake-gcs.yml`, `fake-gcs`, 4443, `STORAGE_EMULATOR_HOST`).
- Workers sends the companion in the lease ask (`storage: { compose, service, port }`, compose as an absolute path in the clone).
- For an auth or full instance, Pantry starts it as `docker compose -p pantry-<instance>-gcs -f <compose> -f <workdir>/storage.compose.yml up -d <service>`; the override replaces the file's ports (`!override`) with `127.0.0.1:<block base + 99>:<port>`, a port in the instance's own block. The answer's connect carries `storageUrl`, which the adapter writes as `STORAGE_EMULATOR_HOST` in the same file as the database keys (`.env` or `.pantry/<name>.env`).
- Each pass Pantry takes down every `pantry-*-gcs` project whose instance is not ready with a lease, so every release path (release, expiry, pause, idle stop, removal) stops it. A db instance, or an adapter with no companion, starts nothing.
- pantry-guidance and the database action description: storage comes with the lease; never run gcs:start or gcs:stop; buckets come from `FAKE_GCS_BASE_URL=$STORAGE_EMULATOR_HOST bun run gcs:setup`.
- Safety refuses no supabase or docker commands today, so the refusal in point 4 of the spec is left to the guidance.
- The fake GCS server's `-external-url` still names 4443 until the monorepo ticket makes it configurable; URLs it signs point there.

## Comments

- Tests: `stations/pantry/pool.test.ts` ("a lease's storage companion"), `stations/pantry/kinds/storage.test.ts`, `stations/workers/pantry-lease.test.ts` (the .env names STORAGE_EMULATOR_HOST; the archive takes it down), `stations/workers/database.test.ts`, `lib/database-config.test.ts`. `docker compose config` on the real monorepo file with the override names project `pantry-…-gcs` and only `127.0.0.1:55099->4443`.
- Security follow-up: the clone chooses which `content_path` files Pantry copies into the workdir, so a link left at `storage.compose.yml` could have made the override write overwrite a file outside it. Pantry now removes whatever stands there and creates the override exclusively (`wx`), which never follows a link; `kinds/storage.test.ts` covers it.
