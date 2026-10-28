# UPK-224 — The main-thread watch names what held the thread, and a transcript read decodes once

ID: UPK-224
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-329 (report 196). The Mac daemon on alpha.184 logged 116 main-thread blocks over 1 s in 22 minutes, up to 3.4 s, stalling every Mac call. Every block named `boards.capture.listen`. That RPC is a long poll that is always pending. It was named because `main-thread-watch.ts` listed every operation in flight during the block. Idle polls and pending awaits drowned out whatever really ran.

Profiling on the Mac's real shape found the hot path. Fixtures were the live state document (state-parts up to 2.4 MB) and live Claude transcripts of 80–220 MB (the last 64 MB are read). A state write on that state takes 5–10 ms, so writes are not it. A resting transcript read is. Every settled Claude turn reconciles by re-reading the transcript, and `sessions.transcript` reads it for resting sessions. The page loop in `readRestingHistory` (`conversation-host.ts`) asks `transcript.select` for 1000 rows at a time, with no await between pages. `selectOf` (`packages/tend/src/transport-helpers.ts`) re-ran `rowsOf(lines)`, a full decode of every line, for each page, then a linear `findIndex`. On a 64 MB tail that is 7 full decodes: 232 ms on a small heap, and 260–470 ms per read in a process holding a 363 MB live heap, because of the garbage. Several agents settling turns overlap these into second-long blocks.

## What

- `main-thread-watch.ts` names only work that held the thread during the block: each operation's own synchronous step, with the time it held. Long polls and pending awaits are left out. The line reads `blocked for N ms while boards.present (1300 ms), sessions.agentInfo (3 ms) ran`, or `no named operation` when nothing named held it. Milliseconds are whole.
- RPCs are watched where the procedure runs (`runProcedure` in `daemon-server.ts`), not around body reading and authorization.
- `cpu-sample.ts` gives the block's hottest sampled frame, e.g. `; the hottest frame was parse in readPart (state-parts.ts:40)`. It uses JSC's sampling profiler. Draining that profiler costs up to 30 ms a beat, so it is opt-in: `TEND_SAMPLE_MAIN_THREAD=1` in the daemon's environment. Otherwise the watch names no frame.
- `selectOf` decodes a read's lines once, cached by the lines array and its length, and finds a cursor's page in a map. Paging through one read is now one decode. With the 363 MB heap, the longest hold per 64 MB read fell from 260–470 ms to 66–139 ms.

Tests: `main-thread-watch.test.ts` checks that a block during which a long poll is pending but only `boards.present` ran names `boards.present` and not the poll. It also covers holders ranked by held time and the hottest frame. `cpu-sample.test.ts` checks that a native leaf is credited to its caller. `transport-helpers.test.ts` checks that paging decodes once and that a new or grown read decodes afresh. `claude-transcript-pages.test.ts` is the benchmark: every page of a 15 000-row Claude transcript in under 100 ms. It was 370 ms before.

Follow-up, not built: a settled turn still re-reads and re-parses up to 64 MB of transcript. Reading only the appended bytes would remove most of that garbage. After install, the keeper checks the Mac log for fewer than 5 blocks over 1 s an hour. If blocks remain, setting `TEND_SAMPLE_MAIN_THREAD=1` names their frame.

## Comments

- Landed in the commit that carries this ticket (trailer `R-329 · UPK-224`).
