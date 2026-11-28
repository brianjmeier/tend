ID: SAFE-01
Status: in-review
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested, and Brian's word (FD-R38)
Spec: [Safety and Databases: what the old app had and the new lacks](../gaps.md)

# A Safety outage shows in Health

**Why**: A run showed Health saying "Nothing has gone wrong" while every shell call was refused, because the reviewer could not answer. Picked by Brian (FD-R25); parked for the install (FD-R38).

**What**: Where a reviewer is set and cannot start or does not answer, Health shows trouble naming the cause, from the first check that is not judged, and clears when a check is judged again. No ask on Home; the per-call asks stay (FD-R21, FD-R37). The daemon learns "not judged" as a third answer beside allow and refuse, produced only by the review.

**How it is proved**: A test where the reviewer does not answer: Health names it; the blocked Tendy's ask is raised as today; a later judged check clears the trouble. One module decides the state from handed-in reads and a clock.

**Ref**: `toolkits/safety-rules/review.ts`, `apps/daemon/src/gate/`; branch `brian/stations-seen`.

## Comments
- 2026-11-28: Built. The review answers a third answer, not judged, when no reviewer starts, it leaves, the check does not reach it or it does not answer in 40 s; the gate refuses the call as before, so the Tendy's ask is raised as today. One module (`apps/daemon/src/gate/outage.ts`) turns those answers into Health trouble on that machine, "About Safety's reviewer on <machine>" with the newest cause, counted from the first check not judged, and clears it at the next check the review judges; a call the rules decide alone neither starts nor clears it.
