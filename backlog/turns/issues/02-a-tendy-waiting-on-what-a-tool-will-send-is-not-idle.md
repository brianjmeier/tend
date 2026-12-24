ID: TURN-2
Status: landed
Landed: ca8b37734
Type: bug
Created: 2026-12-24
Project: turns
Reports: a63f309a2d00e5ff5eab66ae26f60336fe0f570af1b0de37694c26aabd5b4011

# A Tendy waiting on what a tool will send it is not idle

**Why**: When a Tendy's turn ends with no result, Tend reminds it, and marks
it Stalled if it goes idle again (`apps/daemon/src/finishing/index.ts`). A
turn is excused only while the Tendy runs something, waits on an approval or
waits on Tendies it started. A tool that answers "not yet, you'll get mail"
does not count. A Fixer asked for a database with `databases.lease`, got
`building`, and ended its turn to wait for the mail the tool promised. Three
seconds later Tend said nothing it started still worked toward its result,
and six seconds after the ask its Gardener was told it had stalled.

**What**:

- Work a tool has promised to finish and mail back to a Tendy counts toward
  its result until that mail comes or the work fails, for every tool that
  makes such a promise, not only database leases.
- Meanwhile the Tendy shows as waiting on it, gets no reminder, and no stall
  goes to the Tendy that started it.

**How to verify**:

- A lease answered `building`, then the turn ends: no reminder and no stall
  until the lease is ready or fails; after that, the usual reminder holds.
- A turn that ends with nothing pending is still reminded, as today.
