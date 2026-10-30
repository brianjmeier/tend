# UPK-315 — The program-preflight and visual-harness tests pass whatever the machine load, so a busy Mac never blocks a release

ID: UPK-315
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-434 (report 254). alpha.212 (R-429, R-432) failed its release gate three times on the Mac at load average 40–50 with six builders running. R-420 (UPK-304) fixed the same class of failure in the lease tests; these were what was left.

- `apps/daemon/src/stations/program-preflight.test.ts`, "an aborted check signal stops the version probe it started": `pidFrom` polled for the fake zellij's pid file every 10 ms against `Date.now() + 3_000`. Under load the script had not written the file in 3 s, so `expect(pid).toBeNumber()` failed (1 run in 3 alone). `station-hosting.test.ts` held a copy of the same helper.
- `tooling/visual/src/harness-browser-safe.test.ts` once printed nothing for 10 minutes ("hung outside its tests") and once failed "the desktop visual page resolves its full own-module graph without Node builtins". It imported both Vite configs, with their plugins, at module scope, and created each Vite dev server inside the test with its file watcher on over the app root, closing it in the test's `finally`.

## What

- `apps/daemon/src/test-support/pid-file.ts`: the fake program writes its pid to a `.partial` file and renames it into place (`writesPidFile`), and `pidFileArrives` waits for it through `fs.watch` on the directory, with only a 60 s hang guard on injected timers (`realTimers`). Both preflight tests use it, with a 120 s test timeout. The preflight fake now sleeps 600 s, so a check that ignores the abort, or a stop that never kills, fails on the test timeout instead of passing once a 30 s sleep ends by itself.
- The visual harness test loads the Vite configs and creates both servers in a `beforeAll` (120 s), with `server.watch: null`; `afterAll` (120 s) closes them. Each page's graph walk has its own 300 s timeout and waits for Vite's requests to go idle before it ends.

Tests: both files ran 20 times in a row with 16 `yes` burners on the 16 cores, on top of the six builders' load. Disabling the abort signal or the kill fails the preflight test; planting `import "node:fs"` in `packages/kit/src/cx.ts` fails both visual pages with the `__vite-browser-external:node:fs` chain.

Left for follow-up: wall-clock waits still in the gate, each a sleep-poll on `Date.now()` or a wall-clock bound:
- `apps/daemon/src/bootstrap/daemon-sidecar.test.ts:1565` (10 s ready poll) and `:1585` (5 s wait for the socket's `nlink`), inside a 15 s test.
- `apps/daemon/src/stations/station-hosting.test.ts` "a retiring activation aborts a hung program check…": `expect(Date.now() - startedAt).toBeLessThan(5_000)` measures `host.stop()` on the wall clock.
- `apps/relay/worker-test-runtime.test.ts:280` and `:316`: 2 s polls for a killed process group to vanish.
- `tests/acceptance/conversation.gate.ts:672` (8 s) runs in the gate target, not the shards.

## Comments

- Landed in the commit that carries this ticket (R-434 · UPK-315).
