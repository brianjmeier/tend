ID: SAFE-04
Status: in-review
Type: bug
Created: 2026-11-27
Project: upkeep
Blocked by: SAFE-03
Spec: [Safety and Databases: what the old app had and the new lacks](../gaps.md)

# The list of refused calls is empty after a daemon restart, and once missed a refusal

**Why**: The list is read from memory (the last 500 checks), so a restart empties it. Separately, in one scratch run a refusal whose ask was shown did not appear in the list; it could not be reproduced after an ordering fix, and its cause is not known.

**What**: Decide whether refused checks are written to the daemon's state (a capped part read at start). Reproduce or rule out the missed refusal: check first whether the list had re-read since the refusal (it re-reads once a minute).

**How it is proved**: A refusal made before a restart is listed after it; a test that raises a refusal and reads the list at once.

**Ref**: `memJournal` in the daemon; SAFE-03.

## Comments
- 2026-11-28: built on brian/night-home. A refused call is kept in the daemon's state (part gate/refused, the newest 300) and read at start, so it is listed after a restart. The missed refusal did not reproduce: tend.refused() holds a refusal at once, but Home's list re-read once a minute; it now reads the boards' lists again on each refusal that raises an ask.
