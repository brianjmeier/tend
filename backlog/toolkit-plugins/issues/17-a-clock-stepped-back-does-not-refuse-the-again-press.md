ID: PLUG-17
Status: ready-for-agent
Type: bug
Created: 2026-12-03
Project: toolkit-plugins
Spec: [Sharing toolkits as plugins](../plan.md)

# A clock stepped back does not refuse the Again press

**Why**: `mayReadAgain` in `packages/tend/src/source-reads.ts` answers "soon" for a negative age. After the machine's clock is set back, a person's Again on a board is refused until the clock catches up with the last read. Scheduled reads are not touched: they run on the daemon's timers. Found by the backlog board's builder on 3 Dec, while fixing the same fault in Upkeep's own gate; the daemon's fetch call had it too and was fixed there.

**What**: a last read that lies in the future counts as old, so Again reads.

**How**: one comparison in `mayReadAgain`, as in `fresh()` of `packages/tend/src/fetched.ts`.

**How it is proved**: a test through `garden` with the manual clock's wall time stepped back an hour (`stepWall`): Again reads at once.

- 3 Dec, 01:29 (FD-R513): filed, not built.
