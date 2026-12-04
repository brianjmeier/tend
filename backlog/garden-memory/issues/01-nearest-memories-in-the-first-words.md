ID: MEM-01
Status: wontfix
Type: question
Created: 2026-12-04
Project: Garden memory
Spec: [Garden memory](../spec.md)

# The nearest memories are in a Tendy's first words

**Why**: "the memory points that are closer to the agent should be easier to access, more in context". Today they are first in `memory.recall` and on the board, but an agent reads them only when it asks.

**The question**: may a toolkit add a few lines to the words a Tendy is launched with (`tendGuidance`, packages/programs/src/index.ts)? That is the fourth rung of "What a Tendy reads" and a core change: no toolkit adds launch words today. The debate dropped the alternative, an fyi on every keep to the Tendies one step away, as noise ("Calm is part of control").

**If yes**: the nearest few about lines (own garden and one step), read when the Tendy starts, at most five lines.

## Comments

**4 Dec, his ruling**: "no, only if the agents needs it. Agents should be aware of the tools of course." Memories are read when an agent asks, with `memory.recall`; no launch words carry them. The tools say when to use them: `memory.recall` says to read before starting on something, and `memory.keep` what to keep.
