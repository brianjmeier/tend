ID: AFTER-57
Status: done
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# A listener whose next look is overdue looks at once, without a negative timer

**Why**: A daemon that starts with a listener's last look kept from long before prints `TimeoutNegativeWarning: -3141898`: `apps/daemon/src/listeners/index.ts:289` hands the timer `due - now`, which is negative when the next look was due while no daemon ran. The runtime clamps it to 1 ms, so nothing breaks today; the warning is noise in the log and the code leans on the clamp.

**What**: A look that is already due is taken at once, and the timer is never asked for a negative wait.

**How it is proved**: A test with the clock passed in: a boot with a kept last look older than the listener's interval looks once, at once, and asks the timer for no negative time.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/night-forkgate-REPORT.md`, "Review fixes", item 7; `/Users/brianmeier/dev/tend-worktrees/night-forkgate-CHECK-REPORT.md`.

## Comments
2026-11-29: filed from the second real fork run (AFTER-47); the cause was traced to the listener, not the fork.
2026-11-29: built on brian/night-settle: a look already due is armed with no wait (never a negative one), so it runs at once; a test boots with a kept look ten minutes old.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
