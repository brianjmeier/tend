ID: PLUG-10
Status: in-review
Type: task
Created: 2026-11-28
Project: upkeep
Spec: [Sharing toolkits as plugins](../plan.md)

# An update of a plugin checks, after the press, what its new code defines

**Why**: An install checks after the press that the placed code defines exactly the ids its sheet listed, and undoes itself if not. An update does not. New code that defines an id one of the person's own toolkits or roles already has turns theirs off until they press Remove. The Update sheet promises nothing about ids, so no sentence is false, and the third reviewer of the plugin work judged it harmless for someone who installs their own plugins.

**What**: Update runs the install's before-and-after check and writes the old files back on a mismatch, with the same words.

**How it is proved**: A test through the real `pluginServed`: an update whose code defines a clashing id leaves the old files, the lock line and the person's own toolkit as they were, and says why.

**Ref**: `apps/daemon/src/plugins/index.ts` (the update path, around 371 to 387); question 29 in `backlog/night-2026-11-28-questions.md`; `/Users/brianmeier/dev/tend-worktrees/night-plug-VERDICTS-3.md`.

## Comments
2026-11-28: **Ruled (28 Nov)**: "Update checks too" (question 29, FD-R111). Update runs the check Install runs and writes the old files back on a clash.
2026-11-28: **Built** on brian/night-smalls3: Update now runs the same before-and-after check as Install (`placedChecked` in `apps/daemon/src/plugins/index.ts`, the old plugin's own ids left out of "before"); on a mismatch it deletes the new-only files, writes the old files and the old lock back, and refuses with the same words. Proved through the real loader in `apps/daemon/src/compose.test.ts`.
