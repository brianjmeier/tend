# UPK-493 — Pantry takes down the fake-GCS networks a lease left behind

ID: UPK-493
Status: done
Type: bug
Created: 2026-11-19
Project: upkeep

## Why

R-728 (report 373). Each lease with storage creates a `pantry-<id>-gcs_default` Docker network. Pantry's storage sweep found its projects only through containers (`docker ps -a`), so a project whose containers were gone but whose network remained (an `up` that failed partway, a `down` that timed out) was never taken down. On the devbox 9 of 10 such networks were orphans; with Workers' Supabase networks, Docker ran out of address pools and tidy-fox's fresh full lease for #4550 failed with "all predefined address pools have been fully subnetted".

## What

- The storage driver's `running()` also lists Docker networks carrying the compose project label and unions them with the container projects, still filtered to `pantry-*-gcs`. The existing sweep then takes down orphans no live lease holds, network included. Other networks are never touched.
- When a lease's storage fails to start, Pantry takes that project down before the lease is given up.

## Comments

Landed with the fix in the commit whose trailer names R-728 · UPK-493. Tests: `examples/stations/brian/stations/pantry/kinds/storage.test.ts`, `examples/stations/brian/stations/pantry/pool.test.ts`.
