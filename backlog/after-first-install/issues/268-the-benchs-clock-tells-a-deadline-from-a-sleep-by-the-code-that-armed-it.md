ID: AFTER-268
Status: needs-triage
Type: improvement
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# The bench's clock tells a call's deadline from a sleep by the code that armed it

**Why**: Four Upkeep bench tests failed now and then under load (3 Dec, seen in two landing suites). The cause was the tests: the bench's clock leapt a minute while a read was still running, its 60 s deadline fired, the desk was kept as it last was, and the test read no rows. The fix (808b67c6ec) makes every leap wait until no call's deadline is armed. To know which timers are deadlines the clock reads the stack that armed each one, since a deadline and a 60 s sleep look the same through the clock's interface. A guard test fails if that reading stops working, so it cannot go quiet; it is still a shortcut.

**What**: The bench knows a call is under way by a seam, not by a stack. And the file-wide helper that leaps one second at a time, used across the daemon's whole bench outside Upkeep, cannot leap past a deadline either: forty of its steps can today.

**How**: Either the world's `within` (`packages/world/src/index.ts:38`) arms its deadline through a call of the clock's own that a fake can tell from a sleep, or the bench counts calls under way where it already wraps the daemon's processes. Read the report first: `upkeep-FLAKE-REPORT.md` in the lead's side folder. shortcut: the stack is read on every timer of the daemon's bench (about 5 s on a 240 s suite, within the spread between runs), upgrade when the clock's interface is next touched or a test outside Upkeep fails this way.

**How it is proved**: The guard test of 808b67c6ec passes with the stack reading gone, and the one-second helper has a test where a read held open sees forty leaps and keeps its deadline.

- 3 Dec, 11:58: filed with the flake fix on main.
