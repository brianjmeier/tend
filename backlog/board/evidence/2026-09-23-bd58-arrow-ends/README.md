# BD-58: arrows and lines take a head at each end, and an optional dash

Branch `claude/board-arrow-ends`, stacked on `claude/board-mermaid-diagrams` (`305e2a72`). Shot at `b28a92f6` in headless Chromium 1194.

The heads are `none`, `arrow`, `triangle`, `diamond` and `filled-diamond`, at `from` and at `to`, with `dash: true`. One pure drawer (`packages/boards/src/board-line-ends.ts`) gives both the person's canvas and the agent's image their heads, their shaft and their dash.

| Folder | What it holds | How it was made |
| --- | --- | --- |
| `canvas/` | Every head at each end, alone and dashed, on desktop and phone, light and dark. Also a 250 % close-up, the relations of a class sketch, and the island's Ends control on a selected line | The real `BoardCanvas` in a scratch page (`how/harness.tsx.txt`), with the board decoded, laid out and routed by the same `packages/boards` functions the daemon uses. [`canvas/shots.txt`](canvas/shots.txt) counts the heads each page drew |
| `agent-image/` | The agent's image of the same boards | The daemon's `boardToImage` (`how/image.ts.txt`) |
| `live/light-1440/`, `live/dark-1920/` | The Ends control setting, swapping and undoing, and a mixed selection landing together (video plus a still per step) | The real app: an isolated daemon from this branch and the desktop renderer in a browser tab, driven by `how/drive.mjs.txt`. After every step, `run.txt` reads the board back from the daemon |

## Every head at each end, and the dash

Columns: `to` end only · `from` end only · both ends · both ends dashed. Rows: none, arrow, triangle, diamond, filled diamond. Under them are the relations of a class sketch: composition (filled diamond), aggregation (hollow diamond), inheritance (triangle), and two dashed dependencies, one of them in the accent colour.

| | Light | Dark |
| --- | --- | --- |
| Desktop 1440×1000 | [`canvas/heads-desktop-light.png`](canvas/heads-desktop-light.png) | [`canvas/heads-desktop-dark.png`](canvas/heads-desktop-dark.png) |
| Desktop at 250 % | [`canvas/heads-zoom-desktop-light.png`](canvas/heads-zoom-desktop-light.png) | [`canvas/heads-zoom-desktop-dark.png`](canvas/heads-zoom-desktop-dark.png) |
| Phone 390×844, `companion="phone"` | [`canvas/heads-phone-light.png`](canvas/heads-phone-light.png) | [`canvas/heads-phone-dark.png`](canvas/heads-phone-dark.png) |
| Phone, relations | [`canvas/in-use-phone-light.png`](canvas/in-use-phone-light.png) | [`canvas/in-use-phone-dark.png`](canvas/in-use-phone-dark.png) |
| Ends control, desktop | [`canvas/ends-control-desktop-light.png`](canvas/ends-control-desktop-light.png) | [`canvas/ends-control-desktop-dark.png`](canvas/ends-control-desktop-dark.png) |
| Ends control, phone | [`canvas/ends-control-phone-light.png`](canvas/ends-control-phone-light.png) | [`canvas/ends-control-phone-dark.png`](canvas/ends-control-phone-dark.png) |

What the shots show:
- A **hollow** head (triangle, diamond) is filled with the sheet's surface, so the shaft does not show through it. The shaft stops at the head's base. In the close-up, no stroke runs inside a triangle or a diamond.
- A **filled diamond** takes the line's own colour: ink in light, the light ink in dark.
- The **dash** is 6 on and 4 off in stroke widths. It dashes the shaft only; every head stays solid.
- An arrow or line without the new fields draws exactly as before: an arrow has one open head at `to`, and a line has no head.
- On the phone, the relations sketch routes `Board ◆— Shape` around the `Line` box with an elbow. The filled diamond follows the last segment of the route.

## The agent's image

