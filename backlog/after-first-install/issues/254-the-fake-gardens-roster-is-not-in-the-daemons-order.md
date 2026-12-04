ID: AFTER-254
Status: wontfix
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# The fake garden's roster is not in the daemon's order

**Joined into AFTER-266** (The fake garden lands and moves unlike the real one) on 4 Dec. Its items are carried there; this file stays as the record.

**Why**: the daemon lists Tendies in the order they started, and a Tendy that takes a role keeps its place (`apps/daemon/src/tendies/index.ts`). The fake garden moves an entry to the end on every change (`packages/tend/src/testing/fakes.ts`, `fakeRoster.put`), so also on every turn's end and every role change. Toolkit code that reads the roster's order passes on the fake and does something else on the daemon. An independent review found it on 3 Dec: a rule "the first Tendy in the role" was green in every test and wrong on the daemon.

**What**: the fake garden's roster keeps start order, and a change leaves an entry where it is.

**How**: `fakeRoster.put` replaces in place; only a new entry goes to the end. If a test relied on the old order, it was relying on the fault.

**How it is proved**: the garden contract (`packages/tend/src/testing/contract.ts`) gains: three Tendies start, the first ends a turn and takes a role, and the roster is still in start order; it runs against the fake and the daemon.

- 3 Dec, 04:31 (FD-R517): filed, not built.
- 4 Dec: joined into AFTER-266. Brian, 4 Dec: "Merge the 16 into 9."
