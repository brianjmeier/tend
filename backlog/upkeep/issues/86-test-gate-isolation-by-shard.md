# UPK-86 — Each test shard isolates its files only when that is measured to pay, and a shard's wall time is its own

ID: UPK-86
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-147 (report 62). The first install with UPK-84's parallel shards (alpha.148) spent 939.6s in tests, against 544.4s for alpha.147. The log gave each shard 850–940s, at 2–3 workers and load 31–41. Brian's target is 2–3 minutes at most, under 1 minute at best.

Measured, not assumed:

1. **The report's per-shard times were not per shard.** A shard that reruns a file waits for every other shard's first run to end, and its wall time was read only after its rerun. So every flaky shard showed the slowest shard's time. Alpha.148's kept timings show when each first run really ended: machines after about 4 minutes, ui 8, examples 10, core 13.
2. **Alpha.148 was the first run with `--timings`.** Nothing was kept yet, so no shard started its slowest files first. Its timings are kept now (`.cache/test-timings/<shard>.json`, refreshed on every pass), so suspect 4 needed no change.
3. **Isolation is a cost for ui and machines only.** `--parallel` implies `--isolate`, which reloads each file's module graph. Per shard at 4 workers (seconds, with summed CPU where measured):

   | shard | load | serial | parallel, isolated | parallel, shared (`--no-isolate`) |
   |---|---|---|---|---|
   | machines | 15–35 | 30.3 (load 15); 193 (load 35) | 52.4 (load 32) | **14.3** (cpu 41); 34.6 (load 31) |
   | ui | 17–19 | 60.1 (cpu 64) | 27.1 (cpu 109) | **17.3** (cpu 71) |
   | ui | 44–66 | 160.5 | 204.5, 2 failures | 170.8, 5 failures |
   | examples | 11–29 | 108.7 (cpu 108) | **71.7** (cpu 178) | 84.5 (cpu 190) |
   | examples | 16–45 | 503.5 | **185.7**, 1 failure | 300.7, 1 failure |
   | core | 8–12 | 313.0 | **131.9** (cpu 405) | 115.5, 2 Pi-lease tests time out |
   | gate (8 workers) | 20 | — | 50.0 | — |

   Shared mode is fastest for ui and machines, and core breaks without isolation. For examples, isolated is faster.
4. **The DOM preload is not the cost.** 60 one-line test files: isolated 2.49s user CPU without `test-dom.ts` against 3.13s with it, shared 0.32s against 0.32s. That is about 10ms per file, so the preload stays global.
5. **Load sizing already had the floor the spec asks for.** `idleCores` never goes below half the cores (8 of 16). At load 31–41 that split into 2–3 workers per shard. Giving the gate every core regardless of load did not help: 359s (stations failed), 281s and 267s at load 36–58, each with 2–3 flaky reruns, against 272s and none for the half-core floor at load 36–41. More workers give each file less CPU, and the CPU-bound model checks then overrun their timeouts. The sizing is unchanged.
6. **Shared mode found a real cross-file leak.** `HtmlShape.test.tsx` "wears Tend's tokens" read `data-appearance` from the document without setting it, so a file before it in the same worker that left `dark` behind failed it. Serial runs share one global too; they passed only by file order.

## What

- `tooling/test-shards.ts` has one table, `isolation`, naming for each target whether its files share a worker's globals and why: `machines` and `ui` run `--no-isolate`, while `core`, `stations`, `examples` and the gate run `--isolate`. Each entry gives the measurement behind it.
- A shard's wall time is its own first run plus its own rerun, measured when each attempt's process ends, not when the slowest shard ends.
- `HtmlShape.test.tsx` sets the appearance it asserts and restores it after.
- Not changed: worker sizing (5 above), the global DOM preload (4 above), and nice for other test runs (no run could measure it: the other builders' load is not under this checkout's control).

## Comments

- Tests in `tooling/test-shards.test.ts`: the isolation table covers every target, gives a reason for each, and puts `--no-isolate` on shared shards and `--isolate` on the rest; a shard that reruns reports its own 15s, not the 105s until the slowest shard ended. Both fail before the fix. `HtmlShape.test.tsx` fails after a file that leaves `data-appearance="dark"` behind, and passes with the fix.
- Full gate on Brian's Mac (five shards, then the gate), never idle: other builders kept the load at 8–66 the whole session.
  - alpha.147 (serial, from the report): 544.4s. alpha.148 (from the report, no timings yet): 939.6s.
  - alpha.148's runner with timings kept: 272.1s (shards 213.7s, gate 58.4s) at load 36–41.
  - Final settings, three runs in a row at load 16–37:
    1. Failed: examples hung (below). Core 201.3s, stations 106.1s, machines 64.5s, ui 67.1s; gate 49.1s.
    2. Passed in 265.9s (shards 217.0s, gate 48.9s), with one flaky rerun: `mobile-project.test.ts` "Android manifest drift refuses the CLI patch…".
    3. Passed in 243.8s (shards 194.8s, gate 49.0s), with no reruns. Core 194.4s, stations 98.4s, machines 58.2s, ui 60.1s, examples 170.3s.
  - Stability is not met: the first closing run failed. Examples printed all 244 files and then nothing more, so Bun never printed its summary. The silence watchdog stopped it at 10 minutes, as designed. Examples ran isolated, as in alpha.148, and none of the eight earlier examples runs this session hung. Which file holds the handle that keeps a worker alive is not known yet.
- Target: met only with an idle Mac, which this session never had. On a quiet Mac the shards' measured CPU (core 405s, examples 178s, ui 71s, machines 41s, gate 225s) needs about 1–1.5 minutes on 16 cores, and `prs/properties.test.ts` (38s alone, a CPU-bound model check in a 120s `beforeAll`) is the longest single file. Under load 36–58 a fair share leaves the gate about 5 cores, so 4–6 minutes is what the scheduler allows.
- The files that fail under load and pass on their rerun, in every closing run with either sizing: `prs/properties.test.ts` (examples), `install-station-types.test.ts` (stations, its `beforeAll` builds a TypeScript program) and `prs-soundness.test.ts` (core). All three are CPU-bound walks or builds with fixed timeouts, and each would be a separate ticket to split or speed up.
- Landed in the commit that adds this ticket. Size: reload (tooling and tests only; `install:local` runs the gate from the checkout).
