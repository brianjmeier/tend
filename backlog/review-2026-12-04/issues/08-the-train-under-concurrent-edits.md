ID: REV-08
Status: needs-triage
Type: bug
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# A PR train stays consistent under concurrent edits

**Why**: Read in code, not yet run: `trainOff` with a concurrent `trainEdge` can leave an edge to a PR no longer on the train (the member removal in `toolkits/pr/train.ts` does not filter edges), and the merge rules `trainEdge` reads once can be stale by the time it writes, so a concurrent `pr.mergeRules` can make a wait loop.

**What**: An interleaving test over the train's store (every order of two concurrent edits, small scope) and the fix it shows, likely one `store.update` per change.

**How it is proved**: The interleaving test green; no edge names a PR off the train in any order.

**Ref**: [Verification, item 5](../evidence/verification-opportunities.md).

## Comments

- 4 Dec: the train this race belongs to is AFTER-193, "A merge train: pull requests wait for others in a tree, and code runs when one merges".
