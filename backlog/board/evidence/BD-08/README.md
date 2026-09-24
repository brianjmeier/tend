# BD-08 — visual proof, 2026-09-24

## Additive line/path halo repair

The bind target's line, arrow and ink-path halo now follows the painted
stroke (and an arrow's open head) instead of drawing a rectangle around its
bounds. A luminance mask cuts out the ink plus 3 screen px; the remaining
accent contour is 2 screen px thick at every zoom. An arrow's label keeps a
separate rounded rectangle, because the label itself is a bind hit area.

![Diagonal line and zigzag path halo](line-path-halo.png)

[`line-path-halo.svg`](line-path-halo.svg) is a standalone rendering of the
same mask and widths that `bind-halo.ts` supplies; it is a geometry proof,
not a new app screenshot. The behavior-first `BoardCanvas.test.tsx` case
checks that a dragged endpoint binds to the line/path and that the one halo
element carries their route, cutout, 3 px gap and 2 px stroke at 50% and
200% zoom. The new pure geometry tests and the existing pen, history and
live-routing tests pass (63 tests). The canvas test could not load in this
isolated checkout because the available `node_modules` lacks Base UI; no
dependency was installed. The pre-existing desk/iPad captures below prove
the other target shapes and pointer modes; a real app line/path capture
remains for the next equipped visual run.

A selected arrow or line wears a handle at each end. Dragging one re-points
that end, and the shape it would bind to wears a halo. The `arrow-ends`
scenario runs on the desk (1440×1000) and on the iPad landscape (1366×1024)
and portrait (1024×1366) profiles. Each profile uses **a mouse, a finger and
a pen** (CDP touch and CDP pen). The pen works under Select; BD-45 proves it
again with the pen's Lasso.

    bun tooling/visual/board-proof.mjs --scenario arrow-ends     # after, on this branch at 42080c34
    bun tooling/visual/board-proof.mjs --scenario arrow-ends     # before, from a detached worktree at 3e31810a
    bun tooling/visual/board-proof.mjs --scenario arrow-ends     # pre-fix, from a detached worktree at 8d5a4e1e
    bun tooling/visual/board-proof.mjs --scenario hit-areas      # on this branch at 42080c34
    bun tooling/visual/board-proof.mjs --scenario move-drag      # on this branch at 42080c34

- **After** (this folder): the branch at `42080c34`, on its own dev server.
  That commit only adds the refused-leg reading to the scenario on top of
  `c58ba84a` (the review fix to `pen.ts`), so the canvas is the fix's.
  **162 checks pass and 0 fail**, 54 on each profile. Exit 0.
- **Before** (`before/`): the same scenario (the `42080c34` copy of
  `arrow-ends.ts`), run from a detached worktree at `3e31810a`. That commit
  adds only the scenario to the base branch `claude/board-dm-live-move`
  (`04f36ab1`), so the canvas is the base's. **27 checks pass and 18 fail**,
  9 and 6 on each profile. Exit 1. With no end handle, the walk never starts,
  so the refused-leg checks are never reached there.
- **Pre-fix** (`pre-fix/`): the same scenario, run from a detached worktree
  at `8d5a4e1e`, the feature before the review fix. **153 checks pass and 9
  fail**, 3 on each profile: with its end over intake, "then" was drawn
  collapsed onto intake's centre, though the release there is refused and
  leaves it on rank. Exit 1. It holds the over-intake shots, the facts and
  the log.

The audit's fact, as the before run prints it for every hand:

    "then"'s end handles under the mouse (screen px): {"from":null,"to":null}
    the outlines as the mouse drew a new arrow over rank: []

The review's fact, over intake (refused), as the pre-fix run prints it:

    "then"'s ends mid-drag over intake, under the mouse (board units): {"from":{"x":119.99998569488525,"y":88},"to":{"x":119.99998569488525,"y":88}}
    FAIL mouse: over intake (refused) "then" is drawn as it stands, still ending on rank

The after run prints:

    "then"'s end handles under the mouse (screen px): {"from":{…},"to":{…}}
    "then"'s ends mid-drag over intake, under the mouse (board units): {"from":{"x":200,"y":88},"to":{"x":300,"y":88}}
    ok   mouse: over intake (refused) "then" is drawn as it stands, still ending on rank
    "then"'s ends mid-drag over deliver, under the mouse (board units): {"from":{"x":200,"y":88},"to":{"x":560,"y":88}}
    "then"'s ends after the mouse re-point (board units): {"from":{"x":200,"y":88},"to":{"x":560,"y":88}}

## Before and after (every profile, and each of the mouse, the finger and the pen)

| Step | Before (`3e31810a`, base canvas) | Pre-fix (`8d5a4e1e`) | After (`42080c34`) |
| --- | --- | --- | --- |
| "then" picked | no handle at either end | a round handle at each end | a round handle at each end |
| its `to` end walked over intake (the other end's shape) | nothing to drag | no halo; "then" drawn collapsed onto intake's centre | no halo; "then" drawn as it stands, still ending on rank's left side |
| over the bare sheet | nothing to drag | no halo | no halo |
| over deliver | nothing to drag | one halo on deliver | one halo on deliver, 2 screen px, outside its rim; "then" is already drawn ending on deliver's rim |
| released | nothing to release | "then" ends on deliver's rim | "then" ends on deliver's rim; one ⌘Z puts it back on rank |
| a new arrow drawn from gate over rank | no halo | one halo on rank | one halo on rank, 2 screen px, outside its outline; the release binds the arrow to rank |

## Files

Each `<profile>--NN-<label>.png` is one step. `<profile>` is `desk`,
`ipad-land` or `ipad-port`.

1. `mouse-then-picked`: "then" picked with the mouse, wearing its end handles.
2. `mouse-then-over-intake`: its `to` end held over intake, which its other
   end holds. Nothing wears a halo, and "then" is drawn as it stands, on rank.
3. `mouse-then-over-deliver`: its `to` end held over deliver, which wears the halo.
4. `mouse-then-on-deliver`: after the release.
5. `mouse-new-arrow-over-rank`: a new arrow from gate, held over rank, which wears the halo.
6. to 15.: the same with a finger and a pen.

`before/` holds the base run. Its handles never appear, so its shots are the
pick and the new arrow only (`NN-<hand>-then-picked`,
`NN-<hand>-new-arrow-over-rank`). `pre-fix/` holds the `8d5a4e1e` run's
over-intake shots (`02`, `07` and `12` on each profile), its facts and its
log.

`<profile>.webm` is each run's video. It shows the pointer marker in blue for
the mouse, orange for the finger and purple for the pen. `run.log`,
`before/run.log` and `pre-fix/run.log` hold each run's whole console output,
with ANSI colour removed and the worktree paths written as `<repo>` and
`<base>`. Each `<profile>.facts.json` holds every reading: the handles'
boxes, the halos standing after each leg of the walk (id, element, stroke
width and box), "then"'s drawn ends over intake and over deliver, and each
arrow's two drawn ends.

`hit-areas.run.log` and `move-drag.run.log` are the `hit-areas` (BD-10) and
`move-drag` (BD-06) scenarios on this branch at `42080c34`, all three
profiles: 102 and 246 checks pass, 0 fail, exit 0 each. So the end handles'
zones take nothing from the corner and waypoint handles. Their shots and
videos are those tickets' evidence and are not copied here.
