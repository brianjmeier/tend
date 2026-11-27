ID: PLUG-04
Status: ready-for-agent
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: PLUG-05
Spec: [Sharing toolkits as plugins](../plan.md)

# `saving.where` and Settings say where each toolkit came from and whether it still matches

**Why**: Nothing records the source of a copied toolkit or notices that it changed. P3.

**What**: Read from the lock file of PLUG-05: source, revision, and whether the files still match their hash.

**How it is proved**: A copied toolkit reads as from its source; an edited one reads as changed by hand.

**Ref**: `toolkits/saving/index.ts`.

## Comments
