# CS-17 — A SIGTERM during a discovery pass exits 0, not 1

ID: CS-17
Status: ready-for-agent
Type: bug
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [Core stability](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: headless run of main 615df5b3, 2026-09-23 (runbook §8.6)
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

A SIGTERM that arrives while a context discovery pass is in flight logs
`Shutdown did not finish cleanly.` with an `InterruptedException` from
`context-discovery-worker-client.ts:175`, and the daemon exits **1**. The drain
did exactly what it should: it interrupted the discovery job it owned. Reporting
that interruption as a failed drain turns an ordinary stop into an unclean exit.
The shell supervisor, launchd and the fault harness all read exit 1 as a crash.

- `invokeContextDiscoveryWorker`
  (`apps/daemon/src/contexts/context-discovery-worker-client.ts:169-175`) runs
  the job with `runtime.runPromise` and rethrows through `raised()` (`:166`,
  `Cause.squash`). When the runtime is disposed mid-job, the interruption comes
  out as a plain rejected promise carrying an `InterruptedException`.
- Its callers await that promise outside Effect (`context-discovery.ts:1413`,
  `:1443`; `context-build.ts:286`; `context-source-build.ts:119`). The
  interruption therefore re-enters its owner as a failure and not as an
  interruption. The runtime forgives interrupted-only exits of its own fibers
  (`apps/daemon/src/runtime/daemon-runtime.ts:163`, `:189`), but this one has
  lost its cause by the time it gets there.
- `createDaemonShutdown`
  (`apps/daemon/src/bootstrap/daemon-sidecar-lifecycle.ts:139-140`) reports the
  first owner failure and exits 1. The report is
  `daemon-sidecar.ts:247` ("Shutdown did not finish cleanly.").

This was seen once in the run. The daemon log that held it was overwritten by
the later runs, so the runbook line is the record. The path above is what a
reproduction must pin.

## Outcome

A signal-driven shutdown that interrupts in-flight discovery, build or
captured-source jobs exits 0 and logs no failure. A job that genuinely fails
during the drain still exits 1.

## Acceptance criteria

- [ ] A daemon-sidecar or hosting test starts a discovery pass that is blocked
  in the worker, triggers the shutdown, and observes exit code 0 and no
  "Shutdown did not finish cleanly." report. It fails on main today. Proof:
  that test, for example beside `daemon-sidecar.test.ts`, using a worker stub
  that never answers.
- [ ] The interruption keeps its cause across the promise boundary. Either the
  callers stay in Effect, or `invokeContextDiscoveryWorker` rejects with a
  value the owner treats as interruption. Proof: a unit test on the client that
  disposes the runtime mid-job and asserts the rejection is recognized as an
  interruption.
- [ ] A drain in which an owner genuinely fails still exits 1. Proof: the
  existing `createDaemonShutdown` tests stay green.
- [ ] `bun run check-runtime` stays green.
