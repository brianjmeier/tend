ID: STATE-3
Status: backlog
Landed:
Type: bug
Created: 2026-12-27
Project: state

# A removed listener's records leave the store

**Why**: Tend keeps for each listener when it looks next and how it last
went. `apps/daemon/src/listeners/index.ts` clears both when a listener goes,
but only one the running daemon knew: it compares what it runs with what it
is to run. A listener that an update removed is not in the new daemon, so its
records stay for ever. One store of 4,084 listener records held 315 of living
Tendies that nothing had looked at for two days, most of them from fifteen
removed listeners, and 507 of Tendies that have ended.

**What**:

- When the daemon starts, it clears the records of listeners that no loaded
  code declares and that no Tendy wrote.
- A toolkit that could not be loaded keeps its records: it may load at the
  next start.
- What a Tendy that ended leaves is cleared with it, unless a restore needs
  it.
- The rule stays in the module that writes the records.

**How to verify**:

- Start on a store with records of a listener the code no longer has: they
  are gone, and every other listener keeps its next look.
- With a toolkit that fails to load, its records stay.
- An ended Tendy that is restored listens as before.
