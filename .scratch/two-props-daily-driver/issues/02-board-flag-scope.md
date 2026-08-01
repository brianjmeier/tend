# 02 — Board flag: when, and at what scope?

Type: grilling
Status: resolved

## Question

Prop 2 (the shared board) should be removable so a potential public build ships
without it. Build the flag now or later, and what exactly does it gate?

## Answer

**Flag now, board-scoped** (Brian, 2026-07-31): a settings flag that hides the
shared board — session board column, context boards, board chips — and skips
registering the `board_update`/`board_look` agent tools. **Stays on:** context
presentation strips, intake panels, status channels, and `tend_render_artifact`
generic artifacts (they share plumbing with the board but are workflow UI).
Defaults ON for Brian; a public build would flip it. Spec in ticket 08.
