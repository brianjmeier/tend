# BD-04 — The board opens in Select; a still mouse or finger press picks, and a double-click edits, in any tool

ID: BD-04
Status: ready-for-agent
Type: bug
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, direct manipulation, finding 8; agent-drawings audit, last finding
Difficulty: S
Model: Fable 5.1
Effort: medium

## Problem

The canvas starts in Smart draw (`useState<Tool>("smart")`, `BoardCanvas.tsx:1379`). Clicking a
box selects nothing, a click-drag on empty sheet draws a line, and a finger drag on iPad draws a
stroke (shapes 12 → 13). Double-click-to-edit returns early unless the tool is Select
(`BoardCanvas.tsx:2221-2222`). The agent-drawings audit's first desk run scribbled over an agent's
"Revise" and "Valid?" boxes while trying to move them.

Evidence: [desktop-select--01-click-default-tool.png](../evidence/2026-09-23-audit/manipulation/desktop-select--01-click-default-tool.png), [ipad-touch--01-finger-drew.png](../evidence/2026-09-23-audit/manipulation/ipad-touch--01-finger-drew.png),
[desktop-select.webm](../evidence/2026-09-23-audit/manipulation/desktop-select.webm), [ipad-touch.webm](../evidence/2026-09-23-audit/manipulation/ipad-touch.webm), [unretained audit log](../evidence/2026-09-23-audit/README.md), [unretained audit log](../evidence/2026-09-23-audit/README.md).

## Outcome

A board opens in Select. With a mouse or a finger, in any drawing tool, a press that lands on a shape
and does not move past the click slop selects the shape instead of drawing. A double-click edits a
shape's text in any tool.

**The pen is exempt while its tool is an ink tool**: Pencil, Smart or Eraser. Before
[BD-45](45-pen-keeps-its-tool.md) that is the single tool; after it, the pen's slot. In an ink tool:

- a still pen press on a shape is a dot of ink;
- a `dblclick` that the browser synthesises from two pen taps is ignored.

So dotting an i on or beside a box never selects it. Freeform and GoodNotes behave the same way: in an
ink tool the pen always inks, and selection comes from a finger tap or the lasso
([BD-13](13-lasso-selection.md)).

## Acceptance criteria

- [ ] A freshly mounted canvas has Select active, and the strip shows V pressed. Proof:
  `BoardCanvas.test.tsx`, failing on main.
- [ ] With a mouse or a finger, `penUp` for a one-point Smart or Pencil stroke on a shape returns a pick
  of that shape and no `add`, and on empty sheet it adds nothing. With a pen (`pointerType: "pen"`) the
  same stroke adds its dot and picks nothing. Proof: `pen.test.ts`.
- [ ] A mouse double-click on a box with the Smart or Pencil tool opens its editor. A `dblclick` whose
  pointerdowns came from a pen in an ink tool opens nothing. Proof: `BoardCanvas.test.tsx`.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) scenario video and screenshots: desk (open the board, click a box and see its handles, double-click in Pencil and see
  the editor), iPad touch (a finger tap selects; a finger drag on a box moves it), and iPad pen in Pencil (two dots
  on and beside "rank" stay ink, and "rank" is not selected).

## Scope and non-goals

This ticket does not cover the Pencil's own tool slot: [BD-45](45-pen-keeps-its-tool.md) gives the pen its
own tool and states the same exemption for that slot. The last tool is not remembered per board.

## Existing tickets

Covers the "default tool draws over boxes" half of the agent-drawings audit's last finding; the selection-bar half is [BD-20](20-island-touch-and-placement.md).

## Defaults taken

Open in Select every time, not the last tool used. It is one `useState` initial value, or one
`board-preferences` key if Brian wants it remembered.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. The still-press pick and the double-click edit now exempt the pen while its tool is an ink tool. Handwriting beside a box (dotting an i, two quick dots) had become selections and editors.
