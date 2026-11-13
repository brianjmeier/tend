# UPK-458 — A switch keeps only the conversation folder it just left

ID: UPK-458
Status: done
Type: bug
Created: 2026-11-13
Project: upkeep

## Why

R-633 (report 328). On the devbox the conversation store was 17 GB in 2,358 folders, growing fast; one Lead session, sess-d6f9f3d6-248a, held 118 folders and 7 GB. Every switch (program or model change, ladder move, revive onto another route, restart, edit) writes a fresh handoff into a new folder and appended the old folder to `run.retired`. Retired folders were removed only when an archived session was deleted, and the boot sweep keeps every folder `retired` names, so a session that is never archived kept every folder it ever left, each with a full copy of its growing handoff.

## What

What reads a retired folder: nothing reads its contents. A switch, including one back to the program and account in `leftFrom` (`isBackWhereItLeft`), starts the target with `resume: undefined` in a new folder and carries the whole conversation in the new handoff; rewinds read the current run's history; a failed or uncommitted switch keeps the run on its current folder. `retired` is read only to delete an archived session, by the boot sweep, and by the remote state migration. The only folder still in use is the one just left, whose program child may still be closing. So the rule is: keep the newest retired folder, prune the rest (at most one per program+account, as the spec allowed).

- `conversation-host.ts` `pruneRetired`: for each session, every retired entry but the newest is removed with `removeRetired` (store-boundary check), then dropped from `retired` in one state write. Only removed or already-absent entries are dropped, so a crash between removal and write heals on the next boot.
- A switch prunes after its commit write, so a failed switch never loses a folder. A prune failure never fails the switch.
- Boot reconcile prunes every session on this machine (stations and archived) before the switch-target sweep. That is the one-time migration for the devbox's existing lists, and the retry: a folder that could not be removed stays in `retired` and is tried again on the next boot. Each failing folder is logged once per daemon.
- Deviation from the spec: the folders are dropped from `retired` in the write after removal, not in the switch's commit write, so a removal failure stays named and is retried on boot whatever the folder's name (the first folder, `<id>`, does not match the sweep's switch-target pattern).
- Tests in `conversation-host-switch.test.ts`: five switches between two programs keep only the folder just left and the older four are gone; switching back to the program last left still carries the whole conversation; a switch refused before commit leaves every folder; a record with 10 retired folders is pruned to the newest on the first boot and the next boot keeps it; archiving after several switches still removes every folder. The old test "every program directory a switch retires is kept" is replaced.

Follow-up, not built: the handoff itself (64 MB `tend-handoff.json`, `tend-carried.md`, `tend-history.md`) is rewritten whole into each new folder; with one retired folder kept, a session still holds two copies. Bounding the handoff's size is a separate question.

## Comments

- Landed in the commit that carries `Upkeep: R-633 · UPK-458`.
