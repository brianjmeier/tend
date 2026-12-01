ID: AFTER-15
Status: done
Type: bug
Created: 2026-11-28
Project: upkeep
Blocked by: nothing
Spec: [After the first install](../spec.md)

# The phone's Settings choices have room for a thumb

**Why**: At phone width the choices in Settings (a Safety rule's "Then" choices, the plugin field, the Settings tabs) are 28 px tall. A thumb needs about 44 px. Seen on the night of 28 November in a browser at 380 px with touch.

**What**: Every press and choice in Settings is at least as tall on a phone as the foot's presses are, without changing the desktop's sizes.

**How it is proved**: The seal bed's phone window measures each press on the Safety rules and plugin pages and finds none under the foot's height.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/eye2b-REPORT.md`, item 8 (shot 41).

## Comments

- 2026-11-28: On a phone, the choices on a track (Settings tabs, a Safety rule's choices) and the typed fields (kit FIELD, the declared settings' field, the number field) take the foot's touch height, touch:min-h-11; desktop sizes unchanged. Proved by page tests asserting the class on each press and choice of a Safety rule being added, the Settings tabs and the plugin field, not by the seal bed, which draws no Settings page (brian/night-smalls).
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