[`agent-image/agent-image-ends.png`](agent-image/agent-image-ends.png) is `boardToImage` of the desktop board. [`agent-image/agent-image-ends-phone-layout.png`](agent-image/agent-image-ends-phone-layout.png) is the same for the phone layout. The `.svg` files next to them are `boardToSvg`. Each image carries the same count of heads as the canvas (arrow 8, triangle 8, diamond 7, filled diamond 7, 7 dashed shafts on the desktop board), with hollow heads filled with the image's white paper. [`agent-image/agent-image-board.json`](agent-image/agent-image-board.json) is the routed board.

## The Ends control in the real app

| Run | Video | Steps |
| --- | --- | --- |
| Light, 1440×900, conversation panel open | [`live/light-1440/ends-control-light-1440.webm`](live/light-1440/ends-control-light-1440.webm) | [`run.txt`](live/light-1440/run.txt) |
| Dark, 1920×1080 | [`live/dark-1920/ends-control-dark-1920.webm`](live/dark-1920/ends-control-dark-1920.webm) | [`run.txt`](live/dark-1920/run.txt) |

Both runs take the same steps. The daemon's stored fields after each step are in `run.txt`, lines `stored …`:

| Still | Step | Stored on the daemon |
| --- | --- | --- |
| `01-seeded` | A bound arrow `holds`, a free arrow `flow` and a free line `note` | no end fields |
| `02-arrow-selected-ends-control` | Click `flow`: From None · ⇄ · To Arrow · Dash (off) | — |
| `03-from-filled-diamond` | From → Filled diamond | `fromHead: "filled-diamond"` |
| `04-to-triangle` | To → Triangle | `+ toHead: "triangle"` |
| `05-dashed` | Dash on | `+ dash: true` |
| `06-swapped` | Swap ends | `fromHead: "triangle", toHead: "filled-diamond", dash: true` |
| `07`–`10` | Undo four times: the swap, the dash, the `to` head, then the `from` head | back to no end fields. The defaults are removed, not stored |
| `11-mixed-selection` | Shift-click `note`: To reads **Mixed** (arrow and none) | — |
| `12-both-set-together` | To → Diamond | `toHead: "diamond"` on both |
| `13-undo-both-one-step` | One undo | both back to no end fields |
| `14-bound-arrow-alone-no-island` | Click the bound arrow `holds` alone: it is selected, but no island appears | — (see below) |
| `15`–`17` | Shift-click its two boxes: the island shows Ends. From → Diamond, then undo | `fromHead: "diamond"`, then none |

## Found while shooting (open)

1. **At 1440 px with the conversation panel open, the island is wider than the sheet.** The Ends control adds about 330 px to the island. At that width, Duplicate and Delete spill out of the island's pill onto the selected line: [`live/light-1440/02-arrow-selected-ends-control.png`](live/light-1440/02-arrow-selected-ends-control.png). The wrap guard (`islandPlace.narrow`) does not fire. A likely cause, not yet proven: the guard measures the island's natural width from the island as rendered, and an absolutely placed box is already clamped to the room beside it. At 1920 px the island fits on one row: [`live/dark-1920/02-arrow-selected-ends-control.png`](live/dark-1920/02-arrow-selected-ends-control.png). This PR does not fix it.
2. **A bound arrow selected alone shows no island (pre-existing).** `boundsOf(selectedShapes)` resolves an arrow's anchors only among the selected shapes. An arrow whose boxes are not selected has no bounds, so the island has nowhere to stand. It is the same on `main` (`packages/renderer/src/boards/BoardCanvas.tsx`, `const island = … boundsOf(selectedShapes)`). The Ends control is reachable on a free arrow or line, or on a bound arrow selected together with its boxes (stills `14`–`17`).

## How it was made

`how/` holds the scratch files, renamed to `.txt` so that no tool in the tree picks them up:
- `ends-board.ts.txt` builds the board.
- `harness.tsx.txt`, `index.html.txt` and `vite.config.ts.txt` make the canvas page, served from an ignored `.cache/` directory.
- `shots.mjs.txt` takes the canvas shots.
- `image.ts.txt` makes the agent's image.
- `reset.sh.txt`, `board-live.context.ts.txt` and `drive.mjs.txt` set up and drive the live world. The world is isolated: its own `HOME`, its own state and socket, and the acceptance suite's fake `pi`.
