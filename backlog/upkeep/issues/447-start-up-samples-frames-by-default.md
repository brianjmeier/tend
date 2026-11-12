# UPK-447 — Start-up samples the main thread by default, and a block names its three hottest frames

ID: UPK-447
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-620 (report 322). On alpha.250 the devbox froze its main thread four times in the 40 s after start-up: 1050 ms with nothing named, 1794 ms around a 119 ms state document write, and 1639 ms and 1229 ms while the boot revives of two small sessions were in flight. Every line said "no frame was sampled". The JSC sampler (`runtime/cpu-sample.ts`) ran only with `TEND_SAMPLE_MAIN_THREAD=1` (`daemon-sidecar.ts:422`), so three install rounds (R-603, R-608, R-618) could not point at code.

## What

- `sampleWindows` in `cpu-sample.ts` runs the sampler for the first 5 minutes after start-up and for 60 s after any block over 1 s, with no setting. `TEND_SAMPLE_MAIN_THREAD=1` keeps it on always. `jscProfiler` drives `bun:jsc` `profile()` at a 1 ms interval: it can stop, which `startSamplingProfiler` cannot.
- A block report names the top 3 frames with sample counts: "; the hottest frames were readPart (state-parts.ts:40) ×12, presentBoard (boards.ts:120) ×5, parse in load (store.ts:9) ×2". While sampling runs, blocks over 200 ms are reported too, so every start-up block over 200 ms names a frame. Otherwise the threshold stays at 1 s.
- Overhead, measured on this Mac (M-series, Bun 1.4.2): about 150 samples/s; a drain of 250 ms of 60-frame-deep stacks takes 2.4 ms. Busy CPU: median 1877.5 ms against 1867.5 ms without sampling, 12 alternating runs each (0.5%). Idle: +10 ms of CPU per 4 s (0.25% of a core). Both are under the 2% bar. The old default interval drained 17 ms a beat, which is why UPK-224 made it opt-in.
- Reproduction: a devbox-shaped fixture did not reproduce the freeze. It had 1,939 conversation folders (12.6 GB of generated pi transcripts, lognormal around 4.8 MB, capped at 150 MB), 546 handoff files up to 60 MB, an 8.3 MB parts state document with 42 live and 1,897 archived sessions, two cut-off sessions (1.1 MB and 0.5 MB) boot-revived through fake-pi, and a simulated client reconnect. The real local daemon start-up never held the main thread over 33 ms after module load. "conversations reconciled" took 429 ms but async, "state writer opened" 137 ms, the heap peaked at 124 MB. Start-up only lists the conversation folders' names (`conversation-host.ts` `reconcileLaunchFiles`, `process-groups.ts`), never their contents, so the folder count is not the cause. What the fixture lacks is the devbox's real stations doing their first loop passes and presents over a heap of about 2 GB. The default sampling names the frame on the devbox's next start-up for the follow-up.
- Tests: `cpu-sample.test.ts` (injected clock, fake profiler) covers sampling for the first 5 minutes with no setting and off after, on for 60 s after a block, and the top 3 frames with counts. `main-thread-watch.test.ts` covers the frames in a block report, a block over 1 s asking for the next minute, and the 200 ms threshold while sampling. `boot-devbox-shaped-state.test.ts` boots the real conversation host over 1,900 archived conversations with transcripts (sizes scaled down to 4 KB–2 MB) and boot-revives two cut-off ones: no main-thread stretch reaches 200 ms (16 ms here; a 300 ms busy loop added to `bootReconcile` fails it at 302 ms).
- `main-thread-watch-gc.test.ts` failed on untouched main when it ran after `apps/cli/src/mcp.test.ts`. `heapSize()` reports heap capacity, and the earlier tests left about 48 MB free, which 200k rows fit inside. It now makes 600k rows and keeps them alive until the hold ends.

Size: install. After install, Upkeep re-reads the devbox log for the first minutes after start-up. The goal is no start-up block over 200 ms, and every remaining one names its three hottest frames.

## Comments

- Landed in the commit that adds this ticket.
