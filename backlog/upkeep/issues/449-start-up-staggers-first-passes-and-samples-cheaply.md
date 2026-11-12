# UPK-449 — Start-up staggers stations' first passes, samples only after a block, slices the first state save, and stops stringifying every station per reconcile

ID: UPK-449
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-622 (report 323). On alpha.251 the devbox froze its main thread 23 times in the first minute after start-up, the longest for 3156 ms; alpha.250 had 4. The frames R-620 now names show three owners:

- Every station's first pass ran at once.
- Something stringified on every state write.
- The sampler itself: `samplingProfilerStackTraces` was a top frame in 5 blocks.

Mapping the minified frames against the alpha.251 Linux bundle (`tend-daemon-linux-x64.mjs`) changed the second owner:

- **`stringify (daemon.mjs:1846)`** is the reconcile update in `station-hosting.ts`. It ran `JSON.stringify(stations) === JSON.stringify(document.stations)` inside "the state document write". That serialised every station, with its sessions and draws, twice on every reconcile pass.
- **`stringify in rz (daemon.mjs:578)` and `tBt (daemon.mjs:580)`** are the board-stream encoder, `encodeStreamObject` in `packages/protocol/src/stream-objects.ts`. It stringified each snapshot and then counted UTF-8 bytes one character at a time in JS. That count took about 5 ms per 5.8 MB on this Mac, roughly 4× the stringify itself.
- **The state writer's own save** already writes only changed parts. On a devbox-sized 8 MB document, the first write after a restart held the thread under 9 ms in a fresh process. With the heap a bulk test run leaves behind, that same first save held it for 106 ms: the part cache is empty after a restart, so `split` stringified and hashed every part in one go. That matches the devbox, whose heap is about 2 GB.
- **`RXt`/`$Xt` (daemon.mjs:1825)** is a CSS scanner, not the state document.

The sampler drained its whole trace buffer on every 250 ms beat. Each drain costs about 1–2 µs per stack frame, so deep daemon stacks at a 1 ms interval made the drain a long hold of its own.

## What

- **Sampler** (`runtime/cpu-sample.ts`, `runtime/main-thread-watch.ts`):
  - An ordinary beat calls `sampler.beat()`, which only closes an expired window. Traces are read, once, only when a block over the report threshold is reported.
  - The JSC interval is 10 ms (was 1 ms).
  - A report reads at most the last 300 traces.
  - The start-up window is 60 s (was 5 minutes), so the buffer never holds more than a minute of samples. A block over 1 s still turns sampling on for the next 60 s.
  - Overhead on a 40-deep busy loop: medians of 274 ms CPU off and 263 ms on, within noise.
- **Staggered first passes** (`stations/first-passes.ts`, `stations/loop-host.ts`, `stations/station-hosting.ts`):
  - Hosting owns one `staggerFirstPasses(timers)` queue and hands it to every loop host.
  - A station's first pass waits its turn and releases it when it ends, after 2 s, or when its loop stops. A stopped waiter gives its turn to the next.
  - The first station is admitted synchronously, so a free queue changes no timing.
- **First state save** (`state/state-document-parts.ts`, `state/state-document-store.ts`):
  - The part encoder lists the parts it has not cached yet. The store encodes them through `mainThread.sliced("the state document parts", …)` in slices of about 10 ms, then splits the document from the warm cache.
  - `openStateDocumentStore` now takes `mainThread`.
- **Reconcile comparison**: `sameJson` (exported from `packages/protocol/src/board-snapshot.ts`, the existing JSON-meaning equality) replaces the double stringify. Subtrees both sides share by reference are never walked.
- **Stream encoder**: `TextEncoder.encode` gives the byte count, and the per-character `utf8Length` loop is gone. Multi-byte text past the limit is still refused.
- **Station library yields**: not done. `readLadders` is one native `JSON.parse` of a single file at store open, with no item loop to slice. Its 823 ms block was the daemon's handoff-file parse (`Zln`, `daemon.mjs:2595`). No station code changed.
- **Tests**:
  - `cpu-sample.test.ts`: ordinary beats never read traces and a block reads them once; a block's frames come from its most recent traces; the 60 s windows.
  - `main-thread-watch.test.ts`: beats call `beat()`, and only a reported block asks for frames.
  - `first-passes.test.ts`: order, the 2 s release, and stops while waiting and mid-pass.
  - `station-hosting.test.ts`: ten stations, each with a 500 ms first pass in five 100 ms chunks, run their first passes one after another. Without the stagger, the passes interleave and each runs past 2 s.
  - `state-writer.test.ts`: on an 8 MB document reopened so no part is cached yet, a station write and an archive write hold under 50 ms. Before the slicing, this failed with a 106 ms "the state document save" in the bulk run of `apps/daemon/src/{runtime,stations,state}`; it passes alone either way.
  - `same-visible-station.test.ts`: `sameJson` does not walk shared subtrees.
  - `stream-objects.test.ts`: the UTF-8 limit.
  - `boot-devbox-shaped-state.test.ts`, the R-620 fixture, still holds under 200 ms.

Size: install. After install, Upkeep re-reads the devbox log for the first minute after start-up.

## Comments

- Landed in the commit that adds this ticket.
- `main-thread-watch-gc.test.ts` passes alone and with `apps/daemon/src/runtime`. It fails when `apps/daemon/src/{runtime,stations,state}` run together, on untouched main too.
  - In that order, `heapSize()` read the same 203 MB before and while the 600k rows were alive, and 367 MB after `Bun.gc(true)`. So the forced collection did not free the rows, and the reading only refreshes at a collection.
  - Neither an eden collection before each reading nor dropping the rows in an unwound frame fixed it.
  - It needs its own follow-up: a "garbage collection freed" figure taken from `heapSize()` is approximate in production as well.
