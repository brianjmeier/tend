# UPK-487 — The main-thread watch reads the heap size for free instead of walking the whole heap

ID: UPK-487
Status: done
Type: bug
Created: 2026-11-17
Project: upkeep

## Why

R-708 (report 349). On the devbox the daemon's main thread was blocked 858 s of 1800 s in 30 minutes, and 3240 of 3251 "main thread was blocked" warnings named `heapStats` as the hottest frame. The main-thread watch (`apps/daemon/src/runtime/main-thread-watch.ts`) reads the heap size every 250 ms beat, and `apps/daemon/src/bootstrap/daemon-sidecar.ts` bound that read to `heapStats().heapSize` from `bun:jsc`. `heapStats()` walks the whole heap to count objects by type (31 ms on a 3M-object test heap here, far more on the devbox's 2.3 GB), so the watch caused most of the blocks it reported. Workers passes crept from 3 to over 10 minutes behind it. Brian approved the fix as a freeze exception.

## What

- `heapBytesOf(memory)` in `apps/daemon/src/runtime/heap-bytes.ts` takes the process memory reader and answers `memoryUsage().heapUsed`, which takes about 0.6 µs. It still answers null when the read throws (f084b24f7). The sidecar binds `heapBytesOf(process)`, and `bun:jsc` `heapStats` is gone from the daemon.
- The "garbage collection freed N MB" note comes from the drop in `heapUsed` between beats.

Tests: `apps/daemon/src/runtime/heap-bytes.test.ts` (reads `heapUsed`, a throwing read answers null, no daemon source calls `heapStats`), `apps/daemon/src/runtime/main-thread-watch-gc.test.ts` (freed MB from a drop in `heapUsed`).

## Comments

- Landed in the commit that carries this ticket (R-708 · UPK-487).
