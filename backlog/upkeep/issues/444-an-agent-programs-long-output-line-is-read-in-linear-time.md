# UPK-444 — A program's long output line is read in linear time, and a start-up freeze names its phase

ID: UPK-444
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-618 (report 321). The devbox daemon started on alpha.248 at 20:07:24 and logged one freeze at 20:07:59: "the main thread was blocked for 1368 ms while a handoff file parse (46 ms) ran." Each devbox start-up since alpha.241 has frozen this way, 2–10 s after "local hosting pass done", while boot revive continues the conversations the restart cut off. About 1.3 s had no owner. The devbox runs without `TEND_SAMPLE_MAIN_THREAD`, so no frame was printed, and the line did not say that none had been sampled.

The cause is in `apps/daemon/src/conversations/child.ts`, in the reader for a program's stdout. After each 64 KB chunk it added the chunk to one pending string. It then ran `Buffer.byteLength` over that whole string and searched it for a newline from the start. A revived program answers with its history as a single JSON line, so reading a line of n bytes cost about n²/64 KB. The stream's chunks resolve as microtasks, so the whole line was read in one stretch of the main thread. No hold covered it.

## What

- `child.ts` keeps a partial line as pieces with a running byte count, and searches only the new text for newlines. Reading is linear. The 32 MiB line limit and its refusal are unchanged.
- `main-thread-watch.ts` gains `phase(name, work)` for async start-up work. When the main thread is blocked, the warning lists each phase that was running, with how long it ran within the block: "… ran, in the boot revive of "sess-…" (1368 ms); …". A block with no sampled frame now ends "; no frame was sampled".
- The named phases are: the state document load, the conversation restore, the source publication authority open, the source reservation restore, the remote machine snapshot read, the station build and the station load of each station, and the boot revive of each session. Transcript pages, handoff parses, and skill-directory opens were already named.
- The watch reads the heap with `bun:jsc` `heapSize()` (about 0.2 µs a call) instead of `process.memoryUsage().heapUsed`. After earlier work, `heapUsed` stayed at 21 MB while JSC's heap held 76 MB, so the garbage-collection naming from UPK-436 missed what a block made. `main-thread-watch-gc.test.ts` failed 3 runs in 4 on untouched main whenever another test file ran before it in the same process (`--isolate` too). It now passes every time.
- Tests:
  - Both timing tests count main-thread CPU between 5 ms beats (`process.threadCpuUsage`), not wall time, so a loaded machine does not fail them.
  - `child.test.ts`: a 24 MB line read in 64 KB chunks never holds the thread for 200 ms. Before the fix: 346 ms, and 631 ms of CPU under load.
  - `boot-revive-long-histories.test.ts`: a restart continues 6 cut-off conversations with 24 MB histories through the real conversation host and boot revive, and no stretch of the main thread reaches 200 ms. Before the fix: 1360 ms and 934 ms on this Mac, against the devbox's 1368 ms, and 858 ms of CPU under load. The test took 13–16 s before and 2 s after.
  - `main-thread-watch.test.ts`: a block during a phase names the phase and its time within the block, and a block with no frame says so.

Measured on this Mac (M-series) at 20 conversations with 10 MB histories, sampled with `bun:jsc`. Before the fix, `Buffer.byteLength` in the stdout reader took 835 of 1,623 samples, and the worst stall was 186–362 ms. After it, the whole sweep took 437 samples and the worst stall was 56 ms. Most of what remains is one `JSON.parse` per history line (about 40 ms for 10 MB here). A booted daemon with Brian's real stations and an empty state had no block over 1 s, so a station build or load alone is not the cause. The 1.3 s is daemon code, not module load.

Size: install. After install, the keeper reads the devbox start-up log. If a start-up freeze remains, its line names the phases that were running, and says when no frame was sampled.

## Comments

- Landed in the commit that adds this ticket.
