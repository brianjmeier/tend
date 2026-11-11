# UPK-420 — Station-hosting tests no longer open a recursive file watch per world, so tearing a world down never blocks for seconds

ID: UPK-420
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-555 (report 299). About 1 full run in 4 of `station-hosting.test.ts` failed some test with "a beforeEach/afterEach hook timed out". The report blamed `host.stop()` in the afterEach that stops each opened world.

Timing every teardown step over 9 full-file runs showed otherwise. `host.stop()` never took more than 300 ms. The slow hook was the other afterEach, `runtime.dispose()`. It closes the recursive `fs.watch` that the test's `startHosting` wrapper opened on every world's root. On macOS, Bun's `close()` of a recursive watch blocks the main thread. Here it took 0.2–2 s routinely, and 4.8–6.7 s in every run that failed a hook (see R-551 / UPK-409). Which test lost the 5 s budget was chance.

The watch only woke the file's `eventually()` helper. The state writer's subscription and the fixture clock's pending timers already wake it. No test needed the file events.

## What

- `startHosting` in `apps/daemon/src/stations/station-hosting.test.ts` no longer opens a recursive watch on each world's root, so teardown has no watch to close. Product code is unchanged: hosting opens no `fs.watch`.
- With the watch gone, a full-file run takes ~87 s instead of ~99 s.

Tests: `for i in 1 2 3 4 5 6 7 8; do bun test apps/daemon/src/stations/station-hosting.test.ts; done` passed 8 of 8 (260/0 each) on the rebased tree. Across all 24 runs after the change, no run had a hook timeout. Before the change, 7 of 9 runs had at least one. The runs at ordinary load (~110 s each, load average about 40) passed 260/0. While other builders held the machine at load average 56–142, runs took 4 times as long (216–280 s). In those runs, single test bodies that take 0.5–1.8 s on a quiet run went past Bun's 5 s default. The same tests also failed that way in the baseline repro, before the change. That is CPU starvation, not this hang. One fast failure, "an external symlink target edit stands as the pending version", showed title "workers" before "Before" after the first tick. That test does not use the removed wake-up, so it is filed separately (report 310).

Size: install.

## Comments

- Landed in the commit that adds this ticket.
