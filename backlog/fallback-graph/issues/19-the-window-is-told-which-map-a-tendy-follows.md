ID: FG-19
Status: needs-triage
Type: feature
Created: 2026-12-04
Project: fallback-graph
Spec: [Fallbacks are two kinds of map](../spec.md)

# The window is told which map a Tendy follows

**Why**: When a garden offers two or more fallback maps and a Tendy follows the garden, the daemon picks the serving map by role and the window is not told which. The picker then cannot mark the map in use: it checks the garden's line and no card says it is the one in use. With one map, or with a map pinned, the window knows.

**What**: The picker marks the map a Tendy follows, and the card it stands on, in every case.

**How**: One field on what the daemon tells the window about a Tendy: the name of the map it follows, filled from the same place the daemon starts it on. The picker reads it; nothing guesses.

**How it is proved**: A garden with two maps and a Tendy following the garden: the picker checks the serving map's head and says which card is in use.

- 4 Dec, 03:59 (FD-R560): filed from the build of AFTER-290. Not begun.
