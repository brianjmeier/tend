ID: AFTER-16
Status: done
Type: improvement
Created: 2026-11-28
Project: upkeep
Blocked by: nothing
Spec: [After the first install](../spec.md)

# Settings reopens on the tab you left

**Why**: Settings opens on Appearance every time, so going back to the Safety rules or Machines takes a press each time.

**What**: In one run of the app, Settings reopens on the tab last shown. A new window starts on the first tab.

**How it is proved**: A page test that opens Settings, goes to Machines, closes it, opens it again and finds Machines shown.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/eye2b-REPORT.md`, "Other things".

## Comments

- 2026-11-28: Settings reports the tab (and garden) shown to the window, which keeps it as React state for the run; closed and opened again, Settings opens there; a new window starts on Appearance (brian/night-smalls).
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
