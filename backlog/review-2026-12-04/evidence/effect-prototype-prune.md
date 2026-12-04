# Prototype: prune Effect (worktree proto/prune, commits 5b03cabfd, 17c930437)

**Verdict: pruning is clean.** Effect is used in one file and only as a scope and finalizer engine. Nothing typed, scheduled or streamed depends on it.

## Numbers
- `daemon-runtime.ts`: 199 → 222 lines. A 30-line `Finalizers` class replaces `Scope`/`Exit`/`Cause`/`Runtime`. The interface is unchanged.
- `check-runtime-ownership.ts`: 467 → 405. Its test: 355 → 292. `check-boundaries.ts` 276 → 274, and its test 621 → 579.
- Whole diff: 10 files, +122 / −268.
- `node_modules/effect` is 34 MB. Its deps fast-check (4.6 MB), pure-rand and @standard-schema are used only by effect (per bun.lock). About 39 MB of 563 MB goes.
- The compiled daemon contains Effect today (106 effect modules in the bundle). Minified `tend-daemon.ts` goes from 1,860,817 to 1,732,237 bytes (−6.9%). The page never imports effect.
- Scope tests: 363–574 ms → 159–181 ms.

## Behavior
- A probe ran 17 edge cases on both versions: error order and nesting, dedupe, admission throw, told-first and drain order, boot interrupt, `unsettled`, late own. Output matches with one exception: an `own` handed to a layer that already drained. The old code ran the stop and then crashed with Effect's `AsyncFiberException`. The new code runs the stop and throws "The daemon scope is closed."
- All runtime tests and the daemon tests that compose it (536) pass unchanged.

## Checks
- `check-types`, `check-deps` and `check-runtime` are green. check-runtime now covers rules A, B and D.
- tooling + apps/pack + scope + `main.test.ts`: 143 pass, 2 fail.
- compose `-t stop|drain|shutdown|interrupt`: 43 pass, 2 fail.
- Failing before and after on this Linux box: GNU tar `--options`, socket "broken" vs "unreachable", own/hook/install tests.
- Clock-stepping flakes under load, measured interleaved: review-loop "marked ready exactly once", the isolate listener, "timing stands across a stop and a start". They failed 7 of 54 times on the new code and 4 of 54 on the old. Not conclusive, but look at them before landing.

## What is lost
- Cause's defect/failure split. In practice nothing: every stop came through `Effect.promise`, so every failure was already a defect.
- Structured scopes: `Exit` passed to finalizers (always `Exit.void` here), fiber interruption, `Scope.extend`. None were used.
- The option to grow into Effect queues, semaphores and schedules. REV-02 should go to a plain `serially()`.
- Rule C (`Effect.promise`/`Effect.async` as a boundary). `ownTask` together with rules A and B covers foreign work.

## check-runtime decisions
- Kept, because they apply to ownership in general:
  - one runtime: only `main.ts` calls `createDaemonRuntime`
  - A: no silenced drain
  - B: every bare `void` has an owner
  - D: bootstrap installs both process handlers
- Dropped, because they were about Effect: the run*/fork*/ManagedRuntime/Layer patterns, rule C, and check-boundaries' "effect stays in the daemon" rule. Its tests were repointed to the mermaid/dagre rules.

## AGENTS.md (edited)
```diff
-- Effect lives inside the daemon, where concurrency, typed failure, resources,
-  schedules, or streams are real. Ordinary TypeScript for plain data and pure
-  transformations, and never on the authoring surface. A daemon owner takes a
-  scope from the one runtime and brings foreign work in through the adapter;
+- The daemon is plain TypeScript: `async`/`await`, an `AbortSignal` where
+  work can be cancelled, no execution library. A daemon owner takes a scope
+  from the one runtime in `apps/daemon/src/scope` and hands its background
+  work to that scope (`ownTask`); a scope's close, retire or stop is never
+  silenced, and a bare `void` has an owner for its failure.
   `bun run check-runtime` is the gate.
```
`rebuild.md` (edited): drop "Effect only inside the daemon." and the "one Effect runtime" phrase.

## Backlog (proposed, not edited)
```diff
 backlog/effect-runtime/spec.md (append)
+## Decision (2026-12-04)
+Removed. One file used Effect, as a scope engine; plain TypeScript keeps its
+behavior. The guidance is revised in AGENTS.md; check-runtime keeps rules A, B, D.
 backlog/README.md
-| EFF-04 … | ready-for-agent |   -> wontfix (removal won)
-| EFF-05 … | ready-for-agent |   -> done (removal path)
-| EFF-06 … | ready-for-agent |   -> wontfix
 REV-02: answered: a plain serially() in apps/daemon/src/scope.
 CS-02: rule C retired with Effect.
```
Still open: `bun install` to settle bun.lock (not run).
