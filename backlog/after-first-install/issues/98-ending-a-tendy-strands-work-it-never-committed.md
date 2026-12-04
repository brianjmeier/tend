ID: AFTER-98
Status: done
Status was: todo
Landed: 6de7c71460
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
2026-11-30, 04:07: seen again, with a commit this time. The Builder had committed and pushed nothing. `garden.end` answered only `{"ended": …}`; Tend archived the commit under `refs/tend/archive/` and removed the worktree, as it is built to. The Gardener, told nothing, wrote that the commit was "on this worktree's branch". The board read "Nothing grows here yet." So the work is not lost, and nothing says where it went: what became of the folder is known when the end is made (removed, archived under a ref, or kept with a reason) and is kept on the ended record, but it reaches neither the tool's answer nor a tool's view of an ended Tendy. The smallest first part is that `garden.end` answers it in words.
2026-11-30, 04:44: first part built on `brian/night-endsays`: the daemon's end answers, beside the id, one sentence on what became of the ended Tendy's folder, and `garden.end`'s description says so. Found on the way: nothing was being lost. Removing a worktree that holds uncommitted changes is refused by the repository's real code and by its fake, so the folder is kept; and restoring an ended Tendy brings its archived commits back. An isolated reviewer found two sentences that could be false or carry a raw ref, a path or git's own error text (a folder that was already gone was said to have held nothing unpushed; a kept folder's sentence was built from the fault's words). Both are being fixed: the sentence is fixed words chosen by what happened, the fault's words go in a field of their own, and the stored record keeps its shape. Not built in this part: how many commits were archived, the refusal with a required field that the ticket's What names, and anything on the board.
2026-11-30, 05:06: the first part is on main at `4154c3b2ca`, 8 commits, after the review's four fixes and a green whole suite (every group, the seal bed included). Each outcome of giving up a folder is its own case with fixed words: gone with nothing unpushed; already gone, so nothing could be checked; a reading copy gone; commits archived and back on a restore; kept for uncommitted changes, for unpushed commits, for a failed archive, or because Tend could not remove it. A kept folder and the fault's own words are fields of their own. In no install yet: 0.1.22 is the release, and this follows in the next one. Not tried on a real agent.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 6de7c71460; with 4154c3b2ca. What it left is carried into AFTER-285.
