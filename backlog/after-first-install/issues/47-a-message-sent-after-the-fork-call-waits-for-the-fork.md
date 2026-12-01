ID: AFTER-47
Status: done
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# A message sent to a Tendy after it called garden.fork waits until the fork is launched

**Why**: The first real fork on Claude Code (28 Nov, haiku, scratch daemon) showed a message sent to the starter while its turn still ran reach the starter 35 ms after the turn ended, before the fork was launched. The fork then carried that message and a filler line "No response requested.", so a fork can read as its own a thing asked of its starter. On Pi a message sent mid-turn is folded into the same turn, so the fork carries it and its answer too. FD-R147 rules that the starter's next turn waits for its forks.

**What**: From the moment a Tendy's `garden.fork` call is accepted until every fork it started is launched and told its first words (or 30 s have passed, as today), no message for that Tendy reaches its program: Tend holds it, on both programs, whether it was sent while the turn still ran or after. Held messages then arrive in the order sent. The person sees them as waiting, in the words a queued message already has.

**How it is proved**: A test on the stand-in programs for each of Pi's and Claude Code's ways of taking a message mid-turn: a message sent after the fork call and before the turn's end is not in the fork's history and reaches the starter after the fork's launch. One real fork on each program again, with a message sent 0.3 s after Start.

**Ref**: report `/Users/brianmeier/dev/tend-worktrees/night-forkreal-REPORT.md`, "Claude Code: haiku" attempt 2 and "Pi" attempt 3; FD-R147, FD-R150.

## Comments
2026-11-29: filed from the first real fork on Pi and on Claude Code (the check of AFTER-03).
2026-11-29: built on brian/night-forkgate. While a fork its Tendy started waits, no message reaches the Tendy's program: Tend keeps it in the Tendy's queue, shown as queued, neither steered into the turn (Pi) nor begun when the turn ends. It goes, in the order sent, once every such fork is launched, told its first words and has named its conversation (Claude Code reads the conversation it forks only then), or 30 s after its take began.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
