# REL-02 — The alpha gate runs in minutes, not half an hour

ID: REL-02
Status: ready-for-agent
Type: task
Priority: high (Brian, 2026-09-15: "tests cannot take that long")
Created: 2026-09-16
Project: releases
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
  `bun test`); every clock-driven wait takes its time as an injected
  dependency and the test fast-forwards it (the rule below); the 4,096-file
  bound is proven once with the bound injected, not with 4,096 real files.

## The rule for time (Brian, 2026-09-16)

A test that waits for a real timeout to elapse is the defect, not the
timeout. Time is a dependency of the code that waits, so it is handed in
like any other: the owner takes `now: () => number` and
`wait: (ms, signal) => Promise<void>` (or Effect's `Clock` where the owner
is an Effect owner), defaulting to the wall clock in production, and the
test hands in a controllable clock and advances it. **True dependency
injection only — no Bun or Jest timer mocking, no `setSystemTime`,
no patched globals.** The tree already does this in places
(`runtime/liveness.ts`, `runtime/daemon-log.ts`, `machines/
remote-machine-supervisor.ts`, `machines/remote-source-publication-relay.ts`,
`transport/answer-frames.ts`, `state/state-document-store.ts`,
`packages/renderer/src/shell/clock.ts`); the work is to find every wait that
still reads the wall clock and give it the same seam. One shared test clock
(a `now` that only moves when the test says, and a `wait` that resolves when
`now` reaches its deadline, in `packages/protocol/src/timers.ts` or beside
`tend/testing`) so each suite does not invent its own.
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

2026-09-16, stage 2 review: `bun run test:gate` exists and runs every
`*.gate.ts` file (Bun runs such a file only when named, never on a plain
`bun test`); its first member is `apps/daemon/src/transport/daemon-server.gate.ts`,
the real 22 s proof that Bun honours `idleTimeout: 0`. The packaged-daemon
gate and the real-tree bounds are still on the plain run; moving them is
the ticket's next slice.

2026-09-16, stage 3 (the split): `bun run test` is `tooling/test-shards.ts`,
one `bun test` per shard (core 223 files, ui 129, examples 97) spawned in
parallel, output streamed under the shard's name, summaries merged; it
refuses (exit 2) when a test file belongs to no shard and is not in the
gate. `bun run test:gate` is the gate target: the packaged daemon, the
real-socket fault harness, the runtime-resources cycle, the streaming
benchmark, the phone home sidecar, and every `*.gate.ts`. Measured in the
sandbox at this commit: **462.5 s wall clock** for 6,208 tests across 449
files (core 462.5 s is the long pole; ui 78.9 s; examples 55.0 s), against
1,051 s for the plain run at `540fff6`. The 124 failures are the sandbox's
environment set (no sshd, no Bun 1.4.2 runtime cache, root reads anything),
identical when the failing files run alone and sequentially. Under the
parallel run two more failed that pass alone — `file-editor.test.tsx` (2)
and `walking-skeleton` (1) — contention, to watch. Core is now 75 % of the
wall clock; the next second comes from splitting core or from its own
remaining real-tree suites. CI runs the shards on every pull request
(`.github/workflows/tests.yml`).

