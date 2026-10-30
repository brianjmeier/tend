# UPK-312 — The relay worker tests take a free port each run and never leave wrangler running

ID: UPK-312
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-432 (report 253). The alpha.212 release gate failed twice on `apps/relay/route-worker.test.ts`: "wrangler dev exited with code 1 … Address already in use (127.0.0.1:18790)". An orphaned wrangler → workerd chain from a builder's test run about six hours earlier still held the port. The test hard-coded `PORT = 18790`, and `LocalWorkerRuntime` spawned `wrangler dev` as a single child and stopped only that child. So an aborted or failed run left workerd listening, and with six builders on the Mac one leaked or concurrent run blocked every other run until someone killed it by hand.

## What

- `LocalWorkerRuntime` takes no port. Each start asks the OS for a free one (`Bun.listen` on 127.0.0.1:0). A port that already has a listener is passed over. When wrangler loses the bind race it retries once on a fresh port. A port still answered by someone else fails with that listener's pid and command (`lsof` + `ps`), not wrangler's raw bind error.
- Wrangler is spawned `detached`, which makes it its own process group. `stop()` sends SIGTERM to `-pgid`, waits a grace period on injected timers, then sends SIGKILL to the group and waits for exit. An ESRCH or EPERM answer (macOS gives EPERM for a group of zombies) means the group is gone. After stopping, the runtime checks that nothing still listens on its port.
- Every launch registers a synchronous group kill for process `exit`, `SIGINT` and `SIGTERM`, so a run killed partway still takes its group with it. `stop()` removes that registration.
- Spawn, kill, the port probe, the listener lookup and exit registration all go through the runtime's `WorkerPlatform` seam (`localWorkerPlatform` is the real one).

Tests: `apps/relay/worker-test-runtime.test.ts`: two runtimes started at once get different ports; stop signals `-pgid` and removes its exit hook; the exit handler kills the group; a listener on a candidate port is passed over; a lost bind retries once; a busy port names its listener; a real `sh` group leaves no live process after stop; a test process ended by SIGTERM takes its group with it. `route-worker.test.ts` passed in two runs at once against real wrangler, and a run killed with SIGTERM partway left no wrangler or workerd behind.

Size: install.

## Comments

- Landed in the commit that adds this ticket.
