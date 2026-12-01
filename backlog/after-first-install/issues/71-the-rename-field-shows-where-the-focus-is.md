ID: AFTER-71
Status: done
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# The rename field in the head strip shows where the focus is

**Why**: The name's field in the head strip draws no focus ring: its classes `outline-none focus-visible:outline-2` cancel out in the built CSS, so a person typing a name sees no ring round the field.

**What**: The field carries the app's one focus ring, as other fields do.

**How it is proved**: A test of the field's classes against the app's focus ring, and a row in the layout bed if cheap: the focused field has an outline.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/night-nits-REPORT.md`, "Noticed, not fixed"; `apps/app/src/descriptions/name-in-place.tsx`.

## Comments
2026-11-29: filed from the small-defects lane, which saw it in the built CSS and left it.
2026-11-29: the review of the small defects found the cause: `outline-none` beside the focus-ring token draws no ring in Tailwind 4, on the rename field (which also names a second token) and on the long-text field. Being fixed with those defects' review fixes on the canvas line.
2026-11-29: built on brian/night-nits: the head's name field and long text draw the app's one focus ring by FOCUS_RING, with no outline-none taking it off.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