2026-09-23, landing pass (#230 at `4f120119`, main `e35a31b0` merged in).
Each target alone, the same sandbox, main then the branch: core 494.8 →
164.6 s, contexts 958.8 → 161.3 s, machines 265.1 → 62.1 s, ui 61.1 →
38.5 s, examples 48.5 → 35.4 s, gate 37.5 → 62.8 s (two more files).
Longest shard plus the whole gate: 996 s → 227 s (3.8 min). Three
consecutive `bun run test` runs: 194.6, 209.0 and 190.1 s, each with only
the eight sandbox failures that main has too, and the two contention
tests Brian named (file-editor, walking-skeleton) passing every time.
Four more fixes came out of the runs: two fixture races that main also has,
and a 20 s workload budget for the real-script provision suites. They are
listed in `.scratch/rel-02/2026-09-23-removed-tests.md` §6. Evidence is in
`backlog/releases/evidence/2026-09-23-rel02-fast-suite/`.

2026-09-23, open blocker (branch `claude/rel02-fast-gate-linear`). The
branch still raises one wait, so REL-02 is not done and its PR cannot go
in as done. Kit `packages/kit/src/tip.test.tsx` waits for the tooltip with
`waitFor(…, { timeout: TIP_DELAY_MS + 1_500, interval: 20 })`, which is
1.9 s against testing-library's 1 s default. The branch added it to
replace main's fake timers, which are banned. The file is frontend code,
so under D-04 Fable changes it. Either wait for the popup with no budget
of its own (a MutationObserver on `document.body`, bounded by the case's
5 s), or prove the 400 ms default through `TipDelayContext`'s default
value and prove a short stood delay on the real clock. The PR body names
this as an open blocker until Fable's change is on the branch. Ledger:
`.scratch/rel-02/2026-09-23-removed-tests.md` §7.5.

2026-09-23, linear landing (branch `claude/rel02-fast-gate-linear` at
`c86cec30`, no merge commits since `e35a31b0`). Each target alone on the
shared 4-CPU sandbox, plain main `e35a31b0` against the branch: core 513.7
→ 174.1 s, contexts 981.7 → 202.4 s, machines 210.3 → 59.9 s, ui 65.2 →
42.4 s, examples 51.8 → 41.7 s, gate 40.5 → 65.6 s (two more files).
Longest shard plus the whole gate: 1,022 s → 268 s (4.5 min). Two
consecutive `bun run test` runs, all five shards on the same 4 CPUs at
1-min load 4 → 10: 304.2 and 295.0 s. Every run fails only the eight
root-sandbox cases and the 15 macOS-only packaged-daemon cases, each
failing with the same name on main. Main also failed two 5 s timeouts
(Pi RPC scope, tend-view-runtime) that pass on the branch. The raised
provision budgets of the landing pass are gone (ledger §7). The kit
`tip.test.tsx` wait above is still open. Evidence is in
`backlog/releases/evidence/2026-09-23-rel02-fast-suite/`, replaced at
this head.

2026-09-23, the tip wait closed and the relay grace settled (branch
`claude/rel02-fast-gate-linear`, code head `5762f556`, no merge commits
since `e35a31b0`). The open blocker above is closed. `tip.test.tsx` has no
`waitFor` budget left, and `TIP_DELAY_MS + 1_500` appears nowhere. The Tip
owns its delay on the kit's injected timers, and its 8 cases step a manual
clock in 0.59 s. The relay's workerd grace stays at 1 s, because workerd
takes no injected clock and 100 ms lost the auth race in 4 of 8 loaded
runs. The grace case now waits only what is left of the grace after the
suite's other cases, and it has no budget of its own. The Bun host still
proves the grace exactly on its clock. Local CI, each job alone: ui 1890/0,
examples 1399/1, core 2051/2, `check-types` and `check-deps` exit 0. Every
failure also fails on plain main `e35a31b0` with the same name. Evidence is
`05` to `07` in `backlog/releases/evidence/2026-09-23-rel02-fast-suite/`
(see its README).

### Historical planning-branch notes carried from 242d0cac4

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **in-progress — shards on main; PR #230 carries the rest, with conflicts and Brian's merge gates open** (launch-critical).
Ranked **#7 (P0)** in the 2026-09-22 prioritization.
Assignment: M · Sonnet 5 · high effort — Landing #230: resolve three conflicted files, fix two contention tests without timer mocks, and measure. It is bounded, but it is test-infrastructure work where a wrong fix hides a flake, so sonnet runs at high effort.

Out of date:

- The shard runner and `test:*` scripts are already on main (`tooling/test-shards.ts`, landed with #226), so the ticket's split is half done. PR #230 carries the rest: the injected clock, the lean discovery worker and the per-file duration table (`09f0a09d`).

Definition gaps:

- Brian's merge gates on #230 are the real acceptance: the whole pipeline under 5 minutes (7 minutes at most), measured once at the merged head, and the two parallel-run contention failures (`file-editor.test.tsx`, `walking-skeleton.test.ts`) fixed. Neither is written on the ticket yet.

Proposed acceptance criteria:

- [ ] `bun run test` plus `test:gate` finish under 5 minutes at the merged head, with the timing recorded on the ticket.
- [ ] `file-editor.test.tsx` and `walking-skeleton.test.ts` pass under the parallel shard run.
- [ ] The per-file duration table is produced by the tooling that #230 adds.

Open PR [#230](https://github.com/brianjmeier/tend/pull/230): conflicts with main (tooling/test-shards.test.ts, apps/relay/relay.test.ts, package.json); Brian's merge gates are unmet — two parallel-run contention failures and one measured run under 5 minutes.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Sonnet 5 to Opus 5.5 at the same effort.

2026-09-23 — Flaky timer test for the no-wall-clock rule:
`apps/daemon/src/sessions/board-presence.test.ts` "a hand leaves > the sweep
timer runs only while hands are on" (line 198) sleeps a fixed real 20 ms
while a sweep commits to disk. It failed once in a core shard run and passed
3/3 in isolation. On main (`615df5b3`) under 6 CPU spinners and an fsync
writer it failed 8 of 15 runs, always at the same assertion:

> board-presence.test.ts:206 expect(w.viewersOf("sess-plan")).toBeUndefined(), received the phone hand
> Cause: the test waits a fixed real 20 ms for a sweep whose commit fsyncs through the state writer.

It must be rewritten on the injected clock as part of this ticket's
no-wall-clock rule (PR #230). Also listed on
[CS-12](../../core-stability/issues/12-full-suite-in-minutes.md).

2026-09-24 — The reviewed TestClock, lean discovery worker and sharded-gate code landed through
PR #375, a linear replacement for #309. At the exact current-main replay head, focused tests,
`test:gate` (39 pass, 8 platform/soak skips), types/dependencies and desktop/mobile/sidecar
builds passed. The one native route-pattern failure reproduced on exact main. The whole-tree
plain `bun test` was stopped after 18 minutes while advancing, and the sharded run was stopped
past seven minutes because another full Bun suite was running concurrently on this Mac. The
current-main, uncontended under-five/seven-minute measurement remains open; this ticket stays
ready-for-agent until that proof is recorded. The [replay evidence](../evidence/2026-09-24-rel02-fc045/README.md)
separates code failures from host/load and baseline failures.

> *This was generated by AI during triage.*

### 15 December 2026 — What remains to measure, including [CS-12](../../core-stability/issues/12-full-suite-in-minutes.md)

The tip wait closed on 23 September. The old shard scripts and `test:gate` are
no longer the gate. [The landing checks](../../../docs/agents/landing.md#the-steps)
run types, dependencies and `bun run test`. That last command runs the suite and
then the lane tests. [The runner](../../../tooling/test-parallel.ts) chooses
how many files to run at once. The 22 runner and channel tests passed during
triage, but they do not time the full run.

On a clean main revision on the Mac, without another suite or install, record
the commit, Bun version, worker counts, results and elapsed time for the whole
`bun run test`, including the lane. The target is under five minutes, seven at
most. Keep the twenty slowest files and what each waits on with the result.
If changes are needed, compare before and after under the same conditions.
Do not skip tests or raise timeouts. [Time a timeout alone](../../../docs/agents/rules.md#tests)
and fix what makes the test slow.
