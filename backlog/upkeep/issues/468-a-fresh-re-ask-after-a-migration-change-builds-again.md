# UPK-468 — Asking again for a fresh database after a migration changed builds it again from the current migrations

ID: UPK-468
Status: done
Type: bug
Created: 2026-11-13
Project: upkeep

## Why

R-667 (report 330). A Worker asked workers.database {needs: auth, lease: pr-4454, fresh: true}, then changed an existing migration in place and asked again with the same arguments, as the skill says to after a migration change. The re-ask joined the build already running ("Workers is seeding your database"). The lease came back ready with the edited migration marked applied but holding its old content, and three functions the edit added were missing. The dashboard integration suite failed with 26 errors on the stale schema, and nothing told the Worker its database was built from older migrations.

The cause was in `workers/database.ts` `ask()`: a pending lease request or a running seed for the same session and slot answered waiting and joined that build. Nothing recorded which migrations a fresh build started from, so the re-ask could not tell they had changed.

## What

- A fresh lease request carries a fingerprint of the checkout's `supabase/migrations`: every file name with the sha256 of its content (`lib/migrations-fingerprint.ts`). The seeding marker keeps the lease input that carries it.
- A fresh re-ask that finds a pending or seeding build for the same session and slot fingerprints the migrations again. If nothing changed, it joins the build as before. If something changed, the in-flight build ends through the existing release path: Pantry refuses the pending request and tears the half-built database down. The old answer is never mailed. Once Pantry has answered the release, Workers opens a new fresh request from the current migrations. A build that is mid-seed is released once its seed finishes. Either way the Worker hears: "Your migrations changed since the database started building, so Workers is building it again from the current ones."
- A fresh lease that settles after its migrations changed underneath it is not answered as plain ready. The answer, in the call or by mail, opens by naming the changed migration files and says to ask again with fresh: true.

Tests in `workers/database.test.ts` ("a fresh build whose migrations change under it (R-667)") cover four cases: the fingerprint changes when content changes and holds steady otherwise; a pending build is withdrawn and opened again; an unchanged re-ask joins; a seeding build is rebuilt after its seed and mailed ready once. A further test checks that a lease which settles stale names the changed file.

## Comments

- Landed in the commit that carries `Upkeep: R-667 · UPK-468`. Size: reload.
