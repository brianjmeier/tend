ID: AFTER-41
Status: ready-for-agent
Type: feature
Created: 2026-11-28
Project: upkeep
Blocked by: nothing
Spec: [After the first install](../spec.md)

# The app has nowhere to keep a small fact that follows the person across devices

**Why**: Brian, 28 Nov, on where "seen" is kept: "in the daemon, but remember that the demon should expose a generic storage, no need to couple it to this." He said the same of unsent drafts on 23 Nov: "The primitive is that the demons exposes a general storage". Today the app keeps such facts in the browser's own storage, so each device has its own and nothing follows him.

**What**: The daemon keeps small facts for the person under a key and knows nothing of what they mean: read one, write one, and hear when one changes, so a second window or the phone follows. A bound on a fact's size and on how many there are, with a refusal in words. Its first two users are the canvas: which cards he has seen, and whether a garden's conversation is folded. The camera does not go there (it stays per device). Nothing in the daemon names the canvas.

**How it is proved**: Daemon tests through its real served interface: a fact written from one connection is read and heard from another; a fact over the bound is refused with the reason; facts survive a restart. A page test: two windows, the second follows the first's write.

**Ref**: FD-R125; the app's `stashes` (`apps/app/src/main.tsx`, `composer/stash.ts`), which stay for what is per device; the canvas plan `/Users/brianmeier/dev/tend-worktrees/night-framebody-PLAN.md`.

## Comments
2026-11-28: filed from his answer. Whether it also crosses to a linked machine's daemon is not asked for: one person, one Home daemon.
