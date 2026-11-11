# UPK-411 — The pid-file wait re-probes on a short interval, so a missed file-watch event cannot hang a test for 60 s

ID: UPK-411
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-553 (report 298; R-552 folded in). The release check "a retiring activation aborts a hung program check, reaps its process, and settles within the join bound" (`apps/daemon/src/stations/station-hosting.test.ts`) failed about half the time with "No pid arrived in zellij.pid within 60000ms", both alone with `-t` and in the full-file run, which blocked publishing builds.

The product was not at fault. A fake zellij that logged each step showed it ran on every failing run (`--version`), and `mv` returned 0 with the pid file in place. The fault was the test's wait: `pidFileArrives` (`apps/daemon/src/test-support/pid-file.ts`) probed once, then relied on `fs.watch` on the directory. On macOS that watch can miss a rename that lands right after it starts, so when the one probe ran before the file existed, nothing probed again until the 60 s bound.

## What

- `pidFileArrives` drops `fs.watch` and re-probes every `PID_FILE_PROBE_MS` (25 ms) through the injected `Timers`, still refusing at the 60 s bound. `program-preflight.test.ts` uses the same helper.
- `apps/daemon/src/test-support/pid-file.test.ts`: a pid file written after the first probe arrives at the next probe; a file that never arrives is refused at the bound and not before. Both run on the test clock.

Tests: the `-t` repro loop passed 12 of 12, twice; the whole `station-hosting.test.ts` + `program-preflight.test.ts` + `pid-file.test.ts` run passed several times in a row.

Size: install.

## Comments

- Landed in the commit that adds this ticket (R-553).
