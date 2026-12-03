# UPK-511 — A landed fix reads done once his installed build carries it, and its reporters hear once

ID: UPK-511
Status: ready-for-agent
Type: feature
Created: 2026-12-02
Project: upkeep
Blocked by: UPK-510

## Why

The old page told landed from installed and checked the second with git, so "done" never meant "on main but not on his machine". Reporters heard the end once, which made filing worth doing.

## What

A listener compares each `Landed:` commit with the build running on his machine; until the build carries it the ticket shows under Landed but not in his build. When it does, the ticket reads done and every reporter of it, and of every ticket joined to it, is told once.

## How it is proved

On the bench: a landed ticket stays under Landed until the build's commit holds it; then done; each reporter has one letter, also after a restart in between.

## Ref

`design.md` section 2 and slice S6; `old-backlog.md` section 5.
