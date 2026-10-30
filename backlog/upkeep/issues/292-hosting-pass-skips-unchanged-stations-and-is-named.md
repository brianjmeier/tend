# UPK-292 — The Mac's station hosting pass costs nothing for an unchanged station and never blocks the main thread

ID: UPK-292
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-412 (report 244). The Mac daemon's main thread froze for 1–2 s several times an hour ("blocked … while no named operation ran"), stalling the devbox channel. Every 500 ms hosting pass ran `collectSnapshot` for each SSH station before the fast-path check, then re-parsed the discovery worker's answer and re-hashed every file on the main thread with `digestEncodedStationTransferFiles`. The pass was not named on the main-thread watch, so its blocks were unattributed.

## What

- `apps/daemon/src/machines/remote-stations.ts`: the coordinator keeps the last collected snapshot per station, keyed by directory and the discovery worker's whole fingerprint. An unchanged station reuses it: no worker call, no parse, no hash. A changed one is collected once, and the transfer digest the worker computed is used as is; the main-thread re-hash is gone. Retiring a station forgets its snapshot. R-407's and R-413's asserted fast-path keys are untouched.
- `apps/daemon/src/stations/station-hosting.ts`: every hosting pass runs under `mainThread.during("hosting stations pass", …)`.
- Tests: three passes over an unchanged station collect once; a changed fingerprint collects once more and ships the worker's digest (a digest the main thread would reject); a hosting pass and its remote sync run under the pass's name.

## Comments

- Landed in the commit carrying `Upkeep: R-412 · UPK-292`. Size: install.
