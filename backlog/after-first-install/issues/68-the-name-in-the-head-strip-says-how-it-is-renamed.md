ID: AFTER-68
Status: done
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# The name in the head strip says how it is renamed

**Why**: The garden's name in the head strip is a press named "Rename Lupin" that does nothing on one press: only a double-click opens the field. It has no tooltip, so nothing says so.

**What**: One press, or Enter on it by keyboard, opens the name's field (the lead's lean: a press named "Rename" renames), and it has a tooltip with its whole action. The other way: keep the double-click and say it in the tooltip.

**How it is proved**: A page test: one press on the name opens the field with the name selected; Enter on the focused name does the same; the tooltip reads the whole action.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/canvas-line-LOOK3-REPORT.md`, new finding 13; `apps/app/src/descriptions/name-in-place.tsx`.

## Comments
2026-11-29: filed from the third look by eye at the canvas line on a scratch daemon.
2026-11-29: built on brian/night-nits: one press or Enter on the head's name opens its field with the name selected, and its tooltip reads Rename and its key from the keys table.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
