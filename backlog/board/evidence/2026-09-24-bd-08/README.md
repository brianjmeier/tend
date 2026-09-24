# BD-08 — visual proof at the branch head, 2026-09-24

A selected arrow or line wears a handle at each end. Dragging one re-points
that end, and the shape it would bind to wears a halo. The `arrow-ends`
scenario runs on the desk (1440×1000) and on the iPad landscape (1366×1024)
and portrait (1024×1366) profiles. Each profile uses **a mouse, a finger and
a pen** (CDP touch and CDP pen). The pen works under Select; BD-45 proves it
again with the pen's Lasso.

    bun tooling/visual/board-proof.mjs --scenario arrow-ends     # after, on this branch at 6500b90a
    bun tooling/visual/board-proof.mjs --scenario arrow-ends     # before, from a detached worktree at 3e31810a

- **After** (this folder): the branch head `6500b90a`, the refactor that
  shares the one-selected lookup and `hitIn` in `pen.ts`, on top of the
  review fix `c58ba84a` and the feature `8d5a4e1e`. It ran on its own dev
  server. **162 checks pass and 0 fail**, 54 on each profile. Exit 0.
- **Before** (`before/`): the same scenario (the head's copy of
  `arrow-ends.ts`), run from a detached worktree at `3e31810a`. That commit
  adds only the scenario to the base branch `claude/board-dm-live-move`
  (`04f36ab1`), so the canvas is the base's. **27 checks pass and 18 fail**,
  9 and 6 on each profile. Exit 1. With no end handle, the walk never starts,
  so its over-intake, over-sheet and over-deliver checks are never reached.

Both runs match the earlier runs in `../BD-08/` (after at `42080c34`, before
at `3e31810a`) check for check. Their `<profile>.facts.json` files differ
only in the generated ids of the new arrows. So the refactor at the head
changes no behaviour the scenario sees.

The audit's fact, as the before run prints it for every hand:

    "then"'s end handles under the mouse (screen px): {"from":null,"to":null}
    the outlines as the mouse drew a new arrow over rank: []

The after run prints (desk, mouse):

    "then"'s end handles under the mouse (screen px): {"from":{"x":430.1,…,"width":8.37,…},"to":{"x":521.5,…}}
    the outlines as the mouse walked "then"'s end over intake, the bare sheet and deliver: [[],[],[{"id":"deliver","tag":"ellipse","strokeWidth":2.1875,…}]]
    "then"'s ends mid-drag over intake, under the mouse (board units): {"from":{"x":200,"y":88},"to":{"x":300,"y":88}}
    "then"'s ends mid-drag over deliver, under the mouse (board units): {"from":{"x":200,"y":88},"to":{"x":560,"y":88}}
    "then"'s ends after the mouse re-point (board units): {"from":{"x":200,"y":88},"to":{"x":560,"y":88}}
    the outlines as the mouse drew a new arrow over rank: [{"id":"rank","tag":"rect","strokeWidth":2.1875,…}]

The 2.1875 stroke is in board units at the desk's 91 % zoom: 2 screen px.

## Before and after (every profile, and each of the mouse, the finger and the pen)

| Step | Before (`3e31810a`, base canvas) | After (`6500b90a`) |
| --- | --- | --- |
| "then" picked | no handle at either end | a round handle at each end (about 8 screen px drawn under a mouse, 13 under a finger or pen) |
| its `to` end walked over intake (the other end's shape) | nothing to drag | no halo; "then" drawn as it stands, still ending on rank's left side |
| over the bare sheet | nothing to drag | no halo |
| over deliver | nothing to drag | one halo on deliver, 2 screen px, outside its rim; "then" already drawn ending on deliver's rim |
| released | nothing to release | "then" ends on deliver's rim; one ⌘Z puts it back on rank |
| a new arrow drawn from gate over rank | no halo | one halo on rank, 2 screen px, outside its outline; the release binds the arrow to rank |

## Files

Each `<profile>--NN-<label>.png` is one step. `<profile>` is `desk`,
`ipad-land` or `ipad-port`.

1. `mouse-then-picked`: "then" picked with the mouse, wearing its end handles.
2. `mouse-then-over-intake`: its `to` end held over intake, which its other
   end holds. Nothing wears a halo, and "then" is drawn as it stands, on rank.
3. `mouse-then-over-deliver`: its `to` end held over deliver, which wears the halo.
4. `mouse-then-on-deliver`: after the release.
5. `mouse-new-arrow-over-rank`: a new arrow from gate, held over rank, which wears the halo.
6. to 15.: the same with a finger (`06`–`10`) and a pen (`11`–`15`).

`before/` holds the base run. Its handles never appear, so its shots are the
pick and the new arrow only: `01`/`02` mouse, `03`/`04` finger, `05`/`06`
pen (`NN-<hand>-then-picked`, `NN-<hand>-new-arrow-over-rank`).

`<profile>.webm` is each run's video. It shows the pointer marker in blue for
the mouse, orange for the finger and purple for the pen. `run.log` and
`before/run.log` hold each run's whole console output, with ANSI colour
removed and the worktree paths written as `<repo>` and `<base>`. Each
`<profile>.facts.json` holds every reading: the handles' boxes, the halos
standing after each leg of the walk (id, element, stroke width and box),
"then"'s drawn ends over intake and over deliver, and each arrow's two drawn
ends.
