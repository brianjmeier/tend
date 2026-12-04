ID: AFTER-130
Status: needs-triage
Status was: todo
Type: improvement
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# What the third review of Home's move left

**Why**: 30 Nov, the third isolated review of "Home moves to another machine by the person's press" (AFTER-105) named two things that may wait and were left out of the fourth round (FD-R281).

**What**:

1. A commit of the daemon's store survives power loss. Each commit is atomic against the process dying (parts first, then the slots rotate by rename and the new index is written), but nothing is synced to disk, so after a power cut the system may have kept the renames and not the index, or the reverse. Decide where a sync belongs and what it costs per commit; a move of Home is the commit where it matters most.
2. The key that says where Home moved from is not left behind on the machine Home leaves.
3. A machine that holds a copy of Home that has not settled is not unlinked without a word: today, when the last message of a move is lost and the person then removes that machine under Machines, the copy there takes no turn and has no press, and this machine shows no Home and no row for it. Linking it again ends it. Either the unlink is refused in words while that copy has not settled, or the page says what to do. (Fourth review, finding 4, FD-R285.)

**How it is proved**: For 1, a test on the store's own disk adapter with an injected disk that drops everything not synced: after any cut the store reads either the old commit whole or the new one whole. For 2, the two-daemon move test reads the leaving machine's keys after the drop and finds none of Home's.

**Ref**: FD-R281. `home-move-REVIEW3.md` beside the worktrees ("Hard stop", "Deleted state"); `apps/daemon/src/state/disk.ts`.

## Joined from AFTER-163: What the machine sign-in press leaves

**Why**: 1 Dec (FD-R316): the sign-in press for a machine whose sign-in has run out (AFTER-158) is on main; its two reviews and its builder left these.

**What**:

- No press over the phone's relay: on the phone the banner says the sign-in has run out and offers only "Try again".
- No tool for a Tendy: it would need a way to ask the person for a code without ever seeing it.
- On a wide screen the sign-in panel opens across the whole page under the top banner.
- Text a far machine prints before its ready line can read as signed out.
- When the sign-in program is not where the daemon looks for programs, the refusal names the vendor's product ("… could not be started on this machine"), the one place a vendor's name still reaches a surface.
- The whole flow is proven against fake programs only. The real one shows the next time the sign-in runs out: watch that first use.

**How**: The first two are builds of their own; the next three are words and sizes in one file each.

## Comments
- 30 Nov, the fifth review (FD-R288) adds, all "may wait": state stored by an earlier round of the branch on a machine that had let Home go reads as nothing remembered, so a far copy never settles (no machine of his ran such a build); two builds of the branch cannot read each other's messages, so both machines are installed together; a peer that names one Home with another Home's number still raises the first one's memory (no code path sends it); the search walks states twice because the restart count is part of its state key (79.8 s for the file, no test over 2 s). `home-move-REVIEW5.md` findings 2, 4, 5 and 7 beside the worktrees.
- 4 Dec: joined from AFTER-163, whose items are carried above. Brian, 4 Dec: "Merge the 16 into 9."
