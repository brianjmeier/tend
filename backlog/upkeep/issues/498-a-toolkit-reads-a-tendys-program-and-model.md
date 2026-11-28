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
sees. A Tendy hosted on the linked machine carries it across the link
in the listing.

## How it is proved

A toolkit's tool on the devbox reads its own Tendy and Home on the Mac
from the roster, each with its program and model.

## Ref

`backlog/upkeep/set-up-map.md` §5.2; `packages/tend/src/ports.ts`
(`RosterEntry`); `apps/daemon/src/machines/listings.ts`.

## Comments
- 2026-11-28: built. Each roster entry carries `runsOn` (program, model, effort, or null before its first run); the far listing carries it, so a Tendy on the devbox reads a Mac Tendy's program too. Only Tendies already on the roster show it.
