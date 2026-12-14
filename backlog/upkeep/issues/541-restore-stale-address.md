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

Devbox, 9 filings in revisions 164–172, all on builds carrying UPK-520 and UPK-521. Revision 168 is the overwrite. The lane moves each key to UPK-542 or UPK-543 where its filing is a teardown or a health report. Last revision, report key prefix and build for each group

- 164 `54946ccfaa6d` (0.1.77)
- 165 `197f29031c15` (0.1.77)
- 166 `cbe7af482763` (0.1.77)
- 167 `2e3c1bb90ea3` (0.1.77)
- 168 `d2bc155b6555` (0.1.78)
- 169 `086e639c0159` (0.1.78)
- 170 `1e4697bc059c` (0.1.78)
- 172 `9093c44cc35e` × 2, revisions 171 and 172 (0.1.78)

## Comments

14 December 2026. Reserved for Codex's private Database lane, with UPK-542 and UPK-543. Nobody else held this work: the two Database sessions have been idle since 9 December. Disposable regressions only. No live data, recovery of the overwritten rows, SSH debugging, setup change or install in this lane. Recovery of the holder's rows is a separate decision for Brian.
