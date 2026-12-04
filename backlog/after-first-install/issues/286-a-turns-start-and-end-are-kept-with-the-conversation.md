ID: AFTER-286
Status: wontfix
Type: task
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# A turn's start and end are kept with the conversation

**Joined into AFTER-244** (A Tendy working when Tend restarts is working again after) on 4 Dec. Its items are carried there; this file stays as the record.

**Why**: Whether a Tendy is in a turn is kept only in the state. When the state is older than the conversation, the daemon guesses from the rows (AFTER-281): a turn that finished inside the lost window is told to continue for nothing, a turn the program started by itself is missed, and a Home moved from a machine whose clock ran ahead can read as cut.

**What**: The conversation records a turn's start and end. The record's turn becomes a cache that a start derives again, and the guessing pass goes.

**How**: The events exist live (`started`, `ended`, `stopped`); they are written beside the rows, flushed.

**How it is proved**: The three cases above, each on the bench.

- 3 Dec, 20:55 (FD-R548): filed from the build of AFTER-281 as its larger subtraction. Not begun.
- 4 Dec: joined into AFTER-244. Brian, 4 Dec: "Merge the 16 into 9."
