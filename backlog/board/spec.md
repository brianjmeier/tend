# Board

Brian, 2026-09-23: "the board is meh and does not make me want to use it as much." He made it a
priority ([decisions](../decisions.md), "The board is a priority"), in this order of pain:

1. **Direct manipulation**: selecting, moving, resizing, connecting, editing text on shapes, lasso,
   snapping, multi-select, and how undo feels.
2. **Agent drawings**: what agents draw looks bad or is laid out poorly.
3. **Apple Pencil and ink**: latency, pressure, palm rejection, tool switching, hover, smoothing.

The board is where the person and the agents in a session look at the same thing
([visual pairing](../session-sheets/motivation.md)). If it feels worse than a sheet of paper, nobody
draws on it, and the agent's drawings go unread. This project makes the board feel like the boards Brian
compares it with: Apple Freeform, tldraw, Excalidraw, Figma and FigJam, and GoodNotes for ink.

## What this project is not

- **Not a workflow feature.** Tend renders the board and interprets nothing drawn on it
  ([rebuild plan](../../docs/rebuild-plan.md)). Every ticket here is geometry, input or rendering.
  Helpers produce ordinary shapes; the one reading ticket ([BD-51](issues/51-agents-read-ink.md)) names
  geometric relations only ("circles", "underlines"), never meaning.
- **Not a rewrite.** Each ticket is one PR of size S or M (BD-53 is two, its parts A and B) against
  today's canvas (`packages/renderer/src/boards/`), the boards package (`packages/boards/src/`) and the
  flowchart helpers (`examples/board-authoring/`, moving into `tend/kit` with ST-08).
