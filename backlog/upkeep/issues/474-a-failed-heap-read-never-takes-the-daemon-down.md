# UPK-474 — A failed heap or CPU read never takes the daemon down: the main-thread watch treats it as unknown

ID: UPK-474
Status: done
Type: bug
Created: 2026-11-13
Project: upkeep

## Why

R-675 (report 338). The devbox daemon died 5 times between 13 Nov 07:18Z and 14 Nov 00:31Z with `Fatal uncaught exception; draining the daemon and exiting 1. SystemError: Failed to get memory usage at memoryUsage at heapBytes`. Each crash drained every session: Workers calls in flight failed, agent programs were cut off mid-turn, and Safety's reviewers came back resting. The main-thread watch (`apps/daemon/src/runtime/main-thread-watch.ts`) read the heap through `process.memoryUsage().heapUsed` (`apps/daemon/src/bootstrap/daemon-sidecar.ts`) inside its `clock.setTimeout` beat. On the loaded devbox, Bun's `memoryUsage()` sometimes throws. The throw left the timer callback, and the uncaught-exception handler exited 1. This came in with the 12 Nov main-thread-watch changes (9f5224784, ff66b3ac1). Brian approved the fix as an exception to the rebuild freeze.

## What

- `heapBytesOf` (`apps/daemon/src/runtime/heap-bytes.ts`) wraps a heap reader and answers `number | null`, returning null when the read throws. The sidecar now reads `bun:jsc` `heapStats().heapSize`, the same number as `heapUsed`, without the process-wide memory read that `memoryUsage()` does.
- `mainThreadCpuMs` answers `number | null` the same way. The watch reads the CPU time when each minute closes, inside the same timer, so a throwing `cpuUsage` took the daemon down the same way.
- The watch treats null as unknown. A beat with no heap reading leaves out the "garbage collection freed N MB" note but still reports a blocked beat with its holders and frames. It keeps the last known heap for the next comparison. A minute with no CPU reading at either end leaves out the busy line. Each unreadable reading warns at most once an hour, timed by the injected clock.
- Other diagnostics checked in apps/daemon: `process.memoryUsage()` also appears in `test-support/station-discovery-memory-harness.ts`, a test-only harness outside any timer, so it is left alone. `machines/session-memory.ts` / `memory-probe.ts` read cgroups asynchronously and already answer `number | null`. The sampler's `bun:jsc` profiler reads run in memory, not through the OS, and are unchanged.
- Nothing else changes: normal reads keep today's freed-MB note and busy line.

## Comments

- Fix landed in the commit that adds this ticket (`fix(daemon): …`, trailer `R-675 · UPK-474`). Tests: `apps/daemon/src/runtime/main-thread-watch-gc.test.ts`.
