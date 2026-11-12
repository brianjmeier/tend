# UPK-436 — A freeze names the garbage collection of memory the block itself made

ID: UPK-436
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-608 (report 318). The devbox restarted onto alpha.246 at 01:45:57 UTC and froze once, 6 s after "Boot: local hosting pass done in 10650 ms": "blocked for 1081 ms while a handoff file parse (94 ms) ran". About 1 s had no name, and no garbage collection was named although R-603 (UPK-434) meant to name it.

R-603 tested its garbage-collection line only with a made-up heap. In `apps/daemon/src/runtime/main-thread-watch.ts` the line compared the heap at one beat with the heap at the next. Memory a block allocates and collects before the next beat nets to zero, so a block made of exactly that work was never named. For example, a parse allocates ~300 MB of rows from a 64 MB file, and a collection follows.

## What

- The watch also samples the injected `heapBytes` at the end of every named hold. "garbage collection freed N MB meanwhile" is measured from the highest heap seen since the last beat, not from the last beat's heap. `process.memoryUsage().heapUsed` costs about 1 µs a call.
- Tests: `main-thread-watch-gc.test.ts` runs a real forced `Bun.gc(true)` after a named hold allocates ~200 MB of garbage. The blocked beat names the hold and the freed memory; before the fix it named only the hold. `main-thread-watch.test.ts` checks the same arithmetic with a made-up heap: 400 → 1100 → 410 MB names 690 MB freed.

Not done, and why:

- The remaining unnamed second was not identified. The spec asked to reproduce on the devbox's state directory or a copy of its size. Copying the devbox's real handoff files to this Mac was refused as personal data. Restarting the devbox daemon with `TEND_SAMPLE_MAIN_THREAD=1` would interrupt Brian's live devbox sessions; UPK-227 declined that for the same reason.
- At real size (4,000 rows, 65 MB, synthetic) on this Mac, the post-parse steps take: `canonicalRows` 1 ms, `withinCarryBounds` 28 ms, `handoffHistoryText` 21 ms, a full `JSON.stringify` of the rows 20 ms. A forced full collection after dropping them takes 7 ms. None of these is a second here.
- The CPU sampler stays opt-in. UPK-224 measured its per-beat drain at up to 30 ms.
- The devbox's next restart, onto alpha.247 at 01:52:12, had no block in its first 5 minutes. Unnamed 1–2 s blocks continue in steady state (01:58:13–01:58:17).

Size: install. After install, restart the devbox daemon. A block over 1 s that is garbage collection now says so, even when the block made the garbage itself. A block over 1 s that still names neither a hold nor freed memory is plain synchronous work that no hold covers. To name it, restart once with `TEND_SAMPLE_MAIN_THREAD=1`; that is Brian's call.

## Comments

- The garbage-collection naming landed in the commit that adds this ticket. Splitting the unnamed work is left to a new case.
- The keeper settled the hold: the case closes on 8ee09b8. No devbox data is copied and the devbox daemon is not restarted only to sample it. The keeper reads the devbox start-up log after the next install and files a new case for whatever the watch names then.
