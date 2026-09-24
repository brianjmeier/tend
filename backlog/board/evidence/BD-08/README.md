# BD-08 — visual proof, 2026-09-24

A selected arrow or line wears a handle at each end. Dragging one re-points
that end, and the shape it would bind to wears a halo. The `arrow-ends`
scenario runs on the desk (1440×1000) and on the iPad landscape (1366×1024)
and portrait (1024×1366) profiles. Each profile uses **a mouse, a finger and
a pen** (CDP touch and CDP pen). The pen works under Select; BD-45 proves it
again with the pen's Lasso.

    bun tooling/visual/board-proof.mjs --scenario arrow-ends     # after, on this branch
    bun tooling/visual/board-proof.mjs --scenario arrow-ends     # before, from a detached worktree at 3e31810a

- **After** (this folder): the branch head `8d5a4e1e`, on its own dev
  server. **153 checks pass and 0 fail**, 51 on each profile. Exit 0.
- **Before** (`before/`): the same scenario, run from a detached worktree at
  `3e31810a`. That commit adds only the scenario to the base branch
  `claude/board-dm-live-move` (`04f36ab1`), so the canvas is the base's.
  **27 checks pass and 18 fail**, 9 and 6 on each profile. Exit 1.

The audit's fact, as the before run prints it for every hand:

    "then"'s end handles under the mouse (screen px): {"from":null,"to":null}
    the outlines as the mouse drew a new arrow over rank: []

The after run prints:

    "then"'s end handles under the mouse (screen px): {"from":{…},"to":{…}}
    "then"'s ends mid-drag over deliver, under the mouse (board units): {"from":{"x":200,"y":88},"to":{"x":560,"y":88}}
    "then"'s ends after the mouse re-point (board units): {"from":{"x":200,"y":88},"to":{"x":560,"y":88}}

## Before and after (every profile, and each of the mouse, the finger and the pen)

| Step | Before (`3e31810a`, base canvas) | After (`8d5a4e1e`) |
| --- | --- | --- |
| "then" picked | no handle at either end | a round handle at each end |
| its `to` end walked over intake (the other end's shape) | nothing to drag | no halo |
| over the bare sheet | nothing to drag | no halo |
| over deliver | nothing to drag | one halo on deliver, 2 screen px, outside its rim; "then" is already drawn ending on deliver's rim |
| released | nothing to release | "then" ends on deliver's rim; one ⌘Z puts it back on rank |
| a new arrow drawn from gate over rank | no halo | one halo on rank, 2 screen px, outside its outline; the release binds the arrow to rank |

## Files

Each `<profile>--NN-<label>.png` is one step. `<profile>` is `desk`,
`ipad-land` or `ipad-port`.

1. `mouse-then-picked`: "then" picked with the mouse, wearing its end handles.
2. `mouse-then-over-deliver`: its `to` end held over deliver, which wears the halo.
3. `mouse-then-on-deliver`: after the release.
4. `mouse-new-arrow-over-rank`: a new arrow from gate, held over rank, which wears the halo.
5. to 12.: the same with a finger and a pen.

`before/` holds the base run. Its handles never appear, so its shots are the
pick and the new arrow only (`NN-<hand>-then-picked`,
`NN-<hand>-new-arrow-over-rank`).

`<profile>.webm` is each run's video. It shows the pointer marker in blue for
the mouse, orange for the finger and purple for the pen. `run.log` and
`before/run.log` hold each run's whole console output, with ANSI colour
removed and the worktree paths written as `<repo>` and `<base>`. Each
`<profile>.facts.json` holds every reading: the handles' boxes, the halos
standing after each leg of the walk (id, element, stroke width and box), and
each arrow's two drawn ends.

The same head also passes the `hit-areas` (BD-10) and `move-drag` (BD-06)
scenarios on all three profiles, so the end handles' zones take nothing from
the corner and waypoint handles.
