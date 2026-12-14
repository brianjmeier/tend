# UPK-542 — A lease in use is never torn down

ID: UPK-542
Status: done
Landed: 23a615e0bd
Type: bug
Created: 2026-12-14
Project: upkeep
Priority: P0

## Why

On 0.1.77 and 0.1.78 a lease's stack was torn down while its holder was still using it. The holder lost its database mid-task, and the freed ports could then be handed to someone else, which is how UPK-541 starts.

## How it is proved

Teardown happens only on the holder's release, or when the holder is known to have ended, never because of an uncertain or failed health read. Regression: a holder keeps its lease while health reads fail, then while the holder is busy; the stack and its volume survive both, and capacity is freed only after release.

## Reports

Devbox, 3 filings. Last revision, report key prefix and build for each group

- 167 `2e3c1bb90ea3` (0.1.77)
- 172 `9093c44cc35e` × 2, revisions 171 and 172 (0.1.78)

## Comments

14 December 2026. Reserved for Codex's Database lane, with UPK-541 and UPK-543.

14 December 2026. Landed in 23a615e0bd. An uncertain health or port read now keeps the stack and its volume. A failed lease keeps its ports reserved. The idle stop re-reads the current lease and checks that its holder is idle before stopping. Proof in `toolkits/databases/index.test.ts`: "the first uncertain port check holds the running database until it can seed safely" and "an uncertain port check after seeding retries without dropping the volume or running the seed twice".
