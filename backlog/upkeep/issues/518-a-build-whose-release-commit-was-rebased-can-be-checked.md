# UPK-518 — A build whose release commit was rebased can be checked

ID: UPK-518
Status: needs-triage
Type: bug
Created: 2026-12-03
Project: upkeep
Blocked by: nothing

## Why

An install makes its release commit, builds from it, and pushes. When main moved meanwhile the push is refused and the release commit is rebased (`apps/channel/src/index.ts`). The build then holds a commit that is on no branch; only the release tag names it, and the daemon's clone fetches no tags. Upkeep cannot ask git about that build: every ticket reads done as before UPK-511, nobody is told, and a ticket that lands in that time never tells its reporters. It happens whenever something lands on main while an install runs.

## What

A build's commit can always be asked about in the garden's checkout. Two ways, his to rule since both are core: the clone fetches the one release tag of the build it runs; or the install never leaves the build's commit off main (it builds again after a rebase, or lands the release commit before it builds).

## How it is proved

On the bench with real git: main moves during an install; afterwards a ticket landed before the build reads done and one landed after it stands under "Landed, not in your build".

## Comments

- 3 Dec, 18:10 (FD-R544): filed from the build of UPK-511. Until it is ruled, nothing is landed on main while an install runs.
