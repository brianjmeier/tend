# UPK-387 — Reloading a station while its loop pass runs no longer crashes the daemon on an unhandled AbortError

ID: UPK-387
Status: done
Type: bug
Created: 2026-11-08
Project: upkeep

## Why

R-524 (report 286). At 22:14:09.904 UTC on 8 Nov the dev-brian daemon (alpha.228) logged "Fatal unhandled rejection; draining the daemon and exiting 1. AbortError: The operation was aborted." It came 0.5 s after the Mac published Pantry, and every agent program on the devbox went down with it.

The promise that rejected unhandled was Pantry's background database job (`startJob` / `goldenJob` in `examples/stations/brian/stations/pantry/pool.ts`). A loop pass starts these jobs, and they outlive it. Reloading Pantry interrupts the loop's `foreignPromise`, which calls `controller.abort()` (`apps/daemon/src/runtime/foreign-work.ts:87`, the `abort@[native code]` frame in the Effect run loop). `forward` in `loop-host.ts` passes that DOMException on to the pass signal. That kills the job's commands, and the job then records the outcome with a pool write. `stoppableStore.write` (`pantry/station.ts`) refused the write with `throwIfAborted()`, which rethrows the pass's own AbortError. Nothing awaits the job promise in `jobs`, so the rejection went unhandled. Its stack holds only daemon frames, so `containFailure` could not trace it to a station, and the daemon drained. The second AbortError at 22:14:11 matches a second job whose command took longer to die. The earlier fatal on 2026-10-23 15:43:29 could not be checked against a publish from this Mac.

R-523's pass handle (`passBoundTend`) had the same failure mode. A Tend call the pass never awaited rejected with `StoppedPassError` on every stop.

## What

- Pantry: a refused pool write after the stop is `PassStopped("writing the pool")`, and a background job that ends on `PassStopped` settles quietly (`inBackground` in `pool.ts`). Any other job failure is rethrown as before.
- Pass handle: a call abandoned by the stop is marked handled. A caller that awaits it still gets the `StoppedPassError`, and an un-awaited call no longer raises an unhandled rejection. `StoppedPassError` now names its station.
- Backstop: `passStops()` (`apps/daemon/src/stations/pass-handle.ts`), owned by station hosting and handed to every loop host, records each pass's abort reason (stop, reload and the 10-minute deadline). `containFailure` reports a rejection whose reason, or a cause up to four levels deep, is a stopped pass's abort reason or a `StoppedPassError` against that station ("the "<station>" loop pass was stopped while work it did not await was pending; that work ended with the stop"). It does not drain the daemon or restart the station. Every other unhandled rejection stays fatal.

Tests:
- `apps/daemon/src/bootstrap/station-failure-isolation.test.ts`: a real daemon reloads a station whose pass waits on its signal while background work rejects with the signal's reason. The daemon keeps serving and logs the stop. Without the fix this exits 1 with the same `foreign-work.ts:87` abort stack.
- `loop-host.test.ts`: a pass that fires `tend.sessions.messages()` without awaiting it raises no unhandled rejection when stopped, and only a stopped pass's own reason, or an error it caused, is known as that station's stop.
- `pantry/pool.test.ts`: a database start still running at the stop ends quietly.
- `daemon-sidecar.test.ts`: the existing "a rejection no station's code can be traced to drains the daemon" still exits 1.

Size: install. Ships with R-523 in the next release.

## Comments

- Landed in the commit that adds this ticket.
