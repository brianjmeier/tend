# UPK-84 — The test gate runs each shard's files in parallel, and a flaky file costs one rerun, not the whole gate

ID: UPK-84
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-142 (report 57). `install:local` took 7–13 minutes, most of it the test gate: in alpha.146 core ran 412s, examples 119.5s and gate 300.8s (the gate runs after the shards). Three of four installs that night failed on a single test, and each retry ran all ~9,100 tests again. The keeper later set Brian's target: a gate of 2–3 minutes at most.

Causes found:

1. `runShard` (`tooling/test-shards.ts`) ran one `bun test` per shard, and Bun ran that shard's files one at a time.
2. A failed run left no record, so a retry started every shard again.
3. The largest cause: the shards shared the person's `$TMPDIR`, which on Brian's Mac held 112,358 directories that earlier test runs left behind. Bun's resolver lists every parent directory of what it builds, so every station build listed all 112k entries. `station-hosting.test.ts` took 101s alone (sys 68s) and 11s with an empty `TMPDIR`.
4. The gate held three slow waits: a 130s sleep in `packaged-daemon.behavior.test.ts` (outlasting no deadline in the code), a station loop on `every: "30s"` in `conversation.gate.ts`, and 76 browser pages opened one after another in `mermaid-types.gate.ts`.
5. `conversation-host.test.ts` was one 11,607-line file of 86s, longer than everything around it.

## What

- `runShard` passes `--parallel=<N>`, `--timings=<run> --timings=<kept> --update-timings`. N is sized from each shard's kept timings (`.cache/test-timings/<shard>.json`) so the shards running together use about the idle cores: the core count minus the load average, never under half the cores, at least 2 per shard. The kept timings are refreshed whenever the shard passes, a pass on its rerun included.
- Every attempt runs with a fresh `TMPDIR` under `/tmp`, removed when it ends.
- A hung shard is stopped with all its workers: Bun gives each `--parallel` worker its own process group, so the watchdog kills the whole process tree. SIGINT and SIGTERM to the runner do the same before it exits.
- Failures are read per file (`(fail)` lines, errors between tests, crashed workers), stopping at Bun's closing recap. When every failure Bun counted is named, the failed files run once more on their own, after every shard's first run has ended. A pass there lets the shard pass, and the summary names each test as flaky; a second failure fails the run. A shard that hung, or whose failures Bun did not all name, is not rerun.
- A failed receipt run records the shards that passed in `.cache/gate-passes/<digest>-<ms>.json`. `install:local`'s next run skips those shards when no commit since that run touches their roots, and says so in its log. `--full` ignores them. The "behind origin/main" refusal stays (pulling is not a documented automatic step), so after a manual `git pull` the retry reuses the passing shards.
- `conversation-host.test.ts` is split into four files around one fixture module (`test-support/conversation-host-world.ts`); the longest now runs 45s alone. The gate's three slow waits are gone (8s cleanup outlasting the daemon's 6s shutdown deadline; a `1s` loop; concurrent per-type browser tests).
- Not changed: skipping the native build. Every install writes its version into `native/tend-shell/Cargo.toml` and `tauri.conf.json`, so `native/` always changes and the binary carries the version.

## Comments

- Tests in `tooling/test-shards.test.ts`: `--parallel`/`--timings` flags and worker sizing; failures named per file and stopped at the recap; a pass on rerun reported flaky and the shard passing; a second failure failing the run; no rerun for unnamed failures or a missing summary; reruns waiting for every first run; a fresh TMPDIR per attempt, removed after, seen by a real `bun test`; a real hung `bun test --parallel` stopped with its workers. `tooling/release/local-channel.test.ts`: a retry skips shards that passed in a failed run since the last receipt unless a later commit touches them; older records and `--full` are ignored. All fail before the fix.
- Wall time, measured on Brian's Mac while other builders ran their own suites (load average 12–67, so every number is contended):
  - The gate: 300.8s in the report. 134s with parallel files only. 44–54s after the three waits went. 122s, 181s and 143s in the three closing runs at load 40–67.
  - The five shards together: 1,110s before the change under the same kind of load (412s in the report). 401s with parallel files. 305–538s after the fresh `TMPDIR`.
  - `station-hosting.test.ts`: 101s before, 11s after. The `ui` shard alone: 53–170s before, 14.8s after.
- Stability: the gate passed all three closing runs. The five shards passed two of three (660s and 667s from start to finish). In the third, two files failed twice: `install-station-types.test.ts` (its `beforeAll` builds a TypeScript program, 10s when the machine is quiet) and `remote-source-publication-authority.test.ts` ("crosses 300 generations": 300 durable issue/accept/retire rounds against a 30s limit). Both also fail run alone at load 36, so parallel workers did not cause them. Files that passed only on their rerun in the closing runs: `SessionSurface.test.tsx` (deep history window), `properties.test.ts`, `prs-trace.test.ts`, `grant-journal.test.ts`, `mobile-streaming-performance.test.ts` (a 1.5s budget) and `runtime-resources.behavior.test.ts`.
- Target not reached under this load: Brian's 2–3 minute gate holds only on a quiet machine (44–54s). The files that still hold the time: `remote-source-publication.test.ts` (36s alone, real daemon restarts), `conversation-host-surface.test.ts` (45s alone), `worker-station-continuation.test.ts` (real station activations), `properties.test.ts` and `prs-trace.test.ts` (model walks over every PR state). Each is a candidate for its own split.
- Landed in the commit that adds this ticket. Size: reload (tooling and tests only; `install:local` runs the gate from the checkout, so the next install uses it with no app update).
