# UPK-131 — The log watcher says when each error last happened and files only errors that are still happening

ID: UPK-131
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-205 (report 103). After the reboot on 26 Oct the log watcher filed eight reports (R-187 to R-194); four were errors that had stopped days earlier, one already fixed. Each report gave only a count, so every one read as live. The daemon's `LogGroup` carries `firstAt` and `lastAt`, but `GroupSeen` dropped them, `watcherPassed` called any key not yet in `watcher.seen` fresh however old, and `groupsWords` printed no times.

## What

- `GroupSeen` carries `firstAt`, `lastAt` and `recurring`.
- `watcherPassed` sends a group only when its `lastAt` is after the previous pass; with no previous pass, only when it logged within `FIRST_PASS_REACH_MS` (two watch intervals). A key sent before that logged again is sent as recurring. `seen` keeps only keys actually sent.
- `groupsWords` prints `first <time> · last <time>` on each group and marks recurring ones; the watcher's brief tells it to put "last seen <time>" in each report and not to file a recurring group twice.
- Follow-up, not built: the build that last logged a group. `LogGroup` does not carry it; adding it is an install.

## Comments

- Landed in the commit that adds this ticket.
