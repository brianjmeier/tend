ID: AFTER-281
Status: done
Landed: bb87e89abc
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# A Tendy cut off is carried on when its record is older than its conversation

**Why**: A start carries on only the Tendies whose record says a turn was running. After a state from nine minutes earlier was put back, four Tendies that had started a turn in those minutes were recorded as resting: nothing tried them, and `tendy.continue` refuses them ("No turn … was interrupted"). A fifth was tried and its program did not start, most likely because its worktree folder had been swept. His words: "some agents are not up, as in they didnt resume"; told to write to each one: "i cannot know that. Home has to figure out which ones where stop mid work".

**What**: At every start, before anything is revived, a record that says resting is made true from its conversation: when the conversation ends inside a turn, the Tendy is carried on like any cut turn. A Tendy revived whose worktree folder is gone gets its checkout back first, or the refusal says the folder is gone.

**How**: The record's turn is a cache of the conversation's events (`apps/daemon/src/tendies/index.ts` near 2086); at a start it is derived again from the conversation's end. `boot/revive.ts` stays as it is.

**How it is proved**: On the bench: a turn starts after the kept copy was made, the state is replaced by that copy, the daemon starts, and the Tendy hears "Continue the interrupted work." once. A revive with the folder removed.

- 3 Dec, 19:28 (FD-R547): filed from the incident on the devbox; being built on `brian/carry-on`, first of the four since he has Tendies standing still, to be read by an independent reviewer since it changes what wakes a Tendy.
- 3 Dec, 20:55 (FD-R548): what the build found. A conversation keeps no record of a turn ending, only rows; so a resting record is made cut when its conversation holds a person or mail row after it with no stop after, and a picked answer is not such a row. A turn that finished inside a lost window is told to continue once for nothing. On the devbox 10 of 48 live Tendies had no folder on disk after the sweep that ran on the empty roster, 7 of them garden heads, whose reading folder is made only at a first launch: that is the launch that "did not start". The fix makes a reading folder and a worktree again at a refused relaunch, a worktree from the Tendy's own local branch only, and says the folder does not exist when it does not.
- 3 Dec, 21:41 (FD-R550): on main as bb87e89abc. Reviewed three times, then picked again onto the state fix, where two picks were amended so every commit type-checks: the sweep now takes what each Tendy is, and a checkout names where it comes from. Accepted limits, his to overrule: a turn that finished inside a lost window is told to continue once; a turn the program started by itself is missed; a hand-made empty folder is launched in as it is. Left: turns kept with the conversation (AFTER-286).
