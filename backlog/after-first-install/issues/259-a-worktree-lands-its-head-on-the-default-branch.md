ID: AFTER-259
Status: done
Landed: 45137eb538
Type: feature
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# A toolkit's code can land its Tendy's head on the default branch, fast-forward only

**Why**: Upkeep's Builders must reach main with no pull request ("just push to main, no need for pr"). Tend's `push.push` is limited by the daemon to a worktree's own branch (`apps/daemon/src/worktrees/acts.ts:75`), and plain git in a Tendy's shell runs beside the daemon's own git on the one shared clone, with whatever credential the shell has; Tendies stop to ask him whether they may use it. Toolkit code running network git itself was found unsafe on 2 Dec (FD-R502).

**What**: One general act, `tend.land()`, beside `tend.push`: the calling Tendy's own worktree's head goes to the default branch of the garden's repository as a fast-forward, through the daemon's queue and credential. No input, so nothing can widen it: no branch, no lease, never forced. Offered to toolkit code only; the core push toolkit gains no tool for it and `push.push` keeps its guard. A toolkit that wants its Tendies to land writes its own tool around it and decides who may call it.

**How**: The repository module already sends a head to any ref as a fast-forward. The SDK's interface goes from 12 to 13. Brief: `tend-LAND-BRIEF.md` in the lead's side folder.

**How it is proved**: On the daemon's bench with a local bare repository: a Tendy's tool call lands a commit; a branch that is behind is refused and the repository is unchanged; `push.push` to the default branch is still refused in the same words. It changes what may be pushed, so an independent reviewer reads it before it lands.

- 3 Dec, 08:52: filed and started (FD-R525).
- 3 Dec, 11:58: on main, 45137eb538, read twice by an independent reviewer and by the lead. What it left is AFTER-266. `upkeep.land` is built on it next.
