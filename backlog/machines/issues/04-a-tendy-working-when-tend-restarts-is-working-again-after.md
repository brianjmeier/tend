ID: MACH-04
Status: done
Landed: 81caac593b, 9a55a6fccc
Type: bug
Created: 2026-12-02
Project: machines
Spec: [Machines](../spec.md)

# A Tendy working when Tend restarts is working again after

**Why**: 2 Dec, his words: "I noticed some agents that were stopped by a restart to install were not awake after. Did we loose that on the port? It worked really well before." He installs several times a day, and each install restarts the daemon on both machines while Tendies are mid-turn. One that stays asleep is work lost until he notices.

**What**: A turn that was running when the daemon stopped, for any reason other than a hand stopping that Tendy, is revived at the next start, exactly once, with the words that continue interrupted work, when automations are on in its garden. A turn a hand stopped is not. With automations off the Tendy is not revived and its state says Tend stopped it.

**How**: The revival exists (`apps/daemon/src/boot/revive.ts`) and revives only a kept turn that still reads running. The daemon's own way down tells running turns "stopped", which is kept as resting, so the revival finds nothing; whether that write wins is a race. "Cut by Tend going down" becomes a fact the turn keeps, not a matter of which line of a shutdown ran last. The same day's earlier restarts delivered the words twice to each Tendy: found and fixed in the same lane.

**How it is proved**: On the daemon bench through the real stop path, not a hand-set record: a turn runs, the daemon stops each way it can stop, starts again, and the Tendy has the words once and is running. A person's Stop first: not revived. Two starts close together: still once.

- 2 Dec, 21:00 (FD-R487): a builder started; an independent read before it lands.
- 2 Dec, 21:30 (FD-R495): paused on his word at a clean point; its state is in the report beside the worktrees.
- 9 Dec: main fixed it. A cut is derived from the turn edges the conversation keeps, and a turn whose program is gone with no stop asked stays cut. The guard is "a Tendy cut off mid-turn by a restart carries on" in `apps/daemon/src/compose-listeners.test.ts`: the daemon's stop and a program that ended first are each revived once, a person's Stop is not, automations off reads stoppedByDaemon, and a start stopped mid-revive tells nothing.

## Joined from AFTER-286: A turn's start and end are kept with the conversation

**Why**: Whether a Tendy is in a turn is kept only in the state. When the state is older than the conversation, the daemon guesses from the rows (AFTER-281): a turn that finished inside the lost window is told to continue for nothing, a turn the program started by itself is missed, and a Home moved from a machine whose clock ran ahead can read as cut.

**What**: The conversation records a turn's start and end. The record's turn becomes a cache that a start derives again, and the guessing pass goes.

**How**: The events exist live (`started`, `ended`, `stopped`); they are written beside the rows, flushed.

**How it is proved**: The three cases above, each on the bench.

- 3 Dec, 20:55 (FD-R548): filed from the build of AFTER-281 as its larger subtraction. Not begun.

## Comments

- 4 Dec: joined from AFTER-286, whose items are carried above. Brian, 4 Dec: "Merge the 16 into 9."
