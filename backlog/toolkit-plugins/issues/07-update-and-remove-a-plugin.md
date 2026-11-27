ID: PLUG-07
Status: ready-for-agent
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: PLUG-06
Spec: [Sharing toolkits as plugins](../plan.md)

# Update and remove a plugin

**Why**: PL-3. Ruled: "You ask, and read what changed" and "Keep the edit, stop updating that one" (FD-R35).

**What**: Update fetches the source when asked, shows what changed and replaces the files on a press; a copy changed by hand is said to be and is never overwritten silently. Remove deletes the files and the lock line after saying which gardens' roles carry the ids.

**How it is proved**: Tests for an unchanged copy, an edited copy and a removal.

**Ref**: `backlog/toolkit-plugins/plan.md`.

## Comments
