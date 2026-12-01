ID: AFTER-27
Status: done
Type: bug
Created: 2026-11-28
Project: upkeep
Blocked by: nothing
Spec: [After the first install](../spec.md)

# The plugin sheet closes on Escape and gives focus back

**Why**: The sheet shown under Settings › Machines for a plugin does not close on Escape, and "Not now" leaves focus on the page's body. Browse, Add a machine and Add a server each close on Escape with focus back on their press. Not new this night.

**What**: Escape closes the plugin sheet, and Escape or "Not now" returns focus to the press that opened it.

**How it is proved**: A page test: open the sheet from its press, Escape, the sheet is gone and the press has focus; the same for "Not now".

**Ref**: `apps/app/src/settings/plugins.tsx`; `/Users/brianmeier/dev/tend-worktrees/eye4-REPORT.md`, item 6.

## Comments
2026-11-28: moved focus into the plugin sheet on open, closed it on Escape, and returned focus via `useFocusBack`/`Opener` to `Look at it`, `Update`, or `Remove` on Escape or "Not now".
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
