ID: REV-09
Status: done
Landed: a208738e2ef2461557e26d7a9813866de3153997
Type: bug
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# Rollback prints every step it takes, so its last words are true

**Why**: `apps/install/src/rollback.ts` moves the kept state document without printing it, so when a later step (the part removals or `remove(slot)`) fails, "Only the steps printed above were done" is false.

**What**: Print the move like the other steps.

**How it is proved**: A fault-injection test: each step made to fail in turn, the printed lines always naming every change made.

**Ref**: [Verification, item 4](../evidence/verification-opportunities.md).

## Comments
