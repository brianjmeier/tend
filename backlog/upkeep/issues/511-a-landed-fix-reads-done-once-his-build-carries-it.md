# UPK-511 — A landed fix reads done once his installed build carries it, and its reporters hear once

ID: UPK-511
Status: done
Landed: 812db04cf4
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
- 3 Dec, 18:10 (FD-R544): on main as 812db04cf4, read by an independent reviewer first. A build's daemon holds the commit it was made from and a toolkit reads it as `tend.builtFrom`; the build folder's record does not carry it, since nothing reads it there and one reader refused the new field. Git is asked by full commit names, and an answer that does not match what was asked reads as not checked. Reporters are told by `tend.fyi`, never by mail: 'The ticket "…", made from a trouble you reported, is done: Tend 0.1.x and later carry its fix.' Left, and written under "Know before you rely on it": nobody is told while Automations are off; a ticket that lands while the keeper's build cannot be checked never tells its reporters (UPK-518 is the root); the facts kept for telling are never removed (UPK-517). **His shelf gets this Upkeep only after he has installed a build that carries `tend.builtFrom`**: on an older Tend the toolkit would not load.
