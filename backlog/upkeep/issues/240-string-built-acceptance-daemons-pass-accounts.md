# UPK-240 — The string-built acceptance daemons give station hosting its accounts, so a reload no longer crashes them

ID: UPK-240
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-349 (report 205). alpha.191 could not publish. R-342 (269a47a) moved ladder crossings into the reload's atomic write, and R-343 (526a7c0) made that write call `options.accounts.has` (`apps/daemon/src/stations/station-hosting.ts:2201`). Two acceptance tests start a daemon from a template-string source that no typecheck covers, and their `startStationHosting({...})` calls left out the required `accounts`. Every reload threw "undefined is not an object (evaluating 'options.accounts.has')" and the daemon exited 1:

- `tests/acceptance/remote-source-publication.test.ts`, "offline authored publication survives two daemon restarts…"
- `tests/acceptance/carry-back.test.ts`, "a machine-side edit to a carried file travels back…"

Production was not affected: `daemon-sidecar.ts` passes `agentAccounts`.

## What

- Both string-built daemons import `ALL_ACCOUNTS_HERE` from `apps/daemon/src/test-support/accounts.ts` through the same `module(...)` helper and pass `accounts: ALL_ACCOUNTS_HERE`, as `test-daemon.ts` and `credential-redaction-daemon.ts` already do.
- No other untyped `startStationHosting(` call site exists in `tests/` or `tooling/`.
- The daemon bodies stay template strings. Moving them into typechecked `.ts` fixtures is not small, because they interpolate paths, the peer id and station sources.
- Station hosting's interface and behaviour are unchanged.
- `examples/stations/brian/link-carried-setup.test.ts` ("a ~/.pi that links into a git checkout is left alone") passes alone in about 0.3 s (3 of 3 runs). Its 30 s timeout with empty git stderr happens only under the full gate's load.

Tests: both acceptance files fail on main with the TypeError and pass with the fix.

Size: install.

## Comments

- Landed in the commit that adds this ticket.
