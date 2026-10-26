# UPK-100 — Pantry skips port blocks something else holds, and moves a start whose ports are taken to the next free block instead of refusing

ID: UPK-100
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-162 (reports 91 and 69). On the devbox between 15:20 and 15:23 UTC on 2026-10-26, `actions.workers.database` failed four times with "The schema failed to prepare: … failed to bind host port 0.0.0.0:56322/tcp: address already in use". Goldens 30b7cbd36447 and 4596917d4158 had been given port block 13, but something outside Pantry's state held it. Each failure refused the Worker, removed the golden and started the build over.

Cause: `freeBlock` in `stations/pantry/pool.ts` counted only the blocks Pantry's own state records (instances, plus goldens that are building). It never looked at the host ports Docker actually has bound. A stray container, another project's supabase, or containers that outlived a stop could hold a block, and the start failure was turned straight into a refusal.

## What

- `SupabaseDriver.boundPorts()` reads `docker ps --format {{.Ports}}`, and `boundPortsOf` parses it, port ranges included. `freeBlock` reads the bound ports once per pick and skips every block that holds one (`blockOfPort`). `LAST_BLOCK` is still the ceiling. If Docker cannot be read, the pick uses Pantry's state alone and the retry below is the backstop.
- `isPortTaken` matches the words "address already in use" and "port is already allocated", kept in one table in `kinds/supabase.ts`. When a golden build or an instance start fails that way, `onFreePorts` adds the block to those tried, picks the next free block, and rewrites the workdir's config for it (`reblockWorkdir`, through `rewriteConfig`, injected as `reblock`). It then records the new block on the golden or instance, notes "Port block N was in use by something outside Pantry; moved to block M.", and starts again. The Worker's request stays waiting meanwhile.
- After three port failures in a row the failure stands as before, with the existing wording. Any other failure is not retried.
- Strays: `driver.strays` already lists every supabase-labelled project that Pantry's state does not name, including a `pantry-*` project that Pantry lost. The strays test now covers that case. Nothing is adopted or stopped automatically.

## Comments

- Tests, failing before the fix:
  - `pool.test.ts`, "a port block something else holds". With block 13's port 56322 (and blocks 0–12) bound, the golden gets block 14. A golden build that loses its ports once is moved to block 1 and built again, and the ask is granted. The same holds for an instance start. Three straight port failures refuse with "The schema failed to prepare: … This is Pantry's trouble". A non-port failure is tried once.
  - `kinds/supabase.test.ts`: `rewriteConfig` moved from block 13 to 25 changes every port line. `reblockWorkdir` rewrites a workdir in place. `boundPortsOf` reads single ports and ranges. `isPortTaken` tells the two port messages apart from other failures. The driver reads bound ports with one `docker ps --format {{.Ports}}`.
- The spec says both "retry up to 3 times" and "three straight port failures refuse". This build follows the test: three attempts in all.
- Size: reload.
