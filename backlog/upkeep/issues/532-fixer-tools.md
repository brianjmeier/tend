# UPK-532 — A Fixer can clear its own block and reach its branch

ID: UPK-532
Status: ready-for-agent
Type: bug
Created: 2026-12-13
Project: upkeep
Priority: P1

## Why

A former Builder could not clear its own block. A detached checkout was reported busy, and the suggested branch tool was absent. A second filing under the same key was about picking up a left pull.

## How it is proved

Test tool availability, ownership, live branch occupancy and the person’s path to picking a pull up again. No takeover of a live branch or a pull the person controls.

## Reports

Devbox, 3 filings. Last revision and report key prefix for each group

- 99 `730f5199ff62`
- 137 `d1ac57e0502d` × 2

## Comments

13 December 2026, on `codex/upkeep-reports-dec13`. The Fixer now holds pr.unblock and push.stand. Existing ownership checks still apply. The checkout record remains authoritative, as the real repository contract requires. Detaching Git’s HEAD does not give a second Tendy the branch. Both the daemon and the test garden explain the reservation. The refusal for a pull left alone now locates Pick it up again under Waits on you on the Fixer’s board. Tests verify the person’s press and the detached reservation.

Proof in `apps/daemon/src/worktrees/acts.test.ts`, `toolkits/pr/left.test.ts`, `roles/fixer/index.test.ts`.
