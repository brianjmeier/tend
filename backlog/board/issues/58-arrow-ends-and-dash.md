# BD-58 — Arrows and lines take a head at each end and an optional dash

ID: BD-58
Status: done
Type: task
Priority: P2
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none; soft: [BD-08](08-arrow-endpoint-handles.md), [BD-20](20-island-touch-and-placement.md), [BD-40](40-distinct-board-colours.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [decisions](../../decisions.md), "2026-09-23 — Brian: Mermaid follow-up rulings", ruling 3 (formerly BD-55's question)
Difficulty: M
Model: Opus 5.5 (the canvas drawing and the control may go to Fable 5.1)
Effort: high

## Problem

A board arrow has one kind of head, at its `to` end, and every stroke is solid. A line has no heads.
Diagrams tell their relations apart by the ends and the stroke:

- a hollow triangle for inheritance;
- a hollow or filled diamond for aggregation and composition;
- a dashed stroke for dependency, realization and ER's non-identifying relationships.

Without these, [BD-55](55-mermaid-class-native.md)'s class relations and
[BD-54](54-mermaid-er-native.md)'s dashed relationships cannot be native shapes. A person drawing by hand
cannot draw them either. Brian ruled yes on 2026-09-23 ([decisions](../../decisions.md), "Mermaid
follow-up rulings").

## Outcome

### The stored shape

`arrow` and `line` in `packages/boards/src/board-geometry.ts` gain three optional fields:

- `fromHead` and `toHead`. Each is `"none"`, `"arrow"`, `"triangle"`, `"diamond"` or `"filled-diamond"`.
- `dash: true`.

**An absent field keeps today's drawing.** An arrow without `toHead` has today's head at `to` and none at
`from`. A line without heads has none. Without `dash`, the stroke is solid. No stored board changes.

The fields are decoded, cloned and refused when unknown in the one shared decoder, so the state document,
the daemon-to-daemon channel and the renderer's stream all read them the same way. `board.patch` takes
them in `add` and `replace`. `set {id, fields: {fromHead, toHead, dash}}` changes them alone, and setting
a field to its default removes it.

### One geometry for every renderer

A pure function in `packages/boards` gives each head's outline for a tip, a direction and a stroke width.
The canvas and the agent's image both draw from it:

- **arrow:** today's open head;
- **triangle:** hollow, filled with the board paper so the shaft does not show through;
- **diamond:** hollow, filled with the board paper;
- **filled-diamond:** filled with the stroke's colour.

The router (`board-route.ts`) ends the shaft at the base of a hollow head, not at its tip, so no stroke
runs through a triangle or a diamond. Labels ([BD-27](27-edge-labels-on-their-arrow.md)) and ports
([BD-28](28-ports-and-separate-channels.md)) leave room for the longer diamond.

The dash pattern is set in board units, proportional to the stroke, so a dashed stroke reads the same in
the image and on the canvas at 100 %. Hit-testing treats a dashed stroke as solid.

### The canvas and the control

- **Drawing.** `BoardCanvas.tsx` draws every head and the dash in the shape's colour. It uses the board
  colour tokens in light and dark, and the paper token for hollow fills.
- **Control.** When arrows or lines are selected, the selection island shows an Ends control. It has the
  `from` head, the `to` head, a swap button and a dash toggle. It is sized for touch on the iPad and the
  phone, as [BD-20](20-island-touch-and-placement.md) sizes the island.
- **Applying a choice.** A choice is one `board.patch` for the whole selection and one undo step
  (`history.ts`). A mixed selection shows a mixed state and sets all of it on the next choice.
- **Drawing by hand.** The Arrow and Line tools draw with today's defaults. The person changes the ends
  afterwards with the control.

### Agents and the round trip

- `board.read` returns the fields exactly as stored, and the board delta names a change to them.
- `board.patch`'s description and the `tend-board` skill list the fields, with the rule that absent is
  today's drawing.
- WB-06's flowchart read-back ignores the fields. A head or dash set by hand on a flowchart arrow is
  listed in `unsaid` and survives a revision.
- [BD-16](16-clipboard.md)'s clipboard copies the fields with the shape.

## Acceptance criteria

- [ ] **Decode.** Every value of `fromHead` and `toHead`, and `dash: true`, decodes and clones on
  `arrow` and `line`. Unknown values, `dash: false` and the fields on any other kind are refused. Proof:
  `board-geometry.test.ts` and a `session-boards` patch test.
- [ ] **Absent means today.** Every board fixture that has none of the fields draws unchanged in the
  image and on the canvas. Proof: the existing `board-svg.test.ts` and `BoardCanvas.test.tsx` snapshots
  pass untouched.
- [ ] **One geometry.** For each head, the canvas and the image draw the same outline. The shaft stops at
  the base of hollow heads. Proof: a unit test of the head function, `board-svg.test.ts` and
  `board-route.test.ts`.
- [ ] **Round trip.**
  - `board.read` returns the fields exactly as patched.
  - Setting a field back to its default removes it.
  - Undo restores the previous ends exactly.
  - Copy and paste keeps them.

  Proof: a `session-boards` test, `history.test.ts` and `apply-ops.test.ts`.
- [ ] **The control.** Selecting an arrow shows the Ends control. Choosing a head, swapping, or toggling
  the dash is one patch and one undo step, for one shape or a selection of several. On touch, the
  control's hit areas meet BD-20's size. Proof: `BoardCanvas.test.tsx` and `BoardTouch.test.tsx`.
- [ ] **Theme.** A hollow head's fill matches the paper, and every head and dash passes the board-colour
  contrast rule in light and dark. Proof: `design-system.test.ts`.
- [ ] **Guidance.** The `tend-board` skill and `board.patch`'s description name the three fields. Proof:
  the guidance text test.
- [ ] **Visual proof.**
  - A fixture board with every head at the `to` end, every head at the `from` end, a two-headed arrow,
    and a dashed line and arrow.
  - Screenshots of it on the desktop (1440×1000) and a phone (390×844), in light and in dark, from a
    [BD-02](02-board-proof-script.md) scenario.
  - The same board's agent image.
  - One desktop video and one iPad touch video of the Ends control changing a selected arrow.

  The files go under `backlog/board/evidence/BD-58/`.

## Scope and non-goals

- No other head shapes: no circle, crow's foot, bar or open diamond at a different size.
- No stroke widths other than today's, no dot patterns, and no curved connectors.
- The Arrow tool gets no per-tool default ends.

## Existing tickets

- **Needed by:** [BD-55](55-mermaid-class-native.md), for the class relations, and
  [BD-54](54-mermaid-er-native.md), for ER's dashed relationships.
- **Shares the canvas with:** [BD-08](08-arrow-endpoint-handles.md)'s endpoint handles and
  [BD-29](29-one-connector-style.md)'s `elbow` route. Whichever lands second rebases.
- **The island:** [BD-20](20-island-touch-and-placement.md) sizes it, and [BD-18](18-context-menu.md)'s
  menu may repeat the control.

## Needs Brian

None. Brian ruled yes on 2026-09-23.

## Defaults taken

- **Field names.** `fromHead`, `toHead` and `dash`, which read alongside `from` and `to`. Renaming is one
  decoder case.
- **The control.** It lives in the selection island, not in a separate inspector panel. It is one
  component.
- **Dash pattern.** 6 on and 4 off, in stroke widths. A constant.

## Comments

2026-09-23 — Filed from Brian's ruling on BD-55's question: arrows and lines get a head at each end and
a dash, and the person can use both when drawing by hand.

2026-09-26 — The arrow/line head and dash fields, renderer and Ends control are on main, with the
BD-58 local gate and visual evidence recorded in the merged history. BD-54 and BD-55 may use them.
