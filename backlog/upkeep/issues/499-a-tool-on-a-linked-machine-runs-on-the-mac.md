# UPK-499 — A toolkit's tool on a linked machine runs one of its own tools on the machine keeping Home, and is told in words when the link is down

ID: UPK-499
Status: in-review
Type: task
Created: 2026-11-28
Project: upkeep
Blocked by: nothing

## Why

A report filed on the devbox should be kept on the Mac, so one store
folds them all. The code allows `tend.onMachine("local", <own tool>)`
from the devbox, but no test runs it across two daemons
(`set-up-map.md` §1).

## What

A test through the daemon's two-machine bench: a toolkit's tool called
by a Tendy on the devbox runs its own tool on `local` and gets its
answer. With the link down, the call is refused in words naming the
machine and `tools.run`, and nothing runs. If the test fails, fix the
cause.

## How it is proved

The test passes on the two-machine bench.

## Ref

`backlog/upkeep/set-up-map.md` §1; `apps/daemon/src/machines/route.ts`;
`packages/protocol/src/procedures.ts` (`tools.run`, unkept).

## Comments
- 2026-11-28: tested; the code already worked and nothing changed. A toolkit's tool on the devbox runs its own tool on `local` and gets its answer; with Home's daemon gone it is refused naming local and tools.run: "the link to local is down, so tools.run got no answer".
