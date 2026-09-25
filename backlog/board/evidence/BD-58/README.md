# BD-58: arrows and lines take a head at each end, and an optional dash

Branch `claude/board-arrow-ends`, stacked on `claude/board-mermaid-diagrams`. The heads are `none`, `arrow`, `triangle`, `diamond` and `filled-diamond`, at `from` and at `to`, with `dash: true`. One pure drawer (`packages/boards/src/board-line-ends.ts`) gives both the person's canvas and the agent's image their heads, their shaft and their dash.

Every link here is absolute, on the branch. The evidence comes in three parts:

| Folder | What it holds | How it was made |
| --- | --- | --- |
| [`proof/`](https://github.com/brianjmeier/tend/blob/claude/board-arrow-ends/backlog/board/evidence/BD-58/proof/) | The BD-58 board on the desk (1440×1000) in light and dark and on a phone (390×844) in light and dark. The Ends control driven by a mouse with ⌘Z on the desk and by a finger on an iPad (1366×1024). A video per profile, the step stills, and `facts.json` | A [BD-02](https://github.com/brianjmeier/tend/blob/claude/board-dm-foundations/tooling/visual/board-proof.mjs) scenario, [`bd58-ends.ts.txt`](https://github.com/brianjmeier/tend/blob/claude/board-arrow-ends/backlog/board/evidence/BD-58/how/bd58-ends.ts.txt). It was played by `tooling/visual/board-proof.mjs` from `claude/board-dm-foundations` (`756c93b8`), with `--prod`, against this branch's visual harness. The harness states `ends`, `ends-dark`, `ends-phone` and `ends-phone-dark` (`tooling/visual/src/ends-fixture.ts`) hold the board decoded, laid out and routed as the daemon hands it over. [`run.txt`](https://github.com/brianjmeier/tend/blob/claude/board-arrow-ends/backlog/board/evidence/BD-58/proof/run.txt) is the printed run |
| [`live/light-1440/`](https://github.com/brianjmeier/tend/blob/claude/board-arrow-ends/backlog/board/evidence/BD-58/live/light-1440/), [`live/dark-1920/`](https://github.com/brianjmeier/tend/blob/claude/board-arrow-ends/backlog/board/evidence/BD-58/live/dark-1920/) | The Ends control in the real app against a real daemon. After every step, `run.txt` reads the stored fields back from the daemon | An isolated daemon and the desktop renderer from this branch, driven by [`drive.mjs.txt`](https://github.com/brianjmeier/tend/blob/claude/board-arrow-ends/backlog/board/evidence/BD-58/how/drive.mjs.txt) ([`reset.sh.txt`](https://github.com/brianjmeier/tend/blob/claude/board-arrow-ends/backlog/board/evidence/BD-58/how/reset.sh.txt), [`board-live.context.ts.txt`](https://github.com/brianjmeier/tend/blob/claude/board-arrow-ends/backlog/board/evidence/BD-58/how/board-live.context.ts.txt)). The world has its own `HOME`, state and socket, and the acceptance suite's fake `pi` |
| [`agent-image/`](https://github.com/brianjmeier/tend/blob/claude/board-arrow-ends/backlog/board/evidence/BD-58/agent-image/) | The agent's image of the same board | The daemon's `boardToImage` and `boardToSvg` of the harness's board ([`image.ts.txt`](https://github.com/brianjmeier/tend/blob/claude/board-arrow-ends/backlog/board/evidence/BD-58/how/image.ts.txt)) |

The harness is played with `--prod`. On the dev server this branch's `visual.tsx` still mounts twice (BD-01, fixed on `claude/board-dm-foundations`). The hidden twin's sheet takes the keys first, so ⌘Z never reaches the board you see. The live runs do not have this problem.

## Every head at each end, and the dash

Columns: `to` end only · `from` end only · both ends · both ends dashed. Rows: none, arrow, triangle, diamond, filled diamond. Below them are the relations of a class sketch: composition (filled diamond), aggregation (hollow diamond), inheritance (triangles) and two dashed dependencies, one of them in the accent colour.

| | Light | Dark |
| --- | --- | --- |
| Desktop 1440×1000, conversation open | ![desk--01-heads-desktop-light.png](https://github.com/brianjmeier/tend/raw/claude/board-arrow-ends/backlog/board/evidence/BD-58/proof/desk--01-heads-desktop-light.png) | ![desk--02-heads-desktop-dark.png](https://github.com/brianjmeier/tend/raw/claude/board-arrow-ends/backlog/board/evidence/BD-58/proof/desk--02-heads-desktop-dark.png) |
| Phone 390×844 | ![ipad-land--05-heads-phone-light.png](https://github.com/brianjmeier/tend/raw/claude/board-arrow-ends/backlog/board/evidence/BD-58/proof/ipad-land--05-heads-phone-light.png) | ![ipad-land--06-heads-phone-dark.png](https://github.com/brianjmeier/tend/raw/claude/board-arrow-ends/backlog/board/evidence/BD-58/proof/ipad-land--06-heads-phone-dark.png) |

The run counts what the canvas drew on each page. The desktop board has 8 arrow heads, 8 triangles, 7 diamonds, 7 filled diamonds and 7 dashed shafts in both themes. The image carries the same counts.

- A **hollow** head (triangle or diamond) is filled with the sheet's surface, so the shaft does not show through it. The shaft stops at the head's base.
- A **filled diamond** takes the line's own colour.
- The **dash** is 6 on and 4 off in stroke widths. It dashes the shaft only, and every head stays solid.
- A shape without the new fields draws exactly as before.
- A routed corner next to a head that is not today's drawing keeps that head's length straight, so the head stands on its last leg and never across a bend. Labels keep off the whole of a closed head. Ends that wear a triangle or a diamond on one side of a box are spread a head's width and a gap apart.

## The Ends control on the desk (mouse, ⌘Z)

Video: [`desk.webm`](https://github.com/brianjmeier/tend/blob/claude/board-arrow-ends/backlog/board/evidence/BD-58/proof/desk.webm). The window is 1440 px wide with the conversation panel open, so the sheet is 720 px wide.

| Step | Still |
| --- | --- |
| The bound arrow `Arrow ─▷ Shape` is clicked **alone**, without its boxes. The island shows the Ends control. The island is 704 px wide and wraps inside the 720 px sheet, and every key stays inside the pill | ![desk--03-bound-arrow-alone-ends-control.png](https://github.com/brianjmeier/tend/raw/claude/board-arrow-ends/backlog/board/evidence/BD-58/proof/desk--03-bound-arrow-alone-ends-control.png) |
| From → Filled diamond, then **⌘Z pressed with focus still on the select**: the pick is undone | ![desk--05-cmd-z-on-the-select.png](https://github.com/brianjmeier/tend/raw/claude/board-arrow-ends/backlog/board/evidence/BD-58/proof/desk--05-cmd-z-on-the-select.png) |
| Diamond at `from`, filled diamond at `to`, dashed; then swapped | ![desk--07-swapped.png](https://github.com/brianjmeier/tend/raw/claude/board-arrow-ends/backlog/board/evidence/BD-58/proof/desk--07-swapped.png) |
| Four ⌘Z presses: swap, dash, `to`, `from`, one step each, back to the start | ![desk--08-undone-to-start.png](https://github.com/brianjmeier/tend/raw/claude/board-arrow-ends/backlog/board/evidence/BD-58/proof/desk--08-undone-to-start.png) |
| Two lines together: `to` reads **Mixed**. One choice sets both, and one ⌘Z takes both back | ![desk--10-both-set-together.png](https://github.com/brianjmeier/tend/raw/claude/board-arrow-ends/backlog/board/evidence/BD-58/proof/desk--10-both-set-together.png) |

## The Ends control on the iPad (finger)

Video: [`ipad-land.webm`](https://github.com/brianjmeier/tend/blob/claude/board-arrow-ends/backlog/board/evidence/BD-58/proof/ipad-land.webm). The profile is 1366×1024 with touch (CDP touch events). The run's pointer facts show that the page received `touch` pointers.

| Step | Still |
| --- | --- |
| A tap selects the bound arrow alone. The control's keys measure From 123×44, ⇄ 44×44, To 123×44 and Dash 44×44 px | ![ipad-land--01-ipad-ends-control.png](https://github.com/brianjmeier/tend/raw/claude/board-arrow-ends/backlog/board/evidence/BD-58/proof/ipad-land--01-ipad-ends-control.png) |
| Tap the From select, then Filled diamond; tap the To select, then Diamond (the picker is open in the still) | ![ipad-land--02-ipad-two-heads.png](https://github.com/brianjmeier/tend/raw/claude/board-arrow-ends/backlog/board/evidence/BD-58/proof/ipad-land--02-ipad-two-heads.png) |
| Tap Dash, then tap ⇄ | ![ipad-land--03-ipad-dashed-swapped.png](https://github.com/brianjmeier/tend/raw/claude/board-arrow-ends/backlog/board/evidence/BD-58/proof/ipad-land--03-ipad-dashed-swapped.png) |
| Four taps on the strip's Undo, back to the start | ![ipad-land--04-ipad-undone-to-start.png](https://github.com/brianjmeier/tend/raw/claude/board-arrow-ends/backlog/board/evidence/BD-58/proof/ipad-land--04-ipad-undone-to-start.png) |

## The Ends control in the real app

| Run | Video | Steps |
| --- | --- | --- |
| Light, 1440×900, conversation panel open | [`ends-control-light-1440.webm`](https://github.com/brianjmeier/tend/blob/claude/board-arrow-ends/backlog/board/evidence/BD-58/live/light-1440/ends-control-light-1440.webm) | [`run.txt`](https://github.com/brianjmeier/tend/blob/claude/board-arrow-ends/backlog/board/evidence/BD-58/live/light-1440/run.txt) |
| Dark, 1920×1080 | [`ends-control-dark-1920.webm`](https://github.com/brianjmeier/tend/blob/claude/board-arrow-ends/backlog/board/evidence/BD-58/live/dark-1920/ends-control-dark-1920.webm) | [`run.txt`](https://github.com/brianjmeier/tend/blob/claude/board-arrow-ends/backlog/board/evidence/BD-58/live/dark-1920/run.txt) |

Both runs take the same steps, and every undo is ⌘Z on the keyboard. The daemon's stored fields after each step are in `run.txt`, on lines that start `stored …`:

| Still | Step | Stored on the daemon |
| --- | --- | --- |
| `02-arrow-selected-ends-control` | Click the free arrow `flow`. At 1440 the island wraps inside the sheet | — |
| `03`–`04` | From → Diamond with focus on the select, then ⌘Z where focus stays | `fromHead: "diamond"`, then no end fields |
| `05`–`08` | From → Filled diamond, To → Triangle, Dash, Swap | `fromHead: "triangle", toHead: "filled-diamond", dash: true` |
| `09`–`12` | ⌘Z four times | back to no end fields. Defaults are removed, not stored |
| `13`–`15` | Shift-click the line `note`: To reads Mixed. To → Diamond sets both; one ⌘Z undoes both | `toHead: "diamond"` on both, then none |
| `16`–`18` | Click the bound arrow `holds` **alone**: the island and the Ends control show. From → Diamond, then ⌘Z | `fromHead: "diamond"`, then none |

![02-arrow-selected-ends-control.png](https://github.com/brianjmeier/tend/raw/claude/board-arrow-ends/backlog/board/evidence/BD-58/live/light-1440/02-arrow-selected-ends-control.png)

**Before this fix**, from the first live run on `b28a92f6`:
- At 1440 the island spilled Duplicate and Delete onto the selected arrow: [`light-1440-02-island-spills-at-1440.png`](https://github.com/brianjmeier/tend/blob/claude/board-arrow-ends/backlog/board/evidence/BD-58/live/before-fix/light-1440-02-island-spills-at-1440.png).
- A bound arrow selected alone had no island: [`light-1440-14-bound-arrow-alone-no-island.png`](https://github.com/brianjmeier/tend/blob/claude/board-arrow-ends/backlog/board/evidence/BD-58/live/before-fix/light-1440-14-bound-arrow-alone-no-island.png) ([`run.txt`](https://github.com/brianjmeier/tend/blob/claude/board-arrow-ends/backlog/board/evidence/BD-58/live/before-fix/light-1440-run.txt), line 40).

Two more things turned up while shooting this proof, and both are fixed on this branch:
- On the iPad in landscape the keys first measured 19 px tall. The `touch:` variant reads the root's `data-tablet`, which a 1366 px screen never gets. The keys now size from the sheet's touch companion.
- In the running app the wrapped island first stood 32 px tall. A context view's sheet re-declares `.h-8` after the app's, so `.h-8` beat `.h-auto`. `Island` now takes `tall` and wears only one height utility.

## The agent's image

| Desktop board | Phone layout |
| --- | --- |
| ![agent-image-ends.png](https://github.com/brianjmeier/tend/raw/claude/board-arrow-ends/backlog/board/evidence/BD-58/agent-image/agent-image-ends.png) | ![agent-image-ends-phone-layout.png](https://github.com/brianjmeier/tend/raw/claude/board-arrow-ends/backlog/board/evidence/BD-58/agent-image/agent-image-ends-phone-layout.png) |

The `.svg` files next to them are `boardToSvg`. [`agent-image-board.json`](https://github.com/brianjmeier/tend/blob/claude/board-arrow-ends/backlog/board/evidence/BD-58/agent-image/agent-image-board.json) is the routed board. Each live run also saved the daemon's own `board.read` image and board at its end (`agent-image-end.png`, `board-end.json`).

## Not proven here

- **Copy and paste.** BD-16's clipboard does not exist on this branch (BD-16 is still `ready-for-agent`). `apply-ops.test.ts` proves that the island's Duplicate keeps the ends with the shape. The clipboard's own proof belongs to BD-16's PR.
- **Only the iPad in landscape was driven.** Portrait (1024×1366) is covered by `BoardTouch.test.tsx`, where the compiled sheet gives every key 44 px in landscape, portrait and phone, and none on the desk.

## 2026-09-25 current-main replay

BD-58 was peeled ahead of BD-53 and rebased onto merged BD-27/28 at
`main@2ffec96d4`. All eight commits are patch-equivalent by `git range-diff`.
The existing desk, iPad-sized touch, phone, agent-image and real-daemon
captures above remain the visual proof for the same product code.

On the rebased head, eleven focused board, renderer, kit and daemon files
passed **331 / 0 failures**. Full TypeScript types and dependency/runtime
boundaries passed. The socket-enabled local integration gate passed **62 / 8
expected skips / 0 failures**. GitHub Actions cannot start runners for this
repository, so local CI is the merge gate. BD-16 clipboard proof remains a
separate open ticket.
