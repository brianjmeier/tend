# BD-10 — evidence, 2026-09-24

Hit reach and handles measured in screen pixels. `bun tooling/visual/board-proof.mjs
--scenario hit-areas` on the three profiles (desk 1440×1000; iPad landscape
1366×1024 and portrait 1024×1366), with Playwright's Chromium under
`/opt/pw-browsers`. Every profile plays the same run with **a mouse, a finger
and a pen** (CDP touch and CDP pen), all of it at **44 %**, where a default box
is 70×25 px on screen and its handles' zones meet.

- This folder is the **after** run: this branch's own dev server. `run.log` is
  its whole console output. Every check passes on all three profiles.
- `before/` is the **before** run on the base branch (`claude/board-pencil-probe`
  at `d36c80e0`), through `--base`. Its `run.log` and `facts.json` files hold
  the failed checks.
- `review-before/` is the same scenario against this branch's first BD-10
  commit (`86885259`), before the review fixes. It fails exactly the four
  checks the review's findings describe, on all three profiles.

The iPad profiles answer `(pointer: coarse)` true, as an iPad does; the desk
answers false. The desk profile has no touch screen, but CDP touch still
reaches the page as `touch` pointer events (see `pointers finger tap on a1`
in `run.log`).

## What the runs show

| Step (at 44 %) | Before (base) | Review-before (`86885259`) | After |
| --- | --- | --- | --- |
| Mouse click 9 px off `a2` | nothing | nothing | nothing |
| Mouse click 5 px off `a2` | nothing | `a2` picked | `a2` picked |
| Finger tap 10 px off `a2` | nothing | `a2` picked | `a2` picked |
| Pen tap 10 px off `a2` | nothing | `a2` picked | `a2` picked |
| `intake`'s SE handle after a finger, then a mouse, then a finger | 7.7 px square each time, no zone | 12.7 / 7.7 / 12.7 px squares in 44 / 24 / 44 px zones | the same squares; each zone reaches 22 / 12 / 22 px out and stops at the box's middle |
| Finger tap on `a1`, 10 px right of `intake`'s edge, `intake` picked | `a1` picked | `intake` kept (its zone took the tap) | `a1` picked |
| Finger on the lower part of `intake`'s NW square, −10,−10 | the NW corner jumped to the finger (y −16 instead of −22.7) | the **SW** corner moved (h 56 → 44) | the NW corner moved by the drag, SE stayed |
| Finger 9,8 px inside `intake` near its NW corner, +20,0 | `intake` moved | resized (w shrank) | `intake` moved, same size |
| Still finger tap 10 px outside the SE square, then one undo | the tap dropped the selection | the undo did nothing: the tap had left an empty step | the undo took back the move: the tap left no step |
| Mouse 6 px outside the SE square, +40,+20 | selection dropped, no resize | resized by the drag | resized by the drag |
| Pen 10 px outside `rank`'s NE square, +40,−20 | selection dropped, no resize | resized by the drag | resized by the drag |
| Pen on the lower part of `rank`'s NW square, −10,−10 | (not reached: `rank` was no longer selected) | NW corner moved | NW corner moved |

A handle's zone is 24 px (mouse) or 44 px (finger, pen), reaching half that
past the handle; toward the box it stops at the box's middle, so no corner's
zone lies over another's. The zones are drawn beneath the shapes and the
visible squares above everything, so what is painted over a zone — a
neighbour, a linked card's door, the box itself — takes its own press. Where
a press does land on a zone off its square, the zone gives way to any shape
the pointer reaches there, except a selected line, whose waypoints sit on it.
A handle pressed and let go without travel sends nothing.

## Files

Each `<profile>--NN-<label>.png` is one step, in this order:

1. `zoomed-out`: the board at 44 %.
2. `mouse-5px-off-a2-picked`, 3. `finger-10px-off-a2-picked`: reach.
4. `finger-intake-handles`, 5. `mouse-intake-handles`: the handles follow the pointer.
6. `finger-a1-picked-through-intake-zone`: the zone gives way to `a1`.
7. `finger-intake-nw-corner-dragged`: the NW square grabs the NW corner.
8. `finger-intake-moved-by-its-body`: the body moves the box.
9. `undo-took-back-the-move`: the still tap left no step.
10. `mouse-intake-resized`: a mouse through its zone.
11. `pen-10px-off-a2-picked`, 12. `pen-rank-resized`, 13. `pen-rank-nw-corner-dragged`: the pen.

`<profile>.webm` is each run's video, with the pointer marker (blue mouse,
orange finger, purple pen). `before/` and `review-before/` hold the same
files from their runs; `before/<profile>--failed.png` is the page where the
base run stopped waiting for a handle it never drew.
