# UPK-394 — One undeletable leftover workspace no longer stops the Workers loop, and a stuck timer reads late

ID: UPK-394
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-539 (report 248). From 17:43Z on 10 Nov the devbox Workers loop failed on every pass ("EACCES: permission denied, rm '.../workspaces/.<slot>-remove-<id>.tmp'"), so every step after reconcile was skipped, timers stayed at their old dueAt and check monitors stopped running for about 9 hours, with nothing on the monitor list saying so. git-annex makes its object directories read-only, so `rm({recursive, force})` in `lib/workspace-storage.ts` could not remove a retired checkout; the spare sweep threw, `pruneSpares` ran unguarded at the start of `reconcileOnce`, and the Workers loop's reconcile step is not wrapped in `quietly`.

## What

- `workspace-storage` remove: on EACCES/EPERM it makes the tree's directories owner-writable and removes again; it throws only if that fails too.
- `worker-delegation` reconcile: a `pruneSpares` failure is warned once per failure and never stops reconcile; the folder stays for the next sweep.
- Workers loop: when an earlier step throws, "ticking monitors", "keeping monitor boxes" and "passing lead monitors" still run before the pass fails.
- A timer more than 10 minutes past its dueAt reads "late since <dueAt>" in its monitor fact and box.

Tests: `lib/workspace-sweep.test.ts` (read-only annex objects removed), `lib/worker-delegation.test.ts` (failing sweep warns once over two passes), `stations/workers/tend.station.test.ts` (reconcile throws, a due timer still mails and advances), `stations/workers/monitors/monitor-runner.test.ts` (15 minutes late reads late; 2 minutes does not).

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
