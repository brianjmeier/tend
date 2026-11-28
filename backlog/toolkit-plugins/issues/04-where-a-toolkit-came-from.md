ID: PLUG-04
Status: in-review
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

2026-11-28: built on `brian/night-plug`. The daemon reads `plugins.lock` and hashes each line's files (`apps/daemon/src/plugins`): a sha256 over each file's path and the sha256 of its bytes, sorted by path. Your folder's answer carries one line per plugin (name, version, where it came from, as placed or changed by hand), which Settings › This machine shows under the folder and `saving.where` answers in its state.
