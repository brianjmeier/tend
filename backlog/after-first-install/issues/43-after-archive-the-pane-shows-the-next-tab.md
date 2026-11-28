ID: AFTER-43
Status: todo
Type: bug
Created: 2026-11-28
Project: upkeep
Spec: [After the first install](../spec.md)

# After Archive the pane shows whichever tab was beside the garden's

**Why**: Archiving a garden closes its tab, and the pane then shows the tab next to it. In the look of 28 Nov that was Settings, which reads as if Archive had opened Settings. The notice "Cedar is archived. · Restore" does show.

**What**: After Archive the pane shows the garden above the archived one (Home when there is none), opened in the tab that closed. Closing a tab by hand keeps today's rule.

**How it is proved**: A page test: with a garden's tab and a Settings tab open, Archive leaves the pane on the garden above, with the notice.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/eye7-REPORT.md` item 9 ("Small").

## Comments
2026-11-28: filed from the second look at the head strip. Small; not part of FRAME-25 or FRAME-26.
