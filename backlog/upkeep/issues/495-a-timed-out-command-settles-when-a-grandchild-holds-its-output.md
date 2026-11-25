# UPK-495 — A timed-out command settles even when a grandchild holds its output open

ID: UPK-495
Status: done
Type: bug
Created: 2026-11-25
Project: upkeep

## Why

R-730 (report 353). Since 21 Nov, Tunnels' loop passes on the Mac ran past 10 minutes until Tend stopped them, although every command they run has a timeout of 20 seconds or less.

Cause: in `lib/managed-command.ts` (station code, now in ai-sharing `brian-setup/tend/`), `teardown` sent SIGTERM and SIGKILL to the command's process group and then did a plain `await reaped`. `reaped` waits for the exit and both output drains. A background ssh in another process group keeps the pipe open, so the drains never end, and `tend.manage` waited on teardown until the loop limit.

## What

- After SIGKILL, teardown waits for `reaped` for one more grace period (250 ms). Then it cancels the stdout and stderr readers and returns, and reports `<command> still held its output open after it was killed, so its output was abandoned.` through a new `report` port on the station IO. `realStationIo` binds it to `console.error`.
- The timeout error reaches the caller as before.
- The same change is made in all 11 byte-identical copies: `brian-setup/tend/lib` and the 10 `contexts/*/lib` copies.

Tests: `lib/managed-command.test.ts`, "a timed-out child whose grandchild holds stdout open …", run once with a child that exits and once with one that never exits. With timeoutMs 50, `run` rejects with "ssh timed out after 50ms.", teardown finishes after 50 + 250 + 250 ms of injected clock, SIGTERM then SIGKILL go to the group, and the abandonment is reported. Both cases hung before the fix. The setup type-check (`scripts/prs-typecheck.sh`) is clean.

Not changed: 16 of the 32 setup test files in ai-sharing already failed on origin/main, with the same failures before and after this fix. They import modules that left with the move, such as `contexts/prs` and `lib/desk-backend`. The 10 `contexts/*/lib/managed-command.test.ts` copies cannot run in place, because `../testing/station-io` exists only under `brian-setup/tend/testing`.

## Comments

- Landed in ai-sharing commit 252faeb7c7, `fix(tend): a timed-out command whose output a grandchild holds open still settles` (R-730 · UPK-495).
