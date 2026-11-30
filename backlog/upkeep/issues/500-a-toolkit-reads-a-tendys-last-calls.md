# UPK-500 — A toolkit's code reads a Tendy's last calls with their outcomes

ID: UPK-500
Status: in-review
Type: feature
Created: 2026-11-28
Project: upkeep
Blocked by: nothing

## Why

The same trouble reported twice should fold into one report. Before
Gardens the fold key and its evidence were the last calls from the call
journal. No read gives them now: `tend.checked()` gives only what
allowed the current call, and no kept journal of calls was found in the
runtime (`set-up-map.md` §2 and §5, gap 3).

## What

A short kept tail of each Tendy's recent calls (the call, when, and its
outcome: done, refused with its words, failed), and a read of it for a
Tendy the caller already sees, beside `tend.refused()`.

## How it is proved

A Tendy makes three calls, one refused; a toolkit's tool reads them in
order with their outcomes, after a restart too, and is refused the tail
of a Tendy it cannot see.

## Ref

`backlog/upkeep/set-up-map.md` §5.3; `packages/tend/src/tend.ts`
(`checked`, `refused`); `apps/daemon/src/runtime/index.ts`.

## Comments
- 2026-11-28: built. Added `tend.calls(tendy)` beside `tend.refused()`, returning `{ kind: "calls", calls }` in chronological order or `{ kind: "refused", why }` for Tendies outside `visibleEntry` or on another machine. Kept in the daemon's state document under `partKey(["runtime", "calls"])` via `apps/daemon/src/runtime/calls.ts`, bounded to 20 calls per Tendy, 128 UTF-8 bytes per call name, 512 UTF-8 bytes per outcome words, and 64 KiB total kept bytes (dropping oldest entries from oldest-active Tendies first). An older daemon preserves the unknown `runtime/calls` part unread across its commits.
- 2026-11-29: on main at `39e5763a43` after an isolated review, a fix round and a green whole suite (0 failures). In no install yet; what the review left is UPK-505.
