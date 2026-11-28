# UPK-500 — A toolkit's code reads a Tendy's last calls with their outcomes

ID: UPK-500
Status: ready-for-agent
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
