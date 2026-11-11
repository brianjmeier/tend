# UPK-396 — A fresh database from a checkout with no node_modules is refused at once with "run bun install", never an hour of waiting

ID: UPK-396
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-540 (report 249). On 11 Nov 03:00–03:55Z, Workers asking for a fresh database (`fresh: true`) from checkouts where `bun install` never ran got a healthy database whose seed (`bun run db:seed`) failed with "Cannot find module '@theo/types'". Workers retried once, Pantry released the lease as "its clone could not be configured", and the Workers saw only "waiting" or "seeding", sometimes for an hour; nine failures across six checkouts left six Workers blocked overnight. `ask()` in `stations/workers/database.ts` picked the adapter's seed for a fresh lease and opened the Pantry lease without checking the checkout could run it, and the monorepo adapter's seed did not say it needs installed dependencies.

## What

- A database adapter's seed declares `requires: { path, fix }`: what must stand in the checkout before it runs, and the plain fix. The monorepo seed requires `node_modules`, fix "Run bun install --frozen-lockfile in your checkout, then ask again."
- `ask()` refuses a fresh lease (main or named) whose seed requirement is missing in the served checkout before opening any Pantry lease, naming the checkout, the missing path, the seed and the fix. Workers does not run `bun install` itself: the checkout is the Worker's.
- Non-fresh asks run no seed and are unchanged. A seed that still fails later already reaches the Worker as a failure mail naming the seed's error.

Tests: `stations/workers/database.test.ts` ("seeding a fresh database").

## Comments

- Landed in the commit whose trailer is `R-540 · UPK-396`.
