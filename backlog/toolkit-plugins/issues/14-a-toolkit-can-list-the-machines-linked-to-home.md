ID: PLUG-14
Status: ready-for-agent
Type: improvement
Created: 2026-12-02
Project: toolkit-plugins
Spec: [Sharing toolkits as plugins](../plan.md)

# A toolkit can list the machines linked to Home

**Why**: Upkeep's board reads reports from every machine on the roster and every machine it has read before. A machine nobody read before its last Tendy left is never asked, so a report filed there in that last minute never reaches the board; and nothing lets a person or an agent say a machine is gone for good, so its "could not be read" card stays. The SDK gives a toolkit no list of linked machines.

**What**: A toolkit reads the machines linked to Home, with the name Tend shows a person and whether the link is up.

**How**: A general read beside the roster (the Machines page already has the facts); Upkeep reads that list instead of remembering machines, and a machine that leaves the list leaves the board with its rows kept a stated time.

**How it is proved**: A test through `garden` with a linked machine that never held a Tendy: its report shows; unlinking it removes its card.

- 2 Dec, 23:25 (FD-R507): filed, not built.
