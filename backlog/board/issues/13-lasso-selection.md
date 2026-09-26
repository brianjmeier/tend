# BD-13 — A Lasso tool selects by loop and drags what it selected

ID: BD-13
Status: ready-for-agent
Type: task
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: Brian's pain list ("lasso"); Apple Pencil audit, finding "no lasso"
Difficulty: M
Model: Fable 5.1
Effort: medium

## Problem

Circling a group of shapes selects by bounding rectangle: a loop around a cluster grabs neighbours
and misses diagonals. The rubber band is the only selection gesture (`pen.ts:684`, `:805`, `:929-933`;
`marqueeHits` at `:609-615` tests extent overlap).

The pen also needs a way to select. Once it keeps its own ink tool ([BD-45](45-pen-keeps-its-tool.md)), a
pen in Pencil always inks, so it cannot pick, move, resize or re-point a shape. Freeform and GoodNotes
give the stylus a lasso for that.

Evidence: [pen-marquee.png](../evidence/2026-09-23-audit/pencil/pen-marquee.png), [pen-tools.webm](../evidence/2026-09-23-audit/pencil/pen-tools.webm), [ipad-touch--05-one-finger-marquee.png](../evidence/2026-09-23-audit/manipulation/ipad-touch--05-one-finger-marquee.png).

## Outcome

A Lasso tool joins the strip (letter Q). It works like Select, with a loop in place of the rectangle,
as in GoodNotes:

- A drag that starts on empty sheet draws a lasso: a solid path with a light fill. On release it
  selects every shape whose extent centre lies inside the loop, and every path with any point inside.
- A tap on a shape picks it; a tap on empty sheet clears the selection.
- A press on a selected shape, or inside the selection's bounds, drags the selection. The selection's
  handles resize, and an arrow's endpoint handles re-point once [BD-08](08-arrow-endpoint-handles.md)
  lands.

Select keeps its rectangle for a mouse, and a mouse ⌥-drag on empty sheet under Select draws the lasso.

Fingers follow the spec's [input model](../spec.md#one-input-model). While no pen has been seen, a
finger drag on empty sheet under Select draws the rectangle as today, and a finger lassos by choosing
Lasso. Once a pen has been seen, a finger on empty sheet pans ([BD-44](44-palm-rejection.md),
[BD-45](45-pen-keeps-its-tool.md)), and the lasso belongs to the pen: Lasso is a tool in the pen's slot.
There is no lasso on Select for a pen or a finger.

## Acceptance criteria

- [ ] A point-in-polygon selection function selects the shapes inside a concave loop and excludes the
  diagonal neighbour that the rectangle would include. Proof: `pen.test.ts`.
- [ ] With Lasso, a pen, finger or mouse drag on empty sheet renders `[data-lasso]` and selects on
  release. Under Select a mouse drag still renders `[data-marquee]`, and a mouse ⌥-drag renders
  `[data-lasso]`. Proof: `BoardCanvas.test.tsx`.
- [ ] With Lasso, a press inside the selection's bounds and a drag move every selected shape in one patch,
  and one ⌘Z undoes it; a tap on a shape picks it; a corner handle resizes. Proof: `BoardCanvas.test.tsx`
  and `history.test.ts`.
- [ ] Q selects Lasso and never opens an editor. Proof: `sheet-keys.test.ts` and BD-03's table-driven
  case, which covers every `TOOL_LETTER`.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) scenario video and screenshots: on iPad with a pen
  and Lasso, circle "rank" and "rank worker" but not "green?", then drag the two; the same with a finger
  and no pen seen; on desk, ⌥-drag.

## Scope and non-goals

No lasso on Select for a pen or a finger: the pen reaches the lasso through its slot
([BD-45](45-pen-keeps-its-tool.md)), and on a Pencil device a finger on empty sheet pans. A mouse gets no
lasso without ⌥ or the tool.

## Existing tickets

[BD-45](45-pen-keeps-its-tool.md) puts this tool in the pen's slot and makes it the pen's way to select,
move, resize and re-point. [BD-03](03-tool-letters-switch-tools.md)'s key set gains Q.

## Defaults taken

- The letter is Q, which is free in `TOOL_LETTER`. It is one entry to change.
- A box is inside the loop when its extent centre is; a path is inside when any point is. Both rules are
  in one function.
- A finger lassos only through the tool, never on Select (Freeform and GoodNotes lasso with the stylus).
  It is one branch per pointer type.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. The lasso is now a tool that selects and drags, and it is the
pen's way to manipulate shapes (BD-45). The pen-under-Select lasso is gone, because the pen's slot has no
Select. A finger on a Pencil device pans instead of lassoing, which matches BD-44 and BD-45. The ticket
moves to P0 because BD-45 needs it.
