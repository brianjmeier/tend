# UPK-455 — The main-thread watch reads the heap only at its beats, and cheaply

ID: UPK-455
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-630 (report 327). Since 11 Nov the devbox daemon sat at 50-90% busy every minute, and R-626's sampling named `heapSize` (bun:jsc) the hottest frame in 5 of 6 busy minutes. The watch that measures freezes was the biggest cost: `daemon-sidecar.ts` bound `heapBytes` to `heapSize`, which walks the heap (5.5-7.6 ms a call at ~1.4 GB), and `tallied()` in `main-thread-watch.ts` read it after every timed operation (thousands a minute), on top of once per 250 ms beat. Both came in with 8ee09b8d9.

## What

- The composition root (`apps/daemon/src/bootstrap/daemon-sidecar.ts`, the `heapBytes:` line of `watchMainThread`) binds `heapBytes` to `process.memoryUsage().heapUsed` (~0.02 ms). No other code calls `heapSize` or `heapStats`; `cpu-sample.ts` uses bun:jsc only for its profiler.
- `tallied()` no longer reads the heap. The beat reads it once; a block's "garbage collection freed N MB meanwhile" is the drop from the beat before the block to the beat after it.
- Tests: a thousand timed operations inside one beat read the heap once (the beat's own read; 1,001 before); a block during which the fake heap drops 300 MB logs "freed 300 MB meanwhile". The GC test now drives a fake heap instead of real `heapSize` and forced collections. The wiring line is not testable without a running daemon.
- After install, check on the devbox that busy lines no longer list `heapSize` among the hottest frames and busy % falls.

## Comments

- Landed in the commit that carries `Upkeep: R-630 · UPK-455`.
