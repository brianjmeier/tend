# BD-03, BD-04 and BD-07 — evidence, 2026-09-23

Every file here was taken with the branch's own script,
`bun tooling/visual/board-proof.mjs --scenario <name>`, with Playwright's
Chromium under `/opt/pw-browsers`. Each scenario is one file under
`tooling/visual/board-scenarios/`; each `*.facts.json` carries the facts,
the checks that failed, and the names of the video and shots beside it.

- `letter-key` (BD-03, desk): with "rank" selected, R, then Enter, then a
  drag on empty sheet.
- `shift-resize` (BD-07, desk): "intake" grown to 228×103 by its SE handle,
  then its NE handle shift-dragged +40,−10; the same on "rank"; then both
  together by the group's SE corner, +60,+60.
- `opens-in-select` (BD-04, desk and both iPads): the tool on open; a click
  or a finger tap on "intake"; a still click and a double-click on "rank"
  in Pencil (desk); a finger drag of "rank", three pen taps in Pencil and
  a pinch onto the dots (iPads).

Every folder holds the run's whole console output as `run.log` beside its
`facts.json`, so the "on main it exits non-zero … with the change it exits
0; both outputs are pasted here" criterion of BD-03 and BD-07 can be met
from here: the tickets live on the backlog branch, so the paste into each
ticket happens when the ticket edits land, from `before-base/<scenario>/
run.log` (or `before-main/`) and `after/<scenario>/run.log`.

## after/ — this branch, vite dev server (every check passes)

- `letter-key/`: R picks the Rectangle tool and opens no editor (`after R:
  tool: rect`, `editor: null`), Enter rewrites nothing, and the drag adds
  one 160×80 rectangle. "rank" reads `rank\nby project` before and after.
- `shift-resize/`: intake 228×103 → 268×120 on screen, ratio 2.22 → 2.22
  (2.236 → 2.236 in board units), its SW corner still; rank 160×56 →
  203.8×71.3, ratio 2.857 → 2.857; the group 463.8×130.3 → 697.4×195.9,
  ratio 3.560 → 3.560, its NW corner still. The `--mid` shots are taken
  half-way through each shift-drag, with shift held.
- `opens-in-select/`: `tool on open: select`, the strip's Select
  `aria-pressed="true"` on every profile. Desk: a click picks intake and
  its handles appear; in Pencil a still click picks rank, adds nothing and
  keeps Pencil (`tool after the still click in Pencil: path`, rank's
  handles drawn — `desk--03`): the pick is a pick, not a tool change, so
  the next drag still inks; a double-click opens rank's editor holding
  `rank\nby project`. iPads: a finger tap picks intake; a finger drag moves rank 94
  board units (80 screen px) and adds nothing; in Pencil two pen taps on
  rank and one on the bare sheet just above it (the scenario checks the
  point is inside no shape's box) add three paths, rank stays unselected
  and no editor opens. The second tap carries `clickCount 2` and the page
  witnessed the dblclick Chromium made of it (`pointers pen taps:
  … "doubleClicks": 1`), so "opened no editor" is a dblclick that was
  fired and ignored, not one that never came. The taps are dots of the
  pen's width (pressure 1 → 2.5 board units): `--04` shows them at the
  fitted zoom, and `--05`, after a pinch to 255 %, shows both plainly —
  one on rank's label, one above the box.

  One caveat on `--03-finger-drag-moves`: the drag moves rank but does
  not select it, so the "1 selected" island from the earlier tap on intake
  still stands and rank wears no handles. That is the move branch of the
  pen, untouched by BD-03/04/07 (every compared board selects what you
  drag); it is a follow-up ticket, not a change here, and the shot should
  be read as proof of the move alone.

## before-base/ — the PR's base branch (`claude/board-dm-foundations`, 756c93b8)

The same script with `--base` against a vite dev server of a worktree at
the base branch, which has BD-01 and BD-02 and none of this PR. Each run
exits 1; `run.log` is the whole run. These runs predate the review's
additions to `opens-in-select` (the tool after the pick, the dblclick
witness, the bare-sheet check, the zoomed shot), which the "before" cannot
reach anyway: it fails at the tool on open.

- `letter-key/`: `after R: editor value: "r"`, the tool stays Select,
  `rank's label after Enter: "r"`, and the drag adds nothing (the tool was
  never Rectangle). Six checks fail. This is the audit's finding.
- `shift-resize/`: intake 228×103 → **268×268**, rank 148×53 → 188×188,
  the group 463.8×291.3 → 529.4×529.4: every shift-resize is forced
  square. Three checks fail. This is the audit's "228x103 (ratio 2.22) →
  268x268".
- `opens-in-select/`: `tool on open: smart` on every profile, Select not
  pressed; the click and the finger tap leave the fixture's preselected
  "rank" selected; the finger drag draws a shape instead of moving rank;
  the still click and the double-click in Pencil do nothing; the pen's
  taps add nothing. The videos are left out here (they match main's run
  below); the facts and two shots per profile are kept.

## before-main/ — plain main (c81663e3)

The same, against a dev server of `origin/main`. Every run exits 1 with
the same facts as the base branch for `shift-resize` and `opens-in-select`.
`letter-key` on main fails on its checks too, but reads differently:
main's harness still mounts the app twice (BD-01 lands on the base
branch), so the key reaches two boards and the editor read is from one
of them (`editor: null`, `rank's label after Enter: null`). The base-branch
run is the clean "before" for BD-03, as the spec says a keyboard proof
needs BD-01 first. Facts, logs and two shots per scenario are kept; no
videos.
