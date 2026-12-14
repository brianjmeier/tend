# UPK-541 — A restore writes only through the lease it holds, never through an address a failed lease once had

ID: UPK-541
Status: ready-for-agent
Type: bug
Created: 2026-12-14
Project: upkeep
Priority: P0

## Why

On 0.1.78, which carries UPK-520, UPK-521 and UPK-533 (all in since 0.1.77), a restore used the address of a lease that had failed. Its port had since been given to another holder's stack, so the restore overwrote that holder's rows. One holder's data was written by another, which is the isolation failure UPK-520 was meant to close.

## How it is proved

A restore, seed or any other write resolves its address from the live lease at the moment it writes and checks that the stack behind it is this lease's own project. An address kept from a failed or released lease is refused, and the refusal names the lease that failed. Regression: a lease fails, its port is reused by a second holder's stack, and a restore issued against the first lease writes nothing to the second. Run only on disposable stacks.

## Reports

Devbox, 1 filing. Last revision, report key prefix and build for each group

- 168 `d2bc155b6555` (0.1.78)

## Comments

14 December 2026. Reserved for Codex's private Database lane, with UPK-542 and UPK-543. Nobody else held this work: the two Database sessions have been idle since 9 December. Disposable regressions only. No live data, recovery of the overwritten rows, SSH debugging, setup change or install in this lane. Recovery of the holder's rows is a separate decision for Brian.

14 December 2026. The lane split the filings: 167 and the 171–172 group are teardowns (UPK-542), and 164–166 and 169–170 are health reports (UPK-543). The lane's regression shows the old address refused on a disposable PostgreSQL stack reused by another holder, with that holder's row unchanged. Its review is pending.
