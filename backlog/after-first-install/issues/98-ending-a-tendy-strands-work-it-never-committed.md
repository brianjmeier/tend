ID: AFTER-98
Status: todo
Type: bug
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# Ending a Tendy strands work it never committed, and nothing says so

**Why**: In the third trial of 30 Nov a Builder made its change, left it uncommitted in its worktree and left the result `done`. Asked where the work stood, the Gardener ended the Builder with `garden.end`, as its skill says to do once work is finished. The change then sat in a worktree no Tendy held, and the garden's board read "Nothing grows here yet." The person would have believed the work was done and gone.

**What**: `garden.end` on a Tendy whose worktree holds changes that are not committed, or commits that are on no pushed branch, does not end it silently: it answers what is unsaved and where, and ends it only when the caller says to end it anyway, in a required field of the call. The board keeps showing an ended Tendy's unsaved work until the person drops it. A result of `done` left over uncommitted work says so on the card.

**How it is proved**: Tests at the garden toolkit with the repository's fake: an end over uncommitted work is refused with what is unsaved; the same end with the field set ends it and the answer names the folder. In a browser: the card of an ended Tendy with unsaved work.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/night-aware-TRIAL-REPORT.md`, "A third time". AFTER-91.

## Comments
2026-11-30, 04:12: seen again, with a commit this time. The Builder had committed and pushed nothing. `garden.end` answered only `{"ended": …}`; Tend archived the commit under `refs/tend/archive/` and removed the worktree, as it is built to. The Gardener, told nothing, wrote that the commit was "on this worktree's branch". The board read "Nothing grows here yet." So the work is not lost, and nothing says where it went: what became of the folder is known when the end is made (removed, archived under a ref, or kept with a reason) and is kept on the ended record, but it reaches neither the tool's answer nor a tool's view of an ended Tendy. The smallest first part is that `garden.end` answers it in words.
