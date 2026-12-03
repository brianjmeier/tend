ID: AFTER-283
Status: ready-for-agent
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# A repository clone survives a power cut

**Why**: After the resets, 73 object files in one repository clone were zero bytes; every fetch then failed ("did not send all necessary objects") and one branch and two worktrees pointed at commits that were gone. Git does not flush loose objects by default.

**What**: The clones Tend makes are set so that git flushes what it writes. A clone that holds empty object files is repaired at a fetch, or the refusal says which clone is damaged and how many objects.

**How**: Where a clone is made or opened in `packages/repo`: git's own setting for flushing, set once.

**How it is proved**: A test that a clone Tend makes carries the setting. On the bench with real git: an emptied object file, then a fetch that brings it back or a refusal in words.

- 3 Dec, 19:28 (FD-R547): filed from the incident on the devbox. Not begun.
