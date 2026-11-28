ID: PLUG-07
Status: in-review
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

2026-11-28: built on `brian/night-plug`. Each plugin's row under your folder in Settings › This machine has Update and Remove. Update fetches its source when pressed (a git address at its newest commit), lists each file added, changed or removed, and its press replaces them and the lock line; a copy changed by hand is refused in words and never overwritten. Remove names the gardens whose roles carry its toolkits and every file it deletes, then deletes them, the folders they leave empty and its lock line. The Plugins toolkit's look and propose take update and remove too; only the person's press acts.
