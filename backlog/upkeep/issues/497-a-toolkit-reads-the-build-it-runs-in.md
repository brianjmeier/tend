# UPK-497 — A toolkit's code reads the build of the daemon it runs in

ID: UPK-497
Status: in-review
Type: task
Created: 2026-11-28
Project: upkeep
Blocked by: nothing

## Why

A report of trouble should name the build of the machine it came from.
`Tend` gives a toolkit's code `tend.machine` but no build; the build is
only in Health, which the app reads (`set-up-map.md` §2 and §5, gap 1).
Any toolkit that reports on or routes by the build needs the same read.

## What

`tend.build`, beside `tend.machine`, in the same shape and through the
same door: the build the daemon already holds, filled where the runtime
opens a call.

## How it is proved

A toolkit's tool on each of two linked daemons answers its own machine
and build, and through `tend.onMachine` the other machine's.

## Ref

`backlog/upkeep/set-up-map.md` §5.1; `packages/tend/src/tend.ts`;
`apps/daemon/src/compose.ts` (`buildId`).

## Comments
- 2026-11-28: built. `tend.build` sits beside `tend.machine`, filled from the daemon's build where the runtime opens a call; a toolkit's tool on each of two linked daemons reads its own, and the Mac's through `tend.onMachine` (`compose.test.ts`, "a toolkit's code reads the facts").
