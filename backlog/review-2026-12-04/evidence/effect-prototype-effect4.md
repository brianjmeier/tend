# Effect 4 prototype: daemon runtime + the cross-machine link

Built in a scratch worktree of this session on the branch `proto/effect` (commits `101450e00`, runtime, and `dafa88587`, link), with its own install of effect 4.2.0; the branch was not pushed.

## Numbers
- **Lines.** Link source: 1010 before. After: 881 in the link plus 149 in the new adapter `apps/daemon/src/scope/world-effect.ts`, so 1030. That is flat.
- **Hand-written coordination lines** (AbortController, AbortSignal.any, abort listeners, new Promise, Promise.all/race, clock timers, waiter sets, `.catch` fire-and-forget): 68 before. After: 12 in the link (4 are the watch/away registrations of the interface, 1 is the unchanged `reachedAgain`) plus 7 in the adapter, so 19. These became 71 lines of Effect primitives: Scope, raceAll, timeoutOption, Deferred, Queue, FiberHandle, FiberMap, Stream.callback.
- **Tests, no expectation edited.**
  - Link file: 61/61 pass.
  - Link file plus 14 machines files plus the 2 scope files: 404/404 pass.
  - tests/acceptance/daemon, tracer/machines and tracer/far-worktree: same pass/fail as before.
  - Full compose.test.ts (594 tests): the same pre-existing failures, and these also fail on main in this sandbox (tar, dot-folder, listener timing).
  - One link-heavy compose test ("a watcher on devbox … on its minute") failed 1 of 12 isolated runs after the port and 0 of 12 before. It is weak evidence that the port made it flakier.
- **Test time** (5 runs each):
  - Link file: about 0.28 s before, about 0.80 s after (about 2.8×).
  - The 17-file set: 1.67 s before, 2.48 s after (+50%).
  - Summed test bodies (junit): 0.20 s before, 0.50 s after. Slowest test 0.06 s before, 0.20 s after. That is still far under 2 s.
  - Importing `effect` alone costs 60–240 ms per process.

## API breaks, 3 → 4
- `ExecutionStrategy` is gone. Use `Scope.make("parallel")`.
- `Scope.CloseableScope` is now `Scope.Closeable`.
- `Cause.failures` and `Cause.defects` are gone. Use `cause.reasons` with `isFailReason` and `isDieReason`.
- `Effect.runtime` and `Runtime.run*` are gone. Use `Effect.run*With(Context)`.
- Renames: `catchAll`→`catch`, `catchAllCause`→`catchCause`, `async`→`callback`, `fork`/`forkDaemon`→`forkChild`/`forkDetach`, `Option.fromNullable`→`fromNullishOr`, `unsafeX`→`xUnsafe`.
- **Silent break:** the default scheduler now starts forked fibers on a macrotask (setImmediate); 3.x used microtasks. With the default, 25 of 61 link tests fail. A microtask `MixedScheduler` has to be provided.
- **Footgun:** `Effect.promise` passes its AbortSignal only when the callback declares a parameter (`evaluate.length !== 0`).
- **Our own gate:** `check-runtime-ownership` lists 3.x names. `runForkWith`, `runPromiseWith`, `forkDetach` and `callback` would slip past it in daemon code, so it needs updating.
- Type errors were few: tsc was clean after one fix.

## The manual clock
The world's clock drives Effect's timers deterministically and no TestClock was needed. `world-effect.ts` provides an Effect `Clock` built on `world.clock.setTimeout/clearTimeout`. An interrupted sleep disarms its world timer, and `clock.pending()` is empty after stop. This fits "IO is injected through world". The price is a custom scheduler: Effect's own scheduling is a second hidden source of time.

## What got clearer
- A control-lane session is one Scope. The lane is let go on every exit path. The old "lost" path never closed its outgoing; now it does.
- Liveness is one loop (Queue.take with timeoutOption) instead of arm/disarm/schedule/ping/silent spread across five functions.
- Stopping is closing the scope instead of hand-maintained `stop`/`stopAll` lists.
- A dropped request cancels through `onInterrupt`, and a far cancel is `FiberMap.remove`.
- Backoff is a sleep raced with the redial queue.

## What got harder
- Generator code that leans on knowing raceAll, forkScoped, FiberHandle `onlyIfMissing` and Stream.callback.
- Stack traces run through fibers.
- Scheduler semantics are invisible in the code.
- Defects inside FiberMap/FiberSet are swallowed unless each run is wrapped explicitly. I had to add `reporting` for that.
- Onboarding cost is real.
- Two behaviour changes I chose:
  - A synchronous throw in `served.call` is now a failed answer.
  - The "lost" path now closes its outgoing.

## Recommendation
Lean: **continue the migration**, but on conditions. It meets the spec's gates on ownership, bespoke coordination (68 → 19 hand-written lines, counting the adapter), cleanup and tests passing unchanged. It does not shrink code, and it costs about 2.5× in test CPU plus a scheduler/clock seam.

Conditions:
1. Make `world-effect`'s context (world Clock and microtask scheduler) the daemon runtime's one context, so owners take a scope from it instead of calling `ownedBy` per link.
2. Update the runtime gate for 4.x names.
3. Measure idle CPU and latency (PERF-01) before EFF-02.

If test time or that flake is unacceptable, the evidence for pruning is the cost, not the design.

## diff --stat
```
 apps/daemon/src/link/index.ts           | 1097 ++++++++++++++-----------------
 apps/daemon/src/scope/daemon-runtime.ts |   27 +-
 apps/daemon/src/scope/world-effect.ts   |  149 +++++
 bun.lock                                |   10 +-
 package.json                            |    2 +-
```
Checks run: check-types clean; check-deps passes; the touched test files listed above.
