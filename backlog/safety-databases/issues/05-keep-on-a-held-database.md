ID: SAFE-05
Status: in-review
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested, and Brian's word (FD-R38)
Spec: [Safety and Databases: what the old app had and the new lacks](../gaps.md)

# Keep on a held database stops its idle take-back

**Why**: The idle stop runs on a setting, with no way to keep one database. Picked by Brian (FD-R25).

**What**: A press on a held database's row, and a tool an agent can call, that stops the idle take-back for that one, with a way to undo it; the row says it is kept.

**How it is proved**: A kept database is skipped by the idle watch and an unkept one is not; the press and the tool do the same thing.

**Ref**: `toolkits/databases/index.ts` (`watch`).

## Comments
- 2026-11-28: Built. Each database row has Keep beside Release, and Stop keeping once kept; `databases.keep { tendy, kept }` is the same thing for an agent (the Builder holds it), for a database in the caller's garden's tree. A kept database is not stopped by the idle watch; its row ends "kept, so it is not stopped when unused". A list row can now carry a second press (`also`).
