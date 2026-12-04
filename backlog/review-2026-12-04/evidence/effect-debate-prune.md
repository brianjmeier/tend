# For pruning Effect

**Position.** Remove Effect now. The daemon gets one model, `async`/`await` with `AbortSignal`, under the one scope runtime. Then four small owned primitives pay down the hand-rolled concurrency. That debt is real, but it is not Effect's, and Effect is not the only way to pay it.

## What pruning keeps and loses (proto/prune)

- **Keeps.** Only `scope/daemon-runtime.ts` imports Effect, and only as a finalizer engine. A 30-line `Finalizers` class replaces it with the interface unchanged. 16 of 17 edge probes match. The 17th improves: a late `own` throws "The daemon scope is closed." instead of `AsyncFiberException`. All 536 runtime and compose tests pass unchanged, and check-runtime keeps rules A, B and D.
- **Gains.** The diff is +122/−268. About 39 MB of dependencies go, the bundle shrinks 6.9%, and the scope tests run 2–3× faster.
- **Loses.** Cause's failure/defect split (every stop was a defect anyway), fibers, rule C, and the option to grow into Effect's queues and schedules. That last one is the real loss.

## The 38 / 53 / 13 fold into four primitives

Measured in `apps/daemon/src` without tests: 38 AbortControllers, 53 promise constructions, 13 keyed promise maps and 26 `x.then(work)` chains. They have four shapes:

1. **`serially()`** (REV-02) folds about 15 chains, four of them verbatim copies (`palette`, `gives`, `attached`, `asks`).
2. **`keyed()`** runs one key at a time. It folds `goingBack`, `settling`, `changing`, mail's `chains` and `runs.over`. Today `tendies/index.ts` repeats the same five lines three times.
3. **`joined()`** joins a flight already running for a key. It folds `startingOver`, `relaunching`, `runtime.starting` and `sign-in.starting`.
4. **`Mailbox.take(signal, withinMs)`**, on world timers, is the plain twin of `Queue.take` + `timeoutOption`.

Each is about 20–40 lines. Several pieces already exist: `DaemonScope.child/own`, `ownTask`, world's `sleep(timers, ms, signal)` and `within`, `AbortSignal.any`, and `AsyncDisposableStack`, which the Bun runtime ships (its typing is unchecked). `packages/` (36 AbortControllers, 68 promise constructions) and `toolkits/` can use the same vocabulary. Effect never can, because the spec bars it from the authoring surface. So all-in means two models in the tree for good, and prune means one.

## The port's wins, in plain TypeScript

- **One scope per session:** `scope.child(null)`, with the reader, the outgoing side and the timers handed to `own`. The runtime already has this shape. The link doesn't use it.
- **The "lost" fix:** on main, `lost()` aborts `on.ended` but never closes `on.channel.outgoing`. A session scope fixes that structurally. Effect found it because the rewrite forced the question, and a plain rewrite asks the same one.
- **Liveness as one loop:** `for (;;) { const beat = await beats.take(life, due() - clock.now()); … }` replaces arm/disarm/schedule/ping/silent.
- **Stop means closing the scope:** `ownTask` plus `child` already make the stop lists unnecessary.

## What all-in costs, per proto/effect

- **No smaller code.** The link and its adapter are 1030 lines, against 1010 before.
- **Slower tests.** Test CPU is about 2.5×.
- **A hidden source of time.** The port needs a custom microtask scheduler plus a Clock adapter. Without them, 25 of 61 tests fail silently. That cuts against "IO is injected".
- **Swallowed failures.** `FiberMap` defects are swallowed unless each run is wrapped.
- **Footguns and gaps.** `Effect.promise` passes its signal only when the callback declares a parameter. The gate misses the 4.x names.
- **A weak new flake.** One compose test failed once in 12 runs after the port, never before.
- **Agents write this code, against a new 4.2 API.** His rule is "simple primitives that let us do complex stuff". A plain `Mailbox` reads at a glance. `FiberHandle.run(…, { onlyIfMissing })` does not.

## Concessions

- **The owner leans toward Effect.** The spec calls his preference for expansion "settled". The port meets its gates on ownership, coordination (68 → 19 hand-written lines), cleanup, and tests passing unchanged.
- **Plain TypeScript is unproven on the link.** proto/prune never rewrote the link and didn't touch the 38/53/13. Everything above about a plain link is design, not measurement.
- **Today's code argues against plain TypeScript.** It shows where plain TypeScript drifts. Effect's types force discipline, and primitives only invite it.
- **The port's costs are within his rules.** Its slowest test is 0.2 s, under the 2 s limit.
- **Idle CPU and latency (PERF-01) are unmeasured on both sides.**
- **The foldkit half.** He said "all in on effect and foldkit". With foldkit out, that option can't be had whole. This leans toward prune but doesn't decide it.

## What must be true for pruning to be right

1. **A plain link port matches the Effect port.** Same scope, the 61 tests unchanged, and the lost path closed. Its hand-written coordination outside the primitives is about 20 lines or fewer, against the port's 19, and it adds no hidden scheduler.
2. **The primitives stay small.** All four come in under about 200 lines, and REV-02 folds every copy in one wave.
3. **The gate holds.** check-runtime rejects new hand-written `.then` chains and keyed promise maps outside `scope/`.
4. **PERF-01 or his priorities favor prune.** Either it shows the Effect runtime has a real cost, or he weighs test speed and one model above the port's structure.

If (1) fails, the debt really is Effect's to pay and the spec says go all in. Run (1) first. It is one more prototype, and either outcome ends the partial adoption the spec forbids.
