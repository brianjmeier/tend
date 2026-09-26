# BD-45 — The Pencil keeps its own tool, and fingers navigate

ID: BD-45
Status: ready-for-agent
Type: task
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-04](04-opens-in-select.md), [BD-08](08-arrow-endpoint-handles.md), [BD-13](13-lasso-selection.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, Apple Pencil and ink, finding 5
Difficulty: M
Model: Fable 5.1
Effort: high

## Problem

One `tool` state serves every pointer. With Select active (the tool the sheet returns to after every
shape, `BoardCanvas.tsx:2208`) the Pencil moves shapes and drags marquees instead of inking, so the user
taps the strip's pencil before each sketch. Pencil double-tap and Pencil Pro squeeze do nothing, because
Safari does not expose them, and there is no on-sheet pencil ⇄ eraser toggle. `if (event.button !== 0)
return` (`:2097`) also drops a stylus eraser button.

Evidence: [pen-select-moves.png](../evidence/2026-09-23-audit/pencil/pen-select-moves.png) (the pen moved "intake" 80×120 px), [pen-tools.webm](../evidence/2026-09-23-audit/pencil/pen-tools.webm).

## Outcome

There are two tool slots.

- **The pen's slot** holds Pencil, Smart, Eraser and Lasso, and it is sticky. A `pointerType: "pen"`
  event uses the pen's tool, whatever the fingers are doing. The slot starts on Pencil: plain ink, as in
  Freeform, Notes and GoodNotes. Smart is opt-in, because its recogniser (`straightStroke` and
  `closedStrokeBox` in `pen.ts`) turns a written l, 1, -, o or 0 into a line or a box.
- **The finger's slot** serves the mouse and fingers and holds every other tool: Select, Hand, the shape
  tools and Text. Once a pen has been seen, fingers never ink.

**In an ink tool the pen always inks.** For the pen, this overrides [BD-04](04-opens-in-select.md)'s
still-press pick, [BD-11](11-double-tap-edits.md)'s double-tap edit and [BD-18](18-context-menu.md)'s
long-press menu, and each of those tickets states the same exemption. Dotting an i, two quick dots and a
held pen, on a box or beside it, are all ink.

**The pen selects with Lasso** ([BD-13](13-lasso-selection.md)), as in GoodNotes. A tap picks a shape, a
press on the selection drags it, the selection's handles resize, and an arrow's endpoint handles
re-point ([BD-08](08-arrow-endpoint-handles.md)). A finger tap under Select picks a shape at any time.

**The strip**, once a pen has been seen, works like this:

- A tap on a tool sets the slot that holds that tool, whichever pointer taps. Tapping the pencil with a
  finger and then drawing with the Pencil is the iPad habit (Freeform, GoodNotes). So Pencil, Smart,
  Eraser and Lasso go to the pen's slot, and Select, Hand, the shape tools and Text go to the finger's
  slot.
- The finger's tool shows pressed as today. The pen's tool shows pressed with a small pen mark, so both
  slots are visible at once.
- A large pencil ⇄ eraser toggle sits at the sheet's right edge and switches only the pen's slot.

A pen's eraser button (button 5) erases. With no pen ever seen, the mouse and fingers behave exactly as
today, with one tool.

## Acceptance criteria

- [ ] With Select in the finger's slot, a pen stroke inks, and a finger drag afterwards moves a shape. Proof:
  `BoardCanvas.test.tsx`, failing on main.
- [ ] With Pencil in the pen's slot, each of these leaves ink and selects, edits and opens nothing: a still
  pen press on a box, two pen taps on it 200 ms apart, and a 600 ms still pen press on it. Proof:
  `BoardTouch.test.tsx` with the injected clock.
- [ ] With Lasso in the pen's slot, a pen tap picks "intake", a pen drag on it moves it, its corner handle
  resizes it, and dragging an arrow's `to` handle re-points the arrow. Proof: `BoardCanvas.test.tsx`.
- [ ] Once a pen has been seen, a finger tap on the strip's pencil sets the pen's slot and leaves the
  finger's slot on Select. A finger tap on Rect sets the finger's slot; a finger drag then draws a
  rectangle, and the pen still inks. Both slots' tools show pressed. Proof: `BoardCanvas.test.tsx`.
- [ ] The toggle switches only the pen's tool; a pen event with button 5 erases; a fresh mount starts the
  pen's slot on Pencil. Proof: `BoardCanvas.test.tsx`.
- [ ] On desktop with no pen ever seen, the single tool behaves as today. Proof: the existing
  `BoardCanvas.test.tsx` suite, unchanged.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) pen scenario (CDP `pointerType: "pen"` with pressure
  and tilt) on iPad landscape and portrait, with video and screenshots, in both orientations: a finger
  moves "intake"; the pen inks beside it and dots an i on it without selecting it; the pen, in Lasso,
  circles "intake" and "rank", drags them, and re-points "then"; the toggle erases. Device proof on
  Brian's iPad in Safari is recorded by [BD-52](52-pencil-probe-runs.md).

## Scope and non-goals

No two-finger-tap shortcut (it collides with the undo gesture people expect). If #289 lands first, its
comment tool belongs to the finger's slot.

## Existing tickets

Builds on [BD-04](04-opens-in-select.md) (Select by default, and the pen exemption this ticket extends to
the pen's slot), [BD-13](13-lasso-selection.md) (the Lasso tool) and [BD-08](08-arrow-endpoint-handles.md)
(endpoint handles). It uses [BD-44](44-palm-rejection.md)'s remembered pen-seen flag if that has landed,
and today's per-mount flag otherwise.

## Defaults taken

- The pen's slot starts on Pencil, and Smart is one tap away. Making Smart the default again is the slot's
  initial value.
- The toggle sits on the sheet's right edge. This is one value.
- A strip tap sets the slot that holds the tool, not the slot of the pointer that tapped. It is one
  branch; the other rule (a tap sets the slot of its `pointerType`) would make a finger tap on the pencil
  arm the finger, not the Pencil.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review:

- In an ink tool the pen always inks; BD-04, BD-11 and BD-18 now exempt it.
- The pen moves, resizes and re-points through Lasso (BD-13, BD-08), which are now blockers.
- The pen's slot starts on Pencil, not Smart, because Smart turned written letters and digits into
  shapes.
- The strip rule is now specified. It departs from the review's suggestion (a tap sets the slot of the
  pointer that tapped) for the finger-taps-pencil habit.
