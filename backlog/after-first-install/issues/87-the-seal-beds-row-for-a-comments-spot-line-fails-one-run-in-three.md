ID: AFTER-87
Status: done
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# The seal bed's row for a comment's spot line fails one run in three

**Why**: On 29 Nov `bun run test:seal` exited 1 once in three runs on one tree: layout row 15 said the line asking for a spot lay past a 380 px phone pane (`native/shell/tests/seal/laid.ts`, near line 667). No commit on that tree touched comments. A test that fails by timing is a defective test or a defect in the app, never load (FD-R186).

**What**: The cause is found and fixed where it lives: the app, if the line can really be drawn past the pane for a frame a person can see or act on; the bed, if it reads the box before the page has settled. No limit is raised and no retry is added.

**How it is proved**: The row green over many runs in a row, with the cause named and a test that fails without the fix where one can.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/night-sealrow-BUILD.md`. FD-R186.

## Comments
2026-11-29: seen by the fixer of `brian/night-frame19`; started on `brian/night-sealrow` from main.
2026-11-29: the cause is a defect in the app, not the bed. The size of a card's bar was measured only when its element changed; Comment swaps the toolbar for the asking line inside the same element, so the line was first placed by the toolbar's size, past a 380 px pane, and moved in after the paint. Fixed on `brian/night-sealrow` (the size is read before every paint), with a fast failing test first; 7 seal runs green in a row. With an isolated reviewer.
2026-11-29: on main (eeaace51a7), after an isolated review that said ship. The reviewer found two places with the same kind of fault, which FRAME-40 takes.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
