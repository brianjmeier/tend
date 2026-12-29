ID: LEASE-2
Status: backlog
Landed:
Type: feature
Created: 2026-12-28
Project: leases

# A database rests with its Tendy

**Why**: A Tendy that rests keeps its local database running, for hours. On a machine with many Tendies that is most of its load.

**What**:

- Leasehold gets a call, for the host only, that stops a database and keeps its data once nothing works in it. A database that is kept on, or used again, does not stop.
- Tend sends it for a Tendy that has rested for 15 minutes. A page held up by an open question counts as use.
- The Tendy learns of it when it next works. Nothing wakes it for that.
- This needs a release of Leasehold first.

**How to verify**:

- Rest a Tendy: its database stops, its data is there at the next lease, and no turn began.
- A long copy or migration is never cut off.
- Measure how long a restart takes before the 15 minutes are settled.
- The fix's commit ends with `Fixes-report: 0520f857cf6c`.
