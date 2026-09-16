# REL-02 — The alpha gate runs in minutes, not half an hour

ID: REL-02
Status: ready-for-agent
Type: task
Priority: high (Brian, 2026-09-15: "tests cannot take that long")
Created: 2026-09-16
Blocked by: none
Spec: none (releases has no spec; the gate is described in `docs/reviews/2026-09-15-alpha30.md`)

## Problem

The only gate an alpha has is the whole-tree `env -u CLAUDECODE bun test`
(CI runs no unit suite — see `docs/reviews/2026-09-15-alpha30.md`). At
`4a4dabff` it took **2,116 s** for 5,802 tests across 514 files; at
`f710c52c` (alpha.31) it was still running after 20 minutes. Every install
waits on it, so a same-day fix-and-install cycle costs half an hour of wall
clock per attempt, and reviewers skip it and run the suites they touched.

Bun runs every file in one process, one after another. The time is not the
assertions; it is the handful of tests that wait on real clocks, real
subprocesses and real file trees:

- the packaged-daemon gate (~2 min, a real daemon binary started and spoken to);
- `apps/daemon/src/machines/remote-hosting.test.ts` "sync and activation share
  the same inclusive 4,096-file bound" (~35 s: writes 4,096 files, twice);
- `remote-source-publication-authority.test.ts` "bounded authority crosses 300
  generations", "near-limit … 1 MiB grant file", "all 256 peers retain 256
  descriptors" (5–30 s each; they time out first whenever the machine is loaded,
  which is what a reviewer's machine always is);
- the templates test "keeps every call to action out of an agent's tools"
  (2.8 s alone, 5 s cap — flaked under load on 2026-09-15);
- fixture-heavy view suites that build a DOM per test through the
  `test-dom` preload.

## Outcome

- `bun run test` completes the whole tree in **under 5 minutes** on the
  laptop, and reports which files took longest (`--timeout` stays; a
  per-file duration table in the output or a `tooling/test-durations.ts`).
- The slow tests are split by what they need: the packaged-daemon gate and
  the real-tree bounds become `test:gate` (run before a bump, not on every
  `bun test`); clock-driven waits move to `TestClock` / injected `wait` (the
  house rule in `backlog/effect-runtime`); the 4,096-file bound is proven
  once with the bound injected, not with 4,096 real files.
- The tree runs sharded: `test:core`, `test:ui`, `test:examples` in parallel
  processes (a `tooling/test-shards.ts` that spawns one `bun test` per shard
  and merges the summaries), since Bun has no in-process parallelism.
- CI runs the shards on every PR so "green" means the suites, not only the
  fault harness and the streaming benchmark.

## Evidence to gather first

Run the suite once with per-file timing (`bun test --reporter=junit` or a
`preload` that stamps `beforeAll`/`afterAll` per file) and attach the top 30
files to this ticket; the split above is a reading of the 2026-09-15 logs,
not a measurement.

## Comments

Written during the alpha.31 install (2026-09-16), while the gate ran beside
a Tauri build. See `docs/reviews/2026-09-15-alpha30.md` for the last measured
run.
