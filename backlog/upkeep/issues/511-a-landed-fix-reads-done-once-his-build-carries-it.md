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

The backlog's read compares each `Landed:` commit with the commit the build on the keeper's machine was made from, asking git in the garden's checkout; until the build carries it the ticket shows under "Landed, not in your build". When it does, the ticket reads done, and the keeper's listener tells every reporter of it, and of every ticket joined to it, once, by fyi.

## How it is proved

On the pack's tests and the daemon's bench, a build records its commit and a toolkit reads it. On the Upkeep bench with real git, a landed ticket stays under "Landed, not in your build" until the build's commit holds it, then reads done. On the fake garden, each reporter has one fyi and no mail, also after a restart and with two keepers looking in one minute.

## Ref

`design.md` section 2 and slice S6; `old-backlog.md` section 5.

## Comments

- 2 Dec, 23:25 (FD-R509): "Landed, not in your build" was taken out of the backlog board. Nothing can check it today: the daemon's clone has no tags (`--no-tags`), and the part after `+` in a build's name is a digest of the source tree, the lockfile and the toolchain (`apps/pack/src/digest.ts`), not a commit. First piece of this slice: the pack records the commit a build was made from and the SDK gives it; then the group comes back, asked by commit. Until then a done ticket with `Landed:` reads as done.
- 3 Dec (UPK-511 build): the pack records the commit its tree stood on and the SDK gives it as `tend.builtFrom`; the group is back. A build whose commit is unknown, or one git in the checkout does not hold (a release commit rebased after its build is held only by its tag), reads every ticket done and tells nobody.
