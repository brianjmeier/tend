# UPK-81 — The moved-conversation test checks the move line is gone, not that the run home is silent

ID: UPK-81
Status: done
Type: bug
Created: 2026-10-25
Project: upkeep

## Why

Report R-141 (Upkeep keeper, report 56). The first `install:local` for 0.0.1-alpha.147 failed its gate on one test: "a usage limit > once the limit resets > a moved conversation says so wherever peers look until it goes home…" in `apps/daemon/src/conversations/conversation-host.test.ts`. It asserted `home.peers.statusLine` was undefined right after the run's program was fake-a again, and received "thinking". The run that came home starts its handoff turn at once, and the fake agent reports "thinking" at the start of every turn, so the glance could catch the correct live status line. The test meant that the move line ("on fake-b until 13:10, then back to fake-a") is gone, not that the conversation has no status.

## What

- The test records every glance (sessions list and `sessions.peers`) taken while the run is on fake-a, waits until one of them shows "thinking", then lets the run settle.
- For every recorded glance, `movedFor` is undefined and `statusLine` is not the move line. Undefined and "thinking" are both correct.
- No production code changed: no recorded glance carried the move line after the move back.

## Comments

- Red: the old `toBeUndefined()` assertion fails on the recorded "thinking" glance every run, with the report's `Received: "thinking"`.
- Green: `bun test apps/daemon/src/conversations/conversation-host.test.ts -t "moved conversation says so" --rerun-each 30` passes 30 of 30, plus `check-types`, `check-deps` and the station-source gates. `test:core` could not finish on a Mac at load average 44–49: two other process-spawning tests in the same file ("a relaunch onto another account of the same program…", "a start that failed, then a program switch that stood…") passed in 7.7s and 8.4s against their 5s limit, and fail the same way at the previous base.
- Landed in the commit that adds this ticket.
