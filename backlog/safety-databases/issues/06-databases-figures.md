ID: SAFE-06
Status: in-review
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested, and Brian's word (FD-R38)
Spec: [Safety and Databases: what the old app had and the new lacks](../gaps.md)

# The Databases region says how many it holds; disk and memory need new reads

**Why**: The old app showed counts, disk free and memory. Picked by Brian (FD-R25).

**What**: The count on the region's heading. Disk free and memory each need a new read: say what each takes before building either.

**How it is proved**: The heading's count matches the rows.

**Ref**: `toolkits/databases/index.ts` (`published`).

## Comments
- 2026-11-28: The count is built: a list a board draws says beside its title how many rows it holds, as a bound list region already did, so the Databases heading counts its databases. Disk free and memory are not built.
