# UPK-377 — The source-collection tests bundle each station once and fit the release gate under load

ID: UPK-377
Status: done
Type: bug
Created: 2026-11-07
Project: upkeep

## Why

R-514 (report 282). alpha.228's release gate failed with nothing published: in `examples/stations/brian/source-collection.test.ts`, "fixers carries the shared Pi adapter and model cache in its transfer" timed out at 30 s during the full sharded run (9,638 tests in 882 s). Alone the file passed 11/11 in 19 s. Each test called `collectStationTransferSnapshotInProcess` itself, so workers was collected three times and retrospective twice, and every collection competed with the whole examples shard. The budget had already been raised once (e63234f9f).

Measured alone, one collection costs 0.3–4 s warm. The walk and the two station graphs take under 0.7 s; the rest is the per-anchor loop in `apps/daemon/src/stations/station-discovery.ts`, which runs one `Bun.build` for each of the ~467 shared files a station reaches. Caching those graphs across calls would let a long-lived daemon serve a stale graph, so the daemon is unchanged.

## What

- `source-collection.test.ts` collects each station once through a memoized `stationSnapshot(name)`; every test that reads a station shares it. A last test asserts each of the 8 stations was collected exactly once. Every earlier assertion stays; `BUNDLES_A_STATION_MS` stays 30 s.
- The file is named in `gateFiles` (`tooling/test-shards.ts`), so the release gate runs it in the gate stage after the shards, beside ~15 files instead of the whole examples shard. `tooling/test-shards.test.ts` asserts it lands there.
- Alone, the file now passes 12/12 in 15.3 s against 21.4 s before on the same machine.

## Comments

- Fix landed in the commit carrying `R-514 · UPK-377`.
