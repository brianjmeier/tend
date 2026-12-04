# For: the daemon goes all in on Effect 4

With Foldkit out, "all in" is the spec's boundary: every async owner under
`apps/daemon/src` on one Effect runtime, while roles, toolkits, `packages/`,
the SDK and the page stay plain. Today's one file using Effect as a finalizer
list is the partial adoption the spec rules out, so the choice is finish or
prune.

## What all-in means, concretely

A rough grep finds 323 hand-coordination lines in 65 non-test daemon files.
The link has 35 of them, and the prototype already ported it.

0. **Foundation (S).** `world-effect`'s context (the world Clock plus the
   microtask scheduler) becomes the runtime's one context. Owners take a scope
   from it instead of calling `ownedBy` per owner. Pin `effect` exactly. Teach
   `check-runtime` the 4.x names (`runForkWith`, `runPromiseWith`,
   `forkDetach`, `callback`). Make it require the reporting wrapper around
   FiberMap and FiberSet runs, because they swallow defects.
1. **Cross-machine (M).** The link (done in the prototype), then `machines/`
   (linking, listings, start) and `phone/` (door, link).
2. **REV-02 (S–M).** The 15 `x = x.then` chains and 10 keyed promise maps
   become one Semaphore-backed `serially` and one FiberMap-keyed single flight
   (palette, gives, attached, asks, home-move, tendies, gate). That answers REV-02.
3. **The rest (L).** turns, runtime, runs, listeners, terminals, downloads,
   models/sign-in, plugins, update, launch-path, compose.
4. **Close (S).** `check-runtime` bans raw AbortController, `withResolvers`
   and timers in daemon code outside `scope/`. After that the gate, not
   discipline, rules out partial adoption.

Size: the link (1,010 lines, one slice) holds about 11% of the
coordination, so the job is roughly 8 to 10 link-sized slices.

## What it buys that plain TypeScript does not

Plain TypeScript can do each of these; Effect makes them the code's shape
instead of a habit. The prototype shows it:

- **A real leak, found by the port.** The old "lost" path never closed its
  outgoing lane. As one Scope, a session lets go of the lane on every exit
  path.
- **Cancellation propagates.** A dropped request cancels through
  `onInterrupt`, a far cancel is `FiberMap.remove`, and stopping is closing a
  scope. The hand-kept `stop`/`stopAll` lists are gone.
- **Liveness is one loop** (`Queue.take` plus `timeoutOption`). Before, it was
  arm, disarm, ping and silent spread across five functions.
- **Hand coordination: 68 → 19 lines**, adapter included.

EFF-06 already names the problem: "spawned ⇒ exit awaited ⇒ group retired"
holds "by convention … not by the code's shape". Pruning keeps that problem.
The prune's own deliverable is a 30-line `Finalizers` class, and REV-02
would add a `serially()` next. Keyed single flight,
interruptible backoff and timeouts would follow. That road ends in a home-made
runtime without interruption, which no agent has seen before.

## Paying the costs

- **Test CPU (about 2.5×).** In absolute terms the slowest test went from
  0.06 s to 0.20 s, far under the 2 s rule. The 17-file set took 50% longer.
  Set a budget before wave 1: the whole suite may run at most about 25% longer
  than today, or the work stops. The flake (1 in 12) is fixed on the spot;
  wave 1 lands only at 0 failures in 50 runs.
- **The scheduler and clock seam.** It is one file, and it honours "IO is
  injected": the world clock drives Effect's sleeps, no TestClock is needed,
  and `clock.pending()` is empty after stop. Guards: only `scope/` may run
  an effect, and a test checks that forked fibers start on a microtask.
- **The silent 3→4 scheduler break.** It was silent in the changelog but loud
  in the suite: 25 of 61 link tests failed. Pin `effect` exactly and upgrade
  only through a ticket that runs the link suite as a canary.
- **Onboarding.** Effect never reaches authoring code. A builder in
  `roles/` or `toolkits/` never sees it. Inside the daemon, the house idiom is
  about ten primitives (Scope, `forkIn`, FiberMap, FiberHandle, Queue,
  Deferred, Semaphore, `timeoutOption`, `raceAll`, `acquireRelease`). The gate
  can allow-list them. The prototype reached a clean tsc after one fix.

## What must be true for this to be right

1. PERF-01 shows acceptable idle CPU and latency on the linked machine.
2. Wave 1 lands within the time budget with no added flake.
3. The owner funds all 8 to 10 slices as one push. The old app reached 35
   Effect files and stayed partial; the rebuild fell back to one. If the
   slices cannot be funded now, prune.
4. Effect 4's API holds; 4.2.0 is young.

## What the evidence does not support

- **No code shrinks:** the link went from 1,010 to 1,030 lines. "Line counts
  are information", and so is this count.
- **Pruning today is clean and cheaper.** One file changes, 17 edge cases
  behave the same, the bundle is 6.9% smaller, 39 MB of dependencies go, and
  the scope tests run about 3× faster.
- **Typed failure, Effect's main selling point, went unused:** every stop
  arrived as a defect through `Effect.promise`.
- **One slice is not proof across owners** (turns, terminals, runs).
- **The flakes are weak signals on both sides:** 1 in 12 for the Effect port;
  7 in 54 against 4 in 54 for the prune.
- **History is against finishing.** Effect has twice stalled here, and its
  main benefit appears only once the migration is complete.

**Lean:** adopt only on conditions 1 to 3, with wave 1 as the last gate. If
any condition fails, prune at once rather than pilot again.
