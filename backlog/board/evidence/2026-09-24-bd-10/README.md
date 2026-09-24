# BD-10 — visual proof, 2026-09-24

Hit reach and handles measured in screen pixels, and handles sized for a
finger. The branch's `hit-areas` scenario, on the desk (1440×1000) and on the
iPad landscape (1366×1024) and portrait (1024×1366) profiles, with **a mouse, a
finger and a pen** (CDP touch and CDP pen) on each, all at **44 %**. At that zoom
a default box is 70×25 px on screen and its handles' zones meet.

    bun tooling/visual/board-proof.mjs --scenario hit-areas                                # after
    bun tooling/visual/board-proof.mjs --scenario hit-areas --base http://127.0.0.1:5795/  # before

- **After** (this folder): branch head `0d1d5f09`, which includes the review
  fixes and the simplify pass, on its own dev server. **102 checks pass and 0
  fail**, 34 on each profile.
- **Before** (`before/`): the same scenario script, driven against a dev server
  of the base branch `claude/board-pencil-probe` at `d36c80e0`, served from a
  detached worktree. **51 checks pass and 48 fail**, 17 and 16 on each profile.
  Each profile then stops at a 30 s timeout: the base draws no NW square once
  the pen has dropped `rank`'s selection. `before/<profile>--failed.png` shows
  that page.

Chromium is the Playwright build under `/opt/pw-browsers`. `run.log` and
`before/run.log` hold each run's whole console output, with ANSI colour removed
and the worktree path written as `<repo>`. Each `<profile>.facts.json` holds
the numbers the scenario read from the page.

The iPad profiles answer `(pointer: coarse)` true, and the desk answers false.
The desk has no touch screen, but CDP touch still reaches the page as `touch`
pointer events.

## Before and after (desk; the iPad profiles give the same results)

| Step, at 44 % | Before (base `d36c80e0`) | After (`0d1d5f09`) |
| --- | --- | --- |
| Mouse click 9 px off `a2` | nothing picked | nothing picked |
| Mouse press 5 px off `a2` | nothing picked | `a2` picked |
| Finger press 10 px off `a2` | nothing picked | `a2` picked |
| Pen press 10 px off `a2` | nothing picked | `a2` picked |
| `intake`'s SE handle after a finger | 7.7 px square, no zone | 12.7 px square, 44.0×34.3 px zone (cut at the box's middle) |
| The same handle after a mouse | 7.7 px square, no zone | 7.7 px square, 24×24 px zone |
| Finger tap on `a1` 10 px right of `intake`, with `intake` picked | `a1` picked | `a1` picked: the zone gives way |
| Finger on the lower part of `intake`'s NW square, −10,−10 | the corner jumped to the finger: y 60 → 43.7, h 56 → 72.3 | the corner moved by the drag: y 60 → 37.3 (−10 screen px), h 56 → 78.7 |
| Finger 9,8 px inside `intake` near its NW corner, +20,0 | `intake` moved | `intake` moved, same size |
| Still finger tap 10 px outside the SE square | the selection dropped | nothing changed, `intake` stays picked |
| One undo after that tap | took back the move | took back the move: the tap left no step |
| Mouse 6 px outside the SE square, +40,+20 | selection dropped, no resize | w 182.7 → 273.6, h 78.7 → 124.2 |
| Pen tap on `rank`, then its NE square | 7.7 px square | 12.7 px square |
| Pen 10 px outside `rank`'s NE square, +40,−20 | selection dropped, no resize | w 160 → 250.9, h 56 → 101.5 |
| Pen on the lower part of `rank`'s NW square, −10,−10 | no NW square (the run stops here) | only the NW corner moved: x 300 → 277.3 |

## Files

Each `<profile>--NN-<label>.png` is one step. `<profile>` is `desk`,
`ipad-land` or `ipad-port`.

1. `zoomed-out`: the board at 44 %.
2. `mouse-5px-off-a2-picked`: a mouse reaches `a2` from 5 px away.
3. `finger-10px-off-a2-picked`: a finger reaches `a2` from 10 px away.
4. `finger-intake-handles`: `intake`'s handles after a finger.
5. `mouse-intake-handles`: the same handles after a mouse.
6. `finger-a1-picked-through-intake-zone`: the zone gives way to `a1`.
7. `finger-intake-nw-corner-dragged`: the NW square grabs the NW corner.
8. `finger-intake-moved-by-its-body`: the body moves the box.
9. `undo-took-back-the-move`: the still tap left no undo step.
10. `mouse-intake-resized`: a mouse resizes through the zone.
11. `pen-10px-off-a2-picked`: a pen reaches `a2` from 10 px away.
12. `pen-rank-resized`: a pen resizes `rank` through its zone.
13. `pen-rank-nw-corner-dragged`: the pen drags `rank`'s NW corner.

`<profile>.webm` is each run's video. It shows the pointer marker in blue for
the mouse, orange for the finger and purple for the pen. `before/` holds the
same files from the base run up to step 12, plus
`<profile>--failed.png`.
