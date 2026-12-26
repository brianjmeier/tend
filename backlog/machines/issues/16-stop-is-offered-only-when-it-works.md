ID: LINK-16
Status: backlog
Landed:
Type: bug
Created: 2026-12-26
Project: machines

# Settings offers Stop only while the machine's daemon can be stopped

**Why**: While Tend itself starts a linked machine's daemon, for example to
replace an older build, Settings shows Stop on its row. The press is refused:
"stop it once it has started" (`pressOn` in
`apps/daemon/src/machines/linking.ts`). The row (`daemon-row.tsx`) offers
Stop for any start on a connected machine, and does not know who began it.
Found by reading, not yet seen.

**What**:

- What may be pressed on a machine's row is decided in one place, by the
  daemon, and the row draws that.

**How to verify**:

- While this daemon starts the machine's, the row offers no Stop.
- While the machine starts by itself, Stop is there and works.
