# UPK-498 — A toolkit's code reads which program and model a Tendy runs on

ID: UPK-498
Status: in-review
Type: task
Created: 2026-11-28
Project: upkeep
Blocked by: nothing

## Why

A report of trouble should name the program and model the Tendy ran on,
and a toolkit that routes work by model needs the same. A roster entry
has neither, and `tendies.hosting` opens only to the app
(`set-up-map.md` §2 and §5, gap 2).

## What

Each roster entry a toolkit reads carries what its Tendy runs on now
(program, model, effort), or nothing when it has not run yet. It is a
fact of the entry, so a toolkit sees it only for Tendies it already
sees. It is read only for Tendies on the toolkit's own machine: a
Tendy hosted on the linked machine reads as nothing, because a daemon
on an older build refuses a listing line with a field it does not know.
Carrying it across the link is UPK-502.

## How it is proved

A toolkit's tool on the devbox reads its own Tendy's program, and
nothing for a Builder on the Mac. The same tool called by that Builder
on the Mac reads its program, and nothing for the devbox Tendy. Home,
which has not run, reads nothing on both.

## Ref

`backlog/upkeep/set-up-map.md` §5.2; `packages/tend/src/ports.ts`
(`RosterEntry`); `apps/daemon/src/machines/listings.ts`.

## Comments
- 2026-11-28: built. Each roster entry carries `runsOn` (program, model, effort, or null before its first run); the far listing carries it, so a Tendy on the devbox reads a Mac Tendy's program too. Only Tendies already on the roster show it.
- 2026-11-28: review fix. It no longer crosses the link, since a daemon on main refused the whole listing for the new field: a toolkit reads what its own machine's Tendies run on, and a Tendy on the other machine reads nothing. Crossing the link is UPK-502.
