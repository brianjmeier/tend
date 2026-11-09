# UPK-388 — Model discovery in a hosted station waits out that station's publish, and a missing folder is named as the folder

ID: UPK-388
Status: done
Type: bug
Created: 2026-11-08
Project: upkeep

## Why

R-525 (report 287). On dev-brian at 22:14:27 on 8 Nov, and four times on 2026-10-29, Safety's model discovery for Codex, Claude Code, Pi and OpenCode failed with "ENOENT: no such file or directory, posix_spawn '/bin/sh'" in `state/hosted-stations/safety`. Safety's catalogs read "model discovery failed" until the next retry. Cause: `activate` in `apps/daemon/src/machines/remote-hosting.ts` moved the live `hosted-stations/<station>` folder aside, then read and hashed the whole staged tree (`inspectGeneration`) and synced both parent folders, and only then moved the new tree in. While it did that the station folder was missing, and discovery spawned with it as its `cwd`. posix_spawn reports a missing `cwd` as ENOENT on the program.

## What

- `activate` checks the live folder and inspects and validates the staged tree *before* it moves anything. It then does the two renames back to back (live → previous, staged → live) and syncs the parent folders after. The folder is missing only between those two renames, with no other I/O in between. Node and Bun have no atomic directory swap (no `RENAME_EXCHANGE`), so a gap of one rename remains, and the discovery wait below covers it. Rollback is unchanged: it reads which folders exist rather than counting steps.
- `discoverModelInventory` (`apps/daemon/src/conversations/managed-model-discovery.ts`) takes a required `folderExists` IO field. When the station folder is missing it waits (checking every second on the injected timers, cancellable) up to 5 minutes for the publication to land, then spawns. If the folder never lands, it fails with "the station folder <path> does not exist". While it waits, the shelf still says the first discovery has not finished, not that it failed.
- `spawnInFolder` (`apps/daemon/src/runtime/spawn-folder.ts`) turns a spawn that fails with ENOENT while its `cwd` is missing into "the <role> <path> does not exist". Used by model discovery, the carry-step runner (station folder) and a conversation child's default spawn (working folder).

Tests: `remote-hosting.test.ts`: while a station is republished, its hosted folder is there at every read, open and rename the publication makes, except across the one rename that swaps the new tree in (today it was missing at 7 such points). `managed-model-discovery.test.ts`: discovery for a folder that hasn't landed waits, then answers, and never spawns while it is missing; a folder that never lands is named; a folder lost at spawn time is named; a cancelled wait leaves no timer. `spawn-folder.test.ts`: a real `Bun.spawn` into a missing `cwd` names the folder, not `/bin/sh`; a missing program in an existing folder keeps its own error. In the cleanup-fsync test, the injected failure moves from the 3rd staging-folder fsync to the 2nd, because the swap now syncs that folder once.

Size: install. Ships with R-523/R-524.

## Comments

- Landed in the commit that adds this ticket.