- **Not a wire change by default.** A new stored field on board shapes is read by the daemon, the SVG
  image, every agent and every old board, so it is never a default. Four tickets wait on Brian for that
  reason (see [Needs Brian](#needs-brian)). Two exceptions are by Brian's rulings of 2026-09-23:
  [BD-53](issues/53-mermaid-diagram-shapes.md)'s `mermaid` shape, a content shape like #303's HTML shape,
  and [BD-58](issues/58-arrow-ends-and-dash.md)'s arrow ends and dash. Both are optional, and an absent
  value keeps today's drawing.

## Where the board runs

- **Desktop**: the Tauri window renders `BoardCanvas` from `packages/renderer`.
- **iPad and phone**: the daemon serves the same renderer as a web page opened in Safari
  ([apps/mobile/README.md](../../apps/mobile/README.md)). The Apple Pencil arrives as PointerEvents with
  `pointerType: "pen"`, `pressure` and `tiltX`/`tiltY`; Pencil hover (M2+ iPads) arrives as `pointermove`
  with `buttons` 0. `getCoalescedEvents()` and `getPredictedEvents()` shipped in Safari 18.2. Pencil
  double-tap and Pencil Pro squeeze are not exposed to web pages, so tool switching has to be on the
  sheet.
- **Agents** draw through `board.patch`, the flowchart and placement helpers, and the tend-board skill
  (`packages/tend/src/agent-guidance.ts`, and the Workers copy in
  `examples/contexts/brian/contexts/workers/board-guidance.ts`). They check their work with the SVG/PNG
  image (`packages/boards/src/board-svg.ts`).

## How a ticket is proven

Every ticket names its proof. There are four kinds, and most tickets need two:

1. **A test in plain `bun test`** that fails on main and passes with the change: `pen.test.ts`,
   `BoardCanvas.test.tsx`, `BoardTouch.test.tsx`, `history.test.ts`, `apply-ops.test.ts`, `sheet-keys.test.ts`,
   `board-route.test.ts`, `board-layout.test.ts`, `board-text.test.ts`, `board-svg.test.ts`,
   `board-delta.test.ts`, the helpers' tests, and `design-system.test.ts`. No wall-clock assertions; use the
   kit's injected clock and call counts.
2. **Visual proof**: a video and screenshots of the running board from
   [BD-02](issues/02-board-proof-script.md)'s script, on desktop (1440×1000, mouse) and iPad (1366×1024 and
   1024×1366; touch, and a CDP pen with pressure and tilt where the ticket involves the Pencil). The PR
   copies what it cites into `backlog/board/evidence/BD-NN/` and links it from the ticket.
3. **The drawing scorecard** ([BD-23](issues/23-drawing-scorecard.md)) for agent-drawing tickets: each
   ticket turns its metric's `test.todo` into an assertion.
4. **Device proof** on Brian's iPad in Safari, for Pencil behaviour that emulation cannot show:
   [BD-42](issues/42-pencil-device-probe.md) builds the probe page, and [BD-52](issues/52-pencil-probe-runs.md)
   holds Brian's two runs.

The harness must mount once before any keyboard proof means anything
([BD-01](issues/01-harness-mounts-once.md)): today it mounts the app twice, and a nudge after a drag
appears to revert the drag.

## One input model

The mouse, a finger and the Pencil share the sheet under one set of rules. Each ticket states only its
part, and every ticket's part fits these rules:

- **The pen in an ink tool always inks.** An ink tool is Pencil, Smart or Eraser. In one, no pen press,
  double-tap or long-press picks, edits or opens a menu, so dotting an i beside a box stays ink. Before
  [BD-45](issues/45-pen-keeps-its-tool.md) the pen uses the single tool; after it, the pen's own slot.
  ([BD-04](issues/04-opens-in-select.md), [BD-11](issues/11-double-tap-edits.md),
  [BD-18](issues/18-context-menu.md), BD-45.)
- **The pen selects with Lasso.** [BD-13](issues/13-lasso-selection.md)'s Lasso tool picks on a tap, draws
  a loop on empty sheet, drags the selection, and shows the selection's handles and
  [BD-08](issues/08-arrow-endpoint-handles.md)'s endpoint handles. The pen's slot holds Pencil (the
  default), Smart, Eraser and Lasso.
- **Fingers navigate and pick.** A finger tap picks a shape, and a finger drag on a shape moves it. Once a
  pen has been seen (remembered per device by [BD-44](issues/44-palm-rejection.md)), a finger on empty
  sheet pans and never inks, and the lasso belongs to the pen. With no pen ever seen, a finger drag on
  empty sheet under Select draws the rectangle as today, and a finger lassos with the Lasso tool.
- **A mouse** keeps the rectangle under Select, and ⌥-drag or the Lasso tool gives it the lasso.
- **A finger touch is pending until it declares itself** ([BD-44](issues/44-palm-rejection.md)):
  - movement past 10 px starts a move, or a pan (no earlier than 80 ms after the touch landed);
  - 500 ms still is a long-press ([BD-18](issues/18-context-menu.md)'s menu);
  - a still lift is a tap (a pick, or half of [BD-11](issues/11-double-tap-edits.md)'s double-tap);
  - a pen that lands meanwhile cancels the touch;
  - a contact 36 px or wider is a palm and is ignored.
- **The strip** ([BD-45](issues/45-pen-keeps-its-tool.md)), once a pen has been seen: a tap sets the slot
  that holds the tool tapped, and both slots' tools show pressed.
- **Screen pixels** ([BD-10](issues/10-hit-areas-in-screen-pixels.md)): reach, slop, snap thresholds and
  handle sizes are measured on screen, through one conversion.

## Order

The order follows Brian's pain. Foundations come first where they unblock others: the harness and proof
script (BD-01, BD-02), the render cost (BD-05, which live dragging, hover and wet ink all need), the
screen-pixel conversion (BD-10), the scorecard (BD-23) for agent drawings, and the device probe (BD-42)
and Brian's run of it (BD-52) for ink.

BD-05 starts on day one. Its dependency on BD-02 is for the frame proof only; its render-count tests
prove it without BD-02. So the two worst blockers, the render cost (BD-05) and the dashed ghost with
stuck arrows (BD-06), do not wait for the tooling.

There are two lanes, and they can run at the same time:

- **The Fable lane** is renderer and interaction work, nearly all in `BoardCanvas.tsx` and `pen.ts`.
  Run at most two at once and rebase between them. BD-05 goes first. BD-02, BD-03, BD-04, BD-07 and
  BD-10 are small enough to run beside it while BD-05 is in review. PR #289 (HTML shapes and board comments, Brian's rulings of 2026-09-23) touches
  the same canvas and tool strip: whichever lands second rebases, and the comment tool's key joins BD-03's
  key set and BD-45's finger slot.
- **The Opus lane** is `packages/boards` (router, label placer, text), the flowchart helpers and the agent
  guidance. It starts on day one with BD-23: the scorecard scores the audit's committed fixture JSON
  through `packages/boards`' own layout pass, so it needs nothing from ST-08. The router and label tickets
  (BD-27, BD-28) change only `packages/boards` and follow straight after. Only the helper-layout tickets
  (BD-24–26, BD-30, BD-31, and the helper chain after them) wait for
  [ST-08](../stations/issues/08-board-authoring-is-tends.md), so that a fix lands once in `tend/kit` and not
  in both example copies. BD-24 points the scorecard's fixture generator at `tend/kit`.

**Mermaid** (Brian, 2026-09-23, [decisions](../decisions.md)): the board takes every Mermaid diagram
type. [BD-53](issues/53-mermaid-diagram-shapes.md) renders any type through Mermaid's own renderer as
one diagram shape that keeps its source. Flowcharts keep converting to native shapes, and
[BD-54](issues/54-mermaid-er-native.md)–[BD-57](issues/57-mermaid-mindmap-native.md) add native
conversion for ER, class, state and mindmap diagrams, one type per ticket.
[BD-58](issues/58-arrow-ends-and-dash.md) gives arrows and lines a head at each end and a dash, which the
class and ER conversions use and a person can draw by hand. The group runs after the waves already
running (direct manipulation D3; agent drawings P2 and P3) and ahead of everything still queued behind
them, so its order numbers read M1–M6. BD-53 is split into two parts:

- **Part A**, the canvas, editor and phone, suits the Fable lane.
- **Part B**, the agent's placeholder, the kit action and the guidance, suits the Opus lane.

**Updated insertion rule, 2026-09-26:** Brian wants Mermaid to be the agent's writing notation,
translated into editable native Board elements instead of a single uneditable block. [BD-60](issues/60-mermaid-native-only.md)
makes new Mermaid writes native or an explicit refusal, including direct `board.patch` and clipboard
paths; it does not delete existing BD-53 shapes.
[BD-61](issues/61-convert-existing-mermaid-shapes.md) converts those stored shapes explicitly when a
native converter supports their entire source. [BD-62](issues/62-mermaid-sequence-native.md) adds the
next diagram type after the existing ER/class/state/mindmap queue, using [BD-63](issues/63-bound-offset-anchors.md)
for participant-relative connectors. The 2026-09-23 hybrid rule above records what shipped and why
legacy shapes still decode; it no longer defines the new insertion path after BD-60.
[BD-64](issues/64-mermaid-native-coverage.md) maps the other Mermaid types to future bounded converters
or explicit refusals.

For legacy BD-53 diagram shapes, rendering runs in the renderer, never in the daemon. Core stores their
source without reading it; the agent's image shows a labelled placeholder and `board.read` returns the
source. New native conversions have no stored source shape, and their actual elements appear in the
agent's image.

Tiers: **P0** is what makes the board feel broken today (BD-01–11, BD-13, BD-23–27, BD-41–45 and BD-52). **P1** is what
makes it feel finished. **P2** is polish.

| Order | Ticket | Tier | Size | Model | Effort | Status | Blocked by |
| --- | --- | --- | --- | --- | --- | --- | --- |
| | **Mermaid** (after the running waves, ahead of the rest of the queue) | | | | | | |
| M1 | [BD-53 — Every Mermaid diagram type renders on the board as one diagram shape](issues/53-mermaid-diagram-shapes.md) | P1 | M–L | Opus 5.5 (part A may be Fable 5.1) | high | done | ST-08 (kit action only); soft: #303, BD-04, BD-11, BD-12 |
| M2 | [BD-58 — Arrows and lines take a head at each end and an optional dash](issues/58-arrow-ends-and-dash.md) | P2 | M | Opus 5.5 (canvas and control may be Fable 5.1) | high | done | — (soft: BD-08, BD-20, BD-40) |
| M3 | [BD-54 — `erDiagram` converts to native shapes: entities are boxes and relationships are lines](issues/54-mermaid-er-native.md) | P2 | M | Opus 5.5 | medium | ready-for-agent | BD-53, BD-58 (dashed relationships only) |
| M4 | [BD-56 — `stateDiagram-v2` converts to native shapes: states are boxes and transitions are arrows](issues/56-mermaid-state-native.md) | P2 | M | Opus 5.5 | medium | ready-for-agent | BD-53, BD-54; soft: BD-37 |
| M5 | [BD-57 — `mindmap` converts to native shapes: nodes are boxes and branches are lines](issues/57-mermaid-mindmap-native.md) | P2 | S | Opus 5.5 | medium | ready-for-agent | BD-53, BD-54 |
| M6 | [BD-55 — `classDiagram` converts to native shapes: classes are boxes and relations are arrows](issues/55-mermaid-class-native.md) | P2 | M | Opus 5.5 | high | ready-for-agent | BD-53, BD-54, BD-58 |
| M7 | [BD-60 — Mermaid is an input language for editable Board shapes](issues/60-mermaid-native-only.md) | P1 | S | — | low | ready-for-agent | BD-53 |
| M8 | [BD-64 — Map every remaining Mermaid type to editable Board elements](issues/64-mermaid-native-coverage.md) | P2 | S | — | medium | ready-for-agent | BD-60 |
| M9 | [BD-61 — Convert an existing Mermaid block into native elements explicitly](issues/61-convert-existing-mermaid-shapes.md) | P1 | M | — | medium | ready-for-agent | BD-60, type converter |
| M10 | [BD-63 — A connector can attach at an offset on a native shape](issues/63-bound-offset-anchors.md) | P2 | M | — | medium | ready-for-agent | BD-58 |
| M11 | [BD-62 — A sequence diagram becomes editable participants and messages](issues/62-mermaid-sequence-native.md) | P2 | M | — | high | ready-for-agent | BD-60, BD-58, BD-63 |
| | **Foundations and direct manipulation** | | | | | | |
| 1 | [BD-01 — The visual harness mounts the app once](issues/01-harness-mounts-once.md) | P0 | S | Opus 5.5 | low | ready-for-agent | — |
| 2 | [BD-05 — A drag re-renders what moved, not the whole board](issues/05-drag-renders-what-moved.md) | P0 | M | Fable 5.1 | high | ready-for-agent | BD-02 (frame proof only) |
| 3 | [BD-02 — One script proves a board change with a mouse, a finger and a Pencil](issues/02-board-proof-script.md) | P0 | M | Fable 5.1 | medium | ready-for-agent | BD-01 |
| 4 | [BD-03 — Tool letters switch tools; a keypress never replaces a shape's text](issues/03-tool-letters-switch-tools.md) | P0 | S | Fable 5.1 | low | ready-for-agent | BD-01 |
| 5 | [BD-04 — The board opens in Select; a still mouse or finger press picks, and a double-click edits, in any tool](issues/04-opens-in-select.md) | P0 | S | Fable 5.1 | medium | ready-for-agent | — |
| 6 | [BD-07 — Shift while resizing keeps the aspect ratio](issues/07-shift-resize-keeps-aspect.md) | P0 | S | Fable 5.1 | low | ready-for-agent | — |
| 7 | [BD-10 — Hit areas are measured in screen pixels, and handles are finger-sized](issues/10-hit-areas-in-screen-pixels.md) | P0 | S | Fable 5.1 | medium | done | — |
| 8 | [BD-06 — Moving and resizing show the real shape, and its arrows follow every frame](issues/06-live-move-and-connectors.md) | P0 | M | Fable 5.1 | high | ready-for-agent | BD-05; BD-10 (iPad proof only) |
| 9 | [BD-08 — Arrows can be re-pointed: endpoint handles and a bind-target highlight](issues/08-arrow-endpoint-handles.md) | P0 | M | Fable 5.1 | high | done | BD-05, BD-10 |
| 10 | [BD-09 — Snapping and alignment guides when moving, resizing and creating](issues/09-snapping-and-guides.md) | P0 | M | Fable 5.1 | high | done | BD-06, BD-10 |
| 11 | [BD-11 — A double-tap edits a shape's text on touch](issues/11-double-tap-edits.md) | P0 | S | Fable 5.1 | medium | ready-for-agent | — |
| 12 | [BD-13 — A Lasso tool selects by loop and drags what it selected](issues/13-lasso-selection.md) | P0 | M | Fable 5.1 | medium | ready-for-agent | — |
| 13 | [BD-12 — The text editor selects its text, Enter adds a line, and a double-click on empty sheet writes text](issues/12-text-editor-keys.md) | P1 | S | Fable 5.1 | low | ready-for-agent | — |
| 14 | [BD-14 — Marquee and hit tests stay linear in the number of shapes](issues/14-marquee-stays-linear.md) | P1 | S | Fable 5.1 | medium | ready-for-agent | — |
| 14a | [BD-59 — Releasing a drag on a 384-shape board runs no long task](issues/59-release-without-long-task.md) | P1 | M | Opus 5.5 | high | ready-for-agent | BD-05 (the `drag-cost` scenario) |
| 15 | [BD-15 — A burst of nudges is one undo step](issues/15-nudges-coalesce.md) | P1 | S | Fable 5.1 | low | ready-for-agent | — |
| 16 | [BD-16 — Copy, cut and paste shapes, within a board and across boards](issues/16-clipboard.md) | P1 | M | Fable 5.1 | medium | ready-for-agent | — |
| 17 | [BD-17 — Alt-drag duplicates, and the bracket keys restack](issues/17-alt-drag-and-restack.md) | P1 | S | Fable 5.1 | medium | ready-for-agent | — |
| 18 | [BD-18 — A context menu on right-click and long-press](issues/18-context-menu.md) | P1 | M | Fable 5.1 | medium | ready-for-agent | BD-16, BD-17, BD-44 |
| 19 | [BD-20 — The selection island is finger-sized on iPad and keeps clear of the board's own chrome](issues/20-island-touch-and-placement.md) | P1 | S | Fable 5.1 | medium | ready-for-agent | — |
| 20 | [BD-21 — Keyboard zoom, and zoom presets that keep the view's centre](issues/21-keyboard-zoom-and-presets.md) | P1 | S | Fable 5.1 | low | ready-for-agent | — |
| 21 | [BD-40 — Board colours stay distinct in dark mode, and selection has its own colour](issues/40-distinct-board-colours.md) | P1 | S | Fable 5.1 | medium | ready-for-agent | — |
| 22 | [BD-19 — The shape under the pointer is outlined in Select](issues/19-hover-outline.md) | P1 | S | Fable 5.1 | low | ready-for-agent | BD-05, BD-10, BD-40 |
| 23 | [BD-22 — Groups: should the board keep them?](issues/22-groups.md) | P1 | M | Opus 5.5 | medium | ready-for-agent | — |
| | **Agent drawings** (the Opus lane; runs beside the Fable lane from day one) | | | | | | |
| 24 | [BD-23 — A geometric scorecard gates agent drawings (the machine half of ST-09)](issues/23-drawing-scorecard.md) | P0 | M | Opus 5.5 | high | done | — |
| — | [ST-08 — Board authoring is Tend's](../stations/issues/08-board-authoring-is-tends.md) (Stations; absorbs SDK-09, closes WB-07) | P1 | M | Opus 5.5 | medium | ready-for-agent | — |
| 25 | [BD-27 — Edge labels stay on their arrow and clear of each other](issues/27-edge-labels-on-their-arrow.md) | P0 | M | Opus 5.5 | high | ready-for-agent | BD-23 |
| 26 | [BD-24 — Every source node starts on the first rank, and a join sits below all its parents](issues/24-sources-on-first-rank.md) | P0 | S | Opus 5.5 | medium | ready-for-agent | ST-08, BD-23 |
| 27 | [BD-25 — Boxes are sized to their own labels, with compact gaps](issues/25-boxes-sized-to-labels.md) | P0 | S | Opus 5.5 | medium | ready-for-agent | BD-24 |
| 28 | [BD-26 — Parents sit centred over their children, and crossings are reduced](issues/26-layered-layout.md) | P0 | M | Opus 5.5 | high | ready-for-agent | BD-25 |
| 29 | [BD-28 — Arrows spread along a side and never share a trunk](issues/28-ports-and-separate-channels.md) | P1 | M | Opus 5.5 | high | ready-for-agent | BD-23 |
| 30 | [BD-29 — An arrow keeps one connector style: flowchart arrows stay elbowed](issues/29-one-connector-style.md) | P1 | M | Opus 5.5 | high | ready-for-agent | BD-23 |
| 31 | [BD-30 — The flowchart reader accepts the Mermaid agents actually write](issues/30-lenient-mermaid.md) | P1 | M | Opus 5.5 | medium | done | ST-08 |
| 32 | [BD-31 — "Beside" avoids every shape on the board, ink included](issues/31-beside-avoids-everything.md) | P1 | S | Opus 5.5 | medium | ready-for-agent | ST-08 |
| 33 | [BD-32 — What an agent adds is revealed where the person is looking](issues/32-reveal-agent-additions.md) | P1 | M | Fable 5.1 | high | ready-for-agent | — |
| 34 | [BD-33 — A long flow wraps into rows so a diagram reads at Fit](issues/33-wrap-long-flows.md) | P1 | S | Opus 5.5 | medium | ready-for-agent | BD-26 |
| 35 | [BD-34 — Board text measures real glyph widths and balances its lines](issues/34-real-glyph-widths.md) | P1 | M | Opus 5.5 | high | ready-for-agent | — |
| 36 | [BD-35 — Box labels take a size](issues/35-box-label-sizes.md) | P1 | S | Opus 5.5 | medium | ready-for-agent | — |
| 37 | [BD-36 — The board guidance asks agents to check content, not repair layout, and flowcharts take a title](issues/36-guidance-checks-content.md) | P1 | S | Opus 5.5 | medium | ready-for-agent | BD-24, BD-26, BD-27, BD-28 |
| 38 | [BD-37 — `subgraph … end` draws a titled frame around its nodes](issues/37-subgraph-frames.md) | P2 | S | Opus 5.5 | medium | ready-for-agent | BD-30, BD-26 |
| 39 | [BD-38 — Revising a flowchart keeps the drawing's lines straight](issues/38-incremental-revision.md) | P2 | S | Opus 5.5 | medium | ready-for-agent | BD-26 |
| 40 | [BD-39 — The file card looks the same in the agent's image and on the canvas](issues/39-one-file-card-face.md) | P2 | S | Fable 5.1 | medium | ready-for-agent | — |
| | **Apple Pencil and ink** | | | | | | |
| 41 | [BD-41 — Ink is drawn solid while the pen is down](issues/41-solid-ink.md) | P0 | S | Fable 5.1 | low | ready-for-agent | — |
| 42 | [BD-42 — A Pencil probe page reports what Safari gives the board](issues/42-pencil-device-probe.md) | P0 | S | Opus 5.5 | medium | done | — |
| 43 | [BD-52 — Brian runs the Pencil probe on his iPad, before and after the ink work](issues/52-pencil-probe-runs.md) | P0 | S | Opus 5.5 | low | ready-for-human | BD-42; second run BD-43, BD-44, BD-45 |
| 44 | [BD-43 — Wet ink is drawn outside React, from every coalesced sample](issues/43-wet-ink-layer.md) | P0 | M | Fable 5.1 | high | ready-for-agent | BD-05, BD-41 |
| 45 | [BD-44 — A resting palm never marks the sheet or pans it](issues/44-palm-rejection.md) | P0 | S | Fable 5.1 | medium | ready-for-agent | — |
| 46 | [BD-45 — The Pencil keeps its own tool, and fingers navigate](issues/45-pen-keeps-its-tool.md) | P0 | M | Fable 5.1 | high | ready-for-agent | BD-04, BD-08, BD-13 |
| 47 | [BD-46 — Safari cannot scroll, zoom or call out the page from the board's chrome](issues/46-safari-touch-safety.md) | P1 | S | Fable 5.1 | low | ready-for-agent | — |
| 48 | [BD-47 — The eraser catches a fast swipe and shows its reach](issues/47-eraser-sweeps.md) | P1 | S | Fable 5.1 | medium | ready-for-agent | — (soft: BD-10, BD-43) |
| 49 | [BD-48 — Paths keep the pen's pressure per point](issues/48-pressure-per-point.md) | P1 | M | Opus 5.5 | high | wontfix | — |
| 50 | [BD-49 — Ink renders as a smooth, variable-width outline on the canvas and in the agent's image](issues/49-variable-width-ink.md) | P1 | M | Fable 5.1 | high | ready-for-agent | BD-43, BD-48 |
| 51 | [BD-50 — Pencil hover shows the ink's colour and width, or the eraser's reach](issues/50-pencil-hover-mark.md) | P2 | S | Fable 5.1 | low | ready-for-agent | — |
| 52 | [BD-51 — Agents read the person's ink by what it touches](issues/51-agents-read-ink.md) | P2 | S | Opus 5.5 | medium | ready-for-agent | — |

## Existing board tickets

The BD tickets absorb, supersede or depend on the board tickets already filed. None of those is
duplicated here.

| Existing | Relation to this project |
| --- | --- |
| [WB-01](../whiteboard/issues/01-spawn-from-shape.md) Start a session from a shape | Unchanged. A device-parity check; it uses BD-18's context menu if that lands first. |
| [WB-02](../whiteboard/issues/02-relative-placement.md) Relative placement (reopened) | [BD-31](issues/31-beside-avoids-everything.md) makes the placement land clear of every shape; WB-02's live try-it stays owed by WB-11. |
| [WB-03](../whiteboard/issues/03-mermaid-to-shapes.md) Mermaid to shapes (built) | Refined by BD-24, BD-25, BD-26 (layout) and BD-30, BD-37 (reader). [BD-53](issues/53-mermaid-diagram-shapes.md) puts every other Mermaid type on the board as a diagram shape, and BD-54–57 extend native conversion to ER, class, state and mindmap. |
| [WB-04](../whiteboard/issues/04-file-evidence-cards.md) File ranges on a board | [BD-39](issues/39-one-file-card-face.md) shares the card face; whichever lands second rebases. |
| [WB-05](../whiteboard/issues/05-page-evidence-cards.md) Browser snapshots | Unrelated. |
| [WB-06](../whiteboard/issues/06-mermaid-round-trip.md) Mermaid round trip (built) | BD-30 keeps the round trip for the new spellings; [BD-38](issues/38-incremental-revision.md) refines the revision layout. [BD-54](issues/54-mermaid-er-native.md) generalises the read-back and revision to every natively converted type; a BD-53 diagram shape keeps its source verbatim. |
| [WB-07](../whiteboard/issues/07-board-helper-reuse.md) Helpers re-derive the boards package | Closes with ST-08; [BD-25](issues/25-boxes-sized-to-labels.md) removes item 1 (box width) by construction. |
| [WB-10](../whiteboard/issues/10-unknown-board-id-refuses.md) Unknown board id creates a board | Unchanged, and ahead of this project in the execution plan (1a). |
| [WB-11](../whiteboard/issues/11-agents-find-board-placement.md) Agents find `boardPlace` | Edits the same guidance section as [BD-36](issues/36-guidance-checks-content.md); land it first or together. |
| [ST-08](../stations/issues/08-board-authoring-is-tends.md) Board authoring is Tend's | Prerequisite for BD-24, BD-30 and BD-31, and so for the helper chain after them. BD-23, BD-27 and BD-28 do not wait for it. |
| [ST-09](../stations/issues/09-drawing-benchmark.md) Drawing versus typing benchmark | Split. Its machine half is [BD-23](issues/23-drawing-scorecard.md); ST-09 keeps the human rubric and runs after BD-36. |
| [SDK-09](../sdk-generality/issues/09-board-authoring-verbs.md) Board verbs in the kit | Merged into ST-08 (B10: `tend/kit`); reached through ST-08. |
| [DK-04](../desk/issues/04-cards-are-a-drag.md) criterion 5, the drop footprint | A regression guard in [BD-06](issues/06-live-move-and-connectors.md): the footprint stays a dashed creation preview while moved shapes go solid. |
| [DK-06](../desk/issues/06-ipad.md) The desk on iPad | BD-46 changes the same mobile page; DK-06's screenshots are re-checked there. |

## Needs Brian

These wait for an answer. Each ticket carries the exact question and a recommendation.

- **[BD-22](issues/22-groups.md) — Groups: should the board keep them?** Should the board store groups (a flat `group` id on each shape, ⌘G / ⌘⇧G) or should ⌘G draw a frame behind the selection with nothing new stored? Recommended: a stored flat group.
- **[BD-29](issues/29-one-connector-style.md) — An arrow keeps one connector style: flowchart arrows stay elbowed** Add a route value `"elbow"` (always orthogonal, written by the flowchart helpers; `auto` keeps straight-when-clear), or make every `auto` arrow orthogonal, redrawing existing boards? Recommended: the new value.
- **[BD-35](issues/35-box-label-sizes.md) — Box labels take a size** May rect, ellipse and diamond gain the optional `size` (s/m/l) that text shapes have, with flowchart nodes defaulting to m? Recommended: yes.
- **[BD-48](issues/48-pressure-per-point.md) — Paths keep the pen's pressure per point** Keep pressure per point as an optional `p` on each point, as a parallel `pressures[]`, or not at all (vary width by speed only)? Recommended: `p` on each point.

## Defaults taken

Each default is isolated and easy to reverse (decisions, 2026-09-23), and each is also recorded on its
ticket.

- **[BD-01](issues/01-harness-mounts-once.md)** — The implementer chooses between two one-line fixes:
  drop the `/tooling/visual` alias and reference the harness by relative path, or serve `visual.html` so
  that the script tag uses the same id as the alias. Either is easy to reverse.
- **[BD-02](issues/02-board-proof-script.md)** — Output goes under `.cache/board-proof/` (ignored). The PR
  author copies what the PR cites into `backlog/board/evidence/BD-NN/`.
- **[BD-03](issues/03-tool-letters-switch-tools.md)** — Type-to-replace is dropped entirely, as in Figma,
  tldraw and Excalidraw. Restoring type-to-edit for keys that map to no command is one branch.
- **[BD-04](issues/04-opens-in-select.md)** — The board opens in Select every time, not in the last tool
  used. That is one `useState` initial value, or one `board-preferences` key if Brian wants it
  remembered.
- **[BD-05](issues/05-drag-renders-what-moved.md)** — The thresholds are 16.7 ms p95 at 96 shapes (60 fps,
  as tldraw, Figma and Freeform drag) and 33 ms at 384. Each is one number in the scenario.
- **[BD-08](issues/08-arrow-endpoint-handles.md)** — An end detaches after the click slop in screen px (3
  for a mouse, 10 for touch and pen). Dropping an end on its own other shape is refused. Hand waypoints
  survive a re-point. The bind-target halo is 2 px wide, 3 px out, in the selection colour. Each is a
  constant or a branch.
- **[BD-09](issues/09-snapping-and-guides.md)** — Snapping is always on, and ⌘/Ctrl bypasses it (Figma's
  convention; tldraw's is the reverse). The threshold is 6 screen px. Both are single constants.
- **[BD-10](issues/10-hit-areas-in-screen-pixels.md)** — Reach is 6 px for a mouse and 12 px for touch and
  pen. Handles are drawn at 7 px for a mouse and 12 px for touch and pen. Hit zones are 24 px and 44 px.
  All are constants.
- **[BD-11](issues/11-double-tap-edits.md)** — 300 ms and 10 px, as constants.
- **[BD-12](issues/12-text-editor-keys.md)** — Enter adds a line and ⌘Enter commits (Excalidraw, tldraw);
  on iPad, tapping away commits. Esc still cancels. The key map is one handler, easy to flip if Brian
  prefers Enter to commit.
- **[BD-13](issues/13-lasso-selection.md)** — The Lasso tool's letter is Q. A finger lassos only through
  the tool, and a mouse also through ⌥-drag. A box is inside the loop when its centre is, and a path when
  any of its points is.
- **[BD-15](issues/15-nudges-coalesce.md)** — A 500 ms merge window, as a constant.
- **[BD-16](issues/16-clipboard.md)** — The envelope is `{"tend-board": 1, "shapes": [...]}` in
  `text/plain`. It lives only in the renderer. The ticket notes the tldraw/Figma alternative for Brian:
  the payload in `text/html`, and the labels in `text/plain`.
- **[BD-18](issues/18-context-menu.md)** — 500 ms and 10 px, as constants.
- **[BD-19](issues/19-hover-outline.md)** — The hover ring is 1 px, in BD-40's selection token.
- **[BD-20](issues/20-island-touch-and-placement.md)** — 32 px visual and 44 px hit size on touch, as
  constants in the kit.
- **[BD-21](issues/21-keyboard-zoom-and-presets.md)** — ⌘ only; plain = and − are not bound. One mapping
  each.
- **[BD-23](issues/23-drawing-scorecard.md)** — The fixture set is the audit's 14 committed boards, frozen
  until BD-24 points the generator at `tend/kit`. The targets are the ticket's numbers. Both live in one
  file.
- **[BD-25](issues/25-boxes-sized-to-labels.md)** — Minimum 96×44, and gaps of 56 and 48 px, as
  constants.
- **[BD-26](issues/26-layered-layout.md)** — Hand-rolled, with no new dependency (`@dagrejs/dagre` would be
  one, and task agents may not add dependencies). The layout is one module, so it can be swapped for dagre
  later if Brian wants.
- **[BD-32](issues/32-reveal-agent-additions.md)** — Auto-follow only while the camera is untouched since
  the last fit; a 240 ms ease-out; a 2 s highlight. All are constants.
- **[BD-33](issues/33-wrap-long-flows.md)** — A 3:1 threshold, carriage-return rows, and a wrap edge
  written as a hand route through the gutter between rows. One constant and two branches.
- **[BD-34](issues/34-real-glyph-widths.md)** — Board text is Geist in both the canvas and the agent's
  image, which embeds Geist. The advance table is generated from the font file, so switching to Arimo
  everywhere is one script run and one family name.
- **[BD-40](issues/40-distinct-board-colours.md)** — The implementer picks the dark hues within the test's
  bounds; the tokens are one place to change.
- **[BD-42](issues/42-pencil-device-probe.md)** — The probe lives behind `?probe=pen` and can be deleted
  after BD-52's second run.
- **[BD-43](issues/43-wet-ink-layer.md)** — The predicted tail is drawn at half opacity and dropped each
  frame; a constant.
- **[BD-44](issues/44-palm-rejection.md)** — A 36 px palm threshold (inclusive, on the larger of width and
  height), a 10 px touch slop and an 80 ms pan deferral, all constants. BD-52's first run replaces the
  threshold with the widths Safari actually reports.
- **[BD-45](issues/45-pen-keeps-its-tool.md)** — The pen's slot starts on Pencil, and Smart is opt-in.
  The toggle sits on the sheet's right edge. A strip tap sets the slot that holds the tool. Each is one
  value or one branch.
- **[BD-49](issues/49-variable-width-ink.md)** — Hand-rolled in `packages/boards` with no new dependency;
  if perfect-freehand (MIT) is ported, its licence notice goes with it. The wet tail is the last 32
  samples.
- **[BD-53](issues/53-mermaid-diagram-shapes.md)** — For existing saved diagram shapes, Mermaid 12.0.0
  stays pinned exactly; the kind is `mermaid` with a `source` field, Tend's theme and font win over the
  source's own, and the default box was 640×400. For **new** writes,
  [BD-60](issues/60-mermaid-native-only.md) requires complete native conversion or an explicit
  pre-write refusal; there is no diagram-shape fallback.
- **[BD-54](issues/54-mermaid-er-native.md)–[BD-57](issues/57-mermaid-mindmap-native.md)** — The diagram
  type is read from the id scheme each converter writes, never from a stored field; a relation is keyed
  on its ordered pair and its position among that pair's relations; the mindmap is a one-sided tree.
- **[BD-58](issues/58-arrow-ends-and-dash.md)** — The fields are `fromHead`, `toHead` and `dash`; the
  control lives in the selection island; the dash is 6 on and 4 off in stroke widths.

## What already works

Keep these working. The audit verified them on desktop and iPad emulation: click, shift-click, marquee,
⌘A and Esc selection; move, multi-move, arrow-key nudge (1 and 10 px); corner resize; drawing rectangles,
arrows, lines, pencil strokes and text; arrows bind to the shape under the release and follow it after a
move through the daemon's router; ⌘D, Delete, ⌘Z and ⌘⇧Z with exact inverses; wheel pan, ⌘/Ctrl-wheel zoom
about the cursor, space, middle-button and hand pan, ⇧1 fit and ⇧0 100 %; text boxes grow to fit; Esc
cancels an edit; two-finger pinch and pan; the pen's hover dot; fingers ignored while the pen is down;
finger pan and pick once a pen has been seen; and smart-pencil recognition of lines, rectangles and
curves.

## Not filed

These came up in the audit and are left out until Brian asks: equal-spacing guides and grid snapping,
splitting a path with a partial (pixel) eraser, handwriting recognition, curved connectors, a layers
panel, pasting images or files, and nested groups.

## Evidence

The 2026-09-23 audit ran on main at `615df5b3` in a detached worktree, with Playwright Chromium against the
visual harness (`visual.html?state=whiteboard`). It used a mouse at 1440×1000, iPad emulation at 1366×1024
and 1024×1366 with CDP touch and CDP pen events carrying pressure and tilt, and CPU profiles of drags at 12,
96 and 384 shapes. No product code was changed. The machine was busy and the build was dev, so absolute
timings are inflated; the conclusions rest on the code paths and the profile proportions.

What each ticket cites is copied to [evidence/2026-09-23-audit/](evidence/2026-09-23-audit/). The videos
are re-encoded to about 1080 px wide to keep the directory small.

- [manipulation/](evidence/2026-09-23-audit/manipulation/): one video per scenario (select, move, resize,
  connect, text, undo, zoom, hit, iPad touch, iPad pen, profiles at 12 and 96 shapes), the cited
  screenshots, and the run logs.
- [pencil/](evidence/2026-09-23-audit/pencil/): the stroke, pressure, palm, tool and eraser videos, the
  screenshots, the benchmark scripts and their JSON reports.
- [agent-drawings/](evidence/2026-09-23-audit/agent-drawings/): what the agent sees (`agent-image/`) and what
  Brian sees (`shots/`) for 14 fixtures, the fixture boards (`fixtures/`), the editing videos, and the
  prototype scorer (`score.ts`, `scorecard.txt`) that BD-23 turns into a test.
