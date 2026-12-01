ID: AFTER-05
Status: ready-for-agent
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: the first install
Spec: [After the first install](../spec.md)

# Remove the worktrees and branches this push left behind

**Why**: On 27 November the repository had 82 worktrees. Several branches are parked on purpose and must be kept or deleted knowingly.

**What**: Remove every worktree whose work is on main. Keep, until their tickets close: `brian/render-layer` (RENDER-04), `brian/stations-seen` (SAFE-01 to SAFE-06). Ask before deleting: `brian/builder-turns-fixer` (parked by FD-R18: that flow is his setup's, and his review loop already does it after approval), `brian/spawn-forks-a-session` (AFTER-03).

**How it is proved**: `git worktree list` shows only the main checkout, the install worktree and work in flight.

**Ref**: Memory "Worktree discipline".

## Comments
2026-11-28: 24 worktrees whose work is on main removed (git refused none of them: no file of their own). Left: two with files of their own (`projects`, `serene-riding-sifakis`), five made in the last two days, the ones the ticket says to keep or ask about, and every worktree whose branch is not on main.
2026-12-01: an audit read every branch against main. Removed: `reveal` (and its branch), and the detached review copies `frame-review` and `render-review`. Judged landed another way and waiting on his word to delete, since git does not count them merged: the three 27 Nov kit branches and the six of 26 Nov, the night-* branches, the kept/* and backup/* copies, the review and map copies of the render slice, `brian/spawn-forks-a-session`. Not for main: `brian/tendy-overlay` (spike), `brian/tendy-mock`, `map-check`, the WebRTC spike. Parked by FD-R18: `brian/builder-turns-fixer`. `render-build` holds 7 uncommitted files that main already has.
